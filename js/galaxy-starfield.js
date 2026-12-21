/**
 * Real-Time 3D Interactive Galaxy Starfield (Three.js ES Module)
 * -----------------------------------------------------------------------------
 * Loads a vertex-cloud `.glb` asset (`/galaxy_stars.glb`, with Draco support)
 * and renders every vertex + a deep-space gliding field in a single
 * `THREE.InstancedMesh` draw call with a custom additive inner-core +
 * outer-halo `ShaderMaterial` and subtle `UnrealBloomPass`.
 *
 * Interactive Timeline & Features:
 *   1. Stage 1 — Initial Entrance: Random staggered scale-in & fade-in at each
 *      star's exact `.glb` galaxy position over ~3.5 seconds.
 *   2. Stage 2 — Scroll-Driven Outward Scattering: Smoothly damped scroll
 *      progress disperses stars outward along precomputed scatter vectors with
 *      swirl and curl drift; scrolling back up reassembles the exact galaxy.
 *   3. Stage 3 — Window Gliding Flow: Once scattered past the hero, stars
 *      seamlessly transition into a continuous upward-gliding deep-space drift
 *      wrapping across the full viewport behind every page section (paired with
 *      ambient background stars gliding from frame 1).
 *   4. Interactive Gravity Well & Gyroscope: Left-click / touch-hold pulls stars
 *      into a swirling gravitational singularity with a glowing expanding ring
 *      ripple. Also preserves scroll-velocity impulse, mouse parallax, mobile
 *      gyroscope tilt, and 3D hero headline scroll parallax.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// =============================================================================
// TWEAKABLE PARAMETERS
// =============================================================================
export const STAR_SCALE = 0.135;          // Base world-space radius of each star sphere
export const GLOW_INTENSITY = 1.6;        // Overall additive core + halo brightness multiplier
export const ENTRANCE_DURATION = 3.5;     // Total Stage 1 staggered entrance duration (seconds)
export const SCATTER_DISTANCE = 19.0;     // Maximum outward scatter distance at full scatter
export const SCROLL_DAMPING = 0.08;       // Scroll interpolation damping factor (0..1 per 60fps frame)

// Asset & Scene Tuning
const MODEL_URL = '/galaxy_stars.glb';
const DRACO_DECODER_PATH = 'https://www.gstatic.com/draco/versioned/decoders/1.5.7/';
const TARGET_MODEL_RADIUS = 7.8;          // Normalized bounding radius for loaded .glb galaxies
const MAX_GALAXY_STARS = 2600;            // Upper cap for vertex-cloud stars
const PROCEDURAL_FALLBACK_COUNT = 1900;   // Used when .glb is missing or contains 0 vertices
const AMBIENT_GLIDE_STARS = 300;          // Extra deep-space stars gliding across the window from t=0

// Cosmic Star Palette (Cool Blue, Cyan, Warm White, Soft Yellow, Warm Orange/Red)
const COSMIC_PALETTE = [
  '#4da6ff', // Cool Blue
  '#66ffff', // Cyan
  '#ffffff', // Warm White
  '#ffe066', // Soft Yellow
  '#ff704d', // Warm Orange / Red
];

// Post-Processing Bloom Tuning
const BLOOM_STRENGTH = 0.42;
const BLOOM_RADIUS = 0.58;
const BLOOM_THRESHOLD = 0.28;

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
    // Scaled slightly inward so alpha reaches 0.0 cleanly inside the mesh silhouette
    float radialDist = clamp(sqrt(max(0.0, 1.0 - facing * facing)) / 0.92, 0.0, 1.0);

    // Inner Core (0% - 25% radius): intense hot white core
    float coreMask = 1.0 - smoothstep(0.0, 0.25, radialDist);
    float coreGlow = pow(coreMask, 1.45) * 1.95;

    // Outer Sphere / Halo (25% - 100% radius): smooth exponential falloff tinted by star color
    float rimFade = 1.0 - smoothstep(0.68, 1.0, radialDist);
    float halo = exp(-3.0 * radialDist) * rimFade;

    // Exact 0.0 alpha at outer edge so overlapping stars add light with zero hard seams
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
    float d = length(centered) * 2.0; // 0 center -> 1 edge

    float core = exp(-d * 4.2) * 0.36;
    float ringPos = 0.14 + uRipple * 0.72;
    float ringWidth = 0.032;
    float ring = exp(-pow((d - ringPos) / ringWidth, 2.0)) * (1.0 - uRipple) * 0.82;

    float outerFade = 1.0 - smoothstep(0.85, 1.0, d);
    vec3 col = mix(vec3(0.76, 0.72, 1.0), vec3(1.0, 0.78, 0.92), smoothstep(0.0, 0.65, d));
    float a = (core + ring) * outerFade * uIntensity;
    if (a <= 0.002) discard;

    gl_FragColor = vec4(col * (1.0 + ring * 0.6), a);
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

  if (positions.length > MAX_GALAXY_STARS * 1.25) {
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

  if (positions.length > MAX_GALAXY_STARS) {
    const sampled = [];
    const step = positions.length / MAX_GALAXY_STARS;
    for (let i = 0; i < MAX_GALAXY_STARS; i++) {
      sampled.push(positions[Math.floor(i * step)]);
    }
    return sampled;
  }

  return positions;
}

/**
 * Center the extracted vertex cloud at the origin and normalize its radius.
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
 * Generates a 3D spiral galaxy vertex cloud as a graceful fallback when
 * `/galaxy_stars.glb` is missing or contains 0 mesh/point vertices.
 */
function generateFallbackGalaxy(count = PROCEDURAL_FALLBACK_COUNT) {
  const positions = [];
  const arms = 4;
  const maxRadius = TARGET_MODEL_RADIUS;
  const tilt = new THREE.Euler(THREE.MathUtils.degToRad(56), THREE.MathUtils.degToRad(-10), THREE.MathUtils.degToRad(-22));

  for (let i = 0; i < count; i++) {
    const p = new THREE.Vector3();
    const roll = Math.random();

    if (roll < 0.16) {
      // Luminous galactic core bulge
      const r = Math.pow(Math.random(), 2.1) * (maxRadius * 0.27);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      p.set(
        r * Math.sin(phi) * Math.cos(theta),
        r * Math.cos(phi) * 0.44,
        r * Math.sin(phi) * Math.sin(theta)
      );
    } else if (roll < 0.9) {
      // Sweeping logarithmic spiral arms
      const armIndex = i % arms;
      const rNorm = Math.pow(Math.random(), 0.76);
      const r = 0.35 + rNorm * (maxRadius * 0.96);
      const armBase = (armIndex / arms) * Math.PI * 2;
      const spin = rNorm * 3.7;
      const spread = (Math.random() - 0.5) * (0.32 + rNorm * 0.72);
      const angle = armBase + spin + spread;
      const diskThickness = (1.0 - rNorm * 0.62) * 0.8;
      p.set(
        Math.cos(angle) * r,
        (Math.random() - 0.5) * diskThickness * (0.4 + Math.random()),
        Math.sin(angle) * r
      );
    } else {
      // Outer cosmic halo stars
      const r = maxRadius * (0.55 + Math.random() * 0.8);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      p.set(
        r * Math.sin(phi) * Math.cos(theta),
        r * Math.cos(phi) * 0.65,
        r * Math.sin(phi) * Math.sin(theta)
      );
    }

    p.applyEuler(tilt);
    positions.push(p);
  }

  return positions;
}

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
  const isMobile = () => window.innerWidth < 768;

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
    console.error('[GalaxyStarfield] WebGL renderer initialization failed:', err);
    return { dispose() {}, restartEntrance() {}, setScrollProgress() {} };
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(initW, initH, false);
  renderer.setClearColor(0x000000, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#000000');

  const camera = new THREE.PerspectiveCamera(52, initW / initH, 0.1, 180);
  camera.position.set(0, 0.25, 16.5);

  // Subtle HDR UnrealBloomPass for radiant hot-white inner cores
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
      console.warn('[GalaxyStarfield] Post-processing bloom unavailable, using direct render:', err);
      composer = null;
      bloomPass = null;
    }
  }

  // Gravitational singularity ring quad (blends seamlessly via bloom)
  const rippleGeo = new THREE.PlaneGeometry(5.6, 5.6);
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
  // 2. LOADERS (GLTFLoader + DRACOLoader)
  // ---------------------------------------------------------------------------
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath(DRACO_DECODER_PATH);
  dracoLoader.preload();

  const gltfLoader = new GLTFLoader();
  gltfLoader.setDRACOLoader(dracoLoader);

  // ---------------------------------------------------------------------------
  // 3. INTERACTION STATE (Scroll, Gravity Well, Gyro, Parallax, Preloader)
  // ---------------------------------------------------------------------------
  let starMesh = null;
  let starGeometry = null;
  let starMaterial = null;
  let starCount = 0;

  // Per-star typed arrays for zero-GC CPU physics (single buffer upload per frame)
  let isAmbient = null;     // Uint8Array: 1 = always-gliding background star, 0 = galaxy star
  let basePos = null;       // Float32Array (x, y, z)
  let scatterDir = null;    // Float32Array (x, y, z)
  let curPos = null;        // Float32Array (x, y, z) -> uploaded to GPU aStarPos
  let vel = null;           // Float32Array (vx, vy, vz)
  let glidePos = null;      // Float32Array (x, y, z) -> free-gliding window coordinates
  let glideSpeed = null;    // Float32Array (vx, vy, vz)
  let entranceDelay = null; // Float32Array
  let entranceDur = null;   // Float32Array
  let sizeMult = null;      // Float32Array
  let speedMult = null;     // Float32Array
  let swirlMult = null;     // Float32Array
  let phaseArr = null;      // Float32Array
  let starStateAttr = null; // BufferAttribute vec2 (scale, alpha)
  let starPosAttr = null;   // BufferAttribute vec3 (world position)
  let starFxAttr = null;    // BufferAttribute vec2 (brightness, phase)

  let isDisposed = false;
  let rafId = null;

  // Scroll tracking & impulse
  let targetScroll = 0;
  let smoothScroll = 0;
  let manualScrollOverride = null;
  let lastScrollY = window.scrollY || window.pageYOffset || 0;
  let pendingScrollDelta = 0;

  // Pointer & left-click gravitational singularity
  let mouseNdcX = 0;
  let mouseNdcY = 0;
  let smoothPointerX = 0;
  let smoothPointerY = 0;
  let isLeftMouseDown = false;
  let clickGravityPulse = 0;
  let gravityRipplePhase = 0;
  const cursorWorld = new THREE.Vector3(0, 0, 0);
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

  function updateCursorNdc(clientX, clientY) {
    mouseNdcX = (clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    mouseNdcY = -((clientY / Math.max(1, window.innerHeight)) * 2 - 1);
  }

  function handleScroll() {
    const sy = window.scrollY || window.pageYOffset || 0;
    pendingScrollDelta += sy - lastScrollY;
    lastScrollY = sy;
    targetScroll = computeScrollProgress();
    updateHeroScrollParallax(sy);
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

  // Mobile Gyroscope setup (preserves original orientation parallax)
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
    updateHeroScrollParallax(window.scrollY || window.pageYOffset || 0);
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

  targetScroll = computeScrollProgress();
  smoothScroll = targetScroll;
  updateHeroScrollParallax(lastScrollY);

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
      preloaderTimeout = setTimeout(() => {
        beginEntranceIfReady();
        if (preloaderObserver) {
          preloaderObserver.disconnect();
          preloaderObserver = null;
        }
      }, 1400);
    }
  }

  // Visible world bounds helper for seamless window gliding
  function getGlideBounds() {
    const aspect = camera.aspect || 16 / 9;
    const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * camera.position.z * 1.18;
    const halfW = halfH * aspect * 1.14;
    return { halfW, halfH, halfZ: 6.5 };
  }

  // ---------------------------------------------------------------------------
  // 4. BUILD SINGLE-DRAW INSTANCED STARFIELD (Galaxy + Deep-Space Glide Field)
  // ---------------------------------------------------------------------------
  function buildStarMesh(galaxyPositions) {
    if (isDisposed || galaxyPositions.length === 0) return;

    const ambientCount = isMobile() ? Math.floor(AMBIENT_GLIDE_STARS * 0.65) : AMBIENT_GLIDE_STARS;
    const gCount = galaxyPositions.length;
    starCount = gCount + ambientCount;

    starGeometry = new THREE.IcosahedronGeometry(1, 1);

    isAmbient = new Uint8Array(starCount);
    basePos = new Float32Array(starCount * 3);
    scatterDir = new Float32Array(starCount * 3);
    curPos = new Float32Array(starCount * 3);
    vel = new Float32Array(starCount * 3);
    glidePos = new Float32Array(starCount * 3);
    glideSpeed = new Float32Array(starCount * 3);

    entranceDelay = new Float32Array(starCount);
    entranceDur = new Float32Array(starCount);
    sizeMult = new Float32Array(starCount);
    speedMult = new Float32Array(starCount);
    swirlMult = new Float32Array(starCount);
    phaseArr = new Float32Array(starCount);

    const stateArray = new Float32Array(starCount * 2);
    const fxArray = new Float32Array(starCount * 2);

    const { halfW, halfH, halfZ } = getGlideBounds();
    const timeScale = entranceDuration / 3.5;
    const jitter = new THREE.Vector3();
    const outDir = new THREE.Vector3();

    // Subtle right-hand shift on wide desktops so the galaxy shines brightly beside hero text
    const heroOffsetX = window.innerWidth >= 1024 ? 2.4 : 0;

    for (let i = 0; i < starCount; i++) {
      const i3 = i * 3;
      const i2 = i * 2;
      const ambient = i >= gCount;
      isAmbient[i] = ambient ? 1 : 0;

      if (!ambient) {
        const p = galaxyPositions[i];
        const bx = p.x + heroOffsetX;
        const by = p.y;
        const bz = p.z;

        basePos[i3] = bx;
        basePos[i3 + 1] = by;
        basePos[i3 + 2] = bz;

        curPos[i3] = bx;
        curPos[i3 + 1] = by;
        curPos[i3 + 2] = bz;

        // Precompute outward scatter vector: normalize(basePosition + randomJitter)
        jitter.set(
          (Math.random() - 0.5) * 4.5,
          (Math.random() - 0.5) * 4.5,
          (Math.random() - 0.5) * 4.5
        );
        outDir.set(p.x, p.y, p.z).add(jitter);
        if (outDir.lengthSq() < 1e-4) {
          outDir.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5);
        }
        outDir.normalize();

        scatterDir[i3] = outDir.x;
        scatterDir[i3 + 1] = outDir.y;
        scatterDir[i3 + 2] = outDir.z;

        // Stage 1: random staggered delay (0..2.5s) and duration (0.8..1.4s)
        entranceDelay[i] = Math.random() * 2.5 * timeScale;
        entranceDur[i] = (0.8 + Math.random() * 0.6) * timeScale;
        sizeMult[i] = Math.random() < 0.13
          ? 1.2 + Math.random() * 0.55
          : 0.58 + Math.random() * 0.68;

        speedMult[i] = 0.55 + Math.random() * 1.15;
        swirlMult[i] = (Math.random() - 0.5) * 2.2;
        phaseArr[i] = Math.random() * Math.PI * 2;

        // Free-gliding coordinates initialized across window for seamless transition
        glidePos[i3] = (Math.random() - 0.5) * halfW * 2;
        glidePos[i3 + 1] = (Math.random() - 0.5) * halfH * 2;
        glidePos[i3 + 2] = (Math.random() - 0.5) * halfZ * 2;

        glideSpeed[i3] = (Math.random() - 0.5) * 0.45;
        glideSpeed[i3 + 1] = 0.55 + Math.random() * 1.15; // gentle upward glide across window
        glideSpeed[i3 + 2] = (Math.random() - 0.5) * 0.25;
      } else {
        // Ambient background stars gliding through the window right from page load
        const gx = (Math.random() - 0.5) * halfW * 2;
        const gy = (Math.random() - 0.5) * halfH * 2;
        const gz = -2.5 - Math.random() * 9.5;

        curPos[i3] = gx;
        curPos[i3 + 1] = gy;
        curPos[i3 + 2] = gz;
        glidePos[i3] = gx;
        glidePos[i3 + 1] = gy;
        glidePos[i3 + 2] = gz;
        basePos[i3] = gx;
        basePos[i3 + 1] = gy;
        basePos[i3 + 2] = gz;

        glideSpeed[i3] = (Math.random() - 0.5) * 0.32;
        glideSpeed[i3 + 1] = 0.45 + Math.random() * 0.95;
        glideSpeed[i3 + 2] = 0;

        entranceDelay[i] = 0;
        entranceDur[i] = 0.6;
        sizeMult[i] = 0.48 + Math.random() * 0.65;
        speedMult[i] = 0.8 + Math.random() * 0.6;
        swirlMult[i] = 0;
        phaseArr[i] = Math.random() * Math.PI * 2;
      }

      stateArray[i2] = ambient ? sizeMult[i] : 0;
      stateArray[i2 + 1] = ambient ? 0.68 : 0;
      fxArray[i2] = 1.0;
      fxArray[i2 + 1] = phaseArr[i];
    }

    starPosAttr = new THREE.InstancedBufferAttribute(curPos, 3);
    starPosAttr.setUsage(THREE.DynamicDrawUsage);
    starStateAttr = new THREE.InstancedBufferAttribute(stateArray, 2);
    starStateAttr.setUsage(THREE.DynamicDrawUsage);
    starFxAttr = new THREE.InstancedBufferAttribute(fxArray, 2);
    starFxAttr.setUsage(THREE.DynamicDrawUsage);

    starGeometry.setAttribute('aStarPos', starPosAttr);
    starGeometry.setAttribute('aStarState', starStateAttr);
    starGeometry.setAttribute('aStarFx', starFxAttr);

    starMaterial = new THREE.ShaderMaterial({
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

    starMesh = new THREE.InstancedMesh(starGeometry, starMaterial, starCount);
    starMesh.frustumCulled = false;

    const identity = new THREE.Matrix4();
    const color = new THREE.Color();
    const paletteColors = palette.map((hex) => new THREE.Color(hex));

    for (let i = 0; i < starCount; i++) {
      starMesh.setMatrixAt(i, identity);
      color.copy(paletteColors[Math.floor(Math.random() * paletteColors.length)]);
      starMesh.setColorAt(i, color);
    }

    starMesh.instanceMatrix.needsUpdate = true;
    if (starMesh.instanceColor) {
      starMesh.instanceColor.needsUpdate = true;
    }

    scene.add(starMesh);
  }

  // ---------------------------------------------------------------------------
  // 5. LOAD `/galaxy_stars.glb` (with graceful empty/missing fallback)
  // ---------------------------------------------------------------------------
  async function loadVertexCloud() {
    try {
      const gltf = await loadGLB(gltfLoader, modelUrl);
      if (isDisposed) return;

      const extracted = extractVerticesFromScene(gltf.scene);
      if (extracted.length > 0) {
        buildStarMesh(normalizePositions(extracted, TARGET_MODEL_RADIUS));
        return;
      }

      console.warn(
        `[GalaxyStarfield] Loaded "${modelUrl}" but found 0 mesh/point vertices (empty node only). ` +
          'Re-export the vertex cloud from Blender with realized mesh vertices/loose points. ' +
          `Using procedural spiral galaxy fallback (${PROCEDURAL_FALLBACK_COUNT} stars) + gliding starfield.`
      );
    } catch {
      if (isDisposed) return;
      console.warn(
        `[GalaxyStarfield] Could not load "${modelUrl}". ` +
          `Using procedural spiral galaxy fallback (${PROCEDURAL_FALLBACK_COUNT} stars) + gliding starfield.`
      );
    }

    if (!isDisposed) {
      buildStarMesh(generateFallbackGalaxy(PROCEDURAL_FALLBACK_COUNT));
    }
  }

  loadVertexCloud();

  // ---------------------------------------------------------------------------
  // 6. MAIN ANIMATION LOOP (Stage 1 -> Scatter -> Glide + Gravity Well)
  // ---------------------------------------------------------------------------
  function animate(now) {
    if (isDisposed) return;
    rafId = requestAnimationFrame(animate);

    const dt = Math.min(0.035, Math.max(0.001, (now - prevTimestamp) / 1000));
    prevTimestamp = now;
    totalTime += dt;

    if (entranceStarted && entranceElapsed < entranceDuration + 2.0) {
      entranceElapsed += dt;
    }

    // Frame-rate compensated damping
    const damp = 1.0 - Math.pow(1.0 - clamp(scrollDamping, 0.01, 0.99), dt * 60);
    smoothScroll += (targetScroll - smoothScroll) * damp;

    smoothPointerX += (mouseNdcX - smoothPointerX) * damp;
    smoothPointerY += (mouseNdcY - smoothPointerY) * damp;

    const gyroLerp = 1.0 - Math.pow(0.001, dt);
    smoothGyroX = lerp(smoothGyroX, gyroNormX, gyroLerp * 0.45);
    smoothGyroY = lerp(smoothGyroY, gyroNormY, gyroLerp * 0.45);

    // Subtle scroll-velocity impulse (preserved from old starfield)
    const scrollImpulse = clamp(pendingScrollDelta, -120, 120) * 0.016;
    pendingScrollDelta = 0;

    // Gravitational pull intensity & expanding ripple animation
    if (!isLeftMouseDown && clickGravityPulse > 0) {
      clickGravityPulse = Math.max(0, clickGravityPulse - dt * 1.4);
    }
    const gravityActive = isLeftMouseDown || clickGravityPulse > 0.015;
    const gravityIntensity = isLeftMouseDown ? 1.0 : clickGravityPulse;
    if (gravityActive) {
      gravityRipplePhase = (gravityRipplePhase + dt * 1.65) % 1.0;
    }

    // Subtle camera parallax matching cursor & gyro
    camera.position.x = smoothPointerX * 0.55 + (gyroActive ? smoothGyroX * 0.85 : 0);
    camera.position.y = 0.25 + smoothPointerY * 0.35 + (gyroActive ? smoothGyroY * 0.6 : 0);
    camera.lookAt(0, 0, 0);

    // Project cursor onto z=0 plane for 3D gravitational singularity
    raycaster.setFromCamera({ x: mouseNdcX, y: mouseNdcY }, camera);
    raycaster.ray.intersectPlane(interactionPlane, cursorWorld);

    rippleMesh.position.set(cursorWorld.x, cursorWorld.y, 0.2);
    rippleMat.uniforms.uIntensity.value = gravityActive ? gravityIntensity : 0;
    rippleMat.uniforms.uRipple.value = gravityRipplePhase;

    if (starMesh && starPosAttr && starStateAttr && starFxAttr) {
      const { halfW, halfH, halfZ } = getGlideBounds();

      // Scatter phase ramps up cleanly from scroll 0 -> 0.28
      const scatterPhase = smoothstep(0.0, 0.28, smoothScroll);
      // Free-gliding window blend ramps in smoothly after scatter (scroll 0.20 -> 0.58)
      const glideBlend = smoothstep(0.20, 0.58, smoothScroll);

      // Gentle galactic idle rotation around its center when assembled
      const heroOffsetX = window.innerWidth >= 1024 ? 2.4 : 0;
      const galRotY = prefersReducedMotion ? 0 : totalTime * 0.055 + smoothPointerX * 0.14;
      const galRotX = prefersReducedMotion ? 0 : -smoothPointerY * 0.09;
      const cosY = Math.cos(galRotY);
      const sinY = Math.sin(galRotY);
      const cosX = Math.cos(galRotX);
      const sinX = Math.sin(galRotX);

      const states = starStateAttr.array;
      const fxs = starFxAttr.array;
      const springRelax = 1.0 - Math.exp(-6.2 * dt);

      for (let i = 0; i < starCount; i++) {
        const i3 = i * 3;
        const i2 = i * 2;
        const ambient = isAmbient[i] === 1;
        const phase = phaseArr[i];
        const spd = speedMult[i];

        // Advance continuous gliding coordinates (used by ambient stars always &
        // galaxy stars once scattered past the hero section)
        if (!prefersReducedMotion) {
          glidePos[i3] += (glideSpeed[i3] + Math.sin(totalTime * 0.35 + phase) * 0.18) * dt;
          glidePos[i3 + 1] += glideSpeed[i3 + 1] * dt;
          glidePos[i3 + 2] += glideSpeed[i3 + 2] * dt;
        }
        if (scrollImpulse !== 0) {
          const depthFactor = clamp(0.65 + (glidePos[i3 + 2] + halfZ) / (halfZ * 2) * 0.6, 0.35, 1.3);
          glidePos[i3 + 1] += scrollImpulse * depthFactor;
        }
        if (gyroActive) {
          glidePos[i3] += smoothGyroX * 2.2 * dt;
          glidePos[i3 + 1] += smoothGyroY * 1.6 * dt;
        }

        // Seamless wraparound across the viewport window
        if (glidePos[i3] < -halfW) glidePos[i3] += halfW * 2;
        else if (glidePos[i3] > halfW) glidePos[i3] -= halfW * 2;
        if (glidePos[i3 + 1] < -halfH) glidePos[i3 + 1] += halfH * 2;
        else if (glidePos[i3 + 1] > halfH) glidePos[i3 + 1] -= halfH * 2;
        if (glidePos[i3 + 2] < -halfZ) glidePos[i3 + 2] += halfZ * 2;
        else if (glidePos[i3 + 2] > halfZ) glidePos[i3 + 2] -= halfZ * 2;

        let targetX;
        let targetY;
        let targetZ;
        let alpha;
        let finalSize;
        let brightness;

        if (ambient) {
          targetX = glidePos[i3];
          targetY = glidePos[i3 + 1];
          targetZ = glidePos[i3 + 2];
          const twinkle = prefersReducedMotion ? 1.0 : 0.85 + 0.15 * Math.sin(totalTime * 1.3 + phase);
          alpha = 0.65;
          finalSize = sizeMult[i] * (0.94 + 0.06 * twinkle);
          brightness = twinkle * 0.92;
        } else {
          // ---- Stage 1: Staggered Initial Entrance ----
          const rawEnt = clamp((entranceElapsed - entranceDelay[i]) / Math.max(0.001, entranceDur[i]), 0, 1);
          const entrance = 1.0 - Math.pow(1.0 - rawEnt, 3.0);

          // Rotate galaxy locally around its center (preserves exact .glb shape at scroll=0)
          const lx = basePos[i3] - heroOffsetX;
          const ly = basePos[i3 + 1];
          const lz = basePos[i3 + 2];

          // Stage 2: Scroll-driven helical swirl + outward scatter vector
          const swirlAngle = scatterPhase * swirlMult[i] * 0.72 * (prefersReducedMotion ? 0.25 : 1.0);
          const cs = Math.cos(swirlAngle);
          const sn = Math.sin(swirlAngle);
          const slx = lx * cs - lz * sn;
          const slz = lx * sn + lz * cs;

          // Subtle curl/turbulence drift scaled by scatter progress
          const turbAmp = prefersReducedMotion ? 0 : scatterPhase * 0.75;
          const tx = slx + scatterDir[i3] * (scatterPhase * scatterDistance * spd) + Math.sin(ly * 0.55 + totalTime * 0.45 + phase) * turbAmp;
          const ty = ly + scatterDir[i3 + 1] * (scatterPhase * scatterDistance * spd) + Math.cos(lz * 0.55 + totalTime * 0.38 + phase * 1.3) * turbAmp;
          const tz = slz + scatterDir[i3 + 2] * (scatterPhase * scatterDistance * spd) + Math.sin(lx * 0.55 + totalTime * 0.42 + phase * 0.7) * turbAmp;

          // Apply gentle idle galaxy tilt (fades out as stars transition to free-glide)
          const rx = tx * cosY + tz * sinY;
          const rz1 = -tx * sinY + tz * cosY;
          const ry = ty * cosX - rz1 * sinX;
          const rz = ty * sinX + rz1 * cosX;

          const gx = rx + heroOffsetX;
          const gy = ry;
          const gz = rz;

          // Blend smoothly from galaxy scatter -> continuous window-gliding stars
          targetX = lerp(gx, glidePos[i3], glideBlend);
          targetY = lerp(gy, glidePos[i3 + 1], glideBlend);
          targetZ = lerp(gz, glidePos[i3 + 2], glideBlend);

          const twinkle = prefersReducedMotion ? 1.0 : 0.88 + 0.12 * Math.sin(totalTime * (1.1 + spd * 0.8) + phase);
          const scatterScale = 1.0 + scatterPhase * (0.28 * Math.sin(phase * 3.0) + 0.14);
          finalSize = sizeMult[i] * entrance * scatterScale * lerp(1.0, 0.88, glideBlend) * (0.94 + 0.06 * twinkle);
          alpha = entrance * lerp(1.0, 0.78, glideBlend);
          brightness = twinkle * (1.0 + scatterPhase * 0.25 * (0.5 + 0.5 * Math.cos(phase * 2.0 + totalTime * 0.7)));
        }

        // ---- Interactive Gravity Well (Left-Click / Touch-Hold) ----
        let px = curPos[i3];
        let py = curPos[i3 + 1];
        let pz = curPos[i3 + 2];
        let vx = vel[i3];
        let vy = vel[i3 + 1];
        let vz = vel[i3 + 2];

        if (gravityActive) {
          const dx = cursorWorld.x - px;
          const dy = cursorWorld.y - py;
          const dz = -pz * 0.4;
          const dist = Math.hypot(dx, dy) || 0.001;
          const invDist = 1.0 / dist;

          // Swirling black-hole accretion force (matches old vr-hologram-hero.js feel)
          const force = gravityIntensity * (22.0 + 95.0 / (dist + 1.4));
          const dirX = dx * invDist;
          const dirY = dy * invDist;
          const tangX = -dirY;
          const tangY = dirX;

          const weight = 0.65 + (i % 5) * 0.12;
          vx += (dirX * force + tangX * force * 0.36) * dt * weight;
          vy += (dirY * force + tangY * force * 0.36) * dt * weight;
          vz += dz * force * 0.18 * dt;

          // Gentle damping inside singularity core so stars orbit cleanly
          if (dist < 1.35) {
            vx *= 0.88;
            vy *= 0.88;
            vz *= 0.88;
          } else {
            vx *= 0.965;
            vy *= 0.965;
            vz *= 0.96;
          }

          px += vx * dt;
          py += vy * dt;
          pz += vz * dt;
        } else {
          // Smoothly glide back to galaxy target (or free-glide stream) after release
          if (Math.abs(vx) > 0.001 || Math.abs(vy) > 0.001 || Math.abs(vz) > 0.001) {
            px += vx * dt;
            py += vy * dt;
            pz += vz * dt;
            vx *= Math.exp(-5.0 * dt);
            vy *= Math.exp(-5.0 * dt);
            vz *= Math.exp(-5.0 * dt);
          }

          // When gliding across window, snap across wraparound seam instead of streaking across screen
          if (ambient || glideBlend > 0.85) {
            if (Math.abs(targetX - px) > halfW || Math.abs(targetY - py) > halfH) {
              px = targetX;
              py = targetY;
              pz = targetZ;
            }
          }

          px = lerp(px, targetX, springRelax);
          py = lerp(py, targetY, springRelax);
          pz = lerp(pz, targetZ, springRelax);
        }

        curPos[i3] = px;
        curPos[i3 + 1] = py;
        curPos[i3 + 2] = pz;
        vel[i3] = vx;
        vel[i3 + 1] = vy;
        vel[i3 + 2] = vz;

        states[i2] = finalSize;
        states[i2 + 1] = alpha;
        fxs[i2] = brightness;
      }

      starPosAttr.needsUpdate = true;
      starStateAttr.needsUpdate = true;
      starFxAttr.needsUpdate = true;
    }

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

      if (starMesh) {
        scene.remove(starMesh);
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
      scene.remove(rippleMesh);
      rippleGeo.dispose();
      rippleMat.dispose();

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
