import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

/** In-memory state for the fake tools (one per server instance). */
type FakeState = { lampOn: boolean; focusUntil: Date | null };

const hhmm = (d: Date) =>
  d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Seoul' });

const text = (...lines: string[]) => ({ content: [{ type: 'text' as const, text: lines.join('\n') }] });

/**
 * Test-only MCP server with toy tools (state, a destructive tool). Not used by the panel itself:
 * tests register it as the `fake` built-in through `McpHub`'s `builtins` option.
 */
export function createFakeMcpServer(now: () => Date = () => new Date()): McpServer {
  const state: FakeState = { lampOn: false, focusUntil: null };
  const server = new McpServer({ name: 'panel-fake', version: '0.1.0' });

  server.registerTool('briefing', { description: '오늘 브리핑 (가짜)' }, async () =>
    text(`${hhmm(now())} 기준`, '일정 3개: 10:00 스탠드업, 14:00 리뷰, 19:00 운동', '밤사이 빌드 2개 성공, 1개 실패', '승인 대기 0건'),
  );
  server.registerTool('build_status', { description: '야간 빌드 상태 (가짜)' }, async () =>
    text('agent-panel: 성공 (2분 14초)', 'ai-dashboard: 성공 (4분 02초)', 'esp32-lamp: 실패 (테스트 1개)'),
  );
  server.registerTool('records_summary', { description: '기록 요약 (가짜)' }, async () =>
    text('이번 주 기록 12개', '가장 많은 태그: #작업 (5)', '마지막 기록: 어제 23:10'),
  );
  server.registerTool('mood_lamp', { description: '무드등 켜기/끄기 (가짜)' }, async () => {
    state.lampOn = !state.lampOn;
    return text(state.lampOn ? '무드등을 켰어요 (가짜)' : '무드등을 껐어요 (가짜)');
  });
  server.registerTool('focus_timer', { description: '집중 25분 (가짜)' }, async () => {
    state.focusUntil = new Date(now().getTime() + 25 * 60_000);
    return text(`${hhmm(state.focusUntil)}까지 집중 시간이에요 (가짜)`);
  });
  server.registerTool(
    'stop_all',
    { description: '모두 멈춤 (가짜)', annotations: { destructiveHint: true } },
    async () => {
      const stopped = [state.lampOn && '무드등', state.focusUntil && '집중 타이머'].filter(Boolean) as string[];
      state.lampOn = false;
      state.focusUntil = null;
      return text(stopped.length ? `멈춘 것: ${stopped.join(', ')}` : '멈출 것이 없어요');
    },
  );
  return server;
}
