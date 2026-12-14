import { useState } from 'react';
import { DEFAULT_TAB, TABS, type TabId } from './tabs';
import { useHealth, type ServerState } from './useHealth';
import { PanelTab } from './PanelTab';
import { ActivityTab } from './ActivityTab';

const SERVER_LABEL: Record<ServerState, string> = {
  checking: '서버 확인 중',
  online: '서버 연결됨',
  offline: '서버 연결 안 됨',
};

export function App() {
  const [tab, setTab] = useState<TabId>(DEFAULT_TAB);
  const server = useHealth();
  const current = TABS.find((t) => t.id === tab)!;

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
        {tab === 'panel' ? (
          <PanelTab />
        ) : tab === 'activity' ? (
          <ActivityTab />
        ) : (
          <p className="placeholder">곧 채워질 화면이에요.</p>
        )}
      </main>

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
