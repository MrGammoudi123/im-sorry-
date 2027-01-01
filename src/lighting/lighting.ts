/** Emotional exposure score. */
import { curve } from "../camera/camera";

// t, exposure, key, rim, flash, fog, shafts, scrim
const KEYS = [
  [0.0, 0.5, 0.25, 0.4, 0, 0.6, 0.15, 0],
  [1.2, 0.8, 0.4, 0.6, 0, 0.8, 0.35, 0],
  [3.6, 1.0, 1.0, 1.0, 0, 1.0, 1.0, 0],
  [15.5, 1.0, 1.0, 1.0, 0, 1.0, 0.9, 0],
  [17.85, 0.8, 0.7, 1.35, 0, 1.2, 0.5, 0],
  [18.0, 0.74, 0.65, 1.35, 0, 1.2, 0.4, 0],
  [18.35, 1.22, 1.2, 1.4, 1.0, 1.0, 1.0, 0],
  [20.2, 1.18, 1.15, 1.5, 0.75, 0.8, 1.0, 0],
  [24.0, 0.9, 1.08, 1.3, 0.08, 0.8, 0.9, 0],
  [25.9, 1.04, 1.1, 1.3, 0.08, 0.8, 0.9, 0.2],
  [27.0, 1.0, 1.0, 1.25, 0.1, 0.8, 0.75, 0.8],
  [30.0, 0.97, 0.95, 1.25, 0.1, 0.8, 0.7, 0.85],
];
export function lightAt(t: number) {
  const [exposure, key, rim, flash, fog, shafts, scrim] = curve(KEYS, t);
  return { exposure, key, rim, flash, fog, shafts, scrim };
}
