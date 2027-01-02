// On a phone, the Mac download becomes a way to get the link onto the Mac.
if (/iPhone|iPod|Android/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) {
  for (const a of document.querySelectorAll('a.button[href$="Keel.dmg"], a.button[href$="#install"]')) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = a.className; b.textContent = 'Send to my Mac';
    b.onclick = async () => {
      const url = 'https://keel-finance.app/';
      try {
        if (navigator.share) await navigator.share({ title: 'Keel', url });
        else { await navigator.clipboard.writeText(url); b.textContent = 'Link copied'; setTimeout(() => { b.textContent = 'Send to my Mac'; }, 2000); }
      } catch (e) { if (e.name !== 'AbortError') location.href = `mailto:?subject=Keel&body=${encodeURIComponent(url)}`; }
    };
    a.replaceWith(b);
  }
}
