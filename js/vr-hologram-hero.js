/**
 * XR Research Lab — White Air-Particle Physics, Glyph-Edge Text Walls,
 * Left-Click Gravitational Pull, Mobile Gyroscope Orientation & 3D Geodesic Scroll Horizon.
 */
(function () {
  'use strict';

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function initHoloParticlesAndGeodesic() {
    const canvas = document.getElementById('holo-particles-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isDesktop = () => window.innerWidth >= 768;

    // 3D Geodesic Horizon & Hero 3D Scroll Refs
    const heroIntroContainer = document.getElementById('hero-intro-container');
    const heroSection = document.getElementById('home');
    const geoStage = document.getElementById('geodesic-3d-stage');
    const geoTextPath = document.getElementById('geodesic-textpath');
    const geoPulseHalo = document.getElementById('geodesic-pulse-halo');
    const geoPulseCore = document.getElementById('geodesic-pulse-core');

    // -----------------------------------------------------------------------
    // A. VIEWPORT & GLYPH MASK SETUP
    // -----------------------------------------------------------------------
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const GLYPH_RES = 2; // 2px resolution grid for exact letter-edge collisions
    const glyphCanvas = document.createElement('canvas');
    const glyphCtx = glyphCanvas.getContext('2d', { willReadFrequently: true });
    let gw = 1;
    let gh = 1;
    let glyphMask = new Uint8Array(1);

    function resizeCanvas() {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';

      gw = Math.max(1, Math.ceil(width / GLYPH_RES));
      gh = Math.max(1, Math.ceil(height / GLYPH_RES));
      glyphCanvas.width = gw;
      glyphCanvas.height = gh;
      glyphMask = new Uint8Array(gw * gh);
    }
    resizeCanvas();

    // -----------------------------------------------------------------------
    // B. MOUSE TRACKING & HIGH-POWER LEFT-CLICK GRAVITATIONAL PULL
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
    // C. MOBILE GYROSCOPE ORIENTATION (PROPORTIONAL TO PARTICLE MOTION)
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
    // D. PRECISE TEXT-GLYPH & SOLID BOX WALL COLLIDERS
    // -----------------------------------------------------------------------
    // Notice .xr-sel-box is intentionally NOT in BOX_WALL_SELECTOR so only the
    // rendered letters themselves act as walls, not the box around the text.
    const BOX_WALL_SELECTOR = [
      '.cin-brand',
      '.cin-nav-links',
      '.cin-hamburger',
      '#noomo-scroll-hud',
      '.intro-actions a',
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
      '.subpage-lead'
    ].join(',');

    let cachedBoxEls = [];
    let cachedTextEls = [];
    let activeBoxWalls = [];
    let lastDomScanTime = -1000;
    let lastWallUpdateTime = -1000;
    let wallsDirty = true;

    function refreshWallElements() {
      cachedBoxEls = Array.from(document.querySelectorAll(BOX_WALL_SELECTOR));
      cachedTextEls = Array.from(document.querySelectorAll(TEXT_WALL_SELECTOR));
    }
    refreshWallElements();

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        wallsDirty = true;
      });
    }
    setTimeout(() => { wallsDirty = true; }, 1150);
    window.addEventListener('transitionend', () => {
      wallsDirty = true;
    }, { passive: true });

    if ('MutationObserver' in window) {
      const mo = new MutationObserver(() => {
        lastDomScanTime = -1000;
        wallsDirty = true;
      });
      mo.observe(document.body, { childList: true, subtree: true });
    }

    function applyTextTransform(str, mode) {
      if (mode === 'uppercase') return str.toUpperCase();
      if (mode === 'lowercase') return str.toLowerCase();
      return str;
    }

    function rasterizeTextGlyphWalls(range) {
      if (!glyphCtx) return;
      glyphCtx.clearRect(0, 0, gw, gh);
      glyphCtx.fillStyle = '#ffffff';
      glyphCtx.strokeStyle = '#ffffff';
      glyphCtx.textBaseline = 'top';
      glyphCtx.textAlign = 'left';

      for (let i = 0; i < cachedTextEls.length; i++) {
        const el = cachedTextEls[i];
        if (!el || !el.isConnected || el.offsetParent === null) continue;

        const outer = el.getBoundingClientRect();
        if (outer.width < 4 || outer.height < 4) continue;
        if (outer.bottom < -30 || outer.top > height + 30 || outer.right < -30 || outer.left > width + 30) continue;

        const elStyle = getComputedStyle(el);
        if (elStyle.visibility === 'hidden' || parseFloat(elStyle.opacity) < 0.08) continue;

        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
        let node;
        while ((node = walker.nextNode())) {
          const rawText = node.nodeValue;
          if (!rawText || !rawText.trim()) continue;

          const parentEl = node.parentElement || el;
          const st = parentEl === el ? elStyle : getComputedStyle(parentEl);
          const fontPx = parseFloat(st.fontSize) || 16;
          const scaledFontPx = Math.max(4, fontPx / GLYPH_RES);
          const transformMode = st.textTransform || 'none';

          glyphCtx.font = `${st.fontStyle} ${st.fontWeight} ${scaledFontPx}px ${st.fontFamily}`;
          glyphCtx.lineWidth = fontPx >= 24 ? 1.5 : 1.0;

          // Per-character glyph rasterization for display text, per-word for small body text
          const pattern = fontPx >= 20 ? /\S/g : /\S+/g;
          let match;
          while ((match = pattern.exec(rawText)) !== null) {
            const token = applyTextTransform(match[0], transformMode);
            try {
              range.setStart(node, match.index);
              range.setEnd(node, match.index + match[0].length);
              const cr = range.getBoundingClientRect();
              if (cr.width < 1 || cr.height < 1) continue;
              if (cr.bottom < -10 || cr.top > height + 10 || cr.right < -10 || cr.left > width + 10) continue;

              const gx = cr.left / GLYPH_RES;
              const gy = cr.top / GLYPH_RES;
              glyphCtx.fillText(token, gx, gy);
              glyphCtx.strokeText(token, gx, gy);
            } catch (_) {}
          }
        }
      }

      const img = glyphCtx.getImageData(0, 0, gw, gh).data;
      const len = gw * gh;
      for (let idx = 0; idx < len; idx++) {
        glyphMask[idx] = img[idx * 4 + 3];
      }
    }

    function updateWalls(now) {
      if (now - lastDomScanTime > 900) {
        refreshWallElements();

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        wallsDirty = true;
      });
    }
    setTimeout(() => { wallsDirty = true; }, 1150);
    window.addEventListener('transitionend', () => {
      wallsDirty = true;
    }, { passive: true });
        lastDomScanTime = now;
      }

      if (!wallsDirty && now - lastWallUpdateTime < 75) {
        return;
      }
      wallsDirty = false;
      lastWallUpdateTime = now;

      const nextBoxes = [];
      for (let i = 0; i < cachedBoxEls.length; i++) {
        const el = cachedBoxEls[i];
        if (!el || !el.isConnected) continue;
        if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') continue;
        const r = el.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) continue;
        if (r.bottom < -30 || r.top > height + 30 || r.right < -30 || r.left > width + 30) continue;
        const st = getComputedStyle(el);
        if (st.visibility === 'hidden' || parseFloat(st.opacity) < 0.08) continue;

        nextBoxes.push({
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom
        });
      }
      activeBoxWalls = nextBoxes;

      if (document.createRange) {
        rasterizeTextGlyphWalls(document.createRange());
      }
    }

    function isInsideGlyph(px, py) {
      const gx = (px / GLYPH_RES) | 0;
      const gy = (py / GLYPH_RES) | 0;
      if (gx < 0 || gx >= gw || gy < 0 || gy >= gh) return false;
      return glyphMask[gy * gw + gx] > 48;
    }

    function sampleMask(gx, gy) {
      if (gx < 0 || gx >= gw || gy < 0 || gy >= gh) return 0;
      return glyphMask[gy * gw + gx];
    }

    // -----------------------------------------------------------------------
    // E. 3D GEODESIC EARTH-CURVATURE HORIZON SCROLL ANIMATION
    // -----------------------------------------------------------------------
    let lastScrollY = window.scrollY || 0;
    let pendingScrollDelta = 0;

    function updateGeodesicScroll(sy) {
      const heroH = heroSection ? Math.max(480, heroSection.offsetHeight) : height;
      const p = clamp(sy / (heroH * 0.95), 0, 1);

      // 3D recede on hero text as user scrolls down toward the geodesic horizon
      if (heroIntroContainer && !prefersReducedMotion) {
        const tiltX = p * 14;
        const shiftZ = -p * 110;
        const shiftY = p * 36;
        const fade = clamp(1 - p * 0.95, 0.15, 1);
        heroIntroContainer.style.transform = `translate3d(0, ${shiftY.toFixed(1)}px, ${shiftZ.toFixed(1)}px) rotateX(${tiltX.toFixed(2)}deg)`;
        heroIntroContainer.style.opacity = fade.toFixed(3);
      }

      // 3D tilt on geodesic Earth-curvature horizon bridge
      if (geoStage && !prefersReducedMotion) {
        const geoTilt = (0.5 - p) * 18;
        const geoScale = 1 + Math.sin(p * Math.PI) * 0.05;
        geoStage.style.transform = `rotateX(${geoTilt.toFixed(2)}deg) scale(${geoScale.toFixed(4)})`;
      }

      // Sweep glowing tracer along quadratic Bezier Earth-curvature arc (left end -> right end)
      // Curve: M -20,210 Q 720,16 1460,210
      const t = clamp(p, 0, 1);
      const mt = 1 - t;
      const bx = mt * mt * -20 + 2 * mt * t * 720 + t * t * 1460;
      const by = mt * mt * 210 + 2 * mt * t * 16 + t * t * 210;

      if (geoPulseHalo) {
        geoPulseHalo.setAttribute('cx', bx.toFixed(1));
        geoPulseHalo.setAttribute('cy', by.toFixed(1));
      }
      if (geoPulseCore) {
        geoPulseCore.setAttribute('cx', bx.toFixed(1));
        geoPulseCore.setAttribute('cy', by.toFixed(1));
      }
      if (geoTextPath) {
        const offsetPct = 6 + t * 34;
        geoTextPath.setAttribute('startOffset', `${offsetPct.toFixed(2)}%`);
      }
    }

    function handleScroll() {
      const sy = window.scrollY || 0;
      const delta = sy - lastScrollY;
      lastScrollY = sy;
      pendingScrollDelta += delta;
      wallsDirty = true;
      updateGeodesicScroll(sy);
    }

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', () => {
      resizeCanvas();
      wallsDirty = true;
      updateGeodesicScroll(window.scrollY || 0);
    }, { passive: true });

    updateGeodesicScroll(lastScrollY);

    // -----------------------------------------------------------------------
    // F. WHITE AIR-PARTICLE SIMULATION
    // -----------------------------------------------------------------------
    updateWalls(performance.now());

    const PARTICLE_COUNT = isDesktop() ? 1350 : 820;
    const particles = Array.from({ length: PARTICLE_COUNT }, () => {
      let x = Math.random() * width;
      let y = Math.random() * height;
      // Spawn outside glyph strokes so particles start cleanly in open space
      for (let tries = 0; tries < 6; tries++) {
        if (!isInsideGlyph(x, y)) break;
        x = Math.random() * width;
        y = Math.random() * height;
      }

      return {
        x,
        y,
        vx: (Math.random() - 0.5) * 180,
        vy: (Math.random() - 0.5) * 180,
        size: 1.05 + Math.random() * 1.75,
        phase: Math.random() * Math.PI * 2,
        twinkleSpeed: 2.6 + Math.random() * 4.4,
        depth: 0.55 + Math.random() * 0.9,
        airSeedX: Math.random() * 100,
        airSeedY: Math.random() * 100,
        driftSpeed: 72 + Math.random() * 95
      };
    });

    let prevTime = performance.now();

    function tick(now) {
      requestAnimationFrame(tick);

      const dt = Math.min(0.033, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;
      const elapsed = now * 0.001;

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

      updateWalls(now);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const scrollImpulse = clamp(pendingScrollDelta, -100, 100);
      pendingScrollDelta = 0;

      const margin = 5;
      const drag = Math.pow(0.992, dt * 60);

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];

        // 1. High-energy air-current turbulence + micro kinetic jitter
        const flowAngle =
          Math.sin(p.x * 0.0038 + elapsed * 0.9 + p.airSeedX) * Math.PI +
          Math.cos(p.y * 0.0038 - elapsed * 0.78 + p.airSeedY) * Math.PI * 0.75;
        p.vx += (Math.cos(flowAngle) * p.driftSpeed + (Math.random() - 0.5) * 230) * dt;
        p.vy += (Math.sin(flowAngle) * p.driftSpeed + (Math.random() - 0.5) * 230) * dt;

        // 2. Mobile gyroscope proportional orientation force
        if (gyroActive) {
          p.vx += smoothGyroX * 980 * p.depth * dt;
          p.vy += smoothGyroY * 980 * p.depth * dt;
        }

        // 3. Scroll breeze
        if (scrollImpulse !== 0) {
          p.vy -= scrollImpulse * 0.36 * p.depth;
        }

        // 4. High-power left-click gravitational pull toward mouse cursor
        if (gravityActive) {
          const dx = mouseX - p.x;
          const dy = mouseY - p.y;
          const dist = Math.hypot(dx, dy) || 1;
          const invDist = 1 / dist;

          const force = gravityIntensity * (2200 + 260000 / (dist + 55));
          const dirX = dx * invDist;
          const dirY = dy * invDist;
          const tangX = -dirY;
          const tangY = dirX;

          p.vx += (dirX * force + tangX * force * 0.36) * dt * (0.8 + p.depth * 0.45);
          p.vy += (dirY * force + tangY * force * 0.36) * dt * (0.8 + p.depth * 0.45);

          if (dist < 48) {
            p.vx *= 0.91;
            p.vy *= 0.91;
          }
        }

        // 5. Air drag & speed clamp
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

        // 6. Collide tightly with solid cards, boxes, buttons & images
        const boxPad = p.size + 1;
        for (let wIdx = 0; wIdx < activeBoxWalls.length; wIdx++) {
          const w = activeBoxWalls[wIdx];
          const wl = w.left - boxPad;
          const wr = w.right + boxPad;
          const wt = w.top - boxPad;
          const wb = w.bottom + boxPad;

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

        // 7. Collide against actual rendered text glyph edges (letter-by-letter contours)
        const gx = (p.x / GLYPH_RES) | 0;
        const gy = (p.y / GLYPH_RES) | 0;
        if (sampleMask(gx, gy) > 48) {
          // Local alpha gradient points outward from glyph stroke toward open space
          let nx = sampleMask(gx - 1, gy) - sampleMask(gx + 1, gy) +
                   sampleMask(gx - 2, gy) - sampleMask(gx + 2, gy);
          let ny = sampleMask(gx, gy - 1) - sampleMask(gx, gy + 1) +
                   sampleMask(gx, gy - 2) - sampleMask(gx, gy + 2);

          let nLen = Math.hypot(nx, ny);
          if (nLen < 0.01) {
            // Inside thick stroke: push opposite to velocity or upward
            const vLen = Math.hypot(p.vx, p.vy);
            if (vLen > 1) {
              nx = -p.vx / vLen;
              ny = -p.vy / vLen;
            } else {
              nx = 0;
              ny = -1;
            }
          } else {
            nx /= nLen;
            ny /= nLen;
          }

          // Push particle cleanly to the outer edge of the letter
          for (let step = 0; step < 5; step++) {
            p.x += nx * GLYPH_RES;
            p.y += ny * GLYPH_RES;
            if (!isInsideGlyph(p.x, p.y)) break;
          }

          // Reflect velocity across glyph surface normal
          const vDotN = p.vx * nx + p.vy * ny;
          if (vDotN < 0) {
            p.vx = (p.vx - 2 * vDotN * nx) * 0.85 + nx * 18;
            p.vy = (p.vy - 2 * vDotN * ny) * 0.85 + ny * 18;
          } else {
            p.vx += nx * 18;
            p.vy += ny * 18;
          }
        }

        // 8. Screen container boundary bounce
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

        // Skip drawing if occluded inside any box or glyph stroke
        if (isInsideGlyph(p.x, p.y)) continue;
        let occluded = false;
        for (let wIdx = 0; wIdx < activeBoxWalls.length; wIdx++) {
          const w = activeBoxWalls[wIdx];
          if (p.x > w.left && p.x < w.right && p.y > w.top && p.y < w.bottom) {
            occluded = true;
            break;
          }
        }
        if (occluded) continue;

        // 9. Draw crisp luminous white/rose-glint particle
        const twinkle = 0.55 + 0.45 * Math.sin(elapsed * p.twinkleSpeed + p.phase);
        const alpha = 0.38 + twinkle * 0.56;
        ctx.fillStyle = `rgba(255, 245, 246, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();

        if (twinkle > 0.86 || (gravityActive && Math.hypot(mouseX - p.x, mouseY - p.y) < 180)) {
          ctx.fillStyle = `rgba(208, 0, 24, ${(alpha * 0.34).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 2.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Draw crisp crimson-white gravitational field indicator at cursor on left-click
      if (gravityActive) {
        const grad = ctx.createRadialGradient(mouseX, mouseY, 2, mouseX, mouseY, 130);
        grad.addColorStop(0, `rgba(255, 245, 246, ${(0.38 * gravityIntensity).toFixed(3)})`);
        grad.addColorStop(0.45, `rgba(208, 0, 24, ${(0.22 * gravityIntensity).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(208, 0, 24, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(mouseX, mouseY, 130, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(255, 245, 246, ${(0.6 * gravityIntensity * (1 - gravityRippleRadius / 92)).toFixed(3)})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(mouseX, mouseY, 18 + gravityRippleRadius, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    requestAnimationFrame(tick);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHoloParticlesAndGeodesic);
  } else {
    initHoloParticlesAndGeodesic();
  }
})();
