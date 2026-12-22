import { useEffect, useState } from 'react';

const token = document.querySelector<HTMLMetaElement>('meta[name="keel-token"]')?.content ?? '';

/** Calls the local API. `body` is sent as JSON, `text` as-is (CSV uploads). `readOnly` marks a POST that changes nothing (a preview). */
export async function api<T>(path: string, init: { method?: string; body?: unknown; text?: string; readOnly?: boolean } = {}): Promise<T> {
  const res = await fetch(path, {
    method: init.method ?? (init.body !== undefined || init.text !== undefined ? 'POST' : 'GET'),
    headers: { 'X-Keel-Token': token, ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: init.text ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  if (res.status < 300 && !init.readOnly && (init.body !== undefined || init.text !== undefined || (init.method && init.method !== 'GET'))) window.dispatchEvent(new Event(CHANGED));
  return data as T;
}

const CHANGED = 'keel:changed';
/** A number that goes up whenever something was saved, and when you come back to the window (a background sync or categorisation may have finished). Put it in an effect's dependencies to reload. */
export function useDataVersion(): number {
  const [v, setV] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const bump = () => { clearTimeout(timer); timer = setTimeout(() => setV((n) => n + 1), 150); }; // one reload for a burst of saves
    const visible = () => { if (document.visibilityState === 'visible') bump(); };
    window.addEventListener(CHANGED, bump);
    window.addEventListener('focus', bump);
    document.addEventListener('visibilitychange', visible);
    return () => { clearTimeout(timer); window.removeEventListener(CHANGED, bump); window.removeEventListener('focus', bump); document.removeEventListener('visibilitychange', visible); };
  }, []);
  return v;
}
