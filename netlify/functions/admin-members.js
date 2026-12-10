/**
 * /api/admin-members
 * GET    — List all members (admin)
 * GET?id — Get single member
 * POST   — Create member
 * PUT?id — Update member
 * DELETE?id — Delete member
 * POST { _action: 'move_to_past' | 'restore_to_present', id } — Status change
 */

const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { Resend } = require('resend');
const {
  getSupabase, respond, respondError, handleOptions,
  validateSession, validateCSRF, sanitizeText, validateUrl,
  auditLog, getClientIP,
} = require('./utils/shared');

const SAFE_ADMIN_MEMBER_COLS = 'id, full_name, email, phone, role, tagline, about, status, is_lead, model_url, model_format, fallback_image_url, public_profile_url, show_email_publicly, display_order, joined_at, created_at, updated_at, created_by, member_code, member_type, department, roll_or_emp_id, account_active, must_change_password, last_login_at';

function stripPasswordHash(row) {
  if (!row) return row;
  const copy = { ...row };
  delete copy.password_hash;
  return copy;
}

async function generateUniqueMemberCode(supabase, memberType = 'student') {
  const prefix = memberType === 'faculty' ? 'FAC' : (memberType === 'incharge' ? 'INC' : 'STU');
  const year = new Date().getFullYear().toString().slice(-2);
  for (let i = 0; i < 10; i++) {
    const num = crypto.randomInt(100, 999);
    const code = `XRL-${prefix}${year}-${num}`;
    const { data } = await supabase.from('members').select('id').eq('member_code', code).maybeSingle();
    if (!data) return code;
  }
  return `XRL-${prefix}${year}-${Date.now().toString().slice(-4)}`;
}

async function sendCredentialsEmail(member, memberCode, plainPassword, event) {
  if (!process.env.RESEND_API_KEY || !member.email) {
    return { sent: false, reason: !member.email ? 'Member email missing' : 'RESEND_API_KEY not configured' };
  }
  const siteUrl = process.env.URL || (event.headers?.host ? `https://${event.headers.host}` : '');
  const portalUrl = siteUrl ? `${siteUrl.replace(/\/$/, '')}/portal.html` : '/portal.html';
  try {
    const resend = new Resend(process.env.RESEND_API_KEY);
    const fromEmail = process.env.RESEND_FROM_EMAIL || 'XR Research Lab <onboarding@resend.dev>';
    const { error } = await resend.emails.send({
      from: fromEmail,
      to: [member.email.trim()],
      subject: 'XR Research Lab — Your Student/Faculty Portal Credentials',
      html: `
        <div style="font-family:'Segoe UI',sans-serif;max-width:520px;margin:0 auto;padding:32px;background:#0a0d14;color:#f0f0f2;border-radius:12px;border:1px solid rgba(59,130,246,0.3);">
          <h2 style="color:#60A5FA;margin-bottom:6px;font-size:18px;letter-spacing:0.05em;">XR RESEARCH LAB — MEMBER PORTAL</h2>
          <p style="color:#9ca3af;font-size:13px;margin-bottom:20px;">Hello <strong style="color:#fff">${member.full_name}</strong>, your XR Research Lab member account has been created by the Lab Administrator.</p>
          <div style="background:rgba(59,130,246,0.08);border:1px solid rgba(59,130,246,0.25);border-radius:8px;padding:18px;margin-bottom:20px;font-size:13px;line-height:1.8;">
            <div><span style="color:#9ca3af">Member ID:</span> <strong style="color:#60A5FA;font-family:'Courier New',monospace">${memberCode}</strong></div>
            <div><span style="color:#9ca3af">Email:</span> <strong style="color:#f0f0f2">${member.email}</strong></div>
            <div><span style="color:#9ca3af">Temporary Password:</span> <strong style="color:#34D399;font-family:'Courier New',monospace">${plainPassword}</strong></div>
            <div><span style="color:#9ca3af">Portal Link:</span> <a href="${portalUrl}" style="color:#60A5FA">${portalUrl}</a></div>
          </div>
          <p style="color:#fbbf24;font-size:12px;line-height:1.6;">Please sign in using your Member ID (or Email) and temporary password, then go to <strong>Security</strong> in your dashboard to set your personal password via email OTP.</p>
        </div>
      `,
    });
    if (error) return { sent: false, reason: error.message || 'Resend rejected email' };
    return { sent: true };
  } catch (err) {
    return { sent: false, reason: err.message };
  }
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return handleOptions();

  const ip = getClientIP(event);
  const ua = event.headers['user-agent'] || '';

  // All admin-members operations require auth
  const session = await validateSession(event);
  if (!session) return respondError(401, 'Authentication required');

  const supabase = getSupabase();
  const params = event.queryStringParameters || {};

  // ── GET ──
  if (event.httpMethod === 'GET') {
    if (params.id) {
      const { data, error } = await supabase
        .from('members')
        .select(SAFE_ADMIN_MEMBER_COLS)
        .eq('id', params.id)
        .single();
      if (error || !data) return respondError(404, 'Member not found');
      return respond(200, { member: data });
    }
    const { data, error } = await supabase
      .from('members')
      .select(SAFE_ADMIN_MEMBER_COLS)
      .order('display_order', { ascending: true })
      .order('created_at', { ascending: false });
    if (error) return respondError(500, 'Failed to fetch members');
    return respond(200, { members: data || [] });
  }

  // Mutating operations require CSRF
  if (!validateCSRF(event)) return respondError(403, 'Invalid CSRF token');

  // ── POST ──
  if (event.httpMethod === 'POST') {
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch { return respondError(400, 'Invalid request body'); }

    // Status change actions
    if (body._action === 'move_to_past' || body._action === 'restore_to_present') {
      const { id } = body;
      if (!id) return respondError(400, 'Member ID required');

      const newStatus = body._action === 'move_to_past' ? 'PAST' : 'PRESENT';
      const { error } = await supabase
        .from('members')
        .update({ status: newStatus })
        .eq('id', id);

      if (error) return respondError(500, 'Failed to update member status');

      const auditAction = newStatus === 'PAST' ? 'MEMBER_MOVED_TO_PAST' : 'MEMBER_RESTORED';
      await auditLog(auditAction, { success: true, ip, userAgent: ua, details: { memberId: id } });
      return respond(200, { success: true, message: `Member ${newStatus === 'PAST' ? 'moved to past' : 'restored'}` });
    }

    // Provision / reset portal login credentials for a member
    if (body._action === 'provision_login') {
      const { id, password, send_email } = body;
      if (!id) return respondError(400, 'Member ID required');

      const { data: existing, error: fetchErr } = await supabase
        .from('members')
        .select(SAFE_ADMIN_MEMBER_COLS)
        .eq('id', id)
        .single();

      if (fetchErr || !existing) return respondError(404, 'Member not found');
      if (!existing.email) return respondError(400, 'Member must have an email address before creating login credentials');

      const plainPassword = (typeof password === 'string' && password.trim().length >= 8)
        ? password.trim()
        : crypto.randomBytes(6).toString('base64url') + '!' + crypto.randomInt(10, 99);

      const memberType = ['student', 'faculty', 'incharge'].includes(body.member_type)
        ? body.member_type
        : (existing.member_type || 'student');

      const memberCode = existing.member_code || await generateUniqueMemberCode(supabase, memberType);
      const passwordHash = await bcrypt.hash(plainPassword, 12);

      const { data: updated, error: updErr } = await supabase
        .from('members')
        .update({
          member_code: memberCode,
          member_type: memberType,
          password_hash: passwordHash,
          account_active: true,
          must_change_password: true,
        })
        .eq('id', id)
        .select(SAFE_ADMIN_MEMBER_COLS)
        .single();

      if (updErr) return respondError(500, 'Failed to provision credentials: ' + updErr.message);

      let emailResult = { sent: false, reason: 'Email sending skipped' };
      if (send_email !== false) {
        emailResult = await sendCredentialsEmail(updated, memberCode, plainPassword, event);
      }

      await auditLog('MEMBER_LOGIN_PROVISIONED', {
        success: true, ip, userAgent: ua,
        details: { memberId: id, memberCode, emailSent: emailResult.sent },
      });

      return respond(200, {
        success: true,
        member: updated,
        member_code: memberCode,
        temporary_password: plainPassword,
        email_sent: emailResult.sent,
        email_error: emailResult.sent ? null : emailResult.reason,
      });
    }

    // Toggle member portal access
    if (body._action === 'toggle_account') {
      const { id, account_active } = body;
      if (!id) return respondError(400, 'Member ID required');

      const active = !!account_active;
      const { data: updated, error: updErr } = await supabase
        .from('members')
        .update({ account_active: active })
        .eq('id', id)
        .select(SAFE_ADMIN_MEMBER_COLS)
        .single();

      if (updErr) return respondError(500, 'Failed to update account status');
      if (!active) {
        await supabase.from('member_sessions').delete().eq('member_id', id);
      }
      return respond(200, { success: true, member: updated });
    }

    // Create member
    const memberData = sanitizeMemberData(body);
    if (!memberData.full_name) return respondError(400, 'Full name is required');
    if (!memberData.role) return respondError(400, 'Role is required');

    // Validate URLs
    for (const urlField of ['model_url', 'fallback_image_url', 'public_profile_url']) {
      if (memberData[urlField] && !validateUrl(memberData[urlField])) {
        return respondError(400, `Invalid URL for ${urlField}`);
      }
    }

    // If setting as lead, unset is_lead on other members
    if (memberData.is_lead) {
      await supabase.from('members').update({ is_lead: false }).neq('id', '00000000-0000-0000-0000-000000000000');
    }

    const { data, error } = await supabase
      .from('members')
      .insert(memberData)
      .select(SAFE_ADMIN_MEMBER_COLS)
      .single();

    if (error) return respondError(500, 'Failed to create member: ' + error.message);

    let provisioned = null;
    if (body.create_login === true) {
      if (!data.email) {
        return respond(201, {
          success: true,
          member: data,
          warning: 'Member created, but login credentials were not created because email is empty.',
        });
      }
      const plainPassword = (typeof body.initial_password === 'string' && body.initial_password.trim().length >= 8)
        ? body.initial_password.trim()
        : crypto.randomBytes(6).toString('base64url') + '!' + crypto.randomInt(10, 99);
      const memberCode = await generateUniqueMemberCode(supabase, memberData.member_type);
      const passwordHash = await bcrypt.hash(plainPassword, 12);

      const { data: credMember } = await supabase
        .from('members')
        .update({
          member_code: memberCode,
          password_hash: passwordHash,
          account_active: true,
          must_change_password: true,
        })
        .eq('id', data.id)
        .select(SAFE_ADMIN_MEMBER_COLS)
        .single();

      const emailResult = await sendCredentialsEmail(credMember || data, memberCode, plainPassword, event);
      provisioned = {
        member_code: memberCode,
        temporary_password: plainPassword,
        email_sent: emailResult.sent,
        email_error: emailResult.sent ? null : emailResult.reason,
      };
      await auditLog('MEMBER_CREATED', { success: true, ip, userAgent: ua, details: { memberId: data.id, name: data.full_name, memberCode } });
      return respond(201, { success: true, member: credMember || data, provisioned });
    }

    await auditLog('MEMBER_CREATED', { success: true, ip, userAgent: ua, details: { memberId: data.id, name: data.full_name } });
    return respond(201, { success: true, member: data });
  }

  // ── PUT ──
  if (event.httpMethod === 'PUT') {
    const id = params.id;
    if (!id) return respondError(400, 'Member ID required');

    let body;
    try { body = JSON.parse(event.body || '{}'); } catch { return respondError(400, 'Invalid request body'); }

    const memberData = sanitizeMemberData(body);

    // Validate URLs
    for (const urlField of ['model_url', 'fallback_image_url', 'public_profile_url']) {
      if (memberData[urlField] && !validateUrl(memberData[urlField])) {
        return respondError(400, `Invalid URL for ${urlField}`);
      }
    }

    // If setting as lead, unset is_lead on other members
    if (memberData.is_lead) {
      await supabase.from('members').update({ is_lead: false }).neq('id', id);
    }

    const { data, error } = await supabase
      .from('members')
      .update(memberData)
      .eq('id', id)
      .select(SAFE_ADMIN_MEMBER_COLS)
      .single();

    if (error) return respondError(500, 'Failed to update member: ' + error.message);
    await auditLog('MEMBER_UPDATED', { success: true, ip, userAgent: ua, details: { memberId: id } });
    return respond(200, { success: true, member: data });
  }

  // ── DELETE ──
  if (event.httpMethod === 'DELETE') {
    const id = params.id;
    if (!id) return respondError(400, 'Member ID required');

    const { error } = await supabase.from('members').delete().eq('id', id);
    if (error) return respondError(500, 'Failed to delete member');
    await auditLog('MEMBER_ARCHIVED', { success: true, ip, userAgent: ua, details: { memberId: id } });
    return respond(200, { success: true });
  }

  return respondError(405, 'Method not allowed');
};

function sanitizeMemberData(body) {
  return {
    full_name: sanitizeText(body.full_name, 200),
    email: sanitizeText(body.email, 200),
    phone: sanitizeText(body.phone, 50),
    role: sanitizeText(body.role, 200),
    tagline: sanitizeText(body.tagline, 500),
    about: sanitizeText(body.about, 5000),
    status: ['PRESENT', 'PAST'].includes(body.status) ? body.status : 'PRESENT',
    member_type: ['student', 'faculty', 'incharge'].includes(body.member_type) ? body.member_type : 'student',
    department: sanitizeText(body.department, 150) || null,
    roll_or_emp_id: sanitizeText(body.roll_or_emp_id, 100) || null,
    is_lead: body.is_lead === true,
    model_url: sanitizeText(body.model_url, 1000),
    model_format: sanitizeText(body.model_format, 20) || 'glb',
    fallback_image_url: sanitizeText(body.fallback_image_url, 1000),
    public_profile_url: sanitizeText(body.public_profile_url, 1000),
    show_email_publicly: body.show_email_publicly === true,
    display_order: typeof body.display_order === 'number' ? body.display_order : 0,
    joined_at: body.joined_at || new Date().toISOString().slice(0, 10),
  };
}
