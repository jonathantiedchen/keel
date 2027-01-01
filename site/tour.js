// Each stop is a list of parts with a picture. Beside the list there is room for one picture, so exactly one part is open.
// On a narrow screen a part opens and closes on its own: closing another one above it would move the page under your finger.
{
  const wide = matchMedia('(min-width: 1001px)'), stops = [...document.querySelectorAll('.stop')];
  const arrange = () => stops.forEach((stop) => {
    const parts = [...stop.querySelectorAll('details')], now = parts.find((d) => d.open) ?? parts[0];
    parts.forEach((d) => { if (wide.matches) { d.open = d === now; d.name = stop.id; } else d.removeAttribute('name'); });
  });
  arrange(); wide.addEventListener('change', arrange);
  stops.forEach((stop) => {
    stop.addEventListener('click', (e) => { if (wide.matches && e.target.closest('summary')?.parentElement.open) e.preventDefault(); });
    // Fetch a stop's other pictures before the first click.
    stop.addEventListener('pointerover', () => stop.querySelectorAll('img').forEach((i) => { i.loading = 'eager'; }), { once: true });
  });
  const show = () => { const d = document.getElementById(location.hash.slice(1)); if (d?.matches('.stop details')) { d.open = true; d.scrollIntoView(); } };
  show(); addEventListener('hashchange', show);
}
