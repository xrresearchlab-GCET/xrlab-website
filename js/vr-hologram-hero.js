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

  /**
   * Procedural fallback point cloud shaped like a stylized VR headset visor & strap
   * used ONLY if the loaded .glb file contains zero vertices (e.g., empty node export).
   */
  function createFallbackVrHeadsetGeometry() {
    const pts = [];
    const pushPoint = (x, y, z) => pts.push(x, y, z);

    // Front visor shell & dense sharp visor rim
    const w = 1.15;
    const h = 0.52;
    const d = 0.55;

    // Dense sharp perimeter contour (front bezel + back visor edge)
    for (let i = 0; i < 1800; i++) {
      const t = (i / 1800) * Math.PI * 2;
      const cosT = Math.cos(t);
      const sinT = Math.sin(t);
      // Superellipse visor front contour
      const rx = Math.sign(cosT) * Math.pow(Math.abs(cosT), 0.45) * w;
      const ry = Math.sign(sinT) * Math.pow(Math.abs(sinT), 0.55) * h;
      const curveZ = d - (rx * rx) * 0.22;
      pushPoint(rx, ry, curveZ);
      pushPoint(rx * 0.94, ry * 0.9, curveZ - 0.36);
    }

    // Sparse surface points across front visor face
    for (let i = 0; i < 2200; i++) {
      const u = (Math.random() * 2 - 1) * w * 0.92;
      const v = (Math.random() * 2 - 1) * h * 0.88;
      if (Math.pow(Math.abs(u / w), 2.2) + Math.pow(Math.abs(v / h), 2.2) <= 1.0) {
        const z = d - (u * u) * 0.22 + (Math.random() - 0.5) * 0.02;
        pushPoint(u, v, z);
      }
    }

    // Nose bridge notch & side temples + headband ring
    for (let i = 0; i < 900; i++) {
      const a = -0.35 + (i / 900) * (Math.PI + 0.7);
      const rx = Math.cos(a) * 1.18;
      const rz = -0.45 - Math.sin(a) * 1.12;
      const ry = 0.06 + Math.sin(a * 2.0) * 0.05;
      pushPoint(rx, ry, rz);
      pushPoint(rx, ry + 0.08, rz);
    }

    // Top halo strap
    for (let i = 0; i < 450; i++) {
      const s = i / 450;
      const z = THREE.MathUtils.lerp(0.25, -1.48, s);
      const y = 0.48 + Math.sin(s * Math.PI) * 0.42;
      pushPoint((Math.random() - 0.5) * 0.14, y, z);
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    geom.center();
    geom.computeBoundingSphere();
    return geom;
  }

  function initVrHologramHero() {
    const container = document.getElementById('vr-hero-canvas-wrap');
    if (!container) return;

    const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const scene = new THREE.Scene();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0.35, 0.25, 4.4);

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
      const targetRadius = 1.65;
      const normScale = radius > 0 ? targetRadius / radius : 1;

      const points = new THREE.Points(geometry, hologramMaterial);
      points.scale.setScalar(normScale);

      // Offset right on wide viewports so the hero typography stays crisp on the left
      const isWide = (container.clientWidth || window.innerWidth) >= 960;
      hologramGroup.position.set(isWide ? 1.05 : 0, isWide ? 0.05 : 0.15, 0);
      controls.target.copy(hologramGroup.position);

      hologramGroup.add(points);
    }

    // Load GLB point cloud sequentially across candidate paths
    const loader = new GLTFLoader();

    function tryLoadModel(index) {
      if (index >= MODEL_CANDIDATES.length) {
        console.warn(
          '[VR Hologram Hero] No non-empty GLB vertex geometry found in candidate paths; ' +
          'rendering fallback procedural VR headset point cloud. Please re-export vr headset.glb ' +
          'from Blender with your point-cloud object selected and Loose Points enabled.'
        );
        mountPointsGeometry(createFallbackVrHeadsetGeometry());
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
      hologramGroup.position.set(isWide ? 1.05 : 0, isWide ? 0.05 : 0.15, 0);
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
