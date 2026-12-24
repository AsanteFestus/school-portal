'use strict';
// New school modules (front end). Loaded after app.js; adds menu buttons and pages without changing the existing ones.
const MOD_PAGES = {};
const DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const lvl = (m) => (S.access && S.access[m]) || 'none';
const can = (m, l = 'view') => lvl(m) === 'manage' || (l === 'view' && lvl(m) === 'view');
const isStaff = () => ['admin', 'teacher'].includes(S.user.role);
const G = (u) => api('GET', u);
const yes = (v) => (v ? 'Yes' : '');
const btn = (act, label, id, cls = 'sec') => `<button class="${cls} sm" data-act="${act}" data-id="${e(id)}">${e(label)}</button>`;
const tabsBar = (page, tabs, cur) => `<div class="tabs noprint">${tabs.map(([k, l]) => `<a href="#/${page}/${k}" class="${(cur || tabs[0][0]) === k ? 'on' : ''}">${e(l)}</a>`).join('')}</div>`;
const rc = {}; // row caches by name
const find = (name, id) => (rc[name] || []).find((x) => String(x.id) === String(id));
const sel = (list, label) => list.map((x) => [x.id, x[label || 'name']]);
const done = (msg) => { toast(msg); render(); };
const remove = (url, what) => { if (!confirm(`Delete ${what}? This cannot be undone.`)) return Promise.resolve(); return api('DELETE', url).then(() => done('Deleted.')); };
const pct = (v) => (v === null || v === undefined ? '-' : v + '%');
const bar = (p) => `<div class="meter"><i style="width:${Math.max(0, Math.min(100, p))}%"></i></div>`;
const teachers = async () => { try { return await G('/teachers'); } catch { return []; } };
const num = (v) => (v === '' || v === undefined ? undefined : Number(v));
const kv = (rows) => `<div class="grid">${rows.map(([l, v]) => `<div class="kpi"><span>${e(l)}</span><b>${e(v)}</b></div>`).join('')}</div>`;

// ---------------------------------------------------------------- navigation
const SECTIONS = {
  admin: [['People', [['students', 'Students', 'x'], ['users', 'Users & Parents', 'x'], ['admissions', 'Admissions & Enrolment', 'admissions'], ['profile', 'Student Profiles', 'x'], ['staff', 'Teachers & Staff', 'staff'], ['certificates', 'Certificates', 'x'], ['docvault', 'Student Documents', 'x'], ['alumni', 'Alumni', 'x'], ['transcripts', 'Transcripts', 'x'], ['guardians', 'Parents & Guardians', 'guardians'], ['photos', 'Photos', 'x'], ['access', 'Accounts & Permissions', 'admin']]],
    ['Academics', [['uni', 'University: Courses & GPA', 'x'], ['setup', 'Classes & Subjects', 'x'], ['assign', 'Teacher Assignments', 'x'], ['academic', 'Years, Streams & Classes', 'academic'], ['timetable', 'Timetables (Class & Exam)', 'timetable'], ['exams', 'Exams & Assessment', 'exams'], ['tasks', 'Assignments & Quizzes', 'x'], ['resources', 'Online Resources', 'x'], ['reportentry', 'Report Entry', 'x'], ['gradebook', 'Gradebook', 'x'], ['results', 'Results', 'x'], ['analysis', 'Subject Analysis', 'x'], ['conduct', 'Report Remarks', 'x'], ['register', 'Mark Attendance (Online)', 'x'], ['performance', 'Academic Performance', 'x'], ['punctuality', 'Attendance & Punctuality', 'x']]],
    ['Finance & Assets', [['fees', 'Fees & Bands', 'x'], ['canteen', 'Canteen Fees', 'x'], ['classfees', 'Class Fees', 'x'], ['finance', 'Financial Records', 'ledger'], ['payroll', 'Payroll', 'x'], ['payslips', 'My Payslips', 'x'], ['library', 'Library', 'x'], ['inventory', 'Inventory & Assets', 'inventory']]],
    ['Boarding & Welfare', [['boarding', 'Houses & Boarding', 'x'], ['exeat', 'Exeat & Leave', 'x'], ['clubs', 'Clubs', 'x'], ['transport', 'School Transport', 'x'], ['incidents', 'Discipline & Recognition', 'x'], ['sickbay', 'Sick Bay', 'x'], ['visitors', 'Visitors Book', 'x'], ['leave', 'Staff Leave', 'x'], ['lessons', 'Lesson Plans', 'x'], ['idcards', 'Student ID Cards', 'x']]],
    ['Communication', [['sms', 'Messages & SMS', 'x'], ['notices', 'Notices & Events', 'x'], ['messages', 'Inbox', 'x'], ['comms', 'Communication Records', 'x']]],
    ['Administration', [['schooltype', 'School Type & Features', 'admin'], ['settings', 'School Settings', 'x'], ['branding', 'Settings & Branding', 'admin'], ['subscription', 'Subscription & Billing', 'admin'], ['reports', 'Reports & Exports', 'x'], ['analytics', 'Analytics', 'x'], ['reportbuilder', 'Report Builder', 'x'], ['restore', 'Backup & Restore', 'admin'], ['audit', 'Audit & Backup', 'x'], ['website', 'School Website', 'x'], ['aitools', 'AI Tools', 'x'], ['secmon', 'Security Monitor', 'x'], ['governance', 'Governance & Documents', 'x'], ['help', 'Help & Support', 'x']]],
    ['Learning & Support', [['onlineclasses', 'Online Classes', 'x'], ['appointments', 'Parent Appointments', 'x'], ['counselling', 'Counselling & Welfare', 'x'], ['procurement', 'Procurement', 'x'], ['examoffice', 'Exam Office', 'x']]]],
};
// which extra pages each non-admin role gets (the usual pages for each role are already in the base menu)
const ROLE_EXTRAS = {
  examofficer: ['examoffice', 'transcripts', 'analytics', 'reportbuilder', 'payslips', 'photos', 'help'],
  transportmgr: ['transport', 'payslips', 'photos', 'help'],
  hr: ['procurement', 'reportbuilder', 'staff', 'payroll', 'payslips', 'leave', 'photos', 'help'],
  nurse: ['counselling', 'sickbay', 'payslips', 'photos', 'help'],
  librarian: ['library', 'payslips', 'photos', 'help'],
  teacher: ['onlineclasses', 'counselling', 'appointments', 'aitools', 'procurement', 'docvault', 'payslips', 'certificates', 'reportentry', 'uni', 'performance', 'punctuality', 'conduct', 'register', 'profile', 'boarding', 'exeat', 'tasks', 'gradebook', 'resources', 'library', 'sms', 'photos', 'incidents', 'sickbay', 'leave', 'lessons', 'idcards', 'help'],
  parent: ['onlineclasses', 'transcripts', 'appointments', 'docvault', 'certificates', 'uni', 'performance', 'exeat', 'transport', 'incidents', 'sickbay', 'tasks', 'gradebook', 'resources', 'canteen', 'classfees', 'finance', 'photos', 'help'],
  student: ['onlineclasses', 'transcripts', 'certificates', 'uni', 'tasks', 'gradebook', 'resources', 'library', 'photos', 'transport', 'help'],
  bursar: ['procurement', 'analytics', 'reportbuilder', 'payslips', 'reportentry', 'leave', 'visitors', 'canteen', 'classfees', 'sms', 'reports', 'finance', 'photos', 'help'],
};
const HEAD_HIDDEN = ['users', 'access', 'schooltype', 'subscription', 'restore', 'audit']; // the head runs the school but not accounts, billing or backups
function buildNav(base) { if (S.user.role === 'developer') return [['dash', 'Developer Console'], ['schools', 'Schools'], ['security', 'Account Security']]; return S.user.role === 'admin' ? [['dash', 'Dashboard'], ...extraNav()] : [...base, ...extraNav()]; }
A.navg = (el) => { const d = el.parentElement, t = el.dataset.id; d.open = !d.open; (S.navOpen ||= new Set())[d.open ? 'add' : 'delete'](t); };
function extraNav() {
  const r = S.user.role, out = [], secs = SECTIONS.admin, ex = ROLE_EXTRAS[r] || [];
  const label = (k, l) => ({ performance: ['teacher', 'admin'].includes(r) ? 'Academic Performance' : 'Progress Reports', finance: r === 'parent' ? 'Fee Statements' : l, tasks: ['teacher', 'admin'].includes(r) ? 'Assignments & Quizzes' : 'My Work & Quizzes', conduct: 'Report Remarks' }[k] || l);
  for (const [title, items] of secs) {
    const ok = items.filter(([k, , m]) => {
      if (['boarding', 'exeat'].includes(k) && !(S.cfg && S.cfg.boarding)) return false;
      if (k === 'uni' && !(S.cfg && S.cfg.school_type === 'university')) return false;
      if (S.user.head && HEAD_HIDDEN.includes(k)) return false;
      if (k === 'payslips' && r === 'admin') return false;
      if (k === 'conduct') return false; // replaced by Report Entry (dropdown remarks)
      if (k === 'reportentry' && r === 'teacher' && !(S.user.class_teacher_of || []).length) return false; // only class teachers prepare the class report
      if (r === 'admin') return true;
      if (ex.includes(k)) return k !== 'finance' || r === 'parent' || can('ledger');
      if (k === 'comms') return can('contactlog') || can('comms');
      return m !== 'x' && m !== 'admin' && can(m) && !(k === 'library' && r === 'student');
    });
    if (ok.length) { out.push(['#', title]); ok.forEach(([k, l]) => out.push([k, label(k, l)])); }
  }
  return out;
}

// ---------------------------------------------------------------- admissions & enrolment
const genderOpts = [['Male', 'Male'], ['Female', 'Female']];
MOD_PAGES.admissions = async (tab = 'apps') => {
  const head = `<h1>Admissions &amp; Enrolment</h1>` + tabsBar('admissions', [['apps', 'Applications'], ['promote', 'Promotion & Graduation'], ['history', 'Enrolment history']], tab);
  if (tab === 'promote') {
    return head + `<div class="card"><p class="muted">Move students up to the next class at the end of the year, or mark them as graduated. Tick the students to move.</p>
      <div class="bar"><select id="pfrom" data-change="promoLoad">${classOpts('', 'Move from class...')}</select><select id="pto">${classOpts('', 'Move to class...')}</select>
      <label class="inl"><input type="checkbox" id="pgrad"> Graduate instead</label><button data-act="promoGo" ${can('admissions', 'manage') ? '' : 'disabled'}>Move selected students</button></div><div id="plist"><p class="muted">Choose a class first.</p></div></div>`;
  }
  if (tab === 'history') {
    const h = await G('/enrolments');
    return head + table(['Date', 'Student', 'Action', 'From', 'To', 'Year'], h.map((x) => [fmtDate(x.date), `${e(x.name)} <span class="muted">${e(x.code)}</span>`, pill(x.action), e(x.from_class || ''), e(x.to_class || ''), e(x.year || '')]), 'No enrolment history yet.');
  }
  rc.adm = await G('/admissions');
  const m = can('admissions', 'manage');
  const counts = ['Applied', 'Accepted', 'Waitlisted', 'Rejected', 'Enrolled'].map((s) => [s, rc.adm.filter((x) => x.status === s).length]);
  return head + kv(counts) + (m ? `<div class="bar"><button data-act="admNew">+ New application</button></div>` : '') +
    table(['Applicant', 'Class', 'Guardian', 'Applied', 'Status', ''], rc.adm.map((a) => [`<span class="who">${avatar('admission', a.id, a.name, 34)}<span><b>${e(a.name)}</b><div class="muted">${e(a.gender || '')} ${fmtDate(a.dob)}</div></span></span>`, e(a.class_name || ''), `${e(a.guardian || '')}<div class="muted">${e(a.contact || '')}</div>`, fmtDate(a.applied_on), pill(a.status),
      m && a.status !== 'Enrolled' ? btn('admEdit', 'Update', a.id) + (a.status === 'Accepted' ? btn('admEnrol', 'Enrol', a.id, '') : '') + (['Accepted','Enrolled'].includes(a.status) ? ` <a class="btn sm sec" href="#/admletter/${a.id}">Letter</a>` : '') + (m ? ' ' + delb('/admissions', a.id, a.name) : '') : (m ? delb('/admissions', a.id, a.name) : '')]), 'No applications yet.');
};
const admFields = (a = {}, edit) => [{ n: 'name', label: 'Full name', value: a.name, req: 1 }, { n: 'gender', label: 'Gender', type: 'select', opts: genderOpts, value: a.gender, blank: '-' }, { n: 'dob', label: 'Date of birth', type: 'date', value: a.dob },
  { n: 'class_id', label: 'Class applied for', type: 'select', opts: S.classes.map((c) => [c.id, c.name]), value: a.class_id }, { n: 'guardian', label: 'Parent / guardian', value: a.guardian }, { n: 'contact', label: 'Phone', value: a.contact },
  { n: 'prev_school', label: 'Previous school', value: a.prev_school }, ...(edit ? [{ n: 'status', label: 'Decision', type: 'select', opts: ['Applied', 'Accepted', 'Waitlisted', 'Rejected'].map((x) => [x, x]), value: a.status }] : []), { n: 'notes', label: 'Notes', type: 'textarea', rows: 2, value: a.notes },
  { n: '_photo', label: 'Applicant photo (optional)', type: 'photo', kind: 'admission', ref: a.id, who: a.name }];
A.admNew = () => formModal('New application', admFields(), async (o) => { const r = await api('POST', '/admissions', o); await pfUpload('admission', r.id); done('Application recorded.'); });
A.admEdit = (el) => { const a = find('adm', el.dataset.id); formModal('Update application', admFields(a, 1), async (o) => { await api('PUT', '/admissions/' + a.id, o); await pfUpload('admission', a.id); done('Saved.'); }); };
A.admEnrol = async (el) => { if (!confirm('Enrol this applicant as a student?')) return; const r = await api('POST', `/admissions/${el.dataset.id}/enrol`); done('Enrolled. Student ID: ' + r.code); };
A.promoLoad = async (el) => {
  const l = $('#plist'); if (!el.value) return (l.innerHTML = '<p class="muted">Choose a class first.</p>');
  const rows = await G('/promotion/students?class_id=' + el.value);
  l.innerHTML = rows.length ? `<label class="inl"><input type="checkbox" checked data-change="promoAll"> Select all</label>` + table(['', 'ID', 'Name'], rows.map((s) => [`<input type="checkbox" class="pk" value="${s.id}" checked>`, e(s.code), e(s.name)])) : '<p class="muted">No active students in this class.</p>';
};
A.promoAll = (el) => document.querySelectorAll('.pk').forEach((c) => (c.checked = el.checked));
A.promoGo = async () => {
  const ids = [...document.querySelectorAll('.pk:checked')].map((c) => +c.value), grad = $('#pgrad').checked;
  if (!ids.length) return toast('Tick at least one student.');
  if (!confirm(`${grad ? 'Graduate' : 'Promote'} ${ids.length} student(s)?`)) return;
  const r = await api('POST', '/promotion', { from_class_id: $('#pfrom').value, to_class_id: $('#pto').value, graduate: grad, student_ids: ids });
  toast(`${r.moved} student(s) moved.`); A.promoLoad($('#pfrom'));
};

// ---------------------------------------------------------------- staff
MOD_PAGES.staff = async () => {
  rc.staff = await G('/staff'); const m = can('staff', 'manage');
  return `<h1>Teachers &amp; Staff</h1>${kv([['Total staff', rc.staff.length], ['Teaching', rc.staff.filter((s) => s.kind === 'Teaching').length], ['Non-teaching', rc.staff.filter((s) => s.kind !== 'Teaching').length], ['On leave', rc.staff.filter((s) => s.status === 'On leave').length]])}
    ${m ? '<div class="bar"><button data-act="stfNew">+ Add staff member</button><a class="btn sec" href="/api/export/staff">Export CSV</a></div>' : ''}
    ${table(['Staff no.', 'Name', 'Type', 'Title', 'Phone', 'Login', 'Status', ''], rc.staff.map((s) => [e(s.staff_no), `<span class="who">${avatar('staff', s.id, s.name, 30)}<b>${e(s.name)}</b></span>`, e(s.kind), e(s.role_title || ''), e(s.phone || ''), e(s.username || ''), pill(s.status), m ? btn('stfEdit', 'Edit', s.id) + ' ' + delb('/staff', s.id, s.name) : '']), 'No staff recorded yet.')}`;
};
async function stfFields(s = {}) {
  let users = []; if (S.user.role === 'admin') { try { users = (await G('/users')).filter((u) => u.role !== 'parent' && u.role !== 'student'); } catch {} }
  return [{ n: 'name', label: 'Full name', value: s.name, req: 1 }, { n: 'kind', label: 'Type', type: 'select', opts: [['Teaching', 'Teaching'], ['Non-teaching', 'Non-teaching']], value: s.kind }, { n: 'role_title', label: 'Job title', value: s.role_title },
    { n: 'department', label: 'Department', value: s.department }, { n: 'gender', label: 'Gender', type: 'select', opts: genderOpts, value: s.gender, blank: '-' }, { n: 'phone', label: 'Phone', value: s.phone }, { n: 'email', label: 'Email', value: s.email },
    { n: 'qualification', label: 'Qualification', value: s.qualification }, { n: 'employed_on', label: 'Date employed', type: 'date', value: s.employed_on }, { n: 'status', label: 'Status', type: 'select', opts: ['Active', 'On leave', 'Left'].map((x) => [x, x]), value: s.status },
    ...(users.length ? [{ n: 'user_id', label: 'Linked login account', type: 'select', opts: users.map((u) => [u.id, `${u.name} (${u.username})`]), value: s.user_id, blank: 'None' }] : []), { n: 'notes', label: 'Notes', type: 'textarea', rows: 2, value: s.notes },
    { n: '_photo', label: 'Photo (optional)', type: 'photo', kind: 'staff', ref: s.id, who: s.name }];
}
A.stfNew = async () => formModal('Add staff member', await stfFields(), async (o) => { const r = await api('POST', '/staff', o); await pfUpload('staff', r.id); done('Staff member added.'); });
A.stfEdit = async (el) => { const s = find('staff', el.dataset.id); formModal('Edit ' + s.name, await stfFields(s), async (o) => { await api('PUT', '/staff/' + s.id, o); await pfUpload('staff', s.id); done('Saved.'); }); };

// ---------------------------------------------------------------- guardians
MOD_PAGES.guardians = async () => {
  rc.gd = await G('/guardians'); const m = can('guardians', 'manage');
  return `<h1>Parents &amp; Guardians</h1><p class="muted">Contact details, emergency contacts and who may collect each child.</p>
    ${m ? '<div class="bar"><button data-act="gdNew">+ Add guardian</button><button class="sec" data-act="gdSync">Build from student records</button></div>' : ''}
    ${table(['Guardian', 'Contact', 'Children', ''], rc.gd.map((g) => [`<b>${e(g.name)}</b><div class="muted">${e(g.relationship || '')} ${e(g.occupation || '')}</div>`, `${e(g.phone || '')}<div class="muted">${e(g.email || '')}</div>`,
      g.children.map((c) => `${e(c.student_name)} <span class="muted">${e(c.class_name || '')}</span>${c.emergency ? ' <span class="pill A">Emergency</span>' : ''}${c.pickup ? ' <span class="pill P">Pickup</span>' : ''}`).join('<br>'), m ? btn('gdEdit', 'Edit', g.id) : '']), 'No guardian records yet. Use "Build from student records" to create them from the guardian names already on each student.')}`;
};
async function gdForm(g = { children: [] }) {
  const studs = await G('/students');
  const rows = (g.children || []).map((c) => c.student_id);
  formModal(g.id ? 'Edit guardian' : 'Add guardian', [{ n: 'name', label: 'Full name', value: g.name, req: 1 }, { n: 'relationship', label: 'Relationship (e.g. Mother)', value: g.relationship }, { n: 'phone', label: 'Phone', value: g.phone },
    { n: 'email', label: 'Email', value: g.email }, { n: 'occupation', label: 'Occupation', value: g.occupation }, { n: 'address', label: 'Address', value: g.address }, { n: 'kids', label: 'Children', type: 'multi', opts: studs.map((s) => [s.id, `${s.name} (${s.code})`]), value: rows },
    { n: 'emerg', label: 'Emergency contact for', type: 'multi', opts: studs.map((s) => [s.id, s.name]), value: (g.children || []).filter((c) => c.emergency).map((c) => c.student_id) },
    { n: 'pick', label: 'May collect', type: 'multi', opts: studs.map((s) => [s.id, s.name]), value: (g.children || []).filter((c) => c.pickup).map((c) => c.student_id) }], async (o) => {
    const em = new Set((o.emerg || []).map(Number)), pk = new Set((o.pick || []).map(Number));
    const body = { ...o, children: (o.kids || []).map((id) => ({ student_id: +id, emergency: em.has(+id), pickup: pk.has(+id) })) };
    await api(g.id ? 'PUT' : 'POST', '/guardians' + (g.id ? '/' + g.id : ''), body); done('Saved.');
  });
}
A.gdNew = () => gdForm();
A.gdEdit = (el) => gdForm(find('gd', el.dataset.id));
A.gdSync = async () => { const r = await api('POST', '/guardians/sync'); done(`${r.created} guardian record(s) created, ${r.linked} student(s) linked.`); };

// ---------------------------------------------------------------- academic years, streams, classes
MOD_PAGES.academic = async () => {
  const [a, ct] = await Promise.all([G('/academic'), G('/class-teachers')]); const m = can('academic', 'manage'), tch = await teachers();
  rc.ct = ct;
  return `<h1>Years, Streams &amp; Classes</h1>
    <div class="card"><h2 style="margin-top:0">Academic years</h2>${m ? '<div class="bar"><button data-act="yrNew">+ Add academic year</button></div>' : ''}
    ${table(['Year', 'Starts', 'Ends', ''], a.years.map((y) => [`<b>${e(y.name)}</b> ${y.current ? '<span class="pill P">Current</span>' : ''}`, fmtDate(y.start_date), fmtDate(y.end_date), m ? (y.current ? '' : btn('yrCur', 'Make current', y.id) + btn('yrDel', 'Delete', y.id)) : '']), 'No academic years recorded.')}</div>
    <div class="card"><h2 style="margin-top:0">Classes, streams and class teachers</h2><p class="muted">Classes and subjects are managed under <a href="#/setup">Classes &amp; Subjects</a>. Here you add streams (A, B, ...) and choose each class teacher.</p>
    ${table(['Class', 'Class teacher', 'Streams', ''], S.classes.map((c) => { const ss = a.streams.filter((s) => s.class_id === c.id), x = ct.find((k) => k.id === c.id) || {};
      return [`<b>${e(c.name)}</b>`, m ? `<select data-change="ctSet" data-id="${c.id}">${opts(tch.map((t) => [t.id, t.name]), x.class_teacher_id, '- none -')}</select>` : e(x.teacher_name || '-'),
        ss.map((s) => `<span class="pill L">${e(s.name)} (${s.students})</span>${m ? ` <a href="#" data-act="stDel" data-id="${s.id}" title="Remove stream">&times;</a>` : ''}`).join(' ') || '<span class="muted">No streams</span>',
        m ? btn('stNew', '+ Stream', c.id) + btn('stAssign', 'Assign students', c.id) : '']; }))}</div>`;
};
A.yrNew = () => formModal('Add academic year', [{ n: 'name', label: 'Year (e.g. 2027/2028)', req: 1 }, { n: 'start_date', label: 'Starts', type: 'date' }, { n: 'end_date', label: 'Ends', type: 'date' }], async (o) => { await api('POST', '/academic/years', o); done('Year added.'); });
A.yrCur = async (el) => { if (!confirm('Make this the current academic year? School settings will change to it.')) return; await api('POST', `/academic/years/${el.dataset.id}/current`); const m = await api('GET', '/me'); S.cfg = m.settings; done('Current year changed.'); };
A.yrDel = (el) => remove('/academic/years/' + el.dataset.id, 'this academic year');
A.stNew = (el) => formModal('Add stream', [{ n: 'name', label: 'Stream name (e.g. A)', req: 1 }], async (o) => { await api('POST', '/streams', { class_id: el.dataset.id, name: o.name }); done('Stream added.'); });
A.stDel = (el) => remove('/streams/' + el.dataset.id, 'this stream');
A.ctSet = async (el) => { await api('PUT', '/class-teachers/' + el.dataset.id, { teacher_id: el.value || null }); toast('Class teacher saved.'); };
A.stAssign = async (el) => {
  const cid = el.dataset.id, [studs, a] = await Promise.all([G('/streams/students?class_id=' + cid), G('/academic')]), ss = a.streams.filter((s) => String(s.class_id) === String(cid));
  if (!ss.length) return toast('Add a stream to this class first.');
  F._modal = async () => { const as = [...document.querySelectorAll('.sa')].map((x) => ({ student_id: +x.dataset.s, stream_id: x.value ? +x.value : null })); await api('POST', '/streams/assign', { assignments: as }); done('Streams saved.'); };
  modal(`<h2 style="margin-top:0">Assign students to streams</h2><form data-form="_modal">${table(['Student', 'Stream'], studs.map((s) => [e(s.name), `<select class="sa" data-s="${s.id}">${opts(ss.map((x) => [x.id, x.name]), s.stream_id, '-')}</select>`]))}
    <div class="err" id="merr"></div><div class="bar" style="justify-content:flex-end"><button type="button" class="sec" data-act="close">Cancel</button><button>Save</button></div></form>`, true);
};

// ---------------------------------------------------------------- exams & assessment
MOD_PAGES.exams = async (tab = 'sched') => {
  const adm = S.user.role === 'admin', m = can('exams', 'manage');
  const head = `<h1>Exams &amp; Assessment</h1>` + (adm ? tabsBar('exams', [['sched', 'Exam schedule'], ['track', 'Marks entry progress']], tab) : '');
  if (tab === 'track' && adm) {
    const p = await G('/assessment/progress');
    return head + `<p class="muted">How much of this term's marks each teacher has completed. Results are best released once everything reaches 100%.</p>` + table(['Class', 'Subject', 'Teacher', 'Complete', ''], p.map((r) => [e(r.class_name), e(r.subject_name), e(r.teacher_name), `${r.complete} of ${r.students}`, bar(r.percent) + ` ${r.percent}%`]), 'No teacher assignments yet.');
  }
  rc.ex = await G('/exams');
  return head + (m ? '<div class="bar"><button data-act="exNew">+ Schedule exam</button></div>' : '') + table(['Date', 'Time', 'Class', 'Subject', 'Exam', 'Venue', 'Invigilator', ''],
    rc.ex.map((x) => [fmtDate(x.exam_date), `${e(x.start_time)} (${x.duration} min)`, e(x.class_name), e(x.subject_name), e(x.name), e(x.venue || ''), e(x.invigilator_name || ''), m ? btn('exEdit', 'Edit', x.id) + btn('exDel', 'Delete', x.id) : '']), 'No exams scheduled.');
};
async function exFields(x = {}) {
  const t = await teachers();
  return [{ n: 'name', label: 'Exam name', value: x.name || 'End of term exam', req: 1 }, { n: 'class_id', label: 'Class', type: 'select', opts: sel(S.classes), value: x.class_id }, { n: 'subject_id', label: 'Subject', type: 'select', opts: sel(S.subjects), value: x.subject_id },
    { n: 'exam_date', label: 'Date', type: 'date', value: x.exam_date, req: 1 }, { n: 'start_time', label: 'Start time', type: 'time', value: x.start_time, req: 1 }, { n: 'duration', label: 'Duration (minutes)', type: 'number', value: x.duration || 90 },
    { n: 'venue', label: 'Venue', value: x.venue }, { n: 'max_marks', label: 'Maximum marks', type: 'number', value: x.max_marks || 100 }, { n: 'invigilator_id', label: 'Invigilator', type: 'select', opts: t.map((u) => [u.id, u.name]), value: x.invigilator_id, blank: '-' }];
}
A.exNew = async () => formModal('Schedule exam', await exFields(), async (o) => { await api('POST', '/exams', { ...o, term: S.cfg.term, year: S.cfg.year }); done('Exam scheduled.'); });
A.exEdit = async (el) => { const x = find('ex', el.dataset.id); formModal('Edit exam', await exFields(x), async (o) => { await api('PUT', '/exams/' + x.id, { ...o, term: x.term, year: x.year }); done('Saved.'); }); };
A.exDel = (el) => remove('/exams/' + el.dataset.id, 'this exam');

// ---------------------------------------------------------------- academic performance (progress over terms)
async function myKids() {
  if (S.user.role === 'student') return [{ id: S.user.student_id, name: S.user.name }];
  const r = await G('/fees'); return r.rows.map((x) => ({ id: x.student_id, name: x.name, class_name: x.class_name }));
}
const progressCard = (name, p) => `<div class="card"><h2 style="margin-top:0">${e(name)}</h2>${p.terms.length ? table(['Year', 'Term', 'Average', 'Grade', 'Position', 'Result'], p.terms.map((t) => [e(t.year), e(t.term), `<b>${t.average}%</b> ${bar(t.average)}`, e(t.grade), `${t.position} of ${t.class_size}`, pill(t.result) + (t.official ? '' : ' <span class="muted">not yet released</span>')])) : '<p class="muted">No released results yet.</p>'}</div>`;
MOD_PAGES.performance = async () => {
  if (isStaff()) {
    const p = await G('/performance');
    return `<h1>Academic Performance</h1><p class="muted">${e(S.cfg.term)} &middot; ${e(S.cfg.year)} &mdash; based on marks that are fully entered.</p>` + (p.length ? p.map((c) => `<div class="card"><h2 style="margin-top:0">${e(c.class_name)}</h2>
      ${kv([['Students', c.students], ['With results', c.with_results], ['Class average', pct(c.average)], ['Pass rate', pct(c.pass_rate)]])}
      ${c.top.length ? `<p><b>Top:</b> ${c.top.map((t) => `${e(t.name)} (${t.average}%)`).join(', ')}</p>` : ''}${c.needs_support.length ? `<p><b>Needs support:</b> ${c.needs_support.map((t) => `${e(t.name)} (${t.average}%)`).join(', ')}</p>` : ''}</div>`).join('') : '<p class="muted">No classes assigned to you yet.</p>')
      + (S.user.role === 'admin' ? '<p><a href="#/results">Open the results and report card manager</a></p>' : '');
  }
  const kids = await myKids(); if (!kids.length) return '<h1>Progress Reports</h1><p class="muted">No children are linked to your account yet.</p>';
  const ps = await Promise.all(kids.map(async (k) => [k, await G('/progress/' + k.id)]));
  return `<h1>Progress Reports</h1><p class="muted">Term-by-term performance. Only results the school has released are shown.</p>` + ps.map(([k, p]) => progressCard(k.name, p) + `<p><a class="btn sec" href="#/report/${k.id}">Current report card</a></p>`).join('');
};

// ---------------------------------------------------------------- attendance & punctuality
MOD_PAGES.punctuality = async (cid) => {
  const classes = S.user.role === 'admin' ? S.classes : (await G('/assignments')).reduce((a, x) => (a.some((c) => c.id === x.class_id) ? a : [...a, { id: x.class_id, name: x.class_name }]), []);
  const first = cid || (classes[0] && classes[0].id); let rows = [];
  if (first) rows = await G('/punctuality?class_id=' + first);
  return `<h1>Attendance &amp; Punctuality</h1><p class="muted">${e(S.cfg.term)} &middot; ${e(S.cfg.year)}. Attendance is recorded by teachers under <a href="#/work">My Classes</a>. Students with the most late arrivals appear first.</p>
    <div class="bar"><select data-change="punGo">${opts(classes.map((c) => [c.id, c.name]), first)}</select></div>
    ${table(['Student', 'Present', 'Late', 'Absent', 'Attendance', 'Late rate'], rows.map((r) => [`${e(r.name)} <span class="muted">${e(r.code)}</span>`, r.present, r.late, r.absent, `${pct(r.attendance_rate)}`, `${pct(r.late_rate)} ${r.late_rate >= 20 ? '<span class="pill A">Frequent</span>' : ''}`]), 'No attendance has been recorded for this class this term.')}`;
};
A.punGo = (el) => (location.hash = '#/punctuality/' + el.value);

// ---------------------------------------------------------------- timetable
MOD_PAGES.timetable = async (arg) => {
  const m = can('timetable', 'manage'), classes = await G('/timetable/classes'), tch = isStaff() ? await teachers() : [];
  let mode = 'c' + (classes[0] ? classes[0].id : ''); if (arg) mode = arg;
  const isT = mode[0] === 't', id = mode.slice(1);
  let rows = []; if (id) rows = await G(`/timetable?${isT ? 'teacher_id' : 'class_id'}=${id}`);
  rc.tt = rows; rc.ttClass = isT ? null : id;
  const periods = [...new Set(rows.map((r) => r.period))].sort((a, b) => a - b); if (!periods.length) periods.push(1, 2, 3);
  const cell = (d, p) => { const x = rows.find((r) => r.day === d && r.period === p); return x ? `<b>${e(x.subject_name)}</b><div class="muted">${e(isT ? x.class_name : x.teacher_name || '')} ${e(x.room || '')}</div>${m && !isT ? btn('ttDel', 'x', x.id) : ''}` : (m && !isT ? btn('ttAdd', '+', d + '-' + p) : ''); };
  return `<h1>Timetables &amp; Lesson Scheduling</h1><div class="bar"><select data-change="ttGo">${opts([...classes.map((c) => ['c' + c.id, 'Class: ' + c.name]), ...tch.map((t) => ['t' + t.id, 'Teacher: ' + t.name])], mode)}</select>
    ${m && !isT && id ? '<button data-act="ttAdd" data-id="1-1">+ Add lesson</button>' : ''}<button class="sec noprint" data-act="print">Print</button></div>
    ${id ? `<div class="tw"><table class="tt"><thead><tr><th>Period</th>${[1, 2, 3, 4, 5].map((d) => `<th>${DAYS[d]}</th>`).join('')}</tr></thead><tbody>${periods.map((p) => { const t = rows.find((r) => r.period === p && r.start_time);
      return `<tr><th>${p}${t ? `<div class="muted">${e(t.start_time)}-${e(t.end_time || '')}</div>` : ''}</th>${[1, 2, 3, 4, 5].map((d) => `<td>${cell(d, p)}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div>` : '<p class="muted">Choose a class.</p>'}`;
};
A.ttGo = (el) => (location.hash = '#/timetable/' + el.value);
async function ttForm(day, period, mode) {
  const t = await teachers(), cur = rc.tt.find((r) => r.day === day && r.period === period) || {}, cls = rc.ttClass;
  if (!cls) return toast('Choose a class (not a teacher) to add lessons.');
  formModal('Lesson', [{ n: 'day', label: 'Day', type: 'select', opts: [1, 2, 3, 4, 5, 6].map((d) => [d, DAYS[d]]), value: day }, { n: 'period', label: 'Period number', type: 'number', value: period },
    { n: 'subject_id', label: 'Subject', type: 'select', opts: sel(S.subjects), value: cur.subject_id }, { n: 'teacher_id', label: 'Teacher', type: 'select', opts: t.map((u) => [u.id, u.name]), value: cur.teacher_id, blank: '-' }, { n: 'room', label: 'Room', value: cur.room },
    { n: 'start_time', label: 'Starts', type: 'time', value: cur.start_time }, { n: 'end_time', label: 'Ends', type: 'time', value: cur.end_time }], async (o) => { await api('POST', '/timetable', { ...o, class_id: cls }); done('Lesson saved. Saving the same day and period again replaces it.'); }, 'Save', 'The system refuses clashes: a teacher or room cannot be in two places in the same period.');
}
A.ttAdd = (el) => { const [d, p] = el.dataset.id.split('-').map(Number); return ttForm(d, p); };
A.ttDel = (el) => remove('/timetable/' + el.dataset.id, 'this lesson');

// ---------------------------------------------------------------- finance
MOD_PAGES.finance = async (tab) => {
  if (!can('ledger')) {
    const kids = await myKids();
    return `<h1>Fee Statements</h1>${kids.length ? table(['Child', ''], kids.map((k) => [e(k.name), `<a class="btn sec" href="#/stmt/${k.id}">View statement</a>`])) : '<p class="muted">No children linked.</p>'}<p><a href="#/fees">Fees &amp; payments summary</a></p>`;
  }
  tab = tab || 'sum'; const m = can('ledger', 'manage');
  const head = `<h1>Fees &amp; Financial Records</h1>` + tabsBar('finance', [['sum', 'Summary'], ['ledger', 'Income & expenses'], ['owing', 'Fee defaulters']], tab) + `<p class="muted">Fee collection itself is on <a href="#/fees">Fees &amp; Payments</a>.</p>`;
  if (tab === 'ledger') {
    rc.lg = await G('/ledger');
    return head + (m ? '<div class="bar"><button data-act="lgNew" data-id="income">+ Other income</button><button data-act="lgNew" data-id="expense">+ Expense</button><a class="btn sec" href="/api/ledger/export.csv">Export CSV</a></div>' : '') +
      table(['Date', 'Type', 'Category', 'Description', 'Amount', 'By', ''], rc.lg.map((l) => [fmtDate(l.date), l.voided ? '<span class="pill A">Cancelled</span>' : pill(l.kind === 'income' ? 'Income' : 'Expense'), e(l.category), `${e(l.description)}${l.void_reason ? `<div class="muted">Cancelled: ${e(l.void_reason)}</div>` : ''}`, `<span style="${l.voided ? 'text-decoration:line-through' : ''}">${money(l.amount)}</span>`, e(l.by_name || ''), m && !l.voided ? btn('lgVoid', 'Cancel', l.id) : (m && l.voided ? delb('/ledger', l.id, l.category) : '')]), 'Nothing recorded yet.');
  }
  if (tab === 'owing') {
    const d = await G('/finance/defaulters');
    return head + kv([['Students owing', d.length], ['Total outstanding', money(d.reduce((a, r) => a + r.balance, 0))]]) + table(['Student', 'Class', 'Fees due', 'Paid', 'Balance', 'Contact', ''], d.map((r) => [`${e(r.name)} <span class="muted">${e(r.code)}</span>`, e(r.class_name || ''), money(r.net), money(r.paid), `<b>${money(r.balance)}</b>`, `${e(r.guardian || '')} ${e(r.contact || '')}`, `<a class="btn sec sm" href="#/stmt/${r.student_id}">Statement</a>`]), 'Nobody owes fees this term.');
  }
  const s = await G('/finance/summary');
  return head + `<p class="muted">From ${fmtDate(s.from)} onward.</p>` + kv([['Fees collected', money(s.fees_collected)], ['Other income', money(s.other_income)], ['Expenses', money(s.expenses)], ['Net position', money(s.net)], ['Fees still owed (this term)', money(s.outstanding_fees)]]) +
    (s.by_category.length ? '<h2>By category</h2>' + table(['Type', 'Category', 'Total'], s.by_category.map((c) => [pill(c.kind === 'income' ? 'Income' : 'Expense'), e(c.category), money(c.total)])) : '');
};
A.lgNew = (el) => formModal(el.dataset.id === 'income' ? 'Record other income' : 'Record expense', [{ n: 'category', label: 'Category (e.g. Utilities, Donations)' }, { n: 'amount', label: 'Amount', type: 'number', step: '0.01', req: 1 }, { n: 'date', label: 'Date', type: 'date', value: new Date().toISOString().slice(0, 10) },
  { n: 'description', label: 'Description', req: 1 }, { n: 'reference', label: 'Receipt / reference no.' }], async (o) => { await api('POST', '/ledger', { ...o, kind: el.dataset.id }); done('Recorded.'); });
A.lgVoid = (el) => formModal('Cancel entry', [{ n: 'reason', label: 'Reason for cancelling', req: 1 }], async (o) => { await api('POST', `/ledger/${el.dataset.id}/void`, o); done('Entry cancelled. It stays visible for the audit trail.'); }, 'Cancel entry', 'Entries are never erased; a cancelled entry is struck through and left out of the totals.');
MOD_PAGES.stmt = async (id) => {
  const r = await G('/finance/statement/' + id);
  const cur = (n) => r.school.currency + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2 });
  return `<div class="bar noprint"><button data-act="print">Print statement</button><button class="sec" data-act="back">Back</button></div><div class="card"><h1 style="margin-top:0">${e(r.school.name)}</h1><p class="muted">${e(r.school.address || '')} ${e(r.school.phone || '')}</p>
    <h2>Fee statement</h2><p><b>${e(r.student.name)}</b> (${e(r.student.code)}) &middot; ${e(r.student.class_name || '')}<br>Printed ${fmtDate(r.printed)}</p>
    ${table(['Year', 'Term', 'Fees', 'Discount', 'Paid', 'Balance'], r.terms.map((t) => [e(t.year), e(t.term), cur(t.total), cur(t.discount), cur(t.paid), `<b>${cur(t.balance)}</b>`]))}
    <h3>Payments</h3>${table(['Date', 'Receipt', 'Term', 'Method', 'Amount'], r.payments.map((p) => [fmtDate(p.date), e(p.receipt), `${e(p.term)} ${e(p.year)}`, e(p.method || ''), cur(p.amount)]), 'No payments yet.')}</div>`;
};

// ---------------------------------------------------------------- library
MOD_PAGES.libraryPhysical = async (tab = 'books') => {
  const m = can('library', 'manage'), head = `<h1>Library</h1>` + libTabs(tab);
  if (tab === 'loans') {
    rc.ln = await G('/library/loans');
    return head + (m ? '<div class="bar"><button data-act="lnNew">+ Issue a book</button></div>' : '') + table(['Book', 'Student', 'Issued', 'Due', 'Returned', ''], rc.ln.map((l) => [e(l.title), `${e(l.student_name)} <span class="muted">${e(l.code)}</span>`, fmtDate(l.issued_on), `${fmtDate(l.due_on)} ${l.overdue ? '<span class="pill A">Overdue</span>' : ''}`, l.returned_on ? fmtDate(l.returned_on) : '', m && !l.returned_on ? btn('lnRet', 'Return', l.id) : '']), 'No loans yet.');
  }
  rc.bk = await G('/library/books');
  return head + (m ? '<div class="bar"><button data-act="bkNew">+ Add book</button></div>' : '') + table(['Title', 'Author', 'Category', 'Shelf', 'Copies', 'Available', ''], rc.bk.map((b) => [`<b>${e(b.title)}</b>`, e(b.author || ''), e(b.category || ''), e(b.location || ''), b.copies, b.available, m ? btn('bkEdit', 'Edit', b.id) + btn('bkDel', 'Delete', b.id) : '']), 'No books yet.');
};
const bkFields = (b = {}) => [{ n: 'title', label: 'Title', value: b.title, req: 1 }, { n: 'author', label: 'Author', value: b.author }, { n: 'isbn', label: 'ISBN', value: b.isbn }, { n: 'category', label: 'Category', value: b.category }, { n: 'copies', label: 'Copies', type: 'number', value: b.copies || 1 }, { n: 'location', label: 'Shelf / location', value: b.location }];
A.bkNew = () => formModal('Add book', bkFields(), async (o) => { await api('POST', '/library/books', o); done('Book added.'); });
A.bkEdit = (el) => { const b = find('bk', el.dataset.id); formModal('Edit book', bkFields(b), async (o) => { await api('PUT', '/library/books/' + b.id, o); done('Saved.'); }); };
A.bkDel = (el) => remove('/library/books/' + el.dataset.id, 'this book');
A.lnNew = async () => { const [bk, st] = await Promise.all([G('/library/books'), G('/library/students')]); formModal('Issue a book', [{ n: 'book_id', label: 'Book', type: 'select', opts: bk.filter((b) => b.available > 0).map((b) => [b.id, `${b.title} (${b.available} left)`]) },
  { n: 'student_id', label: 'Student', type: 'select', opts: st.map((s) => [s.id, `${s.name} (${s.class_name || ''})`]) }, { n: 'due_on', label: 'Due date (default 14 days)', type: 'date' }], async (o) => { await api('POST', '/library/loans', o); done('Book issued.'); }); };
A.lnRet = async (el) => { await api('POST', `/library/loans/${el.dataset.id}/return`); done('Book returned.'); };

// ---------------------------------------------------------------- inventory & assets
MOD_PAGES.inventory = async (tab = 'stock') => {
  const m = can('inventory', 'manage'), head = `<h1>Inventory &amp; School Assets</h1>` + tabsBar('inventory', [['stock', 'Stock items'], ['assets', 'Assets register']], tab);
  if (tab === 'assets') {
    rc.as = await G('/inventory/assets'); const total = rc.as.filter((a) => a.status === 'Active').reduce((x, a) => x + (a.value || 0), 0);
    return head + kv([['Assets', rc.as.length], ['Value of active assets', money(total)]]) + (m ? '<div class="bar"><button data-act="asNew">+ Register asset</button></div>' : '') + table(['Tag', 'Asset', 'Location', 'Condition', 'Value', 'Status', ''], rc.as.map((a) => [`<b>${e(a.tag)}</b>`, e(a.name), e(a.location || ''), e(a.condition), money(a.value), pill(a.status), m ? btn('asEdit', 'Edit', a.id) + ' ' + delb('/inventory/assets', a.id, a.name) : '']), 'No assets registered.');
  }
  rc.it = await G('/inventory/items');
  return head + (m ? '<div class="bar"><button data-act="itNew">+ Add item</button></div>' : '') + table(['Item', 'Category', 'In stock', 'Reorder at', 'Location', ''], rc.it.map((i) => [`<b>${e(i.name)}</b>`, e(i.category || ''), `${i.quantity} ${e(i.unit || '')} ${i.low ? '<span class="pill A">Low</span>' : ''}`, i.min_level, e(i.location || ''), m ? btn('itAdj', 'Add / use', i.id) + btn('itMoves', 'History', i.id) + btn('itEdit', 'Edit', i.id) : btn('itMoves', 'History', i.id)]), 'No stock items yet.');
};
const itFields = (i = {}, isNew) => [{ n: 'name', label: 'Item', value: i.name, req: 1 }, { n: 'category', label: 'Category', value: i.category }, ...(isNew ? [{ n: 'quantity', label: 'Opening quantity', type: 'number', value: 0 }] : []), { n: 'unit', label: 'Unit (box, ream...)', value: i.unit },
  { n: 'min_level', label: 'Reorder level', type: 'number', value: i.min_level || 0 }, { n: 'location', label: 'Stored in', value: i.location }];
A.itNew = () => formModal('Add stock item', itFields({}, 1), async (o) => { await api('POST', '/inventory/items', o); done('Item added.'); });
A.itEdit = (el) => { const i = find('it', el.dataset.id); formModal('Edit item', itFields(i), async (o) => { await api('PUT', '/inventory/items/' + i.id, o); done('Saved.'); }); };
A.itAdj = (el) => { const i = find('it', el.dataset.id); formModal('Stock for ' + i.name, [{ n: 'change', label: 'Change (+ to add, - to use)', type: 'number', req: 1 }, { n: 'reason', label: 'Reason', req: 1 }], async (o) => { await api('POST', `/inventory/items/${i.id}/adjust`, o); done('Stock updated.'); }, 'Save', `Currently ${i.quantity} in stock.`); };
A.itMoves = async (el) => { const mv = await G(`/inventory/items/${el.dataset.id}/moves`); modal(`<h2 style="margin-top:0">Stock history</h2>${table(['When', 'Change', 'Reason'], mv.map((x) => [fmtDate(x.created), x.change > 0 ? '+' + x.change : x.change, e(x.reason || '')]))}<div class="bar" style="justify-content:flex-end"><button data-act="close">Close</button></div>`); };
const asFields = (a = {}) => [{ n: 'tag', label: 'Asset tag (unique)', value: a.tag, req: 1 }, { n: 'name', label: 'Asset', value: a.name, req: 1 }, { n: 'category', label: 'Category', value: a.category }, { n: 'value', label: 'Value', type: 'number', step: '0.01', value: a.value || 0 }, { n: 'location', label: 'Location', value: a.location },
  { n: 'condition', label: 'Condition', type: 'select', opts: ['New', 'Good', 'Fair', 'Poor', 'Damaged'].map((x) => [x, x]), value: a.condition }, { n: 'assigned_to', label: 'Assigned to', value: a.assigned_to }, { n: 'purchased_on', label: 'Purchased', type: 'date', value: a.purchased_on },
  { n: 'status', label: 'Status', type: 'select', opts: ['Active', 'Under repair', 'Disposed', 'Lost'].map((x) => [x, x]), value: a.status }];
A.asNew = () => formModal('Register asset', asFields(), async (o) => { await api('POST', '/inventory/assets', o); done('Asset registered.'); });
A.asEdit = (el) => { const a = find('as', el.dataset.id); formModal('Edit asset', asFields(a), async (o) => { await api('PUT', '/inventory/assets/' + a.id, o); done('Saved.'); }); };

// ---------------------------------------------------------------- communication records
MOD_PAGES.comms = async (tab) => {
  const tabs = [...(can('comms', 'manage') || S.user.role === 'admin' ? [['send', 'Broadcast message']] : []), ...(can('contactlog') ? [['log', 'Parent contact log']] : []), ['notes', 'Notices & messages']];
  tab = tab || tabs[0][0]; const head = `<h1>Notifications &amp; Communication</h1>` + tabsBar('comms', tabs, tab);
  if (tab === 'send') return head + `<div class="card"><p class="muted">Send one message to a whole group. It arrives in each person's Messages inbox. For notices with event dates, use <a href="#/notices">Notices &amp; Events</a>.</p>
    <form data-form="bcast"><label>Send to</label><select name="audience" data-change="bcAud"><option value="parents">All parents</option><option value="teachers">All teachers</option><option value="students">All students</option><option value="bursars">Bursar</option><option value="class">Parents and students of one class</option><option value="all">Everyone</option></select>
    <div id="bcCls" hidden><label>Class</label><select name="class_id">${classOpts('')}</select></div><label>Subject</label><input name="subject" required maxlength="150"><label>Message</label><textarea name="body" rows="5" required></textarea><div class="err" id="bcerr"></div><button style="margin-top:8px">Send message</button></form></div>`;
  if (tab === 'log') {
    rc.cl = await G('/contactlog'); const m = can('contactlog', 'manage');
    return head + `<p class="muted">A private record of calls, meetings and letters with parents. Parents cannot see it.</p>${m ? '<div class="bar"><button data-act="clNew">+ Record contact</button><a class="btn sec" href="/api/export/contact_log">Export CSV</a></div>' : ''}` +
      table(['Date', 'Student', 'How', 'Summary', 'By', ''], rc.cl.map((c) => [fmtDate(c.contact_date), `${e(c.student_name)} <span class="muted">${e(c.code)}</span>`, `${e(c.kind)} <span class="muted">${e(c.direction || '')}</span>`, e(c.summary), e(c.by_name || ''), m ? btn('clDel', 'Delete', c.id) : '']), 'No contact recorded yet.');
  }
  const [n, out] = await Promise.all([G('/notices'), G('/messages?box=out')]);
  return head + `<h2>Recent notices</h2>${n.length ? n.slice(0, 10).map(noticeCard).join('') : '<p class="muted">None.</p>'}<h2>Messages you sent</h2>${table(['Date', 'To', 'Subject'], out.slice(0, 30).map((m) => [fmtDate(m.created), e(m.to_name), e(m.subject)]), 'None sent yet.')}`;
};
A.bcAud = (el) => { $('#bcCls').hidden = el.value !== 'class'; };
F.bcast = async (form) => { const o = readForm(form); try { const r = await api('POST', '/broadcast', o); toast(`Message sent to ${r.sent} people.`); form.reset(); $('#bcCls').hidden = true; } catch (x) { $('#bcerr').textContent = x.message; } };
A.clNew = async () => { const st = await G('/contactlog/students'); formModal('Record contact', [{ n: 'student_id', label: 'Student', type: 'select', opts: st.map((s) => [s.id, `${s.name} (${s.code})`]) }, { n: 'kind', label: 'How', type: 'select', opts: ['Phone call', 'SMS', 'Meeting', 'Letter', 'Email', 'Home visit'].map((x) => [x, x]) },
  { n: 'direction', label: 'Direction', type: 'select', opts: [['Outgoing', 'We contacted them'], ['Incoming', 'They contacted us']] }, { n: 'contact_date', label: 'Date', type: 'date', value: new Date().toISOString().slice(0, 10) }, { n: 'summary', label: 'What was discussed', type: 'textarea', req: 1 }], async (o) => { await api('POST', '/contactlog', o); done('Recorded.'); }); };
A.clDel = (el) => remove('/contactlog/' + el.dataset.id, 'this record');

// ---------------------------------------------------------------- accounts & permissions
MOD_PAGES.access = async () => {
  const p = await G('/permissions');
  return `<h1>Accounts &amp; Permissions</h1><div class="card"><p>Create and reset logins on <a href="#/users">Users &amp; Parents</a>. Below you decide which new sections each role may open. The administrator always has full access. Teachers' views of student records stay limited to their own classes, and parents see only their own children.</p>
    <form data-form="perms"><div class="tw"><table><thead><tr><th>Section</th>${p.roles.map((r) => `<th>${e(ROLE[r])}</th>`).join('')}</tr></thead><tbody>${Object.entries(p.modules).map(([k, l]) => `<tr><td>${e(l)}</td>${p.roles.map((r) => `<td><select name="${r}.${k}">${opts(p.levels.map((x) => [x, { none: 'No access', view: 'View only', manage: 'View & edit' }[x]]), p.perms[r][k] || 'none')}</select></td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <div class="err" id="pmerr"></div><button style="margin-top:8px">Save permissions</button></form></div>`;
};
F.perms = async (form) => { const perms = {}; for (const el of form.elements) { if (!el.name) continue; const [r, k] = el.name.split('.'); (perms[r] ||= {})[k] = el.value; } try { await api('PUT', '/permissions', { perms }); toast('Permissions saved.'); } catch (x) { $('#pmerr').textContent = x.message; } };

// ---------------------------------------------------------------- settings & branding
MOD_PAGES.branding = async () => {
  const b = await G('/branding');
  return `<h1>School Settings &amp; Branding</h1><div class="card"><p>Name, term, year, grading and fee settings are on <a href="#/settings">School Settings</a>. Here you set the school colour and logo shown on the login page, menu and report cards.</p>
    <form data-form="brand"><label>Brand colour</label><input type="color" name="color" value="${e(b.color || '#1f3864')}"><label class="inl"><input type="checkbox" name="nocolor"> Use the default colour</label>
    <label>Logo (PNG, JPG or WEBP, under 300 KB)</label><input type="file" name="logo" accept="image/png,image/jpeg,image/webp">${b.logo ? `<p><img src="${e(b.logo)}" alt="Current logo" style="max-height:80px"> <label class="inl"><input type="checkbox" name="nologo"> Remove logo</label></p>` : ''}
    <div class="err" id="brerr"></div><button style="margin-top:8px">Save branding</button></form></div>`;
};
F.brand = async (form) => {
  const f = form.elements, body = { color: f.nocolor.checked ? '' : f.color.value };
  if (f.nologo && f.nologo.checked) body.logo = '';
  const file = f.logo.files[0];
  if (file) { if (file.size > 280000) return ($('#brerr').textContent = 'That picture is too large. Use one under 300 KB.'); body.logo = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(file); }); }
  try { await api('PUT', '/branding', body); await applyBrand(); toast('Branding saved.'); render(); } catch (x) { $('#brerr').textContent = x.message; }
};
async function applyBrand() {
  try { const b = await fetch('/api/branding').then((r) => r.json()); S.brand = b;
    document.documentElement.style.setProperty('--brand', b.color || '');
    let st = $('#brandcss'); if (!st) { st = document.createElement('style'); st.id = 'brandcss'; document.head.appendChild(st); }
    st.textContent = b.color ? `nav,.top{background:${b.color}!important}.login .crest{background:${b.color}!important}button:not(.sec){background:${b.color}}` : ''; } catch {}
}
function brandLogo() { try { decorate(); } catch {} if (S.brand && S.brand.logo) { const c = $('.crest'); if (c) c.innerHTML = `<img src="${e(S.brand.logo)}" alt="" style="max-width:100%;max-height:100%;border-radius:50%">`; const b = $('nav .brand'); if (b) b.insertAdjacentHTML('afterbegin', `<img src="${e(S.brand.logo)}" alt="" style="height:34px;display:block;margin-bottom:6px">`); } }

// ---------------------------------------------------------------- reports & exports
MOD_PAGES.reports = async () => {
  const list = await G('/export-list'), NAMES = { students: 'Student register', staff: 'Staff register', fees: 'Fees and balances', payments: 'Payments received', ledger: 'Income and expenses', contact_log: 'Parent contact log', audit: 'Audit trail', library: 'Library loans', assets: 'Asset register', inventory: 'Stock list' };
  let sum = '';
  if (S.user.role === 'admin') { const r = await G('/reports/summary');
    sum = `<h2>Term summary &mdash; ${e(r.term)}, ${e(r.year)}</h2>` + table(['Class', 'Students', 'Boys', 'Girls', 'Attendance', 'Fees due', 'Paid', 'Outstanding', 'Average', 'Pass rate'], r.classes.map((c) => [`<b>${e(c.class)}</b>`, c.students, c.male, c.female, pct(c.attendance_rate), money(c.fees_due), money(c.fees_paid), money(c.outstanding), pct(c.average), pct(c.pass_rate)]))
      + kv([['Open library loans', r.library.open_loans], ['Overdue', r.library.overdue], ['Low-stock items', r.inventory.low_stock], ['Active asset value', money(r.inventory.asset_value)]]) + '<div class="bar noprint"><button class="sec" data-act="print">Print summary</button></div>'; }
  return `<h1>Reporting &amp; Exports</h1>${sum}<h2>Download as spreadsheet (CSV)</h2><div class="bar">${list.map((k) => `<a class="btn sec" href="/api/export/${e(k)}">${e(NAMES[k] || k)}</a>`).join('')}</div><p class="muted">Every download is recorded in the audit trail. The files open in Excel.</p>`;
};

// ---------------------------------------------------------------- backup & restore
MOD_PAGES.restore = async () => {
  const b = await G('/backups');
  return `<h1>Backup &amp; Restore</h1><div class="card"><h2 style="margin-top:0">1. Download a backup</h2><p>Keep a copy somewhere safe (a flash disk or email to yourself) at least weekly. The server also keeps a daily automatic copy for 7 days.</p><a class="btn" href="/api/backup">Download backup now</a>
    <p class="muted">The audit trail of who did what is under <a href="#/audit">Audit &amp; Backup</a>.</p></div>
    <div class="card"><h2 style="margin-top:0">2. Restore</h2><p><b>Restoring replaces the school's current data with the data in the backup.</b> Anything entered after the backup was made is lost. A safety copy of today's data is saved first, so a restore can itself be undone.</p>
    <h3>Restore from a file</h3><input type="file" id="rfile" accept=".db"><label>Type RESTORE to confirm</label><input id="rconf" autocomplete="off"><div class="bar"><button data-act="rsFile">Restore from file</button></div>
    <h3>Restore from a copy kept on the server</h3>${table(['Copy', 'Date', 'Size', ''], b.map((x) => [e(x.name), fmtDate(x.modified), Math.round(x.size / 1024) + ' KB', btn('rsAuto', 'Restore this', x.name)]), 'No server copies yet.')}</div>`;
};
const rsDone = (r) => { alert('Restore complete. A safety copy was saved as ' + r.safety_copy + '. The page will reload.'); location.reload(); };
A.rsFile = async () => {
  const f = $('#rfile').files[0]; if (!f) return toast('Choose a backup file first.'); if ($('#rconf').value !== 'RESTORE') return toast('Type RESTORE in capital letters to confirm.');
  const r = await fetch('/api/restore/upload', { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-requested-with': 'sms', 'x-confirm': 'RESTORE' }, body: await f.arrayBuffer() }), j = await r.json();
  if (!r.ok) throw new Error(j.error); rsDone(j);
};
A.rsAuto = async (el) => {
  if ($('#rconf').value !== 'RESTORE') return toast('Type RESTORE in capital letters to confirm.');
  if (!confirm('Replace all current data with this copy?')) return;
  const r = await fetch('/api/restore/auto', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'sms', 'x-confirm': 'RESTORE' }, body: JSON.stringify({ name: el.dataset.id }) }), j = await r.json();
  if (!r.ok) throw new Error(j.error); rsDone(j);
};

// ---------------------------------------------------------------- dashboard alerts (added under the existing dashboard)
async function dashAlerts() {
  try { const a = await G('/alerts'); return a.length ? `<h2>Needs attention</h2>${a.map((x) => `<div class="msg"><a href="${e(x.link)}">${e(x.text)}</a></div>`).join('')}` : ''; } catch { return ''; }
}

// ================================================================ photos
S.ph = { student: {}, user: {}, staff: {}, admission: {} };
async function loadPhotos() { try { S.ph = await G('/photos/index'); } catch { S.ph = { student: {}, user: {}, staff: {}, admission: {} }; } }
const initials = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
function avatar(kind, id, name, size = 32) {
  const v = S.ph && S.ph[kind] && S.ph[kind][id];
  return `<span class="av" style="width:${size}px;height:${size}px;font-size:${Math.round(size / 2.6)}px">${v ? `<img src="/api/photo/${kind}/${id}?v=${encodeURIComponent(v)}" alt="${e(name)}" loading="lazy">` : e(initials(name))}</span>`;
}
// shrink and centre-crop to a square passport-style picture before upload
function squareJpeg(file, side = 360) {
  return new Promise((ok, no) => {
    const fr = new FileReader();
    fr.onerror = () => no(new Error('Could not read that picture.'));
    fr.onload = () => { const img = new Image(); img.onerror = () => no(new Error('That file is not a picture.'));
      img.onload = () => { const c = document.createElement('canvas'), s = Math.min(img.width, img.height); c.width = c.height = side; c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, side, side);
        const url = c.toDataURL('image/jpeg', 0.85); c.toBlob((b) => (b ? ok({ blob: b, url }) : no(new Error('Could not prepare the picture.'))), 'image/jpeg', 0.85); };
      img.src = fr.result; };
    fr.readAsDataURL(file);
  });
}
// photo box inside the registration forms: choose the picture while filling in the person's details
const PF = { blob: null };
function photoField(f) {
  PF.blob = null;
  return `<div class="phofield"><span id="pfPrev">${f.ref ? avatar(f.kind, f.ref, f.who || '', 72) : '<span class="av" style="width:72px;height:72px;font-size:26px">+</span>'}</span>
    <div><label class="btn sec" style="margin:0">Take or choose photo<input type="file" accept="image/*" data-change="pfPick" hidden></label><div class="muted" style="margin-top:4px">Optional. It is cropped to a square automatically.</div></div></div>`;
}
A.pfPick = async (el) => {
  const f = el.files[0]; if (!f) return;
  try { const r = await squareJpeg(f); PF.blob = r.blob; $('#pfPrev').innerHTML = `<img src="${r.url}" alt="Preview" style="width:72px;height:72px;border-radius:50%;object-fit:cover">`; const m = $('#merr'); if (m) m.textContent = ''; }
  catch (x) { const m = $('#merr'); if (m) m.textContent = x.message; }
};
async function pfUpload(kind, id) {
  if (!PF.blob) return; const blob = PF.blob; PF.blob = null;
  try { const r = await fetch(`/api/photo/${kind}/${id}`, { method: 'PUT', headers: { 'content-type': 'image/jpeg', 'x-requested-with': 'sms' }, body: blob }); if (!r.ok) throw new Error(((await r.json().catch(() => ({}))).error) || 'upload failed'); }
  catch (x) { toast('Saved, but the photo could not be uploaded: ' + x.message); }
}
let phoPending = null;
A.photoSet = (el) => {
  const kind = el.dataset.kind, id = el.dataset.id, name = el.dataset.name || '', has = S.ph[kind] && S.ph[kind][id]; phoPending = { kind, id, blob: null };
  modal(`<h2 style="margin-top:0">Photo: ${e(name)}</h2><div style="text-align:center;margin:10px 0" id="phoPrev">${avatar(kind, id, name, 160)}</div>
    <p class="muted">Use a clear, front-facing picture with a plain background. It is cropped to a square automatically. On a phone you can take the picture right now.</p>
    <div class="bar"><label class="btn sec" style="margin:0">Take photo<input type="file" accept="image/*" capture="user" data-change="phoPick" hidden></label><label class="btn sec" style="margin:0">Choose from gallery or computer<input type="file" accept="image/*" data-change="phoPick" hidden></label></div>
    <div class="err" id="merr"></div><div class="bar" style="justify-content:flex-end">${has ? '<button class="danger" data-act="phoDel">Remove photo</button>' : ''}<button class="sec" data-act="close">Cancel</button><button data-act="phoSave" id="phoSave" disabled>Save photo</button></div>`);
};
A.phoPick = async (el) => {
  const f = el.files[0]; if (!f) return;
  try { const r = await squareJpeg(f); phoPending.blob = r.blob; $('#phoPrev').innerHTML = `<img src="${r.url}" alt="Preview" style="width:160px;height:160px;border-radius:50%;object-fit:cover">`; $('#phoSave').disabled = false; $('#merr').textContent = ''; }
  catch (x) { $('#merr').textContent = x.message; }
};
A.phoSave = async () => {
  const p = phoPending; if (!p || !p.blob) return;
  const r = await fetch(`/api/photo/${p.kind}/${p.id}`, { method: 'PUT', headers: { 'content-type': 'image/jpeg', 'x-requested-with': 'sms' }, body: p.blob });
  if (!r.ok) { let j = {}; try { j = await r.json(); } catch {} $('#merr').textContent = j.error || 'The picture could not be saved.'; return; }
  closeModal(); toast('Photo saved.'); render();
};
A.phoDel = async () => { if (!confirm('Remove this photo?')) return; await api('DELETE', `/photo/${phoPending.kind}/${phoPending.id}`); closeModal(); toast('Photo removed.'); render(); };

MOD_PAGES.photos = async (tab) => {
  const role = S.user.role, me = `<div class="card who">${avatar('user', S.user.id, S.user.name, 64)}<div><b>${e(S.user.name)}</b><div class="muted">My own photo (shown beside my name)</div></div><button class="sec" data-act="photoSet" data-kind="user" data-id="${S.user.id}" data-name="${e(S.user.name)}">Change my photo</button></div>`;
  const row = (kind, id, name, sub) => [`<span class="who">${avatar(kind, id, name, 40)}<span><b>${e(name)}</b><br><span class="muted">${e(sub || '')}</span></span></span>`, `<button class="sm" data-act="photoSet" data-kind="${kind}" data-id="${id}" data-name="${e(name)}">${S.ph[kind] && S.ph[kind][id] ? 'Change photo' : 'Add photo'}</button>`];
  if (role === 'parent' || role === 'student') {
    const kids = await myKids();
    return `<h1>Photos</h1>${me}${role === 'parent' ? '<h2>My children</h2>' + table(['Child', ''], kids.map((k) => row('student', k.id, k.name, k.class_name)), 'No children linked.') : ''}`;
  }
  if (role === 'bursar') return `<h1>Photos</h1>${me}`;
  const tabs = role === 'admin' ? [['students', 'Students'], ['users', 'Logins (staff, parents)'], ['staff', 'Staff register']] : [['students', 'My students']];
  tab = tab || 'students'; const head = `<h1>Photos</h1>${me}` + (tabs.length > 1 ? tabsBar('photos', tabs, tab) : '');
  if (tab === 'users') { const p = await G('/people'); return head + table(['Person', ''], p.map((x) => row('user', x.id, x.name, `${ROLE[x.role]} - ${x.username}`))); }
  if (tab === 'staff') { const s = await G('/staff'); return head + table(['Person', ''], s.map((x) => row('staff', x.id, x.name, `${x.staff_no} ${x.role_title || ''}`)), 'No staff recorded yet.'); }
  const st = await G('/students'), have = st.filter((s) => S.ph.student[s.id]).length;
  return head + `<p class="muted">${have} of ${st.length} students have photos. Photos appear on the student list, parent view and report cards.</p><div class="bar"><select data-change="phoFilter"><option value="">All classes</option>${classOpts('')}</select></div>` +
    `<div id="phoList">${table(['Student', ''], st.map((s) => row('student', s.id, s.name, `${s.code} - ${s.class_name || ''}`)))}</div>`.replace('<div id="phoList">', `<div id="phoList" data-all='${e(JSON.stringify(st.map((s) => [s.id, s.class_id])))}'>`);
};
A.phoFilter = (el) => { const rows = document.querySelectorAll('#phoList tbody tr'); const map = Object.fromEntries(JSON.parse($('#phoList').dataset.all)); rows.forEach((tr) => { const id = tr.querySelector('[data-id]').dataset.id; tr.hidden = !!el.value && String(map[id]) !== el.value; }); };
// avatar in the menu, support line, and "Powered by" footers
function decorate() {
  const me = $('nav .me'); if (me && S.user && !$('#meav')) { me.insertAdjacentHTML('afterbegin', `<div id="meav" class="who">${avatar('user', S.user.id, S.user.name, 40)}<span></span></div>`);
    me.insertAdjacentHTML('beforeend', `<button data-act="photoSet" data-kind="user" data-id="${S.user.id}" data-name="${e(S.user.name)}">My photo</button><div class="pw">Powered by Festech Global</div>`); }
  const box = $('.login .box'); if (box && !$('.login .pw')) box.insertAdjacentHTML('beforeend', '<div class="pw" style="text-align:center;margin-top:10px">Powered by Festech Global</div>');
}
document.addEventListener('error', (ev) => { const t = ev.target; if (t && t.tagName === 'IMG' && t.closest('.av')) t.remove(); }, true);

// ================================================================ online attendance
MOD_PAGES.register = async (tab) => {
  const staffOk = S.user.role === 'admin' || can('staff', 'manage'); const tabs = [['class', 'Class register'], ...(staffOk ? [['staff', 'Staff attendance']] : [])];
  tab = tab || 'class'; const head = `<h1>Mark Attendance (Online)</h1>` + (tabs.length > 1 ? tabsBar('register', tabs, tab) : '');
  let me = '';
  try { const s = await G('/staff-attendance/me'); if (s.linked) me = `<div class="card bar">${s.today ? `<span>You signed in today: ${pill(s.today.status === 'P' ? 'Present' : 'Late')} ${e(s.today.time_in || '')}</span>` : '<span>You have not signed in today.</span><button data-act="sgnIn">Sign in now</button>'}</div>`; } catch {}
  if (tab === 'staff') {
    const d = new Date().toISOString().slice(0, 10), r = await G('/staff-attendance?date=' + d);
    return head + me + `<div class="bar"><input type="date" id="rgDate" value="${d}" max="${d}" data-change="stfDate"><button class="sec" data-act="rgAll">Mark all present</button></div><div id="stfBody">${staffTable(r.rows)}</div><div class="bar"><button data-act="stfSave">Save staff attendance</button></div>`;
  }
  const cls = await G('/register/classes');
  if (!cls.length) return head + me + '<p class="muted">Only the class teacher takes the daily attendance, and you are not a class teacher. You can still enter marks for the subjects you teach under My Classes. If you are a class teacher, ask the administrator to set it under Teacher Assignments.</p>';
  const d = new Date().toISOString().slice(0, 10);
  return head + me + `<div class="bar"><select id="rgClass" data-change="rgLoad">${opts(cls.map((c) => [c.id, c.name]), cls[0].id)}</select><input type="date" id="rgDate" value="${d}" max="${d}" data-change="rgLoad"><button class="sec" data-act="rgAll">Mark all present</button></div>
    <div id="rgBody"><p class="muted">Loading...</p></div><div class="bar"><label class="inl"><input type="checkbox" id="rgNotify"> Send a portal message to parents of absent students</label><button data-act="rgSave">Save register</button></div><h2>Recent registers</h2><div id="rgHist"></div>`;
};
const STAT = [['P', 'Present'], ['L', 'Late'], ['A', 'Absent']];
const staffTable = (rows) => table(['Staff', 'Status', 'Remark'], rows.map((r) => [`<b>${e(r.name)}</b> <span class="muted">${e(r.role_title || '')}</span>`, `<select class="rs" data-s="${r.id}">${opts([...STAT, ['V', 'On leave']], r.status, '-')}</select>`, `<input class="rr" value="${e(r.remarks || '')}" maxlength="100">`]));
A.stfDate = async (el) => { const r = await G('/staff-attendance?date=' + el.value); $('#stfBody').innerHTML = staffTable(r.rows); };
A.rgLoad = async () => {
  const c = $('#rgClass').value, d = $('#rgDate').value; if (!c || !d) return;
  const r = await G(`/register?class_id=${c}&date=${d}`);
  $('#rgBody').innerHTML = `<p class="muted">${r.marked} of ${r.students.length} marked for ${e(d)}.</p>` + table(['ID', 'Student', 'Status', 'Remark'], r.students.map((s) => [e(s.code), `<span class="who">${av('student', s.id, s.name, 30)}${e(s.name)}</span>`, `<select class="rs" data-s="${s.id}">${opts(STAT, s.status, '-')}</select>`, `<input class="rr" value="${e(s.remarks || '')}" maxlength="100">`]), 'No active students in this class.');
  const h = await G('/register/history?class_id=' + c); $('#rgHist').innerHTML = table(['Date', 'Present', 'Late', 'Absent'], h.map((x) => [fmtDate(x.date), x.present, x.late, x.absent]), 'No registers taken yet.');
};
A.rgAll = () => document.querySelectorAll('select.rs').forEach((s) => { if (!s.value) s.value = 'P'; });
const rgRows = () => [...document.querySelectorAll('#main tr')].filter((tr) => tr.querySelector('select.rs')).map((tr) => ({ id: +tr.querySelector('select.rs').dataset.s, status: tr.querySelector('select.rs').value, remarks: tr.querySelector('input.rr').value })).filter((r) => r.status);
A.rgSave = async () => { const recs = rgRows().map((r) => ({ student_id: r.id, status: r.status, remarks: r.remarks })); if (!recs.length) return toast('Choose a status for at least one student.');
  const r = await api('POST', '/register', { class_id: $('#rgClass').value, date: $('#rgDate').value, notify: $('#rgNotify').checked, records: recs }); if (r.queued) return toast('No connection. Register saved on this phone and will be sent when you are back online.'); toast(`Saved ${r.saved} students${r.notified ? `; ${r.notified} parent(s) notified` : ''}.`); A.rgLoad(); };
A.stfSave = async () => { const recs = rgRows().map((r) => ({ staff_id: r.id, status: r.status, remarks: r.remarks })); if (!recs.length) return toast('Choose a status for at least one person.');
  const r = await api('POST', '/staff-attendance', { date: $('#rgDate').value, records: recs }); toast(`Saved ${r.saved} records.`); };
A.sgnIn = async () => { const r = await api('POST', '/staff-attendance/checkin'); toast(r.status === 'P' ? 'Signed in. Present.' : 'Signed in. Marked late.'); render(); };
const origMain = MOD_PAGES.register;
MOD_PAGES.register = async (tab) => { const html = await origMain(tab); setTimeout(() => { if ($('#rgClass')) A.rgLoad(); }, 0); return html; };

// ================================================================ subscription
let subCache = null;
async function beforePage() { try { subCache = await G('/subscription/status'); } catch (x) { subCache = x.locked ? { mode: 'expired', locked: true } : null; } await loadPhotos(); }
function banner() {
  const s = subCache; if (!s || S.user.role !== 'admin' || location.hash.startsWith('#/subscription')) return '';
  if (s.mode === 'trial') return `<div class="alert warn noprint">Free trial: ${s.days_left} day${s.days_left === 1 ? '' : 's'} left. <a href="#/subscription">Choose a plan</a> before it ends to keep using the portal.</div>`;
  if (s.mode === 'paid' && s.days_left !== null && s.days_left <= 7) return `<div class="alert warn noprint">Your subscription ends in ${s.days_left} day${s.days_left === 1 ? '' : 's'} (${fmtDate(s.until)}). <a href="#/subscription">Renew now</a>.</div>`;
  return '';
}
function lockView() {
  if (S.user.role === 'admin') { setTimeout(() => (location.hash = '#/subscription'), 0); return '<p class="muted">Opening Subscription...</p>'; }
  return `<div class="card" style="max-width:560px;margin:40px auto;text-align:center"><h1>Subscription expired</h1><p>The school's portal subscription has ended, so it is paused for everyone until it is renewed.</p><p>Please ask the school administrator to renew it. Nothing has been deleted: all records are safe and return as soon as the subscription is renewed.</p><p class="muted">Powered by Festech Global</p></div>`;
}
const NETS = [['mtn', 'MTN MoMo'], ['vod', 'Telecel Cash'], ['atl', 'AirtelTigo Money']];
const netOf = (p) => { const x = String(p).replace(/\D/g, '').replace(/^233/, '0').slice(0, 3); return ['024', '025', '053', '054', '055', '059'].includes(x) ? 'mtn' : ['020', '050'].includes(x) ? 'vod' : ['026', '027', '028', '056', '057'].includes(x) ? 'atl' : ''; };
const addMonthsJs = (s, n) => { const d = new Date(s + 'T00:00:00Z'), day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(day, last)); return d.toISOString().slice(0, 10); };
let subData = null, payPoll = null, payTick = null;
MOD_PAGES.subscription = async (arg) => {
  const d = subData = await G('/subscription'), st = d.status;
  const mode = st.perpetual ? pill('Active - no expiry') : st.mode === 'paid' ? pill('Active') : st.mode === 'trial' ? '<span class="pill L">Free trial</span>' : '<span class="pill A">Expired</span>';
  const pend = d.history.find((h) => h.status === 'pending');
  return `<h1>Subscription &amp; Billing</h1><p class="muted">Choose how long you want to use the portal. When the time ends, the portal pauses until you pay for another period.</p>
    <div class="card"><div class="grid"><div class="kpi"><span>Status</span><b>${mode}</b></div><div class="kpi"><span>${st.mode === 'trial' ? 'Free trial ends' : 'Paid until'}</span><b>${st.perpetual ? 'Never' : fmtDate(st.until)}</b></div><div class="kpi"><span>Days left</span><b>${st.days_left === null ? '-' : Math.max(st.days_left, 0)}</b></div><div class="kpi"><span>Active students</span><b>${d.students}</b></div></div>
    ${st.locked ? '<p class="alert bad">The portal is paused for everyone until you pay. All your data is safe and returns the moment the payment is approved.</p>' : ''}</div>
    ${d.pay.paystack ? `<div class="alert noprint">Paystack connected (${e(d.pay.mode)} mode). <a href="#" data-act="psCheck">Test connection</a></div>` : '<div class="alert warn">Online payment is not connected yet. Click any plan for the steps to switch it on (Paystack key). Help: 0559233711.</div>'}
    <h2>Choose your plan</h2><div class="plans">${d.plans.map((p) => `<div class="plan${st.plan === p.key && st.mode === 'paid' ? ' cur' : ''}"><h3>${e(p.label)}</h3><div class="price">${money(p.price)}</div><div class="muted">${p.months} month${p.months > 1 ? 's' : ''}${p.per_student ? ` &middot; ${money(p.per_student)} x ${p.students} students` : ''}</div><p class="muted">${e(p.note)}</p>
      <button data-act="subChoose" data-id="${e(p.key)}">${st.locked || st.mode === 'trial' ? 'Choose plan' : 'Renew with this plan'}</button></div>`).join('')}
</div>
    ${pend ? `<div class="card bar"><span>A payment of ${money(pend.amount)} (${e(pend.reference)}) is waiting for approval on a phone.</span><button class="sec" data-act="subCheck" data-id="${e(pend.reference)}">Check payment</button></div>` : ''}
    <h2>Payment history</h2>${table(['Date', 'Reference', 'Plan', 'Amount', 'How', 'Status'], d.history.map((h) => [fmtDate(h.paid_on || h.created), e(h.reference), e(h.plan), h.amount ? money(h.amount) : '-', e(h.method), h.status === 'paid' ? pill('Paid') : h.status === 'failed' ? '<span class="pill A">Failed</span>' : '<span class="pill L">Waiting</span>']), 'No payments yet.')}
    <div class="card"><h3>Good to know</h3><ul><li>Pay with Mobile Money (MTN, Telecel, AirtelTigo): you enter your MoMo number, approve on your phone with your PIN, and the plan starts by itself. Payments go to ${e(d.company)}.</li><li>Renew before the date to keep all days; the new period is added after the current end date.</li>
    <li>Large or specialised institutions can ask ${e(d.company)} for a one-time custom build with a low yearly hosting and support fee.</li><li>Mobile Money payments may carry the payment provider's own charge. SMS and WhatsApp alerts are not included.</li><li>Daily automatic backups and portal support are included in every plan.</li></ul></div>`;
};
A.subChoose = (el) => {
  if (!subData.pay.paystack) return modal(`<h2 style="margin-top:0">Online payment is not connected</h2><p>Paystack has not been connected to this portal yet, so it cannot take payment.</p><ol><li>The person who hosts the portal opens <b>cPanel</b> &rarr; <b>Setup Node.js App</b> &rarr; your app &rarr; <b>Environment variables</b>.</li><li>Add <b>PAYSTACK_SECRET_KEY</b> with the Paystack secret key (starts with <code>sk_live_</code>), save, and restart the app.</li><li>Reload this page.</li></ol><p class="muted">Need help? Call ${e(subData.company)} on ${e(subData.pay.contact)}.</p><div class="bar" style="justify-content:flex-end"><button data-act="close">Close</button></div>`);
  const p = (window.PLANX || {})[el.dataset.id] || subData.plans.find((x) => x.key === el.dataset.id), st = subData.status, base = [new Date().toISOString().slice(0, 10), st.until && st.mode === 'paid' ? st.until : ''].sort().pop();
  F.momo = async (form) => {
    const o = readForm(form), btn = $('button[type=submit]', form); btn.disabled = true;
    try { const r = await api('POST', '/subscription/pay', { plan: p.key, phone: o.phone, provider: o.provider, email: o.email, students: p.students }); payWait(r, p); }
    catch (x) { btn.disabled = false; throw x; }
  };
  modal(`<h2 style="margin-top:0">Pay with Mobile Money</h2><div class="order"><div><span>Plan</span><b>${e(p.label)}</b></div><div><span>Amount</span><b>${money(p.price)}</b></div>${p.months ? `<div><span>Runs until</span><b>${fmtDate(addMonthsJs(base, p.months))}</b></div>` : ''}</div>
    <form data-form="momo"><label for="mmNet">Mobile Money network</label><select id="mmNet" name="provider">${opts(NETS, '', 'Choose network')}</select>
    <label for="mmPhone">Mobile Money number</label><input id="mmPhone" name="phone" inputmode="tel" placeholder="024 123 4567" data-input="mmDetect" required>
    <label for="mmMail">Email for the receipt (optional)</label><input id="mmMail" name="email" type="email"><div class="err" id="merr"></div>
    <div class="bar" style="justify-content:flex-end"><button type="button" class="sec" data-act="close">Cancel</button><button type="submit">Pay ${money(p.price)}</button></div></form>
    <p class="muted">A payment prompt will appear on your phone. Enter your Mobile Money PIN to approve. Never share your PIN with anyone.</p><div class="bar" style="justify-content:center"><button type="button" class="sec" data-act="subCard" data-id="${e(p.key)}">Pay with card or other options on Paystack</button></div>`);
};
A.mmDetect = (el) => { const n = netOf(el.value); if (n && !$('#mmNet').value) $('#mmNet').value = n; };
A.psCheck = async () => { try { const r = await G('/subscription/paystack-check'); toast(r.message); } catch (x) { toast(x.message); } };
A.subCard = async (el) => { el.disabled = true; try { const r = await api('POST', '/subscription/checkout', { plan: el.dataset.id, email: ($('#mmMail') || {}).value || undefined, students: ((window.PLANX || {})[el.dataset.id] || {}).students }); location.href = r.url; } catch (x) { el.disabled = false; toast(x.message); } };
function payWait(r, p) {
  clearInterval(payPoll); const ref = r.reference, t0 = Date.now(); let otp = r.state === 'otp';
  const paint = (msg) => modal(`<h2 style="margin-top:0">Check your phone</h2><div class="pulse"></div><p style="text-align:center" id="mmMsg"><b>${e(msg)}</b></p><p style="text-align:center" class="muted">${money(p.price)} to Festech Global &middot; ${e(p.label)}</p>
    ${otp ? '<form data-form="mmotp"><label for="mmOtp">Code / voucher received</label><input id="mmOtp" name="otp" autocomplete="one-time-code" required><div class="err" id="merr"></div><button style="margin-top:8px">Submit code</button></form>' : ''}
    <p class="muted" style="text-align:center" id="mmStat">Waiting for you to approve... this page updates by itself.</p><p class="muted">No prompt after a minute? Open your network's Mobile Money menu (MTN: dial *170#) and choose "My Approvals".</p>
    <div class="bar" style="justify-content:center"><button class="sec" data-act="mmCancel" data-id="${e(ref)}">Cancel payment</button><button data-act="mmNow" data-id="${e(ref)}">I have approved</button></div>`);
  paint(r.message || 'Approve the payment on your phone.');
  F.mmotp = async (form) => { const o = readForm(form); const x = await api('POST', '/subscription/otp', { reference: ref, otp: o.otp }); otp = false; paint(x.message || 'Now approve on your phone.'); };
  const tick = async () => {
    if (!$('#modal') || !$('#mmMsg')) { clearInterval(payPoll); return; }
    if (Date.now() - t0 > 180000) { clearInterval(payPoll); $('#mmStat').textContent = 'We did not get an approval. If you approved, press "I have approved". Otherwise cancel and try again.'; return; }
    let s; try { s = await G('/subscription/payment/' + encodeURIComponent(ref)); } catch { return; }
    if (s.state === 'paid') { clearInterval(payPoll); closeModal(); toast(p.sms ? 'Payment received. SMS credit added. Thank you!' : 'Payment received. Your subscription is active. Thank you!'); await boot(); location.hash = p.sms ? '#/sms' : '#/subscription'; render(); }
    else if (s.state === 'failed') { clearInterval(payPoll); modal(`<h2 style="margin-top:0">Payment not completed</h2><p class="alert bad">${e(s.error || 'The payment was declined or cancelled.')}</p><div class="bar" style="justify-content:flex-end"><button class="sec" data-act="close">Close</button></div>`); }
  };
  payTick = tick; payPoll = setInterval(tick, 3000);
}
A.mmNow = async () => { const b = $('#mmStat'); if (b) b.textContent = 'Checking...'; if (payTick) await payTick(); };
A.mmCancel = async (el) => { clearInterval(payPoll); try { await api('POST', '/subscription/cancel', { reference: el.dataset.id }); } catch {} closeModal(); toast('Payment cancelled.'); render(); };
A.subCheck = async (el) => { try { await api('POST', '/subscription/verify', { reference: el.dataset.id }); toast('Payment confirmed.'); await boot(); render(); } catch (x) { toast(x.message); } };

// ================================================================ help
MOD_PAGES.help = async () => `<h1>Help &amp; Support</h1><div class="card"><h2 style="margin-top:0">Festech Global</h2><p>This portal is provided and supported by <b>Festech Global</b>.</p><p>Support and MoMo payments: <b>0559233711</b> (call or WhatsApp).</p></div>
  <div class="card"><h3>Quick guide</h3><ul><li><b>Mark attendance:</b> menu &rarr; Mark Attendance (Online). Pick the class and date, press "Mark all present", change the exceptions, then Save.</li><li><b>Add a photo:</b> menu &rarr; Photos, or "My photo" under your name. On a phone choose "Take photo".</li><li><b>Report cards:</b> Results &rarr; open a student &rarr; Print. The student's photo prints on the card.</li><li><b>Forgot a password:</b> ask the administrator to reset it under Users &amp; Parents.</li>${S.user.role === 'admin' ? '<li><b>Renew the subscription:</b> menu &rarr; Subscription &amp; Billing.</li><li><b>Backup:</b> menu &rarr; Backup &amp; Restore. Download a copy every week.</li>' : ''}</ul></div>`;
