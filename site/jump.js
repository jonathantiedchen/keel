// The row of links under the headline stays on top and shows where you are: the last section that has passed the upper part of the window.
{
  const row = document.querySelector('.jump ul'), links = [...row.querySelectorAll('a')], parts = links.map((a) => document.getElementById(a.hash.slice(1)));
  let now;
  const mark = () => {
    const i = parts.findLastIndex((s) => s.getBoundingClientRect().top < innerHeight * 0.35);
    if (i === now) return;
    now = i;
    links.forEach((a, n) => n === i ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'));
    // On a phone the row is wider than the screen: keep the current link in view.
    const a = links[Math.max(0, i)];
    row.scrollTo({ left: a.offsetLeft - (row.clientWidth - a.offsetWidth) / 2 });
  };
  addEventListener('scroll', mark, { passive: true }); mark();
}
