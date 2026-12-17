/**
 * Geometry of the schematic drawing. Everything is in the drawing's own units:
 * there are no real coordinates, distances or depths behind any of it.
 */
export type Pt = [number, number];

export interface Segment {
  id: string;
  name: string;
  main: boolean;
  d: string;
  points: Pt[];
}

/** Turns an SVG path of absolute M, L and C commands into a polyline. */
export function flatten(d: string): Pt[] {
  const out: Pt[] = [];
  for (const [, command, rest] of d.matchAll(/([MLC])([^MLC]*)/g)) {
    const n = (rest!.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    const step = command === 'C' ? 6 : 2;
    for (let i = 0; i + step <= n.length; i += step) {
      if (command !== 'C') {
        out.push([n[i]!, n[i + 1]!]);
        continue;
      }
      const [x0, y0] = out.at(-1)!;
      const [x1, y1, x2, y2, x3, y3] = n.slice(i, i + 6) as [number, number, number, number, number, number];
      for (let k = 1; k <= 8; k += 1) {
        const t = k / 8, u = 1 - t;
        out.push([
          u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
          u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
        ]);
      }
    }
  }
  return out;
}

export function segments(main: string[], sub: string[]): Segment[] {
  const make = (d: string, i: number, isMain: boolean): Segment => ({
    id: `${isMain ? 'main' : 'branch'}-${i + 1}`,
    name: `${isMain ? 'Main line' : 'Branch'} ${i + 1}`,
    main: isMain,
    d,
    points: flatten(d),
  });
  return [...main.map((d, i) => make(d, i, true)), ...sub.map((d, i) => make(d, i, false))];
}

function distanceTo([px, py]: Pt, [ax, ay]: Pt, [bx, by]: Pt): number {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

/** The segment drawn closest to a point. Ties go to the first, the main lines. */
export function nearestSegment(point: Pt, all: Segment[]): Segment | undefined {
  let best: Segment | undefined, shortest = Infinity;
  for (const s of all) {
    for (let i = 1; i < s.points.length; i += 1) {
      const d = distanceTo(point, s.points[i - 1]!, s.points[i]!);
      if (d < shortest) [best, shortest] = [s, d];
    }
  }
  return best;
}

export interface Camera {
  /** Rotation around the vertical axis, radians. */
  yaw: number;
  /** Tilt away from straight down, radians. */
  pitch: number;
  zoom: number;
  panX: number;
  panY: number;
}

export const START: Camera = { yaw: -0.35, pitch: 0.85, zoom: 0.95, panX: 0, panY: 0 };

/** Orthographic camera: the SVG matrix that puts the flat drawing at height `z`. */
export function planeMatrix(c: Camera, width: number, height: number, z = 0) {
  const cos = Math.cos(c.yaw), sin = Math.sin(c.yaw), flat = Math.cos(c.pitch), up = Math.sin(c.pitch);
  const a = c.zoom * cos, b = c.zoom * sin * flat, cc = -c.zoom * sin, d = c.zoom * cos * flat;
  const e = width / 2 + c.panX - a * (width / 2) - cc * (height / 2);
  const f = height / 2 + c.panY - b * (width / 2) - d * (height / 2) - c.zoom * z * up;
  return [a, b, cc, d, e, f] as const;
}

export function project(c: Camera, width: number, height: number, [x, y]: Pt, z = 0): Pt {
  const [a, b, cc, d, e, f] = planeMatrix(c, width, height, z);
  return [a * x + cc * y + e, b * x + d * y + f];
}

/** The pan that brings a drawing point to the middle of the view. */
export function focusOn(c: Camera, width: number, height: number, point: Pt, zoom: number): Camera {
  const next = { ...c, zoom, panX: 0, panY: 0 };
  const [x, y] = project(next, width, height, point);
  return { ...next, panX: width / 2 - x, panY: height / 2 - y };
}
