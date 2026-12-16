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
const {
  getSupabase, respond, respondError, handleOptions,
  validateSession, validateCSRF, sanitizeText, validateUrl,
  auditLog, memberAuditLog, getClientIP,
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
    if (params.resource === 'password_requests') {
      const { data: reqs, error: reqErr } = await supabase
        .from('member_password_requests')
        .select('id, member_id, status, reason, review_notes, reviewed_by, reviewed_at, created_at, member:members(id, full_name, member_code, email, role, member_type, department)')
        .order('created_at', { ascending: false })
        .limit(100);
      if (reqErr) return respondError(500, 'Failed to fetch password requests: ' + reqErr.message);
      return respond(200, { password_requests: reqs || [] });
    }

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

    let passwordRequests = [];
    const { data: reqs } = await supabase
      .from('member_password_requests')
      .select('id, member_id, status, reason, review_notes, reviewed_by, reviewed_at, created_at, member:members(id, full_name, member_code, email, role, member_type, department)')
      .order('created_at', { ascending: false })
      .limit(100);
    if (reqs) passwordRequests = reqs;

    return respond(200, { members: data || [], password_requests: passwordRequests });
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

    // Provision / reset portal login credentials for a member (no email sent)
    if (body._action === 'provision_login') {
      const { id, password } = body;
      if (!id) return respondError(400, 'Member ID required');

      const { data: existing, error: fetchErr } = await supabase
        .from('members')
        .select(SAFE_ADMIN_MEMBER_COLS)
        .eq('id', id)
        .single();

      if (fetchErr || !existing) return respondError(404, 'Member not found');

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

      await auditLog('MEMBER_LOGIN_PROVISIONED', {
        success: true, ip, userAgent: ua,
        details: { memberId: id, memberCode },
      });

      return respond(200, {
        success: true,
        member: updated,
        member_code: memberCode,
        temporary_password: plainPassword,
      });
    }

    // Admin approval / rejection of member password-change requests
    if (body._action === 'review_password_request') {
      const { request_id, decision, review_notes } = body;
      if (!request_id) return respondError(400, 'Request ID required');
      if (!['approve', 'reject'].includes(decision)) {
        return respondError(400, 'Decision must be approve or reject');
      }

      const { data: reqRow, error: reqFindErr } = await supabase
        .from('member_password_requests')
        .select('*')
        .eq('id', request_id)
        .single();

      if (reqFindErr || !reqRow) return respondError(404, 'Password request not found');
      if (reqRow.status !== 'pending') {
        return respondError(400, `Request has already been ${reqRow.status}`);
      }

      const nowIso = new Date().toISOString();
      const note = sanitizeText(review_notes, 500) || null;
      const reviewer = session.email || 'Admin';

      if (decision === 'approve') {
        const { error: memUpdErr } = await supabase
          .from('members')
          .update({
            password_hash: reqRow.new_password_hash,
            must_change_password: false,
          })
          .eq('id', reqRow.member_id);

        if (memUpdErr) return respondError(500, 'Failed to apply approved password');

        const { data: updatedReq, error: reqUpdErr } = await supabase
          .from('member_password_requests')
          .update({
            status: 'approved',
            review_notes: note,
            reviewed_by: reviewer,
            reviewed_at: nowIso,
          })
          .eq('id', request_id)
          .select('id, member_id, status, reason, review_notes, reviewed_by, reviewed_at, created_at')
          .single();

        if (reqUpdErr) return respondError(500, 'Password updated, but failed to update request status');

        await memberAuditLog(reqRow.member_id, 'PASSWORD_CHANGE_APPROVED', {
          success: true, ip, userAgent: ua, details: { requestId: request_id, reviewedBy: reviewer },
        });
        await auditLog('MEMBER_PASSWORD_APPROVED', {
          success: true, ip, userAgent: ua, details: { memberId: reqRow.member_id, requestId: request_id },
        });

        return respond(200, { success: true, request: updatedReq, message: 'Password change approved and applied.' });
      } else {
        const { data: updatedReq, error: reqUpdErr } = await supabase
          .from('member_password_requests')
          .update({
            status: 'rejected',
            review_notes: note,
            reviewed_by: reviewer,
            reviewed_at: nowIso,
          })
          .eq('id', request_id)
          .select('id, member_id, status, reason, review_notes, reviewed_by, reviewed_at, created_at')
          .single();

        if (reqUpdErr) return respondError(500, 'Failed to reject password request');

        await memberAuditLog(reqRow.member_id, 'PASSWORD_CHANGE_REJECTED', {
          success: false, ip, userAgent: ua, details: { requestId: request_id, reviewedBy: reviewer, note },
        });
        await auditLog('MEMBER_PASSWORD_REJECTED', {
          success: true, ip, userAgent: ua, details: { memberId: reqRow.member_id, requestId: request_id },
        });

        return respond(200, { success: true, request: updatedReq, message: 'Password change request rejected.' });
      }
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

      provisioned = {
        member_code: memberCode,
        temporary_password: plainPassword,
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
