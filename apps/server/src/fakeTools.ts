/** Result card shown on the iPad after a button runs. */
export type ResultCard = {
  title: string;
  status: 'ok' | 'error';
  lines: string[];
};

export type FakeTool = (ctx: { now: Date; state: FakeState }) => ResultCard;

/** In-memory state for fake tools (one per server instance). */
export type FakeState = { lampOn: boolean; focusUntil: Date | null };

export const newFakeState = (): FakeState => ({ lampOn: false, focusUntil: null });

const hhmm = (d: Date) =>
  d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Seoul' });

/**
 * Phase 1 tools: fake data only, no side effects outside this process.
 * Only tools listed here can run, so this map is also the allow list for now.
 */
export const FAKE_TOOLS: Record<string, FakeTool> = {
  'fake.briefing': ({ now }) => ({
    title: '오늘 브리핑',
    status: 'ok',
    lines: [`${hhmm(now)} 기준`, '일정 3개: 10:00 스탠드업, 14:00 리뷰, 19:00 운동', '밤사이 빌드 2개 성공, 1개 실패', '승인 대기 0건'],
  }),
  'fake.build_status': () => ({
    title: '야간 빌드 상태',
    status: 'ok',
    lines: ['agent-panel: 성공 (2분 14초)', 'ai-dashboard: 성공 (4분 02초)', 'esp32-lamp: 실패 (테스트 1개)'],
  }),
  'fake.records_summary': () => ({
    title: '기록 요약',
    status: 'ok',
    lines: ['이번 주 기록 12개', '가장 많은 태그: #작업 (5)', '마지막 기록: 어제 23:10'],
  }),
  'fake.mood_lamp': ({ state }) => {
    state.lampOn = !state.lampOn;
    return { title: '무드등', status: 'ok', lines: [state.lampOn ? '무드등을 켰어요 (가짜)' : '무드등을 껐어요 (가짜)'] };
  },
  'fake.focus_timer': ({ now, state }) => {
    state.focusUntil = new Date(now.getTime() + 25 * 60_000);
    return { title: '집중 25분', status: 'ok', lines: [`${hhmm(state.focusUntil)}까지 집중 시간이에요 (가짜)`] };
  },
  'fake.stop_all': ({ state }) => {
    const stopped = [state.lampOn && '무드등', state.focusUntil && '집중 타이머'].filter(Boolean) as string[];
    state.lampOn = false;
    state.focusUntil = null;
    return {
      title: '모두 멈춤',
      status: 'ok',
      lines: [stopped.length ? `멈춘 것: ${stopped.join(', ')}` : '멈출 것이 없어요'],
    };
  },
};
