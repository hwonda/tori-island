// Shown after leaving: what was done today, level progress and the goal.
import { BRAND } from "../brand";
import { KIND_NAMES, familyOf, fmtDuration, levelOf, type Study } from "../core/study";
import type { Kind } from "../../shared/protocol";
import { useEffect, useState } from "react";
import type { StatsResponse } from "../../shared/protocol";
import { Icon } from "./Onboarding";
import { fetchStats, saveProofCard } from "./Stats";

export function LeaveSummary({ study, kind, onBack }: { study: Study; kind: Kind; sessionSec: number; onBack: () => void }) {
  const lv = levelOf(study.famSec(familyOf(kind)));
  const [stats, setStats] = useState<StatsResponse | null>(null);
  useEffect(() => {
    // give the server a moment to close the session that just ended
    const t = setTimeout(() => fetchStats().then(setStats), 600);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="onboard leave">
      <div className="card onboard-card">
        <header className="onboard-head">
          <Icon kind={kind} size={84} />
          <h1>오늘도 수고했어요</h1>
          <p>{KIND_NAMES[kind]}와 함께한 {BRAND}의 하루</p>
        </header>
        <div className="summary">
          <div>
            <small>오늘 집중한 시간</small>
            <b>{fmtDuration(study.today)}</b>
          </div>
          <div>
            <small>Lv.{lv.lv} → Lv.{lv.lv + 1}</small>
            <b>{Math.round((lv.into / lv.need) * 100)}%</b>
            <span className="bar">
              <i style={{ width: `${Math.min(100, (lv.into / lv.need) * 100)}%` }} />
            </span>
          </div>
          {stats && (
            <div>
              <small>연속 출석</small>
              <b>{stats.streak}일</b>
            </div>
          )}
          {study.goal && (
            <div>
              <small>오늘의 목표</small>
              <b className="goal-text">{study.goal}</b>
            </div>
          )}
        </div>
        <button className="btn primary big" onClick={onBack}>
          다시 들어가기
        </button>
        <button className="btn" onClick={() => saveProofCard(study, kind, stats)}>
          집중 인증 카드 저장
        </button>
        <p className="desc small">이 탭은 닫아도 돼요. 기록은 저장됐어요.</p>
      </div>
    </div>
  );
}
