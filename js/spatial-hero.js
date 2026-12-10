/**
 * XR Research Lab — Minimalist Spatial Manifold (Three.js + Custom GLSL Shaders)
 * Architectural topographic wave field & precision orbital calibration rings.
 */
(function () {
  'use strict';

  function initSpatialHero() {
    const container = document.getElementById('spatial-canvas-wrap');
    if (!container || typeof THREE === 'undefined') return;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x07080a, 0.055);

    const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 100);
    camera.position.set(0, 2.4, 8.2);
    camera.lookAt(0, 0.2, 0);

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x07080a, 1);
    container.appendChild(renderer.domElement);

    // 1. Custom GLSL Vertex + Fragment Shader for a Subtle Spatial Terrain / Wave Manifold
    const planeGeo = new THREE.PlaneGeometry(24, 18, 128, 96);
    planeGeo.rotateX(-Math.PI * 0.44);

    const uniforms = {
      uTime: { value: 0 },
      uMouse: { value: new THREE.Vector2(0, 0) },
      uColorLow: { value: new THREE.Color(0x0c0e13) },
      uColorLine: { value: new THREE.Color(0x8fa8be) },
      uColorWarm: { value: new THREE.Color(0xc8a97e) },
    };

    const vertexShader = `
      uniform float uTime;
      uniform vec2 uMouse;
      varying float vElevation;
      varying vec2 vUv;
      varying float vDist;

      // Smooth 2D noise helper
      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.02;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vUv = uv;
        vec3 pos = position;
        float n = fbm(pos.xz * 0.24 + vec2(uTime * 0.06, -uTime * 0.04));
        float wave = sin(pos.x * 0.35 + uTime * 0.25) * cos(pos.z * 0.32 - uTime * 0.18) * 0.32;
        float mouseInfluence = exp(-length(pos.xz - uMouse * 4.0) * 0.32) * 0.55;
        float elev = (n - 0.5) * 1.45 + wave + mouseInfluence;
        pos.y += elev;
        vElevation = elev;
        vDist = length(pos.xz);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `;

    const fragmentShader = `
      uniform vec3 uColorLow;
      uniform vec3 uColorLine;
      uniform vec3 uColorWarm;
      varying float vElevation;
      varying vec2 vUv;
      varying float vDist;

      void main() {
        // Subtle contour lines along elevation
        float contour = abs(fract(vElevation * 4.5 - 0.5) - 0.5) / fwidth(vElevation * 4.5);
        float line = 1.0 - min(contour, 1.0);

        float crest = smoothstep(0.15, 0.95, vElevation);
        vec3 col = mix(uColorLow, uColorLine, line * 0.42);
        col = mix(col, uColorWarm, line * crest * 0.55);

        float radialFade = 1.0 - smoothstep(4.5, 11.5, vDist);
        gl_FragColor = vec4(col, radialFade * (0.14 + line * 0.58));
      }
    `;

    const manifoldMat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      extensions: { derivatives: true },
    });

    const manifold = new THREE.Mesh(planeGeo, manifoldMat);
    manifold.position.y = -1.15;
    scene.add(manifold);

    // 2. Sculptural Spatial Focal Object — Matte Obsidian & Brushed Brass Gimbal
    const focalGroup = new THREE.Group();
    focalGroup.position.set(2.3, 0.45, -0.4);
    scene.add(focalGroup);

    const coreGeo = new THREE.IcosahedronGeometry(0.92, 4);
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x101318,
      metalness: 0.85,
      roughness: 0.28,
    });
    const core = new THREE.Mesh(coreGeo, coreMat);
    focalGroup.add(core);

    const wireGeo = new THREE.IcosahedronGeometry(0.935, 2);
    const wireMat = new THREE.MeshBasicMaterial({
      color: 0xc8a97e,
      wireframe: true,
      transparent: true,
      opacity: 0.16,
    });
    const wire = new THREE.Mesh(wireGeo, wireMat);
    focalGroup.add(wire);

    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xc8a97e,
      metalness: 0.9,
      roughness: 0.22,
      transparent: true,
      opacity: 0.65,
    });
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(1.48, 0.008, 16, 120), ringMat);
    ring1.rotation.x = Math.PI * 0.38;
    focalGroup.add(ring1);

    const ring2 = new THREE.Mesh(
      new THREE.TorusGeometry(1.85, 0.006, 16, 120),
      new THREE.MeshBasicMaterial({ color: 0x8fa8be, transparent: true, opacity: 0.28 })
    );
    ring2.rotation.y = Math.PI * 0.28;
    ring2.rotation.x = -Math.PI * 0.22;
    focalGroup.add(ring2);

    // 3. Sparse Architectural Depth Dust (subtle, slow)
    const ptCount = 220;
    const ptPos = new Float32Array(ptCount * 3);
    for (let i = 0; i < ptCount; i++) {
      ptPos[i * 3] = (Math.random() - 0.5) * 18;
      ptPos[i * 3 + 1] = Math.random() * 6 - 1.2;
      ptPos[i * 3 + 2] = (Math.random() - 0.5) * 14;
    }
    const ptGeo = new THREE.BufferGeometry();
    ptGeo.setAttribute('position', new THREE.BufferAttribute(ptPos, 3));
    const ptMat = new THREE.PointsMaterial({
      color: 0xd8d4cb,
      size: 0.025,
      transparent: true,
      opacity: 0.35,
    });
    const points = new THREE.Points(ptGeo, ptMat);
    scene.add(points);

    // Lighting
    scene.add(new THREE.AmbientLight(0xffffff, 0.45));
    const keyLight = new THREE.DirectionalLight(0xf4e3c8, 1.6);
    keyLight.position.set(5, 6, 4);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x8fa8be, 1.1);
    rimLight.position.set(-5, 2, -4);
    scene.add(rimLight);

    let targetX = 0;
    let targetY = 0;
    window.addEventListener('mousemove', (e) => {
      targetX = (e.clientX / window.innerWidth) * 2 - 1;
      targetY = -(e.clientY / window.innerHeight) * 2 + 1;
    }, { passive: true });

    function onResize() {
      const w = window.innerWidth;
      const h = window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      // Center focal object slightly on narrow screens
      focalGroup.position.x = w < 900 ? 0 : 2.3;
      focalGroup.position.y = w < 900 ? 1.15 : 0.45;
      focalGroup.scale.setScalar(w < 900 ? 0.78 : 1.0);
    }
    onResize();
    window.addEventListener('resize', onResize);

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const clock = new THREE.Clock();

    function animate() {
      requestAnimationFrame(animate);
      const t = clock.getElapsedTime();

      uniforms.uTime.value = prefersReducedMotion ? 0 : t;
      uniforms.uMouse.value.x += (targetX - uniforms.uMouse.value.x) * 0.04;
      uniforms.uMouse.value.y += (targetY - uniforms.uMouse.value.y) * 0.04;

      if (!prefersReducedMotion) {
        core.rotation.y = t * 0.12;
        wire.rotation.y = t * 0.12;
        ring1.rotation.z = t * 0.16;
        ring2.rotation.z = -t * 0.11;
        points.rotation.y = t * 0.015;
      }

      camera.position.x += (targetX * 0.35 - camera.position.x) * 0.03;
      camera.position.y += (2.4 + targetY * 0.2 - camera.position.y) * 0.03;
      camera.lookAt(0, 0.2, 0);

      renderer.render(scene, camera);
    }

    animate();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSpatialHero);
  } else {
    initSpatialHero();
  }
})();
