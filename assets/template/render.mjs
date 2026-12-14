// node render.mjs stills 0.5 1.9 4.6 ...   a labelled sheet of single moments
// node render.mjs draft                    half size, quick, with the song
// node render.mjs final                    full size: final.mp4 and final-silent.mp4
// node render.mjs patch 3.2 3.7            draws only these seconds again and puts them in the final
// Options: --scale 0.5  --samples 4  --url http://localhost:5173/film/index.html
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { END, FPS, SONG, SONG_START } from './score.js';
import { ffmpeg, here, run } from './tools.mjs';

const args = process.argv.slice(2);
const option = (name, usual) => { const i = args.indexOf(`--${name}`); return i < 0 ? usual : args.splice(i, 2)[1]; };
const [scaleGiven, samplesGiven, url] = [option('scale'), option('samples'), option('url')];
const [mode, ...rest] = args;
const presets = { stills: [0.4, 6], draft: [0.5, 3], final: [1, 6], patch: [1, 6] };
if (!presets[mode]) { console.log('Use: stills, draft, final or patch'); process.exit(1); }
const scale = Number(scaleGiven ?? presets[mode][0]), base = Number(samplesGiven ?? presets[mode][1]);
fs.mkdirSync(here('./out'), { recursive: true });
const out = (name) => here(`./out/${name}`);

// Its own server, deaf to changes: saving a file must not reload the film mid-render.
const server = url ? null : await createServer({ root: here('.'), configFile: false, logLevel: 'error', server: { port: 0, hmr: false, watch: null, fs: { strict: false } } });
await server?.listen();
const page = url ?? `http://localhost:${server.httpServer.address().port}/index.html`;

const flags = ['--ignore-gpu-blocklist', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])];
let browser;
for (const channel of ['chrome', 'msedge', 'chromium']) { try { browser = await chromium.launch({ channel, headless: true, args: flags }); break; } catch { /* try the next one */ } }
if (!browser) throw new Error('Needs Chrome or Edge, or: npx playwright-core install chromium');
const tab = await browser.newPage();
const broken = [];
tab.on('pageerror', (e) => broken.push(e.message));
tab.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('favicon') && !m.text().includes('404')) console.log('page:', m.text().slice(0, 1500)); });
await tab.goto(`${page}?scale=${scale}`);
await tab.waitForFunction(() => window.film, null, { timeout: 30000 }).catch(() => { throw new Error(`The film did not start. ${broken.join('\n')}`); });
await tab.evaluate(() => film.ready);
const film = await tab.evaluate(() => ({ w: film.w, h: film.h, steps: film.STEPS, fast: film.FAST, hits: [...film.HITS, ...film.SOFT] }));

if (mode === 'stills') await stills(rest.map(Number));
else if (mode === 'draft') { await frames(0, Math.round(END * FPS), out('draft-silent.mp4'), 17); addSong(out('draft-silent.mp4'), out('draft.mp4')); }
else if (mode === 'final') { await frames(0, Math.round(END * FPS), out('master.mp4'), 10); finish(); }
else await patch(...rest.map(Number));
await browser.close();
await server?.close();
process.exit(0);

async function stills(times) {
  if (!times.length) for (let t = 0.25; t < END; t += END / 40) times.push(t);
  const jpeg = await tab.evaluate(async ([times, n]) => {
    const cols = Math.min(times.length, film.w > film.h ? 5 : 10), k = Math.min(1, 2000 / cols / film.w);
    const cw = Math.round(film.w * k), ch = Math.round(film.h * k);
    const sheet = Object.assign(document.createElement('canvas'), { width: cols * cw, height: Math.ceil(times.length / cols) * ch });
    const c = sheet.getContext('2d');
    c.font = '600 14px sans-serif';
    for (const [i, t] of times.entries()) {
      film.picture(t, film.FAST.some(([a, b]) => t > a && t < b) ? n * 3 : n);
      const x = (i % cols) * cw, y = Math.floor(i / cols) * ch;
      c.drawImage(document.querySelector('canvas'), x, y, cw, ch);
      c.fillStyle = '#000'; c.fillRect(x, y, 42, 18);
      c.fillStyle = '#ff0'; c.fillText(t.toFixed(2), x + 4, y + 14);
    }
    return sheet.toDataURL('image/jpeg', 0.92);
  }, [times, base]);
  fs.writeFileSync(out('stills.jpg'), Buffer.from(jpeg.split(',')[1], 'base64'));
  console.log(out('stills.jpg'));
}

/** Draws frames first to last (not included) and encodes them as they come. */
async function frames(first, last, file, crf) {
  const ff = spawn(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${film.w}x${film.h}`, '-r', String(FPS), '-i', '-', '-vf', 'vflip,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf), '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', file], { stdio: ['pipe', 'inherit', 'inherit'] });
  let held;
  const put = (data) => new Promise((done) => (ff.stdin.write(data) ? done() : ff.stdin.once('drain', done)));
  const inbox = http.createServer((q, s) => {
    const parts = [];
    q.on('data', (d) => parts.push(d));
    q.on('end', async () => { held = Buffer.concat(parts); await put(held); s.writeHead(200, { 'Access-Control-Allow-Origin': '*' }); s.end(); });
  });
  await new Promise((done) => inbox.listen(0, '127.0.0.1', done));
  const to = `http://127.0.0.1:${inbox.address().port}/`;
  const stepOf = (t) => { for (const [a, b, fps] of film.steps) if (t >= a && t < b) return Math.max(a, b - Math.ceil((b - t) * fps - 1e-6) / fps); return null; };
  const began = Date.now();
  let before = null, told = began;
  for (let i = first; i < last; i++) {
    const t = i / FPS + 0.0005, step = stepOf(t);
    if (step !== null && step === before) { await put(held); continue; } // a held frame is the same picture
    before = step;
    const n = film.fast.some(([a, b]) => t > a && t < b) ? base * 3 : film.hits.some((k) => t > k - 0.04 && t < k + 0.16) ? base * 2 : base;
    await tab.evaluate(async ([t, n, to]) => { film.picture(t, n); await fetch(to, { method: 'POST', body: film.pixels() }); }, [t, n, to]);
    if (Date.now() - told > 30000) {
      told = Date.now();
      const share = (i + 1 - first) / (last - first);
      console.log(`${i + 1 - first} of ${last - first} frames, about ${Math.ceil(((told - began) / 60000) * (1 / share - 1))} min left`);
    }
  }
  ff.stdin.end();
  await new Promise((done) => ff.on('close', done));
  inbox.close();
  console.log(`${file} (${Math.round((Date.now() - began) / 1000)} s)`);
}

/** The song fades out together with the picture. */
function addSong(video, file) {
  if (!fs.existsSync(here(SONG))) { console.log('No song file; the video stays silent'); fs.copyFileSync(video, file); return; }
  run('-y', '-i', video, '-ss', String(SONG_START), '-i', here(SONG), '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-af', `atrim=0:${END},afade=t=out:st=${END - 0.85}:d=0.81`, '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', '-t', String(END), file);
  console.log(file);
}
function finish() {
  run('-y', '-i', out('master.mp4'), '-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', out('final-silent.mp4'));
  console.log(out('final-silent.mp4'));
  addSong(out('final-silent.mp4'), out('final.mp4'));
}
async function patch(from, to) {
  if (!fs.existsSync(out('master.mp4'))) throw new Error('Render the final first');
  const a = Math.floor(from * FPS), b = Math.min(Math.round(END * FPS), Math.ceil(to * FPS));
  await frames(a, b, out('patch.mp4'), 4);
  const parts = [['0:v', `trim=end_frame=${a}`, a > 0], ['1:v', 'null', true], ['0:v', `trim=start_frame=${b}`, b < Math.round(END * FPS)]].filter(([, , wanted]) => wanted);
  const graph = `${parts.map(([from, cut], i) => `[${from}]${cut},setpts=PTS-STARTPTS[p${i}]`).join(';')};${parts.map((_, i) => `[p${i}]`).join('')}concat=n=${parts.length}:v=1,fps=${FPS}[v]`;
  run('-y', '-i', out('master.mp4'), '-i', out('patch.mp4'), '-filter_complex', graph, '-map', '[v]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '10', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', out('master-new.mp4'));
  fs.renameSync(out('master-new.mp4'), out('master.mp4'));
  finish();
}
