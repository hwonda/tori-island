// Study time, levels and growth. Rules and storage format:
// levels are counted per family (squirrel = "seed", owl = "egg", rabbit, turtle), level n needs 10 + 5(n-1) minutes.
import { FAMILY_KEYS, FAMILY_KINDS, familyOfKind, type Family, type Kind, type StudyRecord, type StudySnap } from "../../shared/protocol";
import { KEYS, load, save } from "./storage";

export const FAMILIES: Record<Family, readonly [Kind, Kind, Kind]> = FAMILY_KINDS;
/** Level at which the 2nd and 3rd stage of a family unlocks. */
export const STAGE_LEVELS = [5, 15] as const;

export const KIND_NAMES: Record<Kind, string> = {
  seed: "도토리",
  sprout: "다람이",
  flower: "보리",
  egg1: "솜털이",
  egg2: "부엉이",
  bird: "박사",
  rabbit1: "콩콩이",
  rabbit2: "깡총이",
  rabbit3: "달토끼",
  turtle1: "동글이",
  turtle2: "엉금이",
  turtle3: "장수",
};

export const familyOf = familyOfKind;
export const stageOf = (kind: string): number => Math.max(0, FAMILIES[familyOf(kind)].indexOf(kind as Kind));

const minutesFor = (lv: number) => 10 + 5 * (lv - 1);

export interface LevelInfo {
  lv: number;
  /** minutes into the current level */
  into: number;
  /** minutes the current level needs */
  need: number;
}

export function levelOf(sec: number): LevelInfo {
  const min = sec / 60;
  let lv = 1;
  let used = 0;
  while (min >= used + minutesFor(lv)) used += minutesFor(lv++);
  return { lv, into: min - used, need: minutesFor(lv) };
}

/** Seconds of study needed to reach level `lv`. */
export function secToLevel(lv: number): number {
  let m = 0;
  for (let k = 1; k < lv; k++) m += minutesFor(k);
  return m * 60;
}

export function stageForSec(sec: number): number {
  const lv = levelOf(sec).lv;
  return lv >= STAGE_LEVELS[1] ? 2 : lv >= STAGE_LEVELS[0] ? 1 : 0;
}

/** "2시간 10분" / "35분" */
export function fmtDuration(sec: number, ceil = false): string {
  const m = Math.max(0, ceil ? Math.ceil(sec / 60) : Math.floor(sec / 60));
  const h = Math.floor(m / 60);
  return h ? `${h}시간${m % 60 ? ` ${m % 60}분` : ""}` : `${m}분`;
}

import { kstDay } from "../../shared/time";
export { kstDay };

interface StudyData {
  day: string;
  todaySec: number;
  totalSec: number;
  mode: "rest" | "book" | "pc";
  fam: Record<Family, number>;
  goal?: { day: string; text: string };
}

/** The local study record. Persisted every ~10 s of growth and on page hide. */
export class Study {
  private d: StudyData;
  private unsaved = 0;
  /** Set while an adopted identity is being written, so this page does not overwrite it. */
  frozen = false;

  constructor() {
    const raw = load<Partial<StudyData>>(KEYS.study, {});
    this.d = { day: kstDay(), todaySec: 0, totalSec: 0, mode: "book", ...raw, ...((raw.mode as string) === "note" ? { mode: "book" as const } : {}), fam: { egg: 0, seed: 0, rabbit: 0, turtle: 0, ...(raw.fam || {}) } };
    this.rollDay();
  }

  private rollDay(): void {
    const today = kstDay();
    if (this.d.day !== today) {
      this.d.day = today;
      this.d.todaySec = 0;
    }
  }

  get today(): number {
    this.rollDay();
    return this.d.todaySec;
  }
  get total(): number {
    return this.d.totalSec;
  }
  get mode(): "rest" | "book" | "pc" {
    return this.d.mode;
  }
  set mode(m: "rest" | "book" | "pc") {
    this.d.mode = m;
    this.save();
  }
  famSec(f: Family): number {
    return this.d.fam[f] || 0;
  }
  level(f: Family): LevelInfo {
    return levelOf(this.famSec(f));
  }

  get goal(): string {
    this.rollDay();
    return this.d.goal && this.d.goal.day === this.d.day ? this.d.goal.text : "";
  }
  set goal(text: string) {
    this.rollDay();
    this.d.goal = { day: this.d.day, text };
    this.save();
  }

  /** Add seconds of seated study for a family. */
  add(sec: number, fam: Family): void {
    this.rollDay();
    this.d.todaySec += sec;
    this.d.totalSec += sec;
    this.d.fam[fam] = (this.d.fam[fam] || 0) + sec;
    this.unsaved += sec;
    if (this.unsaved > 10) this.save();
  }

  snap(): StudySnap {
    this.rollDay();
    return {
      total: Math.floor(this.d.totalSec),
      egg: Math.floor(this.d.fam.egg || 0),
      seed: Math.floor(this.d.fam.seed || 0),
      rabbit: Math.floor(this.d.fam.rabbit || 0),
      turtle: Math.floor(this.d.fam.turtle || 0),
      day: this.d.day,
      today: Math.floor(this.d.todaySec),
      ...(this.goal ? { goal: this.goal } : {}),
    };
  }

  /**
   * The server's record is the truth in the Agora places (it credits seated time itself).
   * Local counting only fills the gap between syncs, so replace the counters with the server's.
   */
  adopt(r: StudyRecord | null): void {
    if (!r) return;
    this.rollDay();
    this.d.totalSec = r.total || 0;
    for (const f of FAMILY_KEYS) this.d.fam[f] = r[f] || 0;
    if (r.day === this.d.day) {
      this.d.todaySec = r.today || 0;
      if (r.goal && !this.goal) this.d.goal = { day: this.d.day, text: r.goal };
    } else if (r.day < this.d.day) this.d.todaySec = 0;
    this.save();
  }

  /** Take the larger of each counter from the server record. */
  merge(r: StudyRecord | null): void {
    if (!r) return;
    this.rollDay();
    this.d.totalSec = Math.max(this.d.totalSec, r.total || 0);
    for (const f of FAMILY_KEYS) this.d.fam[f] = Math.max(this.d.fam[f] || 0, r[f] || 0);
    if (r.day === this.d.day) {
      this.d.todaySec = Math.max(this.d.todaySec, r.today || 0);
      if (r.goal && !this.goal) this.d.goal = { day: this.d.day, text: r.goal };
    }
    this.save();
  }

  save(): void {
    this.unsaved = 0;
    if (!this.frozen) save(KEYS.study, this.d);
  }
}
