/**
 * /api/member-auth
 * Member (Student / Faculty / Incharge) Authentication & Password OTP Management
 * GET  — Check current member session
 * POST — { action: 'login' | 'logout' | 'request_password_otp' | 'verify_password_otp' }
 */

const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { Resend } = require('resend');
const {
  getSupabase, respond, respondError, handleOptions, CORS_HEADERS,
  generateSessionToken, hashToken, generateCSRFToken,
  MEMBER_SESSION_DURATION, createMemberSessionCookie, clearMemberSessionCookie,
  createMemberCSRFCookie, clearMemberCSRFCookie, getNamedCookie,
  validateMemberSession, validateMemberCSRF, memberAuditLog,
  checkRateLimit, getClientIP,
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

      const res = {
        statusCode: 200,
        headers: { ...CORS_HEADERS },
        body: JSON.stringify({
          authenticated: true,
          csrfToken,
          member: auth.member,
          activeCheckIn: activeCheckIn || null,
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

  // ── PROTECTED PASSWORD CHANGE WITH EMAIL OTP ──
  const auth = await validateMemberSession(event);
  if (!auth) return respondError(401, 'Authentication required');
  if (!validateMemberCSRF(event)) return respondError(403, 'Invalid CSRF token');

  const supabase = getSupabase();
  const member = auth.member;

  if (action === 'request_password_otp') {
    const rl = await checkRateLimit(`${ip}:${member.id}`, 'password_change');
    if (!rl.allowed) {
      return respondError(429, 'Too many password change attempts. Please try again later.');
    }

    const { currentPassword } = body;
    if (!currentPassword || typeof currentPassword !== 'string') {
      return respondError(400, 'Current password is required');
    }

    if (!member.email) {
      return respondError(400, 'No email address configured on your member profile. Contact the XR Lab Admin.');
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

    const otpCode = crypto.randomInt(100000, 1000000).toString();
    const otpHash = crypto.createHash('sha256').update(otpCode).digest('hex');
    const emailHash = crypto.createHash('sha256').update(member.email.trim().toLowerCase()).digest('hex');

    await supabase.from('member_auth_challenges').delete().eq('member_id', member.id);

    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    const { data: challenge, error: chErr } = await supabase
      .from('member_auth_challenges')
      .insert({
        member_id: member.id,
        email_hash: emailHash,
        code_hash: otpHash,
        expires_at: expiresAt.toISOString(),
        ip_address: ip && ip !== 'unknown' ? ip : null,
      })
      .select('id')
      .single();

    if (chErr || !challenge) {
      console.error('Member OTP challenge error:', chErr?.message);
      return respondError(500, 'Failed to generate verification code');
    }

    if (!process.env.RESEND_API_KEY) {
      await supabase.from('member_auth_challenges').delete().eq('id', challenge.id);
      return respondError(500, 'Email service not configured (RESEND_API_KEY missing)');
    }

    try {
      const resend = new Resend(process.env.RESEND_API_KEY);
      const fromEmail = process.env.RESEND_FROM_EMAIL || 'XR Research Lab <onboarding@resend.dev>';
      const { error: emailError } = await resend.emails.send({
        from: fromEmail,
        to: [member.email.trim()],
        subject: 'XR Research Lab — Member Password Change OTP',
        html: `
          <div style="font-family: 'Segoe UI', sans-serif; max-width: 480px; margin: 0 auto; padding: 32px; background: #0a0d14; color: #f0f0f2; border-radius: 12px; border: 1px solid rgba(59,130,246,0.3);">
            <h2 style="color: #60A5FA; margin-bottom: 8px; font-size: 18px; letter-spacing: 0.05em;">XR RESEARCH LAB — MEMBER PORTAL</h2>
            <p style="color: #9ca3af; font-size: 13px; margin-bottom: 20px;">Hi ${member.full_name}, use this 6-digit verification code to change your portal password:</p>
            <div style="background: rgba(59,130,246,0.1); border: 1px solid rgba(59,130,246,0.3); border-radius: 8px; padding: 20px; text-align: center; margin-bottom: 20px;">
              <span style="font-family: 'Courier New', monospace; font-size: 34px; font-weight: bold; letter-spacing: 0.3em; color: #60A5FA;">${otpCode}</span>
            </div>
            <p style="color: #9ca3af; font-size: 13px;">This code expires in <strong style="color:#f0f0f2;">10 minutes</strong>.</p>
          </div>
        `,
      });

      if (emailError) {
        await supabase.from('member_auth_challenges').delete().eq('id', challenge.id);
        return respondError(502, `Failed to send OTP email: ${emailError.message || 'Resend error'}`);
      }
    } catch (mailErr) {
      await supabase.from('member_auth_challenges').delete().eq('id', challenge.id);
      return respondError(502, `Failed to send OTP email: ${mailErr.message}`);
    }

    await memberAuditLog(member.id, 'PASSWORD_OTP_SENT', { success: true, ip, userAgent: ua });

    return respond(200, {
      challengeId: challenge.id,
      maskedEmail: member.email.replace(/(^.).*(@.*$)/, '$1***$2'),
      message: 'Verification code sent to your email',
    });
  }

  if (action === 'verify_password_otp') {
    const { challengeId, code, newPassword } = body;
    if (!challengeId || !code || !newPassword) {
      return respondError(400, 'Missing required fields');
    }
    if (!/^\d{6}$/.test(code)) {
      return respondError(400, 'Verification code must be 6 digits');
    }
    if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
      return respondError(400, 'New password must be between 8 and 128 characters');
    }

    const now = new Date();
    const { data: challenge, error: findErr } = await supabase
      .from('member_auth_challenges')
      .select('*')
      .eq('id', challengeId)
      .eq('member_id', member.id)
      .single();

    if (findErr || !challenge) {
      return respondError(401, 'Invalid or expired verification challenge');
    }
    if (challenge.used_at) return respondError(401, 'Verification code already used');
    if (new Date(challenge.expires_at) < now) return respondError(401, 'Verification code expired');
    if (challenge.attempt_count >= challenge.max_attempts) return respondError(401, 'Too many failed attempts');

    const codeHash = crypto.createHash('sha256').update(code).digest('hex');
    const bufCode = Buffer.from(codeHash, 'hex');
    const bufStored = Buffer.from(challenge.code_hash || '', 'hex');
    const codeMatches = bufCode.length > 0 && bufCode.length === bufStored.length &&
      crypto.timingSafeEqual(bufCode, bufStored);

    if (!codeMatches) {
      await supabase
        .from('member_auth_challenges')
        .update({ attempt_count: challenge.attempt_count + 1 })
        .eq('id', challenge.id);
      return respondError(401, 'Invalid verification code');
    }

    await supabase
      .from('member_auth_challenges')
      .update({ used_at: now.toISOString() })
      .eq('id', challenge.id);

    const newHash = await bcrypt.hash(newPassword, 12);
    const { error: updErr } = await supabase
      .from('members')
      .update({
        password_hash: newHash,
        must_change_password: false,
      })
      .eq('id', member.id);

    if (updErr) {
      return respondError(500, 'Failed to update password');
    }

    // Invalidate other sessions for this member
    await supabase
      .from('member_sessions')
      .delete()
      .eq('member_id', member.id)
      .neq('id', auth.session.id);

    await memberAuditLog(member.id, 'PASSWORD_CHANGED', { success: true, ip, userAgent: ua });

    return respond(200, {
      success: true,
      message: 'Password updated successfully!',
    });
  }

  return respondError(400, 'Invalid action');
};
