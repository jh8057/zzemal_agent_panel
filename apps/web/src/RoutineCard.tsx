import { useState, type FormEvent } from 'react';
import type { Routine, RoutineInput } from './api';
import { isCalling, type LiveRoutines } from './useRoutines';

const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일'];

/** "매일" or "주 2회". */
const target = (perWeek: number) => (perWeek === 7 ? '매일' : `주 ${perWeek}회`);

/** One short line on where this week stands. */
function progress(r: Routine) {
  if (r.state === 'met' || (r.state === 'done' && r.count >= r.perWeek)) return '이번 주 목표 달성';
  if (r.state === 'done') return '오늘 완료';
  // A daily routine always needs today, so only weekly ones get the warning.
  if (r.state === 'last' && r.perWeek < 7) return '오늘은 꼭 해야 해요';
  return `이번 주 ${r.count}/${r.perWeek}`;
}

/** Panel tab: this week's routines with a dot per day to check off, and adding, editing and deleting them. */
export function RoutineCard({ routines }: { routines: LiveRoutines }) {
  const { list, busy, error } = routines;
  /** The routine being edited, `new` for a new one. */
  const [editing, setEditing] = useState<Routine | 'new' | null>(null);

  return (
    <section className="routine-card" aria-label="루틴">
      <div className="routine-head">
        <h2>이번 주 루틴</h2>
        {editing === null && list && (
          <button className="prompt-edit" onClick={() => setEditing('new')}>
            ＋ 루틴 추가
          </button>
        )}
      </div>
      {error && (
        <p className="study-error" role="alert">
          {error}
        </p>
      )}
      {editing !== null ? (
        <RoutineEditor key={editing === 'new' ? 'new' : editing.id} routine={editing === 'new' ? null : editing} routines={routines} onClose={() => setEditing(null)} />
      ) : (
        list && (
          <ul className="routine-list">
            {list.routines.map((r) => (
              <li key={r.id} className={`routine-row routine-${r.state === 'last' && r.perWeek === 7 ? 'due' : r.state}`} aria-label={r.title}>
                <div className="routine-name">
                  <strong>{r.title}</strong>
                  <span>
                    {target(r.perWeek)}
                    {r.remindAt && ` · ${r.remindAt}`} · <em>{progress(r)}</em>
                  </span>
                </div>
                <div className="routine-days">
                  {r.days.map((d, i) => (
                    <button
                      key={d.date}
                      className={d.date === list.today ? 'today' : undefined}
                      aria-label={`${r.title} ${WEEKDAYS[i]}요일`}
                      aria-pressed={d.done}
                      disabled={busy || d.date > list.today}
                      onClick={() => void routines.check(r.id, d.date, !d.done)}
                    >
                      {d.done ? '✓' : WEEKDAYS[i]}
                    </button>
                  ))}
                </div>
                <button className="prompt-edit" aria-label={`${r.title} 편집`} onClick={() => setEditing(r)}>
                  편집
                </button>
              </li>
            ))}
            {list.routines.length === 0 && <li className="routine-empty">챙기고 싶은 루틴을 추가해 보세요.</li>}
          </ul>
        )
      )}
    </section>
  );
}

function RoutineEditor({ routine, routines, onClose }: { routine: Routine | null; routines: LiveRoutines; onClose: () => void }) {
  const [draft, setDraft] = useState<RoutineInput>(
    routine ? { title: routine.title, perWeek: routine.perWeek, remindAt: routine.remindAt } : { title: '', perWeek: 7, remindAt: null },
  );
  const [confirmDelete, setConfirmDelete] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await routines.save(draft, routine?.id)) onClose();
  };
  const remove = async () => {
    if (routine && (await routines.remove(routine.id))) onClose();
  };

  return (
    <form className="prompt-editor routine-editor" aria-label={routine ? '루틴 편집' : '새 루틴'} onSubmit={(e) => void submit(e)}>
      <label className="routine-title-field">
        <span>이름</span>
        <input value={draft.title} maxLength={40} placeholder="예: 스트레칭" onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
      </label>
      <label>
        <span>횟수</span>
        <select value={draft.perWeek} onChange={(e) => setDraft({ ...draft, perWeek: Number(e.target.value) })}>
          {[1, 2, 3, 4, 5, 6, 7].map((n) => (
            <option key={n} value={n}>
              {target(n)}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>알림 시각 (비워 두면 없음)</span>
        <input type="time" value={draft.remindAt ?? ''} onChange={(e) => setDraft({ ...draft, remindAt: e.target.value || null })} />
      </label>
      <div className="confirm-actions">
        <button type="submit" className="approve-yes" disabled={routines.busy}>
          저장
        </button>
        <button type="button" className="confirm-no" onClick={onClose}>
          취소
        </button>
        {routine &&
          (confirmDelete ? (
            <button type="button" className="confirm-yes" disabled={routines.busy} onClick={() => void remove()}>
              기록까지 지우기
            </button>
          ) : (
            <button type="button" className="confirm-no prompt-delete" onClick={() => setConfirmDelete(true)}>
              지우기
            </button>
          ))}
      </div>
    </form>
  );
}

/**
 * Dashboard: today's routines as big buttons, tap to check off (tap again to undo). Past its reminder time a
 * routine lights up and stays lit until it is done, so it is hard to miss from across the room.
 */
export function RoutineStrip({ routines, now }: { routines: LiveRoutines; now: Date }) {
  const { list, busy, error } = routines;
  // Routines whose weekly target is already met need nothing today.
  const today = list?.routines.filter((r) => r.state !== 'met') ?? [];
  if (!list || today.length === 0) return null;
  return (
    <section className="routine-strip" aria-label="오늘의 루틴">
      {today.map((r) => {
        const done = r.state === 'done';
        const calling = isCalling(r, now);
        return (
          <button
            key={r.id}
            className={`routine-chip${done ? ' done' : ''}${calling ? ' calling' : ''}`}
            aria-pressed={done}
            disabled={busy}
            onClick={() => void routines.check(r.id, list.today, !done)}
          >
            <span className="routine-tick" aria-hidden="true">
              {done ? '✓' : ''}
            </span>
            <span className="routine-chip-text">
              <strong>{r.title}</strong>
              <span>{calling ? `지금 할 시간이에요 · ${progress(r)}` : progress(r)}</span>
            </span>
          </button>
        );
      })}
      {error && (
        <p className="study-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
