// A character in the world: model, name tag, speech bubble, emote pop, walking bob,
// smoothing toward network positions for other people.
import * as THREE from "three";
import type { Profile } from "../../shared/protocol";
import { buildCharacter } from "./characters";
import { EmoteFx } from "./emotes";
import { FONT_UI, INK } from "./kit";
import { Rig, type Study } from "./rig";

export { EMOTES, EMOTE_NAMES } from "./emotes";

function spriteFrom(canvas: HTMLCanvasElement, height: number): THREE.Sprite {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.renderOrder = 20;
  s.scale.set((height * canvas.width) / canvas.height, height, 1);
  return s;
}

function tagCanvas(name: string, job: string, me: boolean): HTMLCanvasElement {
  const c = document.createElement("canvas");
  const g = c.getContext("2d")!;
  const font = `700 38px ${FONT_UI}`;
  g.font = font;
  const jobText = job ? `[${job}] ` : "";
  const w = Math.ceil(g.measureText(jobText + name).width) + (me ? 70 : 44);
  c.width = w + 12;
  c.height = 70;
  g.font = font;
  g.beginPath();
  g.roundRect(6, 6, w, 58, 29);
  g.fillStyle = me ? "#fff3c8" : "#fffdf7";
  g.fill();
  g.lineWidth = 4;
  g.strokeStyle = me ? "#c8643b" : INK;
  g.stroke();
  g.textBaseline = "middle";
  let x = 6 + (me ? 48 : 22);
  if (me) {
    g.fillStyle = "#c8643b";
    g.font = `700 30px ${FONT_UI}`;
    g.fillText("★", 22, 37);
    g.font = font;
  }
  if (jobText) {
    g.fillStyle = "#2e6fb0";
    g.fillText(jobText, x, 37);
    x += g.measureText(jobText).width;
  }
  g.fillStyle = INK;
  g.fillText(name, x, 37);
  return c;
}

function bubbleCanvas(text: string): HTMLCanvasElement {
  const c = document.createElement("canvas");
  const g = c.getContext("2d")!;
  const font = `600 36px ${FONT_UI}`;
  g.font = font;
  // wrap to at most 3 lines of ~16 characters
  const lines: string[] = [];
  let cur = "";
  for (const ch of [...text]) {
    if (g.measureText(cur + ch).width > 420) {
      lines.push(cur);
      cur = "";
    }
    cur += ch;
  }
  if (cur) lines.push(cur);
  const shown = lines.slice(0, 3);
  if (lines.length > 3) shown[2] = shown[2].slice(0, -1) + "…";
  const w = Math.max(...shown.map((l) => g.measureText(l).width)) + 48;
  const h = shown.length * 46 + 30;
  c.width = w + 12;
  c.height = h + 30;
  g.font = font;
  g.beginPath();
  g.roundRect(6, 6, w, h, 26);
  g.moveTo(c.width / 2 - 14, h + 6);
  g.lineTo(c.width / 2, h + 26);
  g.lineTo(c.width / 2 + 14, h + 6);
  g.fillStyle = "#ffffff";
  g.fill();
  g.lineWidth = 4;
  g.strokeStyle = INK;
  g.stroke();
  // hide the stroke between bubble and tail
  g.fillRect(c.width / 2 - 12, h + 2, 24, 6);
  g.fillStyle = INK;
  g.textAlign = "center";
  g.textBaseline = "middle";
  shown.forEach((l, i) => g.fillText(l, c.width / 2, 6 + 15 + 23 + i * 46));
  return c;
}

export class Avatar {
  readonly root = new THREE.Group();
  private model: THREE.Group;
  private tag: THREE.Sprite | null = null;
  private bubble: THREE.Sprite | null = null;
  private bubbleUntil = 0;
  private fx = new EmoteFx(this.root);
  private rig: Rig;
  private target: THREE.Vector3 | null = null;
  private targetRy = 0;
  profile: Profile;
  moving = false;
  seated = false;
  /** what this person does while seated (by study mode and whether the seat has a desk) */
  study: Study | null = null;
  away = false;
  showTag = true;

  constructor(
    profile: Profile,
    readonly me = false,
  ) {
    this.profile = profile;
    this.model = buildCharacter(profile.kind, profile.band, false);
    this.rig = new Rig(this.model);
    this.root.add(this.model);
    this.refreshTag();
  }

  setProfile(p: Profile): void {
    this.profile = p;
    this.rebuild();
    this.refreshTag();
  }

  setAway(away: boolean): void {
    if (this.away === away) return;
    this.away = away;
    this.rebuild();
  }

  private rebuild(): void {
    this.fx.dispose();
    this.root.remove(this.model);
    this.model = buildCharacter(this.profile.kind, this.profile.band, this.away);
    this.rig.bind(this.model);
    this.root.add(this.model);
  }

  refreshTag(): void {
    if (this.tag) {
      this.root.remove(this.tag);
      this.tag.material.map?.dispose();
      this.tag.material.dispose();
    }
    this.tag = spriteFrom(tagCanvas(this.profile.name, this.profile.job, this.me), 0.36);
    this.tag.position.y = 1.75;
    this.tag.visible = !this.bare && this.showTag;
    this.root.add(this.tag);
  }

  setTagVisible(v: boolean): void {
    this.showTag = v;
    if (this.tag) this.tag.visible = !this.bare && (v || this.me);
  }

  private bare = false;
  /** Bare: nothing floats over the character (no name tag, speech bubble or emote pop). */
  setBare(b: boolean): void {
    if (this.bare === b) return;
    this.bare = b;
    this.fx.hidePop = b;
    if (this.tag) this.tag.visible = !b && (this.showTag || this.me);
    if (this.bubble) this.bubble.visible = !b;
  }

  say(text: string, ms = 6000): void {
    this.clearBubble();
    const c = bubbleCanvas(text);
    // keep text the same size whatever the number of lines
    this.bubble = spriteFrom(c, c.height * 0.0058);
    this.bubble.position.y = 2.05 + this.bubble.scale.y / 2;
    this.bubble.visible = !this.bare;
    this.root.add(this.bubble);
    this.bubbleUntil = performance.now() + ms;
  }

  private clearBubble(): void {
    if (!this.bubble) return;
    this.root.remove(this.bubble);
    this.bubble.material.map?.dispose();
    this.bubble.material.dispose();
    this.bubble = null;
  }

  emote(i: number): void {
    if (i < 0 || i > 5) return;
    // above the name tag, or above the speech bubble when one is showing
    const y = this.bubble ? this.bubble.position.y + this.bubble.scale.y / 2 + 0.3 : 1.75 + 0.42;
    this.rig.openEyes(); // a blink in progress must not be mistaken for the resting face
    this.fx.play(i, this.model, y);
  }

  jump(): void {
    if (!this.seated) this.rig.jump();
  }

  get jumping(): boolean {
    return this.rig.jumping;
  }

  /** Network position for other people; smoothed in update(). */
  setTarget(x: number, y: number, z: number, ry: number): void {
    if (!this.target) this.target = new THREE.Vector3();
    this.target.set(x, y, z);
    this.targetRy = ry;
  }

  place(x: number, y: number, z: number, ry: number): void {
    this.root.position.set(x, y, z);
    this.root.rotation.y = ry;
    this.target = null;
  }

  /** Sit on `seat` (or null): tells the rig where the desk is, so the hands land on the book or keys. */
  setSeat(seat: { x: number; y: number; z: number; ry: number; desk?: { x: number; y: number; z: number } } | null): void {
    const d = seat?.desk;
    if (!seat || !d) {
      this.rig.desk = null;
      return;
    }
    const dx = d.x - seat.x;
    const dz = d.z - seat.z;
    const c = Math.cos(seat.ry);
    const s = Math.sin(seat.ry);
    this.rig.desk = new THREE.Vector3(dx * c - dz * s, d.y - seat.y, dx * s + dz * c);
  }

  update(dt: number): void {
    // remote smoothing
    if (this.target) {
      const p = this.root.position;
      const d = p.distanceTo(this.target);
      this.moving = d > 0.03 && !this.seated;
      if (d > 8) p.copy(this.target);
      else p.lerp(this.target, Math.min(1, dt * 10));
      let dr = this.targetRy - this.root.rotation.y;
      dr = Math.atan2(Math.sin(dr), Math.cos(dr));
      this.root.rotation.y += dr * Math.min(1, dt * 10);
    }
    // emotes first (they own the face and add squash), then the body rig poses everything
    this.fx.update(dt);
    const m = this.model;
    // dozing (tab hidden) just rests; otherwise the study motion for this seat
    this.rig.study = this.seated ? (this.away ? "rest" : this.study) : null;
    this.rig.update(dt, this.root, this.moving, this.seated, this.away || this.fx.faceBusy, this.fx.squash);
    m.rotation.z += this.fx.wobble;
    if (this.bubble && performance.now() > this.bubbleUntil) this.clearBubble();
  }

  dispose(): void {
    this.fx.dispose();
    this.clearBubble();
    this.root.removeFromParent();
  }
}
