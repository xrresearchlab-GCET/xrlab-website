/**
 * Real-Time 3D VR Headset Particle Intro & Drifting Starfield (Three.js)
 * -----------------------------------------------------------------------------
 * Single-draw-call `THREE.InstancedMesh` shader particle experience:
 *
 *   Stage 1 — VR Headset Materialization (at scroll = 0, pure black void):
 *     With nothing else on screen, glowing additive star particles (hot-white
 *     inner core + cosmic colored outer halo + subtle UnrealBloomPass) appear
 *     smoothly and randomly across the curved faces of a sculpted 3D VR headset
 *     (wraparound visor, nose bridge cutout, recessed dual optical lenses,
 *     tapered housing shell, sweeping temple straps, top arch strap, rear
 *     cradle pad, and hinge/crown accents) over ~3.1 seconds.
 *
 *   Stage 2 — Scroll-Driven Outward Scattering (scrolling past #vr-intro-stage):
 *     As the user scrolls down toward the hero section (#home), particles
 *     explode/scatter outward in random 3D directions with swirl and curl
 *     drift while the navigation header and hero content fade into view.
 *     Scrolling back to the very top smoothly reassembles the VR headset.
 *
 *   Stage 3 — Visible Deep-Space Starfield Drift (hero & all lower sections):
 *     Once scattered, the particles smoothly become background stars drifting
 *     visibly across the viewport window with depth parallax and seamless
 *     wraparound behind every section of the page.
 *
 *   Interactive Features Preserved:
 *     - Left-click / touch-hold gravitational pull + orbital swirl + glowing
 *       expanding singularity ripple ring.
 *     - Scroll-velocity impulse, mouse parallax tilt, mobile gyroscope support,
 *       and 3D hero headline scroll parallax.
 */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// =============================================================================
// TWEAKABLE PARAMETERS
// =============================================================================
export const STAR_SCALE = 0.088;          // Base world-space radius (sharp for VR headset faces)
export const DRIFT_SCALE_MULT = 1.48;     // Scale boost once scattered into drifting background stars
export const GLOW_INTENSITY = 1.65;       // Overall additive core + halo brightness multiplier
export const ENTRANCE_DURATION = 3.1;     // Total Stage 1 VR headset formation time (seconds)
export const SCATTER_DISTANCE = 17.5;     // Outward scatter distance during scroll transition
export const SCROLL_DAMPING = 0.08;       // Smooth scroll damping factor (0..1 per 60fps frame)

// Cosmic Star Palette (Cool Blue, Cyan, Warm White, Soft Yellow, Warm Orange/Red)
const COSMIC_PALETTE = [
  '#4da6ff', // Cool Blue
  '#66ffff', // Cyan
  '#ffffff', // Warm White
  '#ffe066', // Soft Yellow
  '#ff704d', // Warm Orange / Red
];

// Lens / accent colors for subtle holographic depth inside the VR visor
const LENS_PALETTE = ['#66ffff', '#4da6ff', '#ffffff'];

// Post-Processing Bloom Tuning
const BLOOM_STRENGTH = 0.26;
const BLOOM_RADIUS = 0.40;
const BLOOM_THRESHOLD = 0.44;

// =============================================================================
// CUSTOM GLSL SHADERS (Inner White Core + Outer Colored Additive Halo)
// =============================================================================
const STAR_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aStarPos;
  attribute vec2 aStarState;     // x = finalScale multiplier, y = opacity/alpha
  attribute vec2 aStarFx;        // x = brightness multiplier, y = phase

  uniform float uStarScale;

  varying vec3 vViewNormal;
  varying vec3 vViewDir;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vBrightness;

  void main() {
    #ifdef USE_INSTANCING_COLOR
      vColor = instanceColor;
    #else
      vColor = vec3(1.0);
    #endif

    float finalScale = uStarScale * aStarState.x;
    vec3 localVertex = position * finalScale;
    vec3 worldCenter = aStarPos;

    // Analytical smooth unit-sphere normal avoids flat facets on IcosahedronGeometry
    vec3 smoothNormal = normalize(position);
    vViewNormal = normalize(normalMatrix * smoothNormal);

    vec4 mvCenter = modelViewMatrix * vec4(worldCenter, 1.0);
    vViewDir = normalize(-mvCenter.xyz);

    vAlpha = aStarState.y;
    vBrightness = aStarFx.x;

    vec4 mvPosition = modelViewMatrix * vec4(worldCenter + localVertex, 1.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const STAR_FRAGMENT_SHADER = /* glsl */ `
  uniform float uGlowIntensity;

  varying vec3 vViewNormal;
  varying vec3 vViewDir;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vBrightness;

  void main() {
    if (vAlpha <= 0.002) discard;

    // View-angle dot product: 1.0 at center facing camera, 0.0 at outer silhouette
    float facing = clamp(dot(normalize(vViewNormal), normalize(vViewDir)), 0.0, 1.0);

    // Exact projected radial distance from star center (0.0 center -> 1.0 outer edge)
    float radialDist = clamp(sqrt(max(0.0, 1.0 - facing * facing)) / 0.92, 0.0, 1.0);

    // Inner Core (0% - 25% radius): intense hot white core
    float coreMask = 1.0 - smoothstep(0.0, 0.25, radialDist);
    float coreGlow = pow(coreMask, 1.45) * 1.95;

    // Outer Sphere / Halo (25% - 100% radius): smooth exponential falloff tinted by star color
    float rimFade = 1.0 - smoothstep(0.68, 1.0, radialDist);
    float halo = exp(-3.0 * radialDist) * rimFade;

    // Clean 0.0 alpha at the outer edge for seamless additive overlap
    float alpha = clamp(halo * 0.94 + coreMask * 0.90, 0.0, 1.0) * vAlpha;
    if (alpha <= 0.002) discard;

    vec3 color = (vColor * halo * 1.2) + (vec3(1.0) * coreGlow);
    color *= uGlowIntensity * vBrightness;

    gl_FragColor = vec4(color, alpha);
  }
`;

// Glowing singularity ring shown while pulling stars with left-click / touch
const RIPPLE_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RIPPLE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uIntensity;
  uniform float uRipple;
  varying vec2 vUv;

  void main() {
    if (uIntensity <= 0.005) discard;
    vec2 centered = vUv - 0.5;
    float d = length(centered) * 2.0; // 0 at center -> 1 at circle edge
    if (d > 1.0) discard;

    // Small crisp subtle circular ring (no bright milky glow or square wash)
    float ringPos = 0.28 + uRipple * 0.56;
    float ringWidth = 0.028;
    float ring = exp(-pow((d - ringPos) / ringWidth, 2.0)) * (1.0 - uRipple * 0.72);
    float centerDot = exp(-pow(d / 0.10, 2.0)) * 0.35;

    float outerFade = 1.0 - smoothstep(0.84, 1.0, d);
    vec3 col = mix(vec3(0.70, 0.86, 1.0), vec3(0.82, 0.72, 1.0), d);
    float a = (ring * 0.34 + centerDot * 0.22) * outerFade * uIntensity;
    if (a <= 0.002) discard;

    gl_FragColor = vec4(col * 0.55, a);
  }
`;

// =============================================================================
// HELPERS
// =============================================================================
function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / Math.max(1e-5, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

// =============================================================================
// PROCEDURAL 3D VR HEADSET FACE SAMPLER (~2,550 particles)
// Sculpted sleek modern XR headset: curved wraparound visor + nose bridge arch +
// recessed dual optical lenses + tapered housing shell + sweeping temple straps +
// top arch stabilizer + rear cradle pad + hinge dial & digital crown details.
// =============================================================================
function generateVRHeadsetParticles(palette, isCompact = false) {
  const points = [];
  const scaleFactor = isCompact ? 0.65 : 1.0;
  const density = isCompact ? 0.72 : 1.0;
  const count = (n) => Math.max(12, Math.round(n * density));

  const visorA = 2.48;      // half-width
  const visorB = 1.18;      // half-height
  const superP = 3.2;       // rounded-rectangle superellipse exponent
  const housingDepth = 1.48;

  const pickCosmic = () => palette[Math.floor(Math.random() * palette.length)];
  const pickLens = () => LENS_PALETTE[Math.floor(Math.random() * LENS_PALETTE.length)];

  // Curved wraparound Z profile for visor front surface
  function visorFrontZ(x, y) {
    const nx = x / visorA;
    const ny = y / visorB;
    const rSq = clamp(nx * nx + ny * ny, 0, 1.4);
    return 1.55 - 0.165 * x * x - 0.065 * y * y + 0.24 * Math.max(0, 1 - rSq);
  }

  // Smooth bottom-center nose bridge arch height
  function noseCutY(x) {
    return -1.24 + 0.84 * Math.exp(-Math.pow(x / 0.56, 2));
  }

  function isInsideVisor(x, y) {
    const superVal =
      Math.pow(Math.abs(x) / visorA, superP) + Math.pow(Math.abs(y) / visorB, superP);
    if (superVal > 1.0) return false;
    if (y < noseCutY(x)) return false;
    return true;
  }

  // Superellipse perimeter point for angle t in [0, 2pi)
  function visorPerimeter(t, scale = 1.0) {
    const ct = Math.cos(t);
    const st = Math.sin(t);
    const exp = 2.0 / superP;
    const x = Math.sign(ct) * Math.pow(Math.abs(ct), exp) * visorA * scale;
    let y = Math.sign(st) * Math.pow(Math.abs(st), exp) * visorB * scale;
    // Hug the curved nose bridge cutout smoothly on the bottom rim
    const nyCut = noseCutY(x) * scale;
    if (y < nyCut) y = nyCut;
    return { x, y };
  }

  function pushPoint(x, y, z, colorHex, size = 1.0) {
    points.push({ x, y, z, colorHex, size });
  }

  // 1. Curved Front Glass Visor Faces (random uniform sampling across front surface)
  const frontFaceTarget = count(640);
  let attempts = 0;
  let added = 0;
  while (added < frontFaceTarget && attempts < frontFaceTarget * 6) {
    attempts++;
    const x = (Math.random() * 2 - 1) * visorA;
    const y = (Math.random() * 2 - 1) * visorB;
    if (!isInsideVisor(x, y)) continue;
    const z = visorFrontZ(x, y);
    pushPoint(x, y, z, pickCosmic(), 0.72 + Math.random() * 0.5);
    added++;
  }

  // 2. Crisp Front Visor Bezel Rim (gives razor-sharp hologram silhouette)
  const frontRimCount = count(240);
  for (let i = 0; i < frontRimCount; i++) {
    const t = (i / frontRimCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.015;
    const { x, y } = visorPerimeter(t, 1.0);
    const z = visorFrontZ(x, y) - 0.02;
    pushPoint(x, y, z, Math.random() < 0.45 ? '#ffffff' : pickCosmic(), 0.85 + Math.random() * 0.45);
  }

  // 3. Secondary Bevel Rim (subtle glass depth step right behind front edge)
  const bevelCount = count(120);
  for (let i = 0; i < bevelCount; i++) {
    const t = (i / bevelCount) * Math.PI * 2;
    const { x, y } = visorPerimeter(t, 0.99);
    const z = visorFrontZ(x, y) - 0.24;
    pushPoint(x, y, z, pickCosmic(), 0.7 + Math.random() * 0.35);
  }

  // 4. Tapered Main Housing Side / Top / Bottom Faces
  const shellFaceCount = count(540);
  for (let i = 0; i < shellFaceCount; i++) {
    const t = Math.random() * Math.PI * 2;
    const u = Math.random(); // 0 = front bezel -> 1 = rear face-gasket rim
    const taper = lerp(1.0, 0.90, u);
    const { x, y } = visorPerimeter(t, taper);
    const zFront = visorFrontZ(x / taper, y / taper);
    const z = zFront - u * housingDepth;
    pushPoint(x, y, z, pickCosmic(), 0.66 + Math.random() * 0.44);
  }

  // 5. Rear Facial Interface / Cushion Rim
  const rearRimCount = count(190);
  for (let i = 0; i < rearRimCount; i++) {
    const t = (i / rearRimCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.02;
    const { x, y } = visorPerimeter(t, 0.90);
    const z = visorFrontZ(x / 0.90, y / 0.90) - housingDepth;
    pushPoint(x, y, z, pickCosmic(), 0.76 + Math.random() * 0.38);
  }

  // 6. Dual Recessed Optical Lenses (instant VR headset recognition!)
  const lensCenters = [-1.02, 1.02];
  for (const cx of lensCenters) {
    const outerR = 0.58;
    const innerR = 0.34;
    const baseZ = 0.88;

    // Outer glowing optical ring
    const outerRingCount = count(64);
    for (let i = 0; i < outerRingCount; i++) {
      const a = (i / outerRingCount) * Math.PI * 2;
      const x = cx + Math.cos(a) * outerR;
      const y = -0.02 + Math.sin(a) * outerR;
      pushPoint(x, y, baseZ, pickLens(), 0.88 + Math.random() * 0.42);
    }

    // Inner lens ring
    const innerRingCount = count(36);
    for (let i = 0; i < innerRingCount; i++) {
      const a = (i / innerRingCount) * Math.PI * 2;
      const x = cx + Math.cos(a) * innerR;
      const y = -0.02 + Math.sin(a) * innerR;
      pushPoint(x, y, baseZ + 0.06, Math.random() < 0.55 ? '#ffffff' : '#66ffff', 0.82 + Math.random() * 0.35);
    }

    // Random points across lens dome face
    const domeCount = count(36);
    for (let i = 0; i < domeCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * outerR;
      const x = cx + Math.cos(a) * r;
      const y = -0.02 + Math.sin(a) * r;
      const z = baseZ + 0.14 * (1 - (r / outerR) * (r / outerR));
      pushPoint(x, y, z, pickLens(), 0.68 + Math.random() * 0.35);
    }
  }

  // 7. Left & Right Rigid Sweeping Side Headband Straps
  const strapPtsPerSide = count(155);
  for (const side of [-1, 1]) {
    const p0 = new THREE.Vector3(side * 2.26, 0.08, 0.25);
    const p1 = new THREE.Vector3(side * 2.66, 0.06, -1.15);
    const p2 = new THREE.Vector3(side * 2.38, -0.10, -2.55);
    const p3 = new THREE.Vector3(side * 1.42, -0.18, -3.28);
    const curve = new THREE.CubicBezierCurve3(p0, p1, p2, p3);

    for (let i = 0; i < strapPtsPerSide; i++) {
      const u = Math.random();
      const pos = curve.getPoint(u);
      const strapH = lerp(0.46, 0.34, u);
      const vOff = (Math.random() - 0.5) * strapH;
      const thickOff = (Math.random() - 0.5) * 0.14;
      pushPoint(pos.x + side * thickOff, pos.y + vOff, pos.z, pickCosmic(), 0.68 + Math.random() * 0.42);
    }
  }

  // 8. Top Over-Head Stabilizer Arch Strap
  const topStrapCurve = new THREE.CubicBezierCurve3(
    new THREE.Vector3(0, 1.12, 0.48),
    new THREE.Vector3(0, 2.52, -0.45),
    new THREE.Vector3(0, 2.32, -2.35),
    new THREE.Vector3(0, 0.44, -3.38)
  );
  const topStrapCount = count(165);
  for (let i = 0; i < topStrapCount; i++) {
    const u = Math.random();
    const pos = topStrapCurve.getPoint(u);
    const widthHalf = 0.27;
    const xOff = (Math.random() * 2 - 1) * widthHalf;
    const thickOff = (Math.random() - 0.5) * 0.1;
    pushPoint(pos.x + xOff, pos.y + thickOff, pos.z, pickCosmic(), 0.68 + Math.random() * 0.42);
  }

  // 9. Rear Curved Head Cradle Pad / Cushion Ring
  const cradleCount = count(220);
  for (let i = 0; i < cradleCount; i++) {
    const t = Math.random() * Math.PI * 2;
    const radial = i < cradleCount * 0.58 ? 0.88 + Math.random() * 0.12 : Math.sqrt(Math.random());
    const x = Math.cos(t) * 1.54 * radial;
    const y = -0.14 + Math.sin(t) * 0.72 * radial;
    const z = -3.48 + 0.18 * x * x + (Math.random() - 0.5) * 0.14;
    pushPoint(x, y, z, pickCosmic(), 0.66 + Math.random() * 0.44);
  }

  // 10. Side Audio/Hinge Dial Rings + Top-Right Digital Crown
  for (const side of [-1, 1]) {
    const dialCount = count(28);
    for (let i = 0; i < dialCount; i++) {
      const a = (i / dialCount) * Math.PI * 2;
      const y = 0.08 + Math.sin(a) * 0.30;
      const z = 0.25 + Math.cos(a) * 0.30;
      pushPoint(side * 2.42, y, z, '#ffffff', 0.8 + Math.random() * 0.3);
    }
  }
  const crownCount = count(22);
  for (let i = 0; i < crownCount; i++) {
    const a = (i / crownCount) * Math.PI * 2;
    pushPoint(1.70 + Math.cos(a) * 0.17, 1.18, 0.78 + Math.sin(a) * 0.17, '#66ffff', 0.82);
  }

  // Center pivot slightly inside the headset volume so gentle 3D rotation feels natural
  const centerOffsetZ = 0.78;
  for (let i = 0; i < points.length; i++) {
    points[i].x *= scaleFactor;
    points[i].y *= scaleFactor;
    points[i].z = (points[i].z + centerOffsetZ) * scaleFactor;
  }

  return points;
}

// =============================================================================
// MAIN COMPONENT FACTORY
// =============================================================================
export function initGalaxyStarfield(options = {}) {
  const {
    canvas = document.getElementById('holo-particles-canvas'),
    starScale = STAR_SCALE,
    glowIntensity = GLOW_INTENSITY,
    entranceDuration = ENTRANCE_DURATION,
    scatterDistance = SCATTER_DISTANCE,
    scrollDamping = SCROLL_DAMPING,
    palette = COSMIC_PALETTE,
    enableBloom = true,
    waitForPreloader = true,
  } = options;

  if (!canvas) {
    console.warn('[VRStarfield] Canvas element not found. Initialization skipped.');
    return { dispose() {}, restartEntrance() {} };
  }

  const prefersReducedMotion =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isMobile = () => window.innerWidth < 768;

  const introStage = document.getElementById('vr-intro-stage');
  const scrollCue = document.getElementById('vr-scroll-cue');

  // ---------------------------------------------------------------------------
  // 1. RENDERER, SCENE, CAMERA & POST-PROCESSING
  // ---------------------------------------------------------------------------
  const getSize = () => ({
    width: Math.max(1, window.innerWidth),
    height: Math.max(1, window.innerHeight),
  });

  const { width: initW, height: initH } = getSize();

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
  } catch (err) {
    console.error('[VRStarfield] WebGL renderer initialization failed:', err);
    return { dispose() {}, restartEntrance() {} };
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(initW, initH, false);
  renderer.setClearColor(0x000000, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#000000');

  const camera = new THREE.PerspectiveCamera(46, initW / initH, 0.1, 180);
  camera.position.set(0, 0.55, 11.4);

  let composer = null;
  let bloomPass = null;
  if (enableBloom) {
    try {
      const renderTarget = new THREE.WebGLRenderTarget(initW, initH, {
        type: THREE.HalfFloatType,
        samples: 0,
      });
      composer = new EffectComposer(renderer, renderTarget);
      composer.addPass(new RenderPass(scene, camera));

      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(initW, initH),
        BLOOM_STRENGTH,
        BLOOM_RADIUS,
        BLOOM_THRESHOLD
      );
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
    } catch (err) {
      console.warn('[VRStarfield] Post-processing bloom unavailable, using direct render:', err);
      composer = null;
      bloomPass = null;
    }
  }

  // Small crisp circular gravity indicator ring
  const rippleGeo = new THREE.PlaneGeometry(1.15, 1.15);
  const rippleMat = new THREE.ShaderMaterial({
    vertexShader: RIPPLE_VERTEX_SHADER,
    fragmentShader: RIPPLE_FRAGMENT_SHADER,
    uniforms: {
      uIntensity: { value: 0 },
      uRipple: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const rippleMesh = new THREE.Mesh(rippleGeo, rippleMat);
  rippleMesh.renderOrder = 10;
  scene.add(rippleMesh);

  // ---------------------------------------------------------------------------
  // 2. BUILD SINGLE-DRAW INSTANCED PARTICLE FIELD FROM VR HEADSET FACES
  // ---------------------------------------------------------------------------
  const vrPoints = generateVRHeadsetParticles(palette, isMobile());
  const starCount = vrPoints.length;

  const starGeometry = new THREE.IcosahedronGeometry(1, 1);

  const basePos = new Float32Array(starCount * 3);
  const scatterDir = new Float32Array(starCount * 3);
  const curPos = new Float32Array(starCount * 3);
  const vel = new Float32Array(starCount * 3);
  const driftPos = new Float32Array(starCount * 3);
  const driftVel = new Float32Array(starCount * 3);

  const entranceDelay = new Float32Array(starCount);
  const entranceDur = new Float32Array(starCount);
  const sizeMult = new Float32Array(starCount);
  const speedMult = new Float32Array(starCount);
  const swirlMult = new Float32Array(starCount);
  const phaseArr = new Float32Array(starCount);
  // Exact final 14 (81ce58e) air-particle physics seeds & attributes
  const airSeedX = new Float32Array(starCount);
  const airSeedY = new Float32Array(starCount);
  const airDriftSpeed = new Float32Array(starCount);
  const airDepth = new Float32Array(starCount);
  const airX = new Float32Array(starCount); // screen-space px X (exact final 14 sim)
  const airY = new Float32Array(starCount); // screen-space px Y (exact final 14 sim)
  const airVx = new Float32Array(starCount);
  const airVy = new Float32Array(starCount);

  const stateArray = new Float32Array(starCount * 2);
  const fxArray = new Float32Array(starCount * 2);

  function getDriftBounds() {
    const aspect = camera.aspect || 16 / 9;
    const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * camera.position.z * 1.24;
    const halfW = halfH * aspect * 1.18;
    return { halfW, halfH, halfZ: 7.0 };
  }

  const initBounds = getDriftBounds();
  const timeScale = entranceDuration / 3.1;
  const jitter = new THREE.Vector3();
  const outDir = new THREE.Vector3();

  // Shuffle appearance order completely randomly across ALL faces of the VR headset
  const order = Array.from({ length: starCount }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = order[i];
    order[i] = order[j];
    order[j] = tmp;
  }

  for (let i = 0; i < starCount; i++) {
    const i3 = i * 3;
    const i2 = i * 2;
    const pt = vrPoints[i];

    basePos[i3] = pt.x;
    basePos[i3 + 1] = pt.y;
    basePos[i3 + 2] = pt.z;

    curPos[i3] = pt.x;
    curPos[i3 + 1] = pt.y;
    curPos[i3 + 2] = pt.z;

    // Outward scatter vector: normalize(basePosition + randomJitter)
    jitter.set(
      (Math.random() - 0.5) * 4.2,
      (Math.random() - 0.5) * 4.2,
      (Math.random() - 0.5) * 4.2
    );
    outDir.set(pt.x, pt.y, pt.z).add(jitter);
    if (outDir.lengthSq() < 1e-4) {
      outDir.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5);
    }
    outDir.normalize();

    scatterDir[i3] = outDir.x;
    scatterDir[i3 + 1] = outDir.y;
    scatterDir[i3 + 2] = outDir.z;

    // Even random staggered appearance across all faces (0.0 -> ~2.3s delay, 0.55..0.95s ease-out)
    const rank = order[i] / Math.max(1, starCount - 1);
    entranceDelay[i] = rank * 2.25 * timeScale;
    entranceDur[i] = (0.52 + Math.random() * 0.42) * timeScale;
    sizeMult[i] = pt.size;

    speedMult[i] = 0.65 + Math.random() * 1.15;
    swirlMult[i] = (Math.random() - 0.5) * 2.0;
    phaseArr[i] = Math.random() * Math.PI * 2;

    // Drifting deep-space star coordinates across full viewport
    driftPos[i3] = (Math.random() * 2 - 1) * initBounds.halfW;
    driftPos[i3 + 1] = (Math.random() * 2 - 1) * initBounds.halfH;
    driftPos[i3 + 2] = (Math.random() * 2 - 1) * initBounds.halfZ - 1.5;

    // CLEARLY VISIBLE drift velocities (gliding smoothly upward & gently diagonally)
    const depthSpeed = 0.72 + Math.random() * 1.15;
    driftVel[i3] = (Math.random() - 0.42) * 0.78 * depthSpeed;
    driftVel[i3 + 1] = (0.95 + Math.random() * 1.35) * depthSpeed;
    driftVel[i3 + 2] = (Math.random() - 0.5) * 0.35;

    // Exact final 14 (81ce58e) initial air-particle physics state
    airSeedX[i] = Math.random() * 100;
    airSeedY[i] = Math.random() * 100;
    airDriftSpeed[i] = 72 + Math.random() * 95;
    airDepth[i] = 0.55 + Math.random() * 0.9;
    airX[i] = Math.random() * initW;
    airY[i] = Math.random() * initH;
    airVx[i] = (Math.random() - 0.5) * 180;
    airVy[i] = (Math.random() - 0.5) * 180;

    stateArray[i2] = 0;
    stateArray[i2 + 1] = 0;
    fxArray[i2] = 1.0;
    fxArray[i2 + 1] = phaseArr[i];
  }

  const starPosAttr = new THREE.InstancedBufferAttribute(curPos, 3);
  starPosAttr.setUsage(THREE.DynamicDrawUsage);
  const starStateAttr = new THREE.InstancedBufferAttribute(stateArray, 2);
  starStateAttr.setUsage(THREE.DynamicDrawUsage);
  const starFxAttr = new THREE.InstancedBufferAttribute(fxArray, 2);
  starFxAttr.setUsage(THREE.DynamicDrawUsage);

  starGeometry.setAttribute('aStarPos', starPosAttr);
  starGeometry.setAttribute('aStarState', starStateAttr);
  starGeometry.setAttribute('aStarFx', starFxAttr);

  const starMaterial = new THREE.ShaderMaterial({
    vertexShader: STAR_VERTEX_SHADER,
    fragmentShader: STAR_FRAGMENT_SHADER,
    uniforms: {
      uStarScale: { value: starScale },
      uGlowIntensity: { value: glowIntensity },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });

  const starMesh = new THREE.InstancedMesh(starGeometry, starMaterial, starCount);
  starMesh.frustumCulled = false;

  const identity = new THREE.Matrix4();
  const color = new THREE.Color();
  for (let i = 0; i < starCount; i++) {
    starMesh.setMatrixAt(i, identity);
    color.set(vrPoints[i].colorHex);
    starMesh.setColorAt(i, color);
  }
  starMesh.instanceMatrix.needsUpdate = true;
  if (starMesh.instanceColor) starMesh.instanceColor.needsUpdate = true;

  scene.add(starMesh);

  // ---------------------------------------------------------------------------
  // 3. INTERACTION STATE (Scroll, Gravity, Gyro, Preloader, Intro Visibility)
  // ---------------------------------------------------------------------------
  let isDisposed = false;
  let rafId = null;

  let targetIntroProgress = 0;
  let smoothIntroProgress = 0;
  let lastScrollY = window.scrollY || window.pageYOffset || 0;
  let pendingScrollDelta = 0;

  let mouseNdcX = 0;
  let mouseNdcY = 0;
  let smoothPointerX = 0;
  let smoothPointerY = 0;
  let isLeftMouseDown = false;
  let clickGravityPulse = 0;
  let gravityRipplePhase = 0;
  const cursorWorld = new THREE.Vector3(0, 0, 0);
  const pointerVec = new THREE.Vector2(0, 0);
  const raycaster = new THREE.Raycaster();
  const interactionPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);

  // Mobile gyroscope orientation
  let gyroActive = false;
  let baseTiltX = null;
  let baseTiltY = null;
  let gyroNormX = 0;
  let gyroNormY = 0;
  let smoothGyroX = 0;
  let smoothGyroY = 0;
  let gyroListenerAttached = false;

  // Stage 1 entrance clock
  let entranceStarted = false;
  let entranceElapsed = prefersReducedMotion ? entranceDuration : 0;
  let totalTime = 0;
  let prevTimestamp = performance.now();

  let preloaderObserver = null;
  let preloaderTimeout = null;

  // Compute normalized scroll across the VR intro runway (0.0 top -> 1.0 entering #home)
  function computeIntroProgress() {
    const sy = window.scrollY || window.pageYOffset || 0;
    const runway = introStage
      ? Math.max(window.innerHeight * 0.85, introStage.offsetHeight * 0.92)
      : window.innerHeight * 0.95;
    return clamp(sy / runway, 0, 1);
  }

  function syncIntroUI(sy, progress) {
    // Keep screen pure black + VR headset only at the very top (hide header/hud until scrolling into hero)
    const inIntro = introStage ? progress < 0.56 : false;
    document.body.classList.toggle('vr-intro-active', inIntro);

    if (scrollCue) {
      const ready = entranceElapsed >= entranceDuration * 0.78;
      const cueVisible = ready && progress < 0.14;
      scrollCue.classList.toggle('is-visible', cueVisible);
    }

    // Subtle 3D hero headline parallax once entering #home
    const heroIntroContainer = document.getElementById('hero-intro-container');
    const heroSection = document.getElementById('home');
    if (heroIntroContainer && !prefersReducedMotion && heroSection) {
      const rect = heroSection.getBoundingClientRect();
      const heroH = Math.max(480, heroSection.offsetHeight);
      // 0 while #home is at or entering top, rising to 1 as user scrolls past #home
      const p = clamp(-rect.top / (heroH * 0.95), 0, 1);
      const tiltX = p * 12;
      const shiftZ = -p * 100;
      const shiftY = p * 32;
      const fade = clamp(1 - p * 0.92, 0.15, 1);
      heroIntroContainer.style.transform = `translate3d(0, ${shiftY.toFixed(1)}px, ${shiftZ.toFixed(1)}px) rotateX(${tiltX.toFixed(2)}deg)`;
      heroIntroContainer.style.opacity = fade.toFixed(3);
    }
  }

  function updateCursorNdc(clientX, clientY) {
    mouseNdcX = (clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    mouseNdcY = -((clientY / Math.max(1, window.innerHeight)) * 2 - 1);
  }

  function handleScroll() {
    const sy = window.scrollY || window.pageYOffset || 0;
    pendingScrollDelta += sy - lastScrollY;
    lastScrollY = sy;
    targetIntroProgress = computeIntroProgress();
    syncIntroUI(sy, targetIntroProgress);
  }

  function handleMouseMove(e) {
    updateCursorNdc(e.clientX, e.clientY);
  }

  function handleMouseDown(e) {
    if (e.button !== 0) return;
    updateCursorNdc(e.clientX, e.clientY);
    isLeftMouseDown = true;
    clickGravityPulse = 1.0;
    gravityRipplePhase = 0;
  }

  function handleMouseUp(e) {
    if (e.button === 0) isLeftMouseDown = false;
  }

  function handleWindowBlur() {
    isLeftMouseDown = false;
  }

  function handleMouseLeave() {
    mouseNdcX = 0;
    mouseNdcY = 0;
  }

  function handleTouchStart(e) {
    if (e.touches && e.touches[0]) {
      updateCursorNdc(e.touches[0].clientX, e.touches[0].clientY);
      isLeftMouseDown = true;
      clickGravityPulse = 1.0;
      gravityRipplePhase = 0;
    }
  }

  function handleTouchMove(e) {
    if (e.touches && e.touches[0]) {
      updateCursorNdc(e.touches[0].clientX, e.touches[0].clientY);
    }
  }

  function handleTouchEnd() {
    isLeftMouseDown = false;
  }

  // Mobile Gyroscope setup
  function getScreenAngle() {
    if (window.screen && window.screen.orientation && typeof window.screen.orientation.angle === 'number') {
      return window.screen.orientation.angle;
    }
    return typeof window.orientation === 'number' ? window.orientation : 0;
  }

  function handleDeviceOrientation(e) {
    if (e.gamma === null || e.beta === null) return;
    const angle = ((getScreenAngle() % 360) + 360) % 360;
    let tiltX = e.gamma;
    let tiltY = e.beta;

    if (angle === 90) {
      tiltX = e.beta;
      tiltY = -e.gamma;
    } else if (angle === 270) {
      tiltX = -e.beta;
      tiltY = e.gamma;
    } else if (angle === 180) {
      tiltX = -e.gamma;
      tiltY = -e.beta;
    }

    if (baseTiltX === null || baseTiltY === null) {
      baseTiltX = tiltX;
      baseTiltY = tiltY;
    }

    gyroNormX = clamp(tiltX - baseTiltX, -40, 40) / 40;
    gyroNormY = clamp(tiltY - baseTiltY, -40, 40) / 40;
    gyroActive = true;
  }

  function attachGyroListener() {
    if (gyroListenerAttached || typeof window.DeviceOrientationEvent === 'undefined') return;
    gyroListenerAttached = true;
    window.addEventListener('deviceorientation', handleDeviceOrientation, { passive: true });
  }

  function requestGyroOnGesture() {
    if (
      typeof window.DeviceOrientationEvent !== 'undefined' &&
      typeof window.DeviceOrientationEvent.requestPermission === 'function'
    ) {
      window.DeviceOrientationEvent.requestPermission()
        .then((state) => {
          if (state === 'granted') attachGyroListener();
        })
        .catch(() => {});
    }
  }

  if (typeof window.DeviceOrientationEvent !== 'undefined') {
    if (typeof window.DeviceOrientationEvent.requestPermission === 'function') {
      window.addEventListener('touchstart', requestGyroOnGesture, { once: true, passive: true });
      window.addEventListener('click', requestGyroOnGesture, { once: true, passive: true });
    } else {
      attachGyroListener();
    }
  }

  function handleResize() {
    if (isDisposed) return;
    const { width, height } = getSize();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    camera.aspect = width / height;
    camera.updateProjectionMatrix();

    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);

    if (composer) {
      composer.setPixelRatio(dpr);
      composer.setSize(width, height);
    }
    if (bloomPass) {
      bloomPass.resolution.set(width, height);
    }
    targetIntroProgress = computeIntroProgress();
    syncIntroUI(window.scrollY || 0, targetIntroProgress);
  }

  window.addEventListener('scroll', handleScroll, { passive: true });
  window.addEventListener('resize', handleResize, { passive: true });
  window.addEventListener('mousemove', handleMouseMove, { passive: true });
  window.addEventListener('mousedown', handleMouseDown, { passive: true });
  window.addEventListener('mouseup', handleMouseUp, { passive: true });
  window.addEventListener('blur', handleWindowBlur);
  document.addEventListener('mouseleave', handleMouseLeave);
  window.addEventListener('touchstart', handleTouchStart, { passive: true });
  window.addEventListener('touchmove', handleTouchMove, { passive: true });
  window.addEventListener('touchend', handleTouchEnd, { passive: true });

  // Sync initial scroll state (handles hash deep-links straight to #about, #project-space, etc.)
  targetIntroProgress = computeIntroProgress();
  smoothIntroProgress = targetIntroProgress;
  syncIntroUI(lastScrollY, targetIntroProgress);

  function beginEntranceIfReady() {
    if (entranceStarted) return;
    entranceStarted = true;
    entranceElapsed = prefersReducedMotion || targetIntroProgress > 0.35 ? entranceDuration : 0;
  }

  if (!waitForPreloader || prefersReducedMotion || targetIntroProgress > 0.35) {
    beginEntranceIfReady();
  } else {
    const preloader = document.getElementById('preloader');
    if (!preloader || preloader.classList.contains('is-done')) {
      beginEntranceIfReady();
    } else {
      preloaderObserver = new MutationObserver(() => {
        if (preloader.classList.contains('is-done')) {
          beginEntranceIfReady();
          if (preloaderObserver) {
            preloaderObserver.disconnect();
            preloaderObserver = null;
          }
          if (preloaderTimeout) {
            clearTimeout(preloaderTimeout);
            preloaderTimeout = null;
          }
        }
      });
      preloaderObserver.observe(preloader, { attributes: true, attributeFilter: ['class'] });
      preloaderTimeout = setTimeout(() => {
        beginEntranceIfReady();
        if (preloaderObserver) {
          preloaderObserver.disconnect();
          preloaderObserver = null;
        }
      }, 1400);
    }
  }

  // ---------------------------------------------------------------------------
  // 4. MAIN ANIMATION LOOP
  // ---------------------------------------------------------------------------
  function animate(now) {
    if (isDisposed) return;
    rafId = requestAnimationFrame(animate);

    const dt = Math.min(0.035, Math.max(0.001, (now - prevTimestamp) / 1000));
    prevTimestamp = now;
    totalTime += dt;

    if (entranceStarted && entranceElapsed < entranceDuration + 1.5) {
      entranceElapsed += dt;
    }

    const damp = 1.0 - Math.pow(1.0 - clamp(scrollDamping, 0.01, 0.99), dt * 60);
    smoothIntroProgress += (targetIntroProgress - smoothIntroProgress) * damp;
    syncIntroUI(window.scrollY || 0, targetIntroProgress);

    smoothPointerX += (mouseNdcX - smoothPointerX) * damp;
    smoothPointerY += (mouseNdcY - smoothPointerY) * damp;

    const gyroLerp = 1.0 - Math.pow(0.001, dt);
    smoothGyroX = lerp(smoothGyroX, gyroNormX, gyroLerp * 0.45);
    smoothGyroY = lerp(smoothGyroY, gyroNormY, gyroLerp * 0.45);

    const scrollImpulse = clamp(pendingScrollDelta, -120, 120) * 0.022;
    pendingScrollDelta = 0;

    // Gravitational pull & ripple ring animation
    if (!isLeftMouseDown && clickGravityPulse > 0) {
      clickGravityPulse = Math.max(0, clickGravityPulse - dt * 1.4);
    }
    const gravityActive = isLeftMouseDown || clickGravityPulse > 0.015;
    const gravityIntensity = isLeftMouseDown ? 1.0 : clickGravityPulse;
    if (gravityActive) {
      gravityRipplePhase = (gravityRipplePhase + dt * 1.65) % 1.0;
    }

    // Gentle camera parallax
    camera.position.x = smoothPointerX * 0.48 + (gyroActive ? smoothGyroX * 0.72 : 0);
    camera.position.y = 0.55 + smoothPointerY * 0.34 + (gyroActive ? smoothGyroY * 0.5 : 0);
    camera.lookAt(0, 0, 0);

    // Project cursor onto z=0 plane for 3D gravitational singularity
    pointerVec.set(mouseNdcX, mouseNdcY);
    raycaster.setFromCamera(pointerVec, camera);
    raycaster.ray.intersectPlane(interactionPlane, cursorWorld);

    rippleMesh.position.set(cursorWorld.x, cursorWorld.y, 0.25);
    rippleMat.uniforms.uIntensity.value = gravityActive ? gravityIntensity : 0;
    rippleMat.uniforms.uRipple.value = gravityRipplePhase;

    const { halfW, halfH, halfZ } = getDriftBounds();

    // Scatter outward cleanly as intro scroll goes 0.0 -> 0.58
    const scatterPhase = smoothstep(0.0, 0.58, smoothIntroProgress);
    // Fully transition into spacious, visibly drifting background stars as hero arrives (0.30 -> 0.85)
    const driftBlend = smoothstep(0.30, 0.85, smoothIntroProgress);

    // Gentle front-3/4 showcase rotation so visor, nose bridge & dual lenses stay unmistakable
    const rotY = prefersReducedMotion
      ? 0.20
      : Math.sin(totalTime * 0.36) * 0.42 + smoothPointerX * 0.28;
    const rotX = prefersReducedMotion
      ? 0.06
      : 0.06 + Math.cos(totalTime * 0.27) * 0.09 - smoothPointerY * 0.14;
    const cosY = Math.cos(rotY);
    const sinY = Math.sin(rotY);
    const cosX = Math.cos(rotX);
    const sinX = Math.sin(rotX);

    const states = starStateAttr.array;
    const fxs = starFxAttr.array;
    const springRelax = 1.0 - Math.exp(-6.2 * dt);

    // Exact final 14 (81ce58e) screen-space <-> 3D world mapping
    const winW = Math.max(1, window.innerWidth);
    const winH = Math.max(1, window.innerHeight);
    const visibleH = 2.0 * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * camera.position.z;
    const visibleW = visibleH * (camera.aspect || winW / winH);
    const mousePxX = (mouseNdcX * 0.5 + 0.5) * winW;
    const mousePxY = (-mouseNdcY * 0.5 + 0.5) * winH;
    const scrollPxImpulse = clamp(scrollImpulse / 0.022, -100, 100);
    const airDrag = Math.pow(0.992, dt * 60);
    const airMaxSpeed = gravityActive ? 1950 : 960;
    const airMargin = 5;

    for (let i = 0; i < starCount; i++) {
      const i3 = i * 3;
      const i2 = i * 2;
      const phase = phaseArr[i];
      const spd = speedMult[i];

      // ---- Exact final 14 (81ce58e) particle physics simulation ----
      if (!prefersReducedMotion) {
        let ax = airX[i];
        let ay = airY[i];
        let avx = airVx[i];
        let avy = airVy[i];
        const adepth = airDepth[i];

        // 1. High-energy air-current turbulence + micro kinetic jitter
        const flowAngle =
          Math.sin(ax * 0.0038 + totalTime * 0.9 + airSeedX[i]) * Math.PI +
          Math.cos(ay * 0.0038 - totalTime * 0.78 + airSeedY[i]) * Math.PI * 0.75;
        avx += (Math.cos(flowAngle) * airDriftSpeed[i] + (Math.random() - 0.5) * 230) * dt;
        avy += (Math.sin(flowAngle) * airDriftSpeed[i] + (Math.random() - 0.5) * 230) * dt;

        // 2. Mobile gyroscope proportional orientation force
        if (gyroActive) {
          avx += smoothGyroX * 980 * adepth * dt;
          avy += smoothGyroY * 980 * adepth * dt;
        }

        // 3. Scroll breeze
        if (scrollPxImpulse !== 0) {
          avy -= scrollPxImpulse * 0.36 * adepth;
        }

        // 4. High-power left-click gravitational pull toward mouse cursor
        if (gravityActive) {
          const gdx = mousePxX - ax;
          const gdy = mousePxY - ay;
          const gdist = Math.hypot(gdx, gdy) || 1;
          const invDist = 1 / gdist;

          const force = gravityIntensity * (2200 + 260000 / (gdist + 55));
          const dirX = gdx * invDist;
          const dirY = gdy * invDist;
          const tangX = -dirY;
          const tangY = dirX;

          avx += (dirX * force + tangX * force * 0.36) * dt * (0.8 + adepth * 0.45);
          avy += (dirY * force + tangY * force * 0.36) * dt * (0.8 + adepth * 0.45);

          if (gdist < 48) {
            avx *= 0.91;
            avy *= 0.91;
          }
        }

        // 5. Air drag & speed clamp
        avx *= airDrag;
        avy *= airDrag;
        const speedSq = avx * avx + avy * avy;
        if (speedSq > airMaxSpeed * airMaxSpeed) {
          const s = airMaxSpeed / Math.sqrt(speedSq);
          avx *= s;
          avy *= s;
        }

        ax += avx * dt;
        ay += avy * dt;

        // 6. Screen container boundary bounce
        if (ax < airMargin) {
          ax = airMargin;
          avx = Math.abs(avx) * 0.88 + 18;
        } else if (ax > winW - airMargin) {
          ax = winW - airMargin;
          avx = -Math.abs(avx) * 0.88 - 18;
        }
        if (ay < airMargin) {
          ay = airMargin;
          avy = Math.abs(avy) * 0.88 + 18;
        } else if (ay > winH - airMargin) {
          ay = winH - airMargin;
          avy = -Math.abs(avy) * 0.88 - 18;
        }

        airX[i] = ax;
        airY[i] = ay;
        airVx[i] = avx;
        airVy[i] = avy;

        // Map screen-space px into 3D world space for rendering
        driftPos[i3] = (ax / winW - 0.5) * visibleW;
        driftPos[i3 + 1] = -(ay / winH - 0.5) * visibleH;
        driftPos[i3 + 2] = (adepth - 1.0) * 2.2;
      }

      // ---- Stage 1: Random staggered appearance across VR headset faces ----
      const rawEnt = clamp((entranceElapsed - entranceDelay[i]) / Math.max(0.001, entranceDur[i]), 0, 1);
      const entrance = 1.0 - Math.pow(1.0 - rawEnt, 3.0);

      // Base VR headset point
      const bx = basePos[i3];
      const by = basePos[i3 + 1];
      const bz = basePos[i3 + 2];

      // ---- Stage 2: Outward scatter in random 3D directions with swirl & curl ----
      const swirlAngle = scatterPhase * swirlMult[i] * 0.68 * (prefersReducedMotion ? 0.25 : 1.0);
      const cs = Math.cos(swirlAngle);
      const sn = Math.sin(swirlAngle);
      const sx0 = bx * cs - bz * sn;
      const sz0 = bx * sn + bz * cs;

      const turbAmp = prefersReducedMotion ? 0 : scatterPhase * 0.85;
      const ex = sx0 + scatterDir[i3] * (scatterPhase * scatterDistance * spd) + Math.sin(by * 0.65 + totalTime * 0.6 + phase) * turbAmp;
      const ey = by + scatterDir[i3 + 1] * (scatterPhase * scatterDistance * spd) + Math.cos(bz * 0.65 + totalTime * 0.52 + phase * 1.3) * turbAmp;
      const ez = sz0 + scatterDir[i3 + 2] * (scatterPhase * scatterDistance * spd) + Math.sin(bx * 0.65 + totalTime * 0.58 + phase * 0.7) * turbAmp;

      // Apply VR showcase rotation
      const rx = ex * cosY + ez * sinY;
      const rz1 = -ex * sinY + ez * cosY;
      const ry = ey * cosX - rz1 * sinX;
      const rz = ey * sinX + rz1 * cosX;

      // Smoothly morph from scattered VR headset -> final 14 free-air physics stars
      const targetX = lerp(rx, driftPos[i3], driftBlend);
      const targetY = lerp(ry, driftPos[i3 + 1], driftBlend);
      const targetZ = lerp(rz, driftPos[i3 + 2], driftBlend);

      // Reduce post-explosion background stars by half while keeping 100% density on VR headset
      const driftKeep = (i % 2 === 0) ? 1.0 : (1.0 - driftBlend);

      const twinkle = prefersReducedMotion
        ? 1.0
        : 0.86 + 0.14 * Math.sin(totalTime * (1.2 + spd * 0.9) + phase);
      const modeScale = lerp(1.0, DRIFT_SCALE_MULT, driftBlend);
      const finalSize = sizeMult[i] * entrance * modeScale * driftKeep * (0.94 + 0.06 * twinkle);
      const alpha = entrance * lerp(1.0, 0.72, driftBlend) * driftKeep;
      let brightness = twinkle * (1.0 + scatterPhase * 0.14);

      // Keep stars colored & crisp near cursor without blinding HDR square blowout
      if (gravityActive && driftKeep > 0.05) {
        const gdistPx = Math.hypot(mousePxX - airX[i], mousePxY - airY[i]);
        const proxFade = clamp(0.28 + (gdistPx / 130) * 0.72, 0.28, 1.0);
        brightness *= lerp(1.0, proxFade, gravityIntensity);
      }

      // Snap directly to exact final 14 physics once settled in hero/lower sections,
      // and smoothly lerp back into VR headset when scrolling up to intro
      if (driftBlend > 0.92) {
        curPos[i3] = targetX;
        curPos[i3 + 1] = targetY;
        curPos[i3 + 2] = targetZ;
      } else {
        curPos[i3] = lerp(curPos[i3], targetX, springRelax);
        curPos[i3 + 1] = lerp(curPos[i3 + 1], targetY, springRelax);
        curPos[i3 + 2] = lerp(curPos[i3 + 2], targetZ, springRelax);
      }

      states[i2] = finalSize;
      states[i2 + 1] = alpha;
      fxs[i2] = brightness;
    }

    starPosAttr.needsUpdate = true;
    starStateAttr.needsUpdate = true;
    starFxAttr.needsUpdate = true;

    if (composer) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  }

  rafId = requestAnimationFrame(animate);

  // ---------------------------------------------------------------------------
  // 5. PUBLIC API & COMPLETE RESOURCE DISPOSAL
  // ---------------------------------------------------------------------------
  return {
    restartEntrance() {
      entranceStarted = true;
      entranceElapsed = 0;
    },
    dispose() {
      if (isDisposed) return;
      isDisposed = true;

      document.body.classList.remove('vr-intro-active');

      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (preloaderObserver) {
        preloaderObserver.disconnect();
        preloaderObserver = null;
      }
      if (preloaderTimeout) {
        clearTimeout(preloaderTimeout);
        preloaderTimeout = null;
      }

      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('mouseleave', handleMouseLeave);
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      if (gyroListenerAttached) {
        window.removeEventListener('deviceorientation', handleDeviceOrientation);
        gyroListenerAttached = false;
      }

      scene.remove(starMesh);
      starMesh.dispose?.();
      starGeometry.dispose();
      starMaterial.dispose();

      scene.remove(rippleMesh);
      rippleGeo.dispose();
      rippleMat.dispose();

      if (bloomPass) bloomPass.dispose?.();
      if (composer) {
        composer.renderTarget1?.dispose();
        composer.renderTarget2?.dispose();
        composer.dispose?.();
      }
      renderer.dispose();
    },
  };
}

// =============================================================================
// AUTO-MOUNT WHEN INCLUDED DIRECTLY IN HTML
// =============================================================================
if (typeof window !== 'undefined') {
  const autoMount = () => {
    const canvas = document.getElementById('holo-particles-canvas');
    if (canvas && !window.__galaxyStarfield) {
      window.__galaxyStarfield = initGalaxyStarfield({ canvas });
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autoMount, { once: true });
  } else {
    autoMount();
  }
}
