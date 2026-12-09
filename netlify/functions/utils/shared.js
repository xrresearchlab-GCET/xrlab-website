/**
 * XR Research Lab — Shared Utilities for Netlify Functions
 * Database client, auth helpers, rate limiting, validation
 */

const { createClient } = require('@supabase/supabase-js');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const cookie = require('cookie');

// ============================================
// Supabase Client (Service Role — server-side only)
// ============================================
let _supabase = null;
function getSupabase() {
  if (!_supabase) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
    if (!url || !key) {
      throw new Error('Supabase environment variables missing: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY or SUPABASE_ANON_KEY must be configured');
    }
    _supabase = createClient(url, key, {
      auth: { persistSession: false },
    });
  }
  return _supabase;
}

// ============================================
// CORS & Response Helpers
// ============================================
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': process.env.URL || '*',
  'Access-Control-Allow-Headers': 'Content-Type, X-CSRF-Token',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Credentials': 'true',
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
};

function respond(statusCode, body, extraHeaders = {}) {
  return {
    statusCode,
    headers: { ...CORS_HEADERS, ...extraHeaders },
    body: JSON.stringify(body),
  };
}

function respondError(statusCode, message) {
  return respond(statusCode, { error: message });
}

function handleOptions() {
  return { statusCode: 204, headers: CORS_HEADERS, body: '' };
}

// ============================================
// Session Management
// ============================================
const SESSION_DURATION = 4 * 60 * 60 * 1000; // 4 hours
const SESSION_IDLE_TIMEOUT = 30 * 60 * 1000; // 30 minutes

function generateSessionToken() {
  return crypto.randomBytes(48).toString('hex');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function isSecureCookie() {
  return process.env.NODE_ENV === 'production' || !!(process.env.URL && process.env.URL.startsWith('https'));
}

function createSessionCookie(token) {
  return cookie.serialize('xr_admin_session', token, {
    httpOnly: true,
    secure: isSecureCookie(),
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_DURATION / 1000,
  });
}

function clearSessionCookie() {
  return cookie.serialize('xr_admin_session', '', {
    httpOnly: true,
    secure: isSecureCookie(),
    sameSite: 'Lax',
    path: '/',
    maxAge: 0,
  });
}

function clearCSRFCookie() {
  return cookie.serialize('xr_csrf', '', {
    httpOnly: false,
    secure: isSecureCookie(),
    sameSite: 'Lax',
    path: '/',
    maxAge: 0,
  });
}

function getSessionToken(event) {
  const cookieHeader = event.headers.cookie || event.headers.Cookie || '';
  const cookies = cookie.parse(cookieHeader);
  return cookies.xr_admin_session || null;
}

async function validateSession(event) {
  const token = getSessionToken(event);
  if (!token) return null;

  const tokenHash = hashToken(token);
  const supabase = getSupabase();
  const now = new Date().toISOString();

  const { data: session, error } = await supabase
    .from('admin_sessions')
    .select('*')
    .eq('session_token_hash', tokenHash)
    .gt('expires_at', now)
    .maybeSingle();

  if (error || !session) return null;

  // Check idle timeout
  const lastActivity = new Date(session.last_activity);
  if (Date.now() - lastActivity.getTime() > SESSION_IDLE_TIMEOUT) {
    await supabase.from('admin_sessions').delete().eq('id', session.id);
    return null;
  }

  // Update last activity
  await supabase
    .from('admin_sessions')
    .update({ last_activity: now })
    .eq('id', session.id);

  return session;
}

// ============================================
// CSRF Protection
// ============================================
function generateCSRFToken() {
  return crypto.randomBytes(32).toString('hex');
}

function createCSRFCookie(token) {
  return cookie.serialize('xr_csrf', token, {
    httpOnly: false, // Must be readable by JS to send in header
    secure: isSecureCookie(),
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_DURATION / 1000,
  });
}

function validateCSRF(event) {
  const cookieHeader = event.headers.cookie || event.headers.Cookie || '';
  const cookies = cookie.parse(cookieHeader);
  const cookieToken = cookies.xr_csrf;

  const headers = event.headers || {};
  let headerToken = headers['x-csrf-token'] || headers['X-CSRF-Token'] || headers['X-Csrf-Token'];
  if (!headerToken) {
    const key = Object.keys(headers).find(k => k.toLowerCase() === 'x-csrf-token');
    if (key) headerToken = headers[key];
  }

  if (!cookieToken || !headerToken) return false;
  if (typeof cookieToken !== 'string' || typeof headerToken !== 'string') return false;

  const bufCookie = Buffer.from(cookieToken);
  const bufHeader = Buffer.from(headerToken);

  if (bufCookie.length === 0 || bufCookie.length !== bufHeader.length) {
    return false;
  }

  return crypto.timingSafeEqual(bufCookie, bufHeader);
}

// ============================================
// Rate Limiting
// ============================================
const RATE_LIMITS = {
  login: { maxAttempts: 5, windowMs: 15 * 60 * 1000, blockMs: 30 * 60 * 1000 },
  otp: { maxAttempts: 5, windowMs: 15 * 60 * 1000, blockMs: 30 * 60 * 1000 },
  resend: { maxAttempts: 3, windowMs: 10 * 60 * 1000, blockMs: 30 * 60 * 1000 },
  password_change: { maxAttempts: 3, windowMs: 30 * 60 * 1000, blockMs: 60 * 60 * 1000 },
  api: { maxAttempts: 100, windowMs: 15 * 60 * 1000, blockMs: 5 * 60 * 1000 },
};

async function checkRateLimit(key, action) {
  const supabase = getSupabase();
  const config = RATE_LIMITS[action] || RATE_LIMITS.api;
  const now = new Date();

  const { data: existing } = await supabase
    .from('rate_limits')
    .select('*')
    .eq('key', key)
    .eq('action', action)
    .maybeSingle();

  if (existing) {
    // Check if blocked
    if (existing.blocked_until && new Date(existing.blocked_until) > now) {
      return { allowed: false, retryAfter: Math.ceil((new Date(existing.blocked_until) - now) / 1000) };
    }

    // Check if window expired — reset
    const windowStart = new Date(existing.first_attempt);
    if (now - windowStart > config.windowMs) {
      await supabase
        .from('rate_limits')
        .update({
          attempts: 1,
          first_attempt: now.toISOString(),
          last_attempt: now.toISOString(),
          blocked_until: null,
        })
        .eq('id', existing.id);
      return { allowed: true };
    }

    // Increment and check
    const newAttempts = existing.attempts + 1;
    const update = { attempts: newAttempts, last_attempt: now.toISOString() };

    if (newAttempts >= config.maxAttempts) {
      update.blocked_until = new Date(now.getTime() + config.blockMs).toISOString();
    }

    await supabase.from('rate_limits').update(update).eq('id', existing.id);

    if (newAttempts >= config.maxAttempts) {
      return { allowed: false, retryAfter: config.blockMs / 1000 };
    }

    return { allowed: true, remaining: config.maxAttempts - newAttempts };
  }

  // First attempt
  await supabase.from('rate_limits').insert({
    key,
    action,
    attempts: 1,
    first_attempt: now.toISOString(),
    last_attempt: now.toISOString(),
  });

  return { allowed: true, remaining: config.maxAttempts - 1 };
}

// ============================================
// Turnstile CAPTCHA Verification
// ============================================
async function verifyCaptcha(token, ip) {
  if (!process.env.TURNSTILE_SECRET_KEY) {
    console.warn('TURNSTILE_SECRET_KEY not set — skipping CAPTCHA in dev');
    return true;
  }

  const formData = new URLSearchParams();
  formData.append('secret', process.env.TURNSTILE_SECRET_KEY);
  formData.append('response', token);
  if (ip) formData.append('remoteip', ip);

  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: formData,
  });

  const result = await res.json();
  return result.success === true;
}

// ============================================
// Input Sanitization
// ============================================
function sanitizeText(text, maxLength = 5000) {
  if (typeof text !== 'string') return '';
  return text.trim().slice(0, maxLength);
}

function validateUrl(url) {
  if (!url) return true;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'javascript:') return false;
    return ['https:', 'http:'].includes(parsed.protocol);
  } catch {
    return false;
  }
}

function sanitizeUrl(url, maxLength = 2000) {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim().slice(0, maxLength);
  if (!trimmed) return null;
  return validateUrl(trimmed) ? trimmed : null;
}

// ============================================
// Google Drive & Media URL Utilities
// ============================================
const EMBED_ALLOWLIST = ['www.youtube.com', 'youtube.com', 'www.youtube-nocookie.com', 'drive.google.com', 'docs.google.com', 'player.vimeo.com'];

function classifyMediaUrl(url) {
  if (!url) return { type: 'empty', valid: false };
  try {
    const parsed = new URL(url);
    if (!['https:', 'http:'].includes(parsed.protocol)) return { type: 'unsupported', valid: false };

    // Google Drive patterns
    if (parsed.hostname === 'drive.google.com') {
      const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
      if (fileMatch) {
        return { type: 'gdrive_file', valid: true, fileId: fileMatch[1], displayUrl: `https://drive.google.com/file/d/${fileMatch[1]}/preview`, thumbnailUrl: `https://drive.google.com/thumbnail?id=${fileMatch[1]}&sz=w800` };
      }
      const openMatch = parsed.searchParams.get('id');
      if (parsed.pathname.includes('/open') && openMatch) {
        return { type: 'gdrive_file', valid: true, fileId: openMatch, displayUrl: `https://drive.google.com/file/d/${openMatch}/preview`, thumbnailUrl: `https://drive.google.com/thumbnail?id=${openMatch}&sz=w800` };
      }
      return { type: 'gdrive_page', valid: true, fileId: null };
    }

    // Google Docs/Slides/Sheets
    if (parsed.hostname === 'docs.google.com') {
      return { type: 'gdocs', valid: true };
    }

    // YouTube patterns
    if (['www.youtube.com', 'youtube.com'].includes(parsed.hostname)) {
      const videoId = parsed.searchParams.get('v');
      if (videoId) return { type: 'youtube', valid: true, videoId, embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}` };
      const embedMatch = parsed.pathname.match(/\/embed\/([a-zA-Z0-9_-]+)/);
      if (embedMatch) return { type: 'youtube', valid: true, videoId: embedMatch[1], embedUrl: `https://www.youtube-nocookie.com/embed/${embedMatch[1]}` };
    }
    if (parsed.hostname === 'youtu.be') {
      const videoId = parsed.pathname.slice(1);
      if (videoId) return { type: 'youtube', valid: true, videoId, embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}` };
    }

    // Vimeo
    if (parsed.hostname === 'vimeo.com' || parsed.hostname === 'www.vimeo.com') {
      const vimeoMatch = parsed.pathname.match(/\/(\d+)/);
      if (vimeoMatch) return { type: 'vimeo', valid: true, videoId: vimeoMatch[1], embedUrl: `https://player.vimeo.com/video/${vimeoMatch[1]}` };
    }

    // Generic HTTPS image/document
    if (parsed.protocol === 'https:') return { type: 'direct_url', valid: true };
    return { type: 'unsupported', valid: false };
  } catch {
    return { type: 'invalid', valid: false };
  }
}

function isAllowedEmbedHost(url) {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && EMBED_ALLOWLIST.includes(parsed.hostname);
  } catch {
    return false;
  }
}

function generateSlug(title) {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 100);
}

// ============================================
// Audit Logging
// ============================================
async function auditLog(action, { eventId, success = true, ip, userAgent, details = {} }) {
  try {
    const supabase = getSupabase();
    await supabase.from('audit_log').insert({
      action,
      event_id: eventId || null,
      success,
      ip_address: ip || null,
      user_agent: userAgent ? userAgent.slice(0, 500) : null,
      details,
    });
  } catch (err) {
    // Don't let audit failures break the main flow
    console.error('Audit log error:', err.message);
  }
}

// ============================================
// Helper to get client IP
// ============================================
function getClientIP(event) {
  return event.headers['x-nf-client-connection-ip']
    || event.headers['x-forwarded-for']?.split(',')[0]?.trim()
    || event.headers['x-real-ip']
    || event.headers['client-ip']
    || 'unknown';
}

function hasServiceRoleKey() {
  return Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function formatChallengeError(error) {
  if (!hasServiceRoleKey()) {
    return 'Server configuration error: SUPABASE_SERVICE_ROLE_KEY is missing in environment variables (anon key cannot bypass database security).';
  }
  const code = error?.code || '';
  const msg = error?.message || '';
  if (code === '42P01' || /relation .* does not exist|schema cache/i.test(msg)) {
    return "Database table 'auth_challenges' is missing. Run supabase-migration.sql in your Supabase SQL Editor.";
  }
  if (code === '42501' || /row-level security|permission denied/i.test(msg)) {
    return 'Database permission error (RLS). Verify SUPABASE_SERVICE_ROLE_KEY is set correctly and re-run supabase-migration.sql.';
  }
  if (/invalid api key|jwt|unauthorized/i.test(msg)) {
    return 'Invalid Supabase credentials: check SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in environment variables.';
  }
  return `Unable to process request (${code || 'DB_ERROR'}: ${msg || 'challenge insert failed'})`;
}

module.exports = {
  getSupabase,
  hasServiceRoleKey,
  formatChallengeError,
  respond,
  respondError,
  handleOptions,
  CORS_HEADERS,
  // Session
  generateSessionToken,
  hashToken,
  createSessionCookie,
  clearSessionCookie,
  getSessionToken,
  validateSession,
  SESSION_DURATION,
  // CSRF
  generateCSRFToken,
  createCSRFCookie,
  clearCSRFCookie,
  validateCSRF,
  // Rate limiting
  checkRateLimit,
  // CAPTCHA
  verifyCaptcha,
  // Input
  sanitizeText,
  validateUrl,
  sanitizeUrl,
  generateSlug,
  // Media
  classifyMediaUrl,
  isAllowedEmbedHost,
  EMBED_ALLOWLIST,
  // Audit
  auditLog,
  getClientIP,
};
