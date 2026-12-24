import { z } from 'zod';
import type { Db } from '../core/db.ts';
import { getSetting, putSetting } from './client.ts';

/** What the person tells Keely, read with every question. Only they write it: no change Keely proposes can touch it. */

const WHEN = ['Within a year', 'In 1 to 3 years', 'In 3 to 10 years', 'Later'];
/** Questions answered by choosing. The label and the answer are what Keely reads, so both have to make sense on their own. */
export const ABOUT_FIELDS: { id: string; label: string; hint?: string; plan?: true; options: string[] }[] = [
  { id: 'household', label: 'Household', hint: 'To judge what is a lot or a little to spend.', options: ['I live alone', 'With a partner', 'With a partner and children', 'Alone with children', 'In a shared flat', 'With my parents'] },
  { id: 'work', label: 'Work and income', hint: 'To judge how big a buffer you need.', options: ['Employed, steady income', 'Employed, changing income', 'Self-employed', 'Studying or in training', 'Not working at the moment', 'Retired'] },
  { id: 'risk', label: 'If my investments fell by 30 %, I would', hint: 'To know how much ups and downs suit you.', options: ['Sell, I could not watch that', 'Worry, but wait', 'Keep going as before', 'Invest more'] },
  { id: 'experience', label: 'Experience with investing', hint: 'To decide how much to explain.', options: ['None yet', 'I know the basics', 'I have invested for years'] },
  { id: 'home', label: 'Buy a home', plan: true, options: WHEN },
  { id: 'family', label: 'Have children', plan: true, options: WHEN },
  { id: 'trip', label: 'Take a longer trip', plan: true, options: WHEN },
  { id: 'car', label: 'Buy a car', plan: true, options: WHEN },
  { id: 'break', label: 'Study or take time off', plan: true, options: WHEN },
  { id: 'less', label: 'Work less or stop working', plan: true, options: WHEN },
];

const note = z.string().trim().max(2000);
export const instructionsSchema = z.object({ text: note });
export const aboutMeSchema = z.object({ text: note, choices: z.record(z.string(), z.string()).default({}) })
  .refine((a) => Object.entries(a.choices).every(([id, v]) => !v || ABOUT_FIELDS.find((f) => f.id === id)?.options.includes(v)), 'Choose one of the answers offered.');

function save(db: Db, key: string, value: string): void {
  if (value) putSetting(db, key, value);
  else db.prepare('DELETE FROM settings WHERE key = ?').run(key);
}

export const instructions = (db: Db): string => getSetting(db, 'keely_instructions') ?? '';
export const saveInstructions = (db: Db, text: string): void => save(db, 'keely_instructions', text);

/** `reads` is word for word what Keely gets, so Settings can show it. */
export function aboutMe(db: Db): { text: string; choices: Record<string, string>; reads: string } {
  const text = getSetting(db, 'about_me') ?? '', choices = JSON.parse(getSetting(db, 'about_me_choices') ?? '{}') as Record<string, string>;
  const chosen = ABOUT_FIELDS.filter((f) => choices[f.id]).map((f) => `${f.plan ? 'Plan: ' : ''}${f.label}: ${choices[f.id]}`);
  return { text, choices, reads: [...chosen, text].filter(Boolean).join('\n') };
}
export function saveAboutMe(db: Db, { text, choices = {} }: { text: string; choices?: Record<string, string> }): void {
  const chosen = Object.fromEntries(Object.entries(choices).filter(([, v]) => v));
  db.transaction(() => {
    save(db, 'about_me', text);
    save(db, 'about_me_choices', Object.keys(chosen).length ? JSON.stringify(chosen) : '');
  })();
}
