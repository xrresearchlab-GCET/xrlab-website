/**
 * XR Research Lab — VIVE Focus ONE VR Headset Hologram Entry + Vertex Scatter Particle Engine
 *
 * 1. Embeds Sketchfab model 78fa99f5fef7482cadb3f745daabe932 (VIVE Focus ONE - VR Headset Hologram)
 *    with dark transparent background and mouse-position camera rotation via Sketchfab Viewer API.
 * 2. On initial entry (scrollY === 0), only the 3D hologram object is shown.
 * 3. Scrolling down dissolves the headset into 3D holographic vertices that scatter across the
 *    entire screen container as drifting air particles while opening the homepage.
 * 4. Holding/clicking the left mouse button activates a gravitational pull toward the cursor.
 */
(function () {
  'use strict';

  const SKETCHFAB_UID = '78fa99f5fef7482cadb3f745daabe932';
  const SKETCHFAB_API_SRC = 'https://static.sketchfab.com/api/sketchfab-viewer-1.12.1.js';

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  /**
   * Generate a 3D point cloud shaped like the VIVE Focus ONE VR Headset Hologram
   * (curved front visor, glowing rim contours, dual optical lenses, temple arms, and halo headstrap).
   * All vertices are pure white (#ffffff) for crisp monochrome spatial contrast.
   */
  function generateHeadsetVertices(count) {
    const vertices = [];

    function pushPoint(x, y, z) {
      vertices.push({
        hx: x,
        hy: y,
        hz: z,
        r: 255,
        g: 255,
        b: 255,
        size: 1.1 + Math.random() * 1.85,
        phase: Math.random() * Math.PI * 2,
        twinkleSpeed: 2.6 + Math.random() * 4.4,
        depth: 0.55 + Math.random() * 0.9
      });
    }

    // 1. Curved Front Visor Shell (~46% of points)
    const visorCount = Math.floor(count * 0.46);
    for (let i = 0; i < visorCount; i++) {
      const u = (Math.random() - 0.5) * Math.PI * 0.72; // horizontal wrap angle
      const v = (Math.random() - 0.5) * 2.0;            // vertical height [-1..1]
      const onRim = Math.random() < 0.28;
      const vSnap = onRim ? (Math.random() < 0.5 ? -0.96 : 0.96) + (Math.random() - 0.5) * 0.08 : v;
      const rx = 0.88;
      const ry = 0.34 * Math.pow(Math.max(0, 1 - Math.abs(u) * 0.22), 0.5);
      const rz = 0.52;
      const x = Math.sin(u) * rx;
      const y = vSnap * ry;
      const z = Math.cos(u) * rz + 0.16;
      // Subtle nose bridge cutout at bottom center
      if (y < -0.16 && Math.abs(x) < 0.15) continue;
      pushPoint(x, y, z);
    }

    // 2. Dual Optical Lens Rings (~14% of points)
    const lensCount = Math.floor(count * 0.14);
    for (let i = 0; i < lensCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const theta = Math.random() * Math.PI * 2;
      const ringR = 0.14 + (Math.random() < 0.65 ? 0.03 : (Math.random() - 0.5) * 0.09);
      const x = side * 0.26 + Math.cos(theta) * ringR;
      const y = Math.sin(theta) * ringR * 0.92;
      const z = 0.44 + (Math.random() - 0.5) * 0.05;
      pushPoint(x, y, z);
    }

    // 3. Side Temple Arms (~16% of points)
    const armCount = Math.floor(count * 0.16);
    for (let i = 0; i < armCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const t = Math.random(); // 0 = front visor hinge, 1 = rear strap joint
      const x = side * (0.72 + Math.sin(t * Math.PI) * 0.12 - t * 0.14);
      const y = (Math.random() - 0.5) * 0.12 + t * 0.06;
      const z = lerp(0.32, -0.58, t);
      pushPoint(x, y, z);
    }

    // 4. Halo Headstrap & Top Arch (~18% of points)
    const strapCount = Math.floor(count * 0.18);
    for (let i = 0; i < strapCount; i++) {
      if (i < strapCount * 0.65) {
        // Rear curved halo band
        const ang = (Math.random() - 0.5) * Math.PI * 1.15;
        const x = Math.sin(ang) * 0.64;
        const z = -0.34 - Math.cos(ang) * 0.52;
        const y = 0.06 + (Math.random() - 0.5) * 0.14;
        pushPoint(x, y, z);
      } else {
        // Top sagittal arch
        const t = Math.random();
        const x = (Math.random() - 0.5) * 0.12;
        const y = 0.26 + Math.sin(t * Math.PI) * 0.34;
        const z = lerp(0.42, -0.78, t);
        pushPoint(x, y, z);
      }
    }

    // 5. Fill any remaining quota with ambient volumetric halo points around headset
    while (vertices.length < count) {
      const u = Math.random() * Math.PI * 2;
      const v = Math.acos(2 * Math.random() - 1);
      const r = 0.7 + Math.random() * 0.45;
      pushPoint(
        r * Math.sin(v) * Math.cos(u) * 0.95,
        r * Math.cos(v) * 0.55,
        r * Math.sin(v) * Math.sin(u) * 0.95
      );
    }

    return vertices;
  }

  function loadSketchfabScript() {
    if (window.Sketchfab) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${SKETCHFAB_API_SRC}"]`);
      if (existing) {
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => reject(new Error('Sketchfab API failed')), { once: true });
        return;
      }
      const s = document.createElement('script');
      s.src = SKETCHFAB_API_SRC;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('Sketchfab API failed'));
      document.head.appendChild(s);
    });
  }

  function initHoloExperience() {
    const canvas = document.getElementById('holo-particles-canvas');
    const sketchfabStage = document.getElementById('holo-sketchfab-stage');
    const iframe = document.getElementById('sketchfab-hero-frame');
    const scrollCue = document.getElementById('holo-scroll-cue');
    const entryStage = document.getElementById('holo-entry-stage');

    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isDesktop = () => window.innerWidth >= 768;

    // -----------------------------------------------------------------------
    // A. VIEWPORT & ENTRY STATE
    // -----------------------------------------------------------------------
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    function resizeCanvas() {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
    }
    resizeCanvas();

    const initialHash = window.location.hash && window.location.hash.length > 1 && window.location.hash !== '#top';
    let lastScrollY = window.scrollY || 0;
    let scatterThreshold = Math.max(240, Math.min(height * 0.55, 520));

    // If user lands directly on a hash (e.g. #about), start with homepage open & scattered particles
    let scatterProgress = (initialHash || lastScrollY > 40) ? 1 : 0;
    let targetScatter = scatterProgress;
    let hasTriggeredBurst = scatterProgress > 0.08;

    function syncEntryBodyClass(scrollY) {
      const inEntry = scrollY <= 24 && !initialHash;
      document.body.classList.toggle('holo-entry-active', inEntry);
      if (scrollCue) {
        scrollCue.classList.toggle('is-hidden', scrollY > 14 || Boolean(initialHash));
      }
    }
    syncEntryBodyClass(lastScrollY);

    // -----------------------------------------------------------------------
    // B. MOUSE TRACKING & LEFT-CLICK GRAVITATIONAL PULL STATE
    // -----------------------------------------------------------------------
    let mouseX = width * 0.5;
    let mouseY = height * 0.5;
    let targetNormX = 0;
    let targetNormY = 0;
    let smoothNormX = 0;
    let smoothNormY = 0;

    let isLeftMouseDown = false;
    let clickGravityPulse = 0; // decays after quick click
    let gravityRippleRadius = 0;

    window.addEventListener('mousemove', (e) => {
      mouseX = e.clientX;
      mouseY = e.clientY;
      targetNormX = clamp((e.clientX / Math.max(1, width)) * 2 - 1, -1, 1);
      targetNormY = clamp((e.clientY / Math.max(1, height)) * 2 - 1, -1, 1);
    }, { passive: true });

    window.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      mouseX = e.clientX;
      mouseY = e.clientY;
      isLeftMouseDown = true;
      clickGravityPulse = 1.0;
      gravityRippleRadius = 8;
    }, { passive: true });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        isLeftMouseDown = false;
      }
    }, { passive: true });

    window.addEventListener('blur', () => {
      isLeftMouseDown = false;
    });

    window.addEventListener('touchstart', (e) => {
      if (e.touches && e.touches[0]) {
        mouseX = e.touches[0].clientX;
        mouseY = e.touches[0].clientY;
        targetNormX = clamp((mouseX / Math.max(1, width)) * 2 - 1, -1, 1);
        targetNormY = clamp((mouseY / Math.max(1, height)) * 2 - 1, -1, 1);
        isLeftMouseDown = true;
        clickGravityPulse = 1.0;
        gravityRippleRadius = 8;
      }
    }, { passive: true });

    window.addEventListener('touchmove', (e) => {
      if (e.touches && e.touches[0]) {
        mouseX = e.touches[0].clientX;
        mouseY = e.touches[0].clientY;
        targetNormX = clamp((mouseX / Math.max(1, width)) * 2 - 1, -1, 1);
        targetNormY = clamp((mouseY / Math.max(1, height)) * 2 - 1, -1, 1);
      }
    }, { passive: true });

    window.addEventListener('touchend', () => {
      isLeftMouseDown = false;
    }, { passive: true });

    // -----------------------------------------------------------------------
    // B2. MOBILE GYROSCOPE ORIENTATION (PROPORTIONAL TO PARTICLE & HEADSET MOTION)
    // -----------------------------------------------------------------------
    let gyroActive = false;
    let baseTiltX = null;
    let baseTiltY = null;
    let gyroNormX = 0;
    let gyroNormY = 0;
    let smoothGyroX = 0;
    let smoothGyroY = 0;
    let gyroListenerAttached = false;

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

      // Map +/- 40 degrees tilt proportionally to [-1, 1]
      const deltaX = clamp(tiltX - baseTiltX, -40, 40);
      const deltaY = clamp(tiltY - baseTiltY, -40, 40);
      gyroNormX = deltaX / 40;
      gyroNormY = deltaY / 40;
      gyroActive = true;
    }

    function attachGyroListener() {
      if (gyroListenerAttached || typeof window.DeviceOrientationEvent === 'undefined') return;
      gyroListenerAttached = true;
      window.addEventListener('deviceorientation', handleDeviceOrientation, { passive: true });
    }

    if (typeof window.DeviceOrientationEvent !== 'undefined') {
      if (typeof window.DeviceOrientationEvent.requestPermission === 'function') {
        // iOS 13+ requires permission from a user gesture
        const requestGyroOnGesture = () => {
          window.DeviceOrientationEvent.requestPermission()
            .then((state) => {
              if (state === 'granted') attachGyroListener();
            })
            .catch(() => {});
        };
        window.addEventListener('touchstart', requestGyroOnGesture, { once: true, passive: true });
        window.addEventListener('click', requestGyroOnGesture, { once: true, passive: true });
      } else {
        attachGyroListener();
      }
    }

    // -----------------------------------------------------------------------
    // C. SKETCHFAB VIVE FOCUS ONE EMBED & MOUSE-POSITION CAMERA ROTATION
    // -----------------------------------------------------------------------
    let sketchfabApi = null;
    let sketchfabReady = false;
    let sfBaseTarget = [0, 0, 0];
    let sfBaseRadius = 3.2;
    let sfBaseAzimuth = Math.PI * 0.5;
    let sfBaseElevation = 0.12;
    let lastCamX = null;
    let lastCamY = null;
    let lastCamZ = null;

    if (iframe && sketchfabStage) {
      loadSketchfabScript()
        .then(() => {
          if (!window.Sketchfab) return;
          const client = new window.Sketchfab('1.12.1', iframe);
          client.init(SKETCHFAB_UID, {
            autostart: 1,
            preload: 1,
            transparent: 1,
            ui_theme: 'dark',
            ui_controls: 0,
            ui_infos: 0,
            ui_stop: 0,
            ui_watermark: 0,
            ui_hint: 0,
            ui_help: 0,
            ui_settings: 0,
            ui_vr: 0,
            ui_fullscreen: 0,
            ui_annotations: 0,
            scrollwheel: 0,
            camera: 0,
            success: function (api) {
              sketchfabApi = api;
              api.start();
              api.addEventListener('viewerready', function () {
                sketchfabReady = true;
                try {
                  api.setBackground({ transparent: true }, function () {});
                } catch (_) {}

                api.getCameraLookAt(function (err, cam) {
                  if (!err && cam && cam.position && cam.target) {
                    sfBaseTarget = cam.target.slice();
                    const dx = cam.position[0] - sfBaseTarget[0];
                    const dy = cam.position[1] - sfBaseTarget[1];
                    const dz = cam.position[2] - sfBaseTarget[2];
                    sfBaseRadius = Math.max(0.5, Math.hypot(dx, dy, dz));
                    sfBaseAzimuth = Math.atan2(dy, dx);
                    sfBaseElevation = Math.asin(clamp(dz / sfBaseRadius, -0.95, 0.95));
                  }
                });
              });
            },
            error: function () {
              // Fallback: keep procedural holographic headset point-cloud active
              sketchfabReady = false;
            }
          });
        })
        .catch(() => {
          sketchfabReady = false;
        });
    }

    function updateSketchfabCamera(elapsed) {
      if (!sketchfabReady || !sketchfabApi || scatterProgress > 0.92) return;

      // Subtle idle float combined with user mouse position rotation
      const idleYaw = Math.sin(elapsed * 0.55) * 0.07;
      const idlePitch = Math.cos(elapsed * 0.42) * 0.04;

      const azimuth = sfBaseAzimuth - smoothNormX * 1.05 + idleYaw;
      const elevation = clamp(sfBaseElevation + smoothNormY * 0.52 + idlePitch, -1.05, 1.05);

      const cosEl = Math.cos(elevation);
      const eyeX = sfBaseTarget[0] + sfBaseRadius * cosEl * Math.cos(azimuth);
      const eyeY = sfBaseTarget[1] + sfBaseRadius * cosEl * Math.sin(azimuth);
      const eyeZ = sfBaseTarget[2] + sfBaseRadius * Math.sin(elevation);

      if (
        lastCamX === null ||
        Math.abs(eyeX - lastCamX) > 0.001 ||
        Math.abs(eyeY - lastCamY) > 0.001 ||
        Math.abs(eyeZ - lastCamZ) > 0.001
      ) {
        lastCamX = eyeX;
        lastCamY = eyeY;
        lastCamZ = eyeZ;
        sketchfabApi.setCameraLookAt([eyeX, eyeY, eyeZ], sfBaseTarget, 0);
      }
    }

    // -----------------------------------------------------------------------
    // D. PARTICLE SIMULATION (VERTEX SCATTER + AIR CONTAINER + GRAVITY)
    // -----------------------------------------------------------------------
    const PARTICLE_COUNT = isDesktop() ? 1400 : 850;
    const particles = generateHeadsetVertices(PARTICLE_COUNT).map((v) => {
      const startX = width * 0.5 + v.hx * Math.min(width, height) * 0.28;
      const startY = height * 0.5 - v.hy * Math.min(width, height) * 0.28;
      const randAngle = Math.random() * Math.PI * 2;
      const scatteredStart = scatterProgress >= 0.99;

      return {
        ...v,
        x: scatteredStart ? Math.random() * width : startX,
        y: scatteredStart ? Math.random() * height : startY,
        vx: scatteredStart ? (Math.random() - 0.5) * 180 : 0,
        vy: scatteredStart ? (Math.random() - 0.5) * 180 : 0,
        burstAngle: Math.atan2(-v.hy, v.hx) + (Math.random() - 0.5) * 0.85,
        burstSpeed: 540 + Math.random() * 980,
        airSeedX: Math.random() * 100,
        airSeedY: Math.random() * 100,
        driftSpeed: 72 + Math.random() * 95,
        wanderAngle: randAngle
      };
    });

    function triggerScatterBurst() {
      const cx = width * 0.5;
      const cy = height * 0.5;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const dx = p.x - cx;
        const dy = p.y - cy;
        const baseAng = (dx === 0 && dy === 0) ? p.burstAngle : Math.atan2(dy, dx);
        const swirlAng = baseAng + (Math.random() - 0.5) * 0.65;
        const spd = p.burstSpeed * (0.75 + Math.random() * 0.55);
        p.vx += Math.cos(swirlAng) * spd;
        p.vy += Math.sin(swirlAng) * spd;
      }
    }

    // -----------------------------------------------------------------------
    // D2. VISIBLE UI WALL COLLIDERS (TEXT, BOXES, CARDS, IMAGES)
    // -----------------------------------------------------------------------
    const BOX_WALL_SELECTOR = [
      '.cin-brand',
      '.cin-nav-links',
      '.cin-hamburger',
      '#noomo-scroll-hud',
      '.intro-actions a',
      '.xr-sel-box',
      '.about-index-grid',
      '.institution-lead-card',
      '.member-card',
      '.about-team-filter-btn',
      '.ps-sim-hero',
      '.ps-card',
      '.ps-back-btn',
      '.ps-empty-box',
      '.op-card',
      '.timeline-card',
      '.event-card',
      '#events-empty',
      '#res-search',
      '.subpage-card',
      '.sp-content-sections img',
      '.cin-footer-brand',
      '.cin-footer-info',
      '.cin-footer-contact',
      '.cin-footer-social'
    ].join(',');

    const TEXT_WALL_SELECTOR = [
      '.noomo-bracket-tag',
      '.intro-headline',
      '.intro-lead',
      '.about-hero-title',
      '.about-hero-tag',
      '.section-title',
      '.ps-header-hero h2',
      '.ps-header-lead',
      '.ps-section-title',
      '.ps-clean-title',
      '.ps-clean-desc',
      '.subpage-title',
      '.subpage-lead',
      '.noomo-marquee-item'
    ].join(',');

    let cachedBoxEls = [];
    let cachedTextEls = [];
    let activeWalls = [];
    let lastDomScanTime = -1000;
    let lastWallUpdateTime = -1000;
    let wallsDirty = true;

    function refreshWallElements() {
      cachedBoxEls = Array.from(document.querySelectorAll(BOX_WALL_SELECTOR));
      cachedTextEls = Array.from(document.querySelectorAll(TEXT_WALL_SELECTOR));
    }
    refreshWallElements();

    if ('MutationObserver' in window) {
      const mo = new MutationObserver(() => {
        lastDomScanTime = -1000;
        wallsDirty = true;
      });
      mo.observe(document.body, { childList: true, subtree: true });
    }

    function updateActiveWalls(now) {
      if (document.body.classList.contains('holo-entry-active')) {
        activeWalls = [];
        return;
      }

      if (now - lastDomScanTime > 900) {
        refreshWallElements();
        lastDomScanTime = now;
      }

      if (!wallsDirty && now - lastWallUpdateTime < 65) {
        return;
      }
      wallsDirty = false;
      lastWallUpdateTime = now;

      const nextWalls = [];
      const range = document.createRange ? document.createRange() : null;

      // 1. Solid boxes, cards, buttons, inputs, nav & HUD
      for (let i = 0; i < cachedBoxEls.length; i++) {
        const el = cachedBoxEls[i];
        if (!el || !el.isConnected) continue;
        // Skip hidden elements
        if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') continue;
        const r = el.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) continue;
        if (r.bottom < -30 || r.top > height + 30 || r.right < -30 || r.left > width + 30) continue;
        const st = getComputedStyle(el);
        if (st.visibility === 'hidden' || parseFloat(st.opacity) < 0.08) continue;

        nextWalls.push({
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom
        });
      }

      // 2. Tight line-level text bounds via Range.getClientRects()
      for (let i = 0; i < cachedTextEls.length; i++) {
        const el = cachedTextEls[i];
        if (!el || !el.isConnected) continue;
        if (el.offsetParent === null) continue;
        const outer = el.getBoundingClientRect();
        if (outer.width < 4 || outer.height < 4) continue;
        if (outer.bottom < -30 || outer.top > height + 30 || outer.right < -30 || outer.left > width + 30) continue;
        const st = getComputedStyle(el);
        if (st.visibility === 'hidden' || parseFloat(st.opacity) < 0.08) continue;

        if (range) {
          try {
            range.selectNodeContents(el);
            const rects = range.getClientRects();
            for (let j = 0; j < rects.length; j++) {
              const cr = rects[j];
              if (cr.width < 4 || cr.height < 4) continue;
              if (cr.bottom < -20 || cr.top > height + 20 || cr.right < -20 || cr.left > width + 20) continue;
              nextWalls.push({
                left: cr.left,
                top: cr.top,
                right: cr.right,
                bottom: cr.bottom
              });
            }
            continue;
          } catch (_) {}
        }

        nextWalls.push({
          left: outer.left,
          top: outer.top,
          right: outer.right,
          bottom: outer.bottom
        });
      }

      activeWalls = nextWalls;
    }

    let pendingScrollDelta = 0;

    function handleScroll() {
      const sy = window.scrollY || 0;
      const delta = sy - lastScrollY;
      lastScrollY = sy;
      pendingScrollDelta += delta;
      wallsDirty = true;

      scatterThreshold = Math.max(240, Math.min(height * 0.55, 520));
      targetScatter = initialHash && sy < 10 ? 1 : clamp(sy / scatterThreshold, 0, 1);

      if (!hasTriggeredBurst && targetScatter > 0.08) {
        hasTriggeredBurst = true;
        triggerScatterBurst();
      } else if (hasTriggeredBurst && sy <= 6 && !initialHash) {
        hasTriggeredBurst = false;
      }

      syncEntryBodyClass(sy);
    }

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', () => {
      resizeCanvas();
      wallsDirty = true;
      scatterThreshold = Math.max(240, Math.min(height * 0.55, 520));
    }, { passive: true });

    // Project 3D headset vertex onto 2D screen matching mouse rotation
    function projectHeadsetPoint(p, yaw, pitch, scale) {
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);

      // Rotate around Y (yaw)
      const x1 = p.hx * cosY - p.hz * sinY;
      const z1 = p.hx * sinY + p.hz * cosY;
      // Rotate around X (pitch)
      const y2 = p.hy * cosP - z1 * sinP;
      const z2 = p.hy * sinP + z1 * cosP;

      const fov = 3.2;
      const persp = fov / Math.max(1.2, fov - z2);
      return {
        px: width * 0.5 + x1 * scale * persp,
        py: height * 0.5 - y2 * scale * persp,
        persp
      };
    }

    let prevTime = performance.now();

    function tick(now) {
      requestAnimationFrame(tick);

      const dt = Math.min(0.033, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;
      const elapsed = now * 0.001;

      // Smooth mouse, gyro & scatter interpolation
      const mouseLerp = 1 - Math.pow(0.001, dt);
      smoothGyroX = lerp(smoothGyroX, gyroNormX, mouseLerp * 0.4);
      smoothGyroY = lerp(smoothGyroY, gyroNormY, mouseLerp * 0.4);

      const combinedTargetX = gyroActive ? clamp(targetNormX * 0.45 + smoothGyroX, -1, 1) : targetNormX;
      const combinedTargetY = gyroActive ? clamp(targetNormY * 0.45 + smoothGyroY, -1, 1) : targetNormY;
      smoothNormX = lerp(smoothNormX, combinedTargetX, mouseLerp * 0.38);
      smoothNormY = lerp(smoothNormY, combinedTargetY, mouseLerp * 0.38);

      const prevScatter = scatterProgress;
      scatterProgress = lerp(scatterProgress, targetScatter, 1 - Math.pow(0.0004, dt));
      if (Math.abs(scatterProgress - targetScatter) < 0.001) {
        scatterProgress = targetScatter;
      }

      // Trigger burst if smooth scatter just crossed threshold
      if (!hasTriggeredBurst && scatterProgress > 0.08 && prevScatter <= 0.08) {
        hasTriggeredBurst = true;
        triggerScatterBurst();
      }

      // Update Sketchfab stage visibility & mouse-controlled rotation
      if (sketchfabStage) {
        const sfOpacity = sketchfabReady ? clamp(1 - scatterProgress * 2.5, 0, 1) : 0;
        const sfScale = 1 + scatterProgress * 0.12;
        sketchfabStage.style.opacity = sfOpacity.toFixed(3);
        sketchfabStage.style.transform = `scale(${sfScale.toFixed(4)})`;
        sketchfabStage.classList.toggle('is-scattered', scatterProgress > 0.42);
      }

      if (!prefersReducedMotion) {
        updateSketchfabCamera(elapsed);
      }

      // Decay click pulse when mouse button released
      if (!isLeftMouseDown && clickGravityPulse > 0) {
        clickGravityPulse = Math.max(0, clickGravityPulse - dt * 1.45);
      }
      const gravityActive = isLeftMouseDown || clickGravityPulse > 0.02;
      const gravityIntensity = isLeftMouseDown ? 1.0 : clickGravityPulse;

      if (gravityActive) {
        gravityRippleRadius = (gravityRippleRadius + dt * 170) % 92;
      }

      // Render particles
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const headsetScale = Math.min(width, height) * 0.27;
      const yaw = smoothNormX * 0.95 + Math.sin(elapsed * 0.6) * 0.07;
      const pitch = smoothNormY * 0.48 + Math.cos(elapsed * 0.46) * 0.04;
      const scrollImpulse = clamp(pendingScrollDelta, -100, 100);
      pendingScrollDelta = 0;

      // Determine particle mode:
      // scatterProgress ~ 0: bound to 3D headset silhouette (subtle aura if Sketchfab ready, full hologram if fallback)
      // scatterProgress > 0.15: free air particles inside screen container + gravitational cursor pull
      const isFreeAir = scatterProgress > 0.15;
      const springBack = clamp(1 - scatterProgress * 4.5, 0, 1);

      const margin = 6;
      const drag = Math.pow(0.992, dt * 60);

      if (isFreeAir) {
        updateActiveWalls(now);
      } else {
        activeWalls = [];
      }

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];

        if (!isFreeAir || springBack > 0.12) {
          const { px, py } = projectHeadsetPoint(p, yaw, pitch, headsetScale);
          // Spring pull back to 3D headset vertex when at top of page
          const pull = isFreeAir ? springBack * 18 * dt : 16 * dt;
          p.x = lerp(p.x, px, clamp(pull, 0, 1));
          p.y = lerp(p.y, py, clamp(pull, 0, 1));
          p.vx *= 0.82;
          p.vy *= 0.82;
        }

        if (isFreeAir) {
          // 1. High-energy air-current turbulence + micro kinetic jitter
          const flowAngle =
            Math.sin(p.x * 0.0038 + elapsed * 0.9 + p.airSeedX) * Math.PI +
            Math.cos(p.y * 0.0038 - elapsed * 0.78 + p.airSeedY) * Math.PI * 0.75;
          p.vx += (Math.cos(flowAngle) * p.driftSpeed + (Math.random() - 0.5) * 240) * dt;
          p.vy += (Math.sin(flowAngle) * p.driftSpeed + (Math.random() - 0.5) * 240) * dt;

          // Mobile gyroscope proportional orientation force (3D depth-weighted tilt slosh)
          if (gyroActive) {
            p.vx += smoothGyroX * 980 * p.depth * dt;
            p.vy += smoothGyroY * 980 * p.depth * dt;
          }

          // Energetic breeze from page scrolling
          if (scrollImpulse !== 0) {
            p.vy -= scrollImpulse * 0.38 * p.depth;
          }

          // 2. High-power left-click gravitational pull toward mouse cursor
          if (gravityActive) {
            const dx = mouseX - p.x;
            const dy = mouseY - p.y;
            const distSq = dx * dx + dy * dy;
            const dist = Math.sqrt(distSq) || 1;
            const invDist = 1 / dist;

            // Strong global + near-field gravity well + energetic orbital swirl
            const force = gravityIntensity * (2200 + 260000 / (dist + 55));
            const dirX = dx * invDist;
            const dirY = dy * invDist;
            const tangX = -dirY;
            const tangY = dirX;

            p.vx += (dirX * force + tangX * force * 0.36) * dt * (0.8 + p.depth * 0.45);
            p.vy += (dirY * force + tangY * force * 0.36) * dt * (0.8 + p.depth * 0.45);

            // Controlled orbital tightening right around cursor
            if (dist < 48) {
              p.vx *= 0.91;
              p.vy *= 0.91;
            }
          }

          // 3. Air drag & high-energy velocity clamp
          p.vx *= drag;
          p.vy *= drag;
          const speedSq = p.vx * p.vx + p.vy * p.vy;
          const maxSpeed = gravityActive ? 1950 : 960;
          if (speedSq > maxSpeed * maxSpeed) {
            const s = maxSpeed / Math.sqrt(speedSq);
            p.vx *= s;
            p.vy *= s;
          }

          p.x += p.vx * dt;
          p.y += p.vy * dt;

          // 4. Visible UI info blocks (text, boxes, cards, pictures) act as solid walls
          const wallPad = p.size + 4;
          for (let wIdx = 0; wIdx < activeWalls.length; wIdx++) {
            const w = activeWalls[wIdx];
            const wl = w.left - wallPad;
            const wr = w.right + wallPad;
            const wt = w.top - wallPad;
            const wb = w.bottom + wallPad;

            if (p.x > wl && p.x < wr && p.y > wt && p.y < wb) {
              const dL = p.x - wl;
              const dR = wr - p.x;
              const dT = p.y - wt;
              const dB = wb - p.y;
              const minD = Math.min(dL, dR, dT, dB);

              if (minD === dL) {
                p.x = wl;
                p.vx = -Math.abs(p.vx) * 0.84 - 16;
              } else if (minD === dR) {
                p.x = wr;
                p.vx = Math.abs(p.vx) * 0.84 + 16;
              } else if (minD === dT) {
                p.y = wt;
                p.vy = -Math.abs(p.vy) * 0.84 - 16;
              } else {
                p.y = wb;
                p.vy = Math.abs(p.vy) * 0.84 + 16;
              }
            }
          }

          // 5. Screen acts as a closed air-particle container (energetic elastic wall bounce)
          if (p.x < margin) {
            p.x = margin;
            p.vx = Math.abs(p.vx) * 0.88 + 18;
          } else if (p.x > width - margin) {
            p.x = width - margin;
            p.vx = -Math.abs(p.vx) * 0.88 - 18;
          }
          if (p.y < margin) {
            p.y = margin;
            p.vy = Math.abs(p.vy) * 0.88 + 18;
          } else if (p.y > height - margin) {
            p.y = height - margin;
            p.vy = -Math.abs(p.vy) * 0.88 - 18;
          }

          // Guarantee no particle renders inside any visible info box/text/photo
          let occluded = false;
          for (let wIdx = 0; wIdx < activeWalls.length; wIdx++) {
            const w = activeWalls[wIdx];
            if (p.x > w.left && p.x < w.right && p.y > w.top && p.y < w.bottom) {
              occluded = true;
              break;
            }
          }
          if (occluded) continue;
        }

        // Pure white particle luminance
        const twinkle = 0.55 + 0.45 * Math.sin(elapsed * p.twinkleSpeed + p.phase);
        let alpha;
        if (!isFreeAir) {
          const baseAlpha = sketchfabReady ? lerp(0.16, 0.95, clamp(scatterProgress * 7, 0, 1)) : 0.84;
          alpha = baseAlpha * twinkle;
        } else {
          const scatterSurge = clamp(1.0 - Math.max(0, scatterProgress - 0.35) * 0.35, 0.62, 0.98);
          alpha = scatterSurge * (0.38 + twinkle * 0.52);
        }

        if (alpha <= 0.02) continue;

        const drawSize = p.size * (isFreeAir ? 0.98 : 1.08);
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, drawSize, 0, Math.PI * 2);
        ctx.fill();

        // Crisp white luminous halo on bright sparkles or particles pulled into gravity well
        if (twinkle > 0.86 || (gravityActive && Math.hypot(mouseX - p.x, mouseY - p.y) < 180)) {
          ctx.fillStyle = `rgba(255, 255, 255, ${(alpha * 0.24).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, drawSize * 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Draw crisp white gravitational field feedback at cursor when left mouse button is clicked/held
      if (gravityActive && isFreeAir) {
        const grad = ctx.createRadialGradient(mouseX, mouseY, 2, mouseX, mouseY, 130);
        grad.addColorStop(0, `rgba(255, 255, 255, ${(0.34 * gravityIntensity).toFixed(3)})`);
        grad.addColorStop(0.45, `rgba(255, 255, 255, ${(0.12 * gravityIntensity).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(mouseX, mouseY, 130, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.55 * gravityIntensity * (1 - gravityRippleRadius / 92)).toFixed(3)})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(mouseX, mouseY, 18 + gravityRippleRadius, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Ensure entry stage height adapts cleanly
    if (entryStage && initialHash) {
      entryStage.style.height = '0px';
      entryStage.style.minHeight = '0px';
    }

    requestAnimationFrame(tick);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHoloExperience);
  } else {
    initHoloExperience();
  }
})();
