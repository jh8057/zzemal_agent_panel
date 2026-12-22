import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DashboardTab } from './DashboardTab';

describe('DashboardTab', () => {
  it('shows the clock and no made-up cards', () => {
    render(<DashboardTab />);
    expect(screen.getByRole('region', { name: '시계' })).toHaveTextContent(/\d{2}:\d{2}/);
    expect(screen.queryByRole('region', { name: '오늘 일정' })).toBeNull();
    expect(screen.queryByRole('region', { name: '지난밤 빌드' })).toBeNull();
  });

  it('shows the study strip with real totals', () => {
    const study = {
      state: 'idle' as const,
      at: '2026-12-15T00:00:00Z',
      runMs: 0,
      todayMs: 45 * 60_000,
      week: [{ date: '2026-12-15', ms: 45 * 60_000 }],
      ai: { todayMs: 0, sessions: 0 },
      busy: false,
      error: null,
      act: async () => {},
      breakNudge: null,
      dismissBreak: () => {},
      setGoal: async () => {},
      setBreak: async () => {},
      pickTag: async () => {},
      addTag: async () => true,
      removeTag: async () => {},
    };
    render(<DashboardTab study={study} />);
    expect(screen.getByRole('region', { name: '스터디 메이트' })).toHaveTextContent('오늘 순공');
  });
});
