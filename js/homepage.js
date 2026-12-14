/**
 * XR Research Lab — Navigation, Smooth Scroll & Active Section Engine
 * Shared across the single-page site (index.html) and standalone pages (learn.html, detail pages).
 */

(function () {
  'use strict';

  function init() {
    initNavigation();
    initHeaderScroll();
    initSmoothScroll();
    initSectionScrollSpy();
  }

  // =========================================================================
  // 1. SMOOTH ANCHOR SCROLLING
  // =========================================================================
  function initSmoothScroll() {
    document.querySelectorAll('a[href^="#"]').forEach(anchor => {
      anchor.addEventListener('click', function (e) {
        const href = this.getAttribute('href');
        if (!href || href === '#') return;
        const target = document.querySelector(href);
        if (target) {
          e.preventDefault();
          // Ensure vertical project space view is visible if navigating to a sub-section inside it
          if (href === '#project-space' || href.startsWith('#sec-')) {
            const verticalView = document.getElementById('ps-vertical-view');
            const divisionView = document.getElementById('ps-division-view');
            if (verticalView && divisionView && divisionView.style.display !== 'none') {
              divisionView.style.display = 'none';
              verticalView.style.display = 'block';
            }
          }
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          if (window.history && window.history.replaceState) {
            window.history.replaceState(null, '', href);
          }
        }
      });
    });
  }

  // =========================================================================
  // 2. NAVIGATION — Desktop dropdowns + Mobile menu
  // =========================================================================
  function closeAllDesktopDropdowns(dropdownWraps) {
    dropdownWraps.forEach(wrap => {
      wrap.classList.remove('open');
      const trigger = wrap.querySelector('.cin-dropdown-trigger');
      if (trigger) trigger.setAttribute('aria-expanded', 'false');
    });
  }

  function initNavigation() {
    const dropdownWraps = document.querySelectorAll('.cin-nav-dropdown');

    dropdownWraps.forEach(wrap => {
      const trigger = wrap.querySelector('.cin-dropdown-trigger');
      const dropdown = wrap.querySelector('.cin-dropdown');

      if (trigger && dropdown) {
        trigger.addEventListener('click', (e) => {
          e.stopPropagation();
          const wasOpen = wrap.classList.contains('open');

          dropdownWraps.forEach(w => {
            if (w !== wrap) {
              w.classList.remove('open');
              const t = w.querySelector('.cin-dropdown-trigger');
              if (t) t.setAttribute('aria-expanded', 'false');
            }
          });

          wrap.classList.toggle('open', !wasOpen);
          trigger.setAttribute('aria-expanded', String(!wasOpen));
        });

        // Close dropdown when an in-page link inside it is clicked
        dropdown.querySelectorAll('.cin-dropdown-item').forEach(item => {
          item.addEventListener('click', () => {
            closeAllDesktopDropdowns(dropdownWraps);
          });
        });

        wrap.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') {
            wrap.classList.remove('open');
            trigger.setAttribute('aria-expanded', 'false');
            trigger.focus();
          }
        });
      }
    });

    document.addEventListener('click', (e) => {
      dropdownWraps.forEach(wrap => {
        if (!wrap.contains(e.target)) {
          wrap.classList.remove('open');
          const trigger = wrap.querySelector('.cin-dropdown-trigger');
          if (trigger) trigger.setAttribute('aria-expanded', 'false');
        }
      });
    });

    // Mobile hamburger
    const hamburger = document.getElementById('cin-hamburger');
    const mobileOverlay = document.getElementById('cin-mobile-overlay');

    function closeMobileMenu() {
      if (!hamburger || !mobileOverlay) return;
      hamburger.classList.remove('open');
      mobileOverlay.classList.remove('open');
      hamburger.setAttribute('aria-expanded', 'false');
      mobileOverlay.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = '';
    }

    if (hamburger && mobileOverlay) {
      hamburger.addEventListener('click', () => {
        const isOpen = hamburger.classList.toggle('open');
        mobileOverlay.classList.toggle('open', isOpen);
        hamburger.setAttribute('aria-expanded', String(isOpen));
        mobileOverlay.setAttribute('aria-hidden', String(!isOpen));
        document.body.style.overflow = isOpen ? 'hidden' : '';
      });

      mobileOverlay.addEventListener('click', (e) => {
        if (e.target === mobileOverlay) {
          closeMobileMenu();
        }
      });

      mobileOverlay.querySelectorAll('.cin-mobile-link:not(.cin-mobile-accordion-trigger), .cin-mobile-sub').forEach(link => {
        link.addEventListener('click', closeMobileMenu);
      });
    }

    // Mobile accordions (Explore & Connect)
    const mobileAccordions = document.querySelectorAll('.cin-mobile-accordion');
    mobileAccordions.forEach(acc => {
      const trigger = acc.querySelector('.cin-mobile-accordion-trigger');
      const dropdown = acc.querySelector('.cin-mobile-dropdown');

      if (trigger && dropdown) {
        trigger.addEventListener('click', () => {
          const isOpen = dropdown.classList.toggle('open');
          trigger.setAttribute('aria-expanded', String(isOpen));
          const chevron = trigger.querySelector('.mobile-chevron');
          if (chevron) chevron.style.transform = isOpen ? 'rotate(180deg)' : '';
        });
      }
    });
  }

  // =========================================================================
  // 3. HEADER SCROLL BEHAVIOR
  // =========================================================================
  function initHeaderScroll() {
    const header = document.getElementById('cin-header');
    if (!header) return;

    let ticking = false;

    function updateHeader() {
      if (window.scrollY > 40) {
        header.classList.add('scrolled');
      } else {
        header.classList.remove('scrolled');
      }
      ticking = false;
    }

    updateHeader();
    window.addEventListener('scroll', () => {
      if (!ticking) {
        window.requestAnimationFrame(updateHeader);
        ticking = true;
      }
    }, { passive: true });
  }

  // =========================================================================
  // 4. SINGLE-PAGE SCROLLSPY (Active nav link tracking on index.html)
  // =========================================================================
  function initSectionScrollSpy() {
    const sectionIds = [
      'home',
      'about',
      'team',
      'project-space',
      'ongoing-projects',
      'milestones',
      'events',
      'research'
    ];

    const sections = sectionIds
      .map(id => document.getElementById(id))
      .filter(Boolean);

    // Only activate on the merged single-page index
    if (sections.length < 3) return;

    const exploreIds = new Set(['milestones', 'team']);
    const connectIds = new Set(['ongoing-projects', 'events', 'research']);

    function setActiveNav(activeId) {
      const desktopLinks = document.querySelectorAll('#cin-nav-links a.cin-nav-link, #cin-nav-links .cin-dropdown-item');
      const mobileLinks = document.querySelectorAll('#cin-mobile-overlay a.cin-mobile-link, #cin-mobile-overlay a.cin-mobile-sub');
      const exploreTrigger = document.getElementById('explore-trigger');
      const connectTrigger = document.getElementById('connect-trigger');

      desktopLinks.forEach(el => {
        const href = el.getAttribute('href') || '';
        const isMatch = href === `#${activeId}`;
        el.classList.toggle('active', isMatch);
        if (el.classList.contains('cin-nav-link')) {
          if (isMatch) el.setAttribute('aria-current', 'page');
          else el.removeAttribute('aria-current');
        }
      });

      mobileLinks.forEach(el => {
        const href = el.getAttribute('href') || '';
        el.classList.toggle('active', href === `#${activeId}`);
      });

      if (exploreTrigger) {
        exploreTrigger.classList.toggle('active', exploreIds.has(activeId));
      }
      if (connectTrigger) {
        connectTrigger.classList.toggle('active', connectIds.has(activeId));
      }
    }

    const visibleSections = new Map();
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          visibleSections.set(entry.target.id, entry.intersectionRatio);
        } else {
          visibleSections.delete(entry.target.id);
        }
      });

      if (visibleSections.size > 0) {
        // Prefer deeper/more specific sections (like #team inside #about) or highest intersection
        let bestId = null;
        let bestScore = -1;
        visibleSections.forEach((ratio, id) => {
          const specificityBonus = id === 'team' ? 0.25 : 0;
          const score = ratio + specificityBonus;
          if (score > bestScore) {
            bestScore = score;
            bestId = id;
          }
        });
        if (bestId) setActiveNav(bestId);
      }
    }, {
      rootMargin: '-20% 0px -45% 0px',
      threshold: [0.05, 0.2, 0.5]
    });

    sections.forEach(sec => observer.observe(sec));

    // Sync initial hash if present
    const initialHash = window.location.hash.replace('#', '');
    if (initialHash && sectionIds.includes(initialHash)) {
      setActiveNav(initialHash);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
