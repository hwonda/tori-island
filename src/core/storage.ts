// localStorage wrapper: a returning visitor keeps the same identity, character and study record.
import type { Band, Family, Kind } from "../../shared/protocol";

export const KEYS = {
  anon: "tori.anon",
  profile: "tori.profile",
  study: "tori.study",
  settings: "tori.settings",
  blocks: "tori.blocks",
  pomo: "tori.pomo",
  tutorial: "tori.tutorial",
  tag: "tori.tag",
  badge: "tori.badge",
} as const;

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : ((JSON.parse(raw) as T) ?? fallback);
  } catch {
    return fallback;
  }
}

export function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

/** Random id that identifies this browser to the server (never shown to others). */
export function anonId(): string {
  let id = load<string | null>(KEYS.anon, null);
  if (!id) save(KEYS.anon, (id = crypto.randomUUID()));
  return id;
}

/** Saved character. */
export interface SavedProfile {
  name: string;
  job: string;
  family: Family;
  pick: Kind;
  band: Band | null;
}

export interface Settings {
  vol: number;
  bgm: number;
  mute: boolean;
  bubbles: boolean;
  tags: boolean;
  saver: boolean;
}

export const DEFAULT_SETTINGS: Settings = { vol: 0.8, bgm: 0.7, mute: false, bubbles: true, tags: true, saver: false };

export function loadSettings(): Settings {
  return { ...DEFAULT_SETTINGS, ...load<Partial<Settings>>(KEYS.settings, {}) };
}

export interface BlockedUser {
  uid: string;
  name: string;
}
