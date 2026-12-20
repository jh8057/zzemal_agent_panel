import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { EventStore } from './events.js';
import { Pairing } from './pairing.js';
import { choosePromptPaster, FakePromptPaster, MacPromptPaster, parsePromptInput, PromptStore, STARTER_PROMPTS } from './prompts.js';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { FakeInputReceiver, type InputEvent, type InputReceiver } from './trackpad.js';
import { MacInputReceiver } from './trackpadMac.js';

const json = (body: unknown, method = 'POST') => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

describe('parsePromptInput', () => {
  it('trims and keeps line breaks in the body', () => {
    expect(parsePromptInput({ title: '  리뷰  해줘 ', body: '첫 줄\r\n둘째 줄\n' })).toEqual({ ok: true, title: '리뷰 해줘', body: '첫 줄\n둘째 줄' });
  });

  it('refuses empty, too long and control characters', () => {
    expect(parsePromptInput({ title: '', body: 'x' })).toMatchObject({ ok: false });
    expect(parsePromptInput({ title: 'x', body: ' ' })).toMatchObject({ ok: false });
    expect(parsePromptInput({ title: 'x'.repeat(61), body: 'x' })).toMatchObject({ ok: false });
    expect(parsePromptInput({ title: 'x', body: 'x'.repeat(4001) })).toMatchObject({ ok: false });
    expect(parsePromptInput({ title: 'x', body: 'a\u001b[2J' })).toMatchObject({ ok: false });
    expect(parsePromptInput(null)).toMatchObject({ ok: false });
  });
});

describe('PromptStore', () => {
  it('starts a new database with the starter prompts, and edits, counts uses and deletes', () => {
    const s = new PromptStore(':memory:');
    expect(s.list().map((p) => p.title)).toEqual(STARTER_PROMPTS.map((p) => p.title));
    const p = s.add({ title: '새 것', body: '본문' });
    expect(s.update(p.id, { title: '고친 것', body: '본문 2' })).toMatchObject({ title: '고친 것', body: '본문 2' });
    expect(s.used(p.id)).toMatchObject({ uses: 1 });
    expect(s.used(p.id)!.lastUsed).not.toBeNull();
    expect(s.remove(p.id)).toBe(true);
    expect(s.remove(p.id)).toBe(false);
    expect(s.update(999, { title: 'x', body: 'y' })).toBeUndefined();
  });

  it('does not add the starters again once the table exists, even when it was emptied', () => {
    const s = new PromptStore(':memory:', undefined, []);
    expect(s.list()).toEqual([]);
  });
});

describe('MacPromptPaster', () => {
  const receiver = (note?: string) => {
    const sent: InputEvent[] = [];
    return { sent, r: { ready: async () => {}, handle: (e: InputEvent) => void sent.push(e), status: () => ({ real: true, note }) } };
  };

  it('copies the text, then presses ⌘V and Enter when asked', async () => {
    const copied: string[] = [];
    const { sent, r } = receiver();
    const paster = new MacPromptPaster(r, async (t) => void copied.push(t), 0);
    expect(await paster.paste('안녕\n두 줄', true)).toEqual({ real: true });
    expect(copied).toEqual(['안녕\n두 줄']);
    expect(sent).toEqual([{ t: 'shortcut', combo: 'cmd+v' }, { t: 'key', key: 'enter' }]);
  });

  it('only copies when the helper cannot type (no Accessibility permission), and says so', async () => {
    const { sent, r } = receiver('손쉬운 사용 권한이 필요해요');
    const result = await new MacPromptPaster(r, async () => {}, 0).paste('x', false);
    expect(result).toEqual({ real: true, note: '클립보드에 넣었어요. 손쉬운 사용 권한이 필요해요' });
    expect(sent).toEqual([]);
  });
});

describe('MacPromptPaster with the helper', () => {
  const fixture = fileURLToPath(new URL('./__fixtures__/fake-trackpad-helper.mjs', import.meta.url));
  it('waits for the first permission report, so a helper without Accessibility is not taken as ready', async () => {
    const r = new MacInputReceiver(async () => spawn(process.execPath, [fixture], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, HELPER_TRUSTED: '0' } }), 0);
    try {
      const result = await new MacPromptPaster(r, async () => {}, 0).paste('x', true);
      expect(result.real).toBe(true);
      expect(result.note).toContain('손쉬운 사용');
    } finally {
      r.close();
    }
  });
});

describe('MacPromptPaster queue', () => {
  it('runs one copy, ⌘V and Enter at a time, so concurrent pastes keep their own text', async () => {
    const steps: string[] = [];
    let clipboard = '';
    const r = {
      ready: async () => {},
      status: () => ({ real: true }),
      handle: (e: InputEvent) => void steps.push(e.t === 'shortcut' ? `paste:${clipboard}` : 'enter'),
    };
    const copy = async (t: string) => {
      await new Promise((res) => setTimeout(res, t === 'a' ? 20 : 0));
      clipboard = t;
    };
    const paster = new MacPromptPaster(r, copy, 5);
    await Promise.all([paster.paste('a', true), paster.paste('b', true)]);
    expect(steps).toEqual(['paste:a', 'enter', 'paste:b', 'enter']);
  });

  it('keeps going after a failed paste', async () => {
    const r = { ready: async () => {}, status: () => ({ real: true }), handle: () => {} };
    let n = 0;
    const paster = new MacPromptPaster(r, async () => { if (n++ === 0) throw new Error('fail'); }, 0);
    await expect(paster.paste('a', false)).rejects.toThrow('fail');
    await expect(paster.paste('b', false)).resolves.toEqual({ real: true });
  });
});

describe('choosePromptPaster', () => {
  const never = (r: InputReceiver): r is MacInputReceiver => false;
  it('is fake outside a real trackpad, saying why', async () => {
    const paster = choosePromptPaster(new FakeInputReceiver(), { platform: 'linux', demo: false, paired: true }, never);
    expect(paster).toBeInstanceOf(FakePromptPaster);
    expect((await paster.paste('x', false)).note).toContain('Mac이 아닌 곳');
    const demo = choosePromptPaster(new FakeInputReceiver(), { platform: 'darwin', demo: true, paired: true }, never);
    expect((await demo.paste('x', false)).note).toContain('데모');
  });
});

describe('prompts API', () => {
  it('lists, creates, updates and deletes prompts', async () => {
    const app = createApp({ prompts: new PromptStore(':memory:', undefined, []), sweepMs: 0 });
    const created = await app.request('/api/prompts', json({ title: '리뷰', body: '리뷰해줘' }));
    expect(created.status).toBe(201);
    const { prompt } = (await created.json()) as { prompt: { id: number } };
    expect((await app.request(`/api/prompts/${prompt.id}`, json({ title: '리뷰 2', body: '다시' }, 'PUT'))).status).toBe(200);
    const list = (await (await app.request('/api/prompts')).json()) as { prompts: { title: string }[] };
    expect(list.prompts.map((p) => p.title)).toEqual(['리뷰 2']);
    expect((await app.request(`/api/prompts/${prompt.id}`, { method: 'DELETE' })).status).toBe(200);
    expect((await app.request(`/api/prompts/${prompt.id}`, { method: 'DELETE' })).status).toBe(404);
  });

  it('answers 400 with a reason for a bad prompt', async () => {
    const app = createApp({ sweepMs: 0 });
    const res = await app.request('/api/prompts', json({ title: '', body: 'x' }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'bad_prompt', message: '제목을 적어 주세요' });
  });

  it('pastes a stored prompt by id, logs it, and counts the use only when it reached the Mac', async () => {
    const prompts = new PromptStore(':memory:', undefined, [{ title: '계획', body: '계획부터 보여줘' }]);
    const events = new EventStore(':memory:');
    const fake = new FakePromptPaster('미리보기');
    const app = createApp({ prompts, events, paster: fake, sweepMs: 0 });
    const id = prompts.list()[0]!.id;
    const res = await app.request(`/api/prompts/${id}/paste`, json({ submit: true }));
    expect(await res.json()).toMatchObject({ real: false, note: '미리보기', prompt: { uses: 0 } });
    expect(fake.log).toEqual([{ text: '계획부터 보여줘', submit: true }]);
    expect(events.list()[0]).toMatchObject({ agent: 'panel', tool: 'prompt.paste', status: 'warn', input: '프롬프트: 계획 (보내기)' });

    const real = { paste: async () => ({ real: true }) };
    const app2 = createApp({ prompts, paster: real, sweepMs: 0 });
    expect(await (await app2.request(`/api/prompts/${id}/paste`, json({}))).json()).toMatchObject({ real: true, prompt: { uses: 1 } });
    expect((await app2.request('/api/prompts/999/paste', json({}))).status).toBe(404);
  });

  it('answers 502 when pasting fails', async () => {
    const prompts = new PromptStore(':memory:', undefined, [{ title: 'a', body: 'b' }]);
    const app = createApp({ prompts, paster: { paste: async () => { throw new Error('pbcopy 없음'); } }, sweepMs: 0 });
    const res = await app.request(`/api/prompts/${prompts.list()[0]!.id}/paste`, json({}));
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ message: 'pbcopy 없음' });
  });

  it('needs pairing like every iPad route', async () => {
    const app = createApp({ pairing: new Pairing('secret-code'), sweepMs: 0 });
    expect((await app.request('/api/prompts')).status).toBe(401);
  });
});
