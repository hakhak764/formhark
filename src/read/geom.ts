export type Mat = [number, number, number, number, number, number];
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export const I: Mat = [1, 0, 0, 1, 0, 0];
/** a applied first, then b */
export const mul = (a: Mat, b: Mat): Mat => [
  a[0] * b[0] + a[1] * b[2],
  a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2],
  a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4],
  a[4] * b[1] + a[5] * b[3] + b[5],
];
export const pt = (m: Mat, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
export function inv(m: Mat): Mat {
  const d = m[0] * m[3] - m[1] * m[2] || 1e-12;
  return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d];
}
export function boxOf(ps: [number, number][]): Box {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const [x, y] of ps) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1 };
}
export const mapBox = (m: Mat, b: Box) => boxOf([pt(m, b.x0, b.y0), pt(m, b.x1, b.y0), pt(m, b.x0, b.y1), pt(m, b.x1, b.y1)]);
export const w = (b: Box) => b.x1 - b.x0;
export const h = (b: Box) => b.y1 - b.y0;
export const cx = (b: Box) => (b.x0 + b.x1) / 2;
export const cy = (b: Box) => (b.y0 + b.y1) / 2;
export const area = (b: Box) => Math.max(0, w(b)) * Math.max(0, h(b));
export const union = (a: Box, b: Box): Box => ({
  x0: Math.min(a.x0, b.x0),
  y0: Math.min(a.y0, b.y0),
  x1: Math.max(a.x1, b.x1),
  y1: Math.max(a.y1, b.y1),
});
export const inter = (a: Box, b: Box): Box => ({
  x0: Math.max(a.x0, b.x0),
  y0: Math.max(a.y0, b.y0),
  x1: Math.min(a.x1, b.x1),
  y1: Math.min(a.y1, b.y1),
});
export const overlapX = (a: Box, b: Box) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
export const overlapY = (a: Box, b: Box) => Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
export const contains = (o: Box, i: Box, tol = 1) => i.x0 >= o.x0 - tol && i.x1 <= o.x1 + tol && i.y0 >= o.y0 - tol && i.y1 <= o.y1 + tol;
export const centerIn = (o: Box, i: Box) => {
  const x = cx(i),
    y = cy(i);
  return x >= o.x0 && x <= o.x1 && y >= o.y0 && y <= o.y1;
};
export const pad = (b: Box, d: number): Box => ({ x0: b.x0 + d, y0: b.y0 + d, x1: b.x1 - d, y1: b.y1 - d });
