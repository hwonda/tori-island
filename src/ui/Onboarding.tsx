// First screen: name, field of study/work, and a forest friend. Locked friends show how much
// study time is left until they open. Also the way in for a character moved from another device.
import { useState } from "react";
import type { Family, Kind } from "../../shared/protocol";
import { BRAND, BRAND_DESC } from "../brand";
import { KEYS, save, type SavedProfile } from "../core/storage";
import { FAMILIES, KIND_NAMES, STAGE_LEVELS, familyOf, fmtDuration, secToLevel, type Study } from "../core/study";
import { iconSvg } from "../world/characters";
import { ClaimModal } from "./Transfer";

const JOBS = ["개발", "디자인", "기획", "마케팅", "공무원", "교사", "금융", "의료", "대학생"];
const FAMILY_NAMES: Record<Family, string> = { seed: "다람쥐 가족", egg: "부엉이 가족", rabbit: "토끼 가족", turtle: "거북이 가족" };

export function Icon({ kind, size = 56 }: { kind: string; size?: number }) {
  return <span className="icon" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: iconSvg(kind) }} />;
}

export function Onboarding({ study, initial, onEnter }: { study: Study; initial: SavedProfile | null; onEnter: (p: SavedProfile) => void }) {
  const [name, setName] = useState(initial?.name ?? "");
  const [job, setJob] = useState(initial?.job ?? "");
  const [pick, setPick] = useState<Kind>(initial?.pick ?? "seed");
  const [claim, setClaim] = useState(false);
  const family: Family = familyOf(pick);

  const unlocked = (k: Kind, f: Family) => {
    const stage = FAMILIES[f].indexOf(k);
    return stage === 0 || study.level(f).lv >= STAGE_LEVELS[stage - 1];
  };
  const left = (k: Kind, f: Family) => {
    const stage = FAMILIES[f].indexOf(k);
    return secToLevel(STAGE_LEVELS[stage - 1]) - study.famSec(f);
  };

  const ok = [...name.trim()].length > 0;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ok) return;
    onEnter({ name: [...name.trim()].slice(0, 8).join(""), job: [...job.trim()].slice(0, 12).join(""), family, pick, band: initial?.band ?? null });
  };

  return (
    <div className="onboard">
      <div className="onboard-sky" aria-hidden>
        <div className="sun" />
        <div className="sea" />
        <div className="isle">
          <i className="col" />
          <i className="col" />
          <i className="col" />
          <i className="col" />
          <i className="roof" />
        </div>
      </div>
      <form className="card onboard-card" onSubmit={submit}>
        <header className="onboard-head">
          <h1>{BRAND}</h1>
          <p>{BRAND_DESC}</p>
        </header>
        <label className="field">
          <span>이름</span>
          <input value={name} maxLength={8} onChange={(e) => setName(e.target.value)} placeholder="광장에서 불릴 이름 (8자)" autoFocus />
        </label>
        <label className="field">
          <span>준비하는 분야</span>
          <input value={job} maxLength={12} onChange={(e) => setJob(e.target.value)} placeholder="예: 개발, 공무원 (선택)" />
        </label>
        <div className="chips">
          {JOBS.map((j) => (
            <button type="button" key={j} className={j === job ? "chip on" : "chip"} onClick={() => setJob(j)}>
              {j}
            </button>
          ))}
        </div>
        <div className="families">
          {(Object.keys(FAMILIES) as Family[]).map((f) => (
            <fieldset key={f} className={f === family ? "family on" : "family"}>
              <legend>
                {FAMILY_NAMES[f]} <small>Lv.{study.level(f).lv}</small>
              </legend>
              <div className="picks">
                {FAMILIES[f].map((k, i) => {
                  const open = unlocked(k, f);
                  return (
                    <button
                      type="button"
                      key={k}
                      className={`pick${k === pick ? " on" : ""}${open ? "" : " lock"}`}
                      disabled={!open}
                      onClick={() => setPick(k)}
                      title={open ? KIND_NAMES[k] : `Lv.${STAGE_LEVELS[i - 1]}이 되면 열려요`}
                    >
                      <Icon kind={k} />
                      <b>{KIND_NAMES[k]}</b>
                      {!open && <small>Lv.{STAGE_LEVELS[i - 1]}까지 {fmtDuration(left(k, f), true)}</small>}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ))}
        </div>
        <button className="btn primary big" disabled={!ok}>
          광장으로 들어가기
        </button>
        <div className="onboard-links">
          <button type="button" className="link" onClick={() => setClaim(true)}>
            다른 기기에서 쓰던 캐릭터가 있나요?
          </button>
        </div>
        <p className="keys-hint">
          <kbd>W</kbd>
          <kbd>A</kbd>
          <kbd>S</kbd>
          <kbd>D</kbd> 걷기 · <kbd>F</kbd> 앉기 · <kbd>M</kbd> 장소 · 마우스로 끌어 시점 돌리기
        </p>
      </form>
      {claim && (
        <ClaimModal
          onClose={() => setClaim(false)}
          onAdopt={(p) => {
            save(KEYS.profile, p);
            location.reload();
          }}
        />
      )}
    </div>
  );
}
