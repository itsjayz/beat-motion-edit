import { CanvasTexture, CustomBlending, DoubleSide, LinearMipmapLinearFilter, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial, Vector2, Vector3 } from 'three';
import { SIZE, clamp, mix, outExpo, ramp, smooth } from './score.js';

const ASPECT = SIZE[0] / SIZE[1];
const EM = 320;
/** Share of the half-picture that a resting word may fill: nothing near the edges. */
const SAFE = [0.82, 0.88];

/** Sizes in em. `base`: height of the baseline above the middle of the picture. */
export function lettering(text, pad = 0.5) {
  const canvas = document.createElement('canvas');
  const c = canvas.getContext('2d');
  const set = () => { c.font = `800 ${EM}px Display`; c.letterSpacing = `${-0.045 * EM}px`; c.fillStyle = '#fff'; };
  set();
  const m = c.measureText(text);
  const left = m.actualBoundingBoxLeft, width = left + m.actualBoundingBoxRight, up = m.actualBoundingBoxAscent, down = m.actualBoundingBoxDescent;
  canvas.width = Math.ceil(width + 2 * pad * EM);
  canvas.height = Math.ceil(up + down + 2 * pad * EM);
  set();
  c.fillText(text, left + pad * EM, up + pad * EM);
  return { canvas, width: width / EM, w: canvas.width / EM, h: canvas.height / EM, base: (canvas.height / 2 - up - pad * EM) / EM, up: up / EM, down: down / EM };
}

const INK = `uniform sampler2D map; uniform float opacity; uniform vec2 soft; uniform vec3 ink; varying vec2 vUv;
void main() {
  float a = 0.0;
  if (soft.x < 0.0008) a = texture2D(map, vUv).a;
  else for (int i = 0; i < 40; i++) {
    float g = float(i) * 2.39996;
    vec2 at = vUv + soft * sqrt((float(i) + 0.5) / 40.0) * vec2(cos(g), sin(g));
    vec2 ok = step(vec2(0.0), at) * step(at, vec2(1.0));
    a += textureLod(map, at, clamp(log2(soft.x * 260.0), 0.0, 5.0)).a * ok.x * ok.y / 40.0;
  }
  a *= opacity;
  gl_FragColor = vec4(ink * a, a);
}`;

/**
 * How a word moves: it shoots in from right in front of the lens, lands on the beat at
 * its place in depth, drifts, and leaves past the lens. z below 0 is behind the
 * subject. ink below 1 is dimmer, for repeats that stand further back.
 */
export const fly = (beat, out, rest, start = {}) => (t) => {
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
    em: rest.em, ink: rest.ink ?? 1, front: rest.z > 0, rest: p * (1 - q), free: rest.free,
    a: ramp(t, at - 0.02, at + 0.05) * (1 - ramp(q, 0.75, 1)),
  };
};

export class Words {
  list = [];
  constructor(scene) { this.scene = scene; }

  add(text, pose) {
    const art = lettering(text);
    const map = new CanvasTexture(art.canvas);
    map.anisotropy = 16;
    map.minFilter = LinearMipmapLinearFilter;
    // Custom blending lets a word count as solid, so that glass in front refracts it.
    const material = new ShaderMaterial({
      depthWrite: false, side: DoubleSide, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: INK,
      uniforms: { map: { value: map }, opacity: { value: 1 }, soft: { value: new Vector2() }, ink: { value: new Vector3() } },
    });
    const mesh = new Mesh(new PlaneGeometry(art.w, art.h), material);
    this.scene.add(mesh);
    this.list.push({ mesh, art, pose });
  }

  /** A line in rows of equal width, for the last shot. rows: [[word, beat], ...][] */
  lockup(rows, { width = 0.96, gap = 0.1, y = 0, z = 0, skip = [] } = {}) {
    const sizes = rows.map((row) => {
      const art = lettering(row.map(([w]) => w).join(' '), 0);
      return { em: width / art.width, up: (art.up * width) / art.width, down: (art.down * width) / art.width };
    });
    const total = sizes.reduce((sum, s) => sum + s.up + s.down, 0) + gap * (rows.length - 1);
    let top = y + total / 2;
    rows.forEach((row, i) => {
      const { em, up, down } = sizes[i];
      const base = top - up;
      top -= up + down + gap;
      row.forEach(([word, beat], k) => {
        if (skip.includes(word)) return; // drawn by the subject itself
        const before = row.slice(0, k + 1).map(([w]) => w).join(' ');
        const art = lettering(word);
        const x = -width / 2 + (lettering(before, 0).width - art.width + art.width / 2) * em;
        const side = k % 2 ? 0.5 : -0.5;
        this.add(word, fly(beat, 999, { x, y: base - art.base * em, z: z - 0.06 * i + 1e-4, em, free: true }, { x: x + side, z: 2.4, ry: side, rz: -side * 0.4 }));
      });
    });
  }

  update(t, cam) {
    for (const { mesh, art, pose } of this.list) {
      const p = pose(t);
      mesh.visible = false;
      if (!p || p.a < 0.004) continue;
      const { far, soft } = cam.focus(p.x, p.y, p.z);
      if (far < 0.08) continue;
      mesh.visible = true;
      mesh.position.set(p.x, p.y, p.z);
      mesh.rotation.set(0, p.ry, p.rz);
      mesh.scale.setScalar(p.em);
      // Not in close-ups, where words are meant to be larger than the picture.
      if (!p.free) keepInside(mesh, art, smooth(ramp(cam.s, 0.5, 0.7)) * p.rest ** 3, cam);
      const front = p.front || p.z > 0.3;
      mesh.material.transparent = front;
      mesh.renderOrder = front ? 10 + p.z : -50 + p.z;
      const m = mesh.material.uniforms;
      m.ink.value.set(0.9, 0.91, 0.95).multiplyScalar(0.2 + 0.8 * p.ink);
      m.opacity.value = (0.35 + 0.65 * p.ink) * p.a * clamp((far - 0.08) / 0.35);
      m.soft.value.set(soft / (art.w * p.em), soft / (art.h * p.em));
    }
  }
}

const corner = new Vector3(), side = new Vector3();
/** Moves and shrinks a resting word so that it keeps clear of the picture's edges. */
function keepInside(mesh, art, weight, { camera, tan }) {
  if (weight < 0.001) return;
  const low = [9, 9], high = [-9, -9];
  mesh.updateMatrixWorld();
  for (const x of [-art.width / 2, art.width / 2]) for (const y of [art.base - art.down, art.base + art.up]) {
    corner.set(x, y, 0).applyMatrix4(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
    const far = Math.max(0.1, -corner.z);
    [corner.x / (far * tan * ASPECT), corner.y / (far * tan)].forEach((c, i) => { low[i] = Math.min(low[i], c); high[i] = Math.max(high[i], c); });
  }
  const fit = Math.min(1, (2 * SAFE[0]) / (high[0] - low[0]));
  mesh.scale.multiplyScalar(mix(1, fit, weight));
  corner.copy(mesh.position).applyMatrix4(camera.matrixWorldInverse);
  const far = -corner.z * tan;
  [far * ASPECT, far].forEach((unit, i) => {
    const middle = (low[i] + high[i]) / 2;
    const room = Math.max(0, SAFE[i] - ((high[i] - low[i]) / 2) * fit);
    mesh.position.addScaledVector(side.setFromMatrixColumn(camera.matrixWorld, i), (clamp(middle, -room, room) - middle) * unit * weight);
  });
}
