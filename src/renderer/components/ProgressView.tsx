import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Circle,
  XCircle,
  ChevronDown,
  ChevronUp,
  Terminal,
  StopCircle,
  RotateCcw,
  ArrowLeft,
  Film,
  Scissors,
  Volume2,
  Clock,
  MonitorPlay,
} from 'lucide-react';
import { CutTelemetry, LogEntry, PipelineStep, VideoMetadata } from '@shared/types';
import { formatDuration } from '../lib/format';

interface ProgressViewProps {
  status: 'running' | 'completed' | 'error' | 'cancelled';
  steps: PipelineStep[];
  metadata: VideoMetadata | null;
  telemetry: CutTelemetry | null;
  logs: LogEntry[];
  error: string | null;
  onCancel: () => void;
  onBackHome: () => void;
  onRetry: () => void;
}

export const ProgressView: React.FC<ProgressViewProps> = ({
  status,
  steps,
  metadata,
  telemetry,
  logs,
  error,
  onCancel,
  onBackHome,
  onRetry,
}) => {
  const [logOpen, setLogOpen] = useState(true);
  const logEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (logOpen) {
      logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs.length, logOpen]);

  const completedCount = steps.filter((s) => s.status === 'done').length;
  const pct = status === 'completed' ? 100 : Math.min(96, Math.round((completedCount / 5) * 100 + (status === 'running' ? 8 : 0)));

  return (
    <div className="flex-1 overflow-y-auto px-6 py-8 studio-grid">
      <div className="max-w-3xl mx-auto space-y-5 animate-slide-up">
        {/* Video Metadata Header Card */}
        <div className="rounded-2xl bg-obsidian-900/95 border border-zinc-800/80 p-4 flex flex-col sm:flex-row gap-4 items-start sm:items-center shadow-xl shadow-black/40">
          <div className="w-full sm:w-44 aspect-video rounded-xl overflow-hidden bg-zinc-950 border border-zinc-800/90 shrink-0 relative">
            {metadata?.thumbnailUrl ? (
              <img
                src={metadata.thumbnailUrl}
                alt={metadata.title}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <Film className="w-7 h-7 text-zinc-700 animate-pulse" />
              </div>
            )}
            {metadata && metadata.durationSec > 0 && (
              <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/80 text-[10px] font-mono text-white">
                {formatDuration(metadata.durationSec)}
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium uppercase tracking-wider ${
                  status === 'running'
                    ? 'bg-accent-500/15 text-accent-300 border border-accent-500/30'
                    : status === 'error'
                      ? 'bg-red-500/15 text-red-300 border border-red-500/30'
                      : status === 'cancelled'
                        ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                        : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                }`}
              >
                {status === 'running' && <Loader2 className="w-3 h-3 animate-spin" />}
                {status === 'running'
                  ? 'Analyzing'
                  : status === 'error'
                    ? 'Failed'
                    : status === 'cancelled'
                      ? 'Cancelled'
                      : 'Complete'}
              </span>
            </div>

            <h2 className="text-base sm:text-lg font-semibold text-white leading-snug line-clamp-2">
              {metadata?.title || 'Fetching video metadata...'}
            </h2>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400">
              {metadata?.channel && <span className="truncate max-w-[200px]">{metadata.channel}</span>}
              {metadata?.durationSec ? (
                <span className="inline-flex items-center gap-1 font-mono text-zinc-300">
                  <Clock className="w-3 h-3 text-zinc-500" />
                  {formatDuration(metadata.durationSec)}
                </span>
              ) : null}
              {metadata?.resolutionLabel && metadata.resolutionLabel !== 'Unknown' && (
                <span className="inline-flex items-center gap-1 font-mono text-zinc-300">
                  <MonitorPlay className="w-3 h-3 text-zinc-500" />
                  {metadata.resolutionLabel}
                  {metadata.fps ? ` @ ${metadata.fps}fps` : ''}
                </span>
              )}
            </div>
          </div>

          {status === 'running' ? (
            <button
              onClick={onCancel}
              className="px-3.5 py-2 rounded-xl bg-zinc-800/90 hover:bg-red-500/20 border border-zinc-700 hover:border-red-500/40 text-zinc-200 hover:text-red-200 text-xs font-medium flex items-center gap-1.5 transition-colors shrink-0 self-start sm:self-center"
            >
              <StopCircle className="w-3.5 h-3.5" />
              Cancel
            </button>
          ) : (
            <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
              <button
                onClick={onRetry}
                className="px-3.5 py-2 rounded-xl bg-accent-600 hover:bg-accent-500 text-white text-xs font-medium flex items-center gap-1.5 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Retry
              </button>
              <button
                onClick={onBackHome}
                className="px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium flex items-center gap-1.5 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Home
              </button>
            </div>
          )}
        </div>

        {/* Measured Telemetry Strip (appears after Step 2) */}
        {telemetry && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 animate-fade-in">
            <div className="rounded-xl bg-obsidian-900/90 border border-zinc-800/70 px-3.5 py-2.5">
              <div className="flex items-center gap-1.5 text-[10px] text-zinc-500 uppercase tracking-wider">
                <Scissors className="w-3 h-3 text-electric-400" />
                Scene Cuts
              </div>
              <p className="text-sm font-mono font-semibold text-zinc-100 mt-1">
                {telemetry.detectedCutsCount}{' '}
                <span className="text-xs font-normal text-zinc-500">({telemetry.cutsPerMinute} CPM)</span>
              </p>
            </div>
            <div className="rounded-xl bg-obsidian-900/90 border border-zinc-800/70 px-3.5 py-2.5">
              <div className="flex items-center gap-1.5 text-[10px] text-zinc-500 uppercase tracking-wider">
                <Clock className="w-3 h-3 text-accent-400" />
                Avg Shot
              </div>
              <p className="text-sm font-mono font-semibold text-zinc-100 mt-1">
                {telemetry.avgShotDurationSec}s
              </p>
            </div>
            <div className="rounded-xl bg-obsidian-900/90 border border-zinc-800/70 px-3.5 py-2.5">
              <div className="flex items-center gap-1.5 text-[10px] text-zinc-500 uppercase tracking-wider">
                <Volume2 className="w-3 h-3 text-emerald-400" />
                Loudness
              </div>
              <p className="text-sm font-mono font-semibold text-zinc-100 mt-1">
                {telemetry.loudness.integratedLufs ?? 'N/A'}{' '}
                <span className="text-xs font-normal text-zinc-500">LUFS</span>
              </p>
            </div>
            <div className="rounded-xl bg-obsidian-900/90 border border-zinc-800/70 px-3.5 py-2.5">
              <div className="flex items-center gap-1.5 text-[10px] text-zinc-500 uppercase tracking-wider">
                <Film className="w-3 h-3 text-amber-400" />
                Keyframes
              </div>
              <p className="text-sm font-mono font-semibold text-zinc-100 mt-1">
                {telemetry.keyframeCount}{' '}
                <span className="text-xs font-normal text-zinc-500">({telemetry.contactSheetCount} sheets)</span>
              </p>
            </div>
          </div>
        )}

        {/* 5-Step Progress Tracker */}
        <div className="rounded-2xl bg-obsidian-900/95 border border-zinc-800/80 p-5 space-y-4">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-zinc-300">Pipeline Progress</span>
            <span className="font-mono text-zinc-400">{pct}%</span>
          </div>
          <div className="h-1.5 rounded-full bg-zinc-800/90 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                status === 'error'
                  ? 'bg-red-500'
                  : status === 'cancelled'
                    ? 'bg-amber-500'
                    : 'bg-gradient-to-r from-accent-500 to-electric-400'
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>

          <div className="space-y-2 pt-1">
            {steps.map((step) => {
              const isActive = step.status === 'active';
              const isDone = step.status === 'done';
              const isError = step.status === 'error';
              const isCancelled = step.status === 'cancelled';

              return (
                <div
                  key={step.id}
                  className={`flex items-start gap-3 px-3.5 py-2.5 rounded-xl border transition-colors ${
                    isActive
                      ? 'bg-accent-500/[0.08] border-accent-500/35'
                      : isDone
                        ? 'bg-emerald-500/[0.04] border-zinc-800/60'
                        : isError
                          ? 'bg-red-500/[0.08] border-red-500/35'
                          : 'bg-transparent border-transparent'
                  }`}
                >
                  <div className="mt-0.5 shrink-0">
                    {isDone ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    ) : isActive ? (
                      <Loader2 className="w-4 h-4 text-accent-400 animate-spin" />
                    ) : isError ? (
                      <XCircle className="w-4 h-4 text-red-400" />
                    ) : isCancelled ? (
                      <StopCircle className="w-4 h-4 text-amber-400" />
                    ) : (
                      <Circle className="w-4 h-4 text-zinc-700" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-[11px] text-zinc-500 shrink-0">
                        {step.id}/5
                      </span>
                      <span
                        className={`text-xs font-medium truncate ${
                          isActive
                            ? 'text-white'
                            : isDone
                              ? 'text-zinc-200'
                              : isError
                                ? 'text-red-200'
                                : 'text-zinc-500'
                        }`}
                      >
                        {step.label}
                      </span>
                    </div>
                    {step.detail && (
                      <span className="text-[11px] font-mono text-zinc-400 shrink-0 truncate max-w-[260px]">
                        {step.detail}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Error Box */}
        {error && (
          <div className="rounded-xl bg-red-500/10 border border-red-500/35 p-4 text-xs text-red-200 leading-relaxed whitespace-pre-wrap">
            <strong className="text-red-300 block mb-1">Error Details</strong>
            {error}
          </div>
        )}

        {/* Collapsible Live Log Console */}
        <div className="rounded-2xl bg-obsidian-900/95 border border-zinc-800/80 overflow-hidden">
          <button
            onClick={() => setLogOpen((o) => !o)}
            className="w-full px-4 py-2.5 flex items-center justify-between text-xs text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40 transition-colors"
          >
            <span className="flex items-center gap-2 font-medium">
              <Terminal className="w-3.5 h-3.5 text-zinc-500" />
              Live Console
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400">
                {logs.length}
              </span>
            </span>
            {logOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {logOpen && (
            <div className="max-h-56 overflow-y-auto px-4 py-3 bg-obsidian-950 border-t border-zinc-800/70 font-mono text-[11px] space-y-1">
              {logs.length === 0 ? (
                <p className="text-zinc-600">Waiting for pipeline logs...</p>
              ) : (
                logs.map((entry, idx) => (
                  <div key={idx} className="flex gap-2.5 leading-relaxed">
                    <span className="text-zinc-600 shrink-0">{entry.timestamp}</span>
                    <span
                      className={
                        entry.level === 'error'
                          ? 'text-red-400'
                          : entry.level === 'warn'
                            ? 'text-amber-400'
                            : entry.level === 'success'
                              ? 'text-emerald-400'
                              : 'text-zinc-300'
                      }
                    >
                      {entry.message}
                    </span>
                  </div>
                ))
              )}
              <div ref={logEndRef} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
