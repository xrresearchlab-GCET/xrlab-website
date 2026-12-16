/**
 * XR Research Lab — Merged Single-Page Section Controllers
 * Powers Project Space (Simulation Hero + Categorized Grids + Division View),
 * Ongoing Projects, Lab Milestones, Upcoming Events, and Lab Research on index.html.
 */

(function () {
  'use strict';

  function escapeHtml(s) {
    if (!s) return '';
    const d = document.createElement('div');
    d.textContent = s;
    return d.innerHTML;
  }

  async function fetchApiJson(path) {
    let res = await fetch('/api/' + path, { cache: 'no-store' });
    if (!res.ok) {
      res = await fetch('/.netlify/functions/' + path, { cache: 'no-store' });
    }
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }

  // =========================================================================
  // 1. PROJECT SPACE (Experiential Simulation Showcase + All Project Grids)
  // =========================================================================
  const divisionsData = [
    {
      key: 'engineering',
      title: 'ENGINEERING',
      divisionName: 'Engineering',
      description: 'Mechanical simulations, CAD model visualization, and structural digital twins built for real-time 3D engineering analysis.',
      gradient: 'radial-gradient(circle at 78% 28%, rgba(208, 0, 24, 0.38) 0%, transparent 55%), linear-gradient(135deg, #330006 0%, #190003 48%, #000000 100%)',
    },
    {
      key: 'placements',
      title: 'PLACEMENTS',
      divisionName: 'Placements',
      description: 'Industry-ready training, technical skill showcases, and career placement portfolios in spatial technology.',
      gradient: 'radial-gradient(circle at 72% 32%, rgba(182, 0, 21, 0.36) 0%, transparent 55%), linear-gradient(135deg, #4e0009 0%, #190003 52%, #000000 100%)',
    },
    {
      key: 'healthcare',
      title: 'HEALTHCARE',
      divisionName: 'Healthcare',
      description: 'Surgical VR training, medical anatomy visualization, and AR-assisted clinical simulations for next-generation healthcare.',
      gradient: 'radial-gradient(circle at 80% 24%, rgba(156, 0, 18, 0.42) 0%, transparent 58%), linear-gradient(135deg, #68000c 0%, #330006 42%, #000000 100%)',
    },
    {
      key: 'tourism',
      title: 'TOURISM & CULTURE',
      divisionName: 'Tourism & Culture',
      description: 'Heritage site preservation, virtual museum walkthroughs, and interactive cultural spatial experiences.',
      gradient: 'radial-gradient(circle at 74% 30%, rgba(130, 0, 15, 0.42) 0%, transparent 56%), linear-gradient(135deg, #4e0009 0%, #330006 44%, #190003 75%, #000000 100%)',
    },
    {
      key: 'entertainment',
      title: 'ENTERTAINMENT',
      divisionName: 'Entertainment',
      description: 'Interactive 3D spatial gaming, Holo-Stage performance simulators, and live WebGL audio-visual experiences.',
      gradient: 'radial-gradient(circle at 76% 26%, rgba(208, 0, 24, 0.44) 0%, transparent 56%), linear-gradient(135deg, #82000f 0%, #330006 45%, #000000 100%)',
    },
    {
      key: 'building',
      title: 'BUILDING & INFRASTRUCTURE',
      divisionName: 'Building & Infrastructure',
      description: 'BIM architecture walkthroughs, civil engineering visualization, and smart city digital twins.',
      gradient: 'radial-gradient(circle at 70% 34%, rgba(156, 0, 18, 0.38) 0%, transparent 58%), linear-gradient(135deg, #330006 0%, #190003 55%, #000000 100%)',
    }
  ];

  let activeDivisionIndex = 0;
  let allProjects = [];

  function initSimulationHero() {
    const bgContainer = document.getElementById('cin-hero-bg');
    const track = document.getElementById('cin-division-track');
    if (!bgContainer || !track) return;

    bgContainer.innerHTML = '';
    divisionsData.forEach((div, index) => {
      const el = document.createElement('div');
      el.className = 'bg-placeholder' + (index === 0 ? ' active' : '');
      el.style.background = div.gradient;
      el.dataset.index = index;
      bgContainer.appendChild(el);
    });

    track.innerHTML = '';
    divisionsData.forEach((div, index) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cin-division-item' + (index === 0 ? ' active' : '');
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', index === 0 ? 'true' : 'false');
      btn.dataset.index = index;

      const num = String(index + 1).padStart(2, '0');
      btn.innerHTML = `
        <span class="division-number">${num}</span>
        <span class="division-name">${div.title}</span>
      `;

      btn.addEventListener('click', () => {
        selectDivision(index);
      });

      track.appendChild(btn);
    });

    // Scope left/right arrow navigation strictly when focus is inside the simulation hero
    const simHero = document.getElementById('cin-hero');
    if (simHero) {
      simHero.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          const next = (activeDivisionIndex + 1) % divisionsData.length;
          selectDivision(next);
          const items = track.querySelectorAll('.cin-division-item');
          if (items[next]) items[next].focus();
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          const prev = (activeDivisionIndex - 1 + divisionsData.length) % divisionsData.length;
          selectDivision(prev);
          const items = track.querySelectorAll('.cin-division-item');
          if (items[prev]) items[prev].focus();
        }
      });
    }

    const ctaBtn = document.getElementById('hero-cta');
    if (ctaBtn) {
      ctaBtn.addEventListener('click', (e) => {
        e.preventDefault();
        openCleanDivisionView(divisionsData[activeDivisionIndex]);
      });
    }

    selectDivision(0, false);
  }

  function selectDivision(index, shouldScrollIntoView = true) {
    activeDivisionIndex = index;
    const div = divisionsData[index];

    const titleEl = document.getElementById('hero-title');
    const descEl = document.getElementById('hero-desc');
    if (titleEl) titleEl.textContent = div.title;
    if (descEl) descEl.textContent = div.description;

    document.querySelectorAll('#cin-hero-bg .bg-placeholder').forEach((b, i) => {
      b.classList.toggle('active', i === index);
    });

    document.querySelectorAll('#cin-division-track .cin-division-item').forEach((c, i) => {
      const isActive = i === index;
      c.classList.toggle('active', isActive);
      c.setAttribute('aria-selected', isActive ? 'true' : 'false');
      if (isActive && shouldScrollIntoView) {
        c.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      }
    });
  }

  function renderProjectCard(p) {
    const typeLabels = {
      experiential: 'EXPERIENTIAL',
      individual: 'INDIVIDUAL',
      outsourcing: 'OUTSOURCING',
      group: 'GROUP',
    };
    const typeLabel = typeLabels[p.project_type] || (p.project_type || '').toUpperCase();
    const detailUrl = 'project-detail.html?slug=' + encodeURIComponent(p.slug);

    const imgHtml = (p.concept_image_url && p.concept_image_url.trim())
      ? `<img src="${escapeHtml(p.concept_image_url)}" alt="${escapeHtml(p.title)}" class="ps-card-img" loading="lazy">`
      : `<div class="ps-card-placeholder">
           <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
             <rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>
           </svg>
         </div>`;

    const techs = p.technologies || [];
    const techsHtml = techs.length
      ? `<div class="ps-card-techs">${techs.slice(0, 4).map(t => `<span class="ps-card-tech">${escapeHtml(t)}</span>`).join('')}</div>`
      : '';

    let actionBtnHtml = '';
    if (p.webgl_url && p.webgl_url.trim()) {
      actionBtnHtml = `<a href="${escapeHtml(p.webgl_url)}" target="_blank" rel="noopener noreferrer" class="ps-btn-launch">▶ LAUNCH EXPERIENCE</a>`;
    } else {
      actionBtnHtml = `<a href="${detailUrl}" class="ps-btn-view">VIEW PROJECT →</a>`;
    }

    return `
      <div class="ps-card">
        <div class="ps-card-media">
          ${imgHtml}
        </div>
        <div class="ps-card-body">
          <div class="ps-card-tags-row">
            <span class="ps-tag-type">${escapeHtml(typeLabel)}</span>
            ${p.research_division ? `<span class="ps-tag-div">${escapeHtml(p.research_division)}</span>` : ''}
            <span class="ps-tag-status ${escapeHtml(p.status)}">${escapeHtml((p.status || '').toUpperCase())}</span>
          </div>
          <h3 class="ps-card-title">${escapeHtml(p.title)}</h3>
          <p class="ps-card-desc">${escapeHtml(p.short_description || p.description || '')}</p>
          ${techsHtml}
          <div class="ps-card-footer">
            <span class="ps-card-year">${escapeHtml(String(p.year || 2026))}</span>
            ${actionBtnHtml}
          </div>
        </div>
      </div>
    `;
  }

  function renderVerticalSections() {
    const sections = [
      {
        type: 'individual',
        id: 'grid-individual',
        emptyTitle: 'No individual projects published yet',
        emptyBody: 'Student research publications are updated quarterly.'
      },
      {
        type: 'outsourcing',
        id: 'grid-outsourcing',
        emptyTitle: 'No outsourcing projects published yet',
        emptyBody: 'Proprietary enterprise projects undergo client clearance before publication.'
      },
      {
        type: 'group',
        id: 'grid-group',
        emptyTitle: 'No group projects published yet',
        emptyBody: 'Interdisciplinary research projects will appear here.'
      }
    ];

    sections.forEach(cfg => {
      const grid = document.getElementById(cfg.id);
      if (!grid) return;
      const list = allProjects.filter(p => p.project_type === cfg.type);
      if (!list.length) {
        grid.innerHTML = `<div class="ps-empty-box"><h4>${cfg.emptyTitle}</h4><p>${cfg.emptyBody}</p></div>`;
      } else {
        grid.innerHTML = list.map(renderProjectCard).join('');
      }
    });
  }

  function openCleanDivisionView(divObj, shouldScroll = true) {
    const verticalView = document.getElementById('ps-vertical-view');
    const divisionView = document.getElementById('ps-division-view');
    const projectSpaceSec = document.getElementById('project-space');
    if (!verticalView || !divisionView) return;

    verticalView.style.display = 'none';
    divisionView.style.display = 'block';

    const cleanBadge = document.getElementById('clean-view-badge');
    if (cleanBadge) cleanBadge.textContent = divObj.title;
    const cleanTitle = document.getElementById('clean-view-title');
    if (cleanTitle) cleanTitle.textContent = divObj.title;
    const cleanDesc = document.getElementById('clean-view-desc');
    if (cleanDesc) cleanDesc.textContent = divObj.description;

    const matchingProjects = allProjects.filter(p =>
      p.research_division && p.research_division.toLowerCase() === divObj.divisionName.toLowerCase()
    );

    const grid = document.getElementById('grid-clean-division');
    if (grid) {
      if (!matchingProjects.length) {
        grid.innerHTML = `
          <div class="ps-empty-box">
            <h4>No simulation projects found for ${escapeHtml(divObj.title)}</h4>
            <p>Research models for this division are currently in active development.</p>
          </div>
        `;
      } else {
        grid.innerHTML = matchingProjects.map(renderProjectCard).join('');
      }
    }

    const newUrl = window.location.pathname + '?division=' + encodeURIComponent(divObj.divisionName) + '#project-space';
    window.history.pushState({ division: divObj.divisionName }, '', newUrl);

    if (shouldScroll && projectSpaceSec) {
      projectSpaceSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function closeCleanDivisionView() {
    const verticalView = document.getElementById('ps-vertical-view');
    const divisionView = document.getElementById('ps-division-view');
    if (!verticalView || !divisionView) return;

    divisionView.style.display = 'none';
    verticalView.style.display = 'block';

    const cleanUrl = window.location.pathname + '#project-space';
    window.history.pushState({}, '', cleanUrl);

    const simWrap = document.querySelector('.ps-sim-wrapper');
    if (simWrap) simWrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function checkDivisionUrlState() {
    const params = new URLSearchParams(window.location.search);
    const divParam = params.get('division') || params.get('research_division');
    if (divParam) {
      const match = divisionsData.find(d => d.divisionName.toLowerCase() === divParam.toLowerCase());
      if (match) {
        const idx = divisionsData.indexOf(match);
        if (idx >= 0) selectDivision(idx, false);
        openCleanDivisionView(match, true);
      }
    }
  }

  async function loadAllProjects() {
    try {
      const data = await fetchApiJson('projects-public');
      allProjects = data.projects || [];
      renderVerticalSections();
      renderOngoingProjects(allProjects.filter(p => p.status === 'ongoing'));
      checkDivisionUrlState();
    } catch (err) {
      console.error('Failed to load projects:', err);
      ['grid-individual', 'grid-outsourcing', 'grid-group'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.innerHTML = `<div class="ps-empty-box"><h4>Unable to load projects</h4><p>Please refresh the page.</p></div>`;
      });
      renderOngoingError();
    }
  }

  // =========================================================================
  // 2. ONGOING PROJECTS (#ongoing-projects)
  // =========================================================================
  function renderOngoingError() {
    const container = document.getElementById('op-container');
    if (!container) return;
    container.innerHTML = `
      <div class="op-empty">
        <h3 style="color:#ff2e46;font-family:var(--font-display)">Unable to load ongoing projects</h3>
        <p style="color:var(--cin-text-dim);margin-top:8px">Please check connection or browse via <a href="#project-space" style="color:var(--cin-accent-bright)">Project Space</a>.</p>
      </div>
    `;
  }

  function renderOngoingProjects(projects) {
    const container = document.getElementById('op-container');
    if (!container) return;

    if (!projects.length) {
      container.innerHTML = `
        <div class="op-empty">
          <h3 style="font-family:var(--font-display);font-size:20px;color:var(--cin-text);margin-bottom:8px">No Ongoing Projects Listed</h3>
          <p style="color:var(--cin-text-dim);font-size:14px;margin-bottom:20px">All active developments are currently being synchronized or archived.</p>
          <a href="#project-space" class="op-btn-details" style="display:inline-flex;border:1px solid rgba(208,0,24,0.45);padding:8px 18px;border-radius:6px;background:rgba(208,0,24,0.14)">EXPLORE ALL IN PROJECT SPACE →</a>
        </div>
      `;
      return;
    }

    container.innerHTML = projects.map(p => {
      const techs = p.technologies || [];
      const detailUrl = 'project-detail.html?slug=' + encodeURIComponent(p.slug);

      const imgHtml = p.concept_image_url
        ? `<img class="op-card-img" src="${escapeHtml(p.concept_image_url)}" alt="${escapeHtml(p.title)}" loading="lazy">`
        : `<div class="op-card-img-placeholder"><span>XR LAB // CONCEPT</span></div>`;

      const techsHtml = techs.length
        ? `<div class="op-tech-pills">${techs.slice(0, 4).map(t => `<span class="op-tech-pill">${escapeHtml(t)}</span>`).join('')}</div>`
        : '';

      const outcomeHtml = p.expected_outcome
        ? `<div class="op-outcome-box"><span class="op-outcome-label">Expected Outcome</span>${escapeHtml(p.expected_outcome)}</div>`
        : '';

      const actionBtnHtml = (p.webgl_url && p.webgl_url.trim())
        ? `<a href="${escapeHtml(p.webgl_url)}" target="_blank" rel="noopener noreferrer" class="op-launch-btn">▶ LAUNCH EXPERIENCE</a>`
        : `<span class="op-dev-badge">🔧 IN DEVELOPMENT</span>`;

      return `
        <div class="op-card">
          <div class="op-card-img-wrap">
            ${imgHtml}
          </div>
          <div class="op-card-body">
            <div class="op-badge-row">
              ${p.research_division ? `<span class="op-badge op-badge-division">${escapeHtml(p.research_division)}</span>` : ''}
              <span class="op-badge op-badge-status">ONGOING</span>
            </div>
            <h3 class="op-card-title">
              <a href="${detailUrl}">${escapeHtml(p.title)}</a>
            </h3>
            <p class="op-card-desc">${escapeHtml(p.short_description || p.description || '')}</p>
            ${outcomeHtml}
            ${techsHtml}
            <div class="op-card-footer">
              ${actionBtnHtml}
              <a href="${detailUrl}" class="op-btn-details">
                DETAILS
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
              </a>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  // =========================================================================
  // 3. LAB MILESTONES (#milestones)
  // =========================================================================
  const defaultCompletedEvents = [
    {
      title: 'National Spatial Computing Hackathon — 1st Place Victory',
      completed_date: '2025-11-18',
      category: 'Completed Event',
      research_division: 'Building & Infrastructure',
      short_description: 'GCET XR Research Lab team clinched 1st place among 140+ nationwide university engineering teams with their VR Disaster Triage simulator.',
      achievement: 'Gold Trophy & Best Technical Architecture Award',
      outcome: 'Full prototype deployed to Meta Quest 3 and adopted by regional civil defense trainers for trial evaluations.',
      impact: 'Validated student readiness in high-pressure competition and established XR Lab as a leading national collegiate research unit.',
      participant_count: 140,
      key_takeaways: [
        'Real-time Niagara fluid particle reduction on mobile chipset',
        'User stress metrics tracking via heart rate telemetry',
        'Synchronized multi-user VR triage coordination'
      ],
      event_report_url: 'https://drive.google.com/file/d/demo-hackathon-gold-report/view',
      video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      presentation_url: 'https://docs.google.com/presentation/d/demo-hackathon-slides/edit',
      external_article_url: 'https://techtimes.example.com/gcet-xr-lab-wins-national-hackathon'
    },
    {
      title: 'XR Medical Surgery & Anatomy Symposium 2025',
      completed_date: '2025-09-12',
      category: 'Completed Event',
      research_division: 'Healthcare',
      short_description: 'A milestone academic symposium gathering 280+ clinicians, biomedical students, and spatial computing researchers discussing haptic surgical training.',
      achievement: 'Official Memorandum of Understanding signed with Regional Teaching Hospital',
      outcome: 'Formalized clinical validation trials for XR Lab Laparoscopic Haptic Simulator.',
      impact: 'Bridged the gap between clinical requirements and immersive software engineering.',
      participant_count: 280,
      key_takeaways: [
        'Sub-millimeter haptic feedback is necessary for tissue incision training',
        'Stereoscopic visualization reduced cognitive fatigue by 34% among resident trainees',
        'Cloud-backed telemetry records surgeon precision metrics accurately'
      ],
      event_report_url: 'https://drive.google.com/file/d/demo-medical-symposium-report/view',
      video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      presentation_url: 'https://docs.google.com/presentation/d/demo-symposium-slides/edit',
      external_article_url: 'https://medicaltech.example.com/symposium-2025-gcet'
    },
    {
      title: 'Multi-User Spatial Audio & Photon Hands-On Workshop',
      completed_date: '2025-08-04',
      category: 'Completed Event',
      research_division: 'General',
      short_description: 'Intensive full-day workshop training 45 undergraduate researchers in WebRTC, spatial audio HRTF filtering, and multi-user networked VR synchronization.',
      achievement: '100% project completion rate across all 12 student teams',
      outcome: '45 trained undergraduate developers onboarded into active lab research tracks.',
      impact: 'Expanded active student developer pool capable of contributing to production spatial environments.',
      participant_count: 45,
      key_takeaways: [
        'Photon Fusion provides predictable clock sync across asymmetric networks',
        'Binaural spatial audio reduces speech collisions in multi-user discussion',
        'Asset optimization strategies for standalone VR performance'
      ],
      event_report_url: 'https://drive.google.com/file/d/demo-spatial-audio-workshop-report/view',
      presentation_url: 'https://docs.google.com/presentation/d/demo-workshop-slides/edit'
    }
  ];

  function renderMilestones(milestones) {
    const container = document.getElementById('dynamic-milestones');
    if (!container) return;

    container.innerHTML = milestones.map(e => {
      const year = e.completed_date
        ? new Date(e.completed_date).getFullYear()
        : (e.completed_at ? new Date(e.completed_at).getFullYear() : (e.start_datetime ? new Date(e.start_datetime).getFullYear() : ''));
      const tag = escapeHtml(e.category || e.research_division || (e.milestone_type ? e.milestone_type.replace(/_/g, ' ') : 'COMPLETED EVENT'));
      const title = escapeHtml(e.milestone_title || e.title);
      const desc = escapeHtml(e.short_description || e.milestone_description || e.description || '');
      const takeaways = e.key_takeaways || e.highlights || [];

      const actionLinks = [];
      if (e.event_report_url) {
        actionLinks.push(`<a href="${escapeHtml(e.event_report_url)}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;gap:6px;padding:6px 14px;background:rgba(208,0,24,0.18);border:1px solid rgba(208,0,24,0.45);border-radius:6px;color:#fff5f6;font-family:var(--font-display);font-size:11px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;text-decoration:none;transition:all 0.2s ease;">📄 VIEW EVENT REPORT</a>`);
      }
      if (e.video_url) {
        actionLinks.push(`<a href="${escapeHtml(e.video_url)}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;gap:6px;padding:6px 14px;background:rgba(156,0,18,0.22);border:1px solid rgba(182,0,21,0.45);border-radius:6px;color:#ff99a5;font-family:var(--font-display);font-size:11px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;text-decoration:none;">🎬 VIDEO RECORDING</a>`);
      }
      if (e.presentation_url) {
        actionLinks.push(`<a href="${escapeHtml(e.presentation_url)}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;gap:6px;padding:6px 14px;background:rgba(130,0,15,0.22);border:1px solid rgba(156,0,18,0.45);border-radius:6px;color:#ffd6db;font-family:var(--font-display);font-size:11px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;text-decoration:none;">📊 SLIDE DECK</a>`);
      }
      if (e.external_article_url) {
        actionLinks.push(`<a href="${escapeHtml(e.external_article_url)}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;gap:6px;padding:6px 14px;background:rgba(78,0,9,0.35);border:1px solid rgba(208,0,24,0.42);border-radius:6px;color:#fff5f6;font-family:var(--font-display);font-size:11px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;text-decoration:none;">🔗 NEWS ARTICLE</a>`);
      }

      let extraDetails = '';
      if (e.achievement) extraDetails += `<div style="margin-top:8px;font-size:13px;color:var(--cin-text-secondary)"><strong style="color:var(--cin-text)">Achievement / Award:</strong> ${escapeHtml(e.achievement)}</div>`;
      if (e.outcome) extraDetails += `<div style="margin-top:4px;font-size:13px;color:var(--cin-text-secondary)"><strong style="color:var(--cin-text)">Outcome:</strong> ${escapeHtml(e.outcome)}</div>`;
      if (e.impact) extraDetails += `<div style="margin-top:4px;font-size:13px;color:var(--cin-text-secondary)"><strong style="color:var(--cin-text)">Impact:</strong> ${escapeHtml(e.impact)}</div>`;
      if (e.participant_count) extraDetails += `<div style="margin-top:6px;font-family:var(--font-mono);font-size:11px;color:var(--cin-accent-bright)">👥 ${escapeHtml(String(e.participant_count))} ATTENDEES / PARTICIPANTS</div>`;

      return `
        <div class="timeline-item">
          <div class="timeline-marker">
            <span class="timeline-dot"></span>
            <span class="timeline-year">${escapeHtml(String(year))}</span>
          </div>
          <div class="timeline-card">
            <span class="timeline-tag">${tag.toUpperCase()}</span>
            <h3 class="timeline-title">${title}</h3>
            <p class="timeline-text">${desc}</p>
            ${extraDetails}
            ${takeaways.length ? `<div style="margin-top:10px;font-size:12px;font-weight:600;color:var(--cin-text);text-transform:uppercase;letter-spacing:0.05em">Key Takeaways &amp; Findings:</div><ul style="margin-top:4px;padding-left:18px;color:var(--cin-text-dim);font-size:13px">${takeaways.map(h => `<li style="margin-bottom:3px">${escapeHtml(h)}</li>`).join('')}</ul>` : ''}
            ${actionLinks.length ? `<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:16px;padding-top:12px;border-top:1px solid rgba(255,255,255,0.06)">${actionLinks.join('')}</div>` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  function renderMilestonesEmptyState() {
    const container = document.getElementById('dynamic-milestones');
    if (!container) return;
    container.innerHTML = `
      <div style="text-align:center;padding:56px 24px;background:rgba(25,0,3,0.72);border:1px solid rgba(156,0,18,0.38);border-radius:12px;margin:20px 0;width:100%">
        <div style="font-size:36px;margin-bottom:12px">🏆</div>
        <h3 style="font-family:var(--font-display);font-size:20px;color:var(--cin-text);margin:0 0 8px">No Milestones Recorded Yet</h3>
        <p style="color:var(--cin-text-secondary);font-size:14px;max-width:500px;margin:0 auto 20px;line-height:1.6">
          New completed events, competition victories, and academic milestones published via the admin portal will appear here dynamically.
        </p>
        <a href="#events" style="display:inline-flex;align-items:center;gap:6px;padding:8px 18px;background:rgba(208,0,24,0.18);border:1px solid rgba(208,0,24,0.45);border-radius:6px;color:#fff5f6;font-family:var(--font-display);font-size:12px;font-weight:600;letter-spacing:0.06em;text-decoration:none">EXPLORE EVENTS &amp; INITIATIVES →</a>
      </div>
    `;
  }

  async function loadMilestones() {
    try {
      const data = await fetchApiJson('milestones-public?t=' + Date.now());
      const milestones = data.milestones;
      if (Array.isArray(milestones)) {
        if (milestones.length > 0) renderMilestones(milestones);
        else renderMilestonesEmptyState();
      } else {
        renderMilestonesEmptyState();
      }
    } catch (err) {
      console.warn('Milestones API unreachable, falling back to local defaults:', err);
      renderMilestones(defaultCompletedEvents);
    }
  }

  // =========================================================================
  // 4. UPCOMING EVENTS (#events)
  // =========================================================================
  async function loadEvents() {
    const grid = document.getElementById('events-grid');
    const empty = document.getElementById('events-empty');
    if (!grid) return;

    try {
      const data = await fetchApiJson('events-public');
      const events = data.events || [];

      if (!events.length) {
        grid.innerHTML = '';
        if (empty) empty.style.display = '';
        return;
      }

      if (empty) empty.style.display = 'none';
      grid.innerHTML = events.map(e => {
        const date = e.start_datetime ? new Date(e.start_datetime).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : '';
        const time = e.start_datetime ? new Date(e.start_datetime).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) : '';

        return `
          <a href="/events/${encodeURIComponent(e.slug)}" class="event-card">
            ${e.featured_image
              ? `<img class="event-card-image" src="${escapeHtml(e.featured_image)}" alt="${escapeHtml(e.title)}" loading="lazy">`
              : `<div class="event-card-image-placeholder"><svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg></div>`
            }
            <div class="event-card-body">
              ${e.category ? `<span class="event-card-category">${escapeHtml(e.category)}</span>` : ''}
              <h3 class="event-card-title">${escapeHtml(e.title)}</h3>
              ${e.short_description ? `<p class="event-card-desc">${escapeHtml(e.short_description)}</p>` : ''}
              <div class="event-card-meta">
                ${date ? `<span>📅 ${escapeHtml(date)}</span>` : ''}
                ${time ? `<span>🕐 ${escapeHtml(time)}</span>` : ''}
                ${e.location ? `<span>📍 ${escapeHtml(e.location)}</span>` : ''}
              </div>
              ${e.registration_url ? `
                <div class="event-card-actions">
                  <span class="event-card-btn">VIEW DETAILS →</span>
                </div>
              ` : ''}
            </div>
          </a>
        `;
      }).join('');
    } catch (err) {
      grid.innerHTML = `
        <div style="grid-column:1/-1;text-align:center;padding:60px 0;color:var(--cin-text-dim)">
          <p>Unable to load events. Please try again later.</p>
        </div>
      `;
    }
  }

  // =========================================================================
  // 5. LAB RESEARCH (#research)
  // =========================================================================
  let researchSearchQuery = '';
  let allFetchedResearch = null;

  async function fetchResearch() {
    try {
      let path = 'research-public';
      if (researchSearchQuery) path += '?search=' + encodeURIComponent(researchSearchQuery);
      const data = await fetchApiJson(path);
      if (data && Array.isArray(data.research)) {
        allFetchedResearch = data.research;
        renderResearch(data.research);
      } else {
        renderResearch([]);
      }
    } catch (_) {
      if (allFetchedResearch && allFetchedResearch.length > 0) {
        let filtered = allFetchedResearch;
        if (researchSearchQuery) {
          const q = researchSearchQuery.toLowerCase();
          filtered = filtered.filter(r =>
            (r.title || '').toLowerCase().includes(q) ||
            (r.short_summary || '').toLowerCase().includes(q) ||
            (r.research_division || '').toLowerCase().includes(q) ||
            (r.mentor || '').toLowerCase().includes(q)
          );
        }
        renderResearch(filtered);
      } else {
        renderResearch([]);
      }
    }
  }

  function renderResearch(items) {
    const grid = document.getElementById('research-cards-grid');
    if (!grid) return;

    if (!items || !items.length) {
      grid.innerHTML = `
        <div style="grid-column:1/-1;text-align:center;padding:48px 24px;background:rgba(25,0,3,0.68);border:1px solid rgba(156,0,18,0.35);border-radius:14px;color:var(--cin-text-secondary)">
          <p style="font-size:15px;margin:0 0 6px">No research publications found matching your search.</p>
          <p style="font-size:12px;margin:0;color:var(--cin-text-dim)">Research items can be created, edited, and published in the Admin Panel.</p>
        </div>
      `;
      return;
    }

    grid.innerHTML = items.map(r => {
      let attribution = '';
      if (r.mentor) {
        const m = r.mentor.trim();
        if (m.startsWith('Mentor:') || m.startsWith('Faculty Advisor:') || m.startsWith('Advisor:')) {
          attribution = escapeHtml(m);
        } else {
          attribution = 'Mentor: ' + escapeHtml(m);
        }
        if (r.research_area && !m.includes(r.research_area)) {
          attribution += ' · ' + escapeHtml(r.research_area);
        }
      } else if (r.research_area) {
        attribution = escapeHtml(r.research_area);
      }

      const trackBadge = (r.research_division || 'HCI & SIMULATION').toUpperCase();
      const stageBadge = 'ONGOING';

      return `
        <div class="subpage-card" style="display:flex;flex-direction:column;cursor:pointer;transition:transform 0.25s ease,border-color 0.25s ease" onclick="window.location.href='research-detail.html?slug=${encodeURIComponent(r.slug)}'">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
            <span class="card-track-badge">${escapeHtml(trackBadge)}</span>
            <span style="font-family:var(--font-mono);font-size:10px;color:#fff5f6;padding:2px 8px;background:rgba(208,0,24,0.2);border:1px solid rgba(208,0,24,0.4);border-radius:4px">
              ${escapeHtml(stageBadge)}
            </span>
          </div>
          <h3 class="card-heading" style="font-size:18px">${escapeHtml(r.title)}</h3>
          <p class="card-body-text" style="flex-grow:1">
            ${escapeHtml(r.short_summary || r.description || 'Peer-reviewed research and experimental outcomes.')}
          </p>
          ${attribution ? `<div style="font-size:12px;color:var(--cin-text-dim);margin-bottom:12px">${attribution}</div>` : ''}
          ${r.technologies && r.technologies.length ? `
            <div class="card-tags" style="margin-bottom:16px">
              ${r.technologies.slice(0, 4).map(t => `<span class="card-tag">${escapeHtml(t)}</span>`).join('')}
            </div>
          ` : ''}
          <div style="margin-top:auto;padding-top:12px;border-top:1px solid rgba(255,255,255,0.06);display:flex;justify-content:space-between;align-items:center">
            <span style="font-family:var(--font-mono);font-size:11px;color:var(--cin-text-dim)">${escapeHtml(r.research_area || 'Laboratory Research')}</span>
            <a href="research-detail.html?slug=${encodeURIComponent(r.slug)}" style="display:inline-flex;align-items:center;gap:6px;font-family:var(--font-display);font-size:12px;font-weight:600;letter-spacing:0.05em;color:#fff;text-decoration:none;background:var(--cin-accent);padding:8px 16px;border-radius:6px;transition:opacity 0.2s ease" onclick="event.stopPropagation()">
              VIEW RESEARCH DOSSIER &rarr;
            </a>
          </div>
        </div>
      `;
    }).join('');
  }

  function initResearchSearch() {
    let searchTimeout;
    const searchInput = document.getElementById('res-search');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        clearTimeout(searchTimeout);
        searchTimeout = setTimeout(() => {
          researchSearchQuery = e.target.value.trim();
          fetchResearch();
        }, 300);
      });
    }
  }

  // =========================================================================
  // 6. INITIALIZATION & BROWSER HISTORY FOR DIVISION VIEW
  // =========================================================================
  window.addEventListener('popstate', () => {
    const params = new URLSearchParams(window.location.search);
    const divParam = params.get('division') || params.get('research_division');
    if (divParam) {
      const match = divisionsData.find(d => d.divisionName.toLowerCase() === divParam.toLowerCase());
      if (match) openCleanDivisionView(match, false);
    } else {
      const verticalView = document.getElementById('ps-vertical-view');
      const divisionView = document.getElementById('ps-division-view');
      if (verticalView && divisionView) {
        divisionView.style.display = 'none';
        verticalView.style.display = 'block';
      }
    }
  });

  function initMainPage() {
    initSimulationHero();

    const backBtn = document.getElementById('btn-back-to-vertical');
    if (backBtn) {
      backBtn.addEventListener('click', closeCleanDivisionView);
    }

    initResearchSearch();

    loadAllProjects();
    loadMilestones();
    loadEvents();
    fetchResearch();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initMainPage);
  } else {
    initMainPage();
  }
})();
