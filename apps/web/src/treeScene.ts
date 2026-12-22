/**
 * Draws the 순공 나무 with Three.js. Loaded only when the 나무 tab opens (it is most of the app's code size).
 * It draws only while something moves: a still tree asks for no frames at all.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  InstancedMesh,
  Mesh,
  MeshLambertMaterial,
  MeshPhongMaterial,
  PerspectiveCamera,
  Scene,
  SphereGeometry,
  Vector3,
  WebGLRenderer,
} from 'three';
import { buildShape, clamp, growth, hangFruit, leafCount, lerp, norm, place, RINGS, tip, totalMinutes, type Fruit, type TreeDay, type Vec } from './tree';

export type TreeData = { days: TreeDay[]; goal: number | null };
export type TreeEvents = {
  /** Study minutes and fruit on screen, while the month replays (rounded to ten minutes). */
  onReplay: (shown: { minutes: number; fruit: number } | null) => void;
  /** The words shown over a tapped 감. */
  label: (day: TreeDay) => string;
  onError: (err: unknown) => void;
};
export type Tree = {
  /** Shows new data. `from` jumps to that many minutes first and grows from there; without it the tree grows from what is shown. */
  set: (data: TreeData, from?: number) => void;
  replay: () => void;
  stop: () => void;
  destroy: () => void;
};

const SIDES = 6;
const MAX_FRUIT = 31;
/** Height of the text and button along the bottom of the stage, in pixels. */
const FOOT = 88;
const REPLAY_SECONDS = 9;
/** How long the browser gets to bring a lost 3D context back before the scene is built again. */
const REVIVE_MS = 900;

/** A little past full size, then back. */
const pop = (p: number) => (p <= 0 ? 0 : p >= 1 ? 1 : 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2);

/** `stage` holds the canvas; `tag` is the label moved to the picked 감. Resolves once the first picture is up. */
export async function createTree(stage: HTMLElement, tag: HTMLElement, data: TreeData, from: number, events: TreeEvents): Promise<Tree> {
  const { branches, leaves, slots } = buildShape();
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const night = matchMedia('(prefers-color-scheme: dark)');

  let { days, goal } = data;
  let target = totalMinutes(days);
  let minutes = from;
  let fruits: (Fruit & { pos: Vec })[] = [];
  let fruitSize = new Map<string, number>();
  const leafSize = new Float32Array(leaves.length);
  /** New data came in: write every shape again, even if no size changed. */
  let stale = false;
  let replaying = false;
  let reported = '';
  let picked: string | null = null;
  let yaw = 0.5;
  let spin = 0;
  let dragX: number | null = null;
  let frame = 0;
  let last = 0;
  let gaps: number[] = [];
  let ratio = Math.min(devicePixelRatio || 1, 2);
  let reviveTimer: ReturnType<typeof setTimeout> | undefined;
  let destroyed = false;
  let view: View | null = null;

  const ripe = (f: Fruit) => minutes >= f.from - 0.01;
  const pick = (date: string | null) => {
    picked = date;
    const day = days.find((d) => d.date === date);
    tag.textContent = day ? events.label(day) : '';
    tag.style.visibility = 'hidden';
  };
  const hang = () => {
    fruits = hangFruit({ branches, leaves, slots }, days, goal).map((f) => ({ ...f, pos: [0, 0, 0] }));
    if (picked) pick(fruits.some((f) => f.date === picked) ? picked : null);
  };
  const settle = () => {
    const open = leafCount(minutes);
    leaves.forEach((_, n) => (leafSize[n] = n < open ? 1 : 0));
    fruitSize = new Map(fruits.map((f) => [f.date, ripe(f) ? 1 : 0]));
  };

  function buildView() {
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.shadowMap.enabled = true;
    // The light stays with the tree, so turning it needs no new shadow.
    renderer.shadowMap.autoUpdate = false;
    const scene = new Scene();
    const camera = new PerspectiveCamera(30, 1, 0.5, 60);
    const sun = new DirectionalLight();
    sun.position.set(-5, 11, 6);
    sun.target.position.set(0, 2, 0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -4.6, right: 4.6, top: 4.6, bottom: -4.6, near: 1, far: 25 });
    const sky = new HemisphereLight(0xffffff, 0x9aab78);
    scene.add(sun, sun.target, sky);

    const grass = new Mesh(new CylinderGeometry(2.6, 2.5, 0.2, 72), new MeshLambertMaterial({ color: 0x9cc065 }));
    grass.position.y = -0.11;
    const soil = new Mesh(new CylinderGeometry(2.5, 2.05, 0.42, 72), new MeshLambertMaterial({ color: 0x8a5a3c }));
    soil.position.y = -0.41;
    const mound = new Mesh(new SphereGeometry(0.62, 32, 10, 0, Math.PI * 2, 0, Math.PI / 2), new MeshLambertMaterial({ color: 0x7c5136 }));
    mound.scale.y = 0.16;
    grass.receiveShadow = mound.receiveShadow = true;
    const island = new Group().add(grass, soil, mound);
    scene.add(island);

    // All branches are one mesh whose points move as the tree grows.
    const size = branches.length * (RINGS + 1) * SIDES * 3;
    const index: number[] = [];
    branches.forEach((_, i) => {
      for (let k = 0; k < RINGS; k++) {
        for (let s = 0; s < SIDES; s++) {
          const a = (i * (RINGS + 1) + k) * SIDES;
          const c = a + SIDES;
          const n = (s + 1) % SIDES;
          index.push(a + s, a + n, c + s, a + n, c + n, c + s);
        }
      }
    });
    const position = new BufferAttribute(new Float32Array(size), 3).setUsage(DynamicDrawUsage);
    const normal = new BufferAttribute(new Float32Array(size), 3).setUsage(DynamicDrawUsage);
    const bark = new BufferGeometry().setAttribute('position', position).setAttribute('normal', normal).setIndex(index);
    const wood = new Mesh(bark, new MeshLambertMaterial({ color: 0x7a5239, side: DoubleSide }));

    // A leaf is four triangles, folded a little along the middle.
    const blade = new BufferGeometry()
      .setAttribute('position', new Float32BufferAttribute([0, 0, 0, 0.3, 0.45, 0.09, 0, 0.5, 0, -0.3, 0.45, 0.09, 0, 1, -0.06], 3))
      .setAttribute('normal', new Float32BufferAttribute([0, 0, 1, 0.3, 0, 0.95, 0, 0, 1, -0.3, 0, 0.95, 0, 0, 1], 3))
      .setIndex([0, 1, 2, 0, 2, 3, 2, 1, 4, 2, 4, 3]);
    const leaf = new InstancedMesh(blade, new MeshLambertMaterial({ side: DoubleSide }), leaves.length);
    const tint = new Color();
    const deep = new Color(0x3f8a3a);
    const fresh = new Color(0x9cc63f);
    leaves.forEach((l, n) => leaf.setColorAt(n, tint.copy(deep).lerp(fresh, l.hue * 0.75).multiplyScalar(l.shade)));

    const ball = new SphereGeometry(1, 20, 14).scale(1, 0.84, 1);
    const fruit = new InstancedMesh(ball, new MeshPhongMaterial({ color: 0xff6a2a, specular: 0x553322, shininess: 40, emissive: 0x5a1800 }), MAX_FRUIT);
    const cap = new InstancedMesh(new ConeGeometry(0.62, 0.22, 4, 1).translate(0, 0.86, 0), new MeshLambertMaterial({ color: 0x55702c }), MAX_FRUIT);
    for (const m of [wood, leaf, fruit, cap]) {
      m.castShadow = true;
      m.frustumCulled = false;
      if (m instanceof InstancedMesh) m.instanceMatrix.setUsage(DynamicDrawUsage);
      scene.add(m);
    }
    return { canvas, renderer, scene, camera, sun, sky, island, position, normal, leaf, fruit, cap, width: 0, height: 0, ratio: 0, dead: false };
  }
  type View = ReturnType<typeof buildView>;
  const lost = (v: View) => v.renderer.getContext().isContextLost();

  function shade(v: View) {
    v.sun.intensity = night.matches ? 1.7 : 2.6;
    v.sun.color.set(night.matches ? 0xdfe8ff : 0xfff1d8);
    v.sky.intensity = night.matches ? 1.15 : 2.1;
  }

  function resize(v: View) {
    const width = stage.clientWidth || 1;
    const height = stage.clientHeight || 1;
    if (v.width === width && v.height === height && v.ratio === ratio) return;
    Object.assign(v, { width, height, ratio });
    v.renderer.setPixelRatio(ratio);
    v.renderer.setSize(width, height, false);
    v.camera.aspect = width / height;
    // Drawn a little high, clear of the line of text and the button along the bottom.
    v.camera.setViewOffset(width, height, 0, FOOT / 2, width, height);
    v.camera.updateProjectionMatrix();
  }

  /** Writes the branches, leaves and fruit for the minutes shown now. */
  function grow(v: View) {
    const g = growth(minutes);
    place(branches, g);
    const pos = v.position.array;
    const nor = v.normal.array;
    v.island.scale.setScalar(lerp(0.5, 1, g));
    const thick = lerp(0.24, 1, g);
    let o = 0;
    for (const b of branches) {
      const [u, w] = b.across;
      for (let k = 0; k <= RINGS; k++) {
        const p = b.points[k];
        const taper = lerp(1, b.depth ? 0.45 : 0.32, k / RINGS) * (b.depth === 0 && k === 0 ? 1.5 : 1);
        const r = b.radius * thick * taper * Math.min(1, b.length * 2.5);
        for (let s = 0; s < SIDES; s++, o += 3) {
          const a = (s / SIDES) * Math.PI * 2;
          const cos = Math.cos(a);
          const sin = Math.sin(a);
          for (let x = 0; x < 3; x++) {
            const n = u[x] * cos + w[x] * sin;
            nor[o + x] = n;
            pos[o + x] = b.base[x] + p[x] * b.length + n * r;
          }
        }
      }
    }
    v.position.needsUpdate = v.normal.needsUpdate = true;

    const m = v.leaf.instanceMatrix.array;
    const size = lerp(0.22, 0.4, clamp(g * 1.6));
    const open = leafCount(minutes);
    let n = 0;
    for (; n < leaves.length && (n < open || leafSize[n] > 0); n++) {
      const l = leaves[n];
      const b = branches[l.branch];
      const s = pop(leafSize[n]) * l.size * size;
      const i = n * 16;
      for (let x = 0; x < 3; x++) {
        m[i + x] = l.x[x] * s;
        m[i + 4 + x] = l.y[x] * s;
        m[i + 8 + x] = l.z[x] * s;
        m[i + 12 + x] = b.base[x] + l.offset[x] * b.length;
      }
      m[i + 15] = 1;
    }
    v.leaf.count = n;
    v.leaf.instanceMatrix.needsUpdate = true;

    const f = v.fruit.instanceMatrix.array;
    f.fill(0);
    fruits.forEach((fruit, k) => {
      const p = tip(branches[fruit.branch]);
      const out = norm([p[0], 0, p[2]]);
      fruit.pos = [p[0] + out[0] * 0.1, p[1] - lerp(0.05, 0.14, g), p[2] + out[2] * 0.1];
      const i = k * 16;
      f[i] = f[i + 5] = f[i + 10] = pop(fruitSize.get(fruit.date) ?? 0) * lerp(0.075, 0.165, g);
      f.set(fruit.pos, i + 12);
      f[i + 15] = 1;
    });
    v.cap.instanceMatrix.array.set(f);
    v.fruit.count = v.cap.count = fruits.length;
    v.fruit.instanceMatrix.needsUpdate = v.cap.instanceMatrix.needsUpdate = true;
    v.renderer.shadowMap.needsUpdate = true;
  }

  function aim(v: View) {
    const g = growth(minutes);
    // The camera steps back less than the tree grows, so a bigger tree looks bigger.
    const d = lerp(7.4, 13.4, g) * Math.max(1, 1.12 / v.camera.aspect);
    const y = lerp(0.7, 2.3, g);
    v.camera.position.set(Math.sin(yaw) * d, y + d * 0.17, Math.cos(yaw) * d);
    v.camera.lookAt(0, y, 0);
    v.camera.updateMatrixWorld();
  }

  const point = new Vector3();
  const onScreen = (v: View, p: Vec): Vec => {
    point.set(...p).project(v.camera);
    return [((point.x + 1) / 2) * v.width, ((1 - point.y) / 2) * v.height, point.z];
  };
  function label(v: View) {
    const f = fruits.find((x) => x.date === picked);
    if (!f) return void (tag.style.visibility = 'hidden');
    const [x, y] = onScreen(v, f.pos);
    const w = tag.offsetWidth;
    tag.style.transform = `translate(${clamp(x - w / 2, 8, v.width - w - 8)}px, ${clamp(y - 62, 8, v.height - 52)}px)`;
    tag.style.visibility = 'visible';
  }

  function paint(v: View, shape: boolean) {
    resize(v);
    if (shape) grow(v);
    aim(v);
    v.renderer.render(v.scene, v.camera);
    label(v);
  }

  function report() {
    const shown = replaying ? { minutes: Math.floor(minutes / 10) * 10, fruit: fruits.filter(ripe).length } : null;
    const key = shown ? `${shown.minutes}/${shown.fruit}` : '';
    if (key === reported) return;
    reported = key;
    events.onReplay(shown);
  }

  function halt() {
    cancelAnimationFrame(frame);
    frame = 0;
  }
  function wake() {
    if (frame || !view || destroyed || document.hidden) return;
    last = 0;
    gaps = [];
    frame = requestAnimationFrame(tick);
  }
  /** If this iPad could not keep up, draw fewer pixels next time. 30 a second is Low Power Mode, not a slow GPU. */
  function rest() {
    halt();
    if (gaps.length < 15 || ratio <= 1) return;
    const mid = [...gaps].sort((a, b) => a - b)[gaps.length >> 1];
    if (mid > 22 && Math.abs(mid - 33.3) > 2) ratio = Math.max(1, ratio - 0.5);
  }

  function tick(now: number) {
    frame = 0;
    const v = view;
    if (!v || lost(v)) return;
    const gap = last ? now - last : 16;
    if (last) gaps.push(gap);
    last = now;
    const dt = Math.min(gap, 50) / 1000;
    let busy = false;
    let shape = stale;
    stale = false;

    if (replaying) {
      minutes = Math.min(target, minutes + (target / REPLAY_SECONDS) * dt);
      if (!still.matches) yaw += dt * 0.35;
      if (minutes >= target) replaying = false;
      busy = shape = true;
    } else if (minutes !== target) {
      minutes = still.matches || Math.abs(target - minutes) < 0.05 ? target : target + (minutes - target) * Math.exp(-dt * 4.5);
      busy = shape = true;
    }
    const step = still.matches ? 1 : dt / 0.55;
    const toward = (p: number, to: number) => (to ? Math.min(1, p + step) : Math.max(0, p - step * 2));
    const open = leafCount(minutes);
    for (let n = 0; n < leaves.length; n++) {
      const to = n < open ? 1 : 0;
      if (leafSize[n] === to) continue;
      leafSize[n] = toward(leafSize[n], to);
      busy = shape = true;
    }
    for (const f of fruits) {
      const p = fruitSize.get(f.date) ?? 0;
      const to = ripe(f) ? 1 : 0;
      if (p === to) continue;
      fruitSize.set(f.date, toward(p, to));
      busy = shape = true;
    }
    if (dragX !== null) busy = true;
    else if (Math.abs(spin) > 0.02) {
      yaw += spin * dt;
      spin *= Math.exp(-dt * 3.2);
      busy = true;
    } else spin = 0;

    report();
    paint(v, shape);
    if (busy) frame = requestAnimationFrame(tick);
    else rest();
  }

  function listen(v: View) {
    const c = v.canvas;
    let moved = 0;
    let speed = 0;
    let lastMove = 0;
    c.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary) return;
      dragX = e.clientX;
      moved = speed = spin = 0;
      lastMove = e.timeStamp;
      c.setPointerCapture(e.pointerId);
      wake();
    });
    c.addEventListener('pointermove', (e) => {
      if (dragX === null || !e.isPrimary) return;
      const turn = -(e.clientX - dragX) * 0.008;
      moved += Math.abs(e.clientX - dragX);
      speed = lerp(speed, (turn / Math.max(1, e.timeStamp - lastMove)) * 1000, 0.5);
      dragX = e.clientX;
      lastMove = e.timeStamp;
      yaw += turn;
    });
    c.addEventListener('pointerup', (e) => {
      if (dragX === null || !e.isPrimary) return;
      dragX = null;
      if (moved < 8) tap(v, e);
      else if (e.timeStamp - lastMove < 80 && !still.matches) spin = clamp(speed, -6, 6);
    });
    c.addEventListener('pointercancel', () => (dragX = null));

    // Safari can drop 3D while the iPad is locked. If it does not come back by itself, build it again.
    c.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      if (v.dead) return;
      halt();
      clearTimeout(reviveTimer);
      reviveTimer = setTimeout(revive, REVIVE_MS);
    });
    c.addEventListener('webglcontextrestored', () => {
      if (v.dead) return;
      clearTimeout(reviveTimer);
      paint(v, true);
      wake();
    });
  }

  function tap(v: View, e: PointerEvent) {
    const box = v.canvas.getBoundingClientRect();
    let hit: string | null = null;
    let best = Infinity;
    for (const f of fruits) {
      if (!ripe(f)) continue;
      const [x, y, z] = onScreen(v, f.pos);
      const d = Math.hypot(x - (e.clientX - box.left), y - (e.clientY - box.top));
      // Of the ones under the finger, the nearest to the viewer.
      if (d < 34 && d + z * 400 < best) {
        best = d + z * 400;
        hit = f.date;
      }
    }
    pick(hit === picked ? null : hit);
    wake();
  }

  function drop(v: View) {
    v.dead = true;
    v.canvas.remove();
    v.renderer.dispose();
    // iPads allow only a few 3D contexts, so give this one back now instead of waiting for cleanup.
    if (!lost(v)) v.renderer.forceContextLoss();
  }

  async function open() {
    if (view) drop(view);
    const v = (view = buildView());
    listen(v);
    shade(v);
    stage.prepend(v.canvas);
    resize(v);
    grow(v);
    aim(v);
    // Compiling first, off to the side, avoids most of the hitch on the first picture.
    await v.renderer.compileAsync(v.scene, v.camera);
    if (v.dead) return;
    paint(v, true);
    v.canvas.classList.add('ready');
    wake();
  }
  function revive() {
    // While hidden, wait: `onVisible` tries again.
    if (destroyed || document.hidden || !view || !lost(view)) return;
    open().catch(events.onError);
  }
  function onVisible() {
    if (document.hidden) return halt();
    if (!view) return;
    if (lost(view)) {
      clearTimeout(reviveTimer);
      reviveTimer = setTimeout(revive, 300);
    } else {
      paint(view, true);
      wake();
    }
  }
  const onTheme = () => {
    if (!view) return;
    shade(view);
    wake();
  };
  const sizes = new ResizeObserver(() => {
    if (view && !view.dead && !frame && !lost(view)) paint(view, false);
  });

  function destroy() {
    destroyed = true;
    halt();
    clearTimeout(reviveTimer);
    sizes.disconnect();
    document.removeEventListener('visibilitychange', onVisible);
    night.removeEventListener('change', onTheme);
    if (view) drop(view);
    view = null;
  }

  hang();
  settle();
  try {
    await open();
  } catch (err) {
    destroy();
    throw err;
  }
  sizes.observe(stage);
  document.addEventListener('visibilitychange', onVisible);
  night.addEventListener('change', onTheme);

  return {
    set(next, start) {
      ({ days, goal } = next);
      target = totalMinutes(days);
      hang();
      stale = true;
      if (start !== undefined) {
        replaying = false;
        minutes = start;
        pick(null);
        settle();
        report();
        if (view && !lost(view)) paint(view, true);
      }
      wake();
    },
    replay() {
      pick(null);
      minutes = 0;
      settle();
      replaying = true;
      report();
      wake();
    },
    stop() {
      replaying = false;
      report();
      wake();
    },
    destroy,
  };
}
