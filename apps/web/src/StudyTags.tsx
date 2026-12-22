import { useState, type FormEvent } from 'react';
import type { TagTotal } from './api';
import { duration, type LiveStudy } from './useStudy';

const NONE = '태그 없음';

/** Totals worth showing: a minute or more, and nothing at all while no time has a tag. */
export function shownTags(tags: TagTotal[] | undefined): TagTotal[] {
  const shown = (tags ?? []).filter((t) => t.ms >= 60_000);
  return shown.some((t) => t.tag !== null) ? shown : [];
}

/** "개발 1시간 5분 · 글쓰기 20분", or null when there is nothing to say. */
export function tagText(tags: TagTotal[] | undefined): string | null {
  const shown = shownTags(tags);
  return shown.length ? shown.map((t) => `${t.tag ?? NONE} ${duration(t.ms)}`).join(' · ') : null;
}

/** Sums totals by tag: longest first, time without a tag last. */
export function sumTags(tags: TagTotal[]): TagTotal[] {
  const sums = new Map<string | null, number>();
  for (const t of tags) sums.set(t.tag, (sums.get(t.tag) ?? 0) + t.ms);
  return [...sums].map(([tag, ms]) => ({ tag, ms })).sort((a, b) => Number(a.tag === null) - Number(b.tag === null) || b.ms - a.ms);
}

/** Timer card: one tap picks what the timer counts toward, a second tap clears it. 편집 adds and removes tags. */
export function StudyTagPicker({ study }: { study: LiveStudy }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const { tags, busy } = study;
  if (!tags) return null; // an older server
  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim() && (await study.addTag(name))) setName('');
  };
  return (
    <div className="study-tags" role="group" aria-label="활동 태그">
      {tags.map((t) =>
        editing ? (
          <button key={t} type="button" className="tag-chip" aria-label={`${t} 지우기`} disabled={busy} onClick={() => void study.removeTag(t)}>
            {t} <span aria-hidden="true">×</span>
          </button>
        ) : (
          <button
            key={t}
            type="button"
            className="tag-chip"
            aria-pressed={t === study.tag}
            disabled={busy}
            onClick={() => void study.pickTag(t === study.tag ? null : t)}
          >
            {t}
          </button>
        ),
      )}
      <button type="button" className="tag-edit" onClick={() => setEditing((v) => !v)}>
        {editing ? '완료' : '태그 편집'}
      </button>
      {editing && (
        <form className="tag-add" onSubmit={(e) => void add(e)}>
          <input aria-label="새 태그" placeholder="새 태그" maxLength={20} value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" disabled={busy || !name.trim()}>
            추가
          </button>
        </form>
      )}
    </div>
  );
}

/** Dashboard: the same choice as a small menu, next to the timer's label. */
export function StudyTagSelect({ study }: { study: LiveStudy }) {
  if (!study.tags?.length) return null;
  return (
    <select className="tag-select" aria-label="활동 태그" value={study.tag ?? ''} disabled={study.busy} onChange={(e) => void study.pickTag(e.target.value || null)}>
      <option value="">{NONE}</option>
      {study.tags.map((t) => (
        <option key={t} value={t}>
          {t}
        </option>
      ))}
    </select>
  );
}

/** 기록: time by tag as bars, the longest one full width. */
export function TagBars({ title, tags }: { title: string; tags: TagTotal[] }) {
  const shown = shownTags(tags);
  const max = Math.max(...shown.map((t) => t.ms), 1);
  return (
    <section className="tag-bars" aria-label={`${title} 활동`}>
      <h3>{title}</h3>
      {shown.length === 0 ? (
        <p className="day-empty">태그를 단 순공이 없어요.</p>
      ) : (
        <ul>
          {shown.map((t) => (
            <li key={t.tag ?? ''} className={t.tag === null ? 'untagged' : undefined}>
              <span className="tag-name">{t.tag ?? NONE}</span>
              <span className="tag-ms">{duration(t.ms)}</span>
              <span className="tag-bar" aria-hidden="true">
                <i style={{ width: `${(t.ms / max) * 100}%` }} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
