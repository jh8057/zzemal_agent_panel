import { useEffect, useState } from 'react';
import { DEFAULT_TAB, TABS, type TabId } from './tabs';
import { useHealth, type ServerState } from './useHealth';
import { useActivity } from './useActivity';
import { useIdle } from './useIdle';
import { PanelTab } from './PanelTab';
import { ActivityTab } from './ActivityTab';
import { DashboardTab } from './DashboardTab';
import { AgentCards } from './AgentCards';

const SERVER_LABEL: Record<ServerState, string> = {
  checking: '서버 확인 중',
  online: '서버 연결됨',
  offline: '서버 연결 안 됨',
};

/** Minutes without a touch before the panel falls back to the dashboard. */
export const IDLE_MS = 3 * 60_000;

export function App({ idleMs = IDLE_MS }: { idleMs?: number }) {
  const [tab, setTab] = useState<TabId>(DEFAULT_TAB);
  const server = useHealth();
  const activity = useActivity();
  const current = TABS.find((t) => t.id === tab)!;

  // Any tab change, including an approval jump below, restarts the idle countdown.
  useIdle(idleMs, () => setTab('dashboard'), tab);

  // A new approval request always wins: jump to it, whatever tab is open.
  useEffect(() => {
    if (activity.newApproval !== null) setTab('activity');
  }, [activity.newApproval]);

  return (
    <div className="app">
      <header className="topbar">
        <span className="brand">Agent Panel</span>
        <span className={`server server-${server}`} role="status">
          {SERVER_LABEL[server]}
        </span>
      </header>

      <main className="content" aria-labelledby={`tab-${tab}`}>
        <h1>{current.label}</h1>
        <p className="hint">{current.hint}</p>
        {tab === 'panel' && <PanelTab />}
        {tab === 'activity' && <ActivityTab events={activity.events} state={activity.state} focusId={activity.newApproval} />}
        {tab === 'dashboard' && <DashboardTab />}
      </main>

      <AgentCards cards={activity.cards} dismiss={activity.dismissCard} />

      <nav className="tabbar" role="tablist" aria-label="화면">
        {TABS.map((t) => (
          <button
            key={t.id}
            id={`tab-${t.id}`}
            role="tab"
            aria-selected={t.id === tab}
            className={t.id === tab ? 'tab active' : 'tab'}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
