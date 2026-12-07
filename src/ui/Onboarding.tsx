// First screen: name, field of study/work, and a forest friend. Locked friends show how much
// study time is left until they open. Also the way in for a character moved from another device.
import { useState } from "react";
import type { Family, Kind } from "../../shared/protocol";
import { BRAND, BRAND_DESC } from "../brand";
import { KEYS, save, type SavedProfile } from "../core/storage";
import { FAMILIES, KIND_NAMES, STAGE_LEVELS, familyOf, fmtDuration, secToLevel, type Study } from "../core/study";
import { iconSvg } from "../world/characters";
import { ClaimModal } from "./Transfer";

// Most common first: the row shows as many as fit in two lines (see .chips).
const JOBS = [
  "개발", "디자인", "기획", "마케팅", "공무원", "임용", "금융", "회계", "의료", "간호", "법률", "어학",
  "자격증", "대학생", "대학원", "수능", "편입", "공기업", "영업", "인사", "데이터", "연구", "창업", "예체능", "이직", "기타",
];

// A first name nobody has to think about: adjective, a space, the chosen animal ("졸린 다람쥐"); at most 8 letters.
const ADJ = ["졸린", "느긋한", "씩씩한", "용감한", "배고픈", "포근한", "성실한", "말랑한", "꾸준한", "차분한", "든든한", "수줍은", "엉뚱한", "부지런한", "반짝이는", "똑똑한", "명랑한", "조용한"];
const NAME_WORDS: Record<Family, { adj: string[]; noun: string[] }> = {
  seed: { adj: ["볼빵빵", "잽싼", "야무진"], noun: ["도토리", "다람쥐"] },
  egg: { adj: ["밤샘", "슬기로운", "눈큰"], noun: ["부엉이"] },
  rabbit: { adj: ["깡총", "귀쫑긋", "폴짝"], noun: ["토끼"] },
  turtle: { adj: ["느릿한", "한결같은", "단단한"], noun: ["거북이"] },
};
const any = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
function randomName(f: Family): string {
  for (let i = 0; i < 20; i++) {
    const n = any([...ADJ, ...NAME_WORDS[f].adj]) + " " + any(NAME_WORDS[f].noun);
    if ([...n].length <= 8) return n;
  }
  return NAME_WORDS[f].noun[0];
}
const FAMILY_NAMES: Record<Family, string> = { seed: "다람쥐 가족", egg: "부엉이 가족", rabbit: "토끼 가족", turtle: "거북이 가족" };

export function Icon({ kind, size = 56 }: { kind: string; size?: number }) {
  return <span className="icon" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: iconSvg(kind) }} />;
}

export function Onboarding({ study, initial, onEnter }: { study: Study; initial: SavedProfile | null; onEnter: (p: SavedProfile) => void }) {
  // a first visit starts on a random animal (one of 도토리, 다람쥐, 부엉이, 토끼, 거북이), named to match
  const [first] = useState(() => {
    const f = any(["seed", "seed", "egg", "rabbit", "turtle"] as Family[]);
    return { pick: initial?.pick ?? FAMILIES[f][0], name: "" };
  });
  const [pick, setPickRaw] = useState<Kind>(first.pick);
  const [name, setName] = useState(() => initial?.name?.trim() || randomName(familyOf(first.pick)));
  // the suggested name follows the chosen animal until the visitor types their own
  const [auto, setAuto] = useState(!initial?.name?.trim());
  const [job, setJob] = useState(initial?.job ?? "");
  const setPick = (k: Kind) => {
    if (auto && familyOf(k) !== familyOf(pick)) setName(randomName(familyOf(k)));
    setPickRaw(k);
  };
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

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    // left empty: a random adjective + animal instead of refusing to enter
    onEnter({ name: [...(name.trim() || randomName(family))].slice(0, 8).join(""), job: [...job.trim()].slice(0, 12).join(""), family, pick, band: initial?.band ?? null });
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
          <input value={name} maxLength={8} onChange={(e) => (setAuto(false), setName(e.target.value))} placeholder="비워 두면 이름을 지어 드려요 (8자)" autoFocus />
        </label>
        <label className="field">
          <span>분야</span>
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
                      {!open && (
                        <small>
                          Lv.{STAGE_LEVELS[i - 1]}까지
                          <br />
                          {fmtDuration(left(k, f), true)}
                        </small>
                      )}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ))}
        </div>
        <button className="btn primary big">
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
