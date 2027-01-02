import('./keel.ts').then((keel) => { keel.start(); return import('../main.tsx'); }).catch((e) => {
  console.error(e);
  const old = typeof WebAssembly === 'undefined' || typeof BigInt === 'undefined', root = document.querySelector('#root')!, p = document.createElement('p'), again = document.createElement('button');
  p.textContent = old ? 'The demo could not start in this browser. A newer browser should do it.' : 'The demo did not load completely. Check your connection and try again.';
  again.textContent = 'Try again';
  again.onclick = () => location.reload();
  root.className = 'demo-failed';
  root.replaceChildren(p, ...(old ? [] : [again]));
});
