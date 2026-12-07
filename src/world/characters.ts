// 숲속 친구들: four families of three stages each.
//   squirrel (seed):   도토리 seed → 다람이 sprout → 보리 flower
//   owl      (egg):    솜털이 egg1 → 부엉이 egg2  → 박사 bird
//   rabbit   (rabbit): 콩콩이 rabbit1 → 깡총이 rabbit2 → 달토끼 rabbit3
//   turtle   (turtle): 동글이 turtle1 → 엉금이 turtle2 → 장수 turtle3
// Models face +z, feet on y = 0, about 1.1 units tall. Built from a lathe body plus small
// outlined blobs, toon shaded.
import * as THREE from "three";
import type { Band, Kind } from "../../shared/protocol";
import { INK, inkBack, inkFlat, toon } from "./kit";
import { freezeStatic } from "./merge";

export const PAL = {
  acorn: "#efc994", cap: "#8a5a36", capDeep: "#6f4529",
  squirrel: "#d9945a", squirrelDeep: "#b8723c", belly: "#f7e3c4", pouch: "#fbe2cf", earIn: "#f3b3a6",
  bori: "#e2a25e", boriDeep: "#c98a48", boriTip: "#fbead0",
  fluff: "#f5f0e6", owl: "#b99472", owlDeep: "#8f6a4d", owlBelly: "#f2e3c9",
  scholar: "#8a6c54", scholarDeep: "#6e5341", disc: "#fbf3e2", beak: "#ffae4a", gold: "#e8b830", board: "#3a3436",
  blush: "#ffa9bb", shell: "#fff6e3",
  bunny: "#fbf4f0", bunnyDeep: "#ecd9d2", bunnyNose: "#f58fa0", clover: "#7cc46a",
  hare: "#e6c49c", hareDeep: "#c69a6c", scarf: "#e0574c",
  moonBun: "#ebe6f7", moonDeep: "#c8bfe3", cape: "#34427a",
  turtle: "#a6d87e", turtleDeep: "#6fa552", turtle2: "#8fca6c", tBelly: "#f4ecc0", leaf: "#5fb85a",
  tShell: "#b07c4c", tShellDeep: "#7f5636", straw: "#f0d38c",
  sage: "#9fbf8a", sageDeep: "#76966a", moss: "#5d7d4c", mossDeep: "#435c36", beard: "#ffffff", wood: "#9a6a42",
} as const;

const SPHERE = new THREE.SphereGeometry(1, 22, 16);
const blush = new THREE.MeshBasicMaterial({ color: PAL.blush });
const white = new THREE.MeshBasicMaterial({ color: "#ffffff" });

interface Body {
  top: number;
  rAt(y: number): number;
  /** z of the body surface at (x, y), for placing face parts */
  zOn(x: number, y: number): number;
  mat: THREE.Material;
}

interface Opts {
  band: Band | null;
  sleepy: boolean;
}

function part(g: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  g.add(m);
  return m;
}

/** Part with an ink outline hull. */
function inked(g: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, s = 1.1): THREE.Mesh {
  const m = part(g, geo, mat, x, y, z);
  const hull = new THREE.Mesh(geo, inkBack);
  hull.scale.setScalar(s);
  m.add(hull);
  m.castShadow = true;
  return m;
}

function blob(g: THREE.Object3D, color: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, s = 1.1): THREE.Mesh {
  const m = inked(g, SPHERE, toon(color), x, y, z, s);
  m.scale.set(sx, sy, sz);
  return m;
}

/** Egg-like lathe body: radius r, half-height h, centred at cy; `bulge` widens the bottom. */
function body(g: THREE.Object3D, color: string, r: number, h: number, cy: number, bulge: number): Body {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * Math.PI;
    pts.push(new THREE.Vector2(Math.max(1e-4, r * Math.sin(a) * (1 + bulge * Math.cos(a))), -h * Math.cos(a)));
  }
  const mat = toon(color);
  const m = inked(g, new THREE.LatheGeometry(pts, 40), mat, 0, cy, 0, 1.05);
  m.name = "body";
  const rAt = (y: number) => {
    let best = 0;
    let bd = 1e9;
    for (const p of pts) {
      const d = Math.abs(p.y + cy - y);
      if (d < bd) {
        bd = d;
        best = p.x;
      }
    }
    return best;
  };
  return { top: cy + h, rAt, zOn: (x, y) => Math.sqrt(Math.max(0, rAt(y) ** 2 - x * x)), mat };
}

function eyes(g: THREE.Object3D, b: Body, y: number, o: Opts, smile = true): void {
  if (o.sleepy) {
    for (const x of [-0.16, 0.16]) {
      const a = part(g, new THREE.TorusGeometry(0.045, 0.012, 6, 14, Math.PI), inkFlat, x, y + 0.015, b.zOn(x, y) + 0.004);
      a.rotation.z = Math.PI;
    }
  } else {
    for (const x of [-0.16, 0.16]) {
      const e = part(g, SPHERE, inkFlat, x, y, b.zOn(x, y));
      e.scale.set(0.046, 0.06, 0.03);
      e.name = "eye"; // emotes squint or droop these
    }
    if (smile) {
      const s = part(g, new THREE.TorusGeometry(0.033, 0.011, 6, 12, Math.PI), inkFlat, 0, y - 0.09, b.zOn(0, y - 0.09) + 0.005);
      s.rotation.z = Math.PI;
      s.name = "mouth";
    }
  }
  for (const x of [-0.28, 0.28]) {
    const cy = y - 0.11;
    part(g, SPHERE, blush, x, cy, b.zOn(x, cy)).scale.set(0.075, 0.04, 0.03);
  }
}

function feet(g: THREE.Object3D, color: string): void {
  for (const s of [-1, 1]) {
    const f = blob(g, color, s * 0.19, 0.07, 0.12, 0.14, 0.08, 0.16);
    f.name = s < 0 ? "footL" : "footR";
  }
}

function arms(g: THREE.Object3D, b: Body, color: string, y: number): void {
  for (const s of [-1, 1]) {
    const a = blob(g, color, s * (b.rAt(y) + 0.01), y, 0.05, 0.11, 0.09, 0.09, 1.12);
    a.name = s < 0 ? "armL" : "armR";
  }
}

function tail(g: THREE.Object3D, color: string, tip: string, k = 1, fluffy = false): void {
  const pts: [number, number, number][] = [
    [0.26, -0.48, 0.17],
    [0.5, -0.68, 0.21],
    [0.8, -0.78, 0.24],
    [1.06, -0.68, 0.22],
    [1.2, -0.48, 0.18],
  ];
  // the tail hangs off a pivot at its base, so the rig can swing it as one piece (follow-through)
  const t = new THREE.Group();
  t.name = "tail";
  const py = pts[0][0] * k;
  const pz = pts[0][1] * k + 0.12 * k;
  t.position.set(0, py, pz);
  g.add(t);
  pts.forEach(([y, z, r], i) => {
    const c = i >= 3 ? tip : color;
    blob(t, c, 0, y * k - py, z * k - pz, r * k * 1.12, r * k, r * k);
    if (fluffy && i > 0 && i < 4)
      for (const s of [-1, 1]) blob(t, c, s * r * k * 0.55, y * k + 0.04 - py, z * k - 0.04 - pz, r * k * 0.7, r * k * 0.7, r * k * 0.7);
  });
}

function ears(g: THREE.Object3D, b: Body, color: string, tuft: string | null = null): void {
  for (const s of [-1, 1]) {
    const x = s * 0.24;
    const y = b.top - 0.04;
    // each ear pivots at its root so it can flop a beat behind the head
    const ear = new THREE.Group();
    ear.name = "ear";
    ear.position.set(x, y - 0.13, -0.02);
    g.add(ear);
    const e = blob(ear, color, 0, 0.13, 0, 0.11, 0.17, 0.07, 1.12);
    e.rotation.z = -s * 0.25;
    const inner = part(ear, SPHERE, toon(PAL.earIn), 0, 0.12, 0.05);
    inner.scale.set(0.06, 0.1, 0.03);
    inner.rotation.z = -s * 0.25;
    if (tuft) {
      const c = part(ear, new THREE.ConeGeometry(0.04, 0.13, 8), toon(tuft), s * 0.04, 0.33, 0);
      c.rotation.z = -s * 0.35;
    }
  }
}

function nose(g: THREE.Object3D, b: Body, y: number): void {
  part(g, SPHERE, inkFlat, 0, y, b.zOn(0, y) + 0.005).scale.set(0.038, 0.028, 0.03);
}

function belly(g: THREE.Object3D, b: Body, color: string, y: number, sx = 0.3, sy = 0.26): void {
  part(g, SPHERE, toon(color), 0, y, b.zOn(0, y) - 0.06).scale.set(sx, sy, 0.1);
}

function owlFace(g: THREE.Object3D, b: Body, y: number, o: Opts, glasses = false): void {
  const disc = toon(PAL.disc);
  for (const s of [-1, 1]) {
    const x = s * 0.17;
    const z = b.zOn(x, y);
    part(g, SPHERE, disc, x, y, z - 0.005).scale.set(0.15, 0.15, 0.05);
    if (o.sleepy) {
      const a = part(g, new THREE.TorusGeometry(0.05, 0.013, 6, 14, Math.PI), inkFlat, x, y + 0.01, z + 0.05);
      a.rotation.z = Math.PI;
    } else {
      const pupil = part(g, SPHERE, inkFlat, x, y, z + 0.04);
      pupil.scale.set(0.065, 0.075, 0.03);
      pupil.name = "owlEye";
      part(g, SPHERE, white, x - 0.025, y + 0.03, z + 0.066).scale.setScalar(0.018);
      g.children[g.children.length - 1].name = "shine";
    }
    if (glasses) part(g, new THREE.TorusGeometry(0.14, 0.014, 6, 24), toon(PAL.gold), x, y, z + 0.06);
    const cy = y - 0.13;
    const cx = s * 0.3;
    part(g, SPHERE, blush, cx, cy, b.zOn(cx, cy)).scale.set(0.07, 0.04, 0.03);
  }
  if (glasses) {
    const br = part(g, new THREE.CylinderGeometry(0.012, 0.012, 0.06, 6), toon(PAL.gold), 0, y + 0.03, b.zOn(0, y) + 0.07);
    br.rotation.z = Math.PI / 2;
  }
  const by = y - 0.09;
  const beak = inked(g, new THREE.ConeGeometry(0.05, 0.12, 10), toon(PAL.beak), 0, by, b.zOn(0, by) + 0.045, 1.15);
  beak.rotation.x = Math.PI - 0.55;
}

function wings(g: THREE.Object3D, color: string): void {
  for (const s of [-1, 1]) {
    const w = blob(g, color, s * 0.52, 0.6, 0, 0.07, 0.17, 0.13);
    w.rotation.z = s * 0.6;
    w.name = s < 0 ? "armL" : "armR";
  }
}

function owlFeet(g: THREE.Object3D): void {
  for (const s of [-1, 1]) blob(g, PAL.beak, s * 0.19, 0.06, 0.14, 0.13, 0.06, 0.17).name = s < 0 ? "footL" : "footR";
}

/** Zig-zag egg-shell skirt for the owlet. */
function shell(g: THREE.Object3D): void {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI * 0.62;
    pts.push(new THREE.Vector2(Math.max(1e-4, 0.6 * Math.sin(a + 0.6)), 0.6 - 0.62 * Math.cos(a) - 0.02));
  }
  const geo = new THREE.LatheGeometry(pts, 88);
  const pos = geo.attributes.position;
  const teeth = 11;
  const top = 0.47;
  for (let i = 0; i < pos.count; i++) {
    const u = (((Math.atan2(pos.getX(i), pos.getZ(i)) / (Math.PI * 2)) * teeth) % 1 + 1) % 1;
    const limit = top + 0.07 * (1 - Math.abs(2 * u - 1));
    if (pos.getY(i) > limit) pos.setY(i, limit);
  }
  geo.computeVertexNormals();
  const mat = toon(PAL.shell).clone();
  mat.side = THREE.DoubleSide;
  inked(g, geo, mat, 0, 0, 0, 1.04);
}

/** Headband with text around the head at height y. */
function headband(g: THREE.Object3D, b: Body, y: number, band: Band): void {
  const h = 0.16;
  const r1 = b.rAt(y + h / 2) + 0.014;
  const r2 = b.rAt(y - h / 2) + 0.014;
  const r = (r1 + r2) / 2;
  const w = Math.round((80 * 2 * Math.PI * r) / h);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = 80;
  const x = c.getContext("2d")!;
  x.fillStyle = band.bg;
  x.fillRect(0, 0, w, 80);
  let size = 68;
  const font = (s: number) => `800 ${s}px "Apple SD Gothic Neo","Noto Sans KR",sans-serif`;
  x.font = font(size);
  while (x.measureText(band.text).width > w * 0.26 && size > 30) x.font = font((size -= 2));
  x.fillStyle = band.fg;
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(band.text, w / 2, 44);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const ring = part(g, new THREE.CylinderGeometry(r1, r2, h, 64, 1, true, -Math.PI, Math.PI * 2), new THREE.MeshToonMaterial({ map: tex }), 0, y, 0);
  ring.name = "band";
  for (const [yy, rr] of [
    [y + h / 2, r1],
    [y - h / 2, r2],
  ]) {
    const t = part(g, new THREE.TorusGeometry(rr, 0.009, 6, 64), inkFlat, 0, yy, 0);
    t.rotation.x = Math.PI / 2;
  }
  // knot and two tails at the back
  const knot = toon(band.bg);
  blob(g, band.bg, 0, y, -r - 0.005, 0.075, 0.07, 0.05, 1.14);
  for (const s of [-1, 1]) {
    const geo = new THREE.BoxGeometry(0.08, 0.22, 0.014);
    geo.translate(0, -0.11, 0);
    const t = part(g, geo, knot, s * 0.035, y - 0.02, -r - 0.03);
    t.rotation.order = "YXZ";
    t.rotation.z = s * 0.38;
    t.rotation.x = 0.55;
  }
}

// ---- the squirrels and owls

function acorn(o: Opts): THREE.Group {
  const g = new THREE.Group();
  const b = body(g, PAL.acorn, 0.5, 0.44, 0.46, 0.18);
  tail(g, PAL.squirrelDeep, PAL.squirrel, 0.72);
  // With a headband the cap sits higher and the face lower so the band text shows.
  const lift = o.band ? 0.07 : 0;
  const face = o.band ? 0.43 : 0.48;
  blob(g, PAL.cap, 0, b.top - 0.06 + lift, 0, 0.56, 0.27, 0.56, 1.06);
  const ry = b.top - 0.15 + lift;
  const rim = part(g, new THREE.TorusGeometry(b.rAt(Math.min(ry, b.top - 0.02)) + 0.03, 0.05, 8, 28), toon(PAL.capDeep), 0, ry, 0);
  rim.rotation.x = Math.PI / 2;
  const stem = inked(g, new THREE.CylinderGeometry(0.035, 0.045, 0.13, 8), toon(PAL.capDeep), 0.02, b.top + 0.25 + lift, 0, 1.15);
  stem.rotation.z = -0.3;
  for (const s of [-1, 1]) blob(g, PAL.squirrel, s * 0.4, b.top - 0.2, -0.05, 0.08, 0.1, 0.06);
  eyes(g, b, face, o);
  nose(g, b, face - 0.04);
  feet(g, PAL.squirrelDeep);
  arms(g, b, PAL.acorn, 0.36);
  if (o.band) headband(g, b, 0.6, o.band);
  return g;
}

function squirrel(o: Opts): THREE.Group {
  const g = new THREE.Group();
  const b = body(g, PAL.squirrel, 0.54, 0.56, 0.62, 0.05);
  tail(g, PAL.squirrelDeep, PAL.belly, 1);
  ears(g, b, PAL.squirrel);
  belly(g, b, PAL.belly, 0.4);
  for (const s of [-1, 1]) {
    const x = s * 0.27;
    blob(g, PAL.pouch, x, 0.55, b.zOn(x, 0.55) - 0.03, 0.14, 0.12, 0.1);
  }
  eyes(g, b, 0.7, o);
  nose(g, b, 0.64);
  feet(g, PAL.squirrelDeep);
  arms(g, b, PAL.squirrel, 0.5);
  if (o.band) headband(g, b, 0.86, o.band);
  return g;
}

function bori(o: Opts): THREE.Group {
  const g = new THREE.Group();
  const b = body(g, PAL.bori, 0.55, 0.57, 0.62, 0.05);
  tail(g, PAL.boriDeep, PAL.boriTip, 1.18, true);
  ears(g, b, PAL.bori, PAL.boriDeep);
  belly(g, b, PAL.boriTip, 0.42, 0.33, 0.3);
  for (const s of [-1, 1]) {
    const x = s * 0.26;
    blob(g, PAL.pouch, x, 0.56, b.zOn(x, 0.56) - 0.04, 0.12, 0.1, 0.09);
  }
  eyes(g, b, 0.72, o);
  nose(g, b, 0.66);
  feet(g, PAL.boriDeep);
  arms(g, b, PAL.bori, 0.5);
  if (o.band) headband(g, b, 0.88, o.band);
  return g;
}

function fluff(o: Opts): THREE.Group {
  const g = new THREE.Group();
  const b = body(g, PAL.fluff, 0.5, 0.54, 0.62, 0.06);
  for (const [x, dy, r] of [
    [0, 0.03, 0.09],
    [-0.1, 0, 0.07],
    [0.1, 0, 0.07],
  ])
    blob(g, PAL.fluff, x, b.top + dy, 0.02, r, r * 1.1, r);
  for (const s of [-1, 1]) blob(g, PAL.fluff, s * 0.49, 0.62, 0.02, 0.08, 0.07, 0.08).name = s < 0 ? "armL" : "armR";
  owlFace(g, b, 0.74, o);
  owlFeet(g);
  shell(g);
  if (o.band) headband(g, b, 0.93, o.band);
  return g;
}

function owl(o: Opts): THREE.Group {
  const g = new THREE.Group();
  const b = body(g, PAL.owl, 0.52, 0.56, 0.62, 0.02);
  for (const s of [-1, 1]) {
    const ear = new THREE.Group();
    ear.name = "ear";
    ear.position.set(s * 0.21, b.top - 0.09, 0);
    g.add(ear);
    const c = inked(ear, new THREE.ConeGeometry(0.075, 0.2, 8), toon(PAL.owlDeep), s * 0.04, 0.08, 0, 1.12);
    c.rotation.z = -s * 0.45;
  }
  belly(g, b, PAL.owlBelly, 0.38);
  [-0.09, 0, 0.09].forEach((x, i) =>
    part(g, SPHERE, toon(PAL.owlDeep), x, 0.42 - (i % 2) * 0.06, b.zOn(x, 0.4) + 0.045).scale.set(0.035, 0.022, 0.02),
  );
  owlFace(g, b, 0.74, o);
  wings(g, PAL.owlDeep);
  owlFeet(g);
  if (o.band) headband(g, b, 0.95, o.band);
  return g;
}

function scholar(o: Opts): THREE.Group {
  const g = new THREE.Group();
  const b = body(g, PAL.scholar, 0.55, 0.57, 0.62, 0.03);
  belly(g, b, PAL.owlBelly, 0.38, 0.32, 0.28);
  owlFace(g, b, 0.74, o, true);
  wings(g, PAL.scholarDeep);
  owlFeet(g);
  const top = b.top;
  const board = toon(PAL.board);
  inked(g, new THREE.CylinderGeometry(0.3, 0.33, 0.16, 20), board, 0, top, 0, 1.06);
  const plate = inked(g, new THREE.BoxGeometry(0.72, 0.05, 0.72), board, 0, top + 0.1, 0, 1.06);
  plate.rotation.y = Math.PI / 4;
  const gold = toon(PAL.gold);
  part(g, SPHERE, gold, 0, top + 0.135, 0).scale.setScalar(0.035);
  const cord = part(g, new THREE.CylinderGeometry(0.012, 0.012, 0.47, 6), gold, 0.24, top + 0.13, 0);
  cord.rotation.z = Math.PI / 2;
  part(g, new THREE.CylinderGeometry(0.012, 0.012, 0.22, 6), gold, 0.48, top + 0.02, 0);
  part(g, new THREE.ConeGeometry(0.045, 0.11, 10), gold, 0.48, top - 0.12, 0).rotation.x = Math.PI;
  if (o.band) headband(g, b, 0.96, o.band);
  return g;
}

// ---- rabbit family: 콩콩이 rabbit1 → 깡총이 rabbit2 → 달토끼 rabbit3

/** Long rabbit ears, each in a Group that pivots at the root (the rig flops them). */
function bunnyEars(g: THREE.Object3D, b: Body, color: string, len: number, w = 0.085, splay = 0.12): void {
  for (const s of [-1, 1]) {
    const ear = new THREE.Group();
    ear.name = "ear";
    ear.position.set(s * 0.15, b.top - 0.07, -0.02);
    g.add(ear);
    const e = blob(ear, color, s * len * 0.12, len * 0.92, 0, w, len, w * 0.62, 1.12);
    e.rotation.z = -s * splay;
    const inner = part(ear, SPHERE, toon(PAL.earIn), s * len * 0.12, len * 0.92, w * 0.5);
    inner.scale.set(w * 0.5, len * 0.74, 0.02);
    inner.rotation.z = -s * splay;
  }
}

/** Round puff tail on a pivot at the back. */
function puffTail(g: THREE.Object3D, b: Body, color: string, y: number, r: number, out = 0): void {
  const t = new THREE.Group();
  t.name = "tail";
  t.position.set(0, y, -b.rAt(y) + 0.04 - out);
  g.add(t);
  blob(t, color, 0, 0.01, -r * 0.55, r, r, r);
}

function bunnyFeet(g: THREE.Object3D, color: string, k = 1): void {
  for (const s of [-1, 1]) blob(g, color, s * 0.19 * k, 0.06, 0.13, 0.13 * k, 0.07, 0.2 * k).name = s < 0 ? "footL" : "footR";
}

function pinkNose(g: THREE.Object3D, b: Body, y: number): void {
  blob(g, PAL.bunnyNose, 0, y, b.zOn(0, y) + 0.01, 0.042, 0.03, 0.03, 1.2);
}

function bunnyKit(o: Opts): THREE.Group {
  const g = new THREE.Group();
  const b = body(g, PAL.bunny, 0.47, 0.42, 0.44, 0.14);
  bunnyEars(g, b, PAL.bunny, 0.17, 0.08, 0.28);
  puffTail(g, b, PAL.bunny, 0.26, 0.1);
  // a little clover tucked by the left ear
  const clover = toon(PAL.clover);
  for (const [dx, dy] of [
    [-0.035, 0],
    [0.035, 0],
    [0, 0.05],
  ])
    blob(g, PAL.clover, -0.3 + dx, b.top - 0.12 + dy, 0.18, 0.04, 0.04, 0.025, 1.18);
  part(g, new THREE.CylinderGeometry(0.008, 0.008, 0.08, 5), clover, -0.3, b.top - 0.18, 0.18);
  eyes(g, b, 0.5, o);
  pinkNose(g, b, 0.46);
  bunnyFeet(g, PAL.bunnyDeep, 0.9);
  arms(g, b, PAL.bunny, 0.34);
  if (o.band) headband(g, b, 0.62, o.band);
  return g;
}

function bunny(o: Opts): THREE.Group {
  const g = new THREE.Group();
  const b = body(g, PAL.hare, 0.52, 0.55, 0.6, 0.05);
  bunnyEars(g, b, PAL.hare, 0.25);
  puffTail(g, b, PAL.bunny, 0.32, 0.12);
  belly(g, b, PAL.bunny, 0.36, 0.3, 0.24);
  // red scarf: a ring around the middle and one end hanging at the front
  const scarf = toon(PAL.scarf);
  const sy = 0.52;
  const ring = inked(g, new THREE.TorusGeometry(b.rAt(sy) + 0.015, 0.05, 8, 32), scarf, 0, sy, 0, 1.08);
  ring.rotation.x = Math.PI / 2;
  const flap = inked(g, new THREE.BoxGeometry(0.11, 0.2, 0.04), scarf, 0.2, sy - 0.12, b.zOn(0.2, sy - 0.12) + 0.04, 1.1);
  flap.rotation.z = 0.15;
  flap.rotation.x = -0.2;
  eyes(g, b, 0.74, o);
  pinkNose(g, b, 0.69);
  bunnyFeet(g, PAL.hareDeep);
  arms(g, b, PAL.hare, 0.44);
  if (o.band) headband(g, b, 0.9, o.band);
  return g;
}

function moonBunny(o: Opts): THREE.Group {
  const g = new THREE.Group();
  const b = body(g, PAL.moonBun, 0.54, 0.57, 0.62, 0.04);
  bunnyEars(g, b, PAL.moonBun, 0.29, 0.09, 0.08);
  puffTail(g, b, PAL.bunny, 0.3, 0.12, 0.1); // pokes out through the cape
  belly(g, b, PAL.bunny, 0.38, 0.32, 0.27);
  // navy cape over the back, gold collar and clasp
  const cape = toon(PAL.cape).clone();
  cape.side = THREE.DoubleSide;
  inked(g, new THREE.CylinderGeometry(b.rAt(0.6) + 0.04, 0.62, 0.42, 28, 1, true, Math.PI / 2, Math.PI), cape, 0, 0.39, 0, 1.03);
  const gold = toon(PAL.gold);
  const collar = part(g, new THREE.TorusGeometry(b.rAt(0.6) + 0.035, 0.025, 6, 32), gold, 0, 0.6, 0);
  collar.rotation.x = Math.PI / 2;
  blob(g, PAL.gold, 0, 0.6, b.zOn(0, 0.6) + 0.03, 0.05, 0.05, 0.03, 1.15);
  // crescent moon on the forehead
  const moon = inked(g, new THREE.TorusGeometry(0.075, 0.028, 8, 20, Math.PI * 1.25), gold, 0, b.top - 0.1, b.zOn(0, b.top - 0.1) + 0.02, 1.15);
  moon.rotation.z = Math.PI * 0.1;
  moon.rotation.x = -0.35;
  eyes(g, b, 0.74, o);
  pinkNose(g, b, 0.69);
  bunnyFeet(g, PAL.moonDeep);
  arms(g, b, PAL.moonBun, 0.46);
  if (o.band) headband(g, b, 0.9, o.band);
  return g;
}

// ---- turtle family: 동글이 turtle1 → 엉금이 turtle2 → 장수 turtle3

/** Shell on the back: a flattened ellipsoid with a rim and raised plates. Its lower edge stays above the ground. */
function turtleShell(g: THREE.Object3D, a: number, c: number, color: string, plate: string, rim: string): void {
  const cy = a * 0.97 + 0.07;
  const bz = -c * 0.95;
  const shellMesh = blob(g, color, 0, cy, bz, a, a * 0.97, c, 1.05);
  shellMesh.name = "shell";
  const r = inked(g, new THREE.TorusGeometry(1, 0.06 / a, 8, 40), toon(rim), 0, cy, bz, 1.08);
  r.scale.set(a, a * 0.97, a);
  const pm = toon(plate);
  const n = new THREE.Vector3();
  for (const [u, v] of [
    [0, 0],
    [0.5, 0.3],
    [-0.5, 0.3],
    [0.5, -0.35],
    [-0.5, -0.35],
    [0, 0.62],
    [0, -0.66],
  ]) {
    const zz = Math.sqrt(Math.max(0, 1 - u * u - v * v));
    const p = part(g, SPHERE, pm, u * a, cy + v * a * 0.97, bz - zz * c);
    n.set(u / a, v / (a * 0.97), -zz / c).normalize();
    p.lookAt(p.position.clone().add(n));
    p.scale.set(a * 0.24, a * 0.24, 0.035);
  }
}

/** Short pointed tail peeking out below the back of the shell (`c` = shell depth). */
function stubTail(g: THREE.Object3D, color: string, c: number, k = 1): void {
  const y = 0.12;
  const z = -c * 1.3;
  const t = new THREE.Group();
  t.name = "tail";
  t.position.set(0, y, z);
  g.add(t);
  const cone = inked(t, new THREE.ConeGeometry(0.075 * k, 0.26 * k, 10), toon(color), 0, -0.02, -0.11 * k, 1.12);
  cone.rotation.x = -Math.PI / 2 - 0.3; // points back and a little down
}

function turtleFeet(g: THREE.Object3D, color: string, k = 1): void {
  for (const s of [-1, 1]) blob(g, color, s * 0.21 * k, 0.07, 0.1, 0.13 * k, 0.09, 0.14 * k).name = s < 0 ? "footL" : "footR";
}

function turtleBaby(o: Opts): THREE.Group {
  const g = new THREE.Group();
  const b = body(g, PAL.turtle, 0.46, 0.42, 0.44, 0.12);
  turtleShell(g, 0.44, 0.28, PAL.tShell, PAL.tShellDeep, PAL.tShellDeep);
  stubTail(g, PAL.turtleDeep, 0.28, 0.8);
  belly(g, b, PAL.tBelly, 0.3, 0.26, 0.2);
  // a leaf sprouting on the head
  const stem = inked(g, new THREE.CylinderGeometry(0.018, 0.022, 0.1, 6), toon(PAL.turtleDeep), 0, b.top + 0.03, 0, 1.15);
  stem.rotation.z = 0.15;
  const leaf = blob(g, PAL.leaf, 0.07, b.top + 0.09, 0, 0.09, 0.035, 0.05, 1.15);
  leaf.rotation.z = 0.5;
  eyes(g, b, 0.5, o);
  turtleFeet(g, PAL.turtleDeep, 0.9);
  arms(g, b, PAL.turtle, 0.34);
  if (o.band) headband(g, b, 0.62, o.band);
  return g;
}

function turtle(o: Opts): THREE.Group {
  const g = new THREE.Group();
  const b = body(g, PAL.turtle2, 0.52, 0.55, 0.6, 0.05);
  turtleShell(g, 0.58, 0.34, PAL.tShell, PAL.tShellDeep, PAL.tShellDeep);
  stubTail(g, PAL.turtleDeep, 0.34);
  belly(g, b, PAL.tBelly, 0.36, 0.3, 0.26);
  // straw sun hat
  const lift = o.band ? 0.08 : 0;
  const ht = b.top - 0.07 + lift;
  const straw = toon(PAL.straw);
  inked(g, new THREE.CylinderGeometry(0.56, 0.58, 0.035, 28), straw, 0, ht, 0, 1.04);
  inked(g, new THREE.CylinderGeometry(0.27, 0.32, 0.2, 20), straw, 0, ht + 0.11, 0, 1.06);
  part(g, new THREE.CylinderGeometry(0.325, 0.325, 0.06, 20), toon(PAL.scarf), 0, ht + 0.045, 0);
  eyes(g, b, 0.72, o);
  turtleFeet(g, PAL.turtleDeep);
  arms(g, b, PAL.turtle2, 0.46);
  if (o.band) headband(g, b, 0.86, o.band);
  return g;
}

function oldTurtle(o: Opts): THREE.Group {
  const g = new THREE.Group();
  const b = body(g, PAL.sage, 0.54, 0.57, 0.62, 0.04);
  turtleShell(g, 0.61, 0.36, PAL.moss, PAL.mossDeep, PAL.gold);
  stubTail(g, PAL.sageDeep, 0.36);
  belly(g, b, PAL.tBelly, 0.36, 0.3, 0.26);
  eyes(g, b, 0.74, o);
  // bushy white brows and a beard
  for (const s of [-1, 1]) {
    const x = s * 0.17;
    const br = blob(g, PAL.beard, x, 0.84, b.zOn(x, 0.84) + 0.01, 0.09, 0.035, 0.04, 1.15);
    br.rotation.z = s * 0.25;
  }
  for (const [x, y, r] of [
    [0, 0.5, 0.1],
    [-0.08, 0.55, 0.075],
    [0.08, 0.55, 0.075],
  ])
    blob(g, PAL.beard, x, y, b.zOn(x, y) + 0.02, r, r * 1.3, r * 0.7, 1.1);
  // walking staff on the right
  const wood = toon(PAL.wood);
  const staff = inked(g, new THREE.CylinderGeometry(0.026, 0.032, 1.06, 8), wood, 0.66, 0.53, 0.14, 1.12);
  staff.rotation.z = -0.06;
  blob(g, PAL.wood, 0.69, 1.08, 0.14, 0.07, 0.07, 0.07);
  turtleFeet(g, PAL.sageDeep);
  arms(g, b, PAL.sage, 0.46);
  if (o.band) headband(g, b, 0.95, o.band);
  return g;
}

const BUILDERS: Record<Kind, (o: Opts) => THREE.Group> = {
  seed: acorn,
  sprout: squirrel,
  flower: bori,
  egg1: fluff,
  egg2: owl,
  bird: scholar,
  rabbit1: bunnyKit,
  rabbit2: bunny,
  rabbit3: moonBunny,
  turtle1: turtleBaby,
  turtle2: turtle,
  turtle3: oldTurtle,
};

export function buildCharacter(kind: string, band: Band | null = null, sleepy = false): THREE.Group {
  const make = BUILDERS[kind as Kind] ?? squirrel;
  const g = make({ band, sleepy });
  g.traverse((o) => {
    if (o instanceof THREE.Mesh && !o.userData.hull && o.material !== inkBack) o.castShadow = true;
  });
  // Bake every part that never moves on its own into one mesh per material. The named parts
  // (feet, arms, eyes, mouth, tail, ears…) stay separate for the rig and the emotes.
  // A character drops from ~60 draw calls to ~20, which matters once the square fills up.
  const tmp = new THREE.Scene();
  tmp.add(g);
  freezeStatic(tmp, g.children.filter((c) => c.name));
  for (const c of [...tmp.children]) if (c !== g) g.add(c);
  tmp.remove(g);
  return g;
}

// ---- 2D icons (74×74) for the HUD

const S = `stroke="${INK}" stroke-width="2"`;
const sqFace = (y: number) =>
  `<circle cx="31" cy="${y}" r="2.2" fill="${INK}"/><circle cx="43" cy="${y}" r="2.2" fill="${INK}"/><ellipse cx="37" cy="${y + 3.6}" rx="1.7" ry="1.2" fill="${INK}"/><path d="M35 ${y + 5.6}q2 1.6 4 0" stroke="${INK}" stroke-width="1.4" fill="none" stroke-linecap="round"/><ellipse cx="26.5" cy="${y + 5}" rx="3" ry="1.8" fill="${PAL.blush}"/><ellipse cx="47.5" cy="${y + 5}" rx="3" ry="1.8" fill="${PAL.blush}"/>`;
const owlFace2d = (y: number, glasses = false) =>
  `<circle cx="30.5" cy="${y}" r="5.4" fill="${PAL.disc}" ${S}/><circle cx="43.5" cy="${y}" r="5.4" fill="${PAL.disc}" ${S}/><circle cx="30.5" cy="${y}" r="2.3" fill="${INK}"/><circle cx="43.5" cy="${y}" r="2.3" fill="${INK}"/>` +
  (glasses
    ? `<circle cx="30.5" cy="${y}" r="6.6" fill="none" stroke="${PAL.gold}" stroke-width="1.6"/><circle cx="43.5" cy="${y}" r="6.6" fill="none" stroke="${PAL.gold}" stroke-width="1.6"/><path d="M35.6 ${y - 1}h2.8" stroke="${PAL.gold}" stroke-width="1.6"/>`
    : "") +
  `<path d="M35.3 ${y + 4.2}h3.4l-1.7 3.6z" fill="${PAL.beak}" stroke="${INK}" stroke-width="1" stroke-linejoin="round"/><ellipse cx="24.5" cy="${y + 7.5}" rx="2.8" ry="1.7" fill="${PAL.blush}"/><ellipse cx="49.5" cy="${y + 7.5}" rx="2.8" ry="1.7" fill="${PAL.blush}"/>`;

const bunFace = (y: number) => sqFace(y).replace(`<ellipse cx="37" cy="${y + 3.6}" rx="1.7" ry="1.2" fill="${INK}"/>`, `<ellipse cx="37" cy="${y + 3.6}" rx="2" ry="1.4" fill="${PAL.bunnyNose}"/>`);
const bunEars = (color: string, len: number, tilt: number) =>
  [-1, 1]
    .map((s) => {
      const cx = 37 + s * 8;
      const cy = 30 - len;
      return `<g transform="rotate(${s * tilt} ${cx} 30)"><ellipse cx="${cx}" cy="${cy}" rx="5" ry="${len}" fill="${color}" ${S}/><ellipse cx="${cx}" cy="${cy + 1}" rx="2.4" ry="${len - 3.5}" fill="${PAL.earIn}"/></g>`;
    })
    .join("");
const shellBack = (rx: number, ry: number, cy: number, color: string, deep: string, rim: string) =>
  `<ellipse cx="37" cy="${cy}" rx="${rx}" ry="${ry}" fill="${color}" ${S}/><ellipse cx="37" cy="${cy}" rx="${rx - 2.5}" ry="${ry - 2.5}" fill="none" stroke="${rim}" stroke-width="2"/>` +
  `<ellipse cx="${37 - rx + 5}" cy="${cy - 2}" rx="2.6" ry="4" fill="${deep}"/><ellipse cx="${37 + rx - 5}" cy="${cy - 2}" rx="2.6" ry="4" fill="${deep}"/>`;

const ICONS: Record<Kind, string> = {
  seed:
    `<ellipse cx="53" cy="41" rx="6" ry="9.5" transform="rotate(25 53 41)" fill="${PAL.squirrelDeep}" ${S}/>` +
    `<ellipse cx="37" cy="45" rx="18.5" ry="15.5" fill="${PAL.acorn}" ${S}/>` +
    `<path d="M18.5 37c0-9.5 8-15.5 18.5-15.5S55.5 27.5 55.5 37c-5.5-2.2-12-3.2-18.5-3.2S24 34.8 18.5 37z" fill="${PAL.cap}" ${S} stroke-linejoin="round"/>` +
    `<path d="M37.5 21.5l2-5" stroke="${PAL.capDeep}" stroke-width="3.2" stroke-linecap="round"/>` +
    sqFace(43),
  sprout:
    `<ellipse cx="55" cy="34" rx="8" ry="13" transform="rotate(20 55 34)" fill="${PAL.squirrelDeep}" ${S}/>` +
    `<ellipse cx="25" cy="24" rx="4.5" ry="6.5" transform="rotate(-15 25 24)" fill="${PAL.squirrel}" ${S}/><ellipse cx="49" cy="24" rx="4.5" ry="6.5" transform="rotate(15 49 24)" fill="${PAL.squirrel}" ${S}/>` +
    `<circle cx="37" cy="42" r="18.5" fill="${PAL.squirrel}" ${S}/><ellipse cx="37" cy="52" rx="9.5" ry="6.5" fill="${PAL.belly}"/>` +
    `<ellipse cx="27.5" cy="46.5" rx="5" ry="4.2" fill="${PAL.pouch}"/><ellipse cx="46.5" cy="46.5" rx="5" ry="4.2" fill="${PAL.pouch}"/>` +
    sqFace(40),
  flower:
    `<ellipse cx="56" cy="31" rx="11" ry="17" transform="rotate(20 56 31)" fill="${PAL.boriDeep}" ${S}/><ellipse cx="59" cy="21" rx="6.5" ry="7.5" fill="${PAL.boriTip}"/>` +
    `<path d="M22 22l2-7 4 5z M52 22l-2-7-4 5z" fill="${PAL.boriDeep}" ${S} stroke-linejoin="round"/>` +
    `<ellipse cx="25" cy="25" rx="4.5" ry="6.5" transform="rotate(-15 25 25)" fill="${PAL.bori}" ${S}/><ellipse cx="49" cy="25" rx="4.5" ry="6.5" transform="rotate(15 49 25)" fill="${PAL.bori}" ${S}/>` +
    `<circle cx="37" cy="43" r="19" fill="${PAL.bori}" ${S}/><ellipse cx="37" cy="53" rx="10" ry="7" fill="${PAL.boriTip}"/>` +
    sqFace(41),
  egg1:
    `<circle cx="37" cy="40" r="18" fill="${PAL.fluff}" ${S}/>` +
    `<circle cx="32.5" cy="23.5" r="3" fill="${PAL.fluff}" ${S}/><circle cx="41.5" cy="23.5" r="3" fill="${PAL.fluff}" ${S}/><circle cx="37" cy="22" r="3.5" fill="${PAL.fluff}" ${S}/>` +
    owlFace2d(37) +
    `<path d="M16 47l4.5-4 4 4.5 4-4.5 4 4.5 4.5-4.5 4 4.5 4-4.5 4 4.5 4.5-4c-1 9.5-9 16-21 16S17 56.5 16 47z" fill="${PAL.shell}" ${S} stroke-linejoin="round"/>`,
  egg2:
    `<path d="M21 29l1.5-11 7.5 6.5z M53 29l-1.5-11-7.5 6.5z" fill="${PAL.owlDeep}" ${S} stroke-linejoin="round"/>` +
    `<ellipse cx="18.5" cy="46" rx="3.6" ry="7" transform="rotate(20 18.5 46)" fill="${PAL.owlDeep}" ${S}/><ellipse cx="55.5" cy="46" rx="3.6" ry="7" transform="rotate(-20 55.5 46)" fill="${PAL.owlDeep}" ${S}/>` +
    `<circle cx="37" cy="42" r="19" fill="${PAL.owl}" ${S}/><ellipse cx="37" cy="52.5" rx="10" ry="7.5" fill="${PAL.owlBelly}"/>` +
    owlFace2d(39),
  bird:
    `<ellipse cx="18.5" cy="48" rx="3.6" ry="7" transform="rotate(20 18.5 48)" fill="${PAL.scholarDeep}" ${S}/><ellipse cx="55.5" cy="48" rx="3.6" ry="7" transform="rotate(-20 55.5 48)" fill="${PAL.scholarDeep}" ${S}/>` +
    `<circle cx="37" cy="44" r="18.5" fill="${PAL.scholar}" ${S}/><ellipse cx="37" cy="54" rx="9.5" ry="6.5" fill="${PAL.owlBelly}"/>` +
    `<path d="M27.5 24h19v5.5h-19z" fill="${PAL.board}"/><path d="M37 13l20 7.5-20 7.5-20-7.5z" fill="${PAL.board}" ${S} stroke-linejoin="round"/>` +
    `<path d="M37 20.5l14 1.5v9" stroke="${PAL.gold}" stroke-width="1.8" fill="none" stroke-linecap="round"/><rect x="49.6" y="30.5" width="2.8" height="4.5" rx="1" fill="${PAL.gold}"/>` +
    owlFace2d(41, true),
  rabbit1:
    bunEars(PAL.bunny, 10, 18) +
    `<circle cx="37" cy="46" r="17" fill="${PAL.bunny}" ${S}/>` +
    `<circle cx="23.5" cy="33.5" r="2.6" fill="${PAL.clover}" stroke="${INK}" stroke-width="1"/><circle cx="20" cy="36" r="2.6" fill="${PAL.clover}" stroke="${INK}" stroke-width="1"/><circle cx="24.5" cy="37.5" r="2.6" fill="${PAL.clover}" stroke="${INK}" stroke-width="1"/>` +
    bunFace(45),
  rabbit2:
    bunEars(PAL.hare, 13, 10) +
    `<circle cx="37" cy="43" r="18" fill="${PAL.hare}" ${S}/><ellipse cx="37" cy="55" rx="9" ry="5" fill="${PAL.bunny}"/>` +
    `<path d="M21 51q16 7 32 0l0.5 4.5q-16.5 7.5-33 0z" fill="${PAL.scarf}" ${S} stroke-linejoin="round"/><path d="M43 55l5 9-6 1-2-9z" fill="${PAL.scarf}" ${S} stroke-linejoin="round"/>` +
    bunFace(39),
  rabbit3:
    `<path d="M15 66l5-26h34l5 26z" fill="${PAL.cape}" ${S} stroke-linejoin="round"/>` +
    bunEars(PAL.moonBun, 14, 5) +
    `<circle cx="37" cy="43" r="18.5" fill="${PAL.moonBun}" ${S}/><ellipse cx="37" cy="55" rx="9" ry="5.5" fill="${PAL.bunny}"/>` +
    `<path d="M34.5 27.5a5.5 5.5 0 1 0 6.5 6.5a4.3 4.3 0 1 1 -6.5 -6.5z" fill="${PAL.gold}" stroke="${INK}" stroke-width="1"/>` +
    `<circle cx="37" cy="60.5" r="2" fill="${PAL.gold}" stroke="${INK}" stroke-width="1"/>` +
    bunFace(42),
  turtle1:
    shellBack(22, 17, 47, PAL.tShell, PAL.tShellDeep, PAL.tShellDeep) +
    `<path d="M37 29v-5" stroke="${PAL.turtleDeep}" stroke-width="2.4" stroke-linecap="round"/><ellipse cx="42" cy="21.5" rx="6" ry="3" transform="rotate(-25 42 21.5)" fill="${PAL.leaf}" ${S}/>` +
    `<circle cx="37" cy="45" r="16.5" fill="${PAL.turtle}" ${S}/><ellipse cx="37" cy="55" rx="8" ry="4.5" fill="${PAL.tBelly}"/>` +
    sqFace(43).replace(`<ellipse cx="37" cy="46.6" rx="1.7" ry="1.2" fill="${INK}"/>`, ""),
  turtle2:
    shellBack(26, 20, 46, PAL.tShell, PAL.tShellDeep, PAL.tShellDeep) +
    `<circle cx="37" cy="43" r="18" fill="${PAL.turtle2}" ${S}/><ellipse cx="37" cy="54" rx="9" ry="5.5" fill="${PAL.tBelly}"/>` +
    `<ellipse cx="37" cy="27" rx="21" ry="4.5" fill="${PAL.straw}" ${S}/><path d="M28 27c0-8 4-11 9-11s9 3 9 11z" fill="${PAL.straw}" ${S} stroke-linejoin="round"/><path d="M28.2 24h17.6v2.8H28.2z" fill="${PAL.scarf}"/>` +
    sqFace(41).replace(`<ellipse cx="37" cy="44.6" rx="1.7" ry="1.2" fill="${INK}"/>`, ""),
  turtle3:
    `<path d="M60 14v52" stroke="${PAL.wood}" stroke-width="3.6" stroke-linecap="round"/><path d="M60 14v52" stroke="${INK}" stroke-width="0.8" stroke-linecap="round" opacity="0.5"/><circle cx="60" cy="14" r="3.5" fill="${PAL.wood}" ${S}/>` +
    shellBack(26, 20, 45, PAL.moss, PAL.mossDeep, PAL.gold) +
    `<circle cx="37" cy="42" r="18.5" fill="${PAL.sage}" ${S}/>` +
    sqFace(40).replace(`<ellipse cx="37" cy="43.6" rx="1.7" ry="1.2" fill="${INK}"/>`, "") +
    `<path d="M26.5 35.5q4.5-3 8 0 M39.5 35.5q3.5-3 8 0" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M26.5 35.5q4.5-3 8 0 M39.5 35.5q3.5-3 8 0" stroke="${INK}" stroke-width="0.8" fill="none" stroke-linecap="round" opacity="0.4"/>` +
    `<path d="M31 47.5q6 3 12 0q1 9-6 13q-7-4-6-13z" fill="${PAL.beard}" ${S} stroke-linejoin="round"/>`,
};

/** Inline SVG markup (74×74 viewBox) for a character icon. */
export function iconSvg(kind: string): string {
  const inner = ICONS[kind as Kind] ?? ICONS.sprout;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 74 74">${inner}</svg>`;
}
