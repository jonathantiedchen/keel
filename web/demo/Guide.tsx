// The website demo's guide: a small card that opens one page after the other and leaves only the part it talks about lit.
import { useEffect, useState, type ReactNode } from 'react';

const STEPS = [
  { tab: 'Overview', mark: '.left-to-spend', title: 'What is left until payday', text: 'Your bank balance, minus the bills still to come and the money set aside for goals. Open it to see the sum.' },
  { tab: 'Review', mark: '.ai-card', title: 'Sort your bookings', text: 'Each shop comes with a suggested category. Press Accept, and Keel uses it for new bookings too.' },
  { tab: 'Budget', mark: '.budget', title: 'Plan your month', text: 'Decide where your income should go. Switch from Plan to Actual to see where it really went.' },
  { tab: 'Insights', mark: '.topics', title: 'See how you are doing', text: 'Your recent months against simple targets: what goes to needs, to wants and to savings. Click Analyse for the steps that would help most.' },
  { tab: 'Insights', mark: '.chat-drawer', title: 'Ask Keely', text: 'Pick one of the questions. Keely answers from this data and can prepare a change, which you confirm.' },
  { tab: 'Holdings', mark: '.split-and-gains', title: 'All your investments', text: 'Funds, shares and gold in one place: how they are split, and what each one gained or lost.' },
] as const;

export function Guide({ icons, onShow, onClose }: { icons: Record<typeof STEPS[number]['tab'], ReactNode>; onShow: (tab: typeof STEPS[number]['tab'], chat: boolean) => void; onClose: () => void }) {
  const [n, setN] = useState(0);
  const step = STEPS[n]; // none after the last one: the closing card
  useEffect(() => {
    if (!step) return;
    onShow(step.tab, step.mark === '.chat-drawer');
    window.scrollTo(0, 0);
    // The page loads its data first, so the marked part can come a moment later.
    let tries = 0;
    const t = setInterval(() => {
      const el = document.querySelector(step.mark);
      if (!el && ++tries < 30) return;
      clearInterval(t);
      if (el && el.getBoundingClientRect().top > window.innerHeight / 2) el.scrollIntoView({ block: 'start' });
    }, 100);
    return () => clearInterval(t);
  }, [n]);
  return (
    <>
    {/* Dark only while the marked part is there, so a visitor who opens another page sees all of it. */}
    {step && <style>{`.app:has(${step.mark}) .guide-dim { opacity: 1; } ${step.mark} { z-index: 43; scroll-margin-top: 80px; } ${step.mark}:not(.chat-drawer) { position: relative; }`}</style>}
    <div className="guide-dim" />
    <aside className="guide" aria-label="Guide to the demo">
      <div className="guide-progress" aria-hidden="true">{STEPS.map((s, i) => <i key={s.title} className={i <= n ? 'on' : ''} />)}</div>
      <div className="guide-text" key={n} aria-live="polite">
        <span className="page-icon" aria-hidden="true">{!step ? <svg viewBox="8 8 48 44" fill="currentColor"><rect x="8" y="8" width="48" height="8" /><rect x="16" y="20" width="32" height="8" /><rect x="28" y="32" width="8" height="8" /><rect x="28" y="44" width="8" height="8" /></svg> : step.mark === '.chat-drawer' ? '✦' : icons[step.tab]}</span>
        {step && <small>{n + 1} of {STEPS.length}</small>}
        <h2>{step ? step.title : 'Use it with your own money'}</h2>
        <p>{step ? step.text : 'Keel is free and keeps your data on your own computer. Or stay and look around: you can change anything here.'}</p>
      </div>
      <div className="guide-actions">
        <button className="link" onClick={onClose}>{step ? 'Close' : 'Look around'}</button>
        {n > 0 && <button onClick={() => setN(n - 1)}>Back</button>}
        {step ? <button className="primary" onClick={() => setN(n + 1)}>Next</button> : <a className="guide-install" href="/#install">Install Keel</a>}
      </div>
    </aside>
    </>
  );
}
