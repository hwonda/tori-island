// Study statistics (server record): today / week / streak tiles, a 30-day bar chart, time by tag,
// the weekly goal, badges, and the shareable proof card.
import { useEffect, useMemo, useState } from "react";
import { BADGES, STREAK_MIN_SEC, type StatsResponse } from "../../shared/protocol";
import { BRAND } from "../brand";
import { API_BASE } from "../config";
import { anonId } from "../core/storage";
import { KIND_NAMES, familyOf, fmtDuration, levelOf, type Study } from "../core/study";
import { iconSvg } from "../world/characters";
import { Modal } from "./Modal";

export async function fetchStats(): Promise<StatsResponse | null> {
  try {
    const r = await fetch(`${API_BASE}/api/stats?a=${encodeURIComponent(anonId())}`);
    return r.ok ? ((await r.json()) as StatsResponse) : null;
  } catch {
    return null;
  }
}

const md = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;
const hours = (sec: number) => sec / 3600;

export function StatsModal({ study, kind, onClose }: { study: Study; kind: string; onClose: () => void }) {
  const [s, setS] = useState<StatsResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [table, setTable] = useState(false);
  const [goalH, setGoalH] = useState("");
  const [saving, setSaving] = useState(false);
  const [making, setMaking] = useState(false);

  const load = () =>
    fetchStats().then((r) => {
      if (!r) return setFailed(true);
      setS(r);
      setGoalH(r.weekGoalSec ? String(Math.round(r.weekGoalSec / 3600)) : "");
    });
  useEffect(() => {
    load();
  }, []);

  const saveGoal = async () => {
    setSaving(true);
    await fetch(`${API_BASE}/api/weekgoal`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ anon: anonId(), hours: Number(goalH) || 0 }),
    }).catch(() => {});
    setSaving(false);
    load();
  };

  return (
    <Modal title="집중 기록" onClose={onClose} wide>
      {!s ? (
        <p className="desc">{failed ? "기록을 불러오지 못했어요. 잠시 뒤에 다시 열어 주세요" : "불러오는 중…"}</p>
      ) : (
        <div className="stats">
          <div className="tiles">
            <Tile label="오늘" value={fmtDuration(s.days[s.days.length - 1]?.sec ?? 0)} />
            <Tile
              label="이번 주"
              value={fmtDuration(s.weekSec)}
              sub={s.weekGoalSec ? `목표 ${Math.round(s.weekGoalSec / 3600)}시간` : "목표 없음"}
              meter={s.weekGoalSec ? s.weekSec / s.weekGoalSec : undefined}
            />
            <Tile
              label="연속 출석"
              value={`${s.streak}일`}
              sub={`최고 ${s.best}일 · 쉼표권 ${s.rest}개`}
            />
            <Tile label="누적" value={fmtDuration(s.total)} sub={badgeOf(s.total)?.name ?? "첫 배지까지 " + fmtDuration(BADGES[0].h * 3600 - s.total, true)} />
          </div>

          <section>
            <header className="stats-head">
              <h3>최근 30일</h3>
              <button className="link" onClick={() => setTable((v) => !v)}>
                {table ? "그래프로 보기" : "표로 보기"}
              </button>
            </header>
            {table ? <DayTable s={s} /> : <DayChart s={s} />}
            <p className="desc small">
              하루 {STREAK_MIN_SEC / 60}분 이상 앉아서 집중하면 출석이에요. 7일 연속마다 쉼표권이 1개 생기고(최대 2개), 빠진 하루를 대신 채워 줘요.
            </p>
          </section>

          <div className="stats-two">
            <section>
              <h3>무엇에 집중했나요 (30일)</h3>
              <TagBars tags={s.tags} />
            </section>
            <section>
              <h3>주간 목표</h3>
              <form
                className="row goal-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  saveGoal();
                }}
              >
                <input
                  type="number"
                  min={0}
                  max={100}
                  inputMode="numeric"
                  value={goalH}
                  onChange={(e) => setGoalH(e.target.value)}
                  placeholder="예: 20"
                  aria-label="주간 목표 시간"
                />
                <span>시간</span>
                <button className="btn" disabled={saving}>
                  정하기
                </button>
              </form>
              <h3>배지</h3>
              <ul className="badges">
                {BADGES.map((b) => {
                  const got = s.total >= b.h * 3600;
                  return (
                    <li key={b.h} className={got ? "got" : ""} title={got ? `${b.h}시간 달성` : `${fmtDuration(b.h * 3600 - s.total, true)} 남음`}>
                      <span>{got ? b.icon : "🔒"}</span>
                      <b>{b.name}</b>
                      <small>{got ? `${b.h}시간` : `${fmtDuration(b.h * 3600 - s.total, true)} 남음`}</small>
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>

          <div className="row buttons">
            <button
              className="btn primary"
              disabled={making}
              onClick={async () => {
                setMaking(true);
                await saveProofCard(study, kind, s);
                setMaking(false);
              }}
            >
              오늘의 집중 인증 카드 저장
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function Tile({ label, value, sub, meter }: { label: string; value: string; sub?: string; meter?: number }) {
  return (
    <div className="tile">
      <small>{label}</small>
      <strong>{value}</strong>
      {meter != null && (
        <span className="bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(1, meter) * 100)}>
          <i style={{ width: `${Math.min(100, meter * 100)}%` }} />
        </span>
      )}
      {sub && <em>{sub}</em>}
    </div>
  );
}

export function badgeOf(totalSec: number) {
  return [...BADGES].reverse().find((b) => totalSec >= b.h * 3600) ?? null;
}

// ---- 30-day chart: one series, one hue; hover shows the day; rest-token days are marked below

function niceMax(h: number): number {
  for (const m of [1, 2, 3, 4, 6, 8, 10, 12, 16, 20, 24]) if (h <= m) return m;
  return 24;
}

function DayChart({ s }: { s: StatsResponse }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = 200;
  const L = 34;
  const B = 28;
  const T = 10;
  const max = niceMax(Math.max(1, ...s.days.map((d) => hours(d.sec))));
  const step = (W - L - 4) / s.days.length;
  const bw = step - 2; // 2px gap between bars
  const y = (h: number) => T + (H - T - B) * (1 - h / max);
  const ticks = useMemo(() => {
    const n = max <= 4 ? max : max / 2 <= 6 ? max / 2 : 4;
    return Array.from({ length: n + 1 }, (_, k) => (max / n) * k);
  }, [max]);
  const rest = new Set(s.restDays);
  const d = hover != null ? s.days[hover] : null;
  return (
    <div className="chart" onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="최근 30일 하루 집중 시간 막대그래프">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W} y1={y(t)} y2={y(t)} className="grid" />
            <text x={L - 6} y={y(t) + 4} className="axis" textAnchor="end">
              {Number.isInteger(t) ? t : t.toFixed(1)}h
            </text>
          </g>
        ))}
        {s.days.map((day, i) => {
          const x = L + 2 + i * step;
          const h = hours(day.sec);
          const top = y(h);
          const base = y(0);
          const today = i === s.days.length - 1;
          return (
            <g key={day.day} onMouseEnter={() => setHover(i)}>
              {/* hit target taller and wider than the bar */}
              <rect x={x - 1} y={T} width={step} height={H - T - B + 4} fill="transparent" />
              {day.sec > 0 && (
                <path
                  className={hover === i ? "bar-mark on" : "bar-mark"}
                  d={`M${x},${base} V${Math.min(base - 1, top + 4)} q0,-4 4,-4 h${bw - 8} q4,0 4,4 V${base} Z`}
                />
              )}
              {rest.has(day.day) && (
                <text x={x + bw / 2} y={base + 12} className="axis rest" textAnchor="middle">
                  쉼
                </text>
              )}
              {(i % 7 === 2 || today) && (
                <text x={x + bw / 2} y={H - 4} className={today ? "axis today" : "axis"} textAnchor="middle">
                  {today ? "오늘" : md(day.day)}
                </text>
              )}
            </g>
          );
        })}
        <line x1={L} x2={W} y1={y(0)} y2={y(0)} className="baseline" />
      </svg>
      {d && hover != null && (
        <div className="tip" style={{ left: `${((L + 2 + hover * step + bw / 2) / W) * 100}%` }}>
          <b>{md(d.day)}</b> {d.sec ? fmtDuration(d.sec) : "기록 없음"}
          {rest.has(d.day) && <small> · 쉼표권 사용</small>}
        </div>
      )}
    </div>
  );
}

function DayTable({ s }: { s: StatsResponse }) {
  const rest = new Set(s.restDays);
  return (
    <div className="day-table">
      <table>
        <thead>
          <tr>
            <th>날짜</th>
            <th>집중 시간</th>
            <th>출석</th>
          </tr>
        </thead>
        <tbody>
          {[...s.days].reverse().map((d) => (
            <tr key={d.day}>
              <td>{d.day}</td>
              <td>{d.sec ? fmtDuration(d.sec) : "-"}</td>
              <td>{d.sec >= STREAK_MIN_SEC ? "출석" : rest.has(d.day) ? "쉼표권" : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TagBars({ tags }: { tags: StatsResponse["tags"] }) {
  if (!tags.length) return <p className="desc small">집중 카드에서 무엇을 하는지 고르면 여기에 모여요.</p>;
  const total = tags.reduce((n, t) => n + t.sec, 0) || 1;
  return (
    <ul className="tag-bars">
      {tags.map((t) => (
        <li key={t.tag || "none"} title={`${t.tag || "고르지 않음"} ${fmtDuration(t.sec)}`}>
          <span className="name">
            {t.tag || "고르지 않음"} <span className="val">· {fmtDuration(t.sec)}</span>
          </span>
          <span className="track">
            <i style={{ width: `${(t.sec / total) * 100}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

// ---- proof card (1080 × 1350 PNG)

async function svgImage(svg: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await img.decode();
  return img;
}

export async function saveProofCard(study: Study, kind: string, s: StatsResponse | null): Promise<void> {
  await document.fonts?.ready;
  const W = 1080;
  const H = 1350;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const css = getComputedStyle(document.documentElement);
  const v = (n: string, d: string) => css.getPropertyValue(n).trim() || d;
  const aegean = v("--aegean", "#2e6fb0");
  const gold = v("--gold", "#d9a441");
  const ink = v("--ink", "#2f2b33");
  const soft = v("--ink-soft", "#6c6570");
  const display = "'Gowun Batang', serif";
  const ui = "Pretendard, 'Apple SD Gothic Neo', sans-serif";

  g.fillStyle = "#fbf6ea";
  g.fillRect(0, 0, W, H);
  // meander border
  g.strokeStyle = gold;
  g.lineWidth = 6;
  g.strokeRect(40, 40, W - 80, H - 80);
  g.lineWidth = 4;
  for (let x = 70; x < W - 90; x += 48) {
    for (const yy of [70, H - 94]) {
      g.beginPath();
      g.moveTo(x, yy + 24);
      g.lineTo(x, yy);
      g.lineTo(x + 30, yy);
      g.lineTo(x + 30, yy + 16);
      g.lineTo(x + 14, yy + 16);
      g.lineTo(x + 14, yy + 8);
      g.stroke();
    }
  }

  const today = s?.today ?? new Date().toISOString().slice(0, 10);
  const todaySec = Math.max(study.today, s?.days[s.days.length - 1]?.sec ?? 0);
  g.textAlign = "center";
  g.fillStyle = aegean;
  g.font = `700 64px ${display}`;
  g.fillText(BRAND, W / 2, 200);
  g.fillStyle = soft;
  g.font = `500 34px ${ui}`;
  const [yy, mm, dd] = today.split("-").map(Number);
  g.fillText(`${yy}년 ${mm}월 ${dd}일 집중 인증`, W / 2, 256);

  const icon = await svgImage(iconSvg(kind));
  g.fillStyle = "#ffffff";
  g.beginPath();
  g.arc(W / 2, 450, 140, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = aegean;
  g.lineWidth = 8;
  g.stroke();
  g.drawImage(icon, W / 2 - 110, 340, 220, 220);

  g.fillStyle = ink;
  g.font = `800 132px ${ui}`;
  g.fillText(fmtDuration(todaySec), W / 2, 760);
  g.fillStyle = soft;
  g.font = `500 36px ${ui}`;
  g.fillText("오늘 집중한 시간", W / 2, 818);

  if (study.goal) {
    g.fillStyle = ink;
    g.font = `700 40px ${display}`;
    g.fillText(`🫒 ${study.goal}`, W / 2, 912, W - 200);
  }

  const lv = levelOf(study.famSec(familyOf(kind))).lv;
  const facts = [
    s ? `연속 ${s.streak}일` : null,
    s ? `이번 주 ${fmtDuration(s.weekSec)}` : null,
    `Lv.${lv} ${KIND_NAMES[kind as keyof typeof KIND_NAMES] ?? ""}`,
  ].filter(Boolean) as string[];
  const fw = 280;
  const fx = W / 2 - (facts.length * fw + (facts.length - 1) * 24) / 2;
  facts.forEach((f, i) => {
    const x = fx + i * (fw + 24);
    g.fillStyle = "#ffffff";
    g.beginPath();
    g.roundRect(x, 990, fw, 96, 48);
    g.fill();
    g.strokeStyle = "#e6dccb";
    g.lineWidth = 3;
    g.stroke();
    g.fillStyle = ink;
    g.font = `700 36px ${ui}`;
    g.fillText(f, x + fw / 2, 1050);
  });

  const b = badgeOf(s?.total ?? study.total);
  if (b) {
    g.fillStyle = soft;
    g.font = `500 32px ${ui}`;
    g.fillText(`${b.icon} ${b.name}`, W / 2, 1170);
  }

  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
  if (!blob) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${BRAND}-집중인증-${today}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
