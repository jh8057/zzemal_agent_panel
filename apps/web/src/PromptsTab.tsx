import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { deletePrompt, fetchPrompts, pastePrompt, savePrompt, type Prompt } from './api';

type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; prompts: Prompt[] };
/** The editor: a new prompt (`id` missing) or an existing one. */
type Draft = { id?: number; title: string; body: string };
type Notice = { level: 'ok' | 'warn' | 'error'; text: string };

/**
 * The prompt library: saved prompts as cards. 붙여넣기 puts one into whatever input box has focus on the Mac
 * (Claude Code, a chat window…); 보내기 also presses Enter. Prompts are added, edited and deleted here.
 */
export function PromptsTab() {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [busy, setBusy] = useState<number | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);

  useEffect(() => {
    let alive = true;
    fetchPrompts()
      .then((prompts) => alive && setLoad({ state: 'ready', prompts }))
      .catch((err: Error) => alive && setLoad({ state: 'error', message: err.message }));
    return () => {
      alive = false;
    };
  }, []);

  const replace = (p: Prompt) =>
    setLoad((l) => (l.state === 'ready' ? { state: 'ready', prompts: l.prompts.map((x) => (x.id === p.id ? p : x)) } : l));

  const paste = async (p: Prompt, submit: boolean) => {
    setBusy(p.id);
    setNotice(null);
    try {
      const result = await pastePrompt(p.id, submit);
      replace(result.prompt);
      const done = submit ? '붙여넣고 보냈어요' : '붙여넣었어요';
      setNotice(result.note ? { level: 'warn', text: `${p.title}: ${result.note}` } : { level: 'ok', text: `${p.title}: Mac에 ${done}` });
    } catch (err) {
      setNotice({ level: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  };

  if (load.state === 'loading') return <p className="placeholder">프롬프트를 불러오는 중…</p>;
  if (load.state === 'error') return <p className="placeholder error">{load.message}</p>;

  return (
    <div className="prompts">
      <p className="prompts-tip">Mac에서 Claude Code나 채팅 입력창을 먼저 눌러 두고, 여기서 프롬프트를 고르세요.</p>
      {notice && (
        <p className={`prompts-notice notice-${notice.level}`} role="status">
          {notice.text}
        </p>
      )}
      {draft ? (
        <PromptEditor
          draft={draft}
          onCancel={() => setDraft(null)}
          onSaved={(p) => {
            setLoad((l) =>
              l.state !== 'ready'
                ? l
                : { state: 'ready', prompts: l.prompts.some((x) => x.id === p.id) ? l.prompts.map((x) => (x.id === p.id ? p : x)) : [...l.prompts, p] },
            );
            setDraft(null);
            setNotice({ level: 'ok', text: `${p.title}: 저장했어요` });
          }}
          onDeleted={(id) => {
            setLoad((l) => (l.state === 'ready' ? { state: 'ready', prompts: l.prompts.filter((x) => x.id !== id) } : l));
            setDraft(null);
            setNotice({ level: 'ok', text: '지웠어요' });
          }}
        />
      ) : (
        <div className="prompt-grid">
          {load.prompts.map((p, i) => (
            <article key={p.id} className="prompt-card" style={{ '--i': i } as CSSProperties} aria-label={`프롬프트 ${p.title}`} aria-busy={busy === p.id}>
              <div className="prompt-head">
                <h2>{p.title}</h2>
                <button className="prompt-edit" aria-label={`${p.title} 편집`} onClick={() => setDraft({ id: p.id, title: p.title, body: p.body })}>
                  편집
                </button>
              </div>
              <p className="prompt-body">{p.body}</p>
              <div className="prompt-foot">
                <span className="prompt-uses">{p.uses ? `${p.uses}회 사용` : '아직 안 씀'}</span>
                <span className="prompt-actions">
                  <button className="prompt-paste" disabled={busy !== null} onClick={() => void paste(p, false)}>
                    붙여넣기
                  </button>
                  <button className="prompt-send" disabled={busy !== null} onClick={() => void paste(p, true)}>
                    보내기
                  </button>
                </span>
              </div>
            </article>
          ))}
          <button className="prompt-card prompt-new" onClick={() => setDraft({ title: '', body: '' })}>
            <span aria-hidden="true">＋</span> 새 프롬프트
          </button>
        </div>
      )}
    </div>
  );
}

function PromptEditor({
  draft,
  onCancel,
  onSaved,
  onDeleted,
}: {
  draft: Draft;
  onCancel: () => void;
  onSaved: (p: Prompt) => void;
  onDeleted: (id: number) => void;
}) {
  const [title, setTitle] = useState(draft.title);
  const [body, setBody] = useState(draft.body);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      onSaved(await savePrompt({ title, body }, draft.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  };

  const remove = async () => {
    if (draft.id === undefined) return;
    setSaving(true);
    try {
      await deletePrompt(draft.id);
      onDeleted(draft.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  };

  return (
    <form className="prompt-editor" aria-label={draft.id === undefined ? '새 프롬프트' : '프롬프트 편집'} onSubmit={(e) => void submit(e)}>
      <label>
        <span>제목</span>
        <input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} placeholder="예: 계획 먼저" />
      </label>
      <label>
        <span>프롬프트</span>
        <textarea value={body} maxLength={4000} rows={8} onChange={(e) => setBody(e.target.value)} placeholder="AI에게 보낼 내용" />
      </label>
      {error && (
        <p className="prompt-error" role="alert">
          {error}
        </p>
      )}
      <div className="confirm-actions">
        <button type="submit" className="approve-yes" disabled={saving}>
          저장
        </button>
        <button type="button" className="confirm-no" onClick={onCancel}>
          취소
        </button>
        {draft.id !== undefined &&
          (confirmDelete ? (
            <button type="button" className="confirm-yes" disabled={saving} onClick={() => void remove()}>
              정말 지우기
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
