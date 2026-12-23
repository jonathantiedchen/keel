// The homepage's month: one line of water that grows as you scroll and branches into the rows, then the ten-year chart.
// Both are drawn with WebGL. Without it the texts, rows and numbers are still there.
(() => {
  document.documentElement.classList.add('js');
  const box = document.querySelector('.long'), $ = (s) => box.querySelector(s), $$ = (s) => [...box.querySelectorAll(s)];
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches, narrow = matchMedia('(max-width: 900px)');
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
  const euro = (n) => '€' + n.toLocaleString('en-US'), rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const say = (el, text) => { if (el.textContent !== text) el.textContent = text; };

  // The same numbers as in the HTML. BOOKINGS: amount and the category it belongs to.
  const ALL = 4200, INVESTED = [620, 180, 100, 100], SPENT = [1470, 420, 240, 180, 190, 250];
  const BOOKINGS = [[1390, 0], [58, 3], [255, 1], [35, 4], [130, 2], [80, 0], [165, 1], [155, 4], [110, 2], [40, 5], [122, 3], [210, 5]], MOVED = 3;
  const TINT = ['#ebe3cc', '#cfd3c4', '#b3c4c0', '#8fb0b6', '#6d99a8', '#547f96'].map(rgb), WATER = '#6fa3b6', DEPTH = '#1d3f54', CASH = '#b4cbd2', GREEN = '#79aaae';
  const THICK = 25, THIN = 1.7, TOP = 170; // the line at its widest and thinnest, and how far it starts above its section

  const NOISE = `
    float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
    vec3 grain(vec3 c, float dpr){ vec2 p = floor(gl_FragCoord.xy/dpr*1.5); float tone = dot(c, vec3(.3,.6,.1)); return c + (hash(p) + hash(p + 41.) - 1.)*(.03 + .11*sqrt(tone)*(1. - .55*tone)); }`;
  /** A WebGL program on a canvas. fields: its attributes with their sizes, names: its uniforms. Undefined if the browser can't. */
  function paint(canvas, vertex, fragment, fields, names) {
    const gl = canvas.getContext('webgl', { antialias: false }); if (!gl) return;
    const p = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, 'precision highp float;' + NOISE + fragment]]) { const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s); gl.attachShader(p, s); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return console.error(gl.getProgramInfoLog(p));
    gl.useProgram(p); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const per = Object.values(fields).reduce((a, b) => a + b); let at = 0;
    for (const [name, n] of Object.entries(fields)) { const l = gl.getAttribLocation(p, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, per * 4, at * 4); at += n; }
    return { gl, per, u: Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(p, n)])) };
  }

  /* ---------- The line ---------- */
  const canvas = $('canvas'), water = paint(canvas,
    `attribute vec2 at, way; attribute float wide, seed; attribute vec4 tint; uniform vec2 size; uniform float top; varying vec2 w; varying float h, y, sd; varying vec4 c;
    void main(){ w = way; h = wide; c = tint; sd = seed; y = at.y; gl_Position = vec4(at.x/size.x*2. - 1., 1. - (at.y - top)/size.y*2., 0., 1.); }`,
    `varying vec2 w; varying float h, y, sd; varying vec4 c; uniform float reach, t, dpr;
    void main(){
      float big = smoothstep(1.5, 7., h), run = w.y + sd*170.;
      // The banks are never quite straight.
      float bank = 1. + big*(.34*(noise(vec2(run*.011, t*.12 + sd)) - .5) + .20*(noise(vec2(run*.034, w.x > 0. ? 9. : 3.)) - .5));
      float e = h*bank, soft = mix(.75, min(h*.42, 4.), big), d = abs(w.x), a = 1. - smoothstep(e - soft, e + soft, d);
      // Water in a stream runs lengthwise: long soft currents that bend each other, and a finer one on top.
      float across = w.x*.11, along = run*.0085 - t*.10; vec2 pull = vec2(noise(vec2(across*.7 + 5., along*.8)), noise(vec2(across*.6 + 21., along*.9 + 7.))) - .5;
      float broad = noise(vec2(across + pull.x*2.6, along + pull.y*1.4)), slim = noise(vec2(across*2.7 + pull.x*5., along*2.1 + pull.y*2. + 13.));
      float play = clamp((broad*.68 + slim*.32 - .5)*1.75 + .5, 0., 1.);
      vec3 col = mix(c.rgb*vec3(.20,.27,.34), mix(c.rgb, vec3(.80,.89,.88), .10), smoothstep(.04, 1.04, play)); // troughs and crests
      col += vec3(.92,.88,.76)*.15*smoothstep(.66, 1., play)*(1. - .7*d/max(e, 1.)); // the lamp on the crests
      col *= 1. - .30*smoothstep(.35, 1., d/max(e, .1)); // deeper water at the banks
      col = grain(mix(c.rgb*(.82 + .25*play), col, big), dpr);
      a *= c.a * smoothstep(0., 150., reach - w.y + 46.*(noise(vec2(w.x*.09, run*.03)) - .5)) * smoothstep(-70., 130., y);
      gl_FragColor = vec4(clamp(col, 0., 1.)*a, a); }`,
    { at: 2, way: 2, wide: 1, tint: 4, seed: 1 }, ['size', 'top', 'reach', 't', 'dpr']);

  let stems = [], strands = [], W, H, tall = 0, shift = -1e9, moved = 0, place, watch = [];
  let now = -400, last = 0, frame = 0, seen = false; // now: the height on the page the line has grown to

  /** Points along a chain of curves: start, then [control, control, end], or [end] for a straight piece. */
  function trace(start, ...parts) {
    const out = [start]; let p = start;
    for (const part of parts) {
      const [a, b, e] = part.length > 1 ? part : [p, part[0], part[0]], n = Math.ceil(Math.hypot(e[0] - p[0], e[1] - p[1]) / 7) + 2;
      for (let i = 1; i <= n; i++) { const t = i / n, u = 1 - t, k = part.length > 1 ? [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t] : [u, 0, 0, t]; out.push([0, 1].map((c) => k[0] * p[c] + k[1] * a[c] + k[2] * b[c] + k[3] * e[c])); }
      p = e;
    }
    return out;
  }
  /** Colours along a way: [position, colour, opacity]; in between they blend. */
  function ramp(stops) {
    const s = stops.map(([o, c, a = 1]) => [o, ...(typeof c === 'string' ? rgb(c) : c), a]);
    return (o) => { const i = s.findIndex((q) => q[0] >= o); if (i < 0) return s.at(-1).slice(1); if (!i) return s[0].slice(1); const a = s[i - 1], b = s[i], k = (o - a[0]) / (b[0] - a[0]); return [1, 2, 3, 4].map((j) => a[j] + (b[j] - a[j]) * k); };
  }
  /** A piece of the line. w: width as a function of (y, share of the way), tint: colour as a function of (x, y).
      marks: how far it has grown at which page height, as [page height, height on the line], [.., 'start'] or [.., 'end']. */
  function ribbon(pts, w, tint, marks, seed) {
    let s = 0; const n = pts.length, way = pts.map((p, i) => i ? s += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), mesh = [], ys = pts.map((p) => p[1]);
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, half = w(p[1], i / (n - 1)) / 2, out = half * 1.35 + 4;
      const nx = -(b[1] - a[1]) / l * out, ny = (b[0] - a[0]) / l * out, c = tint(p[0], p[1]);
      mesh.push(p[0] + nx, p[1] + ny, out, way[i], half, ...c, seed, p[0] - nx, p[1] - ny, -out, way[i], half, ...c, seed);
    });
    return { mesh, count: n * 2, low: Math.min(...ys) - 40, high: Math.max(...ys) + 40, marks: marks.map(([at, y]) => [at, y === 'end' ? s + 180 : y === 'start' ? 0 : way[Math.max(0, ys.findIndex((v) => v >= y))]]) };
  }
  function grown({ marks }) {
    if (now <= marks[0][0]) return 0;
    for (let i = 1; i < marks.length; i++) { const [a, p] = marks[i - 1], [b, q] = marks[i]; if (now < b) return p + (q - p) * (now - a) / (b - a); }
    return marks.at(-1)[1];
  }
  function upload() {
    if (!water) return; let first = 0; const all = [...stems, ...strands];
    for (const r of all) { r.first = first; first += r.count; }
    const data = new Float32Array(first * water.per); all.forEach((r) => data.set(r.mesh, r.first * water.per)); water.gl.bufferData(water.gl.ARRAY_BUFFER, data, water.gl.DYNAMIC_DRAW);
  }
  // The canvas is two screens tall and moves on in steps, so it scrolls with the page and never lags behind.
  function draw() {
    if (!water || !W) return; const { gl, u } = water, view = -box.getBoundingClientRect().top; let want = shift;
    if (view < shift + 40 || view + innerHeight > shift + tall - 40) want = clamp(view - (tall - innerHeight) / 2, -TOP, Math.max(-TOP, H - TOP - tall));
    if (want !== shift) { shift = Math.round(want); canvas.style.top = shift + 'px'; }
    gl.clear(gl.COLOR_BUFFER_BIT); gl.uniform1f(u.top, shift); gl.uniform1f(u.t, still ? 20 : 20 + performance.now() / 1000);
    for (const r of [...stems, ...strands]) { const reach = grown(r); if (reach > 0 && r.low < shift + tall && r.high > shift) { gl.uniform1f(u.reach, reach); gl.drawArrays(gl.TRIANGLE_STRIP, r.first, r.count); } }
  }

  /** Wide screens: from each booking to the category it belongs to. */
  function sort() {
    if (!place) return; const { T, left, right, raw, rows, start } = place, w = BOOKINGS.map(([n]) => T * n / ALL), at = rows.map((y, k) => y - T * SPENT[k] / ALL / 2);
    const spot = BOOKINGS.map(([, k], i) => { if (i === MOVED) return 0; at[k] += w[i]; return at[k] - w[i] / 2; }), old = at[4] + w[MOVED] / 2;
    spot[MOVED] = old + (at[5] + w[MOVED] / 2 - old) * moved;
    strands = BOOKINGS.map(([, k], i) => {
      const m = (left + right) / 2, c = i === MOVED ? TINT[4].map((v, j) => v + (TINT[5][j] - v) * moved) : TINT[k], tint = ramp([[0, c, 0], [.3, c], [.72, c], [1, c, 0]]);
      return ribbon(trace([left, raw[i]], [[m, raw[i]], [m, spot[i]], [right, spot[i]]]), () => Math.max(THIN, w[i]), (x) => tint((x - left) / (right - left)), [[start + i * 10, 'start'], [start + 120 + i * 10, 'end']], i);
    });
    upload();
  }
  /** A branch leaves the line inside it, bends once and arrives level with its row. */
  function branch(x, from, e, y, w, c0, c1, at, seed) {
    const far = e - x, len = Math.abs(far), soft = Math.min(.16, 34 / len), tint = ramp([[0, c0, 0], [soft * .5, c0, .8], [soft, c0], [.55, c1], [1 - Math.min(.4, 30 / len), c1], [1, c1, 0]]); w = Math.max(THIN, w);
    stems.push(ribbon(trace([x, from], [[x, from + (y - from) * .8], [x + far * .3, y], [e, y]]), (_, t) => w * smooth(t / .3), (px) => tint((px - x) / far), [[at, 'start'], [at + 140, 'end']], seed));
  }

  function build() {
    const o = box.getBoundingClientRect(), y = (el) => { const r = el.getBoundingClientRect(); return { t: r.top - o.top, b: r.bottom - o.top, c: (r.top + r.bottom) / 2 - o.top }; }, mids = (s) => $$(s).map((el) => y(el).c);
    if (!o.width) return; // a tab opened in the background may have no size yet
    W = Math.floor(o.width); H = y($('#cash')).b + TOP + 40; tall = Math.min(H, innerHeight * 2); shift = -1e9; stems = []; strands = []; place = undefined;
    const S = Math.min(2, devicePixelRatio, Math.sqrt(5e6 / (W * tall))); canvas.width = Math.round(W * S); canvas.height = Math.round(tall * S); Object.assign(canvas.style, { width: W + 'px', height: tall + 'px' });
    if (water) { const { gl, u } = water; gl.viewport(0, 0, canvas.width, canvas.height); gl.uniform2f(u.size, W, tall); gl.uniform1f(u.dpr, S); }
    (narrow.matches ? besideText : acrossPage)(y, mids);
    upload(); sort();
    watch = $$('.sent li, .leaves li, .chat').map((el) => [el, y(el).t + 20]);
    draw(); go();
  }
  /** Phones: the line runs down the left edge and every row gets a short branch. */
  function besideText(y, mids) {
    const T = THICK * .8, rest = T * .52, cash = T * .32, rise = 34, end = parseFloat(getComputedStyle($('#in')).marginLeft) - 8;
    const spent = mids('#spent .leaves li'), into = mids('#invested .leaves li'), kept = mids('#cash .leaves li');
    const f0 = spent[0] - rise, f1 = spent.at(-1), g0 = into[0] - rise, g1 = into.at(-1), stop = kept.at(-1), len = stop + 60, down = 84, x0 = W * .8;
    const width = (v) => v < g0 - 40 ? T - (T - rest) * smooth((v - f0) / (f1 - f0)) : v < g1 + 40 ? rest - (rest - cash) * smooth((v - g0) / (g1 - g0)) : cash - (cash - 2.4) * smooth((v - kept[0] + rise) / 50);
    const middle = (v) => 3 + T / 2 + (2.5 * Math.sin(v / 118) + 1.5 * Math.sin(v / 47)) * smooth((v - 100) / 200) * smooth((stop - 60 - v) / 200);
    const pts = trace([x0, -TOP], [[x0, -20], [middle(0), -70], [middle(0), down]], [[middle(0), stop - rise]], [[middle(0), stop - 6], [middle(0) + 8, stop], [end, stop]]).map(([x, v]) => [v > down && v < stop - rise ? middle(v) : x, v]);
    const hue = ramp([[0, DEPTH], [260 / len, WATER], [(g1 + 40) / len, WATER], [(kept[0] - 100) / len, CASH], [1, CASH]]);
    stems.push(ribbon(pts, width, (x, v) => { const c = hue((v + 60) / len); if (v > stop - 8) c[3] = clamp((end - x) / 16); return c; }, [[-TOP - 40, 'start'], [down, down], [stop - rise, stop - rise], [stop + 60, 'end']], 2));
    const side = (rows, sums, colours) => rows.forEach((r, i) => branch(middle(r - rise), r - rise, end, r, T * sums[i] / ALL, WATER, colours[i], r - 40, i));
    side(spent, SPENT, TINT); side(into, INVESTED, INVESTED.map(() => GREEN)); side(kept.slice(0, 1), [300], [CASH]);
  }
  /** Wide screens: down on the left past the bookings, across the page to the investments, and back to the cash. */
  function acrossPage(y, mids) {
    const T = THICK * clamp(W / 1200, .75, 1.15), gap = parseFloat(getComputedStyle($('.fine')).columnGap), wide = (n) => T * n / ALL, rowsEnd = W / 2 + gap / 2 - 22, rowsStart = W / 2 - gap / 2 + 22;
    // The bookings sit between the line and the categories.
    const list = $('.sent'), title = $('.sent-title'), listL = W * .225, listR = listL + Math.min(232, W * .2), spent = $('#spent'), listTop = y($('#spent .leaves')).t - y(spent).t;
    list.style.left = title.style.left = listL - W / 2 - gap / 2 + 'px'; list.style.width = listR - listL + 'px'; list.style.top = listTop + 'px'; title.style.top = listTop - 44 + 'px';
    const raw = mids('.sent li'), rows = mids('#spent .leaves li'), into = mids('#invested .leaves li'), kept = mids('#cash .leaves li'), mid = (r) => (r[0] + r.at(-1)) / 2, spentY = mid(rows), intoY = mid(into), keptY = mid(kept);
    const pad = T * .75 + 12, left = pad - T / 2, right = W - pad, rise = 120, rest = T * .5, cash = T * .3, tail = T * .1, lx = Math.max(pad * .6, cash / 2 + 2), stop = kept.at(-1);
    const down = Math.min(y($('#in')).b, raw[0] - rise - 40), f0 = raw[0] - rise, f1 = f0 + (raw.at(-1) - raw[0]) * .5, g0 = into[0] - rise, g1 = g0 + (into.at(-1) - into[0]) * .5, h0 = kept[0] - rise;
    const c1 = (y(spent).b + y($('#invested')).t) / 2, y1 = Math.max(f1 + 20, c1 - 290), y2 = Math.min(c1 + 290, g0 - 10), c2 = (y($('#invested')).b + y($('#cash')).t) / 2, y3 = Math.max(g1 + 20, c2 - 290), y4 = Math.min(c2 + 290, h0 - 10);
    // It gets thinner as branches leave it.
    const width = (v) => v < c1 ? T - (T - rest) * smooth((v - f0) / (f1 - f0)) : v < c2 ? rest - (rest - cash) * smooth((v - g0) / (g1 - g0)) : cash - (cash - tail) * smooth((v - h0) / 50);
    // The long pieces bend a little, like a river.
    const calm = (v, a, b) => smooth((v - a) / 190) * smooth((b - v) / 190), swayL = (v) => 13 * Math.sin((v - down) / 125) * calm(v, down, y1), swayR = (v) => 11 * Math.sin((v - y2) / 105) * calm(v, y2, y3);
    const x0 = right - T / 2, a0 = left + rest / 2, a1 = right - rest / 2, b0 = right - cash / 2;
    const pts = trace([x0, -TOP], [[x0, Math.max(240, down * .52)], [left + T / 2, down * .16], [left + T / 2, down]], [[left + T / 2, y1]], [[a0, y1]], [[a0, c1 + 80], [a1, c1 - 80], [a1, y2]], [[a1, y3]], [[b0, y3]], [[b0, c2 + 80], [lx, c2 - 80], [lx, y4]], [[lx, h0 + 40]], [[lx, stop - rise * .2], [lx + (rowsEnd - lx) * .3, stop], [rowsEnd, stop]])
      .map(([x, v]) => v > down && v < y1 + .1 ? [left + width(v) / 2 + swayL(v), v] : v > y2 - .1 && v < y3 + .1 ? [right - width(v) / 2 + swayR(v), v] : [x, v]).filter((p, i, all) => !i || Math.hypot(p[0] - all[i - 1][0], p[1] - all[i - 1][1]) > .5);
    const marks = [[-500, 'start'], [down * .72, down], [f0 - 20, f0], [spentY - 40, f1 + 40], [Math.max(spentY + 110, y1), y1], [c1 + 170, y2], [intoY - 10, g1 + 30], [Math.max(intoY + 90, y3), y3], [c2 + 170, y4], [keptY - 40, h0 + 40], [keptY + 90, 'end']];
    for (let k = 1; k < marks.length; k++) marks[k][0] = Math.max(marks[k][0], marks[k - 1][0] + 1);
    const len = stop + 60, hue = ramp([[0, DEPTH], [320 / len, WATER], [(c2 - 160) / len, WATER], [(c2 + 160) / len, CASH], [1, CASH]]);
    stems.push(ribbon(pts, width, (x, v) => { const c = hue((v + 60) / len); if (v > stop - 30) c[3] = clamp((rowsEnd - x) / 46); return c; }, marks, 2));
    // The first branch leaves at the top, the last further down.
    let used = T; BOOKINGS.forEach(([n], k) => { const w = wide(n), v = f0 + (raw[k] - raw[0]) * .5; used -= w; branch(left + Math.max(used, rest * .6) + w / 2 - Math.min(w, 3) / 2 - 1 + swayL(v), v, listL - 12, raw[k], w, WATER, TINT[0], spentY - 190 + k * 12, k); });
    used = 0; INVESTED.forEach((n, k) => { const w = wide(n), v = g0 + (into[k] - into[0]) * .5; used += w; branch(right - rest + Math.min(used - w / 2, wide(1000)) + swayR(v), v, rowsStart, into[k], w, WATER, GREEN, intoY - 120 + k * 24, k + 3); });
    branch(lx, h0, rowsEnd, kept[0], tail, CASH, CASH, keptY - 80, 7);
    place = { T, left: listR + 8, right: rowsEnd, raw, rows, start: spentY - 80 };
  }
  // The tip follows at four fifths of the screen, so you see it grow. The texts are there first.
  function step(t) {
    const goal = still ? 1e6 : innerHeight * .8 - box.getBoundingClientRect().top;
    now = Math.max(now + (goal - now) * (1 - Math.exp(-Math.min(50, last ? t - last : 16) / 380)), goal - innerHeight * .4); if (still || Math.abs(goal - now) < .5) now = goal; last = t;
    draw(); watch.forEach(([el, v]) => el.classList.toggle('there', goal + innerHeight * .14 > v)); frame = 0;
    if (!still && (seen || now !== goal)) go();
  }
  function go() { frame ||= requestAnimationFrame(step); }
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; last = 0; go(); }).observe(box);
  addEventListener('scroll', go, { passive: true }); new ResizeObserver(build).observe(box);

  // Once the chat about Boulder Hall is on screen, the booking moves to its new category.
  new IntersectionObserver(([e], me) => {
    if (!e.isIntersecting) return; me.disconnect();
    const [from, to] = $$('#spent .leaves .sum b').slice(4), label = $$('.sent em')[MOVED];
    setTimeout(() => {
      const t0 = performance.now(); label.textContent = 'Health';
      (function tick() { const p = still ? 1 : Math.min(1, (performance.now() - t0) / 1200); moved = smooth(p); const v = Math.round(190 - 35 * moved); from.textContent = euro(v); to.textContent = euro(440 - v); sort(); draw(); if (p < 1) requestAnimationFrame(tick); })();
    }, still ? 0 : 400);
  }, { threshold: .5 }).observe($('#move'));

  /* ---------- The next ten years: the same sum as Keel's Plan page. What is invested grows, cash doesn't. ---------- */
  const next = $('#next'), pane = next.querySelector('.pane'), sheet = pane.querySelector('canvas'), ifs = { food: 0, raise: 0, car: 0 }, big = (n) => euro(Math.round(n / 1000) * 1000);
  const lake = paint(sheet,
    `attribute vec2 at; attribute vec3 level, slope; uniform vec2 size; varying vec2 p; varying vec3 l, s; void main(){ p = at; l = level; s = slope; gl_Position = vec4(at/size*2. - 1., 0., 1.); }`,
    `varying vec2 p; varying vec3 l, s; uniform vec2 size; uniform float reach, ghost, t, dpr;
    // Currents that lie along the surface above them, darker the deeper they are.
    vec3 body(float down, vec3 tint, float seed){
      vec2 q = vec2(p.x*.0075 - t*.05 + seed, down*.034); vec2 pull = vec2(noise(q*.8 + 5.), noise(q*.9 + 21.)) - .5;
      float play = clamp((noise(q + pull*2.2)*.66 + noise(q*vec2(2.3, 2.6) + pull*4. + 13.)*.34 - .5)*1.8 + .5, 0., 1.), light = .20 + .80*exp(-down/120.);
      return mix(tint*vec3(.13,.19,.25), tint*.62, smoothstep(.1, 1.05, play)*light) + tint*.55*exp(-down/5.)*(.55 + .45*play); }
    void main(){
      float wave = 1.6*(noise(vec2(p.x*.022 - t*.35, 2.)) - .5) + 1.2*(noise(vec2(p.x*.05 + t*.3, 8.)) - .5), all = l.y + wave, cash = l.x - wave;
      vec3 c = mix(body(max(all - p.y, 0.), vec3(.435,.655,.70), 0.), body(max(cash - p.y, 0.), vec3(.706,.796,.824), 40.), smoothstep(-.9, .9, cash - p.y));
      float a = smoothstep(-.9, .9, all - p.y) * smoothstep(0., 46., p.y), long_ = sqrt(1. + s.z*s.z);
      // Today's pace, as a dotted line to compare with.
      float dots = ghost*(1. - smoothstep(.2, 1.8, abs(p.y - l.z)/long_))*step(mod(p.x*long_, 9.), 3.); c = mix(c, vec3(.93,.95,.945), dots); a = max(a, dots);
      a *= smoothstep(0., min(110., size.x*.16), p.x) * (1. - smoothstep(size.x - 50., size.x, p.x)) * smoothstep(0., 130., reach - p.x);
      gl_FragColor = vec4(clamp(grain(c, dpr), 0., 1.)*a, a); }`,
    { at: 2, level: 3, slope: 3 }, ['size', 'reach', 'ghost', 't', 'dpr']);
  function years(o) {
    let grow = 40000, flat = 10000; const rate = 1.05 ** (1 / 12), out = [[grow, flat]];
    for (let m = 1; m <= 128; m++) { grow = grow * rate + 1000 + 60 * o.food + 300 * o.raise; flat += 450; if (m > 32 && m <= 40) flat -= 3125 * o.car; out.push([grow, flat]); }
    return out;
  }
  const ease = (list) => list.slice(0, 121).map((_, m) => { let g = 0, f = 0; for (let q = -6; q <= 6; q++) { const v = list[Math.max(0, m + q)]; g += v[0] / 13; f += v[1] / 13; } return [g, f]; });
  const today = years(ifs), before = ease(today), end10 = today[120][0] + today[120][1], [sum, note] = next.querySelectorAll('.sum10 b, .sum10 small'), lay = [...next.querySelectorAll('.lay p')];
  let shown = 0, on = false, near = false, tick = 0, then = 0, wide = 0, high = 0;
  function future() {
    const W = pane.clientWidth, H = pane.clientHeight; if (!W) return;
    if (W !== wide || H !== high) {
      [wide, high] = [W, H]; const S = Math.min(2, devicePixelRatio, Math.sqrt(3e6 / (W * H))); sheet.width = Math.round(W * S); sheet.height = Math.round(H * S);
      if (lake) { lake.gl.viewport(0, 0, sheet.width, sheet.height); lake.gl.uniform2f(lake.u.size, W, H); lake.gl.uniform1f(lake.u.dpr, S); }
    }
    const k = (H - (narrow.matches ? 130 : 210)) / 345000, list = years(ifs), [n1, n2] = list[120], d = Math.round((n1 + n2) / 1000) * 1000 - Math.round(end10 / 1000) * 1000;
    if (lake) {
      const levels = ease(list).map(([g, f], m) => [f * k, (g + f) * k, (before[m][0] + before[m][1]) * k]), data = [];
      levels.forEach((l, m) => { const a = levels[Math.max(0, m - 1)], b = levels[Math.min(120, m + 1)], run = W / 120 * (m && m < 120 ? 2 : 1), s = l.map((_, j) => (b[j] - a[j]) / run); for (const y of [0, H]) data.push(W * m / 120, y, ...l, ...s); });
      const { gl, u } = lake; gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(u.reach, (W + 140) * shown * (2 - shown)); gl.uniform1f(u.ghost, clamp(ifs.food + ifs.raise + ifs.car)); gl.uniform1f(u.t, still ? 20 : 20 + performance.now() / 1000); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 242);
    }
    say(sum, big(n1 + n2)); say(note, Math.abs(d) < 500 ? 'at your pace today' : (d > 0 ? '+' : '−') + big(Math.abs(d)) + ' against your pace today');
    sum.parentElement.style.transform = `translateY(${H - (n1 + n2) * k - 128}px)`;
    [[n1, n2 + n1 * (narrow.matches ? .22 : .5)], [n2, n2 / 2]].forEach(([n, at], i) => { say(lay[i].querySelector('b'), big(n)); lay[i].style.transform = `translateY(${H - at * k}px) translateY(-50%)`; });
  }
  function run(t) {
    const dt = Math.min(50, then ? t - then : 16); then = t; let busy = near && !still;
    if (on && shown < 1) { shown = still ? 1 : Math.min(1, shown + dt / 2800); busy = true; } next.classList.toggle('shown', shown > .6);
    for (const n in ifs) { const goal = +(next.querySelector(`[data-if=${n}]`).getAttribute('aria-pressed') === 'true'), d = goal - ifs[n]; if (Math.abs(d) > .002) { ifs[n] += still ? d : d * (1 - Math.exp(-dt / 160)); busy = true; } else ifs[n] = goal; }
    future(); tick = busy ? requestAnimationFrame(run) : 0;
  }
  const play = () => { if (!tick) { then = 0; tick = requestAnimationFrame(run); } };
  next.querySelectorAll('[data-if]').forEach((b) => { b.onclick = () => { b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')); play(); }; });
  new IntersectionObserver(([e]) => { near = e.isIntersecting; if (e.intersectionRatio >= .4) on = true; play(); }, { threshold: [0, .4] }).observe(pane); new ResizeObserver(play).observe(pane);
})();
