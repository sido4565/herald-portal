// ============================================================
// admin-app.js — Herald Admin Panel
// ============================================================

const $  = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));

// ---------- CSV helpers ----------
function toCSV(rows) {
  return rows.map(row =>
    row.map(cell => {
      const s = String(cell ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }).join(',')
  ).join('\n');
}

function downloadCSV(filename, csv) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ---------- Theme ----------
function applyTheme() {
  const isDark = localStorage.getItem('theme') === 'dark';
  document.body.classList.toggle('dark', isDark);
  document.documentElement.classList.remove('dark-preload');
  updateThemeLabel();
}
applyTheme();

function toggleTheme() {
  const isDark = document.body.classList.toggle('dark');
  localStorage.setItem('theme', isDark ? 'dark' : 'light');
  updateThemeLabel();
}

function updateThemeLabel() {
  const btn = document.getElementById('themeToggle');
  if (!btn) return;
  btn.textContent = document.body.classList.contains('dark') ? 'Light' : 'Dark';
}

// ---------- Toast ----------
function toast(msg, type = 'success') {
  const wrap = $('#toastWrap');
  if (!wrap) return;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = msg;
  wrap.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 300);
  }, 3000);
}

// ---------- API helper ----------
async function api(url, opts = {}) {
  const headers = new Headers(opts.headers || {});
  const hasBody = opts.body !== undefined && opts.body !== null;
  if (hasBody && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...opts,
    headers,
    body: hasBody
      ? (typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body))
      : undefined
  });
  if (res.status === 401 && !url.includes('/login')) {
    location.href = 'admin-login.html';
    return;
  }
  let data = {};
  try { data = await res.json(); } catch (_) {}
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

// ============================================================
// ADMIN LOGIN PAGE
// ============================================================
if ($('#adminLoginForm')) {
  $('#adminLoginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));
    const msg = $('#adminMsg');
    msg.textContent = '';
    try {
      await api('/api/admin/login', { method: 'POST', body: data });
      location.href = 'admin-dashboard.html';
    } catch (err) {
      msg.className = 'msg error';
      msg.textContent = err.message;
    }
  });

  const tgl = $('#themeToggle');
  if (tgl) tgl.addEventListener('click', toggleTheme);
}

// ============================================================
// ADMIN DASHBOARD
// ============================================================
if ($('#adminName')) {
  let coursesCache = [];
  let studentsCache = [];
  let ttCache = [];

  const themeBtn = $('#themeToggle');
  if (themeBtn) themeBtn.addEventListener('click', toggleTheme);

  (async () => {
    try {
      const me = await api('/api/admin/me');
      $('#adminName').textContent = me.name;
      $('#adminRole').textContent = me.role;
    } catch { return; }

    $('#adminLogoutBtn').addEventListener('click', async () => {
      try { await api('/api/admin/logout', { method: 'POST' }); } catch (_) {}
      location.href = 'admin-login.html';
    });

    $('#adminSecurityBtn')?.addEventListener('click', () => {
      openModal('Update admin login', [
        { name: 'currentPassword', label: 'Current password', type: 'password', required: true },
        { name: 'username', label: 'New username (optional)', placeholder: 'Leave blank to keep current username' },
        { name: 'newPassword', label: 'New password (optional)', type: 'password', placeholder: '12+ chars, upper/lower case and number' },
      ], async data => {
        const result = await api('/api/admin/account', { method: 'PUT', body: data });
        closeModal();
        toast(`Admin login updated for ${result.username}.`);
      });
    });

    $$('.admin-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        $$('.admin-tab').forEach(t => t.classList.remove('active'));
        $$('.admin-panel').forEach(p => p.classList.remove('active'));
        tab.classList.add('active');
        const panel = $(`#panel-${tab.dataset.panel}`);
        if (panel) panel.classList.add('active');
        loadPanel(tab.dataset.panel).catch(e => toast(e.message, 'error'));
      });
    });

    $('#modalCancel').addEventListener('click', closeModal);
    $('#modal').addEventListener('click', e => {
      if (e.target.id === 'modal') closeModal();
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !$('#modal').classList.contains('hidden')) closeModal();
    });

    wireButtons();
    await loadPanel('overview');
  })();

  async function loadPanel(name) {
    switch (name) {
      case 'overview':      return loadOverview();
      case 'lecturers':     return loadLecturers();
      case 'password-resets': return loadPasswordResetRequests();
      case 'students':      return loadStudents();
      case 'admissions':    return loadAdmissions(); // <-- NEW
      case 'courses':       return loadCourses();
      case 'announcements': return loadAnnouncements();
      case 'jobs':          return loadJobs();
      case 'results':       return loadResults();
      case 'credentials':   return loadCredentials();
      case 'fees':          return loadFees();
      case 'timetable':     return loadTimetable();
      case 'assignments':   return loadAssignments();
      case 'attendance':    return loadAttendance();
      case 'lecturer-attendance': return loadLecturerAttendance();
      case 'materials':     return loadLibrary();
      case 'liveclasses':   return loadLiveClasses();
    }
  }

  async function loadLecturers() {
    const lecturers = await api('/api/admin/lecturers');
    const pending = lecturers.filter(l => !l.approved && l.status !== 'rejected');
    const all = lecturers.filter(l => l.approved);

    $('#pendingLecturersTable tbody').innerHTML = pending.map(l => `
      <tr>
        <td>${esc(l.staff_no)}</td>
        <td>
          <strong>${esc(l.name)}</strong><br>
          <span style="font-size:11px; color:var(--muted);">ID: ${esc(l.id_number || '—')}</span>
        </td>
        <td>${esc(l.specialization || 'Lecturer application')}</td>
        <td>
          ${esc(l.email)}<br>
          <span style="font-size:11px; color:var(--muted);">${esc(l.phone || '—')}</span>
        </td>
        <td>
          ${esc(l.location || '—')}<br>
          <span style="font-size:11px; color:var(--muted);">${esc(l.address || '—')}</span>
        </td>
        <td>
          ${l.cv_url ? `<a href="${l.cv_url}" target="_blank" class="btn-xs" style="margin-right:4px; text-decoration:none;">CV</a>` : ''}
          ${l.cover_letter_url ? `<a href="${l.cover_letter_url}" target="_blank" class="btn-xs" style="margin-right:4px; text-decoration:none;">Cover</a>` : ''}
          ${l.testimonials_url ? `<a href="${l.testimonials_url}" target="_blank" class="btn-xs" style="text-decoration:none;">Docs</a>` : ''}
        </td>
        <td>${new Date(l.created_at).toLocaleDateString()}</td>
        <td>
          <button class="btn-xs" data-act="approve-lect" data-id="${l.id}" type="button">Approve</button>
          <button class="btn-xs danger" data-act="reject-lect" data-id="${l.id}" type="button">Reject</button>
        </td>
      </tr>
    `).join('') || '<tr><td colspan="8" class="empty">No pending applications.</td></tr>';

    $('#lecturersTable tbody').innerHTML = all.map(l => `
      <tr>
        <td>${esc(l.staff_no)}</td>
        <td>${esc(l.name)}</td>
        <td>${esc(l.email)}</td>
        <td>${esc(l.qualification || '—')}</td>
        <td><span class="pill ${l.status === 'active' ? 'pill-green' : l.status === 'suspended' ? 'pill-red' : 'pill-amber'}">${esc(l.status)}</span></td>
        <td>
          <button class="btn-xs" data-act="assign-courses" data-id="${l.id}" data-name="${esc(l.name)}" type="button">📚 Assign Courses</button>
          <button class="btn-xs" data-act="reset-lecturer-pw" data-id="${l.id}" data-name="${esc(l.name)}" type="button">Reset Password</button>
          ${l.status === 'active'
            ? `<button class="btn-xs danger" data-act="suspend-lect" data-id="${l.id}" type="button">Suspend</button>`
            : `<button class="btn-xs" data-act="reactivate-lect" data-id="${l.id}" type="button">Reactivate</button>`}
          <button class="btn-xs danger" data-act="delete-lect" data-id="${l.id}" type="button">Delete</button>
        </td>
      </tr>
    `).join('') || '<tr><td colspan="6" class="empty">No approved lecturers.</td></tr>';

    wireLecturerActions();
  }

  async function loadPasswordResetRequests() {
    const requests = await api('/api/admin/password-reset-requests');
    const tbody = $('#passwordResetRequestsTable tbody');
    tbody.innerHTML = requests.map(r => `
      <tr>
        <td>${esc(r.account_number || '—')}<br><span class="pill pill-amber">${esc(r.account_type)}</span></td>
        <td>${esc(r.name || '—')}</td>
        <td>${esc(r.email)}</td>
        <td>${r.requested_at ? new Date(r.requested_at).toLocaleString() : '—'}</td>
        <td>
          <button class="btn-xs" data-reset-request-act="approve" data-id="${r.id}" type="button">Approve & Email</button>
          <button class="btn-xs danger" data-reset-request-act="reject" data-id="${r.id}" type="button">Reject</button>
        </td>
      </tr>`).join('') || '<tr><td colspan="5" class="empty">No pending password reset requests.</td></tr>';
    tbody.onclick = async event => {
      const button = event.target.closest('button[data-reset-request-act]');
      if (!button) return;
      const action = button.dataset.resetRequestAct;
      if (action === 'approve' && !confirm('Approve this reset? A temporary password will be emailed to the account address.')) return;
      button.disabled = true;
      try {
        if (action === 'approve') {
          const result = await api(`/api/admin/password-reset-requests/${button.dataset.id}/approve`, { method: 'POST' });
          toast(`Reset approved and temporary password emailed to ${result.email}.`);
        } else {
          await api(`/api/admin/password-reset-requests/${button.dataset.id}/reject`, { method: 'POST' });
          toast('Password reset request rejected.');
        }
        await loadPasswordResetRequests();
      } catch (err) {
        toast(err.message, 'error');
        button.disabled = false;
      }
    };
  }

  // ---------- Assign Courses to Lecturer Modal ----------
  async function openAssignCoursesModal(lecturerId, lecturerName) {
    try {
      const [allCourses, assigned] = await Promise.all([
        api('/api/admin/courses'),
        api(`/api/admin/lecturers/${lecturerId}/courses`),
      ]);

      const assignedIds = new Set(assigned.map(c => c.id));

      const overlay = document.createElement('div');
      overlay.className = 'modal-overlay';
      overlay.innerHTML = `
        <div class="modal" style="max-width: 640px;">
          <h3>Assign Courses — ${esc(lecturerName)}</h3>
          <p style="color: var(--muted); font-size: 13px; margin-bottom: 20px;">
            Check the courses this lecturer teaches. The lecturer will only see these courses in their dashboard.
          </p>
          <div id="assignList" style="max-height: 55vh; overflow-y: auto; border: 1px solid var(--border); border-radius: var(--radius); padding: 12px;">
            ${allCourses.map(c => `
              <label style="display: flex; align-items: center; gap: 12px; padding: 10px; border-radius: 6px; cursor: pointer; transition: background 0.15s;"
                     onmouseover="this.style.background='var(--bg-alt)'"
                     onmouseout="this.style.background='transparent'">
                <input type="checkbox" class="course-checkbox" data-course-id="${c.id}" ${assignedIds.has(c.id) ? 'checked' : ''}
                       style="width: 18px; height: 18px; cursor: pointer;" />
                <div style="flex: 1;">
                  <div style="font-family: monospace; font-size: 11px; color: var(--gold-500); font-weight: 700; letter-spacing: 0.05em;">${esc(c.code)}</div>
                  <div style="font-weight: 600; font-size: 14px; margin: 2px 0;">${esc(c.title)}</div>
                  <div style="font-size: 12px; color: var(--muted);">Trainer label: ${esc(c.trainer)} · ${c.enrolled_count} enrolled</div>
                </div>
              </label>
            `).join('')}
          </div>
          <div class="modal-actions">
            <button class="btn-ghost dark" type="button" data-close>Cancel</button>
            <button class="btn-primary" id="saveAssignmentsBtn" type="button">Save Assignments</button>
          </div>
        </div>`;
      document.body.appendChild(overlay);

      overlay.addEventListener('click', e => {
        if (e.target === overlay || e.target.closest('[data-close]')) overlay.remove();
      });

      overlay.querySelector('#saveAssignmentsBtn').addEventListener('click', async (e) => {
        const btn = e.target;
        btn.disabled = true;
        btn.textContent = 'Saving...';

        try {
          const checkboxes = overlay.querySelectorAll('.course-checkbox');
          const toAssign = [];
          const toRemove = [];

          checkboxes.forEach(cb => {
            const cid = Number(cb.dataset.courseId);
            const wasAssigned = assignedIds.has(cid);
            const isChecked = cb.checked;

            if (isChecked && !wasAssigned) toAssign.push(cid);
            if (!isChecked && wasAssigned) toRemove.push(cid);
          });

          for (const cid of toAssign) {
            await api(`/api/admin/lecturers/${lecturerId}/courses`, {
              method: 'POST',
              body: { course_id: cid },
            });
          }
          for (const cid of toRemove) {
            await api(`/api/admin/lecturers/${lecturerId}/courses/${cid}`, {
              method: 'DELETE',
            });
          }

          overlay.remove();
          toast(`Assignments saved (${toAssign.length} added, ${toRemove.length} removed)`);
          await loadLecturers();
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
          btn.textContent = 'Save Assignments';
        }
      });
    } catch (err) {
      toast('Could not open assignments: ' + err.message, 'error');
    }
  }

  function wireLecturerActions() {
    const handle = async (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const id = btn.dataset.id;
      const act = btn.dataset.act;
      try {
        if (act === 'approve-lect')    { await api(`/api/admin/lecturers/${id}/approve`, { method: 'POST' }); toast('Lecturer approved'); }
        if (act === 'reject-lect')     { if (!confirm('Reject?')) return; await api(`/api/admin/lecturers/${id}/reject`, { method: 'POST' }); toast('Lecturer rejected'); }
        if (act === 'suspend-lect')    { if (!confirm('Suspend this lecturer?')) return; await api(`/api/admin/lecturers/${id}/suspend`, { method: 'POST' }); toast('Lecturer suspended'); }
        if (act === 'reactivate-lect') { await api(`/api/admin/lecturers/${id}/reactivate`, { method: 'POST' }); toast('Lecturer reactivated'); }
        if (act === 'delete-lect')     { if (!confirm('Delete permanently?')) return; await api(`/api/admin/lecturers/${id}`, { method: 'DELETE' }); toast('Lecturer deleted'); }
        if (act === 'assign-courses')  { return openAssignCoursesModal(id, btn.dataset.name); }
        if (act === 'reset-lecturer-pw') { return resetLecturerPwd(id, btn.dataset.name); }
        await loadLecturers();
      } catch (err) { toast(err.message, 'error'); }
    };
    document.querySelector('#pendingLecturersTable').addEventListener('click', handle);
    document.querySelector('#lecturersTable').addEventListener('click', handle);
  }

  async function refreshCaches() {
    coursesCache = await api('/api/admin/courses');
    studentsCache = await api('/api/admin/students');
  }

  async function ensureCache() {
    if (!coursesCache.length || !studentsCache.length) await refreshCaches();
  }

  async function loadOverview() {
    const s = await api('/api/admin/stats');
    $('#statStudents').textContent      = s.students;
    $('#statCourses').textContent       = s.courses;
    $('#statEnrollments').textContent   = s.enrollments;
    $('#statAnnouncements').textContent = s.announcements;
  }

  // ---------- NEW: Admissions ----------
  async function loadAdmissions() {
    try {
      const r = await api('/api/admin/students');
      const pending = r.filter(s => s.status === 'pending');
      
        $('#admissionsTable tbody').innerHTML = pending.map(s => `
        <tr>
          <td>
            <strong>${esc(s.name)}</strong><br>
            <span style="font-size:11px; color:var(--muted);">ID: ${esc(s.id_number || '—')}</span>
          </td>
          <td>${esc(s.email)}</td>
          <td>${esc(s.course)}</td>
          <td>
            ${s.kcse_url ? `<a href="${s.kcse_url}" target="_blank" class="btn-xs" style="margin-right:4px; text-decoration:none;">KCSE</a>` : ''}
            ${s.completion_url ? `<a href="${s.completion_url}" target="_blank" class="btn-xs" style="text-decoration:none;">Cert</a>` : ''}
            ${(!s.kcse_url && !s.completion_url) ? '<span style="color:var(--muted); font-size:12px;">None</span>' : ''}
          </td>
          <td>${new Date(s.created_at).toLocaleDateString()}</td>
          <td>
            <button class="btn-xs" data-act="approve-student" data-id="${s.id}">Approve</button>
            <button class="btn-xs danger" data-act="reject-student" data-id="${s.id}">Reject</button>
          </td>
        </tr>
      `).join('') || '<tr><td colspan="6" class="empty">No pending applications.</td></tr>';

      // Wire buttons for the admissions table
      const tbody = $('#admissionsTable tbody');
      tbody.addEventListener('click', async (e) => {
        const btn = e.target.closest('button[data-act]');
        if (!btn) return;
        const id = btn.dataset.id;
        const act = btn.dataset.act;
        
        try {
          if (act === 'approve-student') {
            await api(`/api/admin/students/${id}/approve`, { method: 'POST' });
            toast('Student approved ✅');
          }
          if (act === 'reject-student') {
            if (!confirm('Reject this student?')) return;
            await api(`/api/admin/students/${id}/reject`, { method: 'POST' });
            toast('Student rejected', 'error');
          }
          await loadAdmissions();
        } catch (err) { toast(err.message, 'error'); }
      }, { once: true }); // Use once:true to prevent duplicate listeners if reloaded
    } catch (err) {
      toast('Could not load admissions: ' + err.message, 'error');
    }
  }

  let currentSubmit = null;
  function openModal(title, fields, onSubmit) {
    $('#modalTitle').textContent = title;
    const form = $('#modalForm');
    form.innerHTML = fields.map(f => {
      const req = f.required ? 'required' : '';
      const val = f.value ?? '';
      if (f.type === 'select') {
        const opts = [
          `<option value="">— Select —</option>`,
          ...f.options.map(o =>
            `<option value="${esc(o.value)}"${String(o.value) === String(val) ? ' selected' : ''}>${esc(o.label)}</option>`
          )
        ].join('');
        return `<label>${esc(f.label)}</label><select name="${esc(f.name)}" ${req}>${opts}</select>`;
      }
      if (f.type === 'textarea') {
        return `<label>${esc(f.label)}</label><textarea name="${esc(f.name)}" rows="4" ${req}>${esc(val)}</textarea>`;
      }
      return `<label>${esc(f.label)}</label><input name="${esc(f.name)}" type="${esc(f.type || 'text')}" value="${esc(val)}" ${req} />`;
    }).join('');

    form.onsubmit = async e => {
      e.preventDefault();
      if (!currentSubmit) return;
      const data = Object.fromEntries(new FormData(form));
      try {
        await currentSubmit(data);
        closeModal();
        toast('Changes saved.');
      } catch (err) {
        toast(err.message, 'error');
      }
    };
    currentSubmit = onSubmit;
    $('#modal').classList.remove('hidden');
    setTimeout(() => form.querySelector('input,select,textarea')?.focus(), 50);
  }

  function closeModal() {
    $('#modal').classList.add('hidden');
    currentSubmit = null;
  }

  function showCustomModal(title, bodyHtml, onReady) {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="modal" style="max-width:720px;">
        <h3>${title}</h3>
        ${bodyHtml}
        <div class="modal-actions">
          <button class="btn-ghost dark" data-close type="button">Close</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    overlay.addEventListener('click', e => {
      if (e.target === overlay || e.target.closest('[data-close]')) overlay.remove();
    });
    if (onReady) onReady(overlay);
  }

  function wireButtons() {
    $('#addStudentBtn').addEventListener('click', () => openModal('Add Student', [
  { name: 'reg_no',   label: 'Registration No (leave blank to auto-generate)' },
  { name: 'name',     label: 'Full Name',       required: true },
  { name: 'email',    label: 'Email', type: 'email', required: true },
  { name: 'password', label: 'Password', type: 'password', required: true },
  { name: 'course',   label: 'Course',          required: true }
], async d => {
  const r = await api('/api/admin/students', { method: 'POST', body: d });
  studentsCache = [];
  await loadStudents();
  toast(r.reg_no ? `Student added. Reg No: ${r.reg_no}` : 'Student added.');
  
  const bulkBtn = $('#bulkAssignBtn');
if (bulkBtn) bulkBtn.addEventListener('click', openBulkAssignModal);
}));

    $('#addCourseBtn').addEventListener('click', async () => {
  let lecturers = [];
  try {
    lecturers = await api('/api/admin/lecturers');
  } catch (_) {}

  openModal('Add Course', [
    { name: 'code',        label: 'Code', required: true },
    { name: 'title',       label: 'Title', required: true },
    { name: 'trainer',     label: 'Trainer (text, used if no lecturer assigned)' },
    { name: 'duration_weeks', label: 'Course duration (weeks)', type: 'number', value: 8, required: true },
    { name: 'fee',          label: 'Course fee (KES; blank uses catalog price or KES 3,000 admission fee)', type: 'number' },
    { name: 'lecturer_id', label: 'Assigned Lecturer', type: 'select',
      options: [{ value: '', label: '— None —' }].concat(
        lecturers.map(l => ({ value: l.id, label: `${l.name} — ${l.staff_no}` }))
      ) },
    { name: 'description', label: 'Description', type: 'textarea' }
  ], async d => {
    const payload = {
      code: d.code,
      title: d.title,
      trainer: d.trainer || 'Unassigned',
      duration_weeks: Number(d.duration_weeks),
      fee: d.fee ? Number(d.fee) : null,
      description: d.description,
    };
    await api('/api/admin/courses', { method: 'POST', body: payload });

    if (d.lecturer_id) {
      coursesCache = [];
      const refreshed = await api('/api/admin/courses');
      const newCourse = refreshed.find(c => c.code === d.code);
      if (newCourse) {
        await api(`/api/admin/courses/${newCourse.id}/assign`, {
          method: 'POST',
          body: { lecturer_id: Number(d.lecturer_id) },
        });
      }
    }
    coursesCache = [];
    await loadCourses();
  });
});

    $('#addAnnBtn').addEventListener('click', () => openModal('New Announcement', [
      { name: 'title', label: 'Title', required: true },
      { name: 'body',  label: 'Body', type: 'textarea', required: true }
    ], async d => {
      await api('/api/admin/announcements', { method: 'POST', body: d });
      await loadAnnouncements();
    }));

    $('#addJobBtn').addEventListener('click', () => openJobModal());

    $('#addResultBtn').addEventListener('click', async () => {
      try { await ensureCache(); } catch (e) { return toast(e.message, 'error'); }
      openModal('Add Result', [
        { name: 'student_id', label: 'Student', type: 'select', required: true,
          options: studentsCache.map(s => ({ value: s.id, label: `${s.reg_no} — ${s.name}` })) },
        { name: 'course_id', label: 'Course', type: 'select', required: true,
          options: coursesCache.map(c => ({ value: c.id, label: `${c.code} — ${c.title}` })) },
        { name: 'marks', label: 'Marks (0-100)', type: 'number', required: true },
        { name: 'term',  label: 'Term', value: 'Term 1 2025', required: true }
      ], async d => {
        d.student_id = Number(d.student_id);
        d.course_id  = Number(d.course_id);
        await api('/api/admin/results', { method: 'POST', body: d });
        await loadResults();
      });
    });

    $('#addFeeBtn').addEventListener('click', async () => {
      try { await ensureCache(); } catch (e) { return toast(e.message, 'error'); }
      openModal('Add Fee Record', [
        { name: 'student_id', label: 'Student', type: 'select', required: true,
          options: studentsCache.map(s => ({ value: s.id, label: `${s.reg_no} — ${s.name}` })) },
        { name: 'term',        label: 'Term', value: 'Term 1 2025', required: true },
        { name: 'amount_due',  label: 'Amount Due',  type: 'number', required: true },
        { name: 'amount_paid', label: 'Amount Paid', type: 'number', value: 0 }
      ], async d => {
        d.student_id = Number(d.student_id);
        await api('/api/admin/fees', { method: 'POST', body: d });
        await loadFees();
      });
    });

    const addLectBtn = $('#addLecturerBtn');
if (addLectBtn) {
  addLectBtn.addEventListener('click', () => openModal('Add Lecturer', [
    { name: 'name', label: 'Full Name', required: true },
    { name: 'email', label: 'Email', type: 'email', required: true },
    { name: 'phone', label: 'Phone' },
    { name: 'password', label: 'Password', type: 'password', required: true },
    { name: 'qualification', label: 'Qualification' },
    { name: 'specialization', label: 'Specialization' },
    { name: 'bio', label: 'Bio', type: 'textarea' },
  ], async (d) => {
    const r = await api('/api/admin/lecturers', { method: 'POST', body: d });
    toast(`Lecturer added: ${r.staff_no}`);
    await loadLecturers();
  }));
}

    // ---- Fee reminders ----
    const feeReminderBtn = $('#sendFeeRemindersBtn');
    if (feeReminderBtn) {
      feeReminderBtn.addEventListener('click', async () => {
        if (!confirm('Send fee reminder emails to all students with outstanding balances?')) return;
        feeReminderBtn.classList.add('btn-loading');
        feeReminderBtn.disabled = true;
        try {
          const r = await api('/api/admin/send-fee-reminders', { method: 'POST' });
          toast(`Sent ${r.sent} of ${r.total} reminder email(s)`);
        } catch (e) {
          toast(e.message, 'error');
        } finally {
          feeReminderBtn.classList.remove('btn-loading');
          feeReminderBtn.disabled = false;
        }
      });
    }

    $('#addTTBtn').addEventListener('click', async () => {
      try { await ensureCache(); } catch (e) { return toast(e.message, 'error'); }
      openModal('Add Timetable Slot', [
        { name: 'course_id', label: 'Course', type: 'select', required: true,
          options: coursesCache.map(c => ({ value: c.id, label: `${c.code} — ${c.title}` })) },
        { name: 'day', label: 'Day', type: 'select', required: true,
          options: ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']
            .map(d => ({ value: d, label: d })) },
        { name: 'start_time', label: 'Start (HH:MM)', value: '08:00', required: true },
        { name: 'end_time',   label: 'End (HH:MM)',   value: '10:00', required: true },
        { name: 'room',    label: 'Room' },
        { name: 'trainer', label: 'Trainer' }
      ], async d => {
        d.course_id = Number(d.course_id);
        const conflict = ttCache.find(t =>
          t.day === d.day && !(d.end_time <= t.start_time || d.start_time >= t.end_time)
        );
        if (conflict) {
          if (!confirm(`Time conflict with ${conflict.code} (${conflict.start_time}–${conflict.end_time}). Continue anyway?`)) return;
        }
        await api('/api/admin/timetable', { method: 'POST', body: d });
        await loadTimetable();
      });
    });

    const exportBtn = $('#exportTTCsvBtn');
    if (exportBtn) {
      exportBtn.addEventListener('click', () => {
        if (!ttCache.length) return toast('No data to export', 'error');
        const rows = [['Day', 'Start', 'End', 'Code', 'Title', 'Room', 'Trainer']];
        ttCache.forEach(t => rows.push([t.day, t.start_time, t.end_time, t.code, t.title, t.room, t.trainer]));
        downloadCSV(`timetable-${Date.now()}.csv`, toCSV(rows));
        toast('CSV downloaded.');
      });
    }

    const bulkDel = $('#ttBulkDeleteBtn');
    if (bulkDel) {
      bulkDel.addEventListener('click', async () => {
        const ids = [...document.querySelectorAll('.tt-check:checked')].map(cb => Number(cb.dataset.id));
        if (!ids.length) return toast('Select at least one slot', 'error');
        if (!confirm(`Delete ${ids.length} slot(s)?`)) return;
        try {
          for (const id of ids) await api(`/api/admin/timetable/${id}`, { method: 'DELETE' });
          toast(`${ids.length} slot(s) deleted.`);
          await loadTimetable();
        } catch (e) { toast(e.message, 'error'); }
      });
    }

    $('#addAsgBtn').addEventListener('click', async () => {
      try { await ensureCache(); } catch (e) { return toast(e.message, 'error'); }
      openModal('New Assignment', [
        { name: 'course_id', label: 'Course', type: 'select', required: true,
          options: coursesCache.map(c => ({ value: c.id, label: `${c.code} — ${c.title}` })) },
        { name: 'title',       label: 'Title', required: true },
        { name: 'description', label: 'Description', type: 'textarea' },
        { name: 'due_date',    label: 'Due Date', type: 'date' }
      ], async d => {
        d.course_id = Number(d.course_id);
        await api('/api/admin/assignments', { method: 'POST', body: d });
        await loadAssignments();
      });
    });
    $('#generateCatBtn')?.addEventListener('click', () => {
      const helpPanel = document.querySelector('#hhPanel');
      if (helpPanel && !helpPanel.classList.contains('open')) document.querySelector('#hhBubble')?.click();
      window.dispatchEvent(new CustomEvent('herald-help-command', { detail: 'generate CAT' }));
    });

    // ---- Attendance ----
    const attFilter = $('#attCourseFilter');
    if (attFilter) {
      attFilter.addEventListener('change', () => loadAttendance(attFilter.value));
    }

    const takeAttBtn = $('#takeAttendanceBtn');
    if (takeAttBtn) {
      takeAttBtn.addEventListener('click', () => openTakeAttendanceModal());
    }

    $('#lectAttDate')?.addEventListener('change', () => loadLecturerAttendance());
    $('#lectAttLoadBtn')?.addEventListener('click', () => loadLecturerAttendance());
    $('#lectAttSaveBtn')?.addEventListener('click', saveLecturerAttendance);
    $('#adminAddMaterialBtn')?.addEventListener('click', openAdminMaterialModal);
    $('#adminMaterialsList')?.addEventListener('click', async e => {
      const decisionButton = e.target.closest('[data-bank-decision]');
      if (decisionButton) {
        const decision = decisionButton.dataset.bankDecision;
        if (!confirm(`${decision === 'approve' ? 'Confirm this bank payment and unlock the material' : 'Reject this bank payment'}?`)) return;
        try {
          await api(`/api/admin/material-payments/${decisionButton.dataset.id}/review`, { method: 'POST', body: { decision } });
          toast(decision === 'approve' ? 'Payment approved; material unlocked.' : 'Payment rejected.');
          await loadLibrary();
        } catch (err) { toast(err.message, 'error'); }
        return;
      }
      const button = e.target.closest('[data-delete-material]');
      if (!button) {
        const editButton = e.target.closest('[data-edit-material]');
        if (editButton) {
          try {
            const materials = await api('/api/admin/materials');
            return openAdminMaterialModal(materials.find(row => Number(row.id) === Number(editButton.dataset.editMaterial)));
          } catch (err) { return toast(err.message, 'error'); }
        }
        return;
      }
      if (!confirm('Delete this book or study material?')) return;
      try {
        await api(`/api/admin/materials/${button.dataset.deleteMaterial}`, { method: 'DELETE' });
        toast('Material deleted.');
        await loadLibrary();
      } catch (err) { toast(err.message, 'error'); }
    });

    // ---- Live Classes ----
    const addLiveBtn = $('#addLiveClassBtn');
    if (addLiveBtn) {
      addLiveBtn.addEventListener('click', async () => {
        let assignedLecturers;
        try { await ensureCache(); assignedLecturers = await api('/api/admin/live-class-lecturers'); } catch (e) { return toast(e.message, 'error'); }
        openModal('Schedule Live Class', [
          { name: 'course_id', label: 'Course', type: 'select', required: true,
            options: coursesCache.map(c => ({ value: c.id, label: `${c.code} — ${c.title}` })) },
          { name: 'lecturer_id', label: 'Assigned Lecturer', type: 'select', required: true, options: [] },
          { name: 'title', label: 'Class Title', required: true },
          { name: 'description', label: 'Description / Agenda', type: 'textarea' },
          { name: 'scheduled_at', label: 'Date & Time', type: 'datetime-local', required: true },
          { name: 'duration_minutes', label: 'Duration (minutes)', type: 'number', value: 60, required: true },
          { name: 'notify', label: 'Email enrolled students? (yes/no)', value: 'yes' }
        ], async d => {
          d.course_id = Number(d.course_id);
          d.lecturer_id = Number(d.lecturer_id);
          d.duration_minutes = Number(d.duration_minutes);
          d.notify = /^(yes|1|true|y)$/i.test(String(d.notify || '').trim());
          await api('/api/admin/live-classes', { method: 'POST', body: d });
          await loadLiveClasses();
          toast(d.notify ? 'Class scheduled. Emails queued.' : 'Class scheduled.');
        });
        const courseSelect = $('#modalForm select[name="course_id"]');
        const lecturerSelect = $('#modalForm select[name="lecturer_id"]');
        const updateAssignedLecturers = () => {
          const courseId = Number(courseSelect.value);
          const options = assignedLecturers.filter(lecturer => Number(lecturer.course_id) === courseId);
          lecturerSelect.innerHTML = `<option value="">— Select assigned lecturer —</option>${options.map(lecturer => `<option value="${esc(lecturer.id)}">${esc(lecturer.name)}</option>`).join('')}`;
          lecturerSelect.disabled = !options.length;
        };
        courseSelect.addEventListener('change', updateAssignedLecturers);
        updateAssignedLecturers();
      });
    }

    // ---- Manual backup ----
    const backupBtn = $('#backupNowBtn');
    if (backupBtn) {
      backupBtn.addEventListener('click', async () => {
        backupBtn.classList.add('btn-loading');
        backupBtn.disabled = true;
        try {
          const r = await api('/api/admin/backup', { method: 'POST' });
          toast(`Backup saved (${(r.size / 1024).toFixed(1)} KB)`);
        } catch (e) {
          toast(e.message, 'error');
        } finally {
          backupBtn.classList.remove('btn-loading');
          backupBtn.disabled = false;
        }
      });
    }
  }

  // ---------------- Students ----------------
  async function loadStudents() {
    const allRows = await api('/api/admin/students');
    
    // STRICT FILTER: Only show students explicitly marked as 'active'
    const rows = allRows.filter(s => s.status === 'active');
    studentsCache = rows;
    
    
    const tb = $('#studentsTable tbody');
    tb.innerHTML = rows.map(s => `
      <tr>
        <td>${esc(s.reg_no)}</td>
        <td>${esc(s.name)}</td>
        <td>${esc(s.email)}</td>
        <td>${esc(s.course)}</td>
        <td><span class="pill ${s.active ? 'pill-green' : 'pill-red'}">${s.active ? 'Active' : 'Inactive'}</span></td>
        <td>
          <button class="btn-xs" data-act="edit-student" data-id="${s.id}" type="button">Edit</button>
          <button class="btn-xs" data-act="reset-pw"     data-id="${s.id}" type="button">Reset PW</button>
          <button class="btn-xs" data-act="request-student-photo" data-id="${s.id}" type="button">Request new photo</button>
          <button class="btn-xs danger" data-act="del-student" data-id="${s.id}" type="button">Delete</button>
        </td>
      </tr>`).join('') || '<tr><td colspan="6" class="empty">No students registered.</td></tr>';
    wireTableActions(tb);
  }

  function wireTableActions(scope) {
    scope.addEventListener('click', async e => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const id = Number(btn.dataset.id);
      const act = btn.dataset.act;
      try {
        if (act === 'edit-student')  return editStudent(id);
        if (act === 'reset-pw')      return resetPwd(id);
        if (act === 'request-student-photo') {
          if (!confirm('Require this student to upload a new passport photo? Their current photo remains saved until the new upload succeeds.')) return;
          await api(`/api/admin/students/${id}/request-passport-photo`, { method: 'POST' });
          toast('Student will be asked to upload a new passport photo.');
          return;
        }
        if (act === 'del-student')   return deleteStudent(id);
        if (act === 'edit-course')   return editCourse(id);
        if (act === 'del-course')    return deleteCourse(id);
        if (act === 'view-course')   return viewCourseStudents(id);
        if (act === 'edit-ann')      return editAnn(id);
        if (act === 'del-ann')       return delAnn(id);
        if (act === 'edit-job')      return editJob(id);
        if (act === 'del-job')       return delJob(id);
        if (act === 'del-result')    return delResult(id);
        if (act === 'edit-result')   return editResult(id);
        if (act === 'edit-fee')      return editFee(id);
        if (act === 'del-fee')       return delFee(id);
        if (act === 'pay-fee')       return payFee(id);
        if (act === 'del-tt')        return delTT(id);
        if (act === 'view-subs')     return viewSubs(id);
        if (act === 'del-asg')       return delAsg(id);
        if (act === 'del-att')       return delAtt(id);
        if (act === 'del-lc')        return delLiveClass(id);
        if (act === 'assign-lecturer') return assignLecturerToCourse(id);
        if (act === 'assign-lect') return openAssignLecturerModal(id, btn.dataset.code, btn.dataset.title);
      } catch (err) { toast(err.message, 'error'); }
    });
  }

  function editStudent(id) {
    const s = studentsCache.find(x => x.id === id);
    if (!s) return;
    openModal('Edit Student', [
      { name: 'name',   label: 'Full Name', value: s.name,   required: true },
      { name: 'email',  label: 'Email',     value: s.email,  required: true },
      { name: 'course', label: 'Course',    value: s.course, required: true },
      { name: 'active', label: 'Active (1=yes, 0=no)', value: s.active ? 1 : 0 }
    ], async d => {
      d.active = Number(d.active);
      await api(`/api/admin/students/${id}`, { method: 'PUT', body: d });
      await loadStudents();
    });
  }

  async function resetPwd(id) {
    const pwd = prompt('New password (minimum 6 characters):');
    if (!pwd) return;
    if (pwd.length < 6) return toast('Password must be at least 6 characters', 'error');
    try {
      const result = await api(`/api/admin/students/${id}/reset-password`, { method: 'POST', body: { newPassword: pwd } });
      toast(`Password reset and emailed to ${result.email}.`);
    } catch (e) { toast(e.message, 'error'); }
  }

  async function resetLecturerPwd(id, name) {
    const pwd = prompt(`New password for ${name} (minimum 6 characters):`);
    if (!pwd) return;
    if (pwd.length < 6) return toast('Password must be at least 6 characters', 'error');
    try {
      const result = await api(`/api/admin/lecturers/${id}/reset-password`, { method: 'POST', body: { newPassword: pwd } });
      toast(`Password reset and emailed to ${result.email}.`);
    } catch (e) { toast(e.message, 'error'); }
  }

  async function deleteStudent(id) {
    if (!confirm('Delete this student and all associated records?')) return;
    try {
      await api(`/api/admin/students/${id}`, { method: 'DELETE' });
      studentsCache = [];
      await loadStudents();
      toast('Student deleted.');
    } catch (e) { toast(e.message, 'error'); }
  }

  // ---------------- Courses ----------------
  async function loadCourses() {
  const rows = await api('/api/admin/courses-full');
  coursesCache = rows;

  const panel = document.querySelector('#panel-courses');
  let searchWrap = panel.querySelector('.courses-search');
  if (!searchWrap) {
    searchWrap = document.createElement('div');
    searchWrap.className = 'courses-search';
    searchWrap.style.cssText = 'margin-bottom:16px; position:relative;';
    searchWrap.innerHTML = `
      <input type="text" id="courseSearchInput" placeholder="🔍 Search courses by code or title..."
             style="width:100%; padding:12px 16px; border:1px solid var(--border); border-radius:8px; font-size:14px; font-family:inherit; background:var(--card); color:var(--text);" />
      <div id="courseSearchResults" style="margin-top:8px; font-size:12px; color:var(--muted);"></div>
    `;
    const panelHead = panel.querySelector('.panel-head');
    panelHead.insertAdjacentElement('afterend', searchWrap);
  }

  function renderCourseRows(filter = '') {
    const q = filter.trim().toLowerCase();
    const filtered = q
      ? rows.filter(c =>
          c.code.toLowerCase().includes(q) ||
          c.title.toLowerCase().includes(q) ||
          (c.trainer || '').toLowerCase().includes(q))
      : rows;

    document.getElementById('courseSearchResults').textContent =
      q ? `${filtered.length} of ${rows.length} courses match` : `${rows.length} courses total`;

    const tb = document.querySelector('#coursesTable tbody');
    tb.innerHTML = filtered.map(c => {
      const lecturerNames = c.lecturers && c.lecturers.length
        ? c.lecturers.map(l => esc(l.name)).join(', ')
        : 'Unassigned';
      const lecturerBadge = c.lecturers && c.lecturers.length
        ? `<span class="pill pill-green">${c.lecturers.length} assigned</span>`
        : '<span class="pill pill-amber">Unassigned</span>';

      return `
        <tr>
          <td>${esc(c.code)}</td>
          <td>${esc(c.title)}</td>
          <td>${Number(c.duration_weeks) || 8} weeks</td>
          <td>${lecturerNames} ${lecturerBadge}</td>
          <td>${c.enrolled_count}</td>
          <td>
            <button class="btn-xs" data-act="assign-lect" data-id="${c.id}" data-code="${esc(c.code)}" data-title="${esc(c.title)}" type="button">👤 Assign</button>
            <button class="btn-xs" data-act="edit-course" data-id="${c.id}" type="button">Edit</button>
            <button class="btn-xs" data-act="view-course" data-id="${c.id}" type="button">Students</button>
            <button class="btn-xs danger" data-act="del-course" data-id="${c.id}" type="button">Delete</button>
          </td>
        </tr>`;
    }).join('') || '<tr><td colspan="6" class="empty">No courses found.</td></tr>';

    wireTableActions(tb);
  }

  renderCourseRows();

  const searchInput = document.getElementById('courseSearchInput');
  searchInput.value = '';
  searchInput.oninput = () => renderCourseRows(searchInput.value);
}


  // ---------- Assign Lecturer to a Course ----------
async function openAssignLecturerModal(courseId, courseCode, courseTitle) {
  try {
    const [lecturers, assigned] = await Promise.all([
      api('/api/admin/lecturers'),
      api(`/api/admin/courses-full`).then(list => {
        const c = list.find(x => x.id === courseId);
        return c ? c.lecturers : [];
      }),
    ]);

    const approved = lecturers.filter(l => l.approved && l.status === 'active');
    const assignedIds = new Set(assigned.map(l => l.id));

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="modal" style="max-width: 560px;">
        <h3>Assign Lecturer — ${esc(courseCode)}</h3>
        <p style="color: var(--muted); font-size: 13px; margin-bottom: 20px;">
          Select one or more lecturers for <strong>${esc(courseTitle)}</strong>. They'll see this course in their dashboard and receive an email notification.
        </p>
        <div style="max-height: 55vh; overflow-y: auto; border: 1px solid var(--border); border-radius: var(--radius); padding: 12px;">
          ${approved.length ? approved.map(l => `
            <label style="display: flex; align-items: center; gap: 12px; padding: 10px; border-radius: 6px; cursor: pointer;">
              <input type="checkbox" class="lect-checkbox" data-lect-id="${l.id}" ${assignedIds.has(l.id) ? 'checked' : ''}
                     style="width: 18px; height: 18px; cursor: pointer;" />
              <div style="flex: 1;">
                <div style="font-family: monospace; font-size: 11px; color: var(--gold-500); font-weight: 700;">${esc(l.staff_no)}</div>
                <div style="font-weight: 600; font-size: 14px; margin: 2px 0;">${esc(l.name)}</div>
                <div style="font-size: 12px; color: var(--muted);">${esc(l.specialization || l.qualification || '')}</div>
              </div>
            </label>
          `).join('') : '<p class="empty">No approved lecturers. Add one first.</p>'}
        </div>
        <div class="modal-actions">
          <button class="btn-ghost dark" type="button" data-close>Cancel</button>
          <button class="btn-primary" id="saveLectBtn" type="button">Save</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    overlay.addEventListener('click', e => {
      if (e.target === overlay || e.target.closest('[data-close]')) overlay.remove();
    });

    overlay.querySelector('#saveLectBtn').addEventListener('click', async (e) => {
      const btn = e.target;
      btn.disabled = true;
      btn.textContent = 'Saving...';

      try {
        const checkboxes = overlay.querySelectorAll('.lect-checkbox');
        const toAssign = [];
        const toRemove = [];

        checkboxes.forEach(cb => {
          const lid = Number(cb.dataset.lectId);
          const was = assignedIds.has(lid);
          if (cb.checked && !was) toAssign.push(lid);
          if (!cb.checked && was) toRemove.push(lid);
        });

        for (const lid of toAssign) {
          await api(`/api/admin/courses/${courseId}/assign-lecturer`, {
            method: 'POST',
            body: { lecturer_id: lid },
          });
        }
        for (const lid of toRemove) {
          await api(`/api/admin/courses/${courseId}/lecturers/${lid}`, { method: 'DELETE' });
        }

        overlay.remove();
        toast(`${toAssign.length} assigned, ${toRemove.length} removed`);
        await loadCourses();
      } catch (err) {
        toast(err.message, 'error');
        btn.disabled = false;
        btn.textContent = 'Save';
      }
    });
  } catch (err) {
    toast('Could not open assignment: ' + err.message, 'error');
  }
}

// ---------- Bulk Assign (optional advanced feature) ----------
async function openBulkAssignModal() {
  try {
    const [lecturers, courses] = await Promise.all([
      api('/api/admin/lecturers'),
      api('/api/admin/courses-full'),
    ]);
    const approved = lecturers.filter(l => l.approved && l.status === 'active');

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="modal" style="max-width: 780px;">
        <h3>Bulk Assign Courses</h3>
        <p style="color: var(--muted); font-size: 13px; margin-bottom: 20px;">
          Select lecturers and courses below. Every selected lecturer will be assigned every selected course.
        </p>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px; max-height: 55vh;">
          <div>
            <h4 style="font-size:12px; text-transform:uppercase; color:var(--muted); margin-bottom:8px;">Lecturers</h4>
            <div style="overflow-y:auto; max-height: 45vh; border: 1px solid var(--border); border-radius: 6px; padding: 8px;">
              ${approved.map(l => `
                <label style="display:flex; gap:8px; align-items:center; padding:6px; font-size:13px;">
                  <input type="checkbox" class="bulk-lect" value="${l.id}" />
                  <span>${esc(l.name)}</span>
                </label>
              `).join('')}
            </div>
          </div>
          <div>
            <h4 style="font-size:12px; text-transform:uppercase; color:var(--muted); margin-bottom:8px;">Courses</h4>
            <div style="overflow-y:auto; max-height: 45vh; border: 1px solid var(--border); border-radius: 6px; padding: 8px;">
              ${courses.map(c => `
                <label style="display:flex; gap:8px; align-items:center; padding:6px; font-size:13px;">
                  <input type="checkbox" class="bulk-course" value="${c.id}" />
                  <span>${esc(c.code)} — ${esc(c.title)}</span>
                </label>
              `).join('')}
            </div>
          </div>
        </div>
        <div class="modal-actions">
          <button class="btn-ghost dark" type="button" data-close>Cancel</button>
          <button class="btn-primary" id="bulkAssignBtn" type="button">Bulk Assign</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    overlay.addEventListener('click', e => {
      if (e.target === overlay || e.target.closest('[data-close]')) overlay.remove();
    });
    overlay.querySelector('#bulkAssignBtn').addEventListener('click', async (e) => {
      const lecturer_ids = [...overlay.querySelectorAll('.bulk-lect:checked')].map(cb => Number(cb.value));
      const course_ids = [...overlay.querySelectorAll('.bulk-course:checked')].map(cb => Number(cb.value));
      if (!lecturer_ids.length || !course_ids.length) return toast('Select at least one lecturer and one course', 'error');
      try {
        const r = await api('/api/admin/lecturers/bulk-assign', {
          method: 'POST',
          body: { lecturer_ids, course_ids },
        });
        overlay.remove();
        toast(`${r.added} assignments created`);
        await loadCourses();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  } catch (err) {
    toast('Could not open bulk assign: ' + err.message, 'error');
  }
}

  function editCourse(id) {
    const c = coursesCache.find(x => x.id === id);
    if (!c) return;
    openModal('Edit Course', [
      { name: 'code',        label: 'Code',    value: c.code,    required: true },
      { name: 'title',       label: 'Title',   value: c.title,   required: true },
      { name: 'trainer',     label: 'Trainer', value: c.trainer, required: true },
      { name: 'duration_weeks', label: 'Course duration (weeks)', type: 'number', value: c.duration_weeks || 8, required: true },
      { name: 'description', label: 'Description', type: 'textarea', value: c.description || '' }
    ], async d => {
      await api(`/api/admin/courses/${id}`, { method: 'PUT', body: d });
      coursesCache = [];
      await loadCourses();
    });
  }

  async function assignLecturerToCourse(courseId) {
  const course = coursesCache.find(c => c.id === courseId);
  if (!course) return;

  let lecturers = [];
  try {
    lecturers = await api('/api/admin/lecturers');
  } catch (e) {
    return toast('Could not load lecturers: ' + e.message, 'error');
  }

  if (!lecturers.length) {
    return toast('No approved lecturers yet. Approve a lecturer first.', 'error');
  }

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal" style="max-width: 520px;">
      <h3>Assign Lecturer</h3>
      <p style="color: var(--muted); font-size: 13px; margin: 0 0 16px; line-height: 1.5;">
        <strong style="color: var(--text);">${esc(course.code)}</strong> — ${esc(course.title)}
      </p>

      <div class="modal-form">
        <label>Select Lecturer</label>
        <select id="assignLectSelect">
          <option value="">— Unassign —</option>
          ${lecturers.map(l => `
            <option value="${l.id}"${l.id === course.lecturer_id ? ' selected' : ''}>
              ${esc(l.name)} — ${esc(l.staff_no)}${l.specialization ? ' (' + esc(l.specialization) + ')' : ''}
            </option>
          `).join('')}
        </select>
      </div>

      <div class="modal-actions">
        <button class="btn-ghost dark" type="button" data-close>Cancel</button>
        <button class="btn-primary" id="assignLectSave" type="button">Save Assignment</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  overlay.addEventListener('click', e => {
    if (e.target === overlay || e.target.closest('[data-close]')) overlay.remove();
  });

  overlay.querySelector('#assignLectSave').addEventListener('click', async () => {
    const val = overlay.querySelector('#assignLectSelect').value;
    const lecturer_id = val ? Number(val) : null;
    try {
      const res = await api(`/api/admin/courses/${courseId}/assign`, {
        method: 'POST',
        body: { lecturer_id },
      });
      overlay.remove();
      toast(res.lecturer
        ? `${res.lecturer.name} assigned to ${course.code} ✅`
        : 'Lecturer unassigned');
      coursesCache = [];
      await loadCourses();
    } catch (e) {
      toast(e.message, 'error');
    }
  });
}

  async function deleteCourse(id) {
    if (!confirm('Delete this course and all associated records?')) return;
    try {
      await api(`/api/admin/courses/${id}`, { method: 'DELETE' });
      coursesCache = [];
      await loadCourses();
      toast('Course deleted.');
    } catch (e) { toast(e.message, 'error'); }
  }

  async function viewCourseStudents(id) {
    const course = coursesCache.find(c => c.id === id);
    const list = await api(`/api/admin/courses/${id}/students`);
    const body = list.length
      ? `<div class="table-wrap"><table>
          <thead><tr><th>Reg No</th><th>Name</th><th>Email</th></tr></thead>
          <tbody>${list.map(s => `
            <tr><td>${esc(s.reg_no)}</td><td>${esc(s.name)}</td><td>${esc(s.email)}</td></tr>
          `).join('')}</tbody>
        </table></div>`
      : `<p class="empty">No students enrolled in ${esc(course?.code || 'this course')} yet.</p>`;
    showCustomModal(`Enrolled Students — ${esc(course?.code || '')}`, body);
  }

  // ---------------- Announcements ----------------
  async function loadAnnouncements() {
    const list = await api('/api/admin/announcements');
    const wrap = $('#annList');
    wrap.innerHTML = list.map(a => `
      <div class="ann-card">
        <div class="ann-head">
          <strong>${esc(a.title)}</strong>
          <span class="ann-date">${new Date(a.created_at).toLocaleDateString()}</span>
        </div>
        <p>${esc(a.body)}</p>
        <div class="ann-actions">
          <button class="btn-xs" data-act="edit-ann" data-id="${a.id}" type="button">Edit</button>
          <button class="btn-xs danger" data-act="del-ann" data-id="${a.id}" type="button">Delete</button>
        </div>
      </div>`).join('') || '<p class="empty">No announcements posted.</p>';
    wireTableActions(wrap);
  }

  async function editAnn(id) {
    const list = await api('/api/admin/announcements');
    const a = list.find(x => x.id === id);
    if (!a) return;
    openModal('Edit Announcement', [
      { name: 'title', label: 'Title', value: a.title, required: true },
      { name: 'body',  label: 'Body',  type: 'textarea', value: a.body, required: true }
    ], async d => {
      await api(`/api/admin/announcements/${id}`, { method: 'PUT', body: d });
      await loadAnnouncements();
    });
  }

  async function delAnn(id) {
    if (!confirm('Delete this announcement?')) return;
    try {
      await api(`/api/admin/announcements/${id}`, { method: 'DELETE' });
      await loadAnnouncements();
      toast('Announcement deleted.');
    } catch (e) { toast(e.message, 'error'); }
  }

  async function loadJobs() {
    const list = await api('/api/admin/jobs');
    const wrap = $('#jobsAdminList');
    wrap.innerHTML = list.map(job => `
      <div class="ann-card">
        <div class="ann-head">
          <strong>${esc(job.title)}</strong>
          <span class="ann-date">${job.is_published ? 'Published' : 'Draft'}${job.closing_date ? ` · Closes ${esc(job.closing_date)}` : ''}</span>
        </div>
        <p>${esc(job.category)}${job.location ? ` · ${esc(job.location)}` : ''}${job.employment_type ? ` · ${esc(job.employment_type)}` : ''}</p>
        <div class="ann-actions">
          <button class="btn-xs" data-act="edit-job" data-id="${job.id}" type="button">Edit</button>
          <button class="btn-xs danger" data-act="del-job" data-id="${job.id}" type="button">Delete</button>
        </div>
      </div>`).join('') || '<p class="empty">No career opportunities yet.</p>';
    wireTableActions(wrap);
    await loadCareerApplications();
  }

  async function loadCareerApplications() {
    const applications = await api('/api/admin/career-applications');
    const tbody = $('#careerApplicationsTable tbody');
    const careerName = application => {
      const match = String(application.bio || '').match(/^Career applied for:\s*(.*?)(?:\n|$)/i);
      return match?.[1] || application.specialization || 'Career application';
    };
    tbody.innerHTML = applications.map(application => `
      <tr>
        <td><strong>${esc(application.name)}</strong><br><span style="font-size:11px;color:var(--muted);">${esc(application.staff_no)}</span></td>
        <td>${esc(careerName(application))}</td>
        <td>${esc(application.email)}<br><span style="font-size:11px;color:var(--muted);">${esc(application.phone || '—')}</span></td>
        <td><details><summary class="btn-xs" style="display:inline-block;cursor:pointer;">View details</summary>
          <div style="min-width:220px;padding:10px 0;font-size:12px;line-height:1.55;">
            <div><strong>ID / Passport:</strong> ${esc(application.id_number || '—')}</div>
            <div><strong>Location:</strong> ${esc(application.location || '—')}</div>
            <div><strong>Address:</strong> ${esc(application.address || '—')}</div>
            <div><strong>Qualification:</strong> ${esc(application.qualification || '—')}</div>
            <div><strong>Specialization:</strong> ${esc(application.specialization || '—')}</div>
            <div><strong>Bio:</strong> ${esc(String(application.bio || '').replace(/^Career applied for:.*?(?:\n\n|$)/i, '').trim() || '—')}</div>
          </div>
        </details></td>
        <td>
          ${application.cv_url ? `<a href="${esc(application.cv_url)}" target="_blank" rel="noopener" class="btn-xs" style="margin-right:4px;text-decoration:none;">CV</a>` : ''}
          ${application.cover_letter_url ? `<a href="${esc(application.cover_letter_url)}" target="_blank" rel="noopener" class="btn-xs" style="margin-right:4px;text-decoration:none;">Cover</a>` : ''}
          ${application.testimonials_url ? `<a href="${esc(application.testimonials_url)}" target="_blank" rel="noopener" class="btn-xs" style="text-decoration:none;">Docs</a>` : ''}
          ${(!application.cv_url && !application.cover_letter_url && !application.testimonials_url) ? '<span style="color:var(--muted);font-size:12px;">None</span>' : ''}
        </td>
        <td><span class="pill ${application.status === 'active' ? 'pill-green' : application.status === 'rejected' ? 'pill-red' : 'pill-amber'}">${esc(application.status || 'pending')}</span></td>
        <td>
          ${application.status !== 'active' ? `<button class="btn-xs" data-career-act="approve" data-id="${application.id}" type="button">Approve</button>` : ''}
          ${application.status !== 'rejected' ? `<button class="btn-xs danger" data-career-act="reject" data-id="${application.id}" type="button">Reject</button>` : ''}
        </td>
      </tr>
    `).join('') || '<tr><td colspan="7" class="empty">No career applications yet.</td></tr>';
    tbody.onclick = async event => {
      const button = event.target.closest('button[data-career-act]');
      if (!button) return;
      const action = button.dataset.careerAct;
      if (action === 'reject' && !confirm('Reject this career application?')) return;
      button.disabled = true;
      try {
        await api(`/api/admin/lecturers/${button.dataset.id}/${action === 'approve' ? 'approve' : 'reject'}`, { method: 'POST' });
        toast(action === 'approve' ? 'Career application approved.' : 'Career application rejected.');
        await loadCareerApplications();
      } catch (err) {
        button.disabled = false;
        toast(err.message, 'error');
      }
    };
  }

  function jobFields(job = {}) {
    return [
      { name: 'title', label: 'Career title', value: job.title, required: true },
      { name: 'category', label: 'Department (e.g. Teaching, Administration, Finance, IT)', value: job.category || 'Other', required: true },
      { name: 'location', label: 'Location', value: job.location },
      { name: 'employment_type', label: 'Employment type (e.g. Full-time, Part-time, Contract)', value: job.employment_type },
      { name: 'description', label: 'Career description', type: 'textarea', value: job.description, required: true },
      { name: 'requirements', label: 'Requirements', type: 'textarea', value: job.requirements },
      { name: 'closing_date', label: 'Closing date', type: 'date', value: job.closing_date },
      { name: 'is_published', label: 'Visibility', type: 'select', value: job.is_published ?? 1,
        options: [{ value: 1, label: 'Published on website' }, { value: 0, label: 'Draft (hidden)' }] },
    ];
  }

  function openJobModal(job = null) {
    openModal(job ? 'Edit Career' : 'Add Career', jobFields(job || {}), async data => {
      data.is_published = Number(data.is_published);
      await api(job ? `/api/admin/jobs/${job.id}` : '/api/admin/jobs', {
        method: job ? 'PUT' : 'POST', body: data,
      });
      await loadJobs();
    });
  }

  async function editJob(id) {
    const list = await api('/api/admin/jobs');
    const job = list.find(item => Number(item.id) === id);
    if (job) openJobModal(job);
  }

  async function delJob(id) {
    if (!confirm('Delete this career opportunity?')) return;
    await api(`/api/admin/jobs/${id}`, { method: 'DELETE' });
    await loadJobs();
    toast('Career opportunity deleted.');
  }

  // ---------------- Results ----------------
  async function loadCredentials() {
    const search=$('#academicDocumentSearch'), results=$('#credentialSearchResults'), detail=$('#credentialStudents');
    let timer;
    const escAttr=value=>esc(value).replace(/"/g,'&quot;');
    const mappings=await api('/api/admin/credentials');
    const mappingBody=$('#credentialsTable tbody');
    const categories=[['technology','IT / Technology'],['business','Business'],['short-course','Short Courses'],['arts','Arts'],['humanities','Humanities'],['secondary','High School Equivalent'],['engineering','Engineering'],['medical','Medical'],['membership','Official Membership'],['general','General / Other']];
    mappingBody.innerHTML=mappings.map(c=>`<tr data-course="${Number(c.course_id)}"><td>${esc(c.code)} — ${esc(c.title)}</td><td><select class="map-type"><option value="certificate" ${c.credential_type==='certificate'?'selected':''}>Certificate</option><option value="diploma" ${c.credential_type==='diploma'?'selected':''}>Diploma</option><option value="degree" ${c.credential_type==='degree'?'selected':''}>Degree</option></select></td><td><select class="map-category">${categories.map(([value,label])=>`<option value="${value}" ${c.course_category===value?'selected':''}>${label}</option>`).join('')}</select></td><td><input class="map-partner" value="${escAttr(c.partner_university||'')}" placeholder="Optional partner university"></td><td><button class="btn-primary map-save">Save</button></td></tr>`).join('');
    mappingBody.querySelectorAll('.map-save').forEach(button=>button.addEventListener('click',async()=>{
      const row=button.closest('tr');
      try{await api(`/api/admin/credentials/${row.dataset.course}`,{method:'PUT',body:{credential_type:row.querySelector('.map-type').value,course_category:row.querySelector('.map-category').value,partner_university:row.querySelector('.map-partner').value,partner_course:!!row.querySelector('.map-partner').value,approval_required:true}});toast('Programme mapping saved');}
      catch(e){toast(e.message,'error');}
    }));
    const renderStudent=rows=>{
      if(!rows.length){detail.innerHTML='<p>No enrolled programmes were found for this student.</p>';return;}
      const first=rows[0], balance=Number(first.balance||0);
      detail.innerHTML=`<h3>${esc(first.name)}</h3><p class="award-meta">Admission number: ${esc(first.reg_no)} &nbsp;·&nbsp; Programme: ${esc(first.programme||'—')} &nbsp;·&nbsp; Fee balance: KES ${balance.toLocaleString()}</p>
        <label for="credentialProgramme"><strong>Programme document</strong></label><br>
        <select id="credentialProgramme" class="cred-search" style="margin-top:6px">${rows.map((r,i)=>`<option value="${i}">${esc(r.title)} · ${esc(r.credential_type)}</option>`).join('')}</select>
        <div id="credentialApprovalCard"></div>`;
      const cardHost=$('#credentialApprovalCard',detail);
      const renderCard=r=>{
        const degree=r.credential_type==='degree', issued=Number(r.approved)===1, academic=Number(r.academic_complete)===1;
        const qual=degree?(r.qualification_name||`${r.title} Degree`):`${r.title} ${r.credential_type}`;
        cardHost.innerHTML=`<article class="award-card" data-course="${Number(r.course_id)}">
          <strong>${esc(r.title)} · ${esc(r.credential_type[0].toUpperCase()+r.credential_type.slice(1))}</strong>
          <div class="award-meta">${esc(r.code)} · Academic progress: ${academic?`Passing result recorded (${r.marks??'—'} marks)`:'No passing result recorded'} · Fees: ${balance<=0?'No outstanding balance':`KES ${balance.toLocaleString()} outstanding`}</div>
          <div class="award-meta">Qualification: ${esc(qual)}${degree&&r.partner_course?' · Partner programme':''}</div>
          ${degree?`<p><label>Official student name <input class="award-name" type="text" maxlength="160" value="${escAttr(r.award_name||r.name)}" autocomplete="off" ${issued?'disabled':''}></label></p>
            <p><label>Partner university <input class="partner-university" type="text" maxlength="180" value="${escAttr(r.issued_partner||r.partner_university||'')}" placeholder="Confirm partner university" ${issued?'disabled':''}></label></p>`:''}
          <div class="award-confirm">
            <label><input class="fees-completed" type="checkbox" ${Number(r.fees_completed)?'checked':''} ${balance>0||issued?'disabled':''}> Confirm fee completion</label>
            <label><input class="course-completed" type="checkbox" ${Number(r.course_completed)?'checked':''} ${!academic||issued?'disabled':''}> Confirm course completion</label>
            ${degree?'<label><input class="name-confirmed" type="checkbox" '+(issued?'disabled':'')+'> I confirm the official name</label><label><input class="partner-confirmed" type="checkbox" '+(issued?'disabled':'')+'> I confirm the partner university</label>':''}
          </div>
          ${issued?'<p><strong>Issued</strong> · Published to the student dashboard.</p>':`<button class="btn-primary award-issue" ${!academic||balance>0?'disabled':''}>${degree?'Approve and issue degree':'Save approvals and issue document'}</button>`}
        </article>`;
        const button=$('.award-issue',cardHost);
        if(!button)return;
        button.addEventListener('click',async()=>{
          const card=button.closest('.award-card');
          try{
            button.disabled=true;
            const result=await api(`/api/admin/credentials/${card.dataset.course}/students/${first.student_id}`,{method:'PUT',body:{
              fees_completed:card.querySelector('.fees-completed').checked,
              course_completed:card.querySelector('.course-completed').checked,
              award_name:card.querySelector('.award-name')?.value||'',
              partner_university:card.querySelector('.partner-university')?.value||'',
              name_confirmed:card.querySelector('.name-confirmed')?.checked||false,
              partner_confirmed:card.querySelector('.partner-confirmed')?.checked||false
            }});
            toast(result.issued?'Document issued and published':'Approvals saved');
            renderStudent(await api(`/api/admin/credentials/students?q=${encodeURIComponent(search.value.trim())}`).then(all=>all.filter(x=>Number(x.student_id)===Number(first.student_id))));
          }catch(e){button.disabled=false;toast(e.message,'error');}
        });
      };
      renderCard(rows[0]);
      $('#credentialProgramme',detail).addEventListener('change',event=>renderCard(rows[Number(event.target.value)]));
    };
    const doSearch=async()=>{
      const q=search.value.trim();
      if(q.length<2){results.innerHTML='';detail.innerHTML='<p>Search by name or admission number to begin.</p>';return;}
      try{
        const rows=await api(`/api/admin/credentials/students?q=${encodeURIComponent(q)}`);
        const students=[...new Map(rows.map(r=>[String(r.student_id),r])).values()];
        results.innerHTML=students.length?students.map((s,i)=>`<button type="button" class="cred-result" data-student="${s.student_id}"><strong>${esc(s.name)}</strong><br><small>${esc(s.reg_no)} · ${esc(s.programme||'')}</small></button>`).join(''):'<p>No matching students.</p>';
        results.querySelectorAll('.cred-result').forEach(btn=>btn.addEventListener('click',()=>renderStudent(rows.filter(r=>String(r.student_id)===btn.dataset.student))));
        if(students.length===1) renderStudent(rows.filter(r=>String(r.student_id)===String(students[0].student_id)));
      }catch(e){detail.innerHTML=`<p>${esc(e.message)}</p>`;}
    };
    search.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(doSearch,220);});
  }

  async function loadResults() {
    const rows = await api('/api/admin/results');
    const tb = $('#resultsTable tbody');
    tb.innerHTML = rows.map(r => `
      <tr>
        <td>${esc(r.reg_no)} — ${esc(r.student_name)}</td>
        <td>${esc(r.code)} — ${esc(r.course_title)}</td>
        <td>${r.marks}</td>
        <td><strong>${esc(r.grade)}</strong></td>
        <td>${esc(r.term)}</td>
        <td><button class="btn-xs" data-act="edit-result" data-id="${r.id}" type="button">Edit</button> <button class="btn-xs danger" data-act="del-result" data-id="${r.id}" type="button">Delete</button></td>
      </tr>`).join('') || '<tr><td colspan="6" class="empty">No results recorded.</td></tr>';
    wireTableActions(tb);
  }

  async function editResult(id) {
    const rows = await api('/api/admin/results');
    const result = rows.find(row => Number(row.id) === id);
    if (!result) return toast('Result not found.');
    openModal('Edit Result', [
      { name: 'marks', label: 'Marks (0-100)', type: 'number', value: result.marks, required: true },
      { name: 'term', label: 'Term', value: result.term, required: true },
    ], async data => {
      data.marks = Number(data.marks);
      await api(`/api/admin/results/${id}`, { method: 'PUT', body: data });
      await loadResults();
      toast('Result updated.');
    });
  }

  async function delResult(id) {
    if (!confirm('Delete this result?')) return;
    try {
      await api(`/api/admin/results/${id}`, { method: 'DELETE' });
      await loadResults();
      toast('Result deleted.');
    } catch (e) { toast(e.message, 'error'); }
  }

  // ---------------- Fees ----------------
  async function loadFees() {
    const summary = await api('/api/admin/fees/summary');
    const outstanding = summary.total_due - summary.total_paid;

    let bar = document.querySelector('.fees-summary-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'fees-summary-bar';
      const panel = document.querySelector('#panel-fees');
      const tableWrap = panel.querySelector('.table-wrap');
      panel.insertBefore(bar, tableWrap);
    }
    bar.innerHTML = `
      <div class="stat-card">
        <div class="stat-num">KES ${Number(summary.total_due).toLocaleString()}</div>
        <div class="stat-lbl">Total Due</div>
      </div>
      <div class="stat-card">
        <div class="stat-num" style="color:var(--success);">KES ${Number(summary.total_paid).toLocaleString()}</div>
        <div class="stat-lbl">Collected</div>
      </div>
      <div class="stat-card">
        <div class="stat-num" style="color:var(--danger);">KES ${Number(outstanding).toLocaleString()}</div>
        <div class="stat-lbl">Outstanding</div>
      </div>
      <div class="stat-card">
        <div class="stat-num">${summary.records}</div>
        <div class="stat-lbl">Records</div>
      </div>
    `;

    const rows = await api('/api/admin/fees');
    const tb = $('#feesTable tbody');
    tb.innerHTML = rows.map(f => {
      const balance = Number(f.amount_due) - Number(f.amount_paid);
      const pillCls = f.status === 'paid' ? 'pill-green'
                     : f.status === 'partial' ? 'pill-amber'
                     : 'pill-red';
      return `
        <tr>
          <td>${esc(f.reg_no)} — ${esc(f.student_name)}</td>
          <td>${esc(f.term)}</td>
          <td>${Number(f.amount_due).toLocaleString()}</td>
          <td>${Number(f.amount_paid).toLocaleString()}</td>
          <td>${balance.toLocaleString()}</td>
          <td><span class="pill ${pillCls}">${esc(f.status)}</span></td>
          <td>
            ${f.status !== 'paid' ? `<button class="btn-pay" data-act="pay-fee" data-id="${f.id}" type="button">Record Payment</button>` : ''}
            <button class="btn-xs" data-act="edit-fee" data-id="${f.id}" type="button">Edit</button>
            <button class="btn-xs danger" data-act="del-fee" data-id="${f.id}" type="button">Delete</button>
          </td>
        </tr>`;
    }).join('') || '<tr><td colspan="7" class="empty">No fee records.</td></tr>';
    wireTableActions(tb);
  }

  async function editFee(id) {
    const rows = await api('/api/admin/fees');
    const f = rows.find(x => x.id === id);
    if (!f) return;
    openModal('Edit Fee Record', [
      { name: 'amount_due',  label: 'Amount Due',  type: 'number', value: f.amount_due,  required: true },
      { name: 'amount_paid', label: 'Amount Paid', type: 'number', value: f.amount_paid }
    ], async d => {
      await api(`/api/admin/fees/${id}`, { method: 'PUT', body: d });
      await loadFees();
    });
  }

  async function delFee(id) {
    if (!confirm('Delete this fee record?')) return;
    try {
      await api(`/api/admin/fees/${id}`, { method: 'DELETE' });
      await loadFees();
      toast('Fee record deleted.');
    } catch (e) { toast(e.message, 'error'); }
  }

  async function payFee(id) {
    const rows = await api('/api/admin/fees');
    const f = rows.find(x => x.id === id);
    if (!f) return;
    const balance = Number(f.amount_due) - Number(f.amount_paid);
    const amountStr = prompt(
      `Record payment for ${f.reg_no} — ${f.student_name}\n` +
      `Term: ${f.term}\n` +
      `Current Balance: KES ${balance.toLocaleString()}\n\n` +
      `Enter payment amount:`
    );
    if (amountStr === null) return;
    const amount = Number(amountStr);
    if (!amount || amount <= 0) return toast('Invalid amount', 'error');
    if (amount > balance) {
      if (!confirm(`Amount exceeds balance (KES ${balance.toLocaleString()}). Continue anyway?`)) return;
    }
    try {
      await api(`/api/admin/fees/${id}/pay`, { method: 'POST', body: { amount } });
      toast('Payment recorded.');
      await loadFees();
    } catch (e) { toast(e.message, 'error'); }
  }

  // ---------------- Timetable ----------------
  const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  async function loadTimetable() {
    ttCache = await api('/api/admin/timetable');

    const grid = $('#ttGrid');
    if (!grid) return;

    const times = [...new Set(ttCache.map(t => `${t.start_time}-${t.end_time}`))].sort();

    if (!times.length) {
      grid.innerHTML = '<p class="empty" style="grid-column:1/-1;">No slots scheduled. Click "Add Slot" to begin.</p>';
    } else {
      let html = '<div class="tt-cell tt-head"></div>';
      DAYS.forEach(d => { html += `<div class="tt-cell tt-head">${d}</div>`; });
      times.forEach(timeStr => {
        const [start, end] = timeStr.split('-');
        html += `<div class="tt-cell tt-time">${start}<br>${end}</div>`;
        DAYS.forEach(day => {
          const slot = ttCache.find(t => t.day === day && `${t.start_time}-${t.end_time}` === timeStr);
          if (slot) {
            html += `<div class="tt-cell tt-slot">
              <div class="tt-slot-code">${esc(slot.code)}</div>
              <div class="tt-slot-title">${esc(slot.title)}</div>
              <div class="tt-slot-meta">${esc(slot.room || '—')}</div>
              <div class="tt-slot-meta">${esc(slot.trainer || '—')}</div>
            </div>`;
          } else {
            html += '<div class="tt-cell tt-empty">—</div>';
          }
        });
      });
      grid.innerHTML = html;
    }

    const tb = $('#ttTable tbody');
    tb.innerHTML = ttCache.map(t => `
      <tr>
        <td><input type="checkbox" class="tt-check" data-id="${t.id}" /></td>
        <td>${esc(t.day)}</td>
        <td>${esc(t.start_time)} – ${esc(t.end_time)}</td>
        <td>${esc(t.code)} — ${esc(t.title)}</td>
        <td>${esc(t.room || '')}</td>
        <td>${esc(t.trainer || '')}</td>
        <td>
          <button class="btn-xs danger" data-act="del-tt" data-id="${t.id}" type="button">Delete</button>
        </td>
      </tr>`).join('') || '<tr><td colspan="7" class="empty">No slots.</td></tr>';
    wireTableActions(tb);

    const selAll = $('#ttSelectAll');
    if (selAll) {
      selAll.checked = false;
      selAll.onclick = () => {
        document.querySelectorAll('.tt-check').forEach(cb => cb.checked = selAll.checked);
      };
    }
  }

  async function delTT(id) {
    if (!confirm('Delete this slot?')) return;
    try {
      await api(`/api/admin/timetable/${id}`, { method: 'DELETE' });
      await loadTimetable();
      toast('Slot deleted.');
    } catch (e) { toast(e.message, 'error'); }
  }

  // ---------------- Assignments ----------------
  async function loadAssignments() {
    const [rows, courses] = await Promise.all([api('/api/admin/assignments'), api('/api/admin/courses')]);
    const courseSelect = $('#assignmentCatCourse');
    if (courseSelect) {
      const current = courseSelect.value;
      courseSelect.innerHTML = '<option value="">Choose a course or select it by voice</option>' + courses.map(course => `<option value="${course.id}">${esc(course.code)} — ${esc(course.title)}</option>`).join('');
      if (courses.some(course => String(course.id) === current)) courseSelect.value = current;
    }
    const tb = $('#asgTable tbody');

    tb.innerHTML = rows.map(a => {
      const dueBadge = (() => {
        if (!a.due_date) return '—';
        const due = new Date(a.due_date);
        const now = new Date();
        const days = Math.ceil((due - now) / (1000 * 60 * 60 * 24));
        if (days < 0)  return `<span class="pill pill-red">Overdue (${-days}d)</span>`;
        if (days <= 3) return `<span class="pill pill-amber">Due in ${days}d</span>`;
        return esc(a.due_date);
      })();

      const subCount = a.submission_count || 0;
      const gradedCount = a.graded_count || 0;
      const fileCount = a.file_count || 0;
      const gradedBadge = subCount
        ? `<span class="pill ${gradedCount === subCount ? 'pill-green' : 'pill-amber'}">${gradedCount}/${subCount}</span>`
        : '<span class="pill pill-red">0</span>';

      return `
        <tr>
          <td>${esc(a.code)}</td>
          <td>${esc(a.title)}</td>
          <td>${dueBadge}</td>
          <td><strong>${subCount}</strong>${fileCount ? ` <span class="pill pill-green" style="font-size:9px;">${fileCount} PDF</span>` : ''}</td>
          <td>${gradedBadge}</td>
          <td>
            <button class="btn-xs" data-act="view-subs" data-id="${a.id}" type="button">View Submissions</button>
            <button class="btn-xs danger" data-act="del-asg" data-id="${a.id}" type="button">Delete</button>
          </td>
        </tr>`;
    }).join('') || '<tr><td colspan="6" class="empty">No assignments created.</td></tr>';
    wireTableActions(tb);
  }

  async function delAsg(id) {
    if (!confirm('Delete this assignment and all submissions?')) return;
    try {
      await api(`/api/admin/assignments/${id}`, { method: 'DELETE' });
      await loadAssignments();
      toast('Assignment deleted.');
    } catch (e) { toast(e.message, 'error'); }
  }

  async function viewSubs(id) {
    const subs = await api(`/api/admin/assignments/${id}/submissions`);
    const assignments = await api('/api/admin/assignments');
    const asg = assignments.find(a => a.id === id);
    const title = asg ? `${esc(asg.code)} — ${esc(asg.title)}` : 'Submissions';

    const body = subs.length
      ? `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; flex-wrap:wrap; gap:8px;">
          <span class="pill pill-amber">${subs.length} submission(s)</span>
          <div style="display:flex; gap:6px;">
            <button class="btn-xs" data-export-subs type="button">Export CSV</button>
            <button class="btn-xs" data-save-all type="button">Save All Grades</button>
          </div>
        </div>
        <div style="max-height:60vh; overflow:auto;">
          ${subs.map(s => `
            <div class="sub-card" data-sub="${s.id}">
              <div class="sub-head">
                <strong>${esc(s.reg_no)} — ${esc(s.student_name)}</strong>
                <span class="sub-date">${new Date(s.submitted_at).toLocaleString()}</span>
              </div>
              ${s.file_path ? `
                <div style="margin:8px 0;">
                  <a class="pdf-link" href="/api/admin/submission/${s.id}/file" target="_blank" rel="noopener">${esc(s.file_name || 'submission.pdf')}</a>
                </div>
              ` : ''}
              ${s.content ? `<div class="sub-content">${esc(s.content)}</div>` : ''}
              <div class="sub-grade-row">
                <div>
                  <label>Grade</label>
                  <input class="grade-input" data-field="grade" data-id="${s.id}" value="${esc(s.grade || '')}" placeholder="A" />
                </div>
                <div style="flex:1;">
                  <label>Feedback</label>
                  <input class="feedback-input" data-field="feedback" data-id="${s.id}" value="${esc(s.feedback || '')}" placeholder="Optional feedback…" />
                </div>
                <button class="btn-xs" data-save-one="${s.id}" type="button">Save</button>
              </div>
            </div>
          `).join('')}
        </div>`
      : '<p class="empty">No submissions yet.</p>';

    showCustomModal(title, body, overlay => {
      overlay.addEventListener('click', async e => {
        const saveOne = e.target.closest('[data-save-one]');
        const saveAll = e.target.closest('[data-save-all]');
        const exportBtn = e.target.closest('[data-export-subs]');

        if (saveOne) {
          const subId = Number(saveOne.dataset.saveOne);
          const grade = overlay.querySelector(`[data-field="grade"][data-id="${subId}"]`).value;
          const feedback = overlay.querySelector(`[data-field="feedback"][data-id="${subId}"]`).value;
          try {
            await api(`/api/admin/submissions/${subId}`, { method: 'PUT', body: { grade, feedback } });
            toast(grade ? 'Grade saved. Student notified.' : 'Saved.');
          } catch (err) { toast(err.message, 'error'); }
        }

        if (saveAll) {
          try {
            for (const s of subs) {
              const grade = overlay.querySelector(`[data-field="grade"][data-id="${s.id}"]`).value;
              const feedback = overlay.querySelector(`[data-field="feedback"][data-id="${s.id}"]`).value;
              await api(`/api/admin/submissions/${s.id}`, { method: 'PUT', body: { grade, feedback } });
            }
            toast('All grades saved. Students notified.');
          } catch (err) { toast(err.message, 'error'); }
        }

        if (exportBtn) {
          const rows = [['Reg No', 'Name', 'Submitted', 'Content', 'PDF File', 'Grade', 'Feedback']];
          subs.forEach(s => rows.push([
            s.reg_no, s.student_name, s.submitted_at, s.content || '',
            s.file_name || (s.file_path ? 'PDF' : ''),
            overlay.querySelector(`[data-field="grade"][data-id="${s.id}"]`).value,
            overlay.querySelector(`[data-field="feedback"][data-id="${s.id}"]`).value
          ]));
          downloadCSV(`submissions-${id}-${Date.now()}.csv`, toCSV(rows));
          toast('CSV downloaded.');
        }
      });
    });
  }

  // ---------------- Attendance ----------------
  async function loadAttendance(preselectedCourseId) {
    await ensureCache();

    const filter = $('#attCourseFilter');
    if (filter && filter.options.length <= 1) {
      coursesCache.forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.id;
        opt.textContent = `${c.code} — ${c.title}`;
        filter.appendChild(opt);
      });
    }

    const courseId = preselectedCourseId || filter?.value || '';
    if (!courseId) {
      $('#attSummary').innerHTML = '<p class="empty">Select a course to view attendance.</p>';
      $('#attTable tbody').innerHTML = '';
      return;
    }

    filter.value = courseId;

    const summary = await api(`/api/admin/attendance-summary/${courseId}`);
    $('#attSummary').innerHTML = summary.length ? `
      <table>
        <thead><tr><th>Reg No</th><th>Name</th><th>Total</th><th>Present</th><th>Absent</th><th>Late</th><th>Rate</th></tr></thead>
        <tbody>
          ${summary.map(s => {
            const rate = s.total ? Math.round((s.present / s.total) * 100) : 0;
            const pillCls = rate >= 75 ? 'pill-green' : rate >= 50 ? 'pill-amber' : 'pill-red';
            return `
              <tr>
                <td>${esc(s.reg_no)}</td>
                <td>${esc(s.name)}</td>
                <td>${s.total || 0}</td>
                <td>${s.present || 0}</td>
                <td>${s.absent || 0}</td>
                <td>${s.late || 0}</td>
                <td><span class="pill ${pillCls}">${rate}%</span></td>
              </tr>`;
          }).join('')}
        </tbody>
      </table>
    ` : '<p class="empty">No students enrolled in this course.</p>';

    const records = await api(`/api/admin/attendance/${courseId}`);
    const tb = $('#attTable tbody');
    tb.innerHTML = records.map(r => `
      <tr>
        <td>${esc(r.date)}</td>
        <td>${esc(r.reg_no)} — ${esc(r.student_name)}</td>
        <td><span class="pill ${r.status === 'present' ? 'pill-green' : r.status === 'absent' ? 'pill-red' : 'pill-amber'}">${esc(r.status)}</span></td>
        <td>${esc(r.notes || '')}</td>
        <td><button class="btn-xs danger" data-act="del-att" data-id="${r.id}" type="button">Delete</button></td>
      </tr>`).join('') || '<tr><td colspan="5" class="empty">No records.</td></tr>';

    wireTableActions(tb);
  }

  async function loadLecturerAttendance() {
    const dateInput = $('#lectAttDate');
    if (!dateInput.value) dateInput.value = new Date().toISOString().slice(0, 10);
    const rows = await api(`/api/admin/lecturer-attendance?date=${encodeURIComponent(dateInput.value)}`);
    const counts = { present: 0, absent: 0, late: 0, excused: 0, unmarked: 0 };
    rows.forEach(row => { counts[row.status || 'unmarked'] = (counts[row.status || 'unmarked'] || 0) + 1; });
    $('#lectAttSummary').innerHTML = `<span class="pill pill-green">${counts.present} present</span> <span class="pill pill-red">${counts.absent} absent</span> <span class="pill pill-amber">${counts.late} late</span> <span class="pill">${counts.excused} excused</span> <span class="pill">${counts.unmarked} unmarked</span>`;
    $('#lectAttTable tbody').innerHTML = rows.map(row => `
      <tr>
        <td>${esc(row.staff_no)}</td><td>${esc(row.name)}</td>
        <td><select class="lect-att-status" data-id="${row.lecturer_id}" style="padding:7px;border:1px solid var(--border);border-radius:6px;background:var(--card);color:var(--text);">
          <option value="">— Unmarked —</option>
          <option value="present" ${row.status === 'present' ? 'selected' : ''}>Present</option>
          <option value="absent" ${row.status === 'absent' ? 'selected' : ''}>Absent</option>
          <option value="late" ${row.status === 'late' ? 'selected' : ''}>Late</option>
          <option value="excused" ${row.status === 'excused' ? 'selected' : ''}>Excused</option>
        </select></td>
        <td><input class="lect-att-notes" data-id="${row.lecturer_id}" value="${esc(row.notes || '')}" maxlength="500" placeholder="Optional note" style="width:100%;min-width:150px;padding:7px;border:1px solid var(--border);border-radius:6px;background:var(--card);color:var(--text);" /></td>
      </tr>`).join('') || '<tr><td colspan="4" class="empty">No approved lecturers to mark.</td></tr>';
  }

  async function saveLecturerAttendance() {
    const date = $('#lectAttDate').value;
    const records = $$('.lect-att-status').filter(select => select.value).map(select => ({
      lecturer_id: Number(select.dataset.id),
      status: select.value,
      notes: $(`.lect-att-notes[data-id="${select.dataset.id}"]`)?.value || '',
    }));
    if (!date || !records.length) return toast('Choose a date and mark at least one lecturer.', 'error');
    try {
      await api('/api/admin/lecturer-attendance', { method: 'POST', body: { date, records } });
      toast(`Saved attendance for ${records.length} lecturer(s).`);
      await loadLecturerAttendance();
    } catch (err) { toast(err.message, 'error'); }
  }

  async function loadLibrary() {
    const [rows, payments] = await Promise.all([
      api('/api/admin/materials'), api('/api/admin/material-payments'),
    ]);
    $('#adminMaterialsList').innerHTML = `${payments.length ? `
      <h3 style="margin:0 0 10px;">Bank payments awaiting verification</h3>
      <div class="table-wrap" style="margin-bottom:24px;"><table><thead><tr><th>Buyer</th><th>Course material</th><th>Amount</th><th>Bank reference</th><th>Contact</th><th>Submitted</th><th>Review</th></tr></thead>
      <tbody>${payments.map(p => `<tr>
        <td>${esc(p.payer_name || p.reg_no || 'Buyer')}${p.reg_no ? `<br><small>${esc(p.reg_no)}</small>` : '<br><small>Guest</small>'}</td>
        <td>${esc(p.code)} — ${esc(p.course_title)}<br><strong>${esc(p.material_title)}</strong></td>
        <td>KES ${Number(p.amount_due).toLocaleString()}</td>
        <td><strong>${esc(p.payment_reference)}</strong></td>
        <td>${esc(p.guest_phone || '')}${p.email ? `<br><small>${esc(p.email)}</small>` : ''}</td>
        <td>${esc(p.created_at)}</td>
        <td><button class="btn-xs" type="button" data-bank-decision="approve" data-id="${p.id}">Approve</button> <button class="btn-xs danger" type="button" data-bank-decision="reject" data-id="${p.id}">Reject</button></td>
      </tr>`).join('')}</tbody></table></div>` : ''}
      <h3 style="margin:0 0 10px;">Course library</h3>${rows.length ? `
      <div class="table-wrap"><table><thead><tr><th>Course</th><th>Resource</th><th>Access</th><th>Price</th><th>Downloads</th><th>Actions</th></tr></thead>
      <tbody>${rows.map(row => `<tr>
        <td>${esc(row.code)} — ${esc(row.course_title)}</td>
        <td><strong>${esc(row.title)}</strong><br><small>${esc(row.resource_category || 'other')} · ${esc(row.file_name || 'link/text resource')}</small></td>
        <td>${Number(row.is_paid) ? '<span class="pill pill-amber">Paid</span>' : '<span class="pill pill-green">Free</span>'}</td>
        <td>${Number(row.is_paid) ? `KES ${Number(row.price).toLocaleString()}` : '—'}</td>
        <td>${Number(row.download_count || 0)}</td>
        <td><button class="btn-xs" type="button" data-edit-material="${row.id}">Edit</button> <button class="btn-xs danger" type="button" data-delete-material="${row.id}">Delete</button></td>
      </tr>`).join('')}</tbody></table></div>` : '<p class="empty">No books or study materials yet. Upload one to start the course library.</p>'}`;
  }

  async function openAdminMaterialModal(material = null) {
    try { await ensureCache(); } catch (err) { return toast(err.message, 'error'); }
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="modal" style="max-width:640px;">
        <h3>${material ? 'Edit Course Material' : 'Upload Book or Study Material'}</h3>
        <form id="adminMaterialForm" class="modal-form">
          <label>Course</label><select name="course_id" required><option value="">— Select course —</option>${coursesCache.map(c => `<option value="${c.id}" ${Number(c.id) === Number(material?.course_id) ? 'selected' : ''}>${esc(c.code)} — ${esc(c.title)}</option>`).join('')}</select>
          <label>Resource type</label><select name="resource_category"><option value="book" ${material?.resource_category === 'book' ? 'selected' : ''}>Book</option><option value="notes" ${material?.resource_category === 'notes' ? 'selected' : ''}>Notes</option><option value="slides" ${material?.resource_category === 'slides' ? 'selected' : ''}>Slides</option><option value="video" ${material?.resource_category === 'video' ? 'selected' : ''}>Video</option><option value="other" ${!['book','notes','slides','video'].includes(material?.resource_category) ? 'selected' : ''}>Other</option></select>
          <label>Title</label><input name="title" required maxlength="160" placeholder="e.g. Introduction to Accounting" value="${esc(material?.title || '')}" />
          <label>Description</label><textarea name="description" rows="3" maxlength="2000">${esc(material?.description || '')}</textarea>
          <label>Release date</label><input type="date" name="release_date" value="${esc(material?.release_date || new Date().toISOString().slice(0,10))}" required />
          <label>Access</label><select name="access" id="adminMaterialAccess"><option value="free" ${!Number(material?.is_paid) ? 'selected' : ''}>Free</option><option value="paid" ${Number(material?.is_paid) ? 'selected' : ''}>Paid</option></select>
          <div id="adminMaterialPriceWrap" style="display:none;"><label>Price (KES)</label><input type="number" name="price" min="1" step="1" value="${Number(material?.price) || ''}" /></div>
          <label>Book / notes file <span id="adminMaterialFileHint">(optional for free links/text)</span></label>
          <input type="file" id="adminMaterialFile" accept=".pdf,.doc,.docx,.ppt,.pptx,.jpg,.jpeg,.png,.webp,.mp4,.webm" />
          ${material && (material.file_name || material.external_url) ? `<p style="font-size:12px;color:var(--muted);">Current attachment: ${esc(material.file_name || material.external_url)}</p><label><input type="checkbox" name="remove_attachment" value="yes" /> Remove current file/link</label>` : ''}
          <div id="adminMaterialExternalWrap"><label>Free external link (optional)</label><input type="url" name="external_url" placeholder="https://..." value="${esc(material?.external_url || '')}" /></div>
          <p id="adminMaterialPaidHint" style="display:none;color:var(--danger);font-size:12px;">Paid items must be uploaded as a file. External links cannot be protected from direct sharing.</p>
        </form>
        <div class="modal-actions"><button class="btn-ghost dark" data-close type="button">Cancel</button><button class="btn-primary" id="adminMaterialSave" type="button">${material ? 'Save Changes' : 'Upload'}</button></div>
      </div>`;
    document.body.appendChild(overlay);
    overlay.addEventListener('click', e => { if (e.target === overlay || e.target.closest('[data-close]')) overlay.remove(); });
    const access = overlay.querySelector('#adminMaterialAccess');
    const file = overlay.querySelector('#adminMaterialFile');
    const syncAccess = () => {
      const paid = access.value === 'paid';
      overlay.querySelector('#adminMaterialPriceWrap').style.display = paid ? 'block' : 'none';
      overlay.querySelector('#adminMaterialExternalWrap').style.display = paid ? 'none' : 'block';
      overlay.querySelector('#adminMaterialPaidHint').style.display = paid ? 'block' : 'none';
      overlay.querySelector('#adminMaterialFileHint').textContent = paid ? '(required for paid access)' : '(optional for free links/text)';
    };
    access.addEventListener('change', syncAccess);
    syncAccess();
    overlay.querySelector('#adminMaterialSave').addEventListener('click', async () => {
      const form = overlay.querySelector('#adminMaterialForm');
      if (!form.reportValidity()) return;
      const data = Object.fromEntries(new FormData(form));
      const paid = data.access === 'paid';
      if (paid && !file.files.length && !material?.storage_key) return toast('Paid materials must be uploaded as a file.', 'error');
      if (paid && (!Number.isInteger(Number(data.price)) || Number(data.price) < 1)) return toast('Enter a whole-number price in KES.', 'error');
      const button = overlay.querySelector('#adminMaterialSave');
      button.disabled = true;
      try {
        let uploaded = {};
        if (file.files.length) {
          const uploadData = new FormData(); uploadData.append('file', file.files[0]);
          const response = await fetch('/api/admin/materials/upload', { method: 'POST', credentials: 'same-origin', body: uploadData });
          const result = await response.json();
          if (!response.ok) throw new Error(result.error || 'Upload failed');
          uploaded = result;
        }
        await api(material ? `/api/admin/materials/${material.id}` : '/api/admin/materials', { method: material ? 'PUT' : 'POST', body: {
          course_id: Number(data.course_id), title: data.title, description: data.description,
          release_date: data.release_date, resource_category: data.resource_category,
          is_paid: paid, price: paid ? Number(data.price) : 0,
          external_url: paid ? '' : data.external_url, remove_attachment: data.remove_attachment === 'yes',
          ...uploaded,
        } });
        overlay.remove(); toast(material ? 'Material updated.' : 'Material added to the course library.'); await loadLibrary();
      } catch (err) { button.disabled = false; toast(err.message, 'error'); }
    });
  }

  async function delAtt(id) {
    if (!confirm('Delete this attendance record?')) return;
    try {
      await api(`/api/admin/attendance/${id}`, { method: 'DELETE' });
      await loadAttendance();
      toast('Record deleted.');
    } catch (e) { toast(e.message, 'error'); }
  }

  async function openTakeAttendanceModal() {
    await ensureCache();

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="modal" style="max-width:720px;">
        <h3>Take Attendance</h3>
        <form id="attForm" class="modal-form">
          <label>Course</label>
          <select name="course_id" id="attFormCourse" required>
            <option value="">— Select course —</option>
            ${coursesCache.map(c => `<option value="${c.id}">${esc(c.code)} — ${esc(c.title)}</option>`).join('')}
          </select>

          <label>Date</label>
          <input type="date" name="date" id="attFormDate" value="${new Date().toISOString().slice(0,10)}" required />

          <label>Students</label>
          <div id="attStudentsList" style="max-height:50vh; overflow:auto; border:1px solid var(--border); border-radius:var(--radius-sm); padding:12px;">
            <p style="color:var(--muted); font-size:13px;">Select a course to load students.</p>
          </div>
        </form>
        <div class="modal-actions">
          <button class="btn-ghost dark" data-close type="button">Cancel</button>
          <button class="btn-primary" id="attSaveBtn" type="button">Save Attendance</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    overlay.addEventListener('click', e => {
      if (e.target === overlay || e.target.closest('[data-close]')) overlay.remove();
    });

    const courseSelect = overlay.querySelector('#attFormCourse');

    async function loadStudents() {
      const cid = courseSelect.value;
      const list = overlay.querySelector('#attStudentsList');
      if (!cid) {
        list.innerHTML = '<p style="color:var(--muted); font-size:13px;">Select a course to load students.</p>';
        return;
      }
      const students = await api(`/api/admin/courses/${cid}/students`);
      if (!students.length) {
        list.innerHTML = '<p style="color:var(--muted); font-size:13px;">No students enrolled.</p>';
        return;
      }
      list.innerHTML = students.map(s => `
        <div style="display:flex; align-items:center; justify-content:space-between; padding:8px 0; border-bottom:1px solid var(--border-soft); gap:12px;">
          <div>
            <strong style="font-size:13px;">${esc(s.name)}</strong>
            <div style="font-size:11px; color:var(--muted); font-family:var(--font-mono);">${esc(s.reg_no)}</div>
          </div>
          <select class="att-status" data-student-id="${s.id}" style="padding:6px; border-radius:6px; border:1px solid var(--border); background:var(--card); color:var(--text); font-family:inherit;">
            <option value="present">Present</option>
            <option value="absent">Absent</option>
            <option value="late">Late</option>
          </select>
        </div>`).join('');
    }

    courseSelect.addEventListener('change', loadStudents);

    overlay.querySelector('#attSaveBtn').addEventListener('click', async () => {
      const cid = Number(courseSelect.value);
      const date = overlay.querySelector('#attFormDate').value;
      if (!cid || !date) return toast('Select course and date', 'error');

      const selects = overlay.querySelectorAll('.att-status');
      if (!selects.length) return toast('No students to mark', 'error');

      const records = [...selects].map(s => ({
        student_id: Number(s.dataset.studentId),
        status: s.value
      }));

      try {
        await api('/api/admin/attendance', { method: 'POST', body: { course_id: cid, date, records } });
        overlay.remove();
        toast(`Attendance saved for ${records.length} students`);
        if ($('#attCourseFilter').value === String(cid)) {
          await loadAttendance(cid);
        } else {
          $('#attCourseFilter').value = cid;
          await loadAttendance(cid);
        }
      } catch (e) { toast(e.message, 'error'); }
    });
  }

  // ---------------- Live Classes ----------------
  const liveProgressTimers = new Map();
  async function loadLiveClasses() {
    liveProgressTimers.forEach(timer => clearInterval(timer));
    liveProgressTimers.clear();
    const rows = await api('/api/admin/live-classes');
    const tb = $('#liveClassesTable tbody');

    tb.innerHTML = rows.map(c => {
      const start = new Date(c.scheduled_at);
      const status = c.status || 'SCHEDULED';
      const pillCls = status === 'LIVE' ? 'pill-green' : status === 'COMPLETED' ? 'pill-red' : 'pill-amber';

      return `
        <tr>
          <td>${esc(c.code)}</td>
          <td>${esc(c.title)}</td>
          <td>${esc(c.lecturer_name || 'Herald Trainer')}</td>
          <td>${start.toLocaleString()}</td>
          <td>${c.duration_minutes} min</td>
          <td><span class="pill ${pillCls}">${status}</span></td>
          <td>
            ${status === 'LIVE' ? `<button class="btn-xs" data-act="monitor-lc" data-id="${c.id}" type="button">Participants</button><button class="btn-xs danger" data-act="end-lc" data-id="${c.id}" type="button">End for everyone</button><a class="btn-xs" href="${esc(c.meeting_url)}" style="text-decoration:none;display:inline-block">Open room</a>` : ''}
            ${status === 'SCHEDULED' ? `<button class="btn-xs danger" data-act="del-lc" data-id="${c.id}" type="button">Delete</button>` : ''}
          </td>
        </tr>`;
    }).join('') || '<tr><td colspan="7" class="empty">No live classes scheduled.</td></tr>';

    wireTableActions(tb);
    tb.querySelectorAll('[data-act="end-lc"]').forEach(button => button.addEventListener('click', async () => {
      if (!confirm('End this live class and disconnect every participant?')) return;
      try { await api(`/api/admin/live-classes/${button.dataset.id}/end`, { method: 'POST' }); toast('Class ended for everyone.'); await loadLiveClasses(); }
      catch (error) { toast(error.message, 'error'); }
    }));
    tb.querySelectorAll('tr').forEach(row => {
      const id = row.querySelector('[data-act="monitor-lc"]')?.dataset.id;
      if (id) row.insertAdjacentHTML('afterend', `<tr><td data-participants="${id}" colspan="7" hidden></td></tr>`);
    });
    tb.querySelectorAll('[data-act="monitor-lc"]').forEach(button => button.addEventListener('click', async () => {
      const cell = tb.querySelector(`[data-participants="${button.dataset.id}"]`);
      const id = button.dataset.id;
      if (liveProgressTimers.has(id)) {
        clearInterval(liveProgressTimers.get(id)); liveProgressTimers.delete(id);
        cell.hidden = true; button.textContent = 'Participants'; return;
      }
      cell.hidden = false; button.textContent = 'Hide progress';
      const refreshProgress = async () => {
       try {
        const state = await api(`/api/admin/live-classes/${id}/progress`);
        const participants = state.participants || [];
        const average = participants.length ? Math.round(participants.reduce((sum, person) => sum + person.attendance_percentage, 0) / participants.length) : 0;
        cell.innerHTML = `<div class="live-class-progress"><strong>Live attendance progress</strong><span>${average}% average attendance · ${participants.filter(p => p.connected).length}/${participants.length} connected · Based on class time elapsed</span><div class="table-wrap"><table><thead><tr><th>Participant</th><th>Connection</th><th>Time attended</th><th>Attendance</th></tr></thead><tbody>${participants.map(p => `<tr><td>${esc(p.name)} (${esc(p.reg_no)})</td><td>${p.connected ? 'Connected' : 'Not connected'}</td><td>${Math.floor(p.duration_seconds / 60)}m ${p.duration_seconds % 60}s</td><td><div class="attendance-progress"><span>${p.attendance_percentage}%</span><div><i style="width:${p.attendance_percentage}%"></i></div></div></td></tr>`).join('') || '<tr><td colspan="4" class="empty">No active students are enrolled in this course.</td></tr>'}</tbody></table></div></div>`;
       } catch (error) { cell.innerHTML = `<span>${esc(error.message)}</span>`; }
      };
      try {
        await refreshProgress();
        liveProgressTimers.set(id, setInterval(refreshProgress, 5000));
      } catch (error) { toast(error.message, 'error'); }
    }));
    await loadLiveClassAttendance();
  }

  async function loadLiveClassAttendance() {
    const table = $('#liveAttendanceTable tbody');
    if (!table) return;
    const query = new URLSearchParams();
    for (const [element, key] of [['liveAttendanceDate','date'],['liveAttendanceCourse','course_id'],['liveAttendanceStudent','student_id'],['liveAttendanceLecturer','lecturer_id']]) {
      const value = document.getElementById(element)?.value;
      if (value) query.set(key, value);
    }
    try {
      const [rows, courses, students, lecturers] = await Promise.all([
        api(`/api/admin/live-class-attendance?${query}`), api('/api/admin/courses'), api('/api/admin/students'), api('/api/admin/live-class-lecturers'),
      ]);
      const fill = (id, values, label) => {
        const select = document.getElementById(id);
        if (!select || select.dataset.loaded) return;
        select.insertAdjacentHTML('beforeend', values.map(v => `<option value="${esc(v.id)}">${esc(label(v))}</option>`).join(''));
        select.dataset.loaded = '1';
      };
      fill('liveAttendanceCourse', courses, c => `${c.code} — ${c.title}`);
      fill('liveAttendanceStudent', students, s => `${s.name} (${s.reg_no})`);
      fill('liveAttendanceLecturer', [...new Map(lecturers.map(l => [Number(l.id), l])).values()], l => l.name);
      const formatDuration = seconds => {
        const total = Math.max(0, Math.floor(Number(seconds) || 0));
        return `${(total / 60).toFixed(1)} min`;
      };
      const groups = new Map();
      for (const row of rows) {
        const key = `${row.attendance_date}|${row.live_class_id}`;
        if (!groups.has(key)) groups.set(key, { rows: [], sample: row });
        groups.get(key).rows.push(row);
      }
      const time = value => value ? new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—';
      table.innerHTML = [...groups.values()].map((group, index) => {
        const { sample, rows: roster } = group;
        const present = roster.filter(r => r.status === 'present').length;
        const late = roster.filter(r => r.status === 'late').length;
        const absent = roster.filter(r => r.status === 'absent').length;
        const detailId = `live-attendance-roster-${index}`;
        const details = roster.map(r => `<div class="live-attendance-person"><span>${esc(r.student_name)}${r.participant_type === 'lecturer' ? ' · Lecturer' : ` · ${esc(r.reg_no)}`}</span><span class="pill ${r.status === 'present' ? 'pill-green' : r.status === 'late' ? 'pill-amber' : 'pill-red'}">${esc(r.status)}</span><span>${r.active_joined_at ? 'In class' : `${time(r.first_joined_at)} – ${time(r.last_left_at)}`}</span><span>${formatDuration(r.duration_seconds)}${r.active_joined_at ? ' · in class' : ''}</span></div>`).join('');
        return `<tr><td>${esc(sample.attendance_date)}</td><td><strong>${esc(sample.code)}</strong> — ${esc(sample.class_title)}</td><td>${esc(sample.lecturer_name)}</td><td><span class="pill pill-green">${present} present</span>${late ? ` <span class="pill pill-amber">${late} late</span>` : ''}${absent ? ` <span class="pill pill-red">${absent} absent</span>` : ''}</td><td><details><summary>${roster.length} participants</summary><div class="live-attendance-roster">${details}</div></details></td></tr>`;
      }).join('') || '<tr><td colspan="5" class="empty">No attendance records match these filters.</td></tr>';
    } catch (error) { table.innerHTML = `<tr><td colspan="8" class="empty">${esc(error.message)}</td></tr>`; }
  }
  $('#loadLiveAttendanceBtn')?.addEventListener('click', loadLiveClassAttendance);

  async function delLiveClass(id) {
    if (!confirm('Delete this live class?')) return;
    try {
      await api(`/api/admin/live-classes/${id}`, { method: 'DELETE' });
      await loadLiveClasses();
      toast('Live class deleted.');
    } catch (e) { toast(e.message, 'error'); }
  }
}
