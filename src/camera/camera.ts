/** Director's camera: monotone cubic (C1, no overshoot) through authored keyframes. */
import type { V3 } from "../core/math";

export function curve(keys: number[][], t: number): number[] {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0].slice(1);
  if (t >= keys[n - 1][0]) return keys[n - 1].slice(1);
  let i = 0;
  while (t > keys[i + 1][0]) i++;
  const h = keys[i + 1][0] - keys[i][0], s = (t - keys[i][0]) / h;
  return keys[0].slice(1).map((_, c0) => {
    const c = c0 + 1;
    const slope = (k: number) => (keys[k + 1][c] - keys[k][c]) / (keys[k + 1][0] - keys[k][0]);
    const tan = (k: number) => {
      if (k === 0 || k === n - 1) return 0;
      const a = slope(k - 1), b = slope(k);
      return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
    };
    const s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * keys[i][c] + (s3 - 2 * s2 + s) * h * tan(i) + (-2 * s3 + 3 * s2) * keys[i + 1][c] + (s3 - s2) * h * tan(i + 1);
  });
}
// t, position xyz, target xyz, vertical fov, aperture
const KEYS = [
  [0.0, -3.2, 8.05, 5.6, -3.3, 7.95, 0, 38, 0.5],
  [1.2, -2.7, 8.3, 8.0, -2.7, 8.1, 0, 38, 0.45],
  [3.7, 0.6, 10.9, 28, 0, 10.4, 0, 38, 0.15],
  [5.0, -1.3, 8.4, 16.5, -0.8, 7.2, 0, 38, 0.25],
  [6.2, -0.9, 6.6, 21.0, 0.0, 5.4, 0, 38, 0.2],
  [8.95, 0.9, 6.3, 20.6, 0.0, 5.3, 0, 38, 0.2],
  [10.15, -2.4, 2.9, 11.0, -0.8, 1.5, 0.3, 38, 0.7],
  [11.25, -1.0, 6.2, 20.6, 0.0, 5.3, 0, 38, 0.2],
  [13.0, 0.8, 6.4, 20.8, 0.0, 5.4, 0, 38, 0.2],
  [14.7, 0.3, 6.2, 20.4, 0.0, 5.3, 0, 38, 0.2],
  [15.6, 1.8, 3.9, 14.6, 0.35, 3.0, 0.2, 38, 0.55],
  [16.5, -0.3, 7.0, 20.8, 0.0, 6.2, 0, 38, 0.2],
  [17.9, 0.8, 7.3, 20.2, 0.12, 6.6, 0, 38, 0.4],
  [18.3, 0.8, 7.3, 20.5, 0.12, 6.7, 0, 38, 0.35],
  [19.7, 0.0, 9.2, 31, 0, 9.4, 0, 40, 0.1],
  [21.4, -7.8, 10.6, 27.5, 0, 9.6, 0, 40, 0.2],
  [22.8, 3.6, 11.0, 27, 0, 9.8, 0, 39, 0.2],
  [24.35, -0.9, 6.9, 11.4, -1.5, 5.85, 1.1, 38, 0.5],
  [24.85, -1.4, 6.8, 11.0, -1.6, 5.75, 1.2, 38, 0.5],
  [26.4, 0, 9.35, 29.2, 0, 8.95, 0, 38, 0.06],
  [30.0, 0, 9.3, 28.4, 0, 8.9, 0, 38, 0.06],
];
export function cameraAt(t: number) {
  const v = curve(KEYS, t);
  const pos: V3 = [v[0], v[1], v[2]], target: V3 = [v[3], v[4], v[5]];
  return { pos, target, fov: v[6], aperture: v[7], focus: Math.hypot(pos[0] - target[0], pos[1] - target[1], pos[2] - target[2]) };
}
