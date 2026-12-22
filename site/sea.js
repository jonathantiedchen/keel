// The night sea behind the headline: one WebGL shader, no dependencies. #keel is an empty slot in the layout; the shader
// draws the logo there, its top bar above the water and the rest below. Without WebGL the page shows the plain logo.
(() => {
  const hero = document.querySelector('.sea'), slot = document.getElementById('keel'), canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false });
  if (!gl) return;
  const vertex = 'attribute vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }';
  const fragment = `precision highp float;
  uniform vec2 size; uniform float line, t, mark, markX;
  float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
  float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a*noise(p); p = mat2(1.6,1.2,-1.2,1.6)*p + 7.3; a *= .5; } return s; }
  float rect(vec2 m, vec2 c, vec2 h, float soft){ vec2 d = 1. - smoothstep(-soft, soft, abs(m - c) - h); return d.x * d.y; }
  // The logo is 48 x 44 units; the waterline runs through the gap at unit 10, under the top bar.
  float logo(vec2 p, float soft){ vec2 m = (p - vec2(markX, line)) / mark * 48. + vec2(24., 10.); soft = soft / mark * 48.;
    return max(max(rect(m, vec2(24.,4.), vec2(24.,4.), soft), rect(m, vec2(24.,16.), vec2(16.,4.), soft)), max(rect(m, vec2(24.,28.), vec2(4.), soft), rect(m, vec2(24.,40.), vec2(4.), soft))); }
  float moonX(float k){ return markX + min(300.*k, size.x - markX - 70.*k); } // never cut off on a narrow phone
  vec3 sky(vec2 p, float k){
    float h = 1. - p.y/line, d = length(p - vec2(moonX(k), line*.47)) - 46.*k;
    vec3 c = mix(vec3(.085,.16,.25), vec3(.045,.085,.15), smoothstep(0., .6, h)); c = mix(c, vec3(.030,.050,.095), smoothstep(.5, 1., h));
    c = mix(c, vec3(.20,.32,.43), .75*exp(-h*9.)) + vec3(.06,.09,.11)*exp(-max(d, 0.)/(85.*k));
    vec2 cell = floor(p/19.), f = fract(p/19.) - .2 - .6*vec2(hash(cell+3.), hash(cell+8.)); // stars, at the sides and below the menu
    c += .75 * smoothstep(.27, .36, abs(p.x/size.x - .5)) * step(700., size.x) * step(84., p.y) * step(.93, hash(cell)) * step(length(f), .035 + .03*hash(cell+5.)) * smoothstep(.25, .6, h);
    c = mix(c, vec3(.93,.95,.93), 1. - smoothstep(-1.2*k, 1.8*k, d));
    return mix(c, vec3(.95,.96,.93), logo(p, .7)); }
  vec3 water(vec2 p, float k){
    float q = (p.y - line)/(size.y - line), z = 1./(q + .09), amp = (1.2 + 6.4*q)*k;
    vec2 s = vec2((p.x - markX)*z*.00062/k, z*1.15), w = vec2(fbm(s*1.1 + t*.05), fbm(s + 9. - t*.04));
    float ridge = pow(1. - abs(2.*fbm(s + 1.5*w + vec2(0., t*.07)) - 1.), 8.), lit = exp(-abs(p.x - moonX(k))/(300.*k));
    vec3 c = mix(vec3(.06,.13,.21), vec3(.03,.065,.12), smoothstep(0., .6, q));
    c = mix(c, mix(vec3(.12,.22,.31), vec3(.50,.64,.70), lit), min(ridge*(.6 + .8*lit)*(1. - .75*q), 1.));
    vec2 l = p - vec2((noise(vec2(p.y*.30/k - t*1.1, t*.5)) - .5)*amp*4.5 + (noise(vec2(p.y*.09/k, t*.4)) - .5)*amp*2., (noise(vec2(p.x*.018/k, p.y*.01/k + t*.4)) - .5)*amp*1.2);
    l.y = max(l.y, line + .5);
    float gaps = smoothstep(.60, .82, noise(vec2((p.x - markX)*.012/k, p.y*.26/k - t*.8)));
    c = mix(c, mix(vec3(.80,.88,.90), vec3(.30,.46,.56), clamp((p.y - line)/(mark*.75), 0., 1.)), logo(l, 1.6*k)*(1. - .4*gaps));
    return mix(c, vec3(.0235,.051,.0941), smoothstep(.72, 1., q)); } // ends in the page colour, --bg
  void main(){
    vec2 p = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y); float k = clamp(size.x/1280., .5, 1.15);
    vec3 c = p.y < line ? sky(p, k) : water(p, k);
    float grain = (hash(gl_FragCoord.xy) + hash(gl_FragCoord.yx + 41.) - 1.) * .035;
    gl_FragColor = vec4(c + grain*(1. - smoothstep(size.y - 160., size.y, p.y)), 1.); }`;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s); gl.attachShader(program, s);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return console.error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(program, 'p'); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  const set = (name, ...v) => gl[`uniform${v.length}f`](gl.getUniformLocation(program, name), ...v);

  // One dot per CSS pixel: soft enough for water, and cheap on large screens.
  const measure = () => {
    const h = hero.getBoundingClientRect(), k = slot.getBoundingClientRect();
    canvas.width = Math.round(h.width); canvas.height = Math.round(h.height); gl.viewport(0, 0, canvas.width, canvas.height);
    set('size', canvas.width, canvas.height); set('line', k.top - h.top + k.width * 10 / 48); set('mark', k.width); set('markX', k.left - h.left + k.width / 2);
  };
  const draw = (ms) => { set('t', 20 + ms / 1000); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let visible = false, frame = 0, last = 0;
  const loop = (ms) => { frame = 0; if (ms - last > 30) { last = ms; draw(ms); } start(); };
  const start = () => { if (visible && !still.matches && !frame) frame = requestAnimationFrame(loop); };
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%'; // here, not in the CSS: in the flow it would grow the section it measures
  canvas.addEventListener('webglcontextlost', () => { visible = false; canvas.remove(); hero.classList.remove('drawn'); });
  hero.prepend(canvas); hero.classList.add('drawn');
  new ResizeObserver(() => { measure(); draw(last); }).observe(hero);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; start(); }).observe(hero);
  still.addEventListener('change', start);
})();
