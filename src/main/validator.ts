import YAML from 'yaml';
import { PlaceholderIssue, SkillValidationResult } from '../shared/types';

const KEBAB_CASE_REGEX = /^[a-z0-9-]+$/;

const PLACEHOLDER_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: '[INSERT', regex: /\[INSERT[^\]]*\]?/gi },
  { label: 'TBD', regex: /\bTBD\b/g },
  { label: 'TODO', regex: /\bTODO\b/g },
  { label: 'FIXME', regex: /\bFIXME\b/g },
  { label: 'XXX', regex: /\bXXX\b/g },
  { label: '<INSERT', regex: /<INSERT[^>]*>?/gi },
  { label: '[YOUR_', regex: /\[YOUR_[A-Z0-9_]+\]/gi },
  { label: '[PLACEHOLDER', regex: /\[PLACEHOLDER[^\]]*\]?/gi },
];

/**
 * Strips accidental outer markdown fences (e.g., ```markdown ... ``` or ```yaml ... ```)
 * and trims leading chatter before the opening YAML frontmatter delimiter.
 */
export function stripOuterFences(raw: string): { content: string; stripped: boolean } {
  let text = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
  let stripped = false;

  // Match complete wrapping fence: ```markdown\n...\n```
  const fenceMatch = text.match(/^```[a-zA-Z0-9_-]*\n([\s\S]*?)\n```$/);
  if (fenceMatch) {
    text = fenceMatch[1].trim();
    stripped = true;
  } else if (/^```[a-zA-Z0-9_-]*\n/.test(text)) {
    text = text.replace(/^```[a-zA-Z0-9_-]*\n/, '');
    text = text.replace(/\n```$/, '').trim();
    stripped = true;
  }

  // Strip any accidental conversational preamble before the first frontmatter `---`
  if (!text.startsWith('---')) {
    const fmStart = text.indexOf('\n---\n');
    if (fmStart !== -1 && fmStart < 600) {
      const candidate = text.slice(fmStart + 1).trim();
      if (/^---\n[\s\S]*?\nname\s*:/i.test(candidate)) {
        text = candidate;
        stripped = true;
      }
    }
  }

  // Ensure trailing newline
  if (!text.endsWith('\n')) text += '\n';

  return { content: text, stripped };
}

export function slugifyKebab(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'custom-video-style'
  );
}

/**
 * Deterministic cleanup for outer fences and minor YAML formatting glitches.
 */
export function normalizeFrontmatter(markdown: string, fallbackTitle: string): string {
  const { content } = stripOuterFences(markdown);
  const fmRegex = /^---\n([\s\S]*?)\n---(\n|$)/;
  const match = content.match(fmRegex);
  if (!match) {
    const safeName = slugifyKebab(`${fallbackTitle}-style`);
    const safeDesc = `Recreate the visual identity, pacing, motion graphics, typography, camera language, and sound design extracted into this standalone production skill across raw footage, topics, scripts, or voiceovers.`;
    return `---\nname: ${safeName}\ndescription: "${safeDesc}"\n---\n\n${content}`;
  }

  try {
    const doc = YAML.parse(match[1]) as Record<string, unknown> | null;
    if (!doc || typeof doc !== 'object') return content;
    const rawName = typeof doc.name === 'string' ? doc.name : fallbackTitle;
    const fixedName = slugifyKebab(rawName);
    const rawDesc = typeof doc.description === 'string' ? doc.description.trim() : '';
    const fixedDesc =
      rawDesc ||
      'Standalone video editing and motion-design style skill supporting raw footage, topic, script, and voiceover workflows.';

    const rest = content.slice(match[0].length);
    const yamlBlock = YAML.stringify({
      ...doc,
      name: fixedName,
      description: fixedDesc,
    }).trim();

    return `---\n${yamlBlock}\n---\n${rest.startsWith('\n') ? '' : '\n'}${rest}`;
  } catch {
    return content;
  }
}

export function validateSkillMarkdown(rawInput: string): {
  cleaned: string;
  validation: SkillValidationResult;
} {
  const { content, stripped } = stripOuterFences(rawInput);
  const errors: string[] = [];
  const warnings: string[] = [];

  let frontmatterFound = false;
  let name: string | null = null;
  let nameValid = false;
  let description: string | null = null;
  let descriptionValid = false;

  const fmMatch = content.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!fmMatch) {
    errors.push('Missing YAML frontmatter delimited by --- at the top of the file.');
  } else {
    frontmatterFound = true;
    try {
      const parsed = YAML.parse(fmMatch[1]) as Record<string, unknown> | null;
      if (!parsed || typeof parsed !== 'object') {
        errors.push('YAML frontmatter did not parse as a key-value mapping.');
      } else {
        if (typeof parsed.name === 'string' && parsed.name.trim()) {
          name = parsed.name.trim();
          nameValid = KEBAB_CASE_REGEX.test(name);
          if (!nameValid) {
            errors.push(`Frontmatter "name" ("${name}") must strictly match ^[a-z0-9-]+$ (lowercase kebab-case).`);
          }
        } else {
          errors.push('Frontmatter is missing a non-empty "name" field.');
        }

        if (typeof parsed.description === 'string' && parsed.description.trim()) {
          description = parsed.description.trim();
          descriptionValid = description.length >= 12;
          if (!descriptionValid) {
            warnings.push('Frontmatter "description" is very short; consider expanding it.');
          }
        } else {
          errors.push('Frontmatter is missing a non-empty "description" field.');
        }
      }
    } catch (err) {
      errors.push(`Invalid YAML syntax in frontmatter: ${(err as Error).message}`);
    }
  }

  // Scan for unresolved placeholders outside YAML comments
  const placeholders: PlaceholderIssue[] = [];
  const lines = content.split('\n');
  lines.forEach((line, idx) => {
    for (const pattern of PLACEHOLDER_PATTERNS) {
      pattern.regex.lastIndex = 0;
      const m = pattern.regex.exec(line);
      if (m) {
        // Ignore rule-mentioning prohibitions like: NEVER output `[INSERT`, `TBD`, `TODO`
        const lowerLine = line.toLowerCase();
        if (
          lowerLine.includes('never output') ||
          lowerLine.includes('never use') ||
          lowerLine.includes('no placeholder') ||
          lowerLine.includes('zero placeholder') ||
          lowerLine.includes('banned')
        ) {
          continue;
        }
        placeholders.push({
          token: m[0],
          line: idx + 1,
          excerpt: line.trim().slice(0, 120),
        });
        break;
      }
    }
  });

  if (placeholders.length > 0) {
    warnings.push(`Detected ${placeholders.length} potential unresolved placeholder(s). Use Auto-Fix to resolve them.`);
  }

  const wordCount = content.trim() ? content.trim().split(/\s+/).length : 0;
  const lineCount = lines.length;

  if (wordCount < 400) {
    warnings.push(`Generated SKILL.md is relatively short (${wordCount} words). It may lack operational precision.`);
  }

  const valid =
    frontmatterFound && nameValid && descriptionValid && errors.length === 0 && placeholders.length === 0;

  return {
    cleaned: content,
    validation: {
      valid,
      fencesStripped: stripped,
      frontmatterFound,
      name,
      nameValid,
      description,
      descriptionValid,
      placeholders,
      errors,
      warnings,
      wordCount,
      lineCount,
    },
  };
}
