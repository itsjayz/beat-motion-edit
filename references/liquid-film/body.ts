import { Matrix4, Vector2, Vector3, Vector4, type Texture } from 'three';
import source from '../src/shaders/liquid.frag?raw';
import { FusionController, type Drop } from '../src/components/fusion/FusionController';
import { shapeAt, type Shape } from '../src/components/liquid/forms';
import { createNoiseTexture, createOutlineTexture } from '../src/components/liquid/noise';
import { KICKS, PULSES, clamp, fusionTime, hit, liquidTime, mix, ramp, smooth } from './score';

export const ASPECT = 9 / 16;

/** The app's own shader, with three additions: text behind it, a word as a shape, and a lighter tint. */
const replace = (s: string, a: string, b: string) => {
  if (s.split(a).length !== 2) throw new Error('shader changed: ' + a);
  return s.replace(a, b);
};
let shader = source.replace(/\r\n/g, '\n');
shader = replace(shader, 'uniform vec3 uBox;', `uniform vec2 uJitter;
uniform sampler2D uBehind; // everything that stands behind the body, seen by a wider camera
uniform vec3 uBehindView; // distance behind the centre, then half width and height per distance
uniform float uTint;
uniform sampler2D uWordMap; // signed distance to the word's outline
uniform vec3 uWordBox;
uniform float uWord;
uniform vec3 uBox;`);
shader = replace(shader, 'float map(vec3 p) {', `float wordSDF(vec3 p) {
  vec2 uv = p.xy / uWordBox.xy * 0.5 + 0.5;
  vec2 c = clamp(uv, 0.002, 0.998);
  float outline = textureLod(uWordMap, c, 0.0).r + length((uv - c) * 2.0 * uWordBox.xy);
  float edge = 0.034;
  vec2 w = vec2(outline, abs(p.z) - uWordBox.z) + edge;
  return length(max(w, 0.0)) + min(max(w.x, w.y), 0.0) - edge;
}
float bodySDF(vec3 p) {
  if (uWord < 0.001) return formSDF(p);
  if (uWord > 0.999) return wordSDF(p);
  return mix(formSDF(p), wordSDF(p), uWord) * 0.8;
}

float map(vec3 p) {`);
shader = replace(shader, 'float form = formSDF(p);', 'float form = bodySDF(p);');
shader = replace(shader, 'form += 0.0022 * sin(p.x', 'form += 0.0022 * (1.0 - 0.6 * uWord) * sin(p.x');
shader = replace(shader, 'float final = mix(0.94, 0.0, uWhite);', 'float final = uTint;');
shader = replace(shader, 'col += backdrop((eye + local * t).xy * 0.7 + pan, pan) * straight;', `vec2 at = (eye + local * t).xy * 0.7 + pan;
    vec3 scenery = backdrop(at, pan);
    float far = length(uCamera[3].xyz) + uBehindView.x;
    float tb = (-far - eye.z) / min(local.z, -0.2);
    vec2 seen = (eye + local * tb).xy / (far * uBehindView.yz);
    // The waves bend the words as well.
    if (uCover > 0.003) { vec3 wave = waves(at, pan); seen += wave.xy * wave.z * 0.014 * (1.0 - uWord); }
    vec4 words = textureLod(uBehind, clamp(seen, -0.999, 0.999) * 0.5 + 0.5, 0.0);
    col += (scenery * (1.0 - words.a) + words.rgb) * straight;`);
// The word carries a little light of its own.
shader = replace(shader, 'through += pigment * vec3(', 'through += uWord * vec3(0.26, 0.27, 0.31) * smoothstep(0.0, 0.1, thickness);\n  through += pigment * vec3(');
// Shorter steps while the drops are squashed hard, or the ray jumps over parts of them.
shader = replace(shader, '52 : 72)', '52 : uFill < 0.001 ? 200 : 72)');
shader = replace(shader, 't += d * 0.9;', 't += d * (uFill < 0.001 && uSheetClear.w < 0.0005 ? 0.4 : 0.9);');
shader = replace(shader, '9 : 28)', '9 : uFill < 0.001 ? 60 : 28)');
shader = replace(shader, 'thickness += max(d * 0.9, 0.002);', 'thickness += max(d * (uFill < 0.001 && uSheetClear.w < 0.0005 ? 0.45 : 0.9), 0.002);');
shader = replace(shader, 'vec2 uv = (gl_FragCoord.xy * 2.0 - uRes) / uRes.y;', 'vec2 uv = ((gl_FragCoord.xy + uJitter) * 2.0 - uRes) / uRes.y;');
export const fragmentShader = shader;

export const uniforms = {
  uRes: { value: new Vector2(1080, 1920) }, uJitter: { value: new Vector2() }, uTime: { value: 0 }, uZero: { value: 0 },
  uCamera: { value: new Matrix4() }, uTan: { value: 0.27 }, uLights: { value: null as Texture | null },
  uBehind: { value: null as Texture | null }, uBehindView: { value: new Vector3(0.7, 0.4, 0.4) }, uTint: { value: 0.9 },
  uWordMap: { value: null as Texture | null }, uWordBox: { value: new Vector3(0.5, 0.2, 0.06) }, uWord: { value: 0 },
  uClear: { value: new Vector4() }, uBlack: { value: new Vector4() }, uStretchClear: { value: new Vector4() }, uStretchBlack: { value: new Vector4() },
  uSheetClear: { value: new Vector4() }, uSheetBlack: { value: new Vector4() }, uTear: { value: 0 }, uTwist: { value: 0 }, uJet: { value: 0 }, uTremble: { value: 0 },
  uNoise: { value: createNoiseTexture() }, uOutline: { value: createOutlineTexture() },
  uForm: { value: new Vector4() }, uSkin: { value: new Vector4() }, uPlace: { value: new Vector3() }, uLag: { value: new Vector2() },
  uPalette: { value: Array.from({ length: 5 }, () => new Vector3(0.5, 0.5, 0.5)) }, uCover: { value: 0 },
  uPulses: { value: Array.from({ length: 8 }, () => new Vector2(99, 0)) }, uReel: { value: 0 }, uPress: { value: 1 },
  uBlend: { value: 0.07 }, uFill: { value: 0 }, uSlosh: { value: 0 }, uMixed: { value: 0 }, uSwirl: { value: 0 }, uWhite: { value: 0 },
  uThemeMix: { value: 0 }, uSplit: { value: 0 }, uFlood: { value: 0 }, uDispersion: { value: 1.5 }, uBox: { value: new Vector3(1, 1, 1) },
};

/** Where the word "shape" rests, set once its size is known. */
export const word = { x: 0, y: -0.4, halfWidth: 0.5, halfHeight: 0.15 };

const blob = (r: number): Shape => ({ halfWidth: r, halfHeight: r, depth: r * 0.8, corner: r * 0.96, bulge: 0.35, lift: 0, ipod: 0, walkman: 0, phone: 0 });
const puddle = (): Shape => ({ halfWidth: word.halfWidth, halfHeight: word.halfHeight * 0.8, depth: 0.06, corner: word.halfHeight * 0.75, bulge: 0.2, lift: 0, ipod: 0, walkman: 0, phone: 0 });

/** It starts to melt at `from` and is the new form on the beat. */
const MORPHS: { from: number; beat: number; to: () => Shape; face: number; turn?: boolean }[] = [
  { from: 7.78, beat: 8.11, to: () => shapeAt(1, ASPECT), face: 1 },
  { from: 9.45, beat: 9.9, to: () => shapeAt(2, ASPECT), face: 2 },
  { from: 11.66, beat: 11.67, to: () => shapeAt(3, ASPECT), face: 3, turn: true }, // swapped side-on, in the middle of a turn,
  { from: 13.0, beat: 13.45, to: () => blob(0.2), face: -1 },
  { from: 14.8, beat: 15.21, to: puddle, face: -1 },
];

function shapeNow(t: number) {
  let shape = shapeAt(0, ASPECT);
  let agitation = 0;
  let face = 0;
  let faceShown = smooth(ramp(t, 4.5, 4.72));
  for (const m of MORPHS) {
    if (t < m.from) break;
    const u = ramp(t, m.from, m.beat);
    const after = Math.max(0, t - m.beat);
    // Arrives on the beat, overshoots like a soft body, settles.
    const p = u < 1 ? u * u * (3 - 2 * u) : 1 + 0.16 * Math.sin(after * 15) * Math.exp(-after * 6.5);
    const goal = m.to();
    const next = { ...shape };
    for (const key of Object.keys(goal) as (keyof Shape)[]) {
      const detail = key === 'ipod' || key === 'walkman' || key === 'phone';
      next[key] = mix(shape[key], goal[key], detail ? clamp(p) : p);
    }
    shape = next;
    if (m.turn) {
      if (u >= 1) [agitation, face, faceShown] = [0.22 * Math.exp(-after * 6), m.face, 1];
      continue;
    }
    agitation = u < 1 ? Math.sin((Math.PI / 2) * Math.min(1, u * 2)) : Math.exp(-after * 9);
    if (u < 0.5) faceShown = 1 - smooth(ramp(t, m.from - 0.04, m.from + 0.12));
    else {
      face = m.face;
      faceShown = smooth(ramp(t, m.beat, m.beat + 0.22));
    }
  }
  return { shape, agitation, face, faceShown: face < 0 ? 0 : faceShown };
}

const controller = new FusionController();
controller.resize(ASPECT);
controller.fuse('black');
const timeline = (controller as unknown as { timeline: gsap.core.Timeline }).timeline.pause();
const LAST = timeline.duration() - 0.002;

const line = new Vector3();
function stretch(out: Vector4, drop: Drop, other: Drop, strain: number) {
  line.set(other.x - drop.x, other.y - drop.y, other.z - drop.z);
  if (line.length() > 0.001) line.normalize();
  out.set(line.x, line.y, line.z, strain < 0 ? strain : Math.min(strain, 0.8));
}

export function bodyAt(t: number) {
  const u = uniforms;
  timeline.time(Math.min(LAST, fusionTime(t)), true);
  controller.step(0);
  const { scene, drops, radius, spread } = controller;
  const { clear, black } = drops;
  const { shape, agitation, face, faceShown } = shapeNow(t);
  const time = liquidTime(t);

  // Each hit presses the two drops against each other a little more.
  const press = hit(t, [1.01, 1.89], 11);
  const strain = t < 1.9 ? scene.strain - 0.05 * press : scene.strain;
  const r = radius * scene.radiusScale;
  u.uTime.value = time;
  u.uClear.value.set(clear.x, clear.y, clear.z, r);
  u.uBlack.value.set(black.x, black.y, black.z, r);
  stretch(u.uStretchClear.value, clear, black, strain);
  stretch(u.uStretchBlack.value, black, clear, strain);

  const roundest = Math.min(shape.halfWidth, shape.halfHeight) * 0.96;
  const corner = Math.min(roundest, shape.corner + (roundest - shape.corner) * agitation * 0.7);
  const kick = hit(t, KICKS.filter((k) => k > 4.5), 7);
  const crisp = 1 - agitation;
  u.uForm.value.set(shape.halfWidth, shape.halfHeight, shape.depth * (1 + 0.5 * agitation), corner);
  u.uSkin.value.set(shape.bulge + 0.2 * agitation + 0.1 * kick, shape.ipod * crisp, shape.walkman * crisp, shape.phone * crisp);

  // The ball hangs where the word will be.
  const toWord = smooth(ramp(t, 13.0, 13.45));
  u.uWord.value = smooth(ramp(t, 14.92, 15.24));
  u.uPlace.value.set(word.x * toWord, word.y * toWord + 0.02 * toWord * (1 - u.uWord.value) * Math.sin(t * 4), 0);

  u.uBlend.value = scene.blend;
  u.uFill.value = scene.fill;
  const slosh = Math.min(1, scene.slosh + 0.75 * agitation + (t > 14.9 ? 0.35 * Math.exp(-Math.max(0, t - 15.21) * 7) : 0));
  u.uSlosh.value = slosh;
  u.uMixed.value = scene.mixed;
  u.uSwirl.value = scene.swirl;
  u.uThemeMix.value = scene.themeMix;
  u.uSplit.value = scene.split * 0.3; // the white half would flash on film
  u.uFlood.value = scene.flood;
  u.uTear.value = scene.tear;
  u.uTwist.value = scene.twist;
  const gap = Math.hypot(black.x - clear.x, black.y - clear.y, black.z - clear.z);
  u.uJet.value = scene.jet / (1 + gap * 1.3);
  u.uTremble.value = scene.tremble;
  u.uSheetClear.value.set(-scene.drift, scene.clearOuter * spread, scene.clearHole * spread, scene.sheet * spread);
  u.uSheetBlack.value.set(scene.drift, scene.blackOuter * spread, scene.blackHole * spread, scene.sheet * spread);
  // The black liquid clears to smoked glass, so the words behind it show through.
  u.uTint.value = mix(0.94, mix(0.34, 0.06, toWord), smooth(ramp(t, 4.5, 5.0)));
  u.uCover.value = smooth(ramp(t, 4.5, 4.75));
  u.uReel.value = -t * 2.2;

  const recent = PULSES.filter((at) => at <= t).slice(-8);
  u.uPulses.value.forEach((pulse, i) =>
    i < recent.length ? pulse.set(t - recent[i], KICKS.includes(recent[i]) ? 1.15 : 0.7) : pulse.set(99, 0),
  );

  const box = u.uBox.value;
  if (r > 0.002) {
    const m = r * 1.75 + 0.03;
    box.set(
      Math.max(Math.abs(clear.x), Math.abs(black.x)) + m,
      Math.max(Math.abs(clear.y), Math.abs(black.y)) + m,
      Math.max(Math.abs(clear.z), Math.abs(black.z)) + m,
    );
  } else box.setScalar(0.001);
  if (scene.sheet > 0) {
    const reach = 1.5 * Math.max(scene.clearOuter, scene.blackOuter) * spread + 0.06;
    box.max(line.set(reach, scene.drift + 0.2 + 0.14 * reach * reach, reach));
  }
  if (scene.fill > 0) {
    const loose = 0.03 + 0.05 * slosh;
    const f = u.uForm.value;
    const wide = u.uWord.value > 0 ? 1 : 0;
    box.max(
      line.set(
        Math.max(f.x, wide * u.uWordBox.value.x) + loose,
        Math.max(f.y, wide * u.uWordBox.value.y) + loose + 0.05 * shape.walkman,
        f.z + loose,
      ),
    );
  }
  return { shape, face, faceShown };
}
