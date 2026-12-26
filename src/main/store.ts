import { app, safeStorage } from 'electron';
import fs from 'fs';
import path from 'path';
import {
  AppSettings,
  DEFAULT_GEMINI_MODEL,
  DEPRECATED_GEMINI_MODELS,
  GeminiAnalysisMode,
  GeminiTier,
  HistoryItem,
  SafeAppSettings,
  SettingsUpdate,
  YtDlpCookiesBrowser,
} from '../shared/types';

const VALID_COOKIES_BROWSERS = new Set<string>(['none', 'chrome', 'edge', 'firefox', 'brave']);

function normalizeCookiesBrowser(raw: unknown): YtDlpCookiesBrowser {
  if (typeof raw === 'string' && VALID_COOKIES_BROWSERS.has(raw)) {
    return raw as YtDlpCookiesBrowser;
  }
  return 'none';
}

function normalizeAnalysisMode(raw: unknown): GeminiAnalysisMode {
  if (raw === 'youtube-url' || raw === 'full-video' || raw === 'contact-sheets') {
    return raw;
  }
  return 'contact-sheets';
}

const DEPRECATED_MODEL_SET = new Set<string>(DEPRECATED_GEMINI_MODELS);

function normalizeGeminiModel(raw: unknown): { model: string; migrated: boolean } {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { model: DEFAULT_GEMINI_MODEL, migrated: Boolean(raw) };
  }
  const trimmed = raw.trim().replace(/^models\//, '');
  if (DEPRECATED_MODEL_SET.has(trimmed.toLowerCase())) {
    return { model: DEFAULT_GEMINI_MODEL, migrated: true };
  }
  return { model: trimmed, migrated: false };
}

interface PersistedSettings {
  provider: AppSettings['provider'];
  geminiApiKeyEnc: string;
  geminiModel: AppSettings['geminiModel'];
  geminiAnalysisMode: GeminiAnalysisMode;
  geminiModelLocked: boolean;
  detectedTier: GeminiTier | null;
  detectedTierLabel: string | null;
  fallbackChain: string[];
  localEndpoint: string;
  localModel: string;
  localApiKeyEnc: string;
  maxKeyframes: number;
  sceneThreshold: number;
  uniformIntervalSec: number;
  ytDlpCookiesBrowser: YtDlpCookiesBrowser;
  outputDir: string;
  keepTempFiles: boolean;
  hideSubscribePrompt: boolean;
  customPromptStage1: string | null;
  customPromptStage2: string | null;
}

const MAX_HISTORY = 200;

export function getAppDataDir(): string {
  const dir = path.join(app.getPath('appData'), 'StyleCloneStudio');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getBinDir(): string {
  const dir = path.join(getAppDataDir(), 'bin');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getDefaultOutputDir(): string {
  const dir = path.join(getAppDataDir(), 'outputs');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getTempBaseDir(): string {
  const dir = path.join(getAppDataDir(), 'tmp');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getSettingsPath(): string {
  return path.join(getAppDataDir(), 'settings.json');
}

function getHistoryPath(): string {
  return path.join(getAppDataDir(), 'history.json');
}

function isEncryptionAvailable(): boolean {
  try {
    return safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

function encryptSecret(plain: string): string {
  if (!plain) return '';
  if (isEncryptionAvailable()) {
    return 'enc:' + safeStorage.encryptString(plain).toString('base64');
  }
  return 'raw:' + Buffer.from(plain, 'utf8').toString('base64');
}

function decryptSecret(stored: string): string {
  if (!stored) return '';
  try {
    if (stored.startsWith('enc:')) {
      if (!isEncryptionAvailable()) return '';
      return safeStorage.decryptString(Buffer.from(stored.slice(4), 'base64'));
    }
    if (stored.startsWith('raw:')) {
      return Buffer.from(stored.slice(4), 'base64').toString('utf8');
    }
    return stored;
  } catch {
    return '';
  }
}

function maskKey(key: string): string {
  if (!key) return '';
  if (key.length <= 8) return '••••••••';
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}

function readPersistedSettings(): PersistedSettings {
  const defaults: PersistedSettings = {
    provider: 'gemini',
    geminiApiKeyEnc: '',
    geminiModel: DEFAULT_GEMINI_MODEL,
    geminiAnalysisMode: 'contact-sheets',
    geminiModelLocked: false,
    detectedTier: null,
    detectedTierLabel: null,
    fallbackChain: [],
    localEndpoint: 'http://localhost:11434/v1',
    localModel: 'qwen2.5-vl',
    localApiKeyEnc: '',
    maxKeyframes: 32,
    sceneThreshold: 0.25,
    uniformIntervalSec: 12,
    ytDlpCookiesBrowser: 'none',
    outputDir: getDefaultOutputDir(),
    keepTempFiles: false,
    hideSubscribePrompt: false,
    customPromptStage1: null,
    customPromptStage2: null,
  };

  const p = getSettingsPath();
  if (!fs.existsSync(p)) return defaults;

  try {
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8')) as Partial<PersistedSettings>;
    const { model: geminiModel, migrated } = normalizeGeminiModel(parsed.geminiModel);
    const merged: PersistedSettings = {
      ...defaults,
      ...parsed,
      geminiModel,
      outputDir: parsed.outputDir && parsed.outputDir.trim() ? parsed.outputDir : defaults.outputDir,
      maxKeyframes: clamp(Number(parsed.maxKeyframes ?? defaults.maxKeyframes), 8, 96),
      sceneThreshold: clamp(Number(parsed.sceneThreshold ?? defaults.sceneThreshold), 0.1, 0.8),
      uniformIntervalSec: clamp(Number(parsed.uniformIntervalSec ?? defaults.uniformIntervalSec), 2, 120),
    };

    // Persist automatic migration from deprecated models so existing configs stay updated
    if (migrated) {
      try {
        fs.writeFileSync(p, JSON.stringify(merged, null, 2), 'utf8');
      } catch {
        // Non-fatal: in-memory migrated value is still used
      }
    }

    return merged;
  } catch {
    return defaults;
  }
}

function clamp(v: number, min: number, max: number): number {
  if (Number.isNaN(v)) return min;
  return Math.max(min, Math.min(max, v));
}

export function loadSettings(): AppSettings {
  const p = readPersistedSettings();
  return {
    provider: p.provider === 'local' ? 'local' : 'gemini',
    geminiApiKey: decryptSecret(p.geminiApiKeyEnc),
    geminiModel: normalizeGeminiModel(p.geminiModel).model,
    geminiAnalysisMode: normalizeAnalysisMode(p.geminiAnalysisMode),
    geminiModelLocked: Boolean(p.geminiModelLocked),
    detectedTier: p.detectedTier === 'paid-pro' || p.detectedTier === 'free-standard' ? p.detectedTier : null,
    detectedTierLabel: typeof p.detectedTierLabel === 'string' && p.detectedTierLabel.trim() ? p.detectedTierLabel.trim() : null,
    fallbackChain: Array.isArray(p.fallbackChain)
      ? p.fallbackChain
          .filter((m): m is string => typeof m === 'string' && Boolean(m.trim()))
          .map((m) => m.trim().replace(/^models\//, ''))
      : [],
    localEndpoint: p.localEndpoint || 'http://localhost:11434/v1',
    localModel: p.localModel || 'qwen2.5-vl',
    localApiKey: decryptSecret(p.localApiKeyEnc),
    maxKeyframes: p.maxKeyframes,
    sceneThreshold: p.sceneThreshold,
    uniformIntervalSec: p.uniformIntervalSec,
    ytDlpCookiesBrowser: normalizeCookiesBrowser(p.ytDlpCookiesBrowser),
    outputDir: p.outputDir,
    keepTempFiles: Boolean(p.keepTempFiles),
    hideSubscribePrompt: Boolean(p.hideSubscribePrompt),
    customPromptStage1: p.customPromptStage1 ?? null,
    customPromptStage2: p.customPromptStage2 ?? null,
  };
}

export function getSafeSettings(): SafeAppSettings {
  const s = loadSettings();
  return {
    provider: s.provider,
    geminiModel: s.geminiModel,
    geminiAnalysisMode: s.geminiAnalysisMode,
    geminiModelLocked: s.geminiModelLocked,
    detectedTier: s.detectedTier,
    detectedTierLabel: s.detectedTierLabel,
    fallbackChain: s.fallbackChain,
    localEndpoint: s.localEndpoint,
    localModel: s.localModel,
    maxKeyframes: s.maxKeyframes,
    sceneThreshold: s.sceneThreshold,
    uniformIntervalSec: s.uniformIntervalSec,
    ytDlpCookiesBrowser: s.ytDlpCookiesBrowser,
    outputDir: s.outputDir,
    keepTempFiles: s.keepTempFiles,
    hideSubscribePrompt: Boolean(s.hideSubscribePrompt),
    customPromptStage1: s.customPromptStage1,
    customPromptStage2: s.customPromptStage2,
    hasGeminiApiKey: Boolean(s.geminiApiKey),
    geminiApiKeyMasked: maskKey(s.geminiApiKey),
    hasLocalApiKey: Boolean(s.localApiKey),
    encryptionAvailable: isEncryptionAvailable(),
    defaultOutputDir: getDefaultOutputDir(),
    appDataDir: getAppDataDir(),
  };
}

export function saveSettings(update: SettingsUpdate): SafeAppSettings {
  const current = readPersistedSettings();
  const next: PersistedSettings = { ...current };

  if (update.provider === 'gemini' || update.provider === 'local') {
    next.provider = update.provider;
  }
  if (typeof update.geminiApiKey === 'string') {
    next.geminiApiKeyEnc = update.geminiApiKey.trim()
      ? encryptSecret(update.geminiApiKey.trim())
      : '';
  }
  if (typeof update.geminiModel === 'string') {
    next.geminiModel = normalizeGeminiModel(update.geminiModel).model;
  }
  if (update.geminiAnalysisMode !== undefined) {
    next.geminiAnalysisMode = normalizeAnalysisMode(update.geminiAnalysisMode);
  }
  if (typeof update.geminiModelLocked === 'boolean') {
    next.geminiModelLocked = update.geminiModelLocked;
  }
  if (update.detectedTier !== undefined) {
    next.detectedTier =
      update.detectedTier === 'paid-pro' || update.detectedTier === 'free-standard'
        ? update.detectedTier
        : null;
  }
  if (update.detectedTierLabel !== undefined) {
    next.detectedTierLabel =
      typeof update.detectedTierLabel === 'string' && update.detectedTierLabel.trim()
        ? update.detectedTierLabel.trim()
        : null;
  }
  if (Array.isArray(update.fallbackChain)) {
    next.fallbackChain = Array.from(
      new Set(
        update.fallbackChain
          .filter((m): m is string => typeof m === 'string' && Boolean(m.trim()))
          .map((m) => m.trim().replace(/^models\//, ''))
      )
    ).filter((m) => !DEPRECATED_MODEL_SET.has(m.toLowerCase()));
  }
  if (typeof update.localEndpoint === 'string') {
    next.localEndpoint = update.localEndpoint.trim().replace(/\/+$/, '') || 'http://localhost:11434/v1';
  }
  if (typeof update.localModel === 'string') {
    next.localModel = update.localModel.trim() || 'qwen2.5-vl';
  }
  if (typeof update.localApiKey === 'string') {
    next.localApiKeyEnc = update.localApiKey.trim()
      ? encryptSecret(update.localApiKey.trim())
      : '';
  }
  if (typeof update.maxKeyframes === 'number') {
    next.maxKeyframes = clamp(Math.round(update.maxKeyframes), 8, 96);
  }
  if (typeof update.sceneThreshold === 'number') {
    next.sceneThreshold = clamp(Number(update.sceneThreshold.toFixed(2)), 0.1, 0.8);
  }
  if (typeof update.uniformIntervalSec === 'number') {
    next.uniformIntervalSec = clamp(Math.round(update.uniformIntervalSec), 2, 120);
  }
  if (update.ytDlpCookiesBrowser !== undefined) {
    next.ytDlpCookiesBrowser = normalizeCookiesBrowser(update.ytDlpCookiesBrowser);
  }
  if (typeof update.outputDir === 'string' && update.outputDir.trim()) {
    fs.mkdirSync(update.outputDir.trim(), { recursive: true });
    next.outputDir = update.outputDir.trim();
  }
  if (typeof update.keepTempFiles === 'boolean') {
    next.keepTempFiles = update.keepTempFiles;
  }
  if (typeof update.hideSubscribePrompt === 'boolean') {
    next.hideSubscribePrompt = update.hideSubscribePrompt;
  }
  if (update.customPromptStage1 !== undefined) {
    next.customPromptStage1 = update.customPromptStage1 && update.customPromptStage1.trim()
      ? update.customPromptStage1
      : null;
  }
  if (update.customPromptStage2 !== undefined) {
    next.customPromptStage2 = update.customPromptStage2 && update.customPromptStage2.trim()
      ? update.customPromptStage2
      : null;
  }

  fs.writeFileSync(getSettingsPath(), JSON.stringify(next, null, 2), 'utf8');
  return getSafeSettings();
}

export function loadHistory(): HistoryItem[] {
  const p = getHistoryPath();
  if (!fs.existsSync(p)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
    return Array.isArray(parsed) ? (parsed as HistoryItem[]) : [];
  } catch {
    return [];
  }
}

export function saveHistory(items: HistoryItem[]): void {
  fs.writeFileSync(getHistoryPath(), JSON.stringify(items.slice(0, MAX_HISTORY), null, 2), 'utf8');
}

export function addHistoryItem(item: HistoryItem): HistoryItem[] {
  const list = loadHistory().filter((x) => x.id !== item.id);
  const next = [item, ...list].slice(0, MAX_HISTORY);
  saveHistory(next);
  return next;
}

export function updateHistoryItem(item: HistoryItem): HistoryItem[] {
  const list = loadHistory();
  const idx = list.findIndex((x) => x.id === item.id);
  if (idx === -1) {
    return addHistoryItem(item);
  }
  list[idx] = item;
  saveHistory(list);
  return list;
}

export function removeHistoryItem(id: string, deleteFiles = false): HistoryItem[] {
  const list = loadHistory();
  const target = list.find((x) => x.id === id);
  if (deleteFiles && target) {
    try {
      if (target.skillFilePath && fs.existsSync(target.skillFilePath)) {
        fs.unlinkSync(target.skillFilePath);
      }
      if (target.blueprintFilePath && fs.existsSync(target.blueprintFilePath)) {
        fs.unlinkSync(target.blueprintFilePath);
      }
    } catch {
      // Ignore file deletion failures
    }
  }
  const next = list.filter((x) => x.id !== id);
  saveHistory(next);
  return next;
}
