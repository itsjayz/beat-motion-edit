// Draws the film: motion blur, depth of field, bloom, colour. Rarely needs changes.
// What happens is in score.js (time), camera.js (shots) and scene.js (everything seen).
import {
  Color, CustomBlending, DoubleSide, FloatType, HalfFloatType, LinearFilter, LinearSRGBColorSpace, Matrix4, Mesh, MeshBasicMaterial, NoToneMapping, OneFactor,
  OrthographicCamera, PMREMGenerator, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, Vector3, WebGLRenderTarget, WebGLRenderer,
} from 'three';
import { cameraAt } from './camera.js';
import { build } from './scene.js';
import { END, FAST, FPS, HITS, SIZE, SOFT, STEPS, hit, ramp, smooth, stepped } from './score.js';
import { Words } from './words.js';

const scale = Number(new URLSearchParams(location.search).get('scale') ?? 0.5);
const w = Math.round((SIZE[0] * scale) / 2) * 2, h = Math.round((SIZE[1] * scale) / 2) * 2;
const renderer = new WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.setSize(w, h, false);
renderer.autoClear = false;
renderer.toneMapping = NoToneMapping;
renderer.outputColorSpace = LinearSRGBColorSpace; // the last pass does its own gamma
document.body.append(renderer.domElement);

/** Softboxes around the set. They draw the highlights that make glass and gloss real. */
function studio() {
  const set = new Scene();
  const light = (power, colour, at, size) => {
    const m = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ color: new Color(colour).multiplyScalar(power), side: DoubleSide }));
    m.position.set(...at);
    m.scale.set(size[0], size[1], 1);
    m.lookAt(0, 0, 0);
    set.add(m);
  };
  for (const x of [-1.8, -0.6, 0.6, 1.8]) light(22, '#f4f7ff', [-3.2 + x, 4.2, 3.6], [0.85, 3.2]);
  light(5, '#e6ecff', [1, 6, -1], [7, 3]);
  light(16, '#ffffff', [6, 0.8, -0.6], [0.5, 6]);
  light(10, '#dbe4ff', [-6, -0.5, -1.4], [0.35, 5]);
  light(3, '#cfd8f5', [0.6, -5, -1.5], [6, 1.4]);
  renderer.autoClear = true;
  const map = new PMREMGenerator(renderer).fromScene(set, 0, 0.1, 100).texture;
  renderer.autoClear = false;
  return map;
}

const target = (x, y, type = HalfFloatType, depthBuffer = false) => new WebGLRenderTarget(x, y, { type, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer });
const full = target(w, h, HalfFloatType, true);
const sum = target(w, h, FloatType);
const small = [0, 1].map(() => target(w >> 2, h >> 2));
const tiny = [0, 1].map(() => target(w >> 4, h >> 4));
const flat = new OrthographicCamera(), quad = new PlaneGeometry(2, 2);
function pass(fragmentShader, u, extra = {}) {
  const s = new Scene();
  const m = new Mesh(quad, new ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader, uniforms: u, depthTest: false, depthWrite: false, ...extra }));
  m.frustumCulled = false;
  s.add(m);
  return { u, draw(to) { renderer.setRenderTarget(to); renderer.render(s, flat); } };
}
const copy = pass('uniform sampler2D a; varying vec2 vUv; void main() { gl_FragColor = texture2D(a, vUv); }', { a: { value: null } });
// The moments of one frame are added as light, so moving highlights leave bright streaks.
const add = pass('uniform sampler2D a; uniform float k; varying vec2 vUv; void main() { gl_FragColor = vec4(min(max(texture2D(a, vUv).rgb, 0.0), 6.0) * k, 1.0); }',
  { a: { value: full.texture }, k: { value: 1 } }, { blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, transparent: true });
const bright = pass('uniform sampler2D a; varying vec2 vUv; void main() { vec3 c = texture2D(a, vUv).rgb; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(min(c, 3.0) * smoothstep(0.75, 1.3, l), 1.0); }', { a: { value: sum.texture } });
const blur = pass('uniform sampler2D a; uniform vec2 d; varying vec2 vUv; void main() { vec3 c = vec3(0.0); float n = 0.0; for (int i = -8; i <= 8; i++) { float g = exp(-float(i * i) / 22.0); c += texture2D(a, vUv + d * float(i)).rgb * g; n += g; } gl_FragColor = vec4(c / n, 1.0); }',
  { a: { value: null }, d: { value: new Vector2() } });
const grade = pass(`uniform sampler2D a, b1, b2; uniform float split, fade, seed; varying vec2 vUv;
void main() {
  vec2 c = vUv - 0.5, o = c * split;
  vec3 col = vec3(texture2D(a, vUv + o).r, texture2D(a, vUv).g, texture2D(a, vUv - o).b);
  col += texture2D(b1, vUv).rgb * 0.2 + texture2D(b2, vUv).rgb * 0.25;
  col *= 1.0 - 0.5 * smoothstep(0.35, 0.85, length(c * vec2(0.85, 1.0)));
  col *= fade;
  col = mix(col, 0.8 + 0.2 * (1.0 - exp(-(col - 0.8) / 0.2)), step(0.8, col));
  col = pow(max(col, 0.0), vec3(1.0 / 2.2));
  float g = fract(sin(dot(gl_FragCoord.xy + seed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  gl_FragColor = vec4(col + g * 0.022, 1.0);
}`, { a: { value: sum.texture }, b1: { value: small[0].texture }, b2: { value: tiny[0].texture }, split: { value: 0 }, fade: { value: 1 }, seed: { value: 0 } });
const soften = (a, b) => {
  for (const [from, to, x, y] of [[a, b, 1 / a.width, 0], [b, a, 0, 1 / a.height]]) { blur.u.a.value = from.texture; blur.u.d.value.set(x, y); blur.draw(to); }
};

const scene = new Scene();
const camera = new PerspectiveCamera();
camera.matrixWorldAutoUpdate = false;
const matrix = new Matrix4(), v = new Vector3();
const cam = {
  camera, tan: 1, distance: 1, s: 1, point: 0.001,
  /** How far a place is, and how far out of focus, in world units at that depth. */
  focus(x, y, z) {
    const far = -v.set(x, y, z).applyMatrix4(camera.matrixWorldInverse).z;
    return { far, soft: far > 0.03 ? Math.min(0.06, 0.02 * Math.abs(1 - cam.distance / far)) * 2 * cam.tan * far : 0 };
  },
};
let words, update;

function moment(t, jx, jy) {
  const { tan, distance, s } = cameraAt(t, matrix);
  Object.assign(cam, { tan, distance, s, point: (2 * tan) / h });
  camera.fov = (Math.atan(tan) * 360) / Math.PI;
  camera.aspect = w / h;
  camera.near = 0.02;
  camera.far = 60;
  camera.setViewOffset(w, h, jx, jy, w, h);
  camera.updateProjectionMatrix();
  camera.matrixWorld.copy(matrix);
  camera.matrixWorldInverse.copy(matrix).invert();
  update(t, cam);
  words.update(t, cam);
  renderer.setRenderTarget(full);
  renderer.setClearColor(0, 1);
  renderer.clear();
  renderer.render(scene, camera);
}
/** Evenly spread numbers between 0 and 1. */
const spread = (i, b) => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / b)) r += (f /= b) * (i % b); return r; };

/** Draws the picture at time t from several moments while the shutter is open. */
function picture(t, samples) {
  const { t: now, still } = stepped(t);
  renderer.setRenderTarget(sum);
  renderer.setClearColor(0, 1);
  renderer.clear();
  add.u.k.value = 1 / samples;
  const open = (still ? 0.15 : 0.7) / FPS;
  for (let i = 0; i < samples; i++) {
    moment(now + (i / samples) * open, spread(i + 1, 2) - 0.5, spread(i + 1, 3) - 0.5);
    add.draw(sum);
  }
  bright.draw(small[0]);
  soften(small[0], small[1]);
  copy.u.a.value = small[0].texture;
  copy.draw(tiny[0]);
  soften(tiny[0], tiny[1]);
  grade.u.split.value = 0.0012 + 0.011 * hit(now, HITS, 13) + 0.005 * hit(now, SOFT, 14);
  grade.u.fade.value = smooth(ramp(t, 0, 0.35)) * (1 - smooth(ramp(t, END - 0.85, END - 0.04)));
  grade.u.seed.value = Math.round(t * FPS) % 97;
  grade.draw(null);
}

async function setup() {
  await document.fonts.load('800 100px Display');
  scene.environment = studio();
  words = new Words(scene);
  update = await build({ scene, words, renderer, cam });
}

const out = new Uint8Array(w * h * 4);
window.film = {
  ready: setup(), w, h, END, FPS, STEPS, FAST, HITS, SOFT, picture,
  pixels() {
    const gl = renderer.getContext();
    renderer.setRenderTarget(null);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return out;
  },
};
// Opened by hand, the page plays silently in a loop.
if (!navigator.webdriver) window.film.ready.then(() => { const t0 = performance.now(); (function play() { picture(((performance.now() - t0) / 1000) % END, 1); requestAnimationFrame(play); })(); });
