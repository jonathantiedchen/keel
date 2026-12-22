// The local AI log: one row per request to the AI provider and per lookup the chat makes. Stays in the encrypted
// database and is never sent anywhere. Prompts and answers are not stored, only what explains speed, use and failures.
import type { Db } from '../core/db.ts';

export interface AiCall { id: number; at: string; feature: string; provider: string; model: string; ms: number; inputTokens: number | null; outputTokens: number | null; ok: boolean; error: string; detail: string }
export type AiCallInput = Omit<AiCall, 'id' | 'at' | 'ok' | 'error' | 'inputTokens' | 'outputTokens' | 'detail'> & { ok?: boolean; error?: string; inputTokens?: number | null; outputTokens?: number | null; detail?: string };

const KEEP = 2000; // shortcut: a fixed cap on rows; make it a setting if someone needs a longer record

export function logAiCall(db: Db, c: AiCallInput): void {
  try {
    db.prepare(`INSERT INTO ai_calls (feature, provider, model, ms, input_tokens, output_tokens, ok, error, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(c.feature, c.provider, c.model, Math.round(c.ms), c.inputTokens ?? null, c.outputTokens ?? null, c.ok === false ? 0 : 1, (c.error ?? '').slice(0, 300), (c.detail ?? '').slice(0, 300));
    db.prepare('DELETE FROM ai_calls WHERE id <= (SELECT max(id) FROM ai_calls) - ?').run(KEEP);
  } catch { /* the log must never break the feature it watches (e.g. a read-only database) */ }
}

export interface AiActivity {
  since: string;
  total: { calls: number; failed: number; inputTokens: number; outputTokens: number; avgMs: number };
  byFeature: { feature: string; calls: number; failed: number; inputTokens: number; outputTokens: number; avgMs: number }[];
  recent: AiCall[];
}

/** The last 30 days in totals and per feature, and the newest requests. Lookups count apart from requests. */
export function aiActivity(db: Db, days = 30, limit = 30): AiActivity {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const sums = `count(*) AS calls, sum(ok = 0) AS failed, coalesce(sum(input_tokens), 0) AS inputTokens, coalesce(sum(output_tokens), 0) AS outputTokens, coalesce(round(avg(ms)), 0) AS avgMs`;
  const total = db.prepare(`SELECT ${sums} FROM ai_calls WHERE at >= ? AND feature NOT LIKE '%lookup'`).get(since) as AiActivity['total'];
  const byFeature = db.prepare(`SELECT feature, ${sums} FROM ai_calls WHERE at >= ? GROUP BY feature ORDER BY calls DESC, feature`).all(since) as AiActivity['byFeature'];
  const recent = (db.prepare(`SELECT id, at, feature, provider, model, ms, input_tokens AS inputTokens, output_tokens AS outputTokens, ok, error, detail FROM ai_calls ORDER BY id DESC LIMIT ?`)
    .all(limit) as (Omit<AiCall, 'ok'> & { ok: number })[]).map((r) => ({ ...r, ok: r.ok === 1 }));
  return { since, total: { ...total, failed: total.failed ?? 0 }, byFeature, recent };
}

export function clearAiActivity(db: Db): void {
  db.prepare('DELETE FROM ai_calls').run();
}
