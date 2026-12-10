/**
 * XR Research Lab — Shared Utilities for Netlify Functions
 * Database client, auth helpers, rate limiting, validation
 */

const { createClient } = require('@supabase/supabase-js');
const dns = require('dns');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const cookie = require('cookie');

if (typeof dns.setDefaultResultOrder === 'function') {
  try {
    dns.setDefaultResultOrder('ipv4first');
  } catch (_) {}
}

function cleanEnvValue(val) {
  if (typeof val !== 'string') return '';
  return val.trim().replace(/^["']|["']$/g, '').trim();
}

function getSupabaseHost() {
  const rawUrl = cleanEnvValue(process.env.SUPABASE_URL);
  if (!rawUrl) return '(not set)';
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return '(invalid URL)';
  }
}

// ============================================
// Supabase Client (Service Role — server-side only)
// ============================================
let _supabase = null;
function getSupabase() {
  if (!_supabase) {
    const url = cleanEnvValue(process.env.SUPABASE_URL).replace(/\/+$/, '');
    const key = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY) || cleanEnvValue(process.env.SUPABASE_ANON_KEY);
    if (!url || !key) {
      throw new Error('Supabase environment variables missing: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured');
    }
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error('Invalid SUPABASE_URL format. Expected https://<project-ref>.supabase.co');
    }
    if (!['https:', 'http:'].includes(parsed.protocol) || parsed.hostname.includes('your-project-id')) {
      throw new Error(`Invalid SUPABASE_URL host (${parsed.hostname}). Set your real Supabase project URL.`);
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
function getAllowedOrigins() {
  const raw = [
    process.env.URL,
    process.env.DEPLOY_PRIME_URL,
    ...(process.env.FRONTEND_URL || '').split(','),
  ]
    .map(v => cleanEnvValue(v).replace(/\/+$/, ''))
    .filter(Boolean);
  return Array.from(new Set(raw));
}

function resolveCorsOrigin(event) {
  const reqOrigin = event?.headers?.origin || event?.headers?.Origin || '';
  const allowed = getAllowedOrigins();
  if (reqOrigin && allowed.includes(reqOrigin)) return reqOrigin;
  if (reqOrigin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(reqOrigin)) return reqOrigin;
  return allowed[0] || '*';
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': cleanEnvValue(process.env.FRONTEND_URL).split(',')[0]?.trim() || process.env.URL || '*',
  'Access-Control-Allow-Headers': 'Content-Type, X-CSRF-Token',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Credentials': 'true',
  'Vary': 'Origin',
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
};

function respond(statusCode, body, extraHeaders = {}, event = null) {
  const originHeader = event ? { 'Access-Control-Allow-Origin': resolveCorsOrigin(event) } : {};
  return {
    statusCode,
    headers: { ...CORS_HEADERS, ...originHeader, ...extraHeaders },
    body: JSON.stringify(body),
  };
}

function respondError(statusCode, message, event = null) {
  return respond(statusCode, { error: message }, {}, event);
}

function handleOptions(event = null) {
  const originHeader = event ? { 'Access-Control-Allow-Origin': resolveCorsOrigin(event) } : {};
  return { statusCode: 204, headers: { ...CORS_HEADERS, ...originHeader }, body: '' };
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

const MEMBER_SESSION_DURATION = 12 * 60 * 60 * 1000; // 12 hours
const MEMBER_SESSION_IDLE_TIMEOUT = 2 * 60 * 60 * 1000; // 2 hours

function createNamedSessionCookie(name, token, maxAgeMs) {
  return cookie.serialize(name, token, {
    httpOnly: true,
    secure: isSecureCookie(),
    sameSite: 'Lax',
    path: '/',
    maxAge: maxAgeMs / 1000,
  });
}

function clearNamedCookie(name, httpOnly = true) {
  return cookie.serialize(name, '', {
    httpOnly,
    secure: isSecureCookie(),
    sameSite: 'Lax',
    path: '/',
    maxAge: 0,
  });
}

function createMemberSessionCookie(token) {
  return createNamedSessionCookie('xr_member_session', token, MEMBER_SESSION_DURATION);
}

function clearMemberSessionCookie() {
  return clearNamedCookie('xr_member_session', true);
}

function createMemberCSRFCookie(token) {
  return cookie.serialize('xr_member_csrf', token, {
    httpOnly: false,
    secure: isSecureCookie(),
    sameSite: 'Lax',
    path: '/',
    maxAge: MEMBER_SESSION_DURATION / 1000,
  });
}

function clearMemberCSRFCookie() {
  return clearNamedCookie('xr_member_csrf', false);
}

function getNamedCookie(event, name) {
  const cookieHeader = event.headers.cookie || event.headers.Cookie || '';
  const cookies = cookie.parse(cookieHeader);
  return cookies[name] || null;
}

async function validateMemberSession(event) {
  const token = getNamedCookie(event, 'xr_member_session');
  if (!token) return null;

  const tokenHash = hashToken(token);
  const supabase = getSupabase();
  const now = new Date().toISOString();

  const { data: session, error } = await supabase
    .from('member_sessions')
    .select('*')
    .eq('session_token_hash', tokenHash)
    .gt('expires_at', now)
    .maybeSingle();

  if (error || !session) return null;

  const lastActivity = new Date(session.last_activity);
  if (Date.now() - lastActivity.getTime() > MEMBER_SESSION_IDLE_TIMEOUT) {
    await supabase.from('member_sessions').delete().eq('id', session.id);
    return null;
  }

  const { data: member, error: memErr } = await supabase
    .from('members')
    .select('id, full_name, email, phone, role, tagline, about, status, is_lead, model_url, model_format, fallback_image_url, public_profile_url, show_email_publicly, display_order, joined_at, member_code, member_type, department, roll_or_emp_id, account_active, must_change_password, last_login_at')
    .eq('id', session.member_id)
    .maybeSingle();

  if (memErr || !member || !member.account_active) return null;

  await supabase
    .from('member_sessions')
    .update({ last_activity: now })
    .eq('id', session.id);

  return { session, member };
}

function validateMemberCSRF(event) {
  const cookieToken = getNamedCookie(event, 'xr_member_csrf');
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
  if (bufCookie.length === 0 || bufCookie.length !== bufHeader.length) return false;
  return crypto.timingSafeEqual(bufCookie, bufHeader);
}

async function memberAuditLog(memberId, action, { success = true, ip, userAgent, details = {} } = {}) {
  try {
    const supabase = getSupabase();
    await supabase.from('member_activity_logs').insert({
      member_id: memberId,
      action,
      success,
      ip_address: ip && ip !== 'unknown' ? ip : null,
      user_agent: userAgent ? userAgent.slice(0, 500) : null,
      details,
    });
  } catch (err) {
    console.error('Member audit log error:', err.message);
  }
}

function sanitizeHtml(html, allowedTags = []) {
  if (typeof html !== 'string') return '';
  let clean = html.replace(/<script[\s\S]*?<\/script>/gi, '');
  clean = clean.replace(/<style[\s\S]*?<\/style>/gi, '');
  clean = clean.replace(/\s+on\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]*)/gi, '');
  clean = clean.replace(/\s+(javascript|data|vbscript)\s*:/gi, ' blocked:');
  if (allowedTags.length === 0) {
    return clean.replace(/<[^>]*>/g, '');
  }
  const tagPattern = new RegExp(
    `<(?!\/?(?:${allowedTags.join('|')})\\b)[^>]*>`, 'gi'
  );
  return clean.replace(tagPattern, '');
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
  return Boolean(cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY));
}

function formatChallengeError(error) {
  const code = error?.code || '';
  const msg = error?.message || '';
  const details = error?.details || '';
  const combined = `${msg} ${details}`;

  if (/fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|CERT_|UND_ERR_/i.test(combined)) {
    const causeMatch = details.match(/Caused by:\s*([^\n]+)/);
    const causeText = causeMatch ? causeMatch[1].trim() : msg;
    const host = getSupabaseHost();
    return `Cannot reach Supabase (${host}): ${causeText}. Check that SUPABASE_URL is correct, your Supabase project is not paused, and your network/ISP allows *.supabase.co.`;
  }
  if (!hasServiceRoleKey()) {
    return 'Server configuration error: SUPABASE_SERVICE_ROLE_KEY is missing in environment variables (anon key cannot bypass database security).';
  }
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
  resolveCorsOrigin,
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
  // Member Session & CSRF
  MEMBER_SESSION_DURATION,
  createMemberSessionCookie,
  clearMemberSessionCookie,
  createMemberCSRFCookie,
  clearMemberCSRFCookie,
  getNamedCookie,
  validateMemberSession,
  validateMemberCSRF,
  memberAuditLog,
  sanitizeHtml,
  // Audit
  auditLog,
  getClientIP,
};
