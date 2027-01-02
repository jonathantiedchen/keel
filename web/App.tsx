import { Reconciliation } from './Reconciliation.tsx';
import { FundKey, InsideFunds } from './funds.tsx';
import { Goals } from './Goals.tsx';
import { Plan } from './Plan.tsx';
import { Guide } from './demo/Guide.tsx';
import { BackupSettings } from './BackupSettings.tsx';
import pkg from '../package.json' with { type: 'json' };
import { BudgetPlanner } from './BudgetPlanner.tsx';
import type { MonthFacts, ReviewText } from '../src/ai/review.ts';
import type { Insights, InsightsText } from '../src/ai/insights.ts';
import type { previewBankCsv } from '../src/core/csv.ts';
import type { previewTradeCsv } from '../src/core/tradecsv.ts';
import { LedgerAudit } from './LedgerAudit.tsx';
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { Account, Category, Rule, Transaction } from '../src/core/ledger.ts';
import { monthBounds, type MonthSummary } from '../src/core/summary.ts';
import { portfolioSummary, type ActivityMonth, type Position, type Trade } from '../src/core/holdings.ts';
import type { ParqetBehind } from '../src/connectors/parqet.ts';
import { formatMoney, parseAmount } from '../src/core/money.ts';
import { parseWeightMg, type MetalPrice, type PhysicalAsset } from '../src/core/physical.ts';
import { api, useDataVersion } from './api.ts';
import { LOCALE, dateTime, shortDate } from './dates.ts';
import { Done, Info, TaskProgress } from './feedback.tsx';
import { Avatar, Fold, RichText, Ring, SetRow, hue } from './ui.tsx';
import type { AutoBackupStatus } from '../src/core/autobackup.ts';
import type { updateStatus } from '../src/connectors/updates.ts';
import type { briefing, BriefingItem } from '../src/core/briefing.ts';
import type { Proposal } from '../src/ai/fixes.ts';
import type { ChatProgress, ChatStep } from '../src/core/progress.ts';
import { isPrivate, mask, roll, setPrivate, snapshot } from './privacy.ts';
import { HoldSettings, KINDS, LeftToSpendCard, ManualItems, RecurringCard, useHiddenClasses, WorthHistory } from './Wealth.tsx';
import { BarLineChart, BarList, Donut } from './charts.tsx';
import { MonthRange, defaultRange, fmtMonth, fmtRange, type Range } from './MonthRange.tsx';

const TABS = ['Overview', 'Insights', 'Plan', 'Goals', 'Budget', 'Transactions', 'Review', 'Holdings', 'Accounts', 'Import', 'Rules', 'AI', 'Backup', 'Settings'] as const;
type Tab = (typeof TABS)[number];
// Overview and Insights look at everything, so they stand above the groups; Plan and Goals look ahead at what you build up.
const GROUPS: [string, Tab[]][] = [['', ['Overview', 'Insights']], ['Money', ['Budget', 'Transactions', 'Review']], ['Wealth', ['Holdings', 'Goals', 'Plan']]];
// These are sections of Settings: one entry in the sidebar, a switch at the top of the page.
const SETUP: Tab[] = ['Settings', 'Accounts', 'Import', 'Rules', 'AI', 'Backup'];
const SETUP_LABEL: Partial<Record<Tab, string>> = { Settings: 'General', Rules: 'Categories & rules' };
const Icon = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
const ICONS: Record<Tab, ReactNode> = {
  Plan: <Icon><path d="M3 20h18" /><path d="M5 16l5-5 3 3 6-7" /><path d="M15 7h4v4" strokeDasharray="2 2" /></Icon>,
  Goals: <Icon><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 8v4h4"/></Icon>,
  Review: <Icon><path d="M5 12l4 4L20 5M4 21h16"/></Icon>,
  Budget: <Icon><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M7 8h10M7 12h4M7 16h8"/></Icon>,
  Insights: <Icon><path d="M12 3l1.8 4.6L18.5 9.4l-4.7 1.8L12 16l-1.8-4.8L5.5 9.4l4.7-1.8z" /><path d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" /></Icon>,
  Overview: <Icon><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></Icon>,
  Transactions: <Icon><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" /></Icon>,
  Holdings: <Icon><path d="M3 17l6-6 4 4 8-8" /><path d="M15 7h6v6" /></Icon>,
  Accounts: <Icon><rect x="2.5" y="5" width="19" height="14" rx="2" /><path d="M2.5 10h19M7 15h3" /></Icon>,
  Import: <Icon><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="M7 10l5 5 5-5M12 15V3" /></Icon>,
  Rules: <Icon><path d="M22 3H2l8 9.5V19l4 2v-8.5L22 3z" /></Icon>,
  AI: <Icon><path d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z" /></Icon>,
  Backup: <Icon><rect x="3" y="4" width="18" height="5" rx="1.5" /><path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4" /></Icon>,
  Settings: <Icon><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></Icon>,
};
const PAGES: Record<Tab, string> = {
  Plan: 'Where your cash and net worth are heading.',
  Goals: 'Set cash aside for goals and track progress.',
  Review: 'Category suggestions, transfers to link and record checks.',
  Budget: 'Plan your income, then see where it went.',
  Overview: 'Where your income went each month.',
  Insights: 'Your recent months against common rules of thumb.',
  Transactions: 'Every booking. Categorise once, then make it a rule.',
  Holdings: 'Your securities and metal, at the latest prices.',
  Accounts: 'Your banks, portfolios and other assets. Keel only reads.',
  Import: 'Bank and broker exports, previewed before anything is saved.',
  Rules: 'What your bookings are sorted into, and the rules that do it.',
  AI: 'The AI you use, and what Keely may know and do.',
  Backup: 'Copies of your data, and how to get them back.',
  Settings: 'How Keel looks, counts months and keeps up to date.',
};

const money = (minor: number, currency: string) => formatMoney(minor, currency);
const ago = (iso: string) => {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return 'just now';
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  return min < 60 ? rtf.format(-min, 'minute') : min < 1440 ? rtf.format(-Math.round(min / 60), 'hour') : rtf.format(-Math.round(min / 1440), 'day');
};
const pct = (r: number | null) => (r === null ? '–' : `${Math.round(r * 100)}%`);
const spct = (r: number) => `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r * 100).toFixed(1)} %`;
interface SyncTimes { at: string | null; banks: string | null; parqet: string | null; metals: string | null }
interface SyncResult { name: string; ok: boolean; detail: string }
const monthOffset = (n: number) => {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};

type AskKeely = (question: string) => void;
const DEMO = document.querySelector<HTMLMetaElement>('meta[name="keel-demo"]');
const WEB_DEMO = DEMO?.content === 'web'; // the demo on the website, see web/demo
const LINKED = WEB_DEMO ? window.location.hash.slice(1).toLowerCase() : ''; // the tour links to one page of it, such as demo/#budget

/** What a sync brought, one line per source. Failures come first and say what went wrong. */
function SyncReport({ results, onClose }: { results: SyncResult[]; onClose: () => void }) {
  const failed = results.filter((r) => !r.ok).length;
  return (
    <div role="status" className="sync-report">
      <p><b>{!results.length ? 'Nothing to sync yet. Connect a bank or a portfolio under Accounts.' : failed ? `${failed} of ${results.length} could not be synced` : `Synced ${results.length === 1 ? results[0]!.name : `all ${results.length} sources`}`}</b> <button className="link" onClick={onClose}>Dismiss</button></p>
      <ul>{[...results].sort((a, b) => Number(a.ok) - Number(b.ok)).map((r, i) => <li key={i} className={r.ok ? '' : 'neg'}><span>{r.name}</span> {r.ok ? r.detail : `Failed: ${r.detail}`}</li>)}</ul>
    </div>
  );
}

export function App() {
  const [tab, setTab] = useState<Tab>(LINKED === 'keely' ? 'Insights' : TABS.find((t) => t.toLowerCase() === LINKED) ?? 'Overview');
  const [menuOpen, setMenuOpen] = useState(false); // narrow windows only: the menu folds away under a button
  const [hidden, setHidden] = useState(isPrivate);
  // No remount on switch: the page re-renders in place, and the numbers that changed roll to their new text.
  const mainRef = useRef<HTMLElement>(null);
  const before = useRef<Map<Text, string> | null>(null);
  const toggleHidden = () => { if (mainRef.current) before.current = snapshot(mainRef.current); setPrivate(!hidden); setHidden(!hidden); };
  useLayoutEffect(() => { if (before.current) roll(before.current); before.current = null; }, [hidden]);
  // The Insights chat: open on arrival where there is room to dock it beside the page; on phones it would cover the page.
  const [chatOpen, setChatOpen] = useState(() => window.innerWidth >= 900 || LINKED === 'keely');
  const [question, setQuestion] = useState<{ text: string } | null>(null); // asked from another page, opens the chat
  const [guide, setGuide] = useState(() => { try { return WEB_DEMO && !LINKED && !localStorage.getItem('keel.guide-closed'); } catch { return WEB_DEMO; } });
  const closeGuide = () => { setGuide(false); try { localStorage.setItem('keel.guide-closed', '1'); } catch { /* it opens again next time: fine */ } };
  const askKeely: AskKeely = (text) => { setQuestion({ text }); setChatOpen(true); setTab('Insights'); };
  const [picked, setRange] = useState<Range | null>(null); // null: the default, which needs the month start below
  const [start, setStart] = useState<{ day: number; suggested: number } | null>(null);
  useEffect(() => { api<{ day: number; suggested: number }>('/api/settings/month-start').then(setStart).catch(() => {}); }, []);
  const range = picked ?? defaultRange(start?.day ?? 1);
  const saveStart = (day: number) => api<{ day: number; suggested: number }>('/api/settings/month-start', { method: 'PUT', body: { day } }).then(setStart).catch((e) => setError(e.message));
  const [importInto, setImportInto] = useState<number | null>(null); // the account you opened Import from
  useEffect(() => { if (tab !== 'Import') setImportInto(null); }, [tab]);
  const [error, setError] = useState('');
  const [categories, setCategories] = useState<Category[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [lastSync, setLastSync] = useState<SyncTimes | undefined>(undefined);
  const [syncingAll, setSyncingAll] = useState(false);
  const [synced, setSynced] = useState<SyncResult[] | null>(null);
  const syncAll = () => {
    setSyncingAll(true); setSynced(null);
    run(api<SyncResult[]>('/api/sync/all', { method: 'POST' })
      .then(setSynced)
      .finally(() => { setSyncingAll(false); refresh(); }));
  };
  const [update, setUpdate] = useState<Update | null>(null);
  useEffect(() => {
    const load = () => { api<Update>('/api/updates').then(setUpdate).catch(() => {}); };
    load();
    const t = setInterval(load, 60 * 60_000); // a tab can stay open for days
    return () => clearInterval(t);
  }, []);
  const [toReview, setToReview] = useState(0); // the same two counts as the tabs on the Review page
  const loadSync = useCallback(() => { api<SyncTimes>('/api/sync/last').then(setLastSync).catch(() => {}); }, []);
  const refresh = useCallback(() => {
    api<Category[]>('/api/categories').then(setCategories).catch((e) => setError(e.message));
    api<Account[]>('/api/accounts').then(setAccounts).catch((e) => setError(e.message));
    Promise.all([api<unknown[]>('/api/ai/suggestions'), api<{ candidates: unknown[] }>('/api/reconciliation')])
      .then(([suggestions, links]) => setToReview(suggestions.length + links.candidates.length)).catch(() => {});
    loadSync();
  }, [loadSync]);
  const version = useDataVersion();
  useEffect(refresh, [refresh, version]);
  useEffect(() => { const t = setInterval(loadSync, 60_000); return () => clearInterval(t); }, [loadSync]); // keeps "x min ago" current
  const run: Run = (p) => { p.then(() => setError('')).catch((e: Error) => setError(e.message)); };

  return (
    <div className="app">
      <aside className={`sidebar${menuOpen ? ' open' : ''}`} onKeyDown={(e) => { if (e.key === 'Escape') setMenuOpen(false); }}
        onClick={(e) => { if ((e.target as Element).closest('.nav-group button')) { setMenuOpen(false); window.scrollTo(0, 0); } }}>
        <div className="brand">
          <svg viewBox="8 8 48 44" fill="currentColor" aria-hidden="true"><rect x="8" y="8" width="48" height="8" /><rect x="16" y="20" width="32" height="8" /><rect x="28" y="32" width="8" height="8" /><rect x="28" y="44" width="8" height="8" /></svg>
          Keel
        </div>
        <button className="menu-button" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
          <Icon>{menuOpen ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}</Icon>{menuOpen ? 'Close' : 'Menu'}
        </button>
        {GROUPS.map(([group, tabs]) => (
          <nav key={group} className="nav-group" aria-label={group}>
            {group && <span>{group}</span>}
            {tabs.map((t) => { const on = t === tab || (t === 'Settings' && SETUP.includes(tab));
              return <button key={t} className={on ? 'active' : ''} aria-current={on ? 'page' : undefined} aria-label={t === 'Review' && toReview > 0 ? `Review, ${toReview} waiting for you` : undefined} onClick={() => setTab(t)}>{ICONS[t]}{t}{t === 'Review' && toReview > 0 && <span className="count">{toReview > 99 ? '99+' : toReview}</span>}</button>; })}
          </nav>
        ))}
        <nav className="nav-group nav-bottom" aria-label="Settings">
          <button className={SETUP.includes(tab) ? 'active' : ''} aria-current={SETUP.includes(tab) ? 'page' : undefined} onClick={() => setTab('Settings')}>{ICONS.Settings}Settings</button>
        </nav>
        <footer>
          {update?.latest && <button className="update-note" onClick={() => { setMenuOpen(false); setTab('Settings'); setTimeout(() => document.getElementById('version')?.scrollIntoView({ block: 'center' }), 100); }}>Keel {update.latest} is available</button>}
          {lastSync !== undefined && (
            <div className="sync-times" title={[
              `Bank accounts: ${lastSync.banks ? dateTime(lastSync.banks) : 'never'}`,
              `Securities prices (Parqet): ${lastSync.parqet ? dateTime(lastSync.parqet) : 'never'}`,
              `Metal prices (xaus.com): ${lastSync.metals ? dateTime(lastSync.metals) : 'never'}`,
            ].join('\n')}>
              <span><Icon><path d="M3 10l9-6 9 6M5 10v8M19 10v8M9.5 10v8M14.5 10v8M3 21h18" /></Icon>Banks {lastSync.banks ? ago(lastSync.banks) : 'never synced'}</span>
              <span><Icon><path d="M3 17l6-6 4 4 8-8M15 7h6v6" /></Icon>Prices {lastSync.parqet ? ago(lastSync.parqet) : 'never synced'}</span>
              <button className={`sync-refresh${syncingAll ? ' busy' : ''}`} disabled={syncingAll} onClick={syncAll} aria-label={syncingAll ? 'Syncing' : 'Sync all'} title={syncingAll ? 'Syncing…' : 'Sync all'}>
                <Icon><path d="M20 11a8 8 0 0 0-14.7-4.3L4 8M4 4v4h4M4 13a8 8 0 0 0 14.7 4.3L20 16m0 4v-4h-4" /></Icon>
              </button>
            </div>
          )}
          <button className={`privacy-toggle${hidden ? ' on' : ''}`} aria-pressed={hidden} onClick={toggleHidden} title="Shows every amount as random characters, for when someone can see your screen">
            <Icon>{hidden ? <><path d="M3 3l18 18" /><path d="M10.6 5.1A9.8 9.8 0 0 1 12 5c5.5 0 9 7 9 7a16 16 0 0 1-2.6 3.4M6.6 6.6C4.2 8.2 3 12 3 12s3.5 7 9 7a8.6 8.6 0 0 0 4.4-1.2" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></>
              : <><path d="M3 12s3.5-7 9-7 9 7 9 7-3.5 7-9 7-9-7-9-7z" /><circle cx="12" cy="12" r="3" /></>}</Icon>
            {hidden ? 'Amounts hidden' : 'Hide amounts'}
          </button>
        </footer>
      </aside>
      <main className="content" ref={mainRef}>
      {DEMO && <p className="demo-note" role="note"><b>Demo.</b> {WEB_DEMO ? <>Try anything: it stays in this tab and is gone when you reload. <a href="/#install">Install Keel</a>{!guide && <> · <button className="link" onClick={() => setGuide(true)}>Show me around</button></>}</> : 'Everything here is made up. Try anything: changes are gone when you stop the demo.'}</p>}
      <header className="page-head">
        {tab === 'Overview'
          ? <div><h1>{greeting()}</h1><p>{todayLine(lastSync)}</p></div>
          : <div className="page-title"><span className="page-icon" aria-hidden="true">{ICONS[SETUP.includes(tab) ? 'Settings' : tab]}</span><div><h1>{SETUP.includes(tab) ? <>Settings <span className="tag secure" title="Your data stays on this computer in an encrypted database"><i />Local and encrypted</span></> : tab}</h1><p>{tab === 'Holdings' ? priceLine(lastSync) : PAGES[tab]}</p></div></div>}
        {tab === 'Insights' && (
          <button className={`chat-toggle${chatOpen ? ' on' : ''}`} aria-pressed={chatOpen} title={chatOpen ? 'Hide the chat' : 'Show the chat'} onClick={() => setChatOpen(!chatOpen)}>
            <span className="spark" aria-hidden="true">✦</span> Ask Keely
          </button>
        )}
        {(tab === 'Overview' || tab === 'Holdings' || tab === 'Accounts') && (
          <div className="head-actions">
            <button disabled={syncingAll} onClick={syncAll} title="Every bank, Parqet, connected broker, exchange and wallet, and the metal prices">{syncingAll ? 'Syncing…' : 'Sync all'}</button>
          </div>
        )}
      </header>
      {SETUP.includes(tab) && <nav className="segmented settings-nav" aria-label="Settings sections">
        {SETUP.map((t) => <button key={t} className={t === tab ? 'on' : ''} aria-current={t === tab ? 'page' : undefined} onClick={() => setTab(t)}>{SETUP_LABEL[t] ?? t}</button>)}
      </nav>}
      {error && <p className="error" role="alert">{error}</p>}
      {syncingAll && <TaskProgress task="sync" label="Syncing…" />}
      {synced && <SyncReport results={synced} onClose={() => setSynced(null)} />}
      {tab === 'Overview' && start && <Overview range={range} onRange={setRange} startDay={start.day} suggested={start.suggested} onStartDay={saveStart} run={run} synced={lastSync} onNavigate={setTab} onSync={syncAll} accounts={accounts} />}
      {tab === 'Insights' && <InsightsPage run={run} onOpenSettings={() => setTab('AI')} onAsk={askKeely} />}
      {tab === 'Plan' && <Plan run={run} />}
      {tab === 'Goals' && <Goals />}
      {tab === 'Budget' && <BudgetPlanner categories={categories} accounts={accounts} onClassify={() => setTab('Transactions')} />}
      {tab === 'Transactions' && <Transactions categories={categories} accounts={accounts} run={run} onOpenSettings={() => setTab('AI')} onOpenReview={() => setTab('Review')} />}
      {tab === 'Holdings' && <Holdings run={run} />}
      {tab === 'Review' && <ReviewPage categories={categories} run={run} onOpenSettings={() => setTab('AI')} />}
      {tab === 'Accounts' && <Connections accounts={accounts} refresh={refresh} run={run} onImport={(id) => { setImportInto(id ?? null); setTab('Import'); }} />}
      {tab === 'Import' && <Import into={importInto} accounts={accounts} refresh={refresh} run={run} />}
      {tab === 'Rules' && <Rules categories={categories} run={run} />}
      {tab === 'AI' && <AiPage run={run} />}
      {tab === 'Backup' && <><BackupSettings /><YourData /></>}
      {tab === 'Settings' && <><General start={start} onStartDay={saveStart} /><HoldSettings run={run} />
        {update && <Version update={update} onFound={setUpdate} onSwitch={(on) => run(api<Update>('/api/updates', { method: 'PUT', body: { on } }).then(setUpdate))} />}</>}
      {/* Mounted on every page, shown on Insights: a conversation, and an answer on its way, survive a look at another page. */}
      <Chat run={run} onOpenSettings={() => setTab('AI')} shown={tab === 'Insights' && chatOpen} onClose={() => setChatOpen(false)} question={question} />
      </main>
      {guide && <Guide icons={ICONS} onShow={(t, chat) => { setTab(t); setMenuOpen(false); setChatOpen(chat || window.innerWidth >= 900); }} onClose={closeGuide} />}
    </div>
  );
}

type Update = ReturnType<typeof updateStatus>;
const INSTALL = 'curl -fsSL https://raw.githubusercontent.com/jonathantiedchen/keel/main/install.sh | bash';

/** Which Keel runs here, and how to get a newer one. */
function Version({ update, onFound, onSwitch }: { update: Update; onFound: (u: Update) => void; onSwitch: (on: boolean) => void }) {
  const [copied, setCopied] = useState(false);
  const [state, setState] = useState<'ready' | 'installing' | 'restarting'>('ready');
  const [error, setError] = useState('');
  const [look, setLook] = useState<{ busy?: true; text?: string; failed?: true }>({});
  const check = () => {
    setLook({ busy: true });
    api<Update>('/api/updates/check', { method: 'POST', readOnly: true }).then((u) => { onFound(u); setLook({ text: u.latest ? '' : 'This is the latest version.' }); }, (e: Error) => setLook({ text: e.message, failed: true }));
  };
  const install = async () => {
    setError(''); setState('installing');
    const page = () => fetch('/').then((r) => r.text()).then((t) => /keel-token" content="([^"]+)"/.exec(t)?.[1], () => undefined);
    const mine = document.querySelector<HTMLMetaElement>('meta[name="keel-token"]')?.content;
    for (;;) {
      try { await api('/api/updates/install', { method: 'POST', readOnly: true }); break; } catch (e) {
        if (!(e instanceof TypeError)) { setError((e as Error).message); setState('ready'); return; }
        if (await page() !== mine) break; // no answer: a slow download makes some browsers give up, so ask again while this Keel is there
      }
    }
    setState('restarting');
    for (;;) { // every start has a new token
      await new Promise((ok) => setTimeout(ok, 1000));
      const now = await page();
      if (now && now !== mine) return location.reload();
    }
  };
  const guide = <a href="https://keel-finance.app/docs/update.html" target="_blank" rel="noreferrer">How to update</a>;
  return (
    <section id="version" className="settings">
      <h2>Version</h2>
      <SetRow group title={`Keel ${pkg.version}`} text={<span aria-live="polite" className={look.failed && 'neg'}>{look.text}</span>}>
        <div className="row"><a className="small" href="https://github.com/jonathantiedchen/keel/releases" target="_blank" rel="noreferrer">What changed ↗</a>
          {!DEMO && <button disabled={look.busy || state !== 'ready'} onClick={check}>{look.busy ? 'Looking…' : 'Look for updates'}</button>}</div></SetRow>
      {update.latest && <div role="status" className="version-new">
        <p><b>Keel {update.latest} is available.</b> Your data stays when you update.</p>
        {update.by === 'app' && (state === 'ready'
          ? <><button className="primary" onClick={install}>Update now</button> <span className="muted small">Keel restarts by itself. This takes about a minute.</span></>
          : state === 'installing' ? <TaskProgress task="update" label="Updating…" /> : <p>Keel is restarting. This page reloads by itself.</p>)}
        {error && <p className="error" role="alert">{error} {guide}</p>}
        {update.by === 'script' && <><p>Run this in Terminal. {guide}</p>
          <pre>{INSTALL}</pre>
          <button onClick={() => { void navigator.clipboard.writeText(INSTALL).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }); }}>{copied ? 'Copied' : 'Copy'}</button></>}
        {update.by === 'own' && <p>{guide}</p>}
      </div>}
      {!DEMO && <SetRow title="Look for new versions once a day" text="Keel asks GitHub for the latest version number and sends nothing about you or your money.">
        <input type="checkbox" role="switch" className="switch" checked={update.on} onChange={(e) => onSwitch(e.target.checked)} /></SetRow>}
      <SetRow group title="Questions and ideas"><a className="small" href="https://keel-finance.app/contact.html" target="_blank" rel="noreferrer">Send feedback ↗</a></SetRow>
    </section>
  );
}

/* ---------- small building blocks ---------- */

/** A ⋯ button with a small menu of actions; closes on a choice, a click elsewhere or Escape. */
function More({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: Event) => { const d = ref.current; if (d?.open && (e.type === 'keydown' ? (e as KeyboardEvent).key === 'Escape' : !d.contains(e.target as Node))) d.open = false; };
    document.addEventListener('click', close); document.addEventListener('keydown', close);
    return () => { document.removeEventListener('click', close); document.removeEventListener('keydown', close); };
  }, []);
  return (
    <details ref={ref} className="more">
      <summary aria-label={label} title={label}><svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></svg></summary>
      <div className="more-menu" role="menu" onClick={() => { if (ref.current) ref.current.open = false; }}>{children}</div>
    </details>
  );
}

type Theme = 'auto' | 'light' | 'dark';
/** Light, dark or the system's choice. theme.js applies the saved choice before the first paint; this keeps it current. */
function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme>(() => { try { return (localStorage.getItem('keel.theme') as Theme | null) ?? 'auto'; } catch { return 'auto'; } });
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => { document.documentElement.dataset.theme = theme === 'auto' ? (media.matches ? 'dark' : 'light') : theme; };
    apply();
    try { if (theme === 'auto') localStorage.removeItem('keel.theme'); else localStorage.setItem('keel.theme', theme); } catch { /* not remembered: fine */ }
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);
  return (
    <div className="segmented small theme-switch" role="group" aria-label="Theme">
      {(['auto', 'light', 'dark'] as const).map((t) => <button key={t} className={theme === t ? 'on' : ''} aria-pressed={theme === t} onClick={() => setTheme(t)}>{t === 'auto' ? 'Auto' : t === 'light' ? 'Light' : 'Dark'}</button>)}
    </div>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'pos' | 'neg' }) {
  return <div className="stat"><span>{label}</span><b className={tone}>{value}</b>{sub && <small>{sub}</small>}</div>;
}

const signedMoney = (n: number, c: string) => `${n > 0 ? '+' : ''}${money(n, c)}`;
const digits = (c: string) => new Intl.NumberFormat('en', { style: 'currency', currency: c }).resolvedOptions().maximumFractionDigits ?? 2;
const compact = (minor: number, c: string) => new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(minor / 10 ** digits(c));
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString(LOCALE, { month: 'short', year: '2-digit', timeZone: 'UTC' });
const rateChip = (label: string, r: number | null, good = 0) =>
  r === null ? null : <span className={`chip ${r >= good ? 'up' : 'down'}`}>{label} {Math.round(r * 100)} %</span>;

type Run = (p: Promise<unknown>) => void;

const C = { income: 'var(--series-1)', spending: 'var(--series-2)', invested: 'var(--series-3)', kept: 'var(--series-4)', line: 'var(--text)' };


function Overview({ range, onRange, startDay, suggested, onStartDay, run, synced, onNavigate, onSync, accounts }: {
  range: Range; onRange: (r: Range) => void; startDay: number; suggested: number; onStartDay: (d: number) => void; run: Run;
  synced: SyncTimes | undefined; onNavigate: (t: Tab) => void; onSync: () => void; accounts: Account[];
}) {
  const worth = useNetWorth(run);
  const [loaded, setLoaded] = useState<MonthSummary[] | null>(null);
  const months = loaded ?? [];
  const setMonths = setLoaded;
  const [open, setOpen] = useState<string | null>(null);
  const [by, setBy] = useState<'categories' | 'merchants'>('categories');
  const [top, setTop] = useState<{ name: string; amount: number; count: number }[]>([]);
  const version = useDataVersion();
  useEffect(() => run(api<MonthSummary[]>(`/api/summary?from=${range.from}&to=${range.to}`).then(setMonths)), [range.from, range.to, startDay, version]);

  // The server answers in one currency (your main one); other currencies are converted and marked approx.
  const series = months;
  const cur = months[0]?.currency;
  const approx = months.some((m) => m.approx);
  const sum = (k: 'income' | 'spending' | 'invested' | 'kept' | 'leftOver') => series.reduce((n, m) => n + m[k], 0);
  const income = sum('income'), spending = sum('spending'), invested = sum('invested'), kept = sum('kept'), left = sum('leftOver');
  const fmt = (v: number) => money(v, cur!);
  useEffect(() => { if (cur) run(api<typeof top>(`/api/spending/top?from=${range.from}&to=${range.to}&currency=${cur}`).then(setTop)); }, [range.from, range.to, cur, startDay, version]);
  const [first, last] = monthBounds(range.from, range.to, startDay);
  const period = startDay > 1 ? `${shortDate(first)} – ${shortDate(last)}` : fmtRange(range);
  let dismissed = false;
  try { dismissed = localStorage.getItem('keel.payday-tip') === String(suggested); } catch { /* storage blocked: show the tip */ }
  const [tipHidden, setTipHidden] = useState(dismissed);
  const hideTip = () => { setTipHidden(true); try { localStorage.setItem('keel.payday-tip', String(suggested)); } catch { /* fine */ } };
  const tip = startDay === 1 && suggested > 1 && !tipHidden && (
    <div className="tip-banner">
      <span>Your salary usually lands from the <b>{suggested}.</b> of the month. Count each month from payday, so the salary is in the month it pays for?</span>
      <span className="row" style={{ margin: 0 }}><button className="primary" onClick={() => onStartDay(suggested)}>Start months on the {suggested}.</button><button onClick={hideTip}>Keep calendar months</button></span>
    </div>
  );

  const byCat = new Map<string, number>();
  for (const m of series) for (const c of m.byCategory) {
    if (c.kind === 'expense' || (c.kind === 'uncategorised' && c.amount < 0)) byCat.set(c.name, (byCat.get(c.name) ?? 0) - c.amount);
  }
  const uncategorisedShare = spending > 0 ? (byCat.get('Uncategorised spending') ?? 0) / spending : 0;
  const cats = [...byCat].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const catItems = [...cats.slice(0, 7), ...(cats.length > 7 ? [[`Other (${cats.length - 7})`, cats.slice(7).reduce((n, [, v]) => n + v, 0)] as [string, number]] : [])]
    .map(([label, value]) => ({ id: label, label, value, color: label.startsWith('Other (') || label === 'Uncategorised spending' ? 'var(--series-other)' : hue(label) }));

  // Invested can be negative (sold more than bought): then it is shown as money that came back, not as a slice.
  const flow = [
    { id: 'spending', label: 'Spent', value: spending, color: C.spending },
    { id: 'invested', label: invested < 0 ? 'Net sold' : 'Invested', value: invested, color: C.invested },
    { id: 'kept', label: 'Kept as cash', value: kept, color: C.kept },
  ];

  // The latest month with income: what share of it was kept, for the line under net worth.
  const lastRated = [...series].reverse().find((m) => m.savingsRate !== null);
  // What matters today comes first: what is left to spend and what needs you, then the total.
  const today = (
    <>
      {tip}
      <div className="today">
        <LeftToSpendCard run={run} onTransactions={() => onNavigate('Transactions')} />
        <NeedsYou synced={synced} onNavigate={onNavigate} onSync={onSync} />
        {worth && <NetWorthHero w={worth} saved={lastRated && lastRated.savingsRate !== null ? { rate: lastRated.savingsRate, month: fmtMonth(lastRated.month) } : undefined} />}
      </div>
    </>
  );
  // The period sits above the cards it changes, not at the top of the page: today's figures do not depend on it.
  const periodHead = <div className="group-head"><h2>Your months</h2><MonthRange value={range} startDay={startDay} onChange={onRange} /></div>;
  if (!loaded) return null; // first answer still on its way: no flash of the empty state
  if (!accounts.some((a) => a.transactions > 0)) return <FirstRun accounts={accounts} onNavigate={onNavigate} />;
  if (months.length === 0) return <>{today}{periodHead}<section><p className="muted">No transactions in {period}. Connect a bank in Accounts or import an export.</p></section>{worth && <MoneyList w={worth} />}</>;
  const hasFlow = series.some((m) => m.income || m.spending || m.invested);
  const whereItWent = (
    <section>
      <div className="card-head">
        <div><h2>Where it went</h2><p>{fmt(spending)} spent</p></div>
        <div className="segmented small" role="group" aria-label="Group spending by">
          <button className={by === 'categories' ? 'on' : ''} onClick={() => setBy('categories')}>Categories</button>
          <button className={by === 'merchants' ? 'on' : ''} onClick={() => setBy('merchants')}>Merchants</button>
        </div>
      </div>
      {by === 'categories'
        ? <BarList items={catItems} format={fmt} empty="No spending in this period." />
        : <BarList items={top.map((t) => ({ id: t.name, label: t.name, value: t.amount, sub: `${t.count}×`, color: C.spending }))} format={fmt} empty="No spending in this period." />}
      {by === 'categories' && uncategorisedShare > 0.5 && (
        <p className="hint">{Math.round(uncategorisedShare * 100)} % of your spending has no category yet. <button className="link" onClick={() => setBy('merchants')}>See merchants</button> or categorise in Transactions and turn them into rules.</p>
      )}
    </section>
  );
  return (
    <>
      {today}
      {periodHead}
      {hasFlow ? (
        <div className="grid two">
          <div className="stack">
            <section>
              <div className="card-head"><div><h2>Cash flow</h2><p>Income and spending per month, and what was left.</p></div></div>
              <BarLineChart
                rows={series.map((m) => ({ label: monthLabel(m.month), title: fmtMonth(m.month), values: { income: m.income, spending: m.spending, invested: m.invested, leftOver: m.leftOver } }))}
                bars={[{ key: 'income', label: 'Income', color: C.income }, { key: 'spending', label: 'Spending', color: C.spending }, { key: 'invested', label: 'Invested', color: C.invested }]}
                line={{ key: 'leftOver', label: 'Left over', color: C.line }}
                format={fmt} tick={(v) => compact(v, cur!)} />
            </section>
            <section>
              <div className="card-head"><div><h2>Savings rate</h2><p>Share of income left over each month.</p></div></div>
              <BarLineChart
                rows={series.map((m) => ({ label: monthLabel(m.month), title: fmtMonth(m.month), values: { rate: m.savingsRate === null ? null : Math.max(-100, Math.min(100, Math.round(m.savingsRate * 100))) } }))}
                bars={[]} line={{ key: 'rate', label: 'Savings rate', color: C.income }} reference={{ value: 20, label: 'Target 20 %' }}
                format={(v) => `${v} %`} tick={(v) => `${Math.round(v)} %`} />
            </section>
          </div>
          <div className="stack">
            {whereItWent}
            <section>
              <div className="card-head"><div><h2>Where your income went</h2><p>{period}</p></div><span className="figure">{fmt(income)}</span></div>
              <div className="flow" role="img" aria-label="Income split into spent, invested and kept">
                {flow.map((f) => f.value > 0 && <span key={f.id} style={{ flex: f.value, background: f.color }} title={`${f.label}: ${fmt(f.value)}`} />)}
              </div>
              <div className="flow-legend">
                {flow.map((f) => (
                  <div key={f.id}><span><i style={{ background: f.value > 0 ? f.color : 'transparent', border: f.value > 0 ? 0 : '1px dashed var(--text-3)' }} />{f.label}</span><b className={f.value < 0 ? 'neg' : undefined}>{fmt(f.value)}</b>
                    <span>{income > 0 ? `${Math.round((f.value / income) * 100)} % of income` : '–'}</span></div>
                ))}
              </div>
              {invested < 0 && <p className="muted">You sold {fmt(-invested)} more securities than you bought; that money came back as cash.</p>}
              {spending > income && <p className="muted">You spent {fmt(spending - income)} more than came in.</p>}
            </section>
          </div>
        </div>
      ) : <section><p className="muted">Nothing counted as income, spending or investing in {period} yet. Connect your bank account, or categorise transactions.</p></section>}

      <section>
        <div className="card-head"><div><h2>By month</h2><p>Open a month for its categories.</p></div></div>
        <div className="table-scroll"><table>
          <thead><tr><th>Month</th><th className="num">Income</th><th className="num">Spending</th><th className="num">Left over</th><th className="num">Invested</th><th className="num">Kept as cash</th><th className="num">Savings rate</th><th className="num">Uncategorised</th></tr></thead>
          <tbody>
            {months.map((m) => {
              const key = `${m.month}|${m.currency}`;
              return [
                <tr key={key} className="clickable" onClick={() => setOpen(open === key ? null : key)}>
                  <td className="nowrap"><button className="disclose" aria-expanded={open === key}><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 3l3 3-3 3" /></svg>{monthLabel(m.month)}</button> <span className="muted">{m.currency}</span></td><td className="num">{money(m.income, m.currency)}</td><td className="num">{money(m.spending, m.currency)}</td>
                  <td className={`num ${m.leftOver < 0 ? 'neg' : ''}`}>{money(m.leftOver, m.currency)}</td><td className={`num ${m.invested < 0 ? 'neg' : ''}`}>{money(m.invested, m.currency)}</td><td className="num">{money(m.kept, m.currency)}</td>
                  <td className="num">{pct(m.savingsRate)}</td><td className="num">{m.uncategorised || ''}</td>
                </tr>,
                open === key && (
                  <tr key={`${key}-cats`}><td colSpan={8}>
                    <table className="inner"><tbody>
                      {m.byCategory.map((c) => <tr key={`${c.categoryId}|${c.name}`}><td>{c.name}</td><td className="muted">{c.kind}</td><td className="num">{money(c.amount, m.currency)}</td></tr>)}
                    </tbody></table>
                  </td></tr>
                ),
              ];
            })}
          </tbody>
        </table></div>
      </section>

      <div className="group-head"><h2>Accounts and regular payments</h2></div>
      <div className="grid halves">
        <div className="stack">
          {worth && <MoneyList w={worth} />}
          <section>
            <div className="card-head"><div><h2>Net worth over time</h2><p>Everything you own minus what you owe, as Keel recorded it.</p></div></div>
            {worth && <WorthHistory currency={worth.currency} />}
          </section>
        </div>
        <div className="stack">
          <GoalRings run={run} onNavigate={onNavigate} />
          {cur && <RecurringCard run={run} currency={cur} />}
        </div>
      </div>
    </>
  );
}

function ReviewPage({ categories, run, onOpenSettings }: { categories: Category[]; run: Run; onOpenSettings: () => void }) {
  const [tab, setTab] = useState<'categories' | 'links' | 'checks'>('categories');
  const [pending, setPending] = useState<number | null>(null);
  const [matches, setMatches] = useState<number | null>(null);
  const version = useDataVersion();
  useEffect(() => {
    api<unknown[]>('/api/ai/suggestions').then((x) => setPending(x.length)).catch(() => {});
    api<{ candidates: unknown[] }>('/api/reconciliation').then((x) => setMatches(x.candidates.length)).catch(() => {});
  }, [version]);
  const count = (n: number | null) => n ? <span className="count">{n}</span> : null;
  return (
    <>
      <div className="segmented review-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'categories'} className={tab === 'categories' ? 'on' : ''} onClick={() => setTab('categories')}>Categories {count(pending)}</button>
        <button role="tab" aria-selected={tab === 'links'} className={tab === 'links' ? 'on' : ''} onClick={() => setTab('links')}>Internal movements {count(matches)}</button>
        <button role="tab" aria-selected={tab === 'checks'} className={tab === 'checks' ? 'on' : ''} onClick={() => setTab('checks')}>Data checks</button>
      </div>
      {tab === 'categories' && <AiCategorise categories={categories} run={run} onChange={() => {}} onOpenSettings={onOpenSettings} />}
      {tab === 'links' && <Reconciliation onCount={setMatches} />}
      {tab === 'checks' && <LedgerAudit />}
    </>
  );
}

const NO_FILTERS = { category: '', accountId: '', direction: '', min: '', max: '', from: '', to: '', source: '', currency: '' };

function Transactions({ categories, accounts, run, onOpenSettings, onOpenReview }: { categories: Category[]; accounts: Account[]; run: Run; onOpenSettings: () => void; onOpenReview: () => void }) {
  const [query, setQuery] = useState('');
  const [f, setF] = useState(NO_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const set = (k: keyof typeof NO_FILTERS) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const active = Object.values(f).filter(Boolean).length;
  const [data, setData] = useState<{ total: number; items: Transaction[] }>({ total: 0, items: [] });
  const [view, setViewState] = useState<'list' | 'table'>(() => { try { return localStorage.getItem('keel.tx-view') === 'table' ? 'table' : 'list'; } catch { return 'list'; } });
  const setView = (v: 'list' | 'table') => { setViewState(v); try { localStorage.setItem('keel.tx-view', v); } catch { /* fine */ } };
  const load = useCallback(() => {
    // shortcut: amounts typed in whole units are turned into cents, right for EUR and DKK; zero-decimal currencies would need minorDigits.
    const cents = (v: string) => String(Math.round(Number(v.replace(',', '.')) * 100));
    const q = new URLSearchParams({ limit: '200', ...(query ? { query } : {}),
      ...(f.category === 'none' ? { uncategorised: 'true' } : f.category ? { categoryId: f.category } : {}),
      ...(f.accountId && { accountId: f.accountId }), ...(f.direction && { direction: f.direction }), ...(f.source && { source: f.source }),
      ...(f.currency && { currency: f.currency }), ...(f.from && { from: f.from }), ...(f.to && { to: f.to }),
      ...(f.min && !Number.isNaN(Number(f.min.replace(',', '.'))) && { minAmount: cents(f.min) }),
      ...(f.max && !Number.isNaN(Number(f.max.replace(',', '.'))) && { maxAmount: cents(f.max) }) });
    run(api<typeof data>(`/api/transactions?${q}`).then(setData));
  }, [query, f]);
  const version = useDataVersion();
  useEffect(load, [load, version]);

  const setCategory = (t: Transaction, value: string) =>
    run(api(`/api/transactions/${t.id}`, { method: 'PATCH', body: { categoryId: value ? Number(value) : null } }).then(load));
  const makeRule = (t: Transaction) =>
    run(api('/api/rules', { body: { field: 'counterparty', pattern: t.counterparty, categoryId: t.categoryId } }).then(load));

  return (
    <>
    <AiCategorise categories={categories} run={run} onChange={load} onOpenSettings={onOpenSettings} onOpenReview={onOpenReview} />
    <section>
      <div className="row">
        <input type="search" className="search" placeholder="Search counterparty or description" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button className={active ? 'primary' : ''} aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>Filters{active ? ` · ${active}` : ''}</button>
        {active > 0 && <button className="link" onClick={() => setF(NO_FILTERS)}>Clear</button>}
        <span className="muted">{data.total} transactions</span>
        <div className="segmented small" role="group" aria-label="View" style={{ marginLeft: 'auto' }}>
          <button className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>List</button>
          <button className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>Table</button>
        </div>
      </div>
      {showFilters && (
        <div className="filter-grid">
          <label>Category<select value={f.category} onChange={set('category')}><option value="">Any</option><option value="none">Uncategorised</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Account<select value={f.accountId} onChange={set('accountId')}><option value="">Any</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.excluded ? ' (excluded)' : ''}</option>)}</select></label>
          <label>Direction<select value={f.direction} onChange={set('direction')}><option value="">Both</option><option value="out">Money out</option><option value="in">Money in</option></select></label>
          <label>Categorised<select value={f.source} onChange={set('source')}><option value="">Any way</option><option value="manual">By hand</option><option value="rule">By a rule</option><option value="auto">By AI</option><option value="transfer">Transfers</option></select></label>
          <label>From<input type="date" value={f.from} onChange={set('from')} /></label>
          <label>To<input type="date" value={f.to} onChange={set('to')} /></label>
          <label>Amount at least<input inputMode="decimal" placeholder="0" value={f.min} onChange={set('min')} /></label>
          <label>Amount at most<input inputMode="decimal" placeholder="any" value={f.max} onChange={set('max')} /></label>
          <label>Currency<select value={f.currency} onChange={set('currency')}><option value="">Any</option>{[...new Set(accounts.map((a) => a.currency))].sort().map((c) => <option key={c}>{c}</option>)}</select></label>
        </div>
      )}
      {view === 'table' ? (
        <div className="table-scroll"><table className="compact">
          <thead><tr><th>Date</th><th>Merchant</th><th className="num">Amount</th><th>Category</th><th>Description</th><th>Account</th></tr></thead>
          <tbody>
            {data.items.map((t) => (
              <tr key={t.id}>
                <td className="nowrap muted">{shortDate(t.bookedOn)}</td>
                <td className="cell-clip" title={t.counterparty || t.description}>{t.counterparty || t.description || <span className="muted">No details</span>}</td>
                <td className={`num ${t.amount > 0 ? 'pos' : ''}`}>{t.amount > 0 ? '+' : ''}{money(t.amount, t.currency)}</td>
                <td className="nowrap">
                  {t.transferPeerId ? (t.samePayment ? <span className="tag" title="The same payment is counted at your bank">Counted at bank</span> : <span className="tag">Transfer</span>) : t.purchaseKind ? <span className="tag">Linked purchase</span> : (
                    <select aria-label="Category" value={t.categoryId ?? ''} onChange={(e) => setCategory(t, e.target.value)}>
                      <option value="">Uncategorised</option>
                      {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  )}
                  {t.categorySource === 'manual' && t.counterparty.length >= 2 && <> <button className="link small" onClick={() => makeRule(t)}>rule</button></>}
                  {t.autoCategorised === 1 && <> <span className="tag ai-auto" title="Applied automatically by AI. Undo it in the Categorise with AI card.">auto</span></>}
                </td>
                <td className="cell-clip muted" title={t.description}>{t.counterparty && t.description !== t.counterparty ? t.description : ''}</td>
                <td className="muted nowrap">{t.accountName}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      ) : (
      <ul className="list">
        {data.items.map((t, i) => {
          const day = i === 0 || data.items[i - 1]!.bookedOn !== t.bookedOn;
          const title = t.counterparty || t.description || t.accountName;
          return [
            day && <li key={`d${t.bookedOn}`} className="list-day">{new Date(`${t.bookedOn}T12:00:00`).toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</li>,
            <li key={t.id} className="item">
              <Avatar name={title} />
              <div className="item-main">
                <div className="item-title" title={t.description}>{title}</div>
                <div className="item-sub">
                  <span className="acct-inline" title={t.accountName}>{t.counterparty || t.description ? t.accountName : 'No details from the bank'}</span>
                  {t.counterparty && t.description && t.description !== t.counterparty && <span className="desc-inline" title={t.description}>· {t.description}</span>}
                  {t.transferPeerId ? (t.samePayment ? <span className="tag" title="The same payment is counted at your bank">Counted at bank</span> : <span className="tag">Transfer</span>) : t.purchaseKind ? <span className="tag">Linked purchase</span> : (
                    <select aria-label={`Category for ${title}`} value={t.categoryId ?? ''} onChange={(e) => setCategory(t, e.target.value)} className={t.categoryId ? 'set' : ''} style={t.categoryName ? { '--tone': hue(t.categoryName) } as React.CSSProperties : undefined}>
                      <option value="">Uncategorised</option>
                      {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  )}
                  {t.categorySource === 'rule' && (t.autoCategorised ? <span className="tag ai-auto" title="Applied automatically by AI. Undo it in the Categorise with AI card.">auto</span> : <span className="muted">by rule</span>)}
                  {t.categorySource === 'manual' && t.counterparty.length >= 2 && <button className="link small" onClick={() => makeRule(t)} title="Always use this category for this counterparty">make rule</button>}
                </div>
              </div>
              <div className="item-end"><b className={t.amount > 0 ? 'pos' : ''}>{t.amount > 0 ? '+' : ''}{money(t.amount, t.currency)}</b></div>
            </li>,
          ];
        })}
      </ul>
      )}
    </section>
    </>
  );
}

type FieldDef = { key: string; label: string; hint: string };
const BANK_FIELDS: FieldDef[] = [
  { key: 'date', label: 'Booking date', hint: 'needed' },
  { key: 'amount', label: 'Amount', hint: 'signed: minus is money out' },
  { key: 'debit', label: 'Money out', hint: 'only if your bank splits amounts' },
  { key: 'credit', label: 'Money in', hint: 'only if your bank splits amounts' },
  { key: 'counterparty', label: 'Counterparty', hint: 'who was paid or paid you' },
  { key: 'description', label: 'Description', hint: 'reference or purpose' },
  { key: 'currency', label: 'Currency', hint: "else the account's currency" },
  { key: 'payer', label: 'Payer', hint: 'only if apart from the payee' },
  { key: 'fee', label: 'Fee', hint: 'taken off the amount' },
  { key: 'status', label: 'Status', hint: 'pending ones are left out' },
];
const TRADE_FIELDS: FieldDef[] = [
  { key: 'date', label: 'Trade date', hint: 'needed' },
  { key: 'type', label: 'Type', hint: 'buy, sell, dividend…' },
  { key: 'isin', label: 'ISIN', hint: 'or a symbol' },
  { key: 'symbol', label: 'Symbol', hint: 'ticker or coin' },
  { key: 'name', label: 'Name', hint: 'of the security' },
  { key: 'shares', label: 'Shares', hint: 'quantity' },
  { key: 'amount', label: 'Amount', hint: 'money moved' },
  { key: 'price', label: 'Price', hint: 'per share, if there is no amount' },
  { key: 'fees', label: 'Fees', hint: 'commission' },
  { key: 'taxes', label: 'Taxes', hint: 'withheld' },
  { key: 'currency', label: 'Currency', hint: "else the account's currency" },
  { key: 'status', label: 'Status', hint: 'cancelled ones are left out' },
];
type BankPreview = ReturnType<typeof previewBankCsv>;
type TradePreview = ReturnType<typeof previewTradeCsv>;
type AnyPreview = BankPreview | TradePreview;
type Mapping = { header: number; columns: Record<string, number | undefined>; feesIncluded?: boolean };
type ImportResult = { kind: 'transactions' | 'trades'; inserted: number; duplicates: number; transfers?: number; skipped?: number; errors: { line: number; message: string }[] };

function Import({ into, accounts, refresh, run }: { into: number | null; accounts: Account[]; refresh: () => void; run: Run }) {
  const [accountId, setAccountId] = useState(into ? String(into) : '');
  const [chosen, setChosen] = useState(!!into); // by you: a file then does not change it
  const [text, setText] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState<AnyPreview | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const selected = accountId || String(accounts[0]?.id ?? '');
  const account = accounts.find((a) => String(a.id) === selected);

  // The account this file most likely belongs to: where the last one like it went, else your only broker account for trades.
  const guess = (p: { pytr: true } | AnyPreview & { accountId: number | null }, current: string) => {
    if (chosen) return null;
    const known = 'pytr' in p ? null : p.accountId;
    const brokers = accounts.filter((a) => a.kind === 'broker');
    const trades = 'pytr' in p || p.kind === 'trades';
    const id = known ?? (trades && brokers.length === 1 ? brokers[0]!.id : null);
    return id && String(id) !== current ? String(id) : null;
  };
  const check = (t: string, kind?: 'bank' | 'trades', mapping?: Mapping, choosing = false, account = selected) => {
    const ask = (id: string) => api<{ pytr: true } | AnyPreview & { accountId: number | null }>(`/api/accounts/${id}/import/preview`, { body: { text: t, kind, mapping }, readOnly: true });
    return run(ask(account).then(async (first) => {
      const better = choosing ? guess(first, account) : null, id = better ?? account;
      if (better) setAccountId(better);
      const p = better && !('pytr' in first) ? await ask(better) : first; // amounts are read in the account's currency
      if ('pytr' in p) { setText(null); setPreview(null); const r = await api<ImportResult>(`/api/accounts/${id}/import`, { text: t }); setResult(r); refresh(); return; }
      setPreview(p);
    }));
  };
  const choose = async (file: File | undefined) => {
    if (!file || !selected) return;
    // Comdirect, ING and Sparkasse export in Windows-1252, not UTF-8.
    const bytes = await file.arrayBuffer();
    let t: string;
    try { t = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { t = new TextDecoder('windows-1252').decode(bytes); }
    setResult(null); setFileName(file.name); setText(t); check(t, undefined, undefined, true);
  };
  const remap = (field: string, col: string) => {
    if (!preview || text === null) return;
    const columns: Record<string, number | undefined> = { ...preview.mapping.columns };
    if (col === '') delete columns[field]; else {
      for (const k of Object.keys(columns)) if (columns[k] === Number(col)) delete columns[k]; // one column, one meaning
      columns[field] = Number(col);
      if (preview.kind === 'bank' && field === 'amount') { delete columns.debit; delete columns.credit; }
      if (preview.kind === 'bank' && (field === 'debit' || field === 'credit')) delete columns.amount;
    }
    check(text, preview.kind, { ...preview.mapping, columns });
  };
  const doImport = () => {
    if (!preview || text === null) return;
    setBusy(true);
    run(api<ImportResult>(`/api/accounts/${selected}/import/csv`, { body: { text, kind: preview.kind, mapping: preview.mapping } })
      .then((r) => { setResult(r); setPreview(null); setText(null); refresh(); }).finally(() => setBusy(false)));
  };
  const fields = preview?.kind === 'trades' ? TRADE_FIELDS : BANK_FIELDS;
  const cols = (preview?.mapping.columns ?? {}) as Record<string, number | undefined>;

  return (
    <>
      <section>
        <div className="card-head"><div><h2>Import a file</h2><p>Any bank's CSV or broker's export. You see a preview first; bookings already in Keel are skipped.</p></div></div>
        {accounts.length === 0 ? <p className="muted">Add an account under Accounts first: the file&apos;s bookings go into it.</p> : (
          <div className="row">
            <label>Into <select aria-label="Account" value={selected} onChange={(e) => { setAccountId(e.target.value); setChosen(true); if (text !== null && preview) check(text, preview.kind, preview.mapping, false, e.target.value); }}>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
            </select></label>
            <input type="file" accept=".csv,.json,.txt,text/csv,application/json" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
        )}
        {result && (
          <p role="status">
            <b>{account?.name}:</b> {result.kind === 'trades'
              ? `${plural(result.inserted, 'new trade')}, ${result.duplicates} already imported${result.skipped ? `, ${result.skipped} cash lines left to the bank side` : ''}.`
              : `${plural(result.inserted, 'new booking')}, ${result.duplicates} already imported${result.transfers ? `, ${plural(result.transfers, 'transfer')} matched` : ''}.`}
            {result.errors.length > 0 && <> Skipped lines: {result.errors.slice(0, 10).map((e) => `${e.line} (${e.message})`).join(', ')}{result.errors.length > 10 ? ', …' : ''}</>}
          </p>
        )}
      </section>

      {preview && account && text !== null && (
        <section>
          <div className="card-head">
            <div><h2>How Keel reads {fileName}</h2><p>{'remembered' in preview && preview.remembered ? 'Using the columns from your last file like this.' : 'Columns were matched by their names.'} Change any that are wrong; the preview follows.</p></div>
            <div className="segmented small" role="group" aria-label="File contains">
              <button className={preview.kind === 'bank' ? 'on' : ''} onClick={() => check(text, 'bank')}>Bank bookings</button>
              <button className={preview.kind === 'trades' ? 'on' : ''} onClick={() => check(text, 'trades')}>Broker trades</button>
            </div>
          </div>
          <div className="table-scroll"><table className="compact">
            <thead><tr><th>Keel needs</th><th>Column in your file</th><th>First value</th><th></th></tr></thead>
            <tbody>
              {fields.map((f) => {
                const col = cols[f.key];
                const issue = preview.issues.find((i) => i.field === f.key);
                return (
                  <tr key={f.key}>
                    <td><b>{f.label}</b><div className="muted small">{f.hint}</div></td>
                    <td><select aria-label={`Column for ${f.label}`} value={col ?? ''} onChange={(e) => remap(f.key, e.target.value)}>
                      <option value="">Not in this file</option>
                      {preview.headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                    </select></td>
                    <td className="cell-clip muted">{col === undefined ? '' : preview.sample[0]?.[col] ?? ''}</td>
                    <td>{issue ? <span className={`tag ${issue.level === 'error' ? 'conf-low' : issue.level === 'warning' ? 'conf-medium' : ''}`}>{issue.level === 'error' ? 'missing' : issue.level === 'warning' ? 'check' : 'note'}</span> : col !== undefined ? <span className="tag conf-high">ok</span> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
          {preview.kind === 'trades' && cols.fees !== undefined && (
            <label className="row small"><input type="checkbox" checked={preview.mapping.feesIncluded} onChange={(e) => check(text, 'trades', { ...preview.mapping, feesIncluded: e.target.checked })} /> The amount already includes the fees (untick if your broker lists the trade value and the fees apart)</label>
          )}
          {preview.kind === 'trades' && account.kind !== 'broker' && <p className="error small">{account.name} is a bank account. Trades belong in a broker account: pick it under Into, or add one under Accounts.</p>}
          {preview.issues.length > 0 && <ul className="issues">{preview.issues.map((i, n) => <li key={n} className={`issue-${i.level}`}>{i.message}</li>)}</ul>}
          {preview.rows.length > 0 && <>
            <h3>First {preview.kind === 'trades' ? 'trades' : 'bookings'} as Keel will save them</h3>
            <div className="table-scroll"><table className="compact">
              {preview.kind === 'trades' ? <>
                <thead><tr><th>Date</th><th>Type</th><th>Security</th><th className="num">Shares</th><th className="num">Amount</th><th className="num">Fees</th></tr></thead>
                <tbody>{preview.rows.map((r, n) => <tr key={n}><td className="nowrap">{r.occurredAt.replace('T', ' ').slice(0, 16)}</td><td><span className={`tag ${r.type}`}>{r.type}</span></td><td className="cell-clip">{r.name || r.isin} <span className="muted small">{r.name ? r.isin : ''}</span></td><td className="num">{r.sharesNano / 1e9 || ''}</td><td className="num">{money(r.amount, r.currency)}</td><td className="num muted">{r.fees ? money(r.fees, r.currency) : ''}</td></tr>)}</tbody>
              </> : <>
                <thead><tr><th>Date</th><th>Counterparty</th><th>Description</th><th className="num">Amount</th></tr></thead>
                <tbody>{preview.rows.map((r, n) => <tr key={n}><td className="nowrap">{r.date}</td><td className="cell-clip">{r.counterparty}</td><td className="cell-clip">{r.description}</td><td className={`num ${r.amount > 0 ? 'pos' : ''}`}>{money(r.amount, r.currency)}</td></tr>)}</tbody>
              </>}
            </table></div>
          </>}
          <div className="row">
            <button className="primary" disabled={!preview.ready || busy} onClick={doImport}>{busy ? 'Importing…' : `Import ${plural(preview.count, preview.kind === 'trades' ? 'trade' : 'booking')} into ${account.name}`}</button>
            <button onClick={() => { setPreview(null); setText(null); }}>Cancel</button>
            {preview.skipped > 0 && <span className="muted small">{plural(preview.skipped, 'line')} will be skipped.</span>}
          </div>
        </section>
      )}

      <section>
        <details>
          <summary><b>Broker trade exports</b> <span className="muted">· trades, dividends and fees with ISIN and shares</span></summary>
          <p className="muted">If your broker connects automatically (Accounts → Broker, exchange or wallet), you need no file. Otherwise upload your broker&apos;s transaction export into its broker account:</p>
          <ul>
            <li><b>Any broker, as CSV.</b> Keel recognises a trade export by its ISIN column and matches date, type, shares, amount, fees and taxes by their names, in German or English. Check the columns in the preview; buys, sales and dividends are kept, deposits and other cash lines are left to the bank side.</li>
            <li><b>Trade Republic</b> exports a CSV in its app: your profile, Account statements, Transaction export. Keel is not tested with this file yet, so check the preview closely. Or use <a href="https://github.com/pytr-org/pytr" target="_blank" rel="noreferrer">pytr</a> (unofficial; you confirm the login in the app) and upload <code>account_transactions.json</code>:
              <pre>uvx pytr@0.4.10 export_transactions --format json --lang en --outputdir ~/Downloads/pytr</pre></li>
          </ul>
        </details>
      </section>
    </>
  );
}

const SLOTS = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)', 'var(--series-5)'];

/** Said where holdings are shown and synced: syncing in Keel cannot fetch trades Parqet does not have yet. */
function ParqetBehindNote({ behind }: { behind: ParqetBehind[] }) {
  return <>{behind.map((b) => (
    <div key={`${b.broker}|${b.currency}|${b.newest}`} className="need" role="note">
      <b>Your {b.broker} holdings are probably incomplete.</b> Parqet only gets new trades when you start its sync. Its newest entry is from {fullDate(b.newest)}, but {b.payments === 1 ? `a payment of ${money(b.total + b.returned, b.currency)} has` : `${b.payments} payments (${money(b.total + b.returned, b.currency)} in total) have`} left your account since {fullDate(b.since)} with no matching trade.{b.returned > 0 && ` ${money(b.returned, b.currency)} came back since, as a refund or a sale. That leaves ${money(b.total, b.currency)}.`}{' '}
      <a href="https://app.parqet.com" target="_blank" rel="noreferrer">Open Parqet</a>, choose your {b.broker} portfolio and click <b>Refresh</b> (some brokers: only in the phone app). Then click <b>Sync all</b> in Keel. If a payment was not a purchase, give it a spending category in Transactions.
    </div>
  ))}</>;
}

function Holdings({ run }: { run: Run }) {
  const [behind, setBehind] = useState<ParqetBehind[]>([]);
  const [holdings, setHoldings] = useState<Position[] | null>(null);
  const [activity, setActivity] = useState<ActivityMonth[]>([]);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [isin, setIsin] = useState('');
  const [showClosed, setShowClosed] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const [metals, setMetals] = useState<PhysicalAsset[]>([]);
  const loadMetals = useCallback(() => run(api<{ assets: PhysicalAsset[] }>('/api/physical').then((d) => setMetals(d.assets))), []);
  const load = useCallback(() => {
    loadMetals();
    run(api<Position[]>('/api/holdings').then(setHoldings));
    run(api<ParqetStatus>('/api/parqet').then((s) => setBehind(s.behind)));
    run(api<ActivityMonth[]>(`/api/activity?from=${monthOffset(-11)}&to=${monthOffset(0)}`).then(setActivity));
  }, []);
  const version = useDataVersion();
  const hidden = useHiddenClasses();
  useEffect(load, [load, version]);
  const [tradeLimit, setTradeLimit] = useState(25);
  useEffect(() => setTradeLimit(25), [isin]);
  useEffect(() => run(api<Trade[]>(`/api/trades?limit=${tradeLimit}${isin ? `&isin=${encodeURIComponent(isin)}` : ''}`).then(setTrades)), [isin, holdings, tradeLimit]);

  if (!holdings) return null;
  // Ticked off in Settings ("What you hold") and nothing recorded: leave the section out.
  const showMetals = metals.length > 0 || !hidden.includes('metals');
  if (holdings.length === 0) return (
    <>
      {!hidden.includes('securities') && <section><p className="muted">No securities yet. Connect Parqet in the Accounts tab, or import a pytr export in the Import tab.</p></section>}
      {showMetals && <Physical run={run} onChange={loadMetals} />}
      {hidden.includes('securities') && !showMetals && <section><p className="muted">You do not hold securities or gold and silver. Change this in Settings, under What you hold.</p></section>}
    </>
  );
  const shown = holdings.filter((p) => p.sharesNano > 0 || showClosed);
  const [s] = portfolioSummary(holdings);
  const cur = s!.currency;
  const fmt = (v: number) => money(v, cur);

  // Allocation of everything held: every position and the metals. The five largest get a colour (by ISIN, not rank), the rest share one grey slice.
  const metalTotal = metals.filter((m) => m.currency === cur).reduce((n, m) => n + (m.value ?? 0), 0);
  const held = [
    ...holdings.filter((p) => p.sharesNano > 0 && p.value !== null && p.value > 0 && p.currency === cur).map((p) => ({ id: p.isin, label: p.name || p.isin, value: p.value! })),
    ...(metalTotal > 0 ? [{ id: 'metals', label: 'Physical gold and silver', value: metalTotal }] : []),
  ].sort((a, b) => b.value - a.value);
  const top = held.slice(0, 5);
  const restItems = held.slice(5);
  const rest = restItems.reduce((n, p) => n + p.value, 0);
  const palette = top.some((p) => p.id === 'metals') ? SLOTS.filter((c) => c !== 'var(--series-4)') : SLOTS; // amber sits too close to gold
  const colour = new Map([...top].filter((p) => p.id !== 'metals').sort((a, b) => a.id.localeCompare(b.id)).map((p, i) => [p.id, palette[i]!]));
  colour.set('metals', 'var(--series-gold)');
  const slices = [...top.map((p) => ({ ...p, color: colour.get(p.id)! })),
    ...(rest > 0 ? [{ id: 'other', label: `Other (${restItems.length})`, value: rest, color: 'var(--series-other)' }] : [])];
  const total = slices.reduce((n, x) => n + x.value, 0);
  const legend = [...top.map((p) => ({ ...p, color: colour.get(p.id)!, slice: p.id })), ...restItems.map((p) => ({ ...p, color: 'var(--series-other)', slice: 'other' }))];

  const gains = holdings.filter((p) => p.sharesNano > 0 && p.value !== null && p.currency === cur)
    .map((p) => ({ id: p.isin, label: p.name || p.isin, value: p.value! - p.invested, sub: p.invested ? `${(((p.value! - p.invested) / p.invested) * 100).toFixed(1)} %` : undefined }))
    .sort((a, b) => b.value - a.value);
  const mine = metals.filter((m) => m.currency === cur);
  const metalValue = mine.reduce((n, m) => n + (m.value ?? 0), 0);
  const metalCost = mine.reduce((n, m) => n + m.cost, 0);
  const metalGain = mine.filter((m) => m.value !== null).reduce((n, m) => n + m.value! - m.cost, 0); // unpriced metals count as neither gain nor loss
  const putIn = s!.netInvested + metalCost;
  const tr = s!.totalReturn === null ? null : s!.totalReturn + metalGain;
  const rate = tr !== null && putIn > 0 ? tr / putIn : null;
  const today = holdings.filter((p) => p.sharesNano > 0 && p.dayGain !== null && p.currency === cur);
  const dayGain = today.reduce((n, p) => n + p.dayGain!, 0);
  const dayStart = today.reduce((n, p) => n + p.dayStart!, 0);
  // Price per share now, from the position's market value: what each buy would be worth today.
  const priceNow = new Map(holdings.filter((p) => p.sharesNano > 0 && p.value !== null).map((p) => [`${p.isin}|${p.currency}`, p.value! / (p.sharesNano / 1e9)]));

  return (
    <>
      <ParqetBehindNote behind={behind} />
      <div className="hero">
        <div>
          <span className="hero-label">{metals.length ? 'Securities and metals' : 'Portfolio value'}</span>
          <b className="hero-value">{s!.value === null ? '–' : fmt(s!.value + metalValue)}</b>
          <div className="chips">
            {tr !== null && <span className={`chip ${tr >= 0 ? 'up' : 'down'}`}>{signedMoney(tr, cur)}{rate !== null && ` · ${spct(rate)}`} total return</span>}
            {today.length > 0 && <span className={`chip ${dayGain >= 0 ? 'up' : 'down'}`} title="Securities only: change of your whole positions since the previous close">{signedMoney(dayGain, cur)}{dayStart > 0 && ` · ${spct(dayGain / dayStart)}`} today</span>}
          </div>
        </div>
        <div className="hero-stats">
          <div><span>Securities</span><b>{s!.value === null ? '–' : fmt(s!.value)}</b><small>{s!.unrealised === null ? 'no market value yet' : `${signedMoney(s!.unrealised, cur)} unrealised`}</small></div>
          {metals.length > 0 && <div><span>Physical metals</span><b>{fmt(metalValue)}</b><small>{signedMoney(metalGain, cur)} since bought</small></div>}
          <div><span>Realised</span><b>{signedMoney(s!.realised, cur)}</b><small>{signedMoney(s!.dividends, cur)} dividends</small></div>
          <div><span>Money put in</span><b>{fmt(putIn)}</b><small>{metals.length > 0 ? 'net of sales, metals included' : 'net of sales'}</small></div>
        </div>
      </div>

      {showMetals && <Physical run={run} onChange={loadMetals} />}

      <div className="grid halves split-and-gains">
        <section className="donut-card">
          <div className="card-head"><div><h2>Allocation</h2><p>Everything you hold, by today&apos;s value.</p></div></div>
          {slices.length === 0 ? <p className="muted">No prices yet. Connect Parqet for market values.</p> : (
            <div className="donut-wrap">
              <Donut items={slices} format={fmt} centre={new Intl.NumberFormat(undefined, { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(total / 10 ** digits(cur))} caption="today's value" onHover={setHover} active={hover} />
              <div className="alloc-legend">
                {legend.map((x) => (
                  <div key={x.id} className={x.slice === 'other' ? 'rest' : ''} onMouseEnter={() => setHover(x.slice)} onMouseLeave={() => setHover(null)} style={{ opacity: hover && hover !== x.slice ? 0.45 : 1 }}>
                    <i style={{ background: x.color }} /><em title={x.label}>{x.label}</em><span>{fmt(x.value)}</span><b>{((x.value / total) * 100).toFixed(1)} %</b>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
        <section>
          <div className="card-head"><div><h2>Gain or loss per position</h2><p>Today&apos;s value minus what the shares cost.</p></div><span className={`figure ${(s!.unrealised ?? 0) < 0 ? 'neg' : 'pos'}`}>{s!.unrealised === null ? '' : signedMoney(s!.unrealised, cur)}</span></div>
          <BarList items={gains} format={(v) => signedMoney(v, cur)} diverging empty="No prices yet." />
        </section>
      </div>

      {activity.length > 0 && (
        <section>
          <div className="card-head"><div><h2>Trading</h2><p>Bought and sold per month, last 12 months.</p></div></div>
          <BarLineChart
            rows={activity.filter((m) => m.currency === cur).map((m) => ({ label: monthLabel(m.month), title: fmtMonth(m.month), values: { bought: m.bought, sold: m.sold, net: m.bought - m.sold } }))}
            bars={[{ key: 'bought', label: 'Bought', color: 'var(--series-1)' }, { key: 'sold', label: 'Sold', color: 'var(--series-2)' }]}
            line={{ key: 'net', label: 'Net into securities', color: 'var(--text)' }}
            format={fmt} tick={(v) => compact(v, cur)} height={220}
            extra={(r) => { const m = activity.find((a) => monthLabel(a.month) === r.label); return m ? <div><span>Trades</span><span>{m.buys} buys · {m.sells} sells</span></div> : null; }} />
        </section>
      )}

      <section>
        <div className="card-head">
          <div><h2>Positions <Info>Since buy: value against average cost, fees included. Today: change since the last close.</Info></h2><p>Open a position for its trades.</p></div>
          <label className="row" style={{ margin: 0 }}><input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Show closed</label>
        </div>
        <ul className="list">
          {shown.map((p) => {
            const gain = p.value === null || p.sharesNano === 0 ? null : p.value - p.invested;
            const day = p.sharesNano === 0 ? null : p.dayGain;
            const dayBase = p.dayStart || (p.value !== null && day !== null ? p.value - day : 0); // bought today: the day starts from what was paid
            return (
              <Fragment key={`${p.isin}|${p.currency}`}>
              <li className={`item clickable${isin === p.isin ? ' selected' : ''}`} onClick={() => setIsin(isin === p.isin ? '' : p.isin)}>
                <Avatar name={p.name || p.isin} />
                <div className="item-main">
                  <button className="disclose item-title" aria-expanded={isin === p.isin}><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 3l3 3-3 3" /></svg><span>{p.name || p.isin}</span></button>
                  <div className="item-sub">
                    {p.sharesNano > 0 ? <>{mask(p.shares)} shares · avg {money(Math.round((p.invested * 1e9) / p.sharesNano), p.currency)}</> : <>Closed · realised {signedMoney(p.realised, p.currency)}</>}
                    {p.dividends > 0 && <> · dividends {money(p.dividends, p.currency)}</>}
                    {p.needsCheck && <span className="tag conf-medium" title="A split, swap, spin-off, transfer or a sale larger than the known buys: the share count may be off">check</span>}
                  </div>
                </div>
                <div className="item-end" title={p.quotedAt ? `Price as of ${p.quotedAt}` : 'No price yet'}>
                  <b>{p.sharesNano === 0 ? '–' : p.value === null ? money(p.invested, p.currency) : money(p.value, p.currency)}</b>
                  {gain !== null && <small className={gain < 0 ? 'neg' : 'pos'} title="Since buy">{signedMoney(gain, p.currency)}{p.invested > 0 && ` · ${spct(gain / p.invested)}`} since buy</small>}
                  {day !== null && day !== undefined && <small className={day < 0 ? 'neg' : 'pos'}>{signedMoney(day, p.currency)}{dayBase > 0 && ` · ${spct(day / dayBase)}`} today</small>}
                </div>
              </li>
              {isin === p.isin && p.lots.length > 0 && <li className="lots"><Lots p={p} price={priceNow.get(`${p.isin}|${p.currency}`)} /></li>}
              </Fragment>
            );
          })}
        </ul>
      </section>

      <InsideFunds run={run} />

      <section>
        <div className="card-head"><div><h2>Trades{isin && <> · {holdings.find((p) => p.isin === isin)?.name ?? isin}</>}</h2><p>Newest first{trades.length === tradeLimit ? `, the last ${tradeLimit}` : ''}. A sale&apos;s result is what you got minus what those shares cost (average cost), as in Realised.</p></div>{isin && <button onClick={() => setIsin('')}>Show all</button>}</div>
        <div className="table-scroll">
        <table className="trades">
          <thead><tr><th>Date</th><th>Name</th><th className="num">Shares</th><th className="num">Amount</th><th className="num">Costs</th><th className="num">Result</th></tr></thead>
          <tbody>
            {trades.map((t) => {
              const gain = t.cost === null ? null : t.amount - t.cost;
              return (
                <tr key={t.id}>
                  <td className="nowrap">{shortDate(t.occurredAt.slice(0, 10))}<small className="muted">{t.occurredAt.slice(11, 16)}</small></td>
                  <td><span className={`tag ${t.type}`}>{t.type}</span> {t.name || t.isin}</td>
                  <td className="num">{t.shares === '0' ? '' : mask(t.shares)}</td>
                  <td className="num nowrap">{money(t.amount, t.currency)}</td>
                  <td className="num nowrap muted" title={[t.fees && `Fees ${money(t.fees, t.currency)}`, t.taxes && `Taxes ${money(t.taxes, t.currency)}`].filter(Boolean).join(' · ') || undefined}>{t.fees + t.taxes ? money(t.fees + t.taxes, t.currency) : ''}</td>
                  <td className={`num nowrap ${gain === null ? '' : gain < 0 ? 'neg' : 'pos'}`} title={t.cost === null ? undefined : `Sold for ${money(t.amount, t.currency)}; the shares cost ${money(t.cost, t.currency)}`}>
                    {gain !== null && <><b>{signedMoney(gain, t.currency)}</b>{t.cost! > 0 && <small>{spct(gain / t.cost!)}</small>}</>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
        {trades.length === tradeLimit && tradeLimit < 500 && <div className="row" style={{ justifyContent: 'center' }}><button onClick={() => setTradeLimit(tradeLimit + 25)}>Show more</button></div>}
      </section>
    </>
  );
}

/** The buys still held in a position, each against today's price. Sales took the oldest shares first. */
function Lots({ p, price }: { p: Position; price: number | undefined }) {
  return (
    <div className="table-scroll"><table className="compact">
      <thead><tr><th>Bought</th><th className="num">Shares left</th><th className="num">Cost</th><th className="num">Worth now</th><th className="num">Since buy</th></tr></thead>
      <tbody>
        {p.lots.map((l) => {
          const now = price === undefined ? null : Math.round((l.sharesNano / 1e9) * price);
          const g = now === null ? null : now - l.cost;
          return (
            <tr key={l.boughtAt + l.shares}>
              <td className="nowrap">{shortDate(l.boughtAt.slice(0, 10))}</td><td className="num">{mask(l.shares)}</td><td className="num">{money(l.cost, p.currency)}</td>
              <td className="num">{now === null ? '–' : money(now, p.currency)}</td>
              <td className={`num nowrap ${g === null ? '' : g < 0 ? 'neg' : 'pos'}`}>{g === null ? '' : `${signedMoney(g, p.currency)}${l.cost > 0 ? ` · ${spct(g / l.cost)}` : ''}`}</td>
            </tr>
          );
        })}
      </tbody>
    </table></div>
  );
}

const FIELD_LABEL = { counterparty: 'Counterparty contains', description: 'Description contains', any: 'Either contains' } as const;

const KIND_LABEL: Record<Category['kind'], string> = { expense: 'Spending', income: 'Income', investment: 'Invested', transfer: 'Between your own accounts' };

/** The categories by kind. A click on one renames it; Add makes a new one. */
function CategoryList({ categories }: { categories: Category[] }) {
  const [open, setOpen] = useState<Category | 'new' | null>(null), [error, setError] = useState('');
  const own = open === 'new' ? null : open;
  const toggle = (c: Category | 'new') => { setError(''); setOpen(c === 'new' ? (open === 'new' ? null : c) : own?.id === c.id ? null : c); };
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setError('');
    const f = new FormData(e.currentTarget);
    try {
      await (own ? api(`/api/categories/${own.id}`, { method: 'PATCH', body: { name: f.get('name') } }) : api('/api/categories', { body: { name: f.get('name'), kind: f.get('kind') } }));
      setOpen(null);
    } catch (err) { setError((err as Error).message); }
  };
  return (
    <section>
      <div className="card-head"><div style={{ flex: '1 1 0' }}><h2>Categories</h2><p>Click one to rename it.</p></div>
        <button aria-expanded={open === 'new'} onClick={() => toggle('new')}>{open === 'new' ? 'Close' : 'Add'}</button></div>
      {open && <form key={own?.id ?? 'new'} className="row add-form" onSubmit={(e) => void save(e)}>
        <label>{own ? `New name for ${own.name}` : 'Name'} <input name="name" defaultValue={own?.name} placeholder="e.g. Pets" required maxLength={100} autoFocus /></label>
        {!own && <label>Counts as <select name="kind">{Object.entries(KIND_LABEL).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></label>}
        <button className="primary">{own ? 'Save' : 'Add category'}</button>
        {own && <button type="button" onClick={() => setOpen(null)}>Cancel</button>}
        {error && <p className="error full" role="alert">{error}</p>}
        <p className="muted small full">{own ? 'Bookings, rules and budget lines stay with it, and Keel treats it as before. For something different, add a new category instead.' : 'What it counts as cannot be changed later, and a category cannot be deleted yet.'}</p>
      </form>}
      {(Object.keys(KIND_LABEL) as Category['kind'][]).map((kind) => (
        <div key={kind} className="category-kind"><h3 className="muted small">{KIND_LABEL[kind]}</h3>
          <div className="category-chips">{categories.filter((c) => c.kind === kind).map((c) => (
            <button key={c.id} aria-label={`Rename ${c.name}`} aria-expanded={own?.id === c.id} onClick={() => toggle(c)}><span className="swatch" style={{ background: hue(c.name) }} aria-hidden="true" />{c.name}</button>
          ))}</div></div>
      ))}
    </section>
  );
}

function Rules({ categories, run }: { categories: Category[]; run: Run }) {
  const [rules, setRules] = useState<Rule[]>([]);
  const [q, setQ] = useState(''), [adding, setAdding] = useState(false);
  const load = useCallback(() => run(api<Rule[]>('/api/rules').then(setRules)), []);
  const needle = q.trim().toLowerCase();
  const byCat = new Map<string, Rule[]>();
  for (const r of rules) if (!needle || r.pattern.toLowerCase().includes(needle) || r.categoryName.toLowerCase().includes(needle)) byCat.set(r.categoryName, [...(byCat.get(r.categoryName) ?? []), r]);
  const groups = [...byCat].sort(([a], [b]) => a.localeCompare(b));
  useEffect(load, [load, categories]); // a renamed category shows on its rules too
  const create = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const form = e.currentTarget;
    run(api('/api/rules', { body: { field: f.get('field'), pattern: f.get('pattern'), categoryId: Number(f.get('categoryId')) } }).then(() => { form.reset(); load(); }));
  };

  return (
    <><CategoryList categories={categories} />
    <section>
      <div className="card-head"><div style={{ flex: '1 1 0' }}><h2>Rules</h2><p>They sort new bookings by the text in them. If two match, the longer one wins. Categories you set by hand never change.</p></div>
        <button aria-expanded={adding} onClick={() => setAdding(!adding)}>{adding ? 'Close' : 'Add'}</button></div>
      {adding && <form className="row" onSubmit={create}>
        <select name="field" aria-label="Field"><option value="counterparty">Counterparty contains</option><option value="description">Description contains</option><option value="any">Either contains</option></select>
        <input name="pattern" placeholder="e.g. REWE" required minLength={2} />
        <select name="categoryId" aria-label="Category">{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <button>Add rule</button>
      </form>}
      <div className="row">
        <input type="search" placeholder={`Search ${rules.length} rules`} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search rules" />
      </div>
      {groups.length === 0 && <p className="muted">{q ? 'No rule matches.' : 'No rules yet.'}</p>}
      <div className="rule-groups">
        {groups.map(([name, list]) => (
          <details key={name} open={!!q}>
            <summary><span className="swatch" style={{ background: hue(name) }} aria-hidden="true" /><b>{name}</b><span className="muted">{plural(list.length, 'rule')}</span></summary>
            <div className="rule-chips">
              {list.map((r) => (
                <span key={r.id} className="rule-chip" title={`${FIELD_LABEL[r.field]} "${r.pattern}" → ${r.categoryName}`}>
                  {r.field !== 'counterparty' && <small>{r.field === 'description' ? 'text' : 'any'}</small>}{r.pattern}
                  <button aria-label={`Delete rule ${r.pattern}`} onClick={() => run(api(`/api/rules/${r.id}`, { method: 'DELETE' }).then(load))}>×</button>
                </span>
              ))}
            </div>
          </details>
        ))}
      </div>
    </section></>
  );
}

interface EbStatus { configured: boolean; appId: string | null; redirectUrl: string; setup: { step: 'email' | 'link'; email: string } | null }
interface Connection {
  id: number; bank: string; country: string; status: string; validUntil: string | null; lastSyncedAt: string | null; lastError: string | null;
  accounts: { id: number; name: string; currency: string; kind: string }[];
}
const COUNTRIES = ['AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IS', 'IT', 'LI', 'LT', 'LU', 'LV', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK'];
const regionName = new Intl.DisplayNames(['en'], { type: 'region' });

/** Guided setup: sign in with an emailed link, link the accounts at Enable Banking, done. Keel notices each step by itself. */
function EbSetup({ cfg, setCfg, run, onReady }: { cfg: EbStatus; setCfg: (c: EbStatus) => void; run: Run; onReady: () => void }) {
  const [busy, setBusy] = useState(false), [note, setNote] = useState('');
  const step = cfg.setup?.step;
  const act = <T,>(p: Promise<T>, then: (r: T) => void) => { setBusy(true); setNote(''); run(p.then(then).finally(() => setBusy(false))); };
  const check = () => api<EbStatus & { active: boolean }>('/api/enablebanking/setup/check', { method: 'POST', readOnly: true });
  const checked = (r: EbStatus & { active: boolean }) => { if (r.active) onReady(); else { setCfg(r); setNote('No linked accounts yet. It can take a moment after you link them.'); } };
  useEffect(() => {
    if (!step) return;
    let on = true;
    const t = setInterval(() => {
      if (document.hidden) return;
      (step === 'email' ? api<EbStatus>('/api/enablebanking/config').then((c) => { if (on && c.setup?.step !== 'email') setCfg(c); })
        : check().then((r) => { if (on && r.active) onReady(); })).catch(() => {}); // Check now shows what is wrong
    }, 5000);
    return () => { on = false; clearInterval(t); };
  }, [step]);
  const over = <button type="button" className="link" disabled={busy} onClick={() => act(api<EbStatus>('/api/enablebanking/setup', { method: 'DELETE' }), setCfg)}>Start over</button>;
  const steps: [string, ReactNode][] = [
    ['Enter your email', <>
      <p>Enable Banking reads your banks and allows personal use for your own accounts; check its current terms for costs. It emails you a sign-in link; if you have no account there, this creates one.{cfg.configured && ' Your current setup stays in use until the new one works.'}</p>
      <form className="fields" onSubmit={(e) => { e.preventDefault(); act(api<EbStatus>('/api/enablebanking/setup', { body: { email: new FormData(e.currentTarget).get('email') } }), setCfg); }}>
        <label>Email <input name="email" type="email" required placeholder="you@example.com" autoComplete="email" /></label>
        <button className="primary" disabled={busy}>{busy ? 'Sending…' : 'Email me the link'}</button>
      </form>
      <p className="muted small">By continuing you use Enable Banking under its <a href="https://enablebanking.com/terms/" target="_blank" rel="noreferrer">terms</a>.</p>
    </>],
    ['Open the link in the email', <>
      <p>We sent it to <b>{cfg.setup?.email}</b>. Click it on this computer within 30 minutes; Keel goes on by itself. Nothing there? Look in spam.</p>
      <details className="small"><summary className="muted">The link opens somewhere else?</summary>
        <form className="fields" onSubmit={(e) => { e.preventDefault(); act(api<EbStatus>('/api/enablebanking/setup/finish', { body: { url: new FormData(e.currentTarget).get('url') } }), setCfg); }}>
          <label>Link from the email <input name="url" type="url" required placeholder="https://…" readOnly={busy} /></label>
          <button disabled={busy}>{busy ? 'Creating…' : 'Continue'}</button>
        </form>
      </details>
      {over}
    </>],
    ['Link your accounts at Enable Banking', <>
      <ul>
        <li>Sign in there as {cfg.setup?.email} and find the application <b>Keel</b>.</li>
        <li>Choose <b>Activate by linking accounts</b> and link <b>every</b> account you want in Keel, PayPal too: others never arrive.</li>
        <li>Remember the country you pick for each bank.</li>
      </ul>
      <div className="row">
        <button className="primary" onClick={() => window.open('https://enablebanking.com/cp/applications', '_blank', 'noopener')}>Open Enable Banking</button>
        <button disabled={busy} onClick={() => act(check(), checked)}>{busy ? 'Checking…' : 'Check now'}</button>
        {over}
      </div>
      {note && <p role="status">{note}</p>}
    </>],
    ['Connect your bank', null],
  ];
  const at = step === 'email' ? 1 : step === 'link' ? 2 : 0;
  return (
    <ol className="setup-steps">
      {steps.map(([title, body], n) => (
        <li key={title} className={n < at ? 'done' : n === at ? 'current' : ''} aria-current={n === at ? 'step' : undefined}>
          <span className="step-mark" aria-hidden="true">{n < at ? '✓' : n + 1}</span>
          <div><b>{title}</b>{n === at && body}</div>
        </li>
      ))}
    </ol>
  );
}

function Connections({ accounts, refresh, run, onImport }: { accounts: Account[]; refresh: () => void; run: Run; onImport: (accountId?: number) => void }) {
  const [renaming, setRenaming] = useState<number | null>(null);
  const createAccount = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const form = e.currentTarget;
    run(api<{ id: number }>('/api/accounts', { body: { name: f.get('name'), currency: String(f.get('currency')).toUpperCase(), kind: f.get('kind') } }).then((r) => { form.reset(); setNote(<>Added {String(f.get('name'))}. <button className="link" onClick={() => onImport(r.id)}>Import its file</button></>); setAdding(null); refresh(); scrollTo(0, 0); }));
  };
  const updateAccount = (a: Account, body: { name?: string; kind?: string; excluded?: boolean }) =>
    run(api(`/api/accounts/${a.id}`, { method: 'PATCH', body }).then(() => { setRenaming(null); refresh(); load(); }));
  const deleteAccount = (a: Account) => {
    const sync = a.bank ? ` It is synced from ${a.bank}: connecting ${a.bank} again brings it back, so remove the connection too if you want it gone for good.` : '';
    const source = pq?.connected && pq.accounts.some((x) => x.id === a.id) ? 'Parqet' : lk?.links.find((l) => l.accounts.some((x) => x.id === a.id))?.label;
    const resync = source ? ` The next ${source} sync adds it again, so remove the ${source} connection first if you want it gone for good.` : '';
    const contents = [a.transactions && plural(a.transactions, 'transaction'), a.trades && plural(a.trades, 'trade')].filter(Boolean).join(' and ');
    if (confirm(`Delete "${a.name}"${contents && ` and its ${contents}`} from Keel? This cannot be undone.${sync}${resync}`))
      run(api(`/api/accounts/${a.id}`, { method: 'DELETE' }).then(() => { refresh(); load(); }));
  };
  const [cfg, setCfg] = useState<EbStatus | null>(null);
  const [editing, setEditing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [editingLink, setEditingLink] = useState<string | null>(null);
  const [pqEdit, setPqEdit] = useState(0); // counts requests to edit Parqet: each one opens its form afresh
  const addCard = useRef<HTMLElement>(null);
  const [adding, setAdding] = useState<'bank' | 'invest' | 'hand' | null>(null);
  const showAdd = (w: 'bank' | 'invest') => { setAdding(w); setTimeout(() => addCard.current?.scrollIntoView()); }; // once it is open
  const [conns, setConns] = useState<Connection[]>([]);
  const [pq, setPq] = useState<ParqetStatus | null>(null);
  const [lk, setLk] = useState<LinkedStatus | null>(null);
  const [auto, setAuto] = useState<{ hours: number; lastRun: string | null } | null>(null);
  const [country, setCountry] = useState('DE');
  const [banks, setBanks] = useState<{ name: string; beta: boolean }[]>([]);
  const [bank, setBank] = useState('');
  const [appId, setAppId] = useState('');
  const [note, setNote] = useState<ReactNode>('');
  const load = useCallback(() => {
    run(api<EbStatus>('/api/enablebanking/config').then((c) => { setCfg(c); setAppId(c.appId ?? ''); if (c.setup) setAdding('bank'); }));
    run(api<Connection[]>('/api/connections').then(setConns));
    run(api<ParqetStatus>('/api/parqet').then(setPq));
    run(api<LinkedStatus>('/api/linked').then(setLk));
    run(api<typeof auto>('/api/sync/auto/settings').then(setAuto));
  }, []);
  useEffect(load, [load]);
  const ready = !!cfg?.configured && !editing;
  useEffect(() => {
    if (ready) run(api<{ name: string; beta: boolean }[]>(`/api/enablebanking/banks?country=${country}`).then((b) => { setBanks(b); setBank(b[0]?.name ?? ''); }));
  }, [ready, country]);

  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const key = f.get('key') as File;
    setTesting(true);
    run(api<EbStatus>('/api/enablebanking/config', { method: 'PUT', body: { appId, privateKey: await key.text(), redirectUrl: f.get('redirectUrl') } })
      .then((c) => { setCfg(c); setEditing(false); setNote('Enable Banking accepted the application. Saved.'); }).finally(() => setTesting(false)));
  };
  // The sign-in runs in its own tab, so Keel stays open here and shows the accounts once they have arrived.
  const [signIn, setSignIn] = useState<{ bank: string; known: number[] } | null>(null);
  const [finishing, setFinishing] = useState(false);
  const noAccounts = (b: string) => `You signed in at ${b}, but no accounts came back. ${b} below says what to do.`;
  const connect = (bank: string, country: string) => {
    const tab = window.open('', '_blank'); // before the request: browsers only allow a new tab straight from the click
    if (tab) tab.opener = null; // the bank's page gets no handle on Keel
    setNote(''); setEditing(false);
    run(api<{ url: string }>('/api/connections', { body: { bank, country } }).then((r) => {
      if (!tab) { window.location.href = r.url; return; } // new tabs are blocked: sign in here
      tab.location.href = r.url;
      setSignIn({ bank, known: conns.map((c) => c.id) });
      showAdd('bank'); // where it says what to do next
    }, (e) => { tab?.close(); throw e; }));
  };
  useEffect(() => {
    if (!signIn) return;
    const t = setInterval(() => api<Connection[]>('/api/connections').then((all) => {
      const c = all.find((x) => x.bank === signIn.bank && !signIn.known.includes(x.id));
      if (!c || (!c.lastSyncedAt && !c.lastError)) return; // not back yet, or its first sync is still running
      setSignIn(null);
      setNote(c.status === 'active' ? (c.accounts.length ? `Connected ${c.bank}.` : noAccounts(c.bank)) : `${c.bank} was not connected. See the error below.`);
      setAdding(null); load(); refresh(); scrollTo(0, 0); // the note and the new accounts are at the top
    }).catch(() => {}), 3000); // Keel is restarting or busy: ask again
    return () => clearInterval(t);
  }, [signIn]);
  const finish = (url: string) => {
    if (finishing) return;
    setFinishing(true);
    run(api<{ bank: string; accounts: number; inserted: number; syncError?: string }>('/api/connections/complete', { body: { url } })
      .then((r) => { setSignIn(null); setNote(!r.accounts ? noAccounts(r.bank) : `Connected ${r.bank}: ${r.accounts} account(s), ${r.inserted} new transactions.${r.syncError ? ` The first sync failed: ${r.syncError}` : ''}`); setAdding(null); load(); refresh(); scrollTo(0, 0); })
      .finally(() => setFinishing(false)));
  };
  const finishForm = (
    <form className="fields" onSubmit={(e) => { e.preventDefault(); finish(String(new FormData(e.currentTarget).get('url'))); }}>
      <label>Address of the page that did not load <input name="url" type="url" placeholder="Paste it here" required readOnly={finishing} /></label>
      <button className="primary" disabled={finishing}>{finishing ? 'Connecting…' : 'Finish connecting'}</button>
    </form>
  );
  const [syncing,setSyncing]=useState(false);
  const sync = (c: Connection,fullHistory=false) => {
    setSyncing(true);setNote(fullHistory?'Fetching the history this bank makes available…':'Syncing…');
    run(api<{ inserted: number; updated: number; warnings: string[] }>(`/api/connections/${c.id}/sync`, { body:{fullHistory} }).then((r) => { setNote(`${c.bank}: ${r.inserted} new, ${r.updated} updated transactions.${r.warnings.length ? ` ${r.warnings.join(" ")}` : ""}`); load(); refresh(); }).catch((e) => { setNote('Sync failed. See the connection error below.');load(); throw e; }).finally(()=>setSyncing(false)));
  };

  const remove = (c: Connection) => {
    if (confirm(`End Keel's access to ${c.bank}? Its accounts and history stay in Keel.`)) run(api(`/api/connections/${c.id}`, { method: 'DELETE' }).then(() => { load(); refresh(); }));
  };

  if (!cfg || !pq || !lk) return null;
  const lkSync = (l: LinkedStatus['links'][number]) => { setSyncing(true); setNote(`Syncing ${l.label}…`); run(api<{ inserted: number; corrected: number }>(`/api/linked/${l.id}/sync`, { method: 'POST' })
    .then((r) => { setNote(`${l.label}: ${plural(r.inserted, 'new trade')}, ${r.corrected} position${r.corrected === 1 ? '' : 's'} corrected to the balance.`); refresh(); }).finally(() => { setSyncing(false); load(); })); };
  const lkEdit = (l: LinkedStatus['links'][number], p: LinkedProvider, form: FormData) => { setSyncing(true); setNote(`Testing ${l.label}…`); run(api(`/api/linked/${l.id}`, { method: 'PATCH', body: { creds: credsFrom(p, form) } })
    .then(() => { setNote(`${l.label} works. Saved and synced.`); setEditingLink(null); load(); refresh(); }, (e) => { setNote(`${l.label} was not changed: the test failed.`); throw e; }).finally(() => setSyncing(false))); };
  const lkRemove = (l: LinkedStatus['links'][number]) => { if (confirm(`Forget the ${l.label} key? Its accounts, trades and values stay in Keel.`)) run(api<LinkedStatus>(`/api/linked/${l.id}`, { method: 'DELETE' }).then(setLk)); };
  const setAutoHours = (hours: number) => run(api<typeof auto>('/api/sync/auto/settings', { method: 'PUT', body: { hours } }).then(setAuto));
  const pqSync = () => { setSyncing(true); setNote('Syncing Parqet…'); run(api<{ inserted: number; portfolios: number }>('/api/parqet/sync', { method: 'POST' })
    .then((r) => { setNote(`Parqet: ${plural(r.portfolios, 'portfolio')}, ${r.inserted} new trades.`); refresh(); }).finally(() => { setSyncing(false); load(); })); };
  const pqDisconnect = () => { if (confirm('Disconnect Parqet? Trades already imported stay in Keel.')) run(api<ParqetStatus>('/api/parqet', { method: 'DELETE' }).then(setPq)); };
  const when = (t: string | null) => t ? dateTime(t.includes('T') ? t : `${t.replace(' ', 'T')}Z`) : 'never';
  const any = conns.length > 0 || pq.connected || pq.accounts.length > 0 || lk.links.length > 0;
  const linked = new Set([...conns.flatMap((c) => c.accounts.map((a) => a.id)), ...pq.accounts.map((a) => a.id), ...lk.links.flatMap((l) => l.accounts.map((a) => a.id))]);
  const hand = accounts.filter((a) => !linked.has(a.id));
  const synced = (t: string | null) => t ? `synced ${ago(t.includes('T') ? t : `${t.replace(' ', 'T')}Z`)}` : 'never synced';
  // One block per source: a quiet header (what, when synced, Sync and a ⋯ menu) and its accounts beneath. Only problems get a tag.
  const group = (key: string, mark: string, name: string, meta: string, problem: string | null, actions: ReactNode, menu: ReactNode, error: string | null, rows: Account[], form?: ReactNode) => (
    <div key={key} className="acct-group">
      <div className="acct-head">
        <Avatar name={mark} />
        <div className="acct-main"><b>{name}</b>{problem && <span className="tag conf-medium">{problem}</span>}<span className="muted small">{meta}</span></div>
        <div className="conn-actions">{actions}{menu && <More label={`More for ${name}`}>{menu}</More>}</div>
      </div>
      {error && <p className="neg small acct-error">{error}</p>}
      {form}
      {rows.length === 0 && <p className="muted small acct-row">No accounts yet.</p>}
      {rows.map((a) => (
        <div key={a.id} className={`acct-row${a.excluded ? ' excluded' : ''}`}>
          {renaming === a.id ? (
            <form className="row acct-main" style={{ margin: 0 }} onSubmit={(e) => { e.preventDefault(); updateAccount(a, { name: String(new FormData(e.currentTarget).get('name')) }); }}>
              <input name="name" defaultValue={a.name} required maxLength={100} autoFocus aria-label="Account name" /><button className="primary">Save</button><button type="button" onClick={() => setRenaming(null)}>Cancel</button>
            </form>
          ) : <div className="acct-main">
              <span>{a.name} <span className="muted small">{a.currency}</span>{!!a.excluded && <span className="tag-excluded" title="Left out of every total, list, chart and the chat. Still synced.">Excluded</span>}</span>
              <span className="muted small">{[a.kind === 'broker' && 'Broker cash account', a.trades && plural(a.trades, 'trade'), (a.transactions || !a.trades) && plural(a.transactions, 'booking'), a.lastBooked && `latest ${shortDate(a.lastBooked)}`].filter(Boolean).join(' · ')}</span>
            </div>}
          <More label={`More for ${a.name}`}>
            <button onClick={() => setRenaming(a.id)}>Rename</button>
            <button onClick={() => onImport(a.id)}>Import a file</button>
            <button title="Money moved to a broker cash account counts as invested." onClick={() => updateAccount(a, { kind: a.kind === 'broker' ? 'bank' : 'broker' })}>{a.kind === 'broker' ? 'Change to bank account' : 'Change to broker cash account'}</button>
            <button title={a.excluded ? 'Count this account again everywhere' : 'Leave this account out of every total, list, chart and the chat. It keeps syncing.'} onClick={() => updateAccount(a, { excluded: !a.excluded })}>{a.excluded ? 'Include' : 'Exclude'}</button>
            <button className="danger" onClick={() => deleteAccount(a)}>Delete</button>
          </More>
        </div>
      ))}
    </div>
  );

  // Closed ones stay mounted, so a running setup and typed keys survive a look at another option.
  const option = (id: NonNullable<typeof adding>, icon: ReactNode, title: string, text: string, body: ReactNode) => (
    <div className="add-option">
      <button className="add-head" aria-expanded={adding === id} aria-controls={`add-${id}`} onClick={() => setAdding(adding === id ? null : id)}>
        <span className="add-icon">{icon}</span><span><b>{title}</b><small>{text}</small></span><span className="add-chevron"><Icon><path d="M6 9l6 6 6-6" /></Icon></span>
      </button>
      <div id={`add-${id}`} className="add-body" hidden={adding !== id}>{body}</div>
    </div>
  );

  return (
    <>
      <section>
        <div className="card-head">
          <div><h2>Your accounts</h2><p>Grouped by where they come from.</p></div>
          {auto && <label className="small nowrap">Sync automatically{' '}
            <select aria-label="Sync automatically" value={auto.hours} onChange={(e) => setAutoHours(Number(e.target.value))}>
              <option value={0}>Off</option><option value={6}>every 6 hours</option><option value={12}>every 12 hours</option><option value={24}>once a day</option>
            </select>
            {auto.hours > 0 && <span className="muted"> · last {when(auto.lastRun)}</span>}
          </label>}
        </div>
        {note && <p role="status">{note}</p>}
        <ParqetBehindNote behind={pq.behind} />
        {accounts.length === 0 && !any ? <p className="muted">Nothing here yet. Connect a bank or a portfolio below, or add an account by hand.</p> : (
          <div className="acct-groups">
            {conns.map((c) => group(`eb${c.id}`, c.bank, c.bank, [`Bank · ${regionName.of(c.country) ?? c.country}`, synced(c.lastSyncedAt), c.validUntil && `access until ${shortDate(c.validUntil.slice(0, 10))}`].filter(Boolean).join(' · '),
              c.status !== 'active' ? c.status : c.accounts.length ? null : 'no accounts',
              c.status === 'active' && <button disabled={syncing} onClick={() => sync(c)}>Sync</button>,
              <><button disabled={syncing} onClick={() => connect(c.bank, c.country)} title="Sign in at the bank again, for example to renew the access. Accounts and history stay.">Sign in again</button>
                <button disabled={syncing} onClick={() => { setEditing(true); showAdd('bank'); }} title="The Enable Banking application all your banks connect through">Edit setup</button>
                {c.status === 'active' && <button disabled={syncing} onClick={() => sync(c, true)} title="Fetches the full history this bank makes available, not just the last days">Fetch full history</button>}<button className="danger" disabled={syncing} onClick={() => remove(c)}>Remove connection</button></>,
              c.lastError, accounts.filter((a) => c.accounts.some((x) => x.id === a.id))))}
            {(pq.connected || pq.accounts.length > 0) && group('parqet', 'Parqet', 'Parqet', `Portfolios · ${synced(pq.lastSyncedAt)}`,
              pq.connected ? null : 'disconnected',
              pq.connected ? <button disabled={syncing} onClick={pqSync}>Sync</button> : <button onClick={() => run(api<{ url: string }>('/api/parqet/connect', { method: 'POST' }).then((r) => { window.location.href = r.url; }))}>Reconnect</button>,
              <><button disabled={syncing} onClick={() => { setPqEdit((n) => n + 1); showAdd('invest'); }}>Edit setup</button>
                {pq.connected && <button className="danger" disabled={syncing} onClick={pqDisconnect}>Disconnect</button>}</>,
              pq.lastError, accounts.filter((a) => pq.accounts.some((x) => x.id === a.id)))}
            {lk.links.map((l) => { const p = lk.providers.find((x) => x.id === l.provider); return group(`lk${l.id}`, l.label, l.label, [GROUP_LABEL[p?.group ?? 'broker'], ...l.shown.map((x) => `${x.label} ${x.value}`), synced(l.lastSyncedAt)].join(' · '),
              l.lastError ? 'failed' : null,
              <button disabled={syncing} onClick={() => lkSync(l)}>Sync</button>,
              <>{p && <button disabled={syncing} onClick={() => setEditingLink(l.id)}>Edit</button>}<button className="danger" disabled={syncing} onClick={() => lkRemove(l)}>Remove</button></>,
              l.lastError, accounts.filter((a) => l.accounts.some((x) => x.id === a.id)),
              p && editingLink === l.id && (
                <form className="acct-edit fields" onSubmit={(e) => { e.preventDefault(); lkEdit(l, p, new FormData(e.currentTarget)); }}>
                  <p className="small">{p.help}</p>
                  <KeyFields p={p} shown={l.shown} />
                  <div className="row"><button className="primary" disabled={syncing}>{syncing ? 'Testing…' : 'Test and save'}</button><button type="button" onClick={() => setEditingLink(null)}>Cancel</button></div>
                </form>
              )); })}
            {hand.length > 0 && group('hand', 'By hand', 'Added by hand', 'CSV or pytr imports', null, null, null, null, hand)}
          </div>
        )}
      </section>

      <section ref={addCard}>
        <div className="card-head"><div><h2>Add an account</h2><p>Keel only reads. It cannot move money or place orders.</p></div></div>
        {option('bank', ICONS.Accounts, 'Bank account', 'Most EU banks and PayPal. You sign in at your bank; Keel never sees your password.', !ready ? <>
          <EbSetup cfg={cfg} setCfg={setCfg} run={run} onReady={() => {
            setEditing(false); load();
            setNote(`Your bank access works. ${conns.length ? 'Sign in to each bank again: it is a new application.' : 'Pick your bank and connect it.'}`);
            if (conns.length) scrollTo(0, 0); // where the banks to sign in to again are
          }} />
          <details className="small" open={cfg.configured && !cfg.setup}><summary className="muted">{cfg.configured ? 'Change it by hand' : 'Set it up by hand instead'}</summary>
            <ol>
              <li>At <a href="https://enablebanking.com/cp/applications" target="_blank" rel="noreferrer">enablebanking.com</a>, create a <b>Production</b> application with the redirect URL <code>{cfg.redirectUrl}</code> and download its private key (<code>.pem</code> file).</li>
              <li>Link your accounts to it there: that activates it.</li>
              <li>Choose the key file below. Keel tests it, then saves.</li>
            </ol>
            <form className="fields" onSubmit={save}>
              <label>{cfg.configured ? 'New private key file (leave empty to keep the current one)' : 'Private key file'} <input type="file" name="key" accept=".pem" required={!cfg.configured}
                onChange={(e) => { const m = /^([0-9a-f-]{36})\.pem$/i.exec(e.target.files?.[0]?.name ?? ''); if (m) setAppId(m[1]!); }} /></label>
              <label>Application ID <input value={appId} onChange={(e) => setAppId(e.target.value)} required /></label>
              <label>Redirect URL <input name="redirectUrl" defaultValue={cfg.redirectUrl} required /></label>
              <button disabled={testing}>{testing ? 'Testing…' : 'Test and save'}</button>
            </form>
            {cfg.configured && <p className="muted">With another application ID, sign in to each bank again.</p>}
            <p className="muted">If Enable Banking refuses an <code>http://</code> redirect URL, register <code>{cfg.redirectUrl.replace(/^http:/, 'https:')}</code> and enter that above. After the bank sign-in your browser warns about that page: it is Keel on your own computer, so continue to it.</p>
          </details>
          {cfg.configured && <button className="link" onClick={() => { setEditing(false); setAppId(cfg.appId ?? ''); }}>Back to my banks</button>}
        </> : <>
          <form className="fields" onSubmit={(e) => { e.preventDefault(); connect(bank, country); }}>
            <label>Country <select value={country} onChange={(e) => setCountry(e.target.value)}>
              {COUNTRIES.map((c) => <option key={c} value={c}>{regionName.of(c)}</option>)}
            </select></label>
            <label>Bank <select value={bank} onChange={(e) => setBank(e.target.value)}>
              {banks.map((b) => <option key={b.name} value={b.name}>{b.name}{b.beta ? ' (beta)' : ''}</option>)}
            </select></label>
            <p className="muted small">Choose the country you linked the bank under at Enable Banking.</p>
            <button className="primary" disabled={!bank}>Connect</button>
          </form>
          {signIn ? (
            <div className="tip-banner sign-in" role="status">
              <span>Sign in to <b>{signIn.bank}</b> in the new tab. {cfg.redirectUrl.startsWith('https:')
                ? <>At the end your browser warns that the connection to <b>{new URL(cfg.redirectUrl).hostname}</b> is not private. That is Keel on your own computer: choose to visit the page anyway, usually under Details or Advanced. Keel then shows the accounts here. If you cannot continue, copy that page&apos;s address and paste it here within 30 minutes.</>
                : <>Keel shows the accounts here as soon as you are done.</>}</span>
              {cfg.redirectUrl.startsWith('https:') && finishForm}
              <button className="link" onClick={() => setSignIn(null)}>Stop waiting</button>
            </div>
          ) : <details className="small"><summary className="muted">Bank sign-in done but the page did not load?</summary>{finishForm}</details>}
          <p className="muted small">Enable Banking app {cfg.appId} · <button className="link" onClick={() => setEditing(true)}>{cfg.setup ? 'Continue the new setup' : 'Change'}</button></p>
        </>)}
        {option('invest', ICONS.Holdings, 'Broker, exchange or wallet', 'Trade Republic, Scalable, Kraken, Bitcoin and more.',
          <LinkedCard key={pqEdit} editParqet={pqEdit > 0} providers={lk.providers} pq={pq} setPq={setPq} run={run} onDone={(msg) => { setNote(msg); setAdding(null); load(); refresh(); scrollTo(0, 0); }} />)}
        {option('hand', ICONS.Import, 'Account by hand', 'For a bank without a connection: add it, then import its CSV.', <>
          <form className="fields" onSubmit={createAccount}>
            <label>Name <input name="name" placeholder="e.g. Giro" required /></label>
            <label>Currency <input name="currency" defaultValue="EUR" maxLength={3} required /></label>
            <label>Kind <select name="kind"><option value="bank">Bank account</option><option value="broker">Broker cash account</option></select></label>
            <p className="muted small">Money moved to a broker cash account counts as invested.</p>
            <button>Add</button>
          </form>
          <p className="small"><button className="link" onClick={() => onImport()}>Import a CSV into an account →</button></p>
        </>)}
      </section>
      <ManualItems run={run} />
    </>
  );
}

const GROUP_LABEL: Record<string, string> = { broker: 'Broker', crypto: 'Crypto exchange', wallet: 'Wallet' };
interface LinkedProvider { id: string; label: string; group: 'broker' | 'crypto' | 'wallet'; help: string; fields: { key: string; label: string; secret?: boolean; multiline?: boolean; optional?: boolean }[] }
interface LinkedStatus {
  providers: LinkedProvider[];
  links: { id: string; provider: string; label: string; currency: string; lastSyncedAt: string | null; lastError: string | null; shown: { label: string; value: string }[]; accounts: { id: number; name: string }[] }[];
}

/** Connect a broker, exchange or wallet with a read-only key or public addresses. The first sync checks the key. */
// Brokers whose depots reach Keel through Parqet's Autosync (Parqet's own list is the reference).
const VIA_PARQET = ['comdirect', 'Consorsbank', 'DKB', 'finanzen.net zero', 'flatex', 'ING', 'Scalable Capital', 'Sparkasse', 'Trade Republic'];

const credsFrom = (p: LinkedProvider, f: FormData) => Object.fromEntries(p.fields.map((x) => [x.key, String(f.get(x.key) ?? '')]));

/** A provider's key or address fields. When editing, `shown` fills in what is not secret; a secret left empty keeps the stored one. */
function KeyFields({ p, shown }: { p: LinkedProvider; shown?: { label: string; value: string }[] }) {
  return <>{p.fields.map((x) => {
    const now = shown?.find((s) => s.label === x.label)?.value;
    const keep = !!x.secret && !!now;
    const label = keep ? `${x.label} (${now}; leave empty to keep)` : x.label;
    const props = { name: x.key, required: !x.optional && !keep, defaultValue: keep ? '' : now, autoComplete: 'off' };
    return <label key={`${p.id}${x.key}`}>{label} {x.multiline ? <textarea {...props} rows={3} spellCheck={false} /> : <input {...props} type={x.secret ? 'password' : 'text'} />}</label>;
  })}</>;
}

/** One place to add investments: pick the broker, exchange or wallet, and it shows how that one connects. */
function LinkedCard({ editParqet, providers, pq, setPq, run, onDone }: { editParqet: boolean; providers: LinkedProvider[]; pq: ParqetStatus; setPq: (s: ParqetStatus) => void; run: Run; onDone: (note: string) => void }) {
  const [id, setId] = useState('parqet:Trade Republic');
  const [busy, setBusy] = useState(false);
  const p = providers.find((x) => x.id === id);
  const brokers = [...VIA_PARQET.map((label) => ({ id: `parqet:${label}`, label })), ...providers.filter((x) => x.group === 'broker')]
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
  const connect = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!p || busy) return;
    const form = e.currentTarget;
    const f = new FormData(form);
    setBusy(true);
    run(api<{ accounts: number; inserted: number; corrected: number }>('/api/linked', { body: { provider: p.id, currency: String(f.get('currency') || 'EUR').toUpperCase(), creds: credsFrom(p, f) } })
      .then((r) => { form.reset(); onDone(`Connected ${p.label}: ${plural(r.accounts, 'account')}, ${plural(r.inserted, 'trade')}, ${r.corrected} position${r.corrected === 1 ? '' : 's'} from the current balance.`); })
      .finally(() => setBusy(false)));
  };
  return (
    <>
      <div className="fields">
        <label>Where you invest <select value={id} onChange={(e) => setId(e.target.value)}>
          <optgroup label="Broker">{brokers.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</optgroup>
          {(['crypto', 'wallet'] as const).map((g) => <optgroup key={g} label={GROUP_LABEL[g]}>{providers.filter((x) => x.group === g).map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</optgroup>)}
        </select></label>
      </div>
      {id.startsWith('parqet:') ? <ParqetConnect startEditing={editParqet} broker={id.slice('parqet:'.length)} st={pq} setSt={setPq} run={run} /> : p && (
        <form className="fields" onSubmit={connect}>
          <p className="small">{p.help}</p>
          <KeyFields p={p} />
          {p.group !== 'broker' && <label>Value coins in <input name="currency" defaultValue="EUR" maxLength={3} /></label>}
          <button className="primary" disabled={busy}>{busy ? `Testing the connection… ${p.id === 'trading212' ? '(Trading 212 reads its history slowly the first time)' : ''}` : `Connect ${p.label}`}</button>
        </form>
      )}
    </>
  );
}

interface ParqetStatus { clientId: string | null; redirectUrl: string; connected: boolean; lastSyncedAt: string | null; lastError: string | null; accounts: { id: number; name: string; trades: number }[]; behind: ParqetBehind[] }

/** A depot that comes through Parqet: set up Parqet once, then every broker connected there arrives in Keel. */
function ParqetConnect({ startEditing, broker, st, setSt, run }: { startEditing: boolean; broker: string; st: ParqetStatus; setSt: (s: ParqetStatus) => void; run: Run }) {
  const [editing, setEditing] = useState(startEditing);
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    run(api<ParqetStatus>('/api/parqet/config', { method: 'PUT', body: { clientId: f.get('clientId'), redirectUrl: f.get('redirectUrl') } }).then((s) => { setSt(s); setEditing(false); }));
  };
  const connect = () => run(api<{ url: string }>('/api/parqet/connect', { method: 'POST' }).then((r) => { window.location.href = r.url; }));
  const inParqet = <>In the Parqet app, connect <b>{broker}</b> with <b>Autosync</b>. Run it again after you trade: Parqet does not do that by itself.</>;
  return (
    <>
      <p className="small">{broker} connects through <a href="https://parqet.com" target="_blank" rel="noreferrer">Parqet</a>, which syncs with the broker. Keel asks Parqet only for read access.</p>
      {!st.clientId || editing ? (
        <>
          <ol className="small">
            <li>{inParqet}</li>
            <li>At <a href="https://developer.parqet.com/console/integrations" target="_blank" rel="noreferrer">developer.parqet.com → Console → Integrations</a>, create an integration with the <b>read</b> scope only and this redirect URL: <code>{st.redirectUrl}</code></li>
            <li>Paste its client ID here. The integration stays private: only your Parqet account can use it.</li>
          </ol>
          <form className="fields" onSubmit={save}>
            <label>Parqet client ID <input name="clientId" defaultValue={st.clientId ?? ''} required /></label>
            <label>Redirect URL <input name="redirectUrl" defaultValue={st.redirectUrl} required /></label>
            <div className="row"><button className="primary">Save</button>
              {st.clientId && <button type="button" onClick={() => setEditing(false)}>Cancel</button>}</div>
          </form>
          {st.connected && <p className="muted small">Another client ID means signing in to Parqet again. That sign-in tests it.</p>}
        </>
      ) : st.connected ? (
        <>
          <p className="small">Parqet is connected. {inParqet} Its portfolio shows up here after the next sync.</p>
          <p className="muted small">Parqet client ID {st.clientId} · <button className="link" onClick={() => setEditing(true)}>Change</button></p>
        </>
      ) : (
        <>
          <ol className="small"><li>{inParqet}</li><li>Connect Parqet and approve read access.</li></ol>
          <div className="row"><button className="primary" onClick={connect}>Connect Parqet</button></div>
          <p className="muted small">Parqet client ID {st.clientId} · <button className="link" onClick={() => setEditing(true)}>Change</button></p>
        </>
      )}
    </>
  );
}

const grams = (mg: number) => mask((mg / 1000).toLocaleString(undefined, { maximumFractionDigits: 3 }));

// shortcut: one premium band for every bar and coin; small coins sit at the top of it, large bars below. Upgrade with real dealer quotes.
const SHOP_PREMIUM = [1.04, 1.12] as const;

function Physical({ run, onChange }: { run: Run; onChange?: () => void }) {
  const [data, setData] = useState<{ assets: PhysicalAsset[]; prices: MetalPrice[] }>({ assets: [], prices: [] });
  const [unit, setUnit] = useState<'g' | 'oz'>('g');
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [addError, setAddError] = useState('');
  const [notice, setNotice] = useState('');
  const load = useCallback(() => { run(api<typeof data>('/api/physical').then(setData)); onChange?.(); }, []);
  const version = useDataVersion();
  useEffect(load, [load, version]); // also after Sync all, which updates metal prices
  const refreshPrices = () => run(api('/api/metal-prices/refresh', { method: 'POST' }).then(load));

  const add = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (saving) return;
    setAddError(''); setNotice('');
    const form = e.currentTarget;
    const f = new FormData(form);
    const currency = String(f.get('currency')).toUpperCase();
    const paid = String(f.get('cost')).trim();
    const sep = paid.lastIndexOf(',') > paid.lastIndexOf('.') ? ',' : '.';
    let cost: number, weightMg: number;
    try {
      cost = paid ? parseAmount(paid, sep, currency) : 0;
      weightMg = parseWeightMg(String(f.get('weight')), unit);
    } catch (err) { setAddError((err as Error).message); return; }
    const body = {
      name: f.get('name'), metal: f.get('metal'), pieces: Number(f.get('pieces')),
      weightMg,
      purity: Math.round(Number(String(f.get('purity')).replace(',', '.')) * 10),
      boughtOn: f.get('boughtOn') || null, cost, currency,
    };
    const needsPrice = !data.prices.some((p) => p.metal === body.metal && p.currency === currency);
    setSaving(true);
    try {
      await api('/api/physical', { body });
    } catch (err) {
      setAddError((err as Error).message); setSaving(false); return;
    }
    form.reset(); setAdding(false); setNotice('Holding added.');
    load();
    try {
      if (needsPrice) {
        setNotice('Holding added. Updating spot prices…');
        await api('/api/metal-prices/refresh', { method: 'POST' });
        setNotice('Holding added. Spot prices updated.');
        load();
      }
    } catch (err) {
      setNotice('Holding added.');
      setAddError(`Holding saved, but prices could not be updated: ${(err as Error).message}`);
    } finally { setSaving(false); }
  };
  const remove = (a: PhysicalAsset) => { if (confirm(`Remove "${a.name}" from Keel?`)) run(api(`/api/physical/${a.id}`, { method: 'DELETE' }).then(load)); };

  return (
    <section>
      <div className="card-head">
        <div>
          <h2>Physical gold and silver <Info>Metal value: the fine metal at spot price, roughly what a dealer pays you. Shop range: what buying it costs today, with a 4 to 12 % premium.</Info></h2>
          <p>{data.assets.length === 0 ? 'Bars and coins you keep yourself, valued at the spot price.' : data.prices.length > 0
            ? `${data.prices.map((p) => `${p.metal} ${money(Math.round(p.perKg / 1000), p.currency)}/g`).join(' · ')} · xaus.com, ${ago(data.prices[0]!.fetchedAt.includes('T') ? data.prices[0]!.fetchedAt : `${data.prices[0]!.fetchedAt.replace(' ', 'T')}Z`)}`
            : 'No spot price yet.'}</p>
        </div>
        <div className="row" style={{ margin: 0 }}>
          {data.assets.length > 0 && <button className="link" onClick={refreshPrices}>Update prices</button>}
          <button disabled={saving} onClick={() => { setAdding(!adding); setAddError(''); setNotice(''); }}>{adding ? 'Close' : 'Add'}</button>
        </div>
      </div>
      {notice && <p role="status">{notice}</p>}
      {addError && <p className="error" role="alert">{addError}</p>}
      {data.assets.length > 0 && (
        <ul className="list">
          {data.assets.map((a) => {
            const gain = a.value === null || !a.cost ? null : a.value - a.cost;
            return (
              <li key={a.id} className="item metal-item">
                <Avatar name={a.metal === 'gold' ? 'Au' : 'Ag'} />
                <div className="item-main">
                  <div className="item-title">{a.pieces > 1 ? `${a.pieces} × ` : ''}{a.name}</div>
                  <div className="item-sub">{grams(a.fineMg)} g fine {a.metal}{a.boughtOn && <> · bought {shortDate(a.boughtOn)}</>}{a.cost > 0 && <> for {money(a.cost, a.currency)}</>}
                    {a.value !== null && <> · in a shop ≈ {money(Math.round(a.value * SHOP_PREMIUM[0]), a.currency)}–{money(Math.round(a.value * SHOP_PREMIUM[1]), a.currency)}</>}
                    {' · '}<button className="link" onClick={() => remove(a)}>Remove</button></div>
                </div>
                <div className="item-end" title={`${grams(a.weightMg)} g per piece at ${(a.purity / 10).toLocaleString()} ‰`}>
                  <b>{a.value === null ? '–' : money(a.value, a.currency)}</b>
                  {gain !== null && <small className={gain < 0 ? 'neg' : 'pos'}>{signedMoney(gain, a.currency)} · {spct(gain / a.cost)}</small>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {adding && <>
      <form className="row add-form" onSubmit={add} onInvalid={(e) => {
        const input = e.target as HTMLInputElement;
        setAddError(`${input.name}: ${input.validationMessage}`);
      }}>
        <input name="name" aria-label="Holding name" placeholder="Name, e.g. 100 g bar or Krugerrand" required maxLength={100} />
        <select name="metal" aria-label="Metal"><option value="gold">Gold</option><option value="silver">Silver</option></select>
        <label>Pieces <input name="pieces" type="number" min={1} defaultValue={1} required style={{ width: 70 }} /></label>
        <label>Weight per piece <input name="weight" placeholder="e.g. 1/2" required size={7} aria-label="Weight per piece" /></label>
        <select aria-label="Weight unit" value={unit} onChange={(e) => setUnit(e.target.value as 'g' | 'oz')}><option value="g">g</option><option value="oz">troy oz</option></select>
        <label>Purity ‰ <input name="purity" list="purities" defaultValue="999.9" required size={7} /></label>
        <datalist id="purities"><option value="999.9" /><option value="999" /><option value="916.7" /><option value="900" /><option value="750" /><option value="585" /></datalist>
        <label title="The purchase counts as invested in that month">Bought <input name="boughtOn" type="date" /></label>
        <label>Paid <input name="cost" inputMode="decimal" placeholder="0,00" size={10} /></label>
        <input name="currency" defaultValue="EUR" maxLength={3} size={4} aria-label="Currency" required />
        <button disabled={saving}>{saving ? 'Saving…' : 'Add'}</button>
      </form>
      <p className="muted small">Weight is for one piece, alloy included; 0.5 and 1/2 both work. Purity: 24k bars 999.9, Krugerrand 916.7. <Info>The purchase date counts it as invested in that month. Prices are fetched when you add a metal, click Update prices or sync.</Info></p>
      </>}
    </section>
  );
}

const greeting = () => { const h = new Date().getHours(); return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };
/** "Monday, 24 November · banks synced 2 days ago" */
function todayLine(t: SyncTimes | undefined): string {
  const day = new Date().toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' }); // English, like the rest of the interface
  if (!t) return day;
  if (!t.banks) return `${day} · no bank synced yet`;
  return Date.now() - Date.parse(t.banks) > 86_400_000 ? `${day} · banks last synced ${ago(t.banks)}` : `${day} · everything is up to date`;
}

/** Holdings: how fresh each price source is. */
const priceLine = (t: SyncTimes | undefined) => !t ? 'Your securities and the metal you hold yourself.'
  : `Securities prices ${t.parqet ? ago(t.parqet) : 'never synced'} · Parqet  ·  Metal prices ${t.metals ? ago(t.metals) : 'never fetched'} · xaus.com`;

const fullDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

interface AiSettings { provider: string; providers: Record<string, { label: string; keyUrl: string }>; configured: boolean; ready: Record<string, boolean>; chatgpt: string | null; keyHint: string | null; model: string | null; baseUrl: string | null; accepted: boolean; web: boolean; canSearch: boolean }
interface Suggestion { id: number; label: string; count: number; total: number; currency: string; categoryId: number; categoryName: string; field: string; confidence: 'high' | 'medium' | 'low'; reason: string }

interface RunResult { at: string; history: number; codes?: number; auto: number; review: number; none: number; error?: string }
interface Engines { [k: string]: { label: string; ready: boolean } }
interface CatSettings { engine: string; threshold: number; auto: boolean; lastRun: RunResult | null; engines: Engines }
interface CoveredTx { id: number; bookedOn: string; amount: number; currency: string; counterparty: string; description: string; counterpartyAccount: string | null; accountName: string; categoryName: string | null; categorySource: string | null }
/** The bookings a suggestion would categorise, shown under its row so it can be checked before accepting. */
function CoveredBookings({ id, run }: { id: number; run: Run }) {
  const [txs, setTxs] = useState<CoveredTx[] | null>(null);
  useEffect(() => run(api<CoveredTx[]>(`/api/ai/suggestions/${id}/transactions`).then(setTxs)), [id]);
  if (!txs) return <p className="muted small">Loading bookings…</p>;
  if (!txs.length) return <p className="muted small">No bookings match any more.</p>;
  return (
    <table className="inner covered">
      <thead><tr><th>Date</th><th className="num">Amount</th><th>Counterparty</th><th>Description</th><th>Account</th><th>Now</th></tr></thead>
      <tbody>
        {txs.map((t) => (
          <tr key={t.id}>
            <td className="nowrap">{shortDate(t.bookedOn)}</td>
            <td className={`num nowrap ${t.amount > 0 ? 'pos' : ''}`}>{money(t.amount, t.currency)}</td>
            <td>{t.counterparty || <span className="muted">–</span>}{t.counterpartyAccount && <small className="sub">{t.counterpartyAccount}</small>}</td>
            <td className="cell-wrap">{t.description || <span className="muted">–</span>}</td>
            <td className="nowrap muted">{t.accountName}</td>
            <td className="nowrap muted">{t.categoryName ? `${t.categoryName}${t.categorySource === 'rule' ? ' (rule)' : ''}` : 'Uncategorised'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

interface AutoApplied { id: number; label: string; count: number; total: number; currency: string; categoryName: string; reason: string; model: string; first: string | null; last: string | null }
const runSummary = (r: RunResult) => r.error ? `Last run failed: ${r.error}` : [
  r.history && `${plural(r.history, 'merchant')} from your earlier choices`,
  r.codes && `${plural(r.codes, 'merchant')} from your bank's card categories`,
  r.auto && `${plural(r.auto, 'merchant')} applied automatically`,
  r.review && `${plural(r.review, 'suggestion')} to review`,
  r.none && `${plural(r.none, 'merchant')} no category fits`,
].filter(Boolean).join(' · ') || 'Nothing new to categorise.';

/** Runs the categorisation pipeline and shows what needs review and what was applied on its own. */
function AiCategorise({ categories, run, onChange, onOpenSettings, onOpenReview }: { categories: Category[]; run: Run; onChange: () => void; onOpenSettings: () => void; onOpenReview?: () => void }) {
  const [cat, setCat] = useState<CatSettings | null>(null);
  const [items, setItems] = useState<Suggestion[]>([]);
  const [applied, setApplied] = useState<AutoApplied[]>([]);
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState(false);
  const [note, setNote] = useState<{ text: string; undo?: number[] } | null>(null);
  const [choice, setChoice] = useState<Record<number, number>>({});
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const load = useCallback(() => {
    run(api<CatSettings>('/api/ai/categorisation').then(setCat));
    run(api<Suggestion[]>('/api/ai/suggestions').then(setItems));
    run(api<AutoApplied[]>('/api/ai/auto').then(setApplied));
  }, []);
  useEffect(load, [load]);
  if (!cat) return null;
  const engine = cat.engines[cat.engine]!;

  const categorise = () => {
    setBusy(true); setRunning(true); setNote(null);
    run(api<RunResult>('/api/ai/categorise', { method: 'POST' }).then((r) => { setNote({ text: runSummary(r) }); load(); onChange(); }).finally(() => { setBusy(false); setRunning(false); }));
  };
  const done = () => { load(); onChange(); };
  const accept = (s: Suggestion) => { const to = choice[s.id] ?? s.categoryId; run(api<{ changed: number }>(`/api/ai/suggestions/${s.id}/accept`, { body: { categoryId: to } })
    .then((r) => { setNote({ text: `${s.label} is now ${categories.find((c) => c.id === to)?.name ?? s.categoryName}: ${plural(r.changed, 'booking')} categorised.`, undo: [s.id] }); done(); })); };
  const reject = (s: Suggestion) => run(api(`/api/ai/suggestions/${s.id}/reject`, { method: 'POST' }).then(() => { setNote({ text: `Rejected the suggestion for ${s.label}.`, undo: [s.id] }); done(); }));
  const undo = (ids: number[]) => run(api<{ undone: number }>('/api/ai/suggestions/undo', { body: { ids } }).then((r) => { setNote({ text: `Undone: ${plural(r.undone, 'suggestion')} back in review.` }); done(); }));
  const acceptMany = (confidence: 'high' | 'all') => { setBusy(true); run(api<{ accepted: number; changed: number; ids: number[] }>('/api/ai/suggestions/accept-all', { body: { confidence, overrides: choice } })
    .then((r) => { setNote({ text: `Accepted ${plural(r.accepted, 'suggestion')}: ${plural(r.changed, 'booking')} categorised.`, undo: r.ids }); done(); }).finally(() => setBusy(false))); };
  const status = running ? <TaskProgress task="categorise" label="Categorising…" /> : note && <Done onUndo={note.undo && (() => undo(note.undo!))}>{note.text}</Done>;
  const high = items.filter((i) => i.confidence === 'high').length;

  // Compact (Transactions): one line; the full list lives in Review.
  if (onOpenReview) return (
    <div className="ai-strip">
      <span><span className="spark" aria-hidden="true">✦</span>{!engine.ready && !items.length && !WEB_DEMO ? 'Let AI categorise your merchants.' : items.length ? <><b className="num">{items.length}</b> category {items.length === 1 ? 'suggestion waits' : 'suggestions wait'} for you{high ? <span className="muted"> · {high} with high confidence</span> : null}</> : 'No category suggestions waiting.'}</span>
      <span className="row" style={{ margin: 0 }}>
        {!engine.ready && !items.length ? !WEB_DEMO && <button onClick={onOpenSettings}>Set up AI</button> : <>
          {high > 0 && <button disabled={busy} onClick={() => acceptMany('high')}>Accept {high} high-confidence</button>}
          {items.length > 0 ? <button className="primary" onClick={onOpenReview}>Review all</button> : <button disabled={busy} onClick={categorise}>{running ? 'Categorising…' : 'Categorise now'}</button>}
        </>}
      </span>
      {status}
    </div>
  );

  // Suggestions can wait without an AI set up here: Claude adds them through MCP.
  if (!engine.ready && !items.length && !applied.length) return (
    <section className="ai-card">
      <div className="card-head">
        <div><h2><span className="spark" aria-hidden="true">✦</span> Categorise with AI <Info>Your own earlier choices come first, then the card categories your bank sends, then an AI model. Confident answers are applied, the rest wait for you.</Info></h2><p>{WEB_DEMO ? 'Nothing waits for you.' : cat.engine === 'jev' ? 'Jev needs OpenRouter to sort your bookings.' : cat.engine === 'openai' ? 'OpenAI Decisions needs an OpenAI key to sort your bookings.' : 'Connect an AI and it suggests a category for each shop.'}</p></div>
        {!WEB_DEMO && <button className="primary" onClick={onOpenSettings}>Set up AI</button>}
      </div>
    </section>
  );

  return (
    <section className="ai-card">
      <div className="card-head">
        <div><h2><span className="spark" aria-hidden="true">✦</span> Categorise with AI <Info>Your own earlier choices come first, then the card categories your bank sends, then the AI. Confident answers are applied, the rest wait here. Accepting adds a rule, so new bookings follow it.</Info></h2>
          <p>{items.length ? `${plural(items.length, 'suggestion')} to review.` : 'Nothing waits for you.'}</p></div>
        <div className="row" style={{ margin: 0 }}>
          {high > 0 && high < items.length && <button className="primary" disabled={busy} onClick={() => acceptMany('high')}>Accept {high} high-confidence</button>}
          {items.length > 1 && <button className={high === items.length ? 'primary' : ''} disabled={busy} onClick={() => acceptMany('all')} title="Uses the category shown in each row, including the ones you changed. Reject the wrong ones first.">Accept all {items.length}</button>}
          {engine.ready ? <button className={items.length ? '' : 'primary'} onClick={categorise} disabled={busy}>{running ? 'Categorising…' : 'Categorise now'}</button> : !WEB_DEMO && <button onClick={onOpenSettings}>Set up AI</button>}
        </div>
      </div>
      {status || cat.lastRun && <p className="muted small">Last run {dateTime(cat.lastRun.at)}: {runSummary(cat.lastRun)}</p>}
      {items.length > 0 && (
        <div className="table-scroll"><table className="suggestions">
          <thead><tr><th>Merchant</th><th>Suggested category</th><th>Confidence</th><th></th></tr></thead>
          <tbody>
            {items.map((s) => (
              <Fragment key={s.id}>
              <tr className={open[s.id] ? 'expanded' : ''}>
                <td className="name">
                  <button className="disclose" aria-expanded={!!open[s.id]} onClick={() => setOpen({ ...open, [s.id]: !open[s.id] })}>
                    <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 3l3 3-3 3" /></svg>{s.label}
                  </button>
                  <small className="sub">{s.count} {s.count === 1 ? 'booking' : 'bookings'} · {money(s.total, s.currency)} · {s.reason}</small></td>
                <td><select aria-label={`Category for ${s.label}`} value={choice[s.id] ?? s.categoryId} onChange={(e) => setChoice({ ...choice, [s.id]: Number(e.target.value) })}>
                  {categories.filter((c) => c.kind !== 'transfer').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select></td>
                <td><span className={`tag conf-${s.confidence}`}>{s.confidence}</span></td>
                <td><div className="row-actions"><button disabled={busy} onClick={() => accept(s)}>Accept</button><button className="quiet" disabled={busy} onClick={() => reject(s)}>Reject</button></div></td>
              </tr>
              {open[s.id] && <tr className="detail"><td colSpan={4}><CoveredBookings id={s.id} run={run} /></td></tr>}
              </Fragment>
            ))}
          </tbody>
        </table></div>
      )}
      {applied.length > 0 && (
        <details>
          <summary>Applied automatically ({applied.length})</summary>
          <div className="table-scroll"><table>
            <thead><tr><th>Merchant</th><th>Booked</th><th>Category</th><th>Why</th><th></th></tr></thead>
            <tbody>
              {applied.map((a) => (
                <tr key={a.id}>
                  <td className="name">{a.label}<small className="sub">{a.count} {a.count === 1 ? 'booking' : 'bookings'} · {money(a.total, a.currency)}</small></td>
                  <td className="nowrap">{a.first ? (a.first === a.last ? shortDate(a.first) : `${shortDate(a.first)} – ${shortDate(a.last!)}`) : '–'}</td>
                  <td>{a.categoryName}</td>
                  <td className="muted small">{a.reason}</td>
                  <td><button disabled={busy} onClick={() => undo([a.id])}>Undo</button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </details>
      )}
      {engine.ready && <p className="muted small">Uses {engine.label} · {cat.engine === 'chat' ? 'you confirm each suggestion' : `applies on its own from ${Math.round(cat.threshold * 100)}%`} · {cat.auto ? 'runs after each sync' : 'runs when you click'} · <button className="link" onClick={onOpenSettings}>AI settings</button></p>}
    </section>
  );
}

/**
 * What sorts bookings: the AI in use, or a decision model with a key of its own. Shows what the choice still needs, and
 * lets the person add it here without changing the AI they use for everything else.
 */
function SortingSettings({ ai, run, waiting, onConnect, onKey }: { ai: AiSettings; run: Run; waiting: ReactNode; onConnect: () => void; onKey: (key: string) => void }) {
  const [c, setC] = useState<CatSettings | null>(null);
  useEffect(() => run(api<CatSettings>('/api/ai/categorisation').then(setC)), [ai]);
  if (!c) return null;
  const save = (body: Partial<Pick<CatSettings, 'engine' | 'threshold' | 'auto'>>) => run(api<CatSettings>('/api/ai/categorisation', { method: 'PUT', body }).then(setC));
  const automatic = 'Made for sorting. Applies what it is sure about, and you can undo it. The rest waits in Review.';
  const options = [
    { id: 'chat', title: 'The AI you connected above', text: 'Suggests a category for each shop. You confirm every one in Review.', needs: 'Needs an AI' },
    { id: 'jev', title: 'Jev by TypeSafe', text: automatic, needs: 'Needs OpenRouter' },
    { id: 'openai', title: 'OpenAI Decisions', text: automatic, needs: 'Needs an OpenAI key' },
  ];
  const missing: Record<string, ReactNode> = {
    chat: <p>{ai.configured ? 'Choose a model above first.' : 'Connect an AI above first.'}</p>,
    jev: <><p>Jev runs through OpenRouter{ai.configured && ai.provider !== 'openrouter' ? `. ${ai.providers[ai.provider]!.label} stays your AI for everything else` : ''}.</p>{waiting || <button className="primary" onClick={onConnect}>Connect OpenRouter</button>}</>,
    openai: <><p>OpenAI Decisions needs an API key from OpenAI. A ChatGPT plan does not cover it. <a href={ai.providers.openai!.keyUrl} target="_blank" rel="noreferrer">Get your OpenAI key ↗</a></p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); onKey(String(new FormData(e.currentTarget).get('apiKey')).trim()); }}>
        <input name="apiKey" type="password" placeholder="OpenAI API key" required size={28} autoComplete="off" aria-label="OpenAI API key for sorting" /><button>Save key</button>
      </form></>,
  };
  return (
    <>
      <h3 className="ai-step">For sorting your bookings</h3>
      <p className="muted small">Your own rules always come first. Choose what sorts the rest.</p>
      <div className="ways" role="radiogroup" aria-label="What sorts your bookings">
        {options.map(({ id, title, text, needs }) => {
          const on = c.engine === id, ready = c.engines[id]!.ready, bad = on && !ready && (id !== 'chat' || ai.configured); // nothing connected yet is no mistake
          return (
            <div key={id} className={`way${bad ? ' bad' : on && ready ? ' on' : ''}`}>
              <label className="set-row pick"><input type="radio" name="sorting" checked={on} onChange={() => save({ engine: id })} /><span><b>{title}</b><small>{text}</small></span>
                <span className={`tag ${bad ? 'missing' : on && ready ? 'conf-high' : ''}`}>{bad ? 'Not working yet' : !ready ? needs : on ? 'In use' : 'Ready'}</span></label>
              {on && !ready && <div className="way-missing" aria-live="polite">{missing[id]}</div>}
              {on && ready && id !== 'chat' && <SetRow title="Apply without asking" text="When the model is at least this sure.">
                <select value={c.threshold} onChange={(e) => save({ threshold: Number(e.target.value) })}>
                  {[0.8, 0.85, 0.9, 0.95, 0.99].map((t) => <option key={t} value={t}>From {Math.round(t * 100)}%</option>)}
                </select>
              </SetRow>}
            </div>
          );
        })}
      </div>
      <SetRow title="Sort after each sync or import" text="Off: only when you click Categorise now in Transactions.">
        <input type="checkbox" role="switch" className="switch" checked={c.auto} onChange={(e) => save({ auto: e.target.checked })} /></SetRow>
    </>
  );
}

/** Claude Desktop or Claude Code on your own subscription, reading Keel through its MCP server instead of an API key. */
function AssistantSetup() {
  const [s, setS] = useState<{ node: string; script: string; dataDir: string | null } | null>(null);
  const [app, setApp] = useState('Claude Desktop'), [copied, setCopied] = useState(false);
  useEffect(() => { api<NonNullable<typeof s>>('/api/mcp/setup').then(setS).catch(() => {}); }, []);
  if (!s) return null;
  const env = s.dataDir ? { env: { KEEL_DATA_DIR: s.dataDir } } : {};
  const desktop = JSON.stringify({ mcpServers: { keel: { command: s.node, args: [s.script], ...env } } }, null, 2);
  const code = `claude mcp add keel${s.dataDir ? ` -e KEEL_DATA_DIR=${s.dataDir}` : ''} -- ${s.node} ${s.script}`;
  const chatgpt = `[mcp_servers.keel]\ncommand = ${JSON.stringify(s.node)}\nargs = [${JSON.stringify(s.script)}]${s.dataDir ? `\nenv = { KEEL_DATA_DIR = ${JSON.stringify(s.dataDir)} }` : ''}`;
  const apps: Record<string, { how: ReactNode; text: string }> = {
    'Claude Desktop': { how: <>In Claude, open Settings → Developer → Edit Config. Add this to <code>claude_desktop_config.json</code> (merge it with servers already there), then restart Claude Desktop.</>, text: desktop },
    'ChatGPT desktop': { how: <>Add this to the file <code>~/.codex/config.toml</code>, or create it, then restart ChatGPT. Keel then appears under Settings → MCP servers. ChatGPT on the web or the phone can&apos;t reach Keel.</>, text: chatgpt },
    'Claude Code': { how: 'Run this in Terminal.', text: code },
  };
  const { how, text } = apps[app]!;
  return (
    <Fold title="Ask in the Claude or ChatGPT app" text="Instead of Keely: the desktop app on this computer reads Keel, with the plan you already have.">
      <div className="segmented small" role="group" aria-label="App">{Object.keys(apps).map((a) => <button key={a} className={a === app ? 'on' : ''} aria-pressed={a === app} onClick={() => { setApp(a); setCopied(false); }}>{a}</button>)}</div>
      <p className="small">{how}</p>
      <pre className="small">{text}</pre>
      <button onClick={() => { void navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }); }}>{copied ? 'Copied' : 'Copy'}</button>
      <p className="muted small">Then ask, for example: “Categorise my uncategorised bookings in Keel” or “Am I within my budget this month?” The app can read your accounts, bookings, budget, goals, regular payments, holdings and trades. It changes nothing: categories it suggests wait for you in Review. What it reads, account names included, goes to Anthropic or OpenAI under your account there.</p>
    </Fold>
  );
}

interface AiCall { id: number; at: string; feature: string; provider: string; model: string; ms: number; inputTokens: number | null; outputTokens: number | null; ok: boolean; error: string; detail: string }
interface AiSums { calls: number; failed: number; inputTokens: number; outputTokens: number; avgMs: number }
const secs = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);
const count = (n: number) => new Intl.NumberFormat(undefined, { notation: n >= 100_000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(n);

/** The local AI log: what was asked of the AI provider, how long it took, how many tokens, and what failed. Stays on this computer. */
function AiActivityCard({ run }: { run: Run }) {
  const [a, setA] = useState<{ total: AiSums; byFeature: (AiSums & { feature: string })[]; recent: AiCall[] } | null>(null);
  const version = useDataVersion();
  const load = () => run(api<typeof a>('/api/ai/activity').then(setA));
  useEffect(load, [version]);
  if (!a) return null;
  const clear = () => { if (confirm('Clear the AI activity log? This only removes the log, nothing else.')) run(api('/api/ai/activity', { method: 'DELETE' }).then(load)); };
  return (
    <Fold title="AI activity" text="Every request to your AI provider in the last 30 days." state={a.total.calls ? plural(a.total.calls, 'request') : 'Nothing yet'}>
      <p className="muted small">Kept in Keel&apos;s encrypted file on this computer and never sent anywhere. Questions and answers themselves are not stored. Tokens are what your provider bills; check its dashboard for the price.</p>
      <div className="row"><button onClick={load}>Refresh</button>{a.recent.length > 0 && <button onClick={clear}>Clear log</button>}</div>
      {a.recent.length === 0 ? <p className="muted">Nothing yet. Each request by categorising, Insights, budget links or the chat shows up here.</p> : <>
        <div className="stats">
          <div className="stat"><span>Requests</span><b>{count(a.total.calls)}</b><small>{a.total.failed ? `${a.total.failed} failed` : 'none failed'}</small></div>
          <div className="stat"><span>Tokens in</span><b>{count(a.total.inputTokens)}</b><small>sent to the model</small></div>
          <div className="stat"><span>Tokens out</span><b>{count(a.total.outputTokens)}</b><small>written by the model</small></div>
          <div className="stat"><span>Average time</span><b>{secs(a.total.avgMs)}</b><small>per request</small></div>
        </div>
        <div className="table-scroll"><table className="compact">
          <thead><tr><th>Feature</th><th className="num">Requests</th><th className="num">Failed</th><th className="num">Tokens in</th><th className="num">Tokens out</th><th className="num">Average</th></tr></thead>
          <tbody>{a.byFeature.map((f) => (
            <tr key={f.feature}><td>{f.feature}</td><td className="num">{count(f.calls)}</td><td className={`num${f.failed ? ' neg' : ''}`}>{f.failed || '–'}</td>
              <td className="num">{f.inputTokens ? count(f.inputTokens) : '–'}</td><td className="num">{f.outputTokens ? count(f.outputTokens) : '–'}</td><td className="num">{secs(f.avgMs)}</td></tr>))}</tbody>
        </table></div>
        <h3>Latest</h3>
        <ul className="ai-log">
          {a.recent.map((c) => (
            <li key={c.id} className={c.ok ? '' : 'failed'}>
              <span className="ai-log-when" title={dateTime(c.at)}>{ago(c.at)}</span>
              <span className="ai-log-what"><b>{c.feature}</b>{c.model && <small>{c.model}</small>}{c.detail && <small>{c.detail}</small>}{!c.ok && <small className="neg">{c.error}</small>}</span>
              <span className="ai-log-num">{c.inputTokens !== null && `${count(c.inputTokens)} → ${count(c.outputTokens ?? 0)} tokens · `}{secs(c.ms)}</span>
            </li>))}
        </ul>
      </>}
    </Fold>
  );
}

const EXAMPLES = ['Keep answers short.', 'Explain investing terms.', 'Tell me plainly when I spend too much.'];
/** How Keely should answer. Shown without AI set up too, like About me, so it can always be read and deleted. */
function Instructions({ run }: { run: Run }) {
  const [saved, setSaved] = useState<string | null>(null), [text, setText] = useState(''), [done, setDone] = useState('');
  useEffect(() => run(api<{ text: string }>('/api/settings/instructions').then((r) => { setSaved(r.text); setText(r.text); })), []);
  if (saved === null) return null;
  const save = (value: string, message: string) => run(api<{ text: string }>('/api/settings/instructions', { method: 'PUT', body: { text: value } }).then((r) => { setSaved(r.text); setText(r.text); setDone(message); }));
  const change = (value: string) => { setText(value); setDone(''); };
  return (
    <Fold title="Instructions for Keely" text="How Keely should answer, or what it should always do." state={saved ? 'Written' : 'Empty'}><div className="about-me">
      <form onSubmit={(e) => { e.preventDefault(); save(text, 'Saved.'); }}>
        <textarea value={text} onChange={(e) => change(e.target.value)} rows={3} maxLength={2000} aria-label="Instructions for Keely" />
        <div className="row examples"><span className="muted small">Add an example:</span>
          {EXAMPLES.filter((x) => !text.includes(x)).map((x) => <button key={x} type="button" className="small" onClick={() => change([text.trim(), x].filter(Boolean).join('\n').slice(0, 2000))}>{x}</button>)}</div>
        <div className="row">
          <button className="primary" disabled={text.trim() === saved}>Save</button>
          {saved && <button type="button" onClick={() => { if (confirm('Delete these instructions?')) save('', 'Deleted.'); }}>Delete</button>}
          <span className="muted small" role="status">{done}</span>
        </div>
      </form>
      <p className="muted small">Sent to your AI provider word for word with every question. They cannot change your figures, and Keely still asks before every change.</p>
    </div></Fold>
  );
}

interface About { text: string; choices: Record<string, string>; reads: string; fields: { id: string; label: string; hint?: string; plan?: true; options: string[] }[] }
/** What Keely should know about the person. Only they write it. */
function AboutMe({ run }: { run: Run }) {
  const [saved, setSaved] = useState<About | null>(null), [text, setText] = useState(''), [choices, setChoices] = useState<Record<string, string>>({}), [done, setDone] = useState('');
  const show = (r: About) => { setSaved(r); setText(r.text); setChoices(r.choices); };
  useEffect(() => run(api<About>('/api/settings/about-me').then(show)), []);
  if (saved === null) return null;
  const save = (body: { text: string; choices: Record<string, string> }, message: string) => run(api<About>('/api/settings/about-me', { method: 'PUT', body }).then((r) => { show(r); setDone(message); }));
  const changed = text.trim() !== saved.text || saved.fields.some((f) => (choices[f.id] ?? '') !== (saved.choices[f.id] ?? ''));
  const select = (f: About['fields'][number], none: string) => <label key={f.id}>{f.label}
    <select value={choices[f.id] ?? ''} onChange={(e) => { setChoices({ ...choices, [f.id]: e.target.value }); setDone(''); }}><option value="">{none}</option>{f.options.map((o) => <option key={o}>{o}</option>)}</select>
    {f.hint && <span className="muted small">{f.hint}</span>}</label>;
  return (
    <Fold title="About me" text="What Keely should know about you. Your goals and budget it knows already." state={saved.reads ? 'Filled in' : 'Empty'}><div className="about-me">
      <form onSubmit={(e) => { e.preventDefault(); save({ text, choices }, 'Saved.'); }}>
        <div className="fields">{saved.fields.filter((f) => !f.plan).map((f) => select(f, 'Not answered'))}</div>
        <fieldset><legend>What are you planning?</legend><p className="muted small">To know which money you need soon and which can stay invested.</p>
          <div className="fields">{saved.fields.filter((f) => f.plan).map((f) => select(f, 'Not planned'))}</div></fieldset>
        <label className="anything">Anything else
          <textarea value={text} onChange={(e) => { setText(e.target.value); setDone(''); }} rows={4} maxLength={2000} placeholder="For example: I send money to my parents every month, and I would like to work four days a week." /></label>
        <div className="row">
          <button className="primary" disabled={!changed}>Save</button>
          {saved.reads && <button type="button" onClick={() => { if (confirm('Delete everything under About me?')) save({ text: '', choices: {} }, 'Deleted.'); }}>Delete</button>}
          <span className="muted small" role="status">{done}</span>
        </div>
      </form>
      {saved.reads && <details><summary>What Keely reads</summary><pre>{saved.reads}</pre></details>}
      <p className="muted small">Sent to your AI provider word for word with every question, so leave out what it should not see. Kept in Keel&apos;s encrypted database, and only you can change it.</p>
    </div></Fold>
  );
}

function General({ start, onStartDay }: { start: { day: number; suggested: number } | null; onStartDay: (d: number) => void }) {
  return (
    <section className="settings">
      <h2>Display</h2>
      <SetRow group title="Appearance" text="Auto follows your computer."><ThemeSwitch /></SetRow>
      {start && <SetRow title="Months start on" text="Count from your payday, so the salary is in the month it pays for.">
        <select value={start.day} onChange={(e) => onStartDay(Number(e.target.value))}>
          {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d === 1 ? 'the 1st' : `the ${d}.`}{d === start.suggested && d > 1 ? ' (payday)' : ''}</option>)}
        </select>
      </SetRow>}
    </section>
  );
}

function YourData() {
  return (
    <section className="settings">
      <h2>Where your data is</h2>
      <SetRow group title="On this computer only" text={<>One encrypted database at <code>~/.keel/keel.db</code>. Its key is in this computer&apos;s keychain (service “keel”). To recover without this keychain you need a backup.</>} />
      <SetRow group title="When Keel goes online" text="Only to sync, update metal prices, use AI, or look for a new version." />
    </section>
  );
}

/** Confirmed once, before AI is set up or Keely is used; the text stays in the AI settings. */
function AiNotice({ ai, run, onSaved }: { ai: Pick<AiSettings, 'accepted'>; run: Run; onSaved: (s: AiSettings) => void }) {
  return (
    <div className="ai-notice" role="note">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.6 2.6 20h18.8L12 3.6ZM12 10v4.6M12 17.2v.1" /></svg>
      <h3>AI answers are not investment advice</h3>
      <p>AI can make mistakes, even when an answer sounds certain or fits your situation. Don&apos;t rely on it when you decide about investing money: check the facts yourself, or ask a licensed adviser.</p>
      <p>What you do with your money is your own decision. As far as the law allows, Keel is not liable for losses from it.</p>
      {!ai.accepted && <button className="primary" onClick={() => run(api<AiSettings>('/api/settings/ai', { method: 'PUT', body: { accepted: true } }).then(onSaved))}>I understand</button>}
    </div>
  );
}

type SignIn = 'chatgpt' | 'openrouter' | 'sorting'; // sorting: OpenRouter, only for the decision model
const USAGE = <a href="https://chatgpt.com/settings/usage" target="_blank" rel="noreferrer">Manage usage ↗</a>;

/** The AI every feature uses, what Keely knows and may do, and how bookings are sorted. */
function AiPage({ run }: { run: Run }) {
  const [ai, setAi] = useState<AiSettings | null>(null);
  const [replacing, setReplacing] = useState(false);
  const [other, setOther] = useState<string | null>(null); // the provider open under "Other ways"
  const [signIn, setSignIn] = useState<SignIn | null>(null); // it runs in its own tab
  const [note, setNote] = useState<ReactNode>('');
  const [testing, setTesting] = useState(false);
  const [models, setModels] = useState<string[] | null>(null);
  useEffect(() => run(api<AiSettings>('/api/settings/ai').then(setAi)), []);
  // The provider lists the models this key can use; reload whenever the provider or key changes.
  useEffect(() => { setModels(null); if (ai?.configured) api<string[]>('/api/settings/ai/models').then(setModels).catch(() => setModels([])); }, [ai?.provider, ai?.keyHint, ai?.baseUrl]);
  useEffect(() => {
    if (!signIn) return;
    const t = setInterval(() => api<AiSettings>('/api/settings/ai').then((s) => {
      if (signIn === 'sorting' ? !s.ready.openrouter : !s.ready[signIn] || s.provider !== signIn) return; // not back yet
      setSignIn(null); setAi(s);
      setNote(signIn === 'sorting' ? '' : signIn === 'chatgpt' ? <>You&apos;re using your ChatGPT plan. What you do with AI in Keel counts towards it. {USAGE}</> : 'Connected OpenRouter. AI in Keel is paid from your credits there.');
    }).catch(() => {}), 2000); // Keel is restarting or busy: ask again
    return () => clearInterval(t);
  }, [signIn]);
  if (!ai) return null;
  const provider = ai.providers[ai.provider]!;
  const local = ai.provider === 'local';
  const byKey = !['chatgpt', 'openrouter'].includes(ai.provider) && ai.configured;
  const way = other ?? (byKey ? ai.provider : 'anthropic'), wayLabel = ai.providers[way]!.label;

  const start = (kind: SignIn, another = false) => {
    const tab = window.open('', '_blank'); // before the request: browsers only allow a new tab straight from the click
    if (tab) tab.opener = null;
    setNote('');
    run(api<{ url: string }>(`/api/settings/ai/${kind === 'chatgpt' ? kind : 'openrouter'}`, { body: kind === 'chatgpt' ? { other: another } : { sorting: kind === 'sorting' } }).then((r) => {
      if (!tab) { window.location.href = r.url; return; } // new tabs are blocked: sign in here
      tab.location.href = r.url;
      setSignIn(kind);
    }, (e) => { tab?.close(); throw e; }));
  };
  const signOut = () => run(api<AiSettings & { ended: boolean }>('/api/settings/ai/chatgpt', { method: 'DELETE' }).then((s) => { setAi(s); setNote(s.ended ? 'Signed out of ChatGPT.' : 'Signed out here. ChatGPT did not confirm it, so also disconnect Keel in ChatGPT under Settings.'); }));

  const saveKey = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    run(api<AiSettings>('/api/settings/ai', { method: 'PUT', body: { provider: way, apiKey: String(new FormData(form).get('apiKey')).trim() } })
      .then((s) => { setAi(s); setReplacing(false); setNote('Key saved.'); form.reset(); }));
  };
  const saveUrl = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    run(api<AiSettings>('/api/settings/ai', { method: 'PUT', body: { baseUrl: String(new FormData(e.currentTarget).get('baseUrl')) } })
      .then((s) => { setAi(s); setNote('Address saved.'); }));
  };
  const use = (p: string) => run(api<AiSettings>('/api/settings/ai', { method: 'PUT', body: { provider: p } }).then((s) => { setAi(s); setReplacing(false); setNote(''); }));
  const setModel = (model: string) => run(api<AiSettings>('/api/settings/ai', { method: 'PUT', body: { model } }).then((s) => { setAi(s); setNote('Model saved.'); }));
  const remove = (p: string) => { if (confirm(`Remove the ${ai.providers[p]!.label} key?${p === ai.provider ? ' AI features stop until you connect again.' : ''}`)) run(api<AiSettings>(`/api/settings/ai?provider=${p}`, { method: 'DELETE' }).then((s) => { setAi(s); setNote('Key removed.'); })); };
  const test = () => {
    setTesting(true); setNote('');
    run(api<{ model: string }>('/api/settings/ai/test', { method: 'POST' }).then((r) => setNote(`It works: ${r.model} answered.`)).finally(() => setTesting(false)));
  };

  const model = ai.configured && (models?.length || (models && !local) ? <SetRow group title="Model" text={ai.provider === 'chatgpt' ? 'Larger models answer better; smaller ones use less of your plan.' : 'Larger models answer better; smaller ones cost less.'}>
      <div className="row"><select aria-label="Model" value={ai.model ?? ''} onChange={(e) => setModel(e.target.value)}>
        {!ai.model && <option value="" disabled>Choose a model</option>}
        {ai.model && !models.includes(ai.model) && <option value={ai.model}>{ai.model}</option>}
        {models.map((m) => <option key={m} value={m}>{m}</option>)}
      </select>
      <button onClick={test} disabled={testing || !ai.model}>{testing ? 'Testing…' : 'Test'}</button></div>
    </SetRow>
    : <SetRow group title="Model" text={models === null ? 'Loading models…' : <>No models found. Start Ollama and pull one, e.g. <code>ollama pull qwen3:8b</code>, then reload.</>} />);
  const waiting = <div className="row"><span className="muted small" role="status">Finish signing in in the new tab…</span><button onClick={() => setSignIn(null)}>Cancel</button></div>;
  const inUse = (p: string) => p === ai.provider ? <span className="tag conf-high">In use</span> : <button onClick={() => use(p)}>Use this</button>;
  return (
    <>
      <section className="settings">
        <div className="card-head">
          <div><h2>Connect your AI</h2><p>One for Keely and Insights, one for sorting your bookings. It can be the same.</p></div>
          {local ? <span className={`tag ${models?.length ? 'conf-high' : ''}`}>{models === null ? 'Checking…' : models.length ? 'Connected' : 'Not running'}</span>
          : <span className={`tag ${ai.configured ? 'conf-high' : ''}`}>{ai.configured ? 'Connected' : 'Not set up'}</span>}
        </div>
        <AiNotice ai={ai} run={run} onSaved={setAi} />
        {(ai.accepted || ai.configured) && <>
        {note && <p role="status">{note}</p>}
        <h3 className="ai-step">For Keely and Insights</h3>
        <p className="muted small">Choose one of three ways.</p>
        <div className="ways">
        <div className={`way${ai.provider === 'chatgpt' && ai.configured ? ' on' : ''}`}>
        <SetRow group title="ChatGPT" text={ai.ready.chatgpt ? <>{ai.chatgpt && <>{ai.chatgpt} · </>}{ai.provider === 'chatgpt' ? 'Using ChatGPT plan.' : 'Signed in.'} {USAGE}</> : <>Use the ChatGPT plan you already have. No key needed.{ai.chatgpt && <> <button className="link" onClick={() => start('chatgpt', true)}>Use another account</button></>}</>}>
          {signIn === 'chatgpt' ? waiting : ai.ready.chatgpt ? <div className="row">{inUse('chatgpt')}<button onClick={signOut}>Sign out</button></div>
            : <button className="chatgpt" onClick={() => start('chatgpt')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z" /></svg>Continue with ChatGPT</button>}
        </SetRow>
        {ai.provider === 'chatgpt' && model}
        </div>
        <div className={`way${ai.provider === 'openrouter' && ai.configured ? ' on' : ''}`}>
        <SetRow group title="OpenRouter" text={ai.ready.openrouter ? <>Paid from your OpenRouter credits. <a href="https://openrouter.ai/settings/keys" target="_blank" rel="noreferrer">Change the limit ↗</a></> : 'One account for Claude, Gemini, Grok, DeepSeek and more. You pay for what you use, and can set a limit when you connect.'}>
          {signIn === 'openrouter' ? waiting : ai.ready.openrouter ? <div className="row">{inUse('openrouter')}<button onClick={() => remove('openrouter')}>Remove</button></div>
            : <button onClick={() => start('openrouter')}>Connect OpenRouter</button>}
        </SetRow>
        {ai.provider === 'openrouter' && model}
        </div>
        <div className={`way${byKey ? ' on' : ''}`}>
        <Fold title="Other ways" text={byKey ? `${provider.label}${ai.keyHint ? `, key ${ai.keyHint}` : ''}` : 'Your own key from Anthropic, OpenAI, Google Gemini, Grok or DeepSeek, or a model on this computer.'} state={byKey ? <span className="tag conf-high">In use</span> : undefined}>
          <div className="row">
            <select value={way} aria-label="Provider" onChange={(e) => { setOther(e.target.value); setReplacing(false); }}>
              {Object.entries(ai.providers).filter(([id]) => id !== 'chatgpt' && id !== 'openrouter').map(([id, p]) => <option key={id} value={id}>{p.label}</option>)}
            </select>
            {way === 'local' ? !local && <button onClick={() => use('local')}>Use this</button>
            : ai.ready[way] && !replacing ? <>{way !== ai.provider && inUse(way)}<button onClick={() => setReplacing(true)}>Replace key</button><button onClick={() => remove(way)}>Remove</button></>
            : null}
          </div>
          {way === 'local' ? <>
            {local && <form className="row" onSubmit={saveUrl}>
              <input name="baseUrl" defaultValue={ai.baseUrl ?? ''} key={ai.baseUrl} required size={28} aria-label="Local model address" />
              <button>Save</button>
            </form>}
            <p className="muted small">Your data never leaves this computer. Ollama answers at <code>http://127.0.0.1:11434/v1</code>, LM Studio at <code>http://127.0.0.1:1234/v1</code>. <a href={ai.providers.local!.keyUrl} target="_blank" rel="noreferrer">Get Ollama ↗</a></p>
          </> : <>
            {(!ai.ready[way] || replacing) && <form className="row" key={way} onSubmit={saveKey}>
              <input name="apiKey" type="password" placeholder={`${wayLabel} API key`} required size={28} autoComplete="off" aria-label={`${wayLabel} API key`} />
              <button>Save key</button>
              {replacing && <button type="button" onClick={() => setReplacing(false)}>Cancel</button>}
            </form>}
            <p className="muted small">Stored in Keel&apos;s encrypted database. <a href={ai.providers[way]!.keyUrl} target="_blank" rel="noreferrer">Get your {wayLabel} key ↗</a></p>
            {way === 'deepseek' && <p className="muted small">DeepSeek stores personal data in China, according to its <a href="https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html" target="_blank" rel="noreferrer">privacy policy ↗</a>.</p>}
          </>}
        </Fold>
        {byKey && model}
        </div>
        </div>
        <SortingSettings ai={ai} run={run} waiting={signIn === 'sorting' && waiting} onConnect={() => start('sorting')}
          onKey={(apiKey) => run(api<AiSettings>('/api/settings/ai', { method: 'PUT', body: { provider: 'openai', apiKey, sorting: true } }).then((s) => { setAi(s); setNote(''); }))} />
        <details className="info-note">
          <summary><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5.2M12 7.7v.1" /></svg>{local ? 'What the model on this computer gets to see' : `What ${ai.configured ? provider.label : 'your AI provider'} gets to see`}</summary>
          <ul className="small">
            <li><b>Every feature:</b> merchant names, sample booking texts and totals.</li>
            <li><b>Sorting with Jev or OpenAI Decisions:</b> OpenRouter or OpenAI gets these for sorting, whichever AI you use for the rest.</li>
            <li><b>Insights and Keely:</b> also your income, spending, budget, goals, wealth and holdings.</li>
            <li><b>Keely:</b> also single bookings and trades with their dates, and what you wrote under “About me” and “Instructions for Keely”.</li>
            <li><b>Never:</b> your account names or account numbers, unless you write them there.</li>
            <li><b>In the background:</b> nothing, unless you switch on categorising after each sync.</li>
          </ul>
        </details>
        </>}
      </section>

      <section className="settings">
        <h2>Keely</h2>
        <SetRow title="Search the web" text={ai.canSearch ? `For public facts, such as a fund’s cost. Only Keely’s question is sent. It is told to leave you out of it, and Keel stops questions with amounts or long numbers. ${ai.provider === 'chatgpt' ? 'Each search counts towards your plan.' : 'Your provider charges a little for each search.'}` : `Works with ChatGPT, OpenRouter, Anthropic, OpenAI and Grok, not with ${local ? 'a local model' : provider.label}.`}>
          <input type="checkbox" role="switch" className="switch" checked={ai.canSearch && ai.web} disabled={!ai.canSearch} onChange={(e) => run(api<AiSettings>('/api/settings/ai', { method: 'PUT', body: { web: e.target.checked } }).then(setAi))} />
        </SetRow>
        <AboutMe run={run} />
        <Instructions run={run} />
      </section>

      <section className="settings">
        <h2>More</h2>
        <FundKey run={run} />
        <AssistantSetup />
        <AiActivityCard run={run} />
      </section>
    </>
  );
}

interface WorthItem { name: string; amount: number; currency: string; value: number | null; at: string | null; kind?: string }
interface NetWorthData { currency: string; total: number; approx: boolean; cash: { total: number; items: WorthItem[] }; investments: { total: number; items: WorthItem[] }; metals: { total: number; items: WorthItem[] }; other: { total: number; items: WorthItem[] }; debts: { total: number; items: WorthItem[] }; noBalance: string[] }

function useNetWorth(run: Run): NetWorthData | null {
  const [w, setW] = useState<NetWorthData | null>(null);
  const version = useDataVersion();
  useEffect(() => run(api<NetWorthData>('/api/networth').then(setW)), [version]);
  return w;
}

/** Assets valued by hand, one part per kind: the three largest get a colour, the rest share "Other assets". */
function otherParts(items: WorthItem[]): { label: string; value: number; color: string }[] {
  const byKind = new Map<string, number>();
  for (const i of items) byKind.set(i.kind ?? 'other_asset', (byKind.get(i.kind ?? 'other_asset') ?? 0) + (i.value ?? 0));
  const sorted = [...byKind].sort((a, b) => b[1] - a[1]);
  const colours = ['var(--series-4)', 'var(--series-5)', 'var(--series-2)'];
  const top = sorted.slice(0, sorted.length > 3 ? 2 : 3), rest = sorted.slice(top.length);
  return [
    ...top.map(([k, v], i) => ({ label: kindLabel(k), value: v, color: colours[i]! })),
    ...(rest.length ? [{ label: 'Other assets', value: rest.reduce((n, [, v]) => n + v, 0), color: 'var(--series-other)' }] : []),
  ];
}
const kindLabel = (k: string) => KINDS.find((x) => x.kind === k)?.label ?? 'Other asset';

/** What you own right now, on the ocean panel: the total, and how it splits into cash, investments and metals. */
function NetWorthHero({ w, saved }: { w: NetWorthData; saved?: { rate: number; month: string } }) {
  const fmt = (v: number) => money(v, w.currency);
  const owned = w.total + w.debts.total; // shares of what you own, before debts
  const share = (v: number) => (owned > 0 ? `${Math.round((v / owned) * 100)} %` : '');
  const parts = [
    { label: 'Cash', value: w.cash.total, color: 'var(--series-1)' },
    { label: 'Investments', value: w.investments.total, color: 'var(--series-3)' },
    ...(w.metals.items.length ? [{ label: 'Metals', value: w.metals.total, color: 'var(--series-gold)' }] : []),
    ...otherParts(w.other.items),
  ];
  return (
    <div className={`hero hero-split${parts.length + (w.debts.items.length ? 1 : 0) > 4 ? ' many' : ''}`}>
      <div>
        <span className="hero-label">Net worth</span>
        <b className="hero-value">{fmt(w.total)}</b>
        <div className="chips">
          {saved && <span className={`chip ${saved.rate >= 0 ? 'up' : 'down'}`} title={`Share of ${saved.month}'s income that was left over`}>saved {Math.round(saved.rate * 100)} % in {saved.month.split(' ')[0]}</span>}
          {w.approx && <span className="chip" title="Balances in other currencies are converted at the latest ECB rate">≈ incl. converted amounts</span>}
          {w.noBalance.length > 0 && <span className="chip" title={w.noBalance.join(', ')}>{w.noBalance.length} {w.noBalance.length === 1 ? 'account' : 'accounts'} without a balance yet</span>}
        </div>
      </div>
      <div className="hero-stats">
        {parts.map((p) => <div key={p.label} style={{ '--dot': p.color } as React.CSSProperties}><span className="dot">{p.label}</span><b>{fmt(p.value)}</b><small>{share(p.value)}</small></div>)}
        {w.debts.items.length > 0 && <div><span>Debts</span><b>{fmt(-w.debts.total)}</b><small>owed</small></div>}
      </div>
      {owned > 0 && <div className="mix-bar" role="img" aria-label={parts.map((p) => `${p.label} ${share(p.value)}`).join(', ')}>
        {parts.filter((p) => p.value > 0).map((p) => <span key={p.label} title={`${p.label} ${share(p.value)}`} style={{ flexGrow: p.value, background: p.color }} />)}
      </div>}
    </div>
  );
}

/** Every account and holding with its latest balance or value. */
function MoneyList({ w }: { w: NetWorthData }) {
  const fmt = (v: number) => money(v, w.currency);
  const rows = [
    ...w.cash.items.map((i) => ({ ...i, kind: 'Cash' })),
    ...w.investments.items.map((i) => ({ ...i, kind: 'Depot' })),
    ...w.metals.items.map((i) => ({ ...i, kind: 'Metal' })),
    ...w.other.items.map((i) => ({ ...i, kind: kindLabel(i.kind ?? 'other_asset') })),
    ...w.debts.items.map((i) => ({ ...i, amount: -i.amount, value: i.value === null ? null : -i.value, kind: 'Debt' })),
  ].sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  return (
    <section>
      <div className="card-head"><div><h2>Where your money is</h2><p>Latest bank balances and today&apos;s market values.</p></div></div>
      {rows.length === 0 ? <p className="muted">No balances yet. Sync your banks in Accounts.</p> : (
        <ul className="list">
          {rows.map((r) => (
            <li key={`${r.kind}|${r.name}|${r.currency}`} className="item">
              <Avatar name={r.name} />
              <div className="item-main">
                <div className="item-title">{r.name}</div>
                <div className="item-sub"><span>{r.kind}</span>{r.at && <span>· as of {new Date(r.at).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' })}</span>}</div>
              </div>
              <div className="item-end">
                <b className={r.amount < 0 ? 'neg' : ''}>{money(r.amount, r.currency)}</b>
                {r.currency !== w.currency && r.value !== null && <small className="muted">≈ {fmt(r.value)}</small>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** An empty ledger: what to do first, in order, each step a click away and ticked off once done. */
function FirstRun({ accounts, onNavigate }: { accounts: Account[]; onNavigate: (t: Tab) => void }) {
  const [ai, setAi] = useState(false);
  const [backup, setBackup] = useState(false);
  useEffect(() => { api<{ configured: boolean }>('/api/settings/ai').then((r) => setAi(r.configured)).catch(() => {}); }, []);
  useEffect(() => { api<{ at: string | null }>('/api/backups/last').then((r) => setBackup(!!r.at)).catch(() => {}); }, []);
  const steps: { title: string; text: string; done: boolean; tab: Tab; action: string }[] = [
    { title: 'Add your accounts', text: 'Connect a bank through Enable Banking or a portfolio through Parqet, or add an account by hand.', done: accounts.length > 0, tab: 'Accounts', action: 'Open Accounts' },
    { title: 'Bring in your bookings', text: 'Sync a connected bank, or import a CSV export from any bank or broker.', done: accounts.some((a) => a.transactions > 0), tab: 'Import', action: 'Import a file' },
    { title: 'Make a backup', text: 'Your data is encrypted with a key in this computer\'s keychain. A password-protected backup is the way back if the computer or the keychain is lost.', done: backup, tab: 'Backup', action: 'Back up now' },
    { title: 'Let AI sort them (optional)', text: 'Sign in with ChatGPT or connect OpenRouter. Keel suggests a category for each merchant; you confirm.', done: ai, tab: 'AI', action: 'Set up AI' },
    { title: 'Plan your month', text: 'Set your income and where it should go; Keel compares it with what happens.', done: false, tab: 'Budget', action: 'Open Budget' },
  ];
  const next = steps.findIndex((x) => !x.done);
  return (
    <section className="first-run">
      <div className="card-head"><div><h2>Welcome to Keel</h2><p>A few steps from an empty ledger to your first month at a glance. Everything stays on this computer.</p></div></div>
      <ol className="steps">
        {steps.map((x, i) => (
          <li key={x.title} className={x.done ? 'done' : i === next ? 'current' : ''}>
            <span className="step-mark num" aria-hidden="true">{x.done ? '✓' : i + 1}</span>
            <div><b>{x.title}</b><p className="muted small">{x.text}</p></div>
            {!x.done && <button className={i === next ? 'primary' : ''} onClick={() => onNavigate(x.tab)}>{x.action}</button>}
          </li>
        ))}
      </ol>
    </section>
  );
}

interface OwnLimit { id: string; label: string; side: 'least' | 'most'; unit: '%' | 'months'; standard: string | null; value: number | null }
interface InsightsData { month: string; facts: Insights | null; limits: OwnLimit[]; text: InsightsText | null; at: string | null; model: string | null; stale: boolean }
type CardText = InsightsText['split'];

/** Four cards of computed numbers, one AI analysis across them, a chat that knows the same facts, and the monthly review. */
function InsightsPage({ run, onOpenSettings, onAsk }: { run: Run; onOpenSettings: () => void; onAsk: AskKeely }) {
  const [d, setD] = useState<InsightsData | null>(null);
  const [busy, setBusy] = useState(false);
  const [ai, setAi] = useState<boolean | null>(null);
  const [web, setWeb] = useState(false); // whether Keely can search the web
  const [confirmFirst, setConfirmFirst] = useState(false); // AI was set up before there was a notice to confirm
  const version = useDataVersion();
  useEffect(() => run(api<InsightsData>('/api/insights').then(setD)), [version]);
  useEffect(() => { api<AiSettings>('/api/settings/ai').then((r) => { setAi(WEB_DEMO || (r.configured && !!r.model && r.accepted)); setConfirmFirst(r.configured && !r.accepted); setWeb(r.configured && !!r.model && r.accepted && r.web && r.canSearch); }).catch(() => setAi(false)); }, [version]);
  if (!d) return null;
  const f = d.facts;
  const analyse = () => { setBusy(true); run(api<InsightsData>('/api/insights', { body: { locale: navigator.language } }).then(setD).finally(() => setBusy(false))); };
  if (!f) return <section><p className="muted">Insights needs at least two months with income or spending. Connect a bank or import a file first.</p></section>;
  const cur = f.spending.currency, icur = f.investing.currency, t = d.text;
  const n = f.spending.months.length;
  return (
    <>
      <div className="insights-bar">
        <span><b>Last {n} months</b> <span className="muted small">· {fmtMonth(f.from)} – {fmtMonth(f.to)}</span></span>
        <span className="muted small">{t ? `${d.stale ? 'New data since. ' : ''}${WEB_DEMO ? 'Prepared for this demo' : `Analysed ${d.at ? ago(d.at) : ''}`}` : 'Numbers computed by Keel.'}</span>
        {ai ? <button className={t && !d.stale ? '' : 'primary'} disabled={busy} onClick={analyse}><span className="spark" aria-hidden="true">✦</span>{busy ? 'Analysing…' : t ? 'Analyse again' : 'Analyse'}</button>
          : ai === false && <button onClick={onOpenSettings}>{confirmFirst ? 'Confirm the AI notice' : 'Set up AI'}</button>}
      </div>
      {t && <TopSteps text={t} />}
      <div className="topics">
        <section className="topic">
          <div className="card-head"><div><h2>Your income split</h2><p>Against the 50/30/20 rule.</p></div><span className="figure" title="A typical month: one-off income left out">{money([...f.spending.trend.map((x) => x.income)].sort((x, y) => x - y)[Math.floor((n - 1) / 2)]!, cur)}<small className="muted"> typical month</small></span></div>
          {(() => { const sp = f.split, parts = [{ k: 'needs', l: 'Needs', v: sp.needs }, { k: 'wants', l: 'Wants', v: sp.wants }, { k: 'unsorted', l: 'Unsorted', v: sp.unsorted }, { k: 'saved', l: 'Left to save', v: sp.saved }].filter((x) => x.v > 0);
            return <>
              <div className="split-bar" role="img" aria-label={parts.map((x) => `${x.l} ${Math.round((x.v / sp.income) * 100)} %`).join(', ')}>{parts.map((x) => <span key={x.k} className={`split-${x.k}`} style={{ flex: x.v }} title={`${x.l}: ${money(x.v, cur)}`} />)}</div>
              <div className="mix-legend">{parts.map((x) => <span key={x.k}><i className={`split-${x.k}`} />{x.l} <b className="num">{Math.round((x.v / sp.income) * 100)} %</b></span>)}{sp.saved < 0 && <span className="neg">{money(-sp.saved, cur)} more out than in</span>}</div>
            </>; })()}
          <div className="topic-body"><div>
          <Checks cur={cur} list={f.checks.filter((c) => c.card === 'split' && c.id !== 'housing')} />
          <Checks cur={cur} list={f.checks.filter((c) => c.id === 'housing')} />
          </div><CardAnalysis text={t?.split} /></div>
        </section>
        <section className="topic">
          <div className="card-head"><div><h2>Safety net</h2><p>Your buffer, and what you invest.</p></div></div>
          <div className="topic-body"><Checks cur={cur} list={f.checks.filter((c) => c.card === 'safety')} /><CardAnalysis text={t?.safety} /></div>
        </section>
        <section className="topic">
          <div className="card-head"><div><h2>Portfolio</h2><p>What your money is in.</p></div>{f.investing.portfolio?.value != null && <span className="figure">{money(f.investing.portfolio.value, icur)}</span>}</div>
          {f.mix.length > 0 && <div className="mix" role="img" aria-label={f.mix.map((m) => `${MIX_LABEL[m.cls]} ${Math.round(m.share * 100)} %`).join(', ')}>
            {f.mix.map((m) => <span key={m.cls} className={`mix-${m.cls}`} style={{ flex: m.share }} title={`${MIX_LABEL[m.cls]}: ${Math.round(m.share * 100)} %`} />)}
          </div>}
          {f.mix.length > 0 && <div className="mix-legend">{f.mix.map((m) => <span key={m.cls}><i className={`mix-${m.cls}`} />{MIX_LABEL[m.cls]} <b className="num">{Math.round(m.share * 100)} %</b></span>)}</div>}
          <div className="topic-body"><Checks list={f.checks.filter((c) => c.card === 'portfolio')} /><CardAnalysis text={t?.portfolio} /></div>
          {f.fundCosts.funds.length > 0 && <FundCosts key={JSON.stringify(f.fundCosts.funds.map((x) => x.own))} run={run} c={f.fundCosts} cur={icur} onSaved={setD} onAsk={web ? onAsk : null} />}
          <OwnLimits run={run} limits={d.limits} onSaved={setD} />
        </section>
      </div>

    </>
  );
}

const MIX_LABEL: Record<Insights['mix'][number]['cls'], string> = { index: 'Broad index funds', bond: 'Bonds and money market', theme: 'Themes', stock: 'Single stocks', crypto: 'Crypto', leveraged: 'Leveraged', commodity: 'Commodities', private: 'Private markets' };
const STATUS_LABEL = { ok: 'on track', watch: 'close', off: 'off target', unclear: 'unclear' } as const;

/** Each ratio with its target range drawn on the bar, and whether it is on track. */
function Checks({ list, cur = 'DKK' }: { list: Insights['checks']; cur?: string }) {
  if (!list.length) return null;
  return (
    <ul className="checks">
      {list.map((c) => {
        const scale = c.unit === 'months' ? 8 : Math.max(c.id === 'funds' ? 0.001 : 1, (c.high ?? c.low ?? 0.3) * 2, c.value ?? 0); // the bar's full width
        const pos = (v: number) => `${Math.min(100, (v / scale) * 100)}%`;
        const shown = c.value === null ? '–' : c.unit === 'months' ? `${c.value.toFixed(1)} mo.` : `${(c.value * 100).toFixed(c.id === 'funds' ? 2 : c.value > 0 && c.value < 0.1 ? 1 : 0)} %`;
        return (
          <li key={c.id} className={`check ${c.status}`}>
            <div className="check-head"><span>{c.label}</span><b className="num">{shown}</b><span className={`check-status ${c.status}`}>{STATUS_LABEL[c.status]}</span></div>
            <div className="check-bar" aria-hidden="true">
              <span className="check-target" style={{ left: c.low !== null ? pos(c.low) : '0%', right: c.high !== null ? `calc(100% - ${pos(c.high)})` : '0%' }} />
              {c.value !== null && <span className="check-value" style={{ left: pos(c.value) }} />}
            </div>
            <small className="muted">Target {c.target}{c.note && ` · ${c.note}`}</small>
            {c.parts && c.parts.length > 0 && (
              <details className="check-parts"><summary className="muted small">Details</summary>
                <ul>{c.parts.map((p) => <li key={p.name}><span>{p.name}</span><span className="num muted">{money(p.amount, cur)} / month</span></li>)}</ul>
              </details>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** What the funds take per year. A figure of the person's own wins over the one from a saved fund report. */
function FundCosts({ run, c, cur, onSaved, onAsk }: { run: Run; c: Insights['fundCosts']; cur: string; onSaved: (d: InsightsData) => void; onAsk: AskKeely | null }) {
  const save = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const body = Object.fromEntries(c.funds.map((x) => { const v = String(form.get(x.isin)).trim(); return [x.isin, v === '' ? null : Number(v)]; }));
    run(api<InsightsData>('/api/insights/fund-costs', { method: 'PUT', body }).then(onSaved));
  };
  const missing = c.funds.filter((x) => x.cost === null).slice(0, 3); // Keely searches the web at most three times per answer
  return (
    <details className="own-limits"><summary>What your funds cost<span className="muted"> · {c.known ? `about ${money(c.perYear, cur)} a year, ${(c.rate! * 100).toFixed(2)} %${c.known < c.funds.length ? `, known for ${c.known} of ${c.funds.length} funds` : ''}` : 'not known yet'}</span></summary>
      <p className="muted small">Funds take this from their own assets, so you never see a bill. Look for “ongoing charges” or “TER” in the fund&apos;s documents.</p>
      <form onSubmit={save}>
        <div className="fields">{c.funds.map((x) => <label key={x.isin}>{x.name}
          <span className="own-limit"><input name={x.isin} type="number" min={0} max={20} step="any" defaultValue={x.own ?? ''} placeholder={x.report === null ? '' : String(x.report)} /><span>% a year</span></span>
          <span className="muted small">{x.perYear === null ? 'Not known yet' : `About ${money(x.perYear, cur)} a year${x.own === null ? ', from the fund report' : ''}`}</span></label>)}</div>
        <div className="row"><button>Save costs</button>
          {onAsk && missing.length > 0 && <button type="button" onClick={() => onAsk(`Find out what these funds cost per year, then save it: ${missing.map((x) => `${x.name} (${x.isin})`).join('; ')}`)}>Ask Keely to find {missing.length === 1 ? 'it' : 'them'}</button>}</div>
      </form>
    </details>
  );
}

/** The person's own limits. An empty field goes back to the common target, or to no check where there is none. */
function OwnLimits({ run, limits, onSaved }: { run: Run; limits: OwnLimit[]; onSaved: (d: InsightsData) => void }) {
  const [done, setDone] = useState('');
  const set = limits.filter((l) => l.value !== null).length;
  const save = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const body = Object.fromEntries(limits.map((l) => { const v = String(form.get(l.id)).trim(); return [l.id, v === '' ? null : Number(v)]; }));
    run(api<InsightsData>('/api/insights/limits', { method: 'PUT', body }).then((r) => { onSaved(r); setDone('Saved.'); }));
  };
  return (
    <details className="own-limits"><summary>Your own limits{set > 0 && <span className="muted"> · {set} set</span>}</summary>
      <p className="muted small">Keel checks your investments against these instead of the common targets. Leave a field empty to keep the common one.</p>
      <form onSubmit={save} onChange={() => setDone('')}>
        <div className="fields">{limits.map((l) => <label key={l.id}>{l.label}
          <span className="own-limit"><span>at {l.side}</span><input name={l.id} type="number" min={0} max={100} step="any" defaultValue={l.value ?? ''} /><span>{l.unit}</span></span>
          <span className="muted small">{l.standard ? `Common target: ${l.standard}` : 'Not checked unless you set it'}</span></label>)}</div>
        <div className="row"><button>Save limits</button><span className="muted small" role="status">{done}</span></div>
      </form>
    </details>
  );
}

const AREA_LABEL: Record<InsightsText['top'][number]['area'], string> = { spending: 'Spending', budget: 'Budget', buffer: 'Safety net', investing: 'Investing', portfolio: 'Portfolio', goals: 'Goals', debts: 'Debts', wealth: 'Net worth' };
/** The few steps that matter most, across every area; an older analysis without them shows the cards' own. */
function TopSteps({ text }: { text: InsightsText }) {
  const steps = text.top?.length ? text.top
    : ([['budget', text.split], ['buffer', text.safety], ['portfolio', text.portfolio]] as const).filter(([, c]) => c.suggestion).map(([area, c]) => ({ area, text: c.suggestion }));
  if (!steps.length) return null;
  return (
    <section className="top-steps">
      <div className="card-head"><div><h2><span className="spark" aria-hidden="true">✦</span>What to do next</h2><p>The steps that would help most, across all your money.</p></div></div>
      <ol>{steps.map((x, i) => <li key={i}><span className="step-n">{i + 1}</span><span><small className="step-area">{AREA_LABEL[x.area]}</small>{mask(x.text)}</span></li>)}</ol>
    </section>
  );
}

function CardAnalysis({ text }: { text?: CardText }) {
  if (!text) return null;
  return (
    <div className="card-analysis">
      <p className="review-headline"><span className="spark" aria-hidden="true">✦</span>{mask(text.headline)}</p>
      <ul className="review-points">{text.points.map((p, i) => <li key={i} className={`kind-${p.kind}`}><b>{p.title}</b> {mask(p.text)}</li>)}</ul>
      {text.suggestion && <p className="card-tip"><b>Do</b> {mask(text.suggestion)}</p>}
    </div>
  );
}

/** Ask anything about your money. The model sees the same facts as the cards and can look up bookings and trades (read-only). */
type ChatMsg = { role: 'user' | 'assistant'; text: string; lookups?: ChatStep[]; changes?: Proposal[]; sources?: { title: string; url: string }[]; status?: ('open' | 'applied' | 'declined')[]; failed?: boolean };
type ChatSummary = { id: string; title: string; at: string; count: number };
/** What Keely looks up: while it does, afterwards, and when the source did not answer. */
const STEP: Record<string, [string, string, string]> = {
  search_transactions: ['Searching bookings', 'Searched bookings', 'Could not search bookings'],
  list_trades: ['Looking at trades', 'Looked at trades', 'Could not look at trades'],
  month_summary: ['Looking at months', 'Looked at months', 'Could not look at months'],
  list_rules: ['Looking at rules', 'Looked at rules', 'Could not look at rules'],
  category_trend: ['Looking at categories over time', 'Looked at categories over time', 'Could not look at categories over time'],
  holdings: ['Looking at holdings', 'Looked at holdings', 'Could not look at holdings'],
  recurring: ['Looking at recurring payments', 'Looked at recurring payments', 'Could not look at recurring payments'],
  budget_and_goals: ['Looking at budget and goals', 'Looked at budget and goals', 'Could not look at budget and goals'],
  transfer_candidates: ['Looking for transfers', 'Looked for transfers', 'Could not look for transfers'],
  fund_reports: ['Looking at fund reports', 'Looked at fund reports', 'Could not look at fund reports'],
  fund_search: ['Searching funds', 'Searched funds', 'Could not search funds'],
  web_search: ['Searching the web', 'Searched the web', 'Could not search the web'],
};
const stepName = (s: ChatStep, running = false) => STEP[s.tool]?.[running ? 0 : s.failed ? 2 : 1] ?? s.tool;
const stepDetail = (s: ChatStep) => [s.query && `“${s.query}”`, s.from && (s.to && s.to !== s.from ? `${s.from} – ${s.to}` : s.from)].filter(Boolean).join(' · ');
const Steps = ({ steps }: { steps: ChatStep[] }) => <ol className="chat-steps">{steps.map((s, i) => (
  <li key={i}><span aria-hidden="true">{s.failed ? '×' : '✓'}</span><span>{stepName(s)} <span className="muted">{stepDetail(s)}</span></span></li>))}</ol>;
/** The chat, docked on the right of Insights. */
function Chat({ run, onOpenSettings, shown, onClose, question }: { run: Run; onOpenSettings: () => void; shown: boolean; onClose: () => void; question: { text: string } | null }) {
  const [ai, setAi] = useState<boolean | null>(null); // asked each time it is shown: AI may have been set up in between
  const [web, setWeb] = useState<boolean | null>(null); // null: this provider cannot search the web
  const [agreed, setAgreed] = useState(false);
  const [plan, setPlan] = useState(false); // on the person's ChatGPT plan
  const readAi = (r: AiSettings) => { setPlan(r.provider === 'chatgpt' && r.configured); setAgreed(WEB_DEMO || r.accepted); setAi(WEB_DEMO || (r.configured && !!r.model)); setWeb(r.canSearch && !WEB_DEMO ? r.web : null); };
  useEffect(() => { if (shown) api<AiSettings>('/api/settings/ai').then(readAi).catch(() => setAi(false)); }, [shown]);
  const [history, setHistory] = useState(false);
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [id, setId] = useState<string | null>(null); // the saved conversation; set with the first question
  const [past, setPast] = useState<ChatSummary[]>([]);
  const loadPast = () => api<ChatSummary[]>('/api/chats').then(setPast).catch(() => {});
  useEffect(() => { loadPast(); }, []);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [fetching, setFetching] = useState(false); // getting fund reports, which can take minutes
  const [asking, setAsking] = useState<string | null>(null); // the question being answered, to ask what it is at
  const [live, setLive] = useState<ChatProgress | null>(null);
  useEffect(() => {
    if (!asking) return;
    let on = true;
    const t = setInterval(() => { api<ChatProgress | null>(`/api/chat/steps/${asking}`).then((p) => { if (on && p) setLive(p); }).catch(() => {}); }, 500);
    return () => { on = false; clearInterval(t); setLive(null); };
  }, [asking]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { if (shown) end.current?.scrollIntoView({ block: 'nearest' }); }, [msgs, busy, shown, live?.steps.length]); // hidden, it would scroll the page
  // Saved after every answer and every Yes or No, so a conversation can be picked up again later.
  useEffect(() => {
    if (!id || busy || !msgs.length) return;
    api(`/api/chats/${id}`, { method: 'PUT', body: { messages: msgs }, readOnly: true }).then(loadPast).catch(() => {});
  }, [msgs, busy, id]);
  const fresh = () => { setId(null); setMsgs([]); setDraft(''); setHistory(false); };
  // The panel is docked: the page makes room for it, and its left edge can be dragged to set the width.
  const [width, setWidth] = useState(() => Number(localStorage.getItem('keel:chat-width')) || 460);
  const clampWidth = (w: number) => Math.round(Math.min(Math.max(w, 320), window.innerWidth * 0.6));
  useEffect(() => {
    document.body.classList.toggle('chat-docked', shown);
    document.documentElement.style.setProperty('--chat-w', `${width}px`);
    localStorage.setItem('keel:chat-width', String(width));
    return () => document.body.classList.remove('chat-docked');
  }, [shown, width]);
  const drag = (e: React.PointerEvent) => {
    e.preventDefault();
    const edge = e.currentTarget as HTMLElement, grabbed = width + e.clientX; // the edge stays where it was grabbed
    const move = (m: PointerEvent) => setWidth(clampWidth(grabbed - m.clientX));
    const up = () => { edge.removeEventListener('pointermove', move); document.body.classList.remove('resizing'); };
    document.body.classList.add('resizing');
    edge.setPointerCapture(e.pointerId);
    edge.addEventListener('pointermove', move);
    edge.addEventListener('lostpointercapture', up, { once: true }); // released or cancelled
  };
  useEffect(() => {
    if (!shown) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [shown]);
  const open = (c: ChatSummary) => { if (!busy) run(api<{ id: string; messages: ChatMsg[] }>(`/api/chats/${c.id}`).then((r) => { setId(r.id); setMsgs(r.messages); setHistory(false); })); };
  const remove = (c: ChatSummary) => {
    if (!confirm(`Delete the conversation "${c.title}"?`)) return;
    run(api(`/api/chats/${c.id}`, { method: 'DELETE', readOnly: true }).then(() => { if (c.id === id) fresh(); loadPast(); }));
  };
  // base: the conversation to continue; Try again passes it without the failed question and its error.
  const send = (text: string, base = msgs, chat = id) => {
    const q = text.trim();
    if (!q || busy) return;
    const next = [...base, { role: 'user' as const, text: q }];
    if (!chat || chat !== id) setId(crypto.randomUUID());
    const runId = crypto.randomUUID();
    setMsgs(next); setDraft(''); setBusy(true); setAsking(runId);
    // What became of each proposal goes to the model with the message, so it knows what was decided and a "yes" in words
    // refers to something it can see. Shown in the box under the message, not in its text.
    const NOTE = { open: 'Proposed, not answered yet', applied: 'Applied', declined: 'Not applied' } as const;
    const notes = (m: (typeof next)[number]) => (['open', 'applied', 'declined'] as const).map((st) => {
      const list = (m.changes ?? []).filter((_, k) => m.status![k] === st).map((c) => c.summary);
      return list.length ? `\n\n(${NOTE[st]}: ${list.join('; ')})` : '';
    }).join('');
    const sent = next.filter((m) => !m.failed).map((m) => ({ role: m.role, text: `${m.text}${notes(m)}`.slice(0, 4000) }));
    api<{ text: string; lookups: ChatStep[]; changes: Proposal[]; sources: { title: string; url: string }[] }>('/api/chat', { body: { messages: sent, locale: navigator.language, run: runId }, readOnly: true })
      .then((r) => setMsgs((m) => [...m, { role: 'assistant', text: r.text, lookups: r.lookups, changes: r.changes, sources: r.sources, status: r.changes.map(() => 'open' as const) }]))
      // Shown in the conversation, where the person is looking, not in the banner at the top of the page.
      .catch((e: Error) => setMsgs((m) => [...m, { role: 'assistant', text: e.message, failed: true }]))
      .finally(() => { setBusy(false); setAsking(null); });
  };
  // A question from another page starts its own conversation. While an answer is on its way it waits in the input.
  const handled = useRef<typeof question>(null);
  useEffect(() => {
    if (!question || handled.current === question) return;
    handled.current = question;
    setHistory(false);
    if (busy) setDraft(question.text); else send(question.text, [], null);
  }, [question]);
  // A new goal needs an account. It is picked here, so account names never go to the AI provider.
  const asksAccount = msgs.some((m) => m.changes?.some((c, k) => c.kind === 'add_goal' && m.status![k] === 'open'));
  const [cash, setCash] = useState<{ accounts: { id: number; name: string; currency: string }[]; goals: { accountId: number; archived: number; wholeAccount: number }[] } | null>(null);
  const [picked, setPicked] = useState<Record<string, number>>({});
  const version = useDataVersion();
  useEffect(() => { if (asksAccount) api<NonNullable<typeof cash>>('/api/goals').then(setCash).catch(() => {}); }, [asksAccount, version]);
  const accountsFor = (c: Proposal) => (cash?.accounts ?? []).filter((a) => a.currency === c.currency && !cash!.goals.some((g) => !g.archived && g.wholeAccount && g.accountId === a.id));
  const accountOf = (i: number, k: number) => {
    const list = accountsFor(msgs[i]!.changes![k]!), id_ = picked[`${id}:${i}:${k}`];
    return list.find((a) => a.id === id_)?.id ?? (list.length === 1 ? list[0]!.id : 0);
  };
  const ready = (i: number, which: number[]) => which.every((k) => msgs[i]!.changes![k]!.kind !== 'add_goal' || accountOf(i, k) > 0);
  // The person answers proposed fixes: yes applies them (the server checks each again), no sets them aside.
  const decide = (i: number, which: number[], yes: boolean) => {
    let now = msgs;
    const mark = (ks: number[]) => { now = now.map((x, j) => j !== i ? x : { ...x, status: x.status!.map((st, k) => ks.includes(k) ? (yes ? 'applied' : 'declined') : st) }); setMsgs(now); };
    if (!yes) return mark(which);
    const changes = msgs[i]!.changes!, funds = which.filter((k) => changes[k]!.kind === 'look_up_fund'), rest = which.filter((k) => !funds.includes(k));
    setBusy(true); setFetching(funds.length > 0);
    run((async () => {
      try {
        if (rest.length) { await api('/api/chat/apply', { body: { changes: rest.map((k) => { const c = changes[k]!; return c.kind === 'add_goal' ? { ...c, accountId: accountOf(i, k) } : c; }) } }); mark(rest); }
        for (const k of funds) { await api(`/api/funds/${changes[k]!.pattern}`, { method: 'POST' }); mark([k]); }
      } finally { setBusy(false); setFetching(false); }
      // The question was waiting for these funds, so Keely goes on by itself once all are there.
      if (funds.length && !now[i]!.status!.includes('open')) send('The fund data is there. Please go on.', now);
    })());
  };
  const ideas = ['Where can I cut my wants?', 'Is anything in the wrong category this month?', 'Which investments worked out?', ...(web ? ['How do two popular world ETFs compare?'] : [])];
  return (
    <>
    <aside className={`chat chat-drawer${shown ? ' open' : ''}`} aria-label="Ask Keely">
      <div className="drawer-resize" role="separator" aria-orientation="vertical" aria-label="Resize the chat" tabIndex={0}
        aria-valuenow={width} aria-valuemin={320} onPointerDown={drag}
        onKeyDown={(e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); setWidth(clampWidth(width + (e.key === 'ArrowLeft' ? 24 : -24))); } }} />
      <header className="drawer-head">
        <h2><span className="spark" aria-hidden="true">✦</span> Keely</h2>
        <button className={history ? 'link active' : 'link'} aria-pressed={history} onClick={() => setHistory(!history)}>Past chats{past.length ? ` (${past.length})` : ''}</button>
        <button className="link" disabled={busy || !msgs.length} onClick={fresh}>New</button>
        <button className="icon" aria-label="Close" onClick={onClose}>×</button>
      </header>
      {history ? (past.length ? <ul className="chat-list">{past.map((c) => (
          <li key={c.id} className={c.id === id ? 'active' : undefined}>
            <button className="chat-open" disabled={busy} aria-current={c.id === id ? 'true' : undefined} onClick={() => open(c)}><span>{c.title}</span><small>{ago(c.at)}</small></button>
            <button className="icon chat-del" disabled={busy} aria-label={`Delete "${c.title}"`} title="Delete" onClick={() => remove(c)}>×</button>
          </li>))}</ul>
        : <p className="muted small">No past chats yet. They are kept on this computer.</p>) : <>
      {ai === false ? <p className="muted">The chat needs an AI model. <button className="link" onClick={onOpenSettings}>Set up AI</button></p> : ai && !agreed ? <AiNotice ai={{ accepted: false }} run={run} onSaved={readAi} /> : <>
        <div className="chat-log" aria-live="polite">
          {msgs.length === 0 && <div className="chat-empty">
            <span className="chat-empty-icon" aria-hidden="true">{ICONS.Insights}</span>
            <p>Hi, I am Keely. Ask me anything about your money.</p>
            <div className="chat-ideas">{ideas.map((i) => <button key={i} onClick={() => send(i)}><span>{i}</span><span aria-hidden="true">→</span></button>)}</div>
          </div>}
          {msgs.map((m, i) => (
            <div key={i} className={`msg ${m.role}${m.failed ? ' failed' : ''}`}>
              {m.lookups && m.lookups.length > 0 && <details className="chat-did"><summary>{m.lookups.length === 1 ? stepName(m.lookups[0]!) : `${m.lookups.length} steps`}</summary><Steps steps={m.lookups} /></details>}
              {m.role === 'assistant' ? <RichText text={m.text} sources={m.sources} /> : <p>{m.text}</p>}
              {m.failed && i === msgs.length - 1 && <button className="retry" disabled={busy} onClick={() => send(msgs[i - 1]!.text, msgs.slice(0, i - 1))}>Try again</button>}
              {m.changes && m.changes.length > 0 && (() => {
                const open = m.status!.flatMap((st, k) => st === 'open' ? [k] : []);
                return (
                  <div className="fixes" role="group" aria-label="Proposed changes">
                    <p className="fixes-ask">{open.length ? `Make ${m.changes.length === 1 ? 'this change' : 'these changes'}?` : 'Answered'}</p>
                    {m.changes.map((c, k) => (
                      <div key={k} className={`fix ${m.status![k]}`}>
                        <span>{mask(c.summary)}{c.kind === 'add_goal' && m.status![k] === 'open' && (
                          <label className="fix-account">Kept on <select disabled={busy} value={accountOf(i, k) || ''} onChange={(e) => setPicked({ ...picked, [`${id}:${i}:${k}`]: Number(e.target.value) })}>
                            <option value="" disabled>Choose an account</option>
                            {accountsFor(c).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                          </select></label>)}</span>
                        {m.status![k] === 'applied' ? <span className="fix-state pos">Applied</span> : m.status![k] === 'declined' ? <span className="fix-state muted">Not applied</span>
                          : m.changes!.length > 1 && <span className="fix-one"><button disabled={busy || !ready(i, [k])} onClick={() => decide(i, [k], true)}>Yes</button><button disabled={busy} onClick={() => decide(i, [k], false)}>No</button></span>}
                      </div>
                    ))}
                    {open.length > 0 && <div className="fixes-actions">
                      <button className="primary" disabled={busy || !ready(i, open)} onClick={() => decide(i, open, true)}>{open.length === m.changes.length && open.length > 1 ? 'Yes, all' : 'Yes'}</button>
                      <button disabled={busy} onClick={() => decide(i, open, false)}>{open.length > 1 ? 'No, none' : 'No'}</button>
                    </div>}
                  </div>
                );
              })()}
              {m.sources && m.sources.length > 0 && <ol className="sources" aria-label="Sources">{m.sources.map((x) => <li key={x.url}><a href={x.url} target="_blank" rel="noreferrer">{x.title}</a> <span className="muted">{new URL(x.url).hostname.replace(/^www\./, '')}</span></li>)}</ol>}
            </div>
          ))}
          {busy && (() => {
            const now = live?.running ? live.steps.at(-1) : undefined;
            const done = live ? (now ? live.steps.slice(0, -1) : live.steps) : [];
            return <div className="msg assistant thinking">
              {done.length > 0 && <Steps steps={done} />}
              <div className="chat-now" role="status"><span className="dots" aria-hidden="true"><i /><i /><i /></span>
                <span>{fetching ? 'Getting the fund data. This can take three minutes.' : now ? <>{stepName(now, true)} <span className="muted">{stepDetail(now)}</span></> : 'Thinking…'}</span></div>
            </div>;
          })()}
          <div ref={end} />
        </div>
        <form className="chat-input" onSubmit={(e) => { e.preventDefault(); send(draft); }}>
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Ask about your salary, spending, investments…" aria-label="Your question" maxLength={2000} />
          <button className="primary send" disabled={busy || !draft.trim()} aria-label="Send"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" /></svg></button>
        </form>
        {web !== null && <label className="check small chat-web" title="Keely searches the web for public facts, such as a fund's cost. Only the search question is sent, and your provider may charge a little for each search."><input type="checkbox" role="switch" className="switch" checked={web} disabled={busy} onChange={(e) => run(api<AiSettings>('/api/settings/ai', { method: 'PUT', body: { web: e.target.checked } }).then(readAi))} /> Search the web</label>}
        {plan && <p className="muted small chat-note">Using ChatGPT plan. {USAGE}</p>}
        <p className="muted small chat-note">Keely can make mistakes. Its answers are not investment advice.</p>
        {WEB_DEMO ? <p className="muted small chat-note">Nothing you type leaves this page.</p> : <p className="muted small chat-note" title="Each question sends your monthly totals, categories, merchant names, holdings and trades, what you wrote under “About me” and “Instructions for Keely” in Settings, plus any bookings and fund reports it looks up. No account names or account numbers, unless you write them there.">Sent to your AI provider; no account names or numbers.</p>}
      </>}
      </>}
    </aside>
    </>
  );
}

function SixStrip({ trend, six, current, cur, goals, compact: small }: { trend: MonthFacts['trend']; six: MonthFacts['six']; current: string; cur: string; goals: MonthFacts['goals']; compact?: boolean }) {
  if (trend.length < 2) return null;
  const max = Math.max(...trend.map((t) => Math.abs(t.leftOver)), 1);
  const grew = goals.filter((g) => g.before !== null && g.reserved !== g.before);
  return (
    <div className="six">
      {!small && <div className="six-head"><h3>Left over and saved per month</h3>
        <span className="muted small">{money(six.leftOver, cur)} left over{six.savingsRate !== null && ` · saved ${Math.round(six.savingsRate * 100)} %`}{six.invested > 0 && ` · ${money(six.invested, cur)} invested`}</span></div>}
      <div className="six-bars" role="img" aria-label={`Left over per month: ${trend.map((t) => `${monthLabel(t.month)} ${money(t.leftOver, cur)}`).join(', ')}`}>
        {trend.map((t) => (
          <div key={t.month} className={t.month === current ? 'on' : ''} title={`${fmtMonth(t.month)}: ${money(t.leftOver, cur)} left over`}>
            <span className="six-rate num">{t.savingsRate === null ? '–' : `${Math.round(t.savingsRate * 100)} %`}</span>
            <span className="six-track"><span className={t.leftOver < 0 ? 'neg' : ''} style={{ height: `${Math.max(3, (Math.abs(t.leftOver) / max) * 100)}%` }} /></span>
            <span className="six-label">{monthLabel(t.month)}</span>
          </div>
        ))}
      </div>
      {!small && grew.length > 0 && <p className="muted small">{grew.map((g) => `${g.name} ${g.reserved > g.before! ? '+' : ''}${money(g.reserved - g.before!, g.currency)}`).join(' · ')} since {grew[0]!.since}</p>}
    </div>
  );
}



interface GoalRow { id: number; name: string; currency: string; target: number; reserved: number; archived: number }
interface Need { id?: string; key: string; icon: ReactNode; n: string; title: string; sub: string; go: () => void; warn?: boolean }
type Briefing = ReturnType<typeof briefing>;
/** What is waiting for you, each a click away. */
function NeedsYou({ synced, onNavigate, onSync }: { synced: SyncTimes | undefined; onNavigate: (t: Tab) => void; onSync: () => void }) {
  const [s, setS] = useState<{ suggestions: Suggestion[]; matches: number; budgetSaved: boolean | null; behind: ParqetBehind[]; brief: Briefing; backup: AutoBackupStatus | null } | null>(null);
  const [error, setError] = useState('');
  const version = useDataVersion();
  const month = new Date().toISOString().slice(0, 7);
  useEffect(() => {
    Promise.all([
      api<Suggestion[]>('/api/ai/suggestions').catch(() => [] as Suggestion[]),
      api<{ candidates: unknown[] }>('/api/reconciliation').then((r) => r.candidates.length).catch(() => 0),
      api<{ saved: boolean }>(`/api/budget/${month}`).then((r) => r.saved).catch(() => null),
      api<ParqetStatus>('/api/parqet').then((r) => r.behind).catch(() => [] as ParqetBehind[]),
      api<Briefing>('/api/briefing').catch((): Briefing => ({ items: [], dismissed: [] })),
      api<AutoBackupStatus>('/api/backups/auto').catch(() => null),
    ]).then(([suggestions, matches, budgetSaved, behind, brief, backup]) => setS({ suggestions, matches, budgetSaved, behind, brief, backup }));
  }, [version]);
  if (!s) return <section className="needs" />;
  const high = s.suggestions.filter((x) => x.confidence === 'high').length;
  const bankAge = synced?.banks ? Date.now() - Date.parse(synced.banks) : null;
  const short = (ms: number) => (ms >= 86_400_000 ? `${Math.round(ms / 86_400_000)}d` : `${Math.round(ms / 3_600_000)}h`); // rounded like ago()
  const briefItem = (i: BriefingItem): Need => {
    const fmt = (v: number) => money(v, i.currency);
    if (i.kind === 'low') return { id: i.id, key: 'low', icon: ICONS.Plan, n: fmt(i.balance), warn: true, title: `in your bank accounts around ${shortDate(i.day)}`, sub: 'the lowest point of your 90-day forecast', go: () => onNavigate('Plan') };
    if (i.kind === 'over') return { id: i.id, key: 'budget', icon: ICONS.Budget, n: fmt(i.actual - i.planned), warn: true, title: `over plan on ${i.name}`, sub: `${fmt(i.actual)} of ${fmt(i.planned)} this month`, go: () => onNavigate('Budget') };
    if (i.kind === 'unpaid') return { id: i.id, key: 'price', icon: ICONS.Transactions, n: fmt(i.amount), title: `for ${i.name}: no booking found`, sub: `expected ${shortDate(i.day)}. Mark it as paid, or change it`, go: () => document.getElementById('regular-payments')?.scrollIntoView({ block: 'center' }) };
    return { id: i.id, key: 'price', icon: ICONS.Transactions, n: fmt(Math.abs(i.amount - i.previous)), title: `${i.amount > i.previous ? 'more' : 'less'} for ${i.name}`, sub: `now ${fmt(i.amount)}, was ${fmt(i.previous)} (${i.cadence})`, go: () => document.getElementById('regular-payments')?.scrollIntoView({ block: 'center' }) };
  };
  const items = [
    // Dismissed, it is back next month, or sooner for another reason.
    s.backup?.error && s.backup.last && { id: `backup|${month}|${s.backup.error}`, key: 'backup', icon: ICONS.Backup, n: short(Date.now() - Date.parse(s.backup.last)), warn: true, title: 'since your last automatic backup', sub: s.backup.error, go: () => onNavigate('Backup') },
    ...s.behind.map((b) => ({ key: 'behind', icon: ICONS.Holdings, n: String(b.payments), warn: true, title: `${b.broker} payment${b.payments === 1 ? '' : 's'} with no trade`, sub: 'your holdings are probably incomplete', go: () => onNavigate('Holdings') })),
    ...s.brief.items.map(briefItem),
    s.suggestions.length > 0 && { key: 'cat', icon: ICONS.Insights, n: String(s.suggestions.length), title: 'category suggestions to accept', sub: high ? `${high} with high confidence` : 'all need a look', go: () => onNavigate('Review') },
    s.matches > 0 && { key: 'link', icon: <Icon><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></Icon>, n: String(s.matches), title: `internal movement${s.matches === 1 ? '' : 's'} to link`, sub: 'transfers or purchases counted twice', go: () => onNavigate('Review') },
    s.budgetSaved === false && { key: 'budget', icon: ICONS.Budget, n: '1', title: 'budget plan to save', sub: `for ${fmtMonth(month)}`, go: () => onNavigate('Budget') },
    bankAge !== null && bankAge > 86_400_000 && { key: 'sync', icon: <Icon><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16" /><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8" /><path d="M21 3v5h-5M3 21v-5h5" /></Icon>, n: short(bankAge), warn: true, title: 'since your banks synced', sub: "Sync to see today's balances", go: onSync },
  ].filter((i): i is Need => !!i)
    // Without an id of its own, an item is what it says: "3 suggestions" is back once there are 4.
    .map((i) => ({ ...i, id: i.id ?? [i.key, i.n, i.title, i.sub].join('|') }))
    .filter((i) => !s.brief.dismissed.includes(i.id));
  const dismiss = (id: string) => {
    setError('');
    api('/api/briefing/dismiss', { body: { id } })
      .then(() => setS((x) => x && { ...x, brief: { ...x.brief, dismissed: [...x.brief.dismissed, id] } }))
      .catch((e: Error) => setError(e.message));
  };
  return (
    <section className="needs">
        <div className="card-head"><div><h2>Needs you</h2></div></div>
        {error && <p className="error" role="alert">{error}</p>}
        {items.length === 0 ? <p className="caught-up"><span className="need-icon k-ok" aria-hidden="true">{ICONS.Review}</span>All caught up.</p> : (
          <ul className="need-list">
            {items.map((i) => (
              <li key={i.id}><button onClick={i.go}>
                <span className={`need-icon k-${i.key}`} aria-hidden="true">{i.icon}</span>
                <span><b className={i.warn ? 'neg' : ''}>{i.n}</b> {i.title}<small>{i.sub}</small></span><span className="chev" aria-hidden="true">›</span>
              </button><button className="need-dismiss" onClick={() => dismiss(i.id)} aria-label={`Dismiss: ${i.n} ${i.title}`} title="Dismiss until it changes">×</button></li>
            ))}
          </ul>
        )}
    </section>
  );
}

/** How far each goal is, as rings. */
function GoalRings({ run, onNavigate }: { run: Run; onNavigate: (t: Tab) => void }) {
  const [goals, setGoals] = useState<GoalRow[]>([]);
  const version = useDataVersion();
  useEffect(() => run(api<{ goals: GoalRow[] }>('/api/goals').then((r) => setGoals(r.goals.filter((g) => !g.archived)))), [version]);
  if (!goals.length) return null;
  return (
    <section>
      <div className="card-head"><div><h2>Goals</h2></div><button className="link" onClick={() => onNavigate('Goals')}>All goals</button></div>
      <div className="goal-rings">
        {goals.map((g, i) => (
          <div key={g.id} className="goal-ring">
            <Ring share={g.target > 0 ? g.reserved / g.target : 0} color={`var(--series-${(i % 5) + 1})`} label={g.name} />
            <span className="goal-ring-name">{g.name}</span>
            <span className="goal-ring-sub num">{money(g.reserved, g.currency)}<br />of {money(g.target, g.currency)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
