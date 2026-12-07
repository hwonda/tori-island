// Staff who live in a room (the librarian, the barista): a character model standing in one
// spot with a small idle loop. Not a network peer; just part of the place.
//
// The model's parts are baked into one mesh per material, except the pieces that move (arms,
// eyes), so a character costs a handful of draw calls instead of ~40.
import * as THREE from "three";
import { buildCharacter } from "./characters";
import { FONT_UI, INK } from "./kit";
import { dynamic, freezeStatic } from "./merge";

export interface Npc {
  root: THREE.Group;
  update(t: number, dt: number): void;
}

/** One idle beat: a pose held for a while. Offsets are in the model's space. */
export interface Beat {
  /** seconds in this pose, including easing in */
  hold: number;
  /** turn of the whole body (radians, + = to its left) */
  yaw?: number;
  /** lean forward */
  lean?: number;
  /** right / left arm offset [x, y, z] */
  armR?: [number, number, number];
  armL?: [number, number, number];
  /** small repeated motion of the right arm while in this beat: circles of this radius (wiping, stamping) */
  wiggle?: { r: number; hz: number; up?: boolean };
}

const ease = (k: number) => k * k * (3 - 2 * k);

function nameTag(text: string): THREE.Sprite {
  const c = document.createElement("canvas");
  const g = c.getContext("2d")!;
  g.font = `700 34px ${FONT_UI}`;
  const w = Math.ceil(g.measureText(text).width) + 40;
  c.width = w + 8;
  c.height = 60;
  g.font = `700 34px ${FONT_UI}`;
  g.fillStyle = "#2f5d8a";
  g.beginPath();
  g.roundRect(4, 4, w, 52, 26);
  g.fill();
  g.lineWidth = 4;
  g.strokeStyle = INK;
  g.stroke();
  g.fillStyle = "#ffffff";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 4 + w / 2, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
  const h = 0.3;
  s.scale.set((h * c.width) / c.height, h, 1);
  return s;
}

/**
 * @param dress adds clothes or props to the model (in its own space) before it is baked
 * @param beats the idle loop, played in order and repeated
 */
export function makeNpc(kind: string, x: number, z: number, ry: number, o: { tag?: string; dress?: (m: THREE.Group) => void; beats: Beat[]; y?: number }): Npc {
  const model = buildCharacter(kind, null, false);
  o.dress?.(model);
  const named = (n: string) => model.children.filter((c) => c.name === n);
  const arms = [...named("armL"), ...named("armR")];
  const eyes = [...named("eye"), ...named("owlEye")];
  const shines = named("shine");
  // bake everything else
  const tmp = new THREE.Scene();
  tmp.add(model);
  freezeStatic(tmp, [...arms, ...eyes, ...shines]);
  const body = new THREE.Group(); // breathing and turning happen here
  for (const c of [...tmp.children]) body.add(c);
  // only the biggest baked piece casts a shadow (a blob under the feet is all that shows)
  let big: THREE.Mesh | null = null;
  let most = 0;
  body.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const n = m.geometry.attributes.position.count;
    if (m.castShadow && n > most) {
      most = n;
      big = m;
    }
    m.castShadow = false;
  });
  if (big) (big as THREE.Mesh).castShadow = true;
  const root = dynamic(new THREE.Group());
  root.position.set(x, o.y ?? 0, z);
  root.rotation.y = ry;
  root.add(body);
  if (o.tag) {
    const t = nameTag(o.tag);
    t.position.y = 1.62;
    root.add(t);
  }
  const armR = named("armR")[0];
  const armL = named("armL")[0];
  const base = new Map(arms.map((a) => [a, a.position.clone()]));
  const eyeBase = eyes.map((e) => e.scale.y);

  // the loop: ease from the previous beat's pose into this one over 0.5 s, then hold
  const beats = o.beats;
  const total = beats.reduce((s, b) => s + b.hold, 0);
  const pose = (b: Beat) => ({ yaw: b.yaw ?? 0, lean: b.lean ?? 0, r: b.armR ?? [0, 0, 0], l: b.armL ?? [0, 0, 0] });
  let blinkAt = 2 + Math.random() * 3;
  const offset = Math.random() * total;
  const v = new THREE.Vector3();
  return {
    root,
    update(t) {
      const lt = (t + offset) % total;
      let acc = 0;
      let i = 0;
      while (i < beats.length - 1 && acc + beats[i].hold <= lt) acc += beats[i++].hold;
      const cur = beats[i];
      const prev = beats[(i + beats.length - 1) % beats.length];
      const k = ease(Math.min(1, (lt - acc) / 0.5));
      const a = pose(prev);
      const b = pose(cur);
      const mix = (p: number, q: number) => p + (q - p) * k;
      body.rotation.y = mix(a.yaw, b.yaw);
      body.rotation.x = mix(a.lean, b.lean);
      // breathing
      const br = Math.sin(t * ((Math.PI * 2) / 3.4)) * 0.012;
      body.scale.set(1 - br * 0.5, 1 + br, 1 - br * 0.5);
      if (armR) {
        v.set(mix(a.r[0], b.r[0]), mix(a.r[1], b.r[1]), mix(a.r[2], b.r[2]));
        const w = cur.wiggle;
        if (w) {
          // fades in with the beat and out over its last 0.4 s
          const fade = k * Math.min(1, (acc + cur.hold - lt) / 0.4);
          const ph = (lt - acc) * w.hz * Math.PI * 2;
          if (w.up) v.y += Math.max(0, Math.sin(ph)) * w.r * fade;
          else {
            v.x += Math.cos(ph) * w.r * fade;
            v.z += Math.sin(ph) * w.r * 0.6 * fade;
          }
        }
        armR.position.copy(base.get(armR)!).add(v);
      }
      if (armL) armL.position.copy(base.get(armL)!).add(v.set(mix(a.l[0], b.l[0]), mix(a.l[1], b.l[1]), mix(a.l[2], b.l[2])));
      // blink now and then
      if (t > blinkAt + 0.16) blinkAt = t + 2.5 + Math.random() * 3.5;
      const bk = t > blinkAt ? 0.15 : 1;
      eyes.forEach((e, j) => (e.scale.y = eyeBase[j] * bk));
      for (const s of shines) s.visible = bk > 0.5;
    },
  };
}
