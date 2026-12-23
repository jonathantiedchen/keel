// The one AI connection for the whole app: the provider, API key and model the person chose in Settings.
// Every AI feature asks through askJson(), so the key, model and error handling live in one place.
// OpenAI, Gemini and OpenRouter all speak the OpenAI chat-completions format, so they share one fetch path.
import Anthropic from '@anthropic-ai/sdk';
import type { Db } from '../core/db.ts';
import { UserError } from '../connectors/enablebanking.ts';
import { logAiCall } from './activity.ts';

export const PROVIDERS = {
  anthropic: { label: 'Anthropic', keyUrl: 'https://console.anthropic.com/settings/keys', base: '' },
  openai: { label: 'OpenAI', keyUrl: 'https://platform.openai.com/api-keys', base: 'https://api.openai.com/v1' },
  gemini: { label: 'Google Gemini', keyUrl: 'https://aistudio.google.com/apikey', base: 'https://generativelanguage.googleapis.com/v1beta/openai' },
  openrouter: { label: 'OpenRouter', keyUrl: 'https://openrouter.ai/settings/keys', base: 'https://openrouter.ai/api/v1' },
  // Ollama, LM Studio, llama.cpp: anything on this machine that speaks chat completions. Its address is a setting.
  local: { label: 'Local model (Ollama, LM Studio)', keyUrl: 'https://ollama.com/download', base: '' },
} as const;
export const DEFAULT_LOCAL_URL = 'http://127.0.0.1:11434/v1';

/** Only this machine, so "nothing leaves your computer" stays true. Returns the URL without a trailing slash. */
export function localUrl(raw: string): string {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw new UserError('Enter an address such as http://127.0.0.1:11434/v1.'); }
  // shortcut: loopback only; allow LAN hosts (a GPU box at home) if people ask, with a warning that data leaves this computer.
  if (!/^https?:$/.test(u.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) || u.username || u.password)
    throw new UserError('A local model must run on this computer: use http://127.0.0.1:<port>/v1 or http://localhost:<port>/v1.');
  return u.href.replace(/\/+$/, '');
}
export type Provider = keyof typeof PROVIDERS;
const DEFAULT_MODEL: Partial<Record<Provider, string>> = { anthropic: 'claude-opus-5-5' };

/** A provider answered with an HTTP error. Mapped to a readable message by the API layer. */
export class AiApiError extends Error {
  readonly status: number;
  readonly detail: string;
  readonly provider: Provider;
  constructor(status: number, provider: Provider, detail = '') {
    super(`${PROVIDERS[provider].label} API: HTTP ${status}${detail ? ` (${detail})` : ''}`);
    this.status = status; this.provider = provider; this.detail = detail;
  }
}

const get = (db: Db, key: string) => (db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined)?.value;
const put = (db: Db, key: string, value: string) =>
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value);

export { get as getSetting, put as putSetting };

const activeProvider = (db: Db): Provider => { const p = get(db, 'ai_provider'); return p && p in PROVIDERS ? p as Provider : 'anthropic'; };

/** What the UI may see: never the key, only its last four characters. */
export function aiSettings(db: Db) {
  const provider = activeProvider(db);
  const key = get(db, `ai_key_${provider}`);
  return {
    provider,
    providers: PROVIDERS,
    configured: provider === 'local' || !!key, // a local server needs no key
    baseUrl: provider === 'local' ? baseOf(db, provider) : null,
    keyHint: key ? `…${key.slice(-4)}` : null,
    model: get(db, `ai_model_${provider}`) ?? DEFAULT_MODEL[provider] ?? null,
  };
}

/** Switching provider keeps each provider's own key and model, so switching back needs no re-entry. */
export function saveAiSettings(db: Db, s: { provider?: Provider; apiKey?: string; model?: string; baseUrl?: string }): void {
  const base = s.baseUrl === undefined ? undefined : localUrl(s.baseUrl);
  db.transaction(() => {
    if (s.provider) put(db, 'ai_provider', s.provider);
    const p = activeProvider(db);
    if (base !== undefined && p === 'local') put(db, 'ai_base_local', base);
    if (s.apiKey) put(db, `ai_key_${p}`, s.apiKey);
    if (s.model) put(db, `ai_model_${p}`, s.model);
  })();
}

/**
 * Catches keys that look right but can never call a model. OpenRouter management keys only manage other keys and are
 * refused for model requests with a confusing "User not found".
 */
export async function checkKey(provider: Provider, key: string): Promise<void> {
  if (provider !== 'openrouter') return;
  const info = await requestJson(provider, key, 'https://openrouter.ai/api/v1/key');
  if (info.data?.is_management_key || info.data?.is_provisioning_key)
    throw new UserError('This is an OpenRouter management key, which can only manage other keys. Create a regular API key under openrouter.ai → Settings → API Keys and save that one.');
}

export function removeAiKey(db: Db): void {
  db.prepare('DELETE FROM settings WHERE key = ?').run(`ai_key_${activeProvider(db)}`);
}

function credentials(db: Db) {
  const { provider } = aiSettings(db);
  if (provider === 'local') return { provider, key: '' };
  const key = get(db, `ai_key_${provider}`);
  if (!key) throw new UserError(`AI is not set up. Add your ${PROVIDERS[provider].label} API key in Settings.`);
  return { provider, key };
}

/** The stored key for a provider, whichever provider is active for chat. */
export const keyFor = (db: Db, provider: Provider) => get(db, `ai_key_${provider}`);

/** A JSON request to a provider with its bearer key; HTTP errors become AiApiError. */
export async function requestJson(provider: Provider, key: string, url: string, body?: object) {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(provider === 'local' ? 600_000 : 180_000), // a local model on a laptop can be slow
  }).catch((e: Error) => {
    if (provider === 'local' && e.name !== 'TimeoutError') throw new UserError(`Nothing answers at ${new URL(url).origin}. Start Ollama or LM Studio, or check the address in Settings.`);
    throw e;
  });
  if (!res.ok) {
    // The provider's own reason ("User not found", "Insufficient credits", …) is what makes the error fixable.
    const text = await res.text().catch(() => '');
    let detail = '';
    try { const j = JSON.parse(text); detail = String(j.error?.message ?? j.error ?? j.message ?? ''); } catch { detail = text; }
    throw new AiApiError(res.status, provider, detail.replace(/\s+/g, ' ').trim().slice(0, 200));
  }
  return res.json() as Promise<any>;
}

const baseOf = (db: Db, provider: Provider) => provider === 'local' ? get(db, 'ai_base_local') ?? DEFAULT_LOCAL_URL : PROVIDERS[provider].base;

// shortcut: a name filter, since list endpoints mix chat models with embedding, audio and image ones; add one if a provider ships a new kind.
const NOT_CHAT = /embed|tts|whisper|dall-e|image|audio|moderation|realtime|transcribe|search|aqa|imagen|veo/i;

/** The models this key can use, from the provider itself, so new ones appear without a Keel update. */
export async function listModels(db: Db): Promise<string[]> {
  const { provider, key } = credentials(db);
  const ids: string[] = provider === 'anthropic'
    ? (await new Anthropic({ apiKey: key }).models.list({ limit: 100 })).data.map((m) => m.id)
    : (await requestJson(provider, key, `${baseOf(db, provider)}/models`)).data.map((m: { id: string }) => m.id.replace(/^models\//, ''));
  return ids.filter((id) => !NOT_CHAT.test(id)).sort();
}

/** One request, one JSON answer matching `schema`. Swapped out in tests. */
export type AskJson = (args: { system: string; prompt: string; schema: object; effort?: 'low' | 'medium' | 'high' }) => Promise<string>;

type Usage = { inputTokens?: number; outputTokens?: number };

/** The app-wide AI, or a clear error pointing to Settings. Every request is written to the local AI log under `feature`. */
export function aiFor(db: Db, feature = 'other'): AskJson {
  const { provider, key } = credentials(db);
  const { model } = aiSettings(db);
  if (!model) throw new UserError(`Pick a ${PROVIDERS[provider].label} model in Settings.`);
  const ask = rawAsk(provider, key, model, baseOf(db, provider));
  return async (args) => {
    const started = performance.now(), usage: Usage = {};
    try {
      const text = await ask(args, usage);
      logAiCall(db, { feature, provider, model, ms: performance.now() - started, ...usage });
      return text;
    } catch (e) {
      logAiCall(db, { feature, provider, model, ms: performance.now() - started, ...usage, ok: false, error: (e as Error).message });
      throw e;
    }
  };
}

/** One request to the provider; fills `usage` with the token counts it reports. */
function rawAsk(provider: Provider, key: string, model: string, base: string): (args: Parameters<AskJson>[0], usage: Usage) => Promise<string> {
  if (provider !== 'anthropic') return async ({ system, prompt, schema }, usage) => {
    const r = await requestJson(provider, key, `${base}/chat/completions`, {
      model,
      messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
      response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } },
    });
    usage.inputTokens = r.usage?.prompt_tokens; usage.outputTokens = r.usage?.completion_tokens;
    const choice = r.choices?.[0];
    if (choice?.message?.refusal) throw new UserError('The model declined this request.');
    if (choice?.finish_reason === 'length') throw new UserError('The answer was cut off; try again.');
    const text: string = choice?.message?.content ?? '';
    return text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ''); // some models fence JSON despite the schema
  };
  const client = new Anthropic({ apiKey: key });
  return async ({ system, prompt, schema, effort = 'low' }, usage) => {
    const message = await client.messages.stream({
      model, max_tokens: 16000, system,
      messages: [{ role: 'user', content: prompt }],
      output_config: { effort, format: { type: 'json_schema', schema: schema as Record<string, unknown> } },
    }).finalMessage();
    usage.inputTokens = message.usage.input_tokens; usage.outputTokens = message.usage.output_tokens;
    if (message.stop_reason === 'refusal') throw new UserError('The model declined this request.');
    if (message.stop_reason === 'max_tokens') throw new UserError('The answer was cut off; try again.');
    return message.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  };
}

/** A minimal request to check the key and model work. Costs a few tokens. */
export async function testAi(db: Db): Promise<{ ok: true; model: string }> {
  const ask = aiFor(db, 'Connection test');
  const answer = JSON.parse(await ask({ system: 'Answer the question.', prompt: 'Reply with ok set to true.', schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false } }));
  if (answer.ok !== true) throw new UserError('The model answered unexpectedly.');
  return { ok: true, model: aiSettings(db).model! };
}
