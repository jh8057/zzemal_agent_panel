export type TabId = 'panel' | 'activity' | 'dashboard';

export const TABS: { id: TabId; label: string; hint: string }[] = [
  { id: 'panel', label: '패널', hint: '버튼으로 MCP 툴을 실행해요.' },
  { id: 'activity', label: '활동', hint: '에이전트가 한 일과 승인 요청을 실시간으로 봐요.' },
  { id: 'dashboard', label: '대시보드', hint: '시계, 일정, 야간 빌드 결과를 띄워 둬요.' },
];

export const DEFAULT_TAB: TabId = 'dashboard';
