import type { Point2D } from "./canvasBounds";

/** Even-odd ray casting: whether `p` lies inside the closed `polygon`. */
export function isPointInPolygon(p: Point2D, polygon: Point2D[]) {
  let isInside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x,
      yi = polygon[i].y;
    const xj = polygon[j].x,
      yj = polygon[j].y;

    const intersect =
      yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi;

    if (intersect) isInside = !isInside;
  }

  return isInside;
}

/** Whether segments ab and cd cross or touch. */
export function segmentsIntersect(a: Point2D, b: Point2D, c: Point2D, d: Point2D): boolean {
  const cross = (o: Point2D, p: Point2D, q: Point2D) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  const on = (o: Point2D, p: Point2D, q: Point2D) =>
    Math.min(o.x, p.x) <= q.x && q.x <= Math.max(o.x, p.x) && Math.min(o.y, p.y) <= q.y && q.y <= Math.max(o.y, p.y);
  return (
    (d1 === 0 && on(c, d, a)) || (d2 === 0 && on(c, d, b)) || (d3 === 0 && on(a, b, c)) || (d4 === 0 && on(a, b, d))
  );
}

export type Segment = [Point2D, Point2D];

/** The edges of the closed `polygon` whose box meets the rect `r` (min/max corners). */
export function edgesNear(polygon: Point2D[], r: { min: Point2D; max: Point2D }): Segment[] {
  const out: Segment[] = [];
  for (let k = 0, j = polygon.length - 1; k < polygon.length; j = k++) {
    const a = polygon[j];
    const b = polygon[k];
    if (Math.max(a.x, b.x) < r.min.x || Math.min(a.x, b.x) > r.max.x) continue;
    if (Math.max(a.y, b.y) < r.min.y || Math.min(a.y, b.y) > r.max.y) continue;
    out.push([a, b]);
  }
  return out;
}

/** Squared distance from point `p` to segment `ab`. */
export function pointToSegmentDistSq(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return (p.x - a.x) ** 2 + (p.y - a.y) ** 2;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  const px = a.x + t * dx;
  const py = a.y + t * dy;
  return (p.x - px) ** 2 + (p.y - py) ** 2;
}

/** Whether segments `ab` and `cd` come within `radius` of each other (touching/crossing counts). */
export function segmentsWithin(a: Point2D, b: Point2D, c: Point2D, d: Point2D, radius: number): boolean {
  if (segmentsIntersect(a, b, c, d)) return true;
  if (radius <= 0) return false;
  const rSq = radius * radius;
  return (
    pointToSegmentDistSq(a, c, d) <= rSq ||
    pointToSegmentDistSq(b, c, d) <= rSq ||
    pointToSegmentDistSq(c, a, b) <= rSq ||
    pointToSegmentDistSq(d, a, b) <= rSq
  );
}

/** Whether any point or segment of `line` comes within `radius` of any segment in `segments`. */
export function polylineNearSegments(line: Point2D[], segments: Segment[], radius: number): boolean {
  if (line.length === 0 || segments.length === 0) return false;
  const r = Math.max(0, radius);
  const rSq = r * r;
  if (line.length === 1) {
    const p = line[0];
    for (const [c, d] of segments) {
      if (p.x + r < Math.min(c.x, d.x) || p.x - r > Math.max(c.x, d.x)) continue;
      if (p.y + r < Math.min(c.y, d.y) || p.y - r > Math.max(c.y, d.y)) continue;
      if (pointToSegmentDistSq(p, c, d) <= rSq) return true;
    }
    return false;
  }
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const minX = Math.min(a.x, b.x) - r;
    const maxX = Math.max(a.x, b.x) + r;
    const minY = Math.min(a.y, b.y) - r;
    const maxY = Math.max(a.y, b.y) + r;
    for (const [c, d] of segments) {
      if (maxX < Math.min(c.x, d.x) || minX > Math.max(c.x, d.x)) continue;
      if (maxY < Math.min(c.y, d.y) || minY > Math.max(c.y, d.y)) continue;
      if (segmentsWithin(a, b, c, d, r)) return true;
    }
  }
  return false;
}

/** Whether the polyline crosses or touches any of `segments`. */
export function polylineCrossesSegments(line: Point2D[], segments: Segment[]): boolean {
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    for (const [c, d] of segments) {
      if (Math.max(a.x, b.x) < Math.min(c.x, d.x) || Math.min(a.x, b.x) > Math.max(c.x, d.x)) continue;
      if (Math.max(a.y, b.y) < Math.min(c.y, d.y) || Math.min(a.y, b.y) > Math.max(c.y, d.y)) continue;
      if (segmentsIntersect(a, b, c, d)) return true;
    }
  }
  return false;
}

/**
 * Whether the polyline crosses the edge of the closed `polygon` anywhere.
 * Segments outside the polygon's box are skipped, so a far-away stroke
 * costs one comparison per point.
 */
export function polylineCrossesPolygon(line: Point2D[], polygon: Point2D[]): boolean {
  if (line.length < 2 || polygon.length < 2) return false;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of polygon) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    if (Math.max(a.x, b.x) < minX || Math.min(a.x, b.x) > maxX || Math.max(a.y, b.y) < minY || Math.min(a.y, b.y) > maxY)
      continue;
    for (let k = 0, j = polygon.length - 1; k < polygon.length; j = k++)
      if (segmentsIntersect(a, b, polygon[j], polygon[k])) return true;
  }
  return false;
}
