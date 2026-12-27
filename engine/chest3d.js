// The 3D gem chest: same design as the original chest, rebuilt with a hollow inside,
// bevelled edges and a hinged lid so it can open live. Used by effects.js.
// Units: 1 = chest width. The chest stands on y = 0 and faces +z.
(function () {
"use strict";
const THREE = window.THREE;
if (!THREE || !window.CHEST_TEXTURES) return;

// ---------- Geometry helpers ----------
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// Rounded box: soft edges are what catch the light.
function rbox(w, h, d, r = .012, seg = 2) {
  const n = seg * 2 + 1, g = new THREE.BoxGeometry(1, 1, 1, n, n, n).toNonIndexed();
  const p = g.attributes.position, nor = g.attributes.normal, half = .5 / n, v = new THREE.Vector3();
  r = Math.min(r, w / 2, h / 2, d / 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    v.set(x - Math.sign(x) * half, y - Math.sign(y) * half, z - Math.sign(z) * half);
    for (const k of ["x", "y", "z"]) if (Math.abs(v[k]) < .5 - half * 2.01) v[k] = 0;
    v.normalize();
    p.setXYZ(i, Math.sign(x) * (w / 2 - r) + v.x * r, Math.sign(y) * (h / 2 - r) + v.y * r, Math.sign(z) * (d / 2 - r) + v.z * r);
    nor.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

// Smooth normals across gentle bends, keep hard corners hard.
function crease(g, limit = .7) {
  if (g.index) g = g.toNonIndexed();
  const p = g.attributes.position, faces = [], byPoint = new Map();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const key = i => Math.round(p.getX(i) * 2e4) + "," + Math.round(p.getY(i) * 2e4) + "," + Math.round(p.getZ(i) * 2e4);
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    const n = b.clone().sub(a).cross(c.clone().sub(a)), area = n.length(); n.normalize();
    faces.push(n);
    for (let j = 0; j < 3; j++) { const k = key(i + j); if (!byPoint.has(k)) byPoint.set(k, []); byPoint.get(k).push([n, area]); }
  }
  const out = new Float32Array(p.count * 3), sum = new THREE.Vector3(), cos = Math.cos(limit);
  for (let i = 0; i < p.count; i++) {
    const n = faces[Math.floor(i / 3)]; sum.set(0, 0, 0);
    for (const [m, w] of byPoint.get(key(i))) if (m.dot(n) > cos) sum.addScaledVector(m, w);
    sum.normalize().toArray(out, i * 3);
  }
  g.setAttribute("normal", new THREE.BufferAttribute(out, 3));
  return g;
}

// Curved bar following the lid's arch (angles from the front edge, over the top, to the back).
function arch(r0, r1, a0, a1, width, bevel, steps) {
  const s = new THREE.Shape(), at = (r, a) => [Math.cos(a) * r, Math.sin(a) * r];
  a0 += bevel / r1; a1 -= bevel / r1; r0 += bevel; r1 -= bevel;
  for (let i = 0; i <= steps; i++) { const q = at(r1, a0 + (a1 - a0) * i / steps); i ? s.lineTo(...q) : s.moveTo(...q); }
  if (r0 > bevel * 2) for (let i = steps; i >= 0; i--) s.lineTo(...at(r0, a0 + (a1 - a0) * i / steps));
  const g = new THREE.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, steps: 1, curveSegments: 1 });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  g.rotateY(-Math.PI / 2);           // shape x -> chest z, extrusion -> chest x
  return crease(g);
}

function paint(g, fn) {              // vertex colours: plank variation and baked shading
  const p = g.attributes.position, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const c = fn(p.getX(i), p.getY(i), p.getZ(i)); col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2]; }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}
function uvs(g, fn) {
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { const c = fn(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i)); uv[i * 2] = c[0]; uv[i * 2 + 1] = c[1]; }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}
const flatUV = (g, s = 1.1) => uvs(g, (x, y, z, nx, ny, nz) =>
  Math.abs(ny) > .7 ? [x * s, z * s] : Math.abs(nx) > .7 ? [z * s, y * s] : [x * s, y * s]);
const white = g => paint(g, () => [1, 1, 1]);
const metal = g => white(flatUV(g.index ? g.toNonIndexed() : g));

function merge(list) {
  const out = new THREE.BufferGeometry();
  for (const [name, size] of [["position", 3], ["normal", 3], ["uv", 2], ["color", 3]]) {
    const total = list.reduce((n, g) => n + g.attributes[name].array.length, 0), arr = new Float32Array(total);
    let o = 0;
    for (const g of list) { arr.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  return out;
}

// The oak texture holds three planks stacked in v; each real plank uses one of them.
function woodUV(g, along, across, size) {
  const row = Math.floor(rnd() * 3), u0 = rnd(), tone = .86 + rnd() * .3, warm = rnd() * .08;
  uvs(g, (x, y, z) => {
    const q = { x, y, z };
    return [q[along] * .85 + u0, (row + .06 + .88 * Math.min(1, Math.max(0, across(q) / size + .5))) / 3];
  });
  return paint(g, () => [tone + warm, tone, tone - warm]);
}
const plank = (len, h, t) => woodUV(rbox(len, h, t, .011), "x", q => q.y, h);

// ---------- Build ----------
const W = 1, D = .66, H = .48, R = .318, OPEN = -1.95;

function build() {
  const load = (name, srgb) => {
    const t = new THREE.Texture(), img = new Image();
    img.onload = () => { t.needsUpdate = true; };
    img.src = window.CHEST_TEXTURES[name]; t.image = img;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const oakMR = load("oak-metal-rough"), goldMR = load("gold-metal-rough");
  const wood = new THREE.MeshStandardMaterial({ map: load("oak-color", true), normalMap: load("oak-normal"), roughnessMap: oakMR,
    color: 0xffe2c4, roughness: .82, metalness: 0, vertexColors: true, normalScale: new THREE.Vector2(.9, .9), envMapIntensity: .9 });
  const gold = new THREE.MeshStandardMaterial({ map: load("gold-color", true), normalMap: load("gold-normal"), roughnessMap: goldMR,
    color: 0xfff0bd, roughness: .56, metalness: 1, vertexColors: true, normalScale: new THREE.Vector2(.28, .28), envMapIntensity: 1.5 });
  const velvet = new THREE.MeshStandardMaterial({ color: 0x5a2478, roughness: .8, side: THREE.DoubleSide, emissive: 0xffffff, emissiveIntensity: 0, envMapIntensity: .4 });
  const dark = new THREE.MeshBasicMaterial({ color: 0x140a08 });
  const keyhole = new THREE.MeshBasicMaterial({ color: 0x0c0508, toneMapped: false });

  const baseWood = [], baseGold = [], lidWood = [], lidGold = [];
  const add = (list, g, x = 0, y = 0, z = 0) => { g.translate(x, y, z); list.push(g); return g; };

  // Body: three planks a side.
  const ph = .141, gap = .145;
  for (let i = 0; i < 3; i++) {
    const y = .044 + ph / 2 + i * gap;
    add(baseWood, plank(W - .03, ph, .05), 0, y, D / 2 - .035);
    add(baseWood, plank(W - .03, ph, .05), 0, y, -D / 2 + .035);
    for (const s of [-1, 1]) add(baseWood, plank(D - .05, ph, .05).rotateY(Math.PI / 2), s * (W / 2 - .035), y, 0);
  }
  // Gold frame.
  const frame = (list, y, h, w, d, t) => {
    for (const s of [-1, 1]) {
      add(list, metal(rbox(w, h, t, .013)), 0, y, s * (d - t) / 2);
      add(list, metal(rbox(t, h, d - .01, .013)), s * (w - t) / 2, y, 0);
    }
  };
  frame(baseGold, .032, .064, W + .05, D + .05, .07);
  frame(baseGold, H - .024, .052, W + .04, D + .04, .07);
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    add(baseGold, metal(rbox(.115, H - .02, .115, .018)), x * (W / 2 - .035), H / 2, z * (D / 2 - .035));
    add(baseGold, metal(rbox(.135, .05, .135, .02)), x * (W / 2 - .035), .012, z * (D / 2 - .035));
  }
  const rivet = (list, x, y, z, r = .015) => add(list, metal(new THREE.SphereGeometry(r, 12, 8)), x, y, z);
  for (const x of [-.27, .27]) for (const z of [-1, 1]) {
    add(baseGold, metal(rbox(.082, H - .06, .03, .01)), x, H / 2, z * (D / 2 - .002));
    for (const y of [.13, .24, .35]) rivet(baseGold, x, y, z * (D / 2 + .013));
  }
  for (const x of [-1, 1]) for (const y of [.13, .24, .35]) {
    rivet(baseGold, x * (W / 2 - .035), y, D / 2 + .022, .013);
    rivet(baseGold, x * (W / 2 + .022), y, D / 2 - .035, .013);
  }
  // Side handles.
  for (const s of [-1, 1]) {
    const ring = new THREE.TorusGeometry(.095, .017, 10, 24, Math.PI);
    ring.rotateZ(Math.PI); ring.rotateY(Math.PI / 2); ring.rotateZ(s * .22);
    add(baseGold, metal(ring), s * (W / 2 + .035), .3, 0);
    for (const z of [-.095, .095]) add(baseGold, metal(rbox(.05, .06, .05, .014)), s * (W / 2 + .012), .305, z);
  }

  const mesh = (g, m, shadow = true) => { const o = new THREE.Mesh(g, m); o.castShadow = shadow; o.receiveShadow = true; return o; };
  const root = new THREE.Group(), lid = new THREE.Group();
  root.add(mesh(merge(baseWood), wood), mesh(merge(baseGold), gold));

  // Inside: dark backing behind the plank gaps, velvet lining, a heap of gold.
  const back = new THREE.Mesh(new THREE.BoxGeometry(W - .1, H - .05, D - .1), dark); back.material.side = THREE.BackSide;
  back.position.y = H / 2; root.add(back);
  const lining = new THREE.Mesh(new THREE.BoxGeometry(W - .13, H - .05, D - .13), velvet);
  lining.geometry.deleteAttribute("uv"); lining.position.y = H / 2 - .005;
  const idx = [...lining.geometry.index.array].filter((_, i) => Math.floor(i / 6) !== 2);   // no top face
  lining.geometry.setIndex(idx); root.add(lining);
  const heap = [];
  for (let i = 0; i < 90; i++) {
    const g = new THREE.CylinderGeometry(.05, .05, .013, 18, 1), a = rnd() * 6.28, r = Math.sqrt(rnd());
    const x = Math.cos(a) * r * .38, z = Math.sin(a) * r * .22;
    g.rotateX((rnd() - .5) * 1.1); g.rotateZ((rnd() - .5) * 1.1);
    add(heap, metal(g), x, .3 + .09 * (1 - r * r) + rnd() * .02, z);
  }
  root.add(mesh(merge(heap), gold, false));

  // Lid: arched planks, gold bands, end caps, rim.
  const count = 7;
  for (let i = 0; i < count; i++) {
    const a0 = Math.PI * i / count + .006, a1 = Math.PI * (i + 1) / count - .006, mid = (a0 + a1) / 2;
    const g = arch(R - .045, R - .004, a0, a1, W - .03, .007, 5);
    add(lidWood, woodUV(g, "x", q => Math.atan2(q.y, q.z) - mid, a1 - a0));
  }
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
    const y0 = i * .1 + .003, y1 = Math.min((i + 1) * .1 - .003, R - .035), sh = new THREE.Shape(), r = R - .04, N = 6;
    const xAt = y => Math.sqrt(Math.max(0, r * r - y * y));
    sh.moveTo(-xAt(y0), y0); sh.lineTo(xAt(y0), y0);
    for (let k = 1; k <= N; k++) { const y = y0 + (y1 - y0) * k / N; sh.lineTo(xAt(y), y); }
    for (let k = N; k >= 1; k--) { const y = y0 + (y1 - y0) * k / N; sh.lineTo(-xAt(y), y); }
    const g = crease(new THREE.ExtrudeGeometry(sh, { depth: .03, bevelEnabled: false })); g.rotateY(Math.PI / 2);
    add(lidWood, woodUV(g, "z", q => q.y - (y0 + y1) / 2, .1), s * (W / 2 - .04) - .015, 0, 0);
  }
  for (const [x, w, r] of [[-W / 2 + .025, .07, .024], [W / 2 - .025, .07, .024], [-.27, .082, .018], [.27, .082, .018]]) {
    add(lidGold, metal(arch(R - .03, R + r, 0, Math.PI, w, .009, 28)), x);
    for (const a of [.35, .8, 1.25, 1.9, 2.4]) rivet(lidGold, x, Math.sin(a) * (R + r), Math.cos(a) * (R + r), .013);
  }
  const lidFrame = []; frame(lidFrame, .02, .044, W + .05, D + .05, .075); lidGold.push(...lidFrame);

  // Lock.
  add(lidGold, metal(rbox(.19, .235, .055, .022, 3)), 0, -.035, D / 2 + .04);
  add(lidGold, metal(rbox(.23, .05, .05, .016)), 0, .066, D / 2 + .036);
  const bezel = new THREE.TorusGeometry(.05, .009, 10, 28); add(lidGold, metal(bezel), 0, -.04, D / 2 + .068);
  for (const x of [-1, 1]) for (const y of [.036, -.125]) rivet(lidGold, x * .07, y, D / 2 + .066, .011);
  const hole = new THREE.Shape(); hole.absarc(0, .012, .019, -.9, Math.PI + .9, false); hole.lineTo(-.016, -.032); hole.lineTo(.016, -.032);
  const key = new THREE.Mesh(new THREE.ShapeGeometry(hole, 12), keyhole); key.position.set(0, -.042, D / 2 + .0695); lid.add(key);

  // Gem in a gold setting.
  const top = R + .012;
  add(lidGold, metal(crease(new THREE.CylinderGeometry(.1, .135, .05, 8, 1), .3)), 0, top + .008);
  add(lidGold, metal(crease(new THREE.CylinderGeometry(.118, .1, .03, 8, 1), .3)), 0, top + .045);
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2, g = metal(rbox(.026, .1, .026, .01));
    g.rotateX(.42); g.rotateY(Math.PI / 2 - a); add(lidGold, g, Math.cos(a) * .125, top + .085, Math.sin(a) * .125);
  }
  const cut = [new THREE.CylinderGeometry(.088, .15, .058, 8, 1).translate(0, .029, 0), new THREE.CylinderGeometry(.15, .02, .11, 8, 1).translate(0, -.055, 0)]
    .map(g => white(flatUV(g.toNonIndexed())));
  const gemGeo = merge(cut);
  const gemBack = new THREE.MeshStandardMaterial({ color: 0xa24bff, roughness: .08, metalness: .35, flatShading: true, side: THREE.BackSide, emissive: 0x9a3dff, emissiveIntensity: .7, envMapIntensity: 1.6 });
  const gemFront = new THREE.MeshStandardMaterial({ color: 0xa24bff, roughness: .04, metalness: .25, flatShading: true, transparent: true, opacity: .74, emissive: 0x8a2be8, emissiveIntensity: .3, envMapIntensity: 2.2 });
  const gem = new THREE.Group(); gem.add(mesh(gemGeo, gemBack), mesh(gemGeo, gemFront, false));
  gem.position.y = top + .115; gem.rotation.y = .39; lid.add(gem);

  const lidInner = new THREE.Mesh(new THREE.CylinderGeometry(R - .052, R - .052, W - .085, 24, 1, false, 0, Math.PI), velvet);
  lidInner.rotation.z = Math.PI / 2; lidInner.rotation.order = "ZYX";
  lid.add(mesh(merge(lidWood), wood), mesh(merge(lidGold), gold), lidInner);

  // Hinge at the back edge.
  const hinge = new THREE.Group(); hinge.position.set(0, H + .004, -D / 2);
  lid.position.set(0, 0, D / 2); hinge.add(lid); root.add(hinge);

  const lamp = new THREE.PointLight(0xffffff, 0, 3, 1.6); lamp.position.set(0, .6, .06); root.add(lamp);
  const col = new THREE.Color(), tmp = new THREE.Color(), warm = new THREE.Color();
  return {
    root, lid, gem, gold, wood, open: OPEN,
    // state: lid 0..1, glow 0..2, light "#rrggbb"-style THREE.Color, pulse 0..1
    pose(state) {
      hinge.rotation.x = OPEN * state.lid;
      col.copy(state.light);
      warm.copy(col); warm.g = Math.max(warm.g, warm.r * .58);      // keeps gold light golden instead of pink
      lamp.color.copy(warm); lamp.intensity = state.glow * (1.2 + state.lid * .9);
      velvet.color.setRGB(.103, .018, .19).lerp(tmp.copy(warm).multiplyScalar(.42), Math.min(1, state.glow));   // lining picks up the light
      velvet.emissive.copy(warm); velvet.emissiveIntensity = state.glow * .1;
      keyhole.color.setRGB(.05, .02, .03).lerp(tmp.copy(col).multiplyScalar(1.5), Math.min(1, state.glow));
      for (const m of [gemBack, gemFront]) m.color.copy(col);
      gemBack.emissive.copy(col); gemFront.emissive.copy(col);
      gemBack.emissiveIntensity = .25 + state.pulse * .5; gemFront.emissiveIntensity = .04 + state.pulse * .14;
    }
  };
}

// Studio reflections, so the gold has something to reflect.
function studio(renderer) {
  const s = new THREE.Scene();
  const panel = (w, h, d, x, y, z, r, g, b) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    m.material.color.setRGB(r, g, b); m.position.set(x, y, z); s.add(m);
  };
  panel(20, 20, 20, 0, 0, 0, .22, .18, .24);
  panel(9, .2, 4, -1, 9, 3.5, 9, 8.6, 8);          // big soft light overhead
  panel(9, .2, 3, 0, 9, -5, 3.6, 3.5, 3.8);        // second strip, catches flat tops
  panel(.2, 9, 3, -9, 1, 4, 8, 7, 5.6);            // warm side
  panel(.2, 8, 2, 9, 1, 2, 2.6, 3.6, 6.5);         // cool rim
  panel(2.4, 5, .2, 4, 1.5, 9.5, 5, 4.7, 4.3);     // window in front
  panel(1.2, 5, .2, -3.4, 1, 9.5, 3, 2.8, 2.6);
  panel(14, .2, 14, 0, -9, 0, .4, .27, .18);
  const pm = new THREE.PMREMGenerator(renderer), env = pm.fromScene(s, .02).texture;
  pm.dispose();
  return env;
}

window.SpriteChest3D = { build, studio, size: { W, H, D } };
})();
