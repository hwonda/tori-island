// Top-level UI: onboarding → world (HUD over the canvas) → leave summary.
import { useEffect, useMemo, useRef, useState } from "react";
import { AGORA_ROOMS, KINDS, TAGS, type AgoraRoom, type Kind, type Tag } from "../../shared/protocol";
import { Audio } from "../core/audio";
import { KEYS, anonId, load, loadSettings, save, type SavedProfile, type Settings } from "../core/storage";
import { createStore, useStore } from "../core/store";
import { Study, familyOf } from "../core/study";
import { Game, type HudState } from "../world/game";
import { Hud } from "./Hud";
import { LeaveSummary } from "./Leave";
import { Onboarding } from "./Onboarding";

function savedProfile(): SavedProfile | null {
  const p = load<Partial<SavedProfile> | null>(KEYS.profile, null);
  if (!p || typeof p.name !== "string" || !p.name) return null;
  const pick: Kind = KINDS.includes(p.pick as Kind) ? (p.pick as Kind) : "seed";
  return { name: p.name, job: p.job ?? "", family: familyOf(pick), pick, band: p.band ?? null };
}

export function App() {
  const study = useMemo(() => new Study(), []);
  const audio = useMemo(() => new Audio(), []);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const store = useMemo(
    () =>
      createStore<HudState>({
        phase: "onboard",
        room: "agora",
        roomTitle: "광장",
        quiet: false,
        online: 0,
        net: "connecting",
        prompt: null,
        seated: false,
        hasDesk: false,
        mode: study.mode,
        todaySec: study.today,
        famSec: 0,
        kind: "seed",
        chat: [],
        toast: null,
        goal: study.goal,
        sessionSec: 0,
        tag: (TAGS as readonly string[]).includes(localStorage.getItem(KEYS.tag) ?? "") ? (localStorage.getItem(KEYS.tag) as Tag) : "기타",
        notes: [],
        person: null,
        check: false,
      }),
    [study],
  );
  const phase = useStore(store, (s) => s.phase);
  const gameRef = useRef<Game | null>(null);
  const [profile, setProfile] = useState<SavedProfile | null>(savedProfile);

  const enter = (p: SavedProfile) => {
    save(KEYS.profile, p);
    setProfile(p);
    audio.unlock();
    gameRef.current?.leave();
    gameRef.current?.renderer.domElement.remove();
    const g = new Game(document.getElementById("world")!, store, study, p, anonId(), audio, settings);
    gameRef.current = g;
    // ?debug exposes the running game to the console (and to test scripts)
    if (new URLSearchParams(location.search).has("debug")) (window as unknown as { __game: Game }).__game = g;
    store.set({ phase: "world" });
    // ?room=harbor opens straight into a place (handy for testing)
    const q = new URLSearchParams(location.search).get("room");
    g.start((AGORA_ROOMS as readonly string[]).includes(q ?? "") ? (q as AgoraRoom) : "agora");
  };

  const updateSettings = (s: Settings) => {
    setSettings(s);
    save(KEYS.settings, s);
    gameRef.current?.applySettings(s);
  };

  const leave = () => {
    gameRef.current?.leave();
    store.set({ phase: "left" });
  };

  useEffect(() => {
    document.body.dataset.phase = phase;
  }, [phase]);

  if (phase === "onboard") return <Onboarding study={study} initial={profile} onEnter={enter} />;
  if (phase === "left")
    return (
      <LeaveSummary
        study={study}
        kind={profile?.pick ?? "seed"}
        sessionSec={store.get().sessionSec}
        onBack={() => profile && enter(profile)}
      />
    );
  return (
    <Hud
      store={store}
      game={gameRef.current!}
      study={study}
      settings={settings}
      onSettings={updateSettings}
      onLeave={leave}
      onEditCharacter={() => {
        gameRef.current?.leave();
        gameRef.current?.renderer.domElement.remove();
        gameRef.current = null;
        store.set({ phase: "onboard" });
      }}
    />
  );
}
