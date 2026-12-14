import {
  CanvasTexture, Color, CubeCamera, CustomBlending, DataTexture, DoubleSide, FloatType, HalfFloatType, LinearFilter, LinearMipmapLinearFilter,
  Matrix4, Mesh, MeshBasicMaterial, OneFactor, OneMinusSrcAlphaFactor, OrthographicCamera, PerspectiveCamera, PlaneGeometry, RedFormat, Scene, ShaderMaterial,
  TextureLoader, Vector2, Vector3, WebGLCubeRenderTarget, WebGLRenderer, WebGLRenderTarget, type Texture,
} from 'three';
import { readPalette } from '../src/audio/coverPalette';
import { ASPECT, bodyAt, fragmentShader, uniforms, word } from './body';
import { cameraAt } from './camera';
import { GRID, drawGrid, grid } from './grid';
import { END, KICKS, SNARES, clamp, hit, liquidTime, mix, outExpo, ramp, smooth, stepped } from './score';

const quality = Number(new URLSearchParams(location.search).get('scale') ?? 1);
const w = Math.round(1080 * quality);
const h = Math.round(1920 * quality);
const WIDE = 1.5; // how much more the camera for things behind the body sees

const renderer = new WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.setSize(w, h, false);
renderer.autoClear = false;
document.body.append(renderer.domElement);
const screen = new OrthographicCamera();
const quad = new PlaneGeometry(2, 2);
const FULL = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const PLACED = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const target = (x: number, y: number, type: typeof HalfFloatType | typeof FloatType = HalfFloatType) =>
  new WebGLRenderTarget(x, y, { type, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });

// ---------------------------------------------------------------- studio lights
function studio() {
  const scene = new Scene();
  const light = (intensity: number, colour: string, at: [number, number, number], size: [number, number]) => {
    const m = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ color: new Color(colour).multiplyScalar(intensity), side: DoubleSide, toneMapped: false }));
    m.position.set(...at);
    m.scale.set(size[0], size[1], 1);
    m.lookAt(0, 0, 0);
    scene.add(m);
  };
  for (const x of [-1.8, -0.6, 0.6, 1.8]) light(22, '#f4f7ff', [-3.2 + x, 4.2, 3.6], [0.85, 3.2]);
  light(5, '#e6ecff', [1, 6, -1], [7, 3]);
  light(16, '#ffffff', [6, 0.8, -0.6], [0.5, 6]);
  light(10, '#dbe4ff', [-6, -0.5, -1.4], [0.35, 5]);
  light(3, '#cfd8f5', [0.6, -5, -1.5], [6, 1.4]);
  const cube = new WebGLCubeRenderTarget(512, { type: HalfFloatType });
  renderer.autoClear = true;
  new CubeCamera(0.1, 100, cube).update(renderer, scene);
  renderer.autoClear = false;
  return cube.texture;
}

// ------------------------------------------------------------------------ words
const EM = 320;
function lettering(text: string, pad = 0.12) {
  const canvas = document.createElement('canvas');
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  const set = () => {
    c.font = `800 ${EM}px Display`;
    (c as unknown as { letterSpacing: string }).letterSpacing = `${-0.045 * EM}px`;
  };
  set();
  const m = c.measureText(text);
  const left = m.actualBoundingBoxLeft;
  const width = left + m.actualBoundingBoxRight;
  const up = m.actualBoundingBoxAscent;
  const down = m.actualBoundingBoxDescent;
  canvas.width = Math.ceil(width + 2 * pad * EM);
  canvas.height = Math.ceil(up + down + 2 * pad * EM);
  set();
  c.fillStyle = '#fff';
  c.fillText(text, left + pad * EM, up + pad * EM);
  // Sizes in em. `base` is the height of the baseline above the middle of the picture.
  return { canvas, c, width: width / EM, w: canvas.width / EM, h: canvas.height / EM, base: (canvas.height / 2 - up - pad * EM) / EM, up: up / EM, down: down / EM };
}

const INK = `uniform sampler2D map; uniform float opacity; uniform vec2 soft; uniform vec3 ink; varying vec2 vUv;
void main() {
  float a = 0.0;
  if (soft.x < 0.0008) a = texture2D(map, vUv).a;
  else {
    for (int i = 0; i < 40; i++) {
      float g = float(i) * 2.39996;
      vec2 at = vUv + soft * sqrt((float(i) + 0.5) / 40.0) * vec2(cos(g), sin(g));
      vec2 ok = step(vec2(0.0), at) * step(at, vec2(1.0));
      a += textureLod(map, at, clamp(log2(soft.x * 260.0), 0.0, 5.0)).a * ok.x * ok.y / 40.0;
    }
  }
  a *= opacity;
  gl_FragColor = vec4(ink * a, a);
}`;
const inked = { transparent: true, depthTest: false, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, side: DoubleSide } as const;

interface Pose { x: number; y: number; z: number; ry?: number; rz?: number; em: number; a: number; ink?: number; rest?: number }
type Art = ReturnType<typeof lettering>;
const words: { pose: (t: number) => Pose | null; mesh: Mesh<PlaneGeometry, ShaderMaterial>; art: Art }[] = [];
const scene = new Scene();
function addWord(text: string, pose: (t: number) => Pose | null) {
  // Room around the letters for their blur.
  const art = lettering(text, 0.5);
  const map = new CanvasTexture(art.canvas);
  map.anisotropy = 16;
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  const material = new ShaderMaterial({
    ...inked, vertexShader: PLACED, fragmentShader: INK,
    uniforms: { map: { value: map }, opacity: { value: 1 }, soft: { value: new Vector2() }, ink: { value: new Vector3(0.9, 0.91, 0.95) } },
  });
  const mesh = new Mesh(new PlaneGeometry(art.w, art.h), material);
  scene.add(mesh);
  words.push({ pose, mesh, art });
}

/** Shoots in from right in front of the lens on the beat, rests in depth, and leaves past the lens. */
const fly = (beat: number, out: number, rest: Omit<Pose, 'a'>, start: Partial<Pose> = {}) => (t: number): Pose | null => {
  const at = beat - 0.07; // under way before the beat, so the landing is what falls on it
  if (t < at - 0.02 || t > out + 0.3) return null;
  const p = outExpo((t - at) / 0.42);
  const q = ramp(t, out - 0.12, out + 0.2) ** 2.4;
  const from = { x: rest.x * 0.3, y: rest.y * 0.6, z: 2.5, ry: 0.5, rz: -0.2, ...start };
  return {
    x: mix(from.x, rest.x, p) * (1 + q * 1.2),
    y: mix(from.y, rest.y, p) * (1 + q * 1.2),
    z: mix(from.z, rest.z, p) + Math.min(t - at, 1.8) * 0.03 + q * (2.9 - rest.z),
    ry: mix(from.ry, rest.ry ?? 0, p),
    rz: mix(from.rz, rest.rz ?? 0, p),
    em: rest.em,
    ink: rest.ink,
    rest: p * (1 - q),
    a: ramp(t, at - 0.02, at + 0.05) * (1 - ramp(q, 0.75, 1)),
  };
};

// ------------------------------------------------------------------------ beads
const BEAD = `uniform sampler2D seen; uniform float front; uniform float soft; uniform vec2 size; uniform float opacity; varying vec2 vUv;
void main() {
  vec2 p = (vUv * 2.0 - 1.0) * (1.0 + soft);
  float d = length(p);
  float a = 1.0 - smoothstep(1.0 - soft * 0.9 - 0.05, 1.0 + soft * 0.9, d);
  if (a < 0.003) discard;
  float z = sqrt(max(0.0, 1.0 - min(d, 1.0) * min(d, 1.0)));
  vec3 n = normalize(vec3(p, z + 0.001));
  float rim = pow(1.0 - z, 2.4);
  float glint = smoothstep(0.93 - soft * 0.4, 1.0, dot(n, normalize(vec3(-0.5, 0.62, 0.62))));
  float low = smoothstep(0.55, 1.0, dot(n, normalize(vec3(0.45, -0.75, 0.3))));
  vec3 col = vec3(0.55, 0.62, 0.8) * rim * 0.5 + vec3(1.0) * glint * 1.3 + vec3(0.5, 0.56, 0.7) * low * 0.35;
  float cover = clamp(rim * 0.6 + glint + low * 0.3, 0.0, 1.0);
  if (front > 0.5) {
    // A bead is a tiny lens: the scene stands upside down in it.
    col += texture2D(seen, gl_FragCoord.xy / size - p * 0.11).rgb * (0.95 - 0.5 * rim);
    cover = 1.0;
  }
  a *= opacity;
  gl_FragColor = vec4(col * a, a * cover);
}`;
let seed = 4711;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const beads = Array.from({ length: 34 }, (_, i) => {
  const material = new ShaderMaterial({
    ...inked, vertexShader: PLACED, fragmentShader: BEAD,
    uniforms: { seen: { value: null as Texture | null }, front: { value: 0 }, soft: { value: 0 }, size: { value: new Vector2(w, h) }, opacity: { value: 1 } },
  });
  const mesh = new Mesh(new PlaneGeometry(2, 2), material);
  scene.add(mesh);
  const angle = random() * Math.PI * 2;
  return {
    mesh,
    r: 0.007 + 0.024 * random() ** 2.2,
    x: Math.cos(angle) * (0.5 + 0.55 * random()),
    y: Math.sin(angle) * (0.55 + 0.7 * random()),
    z: i % 3 === 0 ? 0.5 + 1.5 * random() : -1.6 + 2 * random(),
    phase: random() * 9,
  };
});

// ------------------------------------------------------------------- the player
const faces: Mesh<PlaneGeometry, MeshBasicMaterial>[] = [];
let keys: Mesh<PlaneGeometry, MeshBasicMaterial>;

// ---------------------------------------------------------------------- passes
const behind = target(Math.round(w * 1.35), Math.round(h * 1.35));
const plain = target(w, h);
const full = target(w, h);
const sum = target(w, h, FloatType);
const small = [0, 1].map(() => target(w >> 2, h >> 2));
const tiny = [0, 1].map(() => target(w >> 4, h >> 4));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function pass(fragment: string, u: Record<string, { value: any }>, extra = {}) {
  const s = new Scene();
  const m = new Mesh(quad, new ShaderMaterial({ vertexShader: FULL, fragmentShader: fragment, uniforms: u, depthTest: false, depthWrite: false, ...extra }));
  m.frustumCulled = false;
  s.add(m);
  return {
    u,
    draw(to: WebGLRenderTarget | null) {
      renderer.setRenderTarget(to);
      renderer.render(s, screen);
    },
  };
}
const liquid = pass(fragmentShader, uniforms);
const copy = pass('uniform sampler2D a; varying vec2 vUv; void main() { gl_FragColor = texture2D(a, vUv); }', { a: { value: plain.texture } });
// Light adds up linearly, so moving highlights leave bright streaks, as on film.
const add = pass(
  'uniform sampler2D a; uniform float k; varying vec2 vUv; void main() { gl_FragColor = vec4(pow(max(texture2D(a, vUv).rgb, 0.0), vec3(2.2)) * k, 1.0); }',
  { a: { value: full.texture }, k: { value: 1 } },
  { blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, transparent: true },
);
const bright = pass(
  'uniform sampler2D a; varying vec2 vUv; void main() { vec3 c = texture2D(a, vUv).rgb; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(0.75, 1.3, l), 1.0); }',
  { a: { value: sum.texture } },
);
const blur = pass(
  'uniform sampler2D a; uniform vec2 d; varying vec2 vUv; void main() { vec3 c = vec3(0.0); float n = 0.0; for (int i = -8; i <= 8; i++) { float g = exp(-float(i * i) / 22.0); c += texture2D(a, vUv + d * float(i)).rgb * g; n += g; } gl_FragColor = vec4(c / n, 1.0); }',
  { a: { value: null }, d: { value: new Vector2() } },
);
const grade = pass(
  `uniform sampler2D a, b1, b2; uniform float split, fade, seed; varying vec2 vUv;
void main() {
  vec2 c = vUv - 0.5;
  vec2 o = c * split;
  vec3 col = vec3(texture2D(a, vUv + o).r, texture2D(a, vUv).g, texture2D(a, vUv - o).b);
  col += texture2D(b1, vUv).rgb * 0.22 + texture2D(b2, vUv).rgb * 0.3;
  col *= 1.0 - 0.5 * smoothstep(0.35, 0.85, length(c * vec2(0.85, 1.0)));
  col *= fade;
  col = mix(col, 0.82 + 0.18 * (1.0 - exp(-(col - 0.82) / 0.18)), step(0.82, col));
  col = pow(max(col, 0.0), vec3(1.0 / 2.2));
  float g = fract(sin(dot(gl_FragCoord.xy + seed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  gl_FragColor = vec4(col + g * 0.022, 1.0);
}`,
  { a: { value: sum.texture }, b1: { value: small[0].texture }, b2: { value: tiny[0].texture }, split: { value: 0 }, fade: { value: 1 }, seed: { value: 0 } },
);

// ------------------------------------------------------------------- one moment
const matrix = new Matrix4();
const camera = new PerspectiveCamera();
const wide = new PerspectiveCamera();
const v = new Vector3();
camera.matrixWorldAutoUpdate = wide.matrixWorldAutoUpdate = false;
let palettes: Vector3[][] = [];
/** Which cover colours the room. Order: Arctic Monkeys, On & On, the heart, adore. */
const ROOMS: [number, number][] = [[0, 0], [8.11, 1], [9.9, 2], [11.67, 3], [13.45, 2]];

/** Moves and shrinks a word so that it keeps clear of the picture's edges. */
const SAFE = [0.82, 0.88];
const corner = new Vector3();
const side = new Vector3();
function keepInside(mesh: Mesh, art: Art, weight: number, tan: number) {
  if (weight < 0.001) return;
  const low = [9, 9];
  const high = [-9, -9];
  mesh.updateMatrixWorld();
  for (const x of [-art.width / 2, art.width / 2]) {
    for (const y of [art.base - art.down, art.base + art.up]) {
      corner.set(x, y, 0).applyMatrix4(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      const far = Math.max(0.1, -corner.z);
      [corner.x / (far * tan * ASPECT), corner.y / (far * tan)].forEach((c, i) => {
        low[i] = Math.min(low[i], c);
        high[i] = Math.max(high[i], c);
      });
    }
  }
  const fit = Math.min(1, (2 * SAFE[0]) / (high[0] - low[0]));
  mesh.scale.multiplyScalar(mix(1, fit, weight));
  corner.copy(mesh.position).applyMatrix4(camera.matrixWorldInverse);
  const far = -corner.z * tan;
  [far * ASPECT, far].forEach((unit, i) => {
    const middle = (low[i] + high[i]) / 2;
    const half = ((high[i] - low[i]) / 2) * fit;
    const room = Math.max(0, SAFE[i] - half);
    const shift = clamp(middle, -room, room) - middle;
    mesh.position.addScaledVector(side.setFromMatrixColumn(matrix, i), shift * unit * weight);
  });
}

function moment(t: number, jx: number, jy: number) {
  const { shape, face, faceShown } = bodyAt(t);
  const { tan, distance, s: view } = cameraAt(t, matrix);
  const u = uniforms;
  u.uRes.value.set(w, h);
  u.uCamera.value.copy(matrix);
  u.uTan.value = tan;
  u.uJitter.value.set(jx, jy);
  u.uBehindView.value.set(0.8, tan * ASPECT * WIDE, tan * WIDE);

  let from = palettes[0];
  let to = palettes[0];
  let k = 1;
  for (const [at, i] of ROOMS) {
    if (t < at - 0.12) break;
    from = to;
    to = palettes[i];
    k = smooth(ramp(t, at - 0.12, at + 0.22));
  }
  u.uPalette.value.forEach((c, i) => c.copy(from[i]).lerp(to[i], k).multiplyScalar(1 - 0.5 * smooth(ramp(t, 13.2, 13.9)))); // darker for the line

  for (const [cam, scale] of [[camera, 1], [wide, WIDE]] as const) {
    cam.fov = (Math.atan(tan * scale) * 360) / Math.PI;
    cam.aspect = ASPECT;
    cam.near = 0.02;
    cam.far = 40;
    if (scale === 1) cam.setViewOffset(w, h, jx, -jy, w, h);
    cam.updateProjectionMatrix();
    cam.matrixWorld.copy(matrix);
    cam.matrixWorldInverse.copy(matrix).invert();
  }

  // Out of focus in front of and behind the player, in world units at that depth.
  const focus = (x: number, y: number, z: number) => {
    const far = -v.set(x, y, z).applyMatrix4(camera.matrixWorldInverse).z;
    return { far, soft: far > 0.03 ? Math.min(0.06, 0.02 * Math.abs(1 - distance / far)) * 2 * tan * far : 0 };
  };
  const groups: { mesh: Mesh; front: boolean }[] = [];
  for (const { pose, mesh, art } of words) {
    mesh.visible = false;
    const p = pose(t);
    if (!p || p.a < 0.004) continue;
    const { far, soft } = focus(p.x, p.y, p.z);
    if (far < 0.08) continue;
    mesh.position.set(p.x, p.y, p.z);
    mesh.rotation.set(0, p.ry ?? 0, p.rz ?? 0);
    mesh.scale.setScalar(p.em);
    keepInside(mesh, art, smooth(ramp(view, 0.5, 0.7)) * (p.rest ?? 1) ** 3, tan);
    const m = mesh.material.uniforms;
    m.ink.value.set(0.9, 0.91, 0.95).multiplyScalar(0.2 + 0.8 * (p.ink ?? 1));
    m.opacity.value = (0.35 + 0.65 * (p.ink ?? 1)) * p.a * clamp((far - 0.08) / 0.35);
    m.soft.value.set(soft / (art.w * p.em), soft / (art.h * p.em));
    groups.push({ mesh, front: p.z > 0 });
  }
  const time = liquidTime(t);
  const thrown = outExpo((t - 1.89) / 1.6);
  const push = 1 + 0.05 * hit(t, KICKS.filter((x) => x > 4), 4);
  for (const b of beads) {
    b.mesh.visible = false;
    if (t < 1.89) continue;
    const x = b.x * thrown * push + 0.03 * Math.sin(time * 0.5 + b.phase);
    const y = b.y * thrown * push + 0.04 * Math.sin(time * 0.4 + b.phase * 2);
    const z = b.z * thrown;
    const { far, soft } = focus(x, y, z);
    if (far < 0.15) continue;
    const s = Math.min(1.2, soft / b.r);
    b.mesh.position.set(x, y, z);
    b.mesh.quaternion.setFromRotationMatrix(matrix);
    b.mesh.scale.setScalar(b.r * (1 + s));
    const front = z > 0.15;
    const m = b.mesh.material.uniforms;
    m.soft.value = s;
    m.front.value = front ? 1 : 0;
    m.seen.value = front ? plain.texture : null;
    m.opacity.value = (ramp(t, 1.89, 2.1) * clamp((far - 0.15) / 0.4)) / (1 + s * 0.8);
    groups.push({ mesh: b.mesh, front });
  }

  for (const f of faces) f.visible = false;
  keys.visible = false;
  const printed: Mesh[] = [];
  if (faceShown > 0.005 && t > 4.4) {
    const f = faces[face];
    f.position.set(0, 0, shape.depth + 0.004);
    f.scale.set(shape.halfWidth * 2, shape.halfHeight * 2, 1);
    f.material.opacity = faceShown;
    printed.push(f);
    if (face === 2) {
      const px = (shape.halfWidth * 2) / 660;
      keys.position.set(0, shape.halfHeight + 30 * px, 0.02);
      keys.scale.set(660 * px, 100 * px, 1);
      keys.material.opacity = faceShown;
      printed.push(keys);
    }
  }

  grid.visible = false;
  if (drawGrid(t, (2 * tan * (distance - GRID.z)) / h)) groups.push({ mesh: grid, front: false });

  const only = (front: boolean) => groups.forEach((g) => (g.mesh.visible = g.front === front));
  renderer.setClearColor(0, 0);
  only(false);
  renderer.setRenderTarget(behind);
  renderer.clear();
  renderer.render(scene, wide);
  liquid.draw(plain);
  copy.draw(full);
  only(true);
  for (const m of printed) m.visible = true;
  renderer.setRenderTarget(full);
  renderer.render(scene, camera);
}

/** Evenly spread numbers between 0 and 1. */
const spread = (i: number, b: number) => {
  let f = 1;
  let r = 0;
  for (; i > 0; i = Math.floor(i / b)) r += (f /= b) * (i % b);
  return r;
};
const soften = (a: WebGLRenderTarget, b: WebGLRenderTarget) => {
  blur.u.a.value = a.texture;
  blur.u.d.value.set(1 / a.width, 0);
  blur.draw(b);
  blur.u.a.value = b.texture;
  blur.u.d.value.set(0, 1 / a.height);
  blur.draw(a);
};

/** Draws the picture at time t. The shutter stays open for part of the frame. */
function picture(t: number, samples: number, fps = 60) {
  const { t: now, still } = stepped(t);
  renderer.setRenderTarget(sum);
  renderer.setClearColor(0, 1);
  renderer.clear();
  add.u.k.value = 1 / samples;
  const open = (still ? 0.15 : 0.7) / fps;
  for (let i = 0; i < samples; i++) {
    moment(now + (i / samples) * open, spread(i + 1, 2) - 0.5, spread(i + 1, 3) - 0.5);
    add.draw(sum);
  }
  bright.draw(small[0]);
  soften(small[0], small[1]);
  copy.u.a.value = small[0].texture;
  copy.draw(tiny[0]);
  copy.u.a.value = plain.texture;
  soften(tiny[0], tiny[1]);
  grade.u.split.value = 0.0012 + 0.011 * hit(now, KICKS, 13) + 0.005 * hit(now, SNARES, 14);
  grade.u.fade.value = smooth(ramp(t, 0, 0.35)) * (1 - smooth(ramp(t, END - 0.85, END - 0.04)));
  grade.u.seed.value = Math.round(t * fps) % 97;
  grade.draw(null);
}

// ------------------------------------------------------------------------ setup
/** Signed distance to the outline of the lettering, in em. */
function distances(art: Art) {
  const W = art.canvas.width;
  const H = art.canvas.height;
  const alpha = art.c.getImageData(0, 0, W, H).data;
  // Felzenszwalb and Huttenlocher's exact distance transform.
  const squared = (inside: boolean) => {
    const g = new Float64Array(W * H);
    for (let i = 0; i < g.length; i++) g[i] = alpha[i * 4 + 3] > 127 === inside ? 1e9 : 0;
    const line = (n: number, at: (i: number) => number) => {
      const f = Float64Array.from({ length: n }, (_, i) => g[at(i)]);
      const p = new Int32Array(n);
      const z = new Float64Array(n + 1);
      let k = 0;
      z[0] = -1e15;
      z[1] = 1e15;
      for (let q = 1; q < n; q++) {
        let s = (f[q] + q * q - f[p[k]] - p[k] * p[k]) / (2 * (q - p[k]));
        while (s <= z[k]) {
          k--;
          s = (f[q] + q * q - f[p[k]] - p[k] * p[k]) / (2 * (q - p[k]));
        }
        p[++k] = q;
        z[k] = s;
        z[k + 1] = 1e15;
      }
      for (let q = 0, j = 0; q < n; q++) {
        while (z[j + 1] < q) j++;
        g[at(q)] = (q - p[j]) ** 2 + f[p[j]];
      }
    };
    for (let x = 0; x < W; x++) line(H, (i) => i * W + x);
    for (let y = 0; y < H; y++) line(W, (i) => y * W + i);
    return g;
  };
  const within = squared(true);
  const without = squared(false);
  let field = new Float32Array(W * H);
  for (let i = 0; i < field.length; i++) field[i] = (Math.sqrt(without[i]) - Math.sqrt(within[i])) / EM;
  // Rounded by a little blur: liquid has no corners.
  for (let round = 0; round < 3; round++) {
    for (const step of [1, W]) {
      const next = new Float32Array(field.length);
      for (let i = 0; i < field.length; i++) {
        let s = 0;
        for (let o = -4; o <= 4; o++) s += field[clamp(i + o * step, 0, field.length - 1)];
        next[i] = s / 9;
      }
      field = next;
    }
  }
  return { field, W, H };
}

async function setup() {
  await document.fonts.load('800 100px Display');
  uniforms.uLights.value = studio();
  uniforms.uBehind.value = behind.texture;
  const covers = ['arctic-monkeys-am', 'on-and-on', 'beautiful-now', 'did-i-tell-u-that-i-miss-u'];
  palettes = await Promise.all(covers.map(async (n) => (await readPalette(`/covers/${n}.jpg`)).map((c) => new Vector3(...c))));

  const load = async (name: string) => {
    const map = await new TextureLoader().loadAsync(`./face-${name}.png`);
    map.anisotropy = 16;
    const mesh = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    mesh.renderOrder = -1; // printed on the player, so under the floating words and beads
    scene.add(mesh);
    return mesh;
  };
  for (const n of ['card', 'ipod', 'walkman', 'phone']) faces.push(await load(n));
  keys = await load('keys');

  // The line as it stands at the end: four rows of equal width.
  const FULL_WIDTH = 0.96;
  const width = (s: string) => lettering(s, 0).width;
  const ems = ['Let your', 'music', 'take', 'shape'].map((r) => (FULL_WIDTH / width(r)) * (r === 'take' ? 0.94 : 1));
  const rows = [0.5, 0.2, -0.14, -0.44];
  const art = lettering('shape', 0.22);
  const { field, W, H } = distances(art);
  const em = ems[3] * 1.04;
  const flipped = new Float32Array(field.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) flipped[(H - 1 - y) * W + x] = field[y * W + x] * em - 0.004;
  const map = new DataTexture(flipped, W, H, RedFormat, FloatType);
  map.minFilter = map.magFilter = LinearFilter;
  map.needsUpdate = true;
  uniforms.uWordMap.value = map;
  uniforms.uWordBox.value.set((art.w * em) / 2, (art.h * em) / 2, 0.062);
  Object.assign(word, { x: 0, y: rows[3] - art.base * em, halfWidth: (art.width * em) / 2, halfHeight: ((art.up + art.down) * em) / 2 });

  // During the film each word arrives on its hit. Repeats stand further back.
  addWord('Let', fly(4.56, 6.22, { x: 0.03, y: 0.6, z: -0.5, ry: 0.06, em: 0.36 }, { x: 0.3, y: 0.2 }));
  addWord('your', fly(5.47, 6.3, { x: 0.12, y: -0.5, z: 0.3, ry: 0.1, em: 0.28 }, { x: -0.5, y: -0.3, ry: -0.7 }));
  // x makes up for the camera standing to one side.
  for (const [x, y, z, late, ink] of [[-0.06, 0.62, -0.45, 0, 1], [-0.12, -0.02, -0.8, 0.05, 0.5], [-0.18, -0.72, -1.2, 0.1, 0.22]]) {
    addWord('music', fly(6.34 + late, 7.95, { x, y, z, em: 0.265 - 0.09 * z, ink }, { z: 2.2, x: y, rz: 0.3 }));
  }
  for (const [x, y, z, late, ink] of [[-0.2, 0.83, -0.35, 0, 1], [-0.4, -0.95, -0.8, 0.05, 0.3]]) {
    addWord('take', fly(8.11 + late, 9.5, { x, y, z, ry: 0.15, em: 0.31 - 0.1 * z, ink }, { x: -0.6, ry: 0.9 }));
  }
  for (const [x, y, z, late, ink] of [[0.19, 0.66, -0.3, 0, 1], [0.34, -0.72, -0.6, 0.05, 0.3]]) {
    addWord('shape', fly(9.9 + late, 11.1, { x, y, z, ry: -0.12, em: 0.24 - 0.1 * z, ink }, { x: 0.6, ry: -0.9 }));
  }
  for (const [x, y, z, late, ink] of [[-0.09, 1.03, -0.4, 0, 1], [0.06, -0.12, -0.8, 0.08, 0.4], [0.1, -1.0, -1.2, 0.14, 0.2]]) {
    addWord('shape', fly(11.67 + late, 13.1, { x, y, z, em: 0.195 - 0.14 * z, ink }, { z: -0.2 + z, y: y * 1.5, ry: 0, rz: 0 }));
  }
  // The whole line at the end.
  const place = (text: string, row: number, offset: number, at: number, z: number, side: number) => {
    const a = lettering(text, 0.5);
    const e = ems[row];
    const x = -FULL_WIDTH / 2 + (offset + a.width / 2) * e;
    addWord(text, fly(at, 99, { x, y: rows[row] - a.base * e, z, em: e }, { x: x + side, z: 2.4, ry: side, rz: -side * 0.4 }));
  };
  place('Let', 0, 0, 13.45, 0.1, -0.5);
  place('your', 0, width('Let your') - width('your'), 13.89, 0.02, 0.5);
  place('music', 1, 0, 14.31, -0.16, -0.5);
  place('take', 2, 0.03 * width('take'), 14.76, -0.3, 0.5);
  scene.add(grid);
  for (const m of scene.children) m.visible = false;
}

Object.assign(window, {
  film: {
    ready: setup(), w, h, END, picture,
    pixels() {
      const gl = renderer.getContext();
      const out = new Uint8Array(w * h * 4);
      renderer.setRenderTarget(null);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out);
      return out;
    },
  },
});
