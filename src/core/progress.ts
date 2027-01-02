// How far a long task is, so the page can show it while the request runs. Kept in memory: it ends with the task.
export interface Progress { step: string; done: number; total: number }
export type Task = 'sync' | 'categorise' | 'update';
const tasks = new Map<Task, Progress>();

export const setProgress = (task: Task, p: Progress | null): void => { if (p) tasks.set(task, p); else tasks.delete(task); };
export const allProgress = (): { [task in Task]?: Progress } => Object.fromEntries(tasks);

/** One thing the chat looked up for an answer; `failed` when the source gave nothing back. */
export interface ChatStep { tool: string; query: string; from: string; to: string; failed?: boolean }
/** What the chat has looked up so far; `running` while the last step is still going. */
export interface ChatProgress { steps: ChatStep[]; running: boolean }
export const chatRuns = new Map<string, ChatProgress>(); // by the id the page gave its question
