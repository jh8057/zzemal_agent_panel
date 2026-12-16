export type TabId = 'panel' | 'activity' | 'trackpad' | 'dashboard';

export const TABS: { id: TabId; label: string; eyebrow: string; hint: string }[] = [
  { id: 'panel', label: '패널', eyebrow: 'Controls', hint: '버튼으로 MCP 툴을 실행해요.' },
  { id: 'activity', label: '활동', eyebrow: 'Live sessions', hint: '에이전트가 받은 요청, 진행 단계, 답변을 실시간으로 봐요.' },
  { id: 'trackpad', label: '트랙패드', eyebrow: 'Mouse & keys', hint: '아이패드를 Mac의 마우스와 키보드로 써요.' },
  { id: 'dashboard', label: '대시보드', eyebrow: 'At a glance', hint: '시계, 일정, 야간 빌드 결과를 띄워 둬요.' },
];

export const DEFAULT_TAB: TabId = 'dashboard';
