export type TabId = 'dashboard' | 'panel' | 'activity' | 'prompts' | 'trackpad' | 'history' | 'tree';

export const TABS: { id: TabId; label: string }[] = [
  { id: 'dashboard', label: '대시보드' },
  { id: 'panel', label: '패널' },
  { id: 'activity', label: '활동' },
  { id: 'prompts', label: '프롬프트' },
  { id: 'trackpad', label: '트랙패드' },
  { id: 'history', label: '기록' },
  { id: 'tree', label: '나무' },
];

export const DEFAULT_TAB: TabId = 'dashboard';
