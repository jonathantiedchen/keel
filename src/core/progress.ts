// How far a long task is, so the page can show it while the request runs. Kept in memory: it ends with the task.
export interface Progress { step: string; done: number; total: number }
const tasks = new Map<'sync' | 'categorise', Progress>();

export const setProgress = (task: 'sync' | 'categorise', p: Progress | null): void => { if (p) tasks.set(task, p); else tasks.delete(task); };
export const allProgress = (): { sync?: Progress; categorise?: Progress } => Object.fromEntries(tasks);
