import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { build, render, sitemap } from './build.ts';

const SITE = new URL('../site/', import.meta.url), ROOT = new URL('../', import.meta.url);
const read = (path: string, base = SITE) => readFileSync(new URL(path, base), 'utf8').replace(/\r\n/g, '\n');

test('site/docs is what docs/ says (npm run docs)', () => {
  const pages = build();
  assert.deepEqual(readdirSync(new URL('docs/', SITE)).sort(), [...pages.keys()].sort());
  for (const [name, html] of pages) assert.equal(read(`docs/${name}`), html.replace(/\r\n/g, '\n'), `${name} is old: run npm run docs`);
  assert.equal(read('sitemap.xml'), sitemap(), 'sitemap.xml is old: run npm run docs');
});

test('every link on the website leads to a page and a heading that exist', () => {
  const files = [...readdirSync(SITE).filter((f) => f.endsWith('.html')), ...readdirSync(new URL('docs/', SITE)).map((f) => `docs/${f}`)];
  const bad: string[] = [];
  for (const from of files) for (const [, to] of read(from).matchAll(/(?:href|src)="([^"]+)"/g)) {
    if (/^(https?|mailto):/.test(to!) || to!.startsWith('demo/')) continue; // the demo is built when the website is published
    const url = new URL(to!, `http://site/${from}`), path = url.pathname.replace(/\/$/, '/index.html').slice(1);
    if (!existsSync(new URL(path, SITE)) || (url.hash.length > 1 && !read(path).includes(`id="${url.hash.slice(1)}"`))) bad.push(`${from}: ${to}`);
  }
  assert.deepEqual(bad, []);
});

test('links from the README and other files into docs/ work', () => {
  const headings = (f: string) => read(f, ROOT).split('\n').filter((l) => /^#+ /.test(l)).map((l) => render(l.replace(/^#+/, '##')).headings[0]!.id);
  for (const from of ['README.md', 'CONTRIBUTING.md', 'CHANGELOG.md', 'PRIVACY.md', 'SECURITY.md', '.github/ISSUE_TEMPLATE/config.yml', 'src/core/db.ts'])
    for (const [, page, , hash] of read(from, ROOT).matchAll(/(docs\/[\w-]+\.md)(#([\w-]+))?/g)) {
      assert.ok(existsSync(new URL(page!, ROOT)), `${from} names ${page}`);
      if (hash) assert.ok(headings(page!).includes(hash), `${from} links to ${page}#${hash}`);
    }
});

test('Markdown becomes HTML, and nothing in it runs', () => {
  assert.equal(render('Keel\'s `a <b>` and **bold**\nin *two* lines').html, '<p>Keel’s <code>a &lt;b&gt;</code> and <b>bold</b> in <em>two</em> lines</p>');
  assert.equal(render('- one\n  more\n- two').html, '<ul class="dots"><li>one more</li><li>two</li></ul>');
  assert.equal(render('| a | b |\n|---|---|\n| 1 | 2 |').html, '<dl class="rows"><div><dt>1</dt><dd>2</dd></div></dl>');
  assert.equal(render('<script>x</script>'.replace('<', 'a <')).html.includes('<script>'), false);
  assert.throws(() => render('> quote'), /Not understood/);
  assert.throws(() => render('[x](missing.md)'), /missing file/);
});
