/**
 * XR Research Lab — Student & Faculty Member Portal
 * Login/Logout with PRNG Alphanumerical CAPTCHA, Welcome/Leaving So Soon Attendance,
 * Digital Wellbeing Style Work Hours Chart (1W / 1M), Editable Deadlines Calendar &
 * Collaboration Request-Accept, Project Proposals, Profile Editor, Learning Hub & Security.
 */

(function () {
  'use strict';

  const API = '/api';
  let csrfToken = '';
  let captchaCode = '';
  let currentSection = 'dashboard';
  let portalData = null;
  let chartRange = 'week'; // 'week' | 'month'
  let chartOffset = 0; // 0 = current week/month, -1 = previous, etc.
  let selectedChartDay = null;
  let calDate = new Date();
  let liveTimerInterval = null;
  let learningCourses = null;

  function $(sel) { return document.querySelector(sel); }
  function $$(sel) { return document.querySelectorAll(sel); }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    const d = document.createElement('div');
    d.textContent = String(str);
    return d.innerHTML;
  }

  function formatDuration(totalMins) {
    const mins = Math.max(0, Math.round(totalMins || 0));
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h === 0) return `${m} min${m === 1 ? '' : 's'}`;
    if (m === 0) return `${h} hr${h === 1 ? '' : 's'}`;
    return `${h} hr${h === 1 ? '' : 's'}, ${m} min${m === 1 ? '' : 's'}`;
  }

  function formatShortHours(mins) {
    const h = (mins || 0) / 60;
    return h >= 10 ? `${h.toFixed(0)}h` : `${h.toFixed(1)}h`;
  }

  function formatDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    return d.toLocaleString('en-US', {
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  }

  function getCSRFToken() {
    if (csrfToken) return csrfToken;
    const match = document.cookie.match(/(?:^|;\s*)xr_member_csrf=([^;]+)/);
    if (match && match[1]) {
      csrfToken = decodeURIComponent(match[1]);
      return csrfToken;
    }
    return '';
  }

  async function apiCall(path, method = 'GET', body = null, skipCsrf = false) {
    if (window.location.protocol === 'file:') {
      throw new Error('Cannot run from file:// protocol. Open via Netlify dev or deployed site.');
    }
    const headers = { 'Content-Type': 'application/json' };
    if (method !== 'GET' && !skipCsrf) {
      let token = getCSRFToken();
      if (!token) {
        try {
          const sRes = await fetch(`${API}/member-auth`, { credentials: 'include' });
          if (sRes.ok) {
            const sData = await sRes.json();
            if (sData?.csrfToken) {
              csrfToken = sData.csrfToken;
              token = csrfToken;
            }
          }
        } catch (_) {}
      }
      if (token) headers['X-CSRF-Token'] = token;
    }
    const res = await fetch(`${API}/${path}`, {
      method,
      credentials: 'include',
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = {};
    try { data = await res.json(); } catch (_) {}
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  // =========================================================================
  // 1. PRNG ALPHANUMERICAL CAPTCHA & LOGIN
  // =========================================================================
  function generateCaptchaCode(length = 6) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    // Mix Math.random with timestamp-seeded LCG for pseudo-randomness
    let seed = (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
    let out = '';
    for (let i = 0; i < length; i++) {
      seed = (1664525 * seed + 1013904223) >>> 0;
      const idx = Math.floor(((seed / 0x100000000) + Math.random()) * 0.5 * chars.length) % chars.length;
      out += chars[idx];
    }
    return out;
  }

  function renderCaptcha() {
    captchaCode = generateCaptchaCode(6);
    const canvas = $('#captcha-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;

    // Background gradient
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#070b14');
    grad.addColorStop(1, '#101a33');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle noise lines
    for (let i = 0; i < 6; i++) {
      ctx.strokeStyle = `rgba(96, 165, 250, ${0.15 + Math.random() * 0.25})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.random() * w, Math.random() * h);
      ctx.lineTo(Math.random() * w, Math.random() * h);
      ctx.stroke();
    }

    // Characters
    for (let i = 0; i < captchaCode.length; i++) {
      ctx.save();
      const x = 22 + i * 29;
      const y = 34 + (Math.random() * 8 - 4);
      const angle = (Math.random() - 0.5) * 0.42;
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.font = 'bold 24px "JetBrains Mono", monospace';
      ctx.fillStyle = i % 2 === 0 ? '#60A5FA' : '#34D399';
      ctx.fillText(captchaCode[i], 0, 0);
      ctx.restore();
    }

    // Dots noise
    for (let i = 0; i < 28; i++) {
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5);
    }

    const input = $('#portal-captcha-input');
    if (input) input.value = '';
    updateCaptchaStatus();
  }

  function updateCaptchaStatus() {
    const input = $('#portal-captcha-input');
    const chk = $('#portal-captcha-checkbox');
    const label = $('#captcha-check-label');
    const text = $('#captcha-check-text');
    if (!input || !chk) return;

    const val = input.value.trim().toUpperCase();
    const matches = val.length === captchaCode.length && val === captchaCode;
    chk.checked = matches;
    if (label) label.classList.toggle('verified', matches);
    if (text) {
      text.textContent = matches
        ? 'Security code verified ✓'
        : 'Enter the 6-character code above to verify';
    }
  }

  function initLoginForm() {
    renderCaptcha();
    const refreshBtn = $('#captcha-refresh-btn');
    if (refreshBtn) refreshBtn.addEventListener('click', renderCaptcha);

    const capInput = $('#portal-captcha-input');
    if (capInput) capInput.addEventListener('input', updateCaptchaStatus);

    const capCheckbox = $('#portal-captcha-checkbox');
    if (capCheckbox) {
      capCheckbox.addEventListener('click', (e) => {
        const val = ($('#portal-captcha-input')?.value || '').trim().toUpperCase();
        if (val !== captchaCode) {
          e.preventDefault();
          capCheckbox.checked = false;
          showLoginError('Please type the matching alphanumerical CAPTCHA code first.');
        }
      });
    }

    const form = $('#portal-login-form');
    if (!form) return;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideLoginError();

      const identifier = $('#portal-identifier').value.trim();
      const password = $('#portal-password').value;
      const captchaInput = $('#portal-captcha-input').value.trim().toUpperCase();

      if (!identifier || !password) {
        showLoginError('Please enter your Member ID / Email and password.');
        return;
      }

      if (captchaInput !== captchaCode) {
        showLoginError('CAPTCHA code does not match. Please try again.');
        renderCaptcha();
        return;
      }

      setLoginLoading(true);
      try {
        const res = await apiCall('member-auth', 'POST', {
          action: 'login',
          identifier,
          password,
          captchaInput,
          captchaExpected: captchaCode,
        }, true);

        if (res.csrfToken) csrfToken = res.csrfToken;
        await showDashboard();
      } catch (err) {
        showLoginError(err.message || 'Sign in failed');
        renderCaptcha();
      } finally {
        setLoginLoading(false);
      }
    });
  }

  function showLoginError(msg) {
    const el = $('#portal-login-error');
    if (!el) return;
    el.textContent = msg;
    el.className = 'admin-message error';
  }

  function hideLoginError() {
    const el = $('#portal-login-error');
    if (!el) return;
    el.textContent = '';
    el.className = 'admin-message';
  }

  function setLoginLoading(loading) {
    const btn = $('#portal-login-btn');
    if (btn) btn.disabled = loading;
    $('#portal-login-btn-text').style.display = loading ? 'none' : '';
    $('#portal-login-spinner').style.display = loading ? 'block' : 'none';
  }

  // =========================================================================
  // 2. SESSION & NAVIGATION
  // =========================================================================
  async function checkSession() {
    try {
      const data = await apiCall('member-auth');
      if (data.authenticated) {
        if (data.csrfToken) csrfToken = data.csrfToken;
        await showDashboard();
        return;
      }
    } catch (_) {}
    $('#portal-login-screen').style.display = '';
    $('#portal-dashboard').style.display = 'none';
  }

  async function showDashboard() {
    $('#portal-login-screen').style.display = 'none';
    $('#portal-dashboard').style.display = 'flex';
    await refreshPortalData();
    switchSection('dashboard');
  }

  async function refreshPortalData() {
    portalData = await apiCall('member-portal');
    updateMemberChip();
  }

  function updateMemberChip() {
    if (!portalData?.member) return;
    const m = portalData.member;
    const avatarEl = $('#portal-chip-avatar');
    if (avatarEl) {
      if (m.fallback_image_url) {
        avatarEl.innerHTML = `<img src="${escapeHtml(m.fallback_image_url)}" alt="${escapeHtml(m.full_name)}">`;
      } else {
        avatarEl.textContent = (m.full_name || 'XR').slice(0, 2).toUpperCase();
      }
    }
    const nameEl = $('#portal-chip-name');
    if (nameEl) nameEl.textContent = m.full_name || 'Member';
    const codeEl = $('#portal-chip-code');
    if (codeEl) codeEl.textContent = `${m.member_code || 'MEMBER'} · ${(m.member_type || 'student').toUpperCase()}`;

    // Pending collab badge
    const pendingCollabs = (portalData.collaborations || []).filter(
      c => c.target_member_id === m.id && c.status === 'pending'
    ).length;
    const badge = $('#portal-collab-badge');
    if (badge) {
      badge.textContent = pendingCollabs;
      badge.style.display = pendingCollabs > 0 ? 'inline-block' : 'none';
    }
  }

  function initNavigation() {
    $$('#portal-sidebar .admin-nav-item[data-section]').forEach(btn => {
      btn.addEventListener('click', () => switchSection(btn.dataset.section));
    });

    const toggle = $('#portal-sidebar-toggle');
    if (toggle) {
      toggle.addEventListener('click', () => {
        $('#portal-sidebar').classList.toggle('open');
      });
    }

    const logoutBtn = $('#portal-logout-btn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', () => handleLeavingSoSoon());
    }
  }

  function switchSection(section) {
    currentSection = section;
    $$('#portal-sidebar .admin-nav-item[data-section]').forEach(b => b.classList.remove('active'));
    const active = $(`#portal-sidebar .admin-nav-item[data-section="${section}"]`);
    if (active) active.classList.add('active');
    $('#portal-sidebar')?.classList.remove('open');

    if (liveTimerInterval) {
      clearInterval(liveTimerInterval);
      liveTimerInterval = null;
    }

    switch (section) {
      case 'dashboard': renderDashboard(); break;
      case 'attendance': renderAttendanceSection(); break;
      case 'projects': renderProjectsAndCalendar(); break;
      case 'propose-project': renderProposeProjectForm(); break;
      case 'learning': renderLearningSection(); break;
      case 'profile': renderProfileEditor(); break;
      case 'security': renderSecuritySection(); break;
      default: renderDashboard();
    }
  }

  async function doLogoutOnly() {
    try {
      await apiCall('member-auth', 'POST', { action: 'logout' });
    } catch (_) {}
    csrfToken = '';
    location.reload();
  }

  function handleLeavingSoSoon() {
    if (portalData?.activeCheckIn) {
      openCheckOutModal(true);
    } else {
      if (confirm('Leaving so soon? Sign out of your XR Lab Portal session?')) {
        doLogoutOnly();
      }
    }
  }

  // =========================================================================
  // 3. DASHBOARD + WELCOME / LEAVING SO SOON + DIGITAL WELLBEING CHART
  // =========================================================================
  function renderDashboard() {
    const main = $('#portal-main');
    if (!portalData) {
      main.innerHTML = `<div style="text-align:center;padding:60px"><div class="admin-spinner" style="margin:0 auto"></div></div>`;
      return;
    }

    const m = portalData.member;
    const active = portalData.activeCheckIn;
    const stats = portalData.stats || {};
    const upcomingDeadlines = (portalData.deadlines || [])
      .filter(d => d.status !== 'completed')
      .slice(0, 4);
    const pendingCollabs = (portalData.collaborations || [])
      .filter(c => c.target_member_id === m.id && c.status === 'pending');

    main.innerHTML = `
      ${m.must_change_password ? `
        <div class="admin-message" style="display:block;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.35);color:#fcd34d;margin-bottom:18px">
          <strong>Security Notice:</strong> You are still using your temporary password. Please visit <a href="#" id="goto-security-link" style="color:#fff;text-decoration:underline">Security</a> to submit a password change request for Admin approval.
        </div>
      ` : ''}

      <div class="portal-welcome-banner ${active ? 'checked-in' : ''}">
        <div>
          <div style="font-family:var(--font-mono);font-size:11px;color:var(--cin-accent-bright);letter-spacing:0.1em;margin-bottom:6px">
            ${active ? '● ACTIVE SESSION IN PROGRESS' : '○ NOT CHECKED IN'}
          </div>
          <h1 class="admin-main-title" style="margin:0 0 6px">Welcome back, ${escapeHtml(m.full_name)}</h1>
          <p class="admin-main-subtitle" style="margin:0" id="live-session-status">
            ${active
              ? `Checked in (${active.work_mode === 'wfh' ? 'Work From Home' : 'In College — XR Lab'}) · ${escapeHtml(active.project_title || 'General Research')} · Elapsed: <strong id="live-elapsed-timer">0m</strong>`
              : `Click Welcome to log your in-time (In College or Work From Home) and track your work.`
            }
          </p>
        </div>

        <div class="portal-action-cluster">
          ${active ? `
            <button class="admin-btn admin-btn-secondary admin-btn-small" id="btn-checkout-only">✓ Check Out Session</button>
            <button class="portal-btn-leaving" id="btn-leaving-so-soon">Leaving So Soon? (Log Out)</button>
          ` : `
            <button class="portal-btn-welcome" id="btn-welcome-checkin">👋 Welcome — Check In</button>
            <button class="portal-btn-leaving" id="btn-leaving-so-soon">Leaving So Soon? (Log Out)</button>
          `}
        </div>
      </div>

      <!-- Summary Stat Cards -->
      <div class="admin-stats-grid">
        <div class="admin-stat-card">
          <div class="admin-stat-label">TODAY WORKED</div>
          <div class="admin-stat-value accent">${escapeHtml(formatShortHours(stats.todayMinutes))}</div>
        </div>
        <div class="admin-stat-card" style="border-color:rgba(56,189,248,0.25)">
          <div class="admin-stat-label">THIS WEEK (7D)</div>
          <div class="admin-stat-value" style="color:#38BDF8">${escapeHtml(formatShortHours(stats.weekMinutes))}</div>
        </div>
        <div class="admin-stat-card" style="border-color:rgba(52,211,153,0.25)">
          <div class="admin-stat-label">IN COLLEGE / WFH</div>
          <div class="admin-stat-value" style="color:#34D399;font-size:20px">${escapeHtml(formatShortHours(stats.collegeMinutes))} / ${escapeHtml(formatShortHours(stats.wfhMinutes))}</div>
        </div>
        <div class="admin-stat-card" style="border-color:rgba(167,139,250,0.25)">
          <div class="admin-stat-label">MY PROJECTS</div>
          <div class="admin-stat-value" style="color:#A78BFA">${(portalData.myProjects || []).length}</div>
        </div>
      </div>

      <!-- Android Digital Wellbeing Style Chart -->
      <div class="wellbeing-card" id="wellbeing-chart-card"></div>

      <!-- Projects & Upcoming Deadlines Snapshot -->
      <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(300px, 1fr));gap:20px">
        <div class="portal-cal-card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
            <h3 style="margin:0;font-family:var(--font-display);font-size:16px">Active Projects</h3>
            <button class="admin-btn admin-btn-ghost admin-btn-tiny" onclick="window.portalApp.switchSection('propose-project')">+ Propose Project</button>
          </div>
          ${(portalData.myProjects || []).length ? portalData.myProjects.slice(0, 4).map(p => `
            <div class="wellbeing-day-row" style="margin-bottom:8px">
              <div>
                <div style="font-weight:600;color:var(--cin-text);font-size:13px">${escapeHtml(p.title)}</div>
                <div style="font-size:11px;color:var(--cin-text-dim);margin-top:2px">${escapeHtml(p.project_type)} · ${escapeHtml(p.status)}</div>
              </div>
              <span class="portal-badge ${escapeHtml(p.approval_status || 'approved')}">${escapeHtml(p.approval_status || 'approved')}</span>
            </div>
          `).join('') : `<p style="color:var(--cin-text-dim);font-size:13px">No projects linked yet. Upload/propose a project to get started.</p>`}
        </div>

        <div class="portal-cal-card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
            <h3 style="margin:0;font-family:var(--font-display);font-size:16px">Upcoming Deadlines ${pendingCollabs.length ? `(${pendingCollabs.length} invite${pendingCollabs.length > 1 ? 's' : ''})` : ''}</h3>
            <button class="admin-btn admin-btn-ghost admin-btn-tiny" onclick="window.portalApp.switchSection('projects')">Open Calendar</button>
          </div>
          ${upcomingDeadlines.length ? upcomingDeadlines.map(d => `
            <div class="wellbeing-day-row" style="margin-bottom:8px">
              <div>
                <div style="font-weight:600;color:var(--cin-text);font-size:13px">${escapeHtml(d.title)}</div>
                <div style="font-size:11px;color:var(--cin-text-dim);margin-top:2px">${escapeHtml(d.project_title)} · Due ${escapeHtml(d.deadline_date)}</div>
              </div>
              <span class="portal-badge ${d.priority === 'high' || d.priority === 'critical' ? 'rejected' : 'college'}">${escapeHtml(d.priority)}</span>
            </div>
          `).join('') : `<p style="color:var(--cin-text-dim);font-size:13px">No deadlines scheduled yet. Click Open Calendar to set one.</p>`}
        </div>
      </div>
    `;

    $('#goto-security-link')?.addEventListener('click', (e) => {
      e.preventDefault();
      switchSection('security');
    });

    $('#btn-welcome-checkin')?.addEventListener('click', openCheckInModal);
    $('#btn-checkout-only')?.addEventListener('click', () => openCheckOutModal(false));
    $('#btn-leaving-so-soon')?.addEventListener('click', handleLeavingSoSoon);

    if (active) {
      const updateTimer = () => {
        const el = $('#live-elapsed-timer');
        if (!el) return;
        const mins = Math.max(0, Math.floor((Date.now() - new Date(active.check_in_at).getTime()) / 60000));
        el.textContent = formatDuration(mins);
      };
      updateTimer();
      liveTimerInterval = setInterval(updateTimer, 15000);
    }

    renderWellbeingChart();
  }

  function renderWellbeingChart() {
    const card = $('#wellbeing-chart-card');
    if (!card || !portalData) return;

    const attendance = portalData.attendance || [];
    const now = new Date();
    const buckets = [];

    if (chartRange === 'week') {
      // 7-day window aligned to Sunday..Saturday (Android Digital Wellbeing layout)
      const endOfWeek = new Date(now);
      const dayOfWeek = endOfWeek.getDay(); // 0=Sun
      const startOfWeek = new Date(endOfWeek);
      startOfWeek.setDate(endOfWeek.getDate() - dayOfWeek + (chartOffset * 7));
      startOfWeek.setHours(0, 0, 0, 0);

      for (let i = 0; i < 7; i++) {
        const d = new Date(startOfWeek);
        d.setDate(startOfWeek.getDate() + i);
        const key = d.toISOString().slice(0, 10);
        buckets.push({
          key,
          label: d.toLocaleDateString('en-US', { weekday: 'short' }),
          fullLabel: d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }),
          collegeMins: 0,
          wfhMins: 0,
          sessions: [],
        });
      }
    } else {
      // 1-month daily bars
      const ref = new Date(now.getFullYear(), now.getMonth() + chartOffset, 1);
      const year = ref.getFullYear();
      const month = ref.getMonth();
      const daysInMonth = new Date(year, month + 1, 0).getDate();

      for (let day = 1; day <= daysInMonth; day++) {
        const d = new Date(year, month, day);
        const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        buckets.push({
          key,
          label: (day === 1 || day % 5 === 0 || day === daysInMonth) ? String(day) : '',
          fullLabel: d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
          collegeMins: 0,
          wfhMins: 0,
          sessions: [],
        });
      }
    }

    const bucketMap = {};
    for (const b of buckets) bucketMap[b.key] = b;

    for (const a of attendance) {
      const key = (a.check_in_at || '').slice(0, 10);
      if (bucketMap[key]) {
        const mins = a.duration_minutes || 0;
        if (a.work_mode === 'wfh') bucketMap[key].wfhMins += mins;
        else bucketMap[key].collegeMins += mins;
        bucketMap[key].sessions.push(a);
      }
    }

    const totalPeriodMins = buckets.reduce((s, b) => s + b.collegeMins + b.wfhMins, 0);
    const totalCollegeMins = buckets.reduce((s, b) => s + b.collegeMins, 0);
    const totalWfhMins = buckets.reduce((s, b) => s + b.wfhMins, 0);
    const activeDays = buckets.filter(b => (b.collegeMins + b.wfhMins) > 0).length;
    const avgMins = activeDays > 0 ? Math.round(totalPeriodMins / activeDays) : 0;

    const maxMins = Math.max(120, ...buckets.map(b => b.collegeMins + b.wfhMins));
    const maxHoursCeil = Math.max(2, Math.ceil(maxMins / 60));
    const chartHeight = 190;
    const padLeft = 36;
    const padRight = 14;
    const padTop = 14;
    const padBottom = 28;
    const svgWidth = chartRange === 'week' ? 680 : 760;
    const plotWidth = svgWidth - padLeft - padRight;
    const plotHeight = chartHeight - padTop - padBottom;
    const colWidth = plotWidth / buckets.length;
    const barWidth = chartRange === 'week' ? Math.min(34, colWidth * 0.48) : Math.max(8, colWidth * 0.62);

    const periodTitle = chartRange === 'week'
      ? `${buckets[0].fullLabel.split(',')[1]?.trim() || buckets[0].key} – ${buckets[6].fullLabel.split(',')[1]?.trim() || buckets[6].key}`
      : new Date(now.getFullYear(), now.getMonth() + chartOffset, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

    // Grid ticks (0h, mid, max)
    const ticks = [0, Math.round(maxHoursCeil / 2), maxHoursCeil];
    const gridSvg = ticks.map(h => {
      const y = padTop + plotHeight - ((h * 60) / (maxHoursCeil * 60)) * plotHeight;
      return `
        <line x1="${padLeft}" y1="${y}" x2="${svgWidth - padRight}" y2="${y}" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>
        <text x="${padLeft - 8}" y="${y + 4}" text-anchor="end" fill="#64748b" font-size="10" font-family="JetBrains Mono, monospace">${h}h</text>
      `;
    }).join('');

    // Average line (like Digital Wellbeing daily average / goal)
    const avgY = padTop + plotHeight - (Math.min(avgMins, maxHoursCeil * 60) / (maxHoursCeil * 60)) * plotHeight;
    const avgLineSvg = avgMins > 0 ? `
      <line x1="${padLeft}" y1="${avgY}" x2="${svgWidth - padRight}" y2="${avgY}" stroke="#FBBF24" stroke-width="1.2" stroke-dasharray="4 4"/>
    ` : '';

    // Bars
    const barsSvg = buckets.map((b, i) => {
      const total = b.collegeMins + b.wfhMins;
      const x = padLeft + i * colWidth + (colWidth - barWidth) / 2;
      const totalH = (total / (maxHoursCeil * 60)) * plotHeight;
      const collegeH = (b.collegeMins / (maxHoursCeil * 60)) * plotHeight;
      const wfhH = (b.wfhMins / (maxHoursCeil * 60)) * plotHeight;
      const isSelected = selectedChartDay === b.key;

      const yWfh = padTop + plotHeight - wfhH;
      const yCollege = padTop + plotHeight - wfhH - collegeH;

      return `
        <g class="wb-bar-group" data-day="${b.key}" style="cursor:pointer">
          <rect x="${padLeft + i * colWidth}" y="${padTop}" width="${colWidth}" height="${plotHeight}" fill="${isSelected ? 'rgba(59,130,246,0.08)' : 'transparent'}" rx="6"/>
          ${total > 0 ? `
            ${wfhH > 0 ? `<rect x="${x}" y="${yWfh}" width="${barWidth}" height="${Math.max(3, wfhH)}" rx="4" fill="#10B981"><title>${escapeHtml(b.fullLabel)}: ${formatDuration(b.wfhMins)} WFH</title></rect>` : ''}
            ${collegeH > 0 ? `<rect x="${x}" y="${yCollege}" width="${barWidth}" height="${Math.max(3, collegeH)}" rx="4" fill="#3B82F6"><title>${escapeHtml(b.fullLabel)}: ${formatDuration(b.collegeMins)} In College</title></rect>` : ''}
          ` : `
            <rect x="${x}" y="${padTop + plotHeight - 3}" width="${barWidth}" height="3" rx="1.5" fill="rgba(255,255,255,0.08)"/>
          `}
          ${b.label ? `<text x="${padLeft + i * colWidth + colWidth / 2}" y="${chartHeight - 8}" text-anchor="middle" fill="${isSelected ? '#60A5FA' : '#94a3b8'}" font-size="10" font-family="JetBrains Mono, monospace">${escapeHtml(b.label)}</text>` : ''}
        </g>
      `;
    }).join('');

    // Determine day breakdown rows to display below chart
    const activeBuckets = buckets.filter(b => b.sessions.length > 0).reverse();
    const displayDayBucket = selectedChartDay && bucketMap[selectedChartDay] ? bucketMap[selectedChartDay] : null;

    card.innerHTML = `
      <div class="wellbeing-header">
        <div>
          <div class="wellbeing-eyebrow">LAB ACTIVITY &amp; TIME WORKED · ${escapeHtml(periodTitle)}</div>
          <div class="wellbeing-total">${escapeHtml(formatDuration(totalPeriodMins))}</div>
          <div class="wellbeing-sub">
            Daily avg (active days): <strong>${escapeHtml(formatDuration(avgMins))}</strong> ·
            In College: <strong>${escapeHtml(formatDuration(totalCollegeMins))}</strong> ·
            WFH: <strong>${escapeHtml(formatDuration(totalWfhMins))}</strong>
          </div>
        </div>
        <div class="wellbeing-controls">
          <button class="wellbeing-nav-btn" id="wb-prev" title="Previous">‹</button>
          <div class="wellbeing-pill-group">
            <button class="wellbeing-pill ${chartRange === 'week' ? 'active' : ''}" data-range="week">1 Week</button>
            <button class="wellbeing-pill ${chartRange === 'month' ? 'active' : ''}" data-range="month">1 Month</button>
          </div>
          <button class="wellbeing-nav-btn" id="wb-next" title="Next" ${chartOffset >= 0 ? 'disabled style="opacity:0.4;cursor:default"' : ''}>›</button>
        </div>
      </div>

      <div class="wellbeing-chart-wrap">
        <svg viewBox="0 0 ${svgWidth} ${chartHeight}" style="width:100%;min-width:480px;height:auto;display:block">
          ${gridSvg}
          ${avgLineSvg}
          ${barsSvg}
        </svg>
      </div>

      <div class="wellbeing-legend">
        <span><span class="wellbeing-dot" style="background:#3B82F6"></span>In College (XR Lab)</span>
        <span><span class="wellbeing-dot" style="background:#10B981"></span>Work From Home</span>
        <span><span class="wellbeing-dot" style="background:#FBBF24"></span>Daily Average (${escapeHtml(formatDuration(avgMins))})</span>
        <span style="margin-left:auto;color:var(--cin-text-dim);font-size:11px">Click any bar to inspect that day's work</span>
      </div>

      <div class="wellbeing-day-list">
        ${displayDayBucket ? `
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
            <strong style="font-size:13px;color:var(--cin-accent-bright)">${escapeHtml(displayDayBucket.fullLabel)} — ${escapeHtml(formatDuration(displayDayBucket.collegeMins + displayDayBucket.wfhMins))}</strong>
            <button class="admin-btn admin-btn-ghost admin-btn-tiny" id="wb-clear-day">Show All Recent Days</button>
          </div>
          ${displayDayBucket.sessions.length ? displayDayBucket.sessions.map(s => renderWellbeingSessionRow(s)).join('') : `<p style="color:var(--cin-text-dim);font-size:13px">No sessions logged on this day.</p>`}
        ` : (activeBuckets.length ? activeBuckets.slice(0, 5).map(b => `
          <div class="wellbeing-day-row">
            <div>
              <div style="font-weight:600;color:var(--cin-text);font-size:13px">${escapeHtml(b.fullLabel)}</div>
              <div style="font-size:12px;color:var(--cin-text-secondary);margin-top:3px">
                ${b.sessions.map(s => `${s.project_title ? `[${escapeHtml(s.project_title)}] ` : ''}${escapeHtml(s.work_summary || 'Session logged')}`).join(' · ')}
              </div>
            </div>
            <div style="text-align:right;flex-shrink:0">
              <div style="font-family:var(--font-mono);font-size:13px;color:var(--cin-accent-bright);font-weight:600">${escapeHtml(formatDuration(b.collegeMins + b.wfhMins))}</div>
              <div style="font-size:11px;color:var(--cin-text-dim)">${b.sessions.length} session${b.sessions.length > 1 ? 's' : ''}</div>
            </div>
          </div>
        `).join('') : `<p style="color:var(--cin-text-dim);font-size:13px">No work sessions recorded in this ${chartRange === 'week' ? 'week' : 'month'}. Click <strong>Welcome — Check In</strong> above to start tracking.</p>`)}
      </div>
    `;

    $$('#wellbeing-chart-card .wellbeing-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        chartRange = btn.dataset.range;
        chartOffset = 0;
        selectedChartDay = null;
        renderWellbeingChart();
      });
    });

    $('#wb-prev')?.addEventListener('click', () => {
      chartOffset -= 1;
      selectedChartDay = null;
      renderWellbeingChart();
    });

    $('#wb-next')?.addEventListener('click', () => {
      if (chartOffset < 0) {
        chartOffset += 1;
        selectedChartDay = null;
        renderWellbeingChart();
      }
    });

    $$('#wellbeing-chart-card .wb-bar-group').forEach(g => {
      g.addEventListener('click', () => {
        const day = g.dataset.day;
        selectedChartDay = selectedChartDay === day ? null : day;
        renderWellbeingChart();
      });
    });

    $('#wb-clear-day')?.addEventListener('click', () => {
      selectedChartDay = null;
      renderWellbeingChart();
    });
  }

  function renderWellbeingSessionRow(s) {
    return `
      <div class="wellbeing-day-row">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <span class="portal-badge ${s.work_mode === 'wfh' ? 'wfh' : 'college'}">${s.work_mode === 'wfh' ? 'Work From Home' : 'In College'}</span>
            <strong style="font-size:13px;color:var(--cin-text)">${escapeHtml(s.project_title || 'General Lab Work')}</strong>
          </div>
          <div style="font-size:12px;color:var(--cin-text-secondary);margin-top:4px">${escapeHtml(s.work_summary || 'In progress / no summary')}</div>
          <div style="font-size:11px;color:var(--cin-text-dim);margin-top:2px">${formatDateTime(s.check_in_at)} → ${s.check_out_at ? formatDateTime(s.check_out_at) : 'Active Now'}</div>
        </div>
        <div style="font-family:var(--font-mono);font-size:13px;color:#34D399;font-weight:600;flex-shrink:0">
          ${s.check_out_at ? escapeHtml(formatDuration(s.duration_minutes)) : 'Active'}
        </div>
      </div>
    `;
  }

  // =========================================================================
  // 4. CHECK-IN / CHECK-OUT MODALS
  // =========================================================================
  function openCheckInModal() {
    const projects = [...(portalData?.myProjects || []), ...(portalData?.publishedProjects || [])];
    const uniqueProjects = [];
    const seen = new Set();
    for (const p of projects) {
      if (!seen.has(p.id)) {
        seen.add(p.id);
        uniqueProjects.push(p);
      }
    }

    let selectedMode = 'college';
    const root = $('#portal-modal-root');
    root.innerHTML = `
      <div class="portal-modal-backdrop" id="modal-backdrop">
        <div class="portal-modal">
          <div class="portal-modal-header">
            <h3 style="margin:0;font-family:var(--font-display)">👋 Welcome! Start Lab Session</h3>
            <button class="portal-modal-close" id="modal-close">&times;</button>
          </div>
          <div id="checkin-err" class="admin-message error" style="display:none"></div>
          <form id="checkin-form">
            <label class="admin-label" style="display:block;margin-bottom:8px">Where are you working from today? *</label>
            <div class="portal-mode-grid">
              <button type="button" class="portal-mode-option selected" data-mode="college">
                <strong>🏫 In College (XR Lab)</strong>
                <span style="font-size:11px;color:var(--cin-text-dim)">On-campus physical lab attendance</span>
              </button>
              <button type="button" class="portal-mode-option" data-mode="wfh">
                <strong>🏠 Work From Home</strong>
                <span style="font-size:11px;color:var(--cin-text-dim)">Remote research / development</span>
              </button>
            </div>

            <div class="admin-field">
              <label for="ci-project">Project Working On</label>
              <select id="ci-project">
                <option value="">General Lab Research / Other</option>
                ${uniqueProjects.map(p => `<option value="${p.id}" data-title="${escapeHtml(p.title)}">${escapeHtml(p.title)}</option>`).join('')}
              </select>
            </div>

            <div class="admin-field">
              <label for="ci-custom-project">Or Custom Task / Project Title</label>
              <input type="text" id="ci-custom-project" placeholder="e.g., Shader optimization for Quest 3">
            </div>

            <div class="admin-field">
              <label for="ci-summary">What do you plan to work on? (Optional)</label>
              <textarea id="ci-summary" rows="3" placeholder="Brief summary of today's tasks..."></textarea>
            </div>

            <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:16px">
              <button type="button" class="admin-btn admin-btn-ghost admin-btn-small" id="modal-cancel">Cancel</button>
              <button type="submit" class="portal-btn-welcome" id="ci-submit-btn">CHECK IN NOW</button>
            </div>
          </form>
        </div>
      </div>
    `;

    const close = () => { root.innerHTML = ''; };
    $('#modal-close').onclick = close;
    $('#modal-cancel').onclick = close;

    $$('.portal-mode-option').forEach(btn => {
      btn.addEventListener('click', () => {
        $$('.portal-mode-option').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
        selectedMode = btn.dataset.mode;
      });
    });

    $('#checkin-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const sel = $('#ci-project');
      const projectId = sel.value || null;
      const selectedTitle = sel.options[sel.selectedIndex]?.dataset?.title || '';
      const customTitle = $('#ci-custom-project').value.trim();
      const projectTitle = customTitle || selectedTitle || 'General Lab Work';
      const workSummary = $('#ci-summary').value.trim();

      try {
        $('#ci-submit-btn').disabled = true;
        await apiCall('member-portal', 'POST', {
          _action: 'check_in',
          work_mode: selectedMode,
          project_id: projectId,
          project_title: projectTitle,
          work_summary: workSummary,
        });
        close();
        await refreshPortalData();
        renderDashboard();
      } catch (err) {
        const errEl = $('#checkin-err');
        errEl.textContent = err.message;
        errEl.style.display = 'block';
        $('#ci-submit-btn').disabled = false;
      }
    });
  }

  function openCheckOutModal(alsoLogout = false) {
    const active = portalData?.activeCheckIn;
    if (!active) return;

    const elapsedMins = Math.max(1, Math.round((Date.now() - new Date(active.check_in_at).getTime()) / 60000));
    const root = $('#portal-modal-root');
    root.innerHTML = `
      <div class="portal-modal-backdrop">
        <div class="portal-modal">
          <div class="portal-modal-header">
            <h3 style="margin:0;font-family:var(--font-display)">${alsoLogout ? '🚪 Leaving So Soon?' : '✓ Check Out Session'}</h3>
            <button class="portal-modal-close" id="modal-close">&times;</button>
          </div>
          <p style="font-size:13px;color:var(--cin-text-secondary);margin-bottom:16px">
            Session Mode: <strong>${active.work_mode === 'wfh' ? 'Work From Home' : 'In College'}</strong> · Elapsed: <strong>${escapeHtml(formatDuration(elapsedMins))}</strong>
          </p>
          <div id="checkout-err" class="admin-message error" style="display:none"></div>
          <form id="checkout-form">
            <div class="admin-field">
              <label for="co-project">Project Worked On</label>
              <input type="text" id="co-project" value="${escapeHtml(active.project_title || '')}" placeholder="Project or task name">
            </div>
            <div class="admin-field">
              <label for="co-summary">What did you work on? *</label>
              <textarea id="co-summary" rows="4" required placeholder="Describe tasks completed, commits, experiments, or findings...">${escapeHtml(active.work_summary || '')}</textarea>
            </div>
            <div class="admin-field">
              <label for="co-notes">Additional Notes / Blockers (Optional)</label>
              <input type="text" id="co-notes" value="${escapeHtml(active.notes || '')}" placeholder="Any blockers or next steps">
            </div>
            <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:18px;flex-wrap:wrap">
              <button type="button" class="admin-btn admin-btn-ghost admin-btn-small" id="modal-cancel">Cancel</button>
              <button type="submit" class="admin-btn admin-btn-primary admin-btn-small" id="co-submit-btn">
                ${alsoLogout ? 'Check Out &amp; Sign Out' : 'Save &amp; Check Out'}
              </button>
            </div>
          </form>
        </div>
      </div>
    `;

    const close = () => { root.innerHTML = ''; };
    $('#modal-close').onclick = close;
    $('#modal-cancel').onclick = close;

    $('#checkout-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const summary = $('#co-summary').value.trim();
      if (!summary) return;

      try {
        $('#co-submit-btn').disabled = true;
        await apiCall('member-portal', 'POST', {
          _action: 'check_out',
          project_title: $('#co-project').value.trim(),
          work_summary: summary,
          notes: $('#co-notes').value.trim(),
        });
        close();
        if (alsoLogout) {
          await doLogoutOnly();
        } else {
          await refreshPortalData();
          renderDashboard();
        }
      } catch (err) {
        const errEl = $('#checkout-err');
        errEl.textContent = err.message;
        errEl.style.display = 'block';
        $('#co-submit-btn').disabled = false;
      }
    });
  }

  // =========================================================================
  // 5. ATTENDANCE & WORK LOGS SECTION
  // =========================================================================
  function renderAttendanceSection() {
    const main = $('#portal-main');
    const records = portalData?.attendance || [];
    const stats = portalData?.stats || {};

    main.innerHTML = `
      <div class="admin-main-header">
        <div>
          <h1 class="admin-main-title">Attendance &amp; Work Log</h1>
          <p class="admin-main-subtitle">IN/OUT TIME, LOCATION (COLLEGE / WFH) &amp; WORK DETAILS</p>
        </div>
        ${portalData?.activeCheckIn
          ? `<button class="admin-btn admin-btn-primary admin-btn-small" id="att-checkout-btn">✓ Check Out Active Session</button>`
          : `<button class="portal-btn-welcome" id="att-checkin-btn">👋 Welcome — Check In</button>`
        }
      </div>

      <div class="admin-stats-grid" style="margin-bottom:24px">
        <div class="admin-stat-card"><div class="admin-stat-label">TOTAL SESSIONS</div><div class="admin-stat-value accent">${stats.sessionCount || 0}</div></div>
        <div class="admin-stat-card"><div class="admin-stat-label">TOTAL HOURS (90D)</div><div class="admin-stat-value">${escapeHtml(formatShortHours(stats.totalMinutes))}</div></div>
        <div class="admin-stat-card"><div class="admin-stat-label">IN COLLEGE</div><div class="admin-stat-value" style="color:#60A5FA">${escapeHtml(formatShortHours(stats.collegeMinutes))}</div></div>
        <div class="admin-stat-card"><div class="admin-stat-label">WORK FROM HOME</div><div class="admin-stat-value" style="color:#34D399">${escapeHtml(formatShortHours(stats.wfhMinutes))}</div></div>
      </div>

      <div class="portal-cal-card">
        ${records.length ? records.map(r => `
          <div class="wellbeing-day-row" style="margin-bottom:10px;align-items:flex-start">
            <div style="flex:1">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px">
                <span class="portal-badge ${r.work_mode === 'wfh' ? 'wfh' : 'college'}">${r.work_mode === 'wfh' ? 'Work From Home' : 'In College'}</span>
                <strong style="color:var(--cin-text);font-size:14px">${escapeHtml(r.project_title || 'General Lab Work')}</strong>
                <span style="font-family:var(--font-mono);font-size:11px;color:#34D399">${r.check_out_at ? escapeHtml(formatDuration(r.duration_minutes)) : 'Active Session'}</span>
              </div>
              <div style="font-size:13px;color:var(--cin-text-secondary);margin-bottom:4px">${escapeHtml(r.work_summary || 'No work summary added yet.')}</div>
              <div style="font-family:var(--font-mono);font-size:11px;color:var(--cin-text-dim)">
                In: ${formatDateTime(r.check_in_at)} · Out: ${r.check_out_at ? formatDateTime(r.check_out_at) : 'In Progress'}
              </div>
            </div>
            <button class="admin-btn admin-btn-ghost admin-btn-tiny edit-att-btn" data-id="${r.id}">Edit Details</button>
          </div>
        `).join('') : `<div class="admin-empty-state"><h3>No attendance records yet</h3><p>Click "Welcome — Check In" to start logging your lab hours.</p></div>`}
      </div>
    `;

    $('#att-checkin-btn')?.addEventListener('click', openCheckInModal);
    $('#att-checkout-btn')?.addEventListener('click', () => openCheckOutModal(false));

    $$('.edit-att-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const rec = records.find(r => r.id === btn.dataset.id);
        if (rec) openEditAttendanceModal(rec);
      });
    });
  }

  function openEditAttendanceModal(rec) {
    const root = $('#portal-modal-root');
    root.innerHTML = `
      <div class="portal-modal-backdrop">
        <div class="portal-modal">
          <div class="portal-modal-header">
            <h3 style="margin:0;font-family:var(--font-display)">Edit Session Work Details</h3>
            <button class="portal-modal-close" id="modal-close">&times;</button>
          </div>
          <form id="edit-att-form">
            <div class="admin-field">
              <label for="ea-mode">Location Mode</label>
              <select id="ea-mode">
                <option value="college" ${rec.work_mode !== 'wfh' ? 'selected' : ''}>In College (XR Lab)</option>
                <option value="wfh" ${rec.work_mode === 'wfh' ? 'selected' : ''}>Work From Home</option>
              </select>
            </div>
            <div class="admin-field">
              <label for="ea-project">Project</label>
              <input type="text" id="ea-project" value="${escapeHtml(rec.project_title || '')}">
            </div>
            <div class="admin-field">
              <label for="ea-summary">Work Details *</label>
              <textarea id="ea-summary" rows="4" required>${escapeHtml(rec.work_summary || '')}</textarea>
            </div>
            <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:16px">
              <button type="button" class="admin-btn admin-btn-ghost admin-btn-small" id="modal-cancel">Cancel</button>
              <button type="submit" class="admin-btn admin-btn-primary admin-btn-small">Save Changes</button>
            </div>
          </form>
        </div>
      </div>
    `;
    const close = () => { root.innerHTML = ''; };
    $('#modal-close').onclick = close;
    $('#modal-cancel').onclick = close;
    $('#edit-att-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      await apiCall('member-portal', 'POST', {
        _action: 'update_attendance',
        id: rec.id,
        work_mode: $('#ea-mode').value,
        project_title: $('#ea-project').value.trim(),
        work_summary: $('#ea-summary').value.trim(),
      });
      close();
      await refreshPortalData();
      renderAttendanceSection();
    });
  }

  // =========================================================================
  // 6. PROJECTS, EDITABLE DEADLINES CALENDAR & COLLABORATION REQUEST-ACCEPT
  // =========================================================================
  function renderProjectsAndCalendar() {
    const main = $('#portal-main');
    const m = portalData.member;
    const myProjects = portalData.myProjects || [];
    const deadlines = portalData.deadlines || [];
    const collabs = portalData.collaborations || [];
    const incomingPending = collabs.filter(c => c.target_member_id === m.id && c.status === 'pending');
    const outgoing = collabs.filter(c => c.requester_member_id === m.id);

    const year = calDate.getFullYear();
    const month = calDate.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const monthLabel = calDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const todayIso = new Date().toISOString().slice(0, 10);

    const cells = [];
    for (let i = 0; i < firstDay; i++) cells.push(`<div class="portal-cal-day empty"></div>`);
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const dayDeadlines = deadlines.filter(d => d.deadline_date === iso);
      cells.push(`
        <div class="portal-cal-day ${iso === todayIso ? 'today' : ''}" data-date="${iso}">
          <div class="portal-cal-day-num">${day}</div>
          ${dayDeadlines.map(d => `
            <div class="portal-cal-pill ${escapeHtml(d.status)} ${escapeHtml(d.priority)}" data-dl-id="${d.id}" title="${escapeHtml(d.project_title)}: ${escapeHtml(d.title)}">
              ${escapeHtml(d.title)}
            </div>
          `).join('')}
        </div>
      `);
    }

    main.innerHTML = `
      <div class="admin-main-header">
        <div>
          <h1 class="admin-main-title">Projects &amp; Deadlines Calendar</h1>
          <p class="admin-main-subtitle">EDITABLE PROJECT MILESTONES &amp; COLLABORATOR REQUEST-ACCEPT</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="admin-btn admin-btn-secondary admin-btn-small" id="btn-new-deadline">+ Add Deadline</button>
          <button class="admin-btn admin-btn-primary admin-btn-small" onclick="window.portalApp.switchSection('propose-project')">+ Upload Project</button>
        </div>
      </div>

      <div class="portal-cal-layout">
        <!-- Interactive Editable Calendar -->
        <div class="portal-cal-card">
          <div class="portal-cal-header">
            <div>
              <h3 style="margin:0;font-family:var(--font-display);font-size:17px">${escapeHtml(monthLabel)}</h3>
              <span style="font-size:11px;color:var(--cin-text-dim)">Click any date to add a deadline, or click a deadline pill to edit / invite collaborators.</span>
            </div>
            <div style="display:flex;gap:6px">
              <button class="wellbeing-nav-btn" id="cal-prev">‹</button>
              <button class="admin-btn admin-btn-ghost admin-btn-tiny" id="cal-today">Today</button>
              <button class="wellbeing-nav-btn" id="cal-next">›</button>
            </div>
          </div>

          <div class="portal-cal-grid">
            <div class="portal-cal-weekday">SUN</div>
            <div class="portal-cal-weekday">MON</div>
            <div class="portal-cal-weekday">TUE</div>
            <div class="portal-cal-weekday">WED</div>
            <div class="portal-cal-weekday">THU</div>
            <div class="portal-cal-weekday">FRI</div>
            <div class="portal-cal-weekday">SAT</div>
            ${cells.join('')}
          </div>
        </div>

        <!-- Collaboration Request-Accept Panel -->
        <div style="display:flex;flex-direction:column;gap:16px">
          <div class="portal-cal-card">
            <h3 style="margin:0 0 12px;font-family:var(--font-display);font-size:15px">🤝 Collaboration Requests (${incomingPending.length})</h3>
            ${incomingPending.length ? incomingPending.map(c => `
              <div style="padding:12px;border-radius:10px;background:rgba(59,130,246,0.08);border:1px solid rgba(59,130,246,0.25);margin-bottom:10px">
                <div style="font-weight:600;font-size:13px;color:var(--cin-text)">${escapeHtml(c.deadline_title)}</div>
                <div style="font-size:12px;color:var(--cin-accent-bright);margin:2px 0">${escapeHtml(c.project_title)}</div>
                <div style="font-size:11px;color:var(--cin-text-secondary);margin-bottom:8px">
                  From <strong>${escapeHtml(c.requester_name)}</strong> · Proposed date: <strong>${escapeHtml(c.proposed_deadline_date || c.current_deadline_date || '—')}</strong>
                  ${c.message ? `<div style="margin-top:4px;font-style:italic">"${escapeHtml(c.message)}"</div>` : ''}
                </div>
                <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
                  <input type="date" class="admin-input collab-date-input" data-cid="${c.id}" value="${escapeHtml(c.proposed_deadline_date || c.current_deadline_date || '')}" style="padding:5px 8px;font-size:11px;width:auto">
                  <button class="admin-btn admin-btn-primary admin-btn-tiny collab-respond-btn" data-cid="${c.id}" data-decision="accepted">Accept</button>
                  <button class="admin-btn admin-btn-danger admin-btn-tiny collab-respond-btn" data-cid="${c.id}" data-decision="declined">Decline</button>
                </div>
              </div>
            `).join('') : `<p style="font-size:12px;color:var(--cin-text-dim);margin:0">No pending collaboration requests.</p>`}

            ${outgoing.length ? `
              <div style="margin-top:14px;padding-top:12px;border-top:1px solid rgba(255,255,255,0.06)">
                <div style="font-family:var(--font-mono);font-size:10px;color:var(--cin-text-dim);margin-bottom:8px">SENT INVITES</div>
                ${outgoing.slice(0, 5).map(c => `
                  <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;margin-bottom:6px">
                    <span>${escapeHtml(c.target_name)} — ${escapeHtml(c.deadline_title)}</span>
                    <span class="portal-badge ${c.status === 'accepted' ? 'approved' : (c.status === 'declined' ? 'rejected' : 'pending')}">${escapeHtml(c.status)}</span>
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </div>

          <!-- Deadlines List -->
          <div class="portal-cal-card">
            <h3 style="margin:0 0 12px;font-family:var(--font-display);font-size:15px">📌 Scheduled Deadlines</h3>
            ${deadlines.length ? deadlines.map(d => `
              <div class="wellbeing-day-row" style="margin-bottom:8px;cursor:pointer" data-edit-dl="${d.id}">
                <div>
                  <div style="font-weight:600;font-size:13px;color:var(--cin-text)">${escapeHtml(d.title)}</div>
                  <div style="font-size:11px;color:var(--cin-text-dim)">${escapeHtml(d.project_title)} · Due ${escapeHtml(d.deadline_date)}</div>
                  ${d.collaborators?.length ? `<div style="font-size:10px;color:#60A5FA;margin-top:2px">Collaborators: ${d.collaborators.map(c => `${escapeHtml(c.target_name)} (${escapeHtml(c.status)})`).join(', ')}</div>` : ''}
                </div>
                <span class="portal-badge ${d.status === 'completed' ? 'approved' : 'college'}">${escapeHtml(d.status)}</span>
              </div>
            `).join('') : `<p style="font-size:12px;color:var(--cin-text-dim);margin:0">No deadlines yet.</p>`}
          </div>
        </div>
      </div>

      <!-- Member's Projects & Approval Status -->
      <div class="portal-cal-card" style="margin-top:24px">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
          <h3 style="margin:0;font-family:var(--font-display);font-size:16px">My Projects &amp; Submitted Proposals</h3>
          <button class="admin-btn admin-btn-primary admin-btn-tiny" onclick="window.portalApp.switchSection('propose-project')">+ New Project Proposal</button>
        </div>
        ${myProjects.length ? myProjects.map(p => `
          <div class="wellbeing-day-row" style="margin-bottom:10px;align-items:flex-start">
            <div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <strong style="font-size:14px;color:var(--cin-text)">${escapeHtml(p.title)}</strong>
                <span class="portal-badge ${escapeHtml(p.approval_status || 'approved')}">${escapeHtml(p.approval_status || 'approved')}</span>
                <span class="portal-badge college">${escapeHtml(p.status)}</span>
              </div>
              <div style="font-size:12px;color:var(--cin-text-secondary);margin-top:4px">${escapeHtml(p.short_description || '')}</div>
              ${p.concept_document_url ? `<div style="font-size:11px;margin-top:4px"><a href="${escapeHtml(p.concept_document_url)}" target="_blank" rel="noopener" style="color:var(--cin-accent-bright)">📄 Concept Document / White Paper ↗</a></div>` : ''}
              ${p.review_notes ? `<div style="font-size:11px;color:#fcd34d;margin-top:4px">Admin note: ${escapeHtml(p.review_notes)}</div>` : ''}
            </div>
            ${p.published ? `<a href="project-detail.html?slug=${encodeURIComponent(p.slug)}" target="_blank" class="admin-btn admin-btn-ghost admin-btn-tiny">View Live ↗</a>` : ''}
          </div>
        `).join('') : `<p style="color:var(--cin-text-dim);font-size:13px">You haven't proposed or joined any projects yet.</p>`}
      </div>
    `;

    $('#cal-prev').onclick = () => { calDate.setMonth(calDate.getMonth() - 1); renderProjectsAndCalendar(); };
    $('#cal-next').onclick = () => { calDate.setMonth(calDate.getMonth() + 1); renderProjectsAndCalendar(); };
    $('#cal-today').onclick = () => { calDate = new Date(); renderProjectsAndCalendar(); };
    $('#btn-new-deadline').onclick = () => openDeadlineModal(null, todayIso);

    $$('.portal-cal-day:not(.empty)').forEach(cell => {
      cell.addEventListener('click', (e) => {
        const pill = e.target.closest('.portal-cal-pill');
        if (pill) {
          const dl = deadlines.find(d => d.id === pill.dataset.dlId);
          if (dl) openDeadlineModal(dl);
          return;
        }
        openDeadlineModal(null, cell.dataset.date);
      });
    });

    $$('[data-edit-dl]').forEach(row => {
      row.addEventListener('click', () => {
        const dl = deadlines.find(d => d.id === row.dataset.editDl);
        if (dl) openDeadlineModal(dl);
      });
    });

    $$('.collab-respond-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const cid = btn.dataset.cid;
        const decision = btn.dataset.decision;
        const dateInput = $(`.collab-date-input[data-cid="${cid}"]`);
        btn.disabled = true;
        try {
          await apiCall('member-portal', 'POST', {
            _action: 'respond_collaboration',
            collaboration_id: cid,
            decision,
            proposed_deadline_date: dateInput?.value || undefined,
          });
          await refreshPortalData();
          renderProjectsAndCalendar();
        } catch (err) {
          alert(err.message);
          btn.disabled = false;
        }
      });
    });
  }

  function openDeadlineModal(existing = null, defaultDate = '') {
    const isEdit = !!existing;
    const projects = [...(portalData?.myProjects || []), ...(portalData?.publishedProjects || [])];
    const teammates = portalData?.teammates || [];
    const root = $('#portal-modal-root');

    root.innerHTML = `
      <div class="portal-modal-backdrop">
        <div class="portal-modal">
          <div class="portal-modal-header">
            <h3 style="margin:0;font-family:var(--font-display)">${isEdit ? 'Edit Project Deadline' : 'Set Project Deadline'}</h3>
            <button class="portal-modal-close" id="modal-close">&times;</button>
          </div>
          <div id="dl-err" class="admin-message error" style="display:none"></div>
          <form id="deadline-form">
            <div class="admin-field">
              <label for="dl-project-select">Project *</label>
              <select id="dl-project-select">
                <option value="">Custom Project...</option>
                ${projects.map(p => `<option value="${p.id}" data-title="${escapeHtml(p.title)}" ${existing?.project_id === p.id ? 'selected' : ''}>${escapeHtml(p.title)}</option>`).join('')}
              </select>
            </div>
            <div class="admin-field">
              <label for="dl-project-title">Project Name *</label>
              <input type="text" id="dl-project-title" required value="${escapeHtml(existing?.project_title || '')}" placeholder="Project title">
            </div>
            <div class="admin-field">
              <label for="dl-title">Milestone / Deadline Title *</label>
              <input type="text" id="dl-title" required value="${escapeHtml(existing?.title || '')}" placeholder="e.g., Alpha VR Build Review">
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
              <div class="admin-field">
                <label for="dl-date">Deadline Date *</label>
                <input type="date" id="dl-date" required value="${escapeHtml(existing?.deadline_date || defaultDate)}">
              </div>
              <div class="admin-field">
                <label for="dl-priority">Priority</label>
                <select id="dl-priority">
                  <option value="low" ${existing?.priority === 'low' ? 'selected' : ''}>Low</option>
                  <option value="medium" ${(!existing || existing.priority === 'medium') ? 'selected' : ''}>Medium</option>
                  <option value="high" ${existing?.priority === 'high' ? 'selected' : ''}>High</option>
                  <option value="critical" ${existing?.priority === 'critical' ? 'selected' : ''}>Critical</option>
                </select>
              </div>
            </div>
            ${isEdit ? `
              <div class="admin-field">
                <label for="dl-status">Status</label>
                <select id="dl-status">
                  <option value="upcoming" ${existing.status === 'upcoming' ? 'selected' : ''}>Upcoming</option>
                  <option value="in_progress" ${existing.status === 'in_progress' ? 'selected' : ''}>In Progress</option>
                  <option value="completed" ${existing.status === 'completed' ? 'selected' : ''}>Completed</option>
                  <option value="missed" ${existing.status === 'missed' ? 'selected' : ''}>Missed</option>
                </select>
              </div>
            ` : ''}
            <div class="admin-field">
              <label for="dl-desc">Notes / Deliverables</label>
              <textarea id="dl-desc" rows="2" placeholder="Optional details...">${escapeHtml(existing?.description || '')}</textarea>
            </div>
            <div style="display:flex;gap:10px;justify-content:space-between;align-items:center;margin-top:16px;flex-wrap:wrap">
              ${isEdit && existing.is_owner ? `<button type="button" class="admin-btn admin-btn-danger admin-btn-tiny" id="dl-delete-btn">Delete</button>` : '<span></span>'}
              <div style="display:flex;gap:8px">
                <button type="button" class="admin-btn admin-btn-ghost admin-btn-small" id="modal-cancel">Cancel</button>
                <button type="submit" class="admin-btn admin-btn-primary admin-btn-small">${isEdit ? 'Update Deadline' : 'Save Deadline'}</button>
              </div>
            </div>
          </form>

          ${isEdit ? `
            <div style="margin-top:20px;padding-top:16px;border-top:1px solid rgba(255,255,255,0.08)">
              <h4 style="margin:0 0 10px;font-size:13px;color:var(--cin-accent-bright)">🤝 Collaborate on this Deadline</h4>
              ${existing.collaborators?.length ? `
                <div style="margin-bottom:10px;font-size:12px;color:var(--cin-text-secondary)">
                  ${existing.collaborators.map(c => `<span class="portal-badge ${c.status === 'accepted' ? 'approved' : (c.status === 'declined' ? 'rejected' : 'pending')}" style="margin-right:6px">${escapeHtml(c.target_name)}: ${escapeHtml(c.status)}</span>`).join('')}
                </div>
              ` : ''}
              <form id="collab-invite-form" style="display:grid;grid-template-columns:1fr auto;gap:8px;align-items:end">
                <div class="admin-field" style="margin:0">
                  <label for="collab-target">Invite Lab Member</label>
                  <select id="collab-target">
                    <option value="">— Select Member —</option>
                    ${teammates.map(t => `<option value="${t.id}">${escapeHtml(t.full_name)} (${escapeHtml(t.member_code || t.role)})</option>`).join('')}
                  </select>
                </div>
                <button type="submit" class="admin-btn admin-btn-secondary admin-btn-small">Send Request</button>
              </form>
            </div>
          ` : ''}
        </div>
      </div>
    `;

    const close = () => { root.innerHTML = ''; };
    $('#modal-close').onclick = close;
    $('#modal-cancel').onclick = close;

    const projSelect = $('#dl-project-select');
    projSelect.addEventListener('change', () => {
      const opt = projSelect.options[projSelect.selectedIndex];
      if (opt?.dataset?.title) $('#dl-project-title').value = opt.dataset.title;
    });

    $('#deadline-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await apiCall('member-portal', 'POST', {
          _action: isEdit ? 'update_deadline' : 'create_deadline',
          id: existing?.id,
          project_id: projSelect.value || null,
          project_title: $('#dl-project-title').value.trim(),
          title: $('#dl-title').value.trim(),
          deadline_date: $('#dl-date').value,
          priority: $('#dl-priority').value,
          status: $('#dl-status')?.value || 'upcoming',
          description: $('#dl-desc').value.trim(),
        });
        close();
        await refreshPortalData();
        renderProjectsAndCalendar();
      } catch (err) {
        const el = $('#dl-err');
        el.textContent = err.message;
        el.style.display = 'block';
      }
    });

    $('#dl-delete-btn')?.addEventListener('click', async () => {
      if (!confirm('Delete this deadline?')) return;
      await apiCall('member-portal', 'POST', { _action: 'delete_deadline', id: existing.id });
      close();
      await refreshPortalData();
      renderProjectsAndCalendar();
    });

    $('#collab-invite-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const targetId = $('#collab-target').value;
      if (!targetId) return;
      try {
        await apiCall('member-portal', 'POST', {
          _action: 'request_collaboration',
          deadline_id: existing.id,
          target_member_id: targetId,
          proposed_deadline_date: $('#dl-date').value,
        });
        close();
        await refreshPortalData();
        renderProjectsAndCalendar();
      } catch (err) {
        const el = $('#dl-err');
        el.textContent = err.message;
        el.style.display = 'block';
      }
    });
  }

  // =========================================================================
  // 7. UPLOAD / PROPOSE PROJECT (SENT TO XR ADMIN FOR APPROVAL)
  // =========================================================================
  function renderProposeProjectForm() {
    const main = $('#portal-main');
    const m = portalData?.member || {};

    main.innerHTML = `
      <div class="admin-main-header">
        <div>
          <h1 class="admin-main-title">Propose / Upload Project</h1>
          <p class="admin-main-subtitle">SUBMIT PROJECT DETAILS &amp; CONCEPT DOCUMENT FOR XR ADMIN VERIFICATION</p>
        </div>
        <button class="admin-btn admin-btn-ghost admin-btn-small" onclick="window.portalApp.switchSection('projects')">← Back</button>
      </div>

      <form id="propose-project-form" class="admin-form">
        <div id="pp-msg" class="admin-message" style="display:none"></div>

        <div class="admin-form-section">
          <h3 class="admin-form-heading">Basic Information</h3>
          <div class="admin-form-grid">
            <div class="admin-field full">
              <label class="admin-label">Project Title *</label>
              <input type="text" class="admin-input" name="title" required maxlength="200" placeholder="e.g., Spatial Digital Twin Lab">
            </div>
            <div class="admin-field">
              <label class="admin-label">Project Type *</label>
              <select class="admin-input" name="project_type" id="pp-type-select">
                <option value="experiential">Experiential / Simulation Based</option>
                <option value="individual" selected>Individual</option>
                <option value="group">Group</option>
                <option value="outsourcing">Outsourcing</option>
              </select>
            </div>
            <div class="admin-field">
              <label class="admin-label">Research Division</label>
              <select class="admin-input" name="research_division">
                <option value="">— Select Division —</option>
                <option value="Engineering">Engineering</option>
                <option value="Placements">Placements</option>
                <option value="Healthcare">Healthcare</option>
                <option value="Tourism & Culture">Tourism &amp; Culture</option>
                <option value="Entertainment">Entertainment</option>
                <option value="Building & Infrastructure">Building &amp; Infrastructure</option>
              </select>
            </div>
            <div class="admin-field">
              <label class="admin-label">Status</label>
              <select class="admin-input" name="status">
                <option value="concept" selected>Concept</option>
                <option value="ongoing">Ongoing</option>
                <option value="prototype">Prototype</option>
                <option value="completed">Completed</option>
              </select>
            </div>
            <div class="admin-field">
              <label class="admin-label">Year</label>
              <input type="number" class="admin-input" name="year" min="2020" max="2100" value="${new Date().getFullYear()}">
            </div>
          </div>
        </div>

        <div class="admin-form-section">
          <h3 class="admin-form-heading">Descriptions &amp; Scope</h3>
          <div class="admin-form-grid">
            <div class="admin-field full">
              <label class="admin-label">Short Description</label>
              <input type="text" class="admin-input" name="short_description" maxlength="500" placeholder="Brief summary shown on cards">
            </div>
            <div class="admin-field full">
              <label class="admin-label">Full Description</label>
              <textarea class="admin-input admin-textarea" name="description" maxlength="20000" placeholder="Detailed overview of your XR project..."></textarea>
            </div>
            <div class="admin-field full">
              <label class="admin-label">Objectives</label>
              <textarea class="admin-input admin-textarea" name="objectives" maxlength="5000" placeholder="Key objectives..."></textarea>
            </div>
            <div class="admin-field full">
              <label class="admin-label">Expected Outcome</label>
              <textarea class="admin-input admin-textarea" name="expected_outcome" maxlength="5000" placeholder="Expected outcomes..."></textarea>
            </div>
          </div>
        </div>

        <div class="admin-form-section">
          <h3 class="admin-form-heading">Team, Technologies &amp; Tags</h3>
          <div class="admin-form-grid">
            <div class="admin-field full">
              <label class="admin-label">Team Members (comma-separated)</label>
              <input type="text" class="admin-input" name="team_members" value="${escapeHtml(m.full_name || '')}">
            </div>
            <div class="admin-field">
              <label class="admin-label">Mentor / Faculty</label>
              <input type="text" class="admin-input" name="mentor" placeholder="Faculty guide name">
            </div>
            <div class="admin-field">
              <label class="admin-label">Student Researcher Name</label>
              <input type="text" class="admin-input" name="student_name" value="${escapeHtml(m.full_name || '')}">
            </div>
            <div class="admin-field full">
              <label class="admin-label">Technologies (comma-separated)</label>
              <input type="text" class="admin-input" name="technologies" placeholder="Unity 3D, Unreal Engine 5, WebXR, Three.js">
            </div>
            <div class="admin-field full">
              <label class="admin-label">Tags (comma-separated)</label>
              <input type="text" class="admin-input" name="tags" placeholder="VR, Simulation, Spatial Computing">
            </div>
          </div>
        </div>

        <div class="admin-form-section">
          <h3 class="admin-form-heading">Resource URLs &amp; Concept Document / White Paper</h3>
          <p style="font-size:12px;color:var(--cin-text-dim);margin-bottom:16px">External HTTPS links (Google Drive, GitHub, YouTube, etc.).</p>
          <div class="admin-form-grid">
            <div class="admin-field full" style="background:rgba(59,130,246,0.06);border:1px solid rgba(59,130,246,0.25);padding:12px;border-radius:8px">
              <label class="admin-label" style="color:var(--cin-accent-bright)">Concept Document / White Paper Link *</label>
              <input type="url" class="admin-input" name="concept_document_url" placeholder="https://drive.google.com/... or white paper PDF link">
            </div>
            <div class="admin-field">
              <label class="admin-label">Concept / Cover Image URL</label>
              <input type="url" class="admin-input" name="concept_image_url" placeholder="https://...">
            </div>
            <div class="admin-field">
              <label class="admin-label">WebGL Build URL</label>
              <input type="url" class="admin-input" name="webgl_url" placeholder="https://...">
            </div>
            <div class="admin-field">
              <label class="admin-label">Demo Video URL</label>
              <input type="url" class="admin-input" name="demo_video_url" placeholder="https://youtube.com/...">
            </div>
            <div class="admin-field">
              <label class="admin-label">GitHub URL</label>
              <input type="url" class="admin-input" name="github_url" placeholder="https://github.com/...">
            </div>
            <div class="admin-field">
              <label class="admin-label">Documentation URL</label>
              <input type="url" class="admin-input" name="documentation_url" placeholder="https://...">
            </div>
            <div class="admin-field">
              <label class="admin-label">Report URL</label>
              <input type="url" class="admin-input" name="report_url" placeholder="https://drive.google.com/...">
            </div>
            <div class="admin-field full">
              <label class="admin-label">Additional Resource URL</label>
              <input type="url" class="admin-input" name="additional_resource_url" placeholder="https://...">
            </div>
          </div>
        </div>

        <div class="admin-form-actions">
          <button type="submit" class="admin-btn admin-btn-primary" id="pp-submit-btn">SUBMIT FOR ADMIN APPROVAL</button>
        </div>
      </form>
    `;

    $('#propose-project-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = $('#pp-msg');
      msg.style.display = 'none';

      const fd = new FormData(e.target);
      const payload = { _action: 'propose_project' };
      for (const [k, v] of fd.entries()) payload[k] = v;

      payload.technologies = payload.technologies ? payload.technologies.split(',').map(s => s.trim()).filter(Boolean) : [];
      payload.tags = payload.tags ? payload.tags.split(',').map(s => s.trim()).filter(Boolean) : [];
      payload.team_members = payload.team_members ? payload.team_members.split(',').map(s => s.trim()).filter(Boolean) : [];
      payload.year = payload.year ? parseInt(payload.year, 10) : null;

      const btn = $('#pp-submit-btn');
      btn.disabled = true;
      btn.textContent = 'SUBMITTING...';

      try {
        const res = await apiCall('member-portal', 'POST', payload);
        msg.className = 'admin-message success';
        msg.textContent = res.message || 'Project submitted for Admin approval!';
        msg.style.display = 'block';
        await refreshPortalData();
        setTimeout(() => switchSection('projects'), 1400);
      } catch (err) {
        msg.className = 'admin-message error';
        msg.textContent = err.message;
        msg.style.display = 'block';
      } finally {
        btn.disabled = false;
        btn.textContent = 'SUBMIT FOR ADMIN APPROVAL';
      }
    });
  }

  // =========================================================================
  // 8. LEARNING HUB
  // =========================================================================
  async function renderLearningSection() {
    const main = $('#portal-main');
    main.innerHTML = `
      <div class="admin-main-header">
        <div>
          <h1 class="admin-main-title">Lab Learning Hub</h1>
          <p class="admin-main-subtitle">CURATED XR TUTORIALS, GUIDES &amp; TRACKS</p>
        </div>
        <a href="learn.html" target="_blank" class="admin-btn admin-btn-secondary admin-btn-small">Open Full Learn Page ↗</a>
      </div>
      <div id="portal-learning-grid" style="display:grid;grid-template-columns:repeat(auto-fill, minmax(280px, 1fr));gap:16px">
        <div style="text-align:center;padding:40px"><div class="admin-spinner" style="margin:0 auto"></div></div>
      </div>
    `;

    try {
      if (!learningCourses) {
        const data = await apiCall('courses-public');
        learningCourses = data.tutorials || data.courses || [];
      }
      const grid = $('#portal-learning-grid');
      if (!learningCourses.length) {
        grid.innerHTML = `<div class="admin-empty-state"><h3>No tutorials published yet</h3></div>`;
        return;
      }
      grid.innerHTML = learningCourses.map(c => `
        <div class="portal-cal-card" style="display:flex;flex-direction:column;justify-content:space-between;gap:12px">
          <div>
            <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:8px">
              <span class="portal-badge college">${escapeHtml(c.category || 'XR')}</span>
              <span class="portal-badge wfh">${escapeHtml(c.difficulty || 'Beginner')}</span>
            </div>
            <h3 style="margin:0 0 6px;font-family:var(--font-display);font-size:16px;color:var(--cin-text)">${escapeHtml(c.title)}</h3>
            <p style="font-size:13px;color:var(--cin-text-secondary);line-height:1.5;margin:0">${escapeHtml(c.short_description || c.description || '')}</p>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;padding-top:10px;border-top:1px solid rgba(255,255,255,0.06)">
            <span style="font-size:11px;color:var(--cin-text-dim)">${escapeHtml(c.estimated_duration || 'Self-paced')}</span>
            <a href="course-detail.html?slug=${encodeURIComponent(c.slug)}" target="_blank" class="admin-btn admin-btn-primary admin-btn-tiny">Open Tutorial ↗</a>
          </div>
        </div>
      `).join('');
    } catch (err) {
      $('#portal-learning-grid').innerHTML = `<div class="admin-message error">${escapeHtml(err.message)}</div>`;
    }
  }

  // =========================================================================
  // 9. FULL PROFILE EDITOR (SYNCED TO ABOUT PAGE TEAM SECTION)
  // =========================================================================
  function renderProfileEditor() {
    const main = $('#portal-main');
    const m = portalData?.member || {};

    main.innerHTML = `
      <div class="admin-main-header">
        <div>
          <h1 class="admin-main-title">My Public Lab Profile</h1>
          <p class="admin-main-subtitle">EDITS SYNC DIRECTLY TO "WHO WE ARE → LAB MEMBERS &amp; RESEARCHERS"</p>
        </div>
        <a href="index.html#team" target="_blank" class="admin-btn admin-btn-secondary admin-btn-small">Preview on Team Section ↗</a>
      </div>

      <div id="prof-msg" class="admin-message" style="display:none"></div>

      <form id="portal-profile-form" class="admin-form">
        <div class="admin-form-section">
          <h3 class="admin-form-heading">Identity &amp; Academic Details</h3>
          <div class="admin-form-grid">
            <div class="admin-field">
              <label>Member ID (Assigned by Admin)</label>
              <input type="text" class="admin-input" value="${escapeHtml(m.member_code || '—')}" disabled style="opacity:0.7">
            </div>
            <div class="admin-field">
              <label>Email Address</label>
              <input type="email" class="admin-input" value="${escapeHtml(m.email || '')}" disabled style="opacity:0.7">
            </div>
            <div class="admin-field">
              <label for="pf-name">Full Name *</label>
              <input type="text" id="pf-name" required value="${escapeHtml(m.full_name || '')}">
            </div>
            <div class="admin-field">
              <label for="pf-role">Lab Role *</label>
              <input type="text" id="pf-role" required value="${escapeHtml(m.role || 'Member')}">
            </div>
            <div class="admin-field">
              <label for="pf-phone">Phone Number</label>
              <input type="tel" id="pf-phone" value="${escapeHtml(m.phone || '')}" placeholder="+91 ...">
            </div>
            <div class="admin-field">
              <label for="pf-dept">Department</label>
              <input type="text" id="pf-dept" value="${escapeHtml(m.department || '')}" placeholder="e.g., CSE / AI & ML / ECE">
            </div>
            <div class="admin-field">
              <label for="pf-roll">Roll No / Employee ID</label>
              <input type="text" id="pf-roll" value="${escapeHtml(m.roll_or_emp_id || '')}">
            </div>
            <div class="admin-field" style="display:flex;align-items:center;padding-top:22px">
              <label class="admin-toggle">
                <input type="checkbox" id="pf-show-email" ${m.show_email_publicly ? 'checked' : ''}>
                <span>Show my email publicly on Team page</span>
              </label>
            </div>
            <div class="admin-field full">
              <label for="pf-tagline">Tagline / Specializations (separated by • or commas)</label>
              <input type="text" id="pf-tagline" value="${escapeHtml(m.tagline || '')}" placeholder="Unity Developer • Spatial Audio • WebXR">
            </div>
            <div class="admin-field full">
              <label for="pf-about">About / Biography</label>
              <textarea id="pf-about" rows="4" placeholder="Your research interests, skills, and lab contributions...">${escapeHtml(m.about || '')}</textarea>
            </div>
          </div>
        </div>

        <div class="admin-form-section">
          <h3 class="admin-form-heading">3D Avatar, Portrait &amp; Portfolio Links</h3>
          <div class="admin-form-grid">
            <div class="admin-field">
              <label for="pf-model-url">3D Model URL (.glb / Google Drive)</label>
              <input type="url" id="pf-model-url" value="${escapeHtml(m.model_url || '')}" placeholder="https://...">
              <div id="pf-model-preview" class="admin-media-preview-box"></div>
            </div>
            <div class="admin-field">
              <label for="pf-img-url">Portrait Photo URL (or Google Drive)</label>
              <input type="url" id="pf-img-url" value="${escapeHtml(m.fallback_image_url || '')}" placeholder="https://...">
              <div id="pf-img-preview" class="admin-media-preview-box"></div>
            </div>
            <div class="admin-field full">
              <label for="pf-public-url">Public Portfolio / LinkedIn / GitHub URL</label>
              <input type="url" id="pf-public-url" value="${escapeHtml(m.public_profile_url || '')}" placeholder="https://linkedin.com/in/...">
            </div>
          </div>
        </div>

        <div class="admin-form-actions">
          <button type="submit" class="admin-btn admin-btn-primary" id="pf-submit-btn">SAVE &amp; PUBLISH PROFILE</button>
        </div>
      </form>
    `;

    const modelInput = $('#pf-model-url');
    const modelBox = $('#pf-model-preview');
    if (modelInput && modelBox) {
      if (modelInput.value) window.XRMedia?.renderLivePreview(modelBox, modelInput.value, 'model');
      modelInput.addEventListener('input', () => window.XRMedia?.renderLivePreview(modelBox, modelInput.value, 'model'));
    }

    const imgInput = $('#pf-img-url');
    const imgBox = $('#pf-img-preview');
    if (imgInput && imgBox) {
      if (imgInput.value) window.XRMedia?.renderLivePreview(imgBox, imgInput.value, 'image');
      imgInput.addEventListener('input', () => window.XRMedia?.renderLivePreview(imgBox, imgInput.value, 'image'));
    }

    $('#portal-profile-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = $('#prof-msg');
      msg.style.display = 'none';
      const btn = $('#pf-submit-btn');
      btn.disabled = true;
      btn.textContent = 'SAVING...';

      try {
        const res = await apiCall('member-portal', 'POST', {
          _action: 'update_profile',
          full_name: $('#pf-name').value.trim(),
          role: $('#pf-role').value.trim(),
          phone: $('#pf-phone').value.trim(),
          department: $('#pf-dept').value.trim(),
          roll_or_emp_id: $('#pf-roll').value.trim(),
          tagline: $('#pf-tagline').value.trim(),
          about: $('#pf-about').value.trim(),
          model_url: $('#pf-model-url').value.trim(),
          fallback_image_url: $('#pf-img-url').value.trim(),
          public_profile_url: $('#pf-public-url').value.trim(),
          show_email_publicly: $('#pf-show-email').checked,
        });
        portalData.member = res.member;
        updateMemberChip();
        msg.className = 'admin-message success';
        msg.textContent = res.message || 'Profile updated!';
        msg.style.display = 'block';
      } catch (err) {
        msg.className = 'admin-message error';
        msg.textContent = err.message;
        msg.style.display = 'block';
      } finally {
        btn.disabled = false;
        btn.textContent = 'SAVE & PUBLISH PROFILE';
      }
    });
  }

  // =========================================================================
  // 10. SECURITY: ADMIN-APPROVED PASSWORD CHANGE + LOGIN/LOGOUT LOGS
  // =========================================================================
  async function renderSecuritySection() {
    const main = $('#portal-main');
    const logs = portalData?.activityLogs || [];

    let latestRequest = portalData?.passwordRequest || null;
    try {
      const authRes = await apiCall('member-auth');
      if (authRes && 'passwordRequest' in authRes) {
        latestRequest = authRes.passwordRequest;
        if (portalData) portalData.passwordRequest = latestRequest;
      }
    } catch (_) {}

    function renderRequestBanner(req) {
      if (!req) return '';
      if (req.status === 'pending') {
        return `
          <div style="padding:14px 16px;margin-bottom:16px;background:rgba(245,158,11,0.10);border:1px solid rgba(245,158,11,0.35);color:#fcd34d;font-size:13px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
            <div>
              <strong>⏳ Password Change Pending Admin Approval</strong>
              <div style="font-size:12px;color:var(--cin-text-secondary);margin-top:3px">
                Submitted ${formatDateTime(req.created_at)}${req.reason ? ` · Note: ${escapeHtml(req.reason)}` : ''}. Your new password will take effect once approved by the XR Lab Admin.
              </div>
            </div>
            <button type="button" class="admin-btn admin-btn-ghost admin-btn-tiny" id="mpwd-withdraw-btn">Withdraw Request</button>
          </div>
        `;
      }
      if (req.status === 'approved') {
        return `
          <div class="admin-message success" style="display:block;margin-bottom:16px">
            ✓ Your latest password change request was approved by ${escapeHtml(req.reviewed_by || 'Admin')} on ${formatDateTime(req.reviewed_at)}.
          </div>
        `;
      }
      if (req.status === 'rejected') {
        return `
          <div class="admin-message error" style="display:block;margin-bottom:16px">
            ✕ Your previous password change request was declined by ${escapeHtml(req.reviewed_by || 'Admin')}${req.review_notes ? `: ${escapeHtml(req.review_notes)}` : '.'}
          </div>
        `;
      }
      return '';
    }

    main.innerHTML = `
      <div class="admin-main-header">
        <div>
          <h1 class="admin-main-title">Security &amp; Activity Logs</h1>
          <p class="admin-main-subtitle">ADMIN-APPROVED PASSWORD CHANGE &amp; LOGIN/LOGOUT HISTORY</p>
        </div>
      </div>

      <div class="admin-security-grid">
        <div class="admin-security-card" style="grid-column: 1 / -1">
          <h3>🔐 Change Account Password (Admin Approval)</h3>
          <p style="font-size:13px;color:var(--cin-text-secondary);margin-bottom:16px">
            Verify your current password and submit a new password for approval by the XR Lab Administrator. No email OTP is required.
          </p>

          <div id="mpwd-status-banner">${renderRequestBanner(latestRequest)}</div>

          <div id="mpwd-step-1">
            <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(220px, 1fr));gap:14px;margin-bottom:14px">
              <div class="admin-field">
                <label for="mpwd-current">Current Password</label>
                <input type="password" id="mpwd-current" placeholder="Current password">
              </div>
              <div class="admin-field">
                <label for="mpwd-new">New Password (min 8 chars)</label>
                <input type="password" id="mpwd-new" placeholder="New password">
              </div>
              <div class="admin-field">
                <label for="mpwd-confirm">Confirm New Password</label>
                <input type="password" id="mpwd-confirm" placeholder="Confirm password">
              </div>
              <div class="admin-field">
                <label for="mpwd-reason">Reason / Note for Admin (optional)</label>
                <input type="text" id="mpwd-reason" maxlength="200" placeholder="e.g. Replacing temporary password">
              </div>
            </div>
            <div id="mpwd-err" class="admin-message error" style="display:none;margin-bottom:12px"></div>
            <div id="mpwd-ok" class="admin-message success" style="display:none;margin-bottom:12px"></div>
            <button type="button" class="admin-btn admin-btn-primary admin-btn-small" id="mpwd-req-btn">SUBMIT FOR ADMIN APPROVAL</button>
          </div>
        </div>

        <div class="admin-security-card" style="grid-column: 1 / -1">
          <h3>📜 Login / Logout &amp; Account Activity Logs</h3>
          <div class="admin-log-list">
            ${logs.length ? logs.map(l => `
              <div class="admin-log-item">
                <span class="log-status ${l.success ? 'success' : 'failure'}"></span>
                <span class="log-action">${escapeHtml(l.action)}</span>
                <span style="font-size:11px;color:var(--cin-text-dim)">${escapeHtml(l.ip_address || '')} ${l.details && Object.keys(l.details).length ? `· ${escapeHtml(JSON.stringify(l.details).slice(0, 70))}` : ''}</span>
                <span class="log-time">${formatDateTime(l.created_at)}</span>
              </div>
            `).join('') : `<p style="color:var(--cin-text-dim);font-size:13px">No activity recorded yet.</p>`}
          </div>
        </div>
      </div>
    `;

    function bindWithdraw() {
      const wBtn = $('#mpwd-withdraw-btn');
      if (!wBtn) return;
      wBtn.addEventListener('click', async () => {
        wBtn.disabled = true;
        try {
          await apiCall('member-auth', 'POST', { action: 'cancel_password_request' });
          if (portalData) portalData.passwordRequest = null;
          $('#mpwd-status-banner').innerHTML = '';
          const okEl = $('#mpwd-ok');
          okEl.textContent = 'Pending password request withdrawn.';
          okEl.style.display = 'block';
        } catch (err) {
          const errEl = $('#mpwd-err');
          errEl.textContent = err.message;
          errEl.style.display = 'block';
          wBtn.disabled = false;
        }
      });
    }
    bindWithdraw();

    $('#mpwd-req-btn').addEventListener('click', async () => {
      const cur = $('#mpwd-current').value;
      const np = $('#mpwd-new').value;
      const cp = $('#mpwd-confirm').value;
      const reason = $('#mpwd-reason').value.trim();
      const errEl = $('#mpwd-err');
      const okEl = $('#mpwd-ok');
      errEl.style.display = 'none';
      okEl.style.display = 'none';

      if (!cur) { errEl.textContent = 'Enter your current password'; errEl.style.display = 'block'; return; }
      if (np.length < 8) { errEl.textContent = 'New password must be at least 8 characters'; errEl.style.display = 'block'; return; }
      if (np !== cp) { errEl.textContent = 'Passwords do not match'; errEl.style.display = 'block'; return; }

      const btn = $('#mpwd-req-btn');
      btn.disabled = true;
      btn.textContent = 'SUBMITTING REQUEST...';
      try {
        const res = await apiCall('member-auth', 'POST', {
          action: 'request_password_change',
          currentPassword: cur,
          newPassword: np,
          reason,
        });
        if (portalData) portalData.passwordRequest = res.request;
        $('#mpwd-status-banner').innerHTML = renderRequestBanner(res.request);
        bindWithdraw();
        $('#mpwd-current').value = '';
        $('#mpwd-new').value = '';
        $('#mpwd-confirm').value = '';
        $('#mpwd-reason').value = '';
        okEl.textContent = '✓ Password change request submitted for Admin approval!';
        okEl.style.display = 'block';
      } catch (err) {
        errEl.textContent = err.message;
        errEl.style.display = 'block';
      } finally {
        btn.disabled = false;
        btn.textContent = 'SUBMIT FOR ADMIN APPROVAL';
      }
    });
  }

  window.portalApp = {
    switchSection,
  };

  document.addEventListener('DOMContentLoaded', () => {
    initLoginForm();
    initNavigation();
    checkSession();
  });
})();
