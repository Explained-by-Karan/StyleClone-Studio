import { LocalConnectionTestResult } from '../../shared/types';
import { ContactSheetAsset, MediaLogFn } from '../mediaEngine';

interface OpenAIChatResponse {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
  error?: { message?: string };
}

function normalizeEndpoint(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export async function testLocalVlmConnection(
  endpoint: string,
  apiKey?: string
): Promise<LocalConnectionTestResult> {
  const base = normalizeEndpoint(endpoint);
  try {
    const headers: Record<string, string> = {};
    if (apiKey?.trim()) headers.Authorization = `Bearer ${apiKey.trim()}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(`${base}/models`, { headers, signal: controller.signal });
    clearTimeout(timer);

    if (!res.ok) {
      return {
        ok: false,
        message: `Server responded with HTTP ${res.status}. Verify the OpenAI-compatible endpoint URL (e.g. http://localhost:11434/v1).`,
        models: [],
      };
    }

    const data = (await res.json()) as { data?: Array<{ id?: string }> };
    const models = Array.isArray(data.data)
      ? data.data.map((m) => m.id).filter((id): id is string => Boolean(id))
      : [];

    return {
      ok: true,
      message: models.length > 0 ? `Connected! Found ${models.length} model(s).` : 'Connected! Server responded OK.',
      models,
    };
  } catch (err) {
    return {
      ok: false,
      message: `Cannot reach ${base}: ${(err as Error).message}`,
      models: [],
    };
  }
}

async function callOpenAICompatible(params: {
  endpoint: string;
  apiKey?: string;
  model: string;
  systemPrompt: string;
  userContent: string | Array<Record<string, unknown>>;
  temperature: number;
  signal?: AbortSignal;
}): Promise<string> {
  const base = normalizeEndpoint(params.endpoint);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (params.apiKey?.trim()) {
    headers.Authorization = `Bearer ${params.apiKey.trim()}`;
  }

  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers,
    signal: params.signal,
    body: JSON.stringify({
      model: params.model,
      temperature: params.temperature,
      messages: [
        { role: 'system', content: params.systemPrompt },
        { role: 'user', content: params.userContent },
      ],
    }),
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Local VLM API HTTP ${res.status}: ${text.slice(0, 400)}`);
  }

  let data: OpenAIChatResponse;
  try {
    data = JSON.parse(text) as OpenAIChatResponse;
  } catch {
    throw new Error(`Local VLM returned non-JSON response: ${text.slice(0, 300)}`);
  }

  const content = data.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new Error(data.error?.message || 'Local VLM returned empty content.');
  }
  return content;
}

export async function runLocalVlmTwoStage(params: {
  endpoint: string;
  apiKey?: string;
  model: string;
  contactSheets: ContactSheetAsset[];
  telemetrySummary: string;
  stage1Prompt: string;
  stage2Prompt: string;
  signal: AbortSignal;
  log: MediaLogFn;
  onStage1Complete: (blueprint: string) => void;
}): Promise<{ blueprint: string; skillMarkdown: string }> {
  const { endpoint, apiKey, model, contactSheets, telemetrySummary, stage1Prompt, stage2Prompt, signal, log, onStage1Complete } =
    params;

  log('info', `Sending ${contactSheets.length} timestamped contact sheet(s) + telemetry to local VLM (${model})...`);

  const userParts: Array<Record<string, unknown>> = [
    {
      type: 'text',
      text:
        `Analyze this single video using the attached timestamped 2x2 keyframe contact sheets (read left-to-right, top-to-bottom), ` +
        `the transcript, and the measured ffmpeg/ffprobe telemetry below. ` +
        `Transparently state that visual inspection was performed via sampled contact sheets (not continuous native audio/video) and never fabricate unverified metrics.\n\n` +
        telemetrySummary,
    },
  ];

  for (const sheet of contactSheets) {
    userParts.push({
      type: 'text',
      text: `Contact Sheet #${sheet.index} covering ${sheet.timeRangeLabel}:`,
    });
    userParts.push({
      type: 'image_url',
      image_url: {
        url: sheet.base64DataUrl,
      },
    });
  }

  const blueprint = await callOpenAICompatible({
    endpoint,
    apiKey,
    model,
    systemPrompt: stage1Prompt,
    userContent: userParts,
    temperature: 0.25,
    signal,
  });

  log('success', `Stage 1 complete (${blueprint.split(/\s+/).length} words).`);
  onStage1Complete(blueprint);

  log('info', `Running Stage 2 on local model (${model}) to compile standalone SKILL.md...`);
  const skillMarkdown = await callOpenAICompatible({
    endpoint,
    apiKey,
    model,
    systemPrompt: stage2Prompt,
    userContent:
      `Compile the following Stage 1 Single-Video Style Blueprint into a completely standalone, production-ready SKILL.md. ` +
      `Output ONLY raw SKILL.md starting immediately with --- (zero preamble, zero outer markdown fences, zero references to the source video, zero placeholders).\n\n` +
      `=== STAGE 1 SINGLE-VIDEO STYLE BLUEPRINT ===\n\n${blueprint}`,
    temperature: 0.2,
    signal,
  });

  log('success', `Stage 2 complete (${skillMarkdown.split(/\s+/).length} words).`);
  return { blueprint, skillMarkdown };
}

export async function runLocalVlmAutoFix(params: {
  endpoint: string;
  apiKey?: string;
  model: string;
  skillMarkdown: string;
  issuesSummary: string;
}): Promise<string> {
  return callOpenAICompatible({
    endpoint: params.endpoint,
    apiKey: params.apiKey,
    model: params.model,
    temperature: 0.15,
    systemPrompt:
      'You are a strict SKILL.md repair editor. Return ONLY the complete, corrected standalone SKILL.md starting directly on line 1 with ---. Remove all outer markdown code fences, fix YAML frontmatter so name matches ^[a-z0-9-]+$ and description is non-empty, and replace every placeholder token ([INSERT, TBD, TODO, etc.) with concrete operational style values consistent with the rest of the document. Preserve every section and rule.',
    userContent: `Fix these validation issues in the SKILL.md below:\n${params.issuesSummary}\n\n=== CURRENT SKILL.MD ===\n${params.skillMarkdown}`,
  });
}
