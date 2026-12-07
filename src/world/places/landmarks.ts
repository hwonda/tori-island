// The four buildings on the island square, each shaped so it reads at a glance:
//   등대 도서관 (stoa)       a striped lighthouse beside a navy-roofed reading house, books in the windows
//   해변 카페 (harbor)        a yellow shack with a striped awning, serving hatch, giant cup and a terrace
//   해변 체육관 (gymnasion)   an open-air gym: pull-up frame, barbell, kettlebells, surfboards, a giant dumbbell
//   조개 극장 (theatron)      a stage house in front of a huge pink scallop shell, marquee with chasing bulbs
// Every building's door faces the tree in the middle. Name signs sit above the roofline, face the
// middle, and are unlit (always bright, also at night). All painted panels share one canvas
// (`Paint`), so they merge into a single draw call.
import * as THREE from "three";
import type { AgoraRoom } from "../../../shared/protocol";
import { placeName } from "../../theme";
import { Colliders, FONT_UI, INK, ball, box, cyl, mesh, toon, toonNew } from "../kit";
import { dynamic, mergeChildren } from "../merge";
import type { Door, Seat } from "../place";

type Update = (t: number, dt: number) => void;

/** Each place's colour on the square (sign, signpost arrow). */
const TINT: Record<Exclude<AgoraRoom, "agora">, string> = {
  stoa: "#2f5d8a",
  harbor: "#16818d",
  gymnasion: "#cf4f36",
  theatron: "#a63d72",
};

// ---------------------------------------------------------------- one canvas for every painted panel

type Rect = [number, number, number, number];

class Paint {
  private c = document.createElement("canvas");
  readonly g: CanvasRenderingContext2D;
  readonly mat: THREE.MeshBasicMaterial;
  constructor(w: number, h: number) {
    this.c.width = w;
    this.c.height = h;
    this.g = this.c.getContext("2d")!;
    const tex = new THREE.CanvasTexture(this.c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    this.mat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5 });
  }
  /** Draw into a region (local pixel coordinates). */
  draw(r: Rect, fn: (g: CanvasRenderingContext2D, w: number, h: number) => void): Rect {
    const g = this.g;
    g.save();
    g.translate(r[0], r[1]);
    g.beginPath();
    g.rect(0, 0, r[2], r[3]);
    g.clip();
    fn(g, r[2], r[3]);
    g.restore();
    return r;
  }
  /** A w × h plane (facing +z) showing a region. */
  plane(r: Rect, w: number, h: number, parent: THREE.Object3D, x: number, y: number, z: number): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(w, h);
    const uv = geo.attributes.uv;
    const W = this.c.width;
    const H = this.c.height;
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i);
      const v = uv.getY(i);
      uv.setXY(i, (r[0] + u * r[2]) / W, 1 - (r[1] + (1 - v) * r[3]) / H);
    }
    return mesh(geo, this.mat, parent, x, y, z);
  }
}

// ---- little icons, drawn in a circle of radius r around (cx, cy)

type Icon = (g: CanvasRenderingContext2D, cx: number, cy: number, r: number) => void;

const iconBook: Icon = (g, cx, cy, r) => {
  g.lineWidth = r * 0.09;
  g.strokeStyle = INK;
  g.lineJoin = "round";
  for (const s of [-1, 1]) {
    g.fillStyle = "#ffffff";
    g.beginPath();
    g.moveTo(cx, cy - r * 0.38);
    g.quadraticCurveTo(cx + s * r * 0.35, cy - r * 0.52, cx + s * r * 0.68, cy - r * 0.4);
    g.lineTo(cx + s * r * 0.68, cy + r * 0.42);
    g.quadraticCurveTo(cx + s * r * 0.35, cy + r * 0.3, cx, cy + r * 0.46);
    g.closePath();
    g.fill();
    g.stroke();
    g.lineWidth = r * 0.05;
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      const y = cy - r * 0.18 + k * r * 0.18;
      g.moveTo(cx + s * r * 0.14, y);
      g.lineTo(cx + s * r * 0.52, y - r * 0.04);
      g.stroke();
    }
    g.lineWidth = r * 0.09;
  }
};

const iconCup: Icon = (g, cx, cy, r) => {
  g.lineWidth = r * 0.09;
  g.strokeStyle = INK;
  g.fillStyle = "#ffffff";
  g.beginPath();
  g.moveTo(cx - r * 0.5, cy - r * 0.15);
  g.lineTo(cx + r * 0.36, cy - r * 0.15);
  g.lineTo(cx + r * 0.28, cy + r * 0.5);
  g.lineTo(cx - r * 0.42, cy + r * 0.5);
  g.closePath();
  g.fill();
  g.stroke();
  g.beginPath();
  g.arc(cx + r * 0.42, cy + r * 0.12, r * 0.18, -Math.PI / 2, Math.PI / 2);
  g.stroke();
  g.fillStyle = "#8a5a36";
  g.fillRect(cx - r * 0.44, cy - r * 0.12, r * 0.76, r * 0.12);
  g.lineCap = "round";
  for (const k of [-0.25, 0.05]) {
    g.beginPath();
    g.moveTo(cx + k * r, cy - r * 0.3);
    g.bezierCurveTo(cx + (k - 0.14) * r, cy - r * 0.45, cx + (k + 0.14) * r, cy - r * 0.55, cx + k * r, cy - r * 0.7);
    g.stroke();
  }
};

const iconDumbbell: Icon = (g, cx, cy, r) => {
  g.lineWidth = r * 0.09;
  g.strokeStyle = INK;
  g.save();
  g.translate(cx, cy);
  g.rotate(-0.5);
  g.fillStyle = "#8a96a0";
  g.fillRect(-r * 0.5, -r * 0.06, r, r * 0.12);
  g.strokeRect(-r * 0.5, -r * 0.06, r, r * 0.12);
  g.fillStyle = "#3a4249";
  for (const s of [-1, 1]) {
    for (const [o, h] of [
      [0.42, 0.62],
      [0.6, 0.44],
    ]) {
      g.beginPath();
      g.roundRect(s * o * r - r * 0.08, (-h / 2) * r, r * 0.16, h * r, r * 0.05);
      g.fill();
      g.stroke();
    }
  }
  g.restore();
};

const iconShell: Icon = (g, cx, cy, r) => {
  g.lineWidth = r * 0.08;
  g.strokeStyle = INK;
  g.fillStyle = "#ffc2c9";
  const by = cy + r * 0.45;
  g.beginPath();
  const n = 7;
  g.moveTo(cx, by);
  for (let i = 0; i <= n; i++) {
    const a = Math.PI + (i / n) * Math.PI;
    const a2 = Math.PI + ((i + 0.5) / n) * Math.PI;
    g.lineTo(cx + Math.cos(a) * r * 0.72, by + Math.sin(a) * r * 0.85);
    if (i < n) g.quadraticCurveTo(cx + Math.cos(a2) * r * 0.86, by + Math.sin(a2) * r * 1.0, cx + Math.cos(Math.PI + ((i + 1) / n) * Math.PI) * r * 0.72, by + Math.sin(Math.PI + ((i + 1) / n) * Math.PI) * r * 0.85);
  }
  g.closePath();
  g.fill();
  g.stroke();
  for (let i = 1; i < n; i++) {
    const a = Math.PI + (i / n) * Math.PI;
    g.beginPath();
    g.moveTo(cx, by);
    g.lineTo(cx + Math.cos(a) * r * 0.72, by + Math.sin(a) * r * 0.85);
    g.stroke();
  }
};

const ICON: Record<Exclude<AgoraRoom, "agora">, Icon> = { stoa: iconBook, harbor: iconCup, gymnasion: iconDumbbell, theatron: iconShell };

/** Fit `text` into maxW at up to `size` px (bold UI font). */
function fitFont(g: CanvasRenderingContext2D, text: string, size: number, maxW: number): void {
  let s = size;
  for (; s > 20; s -= 4) {
    g.font = `800 ${s}px ${FONT_UI}`;
    if (g.measureText(text).width <= maxW) break;
  }
}

/** Name plaque: ink frame, place colour, cream inner line, icon disc, white name with an ink edge. */
function plaque(g: CanvasRenderingContext2D, w: number, h: number, room: Exclude<AgoraRoom, "agora">): void {
  const bg = TINT[room];
  g.fillStyle = INK;
  g.beginPath();
  g.roundRect(4, 4, w - 8, h - 8, h * 0.22);
  g.fill();
  g.fillStyle = bg;
  g.beginPath();
  g.roundRect(16, 16, w - 32, h - 32, h * 0.17);
  g.fill();
  g.strokeStyle = "#fff4dc";
  g.lineWidth = 5;
  g.beginPath();
  g.roundRect(30, 30, w - 60, h - 60, h * 0.12);
  g.stroke();
  const r = h * 0.3;
  const cx = 30 + r + 22;
  g.fillStyle = "#fff8e8";
  g.beginPath();
  g.arc(cx, h / 2, r, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 6;
  g.strokeStyle = INK;
  g.stroke();
  ICON[room](g, cx, h / 2, r * 0.95);
  const text = placeName(room);
  const left = cx + r + 18;
  const maxW = w - left - 46;
  fitFont(g, text, h * 0.5, maxW);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  g.lineWidth = 12;
  g.strokeStyle = INK;
  g.strokeText(text, left + maxW / 2, h / 2 + 4);
  g.fillStyle = "#ffffff";
  g.fillText(text, left + maxW / 2, h / 2 + 4);
}

/** Arrow board for the signpost: pointing left (-1), right (1) or up (0). */
function arrowBoard(g: CanvasRenderingContext2D, w: number, h: number, room: Exclude<AgoraRoom, "agora">, dir: -1 | 0 | 1): void {
  const tip = h * 0.45;
  const path = (inset: number) => {
    g.beginPath();
    if (dir === 0) {
      g.roundRect(inset, inset, w - inset * 2, h - inset * 2, h * 0.2);
      return;
    }
    const x0 = dir < 0 ? tip + inset : inset;
    const x1 = dir < 0 ? w - inset : w - tip - inset;
    g.moveTo(x0, inset);
    g.lineTo(x1, inset);
    if (dir > 0) g.lineTo(w - inset * 1.4, h / 2);
    g.lineTo(x1, h - inset);
    g.lineTo(x0, h - inset);
    if (dir < 0) g.lineTo(inset * 1.4, h / 2);
    g.closePath();
  };
  g.fillStyle = INK;
  path(3);
  g.fill();
  g.fillStyle = TINT[room];
  path(13);
  g.fill();
  const text = (dir === 0 ? "↑ " : "") + placeName(room);
  const pad = dir === 0 ? 30 : tip + 14;
  const cx = dir < 0 ? pad + (w - pad - 24) / 2 : dir > 0 ? 24 + (w - pad - 24) / 2 : w / 2;
  fitFont(g, text, h * 0.56, w - pad - 40);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  g.lineWidth = 10;
  g.strokeStyle = INK;
  g.strokeText(text, cx, h / 2 + 3);
  g.fillStyle = "#ffffff";
  g.fillText(text, cx, h / 2 + 3);
}

// ---------------------------------------------------------------- building lots

/** A building's own frame: origin at the middle of its front, local +z facing the tree. */
interface Lot {
  g: THREE.Group;
  ry: number;
  at(lx: number, lz: number): { x: number; z: number };
  rect(lx: number, lz: number, w: number, d: number): void;
  circle(lx: number, lz: number, r: number): void;
}

function lot(scene: THREE.Object3D, col: Colliders, deg: number, R: number): Lot {
  const a = (deg * Math.PI) / 180;
  const ry = -a;
  const g = new THREE.Group();
  g.position.set(Math.sin(a) * R, 0, -Math.cos(a) * R);
  g.rotation.y = ry;
  g.userData.lot = true;
  scene.add(g);
  const c = Math.cos(ry);
  const s = Math.sin(ry);
  const at = (lx: number, lz: number) => ({ x: g.position.x + lx * c + lz * s, z: g.position.z - lx * s + lz * c });
  return {
    g,
    ry,
    at,
    rect: (lx, lz, w, d) => {
      const p = at(lx, lz);
      col.orect(p.x, p.z, w, d, ry);
    },
    circle: (lx, lz, r) => {
      const p = at(lx, lz);
      col.circle(p.x, p.z, r);
    },
  };
}

/** Gable roof (ridge along x) over a w × d footprint whose eaves sit at height y. */
function gable(parent: THREE.Object3D, color: string, wall: string, w: number, d: number, y: number, rise: number, z: number, over = 0.5): void {
  const half = d / 2 + over;
  const len = Math.hypot(half, rise);
  const ang = Math.atan2(rise, half);
  for (const s of [-1, 1]) {
    const p = box(w + over * 2, 0.2, len + 0.1, color, parent, 0, y + rise / 2 + 0.08, z + (s * half) / 2);
    p.rotation.x = s * ang;
  }
  // the triangles under the roof at both ends
  const tri = new THREE.Shape();
  tri.moveTo(-d / 2, 0);
  tri.lineTo(d / 2, 0);
  tri.lineTo(0, rise * (d / 2 / half));
  tri.closePath();
  const geo = new THREE.ExtrudeGeometry(tri, { depth: w, bevelEnabled: false });
  geo.translate(0, 0, -w / 2);
  const m = mesh(geo, toon(wall), parent, 0, y, z);
  m.rotation.y = Math.PI / 2;
  m.castShadow = true;
}

/**
 * A flat slab cut to the same outline as the picture in front of it (rounded plaque or arrow),
 * so no rectangular corners stick out behind the rounded art. Faces +z, `depth` thick, centred.
 */
function backing(parent: THREE.Object3D, w: number, h: number, depth: number, color: string, x: number, y: number, z: number, dir: -1 | 0 | 1 | null = null): THREE.Mesh {
  const s = new THREE.Shape();
  if (dir === -1 || dir === 1) {
    // the arrow of arrowBoard(): a point on one side
    const tip = h * 0.45;
    const x0 = dir < 0 ? -w / 2 + tip : -w / 2;
    const x1 = dir < 0 ? w / 2 : w / 2 - tip;
    s.moveTo(x0, h / 2);
    s.lineTo(x1, h / 2);
    if (dir > 0) s.lineTo(w / 2, 0);
    s.lineTo(x1, -h / 2);
    s.lineTo(x0, -h / 2);
    if (dir < 0) s.lineTo(-w / 2, 0);
    s.closePath();
  } else {
    const r = h * (dir === 0 ? 0.2 : 0.22);
    s.moveTo(-w / 2 + r, -h / 2);
    s.lineTo(w / 2 - r, -h / 2);
    s.absarc(w / 2 - r, -h / 2 + r, r, -Math.PI / 2, 0, false);
    s.lineTo(w / 2, h / 2 - r);
    s.absarc(w / 2 - r, h / 2 - r, r, 0, Math.PI / 2, false);
    s.lineTo(-w / 2 + r, h / 2);
    s.absarc(-w / 2 + r, h / 2 - r, r, Math.PI / 2, Math.PI, false);
    s.lineTo(-w / 2, -h / 2 + r);
    s.absarc(-w / 2 + r, -h / 2 + r, r, Math.PI, Math.PI * 1.5, false);
  }
  const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 6 });
  geo.translate(0, 0, -depth / 2);
  const m = mesh(geo, toon(color), parent, x, y, z);
  m.castShadow = true;
  return m;
}

/** A name sign on two posts, tilted back a little so the camera (above) sees it square on. */
function roofSign(paint: Paint, r: Rect, parent: THREE.Object3D, w: number, x: number, y: number, z: number, postFrom: number): THREE.Group {
  const h = w / 4;
  const s = new THREE.Group();
  s.position.set(x, y, z);
  s.rotation.x = -0.24;
  parent.add(s);
  paint.plane(r, w, h, s, 0, 0, 0.04);
  backing(s, w * 0.985, h * 0.94, 0.1, INK, 0, 0, -0.03);
  if (y - postFrom > 0.05) for (const sx of [-w * 0.32, w * 0.32]) cyl(0.07, 0.07, y - postFrom, INK, parent, x + sx, (y + postFrom) / 2, z - 0.12, 6);
  return s;
}

export interface Landmarks {
  doors: Door[];
  /** Café terrace and lounger seats, appended after the square's own seats. */
  seats: Seat[];
  /** one group per building, for fading when a building hides the player */
  roots: THREE.Object3D[];
}

export function buildLandmarks(scene: THREE.Scene, col: Colliders, night: boolean, updates: Update[]): Landmarks {
  const doors: Door[] = [];
  const seats: Seat[] = [];
  const paint = new Paint(2048, 1536);
  const glow = new THREE.MeshBasicMaterial({ color: night ? "#ffd98a" : "#fff1c4" });
  const glass = new THREE.MeshBasicMaterial({ color: night ? "#ffe3a0" : "#cdeaf2" });
  const addDoor = (deg: number, r: number, to: Exclude<AgoraRoom, "agora">) => {
    const a = (deg * Math.PI) / 180;
    doors.push({ x: Math.sin(a) * r, z: -Math.cos(a) * r, r: 1.2, to, label: placeName(to) });
  };

  // ---- painted panels
  const SIGN: Record<Exclude<AgoraRoom, "agora">, Rect> = {
    stoa: paint.draw([0, 0, 1024, 256], (g, w, h) => plaque(g, w, h, "stoa")),
    harbor: paint.draw([1024, 0, 1024, 256], (g, w, h) => plaque(g, w, h, "harbor")),
    gymnasion: paint.draw([0, 264, 1024, 256], (g, w, h) => plaque(g, w, h, "gymnasion")),
    theatron: paint.draw([1024, 264, 1024, 256], (g, w, h) => plaque(g, w, h, "theatron")),
  };
  const ARROW = {
    stoa: paint.draw([0, 528, 512, 120], (g, w, h) => arrowBoard(g, w, h, "stoa", 0)),
    theatron: paint.draw([520, 528, 512, 120], (g, w, h) => arrowBoard(g, w, h, "theatron", -1)),
    harbor: paint.draw([1040, 528, 512, 120], (g, w, h) => arrowBoard(g, w, h, "harbor", -1)),
    gymnasion: paint.draw([1560, 528, 480, 120], (g, w, h) => arrowBoard(g, w, h, "gymnasion", 1)),
  };
  const BOOKS = paint.draw([0, 656, 1024, 400], (g, w, h) => {
    // a lit window full of books: warm back, three shelves of spines
    g.fillStyle = night ? "#ffe6a6" : "#f6e2b8";
    g.fillRect(0, 0, w, h);
    const cols = ["#d9534f", "#3c7dc4", "#f0b13a", "#5c9e6a", "#8b5e9b", "#e07a5f", "#2f5d8a", "#f3ede0"];
    let i = 0;
    for (let row = 0; row < 3; row++) {
      const y1 = (row + 1) * (h / 3) - 10;
      g.fillStyle = "#7d5332";
      g.fillRect(0, y1, w, 14);
      let x = 6;
      while (x < w - 10) {
        const bw = 18 + ((i * 7) % 5) * 6;
        const bh = h / 3 - 34 - ((i * 3) % 4) * 9;
        const lean = i % 11 === 5 ? 0.18 : 0;
        g.save();
        g.translate(x, y1);
        g.rotate(lean);
        g.fillStyle = cols[i % cols.length];
        g.fillRect(0, -bh, bw, bh);
        g.fillStyle = "rgba(255,255,255,.55)";
        g.fillRect(3, -bh + 12, bw - 6, 4);
        g.fillRect(3, -bh * 0.35, bw - 6, 3);
        g.restore();
        x += bw + 3 + (lean ? 8 : 0);
        i++;
      }
    }
    g.strokeStyle = INK;
    g.lineWidth = 6;
    g.strokeRect(0, 0, w, h);
  });
  const MENU = paint.draw([1040, 656, 420, 520], (g, w, h) => {
    g.fillStyle = INK;
    g.beginPath();
    g.roundRect(0, 0, w, h, 20);
    g.fill();
    g.fillStyle = "#2f4a3f";
    g.beginPath();
    g.roundRect(14, 14, w - 28, h - 28, 12);
    g.fill();
    g.textAlign = "center";
    g.fillStyle = "#ffe08a";
    g.font = `800 58px ${FONT_UI}`;
    g.fillText("MENU", w / 2, 86);
    g.strokeStyle = "#fff6e3";
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(60, 110);
    g.lineTo(w - 60, 110);
    g.stroke();
    g.fillStyle = "#fff6e3";
    g.font = `700 36px ${FONT_UI}`;
    ["아이스 라떼", "코코넛 커피", "망고 스무디", "레몬 에이드", "크루아상"].forEach((t, i) => g.fillText(t, w / 2, 170 + i * 66));
  });
  const POSTER = paint.draw([1480, 656, 260, 380], (g, w, h) => {
    g.fillStyle = INK;
    g.fillRect(0, 0, w, h);
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, "#3b2a5a");
    grd.addColorStop(1, "#a63d72");
    g.fillStyle = grd;
    g.fillRect(10, 10, w - 20, h - 20);
    g.fillStyle = "#ffe08a";
    g.beginPath();
    g.arc(w / 2, h * 0.38, 62, 0, Math.PI * 2);
    g.fill();
    iconShell(g, w / 2, h * 0.38, 56);
    g.textAlign = "center";
    g.fillStyle = "#ffffff";
    g.font = `800 40px ${FONT_UI}`;
    g.fillText("오늘 밤", w / 2, h * 0.72);
    g.font = `700 30px ${FONT_UI}`;
    g.fillText("다 같이 공부", w / 2, h * 0.84);
  });
  const CHALK = paint.draw([1760, 656, 280, 380], (g, w, h) => {
    g.fillStyle = INK;
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#2a3238";
    g.fillRect(10, 10, w - 20, h - 20);
    g.textAlign = "center";
    g.fillStyle = "#ffd59a";
    g.font = `800 40px ${FONT_UI}`;
    g.fillText("오늘의 운동", w / 2, 66);
    g.fillStyle = "#ffffff";
    g.font = `700 30px ${FONT_UI}`;
    ["턱걸이 3×8", "스쿼트 3×12", "플랭크 1분", "물 마시기!"].forEach((t, i) => g.fillText(t, w / 2, 136 + i * 62));
  });

  // ================================================================ 등대 도서관 (stoa), north
  {
    const L = lot(scene, col, 0, 16.85);
    const g = L.g;
    const navy = "#2f4f7f";
    const wall = "#fffaf0";
    // stone footing and the reading house
    box(9.2, 0.36, 6.4, "#e8e2d4", g, 0, 0.18, -2.9);
    box(7.4, 3.4, 5.2, wall, g, 0, 0.36 + 1.7, -2.8);
    for (let k = 1; k < 5; k++) box(7.44, 0.05, 5.24, "#e8e2d4", g, 0, 0.36 + k * 0.68, -2.8, { shadow: false });
    box(7.6, 0.3, 5.4, navy, g, 0, 3.76 + 0.02, -2.8, { shadow: false });
    gable(g, navy, wall, 7.4, 5.2, 3.76, 1.6, -2.8);
    // door with a little porch roof, lanterns either side
    box(1.5, 2.4, 0.12, navy, g, 0, 0.36 + 1.2, 0.02);
    box(1.2, 2.1, 0.06, "#2f4f7f", g, 0, 0.36 + 1.05, 0.1, { shadow: false });
    ball(0.08, "#e8b830", g, 0.42, 1.5, 0.16);
    const porch = box(2.2, 0.14, 1.0, navy, g, 0, 2.95, 0.4);
    porch.rotation.x = 0.25;
    for (const s of [-1, 1]) {
      box(0.26, 0.4, 0.26, INK, g, s * 1.15, 2.45, 0.18, { shadow: false });
      mesh(new THREE.BoxGeometry(0.2, 0.3, 0.2), glow, g, s * 1.15, 2.45, 0.2);
    }
    // two windows full of books
    for (const s of [-1, 1]) {
      box(2.3, 1.75, 0.12, navy, g, s * 2.35, 2.05, 0.02);
      paint.plane(BOOKS, 2.0, 1.45, g, s * 2.35, 2.05, 0.1);
      box(2.5, 0.14, 0.34, wall, g, s * 2.35, 1.12, 0.14);
    }
    // a giant stack of books by the door (book motif you can lean on)
    const stack: [number, number, string][] = [
      [1.5, 0.34, "#d9534f"],
      [1.35, 0.3, "#3c7dc4"],
      [1.42, 0.28, "#f0b13a"],
    ];
    let sy = 0;
    stack.forEach(([w, h, c], i) => {
      const b = box(w, h, 1.0, c, g, -3.0, sy + h / 2, 1.05, { ry: (i - 1) * 0.18 });
      b.castShadow = true;
      box(w - 0.12, h - 0.1, 1.02, "#fffaf0", g, -3.0 + 0.08, sy + h / 2, 1.05, { ry: (i - 1) * 0.18, shadow: false });
      sy += h;
    });
    L.circle(-3.0, 1.05, 0.9);
    // lighthouse tower joined at the right
    const tx = 4.9;
    const tz = -3.4;
    const seg = 2.45;
    for (let i = 0; i < 5; i++) cyl(1.95 - i * 0.15, 1.95 - (i + 1) * 0.15, seg, i % 2 ? "#e2553f" : "#fffaf0", g, tx, seg / 2 + i * seg, tz, 22);
    const top = seg * 5;
    // little windows up the tower
    for (let i = 0; i < 4; i++) box(0.34, 0.5, 0.08, navy, g, tx - 0.3 + (i % 2) * 0.6, 1.8 + i * 2.4, tz + 1.85 - i * 0.15, { ry: (i % 2 ? -1 : 1) * 0.3, shadow: false });
    cyl(1.55, 1.55, 0.26, navy, g, tx, top + 0.13, tz, 22);
    const rail = mesh(new THREE.TorusGeometry(1.5, 0.05, 6, 28), toon(INK), g, tx, top + 0.85, tz);
    rail.rotation.x = Math.PI / 2;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      cyl(0.035, 0.035, 0.7, INK, g, tx + Math.cos(a) * 1.5, top + 0.55, tz + Math.sin(a) * 1.5, 4).castShadow = false;
    }
    mesh(new THREE.CylinderGeometry(0.85, 0.85, 1.3, 16), glow, g, tx, top + 0.95, tz);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      cyl(0.05, 0.05, 1.3, navy, g, tx + Math.cos(a) * 0.88, top + 0.95, tz + Math.sin(a) * 0.88, 4).castShadow = false;
    }
    const cap = mesh(new THREE.ConeGeometry(1.25, 1.2, 18), toon("#e2553f"), g, tx, top + 2.2, tz);
    cap.castShadow = true;
    ball(0.2, "#e8b830", g, tx, top + 2.9, tz);
    if (night) {
      const beam = dynamic(
        mesh(
          new THREE.ConeGeometry(2.2, 18, 20, 1, true),
          new THREE.MeshBasicMaterial({ color: "#fff6c8", transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }),
          g,
          tx,
          top + 0.95,
          tz,
        ),
      );
      beam.geometry.translate(0, -9, 0);
      beam.geometry.rotateZ(Math.PI / 2);
      updates.push((t) => (beam.rotation.y = t * 0.45));
    }
    L.rect(0, -2.8, 7.8, 5.6);
    L.circle(tx, tz, 2.05);
    roofSign(paint, SIGN.stoa, g, 6.0, 0, 4.6, 0.5, 4.6);
    addDoor(0, 16.2, "stoa");
  }

  // ================================================================ 해변 카페 (harbor), west
  {
    const L = lot(scene, col, -80, 16.15);
    const g = L.g;
    const wall = "#ffe7a8";
    const trim = "#fffaf0";
    box(9.6, 0.3, 5.8, "#c89a64", g, 0, 0.15, -2.6);
    box(7.6, 3.0, 4.6, wall, g, 0, 0.3 + 1.5, -2.7);
    for (const s of [-1, 1]) box(0.22, 3.0, 0.22, trim, g, s * 3.75, 1.8, -0.42);
    box(8.4, 0.28, 5.4, "#e07a5f", g, 0, 3.44, -2.7);
    // striped awning across the front, with a scalloped edge
    const stripes = ["#e85d5d", "#ffffff"];
    for (let i = 0; i < 8; i++) {
      const s = box(1.0, 0.08, 1.7, stripes[i % 2], g, -3.5 + i, 2.92, 0.62);
      s.rotation.x = 0.38;
      s.castShadow = i % 2 === 0;
    }
    for (let i = 0; i < 16; i++) {
      const sc = mesh(new THREE.CircleGeometry(0.25, 10, 0, Math.PI), toon(stripes[Math.floor(i / 2) % 2]), g, -3.75 + i * 0.5, 2.6, 1.42);
      sc.rotation.z = Math.PI;
    }
    // door (right of centre stays the door: at the middle) and the serving hatch on the left
    box(1.4, 2.3, 0.12, "#1f8f9c", g, 0, 0.3 + 1.15, -0.38);
    box(0.9, 0.9, 0.05, glass, g, 0, 1.9, -0.3);
    ball(0.08, "#e8b830", g, 0.45, 1.4, -0.28);
    box(2.4, 1.25, 0.1, "#7d5332", g, -2.45, 1.95, -0.38);
    box(1.0, 0.8, 0.3, "#9aa7ae", g, -2.9, 1.82, -0.42); // espresso machine seen through the hatch
    mesh(new THREE.BoxGeometry(0.5, 0.25, 0.05), glow, g, -1.8, 2.3, -0.31);
    box(2.7, 0.12, 0.62, "#7d5332", g, -2.45, 1.28, -0.12);
    for (let i = 0; i < 3; i++) {
      cyl(0.09, 0.07, 0.18, "#fffaf0", g, -3.2 + i * 0.5, 1.43, -0.06, 10);
      cyl(0.075, 0.075, 0.02, "#6b4a2a", g, -3.2 + i * 0.5, 1.52, -0.06, 10).castShadow = false;
    }
    // menu board on the wall to the right of the door
    box(1.32, 1.6, 0.08, "#7d5332", g, 2.35, 1.95, -0.36);
    paint.plane(MENU, 1.06, 1.31, g, 2.35, 1.95, -0.31);
    // giant cup on the roof
    {
      const c = new THREE.Group();
      c.position.set(-2.6, 3.58, -3.2);
      g.add(c);
      cyl(1.35, 1.35, 0.14, "#fffaf0", c, 0, 0.07, 0, 22);
      const body = cyl(1.0, 0.75, 1.5, "#fffaf0", c, 0, 0.9, 0, 22);
      body.castShadow = true;
      cyl(0.94, 0.94, 0.04, "#6b4a2a", c, 0, 1.63, 0, 22).castShadow = false;
      cyl(1.02, 0.98, 0.3, "#1f8f9c", c, 0, 1.1, 0, 22).castShadow = false;
      const handle = mesh(new THREE.TorusGeometry(0.38, 0.11, 8, 16, Math.PI * 1.2), toon("#fffaf0"), c, 0.98, 0.95, 0);
      handle.rotation.z = -Math.PI * 0.6;
      const steam = dynamic(new THREE.Group());
      steam.position.set(-2.6, 3.58 + 1.75, -3.2);
      g.add(steam);
      const puff = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.85 });
      for (let i = 0; i < 3; i++) mesh(new THREE.SphereGeometry(0.22 + i * 0.05, 10, 8), puff, steam, Math.sin(i * 2.1) * 0.25, 0.3 + i * 0.42, 0);
      mergeChildren(steam);
      updates.push((t) => {
        steam.position.y = 3.58 + 1.75 + ((t * 0.25) % 1) * 0.25;
        puff.opacity = 0.85 * (1 - ((t * 0.25) % 1) * 0.6);
      });
    }
    // terrace: two tables with parasols, two chairs each (they count as seats with a desk)
    const chairMat = "#fffaf0";
    for (const tx of [-3.5, 3.5]) {
      const tz = 2.7;
      cyl(0.62, 0.62, 0.07, "#fffaf0", g, tx, 0.66, tz, 18);
      cyl(0.05, 0.05, 0.66, INK, g, tx, 0.33, tz, 6);
      cyl(0.3, 0.34, 0.05, INK, g, tx, 0.03, tz, 12);
      cyl(0.035, 0.035, 2.4, "#fffaf0", g, tx, 1.5, tz, 6);
      const umb = mesh(new THREE.ConeGeometry(1.55, 0.55, 12), toon(tx < 0 ? "#e2553f" : "#1f8f9c"), g, tx, 2.65, tz);
      umb.castShadow = true;
      cyl(0.08, 0.06, 0.12, "#1f8f9c", g, tx + 0.2, 0.75, tz - 0.15, 8).castShadow = false;
      L.circle(tx, tz, 0.7);
      for (const s of [-1, 1]) {
        const cx = tx + s * 1.05;
        const c = new THREE.Group();
        c.position.set(cx, 0, tz);
        c.rotation.y = s < 0 ? Math.PI / 2 : -Math.PI / 2;
        g.add(c);
        box(0.56, 0.08, 0.52, chairMat, c, 0, 0.47, 0);
        box(0.56, 0.5, 0.06, chairMat, c, 0, 0.76, -0.25);
        for (const [lx, lz] of [
          [-0.22, -0.2],
          [0.22, -0.2],
          [-0.22, 0.2],
          [0.22, 0.2],
        ])
          box(0.05, 0.45, 0.05, INK, c, lx, 0.22, lz, { shadow: false });
        const wp = L.at(cx, tz);
        const dp = L.at(tx + s * 0.36, tz);
        const ry = L.ry + (s < 0 ? Math.PI / 2 : -Math.PI / 2);
        seats.push({ x: wp.x, y: 0.52, z: wp.z, ry, desk: { x: dp.x, y: 0.7, z: dp.z } });
      }
    }
    // an A-frame chalkboard by the path
    {
      const a = new THREE.Group();
      a.position.set(1.85, 0, 1.25);
      a.rotation.y = -0.25;
      g.add(a);
      for (const s of [-1, 1]) {
        const p = box(0.7, 1.0, 0.05, INK, a, 0, 0.5, s * 0.14);
        p.rotation.x = s * 0.16;
      }
      L.circle(1.85, 1.25, 0.4);
    }
    L.rect(0, -2.7, 7.9, 4.9);
    L.rect(0, -2.6, 9.6, 5.8);
    roofSign(paint, SIGN.harbor, g, 5.6, 1.0, 4.25, 0.1, 3.58);
    addDoor(-80, 15.5, "harbor");
  }

  // ================================================================ 해변 체육관 (gymnasion), east
  {
    const L = lot(scene, col, 80, 15.85);
    const g = L.g;
    const steel = "#9aa7ae";
    const dark = "#39424a";
    // rubber-mat deck across the whole lot, the clubhouse in the middle
    box(12.4, 0.16, 4.8, "#5f8f7a", g, 0, 0.08, -2.3);
    for (let i = 0; i < 6; i++) box(0.04, 0.02, 4.7, "#5f8f7a", g, -5.2 + i * 2.08, 0.17, -2.3, { shadow: false });
    box(4.6, 3.2, 3.8, "#f2fbf8", g, 0, 0.16 + 1.6, -2.4);
    box(4.66, 0.5, 3.86, "#e2553f", g, 0, 0.16 + 0.25, -2.4, { shadow: false });
    box(5.0, 0.24, 4.2, "#e2553f", g, 0, 3.48, -2.4);
    box(1.4, 2.3, 0.12, "#e2553f", g, 0, 0.16 + 1.15, -0.46);
    box(0.95, 0.7, 0.05, glass, g, 0, 1.95, -0.38);
    ball(0.08, "#e8b830", g, 0.45, 1.3, -0.36);
    // chalkboard of today's workout beside the door
    box(1.1, 1.45, 0.08, "#7d5332", g, 1.6, 1.95, -0.44);
    paint.plane(CHALK, 0.94, 1.27, g, 1.6, 1.95, -0.39);
    // open-air shade over both wings: posts and slats
    for (const sx of [-1, 1]) {
      for (const px of [2.6, 5.9])
        for (const pz of [-0.3, -4.3]) {
          cyl(0.09, 0.1, 3.1, "#e8e2d4", g, sx * px, 1.6, pz, 8);
          L.circle(sx * px, pz, 0.14);
        }
      for (let i = 0; i < 7; i++) box(3.6, 0.08, 0.22, "#e8e2d4", g, sx * 4.25, 3.15, -0.3 - i * 0.66);
      box(3.6, 0.14, 0.14, "#e8e2d4", g, sx * 4.25, 3.08, -0.3);
    }
    // left wing: pull-up frame with rings, a barbell on a stand
    for (const s of [-1, 1]) cyl(0.07, 0.07, 2.6, dark, g, -4.25 + s * 0.85, 1.46, -3.0, 8);
    const pull = cyl(0.045, 0.045, 1.8, steel, g, -4.25, 2.72, -3.0, 8);
    pull.rotation.z = Math.PI / 2;
    for (const s of [-1, 1]) {
      cyl(0.012, 0.012, 0.8, "#e8e2d4", g, -4.25 + s * 0.4, 2.32, -3.0, 4).castShadow = false;
      const rg = mesh(new THREE.TorusGeometry(0.13, 0.03, 6, 14), toon("#ffd45a"), g, -4.25 + s * 0.4, 1.8, -3.0);
      rg.castShadow = true;
    }
    for (const s of [-1, 1]) box(0.1, 1.1, 0.1, dark, g, -4.3 + s * 0.75, 0.71, -1.2);
    const bar = cyl(0.03, 0.03, 2.0, steel, g, -4.3, 1.22, -1.2, 8);
    bar.rotation.z = Math.PI / 2;
    for (const s of [-1, 1])
      for (const k of [0, 1]) {
        const p = cyl(0.34 - k * 0.07, 0.34 - k * 0.07, 0.08, k ? "#e2553f" : dark, g, -4.3 + s * (0.88 - k * 0.1), 1.22, -1.2, 16);
        p.rotation.z = Math.PI / 2;
      }
    L.rect(-4.25, -3.0, 2.0, 0.5);
    L.rect(-4.3, -1.2, 2.1, 0.6);
    // right wing: surfboards on a rack, kettlebells, a dumbbell rack
    const boards = ["#cf4f36", "#ffd45a", "#16818d", "#ffffff"];
    box(2.6, 0.12, 0.3, "#7d5332", g, 4.3, 2.0, -4.1);
    boards.forEach((c, i) => {
      const b = mesh(new THREE.CapsuleGeometry(0.27, 2.1, 4, 10), toon(c), g, 3.3 + i * 0.66, 1.42, -3.82);
      b.scale.z = 0.22;
      b.rotation.x = -0.18;
      b.rotation.z = 0.05 * (i - 1.5);
      b.castShadow = true;
    });
    L.rect(4.3, -3.9, 3.0, 0.7);
    box(2.2, 0.5, 0.6, dark, g, 4.3, 0.41, -1.6);
    for (let i = 0; i < 5; i++) {
      const dz = cyl(0.025, 0.025, 0.36, steel, g, 3.5 + i * 0.4, 0.72, -1.6, 6);
      dz.rotation.x = Math.PI / 2;
      for (const s of [-1, 1]) ball(0.07 + i * 0.01, i % 2 ? "#e2553f" : dark, g, 3.5 + i * 0.4, 0.72, -1.6 + s * 0.17);
    }
    L.rect(4.3, -1.6, 2.4, 0.8);
    for (let i = 0; i < 3; i++) {
      const kx = 2.9 + i * 0.55;
      ball(0.17 + i * 0.03, i === 1 ? "#e2553f" : dark, g, kx, 0.33 + i * 0.03, -0.55);
      const h = mesh(new THREE.TorusGeometry(0.1 + i * 0.015, 0.03, 6, 12, Math.PI), toon(dark), g, kx, 0.48 + i * 0.06, -0.55);
      h.castShadow = false;
    }
    L.rect(3.45, -0.55, 1.8, 0.5);
    // giant dumbbell on the roof, the sign hanging in front of it
    {
      const y = 4.75;
      const z = -2.6;
      const db = cyl(0.12, 0.12, 4.6, steel, g, 0, y, z, 10);
      db.rotation.z = Math.PI / 2;
      for (const s of [-1, 1])
        for (const k of [0, 1]) {
          const p = cyl(0.95 - k * 0.22, 0.95 - k * 0.22, 0.32, k ? "#e2553f" : dark, g, s * (1.75 + k * 0.35), y, z, 22);
          p.rotation.z = Math.PI / 2;
        }
      for (const s of [-1, 1]) cyl(0.1, 0.1, y - 3.6, dark, g, s * 1.2, (y + 3.6) / 2, z, 6);
    }
    L.rect(0, -2.4, 4.9, 4.1);
    roofSign(paint, SIGN.gymnasion, g, 5.4, 0, 4.15, -0.15, 3.6);
    addDoor(80, 15.2, "gymnasion");
  }

  // ================================================================ 조개 극장 (theatron), north-west
  {
    const L = lot(scene, col, -40, 16.45);
    const g = L.g;
    const pink = "#f7b8b0";
    const coral = "#ec8a7a";
    // the scallop: a quarter sphere opening toward the square, in alternating rib colours, behind the stage house
    const shellZ = -3.2;
    const R = 5.6;
    const shell = new THREE.Group();
    shell.position.set(0, 0.2, shellZ);
    shell.scale.set(1, 1.05, 0.62);
    g.add(shell);
    const ribs = 9;
    const ribMats = [toonNew(pink, { side: THREE.DoubleSide }), toonNew(coral, { side: THREE.DoubleSide })];
    for (let i = 0; i < ribs; i++) {
      const m = mesh(new THREE.SphereGeometry(R, 4, 10, Math.PI + (i / ribs) * Math.PI, Math.PI / ribs, 0, Math.PI / 2), ribMats[i % 2], shell, 0, 0, 0);
      m.castShadow = true;
    }
    // ridges between ribs and a scalloped rim
    for (let i = 1; i < ribs; i++) {
      const a = (i / ribs) * Math.PI;
      const rid = mesh(new THREE.TorusGeometry(R, 0.12, 5, 16, Math.PI / 2), toon("#e07a5f"), shell, 0, 0, 0);
      // the torus arc runs from +x up to +y; turn it about y so it runs from this rib's foot to the top
      rid.rotation.y = a;
      rid.castShadow = false;
    }
    for (let i = 0; i <= ribs; i++) {
      const a = (i / ribs) * Math.PI;
      mesh(new THREE.SphereGeometry(0.42, 10, 7), toon(i % 2 ? coral : pink), shell, -Math.cos(a) * R, Math.sin(a) * R, 0.1).castShadow = true;
    }
    // the stage house with the door
    box(8.6, 0.3, 4.0, "#c89a64", g, 0, 0.15, -1.7);
    box(8.0, 3.2, 3.2, "#fdebe3", g, 0, 0.3 + 1.6, -1.8);
    box(8.2, 0.24, 3.4, "#a63d72", g, 0, 3.6, -1.8);
    for (let i = 0; i < 9; i++) box(0.14, 3.2, 0.06, i % 2 ? "#f7b8b0" : "#fdebe3", g, -3.6 + i * 0.9, 1.9, -0.17, { shadow: false });
    box(1.5, 2.4, 0.12, "#a63d72", g, 0, 0.3 + 1.2, -0.12);
    // red curtains drawn to the sides of the door
    for (const s of [-1, 1]) {
      const c = cyl(0.22, 0.32, 2.5, "#c0304a", g, s * 1.0, 1.55, 0.02, 10);
      c.scale.z = 0.5;
    }
    // posters left and right
    for (const s of [-1, 1]) {
      box(1.15, 1.6, 0.08, INK, g, s * 2.7, 1.9, -0.14);
      paint.plane(POSTER, 1.0, 1.46, g, s * 2.7, 1.9, -0.09);
    }
    // red carpet out to the square
    const carpet = mesh(new THREE.PlaneGeometry(1.6, 2.6), toon("#c0304a"), g, 0, 0.035, 1.2);
    carpet.rotation.x = -Math.PI / 2;
    carpet.receiveShadow = true;
    for (const s of [-1, 1]) {
      cyl(0.06, 0.08, 0.9, "#e8b830", g, s * 1.05, 0.45, 2.2, 8);
      ball(0.1, "#e8b830", g, s * 1.05, 0.95, 2.2);
      L.circle(s * 1.05, 2.2, 0.15);
    }
    // ticket booth to the right
    box(1.3, 2.0, 1.1, "#a63d72", g, 3.5, 1.0, 0.75);
    mesh(new THREE.CircleGeometry(0.32, 16), glass, g, 3.5, 1.4, 1.31);
    const booth = mesh(new THREE.ConeGeometry(0.95, 0.6, 4), toon("#f7b8b0"), g, 3.5, 2.3, 0.75);
    booth.rotation.y = Math.PI / 4;
    L.rect(3.5, 0.75, 1.4, 1.2);
    // marquee: the name sign with chasing bulbs around it
    const mq = roofSign(paint, SIGN.theatron, g, 6.0, 0, 4.55, 0.1, 3.72);
    const bulbsA = dynamic(new THREE.Group());
    const bulbsB = dynamic(new THREE.Group());
    mq.add(bulbsA, bulbsB);
    const on = new THREE.MeshBasicMaterial({ color: "#fff1a8" });
    const off = new THREE.MeshBasicMaterial({ color: "#e0a64a" });
    const bulbGeo = new THREE.SphereGeometry(0.075, 8, 6);
    const bw = 3.18;
    const bh = 0.86;
    let k = 0;
    for (let i = 0; i <= 20; i++) {
      for (const sy of [-1, 1]) mesh(bulbGeo, on, k++ % 2 ? bulbsA : bulbsB, -bw + (i / 20) * bw * 2, sy * bh, 0.08);
    }
    for (let i = 1; i < 5; i++) for (const sx of [-1, 1]) mesh(bulbGeo, on, k++ % 2 ? bulbsA : bulbsB, sx * bw, -bh + (i / 5) * bh * 2, 0.08);
    mergeChildren(bulbsA);
    mergeChildren(bulbsB);
    const ma = bulbsA.children[0] as THREE.Mesh;
    const mb = bulbsB.children[0] as THREE.Mesh;
    let lastFlip = -1;
    updates.push((t) => {
      const f = Math.floor(t * 2.5) % 2;
      if (f === lastFlip) return;
      lastFlip = f;
      ma.material = f ? on : off;
      mb.material = f ? off : on;
    });
    L.rect(0, -1.8, 8.3, 3.5);
    L.rect(0, shellZ - 1.1, 11.0, 2.3);
    L.rect(0, shellZ - 2.6, 7.0, 1.6);
    addDoor(-40, 15.8, "theatron");
  }

  // ================================================================ signpost at the start: which way to each place
  {
    const g = new THREE.Group();
    g.position.set(2.9, 0, 6.9);
    g.rotation.y = -0.12;
    scene.add(g);
    cyl(0.11, 0.13, 3.6, "#7d5332", g, 0, 1.8, 0, 8);
    ball(0.16, "#e8b830", g, 0, 3.65, 0);
    const boards: [keyof typeof ARROW, number, number][] = [
      ["stoa", 3.15, 0],
      ["theatron", 2.6, -0.55],
      ["harbor", 2.05, -0.55],
      ["gymnasion", 1.5, 0.55],
    ];
    for (const [room, y, dx] of boards) {
      const r = ARROW[room];
      const w = 1.9 * (r[2] / 512);
      const bh = w * (r[3] / r[2]);
      backing(g, w * 0.985, bh * 0.93, 0.06, INK, dx, y, 0.13, dx < 0 ? -1 : dx > 0 ? 1 : 0);
      paint.plane(r, w, bh, g, dx, y, 0.17);
    }
    col.circle(2.9, 6.9, 0.25);
  }

  return { doors, seats, roots: scene.children.filter((c) => c.userData.lot) };
}
