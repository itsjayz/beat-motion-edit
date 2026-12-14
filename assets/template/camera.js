import { Matrix4, Vector3 } from 'three';
import { HITS, SOFT, clamp, hit, mix, outExpo, smooth } from './score.js';

// s: half the visible height at the target, so lower is closer. Angles in degrees.
const BASE = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, s: 1, fov: 34 };

/**
 * One entry for each shot, starting on a beat. With `from` it is a hard cut; without,
 * the camera travels there from where it is.
 *   snap  (usual) most of the way at once, then a slow drift: a whip that brakes
 *   glide one even move, for slow motion and close-ups
 *   whip  turns faster and faster until the next shot; end it side-on (yaw 90 or 270)
 *         and swap the subject there, then start the next shot from yaw -90
 */
export const SHOTS = [
  { at: 0, from: { y: 0.4, s: 0.4, roll: -12, yaw: -20, fov: 26 }, to: { y: 0, s: 0.9, roll: -3, yaw: 6, pitch: 6, fov: 30 }, ease: 'glide' },
  { at: 1.01, to: { s: 0.62, roll: 5, yaw: 16, pitch: 10 } },
  { at: 1.89, from: { s: 0.7, pitch: 20, yaw: 10 }, to: { s: 1.0, pitch: 40, yaw: 60, roll: -8, fov: 44 }, rush: 0.3 },
  { at: 2.78, from: { s: 0.45, pitch: 8, yaw: -36, roll: 10, fov: 46 }, to: { s: 0.9, pitch: 3, yaw: 0, roll: 0, fov: 34 }, ease: 'glide' },
  { at: 4.56, from: { s: 0.6, yaw: -34, pitch: 12, roll: -4, fov: 40 }, to: { s: 1.06, yaw: -24, pitch: 10, roll: -3, fov: 40 } },
  { at: 5.47, to: { s: 1.04, yaw: 24, pitch: 7, roll: 3 } },
  { at: 6.34, to: { s: 1.04, yaw: -9, pitch: -7, roll: -1, fov: 44 } },
  { at: 7.6, to: { s: 1.0, yaw: 270, pitch: 5, roll: 0, fov: 42 }, ease: 'whip' },
  { at: 8.11, from: { s: 1.0, yaw: -90, pitch: 5, roll: 0, fov: 42 }, to: { s: 1.2, yaw: 18, pitch: 6, roll: 2 }, rush: 0.92 },
  { at: 8.97, to: { s: 1.22, yaw: 0, pitch: 0, roll: 0, fov: 34 }, rush: 0.9 },
];

const keys = Object.keys(BASE);
function viewAt(t) {
  let view = { ...BASE };
  for (let i = 0; i < SHOTS.length; i++) {
    const shot = SHOTS[i];
    if (t < shot.at) break;
    const end = SHOTS[i + 1]?.at ?? shot.at + 4;
    const from = { ...view, ...shot.from };
    const to = { ...from, ...shot.to };
    const u = clamp((t - shot.at) / (end - shot.at));
    const rush = shot.rush ?? 0.8; // the share of the move that happens at once
    const p = shot.ease === 'glide' ? mix(u, smooth(u), 0.5) : rush * outExpo((t - shot.at) / 0.5) + (1 - rush) * u;
    view = { ...view };
    for (const k of keys) {
      const q = shot.ease !== 'whip' ? p : k === 'yaw' ? u ** 2.2 : smooth(u * 1.6);
      view[k] = from[k] + (to[k] - from[k]) * q;
    }
    if (u < 1) break;
  }
  return view;
}

const eye = new Vector3(), target = new Vector3(), up = new Vector3(0, 1, 0), turn = new Matrix4();
export function cameraAt(t, matrix) {
  const v = viewAt(t);
  // Every hit pushes in a little and shakes, then lets go.
  const punch = hit(t, HITS, 9) * 0.035 + hit(t, SOFT, 11) * 0.018;
  const shake = (hit(t, HITS, 10) * 0.9 + hit(t, SOFT, 12) * 0.5) * v.s;
  const rad = Math.PI / 180;
  const tan = Math.tan((v.fov * rad) / 2);
  const distance = (v.s * (1 - punch)) / tan;
  const yaw = v.yaw * rad, pitch = v.pitch * rad;
  target.set(v.x + shake * 0.011 * Math.sin(t * 71), v.y + shake * 0.014 * Math.sin(t * 83 + 1), v.z);
  eye.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(distance).add(target);
  turn.lookAt(eye, target, up);
  matrix.copy(turn).multiply(new Matrix4().makeRotationZ(v.roll * rad + shake * 0.006 * Math.sin(t * 59 + 2))).setPosition(eye);
  return { tan, distance, s: v.s };
}
