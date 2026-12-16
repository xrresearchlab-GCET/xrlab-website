/**
 * /api/member-auth
 * Member (Student / Faculty / Incharge) Authentication & Admin-Approved Password Change
 * GET  — Check current member session
 * POST — { action: 'login' | 'logout' | 'request_password_change' | 'cancel_password_request' }
 */

const bcrypt = require('bcryptjs');
const {
  getSupabase, respond, respondError, handleOptions, CORS_HEADERS,
  generateSessionToken, hashToken, generateCSRFToken,
  MEMBER_SESSION_DURATION, createMemberSessionCookie, clearMemberSessionCookie,
  createMemberCSRFCookie, clearMemberCSRFCookie, getNamedCookie,
  validateMemberSession, validateMemberCSRF, memberAuditLog,
  checkRateLimit, getClientIP, sanitizeText,
} = require('./utils/shared');

const SAFE_MEMBER_SELECT = 'id, full_name, email, phone, role, tagline, about, status, is_lead, model_url, model_format, fallback_image_url, public_profile_url, show_email_publicly, display_order, joined_at, member_code, member_type, department, roll_or_emp_id, account_active, must_change_password, last_login_at';

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return handleOptions();

  const ip = getClientIP(event);
  const ua = event.headers['user-agent'] || '';

  // ── GET: Session check ──
  if (event.httpMethod === 'GET') {
    try {
      const auth = await validateMemberSession(event);
      if (!auth) {
        return respond(200, { authenticated: false });
      }

      let csrfToken = getNamedCookie(event, 'xr_member_csrf');
      let newCsrfCookie = null;
      if (!csrfToken) {
        csrfToken = generateCSRFToken();
        newCsrfCookie = createMemberCSRFCookie(csrfToken);
      }

      const supabase = getSupabase();
      const { data: activeCheckIn } = await supabase
        .from('member_attendance')
        .select('*')
        .eq('member_id', auth.member.id)
        .is('check_out_at', null)
        .order('check_in_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      const { data: latestPwdReq } = await supabase
        .from('member_password_requests')
        .select('id, status, reason, review_notes, reviewed_by, reviewed_at, created_at')
        .eq('member_id', auth.member.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      const res = {
        statusCode: 200,
        headers: { ...CORS_HEADERS },
        body: JSON.stringify({
          authenticated: true,
          csrfToken,
          member: auth.member,
          activeCheckIn: activeCheckIn || null,
          passwordRequest: latestPwdReq || null,
          session: {
            expiresAt: auth.session.expires_at,
            lastActivity: auth.session.last_activity,
          },
        }),
      };

      if (newCsrfCookie) {
        res.headers['Set-Cookie'] = newCsrfCookie;
      }
      return res;
    } catch (err) {
      console.error('Member session check error:', err.message);
      return respond(200, { authenticated: false });
    }
  }

  if (event.httpMethod !== 'POST') {
    return respondError(405, 'Method not allowed');
  }

  let body;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return respondError(400, 'Invalid request body');
  }

  const action = body.action || body._action;

  // ── LOGIN ──
  if (action === 'login') {
    try {
      const rl = await checkRateLimit(ip, 'login');
      if (!rl.allowed) {
        return respondError(429, 'Too many login attempts. Please try again later.');
      }

      const { identifier, password, captchaInput, captchaExpected } = body;

      if (
        typeof identifier !== 'string' || !identifier.trim() ||
        typeof password !== 'string' || !password
      ) {
        return respondError(400, 'Member ID / Email and password are required');
      }

      // Alphanumerical PRNG CAPTCHA verification
      if (
        typeof captchaInput !== 'string' || typeof captchaExpected !== 'string' ||
        !captchaInput.trim() || !captchaExpected.trim() ||
        captchaInput.trim().toUpperCase() !== captchaExpected.trim().toUpperCase()
      ) {
        return respondError(403, 'Invalid CAPTCHA code. Please enter the exact characters shown.');
      }

      const supabase = getSupabase();
      const normalized = identifier.trim();

      // Lookup by member_code (case-insensitive) or email (case-insensitive)
      let member = null;
      const { data: byCode } = await supabase
        .from('members')
        .select(`${SAFE_MEMBER_SELECT}, password_hash`)
        .ilike('member_code', normalized)
        .maybeSingle();

      if (byCode) {
        member = byCode;
      } else {
        const { data: byEmail } = await supabase
          .from('members')
          .select(`${SAFE_MEMBER_SELECT}, password_hash`)
          .ilike('email', normalized)
          .maybeSingle();
        member = byEmail;
      }

      if (!member || !member.account_active || !member.password_hash) {
        if (member) {
          await memberAuditLog(member.id, 'LOGIN_FAILURE', {
            success: false, ip, userAgent: ua, details: { reason: 'account_inactive' },
          });
        }
        return respondError(401, 'Invalid credentials or account not activated by XR Lab Admin');
      }

      const passwordMatch = await bcrypt.compare(password, member.password_hash);
      if (!passwordMatch) {
        await memberAuditLog(member.id, 'LOGIN_FAILURE', {
          success: false, ip, userAgent: ua, details: { reason: 'wrong_password' },
        });
        return respondError(401, 'Invalid credentials');
      }

      const now = new Date();
      const sessionToken = generateSessionToken();
      const sessionTokenHash = hashToken(sessionToken);
      const expiresAt = new Date(now.getTime() + MEMBER_SESSION_DURATION);

      // Clean expired sessions for this member
      await supabase
        .from('member_sessions')
        .delete()
        .eq('member_id', member.id)
        .lt('expires_at', now.toISOString());

      const { error: sessionErr } = await supabase.from('member_sessions').insert({
        member_id: member.id,
        session_token_hash: sessionTokenHash,
        expires_at: expiresAt.toISOString(),
        last_activity: now.toISOString(),
        ip_address: ip && ip !== 'unknown' ? ip : null,
        user_agent: ua.slice(0, 500),
      });

      if (sessionErr) {
        console.error('Member session creation error:', sessionErr.message);
        return respondError(500, 'Unable to create member session');
      }

      await supabase
        .from('members')
        .update({ last_login_at: now.toISOString() })
        .eq('id', member.id);

      await memberAuditLog(member.id, 'LOGIN_SUCCESS', { success: true, ip, userAgent: ua });

      const csrfToken = generateCSRFToken();
      const safeMember = { ...member };
      delete safeMember.password_hash;

      return {
        statusCode: 200,
        headers: { ...CORS_HEADERS },
        multiValueHeaders: {
          'Set-Cookie': [
            createMemberSessionCookie(sessionToken),
            createMemberCSRFCookie(csrfToken),
          ],
        },
        body: JSON.stringify({
          success: true,
          csrfToken,
          member: safeMember,
        }),
      };
    } catch (err) {
      console.error('Member login error:', err.message);
      return respondError(500, 'Authentication error occurred');
    }
  }

  // ── LOGOUT ──
  if (action === 'logout') {
    try {
      const token = getNamedCookie(event, 'xr_member_session');
      if (token) {
        const supabase = getSupabase();
        const tokenHash = hashToken(token);
        const { data: sessionRow } = await supabase
          .from('member_sessions')
          .select('member_id')
          .eq('session_token_hash', tokenHash)
          .maybeSingle();

        await supabase.from('member_sessions').delete().eq('session_token_hash', tokenHash);

        if (sessionRow?.member_id) {
          await memberAuditLog(sessionRow.member_id, 'LOGOUT', { success: true, ip, userAgent: ua });
        }
      }

      return {
        statusCode: 200,
        headers: { ...CORS_HEADERS },
        multiValueHeaders: {
          'Set-Cookie': [clearMemberSessionCookie(), clearMemberCSRFCookie()],
        },
        body: JSON.stringify({ success: true }),
      };
    } catch (err) {
      console.error('Member logout error:', err.message);
      return respondError(500, 'Logout error occurred');
    }
  }

  // ── PROTECTED ADMIN-APPROVED PASSWORD CHANGE ──
  const auth = await validateMemberSession(event);
  if (!auth) return respondError(401, 'Authentication required');
  if (!validateMemberCSRF(event)) return respondError(403, 'Invalid CSRF token');

  const supabase = getSupabase();
  const member = auth.member;

  if (action === 'request_password_change') {
    const rl = await checkRateLimit(`${ip}:${member.id}`, 'password_change');
    if (!rl.allowed) {
      return respondError(429, 'Too many password change attempts. Please try again later.');
    }

    const { currentPassword, newPassword, reason } = body;
    if (!currentPassword || typeof currentPassword !== 'string') {
      return respondError(400, 'Current password is required');
    }
    if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
      return respondError(400, 'New password must be between 8 and 128 characters');
    }

    const { data: memRow } = await supabase
      .from('members')
      .select('password_hash')
      .eq('id', member.id)
      .single();

    if (!memRow?.password_hash) {
      return respondError(400, 'Account credentials not found');
    }

    const match = await bcrypt.compare(currentPassword, memRow.password_hash);
    if (!match) {
      await memberAuditLog(member.id, 'PASSWORD_CHANGE_FAILED', {
        success: false, ip, userAgent: ua, details: { reason: 'wrong_current_password' },
      });
      return respondError(401, 'Current password is incorrect');
    }

    const newHash = await bcrypt.hash(newPassword, 12);
    const cleanReason = sanitizeText(reason, 300) || null;

    // Replace any existing pending request for this member
    await supabase
      .from('member_password_requests')
      .delete()
      .eq('member_id', member.id)
      .eq('status', 'pending');

    const { data: pwdReq, error: reqErr } = await supabase
      .from('member_password_requests')
      .insert({
        member_id: member.id,
        new_password_hash: newHash,
        status: 'pending',
        reason: cleanReason,
      })
      .select('id, status, reason, review_notes, reviewed_by, reviewed_at, created_at')
      .single();

    if (reqErr || !pwdReq) {
      console.error('Password change request error:', reqErr?.message);
      return respondError(500, 'Failed to submit password change request');
    }

    await memberAuditLog(member.id, 'PASSWORD_CHANGE_REQUESTED', {
      success: true, ip, userAgent: ua, details: { requestId: pwdReq.id },
    });

    return respond(200, {
      success: true,
      request: pwdReq,
      message: 'Password change request submitted for XR Lab Admin approval.',
    });
  }

  if (action === 'cancel_password_request') {
    const { error: delErr } = await supabase
      .from('member_password_requests')
      .delete()
      .eq('member_id', member.id)
      .eq('status', 'pending');

    if (delErr) {
      return respondError(500, 'Failed to cancel pending password request');
    }

    await memberAuditLog(member.id, 'PASSWORD_CHANGE_CANCELLED', { success: true, ip, userAgent: ua });
    return respond(200, { success: true, message: 'Pending password request withdrawn.' });
  }

  return respondError(400, 'Invalid action');
};
