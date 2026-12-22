import { useRef, useState, type PointerEvent } from 'react';
import { Gesture, type TrackpadInput } from './gesture';
import { useTrackpad, type TrackpadState } from './useTrackpad';

const STATE_LABEL: Record<TrackpadState, string> = {
  connecting: '연결 중',
  open: '연결됨',
  closed: '끊김, 다시 연결 중',
};

const KEYS: { key: string; label: string }[] = [
  { key: 'escape', label: 'esc' },
  { key: 'tab', label: '⇥' },
  { key: 'backspace', label: '⌫' },
  { key: 'enter', label: '⏎' },
  { key: 'space', label: '␣' },
  { key: 'left', label: '←' },
  { key: 'up', label: '↑' },
  { key: 'down', label: '↓' },
  { key: 'right', label: '→' },
];

const SHORTCUTS: { combo: string; label: string }[] = [
  { combo: 'cmd+c', label: '복사' },
  { combo: 'cmd+v', label: '붙여넣기' },
  { combo: 'cmd+x', label: '잘라내기' },
  { combo: 'cmd+z', label: '실행 취소' },
  { combo: 'cmd+shift+z', label: '다시 실행' },
  { combo: 'cmd+a', label: '전체 선택' },
  { combo: 'cmd+tab', label: '앱 전환' },
  { combo: 'cmd+space', label: 'Spotlight' },
  { combo: 'cmd+w', label: '창 닫기' },
];

export function TrackpadTab() {
  const { state, pointer, receiver, send } = useTrackpad();
  const gesture = useRef(new Gesture());
  const [text, setText] = useState('');

  const emit = (inputs: TrackpadInput[]) => inputs.forEach(send);
  const down = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    emit(gesture.current.down(e.pointerId, e.clientX, e.clientY, e.timeStamp));
  };
  const move = (e: PointerEvent<HTMLDivElement>) => emit(gesture.current.move(e.pointerId, e.clientX, e.clientY));
  const up = (e: PointerEvent<HTMLDivElement>) => emit(gesture.current.up(e.pointerId, e.timeStamp));

  const sendText = () => {
    if (!text) return;
    send({ t: 'text', text });
    setText('');
  };

  return (
    <div className="trackpad">
      <div className="trackpad-top">
        <p className={`trackpad-state state-${state}`} role="status" aria-label="트랙패드 연결">
          {STATE_LABEL[state]}
        </p>
        {receiver && (
          <p className={`trackpad-note ${receiver.real ? 'note-real' : 'note-fake'}`} role="note">
            {receiver.real ? 'Mac을 직접 움직여요' : '미리보기 모드'}
            {receiver.note ? `. ${receiver.note}` : ''}
          </p>
        )}
        {pointer && (
          <div
            className="screen-preview"
            aria-label={`포인터 ${pointer.x}, ${pointer.y}`}
            style={{ aspectRatio: `${pointer.width} / ${pointer.height}` }}
          >
            <span
              className="screen-dot"
              style={{ left: `${(pointer.x / pointer.width) * 100}%`, top: `${(pointer.y / pointer.height) * 100}%` }}
            />
          </div>
        )}
      </div>

      <div
        className="pad"
        aria-label="트랙패드"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={(e) => gesture.current.cancel(e.pointerId)}
      >
        <span className="pad-hint">한 손가락: 이동 · 탭: 클릭 · 두 손가락: 스크롤 · 두 손가락 탭: 오른쪽 클릭</span>
      </div>

      <div className="trackpad-keys">
        <form
          className="type-row"
          onSubmit={(e) => {
            e.preventDefault();
            sendText();
          }}
        >
          <input
            aria-label="보낼 글자"
            value={text}
            maxLength={200}
            placeholder="여기에 쓰고 보내면 Mac에 입력돼요"
            onChange={(e) => setText(e.target.value)}
          />
          <button type="submit" disabled={!text}>
            보내기
          </button>
        </form>

        <div className="key-row" aria-label="키">
          {KEYS.map((k) => (
            <button key={k.key} aria-label={`키 ${k.key}`} onClick={() => send({ t: 'key', key: k.key })}>
              {k.label}
            </button>
          ))}
        </div>
        <div className="key-row" aria-label="단축키">
          {SHORTCUTS.map((s) => (
            <button key={s.combo} onClick={() => send({ t: 'shortcut', combo: s.combo })}>
              {s.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
