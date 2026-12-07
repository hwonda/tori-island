// What every place (the plaza and each room) provides to the game, plus shared pieces:
// time-of-day lighting and the interior shell (floor, plaster walls, arched windows, door).
import * as THREE from "three";
import type { AgoraRoom } from "../../shared/protocol";
import { Colliders, box, canvasTex, cyl, mesh, toon } from "./kit";

export interface Seat {
  x: number;
  y: number;
  z: number;
  /** facing (model faces +z at ry = 0) */
  ry: number;
  /** where a book or laptop goes while studying; absent for benches, mats and machines */
  desk?: { x: number; y: number; z: number };
  /** gym equipment: what you do on it instead of sitting */
  act?: "run" | "bike" | "press" | "yoga";
}

export interface Door {
  x: number;
  z: number;
  r: number;
  to: AgoraRoom;
  label: string;
}

export interface Place {
  id: AgoraRoom;
  title: string;
  scene: THREE.Scene;
  colliders: Colliders;
  seats: Seat[];
  doors: Door[];
  music: string[];
  quiet: boolean;
  outdoor: boolean;
  /** where to appear, given the place we came from */
  spawn(from: AgoraRoom | null): { x: number; z: number; ry: number };
  update(t: number, dt: number): void;
  sun: THREE.DirectionalLight;
  /** floor height under a point, for places with steps (default 0) */
  heightAt?(x: number, z: number): number;
  /** the village's weekly goal progress, for places that show it (0..1+) */
  setVillage?(weekSec: number, goalSec: number): void;
  /** meshes (with their own materials) that turn see-through when they hide the player */
  occluders?: THREE.Mesh[];
  /** buildings (group roots) that turn see-through while they stand between the camera and the player */
  occluderRoots?: THREE.Object3D[];
  /** true where a character is "on stage" (its name tag, bubble and emote pop are hidden there) */
  onStage?(x: number, z: number): boolean;
  /** someone in this place said something */
  say?(who: THREE.Object3D, name: string, text: string): void;
  /** called before each frame is drawn, with everyone's avatar roots (e.g. a live stage camera) */
  beforeRender?(renderer: THREE.WebGLRenderer, people: THREE.Object3D[], t: number): void;
}

// ---- palette (지중해 아고라)
export const C = {
  lime: "#f6f1e6", // whitewash
  limeShade: "#e9e1d0",
  stone: "#e6d6b8",
  stoneDeep: "#cdb893",
  terracotta: "#c8643b",
  roof: "#b9573a",
  aegean: "#2e6fb0",
  aegeanDeep: "#1f4e8c",
  sea: "#3f8ccc",
  olive: "#7c8c3c",
  oliveLeaf: "#93a35a",
  cypress: "#3f5b3a",
  wood: "#a8784f",
  woodDeep: "#7f5636",
  gold: "#d9a441",
  bougainvillea: "#d9468f",
  lemon: "#f2cf3a",
  ink: "#2f2b33",
} as const;

export type DayPhase = "day" | "dusk" | "night";

export function dayPhase(now = Date.now()): DayPhase {
  const forced = new URLSearchParams(location.search).get("phase");
  if (forced === "day" || forced === "dusk" || forced === "night") return forced;
  const h = new Date(now + 9 * 3600 * 1000).getUTCHours();
  if (h >= 7 && h < 17) return "day";
  if ((h >= 17 && h < 20) || (h >= 5 && h < 7)) return "dusk";
  return "night";
}

const SKY: Record<DayPhase, { top: string; bottom: string; hemi: [string, string, number]; sun: [string, number] }> = {
  day: { top: "#7fc4ec", bottom: "#fbeccd", hemi: ["#ffffff", "#c9b48f", 1.15], sun: ["#fff2d6", 2.1] },
  dusk: { top: "#6f7fc6", bottom: "#f6b37a", hemi: ["#ffd9b8", "#7c6a7a", 1.0], sun: ["#ffb27a", 1.7] },
  night: { top: "#18224a", bottom: "#41407a", hemi: ["#8ea2e8", "#2b2840", 0.75], sun: ["#b9c8ff", 0.7] },
};

/** Gradient sky as the scene background, matching fog, hemisphere light and a shadow-casting sun. */
export function setupLight(scene: THREE.Scene, phase: DayPhase, outdoor: boolean): THREE.DirectionalLight {
  const s = SKY[phase];
  if (outdoor) {
    scene.background = canvasTex(4, 256, (g, w, h) => {
      const grd = g.createLinearGradient(0, 0, 0, h);
      grd.addColorStop(0, s.top);
      grd.addColorStop(1, s.bottom);
      g.fillStyle = grd;
      g.fillRect(0, 0, w, h);
    });
    scene.fog = new THREE.Fog(s.bottom, 45, 120);
  }
  const hemi = new THREE.HemisphereLight(s.hemi[0], s.hemi[1], outdoor ? s.hemi[2] : Math.max(1.05, s.hemi[2]));
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(outdoor ? s.sun[0] : "#fff4e0", outdoor ? s.sun[1] : 1.6);
  sun.position.set(-14, 26, 16);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const cam = sun.shadow.camera;
  cam.left = cam.bottom = -22;
  cam.right = cam.top = 22;
  cam.near = 1;
  cam.far = 80;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);
  return sun;
}

// ---- interior shell

export const ROOM = { x0: -12.6, x1: 12.6, z0: -8.1, z1: 8.3 } as const;

export interface Shell {
  scene: THREE.Scene;
  colliders: Colliders;
  sun: THREE.DirectionalLight;
  phase: DayPhase;
}

export interface ShellOpts {
  floor: (g: CanvasRenderingContext2D, w: number, h: number) => void;
  wall?: string;
  band?: string;
  height?: number;
  bg?: string;
  windows?: boolean;
  /** window frames, gate posts and the thin line over the band (default: Mediterranean blue and gold) */
  trim?: string;
  /** square beach-house windows with a cross bar instead of arches, at these x positions on the back wall */
  square?: number[];
}

/** The sea and sky outside, as seen through a window at this time of day. */
export function seaView(phase: DayPhase): THREE.CanvasTexture {
  return canvasTex(256, 384, (g, w, h) => {
    const sky = g.createLinearGradient(0, 0, 0, h * 0.62);
    const s = SKY[phase];
    sky.addColorStop(0, s.top);
    sky.addColorStop(1, s.bottom);
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    g.fillStyle = phase === "night" ? "#203a6a" : "#3cb7c4";
    g.fillRect(0, h * 0.62, w, h);
    g.fillStyle = "rgba(255,255,255,.55)";
    for (let i = 0; i < 9; i++) g.fillRect((i * 53) % w, h * 0.66 + i * 12, 34, 3);
    if (phase === "night") {
      g.fillStyle = "#fff6c8";
      g.beginPath();
      g.arc(w * 0.7, h * 0.22, 18, 0, Math.PI * 2);
      g.fill();
    }
  });
}

/** Floor, three plaster walls with a coloured band, arched sea-view windows and the way out at +z. */
export function interior(o: ShellOpts): Shell {
  const scene = new THREE.Scene();
  const phase = dayPhase();
  scene.background = new THREE.Color(o.bg ?? "#efe6d4");
  const sun = setupLight(scene, phase, false);
  const H = o.height ?? 6.5;
  const wall = o.wall ?? C.lime;
  const band = o.band ?? C.aegean;
  const trim = o.trim ?? C.gold;

  const ftex = canvasTex(1024, 704, o.floor);
  const floor = mesh(new THREE.PlaneGeometry(26, 17.9), new THREE.MeshToonMaterial({ map: ftex }), scene, 0, 0, 0.1);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;

  // walls: back, left, right
  box(26.6, H, 0.4, wall, scene, 0, H / 2, -8.75, { shadow: false });
  box(0.4, H, 18, wall, scene, -13.1, H / 2, 0.1, { shadow: false });
  box(0.4, H, 18, wall, scene, 13.1, H / 2, 0.1, { shadow: false });
  // painted band and skirting
  box(26.4, 0.9, 0.06, band, scene, 0, 0.45, -8.52, { shadow: false });
  box(0.06, 0.9, 17.8, band, scene, -12.88, 0.45, 0.1, { shadow: false });
  box(0.06, 0.9, 17.8, band, scene, 12.88, 0.45, 0.1, { shadow: false });
  box(26.4, 0.12, 0.08, trim, scene, 0, 0.95, -8.5, { shadow: false });
  // low front wall with the door gap at x = 0
  for (const s of [-1, 1]) box(11.6, 0.8, 0.3, wall, scene, s * 7.2, 0.4, 9.0);
  // short gate posts (a full arch would hide the player from the camera)
  for (const s of [-1, 1]) {
    cyl(0.24, 0.28, 1.2, o.trim ? wall : C.lime, scene, s * 1.5, 0.6, 9.0, 12);
    cyl(0.32, 0.32, 0.14, o.trim ?? band, scene, s * 1.5, 1.27, 9.0, 12);
  }

  if (o.square) {
    const view = new THREE.MeshBasicMaterial({ map: seaView(phase) });
    for (const x of o.square) {
      mesh(new THREE.PlaneGeometry(2.8, 2.6), view, scene, x, 3.2, -8.53);
      for (const [w, h, dx, dy] of [
        [3.1, 0.18, 0, 1.38],
        [3.1, 0.18, 0, -1.38],
        [0.18, 2.9, 1.48, 0],
        [0.18, 2.9, -1.48, 0],
        [0.1, 2.6, 0, 0],
        [2.8, 0.1, 0, 0.2],
      ])
        box(w, h, 0.1, trim, scene, x + dx, 3.2 + dy, -8.48, { shadow: false });
      box(3.3, 0.14, 0.34, trim, scene, x, 1.8, -8.4);
    }
  } else if (o.windows !== false) {
    const view = canvasTex(256, 384, (g, w, h) => {
      const sky = g.createLinearGradient(0, 0, 0, h * 0.62);
      const s = SKY[phase];
      sky.addColorStop(0, s.top);
      sky.addColorStop(1, s.bottom);
      g.fillStyle = sky;
      g.fillRect(0, 0, w, h);
      g.fillStyle = phase === "night" ? "#203a6a" : C.sea;
      g.fillRect(0, h * 0.62, w, h);
      g.fillStyle = "rgba(255,255,255,.55)";
      for (let i = 0; i < 9; i++) g.fillRect((i * 53) % w, h * 0.66 + i * 12, 34, 3);
      if (phase === "night") {
        g.fillStyle = "#fff6c8";
        g.beginPath();
        g.arc(w * 0.7, h * 0.22, 18, 0, Math.PI * 2);
        g.fill();
      }
    });
    const winMat = new THREE.MeshBasicMaterial({ map: view });
    for (const x of [-8, 8]) {
      const shape = new THREE.Shape();
      shape.moveTo(-1.1, 0);
      shape.lineTo(1.1, 0);
      shape.lineTo(1.1, 2.2);
      shape.absarc(0, 2.2, 1.1, 0, Math.PI, false);
      shape.lineTo(-1.1, 0);
      const geo = new THREE.ShapeGeometry(shape, 16);
      // map UVs to 0..1 across the window
      const uv = geo.attributes.uv;
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + 1.1) / 2.2, pos.getY(i) / 3.3);
      const w = mesh(geo, winMat, scene, x, 1.6, -8.53);
      w.renderOrder = 1;
      const frame = new THREE.Mesh(new THREE.ShapeGeometry(shape, 16), toon(C.aegeanDeep));
      frame.scale.set(1.12, 1.06, 1);
      frame.position.set(x, 1.5, -8.545);
      scene.add(frame);
      box(2.6, 0.14, 0.3, C.lime, scene, x, 1.55, -8.45);
    }
  }

  const colliders = new Colliders({ x0: ROOM.x0, z0: ROOM.z0, x1: ROOM.x1, z1: 8.9 });
  return { scene, colliders, sun, phase };
}

/** Exit at the front gap of an interior. */
export const EXIT: Door = { x: 0, z: 8.75, r: 1.2, to: "agora", label: "광장" };

export const interiorSpawn = () => ({ x: 0, z: 6.6, ry: Math.PI });

/** Small potted plant (decor + collider). */
export function pot(scene: THREE.Object3D, colliders: Colliders | null, x: number, z: number, k = 1, leaf: string = C.oliveLeaf): void {
  cyl(0.32 * k, 0.24 * k, 0.55 * k, C.terracotta, scene, x, 0.275 * k, z, 12);
  const g = new THREE.Group();
  g.position.set(x, 0.55 * k, z);
  scene.add(g);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const b = mesh(new THREE.SphereGeometry(0.28 * k, 10, 8), toon(i % 2 ? leaf : C.olive), g, Math.cos(a) * 0.15 * k, (0.25 + (i % 3) * 0.12) * k, Math.sin(a) * 0.15 * k);
    b.castShadow = true;
  }
  colliders?.circle(x, z, 0.4 * k);
}
