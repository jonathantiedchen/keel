// Turns the Markdown in docs/ into the website's pages in site/docs/. Run it with `npm run docs`; docs/build.test.ts checks the result.
// shortcut: reads only the Markdown these pages use and stops at anything else; take a Markdown package if they need more.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';

const NAV: [string, string[]][] = [
  ['Get started', ['README', 'install', 'first-steps', 'update']],
  ['Connect your money', ['banks', 'brokers', 'files', 'other-assets']],
  ['Use Keel', ['overview', 'transactions', 'budget', 'goals', 'holdings', 'plan', 'insights', 'ai']],
  ['Your data', ['security', 'backups']],
  ['Help', ['faq', 'troubleshooting', 'how-it-works']],
];
const DOCS = new URL('./', import.meta.url), SITE = new URL('../site/', import.meta.url);
const HOME = 'https://keel-finances.vercel.app';
const GITHUB = 'https://github.com/jonathantiedchen/keel/blob/main/';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** GitHub's anchors, so a link works there and here. */
export const slug = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replace(/ /g, '-');
const file = (page: string) => (page === 'README' ? 'index' : page);
const PAGES = NAV.flatMap(([, pages]) => pages);

function href(to: string): string {
  if (/^https?:/.test(to) || to.startsWith('#')) return to;
  const [path, hash = ''] = to.split('#') as [string, string?], page = path.replace(/\.md$/, '');
  if (PAGES.includes(page)) return `/docs/${page === 'README' ? '' : `${page}.html`}${hash && `#${hash}`}`;
  if (path.startsWith('../site/')) return path.slice('../site'.length);
  const repo = path.startsWith('../') ? path.slice(3) : `docs/${path}`;
  if (!existsSync(new URL(`../${repo}`, import.meta.url))) throw new Error(`Link to a missing file: ${to}`);
  return GITHUB + repo + (hash && `#${hash}`);
}

function inline(text: string): string {
  const code: string[] = [];
  return esc(text.replace(/`([^`]+)`/g, (_, c: string) => `\u0000${code.push(c) - 1}\u0000`))
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, to: string) => `<a href="${href(to)}">${label}</a>`)
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/\u0000(\d+)\u0000/g, (_, i: string) => `<code>${esc(code[Number(i)]!)}</code>`)
    .replace(/(\w)'(\w)/g, '$1’$2');
}

/** Width and height from a WebP file's header, so the page does not jump while pictures load. */
function webpSize(src: string): string {
  const b = readFileSync(new URL(`.${src}`, SITE)), kind = b.toString('latin1', 12, 16);
  const [w, h] = kind === 'VP8X' ? [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1]
    : kind === 'VP8L' ? [(b.readUInt32LE(21) & 0x3fff) + 1, ((b.readUInt32LE(21) >> 14) & 0x3fff) + 1]
    : [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  return `width="${w}" height="${h}"`;
}

export function render(md: string): { html: string; headings: { id: string; text: string }[] } {
  const lines = md.split('\n'), out: string[] = [], headings: { id: string; text: string }[] = [];
  const special = /^(#{1,3} |```|\||- |\d+\. |!\[|<!--)/;
  /** The text of a list item or paragraph, joined with the lines it continues on. */
  const block = (i: number): [string, number] => {
    const text = [lines[i]!.trim()];
    while (lines[i + 1]?.trim() && !special.test(lines[i + 1]!.trimStart())) text.push(lines[++i]!.trim());
    return [text.join(' '), i + 1];
  };
  for (let i = 0; i < lines.length;) {
    const line = lines[i]!;
    let m: RegExpExecArray | null;
    if (!line.trim()) i++;
    else if ((m = /^(#{1,3}) (.+)$/.exec(line))) {
      const level = m[1]!.length, id = slug(m[2]!);
      if (level === 2) headings.push({ id, text: inline(m[2]!) });
      out.push(level === 1 ? `<h1>${inline(m[2]!)}</h1>` : `<h${level} id="${id}">${inline(m[2]!)}</h${level}>`);
      i++;
    } else if (line.startsWith('```')) {
      const end = lines.indexOf('```', i + 1);
      if (end < 0) throw new Error('A code block does not end');
      out.push(`<div class="cmd"><pre tabindex="0"><code>${esc(lines.slice(i + 1, end).join('\n'))}</code></pre></div>`);
      i = end + 1;
    } else if (line.startsWith('|')) {
      const rows: string[][] = [];
      for (; lines[i]?.startsWith('|'); i++) rows.push(lines[i]!.slice(1, -1).split('|').map((c) => inline(c.trim())));
      const [head, , ...body] = rows;
      out.push(head!.length === 2
        ? `<dl class="rows">${body.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>`
        : `<div class="table-scroll" tabindex="0"><table><thead><tr>${head!.map((c) => `<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c, n) => `<td data-label="${head![n]}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
    } else if ((m = /^(- |\d+\. )/.exec(line))) {
      const items: string[] = [], bullet = m[1] === '- ', mark = bullet ? /^- / : /^\d+\. /;
      while (mark.test(lines[i] ?? '')) { const [text, next] = block(i); items.push(`<li>${inline(text.replace(mark, ''))}</li>`); i = next; }
      out.push(bullet ? `<ul class="dots">${items.join('')}</ul>` : `<ol class="nums">${items.join('')}</ol>`);
    } else if ((m = /^!\[([^\]]+)\]\(([^)]+)\)$/.exec(line))) {
      const src = href(m[2]!);
      const phone = src.replace('.webp', '-phone.webp');
      out.push(`<picture><source media="(max-width: 640px)" srcset="${phone}" ${webpSize(phone)}><img class="screen" loading="lazy" src="${src}" ${webpSize(src)} alt="${esc(m[1]!)}"></picture>`);
      i++;
    } else if ((m = /^<!-- figure: (\w+) -->$/.exec(line))) { out.push(FIGURES[m[1]!]!); i++; }
    else if (special.test(line) || /^[>+<]|^\s/.test(line)) throw new Error(`Not understood: ${line}`);
    else { const [text, next] = block(i); out.push(`<p>${inline(text)}</p>`); i = next; }
  }
  return { html: out.join('\n'), headings };
}

const FIGURES: Record<string, string> = {
  system: `<figure class="system" aria-label="What runs on your computer and what it talks to">
  <div class="mine"><b class="where">Your computer</b>
    <div class="chain">
      <div><b>Your browser</b><span>The app’s pages, at 127.0.0.1:4319</span></div>
      <div class="hub"><b>Keel</b><span>One Node.js program: web server, connectors, all the sums</span></div>
      <div><b>keel.db</b><span>The encrypted ledger. Its key is in the keychain</span></div>
    </div>
  </div>
  <div class="theirs"><b class="where">Outside, only what you use</b>
    <ul><li>Enable Banking</li><li>Parqet, brokers, exchanges</li><li>Prices and exchange rates</li><li>Your AI provider</li></ul>
  </div>
</figure>`,
  blocked: `<figure class="first-start">
  <div><div class="mac alert" role="img" aria-label="A window that says Keel was not opened, with the buttons Done and Move to Trash. Click Done.">
    <b>“Keel” Not Opened</b><span>Apple could not verify “Keel” is free of malware.</span>
    <i class="hit">Done</i><i>Move to Trash</i>
  </div><p>First, click <b>Done</b>.</p></div>
  <div><div class="mac" role="img" aria-label="System Settings, Privacy and Security: Keel was blocked to protect your Mac, with the button Open Anyway. Click it.">
    <b>Privacy &amp; Security</b><span class="row"><span>“Keel” was blocked to protect your Mac.</span><i class="hit">Open Anyway</i></span>
  </div><p>Then, in System Settings, click <b>Open Anyway</b>.</p></div>
  <figcaption>The words differ a little between versions of macOS.</figcaption>
</figure>`,
};

/** Every page a search engine should know. */
export const sitemap = () => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['/', '/tour.html', '/compare.html', '/demo/', ...PAGES.map((p) => href(`${p}.md`))].map((u) => `  <url><loc>${HOME}${u}</loc></url>`).join('\n')}\n</urlset>\n`;

/** Every page as [file name, HTML]. The menu on top and the footer come from compare.html, so there is one place to change them. */
export function build(): Map<string, string> {
  const from = readFileSync(new URL('compare.html', SITE), 'utf8');
  const part = (start: string, end: string) => from.slice(from.indexOf(start), from.indexOf(end) + end.length)
    .replace(/(href|src)="(?!https?:|#|\/)(?:\.\/)?([^"]*)"/g, '$1="/$2"').replace(' aria-current="page"', '').replace('href="/docs/"', 'href="/docs/" aria-current="page"');
  const top = part('<header', '</header>'), foot = part('<footer', '</footer>').replace(' aria-current="page"', '');
  const sources = new Map(PAGES.map((p) => [p, readFileSync(new URL(`${p}.md`, DOCS), 'utf8')]));
  const title = (p: string) => inline(/^# (.+)$/m.exec(sources.get(p)!)![1]!);
  const url = (p: string) => href(`${p}.md`);
  return new Map(PAGES.map((p, n) => {
    const { html: plain, headings } = render(sources.get(p)!);
    // Each question opens on its own, so the page stays short.
    const html = p !== 'faq' ? plain : plain.replace(/<h3 (id="[^"]+")>(.+?)<\/h3>\n([^]+?)(?=\n<h[23]|$)/g, '<details $1><summary>$2</summary>$3</details>');
    const about = /^# .+\n\n([^\n]+(?:\n[^\n]+)*)/.exec(sources.get(p)!)![1]!.replace(/\s+/g, ' ').replace(/[*`]|\]\([^)]+\)|\[/g, '');
    const short = esc(about.length > 200 ? `${about.slice(0, 197).replace(/\s\S*$/, '')}…` : about);
    const menu = NAV.map(([group, pages]) => `<li><b>${group}</b><ul>${pages.map((x) => `<li><a href="${url(x)}"${x === p ? ' aria-current="page"' : ''}>${title(x)}</a>${x === p && headings.length > 1 ? `<ul class="here">${headings.map((h) => `<li><a href="#${h.id}">${h.text}</a></li>`).join('')}</ul>` : ''}</li>`).join('')}</ul></li>`).join('\n        ');
    const step = (x: string | undefined, label: string) => (x ? `<a href="${url(x)}"><span>${label}</span>${title(x)}</a>` : '<span></span>');
    return [`${file(p)}.html`, `<!doctype html>
<!-- Made from docs/${p}.md by docs/build.ts. Change that file, then run: npm run docs -->
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title(p)} · Keel docs</title>
  <meta name="description" content="${short}">
  <meta property="og:title" content="${title(p)} · Keel docs">
  <meta property="og:description" content="${short}">
  <meta property="og:image" content="${HOME}/img/social.jpg">
  <meta property="og:url" content="${HOME}${url(p)}">
  <link rel="canonical" href="${HOME}${url(p)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="theme-color" content="#060d18">
  <link rel="icon" type="image/svg+xml" href="/favicon.svg">
  <link rel="preload" href="/fonts/geist-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/style.css">
</head>
<body>
<a class="skip" href="#content">Skip to content</a>
${top}
<main class="page how docs">
  <div class="wrap manual">
    <nav class="toc" aria-label="Documentation"><details open><summary>All pages</summary>
      <ul>
        ${menu}
      </ul></details></nav>
    <article class="text" id="content">
${html}
<nav class="turn-page" aria-label="Previous and next page">${step(PAGES[n - 1], 'Before')}${step(PAGES[n + 1], 'Next')}</nav>
<p class="note"><a href="${GITHUB}docs/${p}.md">This page on GitHub</a>. Something wrong or missing? <a href="https://github.com/jonathantiedchen/keel/issues">Tell us</a>.</p>
    </article>
  </div>
</main>
${foot}
<script src="/docs.js"></script>
</body>
</html>
`];
  }));
}

if (import.meta.main) {
  const out = new URL('docs/', SITE), pages = build();
  mkdirSync(out, { recursive: true });
  for (const old of readdirSync(out)) if (!pages.has(old)) rmSync(new URL(old, out));
  for (const [name, html] of pages) writeFileSync(new URL(name, out), html);
  writeFileSync(new URL('sitemap.xml', SITE), sitemap());
  console.log(`${pages.size} pages written to site/docs/`);
}
