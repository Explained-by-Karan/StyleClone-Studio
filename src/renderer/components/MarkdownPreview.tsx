import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { splitFrontmatter } from '../lib/format';

interface MarkdownPreviewProps {
  markdown: string;
  rawMode?: boolean;
  showFrontmatterCard?: boolean;
}

export const MarkdownPreview: React.FC<MarkdownPreviewProps> = ({
  markdown,
  rawMode = false,
  showFrontmatterCard = true,
}) => {
  if (rawMode) {
    return (
      <pre className="w-full h-full overflow-auto p-5 bg-obsidian-950/90 rounded-xl border border-zinc-800/70 font-mono text-xs leading-relaxed text-zinc-300 whitespace-pre-wrap break-words select-text">
        {markdown}
      </pre>
    );
  }

  const { frontmatter, body } = showFrontmatterCard
    ? splitFrontmatter(markdown)
    : { frontmatter: null, body: markdown };

  return (
    <div className="space-y-4 select-text">
      {frontmatter && (
        <div className="rounded-xl border border-accent-500/25 bg-accent-500/[0.06] p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-mono uppercase tracking-wider text-accent-400 font-semibold">
              YAML Frontmatter
            </span>
          </div>
          <pre className="font-mono text-xs text-zinc-200 whitespace-pre-wrap leading-relaxed">
            {frontmatter}
          </pre>
        </div>
      )}

      <div className="sc-prose">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{body}</ReactMarkdown>
      </div>
    </div>
  );
};
