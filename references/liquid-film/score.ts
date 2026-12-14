// Every moment of the film, in seconds of the song. Measured from the recording.
export const END = 19.6;
export const KICKS = [1.01, 1.89, 2.78, 3.68, 4.56, 5.89, 6.34, 8.11, 9.45, 9.9, 11.67, 13.0, 13.45, 15.21, 16.54, 17.0, 18.77];
export const SNARES = [5.47, 7.2, 8.97, 10.75, 12.53, 14.31, 16.08, 17.86];
/** Waves run on the steady pulse, from the moment the drums come in. */
export const PULSES = [4.56, 5.47, 6.34, 7.2, 8.11, 8.97, 9.9, 10.75, 11.67, 12.53, 13.45, 14.31, 15.21, 16.08, 17.0, 17.86, 18.77];

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t); };
export const outExpo = (t: number) => (t >= 1 ? 1 : 1 - 2 ** (-10 * clamp(t)));
export const ramp = (t: number, a: number, b: number) => clamp((t - a) / (b - a));

/** Smooth curve through points that never turns back (monotone cubic). */
export function curve(points: [number, number][]) {
  const n = points.length;
  const slope = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]));
  const m = points.map((_, i) => (i === 0 ? slope[0] : i === n - 1 ? slope[n - 2] : slope[i - 1] * slope[i] <= 0 ? 0 : (2 * slope[i - 1] * slope[i]) / (slope[i - 1] + slope[i])));
  return (x: number) => {
    if (x <= points[0][0]) return points[0][1];
    if (x >= points[n - 1][0]) return points[n - 1][1];
    let i = 0;
    while (x > points[i + 1][0]) i++;
    const h = points[i + 1][0] - points[i][0];
    const t = (x - points[i][0]) / h;
    const a = t * t * t, b = t * t;
    return (2 * a - 3 * b + 1) * points[i][1] + (a - 2 * b + t) * h * m[i] + (3 * b - 2 * a) * points[i + 1][1] + (a - b) * h * m[i + 1];
  };
}

/** Song time to fusion-timeline time. The speed ramps live here: steep is fast. */
export const fusionTime = curve([
  [0, 0], [0.55, 0.34], [0.9, 0.86], [1.01, 1.07], // spiral in, press on the first hit
  [1.45, 1.26], [1.76, 1.42], [1.89, 1.6], // pushed apart, slowly, then the slam
  [2.0, 1.92], [2.14, 2.12], [2.78, 2.36], // burst, then almost frozen
  [3.2, 2.62], [3.5, 2.98], [3.68, 3.36], // the band lets go: merge
  [4.1, 4.2], [4.4, 4.75], [4.56, 5.25], [4.95, 6.4], // into the mould with the drums
]);

/** Windows where the picture steps at a low frame rate before a hit. */
const STEPS: [number, number, number][] = [[1.5, 1.89, 12], [9.45, 9.9, 12], [13.0, 13.45, 12]];
export function stepped(t: number) {
  for (const [a, b, fps] of STEPS) if (t >= a && t < b) return { t: Math.max(a, b - Math.ceil((b - t) * fps - 1e-6) / fps), still: true };
  return { t, still: false };
}

/** Speed of the liquid's own small movements: slow motion between hits. */
const pace = (t: number) => (t < 1.89 ? 0.7 : t < 2.05 ? 1.6 : t < 3.1 ? 0.22 : t < 4.9 ? 1.5 : 0.75);
const table: number[] = [0];
for (let i = 1; i <= 2000; i++) table.push(table[i - 1] + pace(i / 100) / 100);
export const liquidTime = (t: number) => { const i = Math.floor(t * 100); return mix(table[i], table[i + 1], t * 100 - i); };

/** 1 on each hit, then falling. */
export const hit = (t: number, times: number[], fall: number) => times.reduce((sum, at) => (t >= at ? sum + Math.exp(-(t - at) * fall) : sum), 0);
