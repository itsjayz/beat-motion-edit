import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import ffmpeg from 'ffmpeg-static';

export const here = (path) => fileURLToPath(new URL(path, import.meta.url));
export { ffmpeg };
export function run(...args) {
  const r = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', ...args], { maxBuffer: 2 ** 31 - 1 });
  if (r.status !== 0) throw new Error(r.stderr.toString() || `ffmpeg stopped (${r.status})`);
  return r.stdout;
}
/** The song as one channel of samples. */
export function samples(song, start, length, rate = 44100) {
  const b = run('-ss', String(start), '-i', song, ...(length ? ['-t', String(length)] : []), '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-');
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3)));
}
