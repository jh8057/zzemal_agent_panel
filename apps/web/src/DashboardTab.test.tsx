import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DashboardTab } from './DashboardTab';
import { apiFetch } from './test-utils';

describe('DashboardTab', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows the clock, schedule, builds and records', async () => {
    vi.stubGlobal('fetch', vi.fn(apiFetch));
    render(<DashboardTab />);
    expect(screen.getByRole('region', { name: '시계' })).toHaveTextContent(/\d{2}:\d{2}/);
    expect(await screen.findByRole('region', { name: '오늘 일정' })).toHaveTextContent('10:00 스탠드업');
    const builds = screen.getByRole('region', { name: '지난밤 빌드' });
    expect(builds).toHaveTextContent('agent-panel 성공 · 2분 14초');
    expect(builds).toHaveTextContent('esp32-lamp 실패');
    expect(screen.getByRole('region', { name: '기록 요약' })).toHaveTextContent('이번 주 기록 12개');
  });

  it('says so when the data cannot load', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })));
    render(<DashboardTab />);
    expect(await screen.findByText('대시보드 데이터를 못 불러왔어요')).toBeInTheDocument();
  });
});
