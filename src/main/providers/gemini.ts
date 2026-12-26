import {
  GoogleGenAI,
  File as GenAIFile,
  GenerateContentParameters,
  MediaResolution,
  Part,
} from '@google/genai';
import {
  DEFAULT_GEMINI_MODEL,
  DEPRECATED_GEMINI_MODELS,
  GeminiAnalysisMode,
  GeminiModel,
  GeminiModelsListResult,
  GeminiTier,
  GeminiTierDetectionResult,
} from '../../shared/types';
import { ContactSheetAsset, MediaLogFn } from '../mediaEngine';

const EXCLUDED_MODEL_REGEX =
  /(?:-image|image-preview|imagen|veo|embedding|aqa|tts|native-audio|live|computer-use|robotics|gemma)/i;
const DEPRECATED_MODEL_SET = new Set<string>(DEPRECATED_GEMINI_MODELS);
const RETRY_DELAYS_MS = [5000, 12000, 25000];
const FALLBACK_503_RETRY_DELAY_MS = 3000;
const STREAM_RETRY_DELAY_MS = 5000;
const FIRST_CHUNK_TIMEOUT_MS = 120000; // 120s to allow thinking/video startup before first chunk
const IDLE_CHUNK_TIMEOUT_MS = 60000; // 60s idle between chunks once chunks start flowing
const GEMINI_HTTP_TIMEOUT_MS = 900000; // 15 minutes
const STREAM_LOG_INTERVAL_MS = 4000;
const THINKING_LOG_INTERVAL_MS = 8000;
const DEFAULT_THINKING_BUDGET = 1024;

// Models that rejected optional config fields (thinkingConfig / mediaResolution) this session
const modelsWithoutThinkingConfig = new Set<string>();
const modelsWithoutMediaResolution = new Set<string>();

class StreamTimeoutError extends Error {
  constructor(
    message: string,
    public readonly phase: 'first-chunk' | 'idle-chunk'
  ) {
    super(message);
    this.name = 'StreamTimeoutError';
  }
}

async function raceWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  phase: 'first-chunk' | 'idle-chunk',
  label: string,
  signal?: AbortSignal
): Promise<T> {
  if (signal?.aborted) {
    throw new Error('Cancelled by user.');
  }

  let timer: NodeJS.Timeout | undefined;
  let onAbort: (() => void) | undefined;

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new StreamTimeoutError(label, phase));
    }, timeoutMs);
    if (signal) {
      onAbort = () => reject(new Error('Cancelled by user.'));
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
    if (signal && onAbort) signal.removeEventListener('abort', onAbort);
  }
}

// Session cache of models that returned hard 429 quota-0 (cleared if API key changes)
const sessionBlockedModels = new Set<string>();
let sessionBlockedKeyFingerprint = '';

function syncSessionCacheForKey(apiKey: string) {
  const fp = apiKey.trim().slice(-8);
  if (fp && fp !== sessionBlockedKeyFingerprint) {
    sessionBlockedModels.clear();
    sessionBlockedKeyFingerprint = fp;
  }
}

function markModelBlockedForSession(model: string, reason: string, log?: MediaLogFn) {
  const key = cleanModelId(model).toLowerCase();
  if (!sessionBlockedModels.has(key)) {
    sessionBlockedModels.add(key);
    log?.('warn', `Caching ${model} as unavailable (${reason}) for the rest of this session.`);
  }
}

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: GEMINI_HTTP_TIMEOUT_MS,
    },
  });
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Cancelled by user.'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Cancelled by user.'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new Error('Cancelled by user.');
}

function cleanModelId(raw: string): string {
  return raw.trim().replace(/^models\//, '');
}

function parseVersionTuple(id: string): [number, number, number] {
  const m = id.match(/gemini-(\d+)(?:\.(\d+))?(?:\.(\d+))?/i);
  if (!m) return [0, 0, 0];
  return [Number(m[1] || 0), Number(m[2] || 0), Number(m[3] || 0)];
}

/**
 * Capability priority tier:
 * 1 = Paid / Flagship (-pro / -ultra / helium / neon, excluding -lite)
 * 2 = Standard / Fast (-flash, excluding -lite)
 * 3 = Free / Lite fallback (-flash-lite or other generateContent models)
 */
function getModelPriority(id: string): 1 | 2 | 3 {
  const lower = id.toLowerCase();
  const isLite = lower.includes('lite');
  if (
    !isLite &&
    (/(?:^|-)pro(?:-|$)/.test(lower) ||
      /(?:^|-)ultra(?:-|$)/.test(lower) ||
      lower.includes('helium') ||
      lower.includes('neon'))
  ) {
    return 1;
  }
  if (!isLite && /(?:^|-)flash(?:-|$)/.test(lower)) {
    return 2;
  }
  return 3;
}

function isPreReleaseOrPinned(id: string): boolean {
  return /(preview|exp|experimental|-\d{2}-\d{2}|-\d{3,}$)/i.test(id);
}

function rankModelsByCapability(models: string[]): string[] {
  return [...models].sort((a, b) => {
    const pA = getModelPriority(a);
    const pB = getModelPriority(b);
    if (pA !== pB) return pA - pB;

    const vA = parseVersionTuple(a);
    const vB = parseVersionTuple(b);
    for (let i = 0; i < 3; i++) {
      if (vA[i] !== vB[i]) return vB[i] - vA[i];
    }

    const preA = isPreReleaseOrPinned(a) ? 1 : 0;
    const preB = isPreReleaseOrPinned(b) ? 1 : 0;
    if (preA !== preB) return preA - preB;

    if (a.length !== b.length) return a.length - b.length;
    return b.localeCompare(a, undefined, { numeric: true, sensitivity: 'base' });
  });
}

function stripRedundantLatestAliases(models: string[]): string[] {
  const hasConcreteVersion = (id: string) => /-\d+(?:\.\d+)?/.test(id);
  const concrete = models.filter((m) => !m.toLowerCase().endsWith('-latest') && hasConcreteVersion(m));

  const hasConcretePro = concrete.some((m) => getModelPriority(m) === 1);
  const hasConcreteFlash = concrete.some((m) => getModelPriority(m) === 2);
  const hasConcreteLite = concrete.some((m) => m.toLowerCase().includes('lite'));

  return models.filter((m) => {
    const lower = m.toLowerCase();
    if (!lower.endsWith('-latest')) return true;
    if (lower.includes('lite')) return !hasConcreteLite;
    if (getModelPriority(lower) === 1) return !hasConcretePro;
    if (getModelPriority(lower) === 2) return !hasConcreteFlash;
    return concrete.length === 0;
  });
}

interface GeminiErrorInfo {
  status: number | null;
  message: string;
  isAuthError: boolean;
  isZeroQuota: boolean;
  isAccessDeniedOrNotFound: boolean;
  isStreamTruncation: boolean;
  isTransientNetwork: boolean;
  isTransientOverload: boolean;
  shortLabel: string;
}

function classifyGeminiError(err: unknown, userAborted = false): GeminiErrorInfo {
  const anyErr = err as {
    status?: number;
    code?: number | string;
    message?: string;
    cause?: { code?: string; message?: string };
  } | null;
  const causeMsg = anyErr?.cause ? ` ${anyErr.cause.code ?? ''} ${anyErr.cause.message ?? ''}` : '';
  const message = `${anyErr?.message || String(err)}${causeMsg}`.trim();
  const lower = message.toLowerCase();

  let status: number | null =
    typeof anyErr?.status === 'number'
      ? anyErr.status
      : typeof anyErr?.code === 'number'
        ? anyErr.code
        : null;

  if (status === null) {
    const match = message.match(/\b(400|401|403|404|429|500|502|503|504)\b/);
    if (match) status = Number(match[1]);
  }

  const isAuthError =
    status === 401 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key');

  const isZeroQuota =
    (status === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) &&
    (lower.includes('limit: 0') ||
      lower.includes('limit:0') ||
      lower.includes('quota_limit_zero') ||
      (lower.includes('free_tier_requests') && lower.includes(' 0')) ||
      lower.includes('not available on the free tier') ||
      lower.includes('billing'));

  const isAccessDeniedOrNotFound =
    status === 403 ||
    status === 404 ||
    lower.includes('permission_denied') ||
    lower.includes('not_found') ||
    lower.includes('is not found') ||
    lower.includes('does not have access') ||
    lower.includes('not supported for generatecontent');

  const isStreamTruncation =
    !isAuthError &&
    !userAborted &&
    (lower.includes('incomplete json segment') ||
      lower.includes('unexpected end of json') ||
      lower.includes('terminated') ||
      lower.includes('premature close') ||
      lower.includes('aborted') ||
      lower.includes('stream ended'));

  const isTransientNetwork =
    !isAuthError &&
    (lower.includes('fetch failed') ||
      lower.includes('und_err_') ||
      lower.includes('etimedout') ||
      lower.includes('econnreset') ||
      lower.includes('econnrefused') ||
      lower.includes('socket hang up') ||
      lower.includes('headers timeout') ||
      lower.includes('body timeout') ||
      lower.includes('network error'));

  const isTransientOverload =
    !isZeroQuota &&
    !isAuthError &&
    (isStreamTruncation ||
      isTransientNetwork ||
      status === 503 ||
      status === 502 ||
      status === 504 ||
      status === 429 ||
      lower.includes('unavailable') ||
      lower.includes('high demand') ||
      lower.includes('overloaded') ||
      lower.includes('resource_exhausted') ||
      lower.includes('rate limit') ||
      lower.includes('temporarily'));

  let shortLabel = 'error';
  if (lower.includes('incomplete json segment')) shortLabel = 'Incomplete JSON segment';
  else if (lower.includes('unexpected end of json')) shortLabel = 'Unexpected end of JSON';
  else if (isStreamTruncation) shortLabel = 'stream truncated';
  else if (lower.includes('und_err_headers_timeout')) shortLabel = 'UND_ERR_HEADERS_TIMEOUT';
  else if (isTransientNetwork) shortLabel = 'network timeout/reset';
  else if (status === 503 || lower.includes('unavailable')) shortLabel = '503 UNAVAILABLE';
  else if (isZeroQuota) shortLabel = '429 quota-0';
  else if (status === 429 || lower.includes('resource_exhausted')) shortLabel = '429 RESOURCE_EXHAUSTED';
  else if (status === 404) shortLabel = '404 NOT_FOUND';
  else if (status === 403) shortLabel = '403 FORBIDDEN';
  else if (status) shortLabel = `HTTP ${status}`;

  return {
    status,
    message,
    isAuthError,
    isZeroQuota,
    isAccessDeniedOrNotFound,
    isStreamTruncation,
    isTransientNetwork,
    isTransientOverload,
    shortLabel,
  };
}

async function fetchCompatibleGeminiModels(ai: GoogleGenAI): Promise<string[]> {
  const pager = await ai.models.list();
  const collected = new Set<string>();

  for await (const item of pager) {
    const rawName = item.name?.trim();
    if (!rawName) continue;
    const id = cleanModelId(rawName);
    if (!id.toLowerCase().startsWith('gemini')) continue;
    if (EXCLUDED_MODEL_REGEX.test(id)) continue;
    if (DEPRECATED_MODEL_SET.has(id.toLowerCase())) continue;

    const actions = item.supportedActions;
    if (Array.isArray(actions) && actions.length > 0 && !actions.includes('generateContent')) {
      continue;
    }

    collected.add(id);
  }

  const withoutRedundantLatest = stripRedundantLatestAliases(Array.from(collected));
  return rankModelsByCapability(withoutRedundantLatest);
}

export async function listGeminiModels(apiKey: string): Promise<GeminiModelsListResult> {
  const key = apiKey.trim();
  if (!key) {
    return {
      ok: false,
      models: [],
      message: 'Enter or save a Gemini API key first to fetch available models.',
    };
  }

  try {
    const ai = createGeminiClient(key);
    const models = await fetchCompatibleGeminiModels(ai);

    if (models.length === 0) {
      return {
        ok: true,
        models: [],
        message: 'Connected, but no video-compatible generateContent Gemini models were returned.',
      };
    }

    return {
      ok: true,
      models,
      message: `Found ${models.length} compatible model(s).`,
    };
  } catch (err) {
    return {
      ok: false,
      models: [],
      message: `Failed to list Gemini models: ${(err as Error).message}`,
    };
  }
}

export async function detectBestGeminiModel(apiKey: string): Promise<GeminiTierDetectionResult> {
  const key = apiKey.trim();
  if (!key) {
    return {
      ok: false,
      tier: null,
      tierLabel: null,
      recommendedModel: null,
      fallbackChain: [],
      availableModels: [],
      message: 'Enter a Gemini API key to detect your tier and best model.',
    };
  }

  syncSessionCacheForKey(key);
  const ai = createGeminiClient(key);
  let availableModels: string[] = [];

  try {
    availableModels = await fetchCompatibleGeminiModels(ai);
  } catch (err) {
    const info = classifyGeminiError(err);
    return {
      ok: false,
      tier: null,
      tierLabel: null,
      recommendedModel: null,
      fallbackChain: [],
      availableModels: [],
      message: info.isAuthError
        ? 'Invalid Gemini API key. Double-check the key and try again.'
        : `Could not query Gemini models: ${info.message}`,
    };
  }

  if (availableModels.length === 0) {
    return {
      ok: false,
      tier: null,
      tierLabel: null,
      recommendedModel: null,
      fallbackChain: [],
      availableModels: [],
      message: 'No video-compatible generateContent Gemini models found for this API key.',
    };
  }

  const tier1 = availableModels.filter((m) => getModelPriority(m) === 1);
  const tier2 = availableModels.filter((m) => getModelPriority(m) === 2);
  const tier3 = availableModels.filter((m) => getModelPriority(m) === 3);

  // Probe top candidates cleanly in descending capability order to find working primary + flash/lite fallbacks
  const probeQueue = Array.from(
    new Set([...tier1.slice(0, 3), ...tier2.slice(0, 3), ...tier3.slice(0, 2)])
  );

  const workingTier1: string[] = [];
  const workingTier2: string[] = [];
  const workingTier3: string[] = [];
  const hardFailed = new Set<string>();
  let lastErrorMsg = '';

  for (const candidate of probeQueue) {
    const prio = getModelPriority(candidate);
    // Keep probing until we have at least one working flagship (if attempted) AND one working flash fallback
    if (prio === 1 && workingTier1.length >= 1) continue;
    if (prio === 2 && workingTier2.length >= 1) continue;
    if (prio === 3 && (workingTier1.length > 0 || workingTier2.length > 0 || workingTier3.length >= 1)) {
      continue;
    }

    try {
      await ai.models.generateContent({
        model: candidate,
        contents: 'ok',
        config: {
          maxOutputTokens: 1,
        },
      });
      if (prio === 1) workingTier1.push(candidate);
      else if (prio === 2) workingTier2.push(candidate);
      else workingTier3.push(candidate);
    } catch (err) {
      const info = classifyGeminiError(err);
      lastErrorMsg = `${candidate}: ${info.shortLabel}`;
      if (info.isAuthError) {
        return {
          ok: false,
          tier: null,
          tierLabel: null,
          recommendedModel: null,
          fallbackChain: [],
          availableModels,
          message: 'Invalid Gemini API key. Double-check the key and try again.',
        };
      }
      if (info.isAccessDeniedOrNotFound || info.isZeroQuota) {
        hardFailed.add(candidate);
        if (info.isZeroQuota) {
          markModelBlockedForSession(candidate, '429 quota-0');
        }
      }
    }
  }

  const verifiedChain = [...workingTier1, ...workingTier2, ...workingTier3];
  if (verifiedChain.length === 0) {
    const fallbackCandidate = tier2[0] || tier3[0] || tier1[0] || DEFAULT_GEMINI_MODEL;
    const chain = availableModels.filter((m) => !hardFailed.has(m)).slice(0, 5);
    return {
      ok: false,
      tier: null,
      tierLabel: null,
      recommendedModel: fallbackCandidate,
      fallbackChain: chain.length > 0 ? chain : [fallbackCandidate],
      availableModels,
      message: `All probes failed (${lastErrorMsg || 'unavailable'}). You can retry or pick a model manually.`,
    };
  }

  const winner = verifiedChain[0];
  const winningPriority = getModelPriority(winner);
  const tier: GeminiTier = winningPriority === 1 ? 'paid-pro' : 'free-standard';
  const tierLabel = tier === 'paid-pro' ? 'Paid / Pro Tier' : 'Free / Standard Tier';

  const extras = availableModels.filter(
    (m) => !verifiedChain.includes(m) && !hardFailed.has(m)
  );
  const fallbackChain = [...verifiedChain, ...extras].slice(0, 6);

  return {
    ok: true,
    tier,
    tierLabel,
    recommendedModel: winner,
    fallbackChain,
    availableModels,
    message: `${tierLabel} — Auto-selected: ${winner}`,
  };
}

function dedupeModels(models: Array<string | undefined | null>, includeBlocked = false): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of models) {
    if (!m) continue;
    const cleaned = cleanModelId(m);
    if (!cleaned || EXCLUDED_MODEL_REGEX.test(cleaned) || seen.has(cleaned)) continue;
    if (!includeBlocked && sessionBlockedModels.has(cleaned.toLowerCase())) continue;
    seen.add(cleaned);
    out.push(cleaned);
  }
  return out;
}

function buildContactSheetParts(contactSheets: ContactSheetAsset[]): Part[] {
  const parts: Part[] = [];
  for (const sheet of contactSheets) {
    parts.push({
      text: `Contact Sheet #${sheet.index} covering ${sheet.timeRangeLabel} (frames at ${sheet.timestamps.map((t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`).join(', ')}, read left-to-right, top-to-bottom):`,
    });
    const base64Data = sheet.base64DataUrl.includes(',')
      ? sheet.base64DataUrl.split(',')[1]
      : sheet.base64DataUrl;
    parts.push({
      inlineData: {
        data: base64Data,
        mimeType: 'image/jpeg',
      },
    });
  }
  return parts;
}

function isUnsupportedFieldError(message: string, fieldHint: string): boolean {
  const lower = message.toLowerCase();
  return (
    (lower.includes('400') || lower.includes('invalid') || lower.includes('unknown') || lower.includes('not support')) &&
    lower.includes(fieldHint.toLowerCase())
  );
}

function isDirectUrlRejectedError(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message || err).toLowerCase();
  return (
    msg.includes('url') ||
    msg.includes('youtube') ||
    msg.includes('private') ||
    msg.includes('unlisted') ||
    msg.includes('video/*') ||
    msg.includes('unsupported mime') ||
    msg.includes('cannot access') ||
    msg.includes('invalid file') ||
    msg.includes('file_uri') ||
    msg.includes('failed to fetch') ||
    (msg.includes('400') && msg.includes('file'))
  );
}

async function generateWithRetryAndFallback(params: {
  ai: GoogleGenAI;
  candidates: string[];
  stageLabel: string;
  buildRequest: (model: string) => GenerateContentParameters;
  signal?: AbortSignal;
  log?: MediaLogFn;
  onModelActive?: (model: string) => void;
}): Promise<{ text: string; usedModel: string }> {
  const { ai, candidates, stageLabel, buildRequest, signal, log, onModelActive } = params;
  const activeCandidates = candidates.filter((m) => !sessionBlockedModels.has(m.toLowerCase()));
  const queue = activeCandidates.length > 0 ? activeCandidates : candidates;

  let lastError: Error | null = null;
  let sawStreamTruncation = false;

  for (let cIdx = 0; cIdx < queue.length; cIdx++) {
    const model = queue[cIdx];
    const hasNextFallback = cIdx < queue.length - 1;
    let streamDropsOnModel = 0;
    const maxTransientRetries = hasNextFallback ? 1 : RETRY_DELAYS_MS.length;

    onModelActive?.(model);

    for (let attempt = 0; attempt <= maxTransientRetries; attempt++) {
      throwIfAborted(signal);
      let receivedChars = 0;
      let sawAnyChunk = false;
      const attemptAbort = new AbortController();
      const onParentAbort = () => attemptAbort.abort();
      signal?.addEventListener('abort', onParentAbort, { once: true });

      let iterator: AsyncIterator<{
        text?: string;
        usageMetadata?: unknown;
        candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
      }> | null = null;

      try {
        if (attempt > 0) {
          log?.('info', `${stageLabel}: retry ${attempt}/${maxTransientRetries} on ${model}...`);
        }

        const baseReq = buildRequest(model);
        const baseConfig: Record<string, unknown> = { ...(baseReq.config || {}) };
        if (modelsWithoutThinkingConfig.has(model.toLowerCase())) {
          delete baseConfig.thinkingConfig;
        }
        if (modelsWithoutMediaResolution.has(model.toLowerCase())) {
          delete baseConfig.mediaResolution;
        }

        const req: GenerateContentParameters = {
          ...baseReq,
          config: {
            ...baseConfig,
            abortSignal: attemptAbort.signal,
          },
        };

        const stream = await raceWithTimeout(
          ai.models.generateContentStream(req),
          FIRST_CHUNK_TIMEOUT_MS,
          'first-chunk',
          `No response from ${model} after ${Math.round(FIRST_CHUNK_TIMEOUT_MS / 1000)}s`,
          signal
        );

        iterator = stream[Symbol.asyncIterator]();
        let fullText = '';
        let lastLogTime = Date.now();
        let lastThinkingLogTime = 0;
        let lastLoggedChars = 0;

        while (true) {
          throwIfAborted(signal);
          // Count ANY incoming chunk (thinking tokens, usage metadata, or text) as proof of life!
          const timeoutMs = sawAnyChunk ? IDLE_CHUNK_TIMEOUT_MS : FIRST_CHUNK_TIMEOUT_MS;
          const phase = sawAnyChunk ? 'idle-chunk' : 'first-chunk';
          const timeoutMsg = sawAnyChunk
            ? `Stream idle on ${model} for ${Math.round(IDLE_CHUNK_TIMEOUT_MS / 1000)}s`
            : `No response from ${model} after ${Math.round(FIRST_CHUNK_TIMEOUT_MS / 1000)}s`;

          const step = await raceWithTimeout(iterator.next(), timeoutMs, phase, timeoutMsg, signal);
          if (step.done) break;

          const chunk = step.value;
          const parts = chunk?.candidates?.[0]?.content?.parts;
          const hasThoughtPart = Array.isArray(parts) && parts.some((p) => Boolean(p?.thought));
          const hasAnyPart = Array.isArray(parts) && parts.length > 0;
          const hasUsage = Boolean(chunk?.usageMetadata);
          const partText = chunk?.text;

          if (partText || hasThoughtPart || hasAnyPart || hasUsage) {
            sawAnyChunk = true;
          }

          if (partText) {
            fullText += partText;
            receivedChars = fullText.length;
          }

          const now = Date.now();
          if (
            hasThoughtPart &&
            receivedChars === 0 &&
            now - lastThinkingLogTime >= THINKING_LOG_INTERVAL_MS
          ) {
            lastThinkingLogTime = now;
            log?.('info', `${stageLabel} thinking (${model})...`);
          } else if (
            fullText.length > lastLoggedChars &&
            now - lastLogTime >= STREAM_LOG_INTERVAL_MS
          ) {
            lastLogTime = now;
            lastLoggedChars = fullText.length;
            log?.(
              'info',
              `${stageLabel} streaming (${model})... (${fullText.length.toLocaleString()} chars received)`
            );
          }
        }

        return { text: fullText.trim(), usedModel: model };
      } catch (err) {
        attemptAbort.abort();
        if (iterator && typeof iterator.return === 'function') {
          void iterator.return().catch(() => {});
        }

        if (signal?.aborted) {
          throw new Error('Cancelled by user.');
        }

        const rawMsg = String((err as { message?: string })?.message || err);

        // If a model does not support thinkingConfig or mediaResolution, strip it and retry immediately
        if (
          !modelsWithoutThinkingConfig.has(model.toLowerCase()) &&
          isUnsupportedFieldError(rawMsg, 'thinking')
        ) {
          modelsWithoutThinkingConfig.add(model.toLowerCase());
          log?.('info', `${stageLabel}: ${model} does not support thinkingConfig — retrying without it.`);
          attempt -= 1;
          continue;
        }
        if (
          !modelsWithoutMediaResolution.has(model.toLowerCase()) &&
          (isUnsupportedFieldError(rawMsg, 'mediaresolution') ||
            isUnsupportedFieldError(rawMsg, 'media_resolution'))
        ) {
          modelsWithoutMediaResolution.add(model.toLowerCase());
          log?.('info', `${stageLabel}: ${model} does not support mediaResolution — retrying without it.`);
          attempt -= 1;
          continue;
        }

        // First-chunk 120s timeout → fail fast to next fallback model
        if (err instanceof StreamTimeoutError && err.phase === 'first-chunk') {
          lastError = err;
          if (hasNextFallback) {
            const nextModel = queue[cIdx + 1];
            log?.(
              'warn',
              `No response from ${model} after ${Math.round(FIRST_CHUNK_TIMEOUT_MS / 1000)}s. Switching immediately to ${nextModel}...`
            );
            break;
          }
          throw err;
        }

        // Idle-chunk 60s timeout after chunks started → treat as mid-stream truncation
        const info =
          err instanceof StreamTimeoutError
            ? {
                status: null,
                message: err.message,
                isAuthError: false,
                isZeroQuota: false,
                isAccessDeniedOrNotFound: false,
                isStreamTruncation: true,
                isTransientNetwork: true,
                isTransientOverload: true,
                shortLabel: `${Math.round(IDLE_CHUNK_TIMEOUT_MS / 1000)}s idle timeout`,
              }
            : classifyGeminiError(err, Boolean(signal?.aborted));
        lastError = err instanceof Error ? err : new Error(info.message);

        if (info.isAuthError) {
          throw lastError;
        }

        // Permanent access / 404 / zero-quota → cache quota-0 for session & skip straight to fallback
        if (info.isAccessDeniedOrNotFound || info.isZeroQuota) {
          if (info.isZeroQuota) {
            markModelBlockedForSession(model, '429 quota-0', log);
          }
          if (hasNextFallback) {
            const nextModel = queue[cIdx + 1];
            log?.(
              'warn',
              `${stageLabel}: ${model} returned ${info.shortLabel}. Switching to fallback ${nextModel}...`
            );
            break;
          }
          throw lastError;
        }

        // Mid-stream truncation / JSON segment error / idle timeout
        if (info.isStreamTruncation) {
          sawStreamTruncation = true;
          streamDropsOnModel += 1;
          log?.(
            'warn',
            `${stageLabel} stream dropped after ${receivedChars.toLocaleString()} chars on ${model} (${info.shortLabel}).`
          );

          // Fail fast when 0 chars were received and another healthy model exists
          if (receivedChars === 0 && hasNextFallback) {
            const nextModel = queue[cIdx + 1];
            log?.(
              'warn',
              `${stageLabel}: 0 chars received from ${model}. Skipping retry and switching straight to ${nextModel}...`
            );
            break;
          }

          if (streamDropsOnModel < 2) {
            log?.(
              'warn',
              `${stageLabel}: retrying stream on ${model} once in ${Math.round(STREAM_RETRY_DELAY_MS / 1000)}s...`
            );
            await sleep(STREAM_RETRY_DELAY_MS, signal);
            continue;
          }

          if (hasNextFallback) {
            const nextModel = queue[cIdx + 1];
            log?.(
              'warn',
              `${stageLabel}: ${model} stream dropped twice. Switching directly to fallback ${nextModel}...`
            );
            break;
          }
          throw lastError;
        }

        // Transient 503 UNAVAILABLE, rate-limit 429, or network timeout/reset
        if (info.isTransientOverload && attempt < maxTransientRetries) {
          const delayMs = hasNextFallback
            ? FALLBACK_503_RETRY_DELAY_MS
            : RETRY_DELAYS_MS[attempt] ?? RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1];
          const reason = info.isTransientNetwork ? info.shortLabel : `${info.shortLabel} (high demand)`;
          log?.(
            'warn',
            `${stageLabel}: ${model} hit ${reason}. Retry ${attempt + 1}/${maxTransientRetries} in ${Math.round(delayMs / 1000)}s...`
          );
          await sleep(delayMs, signal);
          continue;
        }

        if (info.isTransientOverload && hasNextFallback) {
          const nextModel = queue[cIdx + 1];
          log?.(
            'warn',
            `${stageLabel}: ${model} exhausted retries (${info.shortLabel}). Switching to fallback ${nextModel}...`
          );
          break;
        }

        throw lastError;
      } finally {
        signal?.removeEventListener('abort', onParentAbort);
      }
    }
  }

  // Final safety fallback: if streaming kept breaking with truncation/JSON errors, try one direct generateContent call
  if (sawStreamTruncation) {
    throwIfAborted(signal);
    const healthyPool = queue.filter((m) => !sessionBlockedModels.has(m.toLowerCase()));
    const directCandidate =
      healthyPool.find((m) => getModelPriority(m) === 2) ||
      healthyPool[0] ||
      DEFAULT_GEMINI_MODEL;

    onModelActive?.(directCandidate);
    log?.(
      'warn',
      `${stageLabel}: all streaming attempts failed with truncation errors. Attempting final direct generateContent() call on ${directCandidate}...`
    );
    try {
      const baseReq = buildRequest(directCandidate);
      const baseConfig: Record<string, unknown> = { ...(baseReq.config || {}) };
      if (modelsWithoutThinkingConfig.has(directCandidate.toLowerCase())) {
        delete baseConfig.thinkingConfig;
      }
      if (modelsWithoutMediaResolution.has(directCandidate.toLowerCase())) {
        delete baseConfig.mediaResolution;
      }
      const directRes = await ai.models.generateContent({ ...baseReq, config: baseConfig });
      const directText = (directRes.text ?? '').trim();
      if (directText) {
        log?.('success', `${stageLabel}: direct generateContent() succeeded via ${directCandidate}.`);
        return { text: directText, usedModel: directCandidate };
      }
    } catch (directErr) {
      if (signal?.aborted) throw new Error('Cancelled by user.');
      const directInfo = classifyGeminiError(directErr, false);
      if (directInfo.isZeroQuota) {
        markModelBlockedForSession(directCandidate, '429 quota-0', log);
      }
      lastError = directErr instanceof Error ? directErr : new Error(directInfo.message);
    }
  }

  throw lastError || new Error(`${stageLabel}: All Gemini models in fallback chain failed.`);
}

export async function runGeminiTwoStage(params: {
  apiKey: string;
  model: GeminiModel;
  analysisMode: GeminiAnalysisMode;
  fallbackChain?: string[];
  youtubeUrl: string;
  durationSec: number;
  videoPath?: string;
  contactSheets?: ContactSheetAsset[];
  telemetrySummary: string;
  stage1Prompt: string;
  stage2Prompt: string;
  signal: AbortSignal;
  log: MediaLogFn;
  onModelSwitch?: (stage: 1 | 2, model: string) => void;
  onStage1Complete: (blueprint: string, usedModel: string) => void;
  onRequestContactSheets?: () => Promise<{
    contactSheets: ContactSheetAsset[];
    telemetrySummary: string;
  }>;
}): Promise<{ blueprint: string; skillMarkdown: string; usedModel: string }> {
  const {
    apiKey,
    model,
    analysisMode,
    fallbackChain,
    youtubeUrl,
    durationSec,
    videoPath,
    contactSheets: initialContactSheets,
    telemetrySummary: initialTelemetrySummary,
    stage1Prompt,
    stage2Prompt,
    signal,
    log,
    onModelSwitch,
    onStage1Complete,
    onRequestContactSheets,
  } = params;

  if (!apiKey.trim()) {
    throw new Error('Gemini API key is missing. Add your key in Settings before running analysis.');
  }

  syncSessionCacheForKey(apiKey);
  const primaryModel = cleanModelId(model || DEFAULT_GEMINI_MODEL) || DEFAULT_GEMINI_MODEL;
  const stage1Candidates = dedupeModels([primaryModel, ...(fallbackChain || []), DEFAULT_GEMINI_MODEL]);
  const ai = createGeminiClient(apiKey);
  let uploadedFile: GenAIFile | null = null;

  try {
    throwIfAborted(signal);
    let stage1: { text: string; usedModel: string };

    const runContactSheetStage1 = async (
      sheets: ContactSheetAsset[],
      summary: string
    ) => {
      log(
        'info',
        `Fast Contact-Sheet mode: streaming Stage 1 with ${sheets.length} 2x2 contact sheet(s) on ${stage1Candidates[0]} (no MP4 upload)...`
      );
      const sheetParts = buildContactSheetParts(sheets);
      return generateWithRetryAndFallback({
        ai,
        candidates: stage1Candidates,
        stageLabel: 'Stage 1',
        signal,
        log,
        onModelActive: (active) => onModelSwitch?.(1, active),
        buildRequest: (candidateModel) => ({
          model: candidateModel,
          config: {
            systemInstruction: stage1Prompt,
            temperature: 0.25,
            thinkingConfig: { thinkingBudget: DEFAULT_THINKING_BUDGET },
          },
          contents: [
            {
              role: 'user',
              parts: [
                ...sheetParts,
                {
                  text:
                    `Analyze this single video using the attached timestamped 2x2 keyframe contact sheets, transcript, and measured ffmpeg/ffprobe telemetry below. ` +
                    `Transparently state that visual inspection used sampled contact sheets + telemetry (not continuous native audio/video) and never fabricate unverified metrics. Output the complete 13-phase Single-Video Style Blueprint.\n\n` +
                    summary,
                },
              ],
            },
          ],
        }),
      });
    };

    if (analysisMode === 'contact-sheets') {
      const sheets = initialContactSheets || [];
      stage1 = await runContactSheetStage1(sheets, initialTelemetrySummary);
    } else if (analysisMode === 'youtube-url') {
      log(
        'info',
        `Direct YouTube URL mode: streaming Stage 1 directly from YouTube URL on ${stage1Candidates[0]} (no download/upload)...`
      );
      try {
        stage1 = await generateWithRetryAndFallback({
          ai,
          candidates: stage1Candidates,
          stageLabel: 'Stage 1',
          signal,
          log,
          onModelActive: (active) => onModelSwitch?.(1, active),
          buildRequest: (candidateModel) => ({
            model: candidateModel,
            config: {
              systemInstruction: stage1Prompt,
              temperature: 0.25,
              mediaResolution: MediaResolution.MEDIA_RESOLUTION_LOW,
              thinkingConfig: { thinkingBudget: DEFAULT_THINKING_BUDGET },
            },
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    fileData: {
                      fileUri: youtubeUrl,
                      mimeType: 'video/*',
                    },
                  },
                  {
                    text:
                      `Analyze this single YouTube video natively (inspect actual footage, motion, cuts, transitions, typography, and audio track) alongside the metadata and transcript below. Output the complete 13-phase Single-Video Style Blueprint.\n\n` +
                      initialTelemetrySummary,
                  },
                ],
              },
            ],
          }),
        });
      } catch (urlErr) {
        if (signal?.aborted) throw new Error('Cancelled by user.');
        if (onRequestContactSheets && isDirectUrlRejectedError(urlErr)) {
          log(
            'warn',
            `Direct YouTube URL rejected by API (${(urlErr as Error).message}). Falling back automatically to Fast Contact-Sheet mode...`
          );
          const fallbackBundle = await onRequestContactSheets();
          stage1 = await runContactSheetStage1(
            fallbackBundle.contactSheets,
            fallbackBundle.telemetrySummary
          );
        } else {
          throw urlErr;
        }
      }
    } else {
      // Full Uploaded Video mode (File API MP4 upload, MEDIA_RESOLUTION_LOW for videos > 5 min)
      if (!videoPath) {
        throw new Error('Local MP4 videoPath is required for Full Uploaded Video mode.');
      }

      log('info', `Uploading MP4 to Gemini File API (${primaryModel})...`);

      uploadedFile = await ai.files.upload({
        file: videoPath,
        config: { mimeType: 'video/mp4' },
      });

      if (!uploadedFile.name) {
        throw new Error('Gemini File API did not return a file handle name.');
      }

      const remoteName = uploadedFile.name;
      log('info', `Uploaded remote handle ${remoteName}. Waiting for video processing...`);

      let state = uploadedFile.state;
      const maxWaitMs = 10 * 60 * 1000;
      const start = Date.now();

      while (state === 'PROCESSING' || !state) {
        if (Date.now() - start > maxWaitMs) {
          throw new Error('Timed out waiting for Gemini File API to finish processing the video.');
        }
        await sleep(4000, signal);
        const fresh = await ai.files.get({ name: remoteName });
        uploadedFile = fresh;
        state = fresh.state;
        log('info', `Gemini video state: ${state ?? 'UNKNOWN'}...`);
      }

      if (state !== 'ACTIVE') {
        throw new Error(`Gemini File API video processing failed with state: ${state}`);
      }

      const fileUri = uploadedFile.uri;
      const mimeType = uploadedFile.mimeType || 'video/mp4';
      if (!fileUri) {
        throw new Error('Gemini File API returned an ACTIVE file without a URI.');
      }

      const useLowRes = durationSec > 300;
      log(
        'success',
        `Video active in Gemini File API${useLowRes ? ' (MEDIA_RESOLUTION_LOW for >5m video)' : ''}. Streaming Stage 1 on ${stage1Candidates[0]}...`
      );

      stage1 = await generateWithRetryAndFallback({
        ai,
        candidates: stage1Candidates,
        stageLabel: 'Stage 1',
        signal,
        log,
        onModelActive: (active) => onModelSwitch?.(1, active),
        buildRequest: (candidateModel) => ({
          model: candidateModel,
          config: {
            systemInstruction: stage1Prompt,
            temperature: 0.25,
            ...(useLowRes ? { mediaResolution: MediaResolution.MEDIA_RESOLUTION_LOW } : {}),
            thinkingConfig: { thinkingBudget: DEFAULT_THINKING_BUDGET },
          },
          contents: [
            {
              role: 'user',
              parts: [
                {
                  fileData: {
                    fileUri,
                    mimeType,
                  },
                },
                {
                  text:
                    `Analyze this single video natively (inspect actual footage, motion, cuts, transitions, typography, and audio track) alongside the measured telemetry below. Output the complete 13-phase Single-Video Style Blueprint.\n\n` +
                    initialTelemetrySummary,
                },
              ],
            },
          ],
        }),
      });
    }

    throwIfAborted(signal);
    const blueprint = stage1.text;
    if (!blueprint) {
      throw new Error('Gemini returned an empty Stage 1 Style Blueprint.');
    }

    log('success', `Stage 1 complete via ${stage1.usedModel} (${blueprint.split(/\s+/).length} words).`);
    onStage1Complete(blueprint, stage1.usedModel);

    // Stage 2: Prefer winning Stage 1 model, keeping full fallback chain
    const stage2Candidates = dedupeModels([stage1.usedModel, ...stage1Candidates]);
    log('info', `Streaming Stage 2 (Compiling standalone SKILL.md) on ${stage2Candidates[0]}...`);

    const stage2 = await generateWithRetryAndFallback({
      ai,
      candidates: stage2Candidates,
      stageLabel: 'Stage 2',
      signal,
      log,
      onModelActive: (active) => onModelSwitch?.(2, active),
      buildRequest: (candidateModel) => ({
        model: candidateModel,
        config: {
          systemInstruction: stage2Prompt,
          temperature: 0.2,
          thinkingConfig: { thinkingBudget: DEFAULT_THINKING_BUDGET },
        },
        contents: [
          {
            role: 'user',
            parts: [
              {
                text:
                  `Compile the following Stage 1 Single-Video Style Blueprint into a completely standalone, production-ready SKILL.md. ` +
                  `Output ONLY raw SKILL.md starting immediately with --- (zero preamble, zero outer markdown fences, zero references to the source video, zero placeholders).\n\n` +
                  `=== STAGE 1 SINGLE-VIDEO STYLE BLUEPRINT ===\n\n${blueprint}`,
              },
            ],
          },
        ],
      }),
    });

    throwIfAborted(signal);
    const skillMarkdown = stage2.text;
    if (!skillMarkdown) {
      throw new Error('Gemini returned an empty Stage 2 SKILL.md.');
    }

    log('success', `Stage 2 complete via ${stage2.usedModel} (${skillMarkdown.split(/\s+/).length} words).`);
    return { blueprint, skillMarkdown, usedModel: stage2.usedModel };
  } finally {
    if (uploadedFile?.name) {
      try {
        log('info', `Deleting remote Gemini file ${uploadedFile.name}...`);
        await ai.files.delete({ name: uploadedFile.name });
        log('success', 'Remote Gemini file deleted.');
      } catch (err) {
        log('warn', `Could not delete remote Gemini file: ${(err as Error).message}`);
      }
    }
  }
}

export async function runGeminiAutoFix(params: {
  apiKey: string;
  model: GeminiModel;
  fallbackChain?: string[];
  skillMarkdown: string;
  issuesSummary: string;
}): Promise<string> {
  syncSessionCacheForKey(params.apiKey);
  const primaryModel = cleanModelId(params.model || DEFAULT_GEMINI_MODEL) || DEFAULT_GEMINI_MODEL;
  const candidates = dedupeModels([primaryModel, ...(params.fallbackChain || []), DEFAULT_GEMINI_MODEL]);
  const ai = createGeminiClient(params.apiKey);

  const res = await generateWithRetryAndFallback({
    ai,
    candidates,
    stageLabel: 'Auto-Fix',
    buildRequest: (candidateModel) => ({
      model: candidateModel,
      config: {
        temperature: 0.15,
        systemInstruction:
          'You are a strict SKILL.md repair editor. Return ONLY the complete, corrected standalone SKILL.md starting directly on line 1 with ---. Remove all outer markdown code fences, fix YAML frontmatter so name matches ^[a-z0-9-]+$ and description is non-empty, and replace every placeholder token ([INSERT, TBD, TODO, etc.) with concrete operational style values consistent with the rest of the document. Preserve every section and rule.',
      },
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `Fix these validation issues in the SKILL.md below:\n${params.issuesSummary}\n\n=== CURRENT SKILL.MD ===\n${params.skillMarkdown}`,
            },
          ],
        },
      ],
    }),
  });

  return res.text;
}
