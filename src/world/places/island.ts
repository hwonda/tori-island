// 섬 광장: a small round island in a turquoise sea. A big tree with a deck in the middle,
// four buildings around it (each door leads to a room; see landmarks.ts), palms, a campfire
// circle with log seats, a second fire with stump seats, a picnic rug, sun loungers, and a wooden pier to the south.
import * as THREE from "three";
import { BRAND } from "../../brand";
import { Colliders, ball, box, canvasTex, cyl, mesh, sign, toon, toonNew } from "../kit";
import { buildLandmarks } from "./landmarks";
import { dayPhase, setupLight, type Door, type Place, type Seat } from "../place";
import { dynamic, mergeChildren } from "../merge";
import { CAROLS, addSnow, addSnowGround, isChristmas } from "../season";

const AREA = 26;

/** Island palette */
export const I = {
  grass: "#8cc56b",
  grassDeep: "#6aa84f",
  sand: "#f3e1ad",
  wetSand: "#e2c98c",
  sea: "#3cb7c4",
  seaDeep: "#1f8f9c",
  seaNight: "#123f5c",
  wood: "#b07a4a",
  woodDeep: "#7d5332",
  plank: "#c89a64",
  thatch: "#d9b56a",
  thatchDeep: "#b8903f",
  coral: "#f07a5f",
  teal: "#1f8f9c",
  palm: "#4f9a46",
  palmLight: "#76b85a",
  hibiscus: "#f0507a",
  white: "#fffaf0",
  ink: "#2f2b33",
} as const;

function groundTex(g: CanvasRenderingContext2D, w: number, h: number): void {
  const cx = w / 2;
  const cy = h / 2;
  const px = w / 64; // texture spans 64 units (circle radius 32)
  // sand everywhere, grass in the middle with a soft edge
  g.fillStyle = I.wetSand;
  g.fillRect(0, 0, w, h);
  const sand = g.createRadialGradient(cx, cy, 20 * px, cx, cy, 31 * px);
  sand.addColorStop(0, I.sand);
  sand.addColorStop(0.75, I.sand);
  sand.addColorStop(1, I.wetSand);
  g.fillStyle = sand;
  g.beginPath();
  g.arc(cx, cy, 31 * px, 0, Math.PI * 2);
  g.fill();
  // grass with a wavy border
  g.fillStyle = I.grass;
  g.beginPath();
  for (let i = 0; i <= 120; i++) {
    const a = (i / 120) * Math.PI * 2;
    const r = (19.5 + Math.sin(a * 7) * 0.6 + Math.sin(a * 13) * 0.3) * px;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.fill();
  // grass and sand speckles
  for (let i = 0; i < 1600; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * 30 * px;
    const onGrass = r < 19 * px;
    g.fillStyle = onGrass ? `rgba(70,130,60,${0.15 + Math.random() * 0.2})` : `rgba(190,160,100,${0.12 + Math.random() * 0.15})`;
    g.beginPath();
    g.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 1.5 + Math.random() * 4, 0, Math.PI * 2);
    g.fill();
  }
  // sandy paths from the deck to each door, and to the pier
  g.strokeStyle = "#ead39a";
  g.lineCap = "round";
  g.lineWidth = 2.4 * px;
  for (const deg of [0, -80, 80, -38, 180]) {
    const a = ((deg - 90) * Math.PI) / 180; // canvas y grows down = world +z
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * 5 * px, cy + Math.sin(a) * 5 * px);
    g.lineTo(cx + Math.cos(a) * 17 * px, cy + Math.sin(a) * 17 * px);
    g.stroke();
  }
  // deck circle shadow
  g.fillStyle = "rgba(60,100,50,.25)";
  g.beginPath();
  g.arc(cx, cy, 4.6 * px, 0, Math.PI * 2);
  g.fill();
}

function palm(scene: THREE.Object3D, col: Colliders, x: number, z: number, k = 1, lean = 0.25): void {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = (x * 7 + z * 3) % (Math.PI * 2);
  scene.add(g);
  const bark = toon("#9a7650");
  // curved trunk from rings
  let px = 0;
  let py = 0;
  for (let i = 0; i < 7; i++) {
    const r = (0.26 - i * 0.02) * k;
    const seg = mesh(new THREE.CylinderGeometry(r * 0.9, r, 0.75 * k, 8), bark, g, px, py + 0.37 * k, 0);
    seg.rotation.z = -lean * (i / 7);
    seg.castShadow = true;
    px += Math.sin(lean * (i / 7)) * 0.75 * k;
    py += Math.cos(lean * (i / 7)) * 0.72 * k;
  }
  // fronds
  const frond = new THREE.ConeGeometry(0.35 * k, 2.6 * k, 4);
  frond.translate(0, 1.3 * k, 0);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const f = mesh(frond, toon(i % 2 ? I.palm : I.palmLight), g, px, py + 0.1, 0);
    f.scale.set(1, 1, 0.25);
    f.rotation.set(Math.PI / 2 - 0.5, a, 0, "YXZ");
    f.castShadow = true;
  }
  for (let i = 0; i < 3; i++) ball(0.16 * k, "#6b4a2a", g, px + Math.cos(i * 2) * 0.2, py - 0.1, Math.sin(i * 2) * 0.2);
  col.circle(x, z, 0.4 * k);
}

function bush(scene: THREE.Object3D, x: number, z: number, k = 1, flowers = true): void {
  for (let i = 0; i < 4; i++) ball((0.45 + (i % 2) * 0.15) * k, i % 2 ? I.palm : I.grassDeep, scene, x + Math.cos(i * 1.7) * 0.4 * k, 0.35 * k, z + Math.sin(i * 1.7) * 0.4 * k, 0.8);
  if (flowers) for (let i = 0; i < 5; i++) ball(0.12 * k, i % 2 ? I.hibiscus : "#ffd45a", scene, x + Math.cos(i * 1.3) * 0.55 * k, 0.6 * k, z + Math.sin(i * 1.3) * 0.55 * k);
}

/** Pyramid thatch roof over a w × d footprint. */
export function buildIsland(): Place {
  const scene = new THREE.Scene();
  const phase = dayPhase();
  const sun = setupLight(scene, phase, true);
  const night = phase === "night";
  const col = new Colliders({ r: AREA });
  const seats: Seat[] = [];
  const doors: Door[] = [];
  const updates: ((t: number, dt: number) => void)[] = [];

  // ---- ground and sea
  const ground = mesh(new THREE.CircleGeometry(32, 72), new THREE.MeshToonMaterial({ map: canvasTex(2048, 2048, groundTex) }), scene, 0, 0, 0);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  // the island's sandy rim slopes into the water
  const rim = mesh(new THREE.CylinderGeometry(32, 35, 1.4, 72, 1, true), toon(I.wetSand), scene, 0, -0.7, 0);
  (rim.material as THREE.MeshToonMaterial).side = THREE.DoubleSide;
  const sea = mesh(new THREE.CircleGeometry(400, 64), toonNew(night ? I.seaNight : I.sea, { transparent: true, opacity: 0.95 }), scene, 0, -0.35, 0);
  sea.rotation.x = -Math.PI / 2;
  // shallow turquoise band around the shore
  const shallow = mesh(new THREE.RingGeometry(31, 42, 72), new THREE.MeshBasicMaterial({ color: night ? "#1d5a76" : "#7fd8dc", transparent: true, opacity: 0.55 }), scene, 0, -0.3, 0);
  shallow.rotation.x = -Math.PI / 2;
  // foam that breathes in and out on the beach
  const foam = dynamic(mesh(new THREE.RingGeometry(31.2, 31.9, 96), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.8 }), scene, 0, -0.25, 0));
  foam.rotation.x = -Math.PI / 2;
  updates.push((t) => {
    const k = 1 + Math.sin(t * 0.8) * 0.012;
    foam.scale.set(k, k, 1);
    (foam.material as THREE.MeshBasicMaterial).opacity = 0.55 + Math.sin(t * 0.8) * 0.25;
  });
  const glintMat = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.55 });
  const glints = dynamic(new THREE.Group());
  scene.add(glints);
  for (let i = 0; i < 50; i++) {
    const a = (i / 50) * Math.PI * 2 + i;
    const r = 40 + ((i * 37) % 60);
    const m = mesh(new THREE.PlaneGeometry(1.2 + (i % 3), 0.12), glintMat, glints, Math.cos(a) * r, -0.3, Math.sin(a) * r);
    m.rotation.x = -Math.PI / 2;
  }
  mergeChildren(glints);
  updates.push((t) => (glints.rotation.y = t * 0.004));

  const canopy: THREE.Mesh[] = [];
  // ---- the big tree and its round deck in the middle
  const deck = cyl(4.4, 4.5, 0.18, I.plank, scene, 0, 0.09, 0, 40);
  deck.receiveShadow = true;
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI;
    const l = box(8.8, 0.02, 0.04, I.woodDeep, scene, 0, 0.185, 0, { shadow: false });
    l.rotation.y = a;
  }
  const xmas = isChristmas();
  if (xmas) christmasTree(scene, canopy, updates, night);
  else {
    const g = new THREE.Group();
    scene.add(g);
    const bark = toon("#8a6542");
    const trunk = mesh(new THREE.CylinderGeometry(0.7, 1.1, 5, 12), bark, g, 0, 2.6, 0);
    trunk.castShadow = true;
    for (const [rx, rz] of [
      [0.9, 0.2],
      [-0.6, 0.8],
      [-0.4, -0.9],
    ]) {
      const root = mesh(new THREE.ConeGeometry(0.45, 1.6, 8), bark, g, rx * 1.1, 0.4, rz * 1.1);
      root.rotation.set(rz * 0.9, 0, -rx * 0.9);
    }
    const leaves = [I.palm, I.grassDeep, I.palmLight];
    const spots: [number, number, number, number][] = [
      [0, 6.4, 0, 2.6],
      [2.1, 5.6, 0.6, 1.9],
      [-2.0, 5.8, -0.4, 2.0],
      [0.5, 5.5, 2.1, 1.8],
      [-0.6, 5.7, -2.1, 1.8],
      [1.2, 7.4, -0.9, 1.5],
    ];
    spots.forEach(([x, y, z, r], i) => {
      // own materials, so the canopy can fade when it hides the player
      const m = mesh(new THREE.SphereGeometry(r, 16, 12), toonNew(leaves[i % 3], { transparent: true }), g, x, y, z);
      m.scale.y = 0.75;
      m.castShadow = true;
      canopy.push(m);
    });
    // paper lanterns hanging from the branches
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      cyl(0.01, 0.01, 0.8, I.ink, g, Math.cos(a) * 2.6, 4.2, Math.sin(a) * 2.6, 4);
      const lamp = mesh(new THREE.SphereGeometry(0.22, 10, 8), new THREE.MeshBasicMaterial({ color: night ? "#ffd27a" : i % 2 ? I.coral : "#ffe08a" }), g, Math.cos(a) * 2.6, 3.7, Math.sin(a) * 2.6);
      lamp.scale.y = 1.2;
    }
    if (night) {
      const l = new THREE.PointLight("#ffcf7a", 20, 14, 1.5);
      l.position.set(0, 3.6, 0);
      scene.add(l);
    }
  }
  col.circle(0, 0, xmas ? 2.1 : 1.4); // presents sit around the Christmas tree
  if (xmas) {
    updates.push(addSnow(scene));
    addSnowGround(scene);
  }
  // benches around the trunk, looking out to the island
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const r = 2.6;
    const bx = Math.cos(a) * r;
    const bz = Math.sin(a) * r;
    const ry = Math.atan2(bx, bz); // face away from the trunk
    const g = new THREE.Group();
    g.position.set(bx, 0.18, bz);
    g.rotation.y = ry;
    scene.add(g);
    box(2.2, 0.14, 0.6, I.wood, g, 0, 0.42, 0, { edges: true });
    box(2.2, 0.45, 0.1, I.wood, g, 0, 0.78, -0.28);
    for (const s of [-1, 1]) box(0.14, 0.38, 0.5, I.woodDeep, g, s * 0.9, 0.2, 0);
    for (const s of [-0.5, 0.5]) {
      const v = new THREE.Vector3(s, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry);
      seats.push({ x: bx + v.x, y: 0.67, z: bz + v.z, ry });
    }
    col.circle(bx, bz, 0.75);
  }

  // ---- the four buildings (doors face the tree), their name signs and the signpost: see landmarks.ts.
  // Their extra seats (café terrace) are appended after the campfire logs so older seat numbers stay put.
  const marks = buildLandmarks(scene, col, night, updates);
  doors.push(...marks.doors);

  // ---- campfire circle with log seats to the south (by the spawn path)
  {
    const cx = 7.5;
    const cz = 11;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      box(0.45, 0.25, 0.3, "#9a948a", scene, cx + Math.cos(a) * 0.9, 0.12, cz + Math.sin(a) * 0.9, { ry: -a });
    }
    for (let i = 0; i < 3; i++) {
      const l = cyl(0.12, 0.12, 1.2, I.woodDeep, scene, cx, 0.25, cz, 6);
      l.rotation.set(Math.PI / 2, 0, (i / 3) * Math.PI);
    }
    const fireMat = new THREE.MeshBasicMaterial({ color: "#ff9a3c", transparent: true, opacity: 0.9 });
    const flames = [0, 1, 2].map((i) => dynamic(mesh(new THREE.ConeGeometry(0.3 - i * 0.07, 0.9 - i * 0.15, 8), fireMat, scene, cx + (i - 1) * 0.15, 0.6, cz)));
    updates.push((t) => flames.forEach((f, i) => (f.scale.y = 0.8 + Math.sin(t * 9 + i * 2) * 0.2)));
    col.circle(cx, cz, 1.1);
    if (night) {
      const l = new THREE.PointLight("#ff9a3c", 18, 12, 1.5);
      l.position.set(cx, 1.4, cz);
      scene.add(l);
      updates.push((t) => (l.intensity = 16 + Math.sin(t * 13) * 3));
    }
    // four logs around the fire, two seats each, facing the fire
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const lx = cx + Math.cos(a) * 2.5;
      const lz = cz + Math.sin(a) * 2.5;
      const ry = Math.atan2(cx - lx, cz - lz);
      const log = cyl(0.32, 0.32, 2, "#8a6542", scene, lx, 0.32, lz, 10);
      log.rotation.set(0, ry, Math.PI / 2, "YXZ");
      for (const s of [-0.45, 0.45]) {
        const v = new THREE.Vector3(s, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry);
        seats.push({ x: lx + v.x, y: 0.6, z: lz + v.z, ry });
      }
      col.circle(lx, lz, 0.6);
    }
  }

  // seats 16..19: the café terrace
  seats.push(...marks.seats);
  // seats 20..21: two sun loungers under a parasol on the north-east beach, looking out to sea
  {
    const a = (40 * Math.PI) / 180;
    const out = { x: Math.sin(a), z: -Math.cos(a) };
    const side = { x: Math.cos(a), z: Math.sin(a) };
    const R = 18.6;
    for (const s of [-1, 1]) {
      const x = out.x * R + side.x * s * 1.25;
      const z = out.z * R + side.z * s * 1.25;
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.rotation.y = Math.atan2(out.x, out.z);
      scene.add(g);
      box(0.8, 0.12, 1.9, I.white, g, 0, 0.36, 0.1);
      const back = box(0.8, 0.12, 0.9, I.white, g, 0, 0.62, -0.95);
      back.rotation.x = -0.75;
      for (const [lx, lz] of [
        [-0.34, -0.7],
        [0.34, -0.7],
        [-0.34, 0.9],
        [0.34, 0.9],
      ])
        box(0.07, 0.32, 0.07, I.woodDeep, g, lx, 0.16, lz, { shadow: false });
      box(0.7, 0.05, 1.5, s < 0 ? I.coral : I.teal, g, 0, 0.44, 0.05, { shadow: false }); // towel
      col.orect(x, z, 0.9, 2.2, Math.atan2(out.x, out.z));
      seats.push({ x: x + out.x * 0.15, y: 0.47, z: z + out.z * 0.15, ry: Math.atan2(out.x, out.z) });
    }
    const px = out.x * (R - 0.6);
    const pz = out.z * (R - 0.6);
    cyl(0.05, 0.05, 2.6, I.white, scene, px, 1.3, pz, 6);
    const umb = mesh(new THREE.ConeGeometry(1.8, 0.6, 12), toon("#ffd45a"), scene, px, 2.6, pz);
    umb.castShadow = true;
    col.circle(px, pz, 0.15);
  }

  // ---- hammock between two palms to the south-west
  palm(scene, col, -9.5, 13, 1.05, 0.15);
  palm(scene, col, -13.5, 10.5, 1.0, 0.15);
  {
    // a sagging striped cloth from short slats between the two trunks, with ropes at the ends
    const a = new THREE.Vector3(-9.5, 1.45, 13);
    const b = new THREE.Vector3(-13.5, 1.45, 10.5);
    const g = new THREE.Group();
    g.position.copy(a);
    g.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
    scene.add(g);
    const len = a.distanceTo(b);
    const n = 12;
    const sag = (u: number) => -Math.sin(u * Math.PI) * 0.6;
    for (let i = 0; i < n; i++) {
      const u0 = 0.15 + (i / n) * 0.7;
      const u1 = 0.15 + ((i + 1) / n) * 0.7;
      const z0 = u0 * len;
      const z1 = u1 * len;
      const y0 = sag(u0);
      const y1 = sag(u1);
      const s = box(0.95, 0.05, Math.hypot(z1 - z0, y1 - y0) + 0.02, i % 2 ? I.coral : I.white, g, 0, (y0 + y1) / 2, (z0 + z1) / 2);
      s.rotation.x = -Math.atan2(y1 - y0, z1 - z0);
    }
    for (const [u, z] of [
      [0.15, 0],
      [0.85, len],
    ]) {
      const zEnd = u * len;
      const r = box(0.03, 0.03, Math.abs(zEnd - z), "#efe2c6", g, 0, sag(u) / 2, (zEnd + z) / 2, { shadow: false });
      r.rotation.x = -Math.atan2(sag(u), zEnd - z);
    }
  }

  // ---- palms and bushes around
  for (const [x, z, k, lean] of [
    [-20.5, -8.5, 1.1, 0.3],
    [16, -9, 1, 0.25],
    [21, 6, 1.15, 0.35],
    [-21, 4, 1.05, 0.3],
    [12, 17, 1, 0.3],
    [-5, 21, 1.1, 0.35],
    [6, -14, 0.9, 0.2],
    [18, 13, 0.95, 0.25],
    [23, -2, 0.9, 0.4],
    [16, 20, 0.85, 0.3],
  ] as const)
    palm(scene, col, x, z, k, lean);
  for (const [x, z, k] of [
    [-3.2, -13, 1],
    [3.2, -13, 1],
    [12.5, 3, 0.9],
    [12, -4.6, 0.9],
    [-6, 15, 0.8],
  ] as const) {
    bush(scene, x, z, k);
    col.circle(x, z, 0.7 * k);
  }
  // beach rocks and starfish
  for (const [x, z, k] of [
    [24, 10, 1.2],
    [-24, -10, 1],
    [19, -17, 0.9],
    [-18, 17, 1.1],
  ] as const) {
    ball(0.9 * k, "#a9a39a", scene, x, 0.2, z, 0.6);
    col.circle(x, z, 0.9 * k);
  }
  for (const [x, z] of [
    [10, 22],
    [-15, -19],
    [22, -12],
  ] as const) {
    const s = mesh(new THREE.CircleGeometry(0.3, 5), new THREE.MeshBasicMaterial({ color: I.coral }), scene, x, 0.02, z);
    s.rotation.x = -Math.PI / 2;
  }

  // ---- pier to the south with a little boat
  {
    const g = new THREE.Group();
    g.position.set(0, 0, 0);
    scene.add(g);
    for (let i = 0; i < 18; i++) box(2.6, 0.12, 0.6, i % 2 ? I.plank : "#bd8e58", g, 0, 0.05, 27 + i * 0.7);
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) cyl(0.12, 0.12, 2, I.woodDeep, g, s * 1.4, -0.5, 28 + i * 3.4, 6);
    const boat = dynamic(new THREE.Group());
    boat.position.set(2.8, -0.35, 37);
    scene.add(boat);
    const hull = mesh(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), toon(I.coral), boat, 0, 0.5, 0);
    hull.scale.set(1, 0.6, 2.2);
    box(1.6, 0.1, 0.3, I.plank, boat, 0, 0.45, 0.3);
    updates.push((t) => {
      boat.position.y = -0.35 + Math.sin(t * 1.3) * 0.06;
      boat.rotation.z = Math.sin(t * 1.1) * 0.04;
    });
  }
  // a far island on the horizon
  {
    const far = new THREE.Group();
    far.position.set(-60, -0.4, 80);
    scene.add(far);
    ball(9, I.grassDeep, far, 0, -3, 0, 0.5);
    ball(10, I.sand, far, 0, -3.6, 0, 0.45);
    for (let i = 0; i < 3; i++) palm(far, new Colliders({ r: 1 }), (i - 1) * 3, i * 1.5 - 1, 1.4, 0.2);
  }

  // stars at night
  if (night) {
    const n = 300;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const e = 0.15 + Math.random() * 1.2;
      pos.set([Math.cos(a) * Math.cos(e) * 110, Math.sin(e) * 110, Math.sin(a) * Math.cos(e) * 110], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: "#fff8dc", size: 0.6, fog: false })));
  }

  // ---- two more places to sit in a circle and talk. Their seats come last, so older seat numbers stay put.
  // (1) a second campfire with tree-stump seats, north-east of the tree
  {
    const cx = 9.5;
    const cz = -9.5;
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      box(0.42, 0.24, 0.3, i % 2 ? "#a39d93" : "#8f897f", scene, cx + Math.cos(a) * 0.95, 0.12, cz + Math.sin(a) * 0.95, { ry: -a });
    }
    for (let i = 0; i < 3; i++) {
      const l = cyl(0.12, 0.12, 1.25, I.woodDeep, scene, cx, 0.25, cz, 6);
      l.rotation.set(Math.PI / 2, 0, (i / 3) * Math.PI + 0.5);
    }
    const fireMat = new THREE.MeshBasicMaterial({ color: "#ff8a3c", transparent: true, opacity: 0.9 });
    const core = new THREE.MeshBasicMaterial({ color: "#ffd86b", transparent: true, opacity: 0.95 });
    const flames = [0, 1, 2, 3].map((i) => dynamic(mesh(new THREE.ConeGeometry(0.32 - i * 0.06, 1.0 - i * 0.17, 8), i === 3 ? core : fireMat, scene, cx + (i === 3 ? 0 : (i - 1) * 0.16), i === 3 ? 0.5 : 0.62, cz + (i === 3 ? 0.08 : 0))));
    updates.push((t) => flames.forEach((f, i) => (f.scale.y = 0.8 + Math.sin(t * 8.5 + i * 2.3) * 0.22)));
    col.circle(cx, cz, 1.15);
    if (night) {
      const l = new THREE.PointLight("#ff9a3c", 18, 12, 1.5);
      l.position.set(cx, 1.4, cz);
      scene.add(l);
      updates.push((t) => (l.intensity = 16 + Math.sin(t * 11 + 2) * 3));
    }
    // six stumps close around the fire
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const x = cx + Math.cos(a) * 2.35;
      const z = cz + Math.sin(a) * 2.35;
      cyl(0.42, 0.48, 0.5, "#8a6542", scene, x, 0.25, z, 10);
      cyl(0.36, 0.36, 0.02, "#d9b98a", scene, x, 0.51, z, 10);
      col.circle(x, z, 0.42);
      seats.push({ x, y: 0.52, z, ry: Math.atan2(cx - x, cz - z) });
    }
    // firewood stacked to one side
    for (let i = 0; i < 5; i++) {
      const l = cyl(0.11, 0.11, 0.9, i % 2 ? "#8a6542" : I.woodDeep, scene, cx + 3.5 + (i % 3) * 0.22 - (i > 2 ? -0.11 : 0), i > 2 ? 0.3 : 0.11, cz + 2.4, 6);
      l.rotation.x = Math.PI / 2;
    }
    col.circle(cx + 3.7, cz + 2.4, 0.6);
  }
  // (2) a picnic rug with cushions around a low table and a lantern, south-west of the tree
  {
    const cx = -6.6;
    const cz = 9.4;
    const rug = mesh(new THREE.CircleGeometry(2.9, 28), toon("#f4e3c1"), scene, cx, 0.02, cz);
    rug.rotation.x = -Math.PI / 2;
    rug.receiveShadow = true;
    const ring = mesh(new THREE.RingGeometry(2.35, 2.6, 28), toon(I.coral), scene, cx, 0.025, cz);
    ring.rotation.x = -Math.PI / 2;
    // low round table with tea and fruit
    cyl(0.95, 0.95, 0.07, I.wood, scene, cx, 0.36, cz, 20);
    cyl(0.16, 0.22, 0.34, I.woodDeep, scene, cx, 0.17, cz, 10);
    col.circle(cx, cz, 0.95);
    ball(0.16, I.white, scene, cx - 0.4, 0.5, cz + 0.2, 0.8); // teapot
    cyl(0.03, 0.03, 0.18, I.white, scene, cx - 0.56, 0.52, cz + 0.2, 6).rotation.z = 1.1;
    for (const [dx, dz] of [[0.1, 0.55], [-0.15, -0.5], [0.55, -0.15]] as const) cyl(0.08, 0.06, 0.09, I.white, scene, cx + dx, 0.44, cz + dz, 10);
    for (const [dx, dz, c] of [[0.42, 0.3, "#ff8a5c"], [0.52, 0.42, "#ffd24a"], [0.34, 0.44, "#e85d5d"]] as const) ball(0.09, c, scene, cx + dx, 0.47, cz + dz);
    cyl(0.24, 0.2, 0.04, I.thatch, scene, cx + 0.43, 0.41, cz + 0.38, 12);
    // lantern in the middle (glows; lights the circle at night)
    cyl(0.12, 0.14, 0.05, I.woodDeep, scene, cx, 0.42, cz, 8);
    const glow = dynamic(mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.26, 8), new THREE.MeshBasicMaterial({ color: night ? "#ffd27a" : "#fff0c2" }), scene, cx, 0.58, cz));
    cyl(0.04, 0.13, 0.08, I.woodDeep, scene, cx, 0.75, cz, 8);
    if (night) {
      const l = new THREE.PointLight("#ffc46b", 7, 10, 1.6);
      l.position.set(cx, 1.6, cz);
      scene.add(l);
      updates.push((t) => {
        l.intensity = 6.5 + Math.sin(t * 6) * 0.7;
        glow.scale.setScalar(1 + Math.sin(t * 6) * 0.04);
      });
    }
    // six cushions around the table
    ["#8fd3c8", "#ffb7a8", "#ffd24a", "#c7a8ff", "#9ad79a", "#8fc3ff"].forEach((c, i) => {
      const a = (i / 6) * Math.PI * 2 + 0.52;
      const x = cx + Math.cos(a) * 1.9;
      const z = cz + Math.sin(a) * 1.9;
      const cu = ball(0.42, c, scene, x, 0.1, z, 0.3);
      cu.receiveShadow = true;
      seats.push({ x, y: 0.16, z, ry: Math.atan2(cx - x, cz - z) });
    });
  }

  // name sign at the head of the pier
  sign(BRAND, scene, 0, 1.6, AREA - 0.4, { w: 3, bg: I.teal, fg: "#ffffff", ry: Math.PI, size: 72 });

  return {
    id: "agora",
    title: "섬 광장",
    scene,
    colliders: col,
    seats,
    doors,
    // the square's music is the carols, all year round (snow and the Christmas tree stay seasonal)
    music: CAROLS,
    quiet: false,
    outdoor: true,
    sun,
    spawn(from) {
      const d = doors.find((x) => x.to === from);
      if (d) {
        const len = Math.hypot(d.x, d.z);
        const k = (len - 2.2) / len;
        return { x: d.x * k, z: d.z * k, ry: Math.atan2(-d.x, -d.z) };
      }
      return { x: 0, z: 9, ry: Math.PI };
    },
    update(t, dt) {
      updates.forEach((u) => u(t, dt));
    },
    occluders: canopy,
    occluderRoots: marks.roots,
  };
}

/** The big tree dressed for Christmas: a snowy fir with baubles, twinkling lights, a star and presents. */
function christmasTree(scene: THREE.Scene, canopy: THREE.Mesh[], updates: ((t: number, dt: number) => void)[], night: boolean): void {
  const g = new THREE.Group();
  scene.add(g);
  const trunk = cyl(0.55, 0.75, 2.4, "#7a5534", g, 0, 1.3, 0, 12);
  trunk.castShadow = true;
  // stacked tiers; each has its own material so the tree can fade when it hides the player
  const tiers: [number, number, number][] = [
    [3.5, 3.2, 2.4],
    [2.9, 2.9, 4.0],
    [2.2, 2.6, 5.5],
    [1.5, 2.2, 6.9],
  ];
  const green = ["#2f7d4a", "#378a52", "#2f7d4a", "#3d9658"];
  tiers.forEach(([r, h, y], i) => {
    const m = mesh(new THREE.ConeGeometry(r, h, 18), toonNew(green[i], { transparent: true }), g, 0, y + h / 2, 0);
    m.castShadow = true;
    canopy.push(m);
    // snow on the tier edge
    const sn = mesh(new THREE.ConeGeometry(r * 0.62, h * 0.38, 18), toonNew("#f7fbff", { transparent: true }), g, 0, y + h * 0.83, 0);
    canopy.push(sn);
  });
  // baubles on the tier surfaces: one instanced mesh, coloured per instance
  const colors = ["#e0303d", "#f2c230", "#2a9bd6", "#e0303d", "#ffffff"].map((c) => new THREE.Color(c));
  const spots: THREE.Vector3[] = [];
  for (const [r, h, y] of tiers) {
    const n = Math.round(r * 4);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + y;
      const u = 0.15 + ((i * 7) % 5) / 8; // 0.15..0.65 up the tier
      const rr = r * (1 - u) + 0.08;
      spots.push(new THREE.Vector3(Math.cos(a) * rr, y + h * u, Math.sin(a) * rr));
    }
  }
  const baubles = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 10, 8), toonNew("#ffffff", { transparent: true }), spots.length);
  const mtx = new THREE.Matrix4();
  spots.forEach((p, i) => {
    baubles.setMatrixAt(i, mtx.makeTranslation(p.x, p.y, p.z));
    baubles.setColorAt(i, colors[i % colors.length]);
  });
  g.add(baubles);
  canopy.push(baubles);
  // fairy lights spiralling up, twinkling (instance colours dim and brighten)
  const N = 70;
  const fairy = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 6, 4), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true }), N);
  const base = ["#fff2a8", "#ffb3c1", "#a8e6ff", "#fff2a8"].map((c) => new THREE.Color(c));
  for (let i = 0; i < N; i++) {
    const u = i / N;
    const r = 3.4 * (1 - u) + 0.3;
    const a = u * Math.PI * 9;
    fairy.setMatrixAt(i, mtx.makeTranslation(Math.cos(a) * r, 2.5 + u * 6.4, Math.sin(a) * r));
    fairy.setColorAt(i, base[i % 4]);
  }
  g.add(fairy);
  canopy.push(fairy);
  const tmp = new THREE.Color();
  let lastTw = 0;
  updates.push((t) => {
    if (t - lastTw < 0.1) return; // 10 updates a second is plenty for a twinkle
    lastTw = t;
    for (let i = 0; i < N; i++) fairy.setColorAt(i, tmp.copy(base[i % 4]).multiplyScalar(0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 3 + i * 1.7))));
    fairy.instanceColor!.needsUpdate = true;
  });
  // star on top
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.28 : 0.65;
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const star = mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.18, bevelEnabled: false }), new THREE.MeshBasicMaterial({ color: "#ffd54a", transparent: true }), g, 0, 9.6, 0);
  star.geometry.center();
  canopy.push(star);
  updates.push((t) => (star.rotation.y = t * 0.6));
  if (night) {
    const l = new THREE.PointLight("#ffd27a", 22, 16, 1.4);
    l.position.set(0, 5, 0);
    scene.add(l);
  }
  // presents around the base, between the benches
  const wraps: [string, string][] = [
    ["#e0303d", "#f2c230"],
    ["#2a9bd6", "#ffffff"],
    ["#3d9658", "#e0303d"],
    ["#f2c230", "#2a9bd6"],
  ];
  wraps.forEach(([body, ribbon], i) => {
    const a = (i / 4) * Math.PI * 2;
    const x = Math.cos(a) * 1.75;
    const z = Math.sin(a) * 1.75;
    const s = 0.45 + (i % 2) * 0.15;
    box(s, s, s, body, scene, x, 0.18 + s / 2, z, { ry: a });
    box(s + 0.02, s + 0.02, 0.09, ribbon, scene, x, 0.18 + s / 2, z, { ry: a, shadow: false });
    box(0.09, s + 0.02, s + 0.02, ribbon, scene, x, 0.18 + s / 2, z, { ry: a, shadow: false });
  });
}
