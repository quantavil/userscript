import { gmHttp, type Http, HttpError } from '../net/http.ts';
import { AUDIO_PROMPT } from '../solver/audio.ts';
import type { JsonShape, Provider } from './types.ts';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';

/**
 * Thinking levels to try, fastest first, for models that take `thinkingLevel` (Gemini 3 and later;
 * 1.x and 2.x don't). Which levels a model accepts varies, so a rejected one steps to the next and
 * finally to the model's default.
 */
export function thinkingLevels(model: string): readonly string[] {
  return /^gemini-(?![12]\b|[12]\.)/.test(model) ? ['minimal', 'low'] : [];
}

interface GeminiResponse {
  promptFeedback?: { blockReason?: string };
  candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[];
}

export function parseGeminiReply(body: string): string {
  const data = JSON.parse(body) as GeminiResponse;
  if (data.promptFeedback?.blockReason) throw new Error(`Blocked by Gemini: ${data.promptFeedback.blockReason}`);
  const cand = data.candidates?.[0];
  const text = (cand?.content?.parts ?? [])
    .filter((p) => !p.thought && p.text)
    .map((p) => p.text)
    .join('');
  if (!text) {
    throw new Error(
      cand?.finishReason === 'MAX_TOKENS' ? 'Model ran out of tokens before answering' : 'Empty response from Gemini',
    );
  }
  return text;
}

type Media = { mime_type: string; data: string };

const object = (key: string, items: object) => ({
  type: 'OBJECT',
  properties: { [key]: { type: 'ARRAY', items } },
  required: [key],
});
const INTEGER = { type: 'INTEGER' };
/** Gemini's structured output guarantees parseable JSON of these shapes. */
const SCHEMAS: Record<JsonShape, object> = {
  tiles: object('tiles', INTEGER),
  points: object('points', { type: 'OBJECT', properties: { x: INTEGER, y: INTEGER }, required: ['x', 'y'] }),
};

async function generate(
  http: Http,
  /** model -> index of the thinking level it accepted. */
  accepted: Map<string, number>,
  cfg: { apiKey: string; model: string },
  prompt: string,
  media: Media[],
  signal?: AbortSignal,
  json?: JsonShape,
): Promise<string> {
  const model = cfg.model.replace(/^models\//, '');
  const levels = thinkingLevels(model);
  const opts = { level: accepted.get(model) ?? 0, json };
  const body = () =>
    JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }, ...media.map((m) => ({ inline_data: m }))] }],
      generationConfig: {
        // No temperature: deprecated from Gemini 3.5 on. The cap includes thought tokens.
        maxOutputTokens: 2048,
        ...(levels[opts.level] ? { thinkingConfig: { thinkingLevel: levels[opts.level] } } : {}),
        ...(opts.json ? { responseMimeType: 'application/json', responseSchema: SCHEMAS[opts.json] } : {}),
      },
    });
  // Key goes in a header, never in the URL (URLs end up in logs and referrers).
  const call = () =>
    http({
      method: 'POST',
      url: `${BASE}/models/${encodeURIComponent(model)}:generateContent`,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.apiKey },
      body: body(),
      timeout: 20_000,
      signal,
    });
  for (;;) {
    try {
      const res = await call();
      accepted.set(model, opts.level);
      return parseGeminiReply(res.text);
    } catch (e) {
      // Some models reject a thinking level or JSON mode; step past the offending option and retry.
      const msg = e instanceof HttpError && e.status === 400 ? e.message : '';
      if (levels[opts.level] && /thinking/i.test(msg)) opts.level++;
      else if (opts.json && /schema|mime|json/i.test(msg)) opts.json = undefined;
      else throw e;
    }
  }
}

const NOT_CHAT =
  /embedding|image|banana|tts|live|audio|transcribe|decision|omni|robotics|veo|imagen|aqa|computer-use|deep-research/;

export const createGemini = (http: Http = gmHttp): Provider => {
  const accepted = new Map<string, number>();
  return {
    id: 'gemini',
    label: 'Google Gemini',
    keyHelpUrl: 'https://aistudio.google.com/apikey',
    defaultModel: 'gemini-3.5-flash-lite',
    suggestedModels: ['gemini-3.5-flash-lite', 'gemini-helium', 'gemini-3.6-flash'],
    defaultBaseUrl: BASE,
    // Gemini hears audio natively, so the vision model doubles as the speech-to-text model.
    defaultAudioModel: '',
    suggestedAudioModels: [],

    complete(cfg, { image, samples, prompt, json, signal }) {
      const media: Media[] = [];
      if (image) media.push({ mime_type: image.mime, data: image.base64 });
      if (samples) media.push({ mime_type: samples.mime, data: samples.base64 });
      return generate(http, accepted, cfg, prompt, media, signal, json);
    },

    async transcribe(cfg, { audio, signal }) {
      return generate(http, accepted, cfg, AUDIO_PROMPT, [{ mime_type: audio.mime, data: audio.base64 }], signal);
    },

    async listModels(cfg, signal) {
      const out: string[] = [];
      let pageToken = '';
      for (let page = 0; page < 3; page++) {
        const res = await http({
          method: 'GET',
          url: `${BASE}/models?pageSize=200${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`,
          headers: { 'x-goog-api-key': cfg.apiKey },
          signal,
        });
        const data = JSON.parse(res.text) as {
          models?: { name: string; supportedGenerationMethods?: string[] }[];
          nextPageToken?: string;
        };
        for (const m of data.models ?? []) {
          const id = m.name.replace(/^models\//, '');
          if (
            /^(gemini|gemma)-/.test(id) &&
            !NOT_CHAT.test(id) &&
            m.supportedGenerationMethods?.includes('generateContent')
          ) {
            out.push(id);
          }
        }
        if (!data.nextPageToken) break;
        pageToken = data.nextPageToken;
      }
      return out.sort().reverse();
    },
  };
};
