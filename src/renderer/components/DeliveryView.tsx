import React, { useState } from 'react';
import {
  Download,
  Copy,
  Check,
  FolderOpen,
  Plus,
  FileCode2,
  Layers,
  CheckCircle2,
  AlertTriangle,
  Wand2,
  Code2,
  Eye,
  ExternalLink,
  Loader2,
} from 'lucide-react';
import { AnalysisResult } from '@shared/types';
import { MarkdownPreview } from './MarkdownPreview';
import { formatDuration } from '../lib/format';

interface DeliveryViewProps {
  result: AnalysisResult;
  onAnalyzeAnother: () => void;
  onResultUpdated: (updated: AnalysisResult) => void;
}

export const DeliveryView: React.FC<DeliveryViewProps> = ({
  result,
  onAnalyzeAnother,
  onResultUpdated,
}) => {
  const [tab, setTab] = useState<'skill' | 'blueprint'>('skill');
  const [rawMode, setRawMode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState<string | null>(null);
  const [autoFixing, setAutoFixing] = useState(false);
  const [fixError, setFixError] = useState<string | null>(null);

  const { item, skillMarkdown, blueprintMarkdown, validation } = result;
  const activeContent = tab === 'skill' ? skillMarkdown : blueprintMarkdown;

  const handleCopy = async () => {
    await window.styleClone.copyToClipboard(skillMarkdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = async () => {
    setSaving(true);
    try {
      const res = await window.styleClone.saveSkillAs(item.skillFileName, skillMarkdown);
      if (res.saved) {
        setSavedToast(`Saved to ${res.filePath}`);
        setTimeout(() => setSavedToast(null), 3500);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleOpenFolder = async () => {
    await window.styleClone.openFolder(item.skillFilePath);
  };

  const handleAutoFix = async () => {
    setAutoFixing(true);
    setFixError(null);
    try {
      const updated = await window.styleClone.autoFixSkill(item.id);
      onResultUpdated(updated);
    } catch (err) {
      setFixError((err as Error).message || 'Auto-fix failed.');
    } finally {
      setAutoFixing(false);
    }
  };

  const hasIssues =
    !validation.valid || validation.errors.length > 0 || validation.placeholders.length > 0;

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-obsidian-950">
      {/* Top Action Toolbar */}
      <div className="shrink-0 px-5 py-3.5 border-b border-zinc-800/70 bg-obsidian-900/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {item.thumbnailUrl && (
            <img
              src={item.thumbnailUrl}
              alt=""
              className="w-16 h-10 rounded-lg object-cover border border-zinc-800 shrink-0 hidden sm:block"
            />
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-white truncate">{item.title}</h2>
              <button
                onClick={() => window.styleClone.openExternal(item.url)}
                title="Open source video in browser"
                className="text-zinc-500 hover:text-zinc-200 transition-colors shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400 mt-0.5">
              <span className="font-mono text-accent-400">{item.skillFileName}</span>
              <span className="text-zinc-700">•</span>
              <span className="font-mono">{formatDuration(item.durationSec)}</span>
              <span className="text-zinc-700">•</span>
              <span className="font-mono">{validation.wordCount} words</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            onClick={handleDownload}
            disabled={saving}
            className="h-9 px-3.5 rounded-xl bg-accent-600 hover:bg-accent-500 text-white text-xs font-medium flex items-center gap-1.5 transition-colors shadow-lg shadow-accent-600/20"
          >
            <Download className="w-3.5 h-3.5" />
            Download SKILL.md
          </button>
          <button
            onClick={handleCopy}
            className="h-9 px-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-medium flex items-center gap-1.5 transition-colors border border-zinc-700/80"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied!' : 'Copy'}
          </button>
          <button
            onClick={handleOpenFolder}
            className="h-9 px-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-medium flex items-center gap-1.5 transition-colors border border-zinc-700/80"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            Open Folder
          </button>
          <button
            onClick={onAnalyzeAnother}
            className="h-9 px-3 rounded-xl bg-obsidian-950 hover:bg-zinc-800 text-zinc-300 text-xs font-medium flex items-center gap-1.5 transition-colors border border-zinc-800"
          >
            <Plus className="w-3.5 h-3.5" />
            Analyze Another
          </button>
        </div>
      </div>

      {/* Validation Status + Tabs Bar */}
      <div className="shrink-0 px-5 py-2.5 border-b border-zinc-800/60 bg-obsidian-950 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 bg-zinc-900/90 p-1 rounded-xl border border-zinc-800/80">
          <button
            onClick={() => setTab('skill')}
            className={`px-3 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors ${
              tab === 'skill'
                ? 'bg-zinc-800 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <FileCode2 className="w-3.5 h-3.5 text-accent-400" />
            SKILL.md
          </button>
          <button
            onClick={() => setTab('blueprint')}
            className={`px-3 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors ${
              tab === 'blueprint'
                ? 'bg-zinc-800 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-electric-400" />
            Style Blueprint
          </button>
        </div>

        <div className="flex items-center gap-2">
          {/* Validation pill */}
          {validation.valid && !hasIssues ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-[11px] font-medium text-emerald-300">
              <CheckCircle2 className="w-3.5 h-3.5" />
              YAML valid · 0 placeholders
            </span>
          ) : (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-[11px] font-medium text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5" />
                {validation.errors.length + validation.placeholders.length} issue(s) found
              </span>
              <button
                onClick={handleAutoFix}
                disabled={autoFixing}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-50 border border-amber-500/40 text-[11px] font-medium text-amber-100 transition-colors"
              >
                {autoFixing ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Wand2 className="w-3 h-3" />
                )}
                {autoFixing ? 'Fixing...' : 'Auto-Fix'}
              </button>
            </div>
          )}

          {/* Raw vs Rendered toggle */}
          <button
            onClick={() => setRawMode((r) => !r)}
            title={rawMode ? 'Switch to Rendered Preview' : 'Switch to Raw Markdown'}
            className="h-7 px-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-400 hover:text-zinc-100 flex items-center gap-1.5 transition-colors"
          >
            {rawMode ? <Eye className="w-3 h-3" /> : <Code2 className="w-3 h-3" />}
            {rawMode ? 'Preview' : 'Raw'}
          </button>
        </div>
      </div>

      {/* Saved Toast */}
      {savedToast && (
        <div className="px-5 py-2 bg-emerald-500/10 border-b border-emerald-500/25 text-xs text-emerald-300">
          {savedToast}
        </div>
      )}

      {/* Detailed Validation Banner (when issues exist) */}
      {tab === 'skill' && hasIssues && (
        <div className="px-5 py-3 bg-amber-500/[0.06] border-b border-amber-500/20 text-xs text-amber-200 space-y-1">
          {validation.errors.map((err, i) => (
            <div key={`e-${i}`}>• {err}</div>
          ))}
          {validation.placeholders.slice(0, 6).map((p, i) => (
            <div key={`p-${i}`} className="font-mono text-[11px] text-amber-300/90">
              • Line {p.line}: unresolved placeholder &quot;{p.token}&quot;
            </div>
          ))}
          {fixError && <div className="text-red-300 mt-1">Auto-Fix error: {fixError}</div>}
        </div>
      )}

      {/* Main Content Pane */}
      <div className="flex-1 overflow-y-auto px-6 py-6">
        <div className="max-w-4xl mx-auto">
          {activeContent ? (
            <MarkdownPreview
              markdown={activeContent}
              rawMode={rawMode}
              showFrontmatterCard={tab === 'skill'}
            />
          ) : (
            <div className="py-16 text-center text-sm text-zinc-500">
              No {tab === 'blueprint' ? 'Style Blueprint' : 'SKILL.md'} content found for this item.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
