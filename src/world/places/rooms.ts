// Interiors reachable from the island square, all in the beach-house style:
//   해변 카페 (harbor)        counter with espresso machine, pastry case and a barista, window bar, sofas
//   등대 도서관 (stoa)        shelves packed with books, rolling ladder, the lighthouse stair, a librarian
//   해변 체육관 (gymnasion)   treadmills, bikes, benches and yoga mats by the sea windows
//   조개 극장 (theatron)      a scallop-shell proscenium round the live screen, tiered seats
import * as THREE from "three";
import type { AgoraRoom } from "../../../shared/protocol";
import { BRAND } from "../../brand";
import { placeName } from "../../theme";
import { INK, ball, box, canvasTex, cyl, FONT, FONT_UI, mesh, sign, toon, toonNew } from "../kit";
import { EXIT, interior, interiorSpawn, seaView, type Place, type Seat } from "../place";
import { dynamic, mergeChildren } from "../merge";
import { makeNpc } from "../npc";

type Shell = ReturnType<typeof interior>;
type Update = (t: number, dt: number) => void;

/** Beach palette shared by the rooms */
const B = {
  teal: "#16818d",
  sea: "#7cc6c0",
  coral: "#e07a5f",
  red: "#e85d5d",
  yellow: "#ffd45a",
  navy: "#2f4f7f",
  sand: "#f3e1ad",
  plank: "#c89a64",
  wood: "#a8784f",
  woodDeep: "#7d5332",
  white: "#fffaf0",
  rattan: "#d9b56a",
  leaf: "#4f9a46",
  leafLight: "#76b85a",
  steel: "#9aa7ae",
  dark: "#39424a",
} as const;

function finish(id: AgoraRoom, sh: Shell, seats: Seat[], music: string[], updates: Update[], quiet = false): Place {
  return {
    id,
    title: placeName(id),
    scene: sh.scene,
    colliders: sh.colliders,
    seats,
    doors: [EXIT],
    music,
    quiet,
    outdoor: false,
    sun: sh.sun,
    spawn: interiorSpawn,
    update: (t, dt) => updates.forEach((u) => u(t, dt)),
  };
}

/** Chair with its seat at y = 0.52, facing `ry`. */
function chair(scene: THREE.Object3D, x: number, z: number, ry: number, color: string = B.wood, legs: string = B.woodDeep): void {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  scene.add(g);
  box(0.62, 0.1, 0.6, color, g, 0, 0.47, 0);
  box(0.62, 0.7, 0.08, color, g, 0, 0.85, -0.28);
  for (const [sx, sz] of [
    [-0.26, -0.24],
    [0.26, -0.24],
    [-0.26, 0.24],
    [0.26, 0.24],
  ])
    box(0.06, 0.45, 0.06, legs, g, sx, 0.22, sz);
}

/** Wide floor planks. */
const planks =
  (base: string, line: string, n = 9) =>
  (g: CanvasRenderingContext2D, w: number, h: number) => {
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    const ph = h / (n * 1.6);
    g.strokeStyle = line;
    g.lineWidth = 3;
    for (let y = 0, r = 0; y < h; y += ph, r++) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(w, y);
      g.stroke();
      for (let x = (r * 173) % 260; x < w; x += 260) {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x, y + ph);
        g.stroke();
      }
    }
    g.fillStyle = "rgba(255,255,255,.06)";
    for (let i = 0; i < 300; i++) g.fillRect(Math.random() * w, Math.random() * h, 30 + Math.random() * 60, 2);
  };

/** A leafy plant in a woven basket (decor + collider). */
function plant(scene: THREE.Object3D, col: Shell["colliders"] | null, x: number, z: number, k = 1): void {
  cyl(0.36 * k, 0.3 * k, 0.55 * k, B.rattan, scene, x, 0.275 * k, z, 12);
  cyl(0.38 * k, 0.38 * k, 0.06 * k, "#b8903f", scene, x, 0.52 * k, z, 12).castShadow = false;
  const leaf = new THREE.SphereGeometry(1, 10, 6);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const m = mesh(leaf, toon(i % 2 ? B.leaf : B.leafLight), scene, x + Math.cos(a) * 0.32 * k, (0.95 + (i % 3) * 0.2) * k, z + Math.sin(a) * 0.32 * k);
    m.scale.set(0.34 * k, 0.07 * k, 0.2 * k);
    m.rotation.set(0, -a, 0.45 + (i % 2) * 0.25, "YXZ");
    m.castShadow = true;
  }
  col?.circle(x, z, 0.45 * k);
}

/** A string of little bulbs sagging between two points on a wall. */
function stringLights(scene: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, n: number, sag: number, bulbs: THREE.Material[]): void {
  const geo = new THREE.IcosahedronGeometry(0.08, 0);
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const p = a.clone().lerp(b, u);
    p.y -= Math.sin(u * Math.PI) * sag;
    mesh(geo, bulbs[i % bulbs.length], scene, p.x, p.y, p.z);
  }
}

// ---------------------------------------------------------------- books: one instanced mesh

/** A book: unit box standing on y = 0, without the faces nobody sees (bottom, back). */
function bookGeometry(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1);
  g.translate(0, 0.5, 0);
  const idx = g.index!.array;
  const keep: number[] = [];
  for (const gr of g.groups) if (gr.materialIndex !== 3 && gr.materialIndex !== 5) for (let i = gr.start; i < gr.start + gr.count; i++) keep.push(idx[i]);
  g.setIndex(keep);
  g.clearGroups();
  return g;
}

class Books {
  private m: THREE.Matrix4[] = [];
  private c: THREE.Color[] = [];
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private colors = ["#d9534f", "#3c7dc4", "#f0b13a", "#5c9e6a", "#8b5e9b", "#e07a5f", "#2f5d8a", "#f3ede0", "#16818d", "#b8723c"].map((c) => new THREE.Color(c));
  private n = 0;

  /** Fill a shelf row of width w (centred at x = 0 in `frame`) at height y, depth position z. */
  row(frame: THREE.Object3D, w: number, y: number, z: number, maxH: number, depth: number): void {
    frame.updateWorldMatrix(true, false);
    let x = -w / 2 + 0.05;
    while (x < w / 2 - 0.12) {
      const i = this.n++;
      const bw = 0.07 + ((i * 7) % 5) * 0.018;
      const bh = maxH * (0.72 + ((i * 3) % 5) * 0.06);
      const gap = i % 17 === 9; // now and then a gap with a book leaning into it
      const lean = gap ? 0.32 : 0;
      if (gap) x += 0.12;
      if (x + bw > w / 2 - 0.05) break;
      this.e.set(0, 0, -lean);
      this.q.setFromEuler(this.e);
      const local = new THREE.Matrix4().compose(new THREE.Vector3(x + bw / 2, y, z), this.q, new THREE.Vector3(bw, bh, depth * (0.85 + ((i * 5) % 3) * 0.07)));
      this.m.push(local.premultiply(frame.matrixWorld));
      const col = this.colors[(i * 7 + Math.floor(i / 3)) % this.colors.length].clone();
      col.multiplyScalar(0.85 + ((i * 11) % 4) * 0.06);
      this.c.push(col);
      x += bw + 0.005 + (gap ? 0.1 : 0);
    }
  }

  build(scene: THREE.Object3D): THREE.InstancedMesh {
    const im = new THREE.InstancedMesh(bookGeometry(), toonNew("#ffffff"), this.m.length);
    this.m.forEach((m, i) => {
      im.setMatrixAt(i, m);
      im.setColorAt(i, this.c[i]);
    });
    im.receiveShadow = true;
    im.computeBoundingSphere();
    scene.add(im);
    return im;
  }
}

/** Bookcase (back faces +z in its frame) with `rows` shelves, packed with books. */
function bookcase(scene: THREE.Object3D, books: Books, x: number, z: number, ry: number, w: number, h: number, rows: number): void {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  scene.add(g);
  const d = 0.7;
  box(w, h, 0.08, B.woodDeep, g, 0, h / 2, -d / 2 + 0.04, { shadow: false });
  for (const s of [-1, 1]) box(0.12, h, d, B.woodDeep, g, s * (w / 2 - 0.06), h / 2, 0);
  box(w, 0.14, d + 0.06, B.woodDeep, g, 0, h - 0.07, 0.03);
  const rh = (h - 0.3) / rows;
  // uprights every ~2.6 units
  const bays = Math.max(1, Math.round(w / 2.6));
  for (let b = 1; b < bays; b++) box(0.08, h - 0.2, d - 0.04, B.woodDeep, g, -w / 2 + (b / bays) * w, h / 2, 0, { shadow: false });
  for (let r = 0; r < rows; r++) {
    const y = 0.12 + r * rh;
    box(w - 0.1, 0.07, d - 0.04, B.wood, g, 0, y, 0, { shadow: false });
    for (let b = 0; b < bays; b++) {
      const bw = w / bays - 0.12;
      const sub = new THREE.Object3D();
      sub.position.set(-w / 2 + (b + 0.5) * (w / bays), 0, 0);
      g.add(sub);
      books.row(sub, bw, y + 0.035, -0.04, rh - 0.16, 0.5);
    }
  }
}

// ---------------------------------------------------------------- 해변 카페 (harbor)

export function buildHarbor(): Place {
  const sh = interior({ floor: planks("#eee3cc", "rgba(150,120,80,.28)"), wall: "#fdf6e9", band: B.sea, trim: B.teal, square: [4.6, 9.6] });
  const { scene, colliders: col } = sh;
  const seats: Seat[] = [];
  const updates: Update[] = [];
  const night = sh.phase === "night";
  const bulbs = [night ? "#ffd98a" : "#fff1c4", night ? "#ffb3c1" : "#ffd6de", night ? "#a8e6ff" : "#d4f2ff"].map((c) => new THREE.MeshBasicMaterial({ color: c }));
  // string lights along the walls, in sagging loops
  for (let i = 0; i < 6; i++) {
    const x0 = -12.6 + i * 4.2;
    stringLights(scene, new THREE.Vector3(x0, 5.9, -8.45), new THREE.Vector3(x0 + 4.2, 5.9, -8.45), 12, 0.45, bulbs);
  }
  for (const x of [-12.8, 12.8])
    for (let i = 0; i < 4; i++) {
      const z0 = -8.4 + i * 4.2;
      stringLights(scene, new THREE.Vector3(x, 5.9, z0), new THREE.Vector3(x, 5.9, z0 + 4.2), 12, 0.45, bulbs);
    }

  // ---- the counter (an L closing off the barista's corner) and the back bar
  const cz = -5.3;
  box(7.9, 0.55, 2.3, B.woodDeep, scene, -8.5, 0.275, -6.95, { shadow: false }); // raised floor behind the counter
  box(8.8, 0.85, 1.0, "#fffaf0", scene, -8.0, 0.425, cz);
  for (let i = 0; i < 11; i++) box(0.72, 0.66, 0.05, i % 2 ? B.teal : "#fffaf0", scene, -12.0 + i * 0.8, 0.43, cz + 0.52, { shadow: false });
  box(9.0, 0.1, 1.2, B.wood, scene, -8.0, 0.9, cz);
  box(1.0, 0.85, 2.4, "#fffaf0", scene, -4.1, 0.425, -6.95);
  box(1.2, 0.1, 2.5, B.wood, scene, -4.1, 0.9, -6.95);
  col.rect(-8.0, cz, 9.0, 1.2);
  col.rect(-4.1, -6.95, 1.2, 2.5);
  // espresso machine with two group heads, a grinder, cups, the register and a pastry case
  {
    const x = -10.2;
    const y = 0.95;
    box(1.4, 0.75, 0.65, B.steel, scene, x, y + 0.375, cz - 0.1);
    box(1.44, 0.1, 0.69, B.red, scene, x, y + 0.8, cz - 0.1);
    for (const s of [-1, 1]) {
      cyl(0.11, 0.11, 0.16, B.dark, scene, x + s * 0.35, y + 0.42, cz + 0.27, 10);
      const h = box(0.06, 0.05, 0.32, INK, scene, x + s * 0.35, y + 0.33, cz + 0.42);
      h.castShadow = false;
      cyl(0.07, 0.06, 0.1, "#fffaf0", scene, x + s * 0.35, y + 0.08, cz + 0.3, 10);
    }
    box(1.2, 0.04, 0.3, B.dark, scene, x, y + 0.02, cz + 0.32, { shadow: false });
    for (let i = 0; i < 4; i++) cyl(0.08, 0.06, 0.12, i % 2 ? B.teal : "#fffaf0", scene, x - 0.45 + i * 0.3, y + 0.92, cz - 0.1, 10);
    const wand = cyl(0.02, 0.02, 0.4, B.steel, scene, x + 0.62, y + 0.4, cz + 0.28, 6);
    wand.rotation.z = 0.3;
    // grinder
    cyl(0.2, 0.24, 0.55, B.dark, scene, -11.7, y + 0.28, cz - 0.1, 12);
    cyl(0.26, 0.08, 0.4, B.woodDeep, scene, -11.7, y + 0.75, cz - 0.1, 12);
    // register
    box(0.6, 0.25, 0.45, B.dark, scene, -7.3, y + 0.13, cz);
    const scr = box(0.5, 0.35, 0.04, "#bfe3ff", scene, -7.3, y + 0.42, cz - 0.08);
    scr.rotation.x = -0.4;
    // tip jar and a little vase
    cyl(0.12, 0.12, 0.26, "#fffaf0", scene, -6.4, y + 0.13, cz + 0.3, 10);
    cyl(0.06, 0.05, 0.18, B.coral, scene, -8.6, y + 0.09, cz + 0.32, 8);
    ball(0.08, "#f0507a", scene, -8.6, y + 0.24, cz + 0.32);
    // pastry case
    const px = -5.3;
    box(1.7, 0.1, 0.9, B.wood, scene, px, y + 0.05, cz);
    const glass = mesh(new THREE.BoxGeometry(1.6, 0.62, 0.82), new THREE.MeshBasicMaterial({ color: "#dff3f6", transparent: true, opacity: 0.28, depthWrite: false }), scene, px, y + 0.42, cz);
    glass.renderOrder = 2;
    for (let i = 0; i < 3; i++) {
      const c = mesh(new THREE.TorusGeometry(0.11, 0.06, 6, 10, Math.PI * 1.3), toon("#e7b36a"), scene, px - 0.5 + i * 0.5, y + 0.2, cz - 0.15);
      c.rotation.x = -Math.PI / 2;
      const d = mesh(new THREE.TorusGeometry(0.1, 0.05, 6, 12), toon(i === 1 ? "#ffb3c1" : B.woodDeep), scene, px - 0.5 + i * 0.5, y + 0.17, cz + 0.2);
      d.rotation.x = -Math.PI / 2;
      cyl(0.1, 0.08, 0.12, "#e7b36a", scene, px - 0.25 + i * 0.5, y + 0.48, cz, 10);
      ball(0.11, i === 2 ? B.woodDeep : "#e7b36a", scene, px - 0.25 + i * 0.5, y + 0.56, cz, 0.7);
    }
    box(1.6, 0.04, 0.82, "#fffaf0", scene, px, y + 0.38, cz, { shadow: false });
  }
  // back bar: low cupboard, two shelves of jars and cups, the menu board
  box(7.6, 1.4, 0.6, B.teal, scene, -8.2, 0.7, -8.2);
  box(7.7, 0.08, 0.66, B.wood, scene, -8.2, 1.42, -8.2);
  for (const y of [2.3, 3.1]) {
    box(7.0, 0.08, 0.4, B.wood, scene, -8.4, y, -8.35);
    for (let i = 0; i < 9; i++)
      if (i % 3 === 2) cyl(0.12, 0.12, 0.34, i % 2 ? "#fffaf0" : B.coral, scene, -11.4 + i * 0.75, y + 0.21, -8.35, 10);
      else cyl(0.09, 0.07, 0.16, i % 2 ? "#fffaf0" : B.sea, scene, -11.4 + i * 0.75, y + 0.12, -8.35, 10);
  }
  const menu = canvasTex(512, 300, (g, w, h) => {
    g.fillStyle = "#2f3a36";
    g.fillRect(0, 0, w, h);
    g.strokeStyle = B.yellow;
    g.lineWidth = 8;
    g.strokeRect(8, 8, w - 16, h - 16);
    g.fillStyle = "#fff6e3";
    g.textAlign = "center";
    g.font = `800 42px ${FONT_UI}`;
    g.fillText(`${placeName("harbor")} 메뉴`, w / 2, 62);
    g.font = `600 30px ${FONT_UI}`;
    g.textAlign = "left";
    const items: [string, string][] = [
      ["아이스 라떼", "4.5"],
      ["코코넛 커피", "5.0"],
      ["망고 스무디", "5.5"],
      ["크루아상", "3.5"],
    ];
    items.forEach(([n, p], i) => {
      g.fillText(n, 60, 118 + i * 44);
      g.textAlign = "right";
      g.fillText(p, w - 60, 118 + i * 44);
      g.textAlign = "left";
    });
  });
  mesh(new THREE.PlaneGeometry(3.4, 2.0), new THREE.MeshBasicMaterial({ map: menu }), scene, -8.2, 4.7, -8.52);
  box(3.6, 2.2, 0.06, B.woodDeep, scene, -8.2, 4.7, -8.56, { shadow: false });
  // the barista: a squirrel in a teal apron, wiping the counter and pulling shots
  {
    const npc = makeNpc("sprout", -8.9, -6.55, 0, {
      y: 0.55,
      tag: "바리스타",
      dress: (m) => {
        const apron = toon(B.teal);
        const a = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10, Math.PI * 0.62, Math.PI * 0.76, Math.PI * 0.42, Math.PI * 0.42), apron);
        a.scale.set(0.5, 0.5, 0.5);
        a.position.set(0, 0.42, 0.015);
        m.add(a);
        const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.02), toon("#fffaf0"));
        pocket.position.set(0, 0.32, 0.47);
        m.add(pocket);
      },
      beats: [
        { hold: 3.2, lean: 0.12, armR: [-0.06, 0.16, 0.26], wiggle: { r: 0.07, hz: 1.2 } },
        { hold: 1.4 },
        { hold: 2.6, yaw: -0.75, lean: 0.06, armR: [-0.04, 0.2, 0.22], armL: [0.04, 0.2, 0.22], wiggle: { r: 0.05, hz: 2.2, up: true } },
        { hold: 1.2, yaw: -0.2 },
        { hold: 2.0, yaw: 0.25, armL: [0, 0.12, 0.18] },
      ],
    });
    scene.add(npc.root);
    updates.push(npc.update);
  }

  // ---- window bar along the sea windows: four stools facing the sea
  box(9.8, 0.08, 0.6, B.wood, scene, 7.3, 0.98, -8.2);
  for (const x of [2.8, 7.3, 11.8]) box(0.1, 0.4, 0.5, B.woodDeep, scene, x, 0.76, -8.25);
  col.rect(7.3, -8.2, 9.8, 0.62);
  for (const x of [3.6, 6.0, 8.6, 11.0]) {
    cyl(0.27, 0.27, 0.08, B.coral, scene, x, 0.81, -7.25, 14);
    cyl(0.04, 0.04, 0.8, INK, scene, x, 0.4, -7.25, 6);
    const ring = mesh(new THREE.TorusGeometry(0.18, 0.02, 6, 14), toon(INK), scene, x, 0.3, -7.25);
    ring.rotation.x = Math.PI / 2;
    seats.push({ x, y: 0.85, z: -7.25, ry: Math.PI, desk: { x, y: 1.03, z: -8.05 } });
  }

  // ---- round tables with two chairs each
  for (const [tx, tz] of [
    [2.8, -3.4],
    [8.6, -3.4],
    [2.8, 1.4],
    [8.6, 1.4],
  ]) {
    cyl(0.75, 0.75, 0.08, "#fffaf0", scene, tx, 0.7, tz, 24);
    cyl(0.07, 0.07, 0.66, INK, scene, tx, 0.35, tz, 8);
    cyl(0.4, 0.45, 0.05, INK, scene, tx, 0.03, tz, 16);
    cyl(0.07, 0.06, 0.14, B.teal, scene, tx, 0.81, tz, 8);
    ball(0.08, "#f0507a", scene, tx, 0.93, tz);
    col.circle(tx, tz, 0.8);
    for (const s of [-1, 1]) {
      const cx = tx + s * 1.25;
      const ry = s < 0 ? Math.PI / 2 : -Math.PI / 2;
      chair(scene, cx, tz, ry, s < 0 ? B.teal : B.wood);
      seats.push({ x: cx, y: 0.52, z: tz, ry, desk: { x: tx + s * 0.42, y: 0.74, z: tz } });
    }
  }

  // ---- two sofas facing each other over a coffee table (front left)
  {
    const tx = -7.6;
    const tz = 2.6;
    box(1.2, 0.08, 2.4, B.wood, scene, tx, 0.5, tz);
    for (const [sx, sz] of [
      [-0.5, -1.1],
      [0.5, -1.1],
      [-0.5, 1.1],
      [0.5, 1.1],
    ])
      box(0.08, 0.46, 0.08, B.woodDeep, scene, tx + sx, 0.23, tz + sz);
    cyl(0.09, 0.07, 0.12, "#fffaf0", scene, tx, 0.6, tz - 0.7, 10);
    col.rect(tx, tz, 1.3, 2.5);
    for (const s of [-1, 1]) {
      const x = tx + s * 1.5;
      const ry = s < 0 ? Math.PI / 2 : -Math.PI / 2;
      const g = new THREE.Group();
      g.position.set(x, 0, tz);
      g.rotation.y = ry;
      scene.add(g);
      const c = s < 0 ? B.coral : B.sea;
      box(2.6, 0.42, 1.0, c, g, 0, 0.24, 0);
      box(2.6, 0.75, 0.3, c, g, 0, 0.75, -0.48);
      for (const ax of [-1.35, 1.35]) box(0.26, 0.62, 1.0, c, g, ax, 0.36, 0);
      for (const ax of [-0.62, 0.62]) box(1.15, 0.12, 0.88, "#fff4dc", g, ax, 0.5, 0.04, { shadow: false });
      col.orect(x + s * 0.06, tz, 2.85, 1.15, ry);
      for (const dz of [-0.6, 0.6]) seats.push({ x: x + s * 0.12, y: 0.55, z: tz + dz, ry, desk: { x: tx + s * 0.32, y: 0.55, z: tz + dz } });
    }
  }

  // ---- surfboard and the name on the left wall, a fishing net with floats on the right
  {
    const b = mesh(new THREE.CapsuleGeometry(0.4, 3.4, 4, 12), toon(B.yellow), scene, -12.82, 3.6, 2.6);
    b.scale.x = 0.2;
    b.rotation.x = Math.PI / 2;
    const st = box(0.06, 0.12, 4.0, B.red, scene, -12.76, 3.6, 2.6, { shadow: false });
    st.castShadow = false;
    const s = sign(placeName("harbor"), scene, -12.84, 5.3, 2.6, { w: 3.4, bg: B.white, fg: B.teal, ry: Math.PI / 2 });
    s.renderOrder = 1;
  }
  for (let i = 0; i < 6; i++) ball(0.22, i % 2 ? B.coral : "#fffaf0", scene, 12.75, 2.5 + (i % 3) * 0.7, -4 + i * 1.6, 1);
  const net = mesh(new THREE.PlaneGeometry(9, 3), new THREE.MeshBasicMaterial({ color: "#8a7458", wireframe: true, transparent: true, opacity: 0.6 }), scene, 12.8, 3.2, 0);
  net.rotation.y = -Math.PI / 2;
  plant(scene, col, 11.7, 6.9, 1.2);
  plant(scene, col, -11.7, 6.9, 1.1);
  plant(scene, col, 1.2, -7.6, 0.9);
  return finish("harbor", sh, seats, ["/bgm/cafe1.mp3", "/bgm/cafe2.mp3", "/bgm/cafe3.mp3"], updates);
}

// ---------------------------------------------------------------- 등대 도서관 (stoa)

export function buildStoa(): Place {
  const sh = interior({ floor: planks("#c9a77d", "rgba(90,60,30,.25)"), wall: "#f3ead8", band: B.navy, trim: "#e8b830", height: 7, windows: false });
  const { scene, colliders: col } = sh;
  const seats: Seat[] = [];
  const updates: Update[] = [];
  const night = sh.phase === "night";
  const lampGlow = new THREE.MeshBasicMaterial({ color: night ? "#ffe3a0" : "#fff1c4" });
  const books = new Books();
  const shadeMat = toonNew("#2e6b4f", { side: THREE.DoubleSide }); // one material for every lamp shade

  // ---- bookcases: the whole back wall (either side of the lighthouse stair) and down both side walls
  for (const s of [-1, 1]) {
    bookcase(scene, books, s * 7.0, -8.15, 0, 10.8, 5.4, 5);
    col.rect(s * 7.0, -8.15, 10.8, 0.72);
    bookcase(scene, books, s * 12.25, -3.2, -s * (Math.PI / 2), 8.8, 4.6, 4);
    col.rect(s * 12.25, -3.2, 8.8, 0.72, Math.PI / 2);
  }
  books.build(scene);
  // brass rail along the back cases and a rolling ladder leaning on it
  for (const s of [-1, 1]) {
    const rail = cyl(0.035, 0.035, 10.4, "#e8b830", scene, s * 7.0, 5.0, -7.68, 8);
    rail.rotation.z = Math.PI / 2;
    rail.castShadow = false;
  }
  {
    const lx = -6.2;
    const g = new THREE.Group();
    g.position.set(lx, 0, -6.8);
    g.rotation.x = -0.18;
    scene.add(g);
    for (const s of [-1, 1]) box(0.07, 5.15, 0.1, B.woodDeep, g, s * 0.32, 2.57, 0);
    for (let i = 0; i < 12; i++) box(0.64, 0.05, 0.08, B.wood, g, 0, 0.35 + i * 0.4, 0);
    for (const s of [-1, 1]) {
      const w = cyl(0.07, 0.07, 0.06, INK, g, s * 0.32, 0.07, 0.04, 10);
      w.rotation.z = Math.PI / 2;
      const hook = mesh(new THREE.TorusGeometry(0.07, 0.02, 6, 10), toon("#e8b830"), g, s * 0.32, 5.1, -0.06);
      hook.rotation.y = Math.PI / 2;
    }
    col.rect(lx, -7.15, 0.85, 0.75);
  }

  // ---- the lighthouse stair in the middle of the back wall, its lamp at the top
  {
    const x = 0;
    const z = -6.9;
    cyl(0.24, 0.24, 7, "#fbf7ee", scene, x, 3.5, z, 12);
    for (let i = 0; i < 15; i++) {
      const a = Math.PI / 2 + i * 0.5;
      const y = 0.22 + i * 0.4;
      const st = box(1.3, 0.1, 0.55, i % 2 ? "#e2553f" : B.wood, scene, x + Math.cos(a) * 0.82, y, z - Math.sin(a) * 0.82, { ry: a });
      st.castShadow = true;
      cyl(0.025, 0.025, 0.85, INK, scene, x + Math.cos(a) * 1.4, y + 0.45, z - Math.sin(a) * 1.4, 4).castShadow = false;
    }
    // the great lamp (lens) on top
    cyl(0.9, 0.9, 0.12, B.navy, scene, x, 6.25, z, 16);
    mesh(new THREE.SphereGeometry(0.55, 16, 12), lampGlow, scene, x, 6.75, z);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      cyl(0.03, 0.03, 0.8, "#e8b830", scene, x + Math.cos(a) * 0.62, 6.7, z + Math.sin(a) * 0.62, 4).castShadow = false;
    }
    col.circle(x, z, 1.45);
  }
  // round portholes high on the back wall
  {
    const view = new THREE.MeshBasicMaterial({ map: seaView(sh.phase) });
    for (const x of [-9.5, -4.0, 4.0, 9.5]) {
      mesh(new THREE.CircleGeometry(0.5, 20), view, scene, x, 6.2, -8.53);
      const r = mesh(new THREE.TorusGeometry(0.52, 0.09, 6, 20), toon("#e8b830"), scene, x, 6.2, -8.5);
      r.castShadow = false;
    }
  }

  // ---- reading tables: 6 seats each, a green banker's lamp at each end
  for (const [tx, tz] of [
    [-5.6, -3.8],
    [5.6, -3.8],
    [-5.6, 1.6],
    [5.6, 1.6],
  ]) {
    box(4.6, 0.12, 1.6, B.wood, scene, tx, 0.7, tz);
    box(4.4, 0.08, 1.4, B.woodDeep, scene, tx, 0.61, tz, { shadow: false });
    for (const sx of [-2, 2]) for (const sz of [-0.6, 0.6]) box(0.12, 0.64, 0.12, B.woodDeep, scene, tx + sx, 0.32, tz + sz);
    for (const lx of [-0.75, 0.75]) {
      cyl(0.12, 0.14, 0.04, "#e8b830", scene, tx + lx, 0.78, tz, 10);
      cyl(0.03, 0.03, 0.4, "#e8b830", scene, tx + lx, 0.97, tz, 6);
      const shade = mesh(new THREE.CylinderGeometry(0.1, 0.28, 0.18, 12, 1, true), shadeMat, scene, tx + lx, 1.2, tz);
      shade.castShadow = false;
      mesh(new THREE.SphereGeometry(0.08, 8, 6), lampGlow, scene, tx + lx, 1.13, tz);
    }
    col.rect(tx, tz, 4.7, 1.7);
    for (const sx of [-1.5, 0, 1.5])
      for (const side of [-1, 1]) {
        const cz = tz + side * 1.25;
        const ry = side < 0 ? 0 : Math.PI;
        chair(scene, tx + sx, cz, ry, B.woodDeep, B.woodDeep);
        seats.push({ x: tx + sx, y: 0.52, z: cz, ry, desk: { x: tx + sx, y: 0.77, z: tz + side * 0.42 } });
      }
  }
  // runner rug down the middle aisle
  {
    const rug = canvasTex(64, 512, (g, w, h) => {
      g.fillStyle = "#2f4f7f";
      g.fillRect(0, 0, w, h);
      g.fillStyle = "#e8b830";
      g.fillRect(6, 0, 4, h);
      g.fillRect(w - 10, 0, 4, h);
      g.fillStyle = "rgba(255,255,255,.18)";
      for (let y = 0; y < h; y += 40) g.fillRect(16, y, w - 32, 14);
    });
    const r = mesh(new THREE.PlaneGeometry(2.0, 13.4), new THREE.MeshToonMaterial({ map: rug }), scene, 0, 0.012, 1.3);
    r.rotation.x = -Math.PI / 2;
    r.receiveShadow = true;
  }

  // ---- the front desk and the librarian (an owl with glasses), front right
  {
    const dx = 8.2;
    const dz = 6.2;
    box(3.6, 0.8, 0.85, B.navy, scene, dx, 0.4, dz);
    box(3.8, 0.1, 1.0, B.wood, scene, dx, 0.85, dz);
    for (let i = 0; i < 4; i++) box(0.75, 0.55, 0.04, B.navy, scene, dx - 1.3 + i * 0.86, 0.4, dz + 0.44, { shadow: false });
    box(2.6, 0.45, 1.3, B.woodDeep, scene, dx - 0.2, 0.225, dz - 1.15); // the librarian's step
    // returned books, a bell, a stamp and a little lamp
    for (let i = 0; i < 4; i++) box(0.5, 0.1, 0.36, ["#e85d5d", "#3c7dc4", B.yellow, B.leaf][i], scene, dx - 1.2, 0.95 + i * 0.1, dz, { ry: i * 0.15 });
    cyl(0.12, 0.14, 0.03, B.dark, scene, dx + 0.4, 0.92, dz + 0.2, 10);
    ball(0.09, "#e8b830", scene, dx + 0.4, 0.95, dz + 0.2, 0.7);
    cyl(0.07, 0.09, 0.14, B.woodDeep, scene, dx - 0.4, 0.97, dz - 0.1, 8);
    cyl(0.03, 0.03, 0.45, "#e8b830", scene, dx + 1.3, 1.12, dz - 0.15, 6);
    const sh2 = mesh(new THREE.CylinderGeometry(0.1, 0.28, 0.18, 12, 1, true), shadeMat, scene, dx + 1.3, 1.37, dz - 0.15);
    sh2.castShadow = false;
    mesh(new THREE.SphereGeometry(0.08, 8, 6), lampGlow, scene, dx + 1.3, 1.3, dz - 0.15);
    sign("쉿! 조용히", scene, dx, 0.45, dz + 0.47, { w: 1.6, bg: "#fbf6ea", fg: B.navy, size: 60 });
    col.rect(dx, dz, 3.8, 1.0);
    const lib = makeNpc("bird", dx - 0.2, dz - 1.15, 0, {
      y: 0.45,
      tag: "사서",
      beats: [
        { hold: 3.0, lean: 0.1, armR: [-0.04, 0.12, 0.2], armL: [0.04, 0.12, 0.2] },
        { hold: 1.6, lean: 0.12, armR: [-0.06, 0.2, 0.24], wiggle: { r: 0.09, hz: 1.6, up: true } },
        { hold: 2.2 },
        { hold: 2.6, yaw: 0.45 },
        { hold: 1.4, yaw: -0.3 },
      ],
    });
    scene.add(lib.root);
    updates.push(lib.update);
    col.rect(dx - 0.2, dz - 1.15, 2.6, 1.3);
  }

  // ---- reading nook front left: two armchairs, a globe and a floor lamp on a round rug
  {
    const nx = -8.0;
    const nz = 5.4;
    const rug = mesh(new THREE.CircleGeometry(2.3, 32), toon("#b8723c"), scene, nx, 0.012, nz);
    rug.rotation.x = -Math.PI / 2;
    rug.receiveShadow = true;
    const rug2 = mesh(new THREE.RingGeometry(1.8, 2.0, 32), toon(B.yellow), scene, nx, 0.014, nz);
    rug2.rotation.x = -Math.PI / 2;
    for (const s of [-1, 1]) {
      const x = nx + s * 1.4;
      const ry = -s * 0.45;
      const g = new THREE.Group();
      g.position.set(x, 0, nz);
      g.rotation.y = ry;
      scene.add(g);
      box(1.1, 0.42, 1.0, "#2e6b4f", g, 0, 0.21, 0);
      box(1.1, 0.95, 0.26, "#2e6b4f", g, 0, 0.7, -0.42);
      for (const ax of [-0.5, 0.5]) box(0.22, 0.65, 1.0, "#2e6b4f", g, ax, 0.42, 0);
      box(0.8, 0.1, 0.8, "#f3e6c4", g, 0, 0.47, 0.05, { shadow: false });
      col.circle(x, nz - 0.1, 0.6);
      seats.push({ x: x + Math.sin(ry) * 0.1, y: 0.52, z: nz + Math.cos(ry) * 0.1, ry });
    }
    // globe on a little table between them
    cyl(0.3, 0.3, 0.05, B.woodDeep, scene, nx, 0.62, nz - 0.5, 14);
    cyl(0.04, 0.04, 0.6, B.woodDeep, scene, nx, 0.3, nz - 0.5, 6);
    ball(0.26, "#3c7dc4", scene, nx, 0.98, nz - 0.5);
    ball(0.12, B.leaf, scene, nx + 0.12, 1.05, nz - 0.4, 0.8);
    const ring = mesh(new THREE.TorusGeometry(0.3, 0.02, 6, 18), toon("#e8b830"), scene, nx, 0.98, nz - 0.5);
    ring.rotation.y = Math.PI / 2;
    col.circle(nx, nz - 0.5, 0.35);
    // floor lamp
    cyl(0.03, 0.03, 1.9, "#e8b830", scene, nx - 2.6, 0.95, nz - 0.6, 6);
    cyl(0.22, 0.25, 0.04, "#e8b830", scene, nx - 2.6, 0.02, nz - 0.6, 12);
    const fl = mesh(new THREE.CylinderGeometry(0.22, 0.38, 0.4, 14, 1, true), toonNew("#f3e6c4", { side: THREE.DoubleSide }), scene, nx - 2.6, 1.95, nz - 0.6);
    fl.castShadow = false;
    mesh(new THREE.SphereGeometry(0.12, 8, 6), lampGlow, scene, nx - 2.6, 1.85, nz - 0.6);
    col.circle(nx - 2.6, nz - 0.6, 0.3);
  }
  sign("조용히 공부하는 곳", scene, -6.8, 6.2, -8.5, { w: 3.4, bg: "#fbf6ea", fg: B.navy, size: 52 });
  plant(scene, col, -11.8, 2.6, 1.1);
  plant(scene, col, 3.0, 7.7, 0.9);
  return finish("stoa", sh, seats, ["/bgm/library_room.mp3"], updates, true);
}

// ---------------------------------------------------------------- 해변 체육관 (gymnasion)

export function buildGymnasion(): Place {
  const sh = interior({ floor: planks("#e2cfa6", "rgba(120,90,50,.22)", 10), wall: "#f4fbf9", band: B.teal, trim: "#cf4f36", square: [4.6, 9.8] });
  const { scene, colliders: col } = sh;
  const seats: Seat[] = [];
  const updates: Update[] = [];
  const steel = B.steel;
  const dark = B.dark;

  // rubber mats under the machines
  box(11.4, 0.02, 3.4, "#5f8f7a", scene, -5, 0.01, -6.3, { shadow: false });
  box(8.2, 0.02, 2.6, "#5f8f7a", scene, 5.0, 0.01, -6.0, { shadow: false });
  // mirror wall
  mesh(new THREE.PlaneGeometry(11, 2.8), new THREE.MeshPhongMaterial({ color: "#d6e8f2", specular: "#fffaf0", shininess: 120 }), scene, -5, 2.6, -8.52);
  box(11.2, 0.12, 0.12, steel, scene, -5, 4.05, -8.5, { shadow: false });
  box(11.2, 0.12, 0.12, steel, scene, -5, 1.15, -8.5, { shadow: false });

  // treadmills with moving belts
  const belt = canvasTex(64, 256, (g, w, h) => {
    g.fillStyle = "#2c3338";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#3a4249";
    for (let k = 0; k < 16; k++) g.fillRect(0, k * 16, w, 6);
  });
  belt.wrapS = belt.wrapT = THREE.RepeatWrapping;
  belt.repeat.set(1, 3);
  for (let k = 0; k < 4; k++) {
    const x = -9 + k * 2.6;
    const z = -6.3;
    box(1.2, 0.24, 2.5, dark, scene, x, 0.12, z);
    for (const s of [-1, 1]) box(0.07, 1.15, 0.07, steel, scene, x + s * 0.52, 0.78, z - 1.05);
    box(1.15, 0.07, 0.07, B.teal, scene, x, 1.1, z - 0.7);
    box(0.95, 0.45, 0.14, dark, scene, x, 1.4, z - 1.1);
    mesh(new THREE.PlaneGeometry(0.62, 0.26), new THREE.MeshBasicMaterial({ color: k % 2 ? "#8fe3d6" : "#ffd59a" }), scene, x, 1.43, z - 1.02);
    const b = mesh(new THREE.PlaneGeometry(0.95, 2.1), new THREE.MeshToonMaterial({ map: belt }), scene, x, 0.245, z + 0.05);
    b.rotation.x = -Math.PI / 2;
    col.rect(x, z, 1.3, 2.6);
    seats.push({ x, y: 0.26, z: z + 0.3, ry: Math.PI, act: "run" });
  }
  // exercise bikes
  const wheels: THREE.Mesh[] = [];
  for (let k = 0; k < 3; k++) {
    const x = 2.6 + k * 2.4;
    const z = -6;
    box(0.22, 0.72, 0.22, dark, scene, x, 0.36, z + 0.4);
    box(0.5, 0.08, 1.5, dark, scene, x, 0.04, z);
    box(0.46, 0.1, 0.32, "#e85d5d", scene, x, 0.77, z + 0.4);
    box(0.1, 0.85, 0.1, dark, scene, x, 0.6, z - 0.42);
    box(0.65, 0.06, 0.06, steel, scene, x, 1.05, z - 0.48);
    const w = mesh(new THREE.TorusGeometry(0.32, 0.06, 8, 20), toon(B.dark), scene, x, 0.42, z - 0.36);
    w.rotation.y = Math.PI / 2;
    wheels.push(dynamic(w));
    col.rect(x, z, 0.8, 1.6);
    seats.push({ x, y: 0.82, z: z + 0.45, ry: Math.PI, act: "bike" });
  }
  // weight benches: you lie on them, head under the rack; the rack's bar is the one you lift,
  // so it disappears from the rack while someone is pressing
  const rackBars: { bar: THREE.Object3D; x: number; z: number }[] = [];
  for (let k = 0; k < 3; k++) {
    const x = 9 + (k % 2) * 2.2;
    const z = -1.8 + k * 2.4;
    box(0.5, 0.12, 1.6, "#e85d5d", scene, x, 0.52, z);
    for (const s of [-1, 1]) box(0.12, 0.46, 0.12, dark, scene, x, 0.23, z + s * 0.6);
    for (const s of [-1, 1]) box(0.08, 1.75, 0.08, steel, scene, x + s * 0.62, 0.875, z - 0.72);
    for (const s of [-1, 1]) box(0.08, 0.06, 0.2, steel, scene, x + s * 0.62, 1.62, z - 0.64);
    const rack = dynamic(new THREE.Group());
    scene.add(rack);
    const bar = cyl(0.02, 0.02, 1.8, "#c9ccd2", rack, x, 1.68, z - 0.62, 8);
    bar.rotation.z = Math.PI / 2;
    for (const s of [-1, 1]) {
      const plate = cyl(0.2, 0.2, 0.1, B.dark, rack, x + s * 0.8, 1.68, z - 0.62, 16);
      plate.rotation.z = Math.PI / 2;
    }
    rackBars.push({ bar: rack, x, z: z + 0.25 });
    col.rect(x, z, 1, 1.9);
    // feet at the foot end, head toward the rack
    seats.push({ x, y: 0.58, z: z + 0.25, ry: 0, act: "press" });
  }
  // yoga mats on a big rug, with rolled towels
  {
    const rug = mesh(new THREE.PlaneGeometry(7.6, 6.2), toon("#f3e1ad"), scene, -7.2, 0.008, 1.8);
    rug.rotation.x = -Math.PI / 2;
    rug.receiveShadow = true;
  }
  ["#9ad79a", "#8fc3ff", "#ffb7cc", "#ffd24a", "#c7a8ff", "#8fe3d6"].forEach((c, k) => {
    const x = -9.5 + (k % 3) * 2.3;
    const z = 0.4 + Math.floor(k / 3) * 2.8;
    box(1.05, 0.03, 2, c, scene, x, 0.015, z, { shadow: false });
    const towel = cyl(0.1, 0.1, 0.9, "#fffaf0", scene, x, 0.11, z - 0.85, 10);
    towel.rotation.z = Math.PI / 2;
    seats.push({ x, y: 0.06, z, ry: Math.PI, act: "yoga" });
  });
  // dumbbell rack
  box(0.55, 0.7, 4.4, dark, scene, -12.3, 0.35, 0.6);
  box(0.65, 0.06, 4.5, steel, scene, -12.3, 0.72, 0.6);
  for (let k = 0; k < 6; k++) {
    const z = -1 + k * 0.68;
    for (const dz of [-0.13, 0.13]) ball(0.08 + k * 0.012, k % 2 ? "#e85d5d" : B.teal, scene, -12.3, 0.84, z + dz);
  }
  col.rect(-12.3, 0.6, 0.8, 4.6);
  // surfboards on a wall rack (right), a water cooler (left), kettlebells, a beach ball
  box(0.3, 0.12, 3.4, B.woodDeep, scene, 12.7, 2.5, 5.3);
  ["#cf4f36", "#ffd45a", B.teal, "#ffffff"].forEach((c, i) => {
    const b = mesh(new THREE.CapsuleGeometry(0.3, 2.4, 4, 10), toon(c), scene, 12.45, 1.55, 4.1 + i * 0.75);
    b.scale.x = 0.22;
    b.rotation.z = 0.12;
    b.castShadow = true;
  });
  col.rect(12.4, 5.25, 0.8, 3.4);
  {
    const x = -11.9;
    const z = 6.7;
    box(0.6, 1.0, 0.6, "#fffaf0", scene, x, 0.5, z);
    cyl(0.26, 0.26, 0.6, "#8fc3ff", scene, x, 1.32, z, 14);
    cyl(0.1, 0.12, 0.12, "#8fc3ff", scene, x, 1.0, z, 10);
    box(0.12, 0.08, 0.1, "#e85d5d", scene, x + 0.2, 0.75, z + 0.3);
    col.circle(x, z, 0.5);
  }
  for (let i = 0; i < 4; i++) {
    const kx = 5.4 + i * 0.55;
    ball(0.17 + i * 0.025, i % 2 ? "#e85d5d" : dark, scene, kx, 0.18 + i * 0.025, -3.2);
    const h = mesh(new THREE.TorusGeometry(0.1 + i * 0.012, 0.03, 6, 12, Math.PI), toon(dark), scene, kx, 0.34 + i * 0.05, -3.2);
    h.castShadow = false;
  }
  col.rect(6.2, -3.2, 2.4, 0.6);
  {
    const bx = 1.6;
    const bz = 5.4;
    const top = mesh(new THREE.SphereGeometry(0.45, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), toon("#fffaf0"), scene, bx, 0.45, bz);
    top.castShadow = true;
    const bot = mesh(new THREE.SphereGeometry(0.45, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), toon(B.red), scene, bx, 0.45, bz);
    bot.castShadow = true;
    const band = mesh(new THREE.TorusGeometry(0.45, 0.04, 6, 24), toon(B.yellow), scene, bx, 0.45, bz);
    band.rotation.x = Math.PI / 2;
    col.circle(bx, bz, 0.5);
  }
  // board with Korean time and workout reminders
  const board = document.createElement("canvas");
  board.width = 512;
  board.height = 300;
  const bctx = board.getContext("2d")!;
  const btex = new THREE.CanvasTexture(board);
  btex.colorSpace = THREE.SRGBColorSpace;
  const bm = mesh(new THREE.PlaneGeometry(3.6, 2.1), new THREE.MeshBasicMaterial({ map: btex }), scene, -12.86, 3.3, -4.6);
  bm.rotation.y = Math.PI / 2;
  const msgs = ["오늘도 한 세트!", "물 마시기 잊지 말기", "스트레칭 10분", "공부 50분, 운동 10분"];
  let last = -1;
  const draw = (t: number) => {
    const g = bctx;
    g.fillStyle = "#22303a";
    g.fillRect(0, 0, 512, 300);
    g.textAlign = "center";
    const k = new Date(Date.now() + 9 * 3600e3);
    g.fillStyle = "#8fe3d6";
    g.font = `700 30px ${FONT}`;
    g.fillText(`${BRAND} ${placeName("gymnasion")}`, 256, 56);
    g.fillStyle = "#ffd59a";
    g.font = `700 76px ${FONT}`;
    g.fillText(`${String(k.getUTCHours()).padStart(2, "0")}:${String(k.getUTCMinutes()).padStart(2, "0")}`, 256, 150);
    g.fillStyle = "#ffffff";
    g.font = `600 38px ${FONT}`;
    g.fillText(msgs[Math.floor(t / 10) % msgs.length], 256, 236);
    btex.needsUpdate = true;
  };
  draw(0);
  updates.push((t) => {
    belt.offset.y = (t * 0.9) % 1;
    wheels.forEach((w) => (w.rotation.x = t * 4));
    if (Math.floor(t) !== last) draw((last = Math.floor(t)));
  });
  sign(placeName("gymnasion"), scene, 7.2, 5.4, -8.5, { w: 3.4, bg: "#cf4f36", fg: "#ffffff", size: 66 });
  plant(scene, col, 11.6, -7.4, 1.1);
  plant(scene, col, -11.7, 4.9, 1.0);
  const gym = finish("gymnasion", sh, seats, ["/bgm/lofi_study2.mp3"], updates);
  gym.beforeRender = (_r, people) => {
    for (const b of rackBars) b.bar.visible = !people.some((p) => Math.abs(p.position.x - b.x) < 0.3 && Math.abs(p.position.z - b.z) < 0.3 && p.position.y > 0.4);
  };
  return gym;
}

// ---------------------------------------------------------------- 조개 극장 (theatron)

export function buildTheatron(): Place {
  const sh = interior({
    floor: (g, w, h) => {
      g.fillStyle = "#d9c39a";
      g.fillRect(0, 0, w, h);
      g.fillStyle = "rgba(255,255,255,.22)";
      for (let i = 0; i < 500; i++) g.fillRect(Math.random() * w, Math.random() * h, 3, 3);
      g.fillStyle = "rgba(120,90,50,.12)";
      for (let i = 0; i < 300; i++) g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    },
    wall: "#26305a",
    band: "#33427a",
    trim: "#e8b830",
    height: 8,
    bg: "#141a33",
    windows: false,
  });
  const { scene, colliders: col } = sh;
  const seats: Seat[] = [];
  const updates: Update[] = [];
  // a dim hall, the stage lit
  scene.children.filter((o): o is THREE.HemisphereLight => o instanceof THREE.HemisphereLight).forEach((l) => (l.intensity = 0.7));
  sh.sun.intensity = 0.6;

  // ---- the stage: wooden boards with a scalloped skirt
  const stageZ = -6.6;
  // the stage can be walked onto (heightAt lifts you); anyone on it shows up on the screen
  const STAGE_H = 0.6;
  box(17, STAGE_H, 3.2, B.plank, scene, 0, STAGE_H / 2, stageZ);
  box(17.2, 0.08, 0.2, "#e8b830", scene, 0, STAGE_H, stageZ + 1.6);
  for (let i = 0; i < 17; i++) {
    const sc = mesh(new THREE.CircleGeometry(0.42, 12, Math.PI, Math.PI), toon(i % 2 ? "#f7b8b0" : "#ec8a7a"), scene, -8.0 + i, STAGE_H - 0.02, stageZ + 1.62);
    sc.castShadow = false;
  }
  // two low steps at the front middle
  box(3, 0.2, 0.45, "#b98a56", scene, 0, 0.1, stageZ + 1.82);
  box(3, 0.4, 0.3, "#b98a56", scene, 0, 0.2, stageZ + 1.72);
  const onStage = (x: number, z: number) => Math.abs(x) < 8.4 && z > stageZ - 1.6 && z < stageZ + 1.65;

  // ---- the scallop shell behind the screen: a fan of ribs radiating from below the stage, a pearly rim
  {
    const cy = 0.2;
    const R = 7.4;
    const ribs = 11;
    const fan = new THREE.Group();
    fan.position.set(0, cy, -8.52);
    fan.scale.set(1.12, 1, 1);
    scene.add(fan);
    for (let i = 0; i < ribs; i++) {
      const a0 = (i / ribs) * Math.PI;
      const m = mesh(new THREE.CircleGeometry(R, 6, a0, Math.PI / ribs), toon(i % 2 ? "#f7b8b0" : "#ec8a7a"), fan, 0, 0, 0);
      m.castShadow = false;
    }
    // raised ridges between the ribs
    for (let i = 1; i < ribs; i++) {
      const a = (i / ribs) * Math.PI;
      const r = box(R, 0.14, 0.03, "#d9705f", fan, (Math.cos(a) * R) / 2, (Math.sin(a) * R) / 2, 0.02, { shadow: false });
      r.rotation.z = a;
    }
    // scalloped rim
    const pearl = new THREE.SphereGeometry(0.32, 10, 7);
    for (let i = 0; i <= ribs * 2; i++) {
      const a = (i / (ribs * 2)) * Math.PI;
      mesh(pearl, toon(i % 2 ? "#fff1e6" : "#f7b8b0"), fan, Math.cos(a) * R, Math.sin(a) * R, 0.05);
    }
  }
  // coral pillars at the sides of the stage with pearls on top, deep teal curtains
  for (const x of [-8, 8]) {
    col.circle(x, -7.6, 0.42);
    for (let i = 0; i < 5; i++) cyl(0.36 - i * 0.03, 0.4 - i * 0.03, 1.2, i % 2 ? "#ec8a7a" : "#f7b8b0", scene, x, 0.6 + i * 1.2, -7.6, 14);
    ball(0.45, "#fff1e6", scene, x, 6.45, -7.6);
    for (let k = 0; k < 4; k++) {
      const c = cyl(0.3, 0.42, 6.8, "#1f6f78", scene, x + Math.sign(x) * (0.8 + k * 0.45), 3.4, -8.0 + k * 0.05, 10);
      c.scale.z = 0.55;
    }
  }
  box(19.6, 0.7, 0.6, "#1f6f78", scene, 0, 7.4, -8.2);
  for (let i = 0; i < 13; i++) {
    const sw = mesh(new THREE.CircleGeometry(0.75, 12, Math.PI, Math.PI), toon("#1f6f78"), scene, -9 + i * 1.5, 7.07, -7.89);
    sw.castShadow = false;
  }
  // the screen (slightly in front of the shell)
  const scr = document.createElement("canvas");
  scr.width = 1024;
  scr.height = 460;
  const sctx = scr.getContext("2d")!;
  const stex = new THREE.CanvasTexture(scr);
  stex.colorSpace = THREE.SRGBColorSpace;
  const screenMat = new THREE.MeshBasicMaterial({ map: stex });
  const screen = dynamic(mesh(new THREE.PlaneGeometry(11.5, 5.15), screenMat, scene, 0, 3.75, -8.45));
  // live stage camera → render target shown on the screen while someone is on stage
  // While someone is on stage the screen splits in two: left = a full-body shot of whoever is
  // up there, right = what they say, line after line.
  const HALF_W = 5.65;
  const live = new THREE.WebGLRenderTarget(768, 700, { samples: 4 });
  const cam = new THREE.PerspectiveCamera(30, HALF_W / 5.15, 0.3, 40);
  const shotPane = dynamic(mesh(new THREE.PlaneGeometry(HALF_W, 5.15), new THREE.MeshBasicMaterial({ map: live.texture }), scene, -(11.5 - HALF_W) / 2, 3.75, -8.44));
  const talk = document.createElement("canvas");
  talk.width = 1024;
  talk.height = Math.round((1024 * 5.15) / HALF_W);
  const talkTex = new THREE.CanvasTexture(talk);
  talkTex.colorSpace = THREE.SRGBColorSpace;
  const talkPane = dynamic(mesh(new THREE.PlaneGeometry(HALF_W, 5.15), new THREE.MeshBasicMaterial({ map: talkTex }), scene, (11.5 - HALF_W) / 2, 3.75, -8.44));
  shotPane.visible = talkPane.visible = false;
  const lines: { name: string; text: string }[] = [];
  const drawTalk = () => {
    const g = talk.getContext("2d")!;
    const W = talk.width;
    const H = talk.height;
    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, "#1d2a4a");
    grd.addColorStop(1, "#3b2a4a");
    g.fillStyle = grd;
    g.fillRect(0, 0, W, H);
    g.textBaseline = "alphabetic";
    g.textAlign = "left";
    g.fillStyle = "#f2cf3a";
    g.font = `700 44px ${FONT}`;
    g.fillText("무대에서 한 말", 56, 92);
    g.fillStyle = "rgba(255,255,255,.25)";
    g.fillRect(56, 116, W - 112, 3);
    if (!lines.length) {
      g.fillStyle = "#d8d0ff";
      g.font = `500 44px ${FONT}`;
      g.fillText("무대 위에서 말하면", 56, 230);
      g.fillText("여기에 차례로 나와요", 56, 292);
      talkTex.needsUpdate = true;
      return;
    }
    // newest at the bottom; wrap to the panel width; older lines scroll up and off
    const size = 52;
    const lh = 68;
    g.font = `600 ${size}px ${FONT}`;
    const rows: { text: string; name: boolean; last: boolean }[] = [];
    lines.forEach((l, n) => {
      if (n === 0 || lines[n - 1].name !== l.name) rows.push({ text: l.name, name: true, last: false });
      let cur = "";
      for (const ch of [...l.text]) {
        if (g.measureText(cur + ch).width > W - 112) {
          rows.push({ text: cur, name: false, last: n === lines.length - 1 });
          cur = "";
        }
        cur += ch;
      }
      if (cur) rows.push({ text: cur, name: false, last: n === lines.length - 1 });
    });
    const room = Math.floor((H - 190) / lh);
    const shown = rows.slice(-room);
    shown.forEach((r, n) => {
      const y = 196 + n * lh;
      if (r.name) {
        g.fillStyle = "#8fd3ff";
        g.font = `700 40px ${FONT}`;
      } else {
        g.fillStyle = r.last ? "#ffffff" : "rgba(255,246,227,.72)";
        g.font = `600 ${size}px ${FONT}`;
      }
      g.fillText(r.text, 56, y);
    });
    talkTex.needsUpdate = true;
  };
  drawTalk();
  const camAt = new THREE.Vector3(0, 0, 0);
  const liveTag = (() => {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 72;
    const g = c.getContext("2d")!;
    g.fillStyle = "rgba(20,18,30,.75)";
    g.beginPath();
    g.roundRect(4, 4, 248, 64, 32);
    g.fill();
    g.fillStyle = "#ff4d5e";
    g.beginPath();
    g.arc(40, 36, 12, 0, 7);
    g.fill();
    g.fillStyle = "#fff";
    g.font = `700 34px ${FONT}`;
    g.textBaseline = "middle";
    g.fillText("무대 LIVE", 64, 38);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const m = dynamic(mesh(new THREE.PlaneGeometry(1.6, 0.45), new THREE.MeshBasicMaterial({ map: t, transparent: true }), scene, -4.6, 5.95, -8.38));
    m.visible = false;
    return m;
  })();
  let liveLast = -1;
  box(11.9, 0.2, 0.2, INK, scene, 0, 6.38, -8.42);
  box(11.9, 0.2, 0.2, INK, scene, 0, 1.12, -8.42);
  const slides: [string, string][] = [
    ["지금 상영 중", "다 같이 공부하는 시간"],
    ["잠깐!", "물 한 잔 마시고 오기"],
    ["오늘의 한 줄", "조금씩, 그래도 매일"],
    ["자리에 앉아 F", "앉으면 집중 시간이 쌓여요"],
    ["무대에 올라가 보세요", "무대 위 모습이 이 화면에 나와요"],
  ];
  let lastDraw = -1;
  const draw = (t: number) => {
    const g = sctx;
    const W = scr.width;
    const H = scr.height;
    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, "#14365a");
    grd.addColorStop(1, "#3b2a5a");
    g.fillStyle = grd;
    g.fillRect(0, 0, W, H);
    // bubbles drifting up
    for (let k = 0; k < 36; k++) {
      const y = H - ((k * 61 + t * 24) % (H + 20));
      g.strokeStyle = `rgba(200,240,255,${0.25 + 0.2 * Math.sin(t * 2 + k)})`;
      g.lineWidth = 2;
      g.beginPath();
      g.arc((k * 137) % W, y, 3 + (k % 4), 0, Math.PI * 2);
      g.stroke();
    }
    g.strokeStyle = "#e8b830";
    g.lineWidth = 6;
    g.strokeRect(14, 14, W - 28, H - 28);
    const [title, sub] = slides[Math.floor(t / 8) % slides.length];
    const k = new Date(Date.now() + 9 * 3600e3);
    g.textAlign = "center";
    g.fillStyle = "#ffd45a";
    g.font = `700 30px ${FONT}`;
    g.fillText(`${BRAND} ${placeName("theatron")} · ${String(k.getUTCHours()).padStart(2, "0")}:${String(k.getUTCMinutes()).padStart(2, "0")}`, W / 2, 74);
    g.fillStyle = "#fff6e3";
    g.font = `700 92px ${FONT}`;
    g.fillText(title, W / 2, 240);
    g.fillStyle = "#cfe9ff";
    g.font = `500 40px ${FONT}`;
    g.fillText(sub, W / 2, 320);
    stex.needsUpdate = true;
  };
  draw(0);
  updates.push((t) => {
    if (t - lastDraw > 0.25) draw((lastDraw = t));
  });
  // stage lights
  for (const x of [-5, 5]) {
    const l = new THREE.SpotLight("#ffe2a8", 22, 18, 0.5, 0.7, 1.2);
    l.position.set(x, 7.5, 0);
    l.target.position.set(x * 0.3, 0, stageZ);
    scene.add(l, l.target);
  }
  // glowing jellyfish lanterns floating along the side walls
  {
    const glowA = new THREE.MeshBasicMaterial({ color: "#ffc6e0" });
    const glowB = new THREE.MeshBasicMaterial({ color: "#bfefff" });
    for (const [x, z, k] of [
      [-10.8, -2.8, 0],
      [-11.0, 2.6, 1],
      [10.8, -2.8, 1],
      [11.0, 2.6, 0],
    ] as const) {
      const y = 6.2 + (k ? 0.5 : 0);
      const jf = dynamic(new THREE.Group());
      jf.position.set(x, y, z);
      scene.add(jf);
      const dome = mesh(new THREE.SphereGeometry(0.42, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), k ? glowB : glowA, jf, 0, 0, 0);
      dome.scale.y = 0.8;
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        box(0.03, 0.6, 0.03, k ? "#bfefff" : "#ffc6e0", jf, Math.cos(a) * 0.25, -0.3, Math.sin(a) * 0.25, { shadow: false });
      }
      mergeChildren(jf);
      const ph = x * 0.7;
      updates.push((t) => (jf.position.y = y + Math.sin(t * 0.7 + ph) * 0.18));
    }
  }

  // ---- stepped sandstone tiers in arcs facing the stage, with cushions to sit on
  const center = new THREE.Vector3(0, 0, -6);
  const tiers = [
    { r: 6.2, y: 0.0, n: 7 },
    { r: 8.4, y: 0.45, n: 9 },
    { r: 10.6, y: 0.9, n: 11 },
  ];
  const span = 1.05; // half angle of the arc
  tiers.forEach((tier, ti) => {
    const segs = 28;
    for (let i = 0; i < segs; i++) {
      const a0 = -span + (i / segs) * span * 2;
      const a1 = -span + ((i + 1) / segs) * span * 2;
      const am = (a0 + a1) / 2;
      const len = (a1 - a0) * tier.r + 0.05;
      const x = center.x + Math.sin(am) * tier.r;
      const z = center.z + Math.cos(am) * tier.r;
      if (x < -12.3 || x > 12.3 || z > 8.3) continue;
      box(len, 0.45 + tier.y, 2.0, ti % 2 ? "#e6d2a8" : "#efdfbd", scene, x, (0.45 + tier.y) / 2, z, { ry: am, shadow: true });
    }
    for (let i = 0; i < tier.n; i++) {
      const a = -span * 0.85 + (i / (tier.n - 1)) * span * 1.7;
      // keep the middle aisle free
      if (Math.abs(a) < 0.08) continue;
      const x = center.x + Math.sin(a) * tier.r;
      const z = center.z + Math.cos(a) * tier.r;
      if (x < -12 || x > 12 || z > 8) continue;
      const ry = Math.atan2(center.x - x, center.z - z);
      const cu = box(0.6, 0.1, 0.6, i % 2 ? B.teal : "#ec8a7a", scene, x, 0.5 + tier.y, z, { ry: a });
      cu.castShadow = false;
      seats.push({ x, y: 0.55 + tier.y, z, ry });
    }
  });
  // The tiers are steps: walking onto one lifts you to its top.
  const heightAt = (x: number, z: number) => {
    const dx = x - center.x;
    const dz = z - center.z;
    const r = Math.hypot(dx, dz);
    if (Math.abs(Math.atan2(dx, dz)) > span) return 0;
    let h = 0;
    for (const t of tiers) if (r > t.r - 1.0 && r < t.r + 1.0) h = 0.45 + t.y;
    return h;
  };
  // tiki torches at the entrance
  for (const s of [-1, 1]) {
    cyl(0.08, 0.12, 1.8, B.woodDeep, scene, s * 3, 0.9, 7.6, 8);
    cyl(0.2, 0.14, 0.3, B.rattan, scene, s * 3, 1.9, 7.6, 8);
    const fire = dynamic(mesh(new THREE.ConeGeometry(0.2, 0.5, 8), new THREE.MeshBasicMaterial({ color: "#ffb347" }), scene, s * 3, 2.3, 7.6));
    const l = new THREE.PointLight("#ffb347", 8, 7, 1.6);
    l.position.set(s * 3, 2.5, 7.6);
    scene.add(l);
    updates.push((t) => {
      fire.scale.y = 1 + Math.sin(t * 12 + s) * 0.12;
      l.intensity = 7 + Math.sin(t * 9 + s * 2) * 1.2;
    });
    col.circle(s * 3, 7.6, 0.3);
  }
  const place = finish("theatron", sh, seats, ["/bgm/hall1.mp3", "/bgm/hall2.mp3"], updates);
  place.heightAt = (x, z) => (onStage(x, z) ? STAGE_H : heightAt(x, z));
  place.onStage = onStage;
  place.say = (who, name, text) => {
    if (!onStage(who.position.x, who.position.z)) return;
    lines.push({ name, text });
    if (lines.length > 30) lines.shift();
    drawTalk();
  };
  let wasShowing = false;
  place.beforeRender = (renderer, people, t) => {
    const up = people.filter((p) => onStage(p.position.x, p.position.z));
    const showing = up.length > 0;
    if (showing !== wasShowing) {
      wasShowing = showing;
      screen.visible = !showing; // the slides, when the stage is empty
      shotPane.visible = talkPane.visible = liveTag.visible = showing;
      if (!showing && lines.length) {
        lines.length = 0; // a new speaker starts with a clean panel
        drawTalk();
      }
    }
    if (!showing) return;
    if (t - liveLast < 1 / 20) return; // 20 fps is plenty for the screen
    liveLast = t;
    // full-body shot: centred on the people on stage, pulled back just enough to fit them head to toe
    let minX = Infinity;
    let maxX = -Infinity;
    let y = 0;
    for (const p of up) {
      minX = Math.min(minX, p.position.x);
      maxX = Math.max(maxX, p.position.x);
      y = Math.max(y, p.position.y);
    }
    const cx = (minX + maxX) / 2;
    const tan = Math.tan((cam.fov / 2) * (Math.PI / 180));
    const dist = Math.max(1.15 / tan, ((maxX - minX) / 2 + 0.95) / (tan * cam.aspect));
    camAt.lerp(new THREE.Vector3(cx, y + 0.72, stageZ), camAt.lengthSq() ? 0.25 : 1);
    cam.position.set(camAt.x, camAt.y + 0.35, stageZ + dist);
    cam.lookAt(camAt);
    // draw the stage into the left pane (without the screens themselves, reusing this frame's shadows)
    shotPane.visible = talkPane.visible = liveTag.visible = false;
    const auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(live);
    renderer.render(scene, cam);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = auto;
    shotPane.visible = talkPane.visible = liveTag.visible = true;
  };
  return place;
}
