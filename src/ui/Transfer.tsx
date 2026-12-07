// Moving a character between devices with a one-time 6-digit code.
import { useEffect, useState } from "react";
import { KINDS, type ClaimResponse, type Kind, type TransferResponse } from "../../shared/protocol";
import { API_BASE } from "../config";
import { KEYS, anonId, load, save, type SavedProfile } from "../core/storage";
import { familyOf } from "../core/study";
import { Modal } from "./Modal";

function toProfile(raw: unknown): SavedProfile | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Partial<SavedProfile>;
  if (typeof p.name !== "string" || !p.name) return null;
  const pick: Kind = KINDS.includes(p.pick as Kind) ? (p.pick as Kind) : "seed";
  return { name: p.name.slice(0, 8), job: typeof p.job === "string" ? p.job.slice(0, 12) : "", family: familyOf(pick), pick, band: p.band ?? null };
}

/** Give: show a code for this character. */
export function GiveModal({ onClose }: { onClose: () => void }) {
  const [code, setCode] = useState<string | null>(null);
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [err, setErr] = useState("");

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const issue = async () => {
    setErr("");
    try {
      const r = await fetch(`${API_BASE}/api/transfer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ anon: anonId(), profile: load(KEYS.profile, null) }),
      });
      if (r.status === 429) return setErr("잠시 뒤에 다시 시도해 주세요");
      if (!r.ok) return setErr("코드를 만들지 못했어요");
      const d = (await r.json()) as TransferResponse;
      setCode(d.code);
      setUntil(Date.now() + d.ttl * 1000);
    } catch {
      setErr("인터넷 연결을 확인해 주세요");
    }
  };
  const left = Math.max(0, Math.floor((until - now) / 1000));
  return (
    <Modal title="다른 기기로 옮기기" onClose={onClose}>
      <p className="desc">새 기기의 첫 화면에서 "다른 기기에서 쓰던 캐릭터가 있나요?"를 누르고 이 코드를 넣으세요. 캐릭터, 레벨, 오늘의 목표가 함께 옮겨져요.</p>
      {code && left > 0 ? (
        <div className="code">
          <strong>{code.replace(/(\d{3})(\d{3})/, "$1 $2")}</strong>
          <small>
            {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")} 동안 한 번 쓸 수 있어요
          </small>
        </div>
      ) : (
        <button className="btn primary" onClick={issue}>
          {code ? "새 코드 받기" : "코드 받기"}
        </button>
      )}
      {err && <p className="err">{err}</p>}
    </Modal>
  );
}

/** Take: enter a code from another device and become that character. */
export function ClaimModal({ onClose, onAdopt }: { onClose: () => void; onAdopt: (p: SavedProfile) => void }) {
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const c = code.replace(/\D/g, "");
    if (c.length !== 6) return setErr("6자리 숫자를 넣어 주세요");
    setBusy(true);
    setErr("");
    try {
      const r = await fetch(`${API_BASE}/api/transfer/claim`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: c }),
      });
      if (r.status === 429) return setErr("잠시 뒤에 다시 시도해 주세요");
      if (!r.ok) return setErr("코드가 맞지 않거나 시간이 지났어요");
      const d = (await r.json()) as ClaimResponse;
      const p = toProfile(d.profile);
      if (!p) return setErr("캐릭터 정보를 읽지 못했어요");
      save(KEYS.anon, d.anon);
      if (d.study) {
        const s = d.study;
        save(KEYS.study, {
          day: s.day,
          todaySec: s.today,
          totalSec: s.total,
          mode: "book",
          fam: { egg: s.egg, seed: s.seed, rabbit: s.rabbit || 0, turtle: s.turtle || 0 },
          ...(s.goal ? { goal: { day: s.day, text: s.goal } } : {}),
        });
      }
      onAdopt(p);
    } catch {
      setErr("인터넷 연결을 확인해 주세요");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="캐릭터 가져오기" onClose={onClose}>
      <p className="desc">쓰던 기기에서 설정 → "다른 기기로 옮기기"로 받은 6자리 코드를 넣어 주세요.</p>
      <form onSubmit={submit} className="stack">
        <input
          className="code-input"
          inputMode="numeric"
          maxLength={7}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="000 000"
          autoFocus
        />
        <button className="btn primary" disabled={busy}>
          가져오기
        </button>
      </form>
      {err && <p className="err">{err}</p>}
    </Modal>
  );
}
