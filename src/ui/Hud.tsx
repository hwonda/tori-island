// In-world HUD: places menu, focus timer, today's goal, chat, emotes, the study card while
// seated, toasts, the first-visit coach and the settings dialog.
import { useEffect, useRef, useState } from "react";
import { AGORA_ROOMS, CHAT_MAX, NOTE_PHRASES, TAGS, type AgoraRoom, type CountResponse, type Tag } from "../../shared/protocol";
import { BRAND } from "../brand";
import { PLACE_TEXT } from "../theme";
import { API_BASE } from "../config";
import { MOVE_KEYS, keyName } from "../core/keys";
import { KEYS, anonId, load, save, type Settings } from "../core/storage";
import { useStore, type Store } from "../core/store";
import { KIND_NAMES, familyOf, fmtDuration, levelOf, type Study } from "../core/study";
import { EMOTES, EMOTE_NAMES } from "../world/avatar";
import type { Game, HudState } from "../world/game";
import { Modal } from "./Modal";
import { Icon } from "./Onboarding";
import { StatsModal } from "./Stats";
import { GiveModal } from "./Transfer";

const PLACES = PLACE_TEXT;

const typing = () => {
  const a = document.activeElement;
  return !!a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA");
};

const clock = (sec: number) => {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
};

interface Props {
  store: Store<HudState>;
  game: Game;
  study: Study;
  settings: Settings;
  onSettings: (s: Settings) => void;
  onLeave: () => void;
  onEditCharacter: () => void;
}

export function Hud({ store, game, study, settings, onSettings, onLeave, onEditCharacter }: Props) {
  const [places, setPlaces] = useState(false);
  const [modal, setModal] = useState<"settings" | "give" | "goal" | "stats" | null>(null);
  const kind = useStore(store, (s) => s.kind);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (typing() || e.metaKey || e.ctrlKey || document.querySelector(".modal-wrap")) return;
      if (keyName(e) === "m") setPlaces((v) => !v);
      if (e.key === "Escape") setPlaces(false);
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, []);

  return (
    <div className="hud">
      <div className="hud-tl">
        <PlacesButton store={store} onClick={() => setPlaces((v) => !v)} />
        {places && <PlacesMenu store={store} onGo={(r) => (game.goRoom(r), setPlaces(false))} onClose={() => setPlaces(false)} />}
        <FocusTimer game={game} store={store} />
        <GoalPill store={store} onEdit={() => setModal("goal")} />
      </div>
      <div className="hud-tr tools">
        <button
          title="사진 찍기"
          aria-label="사진 찍기"
          onClick={async () => {
            const b = await game.screenshot();
            if (!b) return;
            const a = document.createElement("a");
            a.href = URL.createObjectURL(b);
            a.download = `${BRAND}-${new Date().toISOString().slice(0, 10)}.png`;
            a.click();
            URL.revokeObjectURL(a.href);
          }}
        >
          <Glyph d="M4 8h3l2-2.5h6L17 8h3v11H4z M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z" />
        </button>
        <button title="집중 기록" aria-label="집중 기록" onClick={() => setModal("stats")}>
          <Glyph d="M5 19V11 M10 19V6 M15 19v-5 M20 19V9" />
        </button>
        <button title="설정" aria-label="설정" onClick={() => setModal("settings")}>
          <Glyph d="M4 7h10 M18 7h2 M4 17h4 M12 17h8 M16 4.5v5 M10 14.5v5" />
        </button>
        <i className="sep" />
        <button title="나가기" aria-label="나가기" onClick={onLeave}>
          <Glyph d="M14 5h5v14h-5 M10 8l-4 4 4 4 M6 12h9" />
        </button>
      </div>
      <Toast store={store} />
      <Chat store={store} game={game} />
      <Emotes game={game} />
      <Center store={store} game={game} />
      <Coach store={store} />
      <NetBadge store={store} />
      <PersonCard store={store} game={game} />
      <NotesCard store={store} game={game} />
      <CheckModal store={store} game={game} />
      {modal === "stats" && <StatsModal study={study} kind={kind} onClose={() => setModal(null)} />}
      {new URLSearchParams(location.search).has("debug") && <KeyDebug store={store} game={game} />}
      {modal === "settings" && (
        <SettingsModal
          settings={settings}
          onChange={onSettings}
          onClose={() => setModal(null)}
          onGive={() => setModal("give")}
          onEditCharacter={onEditCharacter}
        />
      )}
      {modal === "give" && <GiveModal onClose={() => setModal(null)} />}
      {modal === "goal" && (
        <GoalModal
          initial={study.goal}
          onClose={() => setModal(null)}
          onSave={(g) => {
            game.setGoal(g);
            setModal(null);
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- places

function PlacesButton({ store, onClick }: { store: Store<HudState>; onClick: () => void }) {
  const online = useStore(store, (s) => s.online);
  const title = useStore(store, (s) => s.roomTitle);
  return (
    <button className="pill" onClick={onClick} title="장소 바로 가기 (M)">
      <span className="dot live" />
      <b>{online || 1}명</b>
      <span className="sep" />
      {title}
      <kbd>M</kbd>
    </button>
  );
}

function PlacesMenu({ store, onGo, onClose }: { store: Store<HudState>; onGo: (r: AgoraRoom) => void; onClose: () => void }) {
  const here = useStore(store, (s) => s.room);
  const [data, setData] = useState<CountResponse | null>(null);
  const counts = data?.rooms ?? {};
  useEffect(() => {
    let live = true;
    fetch(`${API_BASE}/api/count?a=${encodeURIComponent(anonId())}`)
      .then((r) => r.json() as Promise<CountResponse>)
      .then((d) => live && setData(d))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return (
    <div className="card menu places" role="menu">
      <header>
        <h3>어디로 갈까요?</h3>
        <button className="x" onClick={onClose} aria-label="닫기">
          ✕
        </button>
      </header>
      {AGORA_ROOMS.map((r) => (
        <button key={r} className={r === here ? "place here" : "place"} onClick={() => onGo(r)} disabled={r === here}>
          <b>{PLACES[r][0]}</b>
          <small>{PLACES[r][1]}</small>
          <em>{r === here ? "여기" : `${counts[r] ?? 0}명`}</em>
        </button>
      ))}
      {data?.jobs && Object.keys(data.jobs).length > 0 && (
        <div className="jobs">
          <small>지금 함께하는 직군</small>
          <div>
            {Object.entries(data.jobs)
              .sort((a, b) => b[1] - a[1])
              .map(([job, n]) => (
                <span key={job} className="chip">
                  {job || "직군 없음"} <b>{n}</b>
                </span>
              ))}
          </div>
        </div>
      )}
      {data?.village && (
        <div className="village">
          <small>
            이번 주 마을 목표 <b>{Math.floor(data.village.weekSec / 3600)}</b> / {Math.round(data.village.goalSec / 3600)}시간
          </small>
          <span className="bar">
            <i style={{ width: `${Math.min(100, (data.village.weekSec / data.village.goalSec) * 100)}%` }} />
          </span>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- focus timer (pomodoro) and goal

interface Pomo {
  len: "25" | "50";
  phase: "idle" | "focus" | "rest";
  end: number;
  /** ms left while the focus countdown is held (not seated); absent while it runs */
  left?: number;
}
const POMO: Record<Pomo["len"], [number, number]> = { "25": [25, 5], "50": [50, 10] };

function FocusTimer({ game, store }: { game: Game; store: Store<HudState> }) {
  const seated = useStore(store, (s) => s.seated);
  const [p, setP] = useState<Pomo>(() => load<Pomo>(KEYS.pomo, { len: "25", phase: "idle", end: 0 }));
  const [now, setNow] = useState(Date.now());
  const [open, setOpen] = useState(false);
  const set = (n: Pomo) => {
    setP(n);
    save(KEYS.pomo, n);
  };
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  // focus time only runs while seated: standing up holds it, sitting down again carries on
  useEffect(() => {
    if (p.phase !== "focus") return;
    const t = Date.now();
    if (!seated && p.left == null) set({ ...p, left: Math.max(0, p.end - t) });
    else if (seated && p.left != null) {
      setNow(t);
      set({ len: p.len, phase: "focus", end: t + p.left });
    }
  }, [seated, p]);
  useEffect(() => {
    if (p.phase === "idle" || p.left != null || now < p.end) return;
    const [f, r] = POMO[p.len];
    if (p.phase === "focus") {
      set({ ...p, phase: "rest", end: Date.now() + r * 60_000 });
      game.notify("집중 시간이 끝났어요. 잠깐 쉬어요", "timer_done");
    } else {
      set({ ...p, phase: "focus", end: Date.now() + f * 60_000 });
      game.notify("다시 집중할 시간이에요", "break_end");
    }
  }, [now, p, game]);
  const held = p.phase === "focus" && p.left != null;
  // rounded down, so a 50 minute timer starts at 49:59 rather than 50:00 (or 50:01)
  const left = Math.max(0, Math.ceil((held ? p.left! : p.end - now) / 1000) - 1);
  const label =
    p.phase === "idle"
      ? "집중 타이머"
      : `${p.phase === "focus" ? (held ? "멈춤" : "집중") : "휴식"} ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  return (
    <div className="timer-wrap">
      <button className={`pill timer ${p.phase}${held ? " held" : ""}`} title={held ? "자리에 앉으면 다시 흘러가요" : undefined} onClick={() => setOpen((v) => !v)}>
        <span className="dot" />
        {label}
      </button>
      {open && (
        <div className="card menu timer-menu">
          {p.phase === "idle" ? (
            (Object.keys(POMO) as Pomo["len"][]).map((len) => (
              <button
                key={len}
                className="btn"
                onClick={() => {
                  const t = Date.now();
                  setNow(t);
                  set(seated ? { len, phase: "focus", end: t + POMO[len][0] * 60_000 } : { len, phase: "focus", end: 0, left: POMO[len][0] * 60_000 });
                  setOpen(false);
                }}
              >
                {POMO[len][0]}분 집중 · {POMO[len][1]}분 휴식
              </button>
            ))
          ) : (
            <button
              className="btn"
              onClick={() => {
                set({ ...p, phase: "idle", end: 0 });
                setOpen(false);
              }}
            >
              타이머 멈추기
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function GoalPill({ store, onEdit }: { store: Store<HudState>; onEdit: () => void }) {
  const goal = useStore(store, (s) => s.goal);
  return (
    <button className={goal ? "pill goal set" : "pill goal"} onClick={onEdit} title="오늘의 목표">
      🫒 <span>{goal || "오늘의 목표 정하기"}</span>
    </button>
  );
}

function GoalModal({ initial, onSave, onClose }: { initial: string; onSave: (g: string) => void; onClose: () => void }) {
  const [v, setV] = useState(initial);
  return (
    <Modal title="오늘의 목표" onClose={onClose}>
      <p className="desc">한국 시간 자정이 지나면 비워져요.</p>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          onSave([...v.trim()].slice(0, 40).join(""));
        }}
      >
        <input value={v} maxLength={40} onChange={(e) => setV(e.target.value)} placeholder="예: 자료구조 3단원 끝내기" autoFocus />
        <button className="btn primary">정하기</button>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- chat, emotes, toasts

function Chat({ store, game }: { store: Store<HudState>; game: Game }) {
  const chat = useStore(store, (s) => s.chat);
  const quiet = useStore(store, (s) => s.quiet);
  const [text, setText] = useState("");
  const [fresh, setFresh] = useState(true);
  const [focused, setFocused] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      // ignore an Enter that started in another field (e.g. submitting the first screen)
      const from = e.target instanceof Element ? e.target : null;
      if (from?.closest("input, textarea, button, select")) return;
      if (e.key === "Enter" && !e.isComposing && !typing() && !document.querySelector(".modal-wrap")) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, []);
  useEffect(() => {
    setFresh(true);
    log.current?.scrollTo({ top: 1e6 });
    const t = setTimeout(() => setFresh(false), 9000);
    return () => clearTimeout(t);
  }, [chat]);
  if (quiet) return <div className="quiet">🤫 조용히 공부하는 곳이에요. 대화는 광장이나 카페에서 해요</div>;
  return (
    <div className={fresh ? "chat" : "chat faded"}>
      <div className="chat-log" ref={log} aria-live="polite">
        {chat.slice(-8).map((c) => (
          <p key={c.key} className={c.past ? "past" : c.mine ? "mine" : ""}>
            {c.job && <i>[{c.job}]</i>}
            <b>{c.name}</b> {c.text}
          </p>
        ))}
      </div>
      <form
        className={focused ? "chat-row typing" : "chat-row"}
        onSubmit={(e) => {
          e.preventDefault();
          game.chat(text);
          setText("");
          input.current?.blur();
        }}
      >
        <input
          ref={input}
          value={text}
          maxLength={CHAT_MAX}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && input.current?.blur()}
          onFocus={() => (setFresh(true), setFocused(true))}
          onBlur={() => setFocused(false)}
          placeholder="Enter로 주변 친구들과 대화하기"
          aria-label="채팅 입력"
        />
        <span className="count">
          {[...text].length}/{CHAT_MAX}
        </span>
        <button className="send" aria-label="보내기">
          ↑
        </button>
      </form>
    </div>
  );
}

function Emotes({ game }: { game: Game }) {
  return (
    <div className="emotes">
      {EMOTES.map((e, i) => (
        <button key={e} onClick={() => game.emote(i)} title={`${EMOTE_NAMES[i]} (${i + 1})`} aria-label={EMOTE_NAMES[i]}>
          {e}
          <kbd>{i + 1}</kbd>
        </button>
      ))}
    </div>
  );
}

function Toast({ store }: { store: Store<HudState> }) {
  const toast = useStore(store, (s) => s.toast);
  const [shown, setShown] = useState<HudState["toast"]>(null);
  useEffect(() => {
    if (!toast) return;
    setShown(toast);
    const t = setTimeout(() => setShown(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);
  return shown ? (
    <div className="toast" key={shown.key}>
      {shown.text}
    </div>
  ) : null;
}

function NetBadge({ store }: { store: Store<HudState> }) {
  const net = useStore(store, (s) => s.net);
  if (net === "open") return null;
  const text = net === "full" ? "정원이 다 찼어요" : net === "closed" ? "서버에 연결되지 않아요 · 다시 시도하는 중" : "연결하는 중…";
  return <div className="net">{text}</div>;
}

/** A 24×24 line icon. */
function Glyph({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

// ---------------------------------------------------------------- centre: prompt or study card

function Center({ store, game }: { store: Store<HudState>; game: Game }) {
  const seated = useStore(store, (s) => s.seated);
  const prompt = useStore(store, (s) => s.prompt);
  if (!seated)
    return prompt ? (
      <div className="prompt" id="prompt">
        <kbd>F</kbd> {prompt}
      </div>
    ) : null;
  return <StudyCard store={store} game={game} />;
}

function StudyCard({ store, game }: { store: Store<HudState>; game: Game }) {
  const s = useStore(store, (x) => x);
  const lv = levelOf(s.famSec);
  const fam = familyOf(s.kind);
  return (
    <div className="card study">
      <Icon kind={s.kind} size={54} />
      <div className="study-main">
        <div className="study-time">
          <strong>{clock(s.sessionSec)}</strong>
          <small>오늘 {fmtDuration(s.todaySec)}</small>
        </div>
        <div className="level">
          <span className="lv">Lv.{lv.lv}</span>
          <span className="who">{KIND_NAMES[s.kind]}</span>
          <span className="bar">
            <i style={{ width: `${Math.min(100, (lv.into / lv.need) * 100)}%` }} />
          </span>
          <small>
            다음까지 <b>{Math.max(1, Math.ceil(lv.need - lv.into))}분</b>
          </small>
        </div>
      </div>
      <label className="tag-pick" title="무엇에 집중하나요">
        <span>#</span>
        <select value={s.tag} onChange={(e) => game.setTag(e.target.value as Tag)} aria-label="집중 주제">
          {TAGS.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      {s.hasDesk && (
        <div className="seg">
          <button className={s.mode === "rest" ? "on" : ""} onClick={() => game.setMode("rest")} title="그냥 쉬기">
            ☕
          </button>
          <button className={s.mode === "book" ? "on" : ""} onClick={() => game.setMode("book")} title="책">
            📖
          </button>
          <button className={s.mode === "pc" ? "on" : ""} onClick={() => game.setMode("pc")} title="노트북">
            💻
          </button>
        </div>
      )}
      <span className="key-hint" data-fam={fam}>
        <kbd>F</kbd> 일어나기
      </span>
    </div>
  );
}

// ---------------------------------------------------------------- coach (first visit)

function Coach({ store }: { store: Store<HudState> }) {
  const [step, setStep] = useState(() => (load<boolean>(KEYS.tutorial, false) ? 3 : 0));
  const seated = useStore(store, (s) => s.seated);
  useEffect(() => {
    if (step !== 0) return;
    const k = (e: KeyboardEvent) => MOVE_KEYS.includes(keyName(e)) && setStep(1);
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [step]);
  useEffect(() => {
    if (step === 1 && seated) setStep(2);
  }, [seated, step]);
  useEffect(() => {
    if (step !== 2) return;
    const k = (e: KeyboardEvent) => /^[1-6]$/.test(keyName(e)) && setStep(3);
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [step]);
  useEffect(() => {
    if (step === 3) save(KEYS.tutorial, true);
  }, [step]);
  if (step >= 3) return null;
  const text = [
    <>
      <kbd>W</kbd>
      <kbd>A</kbd>
      <kbd>S</kbd>
      <kbd>D</kbd> 로 걸어 보세요
    </>,
    <>
      벤치나 의자 가까이에서 <kbd>F</kbd> 를 누르면 앉으면 집중 시간이 쌓여요. 문 앞에서 <kbd>F</kbd> 를 누르면 들어가요
    </>,
    <>
      <kbd>1</kbd> 을 눌러 주변 친구에게 인사해요
    </>,
  ][step];
  return (
    <div className="coach card">
      <small>{step + 1}/3</small>
      <span>{text}</span>
      <button className="link" onClick={() => setStep(3)}>
        건너뛰기
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- settings

function SettingsModal({
  settings,
  onChange,
  onClose,
  onGive,
  onEditCharacter,
}: {
  settings: Settings;
  onChange: (s: Settings) => void;
  onClose: () => void;
  onGive: () => void;
  onEditCharacter: () => void;
}) {
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...settings, [k]: v });
  const toggle = (k: "mute" | "bubbles" | "tags" | "saver", label: string, hint?: string) => (
    <label className="row">
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <input type="checkbox" className="switch" checked={settings[k]} onChange={(e) => set(k, e.target.checked)} />
    </label>
  );
  return (
    <Modal title="설정" onClose={onClose}>
      <div className="settings">
        <label className="row">
          <span>배경음악</span>
          <input type="range" min={0} max={1} step={0.05} value={settings.bgm} onChange={(e) => set("bgm", Number(e.target.value))} />
        </label>
        <label className="row">
          <span>전체 소리</span>
          <input type="range" min={0} max={1} step={0.05} value={settings.vol} onChange={(e) => set("vol", Number(e.target.value))} />
        </label>
        {toggle("mute", "소리 끄기")}
        {toggle("bubbles", "말풍선 보기")}
        {toggle("tags", "이름표 보기")}
        {toggle("saver", "절전 모드", "노트북이 뜨거울 때 켜 주세요")}
        <div className="row buttons">
          <button className="btn" onClick={onEditCharacter}>
            캐릭터 바꾸기
          </button>
          <button className="btn" onClick={onGive}>
            다른 기기로 옮기기
          </button>
        </div>
        <p className="desc small">
          <kbd>F</kbd> 앉기·일어나기·문 열기, 마우스를 좌우로 끌면 회전, 위아래로 끌면 높이, 휠로 확대·축소, <kbd>Q</kbd>
          <kbd>E</kbd> 회전, <kbd>Z</kbd>
          <kbd>C</kbd> 높이
        </p>
      </div>
    </Modal>
  );
}

// ?debug: shows what the last key press looked like and what might be swallowing it.
function KeyDebug({ store, game }: { store: Store<HudState>; game: Game }) {
  const [info, setInfo] = useState("키를 눌러 보세요");
  const [perf, setPerf] = useState("");
  // frame pacing, twice a second (only with ?debug)
  useEffect(() => {
    const gpu = game.gpuName();
    const t = setInterval(() => {
      const p = game.perfInfo();
      setPerf(
        `${p.fps} fps · 평균 ${p.avg.toFixed(1)} ms · 최악 ${p.worst.toFixed(1)} ms · 화면 ${p.refresh.toFixed(0)} Hz · 배율 ${p.dpr} · 품질 ${p.quality} · ${p.w}×${p.h} · ${gpu}`,
      );
    }, 500);
    return () => clearInterval(t);
  }, [game]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const a = document.activeElement;
      setInfo(
        `key="${e.key}" code="${e.code}" keyCode=${e.keyCode} → ${keyName(e)} | 포커스: ${a?.tagName.toLowerCase()}${a?.className ? "." + a.className : ""} | 창: ${document.querySelector(".modal-wrap") ? "열림" : "없음"} | 단계: ${store.get().phase}`,
      );
    };
    addEventListener("keydown", k, true);
    return () => removeEventListener("keydown", k, true);
  }, [store]);
  return (
    <div className="key-debug">
      {info}
      <br />
      {perf}
    </div>
  );
}

// ---------------------------------------------------------------- people, notes, the "still studying?" check

function PersonCard({ store, game }: { store: Store<HudState>; game: Game }) {
  const p = useStore(store, (s) => s.person);
  const [reporting, setReporting] = useState(false);
  useEffect(() => setReporting(false), [p?.id]);
  useEffect(() => {
    if (!p) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && store.set({ person: null });
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [p, store]);
  if (!p) return null;
  const left = Math.min(innerWidth - 300, Math.max(12, p.x + 14));
  const top = Math.min(innerHeight - 380, Math.max(12, p.y - 40));
  return (
    <div className="card person" style={{ left, top }} role="dialog" aria-label={`${p.name} 카드`}>
      <header>
        <Icon kind={p.kind} size={44} />
        <div>
          <b>{p.name}</b>
          <small>
            {p.job && `${p.job} · `}
            {p.away ? "잠시 자리 비움" : p.seated ? "집중 중" : "산책 중"}
          </small>
        </div>
        <button className="x" onClick={() => store.set({ person: null })} aria-label="닫기">
          ✕
        </button>
      </header>
      {!reporting ? (
        <>
          <small className="label">응원 쪽지 남기기{p.away ? " (돌아오면 보여요)" : ""}</small>
          <div className="phrases">
            {NOTE_PHRASES.map((t, i) => (
              <button key={t} className="btn small" onClick={() => game.sendNote(p.id, i)}>
                {t}
              </button>
            ))}
          </div>
          <button className="link danger" onClick={() => setReporting(true)}>
            신고하기
          </button>
        </>
      ) : (
        <div className="phrases">
          <small className="label">어떤 문제인가요?</small>
          {["욕설·비하", "도배", "불쾌한 이름", "기타"].map((r) => (
            <button
              key={r}
              className="btn small"
              onClick={() => {
                game.report(p.id, r);
                store.set({ person: null });
              }}
            >
              {r}
            </button>
          ))}
          <button className="link" onClick={() => setReporting(false)}>
            취소
          </button>
        </div>
      )}
    </div>
  );
}

function NotesCard({ store, game }: { store: Store<HudState>; game: Game }) {
  const notes = useStore(store, (s) => s.notes);
  const [open, setOpen] = useState(false);
  if (!notes.length) return null;
  return (
    <>
      <button className="pill notes-pill" onClick={() => setOpen(true)}>
        📮 응원 쪽지 <b>{notes.length}</b>
      </button>
      {open && (
        <Modal
          title="응원 쪽지가 왔어요"
          onClose={() => {
            setOpen(false);
            game.readNotes();
          }}
        >
          <ul className="notes">
            {notes.map((n) => (
              <li key={n.id}>
                <p>{NOTE_PHRASES[n.n] ?? ""}</p>
                <small>
                  {n.job && `[${n.job}] `}
                  {n.from} · {new Date(n.ts).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" })}
                </small>
              </li>
            ))}
          </ul>
        </Modal>
      )}
    </>
  );
}

function CheckModal({ store, game }: { store: Store<HudState>; game: Game }) {
  const check = useStore(store, (s) => s.check);
  if (!check) return null;
  return (
    <Modal title="아직 집중하고 있나요?" onClose={() => game.confirmAlive()}>
      <p className="desc">한동안 움직임이 없었어요. 10분 안에 대답이 없으면 자리에서 일어나고, 그때까지의 시간만 저장해요.</p>
      <button className="btn primary" onClick={() => game.confirmAlive()} autoFocus>
        네, 집중하고 있어요
      </button>
    </Modal>
  );
}
