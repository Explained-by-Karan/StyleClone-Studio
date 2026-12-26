import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import {
  BinaryStatus,
  CutTelemetry,
  VideoChapter,
  VideoMetadata,
  YtDlpCookiesBrowser,
} from '../shared/types';

function getCookiesArgs(browser?: YtDlpCookiesBrowser): string[] {
  if (!browser || browser === 'none') return [];
  return ['--cookies-from-browser', browser];
}

export interface MediaLogFn {
  (level: 'info' | 'warn' | 'error' | 'success', message: string): void;
}

export interface KeyframeAsset {
  timestampSec: number;
  label: string;
  path: string;
}

export interface ContactSheetAsset {
  index: number;
  timeRangeLabel: string;
  timestamps: number[];
  path: string;
  base64DataUrl: string;
}

export interface MediaAnalysisBundle {
  videoPath: string;
  uploadVideoPath: string;
  metadata: VideoMetadata;
  transcript: string;
  telemetry: CutTelemetry;
  keyframes: KeyframeAsset[];
  contactSheets: ContactSheetAsset[];
  telemetrySummaryText: string;
}

export function formatTimecode(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function runProcess(
  command: string,
  args: string[],
  options: {
    signal?: AbortSignal;
    onStderrLine?: (line: string) => void;
    onStdoutLine?: (line: string) => void;
    allowNonZero?: boolean;
  } = {}
): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new Error('Cancelled by user.'));
      return;
    }

    const child = spawn(command, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let stdoutBuf = '';
    let stderrBuf = '';

    const onAbort = () => {
      try {
        if (process.platform === 'win32' && child.pid) {
          spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
        } else {
          child.kill('SIGTERM');
        }
      } catch {
        // ignore
      }
    };

    options.signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      stdout += text;
      if (options.onStdoutLine) {
        stdoutBuf += text;
        const lines = stdoutBuf.split(/\r?\n|\r/);
        stdoutBuf = lines.pop() ?? '';
        for (const l of lines) {
          if (l.trim()) options.onStdoutLine(l.trim());
        }
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      stderr += text;
      if (options.onStderrLine) {
        stderrBuf += text;
        const lines = stderrBuf.split(/\r?\n|\r/);
        stderrBuf = lines.pop() ?? '';
        for (const l of lines) {
          if (l.trim()) options.onStderrLine(l.trim());
        }
      }
    });

    child.on('error', (err) => {
      options.signal?.removeEventListener('abort', onAbort);
      reject(err);
    });

    child.on('close', (code) => {
      options.signal?.removeEventListener('abort', onAbort);
      if (options.signal?.aborted) {
        reject(new Error('Cancelled by user.'));
        return;
      }
      const exitCode = code ?? 1;
      if (exitCode !== 0 && !options.allowNonZero) {
        const tail = (stderr || stdout).trim().split(/\r?\n/).slice(-6).join('\n');
        reject(new Error(`Process ${path.basename(command)} exited with code ${exitCode}.\n${tail}`));
        return;
      }
      resolve({ stdout, stderr, code: exitCode });
    });
  });
}

function parseVttTimestamp(ts: string): number {
  const parts = ts.trim().replace(',', '.').split(':');
  if (parts.length === 3) {
    return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2]);
  }
  if (parts.length === 2) {
    return Number(parts[0]) * 60 + Number(parts[1]);
  }
  return 0;
}

function parseVttTranscript(vttContent: string): string {
  const lines = vttContent.replace(/\r\n/g, '\n').split('\n');
  const cues: Array<{ startSec: number; text: string }> = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trim();
    const match = line.match(/^(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3})\s*-->/);
    if (match) {
      const startSec = parseVttTimestamp(match[1]);
      i++;
      const textParts: string[] = [];
      while (i < lines.length && lines[i].trim() !== '') {
        const cleaned = lines[i]
          .replace(/<[^>]+>/g, '')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&nbsp;/g, ' ')
          .replace(/&#39;/g, "'")
          .replace(/&quot;/g, '"')
          .trim();
        if (cleaned) textParts.push(cleaned);
        i++;
      }
      const joined = textParts.join(' ').replace(/\s+/g, ' ').trim();
      if (joined) {
        const prev = cues[cues.length - 1];
        if (!prev || prev.text !== joined) {
          // Deduplicate progressive auto-caption overlaps
          if (prev && joined.startsWith(prev.text) && startSec - prev.startSec < 3.5) {
            prev.text = joined;
          } else {
            cues.push({ startSec, text: joined });
          }
        }
      }
    } else {
      i++;
    }
  }

  // Group into readable ~12-second chunks
  const grouped: string[] = [];
  let bucketStart = -1;
  let bucketWords: string[] = [];

  for (const cue of cues) {
    if (bucketStart < 0) bucketStart = cue.startSec;
    bucketWords.push(cue.text);
    if (cue.startSec - bucketStart >= 12 || bucketWords.join(' ').length > 260) {
      grouped.push(`[${formatTimecode(bucketStart)}] ${bucketWords.join(' ')}`);
      bucketStart = -1;
      bucketWords = [];
    }
  }
  if (bucketWords.length > 0) {
    grouped.push(`[${formatTimecode(bucketStart < 0 ? 0 : bucketStart)}] ${bucketWords.join(' ')}`);
  }

  return grouped.join('\n');
}

export async function fetchMetadataAndTranscript(
  url: string,
  videoId: string,
  workDir: string,
  binaries: BinaryStatus,
  signal: AbortSignal,
  log: MediaLogFn,
  cookiesBrowser?: YtDlpCookiesBrowser
): Promise<{ metadata: VideoMetadata; transcript: string }> {
  if (!binaries.ytDlp.path) {
    throw new Error('yt-dlp is missing. Open Settings or click Download Tools to install yt-dlp.exe.');
  }

  const cookieArgs = getCookiesArgs(cookiesBrowser);
  log('info', `Fetching metadata via yt-dlp for ${videoId}${cookieArgs.length ? ` (cookies: ${cookiesBrowser})` : ''}...`);
  const { stdout } = await runProcess(
    binaries.ytDlp.path,
    ['--dump-single-json', '--no-playlist', '--no-warnings', '--skip-download', ...cookieArgs, url],
    { signal }
  );

  let info: Record<string, unknown>;
  try {
    info = JSON.parse(stdout) as Record<string, unknown>;
  } catch {
    throw new Error('Failed to parse JSON metadata returned by yt-dlp.');
  }

  const width = typeof info.width === 'number' ? info.width : null;
  const height = typeof info.height === 'number' ? info.height : null;
  const fps = typeof info.fps === 'number' ? info.fps : null;
  const durationSec = typeof info.duration === 'number' ? info.duration : 0;

  const chaptersRaw = Array.isArray(info.chapters) ? info.chapters : [];
  const chapters: VideoChapter[] = chaptersRaw
    .map((c) => {
      const obj = c as Record<string, unknown>;
      return {
        startTime: Number(obj.start_time ?? 0),
        endTime: Number(obj.end_time ?? 0),
        title: String(obj.title ?? '').trim(),
      };
    })
    .filter((c) => c.title);

  const thumbnailUrl =
    typeof info.thumbnail === 'string' && info.thumbnail
      ? info.thumbnail
      : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  let transcript = '';
  let transcriptSource = 'None available';
  const subDir = path.join(workDir, 'subs');
  fs.mkdirSync(subDir, { recursive: true });

  log('info', 'Attempting subtitle / transcript extraction...');
  try {
    const subTemplate = path.join(subDir, 'transcript.%(ext)s');
    await runProcess(
      binaries.ytDlp.path,
      [
        '--no-playlist',
        '--no-warnings',
        '--skip-download',
        '--write-sub',
        '--write-auto-sub',
        '--sub-langs',
        'en.*,en,-live_chat',
        '--convert-subs',
        'vtt',
        ...cookieArgs,
        '-o',
        subTemplate,
        url,
      ],
      { signal, allowNonZero: true }
    );

    const vttFiles = fs
      .readdirSync(subDir)
      .filter((f) => f.toLowerCase().endsWith('.vtt'))
      .sort((a, b) => {
        // Prefer manual English captions over auto-generated when available
        const aManual = !a.includes('orig') && a.includes('.en.');
        const bManual = !b.includes('orig') && b.includes('.en.');
        return Number(bManual) - Number(aManual);
      });

    if (vttFiles.length > 0) {
      const chosen = vttFiles[0];
      const rawVtt = fs.readFileSync(path.join(subDir, chosen), 'utf8');
      transcript = parseVttTranscript(rawVtt);
      transcriptSource = chosen;
      log('success', `Extracted transcript (${chosen}, ${transcript.length} chars).`);
    } else {
      // Fallback: try any available language subtitle
      await runProcess(
        binaries.ytDlp.path,
        [
          '--no-playlist',
          '--no-warnings',
          '--skip-download',
          '--write-sub',
          '--write-auto-sub',
          '--sub-langs',
          'all,-live_chat',
          '--convert-subs',
          'vtt',
          ...cookieArgs,
          '-o',
          subTemplate,
          url,
        ],
        { signal, allowNonZero: true }
      );
      const anyVtt = fs.readdirSync(subDir).filter((f) => f.toLowerCase().endsWith('.vtt'));
      if (anyVtt.length > 0) {
        const chosen = anyVtt[0];
        transcript = parseVttTranscript(fs.readFileSync(path.join(subDir, chosen), 'utf8'));
        transcriptSource = chosen;
        log('success', `Extracted fallback transcript (${chosen}, ${transcript.length} chars).`);
      } else {
        log('warn', 'No subtitles/transcript found for this video. Continuing with visual + audio analysis.');
      }
    }
  } catch (err) {
    if (signal.aborted) throw err;
    log('warn', `Subtitle fetch skipped: ${(err as Error).message}`);
  }

  const metadata: VideoMetadata = {
    videoId,
    url,
    title: String(info.title ?? `YouTube Video ${videoId}`).trim(),
    channel: String(info.uploader ?? info.channel ?? 'Unknown').trim(),
    durationSec,
    fps,
    width,
    height,
    resolutionLabel: width && height ? `${width}x${height}` : height ? `${height}p` : 'Unknown',
    thumbnailUrl,
    uploadDate: typeof info.upload_date === 'string' ? info.upload_date : null,
    description: typeof info.description === 'string' ? info.description.slice(0, 1200) : '',
    chapters,
    hasSubtitles: transcript.length > 0,
    transcriptSource,
  };

  log(
    'success',
    `Metadata ready: "${metadata.title}" (${formatTimecode(durationSec)}, ${metadata.resolutionLabel}${fps ? ` @ ${fps}fps` : ''})`
  );

  return { metadata, transcript };
}

function parseFraction(rate: string | undefined): number {
  if (!rate) return 30;
  const parts = rate.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (den > 0 && Number.isFinite(num / den)) return Number((num / den).toFixed(3));
  }
  const n = Number(rate);
  return Number.isFinite(n) && n > 0 ? n : 30;
}

export function isYouTubeDownloadBlockedError(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message || err).toLowerCase();
  return (
    msg.includes('403') ||
    msg.includes('forbidden') ||
    msg.includes('not a bot') ||
    msg.includes('sign in to confirm') ||
    msg.includes('cookies-from-browser') ||
    msg.includes('authentication') ||
    msg.includes('429') ||
    msg.includes('too many requests') ||
    msg.includes('unable to download video data')
  );
}

export async function downloadAndAnalyzeMedia(
  url: string,
  metadata: VideoMetadata,
  transcript: string,
  workDir: string,
  binaries: BinaryStatus,
  options: {
    maxKeyframes: number;
    sceneThreshold: number;
    uniformIntervalSec: number;
    skipUploadTranscode?: boolean;
    cookiesBrowser?: YtDlpCookiesBrowser;
    failFastOnBlock?: boolean;
  },
  signal: AbortSignal,
  log: MediaLogFn
): Promise<MediaAnalysisBundle> {
  if (!binaries.ytDlp.path || !binaries.ffmpeg.path || !binaries.ffprobe.path) {
    throw new Error('yt-dlp, ffmpeg, and ffprobe are required. Check Settings -> Local Media Tools.');
  }

  const videoPath = path.join(workDir, 'source.mp4');
  const ffmpegDir = path.dirname(binaries.ffmpeg.path);
  const cookieArgs = getCookiesArgs(options.cookiesBrowser);

  const downloadStrategies: Array<{
    label: string;
    format: string;
    extraArgs: string[];
  }> = [
    {
      label: 'default 1080p MP4',
      format: 'bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080][ext=mp4]/b',
      extraArgs: [],
    },
    {
      label: 'android/web client (720p MP4)',
      format: 'b[height<=720][ext=mp4]/b',
      extraArgs: ['--extractor-args', 'youtube:player_client=android,web'],
    },
    {
      label: 'ios/tv client (MP4)',
      format: 'b[ext=mp4]/b',
      extraArgs: ['--extractor-args', 'youtube:player_client=ios,tv'],
    },
  ];

  let lastDownloadError: Error | null = null;
  let downloaded = false;

  for (let i = 0; i < downloadStrategies.length; i++) {
    const strategy = downloadStrategies[i];
    log('info', `Downloading single video (${strategy.label})...`);
    let lastPercentLog = -1;

    try {
      await runProcess(
        binaries.ytDlp.path,
        [
          '--no-playlist',
          '--no-warnings',
          '--newline',
          '--retries',
          '3',
          '--fragment-retries',
          '3',
          '--force-ipv4',
          '--ffmpeg-location',
          ffmpegDir,
          ...cookieArgs,
          ...strategy.extraArgs,
          '-f',
          strategy.format,
          '--merge-output-format',
          'mp4',
          '-o',
          videoPath,
          url,
        ],
        {
          signal,
          onStdoutLine: (line) => {
            const m = line.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
            if (m) {
              const pct = Math.floor(Number(m[1]));
              if (pct >= lastPercentLog + 15 || pct === 100) {
                lastPercentLog = pct;
                log('info', `Download progress: ${pct}%`);
              }
            }
          },
        }
      );

      if (fs.existsSync(videoPath)) {
        downloaded = true;
        break;
      }
      throw new Error('Video download completed but source.mp4 was not found on disk.');
    } catch (err) {
      if (signal.aborted) throw err;
      lastDownloadError = err instanceof Error ? err : new Error(String(err));

      // Clean up any partial download artifacts before retrying
      for (const f of fs.readdirSync(workDir)) {
        if (f.startsWith('source.mp4') || f.endsWith('.part') || f.endsWith('.ytdl')) {
          try {
            fs.unlinkSync(path.join(workDir, f));
          } catch {
            // ignore
          }
        }
      }

      if (isYouTubeDownloadBlockedError(lastDownloadError)) {
        if (options.failFastOnBlock) {
          throw lastDownloadError;
        }
        if (i < downloadStrategies.length - 1) {
          const nextStrategy = downloadStrategies[i + 1];
          log(
            'warn',
            `yt-dlp blocked (${strategy.label}). Retrying with ${nextStrategy.label}...`
          );
          continue;
        }
      }
      throw lastDownloadError;
    }
  }

  if (!downloaded || !fs.existsSync(videoPath)) {
    throw lastDownloadError || new Error('Video download failed across all yt-dlp client fallbacks.');
  }

  const fileSizeBytes = fs.statSync(videoPath).size;
  log('success', `Downloaded source.mp4 (${(fileSizeBytes / (1024 * 1024)).toFixed(1)} MB).`);

  // 1. ffprobe stream inspection
  log('info', 'Inspecting streams via ffprobe...');
  const probeOut = await runProcess(
    binaries.ffprobe.path,
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', videoPath],
    { signal }
  );

  const probe = JSON.parse(probeOut.stdout) as {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
      avg_frame_rate?: string;
      sample_rate?: string;
    }>;
  };

  const vStream = probe.streams?.find((s) => s.codec_type === 'video');
  const aStream = probe.streams?.find((s) => s.codec_type === 'audio');
  const durationSec = Number(probe.format?.duration || metadata.durationSec || 0);
  const width = vStream?.width || metadata.width || 1920;
  const height = vStream?.height || metadata.height || 1080;
  const fps = parseFraction(vStream?.avg_frame_rate !== '0/0' ? vStream?.avg_frame_rate : vStream?.r_frame_rate);

  // Update metadata resolution/fps accurately
  const updatedMetadata: VideoMetadata = {
    ...metadata,
    durationSec: durationSec || metadata.durationSec,
    width,
    height,
    fps,
    resolutionLabel: `${width}x${height}`,
  };

  // 2. Scene cut detection
  log('info', `Detecting scene cuts (threshold=${options.sceneThreshold})...`);
  const sceneRes = await runProcess(
    binaries.ffmpeg.path,
    [
      '-hide_banner',
      '-i',
      videoPath,
      '-filter:v',
      `select='gt(scene,${options.sceneThreshold})',showinfo`,
      '-an',
      '-f',
      'null',
      '-',
    ],
    { signal, allowNonZero: true }
  );

  const cutTimestamps: number[] = [];
  const ptsRegex = /pts_time:([0-9.]+)/g;
  let ptsMatch: RegExpExecArray | null;
  while ((ptsMatch = ptsRegex.exec(sceneRes.stderr)) !== null) {
    const t = Number(ptsMatch[1]);
    if (Number.isFinite(t) && t > 0.2 && (cutTimestamps.length === 0 || t - cutTimestamps[cutTimestamps.length - 1] >= 0.3)) {
      cutTimestamps.push(Number(t.toFixed(2)));
    }
  }

  // Shot duration math
  const boundaries = [0, ...cutTimestamps, durationSec].filter((t, i, arr) => i === 0 || t > arr[i - 1]);
  const shotDurations: number[] = [];
  for (let i = 1; i < boundaries.length; i++) {
    shotDurations.push(boundaries[i] - boundaries[i - 1]);
  }
  const avgShotDurationSec =
    shotDurations.length > 0
      ? Number((shotDurations.reduce((a, b) => a + b, 0) / shotDurations.length).toFixed(2))
      : Number(durationSec.toFixed(2));
  const minShotDurationSec = shotDurations.length > 0 ? Number(Math.min(...shotDurations).toFixed(2)) : durationSec;
  const maxShotDurationSec = shotDurations.length > 0 ? Number(Math.max(...shotDurations).toFixed(2)) : durationSec;
  const cutsPerMinute = durationSec > 0 ? Number(((cutTimestamps.length / durationSec) * 60).toFixed(1)) : 0;

  const introEnd = Math.min(30, durationSec * 0.15);
  const outroStart = Math.max(introEnd, durationSec - Math.min(25, durationSec * 0.15));
  const introCuts = cutTimestamps.filter((t) => t <= introEnd).length;
  const bodyCuts = cutTimestamps.filter((t) => t > introEnd && t < outroStart).length;
  const outroCuts = cutTimestamps.filter((t) => t >= outroStart).length;
  const introCpm = introEnd > 0 ? Number(((introCuts / introEnd) * 60).toFixed(1)) : 0;
  const bodyDur = Math.max(1, outroStart - introEnd);
  const bodyCpm = Number(((bodyCuts / bodyDur) * 60).toFixed(1));
  const outroDur = Math.max(1, durationSec - outroStart);
  const outroCpm = Number(((outroCuts / outroDur) * 60).toFixed(1));

  log(
    'success',
    `Scene detection: ${cutTimestamps.length} cuts, avg shot ${avgShotDurationSec}s (${cutsPerMinute} CPM).`
  );

  // 3. Audio loudness (loudnorm) + silence detection
  let loudness = {
    integratedLufs: null as number | null,
    loudnessRange: null as number | null,
    truePeakDbtp: null as number | null,
  };
  const silences: Array<{ start: number; end: number; duration: number }> = [];

  if (aStream) {
    log('info', 'Measuring audio loudness (loudnorm) and pause timestamps (silencedetect)...');
    const audioRes = await runProcess(
      binaries.ffmpeg.path,
      [
        '-hide_banner',
        '-i',
        videoPath,
        '-vn',
        '-af',
        'silencedetect=noise=-35dB:d=0.45,loudnorm=print_format=json',
        '-f',
        'null',
        '-',
      ],
      { signal, allowNonZero: true }
    );

    const jsonBlocks = audioRes.stderr.match(/\{[\s\S]*?"input_i"[\s\S]*?\}/g);
    if (jsonBlocks && jsonBlocks.length > 0) {
      try {
        const ln = JSON.parse(jsonBlocks[jsonBlocks.length - 1]) as Record<string, string>;
        const iVal = Number(ln.input_i);
        const lraVal = Number(ln.input_lra);
        const tpVal = Number(ln.input_tp);
        loudness = {
          integratedLufs: Number.isFinite(iVal) ? Number(iVal.toFixed(1)) : null,
          loudnessRange: Number.isFinite(lraVal) ? Number(lraVal.toFixed(1)) : null,
          truePeakDbtp: Number.isFinite(tpVal) ? Number(tpVal.toFixed(1)) : null,
        };
      } catch {
        // ignore
      }
    }

    let currentStart: number | null = null;
    for (const line of audioRes.stderr.split(/\r?\n/)) {
      const sm = line.match(/silence_start:\s*([0-9.]+)/);
      if (sm) currentStart = Number(sm[1]);
      const em = line.match(/silence_end:\s*([0-9.]+)\s*\|\s*silence_duration:\s*([0-9.]+)/);
      if (em) {
        const end = Number(em[1]);
        const dur = Number(em[2]);
        const start = currentStart ?? Math.max(0, end - dur);
        silences.push({
          start: Number(start.toFixed(2)),
          end: Number(end.toFixed(2)),
          duration: Number(dur.toFixed(2)),
        });
        currentStart = null;
      }
    }

    log(
      'success',
      `Audio telemetry: ${loudness.integratedLufs ?? 'N/A'} LUFS, ${loudness.truePeakDbtp ?? 'N/A'} dBTP, ${silences.length} pause(s).`
    );
  } else {
    log('warn', 'No audio stream detected in downloaded video.');
  }

  // 4. Keyframe selection (hybrid: scene cuts + uniform interval)
  const targetMax = Math.max(8, options.maxKeyframes);
  const selectedTimestamps: number[] = [];

  const addCandidate = (ts: number) => {
    const clamped = Math.max(0.2, Math.min(Math.max(0.5, durationSec - 0.3), ts));
    if (selectedTimestamps.every((existing) => Math.abs(existing - clamped) >= 0.8)) {
      selectedTimestamps.push(Number(clamped.toFixed(2)));
    }
  };

  // Always anchor hook opening, midpoint, and outro
  addCandidate(0.5);
  if (durationSec > 4) addCandidate(2.5);
  if (durationSec > 10) addCandidate(6.0);
  if (durationSec > 20) addCandidate(durationSec * 0.5);
  if (durationSec > 8) addCandidate(durationSec - 3.0);

  // Sample scene cuts evenly up to 60% of budget
  const sceneBudget = Math.floor(targetMax * 0.6);
  if (cutTimestamps.length > 0 && sceneBudget > 0) {
    const step = Math.max(1, cutTimestamps.length / sceneBudget);
    for (let i = 0; i < cutTimestamps.length && selectedTimestamps.length < sceneBudget + 4; i += step) {
      addCandidate(cutTimestamps[Math.floor(i)] + 0.35);
    }
  }

  // Fill remaining budget with uniform interval frames
  const effectiveInterval = Math.max(
    options.uniformIntervalSec,
    durationSec / Math.max(1, targetMax - selectedTimestamps.length + 1)
  );
  for (let t = effectiveInterval; t < durationSec && selectedTimestamps.length < targetMax; t += effectiveInterval) {
    addCandidate(t);
  }

  selectedTimestamps.sort((a, b) => a - b);
  const finalTimestamps = selectedTimestamps.slice(0, targetMax);

  const framesDir = path.join(workDir, 'frames');
  fs.mkdirSync(framesDir, { recursive: true });
  log('info', `Extracting ${finalTimestamps.length} keyframes for visual inspection...`);

  const keyframes: KeyframeAsset[] = [];
  for (let i = 0; i < finalTimestamps.length; i++) {
    const ts = finalTimestamps[i];
    const outPath = path.join(framesDir, `kf_${String(i + 1).padStart(3, '0')}.jpg`);
    const label = formatTimecode(ts);
    const res = await runProcess(
      binaries.ffmpeg.path,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-ss',
        String(ts),
        '-i',
        videoPath,
        '-frames:v',
        '1',
        '-vf',
        'scale=640:-2',
        '-q:v',
        '4',
        '-y',
        outPath,
      ],
      { signal, allowNonZero: true }
    );
    if (res.code === 0 && fs.existsSync(outPath)) {
      keyframes.push({ timestampSec: ts, label, path: outPath });
    }
  }

  // 5. Build 2x2 contact sheets for Local VLM mode (base64 JPEG)
  const contactSheets: ContactSheetAsset[] = [];
  const sheetsDir = path.join(workDir, 'sheets');
  fs.mkdirSync(sheetsDir, { recursive: true });

  const perSheet = 4;
  for (let s = 0; s < keyframes.length; s += perSheet) {
    const chunk = keyframes.slice(s, s + perSheet);
    if (chunk.length === 0) continue;
    const sheetIndex = Math.floor(s / perSheet) + 1;
    const sheetPath = path.join(sheetsDir, `sheet_${String(sheetIndex).padStart(2, '0')}.jpg`);
    const rangeLabel = `${chunk[0].label}–${chunk[chunk.length - 1].label}`;

    // Use ffmpeg xstack or tile with concat; simplest reliable cross-platform path is filter_complex pad+xstack
    const inputs: string[] = [];
    chunk.forEach((kf) => inputs.push('-i', kf.path));

    let filterComplex = '';
    const labels = chunk.map((_, idx) => {
      const safeLabel = chunk[idx].label.replace(/:/g, '\\:');
      return `[${idx}:v]scale=640:360:force_original_aspect_ratio=decrease,pad=640:360:(ow-iw)/2:(oh-ih)/2:black[v${idx}]`;
    });

    // Try with drawtext timestamps first; fallback cleanly if libfreetype unavailable
    const labelsWithText = chunk.map((kf, idx) => {
      const safeLabel = kf.label.replace(/:/g, '\\:');
      return `[${idx}:v]scale=640:360:force_original_aspect_ratio=decrease,pad=640:360:(ow-iw)/2:(oh-ih)/2:black,drawtext=text='${safeLabel}':x=12:y=12:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.72:boxborderw=6[v${idx}]`;
    });

    const buildLayout = (parts: string[]) => {
      if (chunk.length === 1) return `${parts[0]};[v0]null[out]`;
      if (chunk.length === 2) return `${parts.join(';')};[v0][v1]hstack=inputs=2[out]`;
      if (chunk.length === 3) {
        return `${parts.join(';')};color=black:s=640x360:d=1[blank];[v0][v1][v2][blank]xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0[out]`;
      }
      return `${parts.join(';')};[v0][v1][v2][v3]xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0[out]`;
    };

    filterComplex = buildLayout(labelsWithText);
    let sheetRes = await runProcess(
      binaries.ffmpeg.path,
      ['-hide_banner', '-loglevel', 'error', ...inputs, '-filter_complex', filterComplex, '-map', '[out]', '-frames:v', '1', '-q:v', '5', '-y', sheetPath],
      { signal, allowNonZero: true }
    );

    if (sheetRes.code !== 0 || !fs.existsSync(sheetPath)) {
      filterComplex = buildLayout(labels);
      sheetRes = await runProcess(
        binaries.ffmpeg.path,
        ['-hide_banner', '-loglevel', 'error', ...inputs, '-filter_complex', filterComplex, '-map', '[out]', '-frames:v', '1', '-q:v', '5', '-y', sheetPath],
        { signal, allowNonZero: true }
      );
    }

    if (sheetRes.code === 0 && fs.existsSync(sheetPath)) {
      const buf = fs.readFileSync(sheetPath);
      contactSheets.push({
        index: sheetIndex,
        timeRangeLabel: rangeLabel,
        timestamps: chunk.map((c) => c.timestampSec),
        path: sheetPath,
        base64DataUrl: `data:image/jpeg;base64,${buf.toString('base64')}`,
      });
    }
  }

  log('success', `Extracted ${keyframes.length} keyframes and assembled ${contactSheets.length} contact sheet(s).`);

  const totalSilenceSec = Number(silences.reduce((acc, s) => acc + s.duration, 0).toFixed(2));
  const telemetry: CutTelemetry = {
    durationSec: Number(updatedMetadata.durationSec.toFixed(2)),
    fps,
    width,
    height,
    codec: vStream?.codec_name || 'unknown',
    audioCodec: aStream?.codec_name || null,
    sampleRate: aStream?.sample_rate ? Number(aStream.sample_rate) : null,
    fileSizeBytes,
    sceneThreshold: options.sceneThreshold,
    detectedCutsCount: cutTimestamps.length,
    cutTimestamps: cutTimestamps.slice(0, 150),
    avgShotDurationSec,
    minShotDurationSec,
    maxShotDurationSec,
    cutsPerMinute,
    introCpm,
    bodyCpm,
    outroCpm,
    silences: silences.slice(0, 80),
    totalSilenceSec,
    loudness,
    keyframeCount: keyframes.length,
    contactSheetCount: contactSheets.length,
  };

  // 6. Lightweight 720p @ 12fps analysis copy for long videos (> 5 min) when uploading full MP4 to Gemini File API
  let uploadVideoPath = videoPath;
  if (!options.skipUploadTranscode && updatedMetadata.durationSec > 300) {
    const analysisCopyPath = path.join(workDir, 'analysis_720p.mp4');
    const targetFps = String(Math.min(12, Math.max(1, Math.round(fps))));
    const isPortrait = height > width;
    const scaleFilter = isPortrait ? "scale='min(720,iw)':-2" : "scale=-2:'min(720,ih)'";

    log(
      'info',
      `Video is ${formatTimecode(updatedMetadata.durationSec)} (>5m) — transcoding lightweight 720p @ ${targetFps}fps CRF 26 copy for faster Gemini analysis (full-res keyframes kept locally)...`
    );

    const transcodeRes = await runProcess(
      binaries.ffmpeg.path,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        videoPath,
        '-vf',
        `${scaleFilter},fps=${targetFps}`,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '26',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '96k',
        '-movflags',
        '+faststart',
        '-y',
        analysisCopyPath,
      ],
      { signal, allowNonZero: true }
    );

    if (transcodeRes.code === 0 && fs.existsSync(analysisCopyPath)) {
      const origMb = (fileSizeBytes / (1024 * 1024)).toFixed(1);
      const slimMb = (fs.statSync(analysisCopyPath).size / (1024 * 1024)).toFixed(1);
      uploadVideoPath = analysisCopyPath;
      log('success', `Prepared 720p analysis copy (${origMb} MB → ${slimMb} MB).`);
    } else {
      log('warn', '720p transcode failed; falling back to uploading original source.mp4.');
    }
  }

  const telemetrySummaryText = buildTelemetrySummaryText(updatedMetadata, telemetry, transcript, contactSheets);

  return {
    videoPath,
    uploadVideoPath,
    metadata: updatedMetadata,
    transcript,
    telemetry,
    keyframes,
    contactSheets,
    telemetrySummaryText,
  };
}

export function buildDirectUrlSummaryText(metadata: VideoMetadata, transcript: string): string {
  const chapterLines =
    metadata.chapters.length > 0
      ? metadata.chapters
          .map((c) => `- ${formatTimecode(c.startTime)}–${formatTimecode(c.endTime)}: ${c.title}`)
          .join('\n')
      : '- None provided in video metadata';

  return `## SINGLE-VIDEO METADATA (DIRECT YOUTUBE URL MODE)
- **Video Title:** ${metadata.title}
- **URL:** ${metadata.url}
- **Uploader/Channel (metadata ID only):** ${metadata.channel}
- **Duration:** ${formatTimecode(metadata.durationSec)} (${metadata.durationSec}s)
- **Resolution & FPS (metadata):** ${metadata.resolutionLabel}${metadata.fps ? ` @ ${metadata.fps} fps` : ''}
- **Input Modality:** Direct YouTube URL + transcript (local MP4 download & ffmpeg scene-cut telemetry skipped for web-speed analysis; estimate cut/pacing/loudness transparently and never fabricate measured LUFS/dBTP values).

### Chapters
${chapterLines}

### Transcript (${metadata.transcriptSource})
${transcript ? transcript.slice(0, 32000) : '[No transcript/subtitles available for this video — rely on direct video/audio inspection.]'}
`;
}

function buildTelemetrySummaryText(
  metadata: VideoMetadata,
  telemetry: CutTelemetry,
  transcript: string,
  contactSheets: ContactSheetAsset[]
): string {
  const chapterLines =
    metadata.chapters.length > 0
      ? metadata.chapters.map((c) => `- ${formatTimecode(c.startTime)}–${formatTimecode(c.endTime)}: ${c.title}`).join('\n')
      : '- None provided in video metadata';

  const cutSample =
    telemetry.cutTimestamps.length > 0
      ? telemetry.cutTimestamps.slice(0, 60).map((t) => `${formatTimecode(t)} (${t}s)`).join(', ') +
        (telemetry.cutTimestamps.length > 60 ? ` ... (+${telemetry.cutTimestamps.length - 60} more)` : '')
      : 'No hard scene cuts exceeded threshold';

  const silenceSample =
    telemetry.silences.length > 0
      ? telemetry.silences
          .slice(0, 30)
          .map((s) => `${formatTimecode(s.start)} (${s.duration}s)`)
          .join(', ')
      : 'None detected above 0.45s at -35dB';

  const sheetMap =
    contactSheets.length > 0
      ? contactSheets
          .map(
            (cs) =>
              `- Contact Sheet #${cs.index} (${cs.timeRangeLabel}): frames at ${cs.timestamps.map((t) => `${formatTimecode(t)}`).join(', ')} [left-to-right, top-to-bottom]`
          )
          .join('\n')
      : '- No contact sheets generated';

  return `## SINGLE-VIDEO METADATA & MEASURED TELEMETRY
- **Video Title:** ${metadata.title}
- **URL:** ${metadata.url}
- **Uploader/Channel (metadata ID only):** ${metadata.channel}
- **Duration:** ${formatTimecode(telemetry.durationSec)} (${telemetry.durationSec}s)
- **Resolution & FPS:** ${telemetry.width}x${telemetry.height} @ ${telemetry.fps} fps (video codec: ${telemetry.codec})
- **Audio Stream:** ${telemetry.audioCodec ?? 'none'}${telemetry.sampleRate ? ` @ ${telemetry.sampleRate} Hz` : ''}
- **Measured Loudness (loudnorm):** Integrated ${telemetry.loudness.integratedLufs ?? 'N/A'} LUFS | Range (LRA) ${telemetry.loudness.loudnessRange ?? 'N/A'} LU | True Peak ${telemetry.loudness.truePeakDbtp ?? 'N/A'} dBTP
- **Detected Scene Cuts (select='gt(scene,${telemetry.sceneThreshold})'):** ${telemetry.detectedCutsCount} cuts
- **Average Shot Duration:** ${telemetry.avgShotDurationSec}s (min: ${telemetry.minShotDurationSec}s, max: ${telemetry.maxShotDurationSec}s)
- **Cut Frequency:** ${telemetry.cutsPerMinute} cuts/min overall (Intro: ${telemetry.introCpm} CPM | Body: ${telemetry.bodyCpm} CPM | Outro: ${telemetry.outroCpm} CPM)
- **Detected Silences/Pauses (-35dB, >=0.45s):** ${telemetry.silences.length} occurrences (total ${telemetry.totalSilenceSec}s)
- **Extracted Keyframes / Contact Sheets:** ${telemetry.keyframeCount} keyframes across ${telemetry.contactSheetCount} 2x2 contact sheet(s)

### Chapters
${chapterLines}

### Detected Cut Timestamps
${cutSample}

### Silence / Pause Timestamps
${silenceSample}

### Contact Sheet Index
${sheetMap}

### Transcript (${metadata.transcriptSource})
${transcript ? transcript.slice(0, 32000) : '[No transcript/subtitles available for this video — rely on direct audio/visual inspection.]'}
`;
}
