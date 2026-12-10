/**
 * XR Research Lab — About Page Architectural 3D Scene
 * Minimalist Three.js precision gyroscope, spatial geodesic core, and sparse lidar field.
 */
(function () {
  'use strict';

  function init3DBackgroundScene() {
    let container = document.getElementById('canvas-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'canvas-container';
      document.body.insertBefore(container, document.body.firstChild);
    }
    if (container.querySelector('canvas') || typeof THREE === 'undefined') return;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x07080a, 0.045);

    const width = window.innerWidth;
    const height = window.innerHeight;
    const camera = new THREE.PerspectiveCamera(48, width / height, 0.1, 100);
    camera.position.z = 8.5;

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(renderer.domElement);

    // Architectural lighting (Warm key + cool slate rim)
    scene.add(new THREE.AmbientLight(0xffffff, 0.38));
    const keyLight = new THREE.DirectionalLight(0xf3dfc1, 1.5);
    keyLight.position.set(6, 7, 5);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x8fa8be, 1.0);
    rimLight.position.set(-6, -3, -4);
    scene.add(rimLight);

    const assembly = new THREE.Group();
    scene.add(assembly);

    // Inner matte obsidian sphere
    const innerCore = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.15, 4),
      new THREE.MeshStandardMaterial({
        color: 0x0e1015,
        metalness: 0.82,
        roughness: 0.32,
      })
    );
    assembly.add(innerCore);

    // Subtle geodesic wireframe shell
    const shell = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.55, 2),
      new THREE.MeshBasicMaterial({
        color: 0x8fa8be,
        wireframe: true,
        transparent: true,
        opacity: 0.14,
      })
    );
    assembly.add(shell);

    // Precision metallic gimbal rings
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xc8a97e,
      metalness: 0.9,
      roughness: 0.24,
      transparent: true,
      opacity: 0.72,
    });
    const slateMat = new THREE.MeshStandardMaterial({
      color: 0x8fa8be,
      metalness: 0.85,
      roughness: 0.3,
      transparent: true,
      opacity: 0.4,
    });

    const ringA = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.012, 16, 140), brassMat);
    ringA.rotation.x = Math.PI * 0.36;
    assembly.add(ringA);

    const ringB = new THREE.Mesh(new THREE.TorusGeometry(2.95, 0.01, 16, 140), slateMat);
    ringB.rotation.y = Math.PI * 0.32;
    ringB.rotation.x = -Math.PI * 0.18;
    assembly.add(ringB);

    const ringC = new THREE.Mesh(
      new THREE.TorusGeometry(3.6, 0.006, 12, 160),
      new THREE.MeshBasicMaterial({ color: 0xf4f1ea, transparent: true, opacity: 0.12 })
    );
    ringC.rotation.x = Math.PI * 0.5;
    assembly.add(ringC);

    // Lidar particle cloud
    const count = 320;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = 4.2 + Math.random() * 7.5;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i * 3 + 2] = r * Math.cos(phi);
    }
    const cloudGeo = new THREE.BufferGeometry();
    cloudGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const cloud = new THREE.Points(
      cloudGeo,
      new THREE.PointsMaterial({ color: 0xd8d4cb, size: 0.024, transparent: true, opacity: 0.3 })
    );
    scene.add(cloud);

    let scrollRatio = 0;
    let mouseX = 0;
    let mouseY = 0;

    window.addEventListener('scroll', () => {
      const docH = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      scrollRatio = window.scrollY / docH;
    }, { passive: true });

    window.addEventListener('mousemove', (e) => {
      mouseX = (e.clientX / window.innerWidth - 0.5) * 0.6;
      mouseY = (e.clientY / window.innerHeight - 0.5) * 0.6;
    }, { passive: true });

    window.addEventListener('resize', () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const clock = new THREE.Clock();

    function animate() {
      requestAnimationFrame(animate);
      const t = clock.getElapsedTime();

      if (!reduced) {
        innerCore.rotation.y = t * 0.09;
        shell.rotation.y = -t * 0.06;
        shell.rotation.x = Math.sin(t * 0.15) * 0.12;
        ringA.rotation.z = t * 0.12;
        ringB.rotation.z = -t * 0.09;
        ringC.rotation.y = t * 0.05;
        cloud.rotation.y = t * 0.018;
      }

      assembly.rotation.x += (mouseY * 0.35 + scrollRatio * 0.8 - assembly.rotation.x) * 0.04;
      assembly.rotation.y += (mouseX * 0.45 - assembly.rotation.y) * 0.04;

      renderer.render(scene, camera);
    }

    animate();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init3DBackgroundScene);
  } else {
    init3DBackgroundScene();
  }
})();
