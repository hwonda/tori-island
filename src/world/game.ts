// The running world: renderer and frame loop, the player and camera, places and doors,
// seats and study time, and the network glue for other people.
import * as THREE from "three";
import { BADGES, TAGS, type AgoraRoom, type ClientMsg, type CountResponse, type Kind, type Note, type Peer, type Profile, type ServerMsg, type Tag } from "../../shared/protocol";
import { API_BASE } from "../config";
import type { Audio, Sfx } from "../core/audio";
import { MOVE_KEYS, keyName } from "../core/keys";
import { Net } from "../core/net";
import { KEYS, load, save, type BlockedUser, type SavedProfile, type Settings } from "../core/storage";
import type { Store } from "../core/store";
import { josa } from "../brand";
import { FAMILIES, KIND_NAMES, familyOf, stageForSec, stageOf, type Study } from "../core/study";
import { Avatar, EMOTES } from "./avatar";
import { box } from "./kit";
import { C, type Place, type Seat } from "./place";
import { buildIsland } from "./places/island";
import { placeName } from "../theme";
import { fadeGroupOf, freezeStatic, wallFadeGroups, type FadeGroup } from "./merge";
import { studyMotion } from "./rig";
import { buildGymnasion, buildHarbor, buildStoa, buildTheatron } from "./places/rooms";

export interface ChatEntry {
  key: number;
  name: string;
  job: string;
  text: string;
  mine: boolean;
  past: boolean;
}

export interface HudState {
  phase: "onboard" | "world" | "left";
  room: AgoraRoom;
  roomTitle: string;
  quiet: boolean;
  online: number;
  net: "connecting" | "open" | "closed" | "full";
  prompt: string | null;
  seated: boolean;
  hasDesk: boolean;
  mode: "rest" | "book" | "pc";
  todaySec: number;
  famSec: number;
  kind: Kind;
  chat: ChatEntry[];
  toast: { key: number; text: string } | null;
  goal: string;
  sessionSec: number;
  tag: Tag;
  /** cheer notes waiting to be read */
  notes: Note[];
  /** someone clicked in the world: card shown near the pointer */
  person: { id: string; name: string; job: string; kind: Kind; x: number; y: number; seated: boolean; away: boolean } | null;
  /** "still studying?" check is open */
  check: boolean;
}

const BUILDERS: Record<AgoraRoom, () => Place> = {
  agora: buildIsland,
  harbor: buildHarbor,
  stoa: buildStoa,
  gymnasion: buildGymnasion,
  theatron: buildTheatron,
};

const EMOTE_SFX: Sfx[] = ["emote", "laugh", "sad", "party", "emote", "fart"];
const SPEED = 5.2;
const RADIUS = 0.42;
/** Ask "still studying?" after this long without input while seated; stand up if unanswered. */
const CHECK_AFTER_MS = 50 * 60_000;
const CHECK_GRACE_MS = 10 * 60_000;

interface PeerView {
  peer: Peer;
  av: Avatar;
  prop: THREE.Object3D | null;
}

function deskProp(mode: string | null): THREE.Object3D {
  const g = new THREE.Group();
  if (mode === "rest") return g; // just resting: nothing on the desk
  if (mode === "pc") {
    box(0.5, 0.03, 0.36, "#c9ccd2", g, 0, 0.015, 0, { shadow: false });
    const lid = box(0.5, 0.34, 0.02, "#c9ccd2", g, 0, 0.18, -0.17, { shadow: false });
    lid.rotation.x = -0.25;
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.28), new THREE.MeshBasicMaterial({ color: "#bfe3ff" }));
    glow.position.set(0, 0.18, -0.155);
    glow.rotation.x = -0.25;
    g.add(glow);
  } else if (mode === "note") {
    // an open notebook with a pencil
    box(0.42, 0.02, 0.3, "#fffaf0", g, 0, 0.01, 0, { shadow: false });
    box(0.02, 0.025, 0.3, "#c8643b", g, 0, 0.012, 0, { shadow: false });
    // ruled lines on both pages (the pencil is in the writer's hand)
    for (const sd of [-1, 1]) for (let i = 0; i < 4; i++) box(0.15, 0.003, 0.008, "#9fb8d8", g, sd * 0.1, 0.022, -0.09 + i * 0.06, { shadow: false });
  } else {
    for (const s of [-1, 1]) {
      const p = box(0.22, 0.03, 0.3, "#fffaf0", g, s * 0.11, 0.02, 0, { shadow: false });
      p.rotation.z = -s * 0.12;
    }
    box(0.46, 0.02, 0.32, C.aegean, g, 0, 0.005, 0, { shadow: false });
    box(0.03, 0.04, 0.3, "#e9dcc0", g, 0, 0.03, 0, { shadow: false });
  }
  return g;
}

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  private camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);
  private places = new Map<AgoraRoom, Place>();
  private place!: Place;
  private player: Avatar;
  private peers = new Map<string, PeerView>();
  private net: Net;
  private me = "";
  private keys = new Set<string>();
  private yaw = 0;
  private dist = 11.5;
  /** camera height as a fraction of its distance (vertical drag changes it) */
  private pitch = 0.62;
  /** the camera angle last used in each place, restored on return */
  private yawByPlace = new Map<AgoraRoom, number>();
  private timer = new THREE.Timer();
  private time = 0;
  private lastSent = 0;
  private sentPos = new THREE.Vector3(1e9, 0, 0);
  private seat: number | null = null;
  private myProp: THREE.Object3D | null = null;
  private tickAcc = 0;
  private studySentAt = 0;
  private hiddenSince = 0;
  private doorLock = 0;
  private chatKey = 0;
  private lastFrame = 0;
  private fades = new Map<AgoraRoom, FadeGroup[]>();
  private fadeTo = new THREE.Vector3();
  private fadeDir = new THREE.Vector3();
  private fadeHit = new THREE.Vector3();
  /** rAF ticks since the last rendered frame, and the measured display refresh interval (ms) */
  private ticks = 0;
  private lastTick = 0;
  private tickGap = 1000 / 60;
  /** rendered frames of the last second, for the ?debug overlay */
  private frameLog: number[] = [];
  /** shadows look straight down this offset from the player (sun position − target) */
  private static SUN_OFFSET = new THREE.Vector3(-14, 26, 16);
  private sunBasis = new THREE.Matrix4().lookAt(Game.SUN_OFFSET, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
  private sunBasisInv = this.sunBasis.clone().transpose();
  private sunTmp = new THREE.Vector3();
  /**
   * Automatic quality, stepped down when frames run slow. None of the steps recompiles shaders:
   * 0 = full, 1 = pixel ratio 1, 2 = also a 1024 shadow map, 3 = also shadows redrawn every other frame.
   */
  private quality = 0;
  private shadowsOn = true;
  private shadowFrame = 0;
  private slowGaps: number[] = [];
  private running = true;
  private dragging: { x: number; y: number; yaw: number; pitch: number; moved: boolean } | null = null;
  /** click-to-move destination, and the seat to sit on when it is reached */
  private walkTo: { x: number; z: number; seat: number; stuck: number; door?: AgoraRoom } | null = null;
  private ray = new THREE.Raycaster();
  private sitAt = 0;
  private aliveAt = Date.now();
  private aliveSent = 0;
  private checkAt = 0;
  private titleTimer = 0;
  private baseTitle = document.title;
  private villageAt = -Infinity;
  /** removes every window/document listener when the game is left */
  private abort = new AbortController();

  constructor(
    private host: HTMLElement,
    private store: Store<HudState>,
    private study: Study,
    private profile: SavedProfile,
    private anon: string,
    private audio: Audio,
    private settings: Settings,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // the loop decides when the shadow map is redrawn (see frame())
    this.renderer.shadowMap.autoUpdate = false;
    host.appendChild(this.renderer.domElement);
    this.applySettings(settings);
    this.player = new Avatar(this.wireProfile(), true);

    this.net = new Net(() => this.hello());
    this.net.onMessage = (m) => this.onMessage(m);
    this.net.onStatus = (s) => this.store.set({ net: s });

    this.bindInput();
    const signal = this.abort.signal;
    addEventListener("resize", () => this.resize(), { signal });
    this.resize();
    document.addEventListener("visibilitychange", () => this.onVisibility(), { signal });
    addEventListener("pagehide", () => this.flushStudy(true), { signal });
  }

  // ---------------------------------------------------------------- setup

  private wireProfile(): Profile {
    return { name: this.profile.name, job: this.profile.job, kind: this.profile.pick, band: this.profile.band };
  }

  private hello(): ClientMsg {
    const p = this.player.root.position;
    return {
      t: "hello",
      anon: this.anon,
      profile: this.wireProfile(),
      pos: { x: p.x, y: p.y, z: p.z, ry: this.player.root.rotation.y },
      blocks: load<BlockedUser[]>(KEYS.blocks, []).map((b) => b.uid),
      study: this.study.snap(),
    };
  }

  applySettings(s: Settings): void {
    this.settings = s;
    this.applyQuality();
    this.audio.muted = s.mute;
    this.audio.volume = s.vol;
    this.audio.musicVolume = s.bgm;
    this.audio.apply();
    for (const v of this.peers.values()) v.av.setTagVisible(s.tags);
    this.resize();
  }

  private resize(): void {
    const w = this.host.clientWidth || innerWidth;
    const h = this.host.clientHeight || innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 62 : 50;
    this.camera.updateProjectionMatrix();
  }

  start(room: AgoraRoom = "agora"): void {
    this.enter(room, null);
    this.renderer.setAnimationLoop(() => this.frame());
  }

  // ---------------------------------------------------------------- places

  private getPlace(id: AgoraRoom): Place {
    let p = this.places.get(id);
    if (!p) {
      p = BUILDERS[id]();
      // merge everything that never moves into a few big meshes: far fewer draw calls per frame
      // walls (indoors) and buildings (outdoors) that can hide the player get their own fading meshes
      const fades = p.outdoor ? (p.occluderRoots ?? []).map((r) => fadeGroupOf(p!.scene, r)).filter((g): g is FadeGroup => !!g) : wallFadeGroups(p.scene);
      this.fades.set(id, fades);
      const [a, b] = freezeStatic(p.scene, [...(p.occluders ?? []), this.player.root]);
      if (location.search.includes("debug")) console.info(`[perf] ${id}: ${a} meshes → ${b} draw objects`);
      this.places.set(id, p);
    }
    return p;
  }

  goRoom(to: AgoraRoom): void {
    if (this.place?.id === to) return;
    this.audio.play("door");
    this.enter(to, this.place?.id ?? null);
  }

  private enter(to: AgoraRoom, from: AgoraRoom | null): void {
    if (this.seat != null) this.standUp(false);
    for (const v of this.peers.values()) {
      v.av.dispose();
      v.prop?.removeFromParent();
    }
    this.peers.clear();
    this.place?.scene.remove(this.player.root);
    if (this.place) this.yawByPlace.set(this.place.id, this.yaw);
    this.place = this.getPlace(to);
    const sp = this.place.spawn(from);
    this.player.place(sp.x, 0, sp.z, sp.ry);
    // keep the usual view (camera to the south, looking north) rather than swinging behind the player
    this.yaw = this.yawByPlace.get(to) ?? 0;
    this.place.scene.add(this.player.root);
    this.doorLock = 0.8;
    this.store.set({ room: to, roomTitle: placeName(to), quiet: this.place.quiet, prompt: null, chat: [] });
    this.audio.setMusic(this.place.music);
    this.net.connect(to);
  }

  // ---------------------------------------------------------------- network

  private onMessage(m: ServerMsg): void {
    switch (m.t) {
      case "welcome": {
        this.me = m.you;
        // ?sit=N sits on seat N on arrival (for testing)
        const sit = Number(new URLSearchParams(location.search).get("sit") ?? NaN);
        if (Number.isInteger(sit) && this.place.seats[sit] && this.seat == null) {
          const s = this.place.seats[sit];
          this.player.place(s.x + Math.sin(s.ry) * 0.6, 0, s.z + Math.cos(s.ry) * 0.6, s.ry);
          setTimeout(() => this.toggleSit(), 0);
        }
        for (const p of m.peers) this.addPeer(p);
        this.adoptStudy(m.study);
        const blocked = new Set(load<BlockedUser[]>(KEYS.blocks, []).map((b) => b.uid));
        this.store.set({
          chat: m.history
            .filter((h) => !blocked.has(h.uid))
            .map((h) => ({ key: ++this.chatKey, name: h.name, job: h.job, text: h.text, mine: false, past: true })),
          goal: this.study.goal,
        });
        break;
      }
      case "join":
        this.addPeer(m.peer);
        break;
      case "leave": {
        const v = this.peers.get(m.id);
        if (v) {
          v.av.dispose();
          v.prop?.removeFromParent();
          this.peers.delete(m.id);
        }
        break;
      }
      case "moves":
        for (const e of m.m) this.peers.get(e.id)?.av.setTarget(e.x, this.heightAt(e.x, e.z), e.z, e.ry);
        break;
      case "jump":
        this.peers.get(m.id)?.av.jump();
        break;
      case "emote": {
        const v = this.peers.get(m.id);
        if (v) {
          v.av.emote(m.e);
          this.nearSound(v.av, EMOTE_SFX[m.e] ?? "emote");
        }
        break;
      }
      case "chat": {
        const mine = m.id === this.me;
        const av = mine ? this.player : this.peers.get(m.id)?.av;
        if (!av) break;
        if (this.settings.bubbles || mine) av.say(m.text);
        this.place.say?.(av.root, av.profile.name, m.text);
        const entry: ChatEntry = { key: ++this.chatKey, name: av.profile.name, job: av.profile.job, text: m.text, mine, past: false };
        this.store.set((s) => ({ chat: [...s.chat, entry].slice(-40) }));
        break;
      }
      case "sit": {
        const v = this.peers.get(m.id);
        if (v) {
          v.peer.seat = m.seat;
          v.peer.mode = m.mode;
          this.seatPeer(v);
        }
        break;
      }
      case "stand": {
        const v = this.peers.get(m.id);
        if (v) {
          v.peer.seat = null;
          v.prop?.removeFromParent();
          v.prop = null;
          v.av.seated = false;
          v.av.place(m.x, this.heightAt(m.x, m.z), m.z, v.av.root.rotation.y);
        }
        break;
      }
      case "mode": {
        const v = this.peers.get(m.id);
        if (v) {
          v.peer.mode = m.m;
          this.seatPeer(v);
        }
        break;
      }
      case "state": {
        const v = this.peers.get(m.id);
        if (v) {
          v.peer.state = m.s;
          v.av.setAway(m.s === "away");
        }
        break;
      }
      case "profile": {
        const v = this.peers.get(m.id);
        if (v) {
          v.peer.profile = m.profile;
          v.av.setProfile(m.profile);
          if (v.peer.seat != null) this.seatPeer(v);
        }
        break;
      }
      case "fx": {
        const v = this.peers.get(m.id);
        if (v) v.av.emote(3);
        break;
      }
      case "count":
        this.store.set({ online: m.n });
        break;
      case "study":
        this.adoptStudy(m.study);
        break;
      case "notes":
        this.store.set({ notes: m.notes });
        if (m.notes.length && !document.hidden) this.audio.play("emote");
        break;
      case "noteSent":
        this.toast(m.ok ? "쪽지를 남겼어요" : "쪽지를 보낼 수 없어요");
        break;
      case "denied":
        if (m.what === "sit") {
          this.standUp(false);
          this.toast("다른 친구가 먼저 앉았어요");
        } else if (m.reason === "quiet") this.toast("서재에서는 대화할 수 없어요");
        else if (m.reason === "too-fast") this.toast("조금 천천히 보내 주세요");
        else this.toast("지금은 대화할 수 없어요");
        break;
      case "full":
        this.toast(`정원(${m.max}명)이 다 찼어요. 잠시 뒤에 다시 와 주세요`);
        break;
      case "reported":
        this.toast("신고를 받았어요. 고마워요");
        break;
    }
  }

  private addPeer(p: Peer): void {
    if (this.peers.has(p.id)) return;
    const av = new Avatar(p.profile);
    av.setTagVisible(this.settings.tags);
    av.place(p.pos.x, this.heightAt(p.pos.x, p.pos.z), p.pos.z, p.pos.ry);
    av.setAway(p.state === "away");
    this.place.scene.add(av.root);
    const v: PeerView = { peer: p, av, prop: null };
    this.peers.set(p.id, v);
    if (p.seat != null) this.seatPeer(v);
  }

  private seatPeer(v: PeerView): void {
    const s = this.place.seats[v.peer.seat ?? -1];
    v.prop?.removeFromParent();
    v.prop = null;
    if (!s) return;
    v.av.seated = true;
    v.av.study = studyMotion(v.peer.mode, s);
    v.av.setSeat(s);
    v.av.place(s.x, s.y, s.z, s.ry);
    if (s.desk) v.prop = this.putProp(s, v.peer.mode);
  }

  private putProp(s: Seat, mode: string | null): THREE.Object3D | null {
    if (!s.desk) return null;
    const p = deskProp(mode);
    p.position.set(s.desk.x, s.desk.y, s.desk.z);
    p.rotation.y = s.ry + Math.PI;
    this.place.scene.add(p);
    return p;
  }

  // ---------------------------------------------------------------- actions (also called by the HUD)

  send(m: ClientMsg): void {
    this.net.send(m);
  }

  chat(text: string): void {
    const t = text.trim();
    if (!t) return;
    if (this.place.quiet) return this.toast("서재에서는 대화할 수 없어요");
    this.net.send({ t: "chat", text: t });
  }

  emote(i: number): void {
    if (!EMOTES[i]) return;
    this.player.emote(i);
    this.audio.play(EMOTE_SFX[i] ?? "emote");
    this.net.send({ t: "emote", e: i });
  }

  jump(): void {
    if (this.seat != null || this.player.jumping) return;
    this.player.jump();
    this.audio.play("jump");
    this.net.send({ t: "jump" });
  }

  setMode(mode: "rest" | "book" | "pc"): void {
    this.study.mode = mode;
    this.store.set({ mode });
    if (this.seat == null) return;
    this.player.study = studyMotion(mode, this.place.seats[this.seat]);
    this.myProp?.removeFromParent();
    this.myProp = this.putProp(this.place.seats[this.seat], mode);
    this.net.send({ t: "mode", m: mode });
  }

  toggleSit(at?: number): void {
    if (this.seat != null) return this.standUp(true);
    const i = at ?? this.nearestSeat();
    if (i < 0) return;
    const s = this.place.seats[i];
    this.seat = i;
    this.player.seated = true;
    this.player.study = studyMotion(this.study.mode, s);
    this.player.setSeat(s);
    this.player.moving = false;
    this.player.place(s.x, s.y, s.z, s.ry);
    this.myProp = this.putProp(s, this.study.mode);
    this.audio.play("sit");
    this.walkTo = null;
    this.sitAt = Date.now();
    this.markAlive(true);
    this.net.send({ t: "sit", seat: i, mode: this.study.mode, tag: this.store.get().tag });
    this.store.set({ seated: true, hasDesk: !!s.desk, prompt: null, sessionSec: 0, mode: this.study.mode });
  }

  private standUp(send: boolean): void {
    if (this.seat == null) return;
    const s = this.place.seats[this.seat];
    this.seat = null;
    this.player.seated = false;
    this.myProp?.removeFromParent();
    this.myProp = null;
    // step forward off the seat
    const x = s.x + Math.sin(s.ry) * 0.9;
    const z = s.z + Math.cos(s.ry) * 0.9;
    const p = { x, z };
    this.place.colliders.resolve(p, RADIUS);
    this.player.place(p.x, this.heightAt(p.x, p.z), p.z, s.ry);
    if (send) this.net.send({ t: "stand", x: p.x, y: 0, z: p.z });
    this.flushStudy(true);
    this.store.set({ seated: false, check: false });
    this.checkAt = 0;
  }

  private nearestSeat(): number {
    const p = this.player.root.position;
    const taken = new Set([...this.peers.values()].map((v) => v.peer.seat));
    let best = -1;
    let bd = 1.7;
    this.place.seats.forEach((s, i) => {
      if (taken.has(i)) return;
      const d = Math.hypot(s.x - p.x, s.z - p.z) + Math.abs(s.y - p.y) * 0.5;
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  }

  setTag(tag: Tag): void {
    if (!TAGS.includes(tag)) return;
    localStorage.setItem(KEYS.tag, tag);
    this.store.set({ tag });
    if (this.seat != null) this.net.send({ t: "tag", tag });
  }

  /** Answered the "still studying?" check (or any input while seated). */
  confirmAlive(): void {
    this.markAlive(true);
    this.store.set({ check: false });
    this.checkAt = 0;
  }

  private markAlive(force = false): void {
    this.aliveAt = Date.now();
    if (this.seat == null) return;
    if (force || Date.now() - this.aliveSent > 60_000) {
      this.aliveSent = Date.now();
      this.net.send({ t: "alive" });
    }
  }

  sendNote(id: string, n: number): void {
    this.net.send({ t: "note", id, n });
    this.store.set({ person: null });
  }

  readNotes(): void {
    const notes = this.store.get().notes;
    if (!notes.length) return;
    this.net.send({ t: "notesSeen", upto: notes[notes.length - 1].id });
    this.store.set({ notes: [] });
  }

  setGoal(text: string): void {
    this.study.goal = text;
    this.store.set({ goal: text });
    this.flushStudy(true);
  }

  report(id: string, reason: string): void {
    this.net.send({ t: "report", id, reason });
  }

  screenshot(): Promise<Blob | null> {
    this.renderer.render(this.place.scene, this.camera);
    return new Promise((r) => this.renderer.domElement.toBlob(r, "image/png"));
  }

  leave(): void {
    if (this.seat != null) this.standUp(true);
    this.flushStudy(true);
    clearInterval(this.titleTimer);
    document.title = this.baseTitle;
    this.net.drop(false);
    this.audio.setMusic([]); // no music once you have left the village
    this.running = false;
    this.abort.abort();
    this.renderer.setAnimationLoop(null);
  }

  private toast(text: string): void {
    this.store.set({ toast: { key: Date.now(), text } });
  }

  /** Toast with a sound and a browser notification when the tab is hidden (focus timer). */
  notify(text: string, sfx: Sfx): void {
    this.toast(text);
    this.audio.play(sfx);
    if (document.hidden && "Notification" in window && Notification.permission === "granted") new Notification(text);
  }

  private nearSound(av: Avatar, s: Sfx): void {
    const d = av.root.position.distanceTo(this.player.root.position);
    if (d < 14) this.audio.play(s, Math.max(0.2, 1 - d / 14));
  }

  // ---------------------------------------------------------------- study

  private adoptStudy(r: Parameters<Study["adopt"]>[0]): void {
    const before = Math.floor(this.study.total / 3600);
    this.study.adopt(r);
    this.refreshStudy();
    this.checkBadge(before);
  }

  /** Toast when total hours pass a badge line (once per badge, remembered locally). */
  private checkBadge(beforeH: number): void {
    const h = this.study.total / 3600;
    const got = [...BADGES].reverse().find((b) => h >= b.h);
    if (!got || beforeH >= got.h) return;
    const seen = load<number>(KEYS.badge, 0);
    if (seen >= got.h) return;
    save(KEYS.badge, got.h);
    this.toast(`${got.icon} ${got.name} 배지를 받았어요 (누적 ${got.h}시간)`);
    this.audio.play("levelup");
  }

  private refreshStudy(): void {
    const fam = familyOf(this.profile.pick);
    this.store.set({ todaySec: this.study.today, famSec: this.study.famSec(fam), kind: this.profile.pick });
  }

  private tickStudy(dt: number): void {
    if (this.seat == null) return;
    this.tickAcc += dt;
    if (this.tickAcc < 1 && dt > 0) return;
    const sec = Math.floor(this.tickAcc);
    this.tickAcc -= sec;
    const fam = familyOf(this.profile.pick);
    const before = this.study.level(fam).lv;
    const beforeH = Math.floor(this.study.total / 3600);
    const stageBefore = stageForSec(this.study.famSec(fam));
    this.study.add(sec, fam);
    this.checkBadge(beforeH);
    const after = this.study.level(fam).lv;
    this.store.set({ sessionSec: Math.floor((Date.now() - this.sitAt) / 1000) });
    // nobody has touched anything for a while: ask, then stand up if there is no answer
    const idle = Date.now() - this.aliveAt;
    if (idle > CHECK_AFTER_MS && !this.checkAt) {
      this.checkAt = Date.now();
      this.store.set({ check: true });
      this.notify("아직 집중하고 있나요? 화면을 눌러 알려 주세요", "timer_done");
    }
    if (this.checkAt && Date.now() - this.checkAt > CHECK_GRACE_MS) {
      this.standUp(true);
      this.toast("대답이 없어서 자리에서 일어났어요. 집중 시간은 저장했어요");
    }
    this.refreshStudy();
    if (after > before) {
      this.toast(`Lv.${after}이 됐어요`);
      this.audio.play("levelup");
      this.player.emote(3);
      this.net.send({ t: "fx", k: "lv" });
    }
    const stage = stageForSec(this.study.famSec(fam));
    // grow into the next friend when the current pick was the top unlocked stage
    if (stage > stageBefore && stageOf(this.profile.pick) === stageBefore) {
      const next = FAMILIES[fam][stage];
      this.profile = { ...this.profile, pick: next };
      save(KEYS.profile, this.profile);
      this.player.setProfile(this.wireProfile());
      if (this.seat != null) {
        const s = this.place.seats[this.seat];
        this.player.place(s.x, s.y, s.z, s.ry);
      }
      this.net.send({ t: "profile", profile: this.wireProfile() });
      this.net.send({ t: "fx", k: "grow", kind: next });
      this.audio.play("grow");
      this.toast(`${josa(KIND_NAMES[next], "으로/로")} 자랐어요!`);
      this.refreshStudy();
    }
    // every 5 minutes (and at once on standing up or leaving): each sync makes the server write
    // rows, and the free plan allows 100,000 row writes a day
    if (performance.now() - this.studySentAt > 300_000) this.flushStudy();
  }

  private flushStudy(force = false): void {
    if (!force && performance.now() - this.studySentAt < 5000) return;
    this.studySentAt = performance.now();
    this.study.save();
    if (this.net.open) this.net.send({ t: "study", ...this.study.snap() });
  }

  /**
   * While the tab is hidden the seat keeps counting on the server (others see a sleepy friend
   * after a minute). The tab title shows the running time, and the "still studying?" check
   * still applies, driven by a timer because frames stop in hidden tabs.
   */
  private onVisibility(): void {
    if (document.hidden) {
      this.hiddenSince = performance.now();
      setTimeout(() => {
        if (document.hidden && this.hiddenSince && performance.now() - this.hiddenSince > 59_000) this.net.send({ t: "state", s: "away" });
      }, 60_000);
      clearInterval(this.titleTimer);
      this.titleTimer = window.setInterval(() => {
        if (this.seat == null) return void (document.title = this.baseTitle);
        const sec = Math.floor((Date.now() - this.sitAt) / 1000);
        document.title = `⏱ ${Math.floor(sec / 3600)}:${String(Math.floor((sec % 3600) / 60)).padStart(2, "0")} 집중 중 · ${this.baseTitle}`;
        this.tickStudy(0); // runs the check and the 60 s sync
      }, 1000);
    } else {
      const was = this.hiddenSince;
      this.hiddenSince = 0;
      clearInterval(this.titleTimer);
      document.title = this.baseTitle;
      if (was && performance.now() - was > 59_000) this.net.send({ t: "state", s: "study" });
      this.flushStudy(true); // pick up the time the server counted while hidden
      if (this.seat != null) this.store.set({ sessionSec: Math.floor((Date.now() - this.sitAt) / 1000) });
    }
  }

  // ---------------------------------------------------------------- input

  private typing(): boolean {
    const a = document.activeElement;
    return !!a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA");
  }

  private bindInput(): void {
    const signal = this.abort.signal;
    addEventListener("keydown", (e) => {
      if (this.store.get().phase !== "world" || this.typing() || e.metaKey || e.ctrlKey) return;
      if (document.querySelector(".modal-wrap")) return;
      const k = keyName(e);
      this.keys.add(k);
      this.audio.unlock();
      this.markAlive();
      if (MOVE_KEYS.includes(k)) this.walkTo = null;
      if (k === " ") {
        e.preventDefault();
        this.jump();
      } else if (k === "f") this.interact();
      else if (/^[1-6]$/.test(k)) this.emote(Number(k) - 1);
    }, { signal });
    addEventListener("keyup", (e) => this.keys.delete(keyName(e)), { signal });
    addEventListener("blur", () => this.keys.clear(), { signal });
    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", (e) => {
      this.audio.unlock();
      this.markAlive();
      (document.activeElement as HTMLElement | null)?.blur?.();
      this.dragging = { x: e.clientX, y: e.clientY, yaw: this.yaw, pitch: this.pitch, moved: false };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener("pointermove", (e) => {
      if (!this.dragging) return;
      if (Math.hypot(e.clientX - this.dragging.x, e.clientY - this.dragging.y) > 6) this.dragging.moved = true;
      if (this.dragging.moved) {
        // sideways turns around the player, up/down tilts between eye level and overhead
        this.yaw = this.dragging.yaw - (e.clientX - this.dragging.x) * 0.006;
        this.pitch = Math.max(0.12, Math.min(1.6, this.dragging.pitch + (e.clientY - this.dragging.y) * 0.004));
      }
    });
    el.addEventListener("pointerup", (e) => {
      const d = this.dragging;
      this.dragging = null;
      if (d && !d.moved && e.button === 0) this.click(e.clientX, e.clientY);
    });
    addEventListener("mousemove", () => this.markAlive(), { signal, passive: true });
    el.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.dist = Math.max(6, Math.min(18, this.dist + e.deltaY * 0.01));
      },
      { passive: false },
    );
  }

  /** A click (not a drag) in the world: a person opens their card, a seat walks there and sits, the floor walks there. */
  private click(cx: number, cy: number): void {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), this.camera);
    // people first
    const roots = [...this.peers.values()].map((v) => v.av.root);
    const hitPeer = this.ray.intersectObjects(roots, true).find((h) => !(h.object instanceof THREE.Sprite));
    if (hitPeer) {
      let o: THREE.Object3D | null = hitPeer.object;
      while (o && !roots.includes(o as THREE.Group)) o = o.parent;
      const v = [...this.peers.values()].find((x) => x.av.root === o);
      if (v) {
        this.store.set({
          person: {
            id: v.peer.id,
            name: v.peer.profile.name,
            job: v.peer.profile.job,
            kind: v.peer.profile.kind as Kind,
            x: cx,
            y: cy,
            seated: v.peer.seat != null,
            away: v.peer.state === "away",
          },
        });
        return;
      }
    }
    this.store.set({ person: null });
    const hits = this.ray.intersectObjects(this.place.scene.children, true).filter((h) => !(h.object instanceof THREE.Sprite) && !this.player.root.getObjectById(h.object.id));
    const h = hits[0];
    // a free seat the click passes close to (chairs are small, so measure from the ray,
    // not from whatever surface it hit behind the chair)
    const taken = new Set([...this.peers.values()].map((v) => v.peer.seat));
    const pt = new THREE.Vector3();
    let seat = -1;
    let bd = 0.75;
    this.place.seats.forEach((s, i) => {
      if (taken.has(i) || i === this.seat) return;
      pt.set(s.x, s.y + 0.25, s.z);
      if (h && pt.distanceTo(this.ray.ray.origin) > h.distance + 1.5) return; // hidden behind what was hit
      const d = this.ray.ray.distanceToPoint(pt);
      if (d < bd) {
        bd = d;
        seat = i;
      }
    });
    if (!h && seat < 0) return;
    const p = h ? h.point : pt;
    // seated: clicks don't move you; only F stands you up
    if (this.seat != null) return;
    // clicks only walk. Sitting and doors are always the F key, once you are there.
    if (seat >= 0) {
      const s = this.place.seats[seat];
      this.walkTo = { x: s.x, z: s.z, seat, stuck: 0 };
      return;
    }
    const door = this.place.doors.find((d) => Math.hypot(d.x - p.x, d.z - p.z) < d.r + 2.2);
    if (door) {
      this.walkTo = { x: door.x, z: door.z, seat: -1, stuck: 0, door: door.to };
      return;
    }
    if (p.y > 1.2 + this.heightAt(p.x, p.z)) return; // a wall or roof, not the floor
    this.walkTo = { x: p.x, z: p.z, seat: -1, stuck: 0 };
  }


  private refreshVillage(): void {
    fetch(`${API_BASE}/api/count`)
      .then((r) => r.json() as Promise<CountResponse>)
      .then((d) => d.village && this.place.setVillage?.(d.village.weekSec, d.village.goalSec))
      .catch(() => {});
  }

  // ---------------------------------------------------------------- loop

  private heightAt(x: number, z: number): number {
    return this.place.heightAt ? this.place.heightAt(x, z) : 0;
  }

  private applyQuality(): void {
    const low = this.settings.saver || this.quality >= 1;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, low ? 1 : 1.5));
    // only the explicit power-saving setting turns shadows off (that one recompiles the materials)
    const on = !this.settings.saver;
    this.renderer.shadowMap.enabled = on;
    if (on !== this.shadowsOn) {
      this.shadowsOn = on;
      for (const pl of this.places.values())
        pl.scene.traverse((o) => {
          const m = (o as THREE.Mesh).material;
          if (m && !Array.isArray(m)) m.needsUpdate = true;
        });
    }
    if (this.place) this.fitShadowMap();
  }

  /** Shadow map size for the current quality. Changing the size only reallocates the map (no shader change). */
  private fitShadowMap(): void {
    const sh = this.place.sun.shadow;
    const size = this.quality >= 2 ? 1024 : 2048;
    if (sh.mapSize.x === size) return;
    sh.mapSize.set(size, size);
    sh.map?.dispose();
    sh.map = null;
  }

  /** While moving (aiming at 60 fps), watch the real frame gaps; if most are slow, lower the quality a step. */
  private watchSpeed(gap: number): void {
    if (this.quality >= 3 || this.settings.saver || gap > 200) return;
    this.slowGaps.push(gap);
    if (this.slowGaps.length < 120) return;
    const sorted = [...this.slowGaps].sort((a, b) => a - b);
    this.slowGaps = [];
    if (sorted[60] > 24) {
      this.quality++;
      this.applyQuality();
      console.info(`[perf] frames slow (median ${sorted[60].toFixed(0)} ms), quality → ${this.quality}`);
    }
  }

  private frame(): void {
    if (!this.running) return;
    const now = performance.now();
    const moving = this.keys.size > 0 || this.player.jumping || !!this.dragging || !!this.walkTo;
    if (this.place.setVillage && now - this.villageAt > 120_000) {
      this.villageAt = now;
      this.refreshVillage();
    }
    // frame cap: smooth while moving, lower when idle or seated (keeps laptops cool).
    // Render every n-th display refresh so frames stay evenly spaced at any refresh rate
    // (60 Hz moving: every tick; 120 Hz: every 2nd; 144 Hz: every 2nd = 72 fps).
    const fps = this.settings.saver ? (moving ? 30 : this.seat != null ? 10 : 15) : moving ? 60 : this.seat != null ? 20 : 30;
    const tick = now - this.lastTick;
    this.lastTick = now;
    if (tick > 2 && tick < 50) this.tickGap += (tick - this.tickGap) * 0.05;
    const every = Math.max(1, Math.floor(1000 / this.tickGap / fps + 0.25));
    if (++this.ticks < every && now - this.lastFrame < 1000 / fps + 4) return;
    this.ticks = 0;
    if (moving && fps === 60 && this.lastFrame) this.watchSpeed(now - this.lastFrame);
    this.lastFrame = now;
    this.frameLog.push(now);
    while (this.frameLog[0] < now - 1000) this.frameLog.shift();
    this.timer.update();
    const dt = Math.min(0.1, this.timer.getDelta());
    this.time += dt;

    this.movePlayer(dt);
    this.tickStudy(dt);
    this.place.update(this.time, dt);
    this.player.update(dt);
    for (const v of this.peers.values()) v.av.update(dt);

    // camera follows behind the player
    const p = this.player.root.position;
    const target = new THREE.Vector3(p.x, p.y + 1.0, p.z);
    // indoors the camera sits higher so the far wall stays in view
    const up = this.place.outdoor ? 1 : 1.35;
    const want = new THREE.Vector3(target.x + Math.sin(this.yaw) * this.dist, target.y + this.dist * this.pitch * up, target.z + Math.cos(this.yaw) * this.dist);
    if (!this.place.outdoor) {
      target.x -= Math.sin(this.yaw) * 2.5;
      target.z -= Math.cos(this.yaw) * 2.5;
      // the camera may go outside the room: a wall in the way turns see-through (fadeWalls)
    }
    this.camera.position.lerp(want, Math.min(1, dt * 6));
    if (this.camera.position.distanceTo(want) > 30) this.camera.position.copy(want);
    this.camera.lookAt(target);
    this.camera.updateMatrixWorld();
    this.placePrompt();
    this.fadeOccluders(dt);
    // shadows follow the player, snapped to whole shadow-map texels so their edges don't crawl
    const sun = this.place.sun;
    this.fitShadowMap();
    const sc = sun.shadow.camera;
    const texel = (sc.right - sc.left) / sun.shadow.mapSize.x;
    const v = this.sunTmp.set(p.x, 0, p.z).applyMatrix4(this.sunBasisInv);
    v.x = Math.round(v.x / texel) * texel;
    v.y = Math.round(v.y / texel) * texel;
    v.applyMatrix4(this.sunBasis);
    sun.target.position.copy(v);
    sun.position.copy(v).add(Game.SUN_OFFSET);
    // quality 3 redraws the shadow map every other frame while moving
    this.shadowFrame = (this.shadowFrame + 1) % 2;
    if (this.quality < 3 || !moving || this.shadowFrame === 0) this.renderer.shadowMap.needsUpdate = true;
    if (this.place.onStage) {
      // on stage nothing floats over a character: the screen behind shows who they are and what they say
      const st = this.place.onStage;
      this.player.setBare(st(p.x, p.z));
      for (const v of this.peers.values()) v.av.setBare(st(v.av.root.position.x, v.av.root.position.z));
    }
    if (this.place.beforeRender) {
      const people = [this.player.root, ...[...this.peers.values()].map((v) => v.av.root)];
      this.place.beforeRender(this.renderer, people, this.time);
    }
    this.renderer.render(this.place.scene, this.camera);
  }

  /** Numbers for the ?debug overlay: frame pacing over the last second and what is being rendered. */
  perfInfo(): { fps: number; avg: number; worst: number; dpr: number; quality: number; w: number; h: number; refresh: number } {
    const log = this.frameLog;
    let worst = 0;
    for (let i = 1; i < log.length; i++) worst = Math.max(worst, log[i] - log[i - 1]);
    const avg = log.length > 1 ? (log[log.length - 1] - log[0]) / (log.length - 1) : 0;
    const c = this.renderer.domElement;
    return { fps: log.length, avg, worst, dpr: this.renderer.getPixelRatio(), quality: this.quality, w: c.width, h: c.height, refresh: 1000 / this.tickGap };
  }

  /** GPU name as the browser reports it (only asked by the ?debug overlay). */
  gpuName(): string {
    const gl = this.renderer.getContext();
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  }

  /** Leaves (or anything a place lists) that stand between the camera and the player fade out. */
  private fadeOccluders(dt: number): void {
    this.fadeWalls(dt);
    const list = this.place.occluders;
    if (!list?.length) return;
    const head = this.player.root.position.clone();
    head.y += 0.8;
    const dir = head.clone().sub(this.camera.position);
    const far = dir.length();
    this.ray.set(this.camera.position, dir.normalize());
    this.ray.far = far;
    // the whole group fades together: when any part hides the player, or the camera is close
    // enough that the rest would fill the edges of the screen
    let hide = this.ray.intersectObjects(list, false).length > 0;
    const c = new THREE.Vector3();
    for (const m of list) {
      if (hide) break;
      const r = (m.geometry.boundingSphere?.radius ?? 1) * m.scale.x;
      if (m.getWorldPosition(c).distanceTo(this.camera.position) < r + 3) hide = true;
    }
    for (const m of list) {
      const mat = m.material as THREE.Material;
      const want = hide ? 0.15 : 1;
      mat.opacity += (want - mat.opacity) * Math.min(1, dt * 8);
      mat.depthWrite = mat.opacity > 0.95;
    }
    this.ray.far = Infinity;
  }

  /** Walls and buildings between the camera and the player go nearly transparent, so the player always shows. */
  private fadeWalls(dt: number): void {
    const groups = this.fades.get(this.place.id);
    if (!groups?.length) return;
    const p = this.player.root.position;
    const cam = this.camera.position;
    const k = Math.min(1, dt * 10);
    const blockers: FadeGroup[] = [];
    // two lines of sight: to the head and to the feet
    for (const dy of [1.0, 0.25]) {
      const to = this.fadeTo.set(p.x, p.y + dy, p.z);
      const dir = this.fadeDir.copy(to).sub(cam);
      const far = dir.length();
      this.ray.set(cam, dir.normalize());
      this.ray.far = far;
      for (const g of groups) {
        if (blockers.includes(g)) continue;
        const hit = g.box.containsPoint(cam) ? cam : this.ray.ray.intersectBox(g.box, this.fadeHit);
        if (!hit || hit.distanceTo(cam) > far) continue;
        if (g.precise && !this.ray.intersectObjects(g.meshes, false).length) continue;
        blockers.push(g);
      }
    }
    this.ray.far = Infinity;
    const fade = new Set(blockers);
    for (const b of blockers) for (const a of b.also ?? []) fade.add(a);
    for (const g of groups) {
      const want = fade.has(g) ? 0.1 : 1;
      if (Math.abs(g.opacity - want) < 0.004) {
        if (g.opacity === want) continue;
        g.opacity = want;
      } else g.opacity += (want - g.opacity) * k;
      const faded = g.opacity < 0.99;
      for (const m of g.meshes) {
        const mat = m.material as THREE.Material;
        mat.opacity = g.opacity;
        // faded: the depth-only twins go first, then colour only where it is the nearest surface
        mat.depthWrite = !faded;
        mat.depthFunc = faded ? THREE.EqualDepth : THREE.LessEqualDepth;
        m.renderOrder = faded ? 5 : 0;
      }
      for (const t of g.pre) t.visible = faded;
    }
  }

  private movePlayer(dt: number): void {
    // camera keys work standing or seated: Q/E turn, Z/C tilt down/up
    const ck = this.keys;
    if (ck.has("q")) this.yaw += dt * 1.8;
    if (ck.has("e")) this.yaw -= dt * 1.8;
    if (ck.has("z")) this.pitch = Math.max(0.12, this.pitch - dt * 0.8);
    if (ck.has("c")) this.pitch = Math.min(1.6, this.pitch + dt * 0.8);
    if (this.seat != null) {
      this.updatePrompt();
      return;
    }
    const k = this.keys;
    let fx = 0;
    let fz = 0;
    if (k.has("w") || k.has("arrowup")) fz -= 1;
    if (k.has("s") || k.has("arrowdown")) fz += 1;
    if (k.has("a") || k.has("arrowleft")) fx -= 1;
    if (k.has("d") || k.has("arrowright")) fx += 1;
    const root = this.player.root;
    let auto: { dx: number; dz: number } | null = null;
    if (this.walkTo && fx === 0 && fz === 0) {
      const w = this.walkTo;
      const ddx = w.x - root.position.x;
      const ddz = w.z - root.position.z;
      const left = Math.hypot(ddx, ddz);
      const near = w.seat >= 0 ? 0.9 : 0.25;
      if (left < (w.door ? 0.6 : near)) this.walkTo = null;
      else auto = { dx: ddx / left, dz: ddz / left };
    }
    const moving = fx !== 0 || fz !== 0 || !!auto;
    this.player.moving = moving;
    if (moving) {
      let dx: number;
      let dz: number;
      if (auto) {
        dx = auto.dx;
        dz = auto.dz;
      } else {
        const len = Math.hypot(fx, fz);
        fx /= len;
        fz /= len;
        // rotate input by camera yaw
        const s = Math.sin(this.yaw);
        const c = Math.cos(this.yaw);
        dx = fx * c + fz * s;
        dz = -fx * s + fz * c;
      }
      const speed = SPEED * (k.has("shift") ? 1.5 : 1);
      const bx = root.position.x;
      const bz = root.position.z;
      const pos = { x: root.position.x + dx * speed * dt, z: root.position.z + dz * speed * dt };
      this.place.colliders.resolve(pos, RADIUS);
      root.position.x = pos.x;
      root.position.z = pos.z;
      // click-walking into a wall: give up after a moment instead of pushing forever
      if (auto && this.walkTo) {
        const got = Math.hypot(pos.x - bx, pos.z - bz);
        this.walkTo.stuck = got < speed * dt * 0.3 ? this.walkTo.stuck + dt : 0;
        if (this.walkTo.stuck > 0.4) {
          this.walkTo = null;
        }
      }
      const want = Math.atan2(dx, dz);
      let dr = want - root.rotation.y;
      dr = Math.atan2(Math.sin(dr), Math.cos(dr));
      root.rotation.y += dr * Math.min(1, dt * 14);
    }
    const ground = this.heightAt(root.position.x, root.position.z);
    root.position.y += (ground - root.position.y) * Math.min(1, dt * 14);

    this.doorLock = Math.max(0, this.doorLock - dt);
    // network position: 5 Hz while moving, plus a final update when stopping
    const now = performance.now();
    // 5 Hz: others see the walk smoothed between updates, and it halves the billed messages
    if (now - this.lastSent > 200 && root.position.distanceToSquared(this.sentPos) > 0.0004) {
      this.lastSent = now;
      this.sentPos.copy(root.position);
      this.net.send({ t: "move", x: root.position.x, y: root.position.y, z: root.position.z, ry: root.rotation.y, w: moving });
    }
    this.updatePrompt();
  }

  /** What F would do right now: sit on the nearest seat or use the nearest door, whichever is closer. */
  private target(): { seat: number } | { door: AgoraRoom } | null {
    const p = this.player.root.position;
    const seat = this.nearestSeat();
    let door: { to: AgoraRoom; d: number } | null = null;
    for (const d of this.place.doors) {
      const dist = Math.hypot(p.x - d.x, p.z - d.z);
      if (dist < d.r + 1.3 && (!door || dist < door.d)) door = { to: d.to, d: dist };
    }
    if (door && seat >= 0) {
      const s = this.place.seats[seat];
      return Math.hypot(s.x - p.x, s.z - p.z) < door.d ? { seat } : { door: door.to };
    }
    if (door) return { door: door.to };
    return seat >= 0 ? { seat } : null;
  }

  /** The F key (and the prompt button): stand up, sit down, or go through a door. */
  interact(): void {
    if (this.seat != null) return this.standUp(true);
    const t = this.target();
    if (!t) return;
    if ("seat" in t) this.toggleSit(t.seat);
    else this.useDoor(t.door);
  }

  private useDoor(to: AgoraRoom): void {
    if (this.doorLock > 0) return;
    this.walkTo = null;
    this.net.send({ t: "moving" });
    this.goRoom(to);
  }

  /** world point the "F …" hint floats over (the seat or door F would use), or null */
  private promptAt: THREE.Vector3 | null = null;
  private promptPos = new THREE.Vector3();

  private updatePrompt(): void {
    let prompt: string | null = null;
    this.promptAt = null;
    if (this.seat == null) {
      const t = this.target();
      if (t && "seat" in t) {
        const act = this.place.seats[t.seat].act;
        prompt = act === "run" ? "달리기" : act === "bike" ? "자전거 타기" : act === "press" ? "역기 들기" : act === "yoga" ? "스트레칭" : "앉기";
        const s = this.place.seats[t.seat];
        this.promptAt = this.promptPos.set(s.x, s.y + 1.25, s.z);
      } else if (t) {
        prompt = t.door === "agora" ? `${placeName("agora")}으로 나가기` : `${josa(placeName(t.door), "으로/로")} 들어가기`;
        const d = this.place.doors.find((d) => d.to === t.door)!;
        this.promptAt = this.promptPos.set(d.x, this.heightAt(d.x, d.z) + 2.3, d.z);
      }
    }
    if (this.store.get().prompt !== prompt) this.store.set({ prompt });
  }

  /** Keep the hint over its object on screen (set straight on the element: no React work per frame). */
  private placePrompt(): void {
    if (!this.promptAt) return;
    const el = document.getElementById("prompt");
    if (!el) return;
    const c = this.renderer.domElement;
    const v = this.fadeHit.copy(this.promptAt).project(this.camera);
    const behind = v.z > 1;
    const x = Math.max(90, Math.min(c.clientWidth - 90, (v.x * 0.5 + 0.5) * c.clientWidth));
    const y = Math.max(110, Math.min(c.clientHeight - 110, (-v.y * 0.5 + 0.5) * c.clientHeight));
    el.style.left = `${behind ? c.clientWidth / 2 : x}px`;
    el.style.top = `${behind ? c.clientHeight - 110 : y}px`;
    el.style.opacity = "1";
  }
}
