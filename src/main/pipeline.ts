import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  AnalysisResult,
  HistoryItem,
  LogEntry,
  PipelineProgressEvent,
  PipelineStep,
  PipelineStepId,
} from '../shared/types';
import { checkBinaries } from './binaries';
import {
  buildDirectUrlSummaryText,
  downloadAndAnalyzeMedia,
  fetchMetadataAndTranscript,
  isYouTubeDownloadBlockedError,
  MediaAnalysisBundle,
} from './mediaEngine';
import { getPromptTemplates } from './prompts';
import { runGeminiAutoFix, runGeminiTwoStage } from './providers/gemini';
import { runLocalVlmAutoFix, runLocalVlmTwoStage } from './providers/localVlm';
import { addHistoryItem, getTempBaseDir, loadHistory, loadSettings, updateHistoryItem } from './store';
import { sanitizeFilename, validateSingleYouTubeUrl } from './urlValidator';
import { normalizeFrontmatter, slugifyKebab, validateSkillMarkdown } from './validator';

let activeController: AbortController | null = null;
let activeRunId: string | null = null;

function createInitialSteps(): PipelineStep[] {
  return [
    { id: 1, label: 'Fetching video metadata & transcript', status: 'pending' },
    { id: 2, label: 'Downloading video & extracting keyframes / cut-timing / audio telemetry', status: 'pending' },
    { id: 3, label: 'Stage 1 — Reverse-engineering single-video Style Blueprint', status: 'pending' },
    { id: 4, label: 'Stage 2 — Compiling standalone SKILL.md', status: 'pending' },
    { id: 5, label: 'Validating YAML frontmatter & saving file', status: 'pending' },
  ];
}

function nowStamp(): string {
  const d = new Date();
  return d.toLocaleTimeString('en-GB', { hour12: false });
}

export function cancelActivePipeline(): void {
  if (activeController) {
    activeController.abort();
  }
}

export async function startAnalysisPipeline(
  rawUrl: string,
  emit: (event: PipelineProgressEvent) => void
): Promise<{ runId: string }> {
  if (activeController) {
    activeController.abort();
  }

  const validation = validateSingleYouTubeUrl(rawUrl);
  if (!validation.valid || !validation.canonicalUrl || !validation.videoId) {
    throw new Error(validation.reason || 'Invalid YouTube single-video URL.');
  }

  const runId = crypto.randomUUID();
  const controller = new AbortController();
  activeController = controller;
  activeRunId = runId;

  const canonicalUrl = validation.canonicalUrl;
  const videoId = validation.videoId;

  // Execute asynchronously so startAnalysis returns runId immediately
  void (async () => {
    const steps = createInitialSteps();
    let currentStep: PipelineStepId = 1;
    let workDir: string | null = null;
    const settings = loadSettings();

    const setStep = (id: PipelineStepId, status: PipelineStep['status'], detail?: string) => {
      currentStep = id;
      const step = steps.find((s) => s.id === id);
      if (step) {
        step.status = status;
        if (detail !== undefined) step.detail = detail;
      }
    };

    const sendEvent = (partial: Partial<PipelineProgressEvent> & { log?: LogEntry }) => {
      emit({
        runId,
        status: 'running',
        currentStep,
        steps: steps.map((s) => ({ ...s })),
        ...partial,
      });
    };

    const log = (level: LogEntry['level'], message: string) => {
      sendEvent({
        log: {
          timestamp: nowStamp(),
          level,
          message,
        },
      });
    };

    try {
      // Pre-flight checks
      if (settings.provider === 'gemini' && !settings.geminiApiKey.trim()) {
        throw new Error('Gemini API key not configured. Open Settings (top-right gear) and add your key, or switch to Local VLM.');
      }

      const binaries = await checkBinaries();
      if (!binaries.allReady) {
        const missing = [
          !binaries.ytDlp.found ? 'yt-dlp' : null,
          !binaries.ffmpeg.found ? 'ffmpeg' : null,
          !binaries.ffprobe.found ? 'ffprobe' : null,
        ].filter(Boolean);
        throw new Error(
          `Missing local media tool(s): ${missing.join(', ')}. Open Settings -> Local Media Tools to auto-download them.`
        );
      }

      workDir = path.join(getTempBaseDir(), `${videoId}_${Date.now()}`);
      fs.mkdirSync(workDir, { recursive: true });

      // STEP 1: Metadata & Transcript
      setStep(1, 'active');
      log('info', `Starting single-video analysis for ${canonicalUrl}`);
      sendEvent({});

      let effectiveAnalysisMode = settings.geminiAnalysisMode;
      let fellBackFromBlock = false;
      let metadata: MediaAnalysisBundle['metadata'];
      let transcript = '';

      try {
        const fetched = await fetchMetadataAndTranscript(
          canonicalUrl,
          videoId,
          workDir,
          binaries,
          controller.signal,
          log,
          settings.ytDlpCookiesBrowser
        );
        metadata = fetched.metadata;
        transcript = fetched.transcript;
        setStep(1, 'done', metadata.hasSubtitles ? 'Transcript extracted' : 'No subtitles (audio/visual only)');
        sendEvent({ metadata });
      } catch (metaErr) {
        if (controller.signal.aborted) throw metaErr;
        if (settings.provider === 'gemini' && isYouTubeDownloadBlockedError(metaErr)) {
          log(
            'warn',
            'yt-dlp metadata blocked by YouTube (bot-check/403). Proceeding directly with Direct YouTube URL mode...'
          );
          metadata = {
            videoId,
            url: canonicalUrl,
            title: `YouTube Video (${videoId})`,
            channel: 'YouTube',
            durationSec: 0,
            fps: null,
            width: null,
            height: null,
            resolutionLabel: 'Unknown',
            thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            uploadDate: null,
            description: '',
            chapters: [],
            hasSubtitles: false,
            transcriptSource: 'Skipped (YouTube bot-check/403)',
          };
          effectiveAnalysisMode = 'youtube-url';
          fellBackFromBlock = true;
          setStep(1, 'done', 'Bot-check hit — continuing with video URL');
          sendEvent({ metadata });
        } else {
          throw metaErr;
        }
      }

      // STEP 2: Download + FFmpeg Telemetry + Keyframes (skipped in Direct YouTube URL mode!)
      let finalMetadata = metadata;
      let telemetry: MediaAnalysisBundle['telemetry'] | null = null;
      let bundle: MediaAnalysisBundle | null = null;
      const isDirectYouTubeMode =
        settings.provider === 'gemini' && effectiveAnalysisMode === 'youtube-url';

      if (isDirectYouTubeMode) {
        setStep(
          2,
          'done',
          fellBackFromBlock
            ? 'Bot-check/403 — switched to Direct YouTube URL mode'
            : 'Skipped download (Direct YouTube URL mode)'
        );
        if (!fellBackFromBlock) {
          log('info', 'Direct YouTube URL mode enabled — skipping MP4 download and going straight to Gemini.');
        }
        sendEvent({ metadata: finalMetadata });
      } else {
        setStep(2, 'active');
        sendEvent({ metadata: finalMetadata });

        try {
          bundle = await downloadAndAnalyzeMedia(
            canonicalUrl,
            metadata,
            transcript,
            workDir,
            binaries,
            {
              maxKeyframes: settings.maxKeyframes,
              sceneThreshold: settings.sceneThreshold,
              uniformIntervalSec: settings.uniformIntervalSec,
              skipUploadTranscode:
                settings.provider === 'gemini' && effectiveAnalysisMode === 'contact-sheets',
              cookiesBrowser: settings.ytDlpCookiesBrowser,
              failFastOnBlock: settings.provider === 'gemini',
            },
            controller.signal,
            log
          );

          finalMetadata = bundle.metadata;
          telemetry = bundle.telemetry;
          setStep(
            2,
            'done',
            `${bundle.telemetry.detectedCutsCount} cuts · ${bundle.telemetry.avgShotDurationSec}s avg · ${bundle.telemetry.keyframeCount} frames`
          );
          sendEvent({ metadata: finalMetadata, telemetry });
        } catch (dlErr) {
          if (controller.signal.aborted) throw dlErr;
          if (settings.provider === 'gemini' && isYouTubeDownloadBlockedError(dlErr)) {
            log(
              'warn',
              'yt-dlp download blocked by YouTube (bot-check/403). Switching directly to Direct YouTube URL mode...'
            );
            effectiveAnalysisMode = 'youtube-url';
            fellBackFromBlock = true;
            setStep(2, 'done', 'Bot-check/403 — switched to Direct YouTube URL mode');
            sendEvent({ metadata: finalMetadata });
          } else {
            throw dlErr;
          }
        }
      }

      // Load prompts
      const prompts = getPromptTemplates();
      if (!prompts.stage1Active.trim() || !prompts.stage2Active.trim()) {
        throw new Error('Prompt templates could not be loaded from src/prompts/.');
      }

      // STEP 3 & 4: Two-Stage AI Pipeline
      setStep(3, 'active', settings.provider === 'gemini' ? settings.geminiModel : settings.localModel);
      sendEvent({ metadata: finalMetadata, telemetry: telemetry ?? undefined });

      let blueprint = '';
      let rawSkill = '';
      let activeModel = settings.provider === 'gemini' ? settings.geminiModel : settings.localModel;

      const onModelSwitch = (stage: 1 | 2, model: string) => {
        activeModel = model;
        setStep(stage === 1 ? 3 : 4, 'active', model);
        sendEvent({ metadata: finalMetadata, telemetry: telemetry ?? undefined });
      };

      const onStage1Complete = (bp: string, usedModel?: string) => {
        blueprint = bp;
        if (usedModel) activeModel = usedModel;
        setStep(3, 'done', `${bp.split(/\s+/).length} words · ${activeModel}`);
        setStep(4, 'active', activeModel);
        sendEvent({ metadata: finalMetadata, telemetry: telemetry ?? undefined });
      };

      if (settings.provider === 'gemini') {
        const directSummary = buildDirectUrlSummaryText(finalMetadata, transcript);
        const res = await runGeminiTwoStage({
          apiKey: settings.geminiApiKey,
          model: settings.geminiModel,
          analysisMode: effectiveAnalysisMode,
          fallbackChain: settings.fallbackChain,
          youtubeUrl: canonicalUrl,
          durationSec: finalMetadata.durationSec,
          videoPath: bundle?.uploadVideoPath,
          contactSheets: bundle?.contactSheets,
          telemetrySummary: bundle ? bundle.telemetrySummaryText : directSummary,
          stage1Prompt: prompts.stage1Active,
          stage2Prompt: prompts.stage2Active,
          signal: controller.signal,
          log,
          onModelSwitch,
          onStage1Complete,
          onRequestContactSheets: fellBackFromBlock
            ? undefined
            : async () => {
                if (!workDir) throw new Error('Temp work directory unavailable for contact-sheet fallback.');
                setStep(2, 'active', 'Fallback: extracting contact sheets');
                sendEvent({ metadata: finalMetadata });
                const fb = await downloadAndAnalyzeMedia(
                  canonicalUrl,
                  finalMetadata,
                  transcript,
                  workDir,
                  binaries,
                  {
                    maxKeyframes: settings.maxKeyframes,
                    sceneThreshold: settings.sceneThreshold,
                    uniformIntervalSec: settings.uniformIntervalSec,
                    skipUploadTranscode: true,
                    cookiesBrowser: settings.ytDlpCookiesBrowser,
                  },
                  controller.signal,
                  log
                );
            bundle = fb;
            finalMetadata = fb.metadata;
            telemetry = fb.telemetry;
            setStep(
              2,
              'done',
              `Fallback: ${fb.telemetry.detectedCutsCount} cuts · ${fb.telemetry.keyframeCount} frames`
            );
            sendEvent({ metadata: finalMetadata, telemetry });
            return {
              contactSheets: fb.contactSheets,
              telemetrySummary: fb.telemetrySummaryText,
            };
          },
        });
        blueprint = res.blueprint;
        rawSkill = res.skillMarkdown;
        activeModel = res.usedModel;
      } else {
        if (!bundle) {
          throw new Error('Local VLM mode requires downloaded contact sheets.');
        }
        const res = await runLocalVlmTwoStage({
          endpoint: settings.localEndpoint,
          apiKey: settings.localApiKey,
          model: settings.localModel,
          contactSheets: bundle.contactSheets,
          telemetrySummary: bundle.telemetrySummaryText,
          stage1Prompt: prompts.stage1Active,
          stage2Prompt: prompts.stage2Active,
          signal: controller.signal,
          log,
          onStage1Complete,
        });
        blueprint = res.blueprint;
        rawSkill = res.skillMarkdown;
      }

      setStep(4, 'done', `${rawSkill.split(/\s+/).length} words · ${activeModel}`);
      setStep(5, 'active');
      sendEvent({ metadata: finalMetadata, telemetry: telemetry ?? undefined });

      // STEP 5: Post-process, Validate YAML & Save
      log('info', 'Stripping outer fences, validating YAML frontmatter, and scanning for placeholders...');
      let { cleaned, validation: skillValidation } = validateSkillMarkdown(rawSkill);

      if (skillValidation.fencesStripped) {
        log('info', 'Automatically stripped outer markdown code fences / leading chatter.');
      }

      if (!skillValidation.frontmatterFound || !skillValidation.nameValid || !skillValidation.descriptionValid) {
        log('warn', 'Minor frontmatter issue detected — applying automatic normalization...');
        const normalized = normalizeFrontmatter(cleaned, finalMetadata.title);
        const recheck = validateSkillMarkdown(normalized);
        cleaned = recheck.cleaned;
        skillValidation = recheck.validation;
      }

      if (skillValidation.placeholders.length > 0) {
        log(
          'warn',
          `Found ${skillValidation.placeholders.length} placeholder(s). You can click Auto-Fix on the delivery screen to resolve them.`
        );
      }

      const outputDir = settings.outputDir;
      fs.mkdirSync(outputDir, { recursive: true });
      const baseName = sanitizeFilename(finalMetadata.title);
      const skillFileName = `${baseName}_SKILL.md`;
      const blueprintFileName = `${baseName}_blueprint.md`;

      // Avoid overwriting previous runs silently by appending short timestamp if needed
      let skillFilePath = path.join(outputDir, skillFileName);
      let blueprintFilePath = path.join(outputDir, blueprintFileName);
      if (fs.existsSync(skillFilePath)) {
        const suffix = new Date().toISOString().replace(/[:.]/g, '-').slice(11, 19);
        skillFilePath = path.join(outputDir, `${baseName}_${suffix}_SKILL.md`);
        blueprintFilePath = path.join(outputDir, `${baseName}_${suffix}_blueprint.md`);
      }

      fs.writeFileSync(skillFilePath, cleaned, 'utf8');
      fs.writeFileSync(blueprintFilePath, blueprint, 'utf8');
      log('success', `Saved ${path.basename(skillFilePath)} & ${path.basename(blueprintFilePath)} to ${outputDir}`);

      const historyItem: HistoryItem = {
        id: runId,
        createdAt: new Date().toISOString(),
        videoId: finalMetadata.videoId,
        url: finalMetadata.url,
        title: finalMetadata.title,
        channel: finalMetadata.channel,
        durationSec: telemetry?.durationSec ?? finalMetadata.durationSec,
        resolutionLabel: finalMetadata.resolutionLabel,
        thumbnailUrl: finalMetadata.thumbnailUrl,
        provider: settings.provider,
        model: activeModel,
        skillName: skillValidation.name || slugifyKebab(baseName),
        skillFileName: path.basename(skillFilePath),
        skillFilePath,
        blueprintFileName: path.basename(blueprintFilePath),
        blueprintFilePath,
        validation: skillValidation,
        telemetry,
      };

      addHistoryItem(historyItem);

      setStep(5, 'done', skillValidation.valid ? 'YAML valid · 0 placeholders' : `${skillValidation.errors.length + skillValidation.placeholders.length} issue(s)`);

      const result: AnalysisResult = {
        item: historyItem,
        skillMarkdown: cleaned,
        blueprintMarkdown: blueprint,
        validation: skillValidation,
      };

      emit({
        runId,
        status: 'completed',
        currentStep: 5,
        steps: steps.map((s) => ({ ...s })),
        metadata: finalMetadata,
        telemetry: telemetry ?? undefined,
        result,
        log: {
          timestamp: nowStamp(),
          level: 'success',
          message: 'StyleClone pipeline finished successfully.',
        },
      });
    } catch (err) {
      const isCancelled = controller.signal.aborted || (err as Error).message === 'Cancelled by user.';
      if (isCancelled) {
        setStep(currentStep, 'cancelled', 'Cancelled');
        emit({
          runId,
          status: 'cancelled',
          currentStep,
          steps: steps.map((s) => ({ ...s })),
          log: {
            timestamp: nowStamp(),
            level: 'warn',
            message: 'Analysis cancelled by user. Cleaning up temporary files...',
          },
        });
      } else {
        const msg = (err as Error).message || 'Unexpected pipeline failure.';
        setStep(currentStep, 'error', msg.slice(0, 120));
        emit({
          runId,
          status: 'error',
          currentStep,
          steps: steps.map((s) => ({ ...s })),
          error: msg,
          log: {
            timestamp: nowStamp(),
            level: 'error',
            message: msg,
          },
        });
      }
    } finally {
      // Auto-delete temporary MP4 and extracted frames
      if (workDir && fs.existsSync(workDir) && !settings.keepTempFiles) {
        try {
          fs.rmSync(workDir, { recursive: true, force: true });
        } catch {
          // ignore cleanup failure
        }
      }
      if (activeRunId === runId) {
        activeController = null;
        activeRunId = null;
      }
    }
  })();

  return { runId };
}

export async function runAutoFixForHistoryItem(historyId: string): Promise<AnalysisResult> {
  const history = loadHistory();
  const item = history.find((h) => h.id === historyId);
  if (!item) throw new Error('History item not found.');
  if (!fs.existsSync(item.skillFilePath)) throw new Error('SKILL.md file not found on disk.');

  const currentSkill = fs.readFileSync(item.skillFilePath, 'utf8');
  const currentBlueprint = fs.existsSync(item.blueprintFilePath)
    ? fs.readFileSync(item.blueprintFilePath, 'utf8')
    : '';

  const preCheck = validateSkillMarkdown(currentSkill);
  const issues: string[] = [
    ...preCheck.validation.errors,
    ...preCheck.validation.placeholders.map((p) => `Line ${p.line}: placeholder "${p.token}" in "${p.excerpt}"`),
  ];

  const settings = loadSettings();
  let fixedRaw = currentSkill;

  if (issues.length > 0) {
    const issuesSummary = issues.join('\n- ');
    if (settings.provider === 'gemini' && settings.geminiApiKey.trim()) {
      fixedRaw = await runGeminiAutoFix({
        apiKey: settings.geminiApiKey,
        model: settings.geminiModel,
        fallbackChain: settings.fallbackChain,
        skillMarkdown: preCheck.cleaned,
        issuesSummary: `- ${issuesSummary}`,
      });
    } else if (settings.provider === 'local') {
      fixedRaw = await runLocalVlmAutoFix({
        endpoint: settings.localEndpoint,
        apiKey: settings.localApiKey,
        model: settings.localModel,
        skillMarkdown: preCheck.cleaned,
        issuesSummary: `- ${issuesSummary}`,
      });
    } else {
      fixedRaw = normalizeFrontmatter(preCheck.cleaned, item.title);
    }
  }

  const normalized = normalizeFrontmatter(fixedRaw, item.title);
  const { cleaned, validation } = validateSkillMarkdown(normalized);

  fs.writeFileSync(item.skillFilePath, cleaned, 'utf8');

  const updatedItem: HistoryItem = {
    ...item,
    skillName: validation.name || item.skillName,
    validation,
  };
  updateHistoryItem(updatedItem);

  return {
    item: updatedItem,
    skillMarkdown: cleaned,
    blueprintMarkdown: currentBlueprint,
    validation,
  };
}
