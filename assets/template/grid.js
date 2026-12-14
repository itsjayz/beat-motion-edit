import { CustomBlending, DoubleSide, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial, Vector4 } from 'three';
import { SIZE, hit, outExpo, ramp, smooth } from './score.js';

const PHI = (1 + Math.sqrt(5)) / 2;

/**
 * A cinematic proportional grid for the last shot: a golden rectangle, its divisions,
 * its diagonals and the spiral that runs through them. `frame`, `diagonals` and
 * `spiral` are the beats on which each part draws itself; it flares on `glow`. It
 * stands behind the subject, so glass refracts it. Look at it square on (yaw and
 * pitch 0) and give it about two seconds after the spiral.
 */
export function makeGrid({ frame, diagonals, spiral, glow = [], width = 1.16, y = 0.02, z = -0.3 }) {
  const GRID = { width, height: width * PHI };

  const x0 = -GRID.width / 2;
  const x1 = -x0;
  const y0 = -GRID.height / 2;
  const y1 = -y0;
  const lines = [];
  const arcs = [];
  const line = (ax, ay, bx, by, at, long = 0.7) => lines.push({ a: [ax, ay], b: [bx, by], at, long });

  // The frame, running past its own corners.
  const over = 0.09;
  line(x0 - over, y0, x1 + over, y0, frame);
  line(x1 + over, y1, x0 - over, y1, frame);
  line(x0, y1 + over, x0, y0 - over, frame + 0.04);
  line(x1, y0 - over, x1, y1 + over, frame + 0.04);
  // Its diagonals, and the two that meet them at right angles.
  line(x0, y0, x1, y1, diagonals, 0.6);
  line(x0, y1, x1, y0, diagonals, 0.6);
  const foot = GRID.width / PHI;
  line(x0, y1, x1, y1 - foot, diagonals + 0.08, 0.6);
  line(x1, y0, x0, y0 + foot, diagonals + 0.08, 0.6);

  // Cut off a square, and what is left is a golden rectangle again.
  let r = { x: x0, y: y0, w: GRID.width, h: GRID.height };
  let at = spiral;
  for (let i = 0; i < 8; i++) {
    const s = Math.min(r.w, r.h);
    const long = 0.5 * 0.72 ** i;
    const side = i % 4; // below, left, above, right
    const cut = frame + 0.12 + i * 0.05;
    if (side === 0) {
      arcs.push({ x: r.x + s, y: r.y + s, r: s, from: -Math.PI / 2, at, long });
      line(r.x, r.y + s, r.x + r.w, r.y + s, cut, 0.5);
      r = { x: r.x, y: r.y + s, w: r.w, h: r.h - s };
    } else if (side === 1) {
      arcs.push({ x: r.x + s, y: r.y, r: s, from: Math.PI, at, long });
      line(r.x + s, r.y, r.x + s, r.y + r.h, cut, 0.5);
      r = { x: r.x + s, y: r.y, w: r.w - s, h: r.h };
    } else if (side === 2) {
      arcs.push({ x: r.x, y: r.y + r.h - s, r: s, from: Math.PI / 2, at, long });
      line(r.x, r.y + r.h - s, r.x + r.w, r.y + r.h - s, cut, 0.5);
      r = { x: r.x, y: r.y, w: r.w, h: r.h - s };
    } else {
      arcs.push({ x: r.x + r.w - s, y: r.y + r.h, r: s, from: 0, at, long });
      line(r.x + r.w - s, r.y, r.x + r.w - s, r.y + r.h, cut, 0.5);
      r = { x: r.x, y: r.y, w: r.w - s, h: r.h };
    }
    at += long * 0.62;
  }

  const L = lines.length;
  const A = arcs.length;
  const PLANE = [width * 1.55, width * 2.25];
  const material = new ShaderMaterial({
    depthWrite: false, side: DoubleSide,
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    uniforms: {
      lines: { value: lines.map((l) => new Vector4(...l.a, ...l.b)) },
      drawn: { value: new Float32Array(L) },
      arcs: { value: arcs.map((a) => new Vector4(a.x, a.y, a.r, a.from)) },
      swept: { value: new Float32Array(A) },
      px: { value: 0.001 }, glow: { value: 0 },
    },
    vertexShader: 'varying vec2 p; void main() { p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec4 lines[${L}]; uniform float drawn[${L}]; uniform vec4 arcs[${A}]; uniform float swept[${A}]; uniform float px, glow; varying vec2 p;
  float stroke(float d, float w) { return clamp(w * 0.5 + 0.5 - d / px, 0.0, 1.0); }
  void main() {
    float thin = 0.0, bold = 0.0, spark = 0.0;
    for (int i = 0; i < ${L}; i++) {
      if (drawn[i] <= 0.0) continue;
      vec2 a = lines[i].xy, b = mix(a, lines[i].zw, drawn[i]);
      float h = clamp(dot(p - a, b - a) / max(dot(b - a, b - a), 1e-6), 0.0, 1.0);
      thin = max(thin, stroke(length(p - a - (b - a) * h), 1.5) * (i < 4 ? 1.0 : i < 8 ? 0.5 : 0.8));
      // The pen's bright tip.
      spark = max(spark, exp(-length(p - b) / 0.012) * (1.0 - smoothstep(0.9, 1.0, drawn[i])));
    }
    for (int i = 0; i < ${A}; i++) {
      if (swept[i] <= 0.0) continue;
      vec2 q = p - arcs[i].xy;
      // The spiral turns clockwise, a quarter in each square.
      float turn = mod(arcs[i].w - atan(q.y, q.x) + 0.001, 6.2831853);
      float end = swept[i] * 1.5707963;
      if (turn < end + 0.002) bold = max(bold, stroke(abs(length(q) - arcs[i].z), 3.2));
      if (swept[i] < 1.0) {
        float e = arcs[i].w - end;
        spark = max(spark, exp(-length(q - arcs[i].z * vec2(cos(e), sin(e))) / 0.016));
      }
    }
    float a = clamp(max(thin * (0.36 + 0.2 * glow), bold * (0.85 + 0.15 * glow)) + spark, 0.0, 1.0);
    gl_FragColor = vec4(vec3(0.93, 0.94, 0.98) * a, a);
  }`,
  });
  const mesh = new Mesh(new PlaneGeometry(PLANE[0], PLANE[1]), material);
  mesh.position.set(0, y, z);
  // A wide picture gets the same rectangle lying down.
  if (SIZE[0] > SIZE[1]) mesh.rotation.z = Math.PI / 2;
  mesh.renderOrder = -100;

  return {
    mesh,
    /** size: one picture point, in world units at distance 1. */
    update(t, cam) {
      mesh.visible = t >= frame;
      if (!mesh.visible) return;
      const u = material.uniforms;
      lines.forEach((l, i) => (u.drawn.value[i] = outExpo(((t - l.at) / l.long) * 0.8)));
      arcs.forEach((a, i) => {
        const k = ramp(t, a.at, a.at + a.long * 0.62);
        u.swept.value[i] = i === 0 ? smooth(k / 2) * 2 : k;
      });
      u.px.value = cam.point * cam.focus(0, y, z).far;
      u.glow.value = Math.min(1, hit(t, glow, 4));
    },
  };
}
