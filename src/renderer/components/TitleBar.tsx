import React, { useEffect, useState } from 'react';
import {
  Minus,
  Square,
  Copy,
  X,
  Settings,
  PanelLeft,
  Sparkles,
} from 'lucide-react';
import { SafeAppSettings } from '@shared/types';

interface TitleBarProps {
  historyOpen: boolean;
  onToggleHistory: () => void;
  onOpenSettings: () => void;
  onGoHome: () => void;
  settings: SafeAppSettings | null;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  historyOpen,
  onToggleHistory,
  onOpenSettings,
  onGoHome,
  settings,
}) => {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    window.styleClone.windowIsMaximized().then(setMaximized).catch(() => {});
  }, []);

  const handleMaxToggle = async () => {
    const next = await window.styleClone.windowMaximizeToggle();
    setMaximized(next);
  };

  return (
    <header className="h-11 shrink-0 bg-obsidian-950/95 border-b border-zinc-800/70 flex items-center justify-between px-2 app-drag select-none z-40">
      {/* Left: History toggle + Brand */}
      <div className="flex items-center gap-1.5 app-no-drag">
        <button
          onClick={onToggleHistory}
          title={historyOpen ? 'Collapse History' : 'Open History'}
          className={`h-8 w-8 rounded-lg flex items-center justify-center transition-colors ${
            historyOpen
              ? 'bg-zinc-800/90 text-zinc-100'
              : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/60'
          }`}
        >
          <PanelLeft className="w-4 h-4" />
        </button>

        <button
          onClick={onGoHome}
          className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-zinc-800/50 transition-colors"
        >
          <div className="w-5 h-5 rounded-md bg-gradient-to-br from-accent-500 to-electric-500 flex items-center justify-center shadow-sm shadow-accent-500/30">
            <Sparkles className="w-3 h-3 text-white" />
          </div>
          <span className="inline-flex items-baseline leading-none">
            <span className="text-[15px] font-semibold tracking-tight text-zinc-100 leading-none">
              StyleClone
            </span>
            <span className="ml-1.5 text-[9.5px] font-normal text-zinc-400 leading-none">
              by Karan
            </span>
          </span>
        </button>
      </div>

      {/* Right: Provider badge + Settings + Window controls */}
      <div className="flex items-center gap-1 app-no-drag">
        {settings && (
          <button
            onClick={onOpenSettings}
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 mr-1 rounded-full bg-zinc-900 border border-zinc-800/90 hover:border-zinc-700 text-[11px] text-zinc-400 hover:text-zinc-200 transition-colors"
            title="Switch AI Provider in Settings"
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                settings.provider === 'gemini'
                  ? settings.hasGeminiApiKey
                    ? 'bg-emerald-400'
                    : 'bg-amber-400'
                  : 'bg-electric-400'
              }`}
            />
            <span className="font-mono">
              {settings.provider === 'gemini' ? settings.geminiModel : settings.localModel}
            </span>
          </button>
        )}

        <button
          onClick={onOpenSettings}
          title="Settings"
          className="h-8 w-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/60 transition-colors mr-1"
        >
          <Settings className="w-4 h-4" />
        </button>

        <div className="h-4 w-px bg-zinc-800/90 mr-1" />

        <button
          onClick={() => window.styleClone.windowMinimize()}
          title="Minimize"
          className="h-8 w-9 rounded-md flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/70 transition-colors"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={handleMaxToggle}
          title={maximized ? 'Restore' : 'Maximize'}
          className="h-8 w-9 rounded-md flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/70 transition-colors"
        >
          {maximized ? <Copy className="w-3 h-3" /> : <Square className="w-3 h-3" />}
        </button>
        <button
          onClick={() => window.styleClone.windowClose()}
          title="Close"
          className="h-8 w-9 rounded-md flex items-center justify-center text-zinc-400 hover:text-white hover:bg-red-600/85 transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </header>
  );
};
