import React, { useEffect, useState } from 'react';
import {
  X,
  Sparkles,
  Cpu,
  HardDrive,
  FileText,
  CheckCircle2,
  AlertCircle,
  Download,
  FolderOpen,
  RotateCcw,
  ShieldCheck,
  Loader2,
  Wifi,
  RefreshCw,
  Lock,
  Unlock,
  Zap,
} from 'lucide-react';
import {
  AIProvider,
  BinaryStatus,
  DEFAULT_GEMINI_MODEL,
  DownloadBinariesProgress,
  GeminiAnalysisMode,
  GeminiModel,
  GeminiModelsListResult,
  GeminiTier,
  GeminiTierDetectionResult,
  LocalConnectionTestResult,
  PromptTemplates,
  SafeAppSettings,
  YtDlpCookiesBrowser,
} from '@shared/types';

export type SettingsTab = 'provider' | 'media' | 'prompts';

interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTab;
  settings: SafeAppSettings | null;
  binaries: BinaryStatus | null;
  onClose: () => void;
  onSaved: (next: SafeAppSettings) => void;
  onBinariesUpdated: (next: BinaryStatus) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  initialTab = 'provider',
  settings,
  binaries,
  onClose,
  onSaved,
  onBinariesUpdated,
}) => {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [provider, setProvider] = useState<AIProvider>('gemini');
  const [geminiApiKey, setGeminiApiKey] = useState('');
  const [geminiKeyDirty, setGeminiKeyDirty] = useState(false);
  const [geminiModel, setGeminiModel] = useState<GeminiModel>(DEFAULT_GEMINI_MODEL);
  const [geminiAnalysisMode, setGeminiAnalysisMode] = useState<GeminiAnalysisMode>('contact-sheets');
  const [geminiModelLocked, setGeminiModelLocked] = useState(false);
  const [detectedTier, setDetectedTier] = useState<GeminiTier | null>(null);
  const [detectedTierLabel, setDetectedTierLabel] = useState<string | null>(null);
  const [fallbackChain, setFallbackChain] = useState<string[]>([]);
  const [detectingTier, setDetectingTier] = useState(false);
  const [tierStatus, setTierStatus] = useState<GeminiTierDetectionResult | null>(null);
  const [lastDetectedKey, setLastDetectedKey] = useState<string>('');
  const [geminiModels, setGeminiModels] = useState<string[]>([DEFAULT_GEMINI_MODEL]);
  const [loadingGeminiModels, setLoadingGeminiModels] = useState(false);
  const [geminiModelsResult, setGeminiModelsResult] = useState<GeminiModelsListResult | null>(null);

  const [localEndpoint, setLocalEndpoint] = useState('http://localhost:11434/v1');
  const [localModel, setLocalModel] = useState('qwen2.5-vl');
  const [localApiKey, setLocalApiKey] = useState('');
  const [localKeyDirty, setLocalKeyDirty] = useState(false);

  const [maxKeyframes, setMaxKeyframes] = useState(32);
  const [sceneThreshold, setSceneThreshold] = useState(0.25);
  const [uniformIntervalSec, setUniformIntervalSec] = useState(12);
  const [ytDlpCookiesBrowser, setYtDlpCookiesBrowser] = useState<YtDlpCookiesBrowser>('none');
  const [outputDir, setOutputDir] = useState('');
  const [keepTempFiles, setKeepTempFiles] = useState(false);

  const [prompts, setPrompts] = useState<PromptTemplates | null>(null);
  const [stage1Draft, setStage1Draft] = useState('');
  const [stage2Draft, setStage2Draft] = useState('');

  const [testingLocal, setTestingLocal] = useState(false);
  const [testResult, setTestResult] = useState<LocalConnectionTestResult | null>(null);

  const [downloadingBins, setDownloadingBins] = useState(false);
  const [updatingYtDlp, setUpdatingYtDlp] = useState(false);
  const [ytDlpUpdateStatus, setYtDlpUpdateStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [binProgress, setBinProgress] = useState<DownloadBinariesProgress | null>(null);
  const [binError, setBinError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  useEffect(() => {
    if (!open || !settings) return;
    setProvider(settings.provider);
    setGeminiModel(settings.geminiModel || DEFAULT_GEMINI_MODEL);
    setGeminiAnalysisMode(settings.geminiAnalysisMode || 'contact-sheets');
    setGeminiModelLocked(Boolean(settings.geminiModelLocked));
    setDetectedTier(settings.detectedTier ?? null);
    setDetectedTierLabel(settings.detectedTierLabel ?? null);
    setFallbackChain(settings.fallbackChain ?? []);
    setDetectingTier(false);
    setTierStatus(null);
    setLastDetectedKey('');
    setGeminiApiKey('');
    setGeminiKeyDirty(false);
    setGeminiModelsResult(null);
    if (settings.fallbackChain?.length) {
      setGeminiModels(Array.from(new Set([DEFAULT_GEMINI_MODEL, ...settings.fallbackChain])));
    } else {
      setGeminiModels([DEFAULT_GEMINI_MODEL]);
    }
    setLocalEndpoint(settings.localEndpoint);
    setLocalModel(settings.localModel);
    setLocalApiKey('');
    setLocalKeyDirty(false);
    setMaxKeyframes(settings.maxKeyframes);
    setSceneThreshold(settings.sceneThreshold);
    setUniformIntervalSec(settings.uniformIntervalSec);
    setYtDlpCookiesBrowser(settings.ytDlpCookiesBrowser || 'none');
    setOutputDir(settings.outputDir);
    setKeepTempFiles(settings.keepTempFiles);
    setTestResult(null);
    setBinError(null);
    setYtDlpUpdateStatus(null);

    void window.styleClone.getPrompts().then((p) => {
      setPrompts(p);
      setStage1Draft(p.stage1Active);
      setStage2Draft(p.stage2Active);
    });
  }, [open, settings]);

  useEffect(() => {
    if (!open) return;
    const unsub = window.styleClone.onBinaryProgress((p) => setBinProgress(p));
    return unsub;
  }, [open]);

  if (!open || !settings) return null;

  const handleSave = async () => {
    setSaving(true);
    try {
      const custom1 =
        prompts && stage1Draft.trim() !== prompts.stage1Default.trim() ? stage1Draft : null;
      const custom2 =
        prompts && stage2Draft.trim() !== prompts.stage2Default.trim() ? stage2Draft : null;

      const updated = await window.styleClone.saveSettings({
        provider,
        geminiModel: geminiModel.trim() || DEFAULT_GEMINI_MODEL,
        geminiAnalysisMode,
        geminiModelLocked,
        detectedTier,
        detectedTierLabel,
        fallbackChain,
        ...(geminiKeyDirty ? { geminiApiKey } : {}),
        localEndpoint,
        localModel,
        ...(localKeyDirty ? { localApiKey } : {}),
        maxKeyframes,
        sceneThreshold,
        uniformIntervalSec,
        ytDlpCookiesBrowser,
        outputDir,
        keepTempFiles,
        customPromptStage1: custom1,
        customPromptStage2: custom2,
      });
      onSaved(updated);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleDetectTier = async (explicitKey?: string) => {
    const keyToUse =
      explicitKey !== undefined
        ? explicitKey.trim()
        : geminiKeyDirty
          ? geminiApiKey.trim()
          : '';
    if (!keyToUse && !settings?.hasGeminiApiKey) {
      setTierStatus({
        ok: false,
        tier: null,
        tierLabel: null,
        recommendedModel: null,
        fallbackChain: [],
        availableModels: [],
        message: 'Paste a Gemini API key first to detect your tier and best model.',
      });
      return;
    }

    setDetectingTier(true);
    setTierStatus(null);
    try {
      const res = await window.styleClone.detectGeminiTier(keyToUse || undefined);
      setTierStatus(res);
      setLastDetectedKey(keyToUse || '__saved__');

      if (res.availableModels.length > 0) {
        setGeminiModels(Array.from(new Set([DEFAULT_GEMINI_MODEL, ...res.availableModels])));
      }
      if (res.fallbackChain.length > 0) {
        setFallbackChain(res.fallbackChain);
      }
      if (res.ok && res.tier && res.tierLabel) {
        setDetectedTier(res.tier);
        setDetectedTierLabel(res.tierLabel);
        if (res.recommendedModel && !geminiModelLocked) {
          setGeminiModel(res.recommendedModel);
        }
      }
    } catch (err) {
      setTierStatus({
        ok: false,
        tier: null,
        tierLabel: null,
        recommendedModel: null,
        fallbackChain: [],
        availableModels: [],
        message: (err as Error).message || 'Tier detection failed.',
      });
    } finally {
      setDetectingTier(false);
    }
  };

  const handleRefreshGeminiModels = async () => {
    setLoadingGeminiModels(true);
    setGeminiModelsResult(null);
    try {
      const res = await window.styleClone.listGeminiModels(
        geminiKeyDirty ? geminiApiKey : undefined
      );
      setGeminiModelsResult(res);
      if (res.ok && res.models.length > 0) {
        const merged = Array.from(new Set([DEFAULT_GEMINI_MODEL, ...res.models]));
        setGeminiModels(merged);
      }
    } catch (err) {
      setGeminiModelsResult({
        ok: false,
        models: [],
        message: (err as Error).message || 'Could not fetch Gemini models.',
      });
    } finally {
      setLoadingGeminiModels(false);
    }
  };

  const handleTestLocal = async () => {
    setTestingLocal(true);
    setTestResult(null);
    try {
      const res = await window.styleClone.testLocalConnection(
        localEndpoint,
        localKeyDirty ? localApiKey : undefined
      );
      setTestResult(res);
      if (res.ok && res.models.length > 0 && !res.models.includes(localModel)) {
        // Suggest keeping or switching cleanly
      }
    } finally {
      setTestingLocal(false);
    }
  };

  const handleDownloadBinaries = async () => {
    setDownloadingBins(true);
    setBinError(null);
    try {
      const fresh = await window.styleClone.downloadBinaries();
      onBinariesUpdated(fresh);
    } catch (err) {
      setBinError((err as Error).message || 'Download failed.');
    } finally {
      setDownloadingBins(false);
      setBinProgress(null);
    }
  };

  const handleUpdateYtDlp = async () => {
    setUpdatingYtDlp(true);
    setYtDlpUpdateStatus(null);
    setBinError(null);
    try {
      const res = await window.styleClone.updateYtDlp();
      onBinariesUpdated(res.binaries);
      setYtDlpUpdateStatus({ ok: res.ok, message: res.message });
    } catch (err) {
      setYtDlpUpdateStatus({
        ok: false,
        message: (err as Error).message || 'Failed to update yt-dlp.',
      });
    } finally {
      setUpdatingYtDlp(false);
      setBinProgress(null);
    }
  };

  const handleSelectOutputDir = async () => {
    const dir = await window.styleClone.selectOutputDir();
    if (dir) setOutputDir(dir);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
      <div className="w-full max-w-2xl max-h-[88vh] rounded-2xl bg-obsidian-900 border border-zinc-800 shadow-2xl shadow-black/70 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-800/80 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-white">Settings</h2>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              Configure AI provider, local media tools, and two-stage prompt templates
            </p>
          </div>
          <button
            onClick={onClose}
            className="h-8 w-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 border-b border-zinc-800/70 flex gap-1">
          {(
            [
              { id: 'provider', label: 'AI Provider', icon: Sparkles },
              { id: 'media', label: 'Media & Tools', icon: HardDrive },
              { id: 'prompts', label: 'Prompt Templates', icon: FileText },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`px-3.5 py-2 text-xs font-medium flex items-center gap-1.5 border-b-2 transition-colors ${
                tab === id
                  ? 'border-accent-500 text-white'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {tab === 'provider' && (
            <>
              {/* Provider Toggle */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  onClick={() => setProvider('gemini')}
                  className={`text-left p-4 rounded-xl border transition-all ${
                    provider === 'gemini'
                      ? 'bg-accent-500/10 border-accent-500/60 ring-1 ring-accent-500/30'
                      : 'bg-obsidian-950 border-zinc-800 hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                      <Sparkles className="w-3.5 h-3.5 text-accent-400" />
                      Gemini Multimodal API
                    </span>
                    <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-accent-500/20 text-accent-300">
                      Recommended
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    Native video + audio upload via Gemini File API. Auto-deletes remote file immediately after analysis.
                  </p>
                </button>

                <button
                  onClick={() => setProvider('local')}
                  className={`text-left p-4 rounded-xl border transition-all ${
                    provider === 'local'
                      ? 'bg-electric-500/10 border-electric-500/60 ring-1 ring-electric-500/30'
                      : 'bg-obsidian-950 border-zinc-800 hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                      <Cpu className="w-3.5 h-3.5 text-electric-400" />
                      Local VLM
                    </span>
                    <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300">
                      Offline
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    Ollama or LM Studio OpenAI-compatible API using timestamped keyframe contact sheets + telemetry.
                  </p>
                </button>
              </div>

              {provider === 'gemini' ? (
                <div className="space-y-4 rounded-xl bg-obsidian-950 border border-zinc-800/80 p-4">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-medium text-zinc-200">Gemini API Key</label>
                      <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400/90">
                        <ShieldCheck className="w-3 h-3" />
                        {settings.encryptionAvailable
                          ? 'Encrypted with Windows DPAPI (safeStorage)'
                          : 'Stored locally'}
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="password"
                        value={geminiApiKey}
                        onChange={(e) => {
                          setGeminiApiKey(e.target.value);
                          setGeminiKeyDirty(true);
                          setTierStatus(null);
                        }}
                        onPaste={(e) => {
                          const pasted = e.clipboardData.getData('text').trim();
                          if (pasted.length >= 16) {
                            setGeminiApiKey(pasted);
                            setGeminiKeyDirty(true);
                            e.preventDefault();
                            void handleDetectTier(pasted);
                          }
                        }}
                        onBlur={() => {
                          const candidate = geminiApiKey.trim();
                          if (
                            geminiKeyDirty &&
                            candidate.length >= 16 &&
                            candidate !== lastDetectedKey &&
                            !detectingTier
                          ) {
                            void handleDetectTier(candidate);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleDetectTier(geminiKeyDirty ? geminiApiKey : undefined);
                          }
                        }}
                        placeholder={
                          settings.hasGeminiApiKey
                            ? `Saved (${settings.geminiApiKeyMasked}) — enter new key to replace`
                            : 'AIzaSy...'
                        }
                        className="flex-1 px-3 py-2 rounded-lg bg-obsidian-900 border border-zinc-700/80 focus:border-accent-500 outline-none text-xs font-mono text-zinc-100 placeholder:text-zinc-500"
                      />
                      <button
                        type="button"
                        onClick={() => void handleDetectTier(geminiKeyDirty ? geminiApiKey : undefined)}
                        disabled={detectingTier}
                        className="px-3 py-2 rounded-lg bg-accent-600/20 hover:bg-accent-600/30 disabled:opacity-50 border border-accent-500/40 text-[11px] font-medium text-accent-200 flex items-center gap-1.5 transition-colors shrink-0 whitespace-nowrap"
                      >
                        {detectingTier ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Zap className="w-3.5 h-3.5" />
                        )}
                        {detectingTier ? 'Detecting…' : 'Detect Best Model'}
                      </button>
                    </div>

                    {/* Live Tier Detection Status Badge */}
                    {detectingTier ? (
                      <div className="mt-2 inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-700/80 text-[11px] text-zinc-300">
                        <Loader2 className="w-3 h-3 animate-spin text-accent-400" />
                        <span>Checking key tier…</span>
                      </div>
                    ) : tierStatus ? (
                      <div
                        className={`mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium ${
                          !tierStatus.ok
                            ? 'bg-red-500/10 border-red-500/30 text-red-300'
                            : tierStatus.tier === 'paid-pro'
                              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                              : 'bg-sky-500/10 border-sky-500/30 text-sky-300'
                        }`}
                      >
                        {tierStatus.ok ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>
                          {tierStatus.ok && geminiModelLocked && tierStatus.recommendedModel
                            ? `${tierStatus.tierLabel} — Detected: ${tierStatus.recommendedModel} (manual model locked)`
                            : tierStatus.message}
                        </span>
                      </div>
                    ) : detectedTier && detectedTierLabel ? (
                      <div
                        className={`mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium ${
                          detectedTier === 'paid-pro'
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                            : 'bg-sky-500/10 border-sky-500/30 text-sky-300'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {detectedTierLabel} — Active: {geminiModel}
                        </span>
                      </div>
                    ) : null}

                    {settings.hasGeminiApiKey && !geminiKeyDirty && (
                      <button
                        onClick={() => {
                          setGeminiApiKey('');
                          setGeminiKeyDirty(true);
                          setDetectedTier(null);
                          setDetectedTierLabel(null);
                          setTierStatus(null);
                        }}
                        className="mt-1.5 block text-[10px] text-zinc-500 hover:text-red-400 transition-colors"
                      >
                        Clear saved key
                      </button>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-medium text-zinc-200">
                        Gemini Model
                        <span className="ml-2 text-[10px] font-normal text-zinc-500">
                          Pick a model or type any custom ID
                        </span>
                      </label>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setGeminiModelLocked((v) => !v)}
                          title={
                            geminiModelLocked
                              ? 'Manual override locked — auto-detect will not change your selected model'
                              : 'Lock manual model so auto-detect will not override it'
                          }
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 transition-colors ${
                            geminiModelLocked
                              ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                              : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                          }`}
                        >
                          {geminiModelLocked ? (
                            <Lock className="w-3 h-3" />
                          ) : (
                            <Unlock className="w-3 h-3" />
                          )}
                          {geminiModelLocked ? 'Locked' : 'Auto'}
                        </button>
                        <button
                          type="button"
                          onClick={handleRefreshGeminiModels}
                          disabled={loadingGeminiModels}
                          className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 border border-zinc-700/80 text-[11px] font-medium text-zinc-200 flex items-center gap-1.5 transition-colors shrink-0"
                        >
                          <RefreshCw
                            className={`w-3 h-3 ${loadingGeminiModels ? 'animate-spin' : ''}`}
                          />
                          {loadingGeminiModels ? 'Refreshing...' : 'Refresh Models'}
                        </button>
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        list="gemini-model-options"
                        value={geminiModel}
                        onChange={(e) => setGeminiModel(e.target.value)}
                        placeholder={DEFAULT_GEMINI_MODEL}
                        className="flex-1 px-3 py-2 rounded-lg bg-obsidian-900 border border-zinc-700/80 focus:border-accent-500 outline-none text-xs font-mono text-zinc-100 placeholder:text-zinc-500"
                      />
                      <datalist id="gemini-model-options">
                        {geminiModels.map((m) => (
                          <option key={m} value={m} />
                        ))}
                      </datalist>
                      <select
                        aria-label="Select discovered Gemini model"
                        value={geminiModels.includes(geminiModel) ? geminiModel : ''}
                        onChange={(e) => {
                          if (e.target.value) setGeminiModel(e.target.value);
                        }}
                        className="px-2.5 py-2 rounded-lg bg-obsidian-900 border border-zinc-700/80 focus:border-accent-500 outline-none text-xs font-mono text-zinc-300 max-w-[190px]"
                      >
                        <option value="">Quick pick…</option>
                        {geminiModels.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>

                    {geminiModelsResult && (
                      <p
                        className={`text-[11px] flex items-center gap-1.5 ${
                          geminiModelsResult.ok ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {geminiModelsResult.ok ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>{geminiModelsResult.message}</span>
                      </p>
                    )}

                    {geminiModels.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {geminiModels.slice(0, 12).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setGeminiModel(m)}
                            className={`px-2 py-1 rounded text-[10px] font-mono border transition-colors ${
                              geminiModel === m
                                ? 'bg-accent-500/20 border-accent-500/60 text-accent-200'
                                : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                            }`}
                          >
                            {m}
                            {m === DEFAULT_GEMINI_MODEL ? ' (default)' : ''}
                          </button>
                        ))}
                      </div>
                    )}

                    {fallbackChain.length > 1 && (
                      <div className="pt-1.5 text-[10px] text-zinc-500 flex flex-wrap items-center gap-1.5">
                        <span className="uppercase tracking-wider font-semibold text-zinc-400">
                          Fallback chain:
                        </span>
                        {fallbackChain.map((m, idx) => (
                          <React.Fragment key={m}>
                            {idx > 0 && <span className="text-zinc-700">→</span>}
                            <span className="font-mono text-zinc-300 bg-zinc-900 px-1.5 py-0.5 rounded border border-zinc-800/80">
                              {m}
                            </span>
                          </React.Fragment>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-zinc-800/70 space-y-2">
                    <label className="text-xs font-medium text-zinc-200 block">
                      Gemini Analysis Mode
                    </label>
                    <div className="grid grid-cols-1 gap-2">
                      {(
                        [
                          {
                            id: 'contact-sheets',
                            title: 'Fast (Keyframe Contact Sheets — ~30s)',
                            badge: 'Default · Free-tier',
                            desc: 'Sends timestamped 2×2 JPEG contact sheets + ffmpeg telemetry + transcript (~4k tokens instead of 150k+).',
                          },
                          {
                            id: 'youtube-url',
                            title: 'Direct YouTube URL (Web-Speed — ~1–2 min)',
                            badge: 'No Upload',
                            desc: 'Passes the YouTube URL directly to Gemini without downloading/uploading MP4. Auto-falls back to Contact Sheets if rejected.',
                          },
                          {
                            id: 'full-video',
                            title: 'Full Uploaded Video (Deepest Motion Audit)',
                            badge: 'File API',
                            desc: 'Uploads MP4 via Gemini File API with MEDIA_RESOLUTION_LOW for videos over 5 min.',
                          },
                        ] as const
                      ).map((mode) => {
                        const active = geminiAnalysisMode === mode.id;
                        return (
                          <button
                            key={mode.id}
                            type="button"
                            onClick={() => setGeminiAnalysisMode(mode.id)}
                            className={`text-left p-3 rounded-xl border transition-all ${
                              active
                                ? 'bg-accent-500/10 border-accent-500/60 ring-1 ring-accent-500/25'
                                : 'bg-obsidian-900 border-zinc-800 hover:border-zinc-700'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-white">{mode.title}</span>
                              <span
                                className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded shrink-0 ${
                                  active
                                    ? 'bg-accent-500/25 text-accent-200'
                                    : 'bg-zinc-800 text-zinc-400'
                                }`}
                              >
                                {mode.badge}
                              </span>
                            </div>
                            <p className="text-[11px] text-zinc-400 mt-1 leading-relaxed">
                              {mode.desc}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4 rounded-xl bg-obsidian-950 border border-zinc-800/80 p-4">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-medium text-zinc-200">
                        OpenAI-Compatible Endpoint URL
                      </label>
                      <div className="flex gap-1.5">
                        <button
                          onClick={() => setLocalEndpoint('http://localhost:11434/v1')}
                          className="text-[10px] px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-mono"
                        >
                          Ollama
                        </button>
                        <button
                          onClick={() => setLocalEndpoint('http://localhost:1234/v1')}
                          className="text-[10px] px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-mono"
                        >
                          LM Studio
                        </button>
                      </div>
                    </div>
                    <input
                      type="text"
                      value={localEndpoint}
                      onChange={(e) => setLocalEndpoint(e.target.value)}
                      placeholder="http://localhost:11434/v1"
                      className="w-full px-3 py-2 rounded-lg bg-obsidian-900 border border-zinc-700/80 focus:border-electric-500 outline-none text-xs font-mono text-zinc-100"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-medium text-zinc-200 block mb-1.5">
                      Vision Model Name
                    </label>
                    <input
                      type="text"
                      value={localModel}
                      onChange={(e) => setLocalModel(e.target.value)}
                      placeholder="qwen2.5-vl or gemma3"
                      className="w-full px-3 py-2 rounded-lg bg-obsidian-900 border border-zinc-700/80 focus:border-electric-500 outline-none text-xs font-mono text-zinc-100"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-medium text-zinc-200 block mb-1.5">
                      Optional API Key
                    </label>
                    <input
                      type="password"
                      value={localApiKey}
                      onChange={(e) => {
                        setLocalApiKey(e.target.value);
                        setLocalKeyDirty(true);
                      }}
                      placeholder={settings.hasLocalApiKey ? 'Saved (leave blank to keep)' : 'Optional'}
                      className="w-full px-3 py-2 rounded-lg bg-obsidian-900 border border-zinc-700/80 focus:border-electric-500 outline-none text-xs font-mono text-zinc-100"
                    />
                  </div>

                  <div className="flex items-center gap-3 pt-1">
                    <button
                      onClick={handleTestLocal}
                      disabled={testingLocal}
                      className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs text-zinc-100 font-medium flex items-center gap-1.5 transition-colors"
                    >
                      {testingLocal ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Wifi className="w-3.5 h-3.5" />
                      )}
                      Test Connection
                    </button>
                    {testResult && (
                      <span
                        className={`text-xs flex items-center gap-1.5 ${
                          testResult.ok ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {testResult.ok ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <AlertCircle className="w-3.5 h-3.5" />
                        )}
                        {testResult.message}
                      </span>
                    )}
                  </div>

                  {testResult?.ok && testResult.models.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {testResult.models.slice(0, 12).map((m) => (
                        <button
                          key={m}
                          onClick={() => setLocalModel(m)}
                          className={`px-2 py-1 rounded text-[10px] font-mono border transition-colors ${
                            localModel === m
                              ? 'bg-electric-500/20 border-electric-500/50 text-sky-200'
                              : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {tab === 'media' && (
            <div className="space-y-5">
              {/* Local Binaries Status */}
              <div className="rounded-xl bg-obsidian-950 border border-zinc-800/80 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-semibold text-white">Local Media Tools</h3>
                    <p className="text-[11px] text-zinc-500 mt-0.5">
                      Bundled, system PATH, or downloaded to <code className="text-zinc-400">{binaries?.binDir}</code>
                    </p>
                  </div>
                  {binaries && !binaries.allReady && (
                    <button
                      onClick={handleDownloadBinaries}
                      disabled={downloadingBins}
                      className="px-3 py-1.5 rounded-lg bg-electric-500/20 hover:bg-electric-500/30 disabled:opacity-50 border border-electric-500/40 text-xs font-medium text-sky-100 flex items-center gap-1.5"
                    >
                      {downloadingBins ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      Download Missing
                    </button>
                  )}
                </div>

                {binaries && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {[binaries.ytDlp, binaries.ffmpeg, binaries.ffprobe].map((b) => (
                      <div
                        key={b.name}
                        className="rounded-lg bg-obsidian-900 border border-zinc-800 px-3 py-2.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-xs text-zinc-200">{b.name}</span>
                          {b.found ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
                          )}
                        </div>
                        <p className="text-[10px] text-zinc-500 mt-1 truncate" title={b.path ?? 'Not found'}>
                          {b.found ? `${b.source} · ${b.version || 'ready'}` : 'Missing'}
                        </p>
                        {b.name === 'yt-dlp' && (
                          <button
                            type="button"
                            onClick={handleUpdateYtDlp}
                            disabled={updatingYtDlp || downloadingBins}
                            className="mt-2 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 border border-zinc-700/80 text-[10px] font-medium text-zinc-200 transition-colors"
                          >
                            <RefreshCw className={`w-2.5 h-2.5 ${updatingYtDlp ? 'animate-spin' : ''}`} />
                            {updatingYtDlp ? 'Updating…' : 'Update yt-dlp'}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {ytDlpUpdateStatus && (
                  <p
                    className={`text-[11px] flex items-center gap-1.5 ${
                      ytDlpUpdateStatus.ok ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {ytDlpUpdateStatus.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{ytDlpUpdateStatus.message}</span>
                  </p>
                )}

                <div className="pt-3 border-t border-zinc-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <label className="text-xs font-medium text-zinc-200 block">
                      YouTube Browser Cookies <span className="text-zinc-500 font-normal">(optional)</span>
                    </label>
                    <p className="text-[11px] text-zinc-500 mt-0.5">
                      Passes <code className="text-zinc-400">--cookies-from-browser</code> to yt-dlp to bypass bot-checks for full local downloads.
                    </p>
                  </div>
                  <select
                    aria-label="YouTube browser cookies source"
                    value={ytDlpCookiesBrowser}
                    onChange={(e) => setYtDlpCookiesBrowser(e.target.value as YtDlpCookiesBrowser)}
                    className="px-3 py-2 rounded-lg bg-obsidian-900 border border-zinc-700/80 focus:border-accent-500 outline-none text-xs font-mono text-zinc-200 shrink-0"
                  >
                    <option value="none">None</option>
                    <option value="chrome">chrome</option>
                    <option value="edge">edge</option>
                    <option value="firefox">firefox</option>
                    <option value="brave">brave</option>
                  </select>
                </div>

                {binProgress && (
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-[11px] text-zinc-400">
                      <span>{binProgress.status}</span>
                      <span className="font-mono">{binProgress.percent}%</span>
                    </div>
                    <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-electric-500 transition-all"
                        style={{ width: `${binProgress.percent}%` }}
                      />
                    </div>
                  </div>
                )}

                {binError && <p className="text-xs text-red-400">{binError}</p>}
              </div>

              {/* Extraction Parameters */}
              <div className="rounded-xl bg-obsidian-950 border border-zinc-800/80 p-4 space-y-4">
                <h3 className="text-xs font-semibold text-white">Keyframe &amp; Cut Detection</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="text-[11px] text-zinc-400 block mb-1">
                      Max Keyframes <span className="font-mono text-zinc-200">({maxKeyframes})</span>
                    </label>
                    <input
                      type="range"
                      min={8}
                      max={64}
                      step={4}
                      value={maxKeyframes}
                      onChange={(e) => setMaxKeyframes(Number(e.target.value))}
                      className="w-full accent-accent-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-zinc-400 block mb-1">
                      Scene Threshold <span className="font-mono text-zinc-200">({sceneThreshold})</span>
                    </label>
                    <input
                      type="range"
                      min={0.1}
                      max={0.6}
                      step={0.05}
                      value={sceneThreshold}
                      onChange={(e) => setSceneThreshold(Number(e.target.value))}
                      className="w-full accent-accent-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-zinc-400 block mb-1">
                      Uniform Interval <span className="font-mono text-zinc-200">({uniformIntervalSec}s)</span>
                    </label>
                    <input
                      type="range"
                      min={4}
                      max={40}
                      step={2}
                      value={uniformIntervalSec}
                      onChange={(e) => setUniformIntervalSec(Number(e.target.value))}
                      className="w-full accent-accent-500"
                    />
                  </div>
                </div>
              </div>

              {/* Output Directory & Cleanup */}
              <div className="rounded-xl bg-obsidian-950 border border-zinc-800/80 p-4 space-y-3">
                <h3 className="text-xs font-semibold text-white">Output &amp; Cleanup</h3>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={outputDir}
                    onChange={(e) => setOutputDir(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-lg bg-obsidian-900 border border-zinc-700/80 text-xs font-mono text-zinc-200 outline-none"
                  />
                  <button
                    onClick={handleSelectOutputDir}
                    className="px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 flex items-center gap-1.5"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Browse
                  </button>
                </div>
                <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={!keepTempFiles}
                    onChange={(e) => setKeepTempFiles(!e.target.checked)}
                    className="accent-accent-500 rounded"
                  />
                  <span>Auto-delete temporary MP4 and extracted keyframes after each run</span>
                </label>
              </div>
            </div>
          )}

          {tab === 'prompts' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-zinc-200">
                    Stage 1 — Single-Video Style Blueprint
                    <span className="ml-2 font-mono text-[10px] text-zinc-500">
                      stage1_single_video_blueprint.md
                    </span>
                  </label>
                  <button
                    onClick={() => prompts && setStage1Draft(prompts.stage1Default)}
                    className="text-[11px] text-zinc-400 hover:text-white flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset default
                  </button>
                </div>
                <textarea
                  value={stage1Draft}
                  onChange={(e) => setStage1Draft(e.target.value)}
                  rows={8}
                  className="w-full p-3 rounded-xl bg-obsidian-950 border border-zinc-800 focus:border-accent-500 outline-none font-mono text-[11px] leading-relaxed text-zinc-300 resize-y"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-zinc-200">
                    Stage 2 — Standalone SKILL.md Compiler
                    <span className="ml-2 font-mono text-[10px] text-zinc-500">
                      stage2_skill_compiler.md
                    </span>
                  </label>
                  <button
                    onClick={() => prompts && setStage2Draft(prompts.stage2Default)}
                    className="text-[11px] text-zinc-400 hover:text-white flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset default
                  </button>
                </div>
                <textarea
                  value={stage2Draft}
                  onChange={(e) => setStage2Draft(e.target.value)}
                  rows={8}
                  className="w-full p-3 rounded-xl bg-obsidian-950 border border-zinc-800 focus:border-accent-500 outline-none font-mono text-[11px] leading-relaxed text-zinc-300 resize-y"
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-zinc-800/80 bg-obsidian-950/60 flex items-center justify-end gap-2">
          <button
            onClick={onClose}
            className="h-9 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="h-9 px-5 rounded-xl bg-accent-600 hover:bg-accent-500 disabled:opacity-60 text-xs font-medium text-white transition-colors"
          >
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </div>
    </div>
  );
};
