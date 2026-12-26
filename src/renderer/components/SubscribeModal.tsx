import React, { useEffect, useState } from 'react';
import { X, Youtube, ExternalLink, ArrowRight } from 'lucide-react';

const YOUTUBE_CHANNEL_URL = 'https://www.youtube.com/channel/UCckdQhdIb1xHqFdeVBmLPwg';

interface SubscribeModalProps {
  open: boolean;
  onClose: (dontShowAgain: boolean) => void;
}

export const SubscribeModal: React.FC<SubscribeModalProps> = ({ open, onClose }) => {
  const [dontShowAgain, setDontShowAgain] = useState(false);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose(dontShowAgain);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, dontShowAgain, onClose]);

  if (!open) return null;

  const handleSubscribe = async () => {
    await window.styleClone.openExternal(YOUTUBE_CHANNEL_URL);
    onClose(dontShowAgain);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="subscribe-modal-title"
    >
      <div className="relative w-full max-w-md rounded-2xl bg-obsidian-900/95 border border-zinc-800 shadow-2xl shadow-black/75 p-7 text-center animate-slide-up overflow-hidden">
        {/* Subtle ambient red glow behind icon */}
        <div className="pointer-events-none absolute -top-16 left-1/2 -translate-x-1/2 w-56 h-36 bg-red-600/15 blur-[64px] rounded-full" />

        {/* Close (×) button */}
        <button
          type="button"
          onClick={() => onClose(dontShowAgain)}
          aria-label="Close popup"
          className="absolute top-3.5 right-3.5 h-8 w-8 rounded-lg flex items-center justify-center text-zinc-500 hover:text-zinc-100 hover:bg-zinc-800/80 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Clean YouTube icon badge */}
        <div className="relative mx-auto mb-5 w-14 h-14 rounded-2xl bg-red-600/15 border border-red-500/30 flex items-center justify-center shadow-lg shadow-red-950/50">
          <Youtube className="w-7 h-7 text-red-500" />
        </div>

        {/* Title & Subtitle */}
        <h2
          id="subscribe-modal-title"
          className="relative text-xl font-bold tracking-tight text-white"
        >
          Subscribe on YouTube
        </h2>
        <p className="relative text-sm text-zinc-400 mt-2.5 leading-relaxed max-w-sm mx-auto">
          Support the creator behind StyleClone Studio and stay updated with new AI editing tools &amp; workflows.
        </p>

        {/* Actions */}
        <div className="relative mt-6 space-y-2.5">
          <button
            type="button"
            onClick={() => void handleSubscribe()}
            className="w-full h-11 px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors shadow-lg shadow-red-600/25"
          >
            <Youtube className="w-4 h-4" />
            <span>Subscribe on YouTube</span>
            <ExternalLink className="w-3.5 h-3.5 opacity-80" />
          </button>

          <button
            type="button"
            onClick={() => onClose(dontShowAgain)}
            className="w-full h-10 px-4 rounded-xl bg-zinc-800/80 hover:bg-zinc-800 border border-zinc-700/80 text-zinc-200 text-sm font-medium flex items-center justify-center gap-1.5 transition-colors"
          >
            <span>Continue to App</span>
            <ArrowRight className="w-3.5 h-3.5 text-zinc-400" />
          </button>
        </div>

        {/* Don't show again checkbox */}
        <label className="relative mt-5 inline-flex items-center gap-2 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer select-none transition-colors">
          <input
            type="checkbox"
            checked={dontShowAgain}
            onChange={(e) => setDontShowAgain(e.target.checked)}
            className="w-3.5 h-3.5 rounded accent-accent-500 cursor-pointer"
          />
          <span>Don&apos;t show this again</span>
        </label>
      </div>
    </div>
  );
};
