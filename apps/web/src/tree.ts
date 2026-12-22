/**
 * The 순공 나무 without any drawing: how study time becomes branches, leaves and fruit.
 * Every ten minutes adds `LEAVES_PER_TEN` leaves, and each day that reached the goal hangs one 감.
 */
export type TreeDay = { date: string; minutes: number };
export type Vec = [number, number, number];

export const LEAVES_PER_TEN = 4;
/** Minutes in a month for a full-size tree: 2 hours a day. After that only leaves and fruit are added. */
export const FULL_MINUTES = 60 * 60;
/** Room for 100 hours in a month; more study than that adds no more leaves. */
export const MAX_LEAVES = (100 * 60 * LEAVES_PER_TEN) / 10;

export const RINGS = 5;
/** How far a branch has grown when its leaves may open, by depth (the trunk always has room). */
const LEAF_FROM = [0, 0.12, 0.18, 0.22];

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (x: number) => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};

/** 0 (seed) to 1 (full size). Fast at first, so the first days already show. */
export const growth = (minutes: number) => clamp(minutes / FULL_MINUTES) ** 0.55;
export const leafCount = (minutes: number) => Math.min(MAX_LEAVES, Math.floor(minutes / 10 + 1e-6) * LEAVES_PER_TEN);

const add = (a: Vec, b: Vec, k = 1): Vec => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const norm = (a: Vec): Vec => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const distance = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export type Branch = {
  /** Index of the branch it grows from (-1 for the trunk), and how far along that branch. */
  parent: number;
  t: number;
  depth: number;
  radius: number;
  /** Growth at which it sprouts, and how much more growth it takes to reach full length. */
  birth: number;
  span: number;
  /** Points along the full-grown branch, from its own base, and two directions across it. */
  points: Vec[];
  across: [Vec, Vec];
  /** Set by `place`: where the base is now, and how much of the full length has grown. */
  base: Vec;
  length: number;
};
export type Leaf = { branch: number; opens: number; offset: Vec; x: Vec; y: Vec; z: Vec; size: number; shade: number; hue: number };
type Slot = { branch: number; opens: number; at: Vec };
export type Shape = { branches: Branch[]; leaves: Leaf[]; slots: Slot[] };
export type Fruit = { date: string; branch: number; /** Month minutes at which that day reached the goal. */ from: number };

const along = (b: Branch, t: number): Vec => {
  const f = clamp(t) * RINGS;
  const k = Math.min(RINGS - 1, Math.floor(f));
  const p = b.points[k];
  const q = b.points[k + 1];
  return [lerp(p[0], q[0], f - k), lerp(p[1], q[1], f - k), lerp(p[2], q[2], f - k)];
};
const at = (b: Branch, t: number) => add(b.base, along(b, t), b.length);
export const tip = (b: Branch) => at(b, 1);

/** Moves every branch to where it is at growth `g`. Parents come before their children in the list. */
export function place(branches: Branch[], g: number) {
  for (const b of branches) {
    b.length = b.depth === 0 ? lerp(0.1, 1, g) : smooth((g - b.birth) / b.span);
    if (b.parent >= 0) b.base = at(branches[b.parent], b.t);
  }
}

/** Builds the tree. The random numbers have a fixed seed, so it is the same tree every time. */
export function buildShape(): Shape {
  let seed = 11;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const jitter = (a: number) => (random() * 2 - 1) * a;

  const branches: Branch[] = [];
  const grow = (parent: number, t: number, dir: Vec, length: number, radius: number, birth: number, span: number, bend: number) => {
    const points: Vec[] = [[0, 0, 0]];
    let d = norm(dir);
    for (let k = 0; k < RINGS; k++) {
      points.push(add(points[k], d, length / RINGS));
      d = norm([d[0] + jitter(bend), d[1] + jitter(bend) + (parent < 0 ? 0.1 : 0.07), d[2] + jitter(bend)]);
    }
    const u = norm(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const depth = parent < 0 ? 0 : branches[parent].depth + 1;
    branches.push({ parent, t, depth, radius, birth, span, points, across: [u, cross(d, u)], base: [0, 0, 0], length: 0 });
    return branches.length - 1;
  };

  grow(-1, 0, [0.06, 1, 0.03], 3.1, 0.2, 0, 1, 0.13);
  for (let i = 0; i < 10; i++) {
    const h = i / 9;
    const a = i * 2.4 + jitter(0.3);
    const main = grow(0, lerp(0.4, 0.98, h), [Math.cos(a), lerp(0.42, 1.7, h), Math.sin(a)], lerp(1.75, 1.15, h), 0.085, 0.03 + 0.03 * i, 0.6, 0.16);
    for (let j = 0; j < 5; j++) {
      const q = a + (j % 2 ? 1 : -1) * (0.5 + random() * 0.7);
      const side = grow(main, 0.35 + j * 0.155, [Math.cos(q), 0.35 + random() * 0.8, Math.sin(q)], 0.8 + random() * 0.25, 0.04, branches[main].birth + 0.12 + j * 0.05, 0.42, 0.2);
      for (let k = 0; k < 4; k++) {
        const w = q + jitter(1.5);
        grow(side, 0.35 + k * 0.2, [Math.cos(w), jitter(0.6) + 0.25, Math.sin(w)], 0.42 + random() * 0.2, 0.018, branches[side].birth + 0.12 + k * 0.05, 0.28, 0.2);
      }
    }
  }
  place(branches, 1);

  // Leaves open in order, each on a branch that has already grown by then.
  const perDepth = [30, 18, 9, 10];
  const sites = branches.flatMap((b, branch) =>
    Array.from({ length: perDepth[b.depth] }, () => ({
      branch,
      t: b.depth === 0 ? 0.8 + random() * 0.2 : 0.3 + random() * 0.7,
      opens: b.depth ? b.birth + LEAF_FROM[b.depth] * b.span : 0,
    })),
  );
  sites.sort((a, b) => a.opens - b.opens);
  const middle: Vec = [0, 3.35, 0];
  const leaves: Leaf[] = [];
  const pool: typeof sites = [];
  let head = 0;
  for (let n = 0; n < Math.min(MAX_LEAVES, sites.length); n++) {
    const g = growth((Math.floor(n / LEAVES_PER_TEN) + 1) * 10);
    while (head < sites.length && (sites[head].opens <= g || !pool.length)) pool.push(sites[head++]);
    const site = pool.splice(Math.floor(random() * pool.length), 1)[0];
    const b = branches[site.branch];
    const p = at(b, site.t);
    // Leaves face away from the middle of the crown, which shades it as one round shape.
    const out = norm([p[0] - middle[0], (p[1] - middle[1]) * 1.1 + 0.5, p[2] - middle[2]]);
    const z = norm([out[0] + jitter(0.6), out[1] + jitter(0.6), out[2] + jitter(0.6)]);
    const x = norm(cross(z, [jitter(1), jitter(1), jitter(1) + 0.01]));
    leaves.push({
      branch: site.branch,
      opens: site.opens,
      offset: along(b, site.t),
      x,
      y: cross(z, x),
      z,
      size: 0.8 + random() * 0.45,
      shade: clamp(0.55 + 0.2 * distance(p, middle) + jitter(0.12), 0.5, 1.12),
      hue: random(),
    });
  }

  const slots = branches.flatMap((b, branch): Slot[] => {
    const p = tip(b);
    return b.depth >= 2 && p[1] < 4.6 ? [{ branch, opens: b.birth + 0.4 * b.span, at: p }] : [];
  });
  return { branches, leaves, slots };
}

/** One 감 per day that reached the goal, on a branch grown by then, well out and away from the others. */
export function hangFruit(shape: Shape, days: TreeDay[], goal: number | null): Fruit[] {
  if (!goal) return [];
  const fruits: Fruit[] = [];
  const used: Slot[] = [];
  let before = 0;
  for (const day of days) {
    if (day.minutes >= goal) {
      const g = growth(before + goal);
      const free = shape.slots.filter((s) => !used.includes(s));
      let open = free.filter((s) => s.opens <= g);
      // A goal reached on a tree this small: take the branch that comes next.
      if (!open.length) open = [free.reduce((a, b) => (b.opens < a.opens ? b : a))];
      const score = (s: Slot) => Math.hypot(s.at[0], s.at[2]) * 0.9 + Math.min(1.3, ...used.map((u) => distance(u.at, s.at))) * 1.6;
      const best = open.reduce((a, b) => (score(b) > score(a) ? b : a));
      used.push(best);
      fruits.push({ date: day.date, branch: best.branch, from: before + goal });
    }
    before += day.minutes;
  }
  return fruits;
}

export const totalMinutes = (days: TreeDay[]) => days.reduce((sum, d) => sum + d.minutes, 0);
