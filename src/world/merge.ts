// Draw-call reduction: every static mesh of a place is merged into one mesh per material
// (and shadow setting). A square that was ~900 separate meshes becomes a few dozen, which is
// what keeps laptops cool and the frame rate steady.
//
// A mesh stays separate when it (or a parent) has userData.dynamic = true (it moves, scales,
// fades or toggles), or when it is listed in `keep` (e.g. the fading canopy).
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export const dynamic = <T extends THREE.Object3D>(o: T): T => {
  o.userData.dynamic = true;
  return o;
};

function isDynamic(o: THREE.Object3D | null, keep: Set<THREE.Object3D>): boolean {
  for (; o; o = o.parent) if (o.userData.dynamic || keep.has(o) || !o.visible) return true;
  return false;
}

/** Same attribute set for every part: non-indexed position + normal + uv, baked into world space. */
function prepared(m: THREE.Mesh): THREE.BufferGeometry {
  let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
  for (const name of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(name)) g.deleteAttribute(name);
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  g.applyMatrix4(m.matrixWorld);
  // a mirrored transform flips the winding; fix it so faces stay front-facing
  if (m.matrixWorld.determinant() < 0) {
    const p = g.attributes.position.array as Float32Array;
    const n = g.attributes.normal.array as Float32Array;
    const u = g.attributes.uv.array as Float32Array;
    for (let i = 0; i < p.length / 9; i++) {
      for (const [arr, size] of [
        [p, 3],
        [n, 3],
        [u, 2],
      ] as const) {
        const a = i * 3 * size + size;
        const b = i * 3 * size + 2 * size;
        for (let k = 0; k < size; k++) [arr[a + k], arr[b + k]] = [arr[b + k], arr[a + k]];
      }
    }
  }
  g.groups.length = 0;
  return g;
}

/** Merge static meshes in place. Returns the draw-call count before and after (for logging). */
export function freezeStatic(scene: THREE.Scene, keep: THREE.Object3D[] = []): [number, number] {
  scene.updateMatrixWorld(true);
  const keepSet = new Set(keep);
  const groups = new Map<string, { mat: THREE.Material; cast: boolean; recv: boolean; meshes: THREE.Mesh[] }>();
  let before = 0;
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || Array.isArray(m.material)) return;
    before++;
    if (isDynamic(m, keepSet)) return;
    const key = `${m.material.uuid}|${m.castShadow ? 1 : 0}${m.receiveShadow ? 1 : 0}|${m.renderOrder}`;
    let gr = groups.get(key);
    if (!gr) groups.set(key, (gr = { mat: m.material, cast: m.castShadow, recv: m.receiveShadow, meshes: [] }));
    gr.meshes.push(m);
  });
  let removed = 0;
  for (const gr of groups.values()) {
    if (gr.meshes.length < 2) continue;
    const geo = mergeGeometries(gr.meshes.map(prepared), false);
    if (!geo) continue;
    geo.computeBoundingSphere();
    const merged = new THREE.Mesh(geo, gr.mat);
    merged.castShadow = gr.cast;
    merged.receiveShadow = gr.recv;
    merged.renderOrder = gr.meshes[0].renderOrder;
    merged.matrixAutoUpdate = false;
    for (const m of gr.meshes) m.removeFromParent();
    scene.add(merged);
    removed += gr.meshes.length - 1;
  }
  return [before, before - removed];
}

/** Merge a group's mesh children into one mesh per material, kept inside the group (so the group can still move). */
export function mergeChildren(group: THREE.Object3D): void {
  group.updateMatrixWorld(true);
  const inv = group.matrixWorld.clone().invert();
  const by = new Map<THREE.Material, THREE.Mesh[]>();
  for (const c of [...group.children]) {
    const mm = c as THREE.Mesh;
    if (!mm.isMesh || Array.isArray(mm.material)) continue;
    let l = by.get(mm.material);
    if (!l) by.set(mm.material, (l = []));
    l.push(mm);
  }
  for (const [mat, list] of by) {
    if (list.length < 2) continue;
    const parts = list.map((mm) => {
      const g = prepared(mm);
      g.applyMatrix4(inv); // back from world space into the group's space
      return g;
    });
    const geo = mergeGeometries(parts, false);
    if (!geo) continue;
    const merged = new THREE.Mesh(geo, mat);
    merged.castShadow = list[0].castShadow;
    merged.receiveShadow = list[0].receiveShadow;
    for (const mm of list) mm.removeFromParent();
    group.add(merged);
  }
}

// ---------------------------------------------------------------- see-through walls
// Walls (with what hangs on them) and whole buildings turn nearly transparent while they stand
// between the camera and the player, so the player is never hidden. Each fade group is baked
// into a few meshes with materials of its own, so it can fade without touching anything else.

export interface FadeGroup {
  meshes: THREE.Mesh[];
  /** depth-only twins, shown while faded: they make the group draw as ONE see-through layer
   *  (without them, many faded surfaces behind each other add up to solid again) */
  pre: THREE.Mesh[];
  /** world bounds; a camera→player line that misses this cannot be blocked by the group */
  box: THREE.Box3;
  /** also ray-test the real surfaces (for buildings, whose box includes open air) */
  precise: boolean;
  opacity: number;
  /** groups that go see-through together with this one (the corner pieces next to a wall) */
  also?: FadeGroup[];
}

/** Bake `members` (static meshes anywhere in the scene) into one fade group. */
function bake(scene: THREE.Scene, members: THREE.Mesh[], precise: boolean): FadeGroup | null {
  if (!members.length) return null;
  const by = new Map<string, THREE.Mesh[]>();
  const out: THREE.Mesh[] = [];
  for (const m of members) {
    if ((m as THREE.InstancedMesh).isInstancedMesh) {
      m.material = (m.material as THREE.Material).clone();
      out.push(m);
      continue;
    }
    const key = `${(m.material as THREE.Material).uuid}|${m.castShadow ? 1 : 0}${m.receiveShadow ? 1 : 0}`;
    let l = by.get(key);
    if (!l) by.set(key, (l = []));
    l.push(m);
  }
  for (const list of by.values()) {
    const geo = mergeGeometries(list.map(prepared), false);
    if (!geo) continue;
    geo.computeBoundingSphere();
    const merged = new THREE.Mesh(geo, (list[0].material as THREE.Material).clone());
    merged.castShadow = list[0].castShadow;
    merged.receiveShadow = list[0].receiveShadow;
    merged.matrixAutoUpdate = false;
    merged.userData.dynamic = true; // freezeStatic must leave it alone
    for (const m of list) m.removeFromParent();
    scene.add(merged);
    out.push(merged);
  }
  const box = new THREE.Box3();
  for (const m of out) {
    // always "transparent" (at opacity 1 it looks solid): switching the flag later would recompile the shader
    (m.material as THREE.Material).transparent = true;
    m.userData.dynamic = true;
    box.union(new THREE.Box3().setFromObject(m));
  }
  const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true });
  const pre = out.map((m) => {
    const im = m as THREE.InstancedMesh;
    let twin: THREE.Mesh;
    if (im.isInstancedMesh) {
      const t = new THREE.InstancedMesh(im.geometry, depthOnly, im.count);
      t.instanceMatrix = im.instanceMatrix;
      twin = t;
    } else twin = new THREE.Mesh(m.geometry, depthOnly);
    twin.matrixAutoUpdate = false;
    twin.matrix.copy(m.matrix);
    twin.matrixWorld.copy(m.matrixWorld);
    twin.userData.dynamic = true;
    twin.visible = false;
    twin.renderOrder = 4; // after everything solid, before the faded colour pass (5)
    twin.raycast = () => {};
    scene.add(twin);
    return twin;
  });
  return { meshes: out, pre, box, precise, opacity: 1 };
}

/** Cut a world-space, non-indexed geometry (position, normal, uv) at x = cut: [part below, part above]. */
function cutAtX(geo: THREE.BufferGeometry, cut: number): [THREE.BufferGeometry | null, THREE.BufferGeometry | null] {
  const P = geo.attributes.position.array;
  const Nn = geo.attributes.normal.array;
  const U = geo.attributes.uv.array;
  type V = number[]; // x y z nx ny nz u v
  const sides: V[][] = [[], []];
  const vert = (i: number): V => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2], Nn[i * 3], Nn[i * 3 + 1], Nn[i * 3 + 2], U[i * 2], U[i * 2 + 1]];
  for (let t = 0; t < P.length / 9; t++) {
    const tri = [vert(t * 3), vert(t * 3 + 1), vert(t * 3 + 2)];
    for (const s of [0, 1]) {
      const inside = (v: V) => (s === 0 ? v[0] <= cut : v[0] >= cut);
      const poly: V[] = [];
      for (let i = 0; i < 3; i++) {
        const a = tri[i];
        const b = tri[(i + 1) % 3];
        if (inside(a)) poly.push(a);
        if (inside(a) !== inside(b)) {
          const k = (cut - a[0]) / (b[0] - a[0]);
          poly.push(a.map((v, n) => v + (b[n] - v) * k));
        }
      }
      for (let i = 1; i + 1 < poly.length; i++) sides[s].push(poly[0], poly[i], poly[i + 1]);
    }
  }
  const make = (vs: V[]) => {
    if (!vs.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(vs.flatMap((v) => v.slice(0, 3)), 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(vs.flatMap((v) => v.slice(3, 6)), 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(vs.flatMap((v) => v.slice(6, 8)), 2));
    return g;
  };
  return [make(sides[0]), make(sides[1])];
}

function staticMeshes(root: THREE.Object3D): THREE.Mesh[] {
  const none = new Set<THREE.Object3D>();
  const list: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !Array.isArray(m.material) && !isDynamic(m, none)) list.push(m);
  });
  return list;
}

/** One fade group for everything static under `root` (a building). */
export function fadeGroupOf(scene: THREE.Scene, root: THREE.Object3D): FadeGroup | null {
  scene.updateMatrixWorld(true);
  return bake(scene, staticMeshes(root).filter((m) => !(m as THREE.InstancedMesh).isInstancedMesh), true);
}

/**
 * Fade groups for a room's back, left and right walls: every static thing that stands tall
 * (top above 1.5) within `reach` of a wall goes with that wall: shelves, windows, signs.
 * Instanced meshes (the library's books) are split so each wall takes its own instances.
 */
export function wallFadeGroups(scene: THREE.Scene, halfX = 13.1, backZ = -8.75, reach = 1.7): FadeGroup[] {
  scene.updateMatrixWorld(true);
  // 0 back wall (middle), 1 left wall, 2 right wall, 3 / 4 the back wall's left / right corner pieces:
  // from behind a side wall the shelves in the corner loom right next to the camera, so they fade with it
  const CORNER = 6;
  const N = 5;
  const side = (x: number, z: number) => (z < backZ + reach ? (x < -halfX + CORNER ? 3 : x > halfX - CORNER ? 4 : 0) : x < -halfX + reach ? 1 : x > halfX - reach ? 2 : -1);
  const parts: THREE.Mesh[][] = Array.from({ length: N }, () => []);
  const box = new THREE.Box3();
  const c = new THREE.Vector3();
  for (const m of staticMeshes(scene)) {
    const im = m as THREE.InstancedMesh;
    if (im.isInstancedMesh) {
      // split by where each instance is
      const idx: number[][] = Array.from({ length: N + 1 }, () => []);
      const mat = new THREE.Matrix4();
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, mat);
        c.setFromMatrixPosition(mat.premultiply(im.matrixWorld));
        const s = side(c.x, c.z);
        idx[s < 0 ? N : s].push(i);
      }
      idx.forEach((list, s) => {
        if (!list.length) return;
        const part = new THREE.InstancedMesh(im.geometry, im.material, list.length);
        list.forEach((i, n) => {
          im.getMatrixAt(i, mat);
          part.setMatrixAt(n, mat);
          if (im.instanceColor) {
            const col = new THREE.Color();
            im.getColorAt(i, col);
            part.setColorAt(n, col);
          }
        });
        part.applyMatrix4(im.matrixWorld);
        part.castShadow = im.castShadow;
        part.receiveShadow = im.receiveShadow;
        part.computeBoundingSphere();
        scene.add(part);
        if (s < N) parts[s].push(part);
      });
      im.removeFromParent();
      continue;
    }
    box.setFromObject(m);
    box.getCenter(c);
    // tall things near a wall, and anything fixed to the wall itself (skirting, low shelves)
    const onWall = c.z < backZ + 0.6 || Math.abs(c.x) > halfX - 0.6;
    if (box.max.y < 1.5 && !(onWall && box.max.y > 0.45)) continue;
    const s = side(c.x, c.z);
    if (s < 0) continue;
    const lo = -halfX + CORNER;
    const hi = halfX - CORNER;
    if ((s === 0 || s > 2) && (box.min.x < lo - 0.05 || box.max.x > hi + 0.05) && (box.max.x > lo + 0.05 && box.min.x < hi - 0.05)) {
      // something along the back wall that crosses a corner line (the wall, a long shelf board): cut it there
      const [l, rest] = cutAtX(prepared(m), lo);
      const [mid, r] = rest ? cutAtX(rest, hi) : [null, null];
      [l, mid, r].forEach((geo, n) => {
        if (!geo) return;
        const piece = new THREE.Mesh(geo, m.material);
        piece.castShadow = m.castShadow;
        piece.receiveShadow = m.receiveShadow;
        scene.add(piece);
        parts[[3, 0, 4][n]].push(piece);
      });
      m.removeFromParent();
      continue;
    }
    parts[s].push(m);
  }
  const g = parts.map((p) => bake(scene, p, false));
  const link = (a: number, ...b: number[]) => {
    if (g[a]) g[a]!.also = b.map((n) => g[n]).filter((x): x is FadeGroup => !!x);
  };
  link(0, 3, 4);
  link(1, 3);
  link(2, 4);
  link(3, 0, 4); // seen through a corner from behind the back wall: the whole back wall goes
  link(4, 0, 3);
  return g.filter((x): x is FadeGroup => !!x);
}
