// Small building kit for the toon-shaded world: cached materials, outlined meshes,
// primitive helpers, canvas textures and 2D colliders on the ground plane.
import * as THREE from "three";

export const INK = "#2f2b33";

let gradient: THREE.DataTexture | null = null;
/** 3-step ramp shared by every toon material (soft cel shading). */
function toonRamp(): THREE.DataTexture {
  if (gradient) return gradient;
  const data = new Uint8Array([150, 150, 150, 255, 215, 215, 215, 255, 255, 255, 255, 255]);
  gradient = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
  gradient.needsUpdate = true;
  return gradient;
}

const matCache = new Map<string, THREE.MeshToonMaterial>();
/** Shared toon material for a colour. Do not mutate the result; use toonNew for one-offs. */
export function toon(color: THREE.ColorRepresentation): THREE.MeshToonMaterial {
  const key = new THREE.Color(color).getHexString();
  let m = matCache.get(key);
  if (!m) matCache.set(key, (m = toonNew(color)));
  return m;
}
export function toonNew(color: THREE.ColorRepresentation, extra: THREE.MeshToonMaterialParameters = {}): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({ color, gradientMap: toonRamp(), ...extra });
}

export const inkBack = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
export const inkFlat = new THREE.MeshBasicMaterial({ color: INK });

/** Inverted-hull outline: a slightly larger back-face copy in ink colour. */
export function outline<T extends THREE.Mesh>(mesh: T, scale = 1.06): T {
  const hull = new THREE.Mesh(mesh.geometry, inkBack);
  hull.scale.setScalar(scale);
  hull.userData.hull = true;
  mesh.add(hull);
  return mesh;
}

export function put<T extends THREE.Object3D>(obj: T, parent: THREE.Object3D, x = 0, y = 0, z = 0): T {
  obj.position.set(x, y, z);
  parent.add(obj);
  return obj;
}

export function mesh(
  geo: THREE.BufferGeometry,
  mat: THREE.Material | THREE.ColorRepresentation,
  parent: THREE.Object3D,
  x = 0,
  y = 0,
  z = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat instanceof THREE.Material ? mat : toon(mat));
  return put(m, parent, x, y, z);
}

export interface BoxOpts {
  shadow?: boolean;
  edges?: boolean;
  ry?: number;
}

const edgeMat = new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.55 });

/** Box whose bottom-centre sits at (x, y, z) when `y` is the floor height. Centre-anchored: pass y = h/2 for floor boxes. */
export function box(
  w: number,
  h: number,
  d: number,
  color: THREE.ColorRepresentation | THREE.Material,
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  o: BoxOpts = {},
): THREE.Mesh {
  const m = mesh(new THREE.BoxGeometry(w, h, d), color instanceof THREE.Material ? color : toon(color), parent, x, y, z);
  if (o.ry) m.rotation.y = o.ry;
  if (o.shadow !== false) {
    m.castShadow = true;
    m.receiveShadow = true;
  }
  if (o.edges) m.add(new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), edgeMat));
  return m;
}

export function cyl(
  rt: number,
  rb: number,
  h: number,
  color: THREE.ColorRepresentation,
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  seg = 16,
): THREE.Mesh {
  const m = mesh(new THREE.CylinderGeometry(rt, rb, h, seg), toon(color), parent, x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

const unitSphere = new THREE.SphereGeometry(1, 20, 14);
export function ball(
  r: number,
  color: THREE.ColorRepresentation,
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  sy = 1,
): THREE.Mesh {
  const m = mesh(unitSphere, toon(color), parent, x, y, z);
  m.scale.set(r, r * sy, r);
  m.castShadow = true;
  return m;
}

/** Canvas texture drawn once by `draw`. */
export function canvasTex(
  w: number,
  h: number,
  draw: (g: CanvasRenderingContext2D, w: number, h: number) => void,
): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export const FONT = '"Gowun Batang", "Apple SD Gothic Neo", "Noto Sans KR", serif';
export const FONT_UI = '"Pretendard", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';

/** A flat sign with text, facing +z. */
export function sign(
  text: string,
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  o: { w?: number; bg?: string; fg?: string; ry?: number; size?: number } = {},
): THREE.Mesh {
  const w = o.w ?? 2.4;
  const tex = canvasTex(512, 128, (g, cw, ch) => {
    g.fillStyle = o.bg ?? "#fbf6ea";
    g.beginPath();
    g.roundRect(4, 4, cw - 8, ch - 8, 26);
    g.fill();
    g.lineWidth = 7;
    g.strokeStyle = INK;
    g.stroke();
    g.fillStyle = o.fg ?? INK;
    g.font = `700 ${o.size ?? 64}px ${FONT}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, cw / 2, ch / 2 + 4);
  });
  // alphaTest, not blending: the corners outside the rounded shape are cut away, so they never
  // show as a rectangle (a blended plane writes depth there and hides what is drawn later)
  const m = mesh(new THREE.PlaneGeometry(w, w / 4), new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5 }), parent, x, y, z);
  if (o.ry) m.rotation.y = o.ry;
  return m;
}

// ---- 2D colliders on the ground plane

interface Circle {
  kind: "c";
  x: number;
  z: number;
  r: number;
}
interface Rect {
  kind: "r";
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}
/** Rectangle turned by any angle (stored as centre, half sizes and the turn's cos/sin). */
interface Turned {
  kind: "o";
  x: number;
  z: number;
  hw: number;
  hd: number;
  c: number;
  s: number;
}

/** Obstacles as circles and axis-aligned rectangles; the walkable area is a circle or a rectangle. */
export class Colliders {
  private items: (Circle | Rect | Turned)[] = [];
  constructor(private area: { r: number } | { x0: number; z0: number; x1: number; z1: number }) {}

  circle(x: number, z: number, r: number): void {
    this.items.push({ kind: "c", x, z, r });
  }
  /** Rectangle by centre and size, optionally rotated by a multiple of 90°. */
  rect(x: number, z: number, w: number, d: number, ry = 0): void {
    const q = Math.round(ry / (Math.PI / 2)) % 2 !== 0;
    const hw = (q ? d : w) / 2;
    const hd = (q ? w : d) / 2;
    this.items.push({ kind: "r", x0: x - hw, z0: z - hd, x1: x + hw, z1: z + hd });
  }

  /** Rectangle by centre and size, turned by any angle `ry` (same sense as Object3D.rotation.y). */
  orect(x: number, z: number, w: number, d: number, ry: number): void {
    this.items.push({ kind: "o", x, z, hw: w / 2, hd: d / 2, c: Math.cos(ry), s: Math.sin(ry) });
  }

  /** Push a point of radius r out of every obstacle and back inside the area. */
  resolve(p: { x: number; z: number }, r: number): void {
    for (let pass = 0; pass < 2; pass++) {
      for (const it of this.items) {
        if (it.kind === "c") {
          const dx = p.x - it.x;
          const dz = p.z - it.z;
          const min = it.r + r;
          const d2 = dx * dx + dz * dz;
          if (d2 < min * min) {
            const d = Math.sqrt(d2) || 1e-4;
            p.x = it.x + (dx / d) * min;
            p.z = it.z + (dz / d) * min;
          }
        } else if (it.kind === "o") {
          // into the rectangle's own frame, push out like an axis-aligned box, and back
          const dx = p.x - it.x;
          const dz = p.z - it.z;
          let lx = dx * it.c - dz * it.s;
          let lz = dx * it.s + dz * it.c;
          const cx = Math.max(-it.hw, Math.min(lx, it.hw));
          const cz = Math.max(-it.hd, Math.min(lz, it.hd));
          const ex = lx - cx;
          const ez = lz - cz;
          const d2 = ex * ex + ez * ez;
          if (d2 >= r * r) continue;
          if (d2 > 1e-8) {
            const d = Math.sqrt(d2);
            lx = cx + (ex / d) * r;
            lz = cz + (ez / d) * r;
          } else {
            const opts = [
              [lx + it.hw + r, -1, 0],
              [it.hw - lx + r, 1, 0],
              [lz + it.hd + r, 0, -1],
              [it.hd - lz + r, 0, 1],
            ].sort((a, b) => a[0] - b[0])[0];
            lx += opts[1] * opts[0];
            lz += opts[2] * opts[0];
          }
          p.x = it.x + lx * it.c + lz * it.s;
          p.z = it.z - lx * it.s + lz * it.c;
        } else {
          const cx = Math.max(it.x0, Math.min(p.x, it.x1));
          const cz = Math.max(it.z0, Math.min(p.z, it.z1));
          const dx = p.x - cx;
          const dz = p.z - cz;
          const d2 = dx * dx + dz * dz;
          if (d2 < r * r) {
            if (d2 > 1e-8) {
              const d = Math.sqrt(d2);
              p.x = cx + (dx / d) * r;
              p.z = cz + (dz / d) * r;
            } else {
              // centre inside the box: leave by the nearest side
              const opts = [
                [p.x - it.x0 + r, -1, 0],
                [it.x1 - p.x + r, 1, 0],
                [p.z - it.z0 + r, 0, -1],
                [it.z1 - p.z + r, 0, 1],
              ].sort((a, b) => a[0] - b[0])[0];
              p.x += opts[1] * opts[0];
              p.z += opts[2] * opts[0];
            }
          }
        }
      }
      const a = this.area;
      if ("r" in a) {
        const d = Math.hypot(p.x, p.z);
        if (d > a.r - r) {
          p.x *= (a.r - r) / d;
          p.z *= (a.r - r) / d;
        }
      } else {
        p.x = Math.max(a.x0 + r, Math.min(a.x1 - r, p.x));
        p.z = Math.max(a.z0 + r, Math.min(a.z1 - r, p.z));
      }
    }
  }
}
