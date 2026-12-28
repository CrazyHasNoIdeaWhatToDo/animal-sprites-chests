// Animal Chest visuals: draws the 3D chest (chest3d.js) and every glow, ray and particle.
// game.js runs the show and calls window.chestFx; positions are in its 880 x 700 layout.
// If WebGL or three.js can't load, game.js falls back to the flat chest pictures.
(function () {
"use strict";
const THREE = window.THREE;
if (!THREE || !window.SpriteChest3D) { console.warn("Animal Chest: 3D not loaded, using the flat chest"); return; }
const game = document.getElementById("game");
const canvases = [];
try {

const VW = 880, VH = 700, UNIT = 400;                 // layout size; pixels per chest width
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = list => list[Math.floor(Math.random() * list.length)];
const TAU = Math.PI * 2, UP = Math.PI / 2;

// ---------- Colours ----------
// Each sprite's reveal is tinted to match it. Ids ending in "-gold" always use the gold set.
const PALETTES = {
  default:       { sparks: ["#8fe3ff", "#b48cff", "#ffffff", "#5fb8ff"], rays: ["#dff4ff", "#4fa8ff"] },
  frog:          { sparks: ["#a8f05a", "#ffffff", "#ffb3cf", "#5fd47a"], rays: ["#ecffd6", "#5cc93a"] },
  hedgehog:      { sparks: ["#ffc98a", "#ffffff", "#ff6b78", "#c98a5a"], rays: ["#fff0dc", "#d98a45"] },
  fox:           { sparks: ["#ff9d45", "#ffffff", "#3fd6c8", "#ffd08a"], rays: ["#ffe8cf", "#ff7f1f"] },
  axolotl:       { sparks: ["#ff9cc8", "#ffffff", "#ffd84d", "#8fe0ff"], rays: ["#ffe3f0", "#ff5fa2"] },
  dragon:        { sparks: ["#c39bff", "#ffffff", "#ffd45e", "#ff9ab8"], rays: ["#efe2ff", "#8a52ff"] },
  bunny:         { sparks: ["#ffd9e6", "#ffffff", "#ff9a3d", "#8fd0ff"], rays: ["#fff6fa", "#7fc4ff"] },
  penguin:       { sparks: ["#a8dcff", "#ffffff", "#ff8a9c", "#5f9cff"], rays: ["#e8f6ff", "#3f86ff"] },
  red_panda:     { sparks: ["#ff8a5c", "#ffffff", "#b4ec5a", "#ffcf9c"], rays: ["#ffe6d8", "#e8552a"] },
  bee:           { sparks: ["#ffd23d", "#ffffff", "#ff9d1c", "#fff0a8"], rays: ["#fff6cc", "#ffb400"] },
  duckling:      { sparks: ["#ffe45e", "#ffffff", "#8fdcea", "#ffb14d"], rays: ["#fffbd6", "#ffd21f"] },
  ruby: { sparks: ["#ff2443","#ff6995","#ffbecf"], rays: ["#ff96ac","#ff193c"] },
  galaxy: { sparks: ["#ffffff","#ffffff","#ffffff","#ff72dc","#bfeaff","#b498ff"], rays: ["#ff79df","#8548ff"] },
  gold:          { sparks: ["#ffd45e", "#ffb22e", "#fff1b8", "#ffffff", "#ffc94d"], rays: ["#fff4c2", "#ffab1a"] }
};
const CONFETTI = ["#ff5f7e", "#ffd24d", "#5fd4ff", "#8cff7a", "#c58cff", "#ffffff"];
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
function theme(spriteId) {
  const id = String(spriteId || ""), gold = id.endsWith("-gold");
  const rarity = gold ? "gold" : id.endsWith("-fortune") ? "ruby" : id.endsWith("-galaxy") ? "galaxy" : "common";
  const p = rarity !== "common" ? PALETTES[rarity] : PALETTES[id] || PALETTES.default;
  return { gold, rarity, sparks: p.sparks.map(rgb), rays: p.rays.map(rgb), ring: rgb(p.rays[0]), amount: (gold ? 1.5 : rarity === "galaxy" ? 1.95 : rarity === "ruby" ? 1.25 : 1) * (reduced ? .3 : 1) };
}

// ---------- Two canvases: behind the sprite (rays, chest) and in front (bursts) ----------
function layer(name) {
  const canvas = document.createElement("canvas");
  canvas.className = "fx " + name; canvas.setAttribute("aria-hidden", "true");
  game.append(canvas); canvases.push(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true });
  renderer.setClearColor(0x000000, 0); renderer.autoClear = false;
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.12;
  return { canvas, renderer };
}
const back = layer("back"), front = layer("front");
back.renderer.shadowMap.enabled = true;
const floor = new THREE.Scene(), over = new THREE.Scene(), air = new THREE.Scene();   // flat scenes, in pixels
const flatCam = new THREE.OrthographicCamera(0, VW, VH, 0, -10, 10);
const deepCam = new THREE.PerspectiveCamera(20, 1, .5, 20); deepCam.position.z = 6;

const res = { value: new THREE.Vector2(1, 1) }, unitPx = { value: 1 };
// Fades glows out before the edge of the browser source so its box never shows.
const EDGE = `uniform vec2 uRes; uniform float uPx;
float edge(){ vec2 d = min(gl_FragCoord.xy, uRes - gl_FragCoord.xy); return smoothstep(0.0, 70.0 * uPx, min(d.x, d.y)); }`;

// ---------- Blending (premultiplied, so glows look right over the stream) ----------
const glowBlend = { transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor };
const solidBlend = { ...glowBlend, blendDst: THREE.OneMinusSrcAlphaFactor };

// ---------- Particles ----------
const POINT_VERT = `
attribute float size; attribute vec4 tint; attribute vec2 look; uniform float uPx;
varying vec4 vTint; varying vec2 vLook;
void main(){ vTint = tint; vLook = look; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * uPx; }`;
// look.x: 0 soft glow, 1 four-point star, 2 confetti, 3 dust puff, 4 water drop; look.y: rotation
const POINT_FRAG = `varying vec4 vTint; varying vec2 vLook; ${EDGE}
void main(){
  vec2 p = gl_PointCoord * 2.0 - 1.0; float c = cos(vLook.y), s = sin(vLook.y); p = mat2(c, -s, s, c) * p;
  float a; vec3 col = vTint.rgb;
  if (vLook.x < 0.5) { a = exp(-dot(p, p) * 3.5); col = mix(col, vec3(1.0), exp(-dot(p, p) * 14.0) * 0.8); a *= smoothstep(1.0, .7, length(p)); }
  else if (vLook.x < 1.5) {
    float ax = abs(p.x), ay = abs(p.y);
    float arms = max(0.0, 1.0 - ax * 7.0 / max(.15, 1.0 - ay)) * max(0.0, 1.0 - ay) + max(0.0, 1.0 - ay * 7.0 / max(.15, 1.0 - ax)) * max(0.0, 1.0 - ax);
    float core = exp(-dot(p, p) * 14.0); a = clamp(arms + core, 0.0, 1.0); col = mix(col, vec3(1.0), core);
  } else if (vLook.x < 2.5) {
    float flip = cos(vLook.y * 1.7); p.y /= max(abs(flip), 0.18);
    if (abs(p.x) > 0.85 || abs(p.y) > 0.46) discard; a = 1.0; col *= .78 + .3 * abs(flip);
  } else if (vLook.x > 3.5) {                       // teardrop pointing along its flight
    vec2 q = vec2(gl_PointCoord.x * 2.0 - 1.0, 1.0 - gl_PointCoord.y * 2.0); q = vec2(c * q.x + s * q.y, c * q.y - s * q.x);
    float d = q.x > .4 ? length(vec2(q.x - .4, q.y)) / .44 : abs(q.y) / (.44 * pow(smoothstep(-.98, .4, q.x), 1.3) + .001);
    if (d > 1.0 || q.x < -.98) discard;
    a = smoothstep(1.0, .82, d) * mix(.72, 1.0, smoothstep(.35, .95, d));
    float shine = smoothstep(.17, .07, length(q - vec2(.46, .17)));
    col = mix(col, col * vec3(.35, .55, .9), smoothstep(.5, 1.0, d)); col = mix(col, vec3(1.0), max(shine, .35 * smoothstep(.6, .0, d)));
  } else { float r = length(p); a = smoothstep(1.0, 0.2, r) * (.75 + .25 * sin(p.x * 5.0 + vLook.y * 3.0) * sin(p.y * 6.0 - vLook.y)); }
  a *= vTint.a * edge(); if (a < 0.003) discard;
  gl_FragColor = vec4(col * a, a);
}`;
const FIELDS = ["x", "y", "vx", "vy", "life", "max", "size", "r", "g", "b", "shape", "rot", "spin", "grav", "drag", "tw", "phase", "tx", "ty", "pull", "shrink", "alpha"];
class Pool {
  constructor(scene, max, blend) {
    this.cap = max; this.n = 0;
    for (const f of FIELDS) this[f] = new Float32Array(max);
    const geo = this.geo = new THREE.BufferGeometry();
    const attr = (name, n) => { const a = new Float32Array(max * n); geo.setAttribute(name, new THREE.BufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage)); return a; };
    this.pos = attr("position", 3); this.tint = attr("tint", 4); this.sz = attr("size", 1); this.look = attr("look", 2);
    const points = new THREE.Points(geo, new THREE.ShaderMaterial({ uniforms: { uPx: unitPx, uRes: res }, vertexShader: POINT_VERT, fragmentShader: POINT_FRAG, ...blend }));
    points.frustumCulled = false; scene.add(points);
  }
  spawn(o) {
    if (this.n >= this.cap) return;
    const i = this.n++;
    for (const f of FIELDS) this[f][i] = 0;
    this.max[i] = 1; this.shrink[i] = .4; this.alpha[i] = 1;
    for (const k in o) if (k !== "color") this[k][i] = o[k];
    if (o.color) { this.r[i] = o.color[0]; this.g[i] = o.color[1]; this.b[i] = o.color[2]; }
    this.phase[i] = Math.random() * 6.3;
  }
  update(dt) {
    for (let i = 0; i < this.n; i++) {
      this.life[i] += dt;
      if (this.life[i] >= this.max[i]) { const last = --this.n; for (const f of FIELDS) this[f][i] = this[f][last]; i--; continue; }
      if (this.pull[i]) { this.vx[i] += (this.tx[i] - this.x[i]) * this.pull[i] * dt; this.vy[i] += (this.ty[i] - this.y[i]) * this.pull[i] * dt; }
      this.vy[i] -= this.grav[i] * dt;
      const d = Math.exp(-this.drag[i] * dt); this.vx[i] *= d; this.vy[i] *= d;
      this.x[i] += this.vx[i] * dt; this.y[i] += this.vy[i] * dt; this.rot[i] += this.spin[i] * dt;
    }
    for (let i = 0; i < this.n; i++) {
      const t = this.life[i] / this.max[i];
      let a = Math.min(1, t * 10) * Math.pow(1 - t, this.shape[i] === 2 || this.shape[i] === 4 ? .45 : 1.3) * this.alpha[i];
      if (this.tw[i]) a *= .55 + .45 * Math.sin(this.life[i] * this.tw[i] + this.phase[i]);
      this.pos[i * 3] = this.x[i]; this.pos[i * 3 + 1] = this.y[i];
      this.tint[i * 4] = this.r[i]; this.tint[i * 4 + 1] = this.g[i]; this.tint[i * 4 + 2] = this.b[i]; this.tint[i * 4 + 3] = a;
      this.sz[i] = this.size[i] * (1 - t * this.shrink[i]);
      this.look[i * 2] = this.shape[i]; this.look[i * 2 + 1] = this.shape[i] === 4 ? Math.atan2(this.vy[i], this.vx[i]) : this.rot[i];
    }
    for (const name of ["position", "tint", "size", "look"]) this.geo.attributes[name].needsUpdate = true;
    this.geo.setDrawRange(0, this.n);
  }
}

// ---------- Shader quads: rays, beam, rings, soft glows, floor shadow ----------
const QUAD_VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = {
  rays: `uniform float uT, uA; uniform vec3 uC1, uC2; varying vec2 vUv; ${EDGE}
    void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p), g = atan(p.y, p.x);
      float rays = smoothstep(.1, .5, sin(g * 9.0 + uT * .45)) * .8 + pow(.5 + .5 * sin(g * 14.0 - uT * .7), 6.0) * .5;
      float fall = pow(max(0.0, 1.0 - r), 1.35);
      vec3 col = mix(uC1, uC2, clamp(r * 1.7, 0.0, 1.0));
      float a = (rays * fall * .85 + exp(-r * r * 7.0) * .85) * uA * edge();
      gl_FragColor = vec4(col * a, a * .75); }`,
  beam: `uniform float uT, uA; uniform vec3 uC1, uC2; varying vec2 vUv; ${EDGE}
    void main(){ float h = vUv.y, x = (vUv.x - .5) * 2.0; float w = mix(.36, .95, h); float q = x / w;
      float body = exp(-q * q * 3.2) * smoothstep(1.0, .72, abs(x));
      float st = .72 + .28 * sin(q * 13.0 + uT * 2.1) * sin(q * 7.0 - uT * 1.3);
      float a = body * st * pow(1.0 - h, 1.25) * smoothstep(0.0, .05, h) * uA * edge();
      vec3 col = mix(uC2, uC1, exp(-q * q * 6.0));
      gl_FragColor = vec4(col * a, a * .7); }`,
  ring: `uniform float uR, uA, uW; uniform vec3 uC1; varying vec2 vUv; ${EDGE}
    void main(){ float r = length(vUv * 2.0 - 1.0); float d = (r - uR) / uW;
      float a = exp(-d * d * (d > 0.0 ? 3.0 : .8)) * uA * edge(); gl_FragColor = vec4(uC1 * a, a); }`,
  glow: `uniform float uA; uniform vec3 uC1; varying vec2 vUv; ${EDGE}
    void main(){ vec2 p = vUv * 2.0 - 1.0; float d = dot(p, p); float a = (exp(-d * 5.0) * .7 + exp(-d * 28.0) * .6) * smoothstep(1.0, .6, d) * uA * edge();
      gl_FragColor = vec4(mix(uC1, vec3(1.0), exp(-d * 30.0) * .75) * a, a * .8); }`,
  seam: `uniform float uA; uniform vec3 uC1; varying vec2 vUv; ${EDGE}
    void main(){ vec2 p = vUv * 2.0 - 1.0; float along = smoothstep(1.0, .62, abs(p.x)) * mix(.25, 1.0, smoothstep(.15, .2, abs(p.x))); float y = abs(p.y);
      float a = (exp(-y * y * 120.0) * 1.1 + exp(-y * 6.0) * .55 * smoothstep(1.0, .5, y)) * along * uA * edge();
      gl_FragColor = vec4(mix(uC1, vec3(1.0), exp(-y * y * 260.0) * .7) * a, a * .8); }`,
  // Sword trail: a crescent that sweeps round and fades from its tail.
  slash: `uniform float uT, uA, uR; uniform vec3 uC1, uC2; varying vec2 vUv; ${EDGE}
    void main(){ vec2 p = vUv * 2.0 - 1.0; float r = length(p), g = atan(p.y, p.x) / 6.28318 + .5;   // 0..1 round the circle
      float span = uR, tail = clamp((uT - g) / span, 0.0, 1.0), on = step(g, uT) * step(uT - g, span);
      float body = sin(3.14159 * clamp((g - .08) / .84, 0.0, 1.0)), thick = .34 * body * (1.0 - tail * .65);
      float d = (.93 - r) / max(thick, .001), a = smoothstep(0.0, .06, d) * smoothstep(1.0, .25, d) * on * pow(1.0 - tail, .8) * uA * edge();
      gl_FragColor = vec4(mix(uC1, vec3(1.0), smoothstep(.55, .05, d)) * a, a); }`,
  bolt: `uniform float uT, uA; uniform vec3 uC1; varying vec2 vUv; ${EDGE}
    float h(float n){ return fract(sin(n * 91.7 + uT * 17.3) * 43758.5); }
    void main(){ float y = vUv.y * 7.0, i = floor(y), f = fract(y), x = (vUv.x - .5) * 2.0;
      float c = mix(h(i), h(i + 1.0), f) - .5, d = abs(x - c * .95), taper = smoothstep(0.0, .06, vUv.y) * smoothstep(1.0, .8, vUv.y);
      float a = (exp(-d * d * 420.0) * 1.3 + exp(-d * 9.0) * .34) * taper * uA * smoothstep(1.0, .75, abs(x)) * edge();
      gl_FragColor = vec4(mix(uC1, vec3(1.0), exp(-d * d * 700.0)) * a, a * .9); }`,
  shadow: `uniform float uA; varying vec2 vUv;
    void main(){ vec2 p = vUv * 2.0 - 1.0; float a = pow(max(0.0, 1.0 - length(p)), 1.4) * uA; gl_FragColor = vec4(0.03 * a, 0.015 * a, 0.05 * a, a); }`
};
function quad(kind, scene, blend = glowBlend) {
  const uniforms = { uT: { value: 0 }, uA: { value: 0 }, uR: { value: 0 }, uW: { value: .06 }, uC1: { value: new THREE.Vector3(1, 1, 1) }, uC2: { value: new THREE.Vector3(1, 1, 1) }, uRes: res, uPx: unitPx };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms, vertexShader: QUAD_VERT, fragmentShader: FRAG[kind], ...blend }));
  mesh.visible = false; mesh.frustumCulled = false; scene.add(mesh);
  mesh.u = uniforms;
  mesh.put = (x, y, w, h, a) => { mesh.position.set(x, y, 0); mesh.scale.set(w, h, 1); uniforms.uA.value = a; mesh.visible = a > .004; };
  mesh.tint = (a, b) => { uniforms.uC1.value.set(...a); if (b) uniforms.uC2.value.set(...b); };
  return mesh;
}
const shadow = quad("shadow", floor, solidBlend), rays = quad("rays", floor);
const motes = new Pool(floor, 300, glowBlend), dust = new Pool(over, 160, solidBlend);
const beam = quad("beam", over), seam = quad("seam", over), floorRing = quad("ring", floor), gemGlow = quad("glow", over), keyGlow = quad("glow", over);
const sparks = new Pool(air, 1800, glowBlend), confetti = new Pool(air, 320, solidBlend), rainFront = new Pool(air, 260, solidBlend), rainBack = new Pool(floor, 260, solidBlend);
const rings = [...Array(12)].map(() => quad("ring", air)), pop = quad("glow", air), halo = quad("glow", floor);
const slashes = [0, 1, 2].map(() => quad("slash", air)), bolts = [...Array(8)].map(() => quad("bolt", floor));
const pools = [motes, dust, sparks, confetti, rainFront, rainBack];

// ---------- The chest ----------
const world = new THREE.Scene(), airWorld = new THREE.Scene();
world.environment = window.SpriteChest3D.studio(back.renderer);
airWorld.environment = window.SpriteChest3D.studio(front.renderer);
for (const scene of [world, airWorld]) {
  const key = new THREE.DirectionalLight(0xfff0dc, 2.7); key.position.set(-1.8, 3.2, 3.6); scene.add(key);
  const rim = new THREE.DirectionalLight(0x9db8ff, 1.1); rim.position.set(2.6, 1.2, -1.5); scene.add(rim);
  if (scene === world) {
    key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.normalBias = .012; key.shadow.radius = 4;
    Object.assign(key.shadow.camera, { left: -1.4, right: 1.4, top: 1.4, bottom: -1.4, near: .5, far: 10 });
    scene.add(key.target); scene.userData.key = key;
  }
}
const chest = window.SpriteChest3D.build();
const pivot = new THREE.Group(), pitch = new THREE.Group(), turn = new THREE.Group();
turn.add(chest.root); pitch.add(turn); pivot.add(pitch); world.add(pivot);
const light = new THREE.Color("#a24bff"), v = new THREE.Vector3();
const point = (x, y, z, parent = chest.root) => {     // a spot on the chest -> layout pixels (y up)
  v.set(x, y, z); parent.localToWorld(v); v.project(deepCam);
  return { x: VW / 2 + v.x * view.w / 2, y: VH / 2 + v.y * view.h / 2 };
};

// ---------- Real 3D coins for gold pulls ----------
const COINS = 60, coinGeo = new THREE.CylinderGeometry(.056, .056, .014, 26, 1);
{ // raised rim: push the caps in slightly by adding a ring
  coinGeo.computeVertexNormals();
}
const rimGeo = new THREE.TorusGeometry(.05, .009, 8, 26); rimGeo.rotateX(Math.PI / 2);
const coinMat = new THREE.MeshStandardMaterial({ color: 0xffc43d, metalness: 1, roughness: .24, envMapIntensity: 1.6 });
const coins = [];
const coinMeshes = [world, airWorld].map(scene => [coinGeo, rimGeo].map(g => {
  const m = new THREE.InstancedMesh(g, coinMat, COINS); m.frustumCulled = false; m.count = 0; scene.add(m); return m;
}));
const dummy = new THREE.Object3D();
function throwCoins(from, n) {
  for (let i = 0; i < n && coins.length < COINS; i++) {
    const a = UP + rand(-.42, .42) * Math.PI, s = rand(1.4, 3.3);
    coins.push({ x: (from.x - VW / 2) / UNIT + rand(-.15, .15), y: (from.y - VH / 2) / UNIT, z: i % 5 < 2 ? .7 : -.35, vx: Math.cos(a) * s * .75, vy: Math.sin(a) * s,
      rx: rand(0, 6), rz: rand(0, 6), sx: rand(-9, 9), sz: rand(-9, 9), t: 0, front: i % 5 < 2, size: rand(.8, 1.25) });
  }
}
function moveCoins(dt) {
  const halfW = view.w / 2 / UNIT, halfH = view.h / 2 / UNIT, count = [0, 0];
  for (let i = coins.length - 1; i >= 0; i--) {
    const c = coins[i];
    c.t += dt; c.vy -= 4.6 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.rx += c.sx * dt; c.rz += c.sz * dt;
    const room = Math.min(halfW - Math.abs(c.x), c.y + halfH, halfH - c.y);
    if (c.t > .3 && (c.y < -halfH || Math.abs(c.x) > halfW)) { coins.splice(i, 1); continue; }
    const s = c.size * Math.min(1, c.t * 9) * Math.min(1, Math.max(.001, (room - .03) * 6));
    dummy.position.set(c.x, c.y, c.z); dummy.rotation.set(c.rx, 0, c.rz); dummy.scale.setScalar(s); dummy.updateMatrix();
    const side = c.front ? 1 : 0;
    for (const m of coinMeshes[side]) m.setMatrixAt(count[side], dummy.matrix);
    count[side]++;
  }
  coinMeshes.forEach((pair, side) => pair.forEach(m => { m.count = count[side]; m.instanceMatrix.needsUpdate = true; }));
}

// ---------- Size ----------
let view = { w: VW, h: VH };
function resize(scale, width, height) {
  const pr = Math.min(window.devicePixelRatio || 1, 2);
  view = { w: width / scale, h: height / scale };
  for (const l of [back, front]) {
    l.renderer.setPixelRatio(pr); l.renderer.setSize(width, height, false);
    Object.assign(l.canvas.style, { left: (VW - view.w) / 2 + "px", top: (VH - view.h) / 2 + "px", width: view.w + "px", height: view.h + "px" });
  }
  res.value.set(Math.floor(width * pr), Math.floor(height * pr)); unitPx.value = scale * pr;
  flatCam.left = (VW - view.w) / 2; flatCam.right = (VW + view.w) / 2; flatCam.bottom = (VH - view.h) / 2; flatCam.top = (VH + view.h) / 2;
  flatCam.updateProjectionMatrix();
  deepCam.fov = 2 * Math.atan(view.h / UNIT / 2 / deepCam.position.z) * 180 / Math.PI; deepCam.aspect = view.w / view.h; deepCam.updateProjectionMatrix();
}

// ---------- Frame ----------
const emitters = [], tweens = [];
let clock = 0, raysState = { x: VW / 2, y: VH / 2, size: 0, a: 0, goal: 0, to: 0 }, beamA = 0, beamGoal = 0, blank = true;
const tween = (dur, fn, delay = 0) => tweens.push({ t: -delay, dur, fn });
const emit = (seconds, rate, spawn) => emitters.push({ left: seconds, rate, acc: 0, spawn, age: 0 });
const lightRgb = () => [light.r, light.g, light.b].map(c => Math.pow(Math.max(0, c), 1 / 2.2));

function step(dt, state) {
  clock += dt;
  for (let i = emitters.length - 1; i >= 0; i--) {
    const e = emitters[i]; e.age += dt; e.left -= dt;
    e.acc += (typeof e.rate === "function" ? e.rate(e.age) : e.rate) * dt;
    while (e.acc >= 1) { e.acc--; e.spawn(e.age); }
    if (e.left <= 0) emitters.splice(i, 1);
  }
  for (let i = tweens.length - 1; i >= 0; i--) {
    const w = tweens[i]; w.t += dt; if (w.t < 0) continue;
    const k = Math.min(1, w.t / w.dur); w.fn(k); if (k >= 1) tweens.splice(i, 1);
  }
  for (const p of pools) p.update(dt);
  moveCoins(dt);

  // Chest pose: state comes from game.js.
  light.lerp(v3(state.light), Math.min(1, dt * 16));
  pivot.visible = state.scale > .01;
  if (pivot.visible) {
    pivot.position.set((state.x - VW / 2) / UNIT, (VH / 2 - state.ground + state.y) / UNIT, 0);
    pivot.rotation.z = state.tilt;
    pivot.scale.set(state.scale * (1 + state.squash * .55), state.scale * (1 - state.squash), state.scale * (1 + state.squash * .55));
    pitch.rotation.x = state.pitch; turn.rotation.y = state.yaw;
    chest.pose({ lid: state.lid, glow: state.glow, pulse: state.pulse, light });
    const key = world.userData.key; key.target.position.copy(pivot.position); key.position.set(pivot.position.x - 1.8, pivot.position.y + 3.2, 3.6);
    world.updateMatrixWorld(true);
  }
  const c = lightRgb(), flick = .88 + .12 * Math.sin(clock * 31) * Math.sin(clock * 17), k = state.scale;
  const lift = Math.max(0, 1 - state.y / 420);
  shadow.put(state.x, VH - state.ground - 4, 560 * k * (.55 + .45 * lift), 120 * k * (.55 + .45 * lift), pivot.visible ? .62 * lift * state.fade : 0);
  if (pivot.visible) {
    const { H, D } = window.SpriteChest3D.size, gem = point(0, 0, 0, chest.gem), rl = point(-.53, H, D / 2 + .02), rr = point(.53, H, D / 2 + .02), key = point(0, H - .04, .4);
    const shut = 1 - Math.min(1, state.lid * 2.2);
    gemGlow.tint(c); gemGlow.put(gem.x, gem.y, 330 * k, 330 * k, state.pulse * .6 * shut * state.fade);
    seam.tint(c); seam.put((rl.x + rr.x) / 2, (rl.y + rr.y) / 2 + 3, Math.hypot(rr.x - rl.x, rr.y - rl.y) * 1.12, 150 * k * (.5 + state.glow * .6), Math.min(1.15, state.glow) * flick * shut * state.fade);
    seam.rotation.z = Math.atan2(rr.y - rl.y, rr.x - rl.x);
    keyGlow.tint(c); keyGlow.put(key.x, key.y, 130 * k, 130 * k, Math.min(1, state.glow) * .8 * flick * shut * state.fade);
    beamA += (beamGoal - beamA) * Math.min(1, dt * (beamGoal > beamA ? 14 : 4));
    const mouth = point(0, window.SpriteChest3D.size.H - .06, 0);
    beam.u.uT.value = clock; beam.put(mouth.x, mouth.y + 270, 640 * k, 560, beamA);
  } else for (const q of [gemGlow, seam, keyGlow, beam]) q.visible = false;

  const r = raysState;
  r.a += (r.goal - r.a) * Math.min(1, dt * (r.goal > r.a ? 9 : 5)); r.size += (r.to - r.size) * Math.min(1, dt * 7);
  rays.u.uT.value = clock; rays.put(r.x, r.y, r.size, r.size, r.a);

  // Draw: floor glows, chest, light on top of the chest | bursts in front of the sprite.
  const b = back.renderer, f = front.renderer;
  b.clear(); b.render(floor, flatCam); b.clearDepth(); b.render(world, deepCam); b.render(over, flatCam);
  f.clear(); f.render(air, flatCam); if (coinMeshes[1][0].count) { f.clearDepth(); f.render(airWorld, deepCam); }
  blank = false;
}
const holder = new THREE.Color(), v3 = hex => holder.set(hex);
function clear() {
  if (blank) return;
  emitters.length = tweens.length = coins.length = 0; for (const p of pools) p.n = 0;
  for (const q of [...rings, ...slashes, ...bolts, pop, halo, floorRing]) q.visible = false;
  for (const q of rings) q.taken = false;
  for (const q of bolts) q.owner = 0;
  Object.assign(raysState, { a: 0, goal: 0 }); beamA = beamGoal = 0;
  back.renderer.clear(); front.renderer.clear(); blank = true;
}

// ---------- Building blocks ----------
function ring(x, y, w, h, color, { dur = .6, delay = 0, a = 1 } = {}) {
  const q = rings.find(r => !r.visible && !r.taken) || rings[0]; q.taken = true; q.tint(color);
  tween(dur, k => {
    q.put(x, y, w, h, (1 - k) * a); q.u.uR.value = .06 + .82 * (1 - Math.pow(1 - k, 3)); q.u.uW.value = .035 + .05 * k;
    if (k >= 1) { q.visible = false; q.taken = false; }
  }, delay);
}
function flash(x, y, size, color, dur = .35, a = 1) { pop.tint(color); tween(dur, k => pop.put(x, y, size * (.7 + k * .5), size * (.7 + k * .5), a * Math.pow(1 - k, 2))); }
function spray(x, y, n, colors, { spread = .65, min = 250, max = 720, grav = 620, size = [4, 10], life = [.7, 1.4], star = .15, dir = UP } = {}) {
  for (let i = 0; i < n; i++) {
    const a = dir + rand(-spread, spread) * Math.PI, s = rand(min, max), st = Math.random() < star;
    sparks.spawn({ x: x + rand(-14, 14), y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, grav, drag: 1.7, max: rand(...life), size: rand(...size) * (st ? 2.6 : 1), shape: st ? 1 : 0, spin: rand(-3, 3), color: pick(colors), tw: st ? rand(8, 16) : 0 });
  }
}
// Confetti from both sides, aimed away from the sprite's face.
function cannons(x, up, n) {
  for (let i = 0; i < 100 * n; i++) {
    const s = i % 2 ? 1 : -1, a = UP + s * rand(.04, .3) * Math.PI, p = rand(420, 1000);
    confetti.spawn({ x: x - s * rand(120, 200), y: up - 170, vx: Math.cos(a) * p * .8, vy: Math.sin(a) * p, grav: 620, drag: 1.25, max: rand(2, 3.2), size: rand(11, 18), shape: 2, rot: rand(0, 6), spin: rand(-8, 8), color: rgb(pick(CONFETTI)), shrink: 0 });
  }
}
// A spot on the sprite in its Blender scene (x across, z up) -> layout pixels.
const on = (x, z) => ({ x: VW / 2 + x * 111.6, y: VH - 222 + (z - 2.09) * 111.6 });
let cuts = 0, bangs = 0;
function cut(th, x, y, w, h, angle, way, dur, span) {
  const q = slashes.find(s => !s.visible) || slashes[0]; q.tint(th.rays[1]); q.rotation.z = angle; q.u.uR.value = span;
  tween(dur + .16, k => { q.put(x, y, w * way, h, k < 1 ? 1.15 * Math.min(1, (1 - k) * 4) : 0); q.u.uT.value = (1 - Math.pow(1 - Math.min(1, k * (dur + .16) / dur), 2)) * 1.02 + Math.max(0, k - .6) * span; });
}
function bolt(th, x, y, w, h, angle, dur, delay = 0) {
  const seed = Math.random() * 50;
  tween(dur, k => { const q = bolts.find(b => b.owner === seed) || bolts.find(b => !b.owner); if (!q) return; q.owner = k < 1 ? seed : 0; q.tint(th.rays[1]); q.rotation.z = angle; q.u.uT.value = seed + Math.floor(k * 4); q.put(x, y, w, h, k < 1 ? 1.2 * (1 - k * k) : 0); }, delay);
}
const amt = reduced ? .3 : 1, Y = y => VH - y;
const mouthAt = () => point(0, window.SpriteChest3D.size.H, 0);

// ---------- What game.js calls ----------
window.chestFx = {
  theme, resize, step, clear,
  busy: () => emitters.length || tweens.length || coins.length || pools.some(p => p.n) || raysState.a > .01 || beamA > .01,
  // Front edge of the open chest, so the sprite can come out from behind it.
  rim() {
    const { H, D } = window.SpriteChest3D.size, l = point(-.53, H, D / 2 + .02), r = point(.53, H, D / 2 + .02), m = mouthAt();
    return { l: { x: l.x, y: Y(l.y) }, r: { x: r.x, y: Y(r.y) }, mouth: { x: m.x, y: Y(m.y) } };
  },
  appear(x, y) { ring(x, Y(y), 380, 380, [.75, .55, 1], { dur: .4, a: .7 }); spray(x, Y(y), 34 * amt, [[.75, .5, 1], [1, 1, 1], [1, .85, .5]], { spread: 1, min: 120, max: 460, grav: 0, life: [.35, .7], star: .4 }); },
  slam(x, y) {
    const g = Y(y);
    floorRing.tint([1, .93, .8]);
    tween(.55, k => { floorRing.put(x, g - 14, 980, 300, k < 1 ? (1 - k) * .9 : 0); floorRing.u.uR.value = .3 + .6 * (1 - Math.pow(1 - k, 3)); floorRing.u.uW.value = .05 + .05 * k; });
    for (let i = 0; i < 46 * amt; i++) {
      const s = i % 2 ? 1 : -1, p = rand(110, 200);
      dust.spawn({ x: x + s * p, y: g - 30 + rand(-14, 16), vx: s * rand(90, 520), vy: rand(10, 120), grav: -20, drag: 3.6, max: rand(.55, 1.1), size: rand(44, 105), shape: 3, rot: rand(0, 6), spin: rand(-1, 1), color: pick([[.86, .8, .76], [.74, .68, .68], [.95, .9, .84]]), shrink: -.8, alpha: .6 });
    }
    spray(x, g + 10, 26 * amt, [[1, .85, .5], [1, 1, 1]], { spread: .5, min: 200, max: 520, life: [.3, .7] });
  },
  knock(level) {
    const c = lightRgb(), a = point(-.5, .5, .34), b = point(.5, .5, .34);
    for (const [p, dir] of [[a, Math.PI * .78], [b, Math.PI * .22]]) spray(p.x, p.y, (9 + level * 7) * amt, [c, [1, 1, 1]], { dir, spread: .18, min: 160, max: 460 + level * 90, life: [.3, .75], size: [4, 9] });
  },
  // Sparkles spiral into the chest while the pressure builds.
  charge(seconds) {
    emit(seconds, age => (50 + 260 * age / seconds) * amt, () => {
      const m = mouthAt(), a = rand(0, TAU), d = rand(190, 330), x = m.x + Math.cos(a) * d, y = m.y + Math.sin(a) * d * .75;
      sparks.spawn({ x, y, vx: -Math.sin(a) * 130, vy: Math.cos(a) * 130, tx: m.x, ty: m.y, pull: 15, drag: 2.2, max: rand(.4, .65), size: rand(6, 13), shape: Math.random() < .3 ? 1 : 0, color: pick([lightRgb(), [1, 1, 1]]), shrink: .7 });
    });
  },
  // The gem settles on its colour. Gold gets a proper moment.
  verdict(kind) {
    const gold = kind === true || kind === "gold";
    if (kind === "ruby" || kind === "galaxy") {
      const cosmic = kind === "galaxy", g = point(0,0,0,chest.gem), palette = PALETTES[kind];
      const c = rgb(cosmic ? "#ff4fd8" : "#ff2f4f"), size = cosmic ? 870 : 490;
      flash(g.x,g.y,size,c,cosmic ? .65 : .4,cosmic ? 1.4 : 1);
      ring(g.x,g.y,size,size,c,{dur:cosmic ? .78 : .46});
      spray(g.x,g.y,(cosmic ? 160 : 48)*amt,palette.sparks.map(rgb),{spread:1,min:120,max:cosmic ? 690 : 430,grav:160,life:[.5,1.2],star:cosmic ? .85 : .45});
      if (cosmic) {
        ring(g.x,g.y,1050,1050,rgb("#bfeaff"),{dur:.9,delay:.12,a:.75});
        Object.assign(raysState,{x:g.x,y:g.y-90,size:300,to:910,goal:.7});
        rays.tint(...palette.rays.map(rgb));
      }
      return;
    }
    const g = point(0, 0, 0, chest.gem), c = gold ? [1, .74, .2] : [.36, .7, 1];
    flash(g.x, g.y, gold ? 620 : 330, c, gold ? .6 : .35, gold ? 1.3 : .8);
    ring(g.x, g.y, gold ? 760 : 380, gold ? 760 : 380, c, { dur: gold ? .7 : .4 });
    if (gold) ring(g.x, g.y, 980, 980, [1, .9, .55], { dur: .85, delay: .12, a: .7 });
    spray(g.x, g.y, (gold ? 110 : 26) * amt, gold ? PALETTES.gold.sparks.map(rgb) : [c, [1, 1, 1]], { spread: 1, min: 120, max: gold ? 620 : 340, grav: gold ? 260 : 120, life: [.5, 1.2], star: .45 });
    if (gold) Object.assign(raysState, { x: g.x, y: g.y - 90, size: 300, to: 820, goal: .6 }), rays.tint(...PALETTES.gold.rays.map(rgb));
  },
  open(th) {
    const m = mouthAt(), c = lightRgb();
    beam.tint([1, 1, 1], c); beamGoal = th.rarity === "galaxy" ? 1.4 : th.gold ? 1.25 : 1;
    flash(m.x, m.y + 30, 760, c, .4, 1.2);
    ring(m.x, m.y, 620, 380, c, { dur: .5 });
    spray(m.x, m.y, 130 * th.amount, [c, c, [1, 1, 1]], { spread: .4, min: 280, max: 860, life: [.6, 1.3] });
    if (th.gold) throwCoins(m, 40);
    raysState.goal *= .5;
  },
  reveal(th, x, y, isNew) {
    const up = Y(y);
    beamGoal = th.rarity === "galaxy" ? .6 : th.gold ? .5 : .32;
    flash(x, up, 1050, th.ring, .42, 1.5);
    ring(x, up, 760, 760, th.ring, { dur: .55 }); ring(x, up, 1000, 1000, th.rays[1], { dur: .75, delay: .07, a: .8 });
    rays.tint(...th.rays); Object.assign(raysState, { x, y: up, size: 260, to: th.rarity === "galaxy" ? 1250 : th.gold ? 1060 : th.rarity === "ruby" ? 1000 : 940, goal: th.gold ? 1.2 : 1 });
    spray(x, up, 110 * th.amount, th.sparks, { spread: 1, min: 260, max: 780, grav: 340, life: [.6, 1.4], star: .3 });
    if (th.rarity === "galaxy") spray(x, up, 58 * th.amount, [[1,1,1],rgb("#bfeaff")], {spread:1,min:100,max:640,grav:140,life:[.7,1.55],star:1});
    if (isNew) cannons(x, up, th.amount);
    if (th.gold) throwCoins({ x, y: up - 120 }, 20);
    emit(12, 26 * th.amount, () => motes.spawn({ x: x + rand(-230, 230), y: up + rand(-190, 90), vx: rand(-12, 12), vy: rand(25, 70), grav: -10, max: rand(1.4, 2.4), size: rand(6, 14) * (Math.random() < .35 ? 1.7 : 1), shape: Math.random() < .45 ? 1 : 0, tw: rand(5, 11), color: pick(th.sparks), shrink: .1 }));
  },
  // Rainbit: shakes the rain off, then a twirl flings the last of it.
  shake(th, x, y) {
    const up = Y(y), water = [[.42, .74, 1], [.3, .6, 1], [.62, .87, 1]];
    const drop = (side, power) => {
      const a = side > 0 ? rand(-.12, .36) * Math.PI : Math.PI - rand(-.12, .36) * Math.PI, s = rand(300, 880) * power, h = rand(-120, 170);
      (Math.random() < .6 ? rainFront : rainBack).spawn({ x: x + side * (125 - Math.abs(h - 20) * .3) + rand(-12, 12), y: up + h, vx: Math.cos(a) * s, vy: Math.sin(a) * s + 60,
        grav: 1150, drag: .5, max: rand(.6, 1.15), size: rand(24, 56), shape: 4, color: pick(water), shrink: .25 });
      if (Math.random() < .5) sparks.spawn({ x: x + side * 120, y: up + h, vx: Math.cos(a) * s * .6, vy: Math.sin(a) * s * .6, grav: 300, drag: 3, max: rand(.25, .5), size: rand(8, 20), color: [.6, .85, 1], alpha: .6 });
    };
    // Each flick throws water off the side he's turning towards.
    emit(.98, age => (60 + 150 * Math.min(1, age * 2.2)) * amt, age => drop(Math.sin(age * 32) > 0 ? 1 : -1, .75 + age * .35));
    tweens.push({ t: -1.0, dur: .3, fn() { for (let i = 0; i < 4 * amt; i++) drop(i % 2 ? 1 : -1, 1.25); } });
  },
  // Penguin: a snowball bounces on its head, then settles there.
  header(th, x, y) { const p = on(.28, 3.05); ring(p.x, p.y, 190, 90, [1, 1, 1], { dur: .28, a: .8 }); spray(p.x, p.y, 8 * amt, [[1, 1, 1], th.sparks[0]], { spread: .5, min: 120, max: 300, life: [.2, .45] }); },
  plop() { const p = on(.30, 3.2); for (let i = 0; i < 14 * amt; i++) { const a = rand(0, TAU); dust.spawn({ x: p.x, y: p.y, vx: Math.cos(a) * rand(60, 190), vy: Math.sin(a) * rand(30, 110) + 40, drag: 3.4, max: rand(.35, .7), size: rand(18, 40), shape: 3, rot: a, color: [.95, .93, .9], shrink: -.6, alpha: .45 }); } },
  // Bunny: finds a carrot.
  treasure(th, x, y, isNew) {
    const p = on(.36, 3.38), purple = [1, .58, .2], bits = [purple, [1, 1, 1], [.6, .92, .4], [1, .85, .45]];
    halo.tint(purple); tween(1.75, k => halo.put(p.x, p.y, 520, 520, Math.min(1, k * 9) * Math.min(1, (1 - k) * 5) * (.85 + .15 * Math.sin(k * 40))));
    flash(p.x, p.y, 420, purple, .4, 1); ring(p.x, p.y, 460, 460, purple, { dur: .5 }); ring(p.x, p.y, 760, 760, [1, .9, .7], { dur: .7, delay: .08, a: .7 });
    spray(p.x, p.y, 60 * amt, bits, { spread: 1, min: 140, max: 520, grav: 160, life: [.5, 1.2], star: .5 });
    emit(1.4, 34 * amt, () => { const a = rand(0, TAU), d = rand(30, 120); sparks.spawn({ x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d * .7, vx: 0, vy: rand(10, 50), max: rand(.4, .9), size: rand(14, 34), shape: 1, tw: rand(8, 16), spin: rand(-2, 2), color: pick(bits), shrink: .3 }); });
    if (isNew) cannons(x, Y(y), th.amount);
  },
  // Frog: a puff to start the backflip, one to land it, and drifting stars.
  jet(th, x, y) {
    const puff = (px, py, dir) => { for (let i = 0; i < 16 * amt; i++) { const a = dir + rand(-.3, .3), s = rand(120, 430); dust.spawn({ x: px, y: py, vx: Math.cos(a) * s, vy: Math.sin(a) * s, drag: 3, max: rand(.4, .9), size: rand(20, 54), shape: 3, rot: rand(0, 6), color: [.93, .97, 1], shrink: -.9, alpha: .55 }); } };
    puff(x + 60, Y(y) - 60, -UP); tweens.push({ t: -1.56, dur: .05, fn(k) { if (k >= 1) { puff(x + 110, Y(y) + 10, 0); puff(x - 110, Y(y) + 10, Math.PI); } } });
    emit(1.7, 30 * amt, () => { const a = rand(0, TAU), d = rand(150, 330); motes.spawn({ x: x + Math.cos(a) * d, y: Y(y) + Math.sin(a) * d * .7, vx: -Math.sin(a) * 40, vy: Math.cos(a) * 40, max: rand(.8, 1.6), size: rand(16, 38), shape: 1, tw: rand(4, 9), color: pick(th.sparks), shrink: .1 }); });
  },
  // Dragon: lands with a stomp, then roars.
  stomp(th, x) {
    window.chestFx.slam(x, 398);
    spray(x, Y(398), 40 * amt, th.sparks, { spread: .5, min: 260, max: 760, life: [.4, .9], size: [5, 12] });
  },
  roar(th) {
    const p = on(-.03, 2.2);
    for (let i = 0; i < 6; i++) ring(p.x, p.y, 620 + i * 60, 560 + i * 55, i % 2 ? th.rays[1] : [1, 1, 1], { dur: .5, delay: i * .125, a: .75 });
    emit(.75, 150 * amt, () => { const a = rand(0, TAU), s = rand(420, 900); sparks.spawn({ x: p.x + Math.cos(a) * 130, y: p.y + Math.sin(a) * 130, vx: Math.cos(a) * s, vy: Math.sin(a) * s, drag: 2.4, max: rand(.25, .5), size: rand(6, 15), color: pick(th.sparks) }); });
  },
  // Red panda: two swings and a whirl of bamboo, then a pose.
  slash(th, x, y) { const n = cuts++ % 2; cut(th, x + (n ? -10 : 20), Y(y) - 10, 640, 470, n ? 2.7 : -.35, n ? -1 : 1, .26, .62); },
  whirl(th, x, y) { cuts = 0; cut(th, x, Y(y) - 20, 760, 300, -.12, 1, .46, .85); spray(x, Y(y) - 20, 50 * amt, th.sparks, { spread: 1, min: 260, max: 640, grav: 120, life: [.3, .8], star: .4 }); },
  pose(th, x, y, isNew) {
    const p = on(1.72, 2.7);
    for (const [size, spin] of [[230, 1.2], [130, -2]]) sparks.spawn({ x: p.x, y: p.y, vx: 0, vy: 0, max: .7, size, shape: 1, spin, color: [1, 1, 1], shrink: .5 });
    flash(p.x, p.y, 260, th.ring, .4, .8); window.chestFx.tada(th, x, y, isNew);
  },
  // Hedgehog: spins until he's a blur, then stops dead.
  spin(th, x, y) {
    for (let i = 0; i < 7; i++) ring(x, Y(y) + 90 - i * 34, 560 - i * 20, 130, i % 2 ? [1, .86, .5] : th.rays[0], { dur: .42, delay: i * .09, a: .6 });
    emit(1.25, age => 190 * Math.max(.1, 1 - age / 1.2) * amt, () => { const s = Math.random() < .5 ? 1 : -1; sparks.spawn({ x: x + s * rand(90, 170), y: Y(y) + rand(-150, 130), vx: s * rand(160, 560), vy: rand(-20, 60), drag: 2.6, max: rand(.25, .6), size: rand(5, 13), shape: Math.random() < .3 ? 1 : 0, color: pick([...th.sparks, [1, .8, .4]]) }); });
  },
  snap(th, x, y, isNew) {
    const p = on(.1, 2.0); flash(p.x, p.y, 330, [1, .9, .6], .4, 1);
    for (const spin of [0, .785]) sparks.spawn({ x: p.x, y: p.y, max: .55, size: spin ? 150 : 260, shape: 1, rot: spin, color: [1, .95, .8], shrink: .3 });
    window.chestFx.tada(th, x, y, isNew);
  },
  // Fox: lightning on every headbang, then the howl.
  bang(th, x, y) { const n = bangs++; for (const s of [-1, 1]) bolt(th, x + s * rand(190, 285), Y(y) + rand(-10, 40), 210, 400, s * rand(-.2, .3), .2 + n % 4 * .02); spray(x, Y(398), 12 * amt, th.sparks, { spread: .45, min: 160, max: 460, life: [.25, .5] }); },
  scream(th, x, y, isNew) {
    bangs = 0;
    [-330, -235, -150, 150, 235, 330].forEach((dx, i) => { bolt(th, x + dx, Y(y) + 20, 240, 440, -dx / 900, .3, i % 3 * .07); bolt(th, x + dx * .9, Y(y) + 10, 240, 430, dx / 900, .22, .3 + i % 3 * .1); });
    const p = on(-.03, 2.2); flash(p.x, p.y, 700, th.rays[1], .4, 1);
    for (let i = 0; i < 4; i++) ring(p.x, p.y, 700 + i * 70, 640 + i * 60, i % 2 ? [1, 1, 1] : th.rays[1], { dur: .55, delay: i * .12, a: .75 });
    if (isNew) cannons(x, Y(y), th.amount);
  },
  // Bee: somebody takes a bite of honeycomb, and later it grows back.
  crunch(th) {
    const p = on(.98, 2.82), gold = th.gold, dough = gold ? [[1, .82, .35], [1, .95, .7]] : [[1, .80, .30], [1, .62, .08], [1, .92, .6]];
    flash(p.x, p.y, 240, [1, .93, .75], .25, .9);
    for (let i = 0; i < 46 * amt; i++) { const a = rand(-.5, 1.7), s = rand(120, 640); sparks.spawn({ x: p.x + rand(-22, 22), y: p.y + rand(-22, 22), vx: Math.cos(a) * s, vy: Math.sin(a) * s, grav: 900, drag: 1.2, max: rand(.4, .95), size: rand(4, 11), color: pick(dough), shrink: .4 }); }
    for (let i = 0; i < 9 * amt; i++) { const a = rand(-.4, 1.8); dust.spawn({ x: p.x, y: p.y, vx: Math.cos(a) * rand(50, 170), vy: Math.sin(a) * rand(50, 150), drag: 3, max: rand(.35, .7), size: rand(24, 52), shape: 3, rot: rand(0, 6), color: gold ? [1, .9, .6] : [.98, .88, .7], shrink: -.8, alpha: .4 }); }
  },
  regrow(th) {
    const p = on(.95, 2.85);
    ring(p.x, p.y, 260, 260, th.ring, { dur: .4 }); flash(p.x, p.y, 260, [1, .92, .7], .35, .9);
    for (let i = 0; i < 16 * amt; i++) { const a = rand(0, TAU); dust.spawn({ x: p.x, y: p.y, vx: Math.cos(a) * rand(70, 220), vy: Math.sin(a) * rand(60, 190), drag: 3.2, max: rand(.4, .8), size: rand(22, 50), shape: 3, rot: a, color: [1, .97, .9], shrink: -.7, alpha: .5 }); }
    spray(p.x, p.y, 18 * amt, th.sparks, { spread: 1, min: 120, max: 380, life: [.4, .8], star: .6 });
  },
  // Duckling: the egg cracks, bursts, and puts itself back together.
  crack(th) { const p = on(0, 1.35); for (let i = 0; i < 10 * amt; i++) { const s = Math.random() < .5 ? 1 : -1; dust.spawn({ x: p.x + s * rand(70, 100), y: p.y + rand(-50, 50), vx: s * rand(30, 140), vy: rand(-20, 60), grav: 240, drag: 2, max: rand(.3, .6), size: rand(12, 28), shape: 3, rot: rand(0, 6), color: [.75, .77, .8], shrink: -.3, alpha: .45 }); } },
  shatter(th) {
    const p = on(0, 1.6), stone = th.gold ? [[1, .88, .5], [1, .97, .8]] : [[1, .98, .93], [.55, .82, .88], [1, .88, .4]];
    flash(p.x, p.y, 420, [1, 1, .95], .3, 1); ring(p.x, p.y, 620, 480, th.ring, { dur: .45 });
    spray(p.x, p.y, 60 * amt, stone, { spread: 1, min: 240, max: 760, grav: 520, life: [.4, .9], size: [5, 13] });
    for (let i = 0; i < 18 * amt; i++) { const a = rand(0, TAU); dust.spawn({ x: p.x, y: p.y, vx: Math.cos(a) * rand(120, 360), vy: Math.sin(a) * rand(80, 260), drag: 3, max: rand(.4, .9), size: rand(30, 70), shape: 3, rot: a, color: th.gold ? [1, .92, .65] : [.8, .82, .85], shrink: -.8, alpha: .4 }); }
  },
  rebuild(th) {      // sparks click in from the feet up, quicker and quicker
    emit(.68, age => (18 + 120 * age) * amt, age => { const p = on(rand(-.85, .7), .8 + Math.min(1, age / .66) * 1.15); sparks.spawn({ x: p.x, y: p.y, vx: rand(-60, 60), vy: rand(20, 130), grav: 200, drag: 2, max: rand(.18, .4), size: rand(10, 24), shape: 1, tw: 12, color: pick(th.sparks), shrink: .5 }); });
  },
  thunk(th, x) {
    const p = on(.25, 2.95);
    ring(p.x, p.y, 420, 130, [1, 1, 1], { dur: .35, a: .8 });
    for (const s of [-1, 1]) for (let i = 0; i < 9 * amt; i++) dust.spawn({ x: p.x + s * 80, y: p.y, vx: s * rand(120, 360), vy: rand(-10, 90), drag: 3.4, max: rand(.35, .7), size: rand(24, 56), shape: 3, rot: rand(0, 6), color: [.93, .97, .9], shrink: -.7, alpha: .45 });
    spray(x, Y(398), 16 * amt, th.sparks, { spread: .5, min: 160, max: 460, life: [.3, .6] });
  },
  tada(th, x, y, isNew) {
    if (isNew) cannons(x, Y(y), th.amount);
    ring(x, Y(y) - 20, 640, 640, th.ring, { dur: .5, a: .7 });
    for (const s of [-1, 1]) spray(x + s * 130, Y(y) + 40, 26 * amt, th.sparks, { dir: UP - s * .7, spread: .22, min: 160, max: 520, grav: 380, life: [.5, 1.1], star: .5 });
  },
  hide() { raysState.goal = 0; beamGoal = 0; emitters.length = 0; },
  trail(th, x, y) { for (let i = 0; i < 3; i++) sparks.spawn({ x: x + rand(-12, 12), y: Y(y) + rand(-12, 12), vx: rand(-40, 40), vy: rand(-40, 40), drag: 2, max: rand(.25, .55), size: rand(8, 18), shape: i ? 0 : 1, color: pick(th.sparks) }); },
  land(th, x, y, isNew) {
    ring(x, Y(y), isNew ? 230 : 130, isNew ? 230 : 130, th.ring, { dur: .4 });
    spray(x, Y(y), (isNew ? 46 : 12) * amt, th.sparks, { spread: 1, min: 80, max: isNew ? 380 : 200, grav: 200, life: [.3, .8], star: .4 });
  },
  party() {
    for (let i = 0; i < 150 * amt; i++) confetti.spawn({ x: rand(90, VW - 90), y: rand(VH - 90, VH + 160), vx: rand(-60, 60), vy: rand(-260, -40), grav: 210, drag: 1, max: rand(2, 3.4), size: rand(11, 18), shape: 2, rot: rand(0, 6), spin: rand(-8, 8), color: rgb(pick(CONFETTI)), shrink: 0 });
  }
};
document.body.classList.add("has-fx");
} catch (error) {
  console.warn("Animal Chest: 3D off -", error);
  window.chestFx = undefined;
  for (const c of canvases) c.remove();
}
})();
