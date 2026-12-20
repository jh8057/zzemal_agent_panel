export type TabId = 'panel' | 'activity' | 'prompts' | 'trackpad' | 'history' | 'dashboard';

export const TABS: { id: TabId; label: string; eyebrow: string; hint: string }[] = [
  { id: 'panel', label: '패널', eyebrow: 'Controls', hint: '버튼으로 MCP 툴을 실행해요.' },
  { id: 'activity', label: '활동', eyebrow: 'Live sessions', hint: '에이전트가 받은 요청, 진행 단계, 답변을 실시간으로 봐요.' },
  { id: 'prompts', label: '프롬프트', eyebrow: 'Prompt library', hint: '자주 쓰는 프롬프트를 모아 두고, 누르면 Mac의 입력창에 붙여넣어요.' },
  { id: 'trackpad', label: '트랙패드', eyebrow: 'Mouse & keys', hint: '아이패드를 Mac의 마우스와 키보드로 써요.' },
  { id: 'history', label: '기록', eyebrow: 'Study log', hint: '날짜별 순공, 연속 공부한 날, 그날의 AI 세션을 봐요.' },
  { id: 'dashboard', label: '대시보드', eyebrow: 'At a glance', hint: '시계와 오늘의 순공, AI 세션 시간을 띄워 둬요.' },
];

export const DEFAULT_TAB: TabId = 'dashboard';
