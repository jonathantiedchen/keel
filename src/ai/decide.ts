// Decision models: given one item and a fixed list of choices, they return one of those choices and a calibrated
// confidence instead of free text, so they cannot invent a category and are cheap enough to run on every sync.
// Jev (TypeSafe) through OpenRouter's decisions endpoint, and OpenAI's Decisions API.
import type { Db } from '../core/db.ts';
import { UserError } from '../connectors/enablebanking.ts';
import { keyFor, requestJson, type Provider } from './client.ts';

export const ENGINES = {
  jev: { label: 'Jev (TypeSafe) via OpenRouter', provider: 'openrouter', model: 'typesafe/jev-1.13' },
  openai: { label: 'OpenAI Decisions · gpt-6-luna', provider: 'openai', model: 'gpt-6-luna' },
} as const satisfies Record<string, { label: string; provider: Provider; model: string }>;
export type DecisionEngine = keyof typeof ENGINES;

export interface Choice { value: string; description: string }
/** One item, one choice question. `choice` is null when the model declined; confidence 0–1 (0 when not given). */
export type Decide = (q: { input: string; instructions: string; choices: Choice[] }) => Promise<{ choice: string | null; confidence: number }>;

export function decisionFor(db: Db, engine: DecisionEngine): Decide {
  const { provider, model } = ENGINES[engine];
  const key = keyFor(db, provider);
  if (!key) throw new UserError(`${ENGINES[engine].label} needs your ${provider === 'openai' ? 'OpenAI' : 'OpenRouter'} API key. Add it in Settings → AI.`);
  if (engine === 'jev') return async ({ input, instructions, choices }) => {
    const r = await requestJson(provider, key, 'https://openrouter.ai/api/alpha/decisions', {
      model,
      state: { transaction: input },
      questions: { category: { type: 'choice', instructions, criteria: Object.fromEntries(choices.map((c) => [c.value, c.description])) } },
    });
    const a = r.answers?.category;
    return { choice: typeof a?.choice === 'string' ? a.choice : null, confidence: typeof a?.confidence === 'number' ? a.confidence : 0 };
  };
  return async ({ input, instructions, choices }) => {
    const r = await requestJson(provider, key, 'https://api.openai.com/v1/decisions', {
      model, input,
      questions: [{ type: 'choice', name: 'category', instructions, choices }],
    });
    const a = r.answers?.[0];
    if (a?.type !== 'choice') return { choice: null, confidence: 0 }; // a refusal
    return { choice: typeof a.choice === 'string' ? a.choice : null, confidence: typeof a.confidence === 'number' ? a.confidence : 0 };
  };
}
