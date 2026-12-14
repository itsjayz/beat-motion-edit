import { Matrix4, Vector3 } from 'three';
import { KICKS, SNARES, clamp, hit, mix, outExpo, smooth } from './score';

/** s: half the visible height at the target. Lower is closer. Angles in degrees. */
type View = { x: number; y: number; z: number; yaw: number; pitch: number; roll: number; s: number; fov: number };
/** Each shot starts at `at`, snaps most of the way by itself, then keeps drifting to `to`. */
interface Shot { at: number; from?: Partial<View>; to: Partial<View>; rush?: number; ease?: 'snap' | 'glide' | 'whip' }

const BASE: View = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, s: 1, fov: 34 };
const SHOTS: Shot[] = [
  // Drops
  { at: 0, from: { y: 0.5, s: 0.3, roll: -14, yaw: -20, pitch: 8, fov: 26 }, to: { y: 0, s: 0.72, roll: -3, yaw: 6, pitch: 6, fov: 30 }, ease: 'glide' },
  { at: 1.01, to: { s: 0.5, roll: 5, yaw: 16, pitch: 12, fov: 30 } },
  { at: 1.89, from: { s: 0.62, pitch: 24, yaw: 10 }, to: { s: 1.02, pitch: 52, yaw: 64, roll: -8, fov: 44 }, rush: 0.3 },
  { at: 2.78, from: { s: 0.4, pitch: 9, yaw: -38, roll: 10, x: 0.08, y: 0.05, fov: 46 }, to: { s: 0.86, pitch: 3, yaw: 4, roll: 0, x: 0, y: 0, fov: 34 }, ease: 'glide' },
  { at: 3.68, to: { s: 0.66, pitch: 4, yaw: -10, roll: -2, fov: 34 } },
  // Card
  { at: 4.56, from: { s: 0.5, yaw: -34, pitch: 12, roll: -4, y: -0.02, fov: 40 }, to: { s: 1.06, yaw: -24, pitch: 10, roll: -3, fov: 40 } },
  { at: 5.47, to: { s: 1.04, yaw: 24, pitch: 7, roll: 3, fov: 40 } },
  { at: 6.34, to: { s: 1.04, yaw: -9, pitch: -7, roll: -1, fov: 44 } },
  { at: 7.2, from: { s: 0.2, yaw: 46, pitch: 20, roll: 9, x: -0.22, y: 0.06, z: 0.08, fov: 28 }, to: { s: 0.23, yaw: 30, pitch: 14, roll: 5, x: -0.06, y: 0.03, z: 0.08, fov: 28 }, ease: 'glide' },
  // iPod
  { at: 8.11, from: { s: 0.62, yaw: 48, pitch: 6, roll: 6, fov: 42 }, to: { s: 1.0, yaw: 27, pitch: 9, roll: 2, fov: 42 } },
  { at: 8.97, from: { s: 0.27, yaw: -44, pitch: -16, roll: -9, x: 0.04, y: -0.22, z: 0.06, fov: 30 }, to: { s: 0.3, yaw: -30, pitch: -12, roll: -6, x: -0.02, y: -0.2, z: 0.06, fov: 30 }, ease: 'glide' },
  { at: 9.45, to: { x: 0, y: 0, z: 0, s: 0.8, yaw: -14, pitch: 4, roll: -2, fov: 42 } },
  // Walkman
  { at: 9.9, to: { s: 1.0, yaw: -30, pitch: 15, roll: -3, fov: 42 } },
  { at: 10.75, from: { s: 0.24, yaw: 40, pitch: 22, roll: 8, x: -0.2, y: 0.06, z: 0.08, fov: 30 }, to: { s: 0.28, yaw: 26, pitch: 16, roll: 5, x: 0.06, y: 0.05, z: 0.08, fov: 30 }, ease: 'glide' },
  // Whipped round: seen from the side on the beat, where one player becomes the other.
  { at: 11.18, to: { x: 0, y: 0, z: 0, s: 0.98, yaw: 270, pitch: 5, roll: 0, fov: 42 }, ease: 'whip' },
  // Phone
  { at: 11.67, from: { s: 0.98, yaw: -90, pitch: 5, roll: 0, x: 0, y: 0, z: 0, fov: 42 }, to: { s: 1.27, y: 0.05, yaw: 20, pitch: 6, roll: 2, fov: 42 }, rush: 0.92 },
  { at: 12.53, to: { s: 1.22, yaw: -28, pitch: 8, roll: -3, fov: 46 } },
  // The line
  { at: 13.45, to: { y: 0, s: 1.3, yaw: 13, pitch: 5, roll: 1.5, fov: 46 } },
  { at: 14.31, to: { s: 1.26, yaw: -12, pitch: -4, roll: -1.5, fov: 46 } },
  { at: 15.21, to: { s: 1.2, yaw: 8, pitch: 4, roll: 0, fov: 38 } },
  // Square on, so the grid reads as a drawing.
  { at: 16.08, to: { s: 1.2, yaw: 0, pitch: 0, roll: 0, fov: 34 }, rush: 0.9 },
  { at: 17.86, to: { s: 1.14, yaw: -3, pitch: 1, roll: 0, fov: 34 }, rush: 0.2 },
];

const keys = Object.keys(BASE) as (keyof View)[];
function viewAt(t: number): View {
  let view = { ...BASE };
  for (let i = 0; i < SHOTS.length; i++) {
    const shot = SHOTS[i];
    if (t < shot.at) break;
    const end = SHOTS[i + 1]?.at ?? 20;
    const from = { ...view, ...shot.from };
    const to = { ...from, ...shot.to };
    const u = clamp((t - shot.at) / (end - shot.at));
    // Mostly there at once, and never quite still.
    const rush = shot.rush ?? 0.8;
    const p = shot.ease === 'glide' ? mix(u, smooth(u), 0.5) : rush * outExpo((t - shot.at) / 0.5) + (1 - rush) * u;
    view = { ...view };
    for (const k of keys) {
      // A whip turns faster and faster, but steps back straight away.
      const q = shot.ease !== 'whip' ? p : k === 'yaw' ? u ** 2.2 : smooth(u * 1.6);
      view[k] = from[k] + (to[k] - from[k]) * q;
    }
    if (u < 1) break;
  }
  return view;
}

const eye = new Vector3(), target = new Vector3(), up = new Vector3(), turn = new Matrix4();
export function cameraAt(t: number, matrix: Matrix4) {
  const v = viewAt(t);
  const punch = hit(t, KICKS, 9) * 0.035 + hit(t, SNARES, 11) * 0.018;
  const shake = (hit(t, KICKS, 10) * 0.9 + hit(t, SNARES, 12) * 0.5) * v.s;
  const rad = Math.PI / 180;
  const fov = v.fov * rad;
  const tan = Math.tan(fov / 2);
  const distance = (v.s * (1 - punch)) / tan;
  const yaw = v.yaw * rad, pitch = v.pitch * rad;
  target.set(v.x + shake * 0.011 * Math.sin(t * 71), v.y + shake * 0.014 * Math.sin(t * 83 + 1), v.z);
  eye.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(distance).add(target);
  const roll = v.roll * rad + shake * 0.006 * Math.sin(t * 59 + 2);
  up.set(0, 1, 0);
  turn.lookAt(eye, target, up);
  matrix.copy(turn).multiply(new Matrix4().makeRotationZ(roll)).setPosition(eye);
  return { tan, distance, s: v.s };
}
