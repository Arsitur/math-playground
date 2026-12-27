import { prefs } from '../theme/prefs.svelte';
import { getApiKey, type AiProviderId } from './keys';
import { buildSketchPrompt, type SketchFormat } from './prompts';

export interface SketchConvertRequest {
  image: Blob;
  format: SketchFormat;
  hint?: string;
  signal?: AbortSignal;
}

export interface SketchConvertResult {
  raw: string;
  format: SketchFormat;
  provider: string;
}

export interface SketchConverter {
  id: string;
  label: string;
  convert(req: SketchConvertRequest): Promise<SketchConvertResult>;
}

const converters = new Map<string, SketchConverter>();

/** Registers a pluggable sketch converter adapter (replaces any existing converter with the same id). */
export function registerSketchConverter(converter: SketchConverter): void {
  converters.set(converter.id, converter);
}

/** Lists all registered sketch converters in registration order. */
export function listSketchConverters(): SketchConverter[] {
  return [...converters.values()];
}

/** Returns a registered sketch converter by id, or `undefined` if missing. */
export function getSketchConverter(id: string): SketchConverter | undefined {
  return converters.get(id);
}

function validateHttpUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new Error('Invalid local AI endpoint URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Local AI endpoint URL must use http:// or https://.');
  }
  return parsed.toString();
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function extractOpenAiText(payload: unknown): string {
  const choices = (payload as { choices?: Array<{ message?: { content?: unknown } }> })?.choices;
  const content = choices?.[0]?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'object' && part !== null && 'text' in part ? String((part as { text: unknown }).text) : ''))
      .join('');
  }
  return '';
}

function extractGeminiText(payload: unknown): string {
  const candidates = (payload as { candidates?: Array<{ content?: { parts?: Array<{ text?: unknown }> } }> })?.candidates;
  const parts = candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('');
}

function extractAnthropicText(payload: unknown): string {
  const blocks = (payload as { content?: Array<{ type?: string; text?: unknown }> })?.content;
  if (!Array.isArray(blocks)) return '';
  return blocks
    .filter((b) => b?.type === 'text' && typeof b.text === 'string')
    .map((b) => String(b.text))
    .join('');
}

async function requireKey(provider: Exclude<AiProviderId, 'none' | 'local'>, label: string): Promise<string> {
  const key = await getApiKey(provider);
  if (!key) {
    throw new Error(`No API key set for ${label}. Add one in Settings → AI.`);
  }
  return key;
}

async function checkOk(res: Response, label: string): Promise<void> {
  if (res.ok) return;
  let detail = '';
  try {
    const body = await res.text();
    if (body) detail = `: ${body.slice(0, 200)}`;
  } catch {
    // Ignore body read error.
  }
  throw new Error(`${label} returned ${res.status}${detail}`);
}

const localConverter: SketchConverter = {
  id: 'local',
  label: 'Local (Ollama / LM Studio)',
  async convert(req) {
    const url = validateHttpUrl(prefs.aiLocalUrl);
    const model = prefs.aiLocalModel.trim() || 'qwen2.5vl:7b';
    const prompt = buildSketchPrompt(req.format, req.hint);
    const b64 = await blobToBase64(req.image);
    const mime = req.image.type || 'image/png';
    const key = await getApiKey('local');

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (key) headers.Authorization = `Bearer ${key}`;

    const res = await fetch(url, {
      method: 'POST',
      headers,
      signal: req.signal,
      body: JSON.stringify({
        model,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'image_url', image_url: { url: `data:${mime};base64,${b64}` } }
            ]
          }
        ]
      })
    });
    await checkOk(res, 'Local AI endpoint');
    const data = await res.json();
    return { raw: extractOpenAiText(data), format: req.format, provider: 'local' };
  }
};

const openaiConverter: SketchConverter = {
  id: 'openai',
  label: 'OpenAI',
  async convert(req) {
    const key = await requireKey('openai', 'OpenAI');
    const model = prefs.aiCloudModel.openai.trim() || 'gpt-4o-mini';
    const prompt = buildSketchPrompt(req.format, req.hint);
    const b64 = await blobToBase64(req.image);
    const mime = req.image.type || 'image/png';

    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`
      },
      signal: req.signal,
      body: JSON.stringify({
        model,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'image_url', image_url: { url: `data:${mime};base64,${b64}` } }
            ]
          }
        ]
      })
    });
    await checkOk(res, 'OpenAI');
    const data = await res.json();
    return { raw: extractOpenAiText(data), format: req.format, provider: 'openai' };
  }
};

const geminiConverter: SketchConverter = {
  id: 'gemini',
  label: 'Google Gemini',
  async convert(req) {
    const key = await requireKey('gemini', 'Gemini');
    const model = prefs.aiCloudModel.gemini.trim() || 'gemini-2.5-flash';
    const prompt = buildSketchPrompt(req.format, req.hint);
    const b64 = await blobToBase64(req.image);
    const mime = req.image.type || 'image/png';

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': key
      },
      signal: req.signal,
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              { inline_data: { mime_type: mime, data: b64 } }
            ]
          }
        ]
      })
    });
    await checkOk(res, 'Gemini');
    const data = await res.json();
    return { raw: extractGeminiText(data), format: req.format, provider: 'gemini' };
  }
};

const anthropicConverter: SketchConverter = {
  id: 'anthropic',
  label: 'Anthropic Claude',
  async convert(req) {
    const key = await requireKey('anthropic', 'Anthropic');
    const model = prefs.aiCloudModel.anthropic.trim() || 'claude-sonnet-4-20250514';
    const prompt = buildSketchPrompt(req.format, req.hint);
    const b64 = await blobToBase64(req.image);
    const mime = req.image.type || 'image/png';

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      signal: req.signal,
      body: JSON.stringify({
        model,
        max_tokens: 2048,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'image',
                source: { type: 'base64', media_type: mime, data: b64 }
              },
              { type: 'text', text: prompt }
            ]
          }
        ]
      })
    });
    await checkOk(res, 'Anthropic');
    const data = await res.json();
    return { raw: extractAnthropicText(data), format: req.format, provider: 'anthropic' };
  }
};

// Built-in opt-in adapters (nothing is ever sent automatically until the user picks one and runs convert).
registerSketchConverter(localConverter);
registerSketchConverter(openaiConverter);
registerSketchConverter(geminiConverter);
registerSketchConverter(anthropicConverter);
