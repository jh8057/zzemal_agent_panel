import { useEffect, useState } from 'react';
import { DEFAULT_TAB, TABS, type TabId } from './tabs';
import { useHealth, type ServerState } from './useHealth';
import { useActivity } from './useActivity';
import { clock, useStudy } from './useStudy';
import { useRoutines } from './useRoutines';
import { BLOCK_MS } from './TenMinutes';
import { useToday } from './useToday';
import { useIdle } from './useIdle';
import { PanelTab } from './PanelTab';
import { ActivityTab } from './ActivityTab';
import { DashboardTab } from './DashboardTab';
import { TrackpadTab } from './TrackpadTab';
import { HistoryTab } from './HistoryTab';
import { PromptsTab } from './PromptsTab';
import { TreeTab } from './TreeTab';
import { AgentCards } from './AgentCards';
import { useNow } from './useNow';
import { PairScreen } from './PairScreen';

const TAB_ICON: Record<TabId, string> = {
  panel: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  activity: 'M3 12h4l3-8 4 16 3-8h4',
  prompts: 'M5 4h14v16l-7-4-7 4z',
  trackpad: 'M4 5h16v11H4zM8 20h8M12 16v4',
  history: 'M4 6h16v14H4zM4 10h16M9 3v5M15 3v5',
  tree: 'M12 21v-9M12 16l4-3M12 3a6 6 0 0 0-5.5 8.4A4 4 0 0 0 9 18M12 3a6 6 0 0 1 5.5 8.4A4 4 0 0 1 15 18',
  dashboard: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
};

const SERVER_LABEL: Record<ServerState, string> = {
  checking: '서버 확인 중',
  online: '서버 연결됨',
  offline: '서버 연결 안 됨',
  unpaired: '연결 필요',
};

/** Minutes without a touch before the panel falls back to the dashboard. */
export const IDLE_MS = 3 * 60_000;

/** Asks for the pairing code first when the server wants one; the panel mounts only once this device is paired. */
export function App({ idleMs = IDLE_MS }: { idleMs?: number }) {
  const [server, recheck] = useHealth();
  if (server === 'unpaired') return <PairScreen onPaired={recheck} />;
  return <Panel idleMs={idleMs} server={server} />;
}

function Panel({ idleMs, server }: { idleMs: number; server: ServerState }) {
  const [tab, setTab] = useState<TabId>(DEFAULT_TAB);
  // The Dashboard's Monday line opens 기록 with last week's report; leaving 기록 forgets it.
  const [report, setReport] = useState(false);
  const activity = useActivity();
  // An agent changing the timer (study_start / pause / stop over MCP) shows up as activity: reload right away.
  const study = useStudy(undefined, activity.events.find((e) => e.tool.startsWith('study_'))?.id);
  const routines = useRoutines();
  // Reloaded as each ten minutes of the run fill, so the day grid is up to date when its cell is stamped.
  const today = useToday(study?.week.at(-1)?.date, `${study?.state} ${Math.floor((study?.runMs ?? 0) / BLOCK_MS)}`);
  const current = TABS.find((t) => t.id === tab)!;
  const now = useNow(10_000);
  const waiting = activity.events.filter((e) => e.status === 'waiting_approval').length;

  // Any tab change, including an approval jump below, restarts the idle countdown.
  useIdle(idleMs, () => setTab('dashboard'), tab);

  useEffect(() => {
    if (tab !== 'history') setReport(false);
  }, [tab]);

  // A new approval request always wins: jump to it, whatever tab is open.
  useEffect(() => {
    if (activity.newApproval !== null) setTab('activity');
  }, [activity.newApproval]);

  return (
    <div className="app">
      <nav className="rail" role="tablist" aria-label="화면">
        {TABS.map((t) => (
          <button
            key={t.id}
            id={`tab-${t.id}`}
            role="tab"
            aria-selected={t.id === tab}
            className={t.id === tab ? 'tab active' : 'tab'}
            onClick={() => setTab(t.id)}
          >
            <svg className="tab-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d={TAB_ICON[t.id]} />
            </svg>
            <span>{t.label}</span>
            {t.id === 'activity' && waiting > 0 && (
              <span className="tab-badge" aria-label={`승인 대기 ${waiting}`}>
                {waiting}
              </span>
            )}
          </button>
        ))}
      </nav>

      {/* Foot of the rail (top line in portrait): the server, a running timer, and the time, which the dashboard has its own of. */}
      <div className="status">
        <span className={`server server-${server}`} role="status">
          {SERVER_LABEL[server]}
        </span>
        {tab !== 'dashboard' && (
          <>
            {tab !== 'panel' && study?.state === 'running' && (
              <button className="status-study" onClick={() => setTab('panel')}>
                <span>순공 중</span> <span>{clock(study.runMs)}</span>
              </button>
            )}
            <time dateTime={now.toISOString()}>
              {now.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false })}
            </time>
          </>
        )}
      </div>

      <main className={`content content-${tab}`} aria-labelledby={`tab-${tab}`} key={tab}>
        {/* The rail already says which screen this is, so the heading is for screen readers only. */}
        <h1 className="sr-only">{current.label}</h1>
        {tab === 'panel' && <PanelTab study={study} routines={routines} media />}
        {tab === 'activity' && <ActivityTab events={activity.events} state={activity.state} focusId={activity.newApproval} />}
        {tab === 'prompts' && <PromptsTab />}
        {tab === 'trackpad' && <TrackpadTab />}
        {tab === 'history' && <HistoryTab report={report} reportToday={study?.week.at(-1)?.date} />}
        {tab === 'tree' && <TreeTab study={study} />}
        {tab === 'dashboard' && (
          <DashboardTab
            study={study}
            routines={routines}
            today={today}
            onOpenReport={() => {
              setReport(true);
              setTab('history');
            }}
          />
        )}
      </main>

      <AgentCards cards={activity.cards} dismiss={activity.dismissCard} />
    </div>
  );
}
