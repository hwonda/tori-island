// Emote effects (keys 1–6), as in the original village:
//   0 wave 👋 · 1 laugh (squinting eyes, open mouth, giggling wobble) · 2 cry (drooping eyes,
//   frown, falling tears) · 3 party (confetti burst) · 4 heart · 5 fart (puffs from behind, a squash).
import * as THREE from "three";

export const EMOTES = ["👋", "😄", "😢", "🎉", "💗", "💨"] as const;
export const EMOTE_NAMES = ["인사", "웃음", "슬픔", "축하", "하트", "방귀"] as const;

const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
const POP_EMOJI = ["👋", "😆", "😭", "🎉", "", ""];

function sprite(c: HTMLCanvasElement, h: number, order = 11): THREE.Sprite {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.renderOrder = order;
  s.scale.set((h * c.width) / c.height, h, 1);
  return s;
}

function popCanvas(i: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  if (i === 4) {
    // drawn heart with an ink outline and a shine
    c.width = c.height = 200;
    const g = c.getContext("2d")!;
    g.lineJoin = "round";
    g.strokeStyle = "#3a3436";
    g.fillStyle = "#ff6b8b";
    g.lineWidth = 8;
    g.beginPath();
    g.moveTo(100, 170);
    g.bezierCurveTo(20, 115, 15, 55, 60, 45);
    g.bezierCurveTo(85, 40, 98, 58, 100, 70);
    g.bezierCurveTo(102, 58, 115, 40, 140, 45);
    g.bezierCurveTo(185, 55, 180, 115, 100, 170);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = "rgba(255,255,255,0.7)";
    g.beginPath();
    g.ellipse(68, 75, 14, 9, -0.6, 0, 7);
    g.fill();
    return c;
  }
  c.width = c.height = 220;
  const g = c.getContext("2d")!;
  g.font = `150px ${EMOJI_FONT}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(POP_EMOJI[i], 110, 118);
  return c;
}

let puffCanvas: HTMLCanvasElement | null = null;
function puff(): THREE.Sprite {
  if (!puffCanvas) {
    puffCanvas = document.createElement("canvas");
    puffCanvas.width = puffCanvas.height = 128;
    const g = puffCanvas.getContext("2d")!;
    g.fillStyle = "#d7e3a8";
    g.strokeStyle = "rgba(58,52,54,.55)";
    g.lineWidth = 5;
    g.beginPath();
    for (const [x, y, r] of [
      [50, 70, 30],
      [78, 58, 32],
      [72, 84, 26],
    ]) {
      g.moveTo(x + r, y);
      g.arc(x, y, r, 0, 7);
    }
    g.stroke();
    g.fill();
  }
  return sprite(puffCanvas, 1);
}

let tearTex: THREE.CanvasTexture | null = null;
function tear(): THREE.Sprite {
  if (!tearTex) {
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 96;
    const g = c.getContext("2d")!;
    g.fillStyle = "#6fb4ff";
    g.strokeStyle = "#3a6fb0";
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(32, 8);
    g.bezierCurveTo(52, 40, 58, 58, 58, 66);
    g.arc(32, 66, 26, 0, Math.PI);
    g.bezierCurveTo(6, 58, 12, 40, 32, 8);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = "rgba(255,255,255,.75)";
    g.beginPath();
    g.ellipse(24, 62, 6, 10, 0.3, 0, 7);
    g.fill();
    tearTex = new THREE.CanvasTexture(c);
    tearTex.colorSpace = THREE.SRGBColorSpace;
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tearTex, transparent: true, depthWrite: false }));
  s.renderOrder = 11;
  s.scale.set(0.1, 0.15, 1);
  return s;
}

const CONFETTI = ["#ff6b8b", "#ffd24a", "#6fc3ff", "#8be08b", "#c59bff", "#ff9f5a"];

interface Bit {
  s: THREE.Sprite;
  t: number;
  life: number;
  delay?: number;
  step: (b: Bit, k: number, dt: number) => void;
  parent: THREE.Object3D;
  ownMap?: boolean;
}

type FaceKind = "wave" | "laugh" | "cry" | "party" | "heart" | "fart";
/** The face each emote (1–6) makes, in key order. */
const FACE_OF: FaceKind[] = ["wave", "laugh", "cry", "party", "heart", "fart"];
/**
 * eye: [width, height] multiples of the resting eye · wink: only this eye (0 = its right, 1 = its left) changes ·
 * eyeUp: raise the eyes · mouth: [width, height] scale · frown: flip the smile · life: seconds held
 */
const FACES: Record<FaceKind, { eye: [number, number]; wink?: number; eyeUp?: number; mouth: [number, number]; frown?: boolean; life: number }> = {
  wave: { eye: [1.2, 0.22], wink: 1, mouth: [1.5, 1.5], life: 1.4 }, // a wink and a big smile
  laugh: { eye: [1.26, 0.3], eyeUp: 0.012, mouth: [1.6, 1.8], life: 1.8 }, // eyes squeezed shut, mouth wide
  cry: { eye: [1.3, 0.23], mouth: [1, 1], frown: true, life: 2.4 }, // drooping eyes, frown
  party: { eye: [1.3, 1.35], eyeUp: 0.01, mouth: [1.9, 2.6], life: 1.8 }, // wide eyes, mouth open in a cheer
  heart: { eye: [1.35, 0.26], eyeUp: 0.02, mouth: [1.2, 1.2], life: 2.0 }, // soft, happy closed eyes
  fart: { eye: [1.25, 0.16], eyeUp: -0.01, mouth: [0.55, 0.7], frown: true, life: 1.4 }, // eyes screwed shut, small tight mouth
};

interface Face {
  kind: FaceKind;
  t: number;
  life: number;
  tick: number;
  restore: () => void;
}

/** Runs one character's emote effects. `model` is passed on every call because it can be rebuilt. */
export class EmoteFx {
  /** squash amount; the avatar flattens its model by this and lets it spring back */
  squash = 0;
  /** extra side-to-side wobble (laughing) */
  wobble = 0;
  /** hide the emoji that pops up over the head (on stage); faces and effects still play */
  hidePop = false;
  private bits: Bit[] = [];
  private face: Face | null = null;
  private model: THREE.Object3D | null = null;

  constructor(private root: THREE.Object3D) {}

  /** an emote is reshaping the eyes and mouth right now */
  get faceBusy(): boolean {
    return this.face != null;
  }

  play(i: number, model: THREE.Object3D, popY: number): void {
    this.model = model;
    // one emote pop at a time
    this.bits = this.bits.filter((b) => {
      if (b.step !== rise) return true;
      this.drop(b);
      return false;
    });
    if (this.face) {
      this.face.restore();
      this.face = null;
    }
    this.faceFx(FACE_OF[i], model);
    if (i === 5) return this.fart();
    if (i === 3) this.confetti(1.35);
    const s = sprite(popCanvas(i), 0.72);
    s.position.y = popY;
    this.add({ s, t: 0, life: 2, step: rise, parent: this.root, ownMap: true }, popY);
    this.squash = 0.14;
  }

  private add(b: Bit, y0?: number): void {
    if (y0 != null) b.s.userData.y0 = y0;
    b.parent.add(b.s);
    this.bits.push(b);
  }

  private drop(b: Bit): void {
    b.s.removeFromParent();
    if (b.ownMap) b.s.material.map?.dispose();
    b.s.material.dispose();
  }

  private fart(): void {
    this.squash = 0.24;
    // behind the character: the avatar root turns with it, so "behind" is local −z
    for (let n = 0; n < 3; n++) {
      const o = (n - 1) * 0.95; // fan out behind and to the sides, so it shows from the front too
      const s = puff();
      s.scale.setScalar(0.01);
      s.position.set(0, 0.3, -0.5);
      s.visible = false;
      const dx = Math.sin(o);
      const dz = -Math.cos(o);
      const k = 0.62 + n * 0.1;
      this.add({
        s,
        t: 0,
        life: 1.3,
        delay: n * 0.09,
        parent: this.root,
        ownMap: true,
        step: (b, u) => {
          const p = 1 - (1 - u) ** 2;
          b.s.visible = true;
          b.s.position.set(dx * (0.5 + p * 0.8), 0.3 + p * 0.5, dz * (0.5 + p * 0.8));
          b.s.scale.setScalar(k * (0.4 + p * 0.9));
          b.s.material.opacity = u > 0.55 ? (1 - u) / 0.45 : 1;
        },
      });
    }
  }

  private confetti(y: number): void {
    for (let n = 0; n < 34; n++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ color: CONFETTI[n % CONFETTI.length], transparent: true, depthWrite: false }));
      s.renderOrder = 11;
      s.scale.set(0.1, 0.065, 1);
      s.position.set(0, y, 0);
      const a = Math.random() * Math.PI * 2;
      const r = 0.9 + Math.random() * 1.1;
      const v = new THREE.Vector3(Math.cos(a) * r, 2.2 + Math.random() * 1.6, Math.sin(a) * r);
      const spin = (Math.random() - 0.5) * 14;
      const life = 1.4 + Math.random() * 0.5;
      this.add({
        s,
        t: 0,
        life,
        parent: this.root,
        step: (b, _u, dt) => {
          v.y -= 4.2 * dt;
          v.multiplyScalar(1 - 1.6 * dt);
          b.s.position.addScaledVector(v, dt);
          b.s.material.rotation += spin * dt;
          b.s.scale.x = 0.1 * Math.abs(Math.cos(b.t * 9 + spin));
          b.s.material.opacity = Math.min(1, (life - b.t) / 0.4);
        },
      });
    }
  }

  /**
   * Reshape the face for an emote. Eye sizes are multiples of the resting eye, so the same
   * faces work for every character (round owl eyes included).
   */
  private faceFx(kind: FaceKind, model: THREE.Object3D): void {
    const eyes = model.children.filter((c) => c.name === "eye" || c.name === "owlEye").sort((a, b) => a.position.x - b.position.x);
    const shines = model.children.filter((c) => c.name === "shine");
    const mouth = model.children.find((c) => c.name === "mouth");
    const saved = eyes.map((e) => ({ e, s: e.scale.clone(), p: e.position.clone() }));
    const mouthScale = mouth?.scale.clone();
    const mouthRot = mouth?.rotation.z ?? 0;
    const F = FACES[kind];
    eyes.forEach((e, n) => {
      const [sx, sy] = F.wink != null && n !== F.wink ? [1, 1] : F.eye;
      e.scale.x *= sx;
      e.scale.y *= sy;
      e.position.y += F.eyeUp ?? 0;
    });
    // the white glint only belongs on an open eye
    const closed = F.eye[1] < 0.5 && F.wink == null;
    shines.forEach((sh) => (sh.visible = !closed));
    if (mouth) {
      mouth.scale.set(F.mouth[0], F.mouth[1], 1);
      if (F.frown) mouth.rotation.z = 0; // the smile turned upside down
    }
    this.face = {
      kind,
      t: 0,
      tick: kind === "cry" ? -1 : 0, // tears start right away
      life: F.life,
      restore: () => {
        saved.forEach(({ e, s, p }) => (e.scale.copy(s), e.position.copy(p)));
        shines.forEach((sh) => (sh.visible = true));
        if (mouth && mouthScale) {
          mouth.scale.copy(mouthScale);
          mouth.rotation.z = mouthRot;
        }
      },
    };
    this.eyesAt = saved.map(({ p }) => p.clone());
  }
  private eyesAt: THREE.Vector3[] = [];

  update(dt: number): void {
    this.squash += -this.squash * Math.min(1, dt * 9);
    this.wobble = 0;
    const f = this.face;
    if (f) {
      const before = f.t;
      f.t += dt;
      if (f.kind === "laugh") {
        if (Math.floor(f.t / 0.17) !== Math.floor(before / 0.17)) this.squash = 0.1;
        this.wobble = Math.sin(f.t * 11) * 0.08;
      } else if (f.kind === "party") {
        if (Math.floor(f.t / 0.3) !== Math.floor(before / 0.3)) this.squash = 0.08; // little hops of joy
      } else if (f.kind === "heart") {
        this.wobble = Math.sin(f.t * 5) * 0.05; // a slow happy sway
      } else if (f.kind === "cry") {
        if (Math.floor(f.t / 0.38) !== Math.floor(before / 0.38)) this.squash = 0.09;
        if (f.t - f.tick > 0.09 && this.model) {
          f.tick = f.t;
          for (const p of this.eyesAt) {
            const side = Math.sign(p.x) || 1;
            const s = tear();
            s.position.set(p.x + side * 0.03, p.y - 0.05, p.z + 0.04);
            const v = new THREE.Vector3(side * (0.45 + Math.random() * 0.25), 0.7, 0.25);
            this.add({
              s,
              t: 0,
              life: 0.7,
              parent: this.model,
              step: (b, u, dt2) => {
                v.y -= 3.2 * dt2;
                b.s.position.addScaledVector(v, dt2);
                b.s.material.opacity = 1 - u;
              },
            });
          }
        }
      }
      if (f.t >= f.life) {
        f.restore();
        this.face = null;
      }
    }
    if (!this.bits.length) return;
    this.bits = this.bits.filter((b) => {
      if (b.delay && b.delay > 0) {
        b.delay -= dt;
        return true;
      }
      b.t += dt;
      const u = b.t / b.life;
      if (u >= 1) {
        this.drop(b);
        return false;
      }
      b.step(b, u, dt);
      if (b.step === rise) b.s.visible = !this.hidePop;
      return true;
    });
  }

  dispose(): void {
    this.face?.restore();
    this.face = null;
    this.bits.forEach((b) => this.drop(b));
    this.bits = [];
  }
}

/** The emote pop: drifts up a little and fades at the end. */
function rise(b: Bit, u: number): void {
  b.s.position.y = (b.s.userData.y0 as number) + u * 0.35;
  b.s.material.opacity = u > 0.7 ? (1 - u) / 0.3 : 1;
}
