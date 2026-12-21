/**
 * Real-Time 3D Interactive Galaxy Starfield (Three.js ES Module)
 * -----------------------------------------------------------------------------
 * Loads a vertex-cloud `.glb` asset (`/models/galaxy_stars.glb`, with Draco
 * compression support) and renders every vertex as a glowing 3D star sphere
 * in a single `THREE.InstancedMesh` draw call using a custom additive
 * inner-core + outer-halo `ShaderMaterial` and subtle `UnrealBloomPass`.
 *
 * Two-stage animation sequence:
 *   1. Initial Entrance: Random staggered scale-in & fade-in at exact `.glb`
 *      vertex coordinates over ~3.5 seconds.
 *   2. Scroll-Driven Outward Scattering: Smoothly damped scroll progress
 *      (0.0 at top -> 1.0 at bottom) disperses stars outward along precomputed
 *      vectors with subtle curl drift, rotation, and scale/brightness shifts.
 *      Scrolling back up reassembles the exact original galaxy shape.
 *
 * Usage:
 *   import { initGalaxyStarfield } from './js/galaxy-starfield.js';
 *   const starfield = initGalaxyStarfield({ canvas: document.getElementById('holo-particles-canvas') });
 *   // On unmount:
 *   starfield.dispose();
 */

import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';
import { GLTFLoader } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/loaders/DRACOLoader.js';
import { EffectComposer } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/postprocessing/OutputPass.js';

// =============================================================================
// TWEAKABLE PARAMETERS
// =============================================================================
export const STAR_SCALE = 0.085;          // Base world-space radius of each star sphere
export const GLOW_INTENSITY = 1.35;       // Overall additive core + halo brightness multiplier
export const ENTRANCE_DURATION = 3.5;     // Total Stage 1 staggered entrance duration (seconds)
export const SCATTER_DISTANCE = 18.0;     // Maximum outward scatter distance at scroll = 1.0
export const SCROLL_DAMPING = 0.08;       // Scroll interpolation damping factor (0..1 per 60fps frame)

// Asset & Scene Tuning
const MODEL_URL = '/models/galaxy_stars.glb';
const FALLBACK_MODEL_URL = '/galaxy_stars.glb';
const DRACO_DECODER_PATH = 'https://www.gstatic.com/draco/versioned/decoders/1.5.7/';
const TARGET_MODEL_RADIUS = 7.5;          // Normalized bounding radius for loaded .glb galaxies
const MAX_STARS = 3000;                   // Upper cap to keep single-draw performance silky
const PROCEDURAL_FALLBACK_COUNT = 2200;   // Used only if .glb is missing or contains 0 vertices

// Cosmic Star Palette (Cool Blue, Cyan, Warm White, Soft Yellow, Warm Orange/Red)
const COSMIC_PALETTE = [
  '#4da6ff', // Cool Blue
  '#66ffff', // Cyan
  '#ffffff', // Warm White
  '#ffe066', // Soft Yellow
  '#ff704d', // Warm Orange / Red
];

// Post-Processing Bloom Tuning
const BLOOM_STRENGTH = 0.36;
const BLOOM_RADIUS = 0.55;
const BLOOM_THRESHOLD = 0.32;

// =============================================================================
// CUSTOM GLSL SHADERS (Inner White Core + Outer Colored Additive Halo)
// =============================================================================
const STAR_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aBasePosition;
  attribute vec3 aScatterDir;
  attribute vec3 aEntrance;      // x = delay (s), y = duration (s), z = sizeMultiplier
  attribute vec3 aMotion;        // x = speedMult, y = swirlMult, z = phase

  uniform float uTime;
  uniform float uEntranceTime;
  uniform float uScroll;
  uniform float uStarScale;
  uniform float uScatterDistance;
  uniform float uReducedMotion;

  varying vec3 vViewNormal;
  varying vec3 vViewDir;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vBrightness;

  mat2 rotate2D(float angle) {
    float s = sin(angle);
    float c = cos(angle);
    return mat2(c, -s, s, c);
  }

  void main() {
    // Pass per-instance color (from InstancedMesh.setColorAt / instanceColor)
    #ifdef USE_INSTANCING_COLOR
      vColor = instanceColor;
    #else
      vColor = vec3(1.0);
    #endif

    // ---- Stage 1: Staggered Initial Entrance ----
    float delay = aEntrance.x;
    float dur = max(0.001, aEntrance.y);
    float sizeMult = aEntrance.z;

    float rawEntrance = clamp((uEntranceTime - delay) / dur, 0.0, 1.0);
    // Smooth cubic ease-out so stars glide cleanly into view
    float entrance = 1.0 - pow(1.0 - rawEntrance, 3.0);

    // ---- Stage 2: Scroll-Driven Outward Scattering ----
    float speedMult = aMotion.x;
    float swirlMult = aMotion.y;
    float phase = aMotion.z;

    float scatter = clamp(uScroll, 0.0, 1.0);
    // Ease scatter slightly so small initial scrolls feel responsive yet weighty
    float scatterEase = scatter * (0.65 + 0.35 * scatter);

    // Base position from .glb vertex cloud
    vec3 starPos = aBasePosition;

    // Subtle helical swirl around the galactic Y axis as stars disperse
    float swirlAngle = scatterEase * swirlMult * 0.85 * (1.0 - uReducedMotion * 0.7);
    starPos.xz = rotate2D(swirlAngle) * starPos.xz;

    // Interpolate outward along precomputed scatter direction
    starPos += aScatterDir * (scatterEase * uScatterDistance * speedMult);

    // Subtle curl/turbulence drift scaled smoothly by scatter progress
    if (uReducedMotion < 0.5) {
      float driftAmp = scatterEase * 0.85;
      vec3 drift = vec3(
        sin(aBasePosition.y * 0.55 + uTime * 0.42 + phase),
        cos(aBasePosition.z * 0.55 + uTime * 0.36 + phase * 1.37),
        sin(aBasePosition.x * 0.55 + uTime * 0.48 + phase * 0.79)
      ) * driftAmp;
      starPos += drift;
    }

    // Subtle scale & brightness variation during twinkle and scatter
    float twinkle = uReducedMotion > 0.5
      ? 1.0
      : (0.90 + 0.10 * sin(uTime * (1.1 + speedMult * 0.9) + phase));
    float scatterScale = 1.0 + scatterEase * (0.35 * sin(phase * 3.0) + 0.18);
    float finalScale = uStarScale * sizeMult * entrance * scatterScale * (0.94 + 0.06 * twinkle);

    // Scale sphere vertex around its center and translate to star position
    vec3 localVertex = position * finalScale;
    vec3 worldCenter = starPos;

    // Analytical smooth unit-sphere normal avoids flat facets on non-indexed IcosahedronGeometry
    vec3 smoothNormal = normalize(position);
    vViewNormal = normalize(normalMatrix * smoothNormal);

    vec4 mvCenter = modelViewMatrix * vec4(worldCenter, 1.0);
    vViewDir = normalize(-mvCenter.xyz);

    vAlpha = entrance;
    vBrightness = twinkle * (1.0 + scatterEase * 0.28 * (0.5 + 0.5 * cos(phase * 2.0 + uTime * 0.7)));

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
    // Scale in slightly so alpha reaches 0.0 cleanly inside the icosahedron silhouette
    float radialDist = clamp(sqrt(max(0.0, 1.0 - facing * facing)) / 0.90, 0.0, 1.0);

    // Inner Core (0% - 25% radius): intense hot white core
    float coreMask = 1.0 - smoothstep(0.0, 0.25, radialDist);
    float coreGlow = pow(coreMask, 1.45) * 1.9;

    // Outer Sphere / Halo (25% - 100% radius): smooth exponential falloff tinted by star color
    float rimFade = 1.0 - smoothstep(0.70, 1.0, radialDist);
    float halo = exp(-3.1 * radialDist) * rimFade;

    // Guarantee clean 0.0 alpha at the outer edge for seamless additive overlap
    float alpha = clamp(halo * 0.90 + coreMask * 0.85, 0.0, 1.0) * vAlpha;
    if (alpha <= 0.002) discard;

    // Combine hot white inner core with star-colored outer halo
    vec3 color = (vColor * halo * 1.15) + (vec3(1.0) * coreGlow);
    color *= uGlowIntensity * vBrightness;

    gl_FragColor = vec4(color, alpha);
  }
`;

// =============================================================================
// HELPERS: VERTEX EXTRACTION, NORMALIZATION & PROCEDURAL FALLBACK
// =============================================================================
function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/**
 * Traverse a loaded GLTF scene (meshes and point clouds) and extract all
 * world-space vertex positions into an array of `THREE.Vector3` targets.
 */
function extractVerticesFromScene(root) {
  const positions = [];
  const tempVec = new THREE.Vector3();

  root.updateMatrixWorld(true);
  root.traverse((child) => {
    if (!child.isMesh && !child.isPoints) return;
    const posAttr = child.geometry?.attributes?.position;
    if (!posAttr || posAttr.count === 0) return;

    for (let i = 0; i < posAttr.count; i++) {
      tempVec.fromBufferAttribute(posAttr, i);
      tempVec.applyMatrix4(child.matrixWorld);
      if (Number.isFinite(tempVec.x) && Number.isFinite(tempVec.y) && Number.isFinite(tempVec.z)) {
        positions.push(tempVec.clone());
      }
    }
  });

  // Remove exact/near-duplicate vertices produced by indexed/unindexed triangle corners
  // while keeping the cloud crisp and evenly distributed.
  if (positions.length > MAX_STARS * 1.25) {
    const seen = new Set();
    const deduped = [];
    const quant = 1000;
    for (let i = 0; i < positions.length; i++) {
      const p = positions[i];
      const key = `${Math.round(p.x * quant)},${Math.round(p.y * quant)},${Math.round(p.z * quant)}`;
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(p);
      }
    }
    if (deduped.length > 0) {
      positions.length = 0;
      positions.push(...deduped);
    }
  }

  // Uniformly stride-downsample if vertex count exceeds MAX_STARS
  if (positions.length > MAX_STARS) {
    const sampled = [];
    const step = positions.length / MAX_STARS;
    for (let i = 0; i < MAX_STARS; i++) {
      sampled.push(positions[Math.floor(i * step)]);
    }
    return sampled;
  }

  return positions;
}

/**
 * Center the extracted vertex cloud at the origin and normalize its radius
 * so any exported `.glb` frames consistently in front of the camera.
 */
function normalizePositions(positions, targetRadius = TARGET_MODEL_RADIUS) {
  if (positions.length === 0) return positions;

  const box = new THREE.Box3();
  for (let i = 0; i < positions.length; i++) {
    box.expandByPoint(positions[i]);
  }

  const center = new THREE.Vector3();
  box.getCenter(center);

  let maxDistSq = 0;
  for (let i = 0; i < positions.length; i++) {
    positions[i].sub(center);
    const dSq = positions[i].lengthSq();
    if (dSq > maxDistSq) maxDistSq = dSq;
  }

  const maxDist = Math.sqrt(maxDistSq);
  if (maxDist > 1e-5) {
    const scale = targetRadius / maxDist;
    for (let i = 0; i < positions.length; i++) {
      positions[i].multiplyScalar(scale);
    }
  }

  return positions;
}

/**
 * Generates a realistic 3D barred/spiral galaxy vertex cloud (~2,200 stars)
 * as a graceful fallback if `/models/galaxy_stars.glb` is missing or empty.
 */
function generateFallbackGalaxy(count = PROCEDURAL_FALLBACK_COUNT) {
  const positions = [];
  const arms = 4;
  const maxRadius = TARGET_MODEL_RADIUS;
  const tilt = new THREE.Euler(THREE.MathUtils.degToRad(58), 0, THREE.MathUtils.degToRad(-18));

  for (let i = 0; i < count; i++) {
    const p = new THREE.Vector3();
    const roll = Math.random();

    if (roll < 0.14) {
      // Dense luminous core bulge
      const r = Math.pow(Math.random(), 2.2) * (maxRadius * 0.28);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      p.set(
        r * Math.sin(phi) * Math.cos(theta),
        r * Math.cos(phi) * 0.42,
        r * Math.sin(phi) * Math.sin(theta)
      );
    } else if (roll < 0.88) {
      // Logarithmic spiral arms
      const armIndex = i % arms;
      const rNorm = Math.pow(Math.random(), 0.78);
      const r = 0.35 + rNorm * (maxRadius * 0.96);
      const armBase = (armIndex / arms) * Math.PI * 2;
      const spin = rNorm * 3.65;
      const spread = (Math.random() - 0.5) * (0.34 + rNorm * 0.75);
      const angle = armBase + spin + spread;
      const diskThickness = (1.0 - rNorm * 0.65) * 0.78;
      p.set(
        Math.cos(angle) * r,
        (Math.random() - 0.5) * diskThickness * (0.4 + Math.random()),
        Math.sin(angle) * r
      );
    } else {
      // Sparse deep-space halo stars
      const r = maxRadius * (0.55 + Math.random() * 0.85);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      p.set(
        r * Math.sin(phi) * Math.cos(theta),
        r * Math.cos(phi) * 0.62,
        r * Math.sin(phi) * Math.sin(theta)
      );
    }

    p.applyEuler(tilt);
    positions.push(p);
  }

  return positions;
}

/**
 * Loads a GLB file via GLTFLoader with DRACOLoader enabled.
 */
function loadGLB(loader, url) {
  return new Promise((resolve, reject) => {
    loader.load(url, resolve, undefined, reject);
  });
}

// =============================================================================
// MAIN COMPONENT FACTORY
// =============================================================================
export function initGalaxyStarfield(options = {}) {
  const {
    canvas = document.getElementById('holo-particles-canvas'),
    modelUrl = MODEL_URL,
    scrollContainer = null,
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
    console.warn('[GalaxyStarfield] Canvas element not found. Initialization skipped.');
    return { dispose() {}, restartEntrance() {}, setScrollProgress() {} };
  }

  const prefersReducedMotion =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------------------------------------------------------------------------
  // 1. RENDERER, SCENE, CAMERA & POST-PROCESSING
  // ---------------------------------------------------------------------------
  const getSize = () => ({
    width: Math.max(1, window.innerWidth),
    height: Math.max(1, window.innerHeight),
  });

  const { width: initW, height: initH } = getSize();

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(initW, initH, false);
  renderer.setClearColor(0x000000, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#000000');

  const camera = new THREE.PerspectiveCamera(52, initW / initH, 0.1, 160);
  camera.position.set(0, 0.35, 16.5);

  const galaxyGroup = new THREE.Group();
  scene.add(galaxyGroup);

  // Subtle UnrealBloomPass over HDR render target for luminous inner cores
  let composer = null;
  let bloomPass = null;
  if (enableBloom) {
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
  }

  // ---------------------------------------------------------------------------
  // 2. LOADERS (GLTFLoader + DRACOLoader)
  // ---------------------------------------------------------------------------
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath(DRACO_DECODER_PATH);
  dracoLoader.preload();

  const gltfLoader = new GLTFLoader();
  gltfLoader.setDRACOLoader(dracoLoader);

  // ---------------------------------------------------------------------------
  // 3. STATE & INTERACTION (Scroll, Pointer Parallax, Preloader Sync)
  // ---------------------------------------------------------------------------
  let starMesh = null;
  let starGeometry = null;
  let starMaterial = null;
  let isDisposed = false;
  let rafId = null;

  let targetScroll = 0;
  let smoothScroll = 0;
  let manualScrollOverride = null;

  let pointerX = 0;
  let pointerY = 0;
  let smoothPointerX = 0;
  let smoothPointerY = 0;

  let entranceStarted = false;
  let entranceElapsed = prefersReducedMotion ? entranceDuration : 0;
  let totalTime = 0;
  let prevTimestamp = performance.now();

  let preloaderObserver = null;
  let preloaderTimeout = null;

  function computeScrollProgress() {
    if (manualScrollOverride !== null) {
      return clamp(manualScrollOverride, 0, 1);
    }
    if (scrollContainer) {
      const rect = scrollContainer.getBoundingClientRect();
      const maxScroll = Math.max(1, scrollContainer.offsetHeight - window.innerHeight);
      return clamp(-rect.top / maxScroll, 0, 1);
    }
    const maxScroll = Math.max(
      1,
      document.documentElement.scrollHeight - window.innerHeight
    );
    return clamp((window.scrollY || window.pageYOffset || 0) / maxScroll, 0, 1);
  }

  function updateHeroScrollParallax(scrollY) {
    const heroIntroContainer = document.getElementById('hero-intro-container');
    if (!heroIntroContainer || prefersReducedMotion) return;
    const heroSection = document.getElementById('home');
    const heroH = heroSection ? Math.max(480, heroSection.offsetHeight) : window.innerHeight;
    const p = clamp(scrollY / (heroH * 0.95), 0, 1);
    const tiltX = p * 12;
    const shiftZ = -p * 100;
    const shiftY = p * 32;
    const fade = clamp(1 - p * 0.92, 0.15, 1);
    heroIntroContainer.style.transform = `translate3d(0, ${shiftY.toFixed(1)}px, ${shiftZ.toFixed(1)}px) rotateX(${tiltX.toFixed(2)}deg)`;
    heroIntroContainer.style.opacity = fade.toFixed(3);
  }

  function handleScroll() {
    targetScroll = computeScrollProgress();
    updateHeroScrollParallax(window.scrollY || window.pageYOffset || 0);
  }

  function handlePointerMove(e) {
    pointerX = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    pointerY = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
  }

  function handlePointerLeave() {
    pointerX = 0;
    pointerY = 0;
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
  }

  window.addEventListener('scroll', handleScroll, { passive: true });
  window.addEventListener('resize', handleResize, { passive: true });
  window.addEventListener('mousemove', handlePointerMove, { passive: true });
  document.addEventListener('mouseleave', handlePointerLeave);
  targetScroll = computeScrollProgress();
  smoothScroll = targetScroll;

  function beginEntranceIfReady() {
    if (entranceStarted) return;
    entranceStarted = true;
    entranceElapsed = prefersReducedMotion ? entranceDuration : 0;
  }

  if (!waitForPreloader || prefersReducedMotion) {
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
      // Safety fallback in case preloader never dismisses
      preloaderTimeout = setTimeout(() => {
        beginEntranceIfReady();
        if (preloaderObserver) {
          preloaderObserver.disconnect();
          preloaderObserver = null;
        }
      }, 1500);
    }
  }

  // ---------------------------------------------------------------------------
  // 4. BUILD INSTANCED STARFIELD FROM VERTEX POSITIONS
  // ---------------------------------------------------------------------------
  function buildStarMesh(basePositions) {
    if (isDisposed || basePositions.length === 0) return;

    const count = basePositions.length;

    // Low-poly smooth sphere rendered in ONE draw call for all stars
    starGeometry = new THREE.IcosahedronGeometry(1, 1);

    const basePosArray = new Float32Array(count * 3);
    const scatterDirArray = new Float32Array(count * 3);
    const entranceArray = new Float32Array(count * 3);
    const motionArray = new Float32Array(count * 3);

    // Scale delay/duration cleanly to ENTRANCE_DURATION (default 3.5s -> delay 0..2.5s, dur 0.8..1.4s)
    const timeScale = entranceDuration / 3.5;

    const jitter = new THREE.Vector3();
    const outDir = new THREE.Vector3();

    for (let i = 0; i < count; i++) {
      const p = basePositions[i];
      const i3 = i * 3;

      basePosArray[i3] = p.x;
      basePosArray[i3 + 1] = p.y;
      basePosArray[i3 + 2] = p.z;

      // Precompute random outward direction vector: normalize(basePosition + randomJitter)
      jitter.set(
        (Math.random() - 0.5) * 4.5,
        (Math.random() - 0.5) * 4.5,
        (Math.random() - 0.5) * 4.5
      );
      outDir.copy(p).add(jitter);
      if (outDir.lengthSq() < 1e-4) {
        outDir.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5);
      }
      outDir.normalize();

      scatterDirArray[i3] = outDir.x;
      scatterDirArray[i3 + 1] = outDir.y;
      scatterDirArray[i3 + 2] = outDir.z;

      // Stage 1: random delay (0.0s - 2.5s) and smooth duration (0.8s - 1.4s)
      const delay = Math.random() * 2.5 * timeScale;
      const duration = (0.8 + Math.random() * 0.6) * timeScale;
      // Subtle star radius variety (brighter giants + delicate dust stars)
      const sizeMult = Math.random() < 0.12
        ? 1.25 + Math.random() * 0.55
        : 0.55 + Math.random() * 0.72;

      entranceArray[i3] = delay;
      entranceArray[i3 + 1] = duration;
      entranceArray[i3 + 2] = sizeMult;

      // Stage 2: random radial speed multiplier, swirl rotation multiplier, phase
      motionArray[i3] = 0.55 + Math.random() * 1.15;
      motionArray[i3 + 1] = (Math.random() - 0.5) * 2.2;
      motionArray[i3 + 2] = Math.random() * Math.PI * 2;
    }

    starGeometry.setAttribute(
      'aBasePosition',
      new THREE.InstancedBufferAttribute(basePosArray, 3)
    );
    starGeometry.setAttribute(
      'aScatterDir',
      new THREE.InstancedBufferAttribute(scatterDirArray, 3)
    );
    starGeometry.setAttribute(
      'aEntrance',
      new THREE.InstancedBufferAttribute(entranceArray, 3)
    );
    starGeometry.setAttribute(
      'aMotion',
      new THREE.InstancedBufferAttribute(motionArray, 3)
    );

    starMaterial = new THREE.ShaderMaterial({
      vertexShader: STAR_VERTEX_SHADER,
      fragmentShader: STAR_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uEntranceTime: { value: entranceElapsed },
        uScroll: { value: smoothScroll },
        uStarScale: { value: starScale },
        uScatterDistance: { value: scatterDistance },
        uGlowIntensity: { value: glowIntensity },
        uReducedMotion: { value: prefersReducedMotion ? 1.0 : 0.0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });

    starMesh = new THREE.InstancedMesh(starGeometry, starMaterial, count);
    // Keep frustum culling disabled because positions displace dynamically on the GPU
    starMesh.frustumCulled = false;

    const identity = new THREE.Matrix4();
    const color = new THREE.Color();
    const paletteColors = palette.map((hex) => new THREE.Color(hex));

    for (let i = 0; i < count; i++) {
      starMesh.setMatrixAt(i, identity);
      // Assign random cosmic palette color via native instanceColor attribute
      color.copy(paletteColors[Math.floor(Math.random() * paletteColors.length)]);
      starMesh.setColorAt(i, color);
    }

    starMesh.instanceMatrix.needsUpdate = true;
    if (starMesh.instanceColor) {
      starMesh.instanceColor.needsUpdate = true;
    }

    galaxyGroup.add(starMesh);
  }

  // ---------------------------------------------------------------------------
  // 5. LOAD `/models/galaxy_stars.glb` (with graceful empty/missing fallback)
  // ---------------------------------------------------------------------------
  async function loadVertexCloud() {
    const candidateUrls = [modelUrl];
    if (FALLBACK_MODEL_URL && FALLBACK_MODEL_URL !== modelUrl) {
      candidateUrls.push(FALLBACK_MODEL_URL);
    }

    for (const url of candidateUrls) {
      try {
        const gltf = await loadGLB(gltfLoader, url);
        if (isDisposed) return;

        const extracted = extractVerticesFromScene(gltf.scene);
        if (extracted.length > 0) {
          const normalized = normalizePositions(extracted, TARGET_MODEL_RADIUS);
          buildStarMesh(normalized);
          return;
        }

        console.warn(
          `[GalaxyStarfield] Loaded "${url}" but found 0 mesh/point vertices. ` +
            'Make sure the vertex cloud is exported as mesh geometry (realize Geometry Nodes / convert curves/particles before glTF export).'
        );
      } catch {
        // Try next candidate URL quietly
      }
    }

    if (isDisposed) return;
    console.warn(
      `[GalaxyStarfield] No usable vertices found at "${modelUrl}". ` +
        `Rendering procedural spiral galaxy fallback (${PROCEDURAL_FALLBACK_COUNT} stars).`
    );
    buildStarMesh(generateFallbackGalaxy(PROCEDURAL_FALLBACK_COUNT));
  }

  loadVertexCloud();

  // ---------------------------------------------------------------------------
  // 6. ANIMATION LOOP (Single RAF, Frame-Rate Independent Damping)
  // ---------------------------------------------------------------------------
  function animate(now) {
    if (isDisposed) return;
    rafId = requestAnimationFrame(animate);

    const dt = Math.min(0.05, Math.max(0.001, (now - prevTimestamp) / 1000));
    prevTimestamp = now;
    totalTime += dt;

    // Advance Stage 1 entrance timer once ready
    if (entranceStarted && entranceElapsed < entranceDuration + 1.5) {
      entranceElapsed += dt;
    }

    // Frame-rate compensated damping matching SCROLL_DAMPING at 60 FPS
    const damp = 1.0 - Math.pow(1.0 - clamp(scrollDamping, 0.01, 0.99), dt * 60);
    smoothScroll += (targetScroll - smoothScroll) * damp;

    // Smooth pointer parallax
    smoothPointerX += (pointerX - smoothPointerX) * damp;
    smoothPointerY += (pointerY - smoothPointerY) * damp;

    // Update GPU uniforms (zero CPU matrix rewrites per frame)
    if (starMaterial) {
      starMaterial.uniforms.uTime.value = totalTime;
      starMaterial.uniforms.uEntranceTime.value = entranceElapsed;
      starMaterial.uniforms.uScroll.value = smoothScroll;
    }

    // Gentle living galactic rotation + subtle mouse parallax tilt
    if (!prefersReducedMotion) {
      galaxyGroup.rotation.y = totalTime * 0.045 + smoothScroll * 0.35 + smoothPointerX * 0.16;
      galaxyGroup.rotation.x = smoothPointerY * 0.11;
    } else {
      galaxyGroup.rotation.y = smoothScroll * 0.15;
    }

    camera.position.x = smoothPointerX * 0.65;
    camera.position.y = 0.35 - smoothPointerY * 0.45;
    camera.lookAt(0, 0, 0);

    if (composer) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  }

  rafId = requestAnimationFrame(animate);

  // ---------------------------------------------------------------------------
  // 7. PUBLIC API & COMPLETE RESOURCE DISPOSAL
  // ---------------------------------------------------------------------------
  return {
    restartEntrance() {
      entranceStarted = true;
      entranceElapsed = 0;
    },
    setScrollProgress(progress) {
      manualScrollOverride = progress === null ? null : clamp(progress, 0, 1);
      targetScroll = computeScrollProgress();
    },
    dispose() {
      if (isDisposed) return;
      isDisposed = true;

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
      window.removeEventListener('mousemove', handlePointerMove);
      document.removeEventListener('mouseleave', handlePointerLeave);

      if (starMesh) {
        galaxyGroup.remove(starMesh);
        starMesh.dispose?.();
        starMesh = null;
      }
      if (starGeometry) {
        starGeometry.dispose();
        starGeometry = null;
      }
      if (starMaterial) {
        starMaterial.dispose();
        starMaterial = null;
      }
      if (bloomPass) {
        bloomPass.dispose?.();
        bloomPass = null;
      }
      if (composer) {
        composer.renderTarget1?.dispose();
        composer.renderTarget2?.dispose();
        composer.dispose?.();
        composer = null;
      }

      dracoLoader.dispose();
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
