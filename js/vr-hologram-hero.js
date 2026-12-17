/**
 * XR Research Lab — 3D Deep-Space Multi-Colored Star-Orb Background
 * Steady non-blinking pastel star orbs with 3D depth parallax,
 * scroll-coupled stellar motion, mobile gyroscope tilt, and left-click gravitational pull.
 * Runs cleanly behind all text, cards, and media like a 3D space backdrop.
 */
(function () {
  'use strict';

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function initSpaceStarfield() {
    const canvas = document.getElementById('holo-particles-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isDesktop = () => window.innerWidth >= 768;

    // Optional Hero 3D Scroll Ref (on index.html)
    const heroIntroContainer = document.getElementById('hero-intro-container');
    const heroSection = document.getElementById('home');

    // -----------------------------------------------------------------------
    // A. VIEWPORT SETUP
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

    // -----------------------------------------------------------------------
    // B. PRE-RENDERED LIGHT MULTI-COLORED ORB SPRITES (NO BLINKING)
    // -----------------------------------------------------------------------
    const ORB_PALETTES = [
      { core: 'rgba(255, 255, 255, 0.96)', mid: 'rgba(176, 222, 255, 0.68)', outer: 'rgba(130, 195, 255, 0)' }, // Light Starlight Blue
      { core: 'rgba(255, 255, 255, 0.96)', mid: 'rgba(218, 196, 255, 0.68)', outer: 'rgba(186, 158, 255, 0)' }, // Light Nebula Violet
      { core: 'rgba(255, 255, 255, 0.96)', mid: 'rgba(178, 246, 228, 0.68)', outer: 'rgba(132, 232, 206, 0)' }, // Light Stellar Mint
      { core: 'rgba(255, 255, 255, 0.96)', mid: 'rgba(255, 232, 184, 0.68)', outer: 'rgba(255, 210, 142, 0)' }, // Light Warm Gold
      { core: 'rgba(255, 255, 255, 0.96)', mid: 'rgba(255, 204, 224, 0.68)', outer: 'rgba(255, 170, 202, 0)' }, // Light Cosmic Rose
      { core: 'rgba(255, 255, 255, 0.96)', mid: 'rgba(226, 236, 255, 0.66)', outer: 'rgba(200, 216, 255, 0)' }  // Soft Pearl
    ];

    const SPRITE_SIZE = 64;
    const orbSprites = ORB_PALETTES.map((pal) => {
      const c = document.createElement('canvas');
      c.width = SPRITE_SIZE;
      c.height = SPRITE_SIZE;
      const sctx = c.getContext('2d');
      const half = SPRITE_SIZE / 2;
      const g = sctx.createRadialGradient(half, half, 0, half, half, half);
      g.addColorStop(0.0, pal.core);
      g.addColorStop(0.24, pal.core);
      g.addColorStop(0.52, pal.mid);
      g.addColorStop(1.0, pal.outer);
      sctx.fillStyle = g;
      sctx.beginPath();
      sctx.arc(half, half, half, 0, Math.PI * 2);
      sctx.fill();
      return c;
    });

    // -----------------------------------------------------------------------
    // C. MOUSE TRACKING & LEFT-CLICK GRAVITATIONAL PULL
    // -----------------------------------------------------------------------
    let mouseX = width * 0.5;
    let mouseY = height * 0.5;
    let isLeftMouseDown = false;
    let clickGravityPulse = 0;
    let gravityRippleRadius = 0;

    window.addEventListener('mousemove', (e) => {
      mouseX = e.clientX;
      mouseY = e.clientY;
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
        isLeftMouseDown = true;
        clickGravityPulse = 1.0;
        gravityRippleRadius = 8;
      }
    }, { passive: true });

    window.addEventListener('touchmove', (e) => {
      if (e.touches && e.touches[0]) {
        mouseX = e.touches[0].clientX;
        mouseY = e.touches[0].clientY;
      }
    }, { passive: true });

    window.addEventListener('touchend', () => {
      isLeftMouseDown = false;
    }, { passive: true });

    // -----------------------------------------------------------------------
    // D. MOBILE GYROSCOPE ORIENTATION (PROPORTIONAL TO STAR PARALLAX)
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

      gyroNormX = clamp(tiltX - baseTiltX, -40, 40) / 40;
      gyroNormY = clamp(tiltY - baseTiltY, -40, 40) / 40;
      gyroActive = true;
    }

    function attachGyroListener() {
      if (gyroListenerAttached || typeof window.DeviceOrientationEvent === 'undefined') return;
      gyroListenerAttached = true;
      window.addEventListener('deviceorientation', handleDeviceOrientation, { passive: true });
    }

    if (typeof window.DeviceOrientationEvent !== 'undefined') {
      if (typeof window.DeviceOrientationEvent.requestPermission === 'function') {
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
    // E. 3D SCROLL PARALLAX
    // -----------------------------------------------------------------------
    let lastScrollY = window.scrollY || 0;
    let pendingScrollDelta = 0;

    function updateHeroScroll(sy) {
      if (!heroIntroContainer || prefersReducedMotion) return;
      const heroH = heroSection ? Math.max(480, heroSection.offsetHeight) : height;
      const p = clamp(sy / (heroH * 0.95), 0, 1);
      const tiltX = p * 12;
      const shiftZ = -p * 100;
      const shiftY = p * 32;
      const fade = clamp(1 - p * 0.92, 0.15, 1);
      heroIntroContainer.style.transform = `translate3d(0, ${shiftY.toFixed(1)}px, ${shiftZ.toFixed(1)}px) rotateX(${tiltX.toFixed(2)}deg)`;
      heroIntroContainer.style.opacity = fade.toFixed(3);
    }

    function handleScroll() {
      const sy = window.scrollY || 0;
      const delta = sy - lastScrollY;
      lastScrollY = sy;
      pendingScrollDelta += delta;
      updateHeroScroll(sy);
    }

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', () => {
      resizeCanvas();
      updateHeroScroll(window.scrollY || 0);
    }, { passive: true });

    updateHeroScroll(lastScrollY);

    // -----------------------------------------------------------------------
    // F. 3D STELLAR ORB SIMULATION (STEADY NON-BLINKING STARS)
    // -----------------------------------------------------------------------
    const STAR_COUNT = isDesktop() ? 320 : 180;
    // Uniform cosmic drift direction with depth-scaled parallax speed
    const driftAngle = -0.35; // Gentle diagonal drift across space
    const driftDirX = Math.cos(driftAngle);
    const driftDirY = Math.sin(driftAngle);

    const stars = Array.from({ length: STAR_COUNT }, () => {
      const depth = 0.22 + Math.random() * 0.95; // 3D z-depth factor
      const cruiseSpeed = (8 + Math.random() * 14) * depth;
      const baseVx = driftDirX * cruiseSpeed + (Math.random() - 0.5) * 4 * depth;
      const baseVy = driftDirY * cruiseSpeed + (Math.random() - 0.5) * 4 * depth;

      return {
        x: Math.random() * width,
        y: Math.random() * height,
        vx: baseVx,
        vy: baseVy,
        baseVx,
        baseVy,
        depth,
        // Glowing orb diameter (radius * 2) scaled by 3D depth
        orbRadius: 2.2 + depth * 4.4 + (Math.random() > 0.88 ? 2.6 : 0),
        // Steady constant luminance (no blinking!)
        alpha: clamp(0.42 + depth * 0.5, 0.38, 0.95),
        sprite: orbSprites[Math.floor(Math.random() * orbSprites.length)]
      };
    });

    // Sort back-to-front by depth so closer stars layer naturally over distant ones
    stars.sort((a, b) => a.depth - b.depth);

    let prevTime = performance.now();

    function tick(now) {
      requestAnimationFrame(tick);

      const dt = Math.min(0.033, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;

      const gyroLerp = 1 - Math.pow(0.001, dt);
      smoothGyroX = lerp(smoothGyroX, gyroNormX, gyroLerp * 0.4);
      smoothGyroY = lerp(smoothGyroY, gyroNormY, gyroLerp * 0.4);

      if (!isLeftMouseDown && clickGravityPulse > 0) {
        clickGravityPulse = Math.max(0, clickGravityPulse - dt * 1.45);
      }
      const gravityActive = isLeftMouseDown || clickGravityPulse > 0.02;
      const gravityIntensity = isLeftMouseDown ? 1.0 : clickGravityPulse;

      if (gravityActive) {
        gravityRippleRadius = (gravityRippleRadius + dt * 170) % 92;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const scrollImpulse = clamp(pendingScrollDelta, -120, 120);
      pendingScrollDelta = 0;

      const wrapMargin = 36;
      const relaxRate = 1 - Math.pow(0.18, dt); // Smoothly settles back to cosmic drift after gravity

      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];

        if (!prefersReducedMotion) {
          // 1. Gentle relaxation toward steady stellar drift velocity
          s.vx = lerp(s.vx, s.baseVx, relaxRate);
          s.vy = lerp(s.vy, s.baseVy, relaxRate);

          // 2. Mobile gyroscope 3D depth parallax tilt
          if (gyroActive) {
            s.vx += smoothGyroX * 420 * s.depth * dt;
            s.vy += smoothGyroY * 420 * s.depth * dt;
          }

          // 3. 3D movie-credits scroll parallax (near stars move faster than distant stars)
          if (scrollImpulse !== 0) {
            s.y -= scrollImpulse * 0.24 * s.depth;
          }

          // 4. High-power left-click gravitational pull toward mouse cursor
          if (gravityActive) {
            const dx = mouseX - s.x;
            const dy = mouseY - s.y;
            const dist = Math.hypot(dx, dy) || 1;
            const invDist = 1 / dist;

            const force = gravityIntensity * (2200 + 260000 / (dist + 55));
            const dirX = dx * invDist;
            const dirY = dy * invDist;
            const tangX = -dirY;
            const tangY = dirX;

            s.vx += (dirX * force + tangX * force * 0.36) * dt * (0.7 + s.depth * 0.5);
            s.vy += (dirY * force + tangY * force * 0.36) * dt * (0.7 + s.depth * 0.5);

            if (dist < 48) {
              s.vx *= 0.91;
              s.vy *= 0.91;
            }
          }

          // 5. Speed clamp
          const speedSq = s.vx * s.vx + s.vy * s.vy;
          const maxSpeed = gravityActive ? 1900 : 420;
          if (speedSq > maxSpeed * maxSpeed) {
            const scale = maxSpeed / Math.sqrt(speedSq);
            s.vx *= scale;
            s.vy *= scale;
          }

          s.x += s.vx * dt;
          s.y += s.vy * dt;

          // 6. Seamless toroidal space wrap (infinite starfield)
          if (s.x < -wrapMargin) s.x = width + wrapMargin;
          else if (s.x > width + wrapMargin) s.x = -wrapMargin;

          if (s.y < -wrapMargin) s.y = height + wrapMargin;
          else if (s.y > height + wrapMargin) s.y = -wrapMargin;
        }

        // 7. Draw steady non-blinking light multi-colored orb
        const drawSize = s.orbRadius * 2;
        ctx.globalAlpha = s.alpha;
        ctx.drawImage(s.sprite, s.x - s.orbRadius, s.y - s.orbRadius, drawSize, drawSize);
      }

      ctx.globalAlpha = 1;

      // Subtle gravitational singularity ring at cursor when pulling stars
      if (gravityActive) {
        const grad = ctx.createRadialGradient(mouseX, mouseY, 2, mouseX, mouseY, 130);
        grad.addColorStop(0, `rgba(210, 230, 255, ${(0.28 * gravityIntensity).toFixed(3)})`);
        grad.addColorStop(0.45, `rgba(180, 200, 255, ${(0.1 * gravityIntensity).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(180, 200, 255, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(mouseX, mouseY, 130, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(235, 245, 255, ${(0.48 * gravityIntensity * (1 - gravityRippleRadius / 92)).toFixed(3)})`;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(mouseX, mouseY, 18 + gravityRippleRadius, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    requestAnimationFrame(tick);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSpaceStarfield);
  } else {
    initSpaceStarfield();
  }
})();
