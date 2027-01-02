import { decideReconciliation, linkPayments, reviewReconciliation } from '../core/reconciliation.ts';
import { goalSchema, listGoals, cashAccounts, saveGoal, archiveGoal, goalHistory, goalPace, GoalError } from '../core/goals.ts';
import { birthYearSchema, planFacts, saveBirthYear, saveScenario, scenarioSchema } from '../core/plan.ts';
import { ledgerAudit, todaySummary } from '../core/audit.ts';
import { briefing, dismissItem, dismissSchema } from '../core/briefing.ts';
import { autoBackupSchema, autoBackupStatus, setAutoBackup } from '../core/autobackup.ts';
import { createBackup, previewBackup, restoreBackup, BackupError, MAX_BACKUP_BYTES } from '../core/backup.ts';
import { budgetSchema, getBudget, saveBudget, reviewBudget } from '../core/budget.ts';
import { suggestBudgetLinks } from '../ai/budgetLinks.ts';
import { ABOUT_FIELDS, aboutMe, aboutMeSchema, instructions, instructionsSchema, saveAboutMe, saveInstructions } from '../ai/about.ts';
import { chat, getInsights, writeInsights } from '../ai/insights.ts';
import { limitsSchema, saveLimits } from '../ai/limits.ts';
import { costsSchema, insideFunds, saveCosts } from '../ai/funds.ts';
import { applyChanges, changeSchema } from '../ai/fixes.ts';
// JSON API over the ledger. Every input is validated with zod at this boundary.
import { z } from 'zod';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import type { Db } from '../core/db.ts';
import { previewBankCsv, readBankCsv, type CsvMapping } from '../core/csv.ts';
import { isTradeCsv, previewTradeCsv, readTradeCsv, type TradeMapping } from '../core/tradecsv.ts';
import { rememberedMapping, rememberMapping, type SavedMapping } from '../core/importmap.ts';
import { allProgress, chatRuns, setProgress, type ChatProgress } from '../core/progress.ts';
import {
  createAccount, createCategory, renameCategory, deleteAccount, topCounterparties, updateAccount, createRule, deleteRule, importRows, listAccounts, listCategories, listRules, listTransactions, setCategory,
} from '../core/ledger.ts';
import { cashFlow, monthBounds, monthStartDay, suggestMonthStartDay } from '../core/summary.ts';
import { netWorth, netWorthHistory, recordNetWorth } from '../core/networth.ts';
import { ASSET_KINDS, DEBT_KINDS, addManual, deleteManual, deleteValuation, listManual, listValuations, setEstimate, updateManual } from '../core/manual.ts';
import { DK_CATEGORIES, DK_REGIONS, refreshEstimates } from '../connectors/estimates.ts';
import { ASSET_CLASSES, hiddenClasses, setHiddenClasses } from '../core/holds.ts';
import { aiActivity, clearAiActivity } from '../ai/activity.ts';
import { leftToSpend } from '../core/leftToSpend.ts';
import { deleteExpected, expectedPayments, expectedSchema, markPaid, saveExpected } from '../core/expected.ts';
import { recurring } from '../core/recurring.ts';
import { importTrades, isPytrExport, listTrades, positions, readPytrExport, tradingActivity } from '../core/holdings.ts';
import {
  EbError, UserError, completeConnection, configStatus, listBanks, listConnections, removeConnection, saveConfig, startConnection, syncConnection,
} from '../connectors/enablebanking.ts';
import { cancelSetup, checkSetup, finishSetupFromPaste, setupStatus, startSetup } from '../connectors/ebsetup.ts';
import { addPhysical, deletePhysical, listMetalPrices, listPhysical } from '../core/physical.ts';
import { refreshMetalPrices } from '../connectors/metalprices.ts';
import { fundStatus, isinSchema, lookUpFund, removeFundKey, saveFundKey } from '../connectors/fundfacts.ts';
import { refreshFxAndPair } from '../connectors/fx.ts';
import { acceptAll, acceptSuggestion, autoCategorise, categorisationSettings, categoriseInBackground, listAutoApplied, listSuggestions, pendingCount, rejectSuggestion, saveCategorisationSettings, suggestionTransactions, undoSuggestions } from '../ai/categorise.ts';
import { AiApiError, aiSettings, checkKey, listModels, PROVIDERS, removeAiKey, saveAiSettings, testAi, type Provider } from '../ai/client.ts';
import { signOutChatgpt, startChatgpt, startOpenrouter } from '../ai/signin.ts';
import { disconnectParqet, parqetStatus, saveParqetConfig, startParqet, syncParqet } from '../connectors/parqet.ts';
import { addLinked, linkedIds, linkedStatus, removeLinked, syncLinked, updateLinked } from '../connectors/linked.ts';
import { checkForUpdate, setUpdateCheck, updateStatus } from '../connectors/updates.ts';
import { setExcluded } from '../core/excluded.ts';
import { chatSchema, deleteChat, getChat, listChats, saveChat } from '../ai/chats.ts';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

const id = z.coerce.number().int().positive();
const estimate = z.discriminatedUnion('method', [
  z.object({ method: z.literal('dk_property'), region: z.enum(Object.keys(DK_REGIONS) as [string, ...string[]]), category: z.enum(Object.keys(DK_CATEGORIES) as [string, ...string[]]) }),
  z.object({ method: z.literal('depreciation'), rate: z.number().min(0).max(0.5) }),
]);
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const schemas = {
  accountUpdate: z.object({ name: z.string().trim().min(1).max(100).optional(), kind: z.enum(['bank', 'broker']).optional(), excluded: z.boolean().optional() }),
  account: z.object({ name: z.string().trim().min(1).max(100), currency: z.string().regex(/^[A-Z]{3}$/), kind: z.enum(['bank', 'broker']) }),
  category: z.object({ name: z.string().trim().min(1).max(100), kind: z.enum(['income', 'expense', 'investment', 'transfer']) }),
  rule: z.object({ field: z.enum(['counterparty', 'description', 'any']), pattern: z.string().trim().min(2).max(200), categoryId: id }),
  setCategory: z.object({ categoryId: id.nullable() }),
  transactions: z.object({
    from: day.optional(), to: day.optional(), accountId: id.optional(), categoryId: id.optional(),
    uncategorised: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
    query: z.string().max(200).optional(), limit: z.coerce.number().int().optional(), offset: z.coerce.number().int().optional(),
    direction: z.enum(['in', 'out']).optional(), minAmount: z.coerce.number().int().min(0).optional(), maxAmount: z.coerce.number().int().min(0).optional(),
    currency: z.string().regex(/^[A-Za-z]{3}$/).optional(), source: z.enum(['manual', 'rule', 'auto', 'transfer']).optional(),
  }),
  summary: z.object({ from: month, to: month }),
  csvImport: z.object({
    text: z.string().min(1).max(20_000_000),
    kind: z.enum(['bank', 'trades']).optional(),
    mapping: z.object({
      header: z.number().int().min(0), feesIncluded: z.boolean().optional(),
      columns: z.partialRecord(z.enum(['date', 'debit', 'credit', 'amount', 'currency', 'counterparty', 'description', 'payer', 'fee', 'status', 'type', 'isin', 'symbol', 'name', 'shares', 'price', 'fees', 'taxes']), z.number().int().min(0)),
    }).optional(),
  }),
  trades: z.object({ isin: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9.\-_]{0,31}$/).optional(), from: day.optional(), to: day.optional(), limit: z.coerce.number().int().optional() }),
  ebSetup: z.object({ email: z.email().max(200) }),
  ebConfig: z.object({
    appId: z.string().trim().regex(/^[0-9a-f-]{36}$/i, 'must be the application ID (a UUID)'),
    privateKey: z.string().max(20_000),
    redirectUrl: z.url({ protocol: /^https?$/ }),
  }),
  country: z.object({ country: z.string().regex(/^[A-Z]{2}$/) }),
  connect: z.object({ bank: z.string().min(1).max(200), country: z.string().regex(/^[A-Z]{2}$/) }),
  complete: z.object({ url: z.url() }),
  physical: z.object({
    name: z.string().trim().min(1).max(100), metal: z.enum(['gold', 'silver']), pieces: z.number().int().min(1).max(100_000),
    weightMg: z.number().int().min(1).max(1_000_000_000), purity: z.number().int().min(1).max(10_000), boughtOn: day.nullable().optional(),
    cost: z.number().int().min(0).max(1e13), currency: z.string().regex(/^[A-Z]{3}$/), note: z.string().max(500).optional(),
  }),
  manual: z.object({
    name: z.string().trim().min(1).max(100), kind: z.enum([...ASSET_KINDS, ...DEBT_KINDS]), value: z.number().int().min(0).max(1e13),
    currency: z.string().regex(/^[A-Z]{3}$/), asOf: day, note: z.string().max(500).optional(), estimate: estimate.nullable().optional(),
  }),
  estimate: z.object({ estimate: estimate.nullable() }),
  revalue: z.object({ value: z.number().int().min(0).max(1e13), asOf: day }),
  linked: z.object({ provider: z.string().min(1).max(50), creds: z.record(z.string(), z.string().max(10_000)), currency: z.string().regex(/^[A-Z]{3}$/).optional() }),
  updateCheck: z.object({ on: z.boolean() }),
  autoSync: z.object({ hours: z.union([z.literal(0), z.literal(6), z.literal(12), z.literal(24)]) }),
  fundKey: z.object({ apiKey: z.string().trim().regex(/^[\x21-\x7e]{8,300}$/, 'Paste the whole key, without spaces.') }),
  parqetConfig: z.object({ clientId: z.string().trim().min(1).max(200), redirectUrl: z.url({ protocol: /^https?$/ }) }),
};

type Handler = (args: { db: Db; params: string[]; query: URLSearchParams; body: () => Promise<string> }) => unknown;

const json = async (body: () => Promise<string>) => {
  try { return JSON.parse(await body()); } catch { throw new HttpError(400, 'Body must be JSON'); }
};

/** The most recent bank or Parqet sync, as an ISO time, or null if nothing has synced yet. */
function lastSync(db: Db): { at: string | null; banks: string | null; parqet: string | null; metals: string | null } {
  const raw = (db.prepare('SELECT max(last_synced_at) AS at FROM connections').get() as { at: string | null }).at;
  const banks = raw && `${raw.replace(' ', 'T')}Z`; // SQLite's datetime('now') is UTC without a zone
  const parqet = parqetStatus(db).lastSyncedAt;
  const fetched = (db.prepare('SELECT min(fetched_at) AS at FROM metal_prices').get() as { at: string | null }).at;
  const times = [banks, parqet].filter((t): t is string => !!t);
  return { at: times.sort().at(-1) ?? null, banks, parqet, metals: fetched && `${fetched.replace(' ', 'T')}Z` };
}

/** Syncs every active bank, Parqet and the metal prices one after another; one failing does not stop the rest. */
async function syncAll(db: Db): Promise<{ name: string; ok: boolean; detail: string }[]> {
  const steps: { name: string; run: () => Promise<string> }[] = [];
  const step = (name: string, run: () => Promise<string>) => { steps.push({ name, run }); };
  for (const c of db.prepare(`SELECT id, bank FROM connections WHERE status = 'active' ORDER BY id`).all() as { id: number; bank: string }[])
    step(c.bank, async () => { const r = await syncConnection(db, c.id); return `${r.inserted} new, ${r.updated} updated`; });
  if (parqetStatus(db).connected) step('Parqet', async () => `${(await syncParqet(db)).inserted} new trades, prices updated`);
  for (const l of linkedIds(db)) step(l.label, async () => { const r = await syncLinked(db, l.id); return `${r.inserted} new trades, ${r.corrected} corrected to the balance, values updated`; });
  if (db.prepare('SELECT 1 FROM physical_assets LIMIT 1').get()) step('Metal prices', async () => { await refreshMetalPrices(db); return 'updated'; });
  if (db.prepare(`SELECT 1 FROM manual_items WHERE estimate != '' LIMIT 1`).get()) step('Value estimates', async () => {
    const r = await refreshEstimates(db);
    if (r.failed.length) throw new Error(r.failed.join('; '));
    return `${r.updated} updated`;
  });
  const out: { name: string; ok: boolean; detail: string }[] = [];
  try {
    for (const { name, run } of steps) {
      setProgress('sync', { step: name, done: out.length, total: steps.length });
      try { out.push({ name, ok: true, detail: await run() }); } catch (e) { out.push({ name, ok: false, detail: (e as Error).message }); }
    }
  } finally { setProgress('sync', null); }
  recordNetWorth(db); // so the history chart shows the synced values at once
  categoriseInBackground(db);
  return out;
}

/** This Node, by Homebrew's stable link when it has one: the versioned Cellar path breaks at the next upgrade. */
function stableNode(): string {
  const link = process.execPath.replace(/\/Cellar\/node\/[^/]+\/bin\/node$/, '/bin/node');
  return link !== process.execPath && existsSync(link) ? link : process.execPath;
}

const setting = (db: Db, key: string) => (db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined)?.value;
const putSetting = (db: Db, key: string, value: string) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value);

/** Automatic sync: off, or every 6, 12 or 24 hours while Keel runs. Banks allow about four unattended reads a day. */
export function autoSyncStatus(db: Db) {
  return { hours: Number(setting(db, 'auto_sync_hours') ?? 0), lastRun: setting(db, 'auto_sync_last') ?? null };
}

/** Runs Sync all when it is due. The server calls it on a timer through handleApi, so it waits its turn with other changes. */
async function autoSyncIfDue(db: Db, now = Date.now()) {
  const { hours, lastRun } = autoSyncStatus(db);
  if (!hours || (lastRun && now - Date.parse(lastRun) < hours * 3_600_000)) return { ran: false };
  putSetting(db, 'auto_sync_last', new Date(now).toISOString()); // before running: a failing provider is not retried every few minutes
  return { ran: true, results: await syncAll(db) };
}

const ebStatus = (db: Db) => ({ ...configStatus(db), setup: setupStatus(db) });

const routes: [method: string, path: RegExp, handler: Handler][] = [
  ['POST', /^\/api\/sync\/all$/, ({ db }) => syncAll(db)],
  ['GET', /^\/api\/progress$/, () => allProgress()],
  ['POST', /^\/api\/sync\/auto$/, ({ db, query }) => autoSyncIfDue(db, query.get('now') ? Number(query.get('now')) : undefined)],
  ['GET', /^\/api\/sync\/auto\/settings$/, ({ db }) => autoSyncStatus(db)],
  ['PUT', /^\/api\/sync\/auto\/settings$/, async ({ db, body }) => { putSetting(db, 'auto_sync_hours', String(schemas.autoSync.parse(await json(body)).hours)); return autoSyncStatus(db); }],
  ['GET', /^\/api\/updates$/, ({ db }) => updateStatus(db)],
  ['POST', /^\/api\/updates\/check$/, async ({ db }) => {
    await checkForUpdate(db, Date.now(), true).catch((e: Error) => { throw new HttpError(502, `Keel could not ask GitHub for the latest version (${e.message}). Check your internet connection and try again.`); });
    return updateStatus(db);
  }],
  ['PUT', /^\/api\/updates$/, async ({ db, body }) => setUpdateCheck(db, schemas.updateCheck.parse(await json(body)).on)],
  // How to add Keel's MCP server to Claude Desktop or Claude Code: this Node and this checkout, as absolute paths.
  ['GET', /^\/api\/mcp\/setup$/, () => ({ node: stableNode(), script: resolve(import.meta.dirname, '../mcp/main.ts'), dataDir: process.env.KEEL_DATA_DIR ?? null })],
  ['GET', /^\/api\/linked$/, ({ db }) => linkedStatus(db)],
  ['POST', /^\/api\/linked$/, async ({ db, body }) => { const r = await addLinked(db, schemas.linked.parse(await json(body))); categoriseInBackground(db); return r; }],
  ['POST', /^\/api\/linked\/([0-9a-f]{12})\/sync$/, ({ db, params }) => syncLinked(db, params[0]!)],
  ['PATCH', /^\/api\/linked\/([0-9a-f]{12})$/, async ({ db, params, body }) => updateLinked(db, params[0]!, schemas.linked.pick({ creds: true }).parse(await json(body)).creds)],
  ['DELETE', /^\/api\/linked\/([0-9a-f]{12})$/, ({ db, params }) => { removeLinked(db, params[0]!); return linkedStatus(db); }],
  ['GET', /^\/api\/today$/, ({db})=>todaySummary(db)],
  ['GET', /^\/api\/briefing$/, ({ db }) => briefing(db)],
  ['POST', /^\/api\/briefing\/dismiss$/, async ({ db, body }) => { dismissItem(db, dismissSchema.parse(await json(body)).id); return { ok: true }; }],
  ['GET', /^\/api\/audit$/, ({db})=>ledgerAudit(db)],
  ['GET', /^\/api\/goals$/, ({db})=>({goals:listGoals(db),accounts:cashAccounts(db),pace:goalPace(db)} )],
  ['POST', /^\/api\/goals$/, async({db,body})=>({id:saveGoal(db,goalSchema.parse(await json(body)))} )],
  ['PUT', /^\/api\/goals\/(\d+)$/, async({db,params,body})=>({id:saveGoal(db,goalSchema.parse(await json(body)),id.parse(params[0]))} )],
  ['POST', /^\/api\/goals\/(\d+)\/archive$/, ({db,params})=>{archiveGoal(db,id.parse(params[0]));return {ok:true};}],
  ['GET', /^\/api\/goals\/(\d+)\/history$/, ({db,params})=>goalHistory(db,id.parse(params[0]))],
  ['POST', /^\/api\/backups$/, async({db,body})=>{const b=createBackup(db,z.object({password:z.string().min(12).max(1024)}).parse(await json(body)).password);putSetting(db,'last_backup_at',new Date().toISOString());return b;}],
  ['GET', /^\/api\/backups\/last$/, ({db})=>({at:setting(db,'last_backup_at')??autoBackupStatus(db).last})],
  ['GET', /^\/api\/backups\/auto$/, ({ db }) => autoBackupStatus(db)],
  ['PUT', /^\/api\/backups\/auto$/, async ({ db, body }) => setAutoBackup(db, autoBackupSchema.parse(await json(body)))],
  ['POST', /^\/api\/backups\/preview$/, async({body})=>{
    const p=z.object({password:z.string().min(12).max(1024),content:z.string().max(MAX_BACKUP_BYTES)}).parse(await json(body));
    return previewBackup(p.content,p.password);
  }],
  ['POST', /^\/api\/backups\/restore$/, async({db,body})=>{
    const p=z.object({password:z.string().min(12).max(1024),content:z.string().max(MAX_BACKUP_BYTES),digest:z.string().length(64),confirm:z.literal('REPLACE')}).parse(await json(body));
    return restoreBackup(db,p.content,p.password,p.digest);
  }],
  ['GET', /^\/api\/reconciliation$/, ({ db }) => reviewReconciliation(db)],
  ['POST', /^\/api\/reconciliation\/payments$/, async ({ db, body }) => {
    const { pairs } = z.object({ pairs: z.array(z.object({ transactionId: id, targetId: id })).min(1).max(5000) }).parse(await json(body));
    try { linkPayments(db, pairs); }
    catch (e) { throw new HttpError(409, (e as Error).message); }
    return { linked: pairs.length };
  }],
  ['POST', /^\/api\/reconciliation$/, async ({ db, body }) => {
    const d = z.object({ kind: z.enum(['transfer','trade','physical','payment']), transactionId: id, targetId: id, confirm: z.boolean() }).parse(await json(body));
    try { decideReconciliation(db,d.kind,d.transactionId,d.targetId,d.confirm); }
    catch (e) { throw new HttpError(400,(e as Error).message); }
    return {ok:true};
  }],
  ['GET', /^\/api\/budget\/(\d{4}-\d{2})$/, ({db,params}) => getBudget(db,month.parse(params[0]))],
  ['PUT', /^\/api\/budget\/(\d{4}-\d{2})$/, async ({db,params,body}) => saveBudget(db,month.parse(params[0]),budgetSchema.parse(await json(body)))],
  ['GET', /^\/api\/budget\/(\d{4}-\d{2})\/review$/, ({db,params}) => reviewBudget(db,month.parse(params[0]))],
  ['GET', /^\/api\/insights$/, ({ db }) => getInsights(db)],
  ['PUT', /^\/api\/insights\/limits$/, async ({ db, body }) => { saveLimits(db, limitsSchema.parse(await json(body))); return getInsights(db); }],
  ['PUT', /^\/api\/insights\/fund-costs$/, async ({ db, body }) => { saveCosts(db, costsSchema.parse(await json(body))); return getInsights(db); }],
  ['POST', /^\/api\/insights$/, async ({ db, body }) => {
    const raw = await body();
    const { locale } = z.object({ locale: z.string().regex(/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/).optional() }).parse(raw ? JSON.parse(raw) : {});
    return writeInsights(db, undefined, undefined, locale);
  }],
  ['POST', /^\/api\/chat$/, async ({ db, body }) => {
    const { messages, locale, run } = z.object({
      run: z.uuid().optional(), // with it, the page can ask for the steps meanwhile
      messages: z.array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().min(1).max(4000) })).min(1).max(40),
      locale: z.string().regex(/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/).optional(),
    }).parse(await json(body));
    const live: ChatProgress = { steps: [], running: false };
    if (run) chatRuns.set(run, live);
    try { return await chat(db, messages, undefined, locale, undefined, live); } finally { if (run) chatRuns.delete(run); }
  }],
  ['GET', /^\/api\/chat\/steps\/([a-f0-9-]+)$/, ({ params }) => chatRuns.get(params[0]!) ?? null],
  ['GET', /^\/api\/chats$/, ({ db }) => listChats(db)],
  ['GET', /^\/api\/chats\/([a-z0-9-]+)$/, ({ db, params }) => { const c = getChat(db, params[0]!); if (!c) throw new HttpError(404, 'No such conversation.'); return c; }],
  ['PUT', /^\/api\/chats\/([a-z0-9-]+)$/, async ({ db, params, body }) => saveChat(db, params[0]!, chatSchema.parse(await json(body)))],
  ['DELETE', /^\/api\/chats\/([a-z0-9-]+)$/, ({ db, params }) => { deleteChat(db, params[0]!); return { ok: true }; }],
  ['POST', /^\/api\/chat\/apply$/, async ({ db, body }) => applyChanges(db, z.object({ changes: z.array(changeSchema).min(1).max(20) }).parse(await json(body)).changes)],
  ['POST', /^\/api\/budget\/(\d{4}-\d{2})\/review$/, async ({db,params,body}) => reviewBudget(db,month.parse(params[0]),budgetSchema.parse(await json(body)))],
  ['POST', /^\/api\/budget\/(\d{4}-\d{2})\/links$/, async ({db,params,body}) => suggestBudgetLinks(db,month.parse(params[0]),budgetSchema.parse(await json(body)))],
  ['GET', /^\/api\/accounts$/, ({ db }) => listAccounts(db)],
  ['POST', /^\/api\/accounts$/, async ({ db, body }) => ({ id: createAccount(db, schemas.account.parse(await json(body))) })],
  ['PATCH', /^\/api\/accounts\/(\d+)$/, async ({ db, params, body }) => {
    const { excluded, ...rest } = schemas.accountUpdate.parse(await json(body));
    db.transaction(() => { updateAccount(db, id.parse(params[0]), rest); if (excluded !== undefined) setExcluded(db, id.parse(params[0]), excluded); })();
    return { ok: true };
  }],
  ['DELETE', /^\/api\/accounts\/(\d+)$/, ({ db, params }) => deleteAccount(db, id.parse(params[0]))],
  // A CSV with the columns you confirmed: preview reads only, import stores. pytr exports still go to /import as they are.
  ['POST', /^\/api\/accounts\/(\d+)\/import\/(preview|csv)$/, async ({ db, params, body }) => {
    const account = listAccounts(db).find((a) => a.id === id.parse(params[0]));
    if (!account) throw new HttpError(404, 'No such account');
    const { text, kind: asked, mapping } = schemas.csvImport.parse(await json(body));
    if (params[1] === 'preview' && isPytrExport(text)) return { pytr: true };
    // Columns you confirmed for a file with the same header row before are used again, unless you change them now.
    const savedTrades = rememberedMapping(db, text, 'trades'), savedBank = rememberedMapping(db, text, 'bank');
    const kind = asked ?? (savedTrades ? 'trades' : savedBank ? 'bank' : isTradeCsv(text) ? 'trades' : 'bank');
    const saved = kind === 'trades' ? savedTrades : savedBank;
    const chosen = mapping ?? saved ?? undefined;
    // The account the last such file went into, so the page can choose it.
    const remembered = { remembered: !mapping && !!saved, accountId: listAccounts(db).find((a) => a.id === saved?.accountId)?.id ?? null };
    if (kind === 'trades') {
      const m = chosen ? { feesIncluded: true, ...chosen } as TradeMapping : undefined;
      if (params[1] === 'preview') return { ...previewTradeCsv(text, account.currency, m), ...remembered };
      const { rows, skipped, errors } = readTradeCsv(text, account.currency, m);
      const r = importTrades(db, account.id, rows);
      if (m && rows.length) rememberMapping(db, text, 'trades', { ...m, accountId: account.id } as SavedMapping);
      return { kind: 'trades', ...r, skipped, errors };
    }
    if (params[1] === 'preview') return { ...previewBankCsv(text, account.currency, chosen as CsvMapping | undefined), ...remembered };
    const { rows, errors } = readBankCsv(text, account.currency, chosen as CsvMapping | undefined);
    const r = importRows(db, account.id, rows);
    if (chosen && rows.length) rememberMapping(db, text, 'bank', { ...chosen, accountId: account.id } as SavedMapping);
    const fx = await refreshFxAndPair(db);
    categoriseInBackground(db);
    return { kind: 'transactions', ...r, transfers: r.transfers + fx.transfers, errors };
  }],
  ['POST', /^\/api\/accounts\/(\d+)\/import$/, async ({ db, params, body }) => {
    const accountId = id.parse(params[0]);
    const account = listAccounts(db).find((a) => a.id === accountId);
    if (!account) throw new HttpError(404, 'No such account');
    const text = await body();
    if (isPytrExport(text)) {
      const { rows, skipped, errors } = readPytrExport(text, account.currency);
      return { kind: 'trades', ...importTrades(db, accountId, rows), skipped, errors };
    }
    const { rows, errors } = readBankCsv(text, account.currency);
    const r = importRows(db, accountId, rows);
    const fx = await refreshFxAndPair(db);
    categoriseInBackground(db);
    return { kind: 'transactions', ...r, transfers: r.transfers + fx.transfers, errors };
  }],
  ['GET', /^\/api\/categories$/, ({ db }) => listCategories(db)],
  ['POST', /^\/api\/categories$/, async ({ db, body }) => ({ id: createCategory(db, schemas.category.parse(await json(body))) })],
  ['PATCH', /^\/api\/categories\/(\d+)$/, async ({ db, params, body }) => { renameCategory(db, id.parse(params[0]), schemas.category.pick({ name: true }).parse(await json(body)).name); return { ok: true }; }],
  ['GET', /^\/api\/rules$/, ({ db }) => listRules(db)],
  ['POST', /^\/api\/rules$/, async ({ db, body }) => createRule(db, schemas.rule.parse(await json(body)))],
  ['DELETE', /^\/api\/rules\/(\d+)$/, ({ db, params }) => ({ changed: deleteRule(db, id.parse(params[0])) })],
  ['GET', /^\/api\/transactions$/, ({ db, query }) => listTransactions(db, schemas.transactions.parse(Object.fromEntries(query)))],
  ['PATCH', /^\/api\/transactions\/(\d+)$/, async ({ db, params, body }) => {
    setCategory(db, id.parse(params[0]), schemas.setCategory.parse(await json(body)).categoryId);
    return { ok: true };
  }],
  ['GET', /^\/api\/summary$/, ({ db, query }) => {
    const { from, to, currency } = schemas.summary.extend({ currency: z.string().regex(/^[A-Z]{3}$/).optional() }).parse(Object.fromEntries(query));
    return cashFlow(db, from, to, currency);
  }],
  ['GET', /^\/api\/settings\/month-start$/, ({ db }) => ({ day: monthStartDay(db), suggested: suggestMonthStartDay(db) })],
  ['PUT', /^\/api\/settings\/month-start$/, async ({ db, body }) => {
    const { day } = z.object({ day: z.number().int().min(1).max(28) }).parse(await json(body));
    db.prepare(`INSERT INTO settings (key, value) VALUES ('month_start_day', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`).run(String(day));
    return { day, suggested: suggestMonthStartDay(db) };
  }],
  ['GET', /^\/api\/settings\/holdings$/, ({ db }) => ({ hidden: hiddenClasses(db) })],
  ['PUT', /^\/api\/settings\/holdings$/, async ({ db, body }) => ({ hidden: setHiddenClasses(db, z.object({ hidden: z.array(z.enum(ASSET_CLASSES)).max(ASSET_CLASSES.length) }).parse(await json(body)).hidden) })],
  ['GET', /^\/api\/ai\/activity$/, ({ db }) => aiActivity(db)],
  ['DELETE', /^\/api\/ai\/activity$/, ({ db }) => { clearAiActivity(db); return { ok: true }; }],
  ['GET', /^\/api\/settings\/about-me$/, ({ db }) => ({ ...aboutMe(db), fields: ABOUT_FIELDS })],
  ['PUT', /^\/api\/settings\/about-me$/, async ({ db, body }) => { saveAboutMe(db, aboutMeSchema.parse(await json(body))); return { ...aboutMe(db), fields: ABOUT_FIELDS }; }],
  ['GET', /^\/api\/settings\/instructions$/, ({ db }) => ({ text: instructions(db) })],
  ['PUT', /^\/api\/settings\/instructions$/, async ({ db, body }) => { saveInstructions(db, instructionsSchema.parse(await json(body)).text); return { text: instructions(db) }; }],
  ['GET', /^\/api\/settings\/ai$/, ({ db }) => aiSettings(db)],
  ['PUT', /^\/api\/settings\/ai$/, async ({ db, body }) => {
    const c = z.object({
      provider: z.enum(Object.keys(PROVIDERS) as [Provider, ...Provider[]]).optional(),
      apiKey: z.string().trim().regex(/^[\w.-]{20,300}$/, 'does not look like an API key').optional(),
      model: z.string().trim().regex(/^[\w./:@-]{1,200}$/, 'is not a model id').optional(),
      baseUrl: z.string().max(200).optional(),
      sorting: z.literal(true).optional(), accepted: z.literal(true).optional(),
      web: z.boolean().optional(),
    }).parse(await json(body));
    if (c.apiKey) await checkKey(c.provider ?? aiSettings(db).provider, c.apiKey);
    saveAiSettings(db, c);
    return aiSettings(db);
  }],
  ['DELETE', /^\/api\/settings\/ai$/, ({ db, query }) => { removeAiKey(db, z.enum(Object.keys(PROVIDERS) as [Provider, ...Provider[]]).optional().parse(query.get('provider') ?? undefined)); return aiSettings(db); }],
  ['POST', /^\/api\/settings\/ai\/chatgpt$/, async ({ db, body }) => startChatgpt(db, z.object({ other: z.boolean().optional() }).parse(await json(body)).other)],
  ['DELETE', /^\/api\/settings\/ai\/chatgpt$/, async ({ db }) => { const { ended } = await signOutChatgpt(db); return { ...aiSettings(db), ended }; }],
  ['POST', /^\/api\/settings\/ai\/openrouter$/, async ({ db, body }) => startOpenrouter(db, z.object({ sorting: z.boolean().optional() }).parse(await json(body)).sorting)],
  ['POST', /^\/api\/settings\/ai\/test$/, ({ db }) => testAi(db)],
  ['GET', /^\/api\/settings\/ai\/models$/, ({ db }) => listModels(db)],
  ['GET', /^\/api\/sync\/last$/, ({ db }) => lastSync(db)],
  ['GET', /^\/api\/ai\/status$/, ({ db }) => ({ ...aiSettings(db), pending: pendingCount(db) })],
  ['POST', /^\/api\/ai\/categorise$/, ({ db }) => autoCategorise(db)],
  ['GET', /^\/api\/ai\/categorisation$/, ({ db }) => categorisationSettings(db)],
  ['PUT', /^\/api\/ai\/categorisation$/, async ({ db, body }) => {
    saveCategorisationSettings(db, z.object({
      engine: z.enum(['jev', 'openai', 'chat']).optional(),
      threshold: z.number().min(0.5).max(1).optional(),
      auto: z.boolean().optional(),
    }).parse(await json(body)));
    return categorisationSettings(db);
  }],
  ['GET', /^\/api\/ai\/auto$/, ({ db }) => listAutoApplied(db)],
  ['GET', /^\/api\/ai\/suggestions\/(\d+)\/transactions$/, ({ db, params }) => suggestionTransactions(db, id.parse(params[0]))],
  ['POST', /^\/api\/ai\/suggestions\/undo$/, async ({ db, body }) => undoSuggestions(db, z.object({ ids: z.array(id).min(1) }).parse(await json(body)).ids)],
  ['GET', /^\/api\/ai\/suggestions$/, ({ db }) => listSuggestions(db)],
  ['POST', /^\/api\/ai\/suggestions\/(\d+)\/accept$/, async ({ db, params, body }) => {
    const text = await body();
    const { categoryId } = z.object({ categoryId: id.optional() }).parse(text ? JSON.parse(text) : {});
    return acceptSuggestion(db, id.parse(params[0]), categoryId);
  }],
  ['POST', /^\/api\/ai\/suggestions\/(\d+)\/reject$/, ({ db, params }) => { rejectSuggestion(db, id.parse(params[0])); return { ok: true }; }],
  ['POST', /^\/api\/ai\/suggestions\/accept-all$/, async ({ db, body }) => { const b = z.object({ confidence: z.enum(['high', 'medium', 'all']), overrides: z.record(z.string().regex(/^\d+$/), id).default({}) }).parse(await json(body)); return acceptAll(db, b.confidence, Object.fromEntries(Object.entries(b.overrides).map(([k, v]) => [Number(k), v]))); }],
  ['POST', /^\/api\/transfers\/recheck$/, ({ db }) => refreshFxAndPair(db)],
  ['GET', /^\/api\/spending\/top$/, ({ db, query }) => {
    const q = schemas.summary.extend({ currency: z.string().regex(/^[A-Z]{3}$/) }).parse(Object.fromEntries(query));
    const [first, last] = monthBounds(q.from, q.to, monthStartDay(db));
    return topCounterparties(db, first, last, q.currency);
  }],
  ['GET', /^\/api\/networth$/, ({ db, query }) => netWorth(db, z.object({ currency: z.string().regex(/^[A-Z]{3}$/).optional() }).parse(Object.fromEntries(query)).currency)],
  ['GET', /^\/api\/networth\/history$/, ({ db }) => netWorthHistory(db)],
  ['GET', /^\/api\/manual$/, ({ db }) => listManual(db)],
  ['POST', /^\/api\/manual$/, async ({ db, body }) => {
    const item = addManual(db, schemas.manual.parse(await json(body)));
    const est = await refreshEstimates(db, item); recordNetWorth(db); return { id: item, estimateFailed: est.failed[0] ?? null };
  }],
  ['PUT', /^\/api\/manual\/(\d+)$/, async ({ db, params, body }) => {
    const v = schemas.revalue.parse(await json(body)), item = id.parse(params[0]);
    updateManual(db, item, v.value, v.asOf);
    const est = await refreshEstimates(db, item); recordNetWorth(db); return { ok: true, estimateFailed: est.failed[0] ?? null };
  }],
  ['PUT', /^\/api\/manual\/(\d+)\/estimate$/, async ({ db, params, body }) => {
    const item = id.parse(params[0]);
    setEstimate(db, item, schemas.estimate.parse(await json(body)).estimate);
    const est = await refreshEstimates(db, item); recordNetWorth(db); return { ok: true, estimateFailed: est.failed[0] ?? null };
  }],
  ['GET', /^\/api\/estimates\/options$/, () => ({ regions: DK_REGIONS, categories: DK_CATEGORIES })],
  ['GET', /^\/api\/manual\/(\d+)\/values$/, ({ db, params }) => listValuations(db, id.parse(params[0]))],
  ['DELETE', /^\/api\/manual\/(\d+)\/values\/(\d{4}-\d{2}-\d{2})$/, ({ db, params }) => { deleteValuation(db, id.parse(params[0]), params[1]!); recordNetWorth(db); return { ok: true }; }],
  ['DELETE', /^\/api\/manual\/(\d+)$/, ({ db, params }) => { deleteManual(db, id.parse(params[0])); recordNetWorth(db); return { ok: true }; }],
  ['GET', /^\/api\/recurring$/, ({ db }) => recurring(db)],
  ['GET', /^\/api\/expected$/, ({ db }) => expectedPayments(db)],
  ['POST', /^\/api\/expected$/, async ({ db, body }) => ({ id: saveExpected(db, expectedSchema.parse(await json(body))) })],
  ['PUT', /^\/api\/expected\/(\d+)$/, async ({ db, params, body }) => ({ id: saveExpected(db, expectedSchema.parse(await json(body)), id.parse(params[0])) })],
  ['POST', /^\/api\/expected\/(\d+)\/paid$/, ({ db, params }) => { markPaid(db, id.parse(params[0])); return { ok: true }; }],
  ['DELETE', /^\/api\/expected\/(\d+)$/, ({ db, params }) => { deleteExpected(db, id.parse(params[0])); return { ok: true }; }],
  ['GET', /^\/api\/left-to-spend$/, ({ db }) => leftToSpend(db)],
  ['GET', /^\/api\/plan$/, ({ db }) => planFacts(db)],
  ['PUT', /^\/api\/plan\/scenario$/, async ({ db, body }) => { saveScenario(db, scenarioSchema.parse(await json(body))); return planFacts(db); }],
  ['DELETE', /^\/api\/plan\/scenario$/, ({ db }) => { saveScenario(db, null); return planFacts(db); }],
  ['PUT', /^\/api\/plan\/birth-year$/, async ({ db, body }) => { saveBirthYear(db, birthYearSchema.parse(await json(body)).year); return planFacts(db); }],
  ['GET', /^\/api\/holdings$/, ({ db }) => positions(db)],
  ['GET', /^\/api\/trades$/, ({ db, query }) => listTrades(db, schemas.trades.parse(Object.fromEntries(query)))],
  ['GET', /^\/api\/activity$/, ({ db, query }) => {
    const { from, to } = schemas.summary.parse(Object.fromEntries(query));
    return tradingActivity(db, from, to);
  }],
  ['GET', /^\/api\/physical$/, ({ db }) => ({ assets: listPhysical(db), prices: listMetalPrices(db) })],
  ['POST', /^\/api\/physical$/, async ({ db, body }) => ({ id: addPhysical(db, schemas.physical.parse(await json(body))) })],
  ['DELETE', /^\/api\/physical\/(\d+)$/, ({ db, params }) => { deletePhysical(db, id.parse(params[0])); return { ok: true }; }],
  ['POST', /^\/api\/metal-prices\/refresh$/, ({ db }) => refreshMetalPrices(db)],
  ['GET', /^\/api\/funds$/, ({ db }) => fundStatus(db)],
  ['GET', /^\/api\/funds\/inside$/, ({ db }) => insideFunds(db)],
  ['PUT', /^\/api\/funds\/key$/, async ({ db, body }) => { await saveFundKey(db, schemas.fundKey.parse(await json(body)).apiKey); return fundStatus(db); }],
  ['DELETE', /^\/api\/funds\/key$/, ({ db }) => { removeFundKey(db); return fundStatus(db); }],
  ['POST', /^\/api\/funds\/(\w{1,20})$/, async ({ db, params }) => { await lookUpFund(db, isinSchema.parse(params[0])); return fundStatus(db); }],
  ['GET', /^\/api\/parqet$/, ({ db }) => parqetStatus(db)],
  ['PUT', /^\/api\/parqet\/config$/, async ({ db, body }) => { saveParqetConfig(db, schemas.parqetConfig.parse(await json(body))); return parqetStatus(db); }],
  ['POST', /^\/api\/parqet\/connect$/, ({ db }) => startParqet(db)],
  ['POST', /^\/api\/parqet\/sync$/, ({ db }) => syncParqet(db)],
  ['DELETE', /^\/api\/parqet$/, ({ db }) => { disconnectParqet(db); return parqetStatus(db); }],
  ['GET', /^\/api\/enablebanking\/config$/, ({ db }) => ebStatus(db)],
  ['PUT', /^\/api\/enablebanking\/config$/, async ({ db, body }) => { await saveConfig(db, schemas.ebConfig.parse(await json(body))); cancelSetup(db); return ebStatus(db); }],
  ['POST', /^\/api\/enablebanking\/setup$/, async ({ db, body }) => { await startSetup(schemas.ebSetup.parse(await json(body)).email); return ebStatus(db); }],
  ['POST', /^\/api\/enablebanking\/setup\/finish$/, async ({ db, body }) => { await finishSetupFromPaste(db, schemas.complete.parse(await json(body)).url); return ebStatus(db); }],
  ['POST', /^\/api\/enablebanking\/setup\/check$/, async ({ db }) => ({ ...await checkSetup(db), ...ebStatus(db) })],
  ['DELETE', /^\/api\/enablebanking\/setup$/, ({ db }) => { cancelSetup(db); return ebStatus(db); }],
  ['GET', /^\/api\/enablebanking\/banks$/, ({ db, query }) => listBanks(db, schemas.country.parse(Object.fromEntries(query)).country)],
  ['GET', /^\/api\/connections$/, ({ db }) => listConnections(db)],
  ['POST', /^\/api\/connections$/, async ({ db, body }) => { const c = schemas.connect.parse(await json(body)); return startConnection(db, c.bank, c.country); }],
  // For when the bank's redirect page does not load: the person pastes its address.
  ['POST', /^\/api\/connections\/complete$/, async ({ db, body }) => { const r = await completeConnection(db, new URL(schemas.complete.parse(await json(body)).url).searchParams); categoriseInBackground(db); return r; }],
  ['POST', /^\/api\/connections\/(\d+)\/sync$/, async ({ db, params,body }) => {
    const text=await body();
    const options=z.object({fullHistory:z.boolean().optional()}).parse(text?await json(async()=>text):{});
    const r = await syncConnection(db,id.parse(params[0]),options);
    categoriseInBackground(db);
    return r;
  }],
  ['DELETE', /^\/api\/connections\/(\d+)$/, async ({ db, params }) => { await removeConnection(db, id.parse(params[0])); return { ok: true }; }],
];

const writing=new WeakSet<Db>();
/** Whether a change or sync is running. */
export const isWriting = (db: Db): boolean => writing.has(db);

export async function handleApi(db: Db, method: string, url: URL, body: () => Promise<string>): Promise<unknown> {
  // These wait for an AI model, possibly for minutes, and must not block other changes meanwhile. They only read (the chat's
  // fixes go through /api/chat/apply) or, like a saved conversation or analysis, store a text no sync or change touches.
  // Categorising stays guarded: it writes rules while it runs. Automatic backups only read and note when they ran, and a drive can be slow.
  // A fund lookup stores one report that nothing else touches.
  const free=/^\/api\/(chat|chats\/.*|insights|settings\/ai\/test|budget\/[\d-]+\/links|backups\/auto|funds\/(?!key$)\w+)$/.test(url.pathname);
  const mutation=method!=='GET' && !free;
  if(mutation && writing.has(db)) throw new HttpError(409,'Another change or sync is running. Wait for it to finish and try again.');
  if(mutation)writing.add(db);
  try{return await dispatch(db,method,url,body);}finally{if(mutation)writing.delete(db);}
}
async function dispatch(db: Db, method: string, url: URL, body: () => Promise<string>): Promise<unknown> {
  for (const [m, path, handler] of routes) {
    const match = path.exec(url.pathname);
    if (match && m === method) {
      try {
        return await handler({ db, params: match.slice(1), query: url.searchParams, body });
      } catch (e) {
        if (e instanceof HttpError) throw e;
        if (e instanceof GoalError || e instanceof BackupError) throw new HttpError(400,e.message);
        if ((e as Error).message.startsWith('Archive this account')) throw new HttpError(400,(e as Error).message);
        if (e instanceof UserError) throw new HttpError(400, e.message);
        if (e instanceof EbError) throw new HttpError(502, `Enable Banking: ${e.message}`);
        if (e instanceof Anthropic.APIError || e instanceof AiApiError) {
          const s = e.status;
          const why = (s === 401 || s === 403) && e instanceof AiApiError && e.provider === 'chatgpt' ? 'not allowed for this account' : s === 401 || s === 403 ? 'the API key was not accepted' : s === 404 ? 'the model was not found' : s === 429 ? 'rate limited or out of credit, try again later' : s && s >= 500 ? 'the service is busy, try again' : `HTTP ${s ?? '?'}`;
          const detail = e instanceof AiApiError && e.detail ? ` It said: “${e.detail}”` : '';
          throw new HttpError(502, `${PROVIDERS[e instanceof AiApiError ? e.provider : aiSettings(db).provider].label} API: ${why}.${detail}`);
        }
        if (e instanceof z.ZodError) throw new HttpError(400, e.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
        const msg = (e as Error).message;
        if (/UNIQUE constraint/.test(msg)) throw new HttpError(409, 'Already exists');
        if (/FOREIGN KEY|No (transaction|account|asset|category)|^Category name|No header|Invalid currency/.test(msg)) throw new HttpError(400, msg);
        throw e;
      }
    }
  }
  throw new HttpError(404, 'Not found');
}
