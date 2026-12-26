import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  AlertCircle,
  ClipboardPaste,
  Download,
  KeyRound,
  Sparkles,
  CheckCircle2,
  Wand2,
} from 'lucide-react';
import { BinaryStatus, SafeAppSettings, UrlValidationResult } from '@shared/types';

interface HomeViewProps {
  settings: SafeAppSettings | null;
  binaries: BinaryStatus | null;
  onStart: (url: string) => void;
  onOpenSettings: (tab?: 'provider' | 'media' | 'prompts') => void;
  onQuickDownloadBinaries: () => void;
  downloadingBins: boolean;
}

export const HomeView: React.FC<HomeViewProps> = ({
  settings,
  binaries,
  onStart,
  onOpenSettings,
  onQuickDownloadBinaries,
  downloadingBins,
}) => {
  const [url, setUrl] = useState('');
  const [validation, setValidation] = useState<UrlValidationResult | null>(null);
  const [validating, setValidating] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const submitUrl = async (target: string) => {
    const trimmed = target.trim();
    if (!trimmed) {
      setValidation({
        valid: false,
        errorType: 'empty',
        reason: 'Paste a YouTube video link and press Enter.',
      });
      return;
    }

    setValidating(true);
    try {
      const res = await window.styleClone.validateUrl(trimmed);
      setValidation(res);
      if (res.valid && res.canonicalUrl) {
        onStart(res.canonicalUrl);
      }
    } finally {
      setValidating(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void submitUrl(url);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    if (validation) setValidation(null);
    const pasted = e.clipboardData.getData('text').trim();
    if (pasted && /^https?:\/\/(www\.|m\.)?(youtube\.com|youtu\.be)\//i.test(pasted)) {
      // Allow immediate visual feedback; user presses Enter to launch
      setUrl(pasted);
      e.preventDefault();
      void window.styleClone.validateUrl(pasted).then((res) => {
        if (!res.valid) setValidation(res);
        else setValidation(null);
      });
    }
  };

  const handleClipboardButton = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setUrl(text.trim());
        const res = await window.styleClone.validateUrl(text.trim());
        setValidation(res.valid ? null : res);
        inputRef.current?.focus();
      }
    } catch {
      inputRef.current?.focus();
    }
  };

  const needsGeminiKey = settings?.provider === 'gemini' && !settings.hasGeminiApiKey;
  const missingBinaries = binaries && !binaries.allReady;

  return (
    <div className="flex-1 flex flex-col items-center justify-center px-6 studio-grid relative overflow-hidden">
      {/* Ambient subtle radial glow */}
      <div className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[680px] h-[360px] bg-accent-600/[0.08] blur-[110px] rounded-full" />
      <div className="pointer-events-none absolute bottom-0 right-1/4 w-[420px] h-[220px] bg-electric-500/[0.05] blur-[90px] rounded-full" />

      <div className="w-full max-w-2xl relative z-10 animate-slide-up">
        {/* Hero Header */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-900/90 border border-zinc-800/80 text-[11px] font-medium text-zinc-400 mb-5">
            <Sparkles className="w-3 h-3 text-accent-400" />
            <span>Single-Video Style Reverse Engineering</span>
          </div>
          <h1 className="text-4xl sm:text-[42px] font-bold tracking-tight text-white leading-[1.12]">
            Clone any video&apos;s style
            <span className="block bg-gradient-to-r from-accent-400 via-violet-300 to-electric-400 bg-clip-text text-transparent mt-1">
              into a standalone SKILL.md
            </span>
          </h1>
          <p className="text-sm text-zinc-400 mt-4 max-w-lg mx-auto leading-relaxed">
            Paste one YouTube link. We inspect cuts, motion, typography, grading, pacing, and audio
            — then compile a reusable production skill for your own footage.
          </p>
        </div>

        {/* Centered Single URL Input */}
        <div className="relative">
          <div
            className={`group flex items-center gap-2 p-2 rounded-2xl bg-obsidian-900/95 border transition-all shadow-2xl shadow-black/60 ${
              validation && !validation.valid
                ? 'border-red-500/60 ring-2 ring-red-500/15'
                : 'border-zinc-700/80 focus-within:border-accent-500/70 focus-within:ring-2 focus-within:ring-accent-500/20'
            }`}
          >
            <input
              ref={inputRef}
              type="text"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                if (validation) setValidation(null);
              }}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              placeholder="Paste a YouTube video link and press Enter..."
              spellCheck={false}
              autoComplete="off"
              className="flex-1 bg-transparent px-3.5 py-3 text-[15px] text-zinc-100 placeholder:text-zinc-500 outline-none"
            />

            <button
              onClick={handleClipboardButton}
              title="Paste from clipboard"
              className="h-10 px-3 rounded-xl text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 transition-colors flex items-center gap-1.5 text-xs shrink-0"
            >
              <ClipboardPaste className="w-4 h-4" />
              <span className="hidden sm:inline">Paste</span>
            </button>

            <button
              onClick={() => void submitUrl(url)}
              disabled={validating}
              className="h-10 px-4 rounded-xl bg-accent-600 hover:bg-accent-500 disabled:opacity-60 text-white font-medium text-sm flex items-center gap-1.5 transition-all shadow-lg shadow-accent-600/25 shrink-0"
            >
              <span>Clone</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {/* Validation error message */}
          {validation && !validation.valid && (
            <div className="mt-3 flex items-start gap-2.5 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-200 animate-fade-in">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="leading-relaxed">{validation.reason}</p>
                {validation.suggestedUrl && (
                  <button
                    onClick={() => {
                      const clean = validation.suggestedUrl!;
                      setUrl(clean);
                      setValidation(null);
                      onStart(clean);
                    }}
                    className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-white font-medium transition-colors"
                  >
                    <Wand2 className="w-3 h-3" />
                    Analyze single video only ({validation.videoId})
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Supported formats hint */}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-zinc-500 font-mono">
          <span>youtube.com/watch?v=...</span>
          <span className="text-zinc-700">•</span>
          <span>youtu.be/...</span>
          <span className="text-zinc-700">•</span>
          <span>youtube.com/shorts/...</span>
        </div>

        {/* Readiness Notices (only when action is needed) */}
        {(needsGeminiKey || missingBinaries) && (
          <div className="mt-8 space-y-2.5">
            {needsGeminiKey && (
              <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-amber-500/[0.08] border border-amber-500/25 text-xs">
                <div className="flex items-center gap-2.5 text-amber-200">
                  <KeyRound className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>Add your Gemini API key (or switch to Ollama / LM Studio) to start analyzing.</span>
                </div>
                <button
                  onClick={() => onOpenSettings('provider')}
                  className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 font-medium whitespace-nowrap transition-colors"
                >
                  Open Settings
                </button>
              </div>
            )}

            {missingBinaries && (
              <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-electric-500/[0.08] border border-electric-500/25 text-xs">
                <div className="flex items-center gap-2.5 text-sky-200">
                  <Download className="w-4 h-4 text-electric-400 shrink-0" />
                  <span>
                    Missing local tools:{' '}
                    <span className="font-mono">
                      {[
                        !binaries.ytDlp.found ? 'yt-dlp.exe' : null,
                        !binaries.ffmpeg.found ? 'ffmpeg.exe' : null,
                        !binaries.ffprobe.found ? 'ffprobe.exe' : null,
                      ]
                        .filter(Boolean)
                        .join(', ')}
                    </span>
                  </span>
                </div>
                <button
                  onClick={onQuickDownloadBinaries}
                  disabled={downloadingBins}
                  className="px-3 py-1.5 rounded-lg bg-electric-500/20 hover:bg-electric-500/30 disabled:opacity-50 text-sky-100 font-medium whitespace-nowrap transition-colors"
                >
                  {downloadingBins ? 'Downloading...' : 'Auto-Download'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Quiet Ready Footer */}
        {!needsGeminiKey && !missingBinaries && binaries && (
          <div className="mt-10 flex items-center justify-center gap-4 text-[11px] text-zinc-500">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500/80" />
              <span>yt-dlp &amp; FFmpeg ready</span>
            </span>
            <span className="text-zinc-800">|</span>
            <span>
              Mode:{' '}
              <span className="text-zinc-300 font-medium">
                {settings?.provider === 'gemini'
                  ? `Gemini Native Video (${settings.geminiModel})`
                  : `Local VLM (${settings?.localModel})`}
              </span>
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
