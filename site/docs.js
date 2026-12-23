// On a phone the list of pages starts closed: the page itself comes first.
if (matchMedia('(max-width: 900px)').matches) document.querySelector('.toc details').open = false;
{
  // A long list of pages starts where you are.
  const toc = document.querySelector('.toc'), here = toc.querySelector('[aria-current]');
  if (here) toc.scrollTop = here.offsetTop - toc.offsetTop - 80;
}
// A copy button only where copying works (https or localhost).
if (navigator.clipboard) document.querySelectorAll('.cmd').forEach((el) => {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Copy';
  b.onclick = async () => { try { await navigator.clipboard.writeText(el.querySelector('code').textContent); b.textContent = 'Copied'; } catch { b.textContent = 'Not copied'; } setTimeout(() => { b.textContent = 'Copy'; }, 2000); };
  el.append(b);
});
{
  // The contents show where you are: the last heading that has passed the upper part of the window.
  const links = [...document.querySelectorAll('.here a')], parts = links.map((a) => document.getElementById(a.hash.slice(1)));
  const mark = () => { const end = innerHeight + scrollY >= document.documentElement.scrollHeight - 4; const i = end ? parts.length - 1 : parts.findLastIndex((s) => s.getBoundingClientRect().top < innerHeight * 0.3); links.forEach((a, n) => n === i ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')); };
  if (links.length) { addEventListener('scroll', mark, { passive: true }); mark(); }
}
