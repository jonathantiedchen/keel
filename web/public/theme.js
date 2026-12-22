// Sets the theme before the page paints, so it never flashes the other one. "Auto" (no choice saved) follows the system.
(function () {
  var choice = null;
  try { choice = localStorage.getItem('keel.theme'); } catch (e) { /* storage blocked: follow the system */ }
  var dark = choice === 'dark' || (choice !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
