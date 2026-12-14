/**
 * XR Research Lab — 3D VR Headset Point-Cloud Hologram Hero
 * Loads vr headset.glb (or vr-headset-points.glb) via GLTFLoader,
 * extracts raw vertex positions into THREE.Points, centers & normalizes scale,
 * and renders with an additive sparkling white hologram ShaderMaterial.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

(function () {
  'use strict';

  const MODEL_CANDIDATES = [
    encodeURI('vr headset.glb'),
    'vr-headset-points.glb',
    'models/vr-headset-points.glb',
    'public/models/vr-headset-points.glb'
  ];

  const vertexShader = /* glsl */ `
    uniform float uTime;
    uniform float uPixelRatio;
    uniform float uPointSize;
    varying float vAlpha;

    // Deterministic pseudo-random hash from 3D vertex position
    float hash13(vec3 p3) {
      p3 = fract(p3 * 0.1031);
      p3 += dot(p3, p3.zyx + 31.32);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      float rndA = hash13(position);
      float rndB = hash13(position.yzx + vec3(17.13, 41.7, 9.21));

      float speed = mix(1.4, 4.2, rndA);
      float randomPhase = rndB * 6.28318530718;

      // Sparkling flare wave (0.0 -> 1.0)
      float sparkle = pow(sin(uTime * speed + randomPhase) * 0.5 + 0.5, 6.0);

      // Low base alpha (~0.18) so dense edges stack into bright white outlines
      vAlpha = mix(0.18, 1.0, sparkle);

      vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mvPosition;

      // Distance-attenuated point size with subtle sparkle pulse
      float depth = max(0.35, -mvPosition.z);
      gl_PointSize = uPointSize * uPixelRatio * (1.0 + sparkle * 0.85) * (1.0 / depth);
    }
  `;

  const fragmentShader = /* glsl */ `
    varying float vAlpha;

    void main() {
      float dist = length(gl_PointCoord - vec2(0.5));
      if (dist > 0.5) discard;

      float falloff = smoothstep(0.5, 0.05, dist);
      gl_FragColor = vec4(vec3(1.0), vAlpha * falloff);
    }
  `;

  /**
   * Merge an array of BufferGeometries (using position attributes transformed
   * into world space) into a single centered BufferGeometry for THREE.Points.
   */
  function combineAndCenterPositions(geometriesWithMatrices) {
    let totalCount = 0;
    for (const item of geometriesWithMatrices) {
      totalCount += item.geometry.attributes.position.count;
    }

    const mergedPositions = new Float32Array(totalCount * 3);
    const v = new THREE.Vector3();
    let offset = 0;

    for (const { geometry, matrixWorld } of geometriesWithMatrices) {
      const posAttr = geometry.attributes.position;
      for (let i = 0; i < posAttr.count; i++) {
        v.fromBufferAttribute(posAttr, i).applyMatrix4(matrixWorld);
        mergedPositions[offset++] = v.x;
        mergedPositions[offset++] = v.y;
        mergedPositions[offset++] = v.z;
      }
    }

    const combined = new THREE.BufferGeometry();
    combined.setAttribute('position', new THREE.BufferAttribute(mergedPositions, 3));
    combined.center();
    combined.computeBoundingBox();
    combined.computeBoundingSphere();
    return combined;
  }

  function initVrHologramHero() {
    const container = document.getElementById('vr-hero-canvas-wrap');
    if (!container) return;

    const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const scene = new THREE.Scene();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 0.25, 4.6);

    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance'
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.autoRotate = !prefersReducedMotion;
    controls.autoRotateSpeed = 0.6;
    controls.enableZoom = false;
    controls.enablePan = false;

    const uniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uPointSize: { value: 14.0 }
    };

    const hologramMaterial = new THREE.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false
    });

    const hologramGroup = new THREE.Group();
    scene.add(hologramGroup);

    function mountPointsGeometry(geometry) {
      // Clear any previous points
      while (hologramGroup.children.length > 0) {
        const prev = hologramGroup.children[0];
        hologramGroup.remove(prev);
        if (prev.geometry) prev.geometry.dispose();
      }

      geometry.center();
      geometry.computeBoundingSphere();
      const radius = geometry.boundingSphere ? geometry.boundingSphere.radius : 1;
      const isWide = (container.clientWidth || window.innerWidth) >= 960;
      const targetRadius = isWide ? 1.45 : 1.35;
      const normScale = radius > 0 ? targetRadius / radius : 1;

      const points = new THREE.Points(geometry, hologramMaterial);
      points.scale.setScalar(normScale);

      // Offset right on wide viewports so the hero typography stays crisp on the left
      hologramGroup.position.set(isWide ? 1.45 : 0, isWide ? 0.04 : 0.12, 0);
      controls.target.copy(hologramGroup.position);

      hologramGroup.add(points);
    }

    // Load GLB point cloud sequentially across candidate paths
    const loader = new GLTFLoader();

    function tryLoadModel(index) {
      if (index >= MODEL_CANDIDATES.length) {
        console.error(
          '[VR Hologram Hero] No mesh/point vertex geometry found in vr headset.glb. ' +
          'The file currently contains only empty scene nodes (0 meshes, 0 vertices). ' +
          'Re-export from Blender with Apply Modifiers + Data -> Mesh -> Loose Points enabled.'
        );
        return;
      }

      const path = MODEL_CANDIDATES[index];
      loader.load(
        path,
        (gltf) => {
          gltf.scene.updateMatrixWorld(true);
          const extracted = [];

          gltf.scene.traverse((child) => {
            if (child.geometry && child.geometry.attributes && child.geometry.attributes.position && child.geometry.attributes.position.count > 0) {
              extracted.push({
                geometry: child.geometry,
                matrixWorld: child.matrixWorld.clone()
              });
            }
          });

          if (extracted.length === 0) {
            console.warn(`[VR Hologram Hero] Loaded "${path}" but it contains 0 meshes/vertices.`);
            tryLoadModel(index + 1);
            return;
          }

          let finalGeometry;
          if (extracted.length === 1 && extracted[0].matrixWorld.equals(new THREE.Matrix4())) {
            finalGeometry = extracted[0].geometry.clone();
            finalGeometry.center();
          } else {
            finalGeometry = combineAndCenterPositions(extracted);
          }

          mountPointsGeometry(finalGeometry);
        },
        undefined,
        () => {
          tryLoadModel(index + 1);
        }
      );
    }

    tryLoadModel(0);

    function handleResize() {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      camera.aspect = w / h;
      camera.updateProjectionMatrix();

      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h);
      uniforms.uPixelRatio.value = dpr;

      const isWide = w >= 960;
      hologramGroup.position.set(isWide ? 1.45 : 0, isWide ? 0.04 : 0.12, 0);
      controls.target.copy(hologramGroup.position);
    }

    window.addEventListener('resize', handleResize, { passive: true });
    if ('ResizeObserver' in window) {
      const ro = new ResizeObserver(handleResize);
      ro.observe(container);
    }

    const clock = new THREE.Clock();
    function animate() {
      requestAnimationFrame(animate);
      if (!prefersReducedMotion) {
        uniforms.uTime.value = clock.getElapsedTime();
      }
      controls.update();
      renderer.render(scene, camera);
    }

    animate();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initVrHologramHero);
  } else {
    initVrHologramHero();
  }
})();
