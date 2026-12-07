// Wire protocol shared by the web client (src/) and the Worker (worker/).
// Every socket message is a JSON object with a string `t` field.

/** The places (ids are kept from the first map: square, café, library, gym, theater). */
export const AGORA_ROOMS = ["agora", "harbor", "stoa", "gymnasion", "theatron"] as const;

export type AgoraRoom = (typeof AGORA_ROOMS)[number];
export type RoomId = AgoraRoom;

export const ALL_ROOMS: readonly RoomId[] = [...AGORA_ROOMS];
/** Chat is refused in these rooms. */
export const QUIET_ROOMS: readonly RoomId[] = ["stoa"];

export const isAgoraRoom = (v: unknown): v is AgoraRoom => typeof v === "string" && (AGORA_ROOMS as readonly string[]).includes(v);
export const isRoom = (v: unknown): v is RoomId => typeof v === "string" && (ALL_ROOMS as readonly string[]).includes(v);

export const CHAT_MAX = 80;
export const CHAT_GAP_MS = 2000;
export const WISH_MAX = 100;

/** Character keys. Kept from the first version so saved profiles stay valid. */
export const KINDS = ["seed", "sprout", "flower", "egg1", "egg2", "bird", "rabbit1", "rabbit2", "rabbit3", "turtle1", "turtle2", "turtle3"] as const;
export type Kind = (typeof KINDS)[number];
export const isKind = (v: unknown): v is Kind => typeof v === "string" && (KINDS as readonly string[]).includes(v);
/** Character families (squirrel = "seed", owl = "egg", rabbit, turtle). Each is also a study-time counter. */
export const FAMILY_KEYS = ["seed", "egg", "rabbit", "turtle"] as const;
export type Family = (typeof FAMILY_KEYS)[number];
/** The three growth stages of each family, youngest first. */
export const FAMILY_KINDS: Record<Family, readonly [Kind, Kind, Kind]> = {
  seed: ["seed", "sprout", "flower"],
  egg: ["egg1", "egg2", "bird"],
  rabbit: ["rabbit1", "rabbit2", "rabbit3"],
  turtle: ["turtle1", "turtle2", "turtle3"],
};
/** Unknown kinds count as squirrels, as before. */
export const familyOfKind = (kind: string): Family =>
  FAMILY_KEYS.find((f) => (FAMILY_KINDS[f] as readonly string[]).includes(kind)) ?? "seed";

/** What you are studying, chosen on the study card. Stored with each session for statistics. */
export const TAGS = ["코테", "서류", "면접", "전공", "자격증", "어학", "독서", "기타"] as const;
export type Tag = (typeof TAGS)[number];
export const isTag = (v: unknown): v is Tag => typeof v === "string" && (TAGS as readonly string[]).includes(v);

/** Cheer notes are picked from fixed phrases (no free text, so nothing to moderate). */
export const NOTE_PHRASES = [
  "오늘도 화이팅이에요!",
  "옆에서 같이 공부했어요 📚",
  "푹 쉬고 와요 ☕",
  "꼭 합격할 거예요 🌿",
  "꾸준함이 최고예요!",
  "물 한 잔 마시고 해요 💧",
] as const;

/** A day counts toward the streak from this many seconds of study. */
export const STREAK_MIN_SEC = 600;
/** Badges by total study hours. */
export const BADGES = [
  { h: 10, icon: "🌱", name: "올리브 새싹" },
  { h: 30, icon: "🍃", name: "월계수 잎" },
  { h: 50, icon: "🥉", name: "청동 월계관" },
  { h: 100, icon: "🥈", name: "은 월계관" },
  { h: 200, icon: "🥇", name: "금 월계관" },
  { h: 500, icon: "🌰", name: "도토리섬의 현자" },
] as const;

export interface Band {
  text: string;
  bg: string;
  fg: string;
}

export interface Profile {
  name: string;
  job: string;
  kind: Kind | string;
  band: Band | null;
}

export interface Pos {
  x: number;
  y: number;
  z: number;
  ry: number;
}

export type SeatMode = "book" | "pc" | string;
export type PresenceState = "study" | "away";

export interface Peer {
  id: string;
  uid: string;
  profile: Profile;
  pos: Pos;
  seat: number | null;
  mode: SeatMode | null;
  state: PresenceState;
}

/** Study record as stored by the server (seconds). `egg`/`seed`/`rabbit`/`turtle` are per-family totals. */
export interface StudyRecord {
  total: number;
  egg: number;
  seed: number;
  rabbit: number;
  turtle: number;
  day: string;
  today: number;
  goal: string;
  updated: number;
}

/** What a client reports. `goal` is omitted when the client has none for today. */
export interface StudySnap {
  total: number;
  egg: number;
  seed: number;
  /** missing from clients older than the rabbit/turtle families */
  rabbit?: number;
  turtle?: number;
  day: string;
  today: number;
  goal?: string;
}

export interface ChatLine {
  uid: string;
  name: string;
  job: string;
  text: string;
  ts: number;
}

export interface Wish {
  id: string;
  text: string;
  x: number;
  y: number;
  z: number;
  hearts: number;
  mine: boolean;
  cheered: boolean;
}

export type MoveEntry = { id: string; x: number; y: number; z: number; ry: number; w: 0 | 1 };

// ---- client → server

export type ClientMsg =
  | { t: "hello"; anon: string; profile: Profile; pos: Pos; blocks?: string[]; study?: StudySnap; visit?: boolean }
  | { t: "move"; x: number; y: number; z: number; ry: number; w?: boolean }
  | { t: "jump" }
  | { t: "emote"; e: number }
  | { t: "chat"; text: string }
  | { t: "sit"; seat: number; mode?: SeatMode; tag?: Tag }
  | { t: "tag"; tag: Tag }
  | { t: "alive" }
  | { t: "note"; id: string; n: number }
  | { t: "notesSeen"; upto: number }
  | { t: "stand"; x?: number; y?: number; z?: number }
  | { t: "mode"; m: SeatMode }
  | { t: "state"; s: PresenceState }
  | { t: "profile"; profile: Profile }
  | { t: "fx"; k: "grow" | "lv"; kind?: string }
  | { t: "blocks"; list: string[] }
  | { t: "report"; id: string; reason?: string }
  | ({ t: "study" } & StudySnap)
  | { t: "moving" };

// ---- server → client

export type ServerMsg =
  | { t: "welcome"; you: string; peers: Peer[]; history: ChatLine[]; study: StudyRecord | null }
  | { t: "join"; peer: Peer; visit: boolean }
  | { t: "leave"; id: string; moved: boolean }
  | { t: "moves"; m: MoveEntry[] }
  | { t: "jump"; id: string }
  | { t: "emote"; id: string; e: number }
  | { t: "chat"; id: string; text: string }
  | { t: "sit"; id: string; seat: number; mode: SeatMode | null }
  | { t: "stand"; id: string; x: number; y: number; z: number }
  | { t: "mode"; id: string; m: SeatMode | null }
  | { t: "state"; id: string; s: PresenceState }
  | { t: "profile"; id: string; profile: Profile }
  | { t: "fx"; id: string; k: "grow" | "lv"; kind?: string }
  | { t: "count"; n: number }
  | { t: "study"; study: StudyRecord | null }
  | { t: "denied"; what: "chat" | "sit"; reason?: "quiet" | "muted" | "too-fast"; seat?: number }
  | { t: "full"; n: number; max: number }
  | { t: "notes"; notes: Note[] }
  | { t: "noteSent"; ok: boolean }
  | { t: "reported" };

// ---- HTTP

export interface Note {
  id: number;
  from: string;
  job: string;
  n: number;
  ts: number;
}

export interface CountResponse {
  n: number;
  max: number;
  inside: boolean;
  rooms: Partial<Record<RoomId, number>>;
  /** people in the Agora places by job (empty job = "") */
  jobs?: Record<string, number>;
  /** the village's study this week (seconds) and the weekly goal */
  village?: { weekSec: number; goalSec: number };
}

/** GET /api/stats?a=<anon>: the server's own record of seated study. */
export interface StatsResponse {
  today: string;
  /** the last 30 days, oldest first */
  days: { day: string; sec: number }[];
  weekSec: number;
  weekGoalSec: number;
  monthSec: number;
  total: number;
  streak: number;
  best: number;
  /** rest tokens left (one per 7 days in a row, at most 2) and the days they covered */
  rest: number;
  restDays: string[];
  tags: { tag: string; sec: number }[];
}

export interface TransferResponse {
  code: string;
  ttl: number;
}

export interface ClaimResponse {
  anon: string;
  profile: unknown;
  study: StudyRecord | null;
}
