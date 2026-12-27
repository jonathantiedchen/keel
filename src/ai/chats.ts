// Saved conversations of the Insights chat, so the person can go back to one. Kept in settings, inside the encrypted
// file like everything else; nothing leaves the machine except what a new question sends to the AI provider.
import { z } from 'zod';
import type { Db } from '../core/db.ts';

const PREFIX = 'chat:';
export const chatId = z.string().regex(/^[a-z0-9-]{8,40}$/);
const message = z.object({
  role: z.enum(['user', 'assistant']), text: z.string().max(8000),
  lookups: z.array(z.object({ tool: z.string().max(40), query: z.string().max(200), from: z.string().max(10), to: z.string().max(10), failed: z.boolean().optional() })).max(20).optional(),
  changes: z.array(z.record(z.string(), z.unknown())).max(20).optional(), // proposals; applying one checks it again on the server
  status: z.array(z.enum(['open', 'applied', 'declined'])).max(20).optional(),
  sources: z.array(z.object({ title: z.string().max(200), url: z.url({ protocol: /^https?$/ }).max(2000) })).max(30).optional(), // web pages an answer cites
  failed: z.boolean().optional(),
});
export const chatSchema = z.object({ messages: z.array(message).min(1).max(200) });
export type SavedChat = { id: string; title: string; at: string; messages: z.infer<typeof message>[] };

const title = (messages: z.infer<typeof message>[]) => (messages.find((m) => m.role === 'user')?.text ?? 'Conversation').replace(/\s+/g, ' ').trim().slice(0, 80);

/** Newest first, without the messages. */
export function listChats(db: Db): { id: string; title: string; at: string; count: number }[] {
  return (db.prepare(`SELECT substr(key, ${PREFIX.length + 1}) AS id, value FROM settings WHERE key LIKE '${PREFIX}%'`).all() as { id: string; value: string }[])
    .map((r) => { const c = JSON.parse(r.value) as SavedChat; return { id: r.id, title: c.title, at: c.at, count: c.messages.length }; })
    .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 100);
}

export function getChat(db: Db, id: string): SavedChat | null {
  const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(PREFIX + chatId.parse(id)) as { value: string } | undefined;
  return r ? { ...(JSON.parse(r.value) as SavedChat), id } : null;
}

export function saveChat(db: Db, id: string, input: z.infer<typeof chatSchema>): { id: string; title: string; at: string } {
  const c = chatSchema.parse(input);
  const saved = { title: title(c.messages), at: new Date().toISOString(), messages: c.messages };
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(PREFIX + chatId.parse(id), JSON.stringify(saved));
  return { id, title: saved.title, at: saved.at };
}

export function deleteChat(db: Db, id: string): void {
  db.prepare('DELETE FROM settings WHERE key = ?').run(PREFIX + chatId.parse(id));
}
