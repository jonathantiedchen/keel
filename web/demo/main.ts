import('./keel.ts').then((keel) => { keel.start(); return import('../main.tsx'); }).catch((e) => {
  console.error(e);
  document.querySelector('#root p')!.textContent = 'The demo could not start in this browser. A newer browser should do it.';
});
