/**
 * /api/admin-attendance
 * Admin-only Attendance Logs & Excel (.xlsx) Export
 * GET              — List all member attendance logs with filters & summary
 * GET ?format=xlsx — Download multi-sheet Excel workbook (.xlsx)
 */

const {
  getSupabase, respond, respondError, handleOptions,
  validateSession,
} = require('./utils/shared');
const { buildWorkbookXlsx } = require('./utils/xlsx-builder');

function fmtDateTime(iso) {
  if (!iso) return 'Active / Still Checked In';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return handleOptions();
  if (event.httpMethod !== 'GET') return respondError(405, 'Method not allowed');

  const session = await validateSession(event);
  if (!session) return respondError(401, 'Unauthorized');

  const supabase = getSupabase();
  const params = event.queryStringParameters || {};

  try {
    let query = supabase
      .from('member_attendance')
      .select('*')
      .order('check_in_at', { ascending: false })
      .limit(2000);

    if (params.member_id) query = query.eq('member_id', params.member_id);
    if (params.work_mode === 'college' || params.work_mode === 'wfh') {
      query = query.eq('work_mode', params.work_mode);
    }
    if (params.from && /^\d{4}-\d{2}-\d{2}/.test(params.from)) {
      query = query.gte('check_in_at', `${params.from.slice(0, 10)}T00:00:00.000Z`);
    }
    if (params.to && /^\d{4}-\d{2}-\d{2}/.test(params.to)) {
      query = query.lte('check_in_at', `${params.to.slice(0, 10)}T23:59:59.999Z`);
    }

    const [attRes, memRes] = await Promise.all([
      query,
      supabase
        .from('members')
        .select('id, full_name, email, member_code, member_type, department, role, status, account_active')
        .order('full_name', { ascending: true }),
    ]);

    if (attRes.error) {
      return respondError(500, 'Failed to fetch attendance logs: ' + attRes.error.message);
    }

    const members = memRes.data || [];
    const memberMap = {};
    for (const m of members) memberMap[m.id] = m;

    const records = (attRes.data || []).map(r => {
      const m = memberMap[r.member_id] || {};
      return {
        ...r,
        member_name: m.full_name || 'Unknown Member',
        member_code: m.member_code || '—',
        member_type: m.member_type || 'student',
        member_email: m.email || '—',
        department: m.department || '—',
      };
    });

    // Export as genuine .xlsx workbook
    if (params.format === 'xlsx') {
      const summaryMap = new Map();
      for (const m of members) {
        if (!m.account_active && !records.some(r => r.member_id === m.id)) continue;
        summaryMap.set(m.id, {
          code: m.member_code || '—',
          name: m.full_name,
          type: (m.member_type || 'student').toUpperCase(),
          dept: m.department || '—',
          email: m.email || '—',
          totalSessions: 0,
          collegeSessions: 0,
          wfhSessions: 0,
          totalMinutes: 0,
          collegeMinutes: 0,
          wfhMinutes: 0,
          lastCheckIn: '',
        });
      }

      for (const r of records) {
        if (!summaryMap.has(r.member_id)) {
          summaryMap.set(r.member_id, {
            code: r.member_code,
            name: r.member_name,
            type: r.member_type.toUpperCase(),
            dept: r.department,
            email: r.member_email,
            totalSessions: 0,
            collegeSessions: 0,
            wfhSessions: 0,
            totalMinutes: 0,
            collegeMinutes: 0,
            wfhMinutes: 0,
            lastCheckIn: '',
          });
        }
        const s = summaryMap.get(r.member_id);
        const mins = r.duration_minutes || 0;
        s.totalSessions += 1;
        s.totalMinutes += mins;
        if (r.work_mode === 'wfh') {
          s.wfhSessions += 1;
          s.wfhMinutes += mins;
        } else {
          s.collegeSessions += 1;
          s.collegeMinutes += mins;
        }
        if (!s.lastCheckIn) s.lastCheckIn = fmtDateTime(r.check_in_at);
      }

      const summaryRows = [
        [
          'Member ID', 'Full Name', 'Role Type', 'Department', 'Email',
          'Total Sessions', 'In-College Sessions', 'WFH Sessions',
          'Total Hours', 'In-College Hours', 'WFH Hours', 'Latest Check-In',
        ],
        ...Array.from(summaryMap.values()).map(s => [
          s.code,
          s.name,
          s.type,
          s.dept,
          s.email,
          s.totalSessions,
          s.collegeSessions,
          s.wfhSessions,
          Number((s.totalMinutes / 60).toFixed(2)),
          Number((s.collegeMinutes / 60).toFixed(2)),
          Number((s.wfhMinutes / 60).toFixed(2)),
          s.lastCheckIn || 'Never',
        ]),
      ];

      const detailRows = [
        [
          'Member ID', 'Member Name', 'Type', 'Department', 'Work Mode',
          'Check-In Time', 'Check-Out Time', 'Duration (Mins)', 'Duration (Hours)',
          'Project', 'Work Details', 'Notes',
        ],
        ...records.map(r => [
          r.member_code,
          r.member_name,
          (r.member_type || 'student').toUpperCase(),
          r.department,
          r.work_mode === 'wfh' ? 'Work From Home' : 'In College',
          fmtDateTime(r.check_in_at),
          fmtDateTime(r.check_out_at),
          r.duration_minutes || 0,
          Number(((r.duration_minutes || 0) / 60).toFixed(2)),
          r.project_title || 'General Lab Work',
          r.work_summary || '',
          r.notes || '',
        ]),
      ];

      const xlsxBuf = buildWorkbookXlsx([
        {
          name: 'Member Summary',
          rows: summaryRows,
          colWidths: [16, 24, 12, 20, 28, 15, 18, 14, 13, 16, 13, 24],
        },
        {
          name: 'Attendance Logs',
          rows: detailRows,
          colWidths: [16, 24, 12, 18, 18, 22, 22, 16, 16, 26, 44, 28],
        },
      ]);

      const dateStamp = new Date().toISOString().slice(0, 10);
      return {
        statusCode: 200,
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="xr-lab-attendance-${dateStamp}.xlsx"`,
          'Cache-Control': 'no-store',
        },
        body: xlsxBuf.toString('base64'),
        isBase64Encoded: true,
      };
    }

    const activeNow = records.filter(r => !r.check_out_at).length;
    const totalMinutes = records.reduce((sum, r) => sum + (r.duration_minutes || 0), 0);
    const collegeCount = records.filter(r => r.work_mode !== 'wfh').length;
    const wfhCount = records.filter(r => r.work_mode === 'wfh').length;

    return respond(200, {
      records,
      members,
      stats: {
        totalRecords: records.length,
        activeNow,
        totalHours: Number((totalMinutes / 60).toFixed(1)),
        collegeCount,
        wfhCount,
      },
    });
  } catch (err) {
    console.error('Admin attendance error:', err.message);
    return respondError(500, 'Unable to process attendance request');
  }
};
