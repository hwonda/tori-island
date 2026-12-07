// Character motion. One rig per avatar turns "what is happening" (walking, jumping, sitting,
// standing still) into poses: squash and stretch, lean, foot and arm arcs, and springs that
// make the tail and ears arrive late and settle after the body stops.
//
// Timing is in seconds, so it plays the same at any frame rate; the springs are stepped at a
// fixed 1/240 s. All tunable numbers are in TUNE.
import * as THREE from "three";

export const TUNE = {
  // --- jump (total ≈ 0.60 s until landing, then ≈ 0.35 s of settle)
  crouch: 0.09, // anticipation: time spent squashing down before leaving the ground
  crouchSquash: 0.2, // how flat the crouch gets (sy = 1 − this)
  air: 0.5, // time in the air
  jumpHeight: 0.9,
  launchKick: 7, // stretch velocity given at take-off (bigger = longer body on the way up)
  airStretch: 0.1, // stretch while moving fast vertically
  landKick: 8, // squash velocity on landing (sy dips to ≈ 0.76)
  // --- walk
  stride: 2.1, // walk-cycle radians per world unit travelled (ties foot speed to ground speed)
  bob: 0.05, // body rise per step
  stepSquash: 0.04, // body squash on each footfall
  lean: 0.11, // forward lean while walking (radians)
  roll: 0.065, // side-to-side roll per step
  footSwing: 0.1,
  footLift: 0.055,
  armSwing: 0.07,
  easeIn: 12, // how fast the walk blends in (1/s)
  easeOut: 7, // … and out: slower, so the stop has a settle
  // --- sit / stand
  stopKick: 3.2, // on stopping, the tail swings on past the body and the body rocks back
  sitKick: 6.5, // plop
  standKick: 5, // pop up
  // --- idle
  breath: 0.012,
  breathPeriod: 3.2,
  blinkEvery: [2.6, 6.0] as [number, number],
  // --- springs: frequency (Hz) and damping ratio (lower = more wobbles)
  squash: { f: 4.6, z: 0.34 },
  leanSpring: { f: 3.0, z: 0.55 },
  tail: { f: 2.5, z: 0.24 }, // heavy and loose: 2–3 visible swings
  tailYaw: { f: 2.2, z: 0.3 },
  ear: { f: 5.2, z: 0.3 }, // light and quick
  // --- studying while seated (see Study below)
  studyIn: 2.2, // how fast the study pose blends in after sitting (1/s); slow, so the plop settles first
  studyOut: 7, // … and out when standing up
  readLean: 0.17, // head tilted down toward the book
  writeLean: 0.14,
  typeLean: 0.1,
  pageEvery: [6, 10] as [number, number], // seconds between page turns
  pageTurn: 1.1, // one page turn, there and back
  writeBurst: [1.8, 3.2] as [number, number], // seconds of writing, then a pause
  writePause: [0.6, 1.4] as [number, number],
  scribbleHz: 3,
  typeBurst: [1.2, 3.0] as [number, number],
  typePause: [0.8, 2.0] as [number, number],
  tapHz: 4.2, // each hand; slow enough to read clearly at the 20 fps seated frame cap
  lookEvery: [9, 14] as [number, number], // resting: a slow look around now and then
};

/**
 * What a seated character is doing: reading (book), writing (notebook), typing (laptop),
 * or resting (a seat without a desk: bench, log, cushion).
 */
export type Study = "read" | "write" | "type" | "rest" | Workout;
/** Gym equipment: treadmill, exercise bike, weight bench, yoga mat. */
export type Workout = "run" | "bike" | "press" | "yoga";

/** The motion for a seat: by the study mode when there is a desk, otherwise resting. */
export function studyMotion(mode: string | null | undefined, seat: { desk?: unknown; act?: Workout }): Study {
  if (seat.act) return seat.act;
  if (!seat.desk || mode === "rest") return "rest";
  if (mode === "pc" || mode === "laptop") return "type";
  if (mode === "note" || mode === "write" || mode === "pen") return "write";
  return "read";
}

const smooth = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
const rand = (r: [number, number]) => r[0] + Math.random() * (r[1] - r[0]);

/** Damped spring toward a target. */
class Spring {
  x = 0;
  v = 0;
  constructor(private p: { f: number; z: number }) {}
  step(target: number, h: number): void {
    const w = this.p.f * Math.PI * 2;
    this.v += (w * w * (target - this.x) - 2 * this.p.z * w * this.v) * h;
    this.x += this.v * h;
  }
}

const H = 1 / 240;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

interface Base {
  o: THREE.Object3D;
  p: THREE.Vector3;
  s: THREE.Vector3;
}

export class Rig {
  private model!: THREE.Object3D;
  private feet: Base[] = [];
  private arms: Base[] = [];
  private eyes: Base[] = [];
  private shines: Base[] = [];
  private tail: THREE.Object3D | null = null;
  private ears: THREE.Object3D[] = [];

  private sq = new Spring(TUNE.squash); // + stretch, − squash
  private lean = new Spring(TUNE.leanSpring);
  private tailX = new Spring(TUNE.tail);
  private tailY = new Spring(TUNE.tailYaw);
  private earX = new Spring(TUNE.ear);
  private acc = 0;

  private walk = 0; // 0..1 blend
  private phase = 0;
  private jumpT = -1;
  private wasSeated = false;
  private wasWalking = false;
  private lastPos = new THREE.Vector3();
  private lastYaw = 0;
  private fresh = true;
  private clock = Math.random() * 10;
  private blinkAt = 2 + Math.random() * 3;
  private blinkT = -1;
  private blinkTwice = false;

  /** set by the avatar while seated; null when standing */
  study: Study | null = null;
  private sw = 0; // study pose blend 0..1
  private doing: Study = "rest"; // the pose blending in or out
  private sNext = 0; // when the next action (page turn, burst, look) starts
  private sAt = -1; // when the current action started (-1: none)
  private sLen = 0; // its length
  private sSide = 1;
  private sKicked = false;
  private spin = 0; // pedal angle
  /**
   * Where the book / notebook / laptop lies, relative to the avatar's root (x right… as the
   * character sees it: +z is in front). The hands go ON it, even if that pulls them off the body.
   */
  desk: THREE.Vector3 | null = null;
  /**
   * Seated pose for this frame. `l`/`r` are hand offsets from the resting place (abs 0), or the
   * place the hands should be: in the root's space (abs 1: on the desk, on the handlebar) or in
   * the body's own space (abs 2: moves with the body). `fl`/`fr` move the feet.
   */
  private st = { lean: 0, yaw: 0, eye: 0, roll: 0, y: 0, stretch: 0, abs: 0, l: new THREE.Vector3(), r: new THREE.Vector3(), fl: new THREE.Vector3(), fr: new THREE.Vector3() };
  /** things held while doing something: a pencil (writing), a barbell (bench) */
  private pen: THREE.Object3D | null = null;
  private bar: THREE.Object3D | null = null;
  private inv = new THREE.Matrix4();
  private tmp = new THREE.Vector3();

  constructor(model: THREE.Object3D) {
    this.bind(model);
  }

  /** Attach to a (re)built model. Spring state carries over. */
  bind(model: THREE.Object3D): void {
    this.model = model;
    const base = (o: THREE.Object3D): Base => ({ o, p: o.position.clone(), s: o.scale.clone() });
    const named = (n: string) => model.children.filter((c) => c.name === n);
    this.feet = [...named("footL"), ...named("footR")].map(base);
    this.arms = [...named("armL"), ...named("armR")].map(base);
    this.eyes = [...named("eye"), ...named("owlEye")].map(base);
    this.shines = named("shine").map(base);
    this.tail = named("tail")[0] ?? null;
    this.ears = named("ear");
    const part = (geo: THREE.BufferGeometry, color: string, parent: THREE.Object3D) => {
      const o = new THREE.Mesh(geo, new THREE.MeshToonMaterial({ color }));
      parent.add(o);
      return o;
    };
    // pencil: yellow shaft, dark tip, held tilted in the writing hand
    this.pen = new THREE.Group();
    part(new THREE.CylinderGeometry(0.02, 0.02, 0.26, 6), "#f2c230", this.pen).position.y = 0.15;
    part(new THREE.ConeGeometry(0.02, 0.05, 6), "#2f2b33", this.pen).rotation.x = Math.PI;
    part(new THREE.CylinderGeometry(0.021, 0.021, 0.035, 6), "#e8788a", this.pen).position.y = 0.29;
    this.pen.rotation.set(-0.45, 0, -0.5); // leaning back toward the writer and out to the side
    // barbell
    this.bar = new THREE.Group();
    part(new THREE.CylinderGeometry(0.02, 0.02, 1.8, 8), "#c9ccd2", this.bar).rotation.z = Math.PI / 2;
    for (const sd of [-1, 1]) {
      const pl = part(new THREE.CylinderGeometry(0.2, 0.2, 0.1, 16), "#2f2b33", this.bar);
      pl.rotation.z = Math.PI / 2;
      pl.position.x = sd * 0.8;
    }
    this.pen.visible = this.bar.visible = false;
    model.add(this.pen, this.bar);
  }

  get jumping(): boolean {
    return this.jumpT >= 0;
  }

  jump(): void {
    if (this.jumpT < 0) this.jumpT = 0;
  }

  /** Eyes back to open (before an emote reshapes them). */
  openEyes(): void {
    this.blinkT = -1;
    for (const e of this.eyes) e.o.scale.copy(e.s);
    for (const s of this.shines) s.o.visible = true;
  }

  /**
   * @param root   the avatar's root (its world position and facing drive the walk and the tail)
   * @param moving walking right now
   * @param seated sitting
   * @param calm   no blinking (asleep, or an emote owns the face)
   * @param extra  extra squash from emotes (0..1)
   */
  update(dt: number, root: THREE.Object3D, moving: boolean, seated: boolean, calm: boolean, extra: number): void {
    const m = this.model;
    this.clock += dt;

    // ---- how fast are we really going (ground speed drives the feet, so they don't slide)
    const pos = root.position;
    if (this.fresh) {
      this.lastPos.copy(pos);
      this.lastYaw = root.rotation.y;
      this.fresh = false;
    }
    const speed = dt > 0 ? Math.hypot(pos.x - this.lastPos.x, pos.z - this.lastPos.z) / dt : 0;
    let dy = root.rotation.y - this.lastYaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const yawRate = dt > 0 ? clamp(dy / dt, -12, 12) : 0;
    this.lastPos.copy(pos);
    this.lastYaw = root.rotation.y;

    // ---- walk blend: quick in, slower out
    // on a treadmill the legs run although the character stays where it is
    const jog = seated && this.study === "run";
    const want = (moving && !seated) || jog ? 1 : 0;
    this.walk += (want - this.walk) * Math.min(1, dt * (want ? TUNE.easeIn : TUNE.easeOut));
    if (this.walk < 0.002) this.walk = 0;
    if (!want && this.wasWalking && this.walk > 0.5) {
      this.tailX.v += TUNE.stopKick; // momentum carries the tail and ears forward
      this.earX.v += TUNE.stopKick * 1.4;
      this.lean.v -= 0.9; // a small rock back onto the heels
      this.sq.v -= 1.6;
    }
    this.wasWalking = !!want;
    if (want) this.phase += (jog ? 5.5 : clamp(speed, 2.5, 9)) * TUNE.stride * dt;
    const w = this.walk;
    const ph = this.phase;

    // ---- sit down / stand up: a plop and a pop
    if (seated !== this.wasSeated) {
      this.wasSeated = seated;
      if (seated) {
        this.sq.v -= TUNE.sitKick;
        this.tailX.v += 3;
        this.earX.v += 5;
      } else {
        this.sq.v += TUNE.standKick;
        this.earX.v -= 4;
      }
    }

    // ---- jump: crouch (anticipation) → stretch off the ground → arc → squash on landing → settle
    let y = 0;
    let vy = 0; // vertical speed, −1..1 of take-off speed
    let sqTarget = 0;
    let airborne = false;
    if (this.jumpT >= 0) {
      const before = this.jumpT;
      this.jumpT += dt;
      const t = this.jumpT;
      if (t < TUNE.crouch) {
        // ease-out into the crouch: fast at first, holding at the bottom
        const k = t / TUNE.crouch;
        sqTarget = -TUNE.crouchSquash * (1 - (1 - k) ** 2);
        this.sq.x = sqTarget;
        this.sq.v = 0;
      } else {
        if (before < TUNE.crouch) {
          this.sq.v = TUNE.launchKick; // release
          this.tailX.v -= 5; // tail and ears get left behind
          this.earX.v -= 7;
        }
        const u = (t - TUNE.crouch) / TUNE.air;
        if (u < 1) {
          airborne = true;
          y = 4 * TUNE.jumpHeight * u * (1 - u); // gravity arc: slow at the top, fast at both ends
          vy = 1 - 2 * u;
          sqTarget = TUNE.airStretch * Math.abs(vy) - 0.03 * (1 - Math.abs(vy)); // long when fast, round at the apex
        } else {
          this.jumpT = -1;
          this.sq.v = -TUNE.landKick; // impact
          this.tailX.v += 6; // … and everything loose keeps going down
          this.earX.v += 9;
        }
      }
    }

    // ---- springs at a fixed step
    const breathing = !airborne && w < 0.05;
    this.studyPose(dt, seated);
    const leanTarget = TUNE.lean * w - (airborne ? 0.06 * vy : 0) + this.st.lean;
    const tailTarget = -0.24 * w + (airborne ? -0.32 * vy : 0) + (seated ? 0.1 : 0);
    const earTarget = -0.2 * w + (airborne ? -0.3 * vy : 0);
    const tailYawTarget = clamp(-yawRate * 0.07, -0.6, 0.6);
    this.acc = Math.min(this.acc + dt, 0.1);
    while (this.acc >= H) {
      this.acc -= H;
      if (!(this.jumpT >= 0 && this.jumpT < TUNE.crouch)) this.sq.step(sqTarget, H);
      this.lean.step(leanTarget, H);
      this.tailX.step(tailTarget, H);
      this.tailY.step(tailYawTarget, H);
      this.earX.step(earTarget, H);
    }

    // ---- body: squash and stretch keeps its volume (sx·sy·sz ≈ 1); feet stay on the ground
    const step = Math.cos(2 * ph); // +1 at each footfall
    const breath = breathing ? Math.sin((this.clock / (seated ? TUNE.breathPeriod * 1.25 : TUNE.breathPeriod)) * Math.PI * 2) * TUNE.breath : 0;
    const sy = clamp((1 + this.sq.x - TUNE.stepSquash * step * w + breath + this.st.stretch) * (1 - extra), 0.55, 1.45);
    const sxz = 1 / Math.sqrt(sy);
    m.scale.set(sxz, sy, sxz);
    m.position.y = y + Math.abs(Math.sin(ph)) * TUNE.bob * w + this.st.y;
    m.rotation.x = this.lean.x;
    m.rotation.z = Math.sin(ph) * TUNE.roll * w + this.st.roll;
    m.rotation.y = this.st.yaw;

    // ---- feet: each swings forward in an arc (lifted on the way forward, planted on the way back)
    this.feet.forEach((f, i) => {
      const p = ph + (i ? Math.PI : 0);
      const fo = f.o.name === "footR" ? this.st.fr : this.st.fl;
      f.o.position.z = f.p.z + Math.sin(p) * TUNE.footSwing * w + fo.z;
      f.o.position.y = f.p.y + Math.max(0, Math.cos(p)) * TUNE.footLift * w + (airborne ? 0.05 * (1 - Math.abs(vy)) : 0) + fo.y;
    });
    // ---- arms: opposite to the feet; in the air they lag behind the body
    this.arms.forEach((a, i) => {
      const p = ph + (i ? 0 : Math.PI);
      const so = a.o.name === "armR" ? this.st.r : this.st.l;
      const abs = this.st.abs;
      a.o.position.x = a.p.x + (abs ? 0 : so.x);
      a.o.position.z = a.p.z + Math.sin(p) * TUNE.armSwing * w + (abs ? 0 : so.z);
      a.o.position.y = a.p.y + Math.max(0, Math.sin(p)) * 0.025 * w + (airborne ? -0.07 * vy : 0) + breath * 0.6 + (abs ? 0 : so.y);
      if (abs) {
        // the hand goes to a place (on the notebook, the keys, the handlebar), wherever the body is
        const to = this.tmp.copy(so);
        if (abs === 1) {
          m.updateMatrix();
          to.applyMatrix4(this.inv.copy(m.matrix).invert());
        }
        a.o.position.lerp(to, this.sw);
      }
    });
    // ---- things in the hands
    const armR = this.arms.find((a) => a.o.name === "armR");
    const armL = this.arms.find((a) => a.o.name === "armL");
    if (this.pen) {
      this.pen.visible = this.doing === "write" && this.sw > 0.6 && !!armR && !!this.st.abs;
      if (this.pen.visible) this.pen.position.copy(armR!.o.position).add(this.tmp.set(-0.07, -0.09, 0.03));
    }
    if (this.bar) {
      this.bar.visible = this.doing === "press" && this.sw > 0.5 && !!armR && !!armL;
      if (this.bar.visible) this.bar.position.copy(armR!.o.position).add(armL!.o.position).multiplyScalar(0.5).add(this.tmp.set(0, 0, 0.07));
    }

    // ---- follow-through
    if (this.tail) {
      this.tail.rotation.x = clamp(this.tailX.x + Math.sin(2 * ph + 0.9) * 0.05 * w, -0.9, 0.7);
      this.tail.rotation.y = this.tailY.x;
    }
    this.ears.forEach((e, i) => {
      e.rotation.x = clamp(this.earX.x, -0.7, 0.7);
      e.rotation.z = (i ? 1 : -1) * clamp(this.earX.x, -0.5, 0.5) * 0.35; // splay a little as they flop
    });

    // ---- eyes glance down at the desk while studying
    if (!calm) {
      for (const e of this.eyes) e.o.position.y = e.p.y + this.st.eye;
      for (const s of this.shines) s.o.position.y = s.p.y + this.st.eye;
    }

    // ---- blink: shut fast, open a little slower; sometimes twice
    if (calm) {
      if (this.blinkT >= 0) this.openEyes();
    } else if (this.blinkT < 0) {
      if (this.clock > this.blinkAt) {
        this.blinkT = 0;
        this.blinkTwice = Math.random() < 0.2;
      }
    } else {
      this.blinkT += dt;
      const t = this.blinkT;
      const k = t < 0.05 ? 1 - t / 0.05 : t < 0.08 ? 0 : Math.min(1, ((t - 0.08) / 0.09) ** 2);
      for (const e of this.eyes) e.o.scale.y = e.s.y * (0.12 + 0.88 * k);
      for (const s of this.shines) s.o.visible = k > 0.6;
      if (t >= 0.17) {
        this.openEyes();
        const [a, b] = TUNE.blinkEvery;
        this.blinkAt = this.clock + (this.blinkTwice ? 0.12 : a + Math.random() * (b - a));
        this.blinkTwice = false;
      }
    }
  }

  /**
   * Seated study motion, as offsets in `st` (lean, body yaw, eye height, arm offsets), already
   * scaled by the blend. Every action is timed in seconds from `clock`, eased in and out, with a
   * hold between actions, so it reads the same at the 20 fps seated cap as at 60.
   */
  private studyPose(dt: number, seated: boolean): void {
    const st = this.st;
    let want = seated && this.study ? 1 : 0;
    if (want && this.study !== this.doing) {
      // a different pose (just sat down, or switched book ↔ laptop): put the old one down first,
      // then start the new one from rest and schedule its first action
      if (this.sw > 0.03) want = 0;
      else {
        this.doing = this.study!;
        this.sAt = -1;
        this.sNext = this.clock + 1.2 + Math.random();
      }
    }
    this.sw += (want - this.sw) * (1 - Math.exp(-dt * (want ? TUNE.studyIn : TUNE.studyOut)));
    if (this.sw < 0.002) this.sw = 0;
    st.lean = st.yaw = st.eye = st.roll = st.y = st.stretch = 0;
    st.abs = 0;
    st.l.set(0, 0, 0);
    st.r.set(0, 0, 0);
    st.fl.set(0, 0, 0);
    st.fr.set(0, 0, 0);
    if (this.sw === 0) return;
    const D = this.desk;
    const t = this.clock;
    // the current action: 0 → 1 over its length; starts at sNext, then a hold until the next one
    if (this.sAt < 0 && t >= this.sNext) {
      this.sAt = t;
      this.sKicked = false;
      this.sSide = Math.random() < 0.5 ? -1 : 1;
      const d = this.doing;
      this.sLen = d === "read" ? TUNE.pageTurn : d === "write" ? rand(TUNE.writeBurst) : d === "type" ? rand(TUNE.typeBurst) : 4.2;
    }
    const u = this.sAt >= 0 ? (t - this.sAt) / this.sLen : -1;
    if (u >= 1) {
      this.sAt = -1;
      const d = this.doing;
      this.sNext = t + (d === "read" ? rand(TUNE.pageEvery) : d === "write" ? rand(TUNE.writePause) : d === "type" ? rand(TUNE.typePause) : rand(TUNE.lookEvery));
    }
    const on = u >= 0 && u < 1;
    // how far into / out of an action (eased over its first and last 0.25 s): blends the busy motion
    const env = on ? smooth(Math.min((t - this.sAt) / 0.25, (this.sAt + this.sLen - t) / 0.25)) : 0;

    switch (this.doing) {
      case "read": {
        // both hands hold the book; the head reads down the page in a slow nod
        st.lean = TUNE.readLean + Math.sin((t / 6.5) * Math.PI * 2) * 0.015;
        st.eye = -0.014;
        if (D) {
          // a hand on each edge of the open book
          st.abs = 1;
          st.l.set(D.x - 0.27, D.y + 0.07, D.z - 0.03);
          st.r.set(D.x + 0.27, D.y + 0.07, D.z - 0.03);
          // the left hand follows the lines down the page with a finger, slowly, then jumps back up
          const line = (t / 5) % 1;
          st.l.x += 0.12;
          st.l.z += 0.09 - 0.16 * line;
        } else {
          st.l.set(0.06, 0.02, 0.2);
          st.r.set(-0.06, 0.02, 0.2);
        }
        if (on) {
          // page turn: the right hand lifts and sweeps across in an arc, then comes back
          const k = u < 0.5 ? smooth(u / 0.5) : 1 - smooth((u - 0.5) / 0.5);
          st.r.x += (D ? -0.3 : -0.2) * k;
          st.r.y += (D ? 0.14 : 0.09) * Math.sin(Math.PI * k);
          st.r.z += 0.04 * k;
          // the head follows the page a beat later
          const kh = smooth(Math.min(1, Math.max(0, (u - 0.12) / 0.45))) * (1 - smooth(Math.max(0, (u - 0.62) / 0.38)));
          st.yaw = -0.09 * kh;
          st.lean -= 0.02 * kh;
          if (!this.sKicked && u > 0.5) {
            this.sKicked = true;
            this.earX.v += 1.6; // the ears flop as the page lands
          }
        }
        break;
      }
      case "write": {
        // the writing hand on the page, the other holding it flat
        st.lean = TUNE.writeLean - 0.025 * (1 - env);
        st.eye = -0.014;
        if (D) {
          // left hand flat on the left page, right hand with the pencil on the right page
          st.abs = 1;
          st.l.set(D.x - 0.2, D.y + 0.06, D.z + 0.02);
          st.r.set(D.x + 0.13, D.y + 0.12, D.z - 0.02);
          // pencil up (thinking) between bursts
          st.r.y += 0.07 * (1 - env);
          st.r.z -= 0.05 * (1 - env);
        } else {
          st.l.set(0.07, -0.03, 0.18);
          st.r.set(-0.08, -0.02, 0.24);
        }
        if (on) {
          const ph = (t - this.sAt) * TUNE.scribbleHz * Math.PI * 2;
          // small loops (pen lifts between letters), drifting along the line
          const along = (t - this.sAt) / this.sLen;
          st.r.x += (Math.sin(ph) * 0.012 + (along - 0.5) * (D ? 0.14 : 0.09)) * env;
          st.r.y += Math.abs(Math.sin(ph * 0.5)) * 0.01 * env;
          st.r.z += Math.cos(ph) * 0.006 * env;
          // the head bobs a little behind the hand
          st.lean += Math.sin(ph * 0.5 - 0.8) * 0.01 * env;
          if (!this.sKicked && u > 0.9) {
            this.sKicked = true;
            this.earX.v += 0.9;
          }
        }
        break;
      }
      case "type": {
        // both hands on the keys, eyes on the screen
        st.lean = TUNE.typeLean - 0.035 * (1 - env);
        st.eye = -0.008;
        if (D) {
          // both hands over the keyboard
          st.abs = 1;
          st.l.set(D.x - 0.12, D.y + 0.085, D.z - 0.05);
          st.r.set(D.x + 0.12, D.y + 0.085, D.z - 0.05);
        } else {
          st.l.set(0.07, -0.01, 0.22);
          st.r.set(-0.07, -0.01, 0.22);
        }
        if (on) {
          // alternate taps; each hand presses down quickly and lifts slower
          const ph = (t - this.sAt) * TUNE.tapHz;
          const tap = (p: number) => {
            const f = p - Math.floor(p);
            return f < 0.3 ? smooth(f / 0.3) : 1 - smooth((f - 0.3) / 0.7);
          };
          st.l.y -= 0.03 * tap(ph) * env;
          st.r.y -= 0.03 * tap(ph + 0.5) * env;
          // the hands wander over the keys
          st.l.x += Math.sin(ph * 0.9) * 0.03 * env;
          st.r.x += Math.sin(ph * 0.7 + 2) * 0.03 * env;
          st.lean += Math.sin(ph * Math.PI * 0.6) * 0.006 * env;
        }
        // thinking between bursts: one hand comes back a little
        st.l.z -= 0.05 * (1 - env);
        if (D) st.l.y += 0.04 * (1 - env);
        break;
      }
      case "run": {
        // treadmill: the legs run (walk cycle, see update); lean into it, pump the arms
        st.lean = 0.07;
        const p = this.phase;
        st.abs = 2;
        st.l.set(-0.5, 0.52 + Math.sin(p + Math.PI) * 0.07, 0.12 + Math.sin(p + Math.PI) * 0.2);
        st.r.set(0.5, 0.52 + Math.sin(p) * 0.07, 0.12 + Math.sin(p) * 0.2);
        st.fl.set(0, Math.max(0, Math.cos(p)) * 0.07, Math.sin(p) * 0.1);
        st.fr.set(0, Math.max(0, Math.cos(p + Math.PI)) * 0.07, Math.sin(p + Math.PI) * 0.1);
        break;
      }
      case "bike": {
        // pedalling: the feet go round, opposite each other; hands on the handlebar; a push every few seconds
        const sprint = 1 + 0.5 * smooth(Math.max(0, Math.sin((t / 9) * Math.PI * 2) * 2 - 1));
        this.spin += dt * Math.PI * 2 * 1.25 * sprint;
        const p = this.spin;
        st.lean = 0.2 + 0.05 * (sprint - 1) * 2;
        st.abs = 1;
        st.l.set(-0.24, 0.36, 0.62);
        st.r.set(0.24, 0.36, 0.62);
        st.fl.set(0, Math.sin(p) * 0.085, Math.cos(p) * 0.1);
        st.fr.set(0, Math.sin(p + Math.PI) * 0.085, Math.cos(p + Math.PI) * 0.1);
        st.roll = Math.sin(p) * 0.045;
        st.y = Math.abs(Math.sin(p)) * 0.014;
        st.eye = -0.006;
        break;
      }
      case "press": {
        // bench press, lying on the back (the body's "up" points along the bench, its front at the
        // ceiling): push the bar up fast, hold, lower it slowly to the chest, breathe; 3.2 s a rep
        const c = (t % 3.2) / 3.2;
        const k = c < 0.16 ? smooth(c / 0.16) : c < 0.3 ? 1 : c < 0.7 ? 1 - smooth((c - 0.3) / 0.4) : 0;
        st.abs = 2;
        st.lean = -Math.PI / 2;
        st.y = 0.45; // the back rests on the bench
        // in the body's own space z is now "up": from just above the chest to arms straight
        const up = 0.56 + 0.5 * k;
        st.l.set(-0.4, 0.78, up);
        st.r.set(0.4, 0.78, up);
        st.stretch = -0.03 * (1 - k); // braced under the weight at the bottom
        // the feet push against the floor end of the bench
        st.fl.set(0, 0, 0.03 * k);
        st.fr.set(0, 0, 0.03 * k);
        break;
      }
      case "yoga": {
        // arms up, a slow bend to one side, back through the middle, then the other side; 10 s
        const c = (t % 10) / 10;
        const seg = (a: number, b: number) => smooth(clamp((c - a) / (b - a), 0, 1));
        const side = seg(0.08, 0.26) - seg(0.38, 0.56) - (seg(0.56, 0.74) - seg(0.86, 1));
        st.roll = 0.17 * side;
        st.abs = 2;
        // arms in a wide V over the head; the far arm reaches over as the body bends
        st.l.set(-0.5 + 0.22 * Math.max(0, side), 1.12 + 0.1 * Math.max(0, side), 0.06);
        st.r.set(0.5 + 0.22 * Math.min(0, side), 1.12 - 0.1 * Math.min(0, side), 0.06);
        st.stretch = 0.05 * (1 - Math.abs(side)) + Math.sin((t / 5) * Math.PI * 2) * 0.012; // deep, slow breaths
        st.lean = -0.03;
        break;
      }
      default: {
        // resting: hands in the lap, leaning back a touch; now and then a slow look around
        st.lean = -0.03;
        st.l.set(0.04, -0.04, 0.1);
        st.r.set(-0.04, -0.04, 0.1);
        if (on) {
          const k = u < 0.3 ? smooth(u / 0.3) : u < 0.7 ? 1 : 1 - smooth((u - 0.7) / 0.3);
          st.yaw = 0.22 * this.sSide * k;
          if (!this.sKicked && u > 0.3) {
            this.sKicked = true;
            this.earX.v += 1.2;
          }
        }
      }
    }
    const k = this.sw;
    st.lean *= k;
    st.yaw *= k;
    st.eye *= k;
    st.roll *= k;
    st.y *= k;
    st.stretch *= k;
    st.fl.multiplyScalar(k);
    st.fr.multiplyScalar(k);
    if (!st.abs) {
      st.l.multiplyScalar(k);
      st.r.multiplyScalar(k);
    }
  }
}
