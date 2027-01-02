// The night sea behind the headline: one WebGL shader, no dependencies. #keel is an empty slot in the layout; the shader
// lets the logo float there: top bar in the air, waterline a third down the second bar, the rest below. Without WebGL the page shows the plain logo.
(() => {
  const hero = document.querySelector('.sea'), slot = document.getElementById('keel'), canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false });
  if (!gl) return;
  const vertex = 'attribute vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }';
  const fragment = `precision highp float;
  uniform vec2 size, pose; uniform float dpr, line, deck, t, mark, markX, text; // CSS pixels; line: horizon, deck: waterline at the logo, pose: tilt and lift
  const vec3 PALE = vec3(.95,.96,.93), BG = vec3(.0235,.051,.0941);
  float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
  float rect(vec2 m, vec2 c, vec2 h, float soft){ vec2 d = 1. - smoothstep(-soft, soft, abs(m - c) - h); return d.x * d.y; }
  // The logo is 48 x 44 units and floats at unit 14.7. It rocks around that point.
  vec2 unit(vec2 p){ vec2 m = p - vec2(markX, deck + pose.y); float a = cos(pose.x), b = sin(pose.x);
    return vec2(a*m.x + b*m.y, a*m.y - b*m.x) / mark * 48. + vec2(24., 14.7); }
  float logo(vec2 p, float soft){ vec2 m = unit(p); soft = soft / mark * 48.;
    return max(max(rect(m, vec2(24.,4.), vec2(24.,4.), soft), rect(m, vec2(24.,16.), vec2(16.,4.), soft)), max(rect(m, vec2(24.,28.), vec2(4.), soft), rect(m, vec2(24.,40.), vec2(4.), soft))); }
  // The logo is the lamp: distance to its bars above and below the water, in logo widths, and a slow breath.
  float box(vec2 m, vec2 c, vec2 h){ return length(max(abs(m - c) - h, 0.))/48.; }
  float lampUp(vec2 p){ vec2 m = unit(p); return min(box(m, vec2(24.,4.), vec2(24.,4.)), box(m, vec2(24.,13.5), vec2(16.,1.5))); }
  float lampDown(vec2 p){ vec2 m = unit(p); return min(box(m, vec2(24.,16.), vec2(16.,4.)), min(box(m, vec2(24.,28.), vec2(4.)), box(m, vec2(24.,40.), vec2(4.)))); }
  float breath(){ return 1. + .07*sin(t*.7); }
  const vec3 LAMP = vec3(.92,.88,.76);
  float glowX(float k){ return markX + min(300.*k, size.x - markX - 70.*k); } // never cut off on a narrow phone
  vec3 air(float h){ vec3 c = mix(vec3(.105,.185,.275), vec3(.045,.085,.15), smoothstep(0., .5, h)); return mix(c, vec3(.026,.046,.090), smoothstep(.4, 1., h)); }
  vec3 sky(vec2 p, float k){
    float h = 1. - p.y/line;
    vec3 c = air(h) + vec3(.035,.055,.068)*exp(-length((p - vec2(glowX(k), line))*vec2(.25, 1.))/(150.*k));
    vec2 cell = floor(p/19.), f = fract(p/19.) - .2 - .6*vec2(hash(cell+3.), hash(cell+8.)); // stars, at the sides and below the menu
    c += .75 * smoothstep(.10, .30, abs(p.x/size.x - .5)) * step(700., size.x) * step(84., p.y) * step(.93, hash(cell)) * (1. - smoothstep(.02, .05 + .02*hash(cell+5.), length(f))) * smoothstep(.25, .6, h);
    return c; }
  // Slope of the sea at a spot, from many crossing waves with sharp crests. blur leaves out waves too small to see from here.
  // xy: all waves, zw: only the long ones, which bend what lies below.
  vec4 slope(vec2 w, float blur){
    vec2 all = vec2(0.), big = vec2(0.); float f = .42, a = 1., v = 1.1, turn = 0.;
    for (int i = 0; i < 17; i++) {
      vec2 dir = vec2(sin(turn), cos(turn)); float x = dot(dir, w)*f + t*v, e = exp(sin(x) - 1.), g = e*cos(x);
      w -= dir*g*a*.16; vec2 s = dir*g*f*a*exp(-f*f*blur*blur*.5);
      all += s; if (i < 8) big += s;
      a *= .80; f *= 1.25; v *= 1.09; turn += 1232.4; }
    return vec4(all, big); }
  void main(){
    vec2 p = vec2(gl_FragCoord.x, size.y*dpr - gl_FragCoord.y)/dpr; float k = clamp(size.x/1280., .5, 1.15), F = 900.*k;
    vec3 c;
    float near = lampUp(p);
    if (p.y < line) c = sky(p, k);
    float edge = deck + mark*(.007*sin((p.x - markX)/mark*8. - t*.9) + .004*sin((p.x - markX)/mark*17. + t*1.3));
    float deep = p.y - edge, soft = .9;
    if (p.y >= line) {
      // Where this pixel meets the sea, seen from 3.1 units above it.
      float low = (p.y - line)/(1. + (p.y - line)/(.75*(size.y - line))); // flatter towards the viewer, so lit waves run on behind the words
      vec3 eye = normalize(vec3(p.x - markX, -low - .35, F)); float far = 3.1/-eye.y; vec2 spot = eye.xz*far;
      float front = smoothstep(line + 60.*k, text + 40.*k, p.y); spot.x *= 1. - .68*front; // close by, long swells: crossing waves would look like triangles there
      vec4 s = slope(spot, far*far*eye.z/(3.1*F)*1.1)*.135;
      vec3 n = normalize(vec3(-s.x, 1., -s.y)), r = reflect(eye, n); r.y = abs(r.y);
      vec3 glow = normalize(vec3(glowX(k) - markX, line*.53, F));
      float face = clamp(dot(-eye, n), 0., 1.), mirror = .03 + .97*pow(1. - face, 5.) + .62*smoothstep(line + 120.*k, text + 60.*k, p.y)*smoothstep(-.03, .20 + .10*front, s.y + s.x*.35*(1. - front)), gleam = max(dot(r, glow), 0.);
      vec3 body = vec3(.012,.036,.064) + vec3(.012,.030,.040)*clamp(s.w*3. + .3, 0., 1.);
      vec3 light = air(clamp(r.y*1.5, 0., 1.)) + vec3(.40,.50,.54)*pow(gleam, 5.)*.15;
      vec2 seen = vec2(markX + r.x/max(r.z, .05)*F, line - r.y/max(r.z, .05)*F*.9);
      float beam = lampUp(seen); light += LAMP*(.30*exp(-beam*15.) + .11*exp(-beam*4.))*smoothstep(-mark*.02, mark*.22, p.y - line)*exp(-(p.y - line)/(330.*k))*breath();
      // The part of the logo below the surface: bent by the long waves, bluer and softer with depth.
      if (deep > -2.) {
        float down = clamp(deep/(mark*.62), 0., 1.);
        vec2 bend = vec2(s.z*2.4 + s.x*.7, s.w + s.y*.35)*mark*.20*smoothstep(0., .22, down)*(.5 + .5*down);
        float in_ = logo(p + bend, soft + 4.*k*down)*smoothstep(-soft, soft, deep);
        float play = clamp(.5 + s.w*3.2 + s.y*1.6, 0., 1.); // light the waves throw on it
        body = mix(body, mix(vec3(.66,.78,.78), vec3(.14,.32,.41), pow(down, .7))*(.66 + .62*play), in_*.94); mirror *= 1. - .45*in_;
        float under = lampDown(p + bend); // light it throws into the water around it
        body += vec3(.10,.26,.32)*(.75*exp(-under*20.) + .45*exp(-under*6.))*(1. - .55*down)*(1. - in_)*smoothstep(0., 3., deep)*(.6 + .8*play)*breath();
        // and the dry part mirrored on it
        vec2 up = vec2(p.x + s.x*mark*.5, 2.*edge - p.y + s.y*mark*.75);
        light += PALE*.20*logo(up, mark*.035)*smoothstep(-.02, .10, s.y + .03)*(1. - .7*in_)*exp(-down*1.8);
      }
      c = mix(body, light, mirror) + vec3(.90,.96,.95)*pow(gleam, 60.)*.07*(.25 + .75*mirror);
      c = mix(c, sky(vec2(p.x, line), k), exp(-(p.y - line)/(13.*k))); // haze: the sea starts in the colour the sky ends with, so no line shows
      c = mix(c, BG, smoothstep(size.y - 90.*k, size.y, p.y)); // ends in the page colour
    }
    // The dry part, glowing, and damp at the water.
    vec2 m = unit(p), rough = (vec2(noise(p*.55), noise(p*.55 + 40.)) - .5)*.5; float dry = logo(p + rough, soft)*(1. - smoothstep(-soft, soft, deep));
    c += LAMP*(.13*exp(-near*15.) + .10*exp(-near*4.))*breath()*(1. - smoothstep(0., mark*.24, p.y - line));
    vec3 wood = vec3(.97,.955,.90)*(.985 + .015*breath())*(1. - .10*smoothstep(-mark*.016, 0., deep));
    wood *= .95 + .05*noise(m*vec2(.35, 2.6)) + .04*noise(p*.35); // worn, like painted wood
    c = mix(c, wood, dry);
    float side = abs(m.x - 24.); // a thin bright rim where the water climbs the hull
    c += vec3(.24,.26,.26)*exp(-pow((deep - .6)/(.8*k), 2.))*(1. - smoothstep(15.6, 16.8, side))*(.3 + .7*noise(vec2(p.x*.07/k, t*.8)));
    // Film grain: fine and coarse together, strongest in the middle tones.
    float fine = hash(floor(p*1.5)) + hash(floor(p*1.5) + 41.) - 1., coarse = noise(p*.62) + noise(p*.62 + 70.) - 1., tone = dot(c, vec3(.3,.6,.1));
    float grain = (fine*.7 + coarse*.3)*(.022 + .078*sqrt(tone)*(1. - .55*tone));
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

  // Sharp on Retina screens, but never more than about 4 million dots.
  const measure = () => {
    const h = hero.getBoundingClientRect(), k = slot.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio, 2, Math.sqrt(4.2e6 / (h.width * h.height)));
    canvas.width = Math.round(h.width * dpr); canvas.height = Math.round(h.height * dpr); gl.viewport(0, 0, canvas.width, canvas.height);
    set('dpr', dpr); set('size', h.width, h.height); set('text', hero.querySelector('h1').getBoundingClientRect().top - h.top); const deck = k.top - h.top + k.width * 14.7 / 48; set('deck', deck); set('line', deck - k.width * 0.16); set('mark', k.width); set('markX', k.left - h.left + k.width / 2);
  };
  const draw = (ms) => {
    const s = 20 + ms / 1000, w = slot.offsetWidth;
    set('t', s); set('pose', 0.017 * Math.sin(s * 0.55) + 0.005 * Math.sin(s * 0.93), w * 0.01 * Math.sin(s * 0.48 + 1));
    gl.drawArrays(gl.TRIANGLES, 0, 3); };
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
