export type AIProvider = 'gemini' | 'local';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
export const DEPRECATED_GEMINI_MODELS = ['gemini-2.5-pro', 'gemini-2.5-flash'] as const;

export type GeminiModel = string;
export type GeminiTier = 'paid-pro' | 'free-standard';
export type GeminiAnalysisMode = 'contact-sheets' | 'youtube-url' | 'full-video';
export type YtDlpCookiesBrowser = 'none' | 'chrome' | 'edge' | 'firefox' | 'brave';

export interface AppSettings {
  provider: AIProvider;
  geminiApiKey: string;
  geminiModel: GeminiModel;
  geminiAnalysisMode: GeminiAnalysisMode;
  geminiModelLocked: boolean;
  detectedTier: GeminiTier | null;
  detectedTierLabel: string | null;
  fallbackChain: string[];
  localEndpoint: string;
  localModel: string;
  localApiKey: string;
  maxKeyframes: number;
  sceneThreshold: number;
  uniformIntervalSec: number;
  ytDlpCookiesBrowser: YtDlpCookiesBrowser;
  outputDir: string;
  keepTempFiles: boolean;
  hideSubscribePrompt?: boolean;
  customPromptStage1: string | null;
  customPromptStage2: string | null;
}

export interface SafeAppSettings extends Omit<AppSettings, 'geminiApiKey' | 'localApiKey'> {
  hasGeminiApiKey: boolean;
  geminiApiKeyMasked: string;
  hasLocalApiKey: boolean;
  encryptionAvailable: boolean;
  defaultOutputDir: string;
  appDataDir: string;
}

export interface SettingsUpdate {
  provider?: AIProvider;
  geminiApiKey?: string;
  geminiModel?: GeminiModel;
  geminiAnalysisMode?: GeminiAnalysisMode;
  geminiModelLocked?: boolean;
  detectedTier?: GeminiTier | null;
  detectedTierLabel?: string | null;
  fallbackChain?: string[];
  localEndpoint?: string;
  localModel?: string;
  localApiKey?: string;
  maxKeyframes?: number;
  sceneThreshold?: number;
  uniformIntervalSec?: number;
  ytDlpCookiesBrowser?: YtDlpCookiesBrowser;
  outputDir?: string;
  keepTempFiles?: boolean;
  hideSubscribePrompt?: boolean;
  customPromptStage1?: string | null;
  customPromptStage2?: string | null;
}

export interface BinaryInfo {
  name: 'yt-dlp' | 'ffmpeg' | 'ffprobe';
  found: boolean;
  path: string | null;
  source: 'bundled' | 'appdata' | 'path' | null;
  version: string | null;
}

export interface BinaryStatus {
  ytDlp: BinaryInfo;
  ffmpeg: BinaryInfo;
  ffprobe: BinaryInfo;
  allReady: boolean;
  binDir: string;
}

export interface UrlValidationResult {
  valid: boolean;
  videoId?: string;
  canonicalUrl?: string;
  reason?: string;
  errorType?: 'empty' | 'invalid_url' | 'not_youtube' | 'channel' | 'playlist' | 'playlist_param' | 'unknown';
  suggestedUrl?: string;
}

export interface VideoChapter {
  startTime: number;
  endTime: number;
  title: string;
}

export interface VideoMetadata {
  videoId: string;
  url: string;
  title: string;
  channel: string;
  durationSec: number;
  fps: number | null;
  width: number | null;
  height: number | null;
  resolutionLabel: string;
  thumbnailUrl: string;
  uploadDate: string | null;
  description: string;
  chapters: VideoChapter[];
  hasSubtitles: boolean;
  transcriptSource: string;
}

export interface CutTelemetry {
  durationSec: number;
  fps: number;
  width: number;
  height: number;
  codec: string;
  audioCodec: string | null;
  sampleRate: number | null;
  fileSizeBytes: number;
  sceneThreshold: number;
  detectedCutsCount: number;
  cutTimestamps: number[];
  avgShotDurationSec: number;
  minShotDurationSec: number;
  maxShotDurationSec: number;
  cutsPerMinute: number;
  introCpm: number;
  bodyCpm: number;
  outroCpm: number;
  silences: Array<{ start: number; end: number; duration: number }>;
  totalSilenceSec: number;
  loudness: {
    integratedLufs: number | null;
    loudnessRange: number | null;
    truePeakDbtp: number | null;
  };
  keyframeCount: number;
  contactSheetCount: number;
}

export interface PlaceholderIssue {
  token: string;
  line: number;
  excerpt: string;
}

export interface SkillValidationResult {
  valid: boolean;
  fencesStripped: boolean;
  frontmatterFound: boolean;
  name: string | null;
  nameValid: boolean;
  description: string | null;
  descriptionValid: boolean;
  placeholders: PlaceholderIssue[];
  errors: string[];
  warnings: string[];
  wordCount: number;
  lineCount: number;
}

export interface HistoryItem {
  id: string;
  createdAt: string;
  videoId: string;
  url: string;
  title: string;
  channel: string;
  durationSec: number;
  resolutionLabel: string;
  thumbnailUrl: string;
  provider: AIProvider;
  model: string;
  skillName: string;
  skillFileName: string;
  skillFilePath: string;
  blueprintFileName: string;
  blueprintFilePath: string;
  validation: SkillValidationResult;
  telemetry: CutTelemetry | null;
}

export interface AnalysisResult {
  item: HistoryItem;
  skillMarkdown: string;
  blueprintMarkdown: string;
  validation: SkillValidationResult;
}

export type PipelineStepId = 1 | 2 | 3 | 4 | 5;
export type StepStatus = 'pending' | 'active' | 'done' | 'error' | 'cancelled';

export interface PipelineStep {
  id: PipelineStepId;
  label: string;
  status: StepStatus;
  detail?: string;
}

export interface LogEntry {
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'success';
  message: string;
}

export interface PipelineProgressEvent {
  runId: string;
  status: 'running' | 'completed' | 'error' | 'cancelled';
  currentStep: PipelineStepId;
  steps: PipelineStep[];
  metadata?: VideoMetadata;
  telemetry?: CutTelemetry;
  log?: LogEntry;
  error?: string;
  result?: AnalysisResult;
}

export interface PromptTemplates {
  stage1Default: string;
  stage2Default: string;
  stage1Active: string;
  stage2Active: string;
  stage1Path: string;
  stage2Path: string;
}

export interface LocalConnectionTestResult {
  ok: boolean;
  message: string;
  models: string[];
}

export interface GeminiModelsListResult {
  ok: boolean;
  message: string;
  models: string[];
}

export interface GeminiTierDetectionResult {
  ok: boolean;
  tier: GeminiTier | null;
  tierLabel: string | null;
  recommendedModel: string | null;
  fallbackChain: string[];
  availableModels: string[];
  message: string;
}

export interface DownloadBinariesProgress {
  binary: 'yt-dlp' | 'ffmpeg';
  percent: number;
  status: string;
}

export interface YtDlpUpdateResult {
  ok: boolean;
  message: string;
  binaries: BinaryStatus;
}

export interface StyleCloneAPI {
  // Window controls
  windowMinimize: () => Promise<void>;
  windowMaximizeToggle: () => Promise<boolean>;
  windowClose: () => Promise<void>;
  windowIsMaximized: () => Promise<boolean>;

  // Binaries
  checkBinaries: () => Promise<BinaryStatus>;
  downloadBinaries: () => Promise<BinaryStatus>;
  updateYtDlp: () => Promise<YtDlpUpdateResult>;
  onBinaryProgress: (cb: (progress: DownloadBinariesProgress) => void) => () => void;

  // Settings & Prompts
  getSettings: () => Promise<SafeAppSettings>;
  saveSettings: (update: SettingsUpdate) => Promise<SafeAppSettings>;
  selectOutputDir: () => Promise<string | null>;
  getPrompts: () => Promise<PromptTemplates>;
  listGeminiModels: (apiKey?: string) => Promise<GeminiModelsListResult>;
  detectGeminiTier: (apiKey?: string) => Promise<GeminiTierDetectionResult>;
  testLocalConnection: (endpoint: string, apiKey?: string) => Promise<LocalConnectionTestResult>;

  // Validation & Pipeline
  validateUrl: (rawUrl: string) => Promise<UrlValidationResult>;
  startAnalysis: (url: string) => Promise<{ runId: string }>;
  cancelAnalysis: () => Promise<void>;
  autoFixSkill: (historyId: string) => Promise<AnalysisResult>;
  onPipelineProgress: (cb: (event: PipelineProgressEvent) => void) => () => void;

  // History & Files
  getHistory: () => Promise<HistoryItem[]>;
  openHistoryItem: (id: string) => Promise<AnalysisResult | null>;
  deleteHistoryItem: (id: string, deleteFiles?: boolean) => Promise<HistoryItem[]>;
  saveSkillAs: (defaultFileName: string, content: string) => Promise<{ saved: boolean; filePath?: string }>;
  openFolder: (filePath?: string) => Promise<void>;
  openExternal: (url: string) => Promise<void>;
  copyToClipboard: (text: string) => Promise<void>;
}

declare global {
  interface Window {
    styleClone: StyleCloneAPI;
  }
}
