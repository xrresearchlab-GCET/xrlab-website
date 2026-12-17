/**
 * XR Research Lab — 3D Deep-Space Sand-Clock (Hourglass) Star-Orb Backdrop
 * Inspired by NGC 6302 (Butterfly Nebula):
 * - Stars start at the bottom of the screen, flow upward, pinch & twist through
 *   the middle waist, and fan out into the upper sand-clock lobe.
 * - Steady non-blinking light multi-colored glowing orbs (pearl, lavender, rose,
 *   soft teal, warm amber-gold, starlight blue) layered behind all UI content.
 * - Preserves full left-click gravitational pull, scroll 3D parallax, and mobile gyro.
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
    // B. PRE-RENDERED NON-BLINKING MULTI-COLORED ORB SPRITES (NEBULA PALETTE)
    // -----------------------------------------------------------------------
    // 0: Icy Pearl-White (waist/core), 1: Pale Lavender, 2: Soft Cosmic Pink,
    // 3: Soft Stellar Teal, 4: Warm Amber-Gold (outer wings), 5: Starlight Blue (deep space)
    const ORB_PALETTES = [
      { core: 'rgba(255, 255, 255, 0.98)', mid: 'rgba(235, 232, 255, 0.72)', outer: 'rgba(215, 208, 255, 0)' }, // 0 Pearl-Lavender
      { core: 'rgba(255, 255, 255, 0.96)', mid: 'rgba(222, 198, 255, 0.70)', outer: 'rgba(190, 156, 255, 0)' }, // 1 Soft Lavender
      { core: 'rgba(255, 255, 255, 0.96)', mid: 'rgba(255, 192, 224, 0.70)', outer: 'rgba(255, 152, 204, 0)' }, // 2 Cosmic Rose-Pink
      { core: 'rgba(255, 255, 255, 0.96)', mid: 'rgba(168, 240, 232, 0.68)', outer: 'rgba(120, 220, 212, 0)' }, // 3 Nebula Teal
      { core: 'rgba(255, 248, 235, 0.95)', mid: 'rgba(255, 196, 134, 0.68)', outer: 'rgba(235, 136, 72, 0)' },  // 4 Warm Amber-Copper
      { core: 'rgba(255, 255, 255, 0.96)', mid: 'rgba(182, 222, 255, 0.68)', outer: 'rgba(136, 196, 255, 0)' }  // 5 Starlight Blue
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
    // E. HERO 3D SCROLL PARALLAX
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
    // F. 3D SAND-CLOCK (HOURGLASS) TWISTING UPWARD STAR-ORB SYSTEM
    // -----------------------------------------------------------------------
    const TOTAL_STARS = isDesktop() ? 420 : 230;
    const STREAM_COUNT = Math.floor(TOTAL_STARS * 0.84); // 84% form the upward twisting sand-clock stream

    // Compute 3D hourglass target position for normalized height u in [0 (bottom), 1 (top)]
    function getHourglassTarget(u, theta, radialFactor, swirlPhase) {
      // d = -1 at bottom, 0 at pinched middle waist, +1 at top
      const d = 2 * u - 1;
      const lobeRadius = Math.min(width * 0.36, 440);
      const waistRadius = Math.min(width * 0.03, 30);

      // Smooth bipolar hyperboloid sand-clock curve pinching tightly in the center
      const rEnvelope = waistRadius + (lobeRadius - waistRadius) * Math.pow(Math.abs(d), 1.32);
      const r = rEnvelope * radialFactor;

      // 3D cylindrical projection around center axis
      const x3d = Math.cos(theta) * r;
      const z3d = Math.sin(theta) * r; // +z is closer to camera, -z is farther

      // Gentle 3D tilt & vertical mapping from bottom (u=0) -> top (u=1)
      const margin = 44;
      const spanH = height + margin * 2;
      const baseY = (height + margin) - u * spanH;

      // Slight perspective bow along z3d so the twist reads clearly in 3D
      const perspScale = 1 + (z3d / Math.max(400, lobeRadius)) * 0.14;
      const targetX = width * 0.5 + x3d * perspScale + Math.sin(u * Math.PI * 2 + swirlPhase) * 6 * radialFactor;
      const targetY = baseY + z3d * 0.085;

      return { targetX, targetY, z3d, lobeRadius, d };
    }

    function pickStreamSprite(radialFactor) {
      // Match Butterfly Nebula palette layers: core pearl/lavender/pink -> mid teal/rose -> outer warm copper-gold
      if (radialFactor < 0.34) {
        return Math.random() < 0.65 ? orbSprites[0] : orbSprites[1];
      }
      if (radialFactor < 0.64) {
        const r = Math.random();
        if (r < 0.42) return orbSprites[2];
        if (r < 0.72) return orbSprites[1];
        return orbSprites[3];
      }
      return Math.random() < 0.68 ? orbSprites[4] : orbSprites[2];
    }

    const stars = Array.from({ length: TOTAL_STARS }, (_, idx) => {
      const isStream = idx < STREAM_COUNT;

      if (isStream) {
        // Initial launch: concentrate stars starting from the bottom rising upward into the pinch
        // so the initial motion visibly streams upward from bottom -> middle twist -> upper lobe
        const u = Math.pow(Math.random(), 1.38) * 0.96;
        const theta = Math.random() * Math.PI * 2;
        // Core-to-wing distribution
        const radialFactor = 0.14 + Math.pow(Math.random(), 0.85) * 0.92;
        const swirlPhase = Math.random() * Math.PI * 2;
        const upSpeed = 0.055 + Math.random() * 0.055; // normalized height per second (bottom -> top in ~10-18s)
        const baseSpin = 0.35 + Math.random() * 0.35;

        const initPos = getHourglassTarget(u, theta, radialFactor, swirlPhase);
        const depthNorm = clamp(0.55 + (initPos.z3d / Math.max(260, initPos.lobeRadius)) * 0.45, 0.25, 1.0);

        return {
          isStream: true,
          u,
          theta,
          radialFactor,
          swirlPhase,
          upSpeed,
          baseSpin,
          x: initPos.targetX,
          y: initPos.targetY,
          vx: 0,
          vy: -upSpeed * height,
          orbRadius: (2.3 + depthNorm * 3.8) + (radialFactor < 0.38 ? 1.4 : 0),
          alpha: clamp(0.46 + depthNorm * 0.48, 0.4, 0.95),
          depth: depthNorm,
          sprite: pickStreamSprite(radialFactor)
        };
      }

      // Deep-space distant field stars outside the sand-clock stream
      const depth = 0.2 + Math.random() * 0.65;
      return {
        isStream: false,
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 4,
        vy: -(4 + Math.random() * 8) * depth,
        baseVx: (Math.random() - 0.5) * 4,
        baseVy: -(4 + Math.random() * 8) * depth,
        orbRadius: 1.7 + depth * 2.5,
        alpha: clamp(0.35 + depth * 0.5, 0.32, 0.85),
        depth,
        sprite: Math.random() < 0.65 ? orbSprites[5] : orbSprites[0]
      };
    });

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

      const wrapMargin = 44;

      // Sort back-to-front by depth each frame so 3D twist overlaps naturally
      stars.sort((a, b) => a.depth - b.depth);

      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];

        if (!prefersReducedMotion) {
          if (s.isStream) {
            // 1. Advance upward from bottom (u=0) -> top (u=1)
            s.u += s.upSpeed * dt;
            if (s.u > 1) {
              // Seamless recycle back to the bottom of the sand clock
              s.u -= 1;
              const resetPos = getHourglassTarget(s.u, s.theta, s.radialFactor, s.swirlPhase);
              s.x = resetPos.targetX;
              s.y = resetPos.targetY;
              s.vx = 0;
              s.vy = -s.upSpeed * height;
            }

            // 2. Twist rapidly as the star passes through the pinched middle waist (d = 0)
            const d = 2 * s.u - 1;
            const waistTwistBoost = 3.4 * Math.exp(-12 * d * d);
            s.theta += (s.baseSpin + waistTwistBoost) * dt;

            const target = getHourglassTarget(s.u, s.theta, s.radialFactor, s.swirlPhase);
            s.depth = clamp(0.55 + (target.z3d / Math.max(260, target.lobeRadius)) * 0.45, 0.25, 1.0);
            s.alpha = clamp(0.42 + s.depth * 0.52, 0.38, 0.96);

            if (gravityActive) {
              // Left-click gravitational pull overrides sand-clock stream temporarily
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
            } else {
              // Smoothly guide star-orb back onto the twisting upward sand-clock stream
              const pullK = 5.5;
              s.vx = lerp(s.vx, (target.targetX - s.x) * pullK, 1 - Math.exp(-7 * dt));
              s.vy = lerp(s.vy, (target.targetY - s.y) * pullK - s.upSpeed * height * 0.35, 1 - Math.exp(-7 * dt));
            }

            if (gyroActive) {
              s.vx += smoothGyroX * 360 * s.depth * dt;
              s.vy += smoothGyroY * 360 * s.depth * dt;
            }
            if (scrollImpulse !== 0) {
              s.y -= scrollImpulse * 0.22 * s.depth;
            }

            const speedSq = s.vx * s.vx + s.vy * s.vy;
            const maxSpeed = gravityActive ? 1900 : 720;
            if (speedSq > maxSpeed * maxSpeed) {
              const sc = maxSpeed / Math.sqrt(speedSq);
              s.vx *= sc;
              s.vy *= sc;
            }

            s.x += s.vx * dt;
            s.y += s.vy * dt;
          } else {
            // Background deep-space stars
            const relax = 1 - Math.pow(0.18, dt);
            s.vx = lerp(s.vx, s.baseVx, relax);
            s.vy = lerp(s.vy, s.baseVy, relax);

            if (gyroActive) {
              s.vx += smoothGyroX * 260 * s.depth * dt;
              s.vy += smoothGyroY * 260 * s.depth * dt;
            }
            if (scrollImpulse !== 0) {
              s.y -= scrollImpulse * 0.18 * s.depth;
            }

            if (gravityActive) {
              const dx = mouseX - s.x;
              const dy = mouseY - s.y;
              const dist = Math.hypot(dx, dy) || 1;
              const invDist = 1 / dist;

              const force = gravityIntensity * (1900 + 220000 / (dist + 55));
              const dirX = dx * invDist;
              const dirY = dy * invDist;
              const tangX = -dirY;
              const tangY = dirX;

              s.vx += (dirX * force + tangX * force * 0.34) * dt * (0.7 + s.depth * 0.5);
              s.vy += (dirY * force + tangY * force * 0.34) * dt * (0.7 + s.depth * 0.5);

              if (dist < 48) {
                s.vx *= 0.91;
                s.vy *= 0.91;
              }
            }

            s.x += s.vx * dt;
            s.y += s.vy * dt;

            if (s.x < -wrapMargin) s.x = width + wrapMargin;
            else if (s.x > width + wrapMargin) s.x = -wrapMargin;
            if (s.y < -wrapMargin) s.y = height + wrapMargin;
            else if (s.y > height + wrapMargin) s.y = -wrapMargin;
          }
        }

        // Draw steady non-blinking light multi-colored orb
        const r = s.isStream ? s.orbRadius * (0.78 + s.depth * 0.42) : s.orbRadius;
        const drawSize = r * 2;
        ctx.globalAlpha = s.alpha;
        ctx.drawImage(s.sprite, s.x - r, s.y - r, drawSize, drawSize);
      }

      ctx.globalAlpha = 1;

      // Subtle gravitational singularity ring at cursor when pulling stars
      if (gravityActive) {
        const grad = ctx.createRadialGradient(mouseX, mouseY, 2, mouseX, mouseY, 130);
        grad.addColorStop(0, `rgba(225, 220, 255, ${(0.28 * gravityIntensity).toFixed(3)})`);
        grad.addColorStop(0.45, `rgba(255, 195, 225, ${(0.12 * gravityIntensity).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(200, 180, 255, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(mouseX, mouseY, 130, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(240, 238, 255, ${(0.48 * gravityIntensity * (1 - gravityRippleRadius / 92)).toFixed(3)})`;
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
