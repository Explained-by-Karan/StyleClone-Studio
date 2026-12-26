import React from 'react';
import { Trash2, FileCode2, FolderOpen, Clock, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { HistoryItem } from '@shared/types';
import { formatDuration, formatRelativeDate } from '../lib/format';

interface HistoryDrawerProps {
  open: boolean;
  items: HistoryItem[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onOpenOutputFolder: () => void;
}

export const HistoryDrawer: React.FC<HistoryDrawerProps> = ({
  open,
  items,
  activeId,
  onSelect,
  onDelete,
  onOpenOutputFolder,
}) => {
  if (!open) return null;

  return (
    <aside className="w-72 shrink-0 bg-obsidian-900 border-r border-zinc-800/70 flex flex-col animate-fade-in">
      <div className="px-4 py-3 border-b border-zinc-800/60 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Clock className="w-3.5 h-3.5 text-zinc-500" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            History
          </h2>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400">
            {items.length}
          </span>
        </div>
        <button
          onClick={onOpenOutputFolder}
          title="Open Output Folder"
          className="text-zinc-500 hover:text-zinc-200 transition-colors p-1 rounded hover:bg-zinc-800"
        >
          <FolderOpen className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {items.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <FileCode2 className="w-7 h-7 text-zinc-700 mx-auto mb-2.5" />
            <p className="text-xs text-zinc-500 leading-relaxed">
              Past generated <code className="text-zinc-400">SKILL.md</code> files will appear here.
            </p>
          </div>
        ) : (
          items.map((item) => {
            const isSelected = activeId === item.id;
            return (
              <div
                key={item.id}
                onClick={() => onSelect(item.id)}
                className={`group relative rounded-xl p-2 cursor-pointer transition-all border ${
                  isSelected
                    ? 'bg-accent-500/10 border-accent-500/40'
                    : 'bg-transparent border-transparent hover:bg-zinc-800/50 hover:border-zinc-800'
                }`}
              >
                <div className="flex gap-2.5 items-start">
                  <div className="w-16 h-10 rounded-md overflow-hidden bg-zinc-900 shrink-0 relative border border-zinc-800/80">
                    {item.thumbnailUrl ? (
                      <img
                        src={item.thumbnailUrl}
                        alt=""
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <FileCode2 className="w-4 h-4 text-zinc-600" />
                      </div>
                    )}
                    <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/80 text-[9px] font-mono text-zinc-200 leading-tight">
                      {formatDuration(item.durationSec)}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1 pr-4">
                    <p className="text-xs font-medium text-zinc-200 truncate leading-snug">
                      {item.title}
                    </p>
                    <p className="text-[10px] font-mono text-accent-400/90 truncate mt-0.5">
                      {item.skillName}
                    </p>
                    <div className="flex items-center gap-1.5 mt-1 text-[10px] text-zinc-500">
                      {item.validation?.valid ? (
                        <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
                      )}
                      <span>{formatRelativeDate(item.createdAt)}</span>
                      <span>·</span>
                      <span className="uppercase">{item.provider}</span>
                    </div>
                  </div>
                </div>

                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete(item.id);
                  }}
                  title="Remove from history"
                  className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 p-1 rounded-md text-zinc-500 hover:text-red-400 hover:bg-zinc-900/90 transition-all"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};
