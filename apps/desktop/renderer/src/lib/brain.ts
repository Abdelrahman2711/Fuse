/**
 * The shape of the brain on the Brain page, and where its items sit. All of it comes from formulas and noise: no
 * model and no picture is used. The front is +z, the top is +y, and the halves meet at x = 0.
 */

export type Vec3 = readonly [number, number, number];
export type Rgb = readonly [number, number, number];

const PARTS = { cerebrum: 0, cerebellum: 1, stem: 2 } as const;
type Part = (typeof PARTS)[keyof typeof PARTS];

/** Every index below stays inside its array, which the compiler cannot know. */
const at = (list: ArrayLike<number>, index: number): number => list[index] ?? 0;
const clamp = (low: number, high: number, value: number): number => Math.min(high, Math.max(low, value));

function smoothstep(from: number, to: number, value: number): number {
  const x = clamp(0, 1, (value - from) / (to - from));
  return x * x * (3 - 2 * x);
}

/** Gradient noise with a fixed seed, so the folds are the same every time. */
const noise = (() => {
  let seed = 19;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const order = Array.from({ length: 256 }, (_, index) => index);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [at(order, j), at(order, i)];
  }
  const table = Uint8Array.from({ length: 512 }, (_, index) => at(order, index & 255));
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const slope = (hash: number, x: number, y: number, z: number) => {
    const h = hash & 15;
    const u = h < 8 ? x : y;
    const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
    return (h & 1 ? -u : u) + (h & 2 ? -v : v);
  };
  return (px: number, py: number, pz: number): number => {
    const [ix, iy, iz] = [Math.floor(px), Math.floor(py), Math.floor(pz)];
    const [x, y, z] = [px - ix, py - iy, pz - iz];
    const [u, v, w] = [fade(x), fade(y), fade(z)];
    const corner = (dx: number, dy: number, dz: number) =>
      slope(
        at(table, (at(table, (at(table, (ix + dx) & 255) + ((iy + dy) & 255)) & 511) + ((iz + dz) & 255)) & 511),
        x - dx,
        y - dy,
        z - dz,
      );
    const layer = (dz: number) =>
      mix(mix(corner(0, 0, dz), corner(1, 0, dz), u), mix(corner(0, 1, dz), corner(1, 1, dz), u), v);
    return mix(layer(0), layer(1), w);
  };
})();

/** A direction in, a point and the depth of the groove there out. */
type Surface = (x: number, y: number, z: number) => readonly [number, number, number, number];

/** One half of the cerebrum. */
const cerebrum: Surface = (x, y, z) => {
  let px = 0.12 + x * 0.56;
  let py = y > 0 ? y * 0.6 : y * 0.5;
  let pz = z * 0.88;
  const front = Math.max(0, z);
  const back = Math.max(0, -z);
  px *= 1 - 0.2 * front * front - 0.17 * back ** 3;
  if (y < 0) py *= 1 - 0.42 * smoothstep(0.3, 0.85, z) - 0.5 * smoothstep(0.1, 0.8, -z);
  else py *= 1 - 0.06 * front;

  const temple = Math.exp(-((x - 0.72) ** 2 / 0.22 + (y + 0.62) ** 2 / 0.12 + (z - 0.3) ** 2 / 0.16));
  px += 0.05 * temple;
  py -= 0.075 * temple;
  pz += 0.1 * temple;

  // The long groove on the side.
  const along = clamp(0, 1, ((pz - 0.56) * -0.8 + (py + 0.2) * 0.34) / 0.7556);
  const away = Math.hypot(pz - (0.56 - 0.8 * along), py - (-0.2 + 0.34 * along));
  const side = smoothstep(0.2, 0.55, x) * Math.exp(-((away / 0.04) ** 2)) * (1 - 0.55 * along);

  const bendA = noise(px * 2.1 + 5, py * 2.1, pz * 2.1) * 0.55;
  const bendB = noise(px * 2.1, py * 2.1 + 9, pz * 2.1 + 3) * 0.55;
  const wide = noise(px * 3.1 + bendA, py * 3.1 + bendB, pz * 2.7 + bendA);
  const fine = noise(px * 5.6 + bendB + 7, py * 5.6 + bendA, pz * 5 + 2);
  const groove = Math.min(1, Math.max(Math.exp(-((wide / 0.075) ** 2)), Math.exp(-((fine / 0.085) ** 2)) * 0.45));

  const length = Math.hypot(x / 0.56, y / 0.58, z / 0.88);
  const depth = (0.083 * groove - 0.012 * (1 - groove)) * (0.25 + 0.75 * smoothstep(0.02, 0.16, px)) + 0.12 * side;
  px -= (x / 0.56 / length) * depth;
  py -= (y / 0.58 / length) * depth;
  pz -= (z / 0.88 / length) * depth;

  // The inner wall stays on its own half.
  const gap = px - 0.013;
  px = 0.013 + (gap + Math.sqrt(gap * gap + 0.035 ** 2)) / 2;
  return [px, py, pz, Math.min(1, groove * 0.8 + side)];
};

const cerebellum: Surface = (x, y, z) => {
  const middle = Math.exp(-((x / 0.16) ** 2));
  const py = -0.41 + y * (0.215 - 0.03 * middle) + 0.05 * z;
  const pz = -0.5 + z * (0.3 - 0.05 * middle) - 0.06 * middle * (z < 0 ? -1 : 0);
  const fold = 0.5 + 0.5 * Math.cos((py + 0.1 * z) * 92);
  return [x * 0.52, py, pz + (z < 0 ? 1 : 0) * 0.05 * middle, 0.28 * fold + 0.4 * middle];
};

const stem: Surface = (x, y, z) => {
  const down = (1 - y) / 2;
  const radius = 0.12 - 0.05 * down + 0.05 * Math.exp(-(((down - 0.3) / 0.16) ** 2));
  const flat = Math.hypot(x, z) || 1e-6;
  const cap = Math.sqrt(Math.max(0, 1 - y ** 8));
  return [(x / flat) * radius * cap * 1.05, -0.28 - down * 0.56, -0.17 - 0.17 * down * down + (z / flat) * radius * cap, 0.1];
};

export interface BrainShape {
  /** The closed surface. It is never seen, and hides the dots on the far side. */
  positions: Float32Array;
  triangles: Uint32Array;
  /** The small dots on it: x, y, z each. */
  dots: Float32Array;
  normals: Float32Array;
  parts: Uint8Array;
  /** Dots that an item can stand on: the crowns of the folds, and the back of the cerebellum. */
  crowns: number[];
  lower: number[];
}

/** Takes a few hundred milliseconds, so the page builds it once. */
export function buildBrainShape(): BrainShape {
  const positions: number[] = [];
  const normals: number[] = [];
  const grooves: number[] = [];
  const triangles: number[] = [];
  const picked: number[] = [];
  const parts: Part[] = [];

  /** A cube pushed out to the surface. `cells` dots per edge, with `detail` steps between two of them. */
  function add(surface: Surface, cells: number, detail: number, mirror: 1 | -1, part: Part) {
    const steps = cells * detail;
    const width = steps + 1;
    const base = positions.length / 3;
    const firstTriangle = triangles.length;
    const vertex = (face: number, i: number, j: number) => base + face * width * width + j * width + i;

    for (let face = 0; face < 6; face++) {
      for (let j = 0; j < width; j++) {
        for (let i = 0; i < width; i++) {
          const a = Math.tan((i / steps - 0.5) * (Math.PI / 2));
          const b = Math.tan((j / steps - 0.5) * (Math.PI / 2));
          const sides: Vec3[] = [[1, b, -a], [-1, b, a], [a, 1, -b], [a, -1, b], [a, b, 1], [-a, b, -1]];
          const [x, y, z] = sides[face] ?? [0, 0, 1];
          const length = Math.hypot(x, y, z);
          const [px, py, pz, groove] = surface(x / length, y / length, z / length);
          positions.push(px * mirror, py, pz);
          normals.push(0, 0, 0);
          grooves.push(groove);
        }
      }
    }
    for (let face = 0; face < 6; face++) {
      for (let j = 0; j < steps; j++) {
        for (let i = 0; i < steps; i++) {
          const [a, b, c, d] = [vertex(face, i, j), vertex(face, i + 1, j), vertex(face, i + 1, j + 1), vertex(face, i, j + 1)];
          if (mirror > 0) triangles.push(a, b, c, a, c, d);
          else triangles.push(a, c, b, a, d, c);
        }
      }
    }

    const addNormal = (v: number, n: Vec3) => {
      for (let k = 0; k < 3; k++) normals[v * 3 + k] = at(normals, v * 3 + k) + (n[k] ?? 0);
    };
    for (let t = firstTriangle; t < triangles.length; t += 3) {
      const [a, b, c] = [at(triangles, t), at(triangles, t + 1), at(triangles, t + 2)];
      const edge = (to: number, k: number) => at(positions, to * 3 + k) - at(positions, a * 3 + k);
      const normal: Vec3 = [
        edge(b, 1) * edge(c, 2) - edge(b, 2) * edge(c, 1),
        edge(b, 2) * edge(c, 0) - edge(b, 0) * edge(c, 2),
        edge(b, 0) * edge(c, 1) - edge(b, 1) * edge(c, 0),
      ];
      for (const v of [a, b, c]) addNormal(v, normal);
    }
    // Two faces of the cube meet in the same points, which have to share a normal, or the edge shows.
    const seams = new Map<string, number[]>();
    for (let face = 0; face < 6; face++) {
      for (let j = 0; j < width; j++) {
        for (let i = 0; i < width; i++) {
          if (i > 0 && j > 0 && i < steps && j < steps) continue;
          const v = vertex(face, i, j);
          const key = [0, 1, 2].map((k) => Math.round(at(positions, v * 3 + k) * 4000)).join();
          const known = seams.get(key);
          if (known) known.push(v);
          else seams.set(key, [v]);
        }
      }
    }
    for (const shared of seams.values()) {
      const sum = [0, 1, 2].map((k) => shared.reduce((total, v) => total + at(normals, v * 3 + k), 0));
      for (const v of shared) for (let k = 0; k < 3; k++) normals[v * 3 + k] = at(sum, k);
    }
    for (let v = base; v < positions.length / 3; v++) {
      const length = Math.hypot(at(normals, v * 3), at(normals, v * 3 + 1), at(normals, v * 3 + 2)) || 1;
      for (let k = 0; k < 3; k++) normals[v * 3 + k] = at(normals, v * 3 + k) / length;
    }
    for (let face = 0; face < 6; face++) {
      for (let j = 0; j < cells; j++) {
        for (let i = 0; i < cells; i++) {
          picked.push(vertex(face, i * detail, j * detail));
          parts.push(part);
        }
      }
    }
  }

  add(cerebrum, 46, 2, 1, PARTS.cerebrum);
  add(cerebrum, 46, 2, -1, PARTS.cerebrum);
  add(cerebellum, 26, 2, 1, PARTS.cerebellum);
  add(stem, 13, 2, 1, PARTS.stem);

  const dots = Float32Array.from({ length: picked.length * 3 }, (_, i) => at(positions, at(picked, Math.floor(i / 3)) * 3 + (i % 3)));
  const dotNormals = Float32Array.from({ length: picked.length * 3 }, (_, i) =>
    at(normals, at(picked, Math.floor(i / 3)) * 3 + (i % 3)),
  );
  const crowns: number[] = [];
  const lower: number[] = [];
  parts.forEach((part, dot) => {
    const [x, y] = [at(dots, dot * 3), at(dots, dot * 3 + 1)];
    const [ny, nz] = [at(dotNormals, dot * 3 + 1), at(dotNormals, dot * 3 + 2)];
    if (part === PARTS.cerebrum) {
      if (Math.abs(x) > 0.13 && y > -0.4 && ny > -0.55 && at(grooves, at(picked, dot)) < 0.12) crowns.push(dot);
    } else if (part === PARTS.cerebellum && ny < 0.35 && nz < 0.45) lower.push(dot);
  });
  return {
    positions: Float32Array.from(positions),
    triangles: Uint32Array.from(triangles),
    dots,
    normals: dotNormals,
    parts: Uint8Array.from(parts),
    crowns,
    lower,
  };
}

const vectorAt = (list: Float32Array, dot: number): Vec3 => [at(list, dot * 3), at(list, dot * 3 + 1), at(list, dot * 3 + 2)];
const squaredDistance = (a: Vec3, b: Vec3): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/** `count` dots that lie as far apart as they can, always the same ones for the same count. */
function spread({ dots }: BrainShape, candidates: number[], count: number, first: number): number[] {
  const distance = new Float32Array(candidates.length).fill(Infinity);
  const chosen: number[] = [];
  let next = first % Math.max(1, candidates.length);
  while (chosen.length < Math.min(count, candidates.length)) {
    const dot = at(candidates, next);
    chosen.push(dot);
    const here = vectorAt(dots, dot);
    let farthest = -1;
    candidates.forEach((candidate, index) => {
      const known = Math.min(at(distance, index), squaredDistance(vectorAt(dots, candidate), here));
      distance[index] = known;
      if (known > farthest) {
        farthest = known;
        next = index;
      }
    });
  }
  return chosen;
}

export interface BrainRegion {
  id: string;
  /** For the small dots that belong to it. */
  color: Rgb;
  /** The cerebellum holds one region. All others share the cerebrum, from the front to the back. */
  lower: boolean;
  itemIds: string[];
}

export interface PlacedItem {
  id: string;
  regionId: string;
  position: Vec3;
  normal: Vec3;
}

/** Where the name of a region stands: outside, over the middle of its items. The cerebrum has one for each half. */
export interface RegionAnchor {
  regionId: string;
  position: Vec3;
  normal: Vec3;
}

export interface BrainLayout {
  items: PlacedItem[];
  anchors: RegionAnchor[];
  /** For each small dot, the index of the item it belongs to, or -1. */
  owners: Int16Array;
  colors: Float32Array;
}

const NO_OWNER_COLOR: Rgb = [0.36, 0.39, 0.47];

/** Gives every item a place, and every small dot the item nearest to it. */
export function layoutBrain(shape: BrainShape, regions: BrainRegion[]): BrainLayout {
  const items: PlacedItem[] = [];
  const put = (id: string, regionId: string, dot: number) => {
    const [normal, on] = [vectorAt(shape.normals, dot), vectorAt(shape.dots, dot)];
    // A little above the surface, so the surface never covers it.
    const position: Vec3 = [on[0] + normal[0] * 0.012, on[1] + normal[1] * 0.012, on[2] + normal[2] * 0.012];
    items.push({ id, regionId, position, normal });
  };

  const upper = regions.filter(({ lower }) => !lower);
  const total = upper.reduce((sum, { itemIds }) => sum + itemIds.length, 0);
  /** From the front over the top to the back, so that a region is one patch. */
  const angle = (dot: number) => Math.atan2(at(shape.dots, dot * 3 + 1) + 0.34, -at(shape.dots, dot * 3 + 2));
  const places = spread(shape, shape.crowns, total, 7).sort((a, b) => angle(b) - angle(a));
  let used = 0;
  const anchors: RegionAnchor[] = [];
  for (const { id: regionId, itemIds } of upper) {
    const first = items.length;
    itemIds.slice(0, places.length - used).forEach((id, index) => put(id, regionId, at(places, used + index)));
    used += itemIds.length;
    for (const half of [1, -1]) {
      const own = items.slice(first).filter(({ position }) => position[0] * half > 0);
      if (own.length === 0) continue;
      const [x, y, z] = [0, 1, 2].map((k) => own.reduce((sum, { position }) => sum + at(position, k), 0) / own.length);
      const middle: Vec3 = [x ?? 0, y ?? 0, z ?? 0];
      const length = Math.hypot(...middle) || 1;
      anchors.push({
        regionId,
        position: [(middle[0] / length) * 1.08, (middle[1] / length) * 1.08, (middle[2] / length) * 1.08],
        normal: [middle[0] / length, middle[1] / length, middle[2] / length],
      });
    }
  }
  for (const { id: regionId, itemIds } of regions.filter(({ lower }) => lower)) {
    spread(shape, shape.lower, itemIds.length, 3).forEach((dot, index) => put(itemIds[index] ?? '', regionId, dot));
    if (itemIds.length > 0) anchors.push({ regionId, position: [0, -0.62, -0.92], normal: [0, -0.35, -0.94] });
  }

  const lowerIds = new Set(regions.filter(({ lower }) => lower).map(({ id }) => id));
  const colorOf = new Map(regions.map(({ id, color }) => [id, color]));
  const count = shape.parts.length;
  const owners = new Int16Array(count).fill(-1);
  const colors = new Float32Array(count * 3);
  for (let dot = 0; dot < count; dot++) {
    const isLower = at(shape.parts, dot) !== PARTS.cerebrum;
    const here = vectorAt(shape.dots, dot);
    let nearest = Infinity;
    items.forEach(({ regionId, position }, index) => {
      if (lowerIds.has(regionId) !== isLower) return;
      const distance = squaredDistance(position, here) + (position[0] * here[0] < 0 ? 4 : 0);
      if (distance < nearest) {
        nearest = distance;
        owners[dot] = index;
      }
    });
    const owner = items[at(owners, dot)];
    colors.set((owner && colorOf.get(owner.regionId)) ?? NO_OWNER_COLOR, dot * 3);
  }
  return { items, anchors, owners, colors };
}
