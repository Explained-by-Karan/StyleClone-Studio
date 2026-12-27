import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Youtube, ExternalLink, CheckCircle2, FileCode2 } from 'lucide-react';

const YOUTUBE_CHANNEL_URL = 'https://www.youtube.com/channel/UCckdQhdIb1xHqFdeVBmLPwg';

interface SubscribeModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SubscribeModal: React.FC<SubscribeModalProps> = ({ isOpen, onClose }) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubscribe = async () => {
    await window.styleClone.openExternal(YOUTUBE_CHANNEL_URL);
    onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="subscribe-modal-title"
    >
      <div className="relative w-full max-w-md rounded-2xl bg-obsidian-900/95 border border-zinc-800 shadow-2xl shadow-black/75 p-7 text-center animate-slide-up overflow-hidden">
        {/* Subtle ambient emerald glow behind success badge */}
        <div className="pointer-events-none absolute -top-16 left-1/2 -translate-x-1/2 w-56 h-36 bg-emerald-500/15 blur-[64px] rounded-full" />

        {/* Close (×) button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close popup"
          className="absolute top-3.5 right-3.5 h-8 w-8 rounded-lg flex items-center justify-center text-zinc-500 hover:text-zinc-100 hover:bg-zinc-800/80 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Green success checkmark badge */}
        <div className="relative mx-auto mb-5 w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center shadow-lg shadow-emerald-950/50">
          <CheckCircle2 className="w-7 h-7 text-emerald-400" />
        </div>

        {/* Title & Subtitle */}
        <h2
          id="subscribe-modal-title"
          className="relative text-xl font-bold tracking-tight text-white leading-snug"
        >
          Your skill file is generated successfully
        </h2>
        <p className="relative text-sm text-zinc-300 mt-2 leading-relaxed">
          Show some love ❤️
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
            onClick={onClose}
            className="w-full h-10 px-4 rounded-xl bg-zinc-800/70 hover:bg-zinc-800 border border-zinc-700/70 text-zinc-300 hover:text-white text-sm font-medium flex items-center justify-center gap-1.5 transition-colors"
          >
            <FileCode2 className="w-3.5 h-3.5 text-zinc-400" />
            <span>View SKILL.md</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
