/**
 * XR Research Lab — Noomo XR Theme & Motion Runtime
 * Film grain overlay, preloader counter, custom pixel cursor, 14-square scroll meter,
 * ambient glow parallax, and scroll-triggered reveal choreography.
 */
(function () {
  'use strict';

  const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // =========================================================================
  // 1. CONTINUOUS ANIMATED FILM GRAIN (#grain)
  // =========================================================================
  function initFilmGrain() {
    let canvas = document.getElementById('grain');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.id = 'grain';
      canvas.setAttribute('aria-hidden', 'true');
      document.body.appendChild(canvas);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const patternSize = 256;
    const offscreen = document.createElement('canvas');
    offscreen.width = patternSize;
    offscreen.height = patternSize;
    const octx = offscreen.getContext('2d');

    function resize() {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    }
    resize();
    window.addEventListener('resize', resize, { passive: true });

    let lastTick = 0;
    function renderGrain(now) {
      if (!prefersReducedMotion) {
        requestAnimationFrame(renderGrain);
      }
      if (now - lastTick < 75) return;
      lastTick = now;

      const imgData = octx.createImageData(patternSize, patternSize);
      const buf = imgData.data;
      for (let i = 0; i < buf.length; i += 4) {
        const v = (Math.random() * 255) | 0;
        buf[i] = v;
        buf[i + 1] = v;
        buf[i + 2] = v;
        buf[i + 3] = 210;
      }
      octx.putImageData(imgData, 0, 0);

      const pat = ctx.createPattern(offscreen, 'repeat');
      if (pat) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
    }

    renderGrain(0);
  }

  // =========================================================================
  // 2. PRELOADER COUNTER (0% -> 100%)
  // =========================================================================
  function initPreloader() {
    const preloader = document.getElementById('preloader');
    const numEl = document.getElementById('preloader-num');
    if (!preloader) return;

    // Skip preloader wait if reduced motion or arriving at a specific section hash
    const hasHash = window.location.hash && window.location.hash.length > 1;
    if (prefersReducedMotion || hasHash) {
      document.body.classList.remove('no-scroll');
      preloader.classList.add('is-done');
      return;
    }

    document.body.classList.add('no-scroll');
    const duration = 950;
    const start = performance.now();

    function step(now) {
      const progress = Math.min(1, (now - start) / duration);
      // Ease out cubic
      const eased = 1 - Math.pow(1 - progress, 3);
      const val = Math.round(eased * 100);
      if (numEl) numEl.textContent = String(val);

      if (progress < 1) {
        requestAnimationFrame(step);
      } else {
        setTimeout(() => {
          document.body.classList.remove('no-scroll');
          preloader.classList.add('is-done');
        }, 160);
      }
    }

    requestAnimationFrame(step);
  }

  // =========================================================================
  // 3. CUSTOM PIXEL CURSOR (Desktop Pointer-Fine Only)
  // =========================================================================
  function initPixelCursor() {
    const isFine = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (!isFine || prefersReducedMotion) return;

    let cursor = document.getElementById('noomo-cursor');
    if (!cursor) {
      cursor = document.createElement('div');
      cursor.id = 'noomo-cursor';
      cursor.className = 'noomo-cursor';
      cursor.setAttribute('aria-hidden', 'true');
      cursor.innerHTML = `
        <svg class="cursor-default" width="24" height="24" viewBox="0 0 24 24" fill="none">
          <path d="M3 2L3 19L8 14L11.5 21L14.5 19.5L11 12.5L18 12.5L3 2Z" fill="#000000" stroke="#fff5f6" stroke-width="1.5" shape-rendering="crispEdges"/>
        </svg>
        <svg class="cursor-hover" width="24" height="24" viewBox="0 0 24 24" fill="none">
          <path d="M3 2L3 19L8 14L11.5 21L14.5 19.5L11 12.5L18 12.5L3 2Z" fill="#d00018" stroke="#ffffff" stroke-width="1.4" shape-rendering="crispEdges"/>
        </svg>
      `;
      document.body.appendChild(cursor);
    }

    document.body.classList.add('noomo-custom-cursor');

    const interactiveSelector = 'a, button, input, select, textarea, [role="button"], .reality-glass-card, .subpage-card, .ps-card, .op-card, .event-card, .epic-card, .member-card';

    window.addEventListener('mousemove', (e) => {
      cursor.classList.add('visible');
      cursor.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;

      const target = e.target && e.target.closest ? e.target.closest(interactiveSelector) : null;
      cursor.classList.toggle('is-hover', Boolean(target));
    }, { passive: true });

    document.addEventListener('mouseleave', () => {
      cursor.classList.remove('visible');
    });
  }

  // =========================================================================
  // 4. BOTTOM-RIGHT 14-SQUARE SCROLL PROGRESS METER + UP CONTROL
  // =========================================================================
  function initScrollHud() {
    let hud = document.getElementById('noomo-scroll-hud');
    if (!hud) {
      hud = document.createElement('div');
      hud.id = 'noomo-scroll-hud';
      hud.className = 'noomo-scroll-hud';
      const squaresHtml = Array.from({ length: 14 }, (_, i) => `<span class="scroll-sq" data-sq="${i}"></span>`).join('');
      hud.innerHTML = `
        <button type="button" class="noomo-up-btn" id="noomo-up-btn" aria-label="Scroll back to top">UP ↑</button>
        <div class="scroll-progress-box" aria-hidden="true">
          <span class="scroll-progress-label">Scroll progress</span>
          <div class="scroll-progress-squares">${squaresHtml}</div>
        </div>
      `;
      document.body.appendChild(hud);
    }

    const squares = hud.querySelectorAll('.scroll-sq');
    const upBtn = document.getElementById('noomo-up-btn');

    if (upBtn) {
      upBtn.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }

    let ticking = false;
    function updateHud() {
      const docHeight = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const ratio = Math.min(1, Math.max(0, window.scrollY / docHeight));
      const filledCount = Math.round(ratio * squares.length);

      squares.forEach((sq, idx) => {
        sq.classList.toggle('filled', idx < filledCount || (window.scrollY > 10 && idx === 0));
      });

      if (upBtn) {
        upBtn.classList.toggle('visible', window.scrollY > 320);
      }

      ticking = false;
    }

    updateHud();
    window.addEventListener('scroll', () => {
      if (!ticking) {
        window.requestAnimationFrame(updateHud);
        ticking = true;
      }
    }, { passive: true });
    window.addEventListener('resize', updateHud, { passive: true });
  }

  // =========================================================================
  // 5. AMBIENT ORB PARALLAX & FLOOR GRID DEPTH
  // =========================================================================
  function initAmbientParallax() {
    if (prefersReducedMotion) return;

    const tealOrb = document.querySelector('.noomo-glow-orb.teal');
    const pinkOrb = document.querySelector('.noomo-glow-orb.pink');
    const butterOrb = document.querySelector('.noomo-glow-orb.butter');
    if (!tealOrb && !pinkOrb) return;

    let mouseX = 0;
    let mouseY = 0;

    window.addEventListener('mousemove', (e) => {
      mouseX = (e.clientX / window.innerWidth - 0.5) * 28;
      mouseY = (e.clientY / window.innerHeight - 0.5) * 24;
      updateTransforms();
    }, { passive: true });

    window.addEventListener('scroll', updateTransforms, { passive: true });

    function updateTransforms() {
      const scrollShift = Math.min(80, window.scrollY * 0.025);
      if (tealOrb) tealOrb.style.transform = `translate3d(${mouseX * 0.8}px, ${mouseY * 0.8 + scrollShift}px, 0)`;
      if (pinkOrb) pinkOrb.style.transform = `translate3d(${-mouseX * 0.9}px, ${-mouseY * 0.7 - scrollShift * 0.6}px, 0)`;
      if (butterOrb) butterOrb.style.transform = `translate3d(${mouseX * 0.5}px, ${-mouseY * 0.5}px, 0)`;
    }
  }

  // =========================================================================
  // 6. SCROLL-TRIGGERED REVEALS
  // =========================================================================
  function initScrollReveals() {
    const els = document.querySelectorAll('.noomo-reveal');
    if (!els.length) return;

    if (!('IntersectionObserver' in window) || prefersReducedMotion) {
      els.forEach(el => el.classList.add('in'));
      return;
    }

    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('in');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -40px 0px' });

    els.forEach(el => observer.observe(el));
  }

  function init() {
    initFilmGrain();
    initPreloader();
    initPixelCursor();
    initScrollHud();
    initAmbientParallax();
    initScrollReveals();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
