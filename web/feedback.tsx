// Explanations on demand, and what a task is doing, did, and how to take it back.
import { useEffect, useState, type ReactNode } from 'react';
import type { allProgress } from '../src/core/progress.ts';
import { api } from './api.ts';

/** A small "i" that shows its explanation on hover or keyboard focus, so pages stay short. */
export const Info = ({ children }: { children: ReactNode }) => (
  <span className="info" tabIndex={0} aria-label="More information"><span aria-hidden="true">i</span><span className="info-pop" role="tooltip">{children}</span></span>
);

/** What a running task is at, asked from the server every second. `label` stands until the first answer. */
export function TaskProgress({ task, label }: { task: 'sync' | 'categorise'; label: string }) {
  const [p, setP] = useState<ReturnType<typeof allProgress>['sync']>(undefined);
  useEffect(() => {
    const ask = () => { api<ReturnType<typeof allProgress>>('/api/progress').then((x) => { if (x[task]) setP(x[task]); }).catch(() => {}); };
    const first = setTimeout(ask, 200), t = setInterval(ask, 1000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [task]);
  return (
    <div className="task-progress">
      <span role="status">{!p ? label : task === 'sync' ? `Syncing ${p.step}` : p.step}{p && <span className="muted num"> · {task === 'sync' ? p.done + 1 : p.done} of {p.total}</span>}</span>
      <progress aria-label={label} {...(p ? { value: p.done, max: p.total } : {})} />
    </div>
  );
}

/** What was just done, with a way back where there is one. It stays in view while the list below scrolls. */
export const Done = ({ children, onUndo }: { children: ReactNode; onUndo?: () => void }) => (
  <p role="status" className="done-note">{children}{onUndo && <> <button className="link" onClick={onUndo}>Undo</button></>}</p>
);
