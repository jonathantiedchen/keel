// Why Keel: draws the month as one stream that grows and branches as you scroll, plays graphics when they come into view, and runs the two "Yes" buttons.
(() => {
  document.documentElement.classList.add('js');
  const flow = document.querySelector('.flow'), svg = flow.querySelector('.river');
  const rows = [...flow.querySelectorAll('.stream li')], intro = flow.querySelector('.opening p');
  // From left to right: share of the €4,200, the row where it leaves, its colour.
  const GROUPS = [[450, 4, '#8fbccb'], [1000, 3, '#8fbd9f'], [2750, 1, '#d9b086']], ALL = 4200, BLUE = '#7f96c6', DEEP = '#33507f';
  const still = matchMedia('(prefers-reduced-motion: reduce)'), clamp = (v) => Math.max(0, Math.min(1, v));
  let plan, now, last, frame; // plan: the measured drawing, now: how far down it has grown

  // A worn, painted surface like the logo on the home page: fine grain over soft patches, as a tile that repeats without seams.
  const paint = document.createElement('canvas');
  (() => {
    const S = paint.width = paint.height = 768, c = paint.getContext('2d'), img = c.createImageData(S, S), sum = new Float32Array(S * S);
    for (const [cells, much] of [[5, 0.4], [14, 0.2], [384, 0.7]]) {
      const v = Float32Array.from({ length: cells * cells }, () => Math.random() - 0.5), ease = (f) => f * f * (3 - 2 * f);
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const u = x * cells / S, w = y * cells / S, a = u | 0, b = w | 0, fx = ease(u - a), fy = ease(w - b), a1 = (a + 1) % cells, b1 = (b + 1) % cells;
        sum[y * S + x] += much * ((v[b * cells + a] * (1 - fx) + v[b * cells + a1] * fx) * (1 - fy) + (v[b1 * cells + a] * (1 - fx) + v[b1 * cells + a1] * fx) * fy);
      }
    }
    sum.forEach((s, i) => { img.data.set(s > 0 ? [255, 250, 238, s * 75] : [6, 14, 30, -s * 105], i * 4); });
    c.putImageData(img, 0, 0);
  })();
  const tile = paint.toDataURL();

  function draw() {
    const box = flow.getBoundingClientRect(), W = box.width, small = W < 600;
    const at = (el) => { const r = el.getBoundingClientRect(); return { l: r.left - box.left, t: r.top - box.top, b: r.bottom - box.top, c: (r.top + r.bottom) / 2 - box.top }; };
    const row = rows.map(at), end = row[0].l - (small ? 14 : 30);
    const T = small ? 40 : 2 * Math.round(Math.min(48, W * 0.041)), L = small ? 0 : Math.round(Math.min(200, W * 0.19)), K = 0.62; // width of the stream, reach of its bends, how softly they begin
    const from = small ? row[0].t - 24 : -170, clear = 260, x0 = Math.round(W * 0.96) - T / 2, y0 = Math.round(at(intro).b) + 48 + T / 2, turn = small ? Math.round(row[0].t) + 20 : y0 + L;
    // Down from the top right, across to the left, down again.
    const way = small ? `M${T / 2} ${from}V${turn}` : `M${x0} ${from}V${y0 - L}C${x0} ${y0 - L + K * L} ${x0 - L + K * L} ${y0} ${x0 - L} ${y0}H${T / 2 + L}C${T / 2 + L - K * L} ${y0} ${T / 2} ${turn - K * L} ${T / 2} ${turn}`;
    const stop = (y, c, o = 1) => `<stop offset="${(y - from) / (box.height - from)}" stop-color="${c}" stop-opacity="${o}"/>`;
    const fade = (id, stops) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${from}" y2="${box.height}">${stops}</linearGradient>`;
    let defs = `<pattern id="paint" width="384" height="384" patternUnits="userSpaceOnUse"><image href="${tile}" width="384" height="384"/></pattern><mask id="thin" maskUnits="userSpaceOnUse" x="0" y="${from}" width="${W}" height="${box.height - from}"><rect y="${from}" width="${W}" height="${box.height - from}" fill="url(#gm)"/></mask>` + fade('gm', stop(small ? from : 0, '#fff', 0) + stop(small ? turn : clear * 0.6, '#fff')) + fade('g', stop(small ? from : 0, DEEP, 0) + (small ? '' : stop(clear * 0.6, DEEP)) + stop(small ? turn : y0 - L, BLUE)), ends = '', left = 0, sofar = 0;
    const bands = [[way, 'g', T]];
    const grow = [{ first: true }];
    GROUPS.forEach(([sum, r, colour], g) => {
      const w = Math.round(T * (sofar += sum) / ALL) - left, o = left + w / 2, c = Math.round(row[r].c), bend = (small ? 14 : 44) + w / 2, leave = c - bend; left += w;
      const on = `V${leave}C${o} ${leave + K * bend} ${o + bend - K * bend} ${c} ${o + bend} ${c}H${end}`;
      defs += fade('g' + g, stop(Math.max(turn, row[r].t - 60), BLUE) + stop(c, colour));
      bands.push([`M${o} ${turn}${on}`, 'g' + g, w]);
      grow.push({ leave, c });
    });
    // Rows without a branch of their own point at the stream beside them.
    [[0, ALL], [2, 1450]].forEach(([r, sum]) => { ends += `<g data-row="${r}"><path class="leader" d="M${T * sum / ALL + 12} ${row[r].c}H${end}"/><circle cx="${end + 2}" cy="${row[r].c}" r="3.5" fill="${r ? '#e8edeb' : BLUE}"/></g>`; });
    // Each band is painted in colour and grain, and in two pieces: the solid part, and the growing tip, which a small mask fades out.
    const piece = ([d, colour, w], k) => `<path d="${d}" stroke="url(#${colour})" stroke-width="${w}"/><path d="${d}" stroke="url(#paint)" stroke-width="${w}"${k ? '' : ' mask="url(#thin)"'}/>`;
    svg.innerHTML = `<defs>${defs}</defs>` + bands.map((band, k) => `<mask id="m${k}" maskUnits="userSpaceOnUse"><rect fill="url(#t${k})"/></mask>
      <linearGradient id="t${k}" gradientUnits="userSpaceOnUse">${[[0, 1], [0.2, 0.96], [0.5, 0.54], [0.8, 0.12], [1, 0]].map(([o, a]) => `<stop offset="${o}" stop-color="#fff" stop-opacity="${a}"/>`).join('')}</linearGradient>
      <g class="solid">${piece(band, k)}</g><g mask="url(#m${k})">${piece(band, k)}</g>`).join('') + ends;
    svg.querySelectorAll('.solid').forEach((el, k) => {
      const g = grow[k]; g.solid = el.style; g.tip = el.nextElementSibling.style; g.el = el.firstChild; g.w = bands[k][2];
      g.len = g.el.getTotalLength(); g.branch = g.len - (g.leave - turn);
      g.fade = svg.querySelector(`#t${k}`); g.around = [svg.querySelector(`#m${k}`), svg.querySelector(`#m${k} rect`)];
    });
    const across = grow[0].len, load = innerHeight * 0.72 - box.top - scrollY, open = Math.max(row[0].t, load + 160), full = row[4].c + 70;
    plan = { soft: small ? 34 : 110, grow, turn, across, row, marks: [...svg.querySelectorAll('[data-row]')],
      // Where the growing edge is for a given scroll: [height in the drawing, length grown]. The first step plays on load.
      keys: [[load - 420, 0], [load, across * 0.5], [open, across + Math.max(0, row[0].t - turn)], [Math.max(full, open + 300), across + full - turn]] };
    now ??= plan.keys[0][0];
    last = 0; wake();
  }

  function step(time) {
    const want = still.matches ? Infinity : innerHeight * 0.72 - flow.getBoundingClientRect().top, { keys, grow, turn, across, row, soft } = plan;
    const top = keys[3][0], goal = Math.min(want, top);
    now = still.matches ? top : now + (goal - now) * (1 - Math.exp(-Math.min(50, last ? time - last : 16) / 220));
    if (Math.abs(goal - now) < 0.5) now = goal;
    last = time;
    const k = now < keys[1][0] ? 0 : now < keys[2][0] ? 1 : 2, [a, from] = keys[k], [b, to] = keys[k + 1];
    const grown = from + (to - from) * clamp((now - a) / (b - a)), y = turn + grown - across;
    for (const g of grow) {
      // The stream fades on past its own end, where the branches take over.
      const b = g.first ? 0 : clamp((y - g.leave) / (g.c + 60 - g.leave)), d = g.first ? Math.min(grown, g.len + soft) : Math.max(0, Math.min(y, g.leave) - turn) + g.branch * b;
      if (d === g.d) continue;
      g.d = d;
      const tail = d - soft * (1 - 0.45 * b), spot = (s) => { const p = g.el.getPointAtLength(clamp(s / g.len) * g.len); return [p.x, p.y + Math.min(0, s) + Math.max(0, s - g.len)]; };
      const [x1, y1] = spot(tail), [x2, y2] = spot(d), start = Math.max(0, tail);
      const set = (el, values) => { for (const name in values) el.setAttribute(name, values[name]); }, pad = g.w;
      set(g.fade, { x1, y1, x2, y2 });
      for (const el of g.around) set(el, { x: Math.min(x1, x2) - pad, y: Math.min(y1, y2) - pad, width: Math.abs(x2 - x1) + 2 * pad, height: Math.abs(y2 - y1) + 2 * pad });
      g.solid.strokeDasharray = `${start} ${g.len + 1}`;
      g.tip.strokeDasharray = `0 ${Math.max(0, start - 0.5)} ${d - start + 0.5} ${g.len + soft}`;
    }
    const there = (r) => grown >= across && y >= row[r].c + (r === 0 || r === 2 ? 0 : 58);
    rows.forEach((el, r) => el.classList.toggle('there', there(r)));
    plan.marks.forEach((el) => el.classList.toggle('there', there(+el.dataset.row)));
    frame = now === goal ? 0 : requestAnimationFrame(step);
  }
  function wake() { if (plan && !frame) { last = 0; frame = requestAnimationFrame(step); } }
  addEventListener('scroll', wake, { passive: true });
  still.addEventListener('change', wake);
  new ResizeObserver(draw).observe(flow);

  const seen = new IntersectionObserver((list) => list.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); seen.unobserve(e.target); } }), { threshold: 0.35 });
  document.querySelectorAll('.sort, .dials, .act').forEach((el) => seen.observe(el));

  document.querySelectorAll('.yes').forEach((b) => {
    const says = b.parentElement.querySelector('p'), before = says.textContent;
    says.setAttribute('aria-live', 'polite');
    b.onclick = () => {
      const done = b.closest('.act').classList.toggle('done');
      says.textContent = done ? says.dataset.after : before;
      b.textContent = done ? 'Undo' : 'Yes, do it';
      if (!still.matches) says.animate([{ opacity: 0 }, {}], { duration: 500 });
    };
  });
})();
