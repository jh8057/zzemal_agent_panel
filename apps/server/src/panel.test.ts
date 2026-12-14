import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { FAKE_TOOLS } from './fakeTools.js';
import { loadPanelConfig, parsePanelConfig } from './panel.js';

const repoConfig = fileURLToPath(new URL('../../../panel.config.json', import.meta.url));

describe('panel config', () => {
  it('loads the repo config with the six Phase 1 buttons, all on fake tools', () => {
    const { buttons } = loadPanelConfig(repoConfig);
    expect(buttons.map((b) => b.label)).toEqual(['오늘 브리핑', '야간 빌드 상태', '기록 요약', '무드등', '집중 25분', '모두 멈춤']);
    for (const b of buttons) expect(FAKE_TOOLS).toHaveProperty([b.tool]);
  });

  it('rejects bad configs', () => {
    expect(() => parsePanelConfig({})).toThrow(/buttons/);
    expect(() => parsePanelConfig({ buttons: [{ id: 'A b', label: 'x', tool: 't' }] })).toThrow(/id/);
    expect(() => parsePanelConfig({ buttons: [{ id: 'a', label: '', tool: 't' }] })).toThrow(/label/);
    expect(() =>
      parsePanelConfig({ buttons: [{ id: 'a', label: 'x', tool: 't' }, { id: 'a', label: 'y', tool: 't' }] }),
    ).toThrow(/twice/);
  });
});

describe('panel actions API', () => {
  const panel = parsePanelConfig({
    buttons: [
      { id: 'briefing', label: '오늘 브리핑', tool: 'fake.briefing' },
      { id: 'lamp', label: '무드등', tool: 'fake.mood_lamp' },
      { id: 'stop', label: '모두 멈춤', tool: 'fake.stop_all' },
      { id: 'shell', label: '쉘', tool: 'shell.exec' },
      { id: 'boom', label: '터짐', tool: 'test.boom' },
    ],
  });
  const tools = {
    ...FAKE_TOOLS,
    'test.boom': () => {
      throw new Error('tool failed');
    },
  };
  const make = () => createApp({ panel, tools, now: () => new Date('2026-12-15T00:30:00Z') });
  const post = (app: ReturnType<typeof make>, id: string) => app.request(`/api/actions/${id}`, { method: 'POST' });

  it('lists the buttons', async () => {
    const res = await make().request('/api/panel');
    expect(await res.json()).toEqual(panel);
  });

  it('runs a button and returns a result card', async () => {
    const res = await post(make(), 'briefing');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ buttonId: 'briefing', tool: 'fake.briefing', card: { title: '오늘 브리핑', status: 'ok' } });
    expect(body.card.lines[0]).toBe('09:30 기준');
    expect(typeof body.durationMs).toBe('number');
  });

  it('keeps fake state between presses', async () => {
    const app = make();
    expect((await (await post(app, 'lamp')).json()).card.lines[0]).toContain('켰어요');
    expect((await (await post(app, 'stop')).json()).card.lines[0]).toBe('멈춘 것: 무드등');
    expect((await (await post(app, 'stop')).json()).card.lines[0]).toBe('멈출 것이 없어요');
  });

  it('returns 404 for an unknown button', async () => {
    const res = await post(make(), 'nope');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'unknown_button' });
  });

  it('refuses tools that are not on the allow list', async () => {
    const res = await post(make(), 'shell');
    expect(res.status).toBe(403);
    expect((await res.json()).card).toMatchObject({ status: 'error' });
  });

  it('turns a tool error into an error card', async () => {
    const res = await post(make(), 'boom');
    expect(res.status).toBe(500);
    expect((await res.json()).card).toEqual({ title: '터짐', status: 'error', lines: ['tool failed'] });
  });
});
