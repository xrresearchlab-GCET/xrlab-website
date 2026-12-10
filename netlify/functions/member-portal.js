/**
 * /api/member-portal
 * Protected Member Dashboard Operations (Students, Faculty, Incharge)
 * GET  — Load member overview (profile, attendance, projects, deadlines, collaborations, logs)
 * POST — Attendance check-in/out, profile update, project proposal, deadlines, collaboration requests
 */

const { z } = require('zod');
const {
  getSupabase, respond, respondError, handleOptions,
  validateMemberSession, validateMemberCSRF, memberAuditLog,
  sanitizeText, sanitizeHtml, validateUrl, sanitizeUrl, generateSlug, getClientIP,
} = require('./utils/shared');

const ProjectProposalSchema = z.object({
  title: z.string().min(1).max(200),
  short_description: z.string().max(500).optional().default(''),
  description: z.string().max(20000).optional().default(''),
  project_type: z.enum(['experiential', 'individual', 'outsourcing', 'group']).default('individual'),
  research_division: z.string().max(100).optional().default(''),
  status: z.enum(['concept', 'ongoing', 'prototype', 'completed']).default('concept'),
  year: z.number().int().min(2020).max(2100).optional().nullable(),
  objectives: z.string().max(5000).optional().default(''),
  expected_outcome: z.string().max(5000).optional().default(''),
  technologies: z.array(z.string().max(100)).optional().default([]),
  tags: z.array(z.string().max(50)).optional().default([]),
  team_members: z.array(z.string().max(200)).optional().default([]),
  mentor: z.string().max(200).optional().default(''),
  client_name: z.string().max(200).optional().default(''),
  show_client_publicly: z.boolean().optional().default(false),
  scope: z.string().max(5000).optional().default(''),
  student_name: z.string().max(200).optional().default(''),
  concept_image_url: z.string().max(2000).optional().default(''),
  concept_document_url: z.string().max(2000).optional().default(''),
  webgl_url: z.string().max(2000).optional().default(''),
  documentation_url: z.string().max(2000).optional().default(''),
  report_url: z.string().max(2000).optional().default(''),
  demo_video_url: z.string().max(2000).optional().default(''),
  github_url: z.string().max(2000).optional().default(''),
  additional_resource_url: z.string().max(2000).optional().default(''),
});

async function userCanManageDeadline(supabase, deadlineId, memberId) {
  const { data: deadline } = await supabase
    .from('member_project_deadlines')
    .select('*')
    .eq('id', deadlineId)
    .maybeSingle();

  if (!deadline) return { allowed: false, deadline: null };
  if (deadline.owner_member_id === memberId) return { allowed: true, deadline, isOwner: true };

  const { data: collab } = await supabase
    .from('deadline_collaborators')
    .select('id, status')
    .eq('deadline_id', deadlineId)
    .eq('target_member_id', memberId)
    .eq('status', 'accepted')
    .maybeSingle();

  return { allowed: !!collab, deadline, isOwner: false };
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return handleOptions();

  const auth = await validateMemberSession(event);
  if (!auth) return respondError(401, 'Authentication required');

  const member = auth.member;
  const supabase = getSupabase();
  const ip = getClientIP(event);
  const ua = event.headers['user-agent'] || '';

  // ── GET: Portal overview ──
  if (event.httpMethod === 'GET') {
    try {
      const sinceDate = new Date(Date.now() - 95 * 24 * 60 * 60 * 1000).toISOString();

      const [
        attRes,
        allProjRes,
        ownDeadlinesRes,
        collabRes,
        teammatesRes,
        logsRes,
      ] = await Promise.all([
        supabase
          .from('member_attendance')
          .select('*')
          .eq('member_id', member.id)
          .gte('check_in_at', sinceDate)
          .order('check_in_at', { ascending: false })
          .limit(300),
        supabase
          .from('projects')
          .select('id, title, slug, short_description, project_type, research_division, status, year, team_members, mentor, student_name, technologies, concept_image_url, concept_document_url, webgl_url, github_url, documentation_url, report_url, demo_video_url, additional_resource_url, approval_status, submitted_by_member_id, review_notes, published, created_at')
          .order('created_at', { ascending: false }),
        supabase
          .from('member_project_deadlines')
          .select('*')
          .eq('owner_member_id', member.id)
          .order('deadline_date', { ascending: true }),
        supabase
          .from('deadline_collaborators')
          .select('*')
          .or(`requester_member_id.eq.${member.id},target_member_id.eq.${member.id}`)
          .order('created_at', { ascending: false }),
        supabase
          .from('members')
          .select('id, full_name, member_code, role, member_type, department, status, fallback_image_url')
          .eq('status', 'PRESENT')
          .order('full_name', { ascending: true }),
        supabase
          .from('member_activity_logs')
          .select('id, action, success, ip_address, details, created_at')
          .eq('member_id', member.id)
          .order('created_at', { ascending: false })
          .limit(40),
      ]);

      const attendance = attRes.data || [];
      const activeCheckIn = attendance.find(a => !a.check_out_at) || null;

      // Compute summary metrics
      const now = Date.now();
      const todayKey = new Date().toISOString().slice(0, 10);
      const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
      const monthAgo = now - 30 * 24 * 60 * 60 * 1000;

      let todayMinutes = 0;
      let weekMinutes = 0;
      let monthMinutes = 0;
      let totalMinutes = 0;
      let collegeMinutes = 0;
      let wfhMinutes = 0;

      for (const a of attendance) {
        const mins = a.duration_minutes || 0;
        const ts = new Date(a.check_in_at).getTime();
        totalMinutes += mins;
        if (a.work_mode === 'wfh') wfhMinutes += mins;
        else collegeMinutes += mins;
        if (a.check_in_at && a.check_in_at.slice(0, 10) === todayKey) todayMinutes += mins;
        if (ts >= weekAgo) weekMinutes += mins;
        if (ts >= monthAgo) monthMinutes += mins;
      }

      // Projects relevant to this member + published lab projects list
      const allProjects = allProjRes.data || [];
      const memberNameLower = (member.full_name || '').trim().toLowerCase();
      const myProjects = allProjects.filter(p => {
        if (p.submitted_by_member_id === member.id) return true;
        if (p.student_name && memberNameLower && p.student_name.toLowerCase().includes(memberNameLower)) return true;
        if (Array.isArray(p.team_members) && memberNameLower) {
          return p.team_members.some(tm => String(tm).toLowerCase().includes(memberNameLower));
        }
        return false;
      });

      const publishedProjects = allProjects.filter(p =>
        p.published === true && (!p.approval_status || p.approval_status === 'approved')
      );

      // Accepted shared deadlines where member is collaborator
      const allCollabs = collabRes.data || [];
      const acceptedCollabDeadlineIds = allCollabs
        .filter(c => c.target_member_id === member.id && c.status === 'accepted')
        .map(c => c.deadline_id);

      let sharedDeadlines = [];
      if (acceptedCollabDeadlineIds.length > 0) {
        const { data: sd } = await supabase
          .from('member_project_deadlines')
          .select('*')
          .in('id', acceptedCollabDeadlineIds)
          .order('deadline_date', { ascending: true });
        sharedDeadlines = sd || [];
      }

      // Also fetch deadline info for incoming pending collab invites
      const inviteDeadlineIds = allCollabs
        .filter(c => c.target_member_id === member.id && c.status === 'pending')
        .map(c => c.deadline_id);
      let inviteDeadlinesMap = {};
      if (inviteDeadlineIds.length > 0) {
        const { data: invD } = await supabase
          .from('member_project_deadlines')
          .select('id, title, project_title, deadline_date, priority')
          .in('id', inviteDeadlineIds);
        for (const d of (invD || [])) inviteDeadlinesMap[d.id] = d;
      }

      // Member lookup map for names
      const teammates = teammatesRes.data || [];
      const memberMap = {};
      for (const t of teammates) memberMap[t.id] = t;

      // Merge own + shared deadlines cleanly
      const deadlineMap = new Map();
      for (const d of (ownDeadlinesRes.data || [])) {
        deadlineMap.set(d.id, { ...d, is_owner: true, collaborators: [] });
      }
      for (const d of sharedDeadlines) {
        if (!deadlineMap.has(d.id)) {
          deadlineMap.set(d.id, {
            ...d,
            is_owner: false,
            owner_name: memberMap[d.owner_member_id]?.full_name || 'Lab Member',
            collaborators: [],
          });
        }
      }

      // Fetch collaborators on all visible deadlines
      const visibleDeadlineIds = Array.from(deadlineMap.keys());
      if (visibleDeadlineIds.length > 0) {
        const { data: visCollabs } = await supabase
          .from('deadline_collaborators')
          .select('*')
          .in('deadline_id', visibleDeadlineIds);

        for (const c of (visCollabs || [])) {
          const dl = deadlineMap.get(c.deadline_id);
          if (dl) {
            dl.collaborators.push({
              ...c,
              target_name: memberMap[c.target_member_id]?.full_name || 'Member',
              target_code: memberMap[c.target_member_id]?.member_code || '',
              requester_name: memberMap[c.requester_member_id]?.full_name || 'Member',
            });
          }
        }
      }

      const enrichedCollabs = allCollabs.map(c => {
        const dl = deadlineMap.get(c.deadline_id) || inviteDeadlinesMap[c.deadline_id] || null;
        return {
          ...c,
          requester_name: memberMap[c.requester_member_id]?.full_name || 'Lab Member',
          target_name: memberMap[c.target_member_id]?.full_name || 'Lab Member',
          deadline_title: dl?.title || 'Project Deadline',
          project_title: dl?.project_title || '',
          current_deadline_date: dl?.deadline_date || null,
        };
      });

      return respond(200, {
        member,
        activeCheckIn,
        attendance,
        stats: {
          todayMinutes,
          weekMinutes,
          monthMinutes,
          totalMinutes,
          collegeMinutes,
          wfhMinutes,
          sessionCount: attendance.length,
        },
        myProjects,
        publishedProjects,
        deadlines: Array.from(deadlineMap.values()),
        collaborations: enrichedCollabs,
        teammates: teammates.filter(t => t.id !== member.id),
        activityLogs: logsRes.data || [],
      });
    } catch (err) {
      console.error('Member portal GET error:', err.message);
      return respondError(500, 'Unable to load portal data');
    }
  }

  // Mutating operations require CSRF
  if (!validateMemberCSRF(event)) {
    return respondError(403, 'Invalid CSRF token');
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

  const action = body._action || body.action;

  try {
    // ── 1. CHECK IN (Welcome!) ──
    if (action === 'check_in') {
      const { data: openSession } = await supabase
        .from('member_attendance')
        .select('id')
        .eq('member_id', member.id)
        .is('check_out_at', null)
        .maybeSingle();

      if (openSession) {
        return respondError(400, 'You already have an active check-in session. Please check out first.');
      }

      const workMode = body.work_mode === 'wfh' ? 'wfh' : 'college';
      const projectId = body.project_id || null;
      const projectTitle = sanitizeText(body.project_title || '', 200) || null;
      const workSummary = sanitizeText(body.work_summary || '', 2000) || null;

      const { data: created, error } = await supabase
        .from('member_attendance')
        .insert({
          member_id: member.id,
          work_mode: workMode,
          check_in_at: new Date().toISOString(),
          project_id: projectId,
          project_title: projectTitle,
          work_summary: workSummary,
        })
        .select('*')
        .single();

      if (error) return respondError(500, 'Failed to check in: ' + error.message);

      await memberAuditLog(member.id, 'CHECK_IN', {
        success: true, ip, userAgent: ua,
        details: { work_mode: workMode, project_title: projectTitle },
      });

      return respond(201, { attendance: created, message: 'Checked in successfully!' });
    }

    // ── 2. CHECK OUT (Leaving So Soon!) ──
    if (action === 'check_out') {
      const { data: openSession } = await supabase
        .from('member_attendance')
        .select('*')
        .eq('member_id', member.id)
        .is('check_out_at', null)
        .order('check_in_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!openSession) {
        return respondError(400, 'No active check-in session found.');
      }

      const workSummary = sanitizeText(body.work_summary || openSession.work_summary || '', 3000);
      if (!workSummary) {
        return respondError(400, 'Please briefly describe what you worked on before checking out.');
      }

      const now = new Date();
      const startMs = new Date(openSession.check_in_at).getTime();
      const durationMinutes = Math.max(1, Math.round((now.getTime() - startMs) / 60000));

      const updates = {
        check_out_at: now.toISOString(),
        duration_minutes: durationMinutes,
        work_summary: workSummary,
      };
      if (body.project_id !== undefined) updates.project_id = body.project_id || null;
      if (body.project_title !== undefined) updates.project_title = sanitizeText(body.project_title || '', 200) || null;
      if (body.notes !== undefined) updates.notes = sanitizeText(body.notes || '', 2000) || null;

      const { data: updated, error } = await supabase
        .from('member_attendance')
        .update(updates)
        .eq('id', openSession.id)
        .select('*')
        .single();

      if (error) return respondError(500, 'Failed to check out: ' + error.message);

      await memberAuditLog(member.id, 'CHECK_OUT', {
        success: true, ip, userAgent: ua,
        details: { duration_minutes: durationMinutes, work_mode: openSession.work_mode },
      });

      return respond(200, { attendance: updated, message: 'Checked out successfully!' });
    }

    // ── 3. UPDATE PAST ATTENDANCE WORK DETAILS ──
    if (action === 'update_attendance') {
      const { id } = body;
      if (!id) return respondError(400, 'Attendance record ID required');

      const updates = {};
      if (body.work_summary !== undefined) updates.work_summary = sanitizeText(body.work_summary, 3000);
      if (body.work_mode === 'college' || body.work_mode === 'wfh') updates.work_mode = body.work_mode;
      if (body.project_id !== undefined) updates.project_id = body.project_id || null;
      if (body.project_title !== undefined) updates.project_title = sanitizeText(body.project_title, 200) || null;
      if (body.notes !== undefined) updates.notes = sanitizeText(body.notes, 2000) || null;

      const { data: updated, error } = await supabase
        .from('member_attendance')
        .update(updates)
        .eq('id', id)
        .eq('member_id', member.id)
        .select('*')
        .single();

      if (error || !updated) return respondError(404, 'Attendance record not found');
      return respond(200, { attendance: updated });
    }

    // ── 4. UPDATE OWN PROFILE (Synced to About -> Lab Members section) ──
    if (action === 'update_profile') {
      const fullName = sanitizeText(body.full_name, 200);
      if (!fullName) return respondError(400, 'Full name is required');

      for (const f of ['model_url', 'fallback_image_url', 'public_profile_url']) {
        if (body[f] && !validateUrl(body[f])) {
          return respondError(400, `Invalid URL for ${f}`);
        }
      }

      const profileUpdates = {
        full_name: fullName,
        phone: sanitizeText(body.phone || '', 50) || null,
        role: sanitizeText(body.role || member.role || 'Member', 200),
        tagline: sanitizeText(body.tagline || '', 500) || null,
        about: sanitizeText(body.about || '', 5000) || null,
        department: sanitizeText(body.department || '', 150) || null,
        roll_or_emp_id: sanitizeText(body.roll_or_emp_id || '', 100) || null,
        model_url: body.model_url ? sanitizeUrl(body.model_url, 1000) : null,
        fallback_image_url: body.fallback_image_url ? sanitizeUrl(body.fallback_image_url, 1000) : null,
        public_profile_url: body.public_profile_url ? sanitizeUrl(body.public_profile_url, 1000) : null,
        show_email_publicly: body.show_email_publicly === true,
      };

      const { data: updated, error } = await supabase
        .from('members')
        .update(profileUpdates)
        .eq('id', member.id)
        .select('id, full_name, email, phone, role, tagline, about, status, is_lead, model_url, model_format, fallback_image_url, public_profile_url, show_email_publicly, display_order, joined_at, member_code, member_type, department, roll_or_emp_id, account_active, must_change_password, last_login_at')
        .single();

      if (error) return respondError(500, 'Failed to update profile: ' + error.message);

      await memberAuditLog(member.id, 'PROFILE_UPDATED', { success: true, ip, userAgent: ua });
      return respond(200, { member: updated, message: 'Profile updated and synced to Lab Members page!' });
    }

    // ── 5. PROPOSE / UPLOAD PROJECT (Goes to XR Admin for Approval) ──
    if (action === 'propose_project') {
      const parsed = ProjectProposalSchema.safeParse(body);
      if (!parsed.success) {
        return respondError(400, `Validation error: ${parsed.error.issues.map(i => i.message).join(', ')}`);
      }

      const d = parsed.data;
      let slug = generateSlug(d.title) || `project-${Date.now().toString(36)}`;
      const { data: existingSlug } = await supabase
        .from('projects')
        .select('id')
        .eq('slug', slug)
        .maybeSingle();

      if (existingSlug) {
        slug = `${slug}-${Date.now().toString(36)}`;
      }

      const teamMembers = Array.isArray(d.team_members) ? d.team_members.map(t => sanitizeText(t, 200)).filter(Boolean) : [];
      if (!teamMembers.some(t => t.toLowerCase() === member.full_name.toLowerCase())) {
        teamMembers.unshift(member.full_name);
      }

      const insertPayload = {
        title: sanitizeText(d.title, 200),
        slug,
        short_description: sanitizeHtml(sanitizeText(d.short_description, 500)),
        description: sanitizeHtml(sanitizeText(d.description, 20000), ['p', 'br', 'strong', 'em', 'ul', 'ol', 'li', 'h3', 'h4']),
        project_type: d.project_type,
        research_division: sanitizeText(d.research_division, 100),
        status: d.status,
        year: d.year || new Date().getFullYear(),
        objectives: sanitizeHtml(sanitizeText(d.objectives, 5000)),
        expected_outcome: sanitizeHtml(sanitizeText(d.expected_outcome, 5000)),
        technologies: d.technologies.map(t => sanitizeText(t, 100)).filter(Boolean),
        tags: d.tags.map(t => sanitizeText(t, 50)).filter(Boolean),
        team_members: teamMembers,
        mentor: sanitizeText(d.mentor, 200),
        client_name: sanitizeText(d.client_name, 200),
        show_client_publicly: !!d.show_client_publicly,
        scope: sanitizeHtml(sanitizeText(d.scope, 5000)),
        student_name: sanitizeText(d.student_name || (d.project_type === 'individual' ? member.full_name : ''), 200),
        concept_image_url: sanitizeUrl(d.concept_image_url) || '',
        concept_document_url: sanitizeUrl(d.concept_document_url) || '',
        webgl_url: sanitizeUrl(d.webgl_url) || '',
        documentation_url: sanitizeUrl(d.documentation_url) || '',
        report_url: sanitizeUrl(d.report_url) || '',
        demo_video_url: sanitizeUrl(d.demo_video_url) || '',
        github_url: sanitizeUrl(d.github_url) || '',
        additional_resource_url: sanitizeUrl(d.additional_resource_url) || '',
        featured: false,
        published: false,
        approval_status: 'pending',
        submitted_by_member_id: member.id,
        created_by: member.member_code || member.email || member.full_name,
      };

      const { data: created, error } = await supabase
        .from('projects')
        .insert(insertPayload)
        .select('*')
        .single();

      if (error) {
        console.error('Member project proposal error:', error.message);
        return respondError(500, 'Failed to submit project proposal: ' + error.message);
      }

      await memberAuditLog(member.id, 'PROJECT_PROPOSED', {
        success: true, ip, userAgent: ua,
        details: { project_id: created.id, title: created.title },
      });

      return respond(201, {
        project: created,
        message: 'Project submitted to XR Lab Admin for verification and approval!',
      });
    }

    // ── 6. PROJECT DEADLINES CALENDAR CRUD ──
    if (action === 'create_deadline') {
      const title = sanitizeText(body.title, 200);
      const projectTitle = sanitizeText(body.project_title, 200);
      const deadlineDate = body.deadline_date;

      if (!title || !projectTitle || !deadlineDate || !/^\d{4}-\d{2}-\d{2}$/.test(deadlineDate)) {
        return respondError(400, 'Title, project name, and valid deadline date (YYYY-MM-DD) are required');
      }

      const validStatus = ['upcoming', 'in_progress', 'completed', 'missed'].includes(body.status) ? body.status : 'upcoming';
      const validPriority = ['low', 'medium', 'high', 'critical'].includes(body.priority) ? body.priority : 'medium';

      const { data: created, error } = await supabase
        .from('member_project_deadlines')
        .insert({
          project_id: body.project_id || null,
          project_title: projectTitle,
          owner_member_id: member.id,
          title,
          description: sanitizeText(body.description || '', 2000) || null,
          deadline_date: deadlineDate,
          status: validStatus,
          priority: validPriority,
        })
        .select('*')
        .single();

      if (error) return respondError(500, 'Failed to create deadline: ' + error.message);

      return respond(201, { deadline: created });
    }

    if (action === 'update_deadline') {
      const { id } = body;
      if (!id) return respondError(400, 'Deadline ID required');

      const access = await userCanManageDeadline(supabase, id, member.id);
      if (!access.allowed) return respondError(403, 'You do not have permission to edit this deadline');

      const updates = {};
      if (body.title !== undefined) updates.title = sanitizeText(body.title, 200);
      if (body.project_title !== undefined) updates.project_title = sanitizeText(body.project_title, 200);
      if (body.project_id !== undefined) updates.project_id = body.project_id || null;
      if (body.description !== undefined) updates.description = sanitizeText(body.description, 2000) || null;
      if (body.deadline_date !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(body.deadline_date)) {
        updates.deadline_date = body.deadline_date;
      }
      if (['upcoming', 'in_progress', 'completed', 'missed'].includes(body.status)) {
        updates.status = body.status;
      }
      if (['low', 'medium', 'high', 'critical'].includes(body.priority)) {
        updates.priority = body.priority;
      }

      const { data: updated, error } = await supabase
        .from('member_project_deadlines')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();

      if (error) return respondError(500, 'Failed to update deadline');
      return respond(200, { deadline: updated });
    }

    if (action === 'delete_deadline') {
      const { id } = body;
      if (!id) return respondError(400, 'Deadline ID required');

      const { error } = await supabase
        .from('member_project_deadlines')
        .delete()
        .eq('id', id)
        .eq('owner_member_id', member.id);

      if (error) return respondError(500, 'Failed to delete deadline');
      return respond(200, { success: true });
    }

    // ── 7. DEADLINE COLLABORATION (REQUEST-ACCEPT SYSTEM) ──
    if (action === 'request_collaboration') {
      const { deadline_id, target_member_id, proposed_deadline_date, message } = body;
      if (!deadline_id || !target_member_id) {
        return respondError(400, 'Deadline and collaborator member are required');
      }
      if (target_member_id === member.id) {
        return respondError(400, 'You cannot invite yourself');
      }

      const access = await userCanManageDeadline(supabase, deadline_id, member.id);
      if (!access.allowed) return respondError(403, 'You cannot share this deadline');

      const cleanDate = (proposed_deadline_date && /^\d{4}-\d{2}-\d{2}$/.test(proposed_deadline_date))
        ? proposed_deadline_date
        : access.deadline.deadline_date;

      const { data: collab, error } = await supabase
        .from('deadline_collaborators')
        .upsert({
          deadline_id,
          requester_member_id: member.id,
          target_member_id,
          status: 'pending',
          proposed_deadline_date: cleanDate,
          message: sanitizeText(message || '', 500) || null,
          responded_at: null,
        }, { onConflict: 'deadline_id,target_member_id' })
        .select('*')
        .single();

      if (error) return respondError(500, 'Failed to send collaboration request: ' + error.message);
      return respond(201, { collaboration: collab, message: 'Collaboration request sent!' });
    }

    if (action === 'respond_collaboration') {
      const { collaboration_id, decision, proposed_deadline_date } = body;
      if (!collaboration_id || !['accepted', 'declined'].includes(decision)) {
        return respondError(400, 'Valid collaboration_id and decision (accepted/declined) required');
      }

      const { data: existing } = await supabase
        .from('deadline_collaborators')
        .select('*')
        .eq('id', collaboration_id)
        .eq('target_member_id', member.id)
        .single();

      if (!existing) return respondError(404, 'Collaboration request not found');

      const updateFields = {
        status: decision,
        responded_at: new Date().toISOString(),
      };
      if (proposed_deadline_date && /^\d{4}-\d{2}-\d{2}$/.test(proposed_deadline_date)) {
        updateFields.proposed_deadline_date = proposed_deadline_date;
      }

      const { data: updated, error } = await supabase
        .from('deadline_collaborators')
        .update(updateFields)
        .eq('id', collaboration_id)
        .select('*')
        .single();

      if (error) return respondError(500, 'Failed to respond to collaboration request');

      // If accepted and a new deadline date was proposed/agreed, update the deadline date
      if (decision === 'accepted' && updateFields.proposed_deadline_date) {
        await supabase
          .from('member_project_deadlines')
          .update({ deadline_date: updateFields.proposed_deadline_date })
          .eq('id', existing.deadline_id);
      }

      return respond(200, {
        collaboration: updated,
        message: decision === 'accepted' ? 'Collaboration accepted! Deadline added to your calendar.' : 'Collaboration request declined.',
      });
    }

    return respondError(400, 'Unsupported action');
  } catch (err) {
    console.error('Member portal POST error:', err.message);
    return respondError(500, 'An error occurred');
  }
};
