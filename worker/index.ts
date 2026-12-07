// Village backend: Cloudflare Worker + one Durable Object (SQLite storage).
//
//   GET  /health                 -> 200 "ok"
//   GET  /api/count?a=<anon>     -> CountResponse
//   GET  /api/wishes?me=<anon>   -> { wishes: Wish[], mine: Wish|null }
//   POST /api/wish   {anon,text,x,y,z}  -> { wish }        (403 when not allowed)
//   POST /api/cheer  {anon,id}          -> { ok, dup, hearts }
//   POST /api/transfer        {anon,profile}  -> { code, ttl }   one-time 6-digit device-move code
//   POST /api/transfer/claim  {code}          -> { anon, profile, study }
//   GET  /api/stats?a=<anon>        -> StatsResponse (last 30 days, streak, tags)
//   POST /api/weekgoal {anon,hours} -> { ok }
//   GET  /room/<name>  (WebSocket)  realtime presence/chat for one place
//
// Message types live in shared/protocol.ts.
// Study time in the Agora places is server-authoritative: the server notes when someone sits and
// credits the seated wall-clock time itself (capped at ALIVE_MS past their last sign of life), so a
// tampered client cannot add time. Counters a client reports itself (first sync from a browser's
// saved record) are merged as the max of each counter with growth capped by wall-clock time.
//
// Everything else falls through to the static site (Workers Static Assets).
// The whole village lives in a single Durable Object instance: the population cap is small
// (MAX_USERS, default 100), so one object keeps counting and rooms simple.

import { DurableObject } from "cloudflare:workers";
import { clean } from "./filter";
import { addDays, dayStart, kstDay, mondayOf } from "../shared/time";
import {
  ALL_ROOMS,
  NOTE_PHRASES,
  STREAK_MIN_SEC,
  FAMILY_KEYS,
  familyOfKind,
  isKind,
  isAgoraRoom,
  isTag,
  type CountResponse,
  type Note,
  type StatsResponse,
  CHAT_GAP_MS,
  CHAT_MAX,
  QUIET_ROOMS,
  WISH_MAX,
  isRoom,
  type ChatLine,
  type ClientMsg,
  type MoveEntry,
  type Peer,
  type Pos,
  type Profile,
  type RoomId,
  type ServerMsg,
  type Family,
  type StudyRecord,
  type Wish,
} from "../shared/protocol";

export interface Env {
  VILLAGE: DurableObjectNamespace<Village>;
  ASSETS?: Fetcher;
  MAX_USERS?: string;
  ALLOWED_ORIGINS?: string;
  BANNED_WORDS?: string;
  UID_SALT?: string;
  /** village weekly goal in hours (default 300) */
  VILLAGE_GOAL_H?: string;
}

const CHAT_HISTORY = 20;
const TRANSFER_TTL_MS = 10 * 60 * 1000;
const MOVE_FLUSH_MS = 100;
const COUNT_DEBOUNCE_MS = 400;
const DAY_SEC = 86400;
const WISH_LIST_LIMIT = 400;
/** Seated time is credited for at most this long after the last sign of life ("alive"). */
const ALIVE_MS = 60 * 60 * 1000;
const NOTES_KEEP = 20;

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  Vary: "Origin",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...CORS },
  });

// Only pages served from an allowed origin may open sockets or write.
// Same host is always allowed; add others with ALLOWED_ORIGINS="https://a.com,https://b.com".
function originAllowed(request: Request, env: Env): boolean {
  const origin = request.headers.get("Origin");
  if (!origin) return true; // non-browser clients (curl, health checks); browsers always send Origin on WS/POST
  const self = new URL(request.url).origin;
  if (origin === self) return true;
  const extra = String(env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  if (extra.includes("*") || extra.includes(origin)) return true;
  // local development: vite (5173) and wrangler dev on any loopback port
  return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin) && /^http:\/\/(127\.0\.0\.1|localhost)/.test(self);
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (pathname === "/health") return new Response("ok", { headers: CORS });

    if (pathname.startsWith("/api/") || pathname.startsWith("/room/")) {
      const writes = pathname.startsWith("/room/") || request.method === "POST";
      if (writes && !originAllowed(request, env)) return new Response("forbidden origin", { status: 403, headers: CORS });
      const stub = env.VILLAGE.get(env.VILLAGE.idFromName("village"));
      return stub.fetch(request);
    }

    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;

// ---------------------------------------------------------------------------

/** State kept on each socket (serialized attachment, survives hibernation; max 2 KB). */
interface SocketInfo {
  id: string;
  room: RoomId;
  joined: boolean;
  anon?: string;
  uid?: string;
  profile?: Profile;
  pos?: Pos;
  seat?: number | null;
  mode?: string | null;
  state?: "study" | "away";
  lastChat?: number;
  moving?: boolean;
  gone?: boolean;
  /** server-side study session (Agora places only) */
  sitFrom?: number | null;
  aliveAt?: number;
  tag?: string;
  sess?: number | null;
}
type Joined = SocketInfo & { anon: string; uid: string; profile: Profile; pos: Pos };

interface Bucket {
  tokens: number;
  at: number;
}

const rid = (): string => crypto.randomUUID().replace(/-/g, "").slice(0, 12);
const num = (v: unknown, d = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
const str = (v: unknown, max: number): string => (typeof v === "string" ? [...v.trim()].slice(0, max).join("") : "");
const isAnon = (v: unknown): v is string => typeof v === "string" && v.length >= 8 && v.length <= 64;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

let BANNED = ""; // extra banned words from env, set by the Durable Object constructor

function cleanProfile(raw: unknown): Profile {
  const p = obj(raw);
  const b = obj(p.band);
  const band =
    p.band && str(b.text, 10)
      ? { text: clean(str(b.text, 10), BANNED), bg: str(b.bg, 16) || "#ffffff", fg: str(b.fg, 16) || "#3a3436" }
      : null;
  return {
    name: clean(str(p.name, 8), BANNED) || "손님",
    job: clean(str(p.job, 12), BANNED),
    kind: isKind(p.kind) ? p.kind : "egg1",
    band,
  };
}

function cleanPos(raw: unknown): Pos {
  const p = obj(raw);
  return { x: num(p.x), y: num(p.y, 0.06), z: num(p.z), ry: num(p.ry) };
}

// Per-type rate limits: [messages per second, burst].
const LIMITS: Partial<Record<ClientMsg["t"], [number, number]>> = {
  study: [0.2, 3],
  move: [12, 24],
  jump: [2, 4],
  emote: [1, 4],
  fx: [1, 3],
  report: [0.1, 3],
  profile: [0.5, 3],
  state: [1, 4],
  mode: [1, 4],
  tag: [0.5, 4],
  alive: [0.2, 3],
  note: [1 / 30, 3],
  notesSeen: [0.5, 3],
};

export class Village extends DurableObject<Env> {
  private sql: SqlStorage;
  private max: number;
  /** Recent chat per room (memory only; lost on eviction, which is fine for "what did I miss"). */
  private history = new Map<string, ChatLine[]>();
  /** Pending move broadcasts per room, flushed together every MOVE_FLUSH_MS. */
  private moveQueue = new Map<string, Map<string, { ws: WebSocket; entry: MoveEntry }>>();
  private moveTimer: ReturnType<typeof setTimeout> | null = null;
  private countTimer: ReturnType<typeof setTimeout> | null = null;
  /** Block lists live in SQLite, not in socket attachments (attachments are capped at 2 KB). */
  private blockCache = new Map<string, string[]>();
  /** Message budgets per socket/IP (in memory; resetting on hibernation is harmless). */
  private budget = new Map<string, Bucket>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.max = Number(env.MAX_USERS) || 100;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS wishes (
        id TEXT PRIMARY KEY, anon TEXT NOT NULL UNIQUE, text TEXT NOT NULL,
        x REAL NOT NULL, y REAL NOT NULL, z REAL NOT NULL,
        hearts INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS cheers (
        wish_id TEXT NOT NULL, anon TEXT NOT NULL, created INTEGER NOT NULL,
        PRIMARY KEY (wish_id, anon)
      );
      CREATE TABLE IF NOT EXISTS reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT, reporter TEXT, target_uid TEXT,
        target_name TEXT, reason TEXT, room TEXT, created INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS bans (anon TEXT PRIMARY KEY, until INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS socket_blocks (sid TEXT PRIMARY KEY, list TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS study (
        anon TEXT PRIMARY KEY, total INTEGER NOT NULL DEFAULT 0,
        egg INTEGER NOT NULL DEFAULT 0, seed INTEGER NOT NULL DEFAULT 0,
        day TEXT NOT NULL DEFAULT '', today INTEGER NOT NULL DEFAULT 0,
        goal TEXT NOT NULL DEFAULT '', updated INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS transfers (
        code TEXT PRIMARY KEY, anon TEXT NOT NULL, profile TEXT, expires INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS days (
        anon TEXT NOT NULL, day TEXT NOT NULL, sec INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (anon, day)
      );
      CREATE INDEX IF NOT EXISTS days_by_day ON days (day);
      CREATE TABLE IF NOT EXISTS sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT, anon TEXT NOT NULL, day TEXT NOT NULL,
        start INTEGER NOT NULL, sec INTEGER NOT NULL DEFAULT 0,
        room TEXT NOT NULL, tag TEXT NOT NULL DEFAULT '', mode TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX IF NOT EXISTS sessions_by_anon ON sessions (anon, day);
      CREATE TABLE IF NOT EXISTS notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT, to_anon TEXT NOT NULL, from_uid TEXT NOT NULL,
        from_name TEXT NOT NULL, from_job TEXT NOT NULL, n INTEGER NOT NULL, created INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS notes_to ON notes (to_anon);
    `);
    // columns added after the first release
    for (const col of [
      "week_goal INTEGER NOT NULL DEFAULT 0",
      "credited_until INTEGER NOT NULL DEFAULT 0",
      "rabbit INTEGER NOT NULL DEFAULT 0",
      "turtle INTEGER NOT NULL DEFAULT 0",
    ]) {
      try {
        this.sql.exec(`ALTER TABLE study ADD COLUMN ${col}`);
      } catch {}
    }
    BANNED = env.BANNED_WORDS || "";
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  // ---- helpers over live sockets (state survives hibernation via attachments)

  private sockets(room?: string): WebSocket[] {
    return this.ctx.getWebSockets(room || undefined);
  }

  private info(ws: WebSocket): SocketInfo | null {
    try {
      return (ws.deserializeAttachment() as SocketInfo | null) || null;
    } catch {
      return null;
    }
  }

  private save(ws: WebSocket, info: SocketInfo): void {
    ws.serializeAttachment(info);
  }

  /** Joined (said hello) sockets only. */
  private members(room?: string): [WebSocket, Joined][] {
    const out: [WebSocket, Joined][] = [];
    for (const ws of this.sockets(room)) {
      const i = this.info(ws);
      if (i && i.joined) out.push([ws, i as Joined]);
    }
    return out;
  }

  private anonsInside(): Set<string> {
    const set = new Set<string>();
    for (const ws of this.sockets()) {
      const i = this.info(ws);
      if (i && i.anon && !i.gone) set.add(i.anon);
    }
    return set;
  }

  private send(ws: WebSocket, msg: ServerMsg | string): void {
    try {
      ws.send(typeof msg === "string" ? msg : JSON.stringify(msg));
    } catch {}
  }

  private getBlocks(sid: string): string[] {
    let list = this.blockCache.get(sid);
    if (!list) {
      const row = this.sql.exec<{ list: string }>("SELECT list FROM socket_blocks WHERE sid = ?", sid).toArray()[0];
      list = row ? (JSON.parse(row.list) as string[]) : [];
      this.blockCache.set(sid, list);
    }
    return list;
  }

  private setBlocks(sid: string, raw: unknown): void {
    const list = Array.isArray(raw)
      ? raw.filter((u): u is string => typeof u === "string" && u.length <= 32).slice(0, 500)
      : [];
    this.blockCache.set(sid, list);
    if (list.length)
      this.sql.exec("INSERT OR REPLACE INTO socket_blocks (sid, list) VALUES (?, ?)", sid, JSON.stringify(list));
    else this.sql.exec("DELETE FROM socket_blocks WHERE sid = ?", sid);
  }

  /** True when either side has blocked the other. */
  private blocks(a: Joined, b: Joined): boolean {
    return this.getBlocks(a.id).includes(b.uid) || this.getBlocks(b.id).includes(a.uid);
  }

  /** Token bucket per key and message kind: `rate` msgs/sec, burst `burst`. */
  private allow(id: string, kind: string, rate: number, burst: number): boolean {
    const key = id + ":" + kind;
    const now = Date.now();
    const b = this.budget.get(key) || { tokens: burst, at: now };
    b.tokens = Math.min(burst, b.tokens + ((now - b.at) / 1000) * rate);
    b.at = now;
    this.budget.set(key, b);
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  }

  private broadcast(room: string, msg: ServerMsg, opts: { except?: WebSocket | null; from?: Joined | null } = {}): void {
    const data = JSON.stringify(msg);
    for (const [ws, i] of this.members(room)) {
      if (ws === opts.except) continue;
      if (opts.from && this.blocks(opts.from, i)) continue;
      this.send(ws, data);
    }
  }

  private scheduleCount(): void {
    if (this.countTimer) return;
    this.countTimer = setTimeout(() => {
      this.countTimer = null;
      this.broadcastCount();
    }, COUNT_DEBOUNCE_MS);
  }

  /** Collect moves and send one {t:"moves"} per room per flush. */
  private queueMove(room: string, ws: WebSocket, entry: MoveEntry): void {
    let q = this.moveQueue.get(room);
    if (!q) this.moveQueue.set(room, (q = new Map()));
    q.set(entry.id, { ws, entry });
    if (!this.moveTimer) this.moveTimer = setTimeout(() => this.flushMoves(), MOVE_FLUSH_MS);
  }

  private flushMoves(): void {
    this.moveTimer = null;
    const queues = this.moveQueue;
    this.moveQueue = new Map();
    for (const [room, q] of queues) {
      const all = [...q.values()];
      for (const [ws] of this.members(room)) {
        const m = all.filter((x) => x.ws !== ws).map((x) => x.entry);
        if (m.length) this.send(ws, { t: "moves", m });
      }
    }
  }

  private pushHistory(room: string, item: ChatLine): void {
    let h = this.history.get(room);
    if (!h) this.history.set(room, (h = []));
    h.push(item);
    if (h.length > CHAT_HISTORY) h.splice(0, h.length - CHAT_HISTORY);
  }

  /** Per-IP token bucket for HTTP endpoints that could be brute-forced. */
  private allowIp(request: Request, kind: string, rate: number, burst: number): boolean {
    const ip = request.headers.get("CF-Connecting-IP") || "local";
    return this.allow("ip:" + ip, kind, rate, burst);
  }

  // ---- study records

  private getStudy(anon: string): StudyRecord | null {
    const r = this.sql
      .exec<StudyRecord & Record<string, SqlStorageValue>>("SELECT total, egg, seed, rabbit, turtle, day, today, goal, updated FROM study WHERE anon = ?", anon)
      .toArray()[0];
    return r
      ? {
          total: r.total,
          egg: r.egg,
          seed: r.seed,
          rabbit: r.rabbit,
          turtle: r.turtle,
          day: r.day,
          today: r.today,
          goal: r.goal,
          updated: r.updated,
        }
      : null;
  }

  // Keep the max of each counter. Growth is capped by wall-clock time since the last update
  // (plus slack), so a tampered client cannot jump levels in one message. The very first
  // record is accepted as-is: it migrates what the browser had stored before sync existed.
  private mergeStudy(anon: string, raw: unknown): StudyRecord | null {
    const m = obj(raw);
    const now = Date.now();
    const old = this.getStudy(anon);
    const n = (v: unknown) => Math.max(0, Math.min(1e8, Math.trunc(num(v))));
    // clients older than the rabbit/turtle families leave those out (0 keeps the stored value)
    const inc = { total: n(m.total), egg: n(m.egg), seed: n(m.seed), rabbit: n(m.rabbit), turtle: n(m.turtle) };
    const day = typeof m.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(m.day) ? m.day : "";
    let today = Math.min(DAY_SEC, n(m.today));
    const goal = clean(str(m.goal, 40), BANNED);
    let rec: StudyRecord;
    if (!old) {
      rec = { ...inc, day, today, goal, updated: now };
    } else {
      const allow = Math.max(0, (now - old.updated) / 1000) * 1.2 + 120;
      const cap = (key: "total" | Family) => Math.max(old[key], Math.min(inc[key], old[key] + allow));
      if (day && old.day === day) today = Math.max(old.today, Math.min(today, old.today + allow));
      else if (day > old.day) today = Math.min(today, allow); // first sync of a new day
      else today = old.today; // stale day from an old tab
      const fresh = !day || day >= old.day;
      rec = {
        total: cap("total"),
        egg: cap("egg"),
        seed: cap("seed"),
        rabbit: cap("rabbit"),
        turtle: cap("turtle"),
        day: day && day >= old.day ? day : old.day,
        today: day && day >= old.day ? today : old.today,
        goal: typeof m.goal === "string" && fresh ? goal : old.goal,
        updated: now,
      };
    }
    this.sql.exec(
      // INSERT OR REPLACE would reset week_goal/credited_until, so upsert only these columns
      `INSERT INTO study (anon, total, egg, seed, rabbit, turtle, day, today, goal, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (anon) DO UPDATE SET total = excluded.total, egg = excluded.egg, seed = excluded.seed,
         rabbit = excluded.rabbit, turtle = excluded.turtle, day = excluded.day, today = excluded.today,
         goal = excluded.goal, updated = excluded.updated`,
      anon,
      Math.round(rec.total),
      Math.round(rec.egg),
      Math.round(rec.seed),
      Math.round(rec.rabbit),
      Math.round(rec.turtle),
      rec.day,
      Math.round(rec.today),
      rec.goal,
      rec.updated,
    );
    return this.getStudy(anon);
  }

  // ---- server-authoritative study (Agora places)

  /** Agora clients may only set today's goal; the first record still migrates local data. */
  private syncStudy(anon: string, raw: unknown): StudyRecord | null {
    const old = this.getStudy(anon);
    if (!old) return this.mergeStudy(anon, raw);
    const m = obj(raw);
    const day = kstDay();
    if (typeof m.goal === "string" && m.day === day) {
      const goal = clean(str(m.goal, 40), BANNED);
      if (old.day === day) this.sql.exec("UPDATE study SET goal = ? WHERE anon = ?", goal, anon);
      else this.sql.exec("UPDATE study SET goal = ?, day = ?, today = 0 WHERE anon = ?", goal, day, anon);
    }
    return this.getStudy(anon);
  }

  private startSession(i: Joined, now: number): void {
    if (!isAgoraRoom(i.room)) return;
    i.sitFrom = now;
    i.aliveAt = Math.max(i.aliveAt || 0, now);
    const tag = isTag(i.tag) ? i.tag : "";
    i.sess = this.sql
      .exec<{ id: number }>(
        "INSERT INTO sessions (anon, day, start, sec, room, tag, mode) VALUES (?, ?, ?, 0, ?, ?, ?) RETURNING id",
        i.anon,
        kstDay(now),
        now,
        i.room,
        tag,
        i.mode || "",
      )
      .one().id;
  }

  /**
   * Credit seated time since the last credit. Time already credited to the same person from
   * another tab is skipped (credited_until), and nothing counts past ALIVE_MS after the last
   * "alive". Returns true when anything was credited.
   */
  private credit(i: Joined, now: number, end: boolean): boolean {
    if (i.sitFrom == null) return false;
    if (!this.getStudy(i.anon))
      this.sql.exec("INSERT INTO study (anon, day, today, updated) VALUES (?, ?, 0, ?)", i.anon, kstDay(now), now);
    const row = this.sql
      .exec<{ credited_until: number }>("SELECT credited_until FROM study WHERE anon = ?", i.anon)
      .one();
    let from = Math.max(i.sitFrom, row.credited_until);
    const until = Math.min(now, (i.aliveAt || i.sitFrom) + ALIVE_MS);
    const fam = familyOfKind(String(i.profile.kind));
    if (!FAMILY_KEYS.includes(fam)) return false; // never interpolate anything else into the SQL below
    let total = 0;
    while (from < until) {
      const day = kstDay(from);
      const next = Math.min(until, dayStart(addDays(day, 1)));
      const sec = Math.round((next - from) / 1000);
      if (sec > 0) {
        this.sql.exec(
          "INSERT INTO days (anon, day, sec) VALUES (?, ?, ?) ON CONFLICT (anon, day) DO UPDATE SET sec = sec + excluded.sec",
          i.anon,
          day,
          sec,
        );
        this.sql.exec(
          `UPDATE study SET total = total + ?1, ${fam} = ${fam} + ?1,
             today = CASE WHEN day = ?2 THEN today + ?1 WHEN day < ?2 THEN ?1 ELSE today END,
             goal = CASE WHEN day < ?2 THEN '' ELSE goal END,
             day = CASE WHEN day < ?2 THEN ?2 ELSE day END,
             updated = ?3
           WHERE anon = ?4`,
          sec,
          day,
          now,
          i.anon,
        );
        total += sec;
      }
      from = next;
    }
    if (until > row.credited_until) this.sql.exec("UPDATE study SET credited_until = ? WHERE anon = ?", until, i.anon);
    if (total && i.sess != null) this.sql.exec("UPDATE sessions SET sec = sec + ? WHERE id = ?", total, i.sess);
    if (end) {
      if (i.sess != null) this.sql.exec("DELETE FROM sessions WHERE id = ? AND sec = 0", i.sess);
      i.sitFrom = null;
      i.sess = null;
    } else i.sitFrom = now;
    if (total) this.villageCache = null;
    return total > 0;
  }

  private stats(anon: string): StatsResponse {
    const today = kstDay();
    const first = addDays(today, -119);
    const rows = this.sql
      .exec<{ day: string; sec: number }>("SELECT day, sec FROM days WHERE anon = ? AND day >= ? ORDER BY day", anon, first)
      .toArray();
    const byDay = new Map(rows.map((r) => [r.day, r.sec]));
    // streak: a day counts from STREAK_MIN_SEC; every 7 days in a row earns a rest token (max 2)
    // that covers one missed day. Today never breaks the streak (it is not over yet).
    let streak = 0;
    let best = 0;
    let rest = 0;
    let restDays: string[] = [];
    for (let d = first; d <= today; d = addDays(d, 1)) {
      if ((byDay.get(d) || 0) >= STREAK_MIN_SEC) {
        streak++;
        if (streak % 7 === 0) rest = Math.min(2, rest + 1);
      } else if (d === today) {
        // not over yet
      } else if (streak > 0 && rest > 0) {
        rest--;
        restDays.push(d);
      } else {
        streak = 0;
        rest = 0;
        restDays = [];
      }
      best = Math.max(best, streak);
    }
    const days: StatsResponse["days"] = [];
    for (let k = 29; k >= 0; k--) {
      const d = addDays(today, -k);
      days.push({ day: d, sec: byDay.get(d) || 0 });
    }
    const monday = mondayOf(today);
    const sum = (from: string) => rows.filter((r) => r.day >= from).reduce((a, r) => a + r.sec, 0);
    const tags = this.sql
      .exec<{ tag: string; sec: number }>(
        "SELECT tag, SUM(sec) AS sec FROM sessions WHERE anon = ? AND day >= ? GROUP BY tag HAVING SUM(sec) > 0 ORDER BY sec DESC",
        anon,
        addDays(today, -29),
      )
      .toArray();
    const st = this.sql
      .exec<{ total: number; week_goal: number }>("SELECT total, week_goal FROM study WHERE anon = ?", anon)
      .toArray()[0];
    return {
      today,
      days,
      weekSec: sum(monday),
      weekGoalSec: st?.week_goal || 0,
      monthSec: sum(addDays(today, -29)),
      total: st?.total || 0,
      streak,
      best,
      rest,
      restDays: restDays.filter((d) => d >= addDays(today, -29)),
      tags,
    };
  }

  private villageCache: { at: number; weekSec: number } | null = null;

  private village(): NonNullable<CountResponse["village"]> {
    const goalSec = (Number(this.env.VILLAGE_GOAL_H) || 300) * 3600;
    const now = Date.now();
    if (!this.villageCache || now - this.villageCache.at > 60_000) {
      const r = this.sql
        .exec<{ s: number | null }>("SELECT SUM(sec) AS s FROM days WHERE day >= ?", mondayOf(kstDay(now)))
        .one();
      this.villageCache = { at: now, weekSec: r.s || 0 };
    }
    return { weekSec: this.villageCache.weekSec, goalSec };
  }

  private jobCounts(): Record<string, number> {
    const seen = new Set<string>();
    const out: Record<string, number> = {};
    for (const [, i] of this.members()) {
      if (i.gone || !isAgoraRoom(i.room) || seen.has(i.anon)) continue;
      seen.add(i.anon);
      out[i.profile.job] = (out[i.profile.job] || 0) + 1;
    }
    return out;
  }

  private pendingNotes(anon: string): Note[] {
    return this.sql
      .exec<{ id: number; from_name: string; from_job: string; n: number; created: number }>(
        "SELECT id, from_name, from_job, n, created FROM notes WHERE to_anon = ? ORDER BY id",
        anon,
      )
      .toArray()
      .map((r) => ({ id: r.id, from: r.from_name, job: r.from_job, n: r.n, ts: r.created }));
  }

  private roomCounts(): Partial<Record<RoomId, number>> {
    const sets = new Map<RoomId, Set<string>>(ALL_ROOMS.map((r) => [r, new Set<string>()]));
    for (const ws of this.sockets()) {
      const i = this.info(ws);
      if (i && i.joined && !i.gone && i.anon) sets.get(i.room)?.add(i.anon);
    }
    return Object.fromEntries([...sets].map(([k, v]) => [k, v.size]));
  }

  private broadcastCount(): void {
    const data = JSON.stringify({ t: "count", n: this.anonsInside().size } satisfies ServerMsg);
    for (const [ws] of this.members()) this.send(ws, data);
  }

  private peer(i: Joined): Peer {
    return {
      id: i.id,
      uid: i.uid,
      profile: i.profile,
      pos: i.pos,
      seat: i.seat ?? null,
      mode: i.mode ?? null,
      state: i.state || "study",
    };
  }

  private async uidFor(anon: string): Promise<string> {
    const salt = this.env.UID_SALT || "tori";
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${anon}`));
    return [...new Uint8Array(buf)]
      .slice(0, 8)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  private isBanned(anon: string): boolean {
    const row = this.sql.exec<{ until: number }>("SELECT until FROM bans WHERE anon = ?", anon).toArray()[0];
    return !!row && row.until > Date.now();
  }

  // ---- HTTP entry

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname.startsWith("/room/")) {
      const room = decodeURIComponent(pathname.slice(6));
      if (!isRoom(room)) return new Response("unknown room", { status: 404 });
      if (request.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
      const pair = new WebSocketPair();
      const [client, server] = [pair[0], pair[1]];
      this.ctx.acceptWebSocket(server, [room]);
      this.save(server, { id: rid(), room, joined: false });
      return new Response(null, { status: 101, webSocket: client });
    }

    if (pathname === "/api/count") {
      const anon = url.searchParams.get("a") || "";
      const inside = this.anonsInside();
      return json({
        n: inside.size,
        max: this.max,
        inside: !!anon && inside.has(anon),
        rooms: this.roomCounts(),
        jobs: this.jobCounts(),
        village: this.village(),
      } satisfies CountResponse);
    }

    if (pathname === "/api/stats") {
      const anon = url.searchParams.get("a") || "";
      if (!isAnon(anon)) return json({ error: "bad request" }, 400);
      // fold in time from a session that is still open, so the numbers are current
      for (const [ws, i] of this.members()) if (i.anon === anon && i.sitFrom != null && this.credit(i, Date.now(), false)) this.save(ws, i);
      return json(this.stats(anon));
    }

    if (pathname === "/api/weekgoal" && request.method === "POST") {
      const body = obj(await request.json().catch(() => null));
      if (!isAnon(body.anon)) return json({ error: "bad request" }, 400);
      const h = Math.max(0, Math.min(100, Math.round(num(body.hours))));
      if (!this.getStudy(body.anon))
        this.sql.exec("INSERT INTO study (anon, day, today, updated) VALUES (?, ?, 0, ?)", body.anon, kstDay(), Date.now());
      this.sql.exec("UPDATE study SET week_goal = ? WHERE anon = ?", h * 3600, body.anon);
      return json({ ok: true });
    }

    if (pathname === "/api/wishes") return json(this.listWishes(url.searchParams.get("me") || ""));

    if (pathname === "/api/wish" && request.method === "POST") {
      const body = obj(await request.json().catch(() => null));
      if (!isAnon(body.anon)) return json({ error: "bad request" }, 400);
      if (this.isBanned(body.anon)) return json({ error: "forbidden" }, 403);
      const text = clean(str(body.text, WISH_MAX), BANNED);
      if (!text) return json({ error: "empty" }, 400);
      const x = num(body.x),
        y = num(body.y),
        z = num(body.z);
      if (Math.hypot(x, z) > 12 || y < -1 || y > 20) return json({ error: "bad position" }, 400);
      const old = this.sql
        .exec<{ id: string; hearts: number }>("SELECT id, hearts FROM wishes WHERE anon = ?", body.anon)
        .toArray()[0];
      if (old) {
        // Editing or re-hanging keeps the star's id and its cheers.
        this.sql.exec("UPDATE wishes SET text = ?, x = ?, y = ?, z = ? WHERE id = ?", text, x, y, z, old.id);
        return json({ wish: { id: old.id, text, x, y, z, hearts: old.hearts, mine: true, cheered: false } satisfies Wish });
      }
      const id = rid();
      this.sql.exec(
        "INSERT INTO wishes (id, anon, text, x, y, z, hearts, created) VALUES (?, ?, ?, ?, ?, ?, 0, ?)",
        id,
        body.anon,
        text,
        x,
        y,
        z,
        Date.now(),
      );
      return json({ wish: { id, text, x, y, z, hearts: 0, mine: true, cheered: false } satisfies Wish });
    }

    if (pathname === "/api/cheer" && request.method === "POST") {
      const body = obj(await request.json().catch(() => null));
      if (!isAnon(body.anon) || typeof body.id !== "string") return json({ ok: false }, 400);
      const w = this.sql.exec<{ anon: string; hearts: number }>("SELECT anon, hearts FROM wishes WHERE id = ?", body.id).toArray()[0];
      if (!w) return json({ ok: false, gone: true }, 404);
      if (w.anon === body.anon) return json({ ok: false, mine: true, hearts: w.hearts });
      const dup = this.sql.exec("SELECT 1 FROM cheers WHERE wish_id = ? AND anon = ?", body.id, body.anon).toArray().length > 0;
      if (dup) return json({ ok: false, dup: true, hearts: w.hearts });
      this.sql.exec("INSERT INTO cheers (wish_id, anon, created) VALUES (?, ?, ?)", body.id, body.anon, Date.now());
      this.sql.exec("UPDATE wishes SET hearts = hearts + 1 WHERE id = ?", body.id);
      return json({ ok: true, hearts: w.hearts + 1 });
    }

    if (pathname === "/api/transfer" && request.method === "POST") {
      const body = obj(await request.json().catch(() => null));
      if (!isAnon(body.anon)) return json({ error: "bad request" }, 400);
      if (!this.allowIp(request, "transfer", 1 / 20, 5)) return json({ error: "too many" }, 429);
      const now = Date.now();
      this.sql.exec("DELETE FROM transfers WHERE expires < ? OR anon = ?", now, body.anon);
      let code = "";
      for (let k = 0; k < 20; k++) {
        const r = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
        code = String(r).padStart(6, "0");
        if (!this.sql.exec("SELECT 1 FROM transfers WHERE code = ?", code).toArray().length) break;
      }
      const profile = body.profile && typeof body.profile === "object" ? JSON.stringify(body.profile).slice(0, 1500) : null;
      this.sql.exec(
        "INSERT OR REPLACE INTO transfers (code, anon, profile, expires) VALUES (?, ?, ?, ?)",
        code,
        body.anon,
        profile,
        now + TRANSFER_TTL_MS,
      );
      return json({ code, ttl: TRANSFER_TTL_MS / 1000 });
    }

    if (pathname === "/api/transfer/claim" && request.method === "POST") {
      // 10 tries per IP per ~minute, so guessing one of 10^6 codes inside 10 minutes is impractical.
      if (!this.allowIp(request, "claim", 1 / 6, 10)) return json({ error: "too many" }, 429);
      const body = obj(await request.json().catch(() => null));
      const code = typeof body.code === "string" ? body.code.replace(/\D/g, "") : "";
      if (code.length !== 6) return json({ error: "bad code" }, 400);
      const row = this.sql
        .exec<{ anon: string; profile: string | null; expires: number }>(
          "SELECT anon, profile, expires FROM transfers WHERE code = ?",
          code,
        )
        .toArray()[0];
      if (!row || row.expires < Date.now()) return json({ error: "expired" }, 404);
      this.sql.exec("DELETE FROM transfers WHERE code = ?", code);
      let profile: unknown = null;
      try {
        profile = row.profile ? JSON.parse(row.profile) : null;
      } catch {}
      return json({ anon: row.anon, profile, study: this.getStudy(row.anon) });
    }

    return json({ error: "not found" }, 404);
  }

  private listWishes(me: string): { wishes: Wish[]; mine: Wish | null } {
    type Row = { id: string; anon: string; text: string; x: number; y: number; z: number; hearts: number };
    const rows = this.sql
      .exec<Row>("SELECT id, anon, text, x, y, z, hearts FROM wishes ORDER BY created DESC LIMIT ?", WISH_LIST_LIMIT)
      .toArray();
    const cheered = new Set(
      me ? this.sql.exec<{ wish_id: string }>("SELECT wish_id FROM cheers WHERE anon = ?", me).toArray().map((r) => r.wish_id) : [],
    );
    let mine: Wish | null = null;
    const wishes = rows.map((r) => {
      const w: Wish = { id: r.id, text: r.text, x: r.x, y: r.y, z: r.z, hearts: r.hearts, mine: !!me && r.anon === me, cheered: cheered.has(r.id) };
      if (w.mine) mine = w;
      return w;
    });
    if (me && !mine) {
      const r = this.sql
        .exec<Omit<Row, "anon">>("SELECT id, text, x, y, z, hearts FROM wishes WHERE anon = ?", me)
        .toArray()[0];
      if (r) mine = { ...r, mine: true, cheered: false };
    }
    return { wishes, mine };
  }

  // ---- WebSocket events

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (typeof raw !== "string" || raw.length > 4096) return;
    let m: ClientMsg;
    try {
      m = JSON.parse(raw) as ClientMsg;
    } catch {
      return;
    }
    if (!m || typeof m.t !== "string") return;
    const info = this.info(ws);
    if (!info) return;

    if (m.t === "hello") return this.onHello(ws, info, m);
    if (!info.joined) return;
    const i = info as Joined;

    const room = i.room;
    const [rate, burst] = LIMITS[m.t] || [5, 20];
    if (!this.allow(i.id, m.t, rate, burst)) return;
    switch (m.t) {
      case "move": {
        const clamp = (v: number, a: number) => Math.max(-a, Math.min(a, v));
        i.pos = {
          x: clamp(num(m.x, i.pos.x), 200),
          y: clamp(num(m.y, i.pos.y), 50),
          z: clamp(num(m.z, i.pos.z), 200),
          ry: num(m.ry, i.pos.ry),
        };
        this.save(ws, i);
        this.queueMove(room, ws, {
          id: i.id,
          x: +i.pos.x.toFixed(2),
          y: +i.pos.y.toFixed(2),
          z: +i.pos.z.toFixed(2),
          ry: +i.pos.ry.toFixed(2),
          w: m.w ? 1 : 0,
        });
        break;
      }
      case "jump":
        this.broadcast(room, { t: "jump", id: i.id }, { except: ws });
        break;
      case "emote": {
        const e = Math.trunc(num(m.e, -1));
        if (e < 0 || e > 10) return;
        this.broadcast(room, { t: "emote", id: i.id, e }, { except: ws, from: i });
        break;
      }
      case "chat": {
        if (QUIET_ROOMS.includes(room)) return this.send(ws, { t: "denied", what: "chat", reason: "quiet" });
        if (this.isBanned(i.anon)) return this.send(ws, { t: "denied", what: "chat", reason: "muted" });
        const now = Date.now();
        if (now - (i.lastChat || 0) < CHAT_GAP_MS) return this.send(ws, { t: "denied", what: "chat", reason: "too-fast" });
        const text = clean(str(m.text, CHAT_MAX), BANNED);
        if (!text) return;
        i.lastChat = now;
        this.save(ws, i);
        this.pushHistory(room, { uid: i.uid, name: i.profile.name, job: i.profile.job, text, ts: now });
        this.broadcast(room, { t: "chat", id: i.id, text }, { from: i });
        break;
      }
      case "sit": {
        const seat = Math.trunc(num(m.seat, -1));
        if (seat < 0 || seat > 500) return;
        const taken = this.members(room).some(([o, oi]) => o !== ws && oi.seat === seat);
        if (taken) return this.send(ws, { t: "denied", what: "sit", seat });
        const now = Date.now();
        this.credit(i, now, true); // switching seats closes the old session
        i.seat = seat;
        i.mode = str(m.mode, 8) || null;
        if (isTag(m.tag)) i.tag = m.tag;
        this.startSession(i, now);
        this.save(ws, i);
        this.broadcast(room, { t: "sit", id: i.id, seat, mode: i.mode }, { except: ws });
        break;
      }
      case "stand": {
        this.credit(i, Date.now(), true);
        i.seat = null;
        i.mode = null;
        if (typeof m.x === "number") i.pos = { ...i.pos, x: num(m.x), y: num(m.y, i.pos.y), z: num(m.z) };
        this.save(ws, i);
        this.broadcast(room, { t: "stand", id: i.id, x: i.pos.x, y: i.pos.y, z: i.pos.z }, { except: ws });
        break;
      }
      case "mode": {
        i.mode = str(m.m, 8) || null;
        this.save(ws, i);
        this.broadcast(room, { t: "mode", id: i.id, m: i.mode }, { except: ws });
        break;
      }
      case "state": {
        i.state = m.s === "away" ? "away" : "study";
        this.save(ws, i);
        this.broadcast(room, { t: "state", id: i.id, s: i.state }, { except: ws });
        break;
      }
      case "profile": {
        i.profile = cleanProfile(m.profile);
        this.save(ws, i);
        this.broadcast(room, { t: "profile", id: i.id, profile: i.profile }, { except: ws });
        break;
      }
      case "fx": {
        const k = m.k === "grow" ? "grow" : "lv";
        this.broadcast(room, { t: "fx", id: i.id, k, kind: k === "grow" ? str(m.kind, 12) : undefined }, { except: ws, from: i });
        break;
      }
      case "blocks":
        this.setBlocks(i.id, m.list);
        break;
      case "report": {
        const target = this.members(room).find(([, oi]) => oi.id === m.id);
        this.sql.exec(
          "INSERT INTO reports (reporter, target_uid, target_name, reason, room, created) VALUES (?, ?, ?, ?, ?, ?)",
          i.uid,
          target ? target[1].uid : null,
          target ? target[1].profile.name : null,
          str(m.reason, 200),
          room,
          Date.now(),
        );
        this.send(ws, { t: "reported" });
        break;
      }
      case "study":
        if (isAgoraRoom(room)) {
          this.credit(i, Date.now(), false);
          this.save(ws, i);
          this.send(ws, { t: "study", study: this.syncStudy(i.anon, m) });
        } else this.send(ws, { t: "study", study: this.mergeStudy(i.anon, m) });
        break;
      case "alive":
        // credit first when the gap was long, so a confirm after it does not count the gap.
        // Not on every "alive" (one a minute while active): each credit writes rows.
        if (Date.now() - (i.aliveAt || 0) > 5 * 60 * 1000) this.credit(i, Date.now(), false);
        i.aliveAt = Date.now();
        this.save(ws, i);
        break;
      case "tag": {
        if (!isTag(m.tag)) return;
        const now = Date.now();
        const seated = i.sitFrom != null;
        if (seated) this.credit(i, now, true);
        i.tag = m.tag;
        if (seated) this.startSession(i, now);
        this.save(ws, i);
        break;
      }
      case "note": {
        const n = Math.trunc(num(m.n, -1));
        if (n < 0 || n >= NOTE_PHRASES.length) return;
        const target = this.members(room).find(([, oi]) => oi.id === m.id);
        if (!target || target[1].anon === i.anon || this.blocks(i, target[1]) || this.isBanned(i.anon))
          return this.send(ws, { t: "noteSent", ok: false });
        const to = target[1].anon;
        this.sql.exec(
          "INSERT INTO notes (to_anon, from_uid, from_name, from_job, n, created) VALUES (?, ?, ?, ?, ?, ?)",
          to,
          i.uid,
          i.profile.name,
          i.profile.job,
          n,
          Date.now(),
        );
        this.sql.exec(
          "DELETE FROM notes WHERE to_anon = ?1 AND id NOT IN (SELECT id FROM notes WHERE to_anon = ?1 ORDER BY id DESC LIMIT ?2)",
          to,
          NOTES_KEEP,
        );
        const notes = this.pendingNotes(to);
        for (const [ows, oi] of this.members()) if (oi.anon === to) this.send(ows, { t: "notes", notes });
        this.send(ws, { t: "noteSent", ok: true });
        break;
      }
      case "notesSeen":
        this.sql.exec("DELETE FROM notes WHERE to_anon = ? AND id <= ?", i.anon, Math.trunc(num(m.upto)));
        break;
      case "moving":
        i.moving = true;
        this.save(ws, i);
        break;
    }
  }

  private async onHello(ws: WebSocket, i: SocketInfo, m: Extract<ClientMsg, { t: "hello" }>): Promise<void> {
    if (i.joined || !isAnon(m.anon)) return;
    const inside = this.anonsInside();
    if (!inside.has(m.anon) && inside.size >= this.max) {
      this.send(ws, { t: "full", n: inside.size, max: this.max });
      try {
        ws.close(4000, "full");
      } catch {}
      return;
    }
    const me: Joined = {
      ...i,
      anon: m.anon,
      uid: await this.uidFor(m.anon),
      profile: cleanProfile(m.profile),
      pos: cleanPos(m.pos),
      seat: null,
      mode: null,
      state: "study",
      joined: true,
    };
    this.setBlocks(me.id, m.blocks);
    this.save(ws, me);

    const peers = this.members(me.room)
      .filter(([o]) => o !== ws)
      .map(([, oi]) => this.peer(oi));
    const blocked = new Set(this.getBlocks(me.id));
    const history = (this.history.get(me.room) || []).filter((h) => !blocked.has(h.uid));
    const snap = m.study && typeof m.study === "object" ? m.study : null;
    const study = !snap ? this.getStudy(me.anon) : isAgoraRoom(me.room) ? this.syncStudy(me.anon, snap) : this.mergeStudy(me.anon, snap);
    this.send(ws, { t: "welcome", you: me.id, peers, history, study });
    if (isAgoraRoom(me.room)) {
      const notes = this.pendingNotes(me.anon);
      if (notes.length) this.send(ws, { t: "notes", notes });
    }
    this.broadcast(me.room, { t: "join", peer: this.peer(me), visit: !!m.visit }, { except: ws });
    this.scheduleCount();
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    this.onGone(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.onGone(ws);
  }

  private onGone(ws: WebSocket): void {
    const i = this.info(ws);
    if (!i || i.gone) return;
    i.gone = true;
    if (i.joined) {
      try {
        this.credit(i as Joined, Date.now(), true);
      } catch {}
    }
    try {
      this.save(ws, i);
    } catch {}
    try {
      ws.close(1000, "bye");
    } catch {}
    this.blockCache.delete(i.id);
    for (const k of this.budget.keys()) if (k.startsWith(i.id + ":")) this.budget.delete(k);
    try {
      this.sql.exec("DELETE FROM socket_blocks WHERE sid = ?", i.id);
    } catch {}
    if (!i.joined) return;
    this.broadcast(i.room, { t: "leave", id: i.id, moved: !!i.moving }, { except: ws });
    this.moveQueue.get(i.room)?.delete(i.id);
    this.scheduleCount();
  }
}
