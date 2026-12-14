// Everything that is seen. This is a demo: two drops collide and become a glass card.
// Replace the subject with the user's own thing; keep the structure.
import { BackSide, Color, InstancedMesh, Matrix4, Mesh, MeshPhysicalMaterial, ShaderMaterial, SphereGeometry, Vector3 } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makeGrid } from './grid.js';
import { action, clamp, hit, mix, outExpo, ramp, settle, smooth, HITS } from './score.js';
import { fly } from './words.js';

/** Colours of the room: [from this beat on, dark, middle, accent]. */
const ROOMS = [
  [0, '#3a4258', '#7f8aa8', '#aab4cf'],
  [4.56, '#06070c', '#1b2036', '#30407a'],
  [8.11, '#12061c', '#5a1030', '#12324a'],
];

const glass = (extra) => new MeshPhysicalMaterial({ roughness: 0.04, transmission: 1, ior: 1.36, thickness: 0.35, dispersion: 3, ...extra });

export async function build({ scene, words }) {
  // Room: soft folds of colour with waves that leave the subject on every hit.
  const room = new ShaderMaterial({
    side: BackSide, depthWrite: false,
    uniforms: { c: { value: [new Color(), new Color(), new Color()] }, t: { value: 0 }, ages: { value: new Float32Array(4).fill(99) } },
    vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 c[3]; uniform float t, ages[4]; varying vec3 d;
      void main() {
        vec2 p = normalize(d).xy * 1.6; float r = length(p), wave = 0.0;
        for (int i = 0; i < 4; i++) { float x = r - 0.15 - ages[i] * 0.5; wave += exp(-x * x * 160.0) * sin(x * 30.0) * exp(-ages[i] * 1.2); }
        p += normalize(p + 1e-4) * wave * 0.16;
        vec2 q = p + 0.5 * sin(p.yx * vec2(1.5, 1.9) + vec2(t * 0.1, 1.7 - t * 0.07)); q += 0.28 * sin(q.yx * 2.6 + 3.1);
        vec3 col = mix(c[0], c[1], smoothstep(0.1, 0.9, 0.5 + 0.5 * sin(q.x * 1.5 - q.y * 2.1)));
        col = mix(col, c[2], smoothstep(0.5, 1.0, 0.5 + 0.5 * sin(q.x * 1.9 + q.y * 1.3 + 2.2)));
        gl_FragColor = vec4(col * (1.0 + 0.5 * wave), 1.0);
      }`,
  });
  const roomMesh = new Mesh(new SphereGeometry(20, 48, 32), room);
  roomMesh.renderOrder = -1000;
  scene.add(roomMesh);

  // Subject.
  const clear = new Mesh(new SphereGeometry(1, 96, 64), glass());
  const black = new Mesh(new SphereGeometry(1, 96, 64), new MeshPhysicalMaterial({ color: '#050508', roughness: 0.06, clearcoat: 1 }));
  const card = new Mesh(new RoundedBoxGeometry(0.84, 0.58, 0.13, 12, 0.06), glass({ color: '#8f96ad' }));
  const tall = new Mesh(new RoundedBoxGeometry(0.5, 0.98, 0.11, 12, 0.055), glass({ color: '#c9d0e6' }));
  scene.add(clear, black, card, tall);

  // Beads thrown out by the collision: foreground and background for the eye to measure depth with.
  const beads = new InstancedMesh(new SphereGeometry(1, 24, 16), glass({ thickness: 0.05 }), 46);
  beads.frustumCulled = false;
  let seed = 4711;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const places = Array.from({ length: beads.count }, (_, i) => {
    const angle = random() * Math.PI * 2;
    return { r: 0.006 + 0.022 * random() ** 2.2, p: new Vector3(Math.cos(angle) * (0.45 + 0.6 * random()), Math.sin(angle) * (0.5 + 0.75 * random()), i % 3 ? -1.6 + 2 * random() : 0.4 + 1.2 * random()), phase: random() * 9 };
  });
  scene.add(beads);

  // Words. Repeats stand further back and dimmer, which is what makes the depth read.
  words.add('Let', fly(4.56, 6.2, { x: 0.03, y: 0.62, z: -0.5, em: 0.36 }, { x: 0.3, y: 0.2 }));
  words.add('it', fly(5.47, 6.25, { x: 0.1, y: -0.55, z: 0.3, em: 0.36 }, { x: -0.5, ry: -0.7 }));
  for (const [y, z, late, ink] of [[0.62, -0.45, 0, 1], [-0.02, -0.8, 0.05, 0.5], [-0.72, -1.2, 0.1, 0.22]]) {
    words.add('move', fly(6.34 + late, 7.55, { x: 0, y, z, em: 0.27 - 0.09 * z, ink }, { z: 2.2, x: y, rz: 0.3 }));
  }
  words.lockup([[['Let', 8.97], ['it', 8.97]], [['move', 9.45]]], { width: 0.86, z: 0.1 });
  const grid = makeGrid({ frame: 9.9, diagonals: 10.3, spiral: 10.75, glow: [11.2] });
  scene.add(grid.mesh);

  const m = new Matrix4();
  return (t, cam) => {
    const a = action(t);
    let k = 0;
    while (ROOMS[k + 1] && t >= ROOMS[k + 1][0] - 0.12) k++;
    const u = smooth(ramp(t, ROOMS[k][0] - 0.12, ROOMS[k][0] + 0.22));
    room.uniforms.c.value.forEach((c, i) => c.set(ROOMS[Math.max(0, k - 1)][i + 1]).lerp(new Color(ROOMS[k][i + 1]), k ? u : 1));
    room.uniforms.t.value = t;
    const past = HITS.filter((x) => x > 4.5 && x <= t).slice(-4);
    room.uniforms.ages.value.forEach((_, i) => (room.uniforms.ages.value[i] = past[i] ? t - past[i] : 99));
    roomMesh.position.setFromMatrixPosition(cam.camera.matrixWorld);

    // Drops: touch at action 1, part, slam at 2, then one drop that becomes the card.
    const gap = a < 1 ? 1.1 * (1 - a) ** 0.8 : a < 2 ? 0.28 * Math.sin(Math.PI * Math.min(1, (a - 1) / 1)) : 0;
    const press = hit(t, [1.01, 1.89], 10) * 0.22;
    const turn = a * 2.2;
    const size = t < 1.89 ? 0.2 : mix(0.2, 0.24, outExpo(t - 1.89));
    const grown = ramp(t, 4.3, 4.56);
    for (const [mesh, sign] of [[clear, 1], [black, -1]]) {
      const reach = sign * (0.2 * (1 - press) + gap / 2);
      const merged = smooth(ramp(a, 2, 2.2));
      mesh.position.set(Math.sin(turn) * reach, Math.cos(turn) * reach, 0).multiplyScalar(1 - merged);
      mesh.scale.set(size, size * (1 - press), size).multiplyScalar(sign < 0 ? 1 - 0.45 * merged : 1 + 0.1 * merged);
      mesh.rotation.z = -turn;
      mesh.visible = t < 4.4;
      mesh.scale.multiplyScalar(1 - grown);
    }
    // Arrivals overshoot. The second form replaces the first side-on, during the whip turn.
    const push = 1 + 0.03 * hit(t, HITS, 7);
    // Side-on, flat edges catch a softbox whole and flash white. Dim the lights for the turn.
    const turning = ramp(t, 7.8, 7.95) * (1 - ramp(t, 8.2, 8.4));
    scene.environmentIntensity = 1 - 0.93 * turning;
    card.visible = t > 4.3 && t < 8.11;
    card.scale.setScalar(Math.max(0.001, t < 4.56 ? grown ** 2 : settle(t - 4.56)) * push);
    tall.visible = t >= 8.11 && t < 9.1;
    tall.scale.setScalar(settle(clamp(t - 8.11, 0, 9)) * push * (1 - smooth(ramp(t, 8.8, 9.0))) + 0.001);

    beads.visible = t > 1.89;
    const thrown = outExpo((a - 2) / 1.6);
    places.forEach(({ r, p, phase }, i) => {
      m.makeScale(r, r, r).setPosition(p.x * thrown + 0.03 * Math.sin(t * 0.5 + phase), p.y * thrown + 0.04 * Math.sin(t * 0.4 + phase * 2), p.z * thrown);
      beads.setMatrixAt(i, m);
    });
    beads.instanceMatrix.needsUpdate = true;
    grid.update(t, cam);
  };
}
