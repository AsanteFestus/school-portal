'use strict';
// Extra school modules: admissions & promotion, staff, academic years & streams, exam schedule, timetable,
// library, inventory & assets, contact log, reports/exports, restore, permissions, branding.
// Mounted from server.js. Existing routes are not touched.
const fs = require('fs');
const path = require('path');
const express = require('express');

const MODS = {
  admissions: 'Admissions & promotion', staff: 'Staff register', academic: 'Academic years & streams', exams: 'Exam schedule',
  timetable: 'Timetable', library: 'Library', inventory: 'Inventory & assets', contactlog: 'Contact log',
  guardians: 'Guardian records', ledger: 'Finance ledger & statements', comms: 'Broadcast messages',
};
const ROLES = ['teacher', 'bursar', 'parent', 'student', 'hr', 'librarian', 'nurse', 'examofficer', 'transportmgr'];
const LEVELS = ['none', 'view', 'manage'];
const DEFAULT_PERMS = {
  teacher: { timetable: 'view', exams: 'view', library: 'view', academic: 'view', contactlog: 'manage' },
  bursar: { ledger: 'manage', guardians: 'view' },
  hr: { staff: 'manage', guardians: 'view' },
  librarian: { library: 'manage' },
  nurse: {},
  examofficer: { exams: 'manage', timetable: 'manage', academic: 'view', library: 'view' },
  transportmgr: {},
  parent: { timetable: 'view', exams: 'view' },
  student: { timetable: 'view', exams: 'view', library: 'view' },
};
const TERMS = ['Term 1', 'Term 2', 'Term 3'];

// public endpoint (before login): branding for the login page
function pub(api, X) {
  const { D, wrap } = X;
  api.get('/branding', wrap(() => { const S = D.settings(); return { school_name: S.school_name, motto: S.motto, logo: S.logo || null, color: S.brand_color || null, accent: S.brand_accent || null }; }));
}

function mount(api, X) {
  const { D, bad, wrap, text, req_, need, A, childIds, teacherClassIds, canSeeStudent, audit, today, newStudent } = X;
  const { db, q, q1, run, tx, settings, setSetting, r1 } = D;

  // ------------------------------------------------------------ schema
  db.exec(`
CREATE TABLE IF NOT EXISTS admissions (id INTEGER PRIMARY KEY, name TEXT NOT NULL, gender TEXT, dob TEXT, class_id INTEGER REFERENCES classes(id),
  guardian TEXT, contact TEXT, prev_school TEXT, status TEXT DEFAULT 'Applied', applied_on TEXT, decided_on TEXT, notes TEXT, student_id INTEGER);
CREATE TABLE IF NOT EXISTS enrolments (id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL, from_class TEXT, to_class TEXT, year TEXT, action TEXT, date TEXT, by_id INTEGER);
CREATE TABLE IF NOT EXISTS staff (id INTEGER PRIMARY KEY, staff_no TEXT UNIQUE, name TEXT NOT NULL, kind TEXT DEFAULT 'Teaching', role_title TEXT, department TEXT,
  gender TEXT, phone TEXT, email TEXT, qualification TEXT, employed_on TEXT, status TEXT DEFAULT 'Active', user_id INTEGER, notes TEXT);
CREATE TABLE IF NOT EXISTS academic_years (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, start_date TEXT, end_date TEXT);
CREATE TABLE IF NOT EXISTS streams (id INTEGER PRIMARY KEY, class_id INTEGER NOT NULL REFERENCES classes(id), name TEXT NOT NULL, UNIQUE (class_id, name));
CREATE TABLE IF NOT EXISTS exams (id INTEGER PRIMARY KEY, name TEXT NOT NULL, term TEXT, year TEXT, class_id INTEGER NOT NULL, subject_id INTEGER NOT NULL,
  exam_date TEXT NOT NULL, start_time TEXT NOT NULL, duration INTEGER NOT NULL, venue TEXT, max_marks REAL DEFAULT 100, invigilator_id INTEGER, notes TEXT);
CREATE TABLE IF NOT EXISTS timetable (id INTEGER PRIMARY KEY, class_id INTEGER NOT NULL, day INTEGER NOT NULL, period INTEGER NOT NULL, start_time TEXT, end_time TEXT,
  subject_id INTEGER NOT NULL, teacher_id INTEGER, room TEXT, UNIQUE (class_id, day, period));
CREATE TABLE IF NOT EXISTS books (id INTEGER PRIMARY KEY, title TEXT NOT NULL, author TEXT, isbn TEXT, category TEXT, copies INTEGER NOT NULL DEFAULT 1, location TEXT, added TEXT);
CREATE TABLE IF NOT EXISTS loans (id INTEGER PRIMARY KEY, book_id INTEGER NOT NULL REFERENCES books(id), student_id INTEGER NOT NULL REFERENCES students(id),
  issued_on TEXT, due_on TEXT, returned_on TEXT, issued_by INTEGER, notes TEXT);
CREATE TABLE IF NOT EXISTS inventory_items (id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT, quantity INTEGER NOT NULL DEFAULT 0, unit TEXT, min_level INTEGER DEFAULT 0, location TEXT, notes TEXT);
CREATE TABLE IF NOT EXISTS stock_moves (id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE, change INTEGER NOT NULL, reason TEXT, by_id INTEGER, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS assets (id INTEGER PRIMARY KEY, tag TEXT UNIQUE NOT NULL, name TEXT NOT NULL, category TEXT, value REAL DEFAULT 0, location TEXT,
  condition TEXT DEFAULT 'Good', assigned_to TEXT, purchased_on TEXT, status TEXT DEFAULT 'Active', notes TEXT);
CREATE TABLE IF NOT EXISTS contact_log (id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL REFERENCES students(id), kind TEXT, direction TEXT, summary TEXT NOT NULL,
  contact_date TEXT, by_id INTEGER, created TEXT DEFAULT CURRENT_TIMESTAMP);
`);
  if (!q('PRAGMA table_info(students)').some((c) => c.name === 'stream_id')) db.exec('ALTER TABLE students ADD COLUMN stream_id INTEGER');

  // ------------------------------------------------------------ helpers and permissions
  const gender = (g) => (['Male', 'Female'].includes(g) ? g : null);
  const date = (v, label) => { const t = text(v, 10); if (t && !/^\d{4}-\d{2}-\d{2}$/.test(t)) bad(label + ' must be a valid date.'); return t || null; };
  const time = (v, label) => { const t = text(v, 5); if (t && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) bad(label + ' must be a time like 08:30.'); return t || null; };
  const mins = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const intIn = (v, label, min, max) => { const n = Number(v); if (!Number.isInteger(n) || n < min || n > max) bad(`${label} must be a whole number between ${min} and ${max}.`); return n; };
  const exists = (table, id, label) => { if (!id || !q1(`SELECT id FROM ${table} WHERE id=?`, id)) bad('Choose a valid ' + label + '.'); return +id; };
  const teacherOrNull = (id) => { if (!id) return null; if (!q1("SELECT id FROM users WHERE id=? AND role='teacher'", id)) bad('Choose a valid teacher.'); return +id; };
  const childClassIds = (u) => childIds(u).map((id) => (q1('SELECT class_id FROM students WHERE id=?', id) || {}).class_id).filter(Boolean);
  const className = (id) => (q1('SELECT name FROM classes WHERE id=?', id) || {}).name || null;

  function perms() {
    const saved = settings().perms || {};
    const out = {};
    for (const r of ROLES) out[r] = { ...DEFAULT_PERMS[r], ...(saved[r] || {}) };
    return out;
  }
  const level = (u, mod) => (u.role === 'admin' ? 'manage' : (perms()[u.role] || {})[mod] || 'none');
  const perm = (mod, lvl = 'view') => (req, res, next) => {
    const l = level(req.user, mod);
    if (l === 'manage' || (lvl === 'view' && l === 'view')) return next();
    res.status(403).json({ error: 'You do not have access to this.' });
  };

  api.get('/my-access', wrap((req) => Object.fromEntries(Object.keys(MODS).map((m) => [m, level(req.user, m)]))));
  api.get('/permissions', A, wrap(() => ({ modules: MODS, roles: ROLES, levels: LEVELS, perms: perms() })));
  api.put('/permissions', A, wrap((req) => {
    const b = req.body.perms || {}, out = {};
    for (const r of ROLES) {
      out[r] = {};
      for (const m of Object.keys(MODS)) {
        const l = (b[r] || {})[m] || 'none';
        if (!LEVELS.includes(l)) bad('Invalid permission level.');
        if (l !== 'none') out[r][m] = l;
      }
    }
    setSetting('perms', out);
    audit(req.user.id, 'permissions_changed', '', req.ip);
    return { perms: perms() };
  }));

  // ------------------------------------------------------------ admissions, enrolment, promotion
  api.get('/admissions', perm('admissions'), wrap(() => q('SELECT a.*, c.name AS class_name FROM admissions a LEFT JOIN classes c ON c.id=a.class_id ORDER BY a.id DESC LIMIT 500')));
  api.post('/admissions', perm('admissions', 'manage'), wrap((req) => {
    const b = req.body;
    const r = run("INSERT INTO admissions (name,gender,dob,class_id,guardian,contact,prev_school,status,applied_on,notes) VALUES (?,?,?,?,?,?,?, 'Applied',?,?)", req_(b.name, 'Name', 100),
      gender(b.gender), date(b.dob, 'Date of birth'), exists('classes', b.class_id, 'class'), text(b.guardian), text(b.contact, 30), text(b.prev_school), today(), text(b.notes, 300));
    return { id: +r.lastInsertRowid };
  }));
  api.put('/admissions/:id', perm('admissions', 'manage'), wrap((req) => {
    const a = q1('SELECT * FROM admissions WHERE id=?', req.params.id); if (!a) bad('Application not found.', 404);
    if (a.status === 'Enrolled') bad('This applicant is already enrolled. Edit the student record instead.');
    const b = req.body, status = ['Applied', 'Accepted', 'Rejected', 'Waitlisted'].includes(b.status) ? b.status : a.status;
    run('UPDATE admissions SET name=?, gender=?, dob=?, class_id=?, guardian=?, contact=?, prev_school=?, status=?, decided_on=?, notes=? WHERE id=?', req_(b.name, 'Name', 100), gender(b.gender),
      date(b.dob, 'Date of birth'), exists('classes', b.class_id, 'class'), text(b.guardian), text(b.contact, 30), text(b.prev_school), status, status === a.status ? a.decided_on : today(), text(b.notes, 300), a.id);
    return { ok: true };
  }));
  api.post('/admissions/:id/enrol', perm('admissions', 'manage'), wrap((req) => {
    const a = q1('SELECT * FROM admissions WHERE id=?', req.params.id); if (!a) bad('Application not found.', 404);
    if (a.status === 'Enrolled') bad('This applicant is already enrolled.');
    if (a.status !== 'Accepted') bad('Accept the application before enrolling.');
    const sid = tx(() => {
      const id = newStudent({ name: a.name, gender: a.gender, dob: a.dob, class_id: a.class_id, guardian: a.guardian, contact: a.contact, notes: a.notes });
      run("UPDATE admissions SET status='Enrolled', student_id=?, decided_on=? WHERE id=?", id, today(), a.id);
      run("INSERT OR REPLACE INTO photos (kind,ref,mime,data) SELECT 'student', ?, mime, data FROM photos WHERE kind='admission' AND ref=?", id, a.id); // the applicant's picture becomes the student's
      run("INSERT INTO enrolments (student_id,from_class,to_class,year,action,date,by_id) VALUES (?,?,?,?, 'Admitted',?,?)", id, null, className(a.class_id), settings().year, today(), req.user.id);
      return id;
    });
    audit(req.user.id, 'applicant_enrolled', `application ${a.id} -> student ${sid}`, req.ip);
    return { student_id: sid, code: q1('SELECT code FROM students WHERE id=?', sid).code };
  }));
  api.get('/promotion/students', perm('admissions', 'manage'), wrap((req) => q("SELECT id,code,name,gender FROM students WHERE class_id=? AND status='Active' ORDER BY name", +req.query.class_id || 0)));
  api.post('/promotion', perm('admissions', 'manage'), wrap((req) => {
    const b = req.body, from = exists('classes', b.from_class_id, 'class to move from'), grad = !!b.graduate;
    const to = grad ? null : exists('classes', b.to_class_id, 'class to move to');
    if (!grad && to === from) bad('Choose a different class to move to.');
    const ids = (Array.isArray(b.student_ids) ? b.student_ids : []).map(Number);
    if (!ids.length) bad('Choose at least one student.');
    const valid = new Set(q("SELECT id FROM students WHERE class_id=? AND status='Active'", from).map((s) => s.id));
    const chosen = ids.filter((i) => valid.has(i));
    if (!chosen.length) bad('None of the chosen students are active in that class.');
    const year = settings().year, fromName = className(from), toName = grad ? null : className(to);
    tx(() => chosen.forEach((id) => {
      if (grad) { run("UPDATE students SET status='Graduated', stream_id=NULL WHERE id=?", id); if (D.alumniAdd) D.alumniAdd(id, fromName, year, req.user.id); }
      else run('UPDATE students SET class_id=?, stream_id=NULL WHERE id=?', to, id);
      run('INSERT INTO enrolments (student_id,from_class,to_class,year,action,date,by_id) VALUES (?,?,?,?,?,?,?)', id, fromName, toName, year, grad ? 'Graduated' : 'Promoted', today(), req.user.id);
    }));
    audit(req.user.id, grad ? 'graduation' : 'promotion', `${chosen.length} students ${fromName} -> ${toName || 'graduated'}`, req.ip);
    return { moved: chosen.length };
  }));
  api.get('/enrolments', perm('admissions'), wrap(() => q('SELECT e.*, s.name, s.code FROM enrolments e JOIN students s ON s.id=e.student_id ORDER BY e.id DESC LIMIT 300')));

  // ------------------------------------------------------------ staff register
  const staffBody = (b) => [req_(b.name, 'Name', 100), ['Teaching', 'Non-teaching'].includes(b.kind) ? b.kind : 'Teaching', text(b.role_title, 80), text(b.department, 80), gender(b.gender), text(b.phone, 30),
    text(b.email, 120), text(b.qualification, 120), date(b.employed_on, 'Employment date'), ['Active', 'On leave', 'Left'].includes(b.status) ? b.status : 'Active', b.user_id ? exists('users', b.user_id, 'login account') : null, text(b.notes, 300)];
  api.get('/staff', perm('staff'), wrap(() => q('SELECT s.*, u.username FROM staff s LEFT JOIN users u ON u.id=s.user_id ORDER BY s.name')));
  api.post('/staff', perm('staff', 'manage'), wrap((req) => {
    const id = tx(() => {
      const r = run('INSERT INTO staff (name,kind,role_title,department,gender,phone,email,qualification,employed_on,status,user_id,notes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', ...staffBody(req.body));
      const sid = +r.lastInsertRowid; run('UPDATE staff SET staff_no=? WHERE id=?', 'STF' + String(sid).padStart(6, '0'), sid); return sid;
    });
    audit(req.user.id, 'staff_added', String(id), req.ip);
    return { id };
  }));
  api.put('/staff/:id', perm('staff', 'manage'), wrap((req) => {
    if (!q1('SELECT id FROM staff WHERE id=?', req.params.id)) bad('Staff member not found.', 404);
    run('UPDATE staff SET name=?, kind=?, role_title=?, department=?, gender=?, phone=?, email=?, qualification=?, employed_on=?, status=?, user_id=?, notes=? WHERE id=?', ...staffBody(req.body), req.params.id);
    audit(req.user.id, 'staff_updated', req.params.id, req.ip);
    return { ok: true };
  }));

  // ------------------------------------------------------------ academic years and streams
  api.get('/academic', perm('academic'), wrap(() => {
    const cur = settings().year;
    return { current: cur, years: q('SELECT * FROM academic_years ORDER BY name DESC').map((y) => ({ ...y, current: y.name === cur })),
      streams: q('SELECT s.*, (SELECT COUNT(*) FROM students st WHERE st.stream_id=s.id) AS students FROM streams s ORDER BY s.class_id, s.name') };
  }));
  api.post('/academic/years', perm('academic', 'manage'), wrap((req) => {
    const name = req_(req.body.name, 'Year', 9);
    if (!/^\d{4}\/\d{4}$/.test(name) || Number(name.slice(5)) !== Number(name.slice(0, 4)) + 1) bad('Year must look like 2026/2027.');
    const s = date(req.body.start_date, 'Start date'), e = date(req.body.end_date, 'End date');
    if (s && e && e <= s) bad('The end date must be after the start date.');
    return { id: +run('INSERT INTO academic_years (name,start_date,end_date) VALUES (?,?,?)', name, s, e).lastInsertRowid };
  }));
  api.post('/academic/years/:id/current', perm('academic', 'manage'), wrap((req) => {
    const y = q1('SELECT * FROM academic_years WHERE id=?', req.params.id); if (!y) bad('Academic year not found.', 404);
    D.setTermYear(undefined, y.name); audit(req.user.id, 'academic_year_current', y.name, req.ip); return { year: y.name };
  }));
  api.delete('/academic/years/:id', perm('academic', 'manage'), wrap((req) => {
    const y = q1('SELECT * FROM academic_years WHERE id=?', req.params.id); if (!y) bad('Academic year not found.', 404);
    if (y.name === settings().year) bad('You cannot delete the current academic year.');
    run('DELETE FROM academic_years WHERE id=?', y.id); return { ok: true };
  }));
  api.post('/streams', perm('academic', 'manage'), wrap((req) => ({ id: +run('INSERT INTO streams (class_id,name) VALUES (?,?)', exists('classes', req.body.class_id, 'class'), req_(req.body.name, 'Stream name', 20)).lastInsertRowid })));
  api.delete('/streams/:id', perm('academic', 'manage'), wrap((req) => { run('UPDATE students SET stream_id=NULL WHERE stream_id=?', req.params.id); run('DELETE FROM streams WHERE id=?', req.params.id); return { ok: true }; }));
  api.get('/streams/students', perm('academic', 'manage'), wrap((req) => q("SELECT id,code,name,stream_id FROM students WHERE class_id=? AND status='Active' ORDER BY name", +req.query.class_id || 0)));
  api.post('/streams/assign', perm('academic', 'manage'), wrap((req) => {
    let n = 0;
    tx(() => { for (const a of req.body.assignments || []) {
      const st = q1('SELECT class_id FROM students WHERE id=?', a.student_id); if (!st) continue;
      if (a.stream_id) { const sm = q1('SELECT class_id FROM streams WHERE id=?', a.stream_id); if (!sm || sm.class_id !== st.class_id) continue; }
      run('UPDATE students SET stream_id=? WHERE id=?', a.stream_id || null, a.student_id); n++;
    } });
    return { saved: n };
  }));

  // ------------------------------------------------------------ exam schedule
  const EXAM_SQL = `SELECT x.*, c.name AS class_name, s.name AS subject_name, u.name AS invigilator_name FROM exams x
    LEFT JOIN classes c ON c.id=x.class_id LEFT JOIN subjects s ON s.id=x.subject_id LEFT JOIN users u ON u.id=x.invigilator_id`;
  api.get('/exams', perm('exams'), wrap((req) => {
    let rows = q(EXAM_SQL + ' ORDER BY x.exam_date, x.start_time');
    if (['parent', 'student'].includes(req.user.role)) { const cls = new Set(childClassIds(req.user)); rows = rows.filter((r) => cls.has(r.class_id)); }
    if (req.query.class_id) rows = rows.filter((r) => r.class_id === +req.query.class_id);
    return rows;
  }));
  function examValues(b, selfId) {
    const S = settings(), start = time(b.start_time, 'Start time'); if (!start) bad('Start time is required.');
    const d = date(b.exam_date, 'Exam date'); if (!d) bad('Exam date is required.');
    const dur = intIn(b.duration, 'Duration (minutes)', 10, 480), cls = exists('classes', b.class_id, 'class'), sub = exists('subjects', b.subject_id, 'subject'), inv = teacherOrNull(b.invigilator_id);
    const mx = Number(b.max_marks || 100); if (!(mx > 0)) bad('Maximum marks must be more than zero.');
    const s0 = mins(start), e0 = s0 + dur;
    for (const o of q('SELECT x.*, s.name AS subject_name FROM exams x LEFT JOIN subjects s ON s.id=x.subject_id WHERE x.exam_date=? AND x.id<>?', d, selfId || 0)) {
      const os = mins(o.start_time), oe = os + o.duration;
      if (s0 < oe && os < e0) {
        if (o.class_id === cls) bad(`${className(cls)} already has ${o.subject_name} at ${o.start_time} on that date.`);
        if (inv && o.invigilator_id === inv) bad(`That invigilator is already invigilating ${o.subject_name} (${className(o.class_id)}) at that time.`);
      }
    }
    return [req_(b.name, 'Exam name', 100), TERMS.includes(b.term) ? b.term : S.term, text(b.year, 9) || S.year, cls, sub, d, start, dur, text(b.venue, 80), mx, inv, text(b.notes, 300)];
  }
  api.post('/exams', perm('exams', 'manage'), wrap((req) => {
    const r = run('INSERT INTO exams (name,term,year,class_id,subject_id,exam_date,start_time,duration,venue,max_marks,invigilator_id,notes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', ...examValues(req.body));
    return { id: +r.lastInsertRowid };
  }));
  api.put('/exams/:id', perm('exams', 'manage'), wrap((req) => {
    if (!q1('SELECT id FROM exams WHERE id=?', req.params.id)) bad('Exam not found.', 404);
    run('UPDATE exams SET name=?, term=?, year=?, class_id=?, subject_id=?, exam_date=?, start_time=?, duration=?, venue=?, max_marks=?, invigilator_id=?, notes=? WHERE id=?', ...examValues(req.body, +req.params.id), req.params.id);
    return { ok: true };
  }));
  api.delete('/exams/:id', perm('exams', 'manage'), wrap((req) => { run('DELETE FROM exams WHERE id=?', req.params.id); return { ok: true }; }));

  // ------------------------------------------------------------ timetable
  api.get('/timetable/classes', perm('timetable'), wrap((req) => {
    const all = q('SELECT id,name FROM classes ORDER BY id');
    if (['parent', 'student'].includes(req.user.role)) { const c = new Set(childClassIds(req.user)); return all.filter((x) => c.has(x.id)); }
    return all;
  }));
  api.get('/timetable', perm('timetable'), wrap((req) => {
    const u = req.user, restricted = ['parent', 'student'].includes(u.role);
    let cid = req.query.class_id ? +req.query.class_id : null, tid = req.query.teacher_id ? +req.query.teacher_id : null;
    if (restricted) { if (!cid || !childClassIds(u).includes(cid)) bad('Choose one of your children\'s classes.', 403); tid = null; }
    if (!cid && !tid) bad('Choose a class or a teacher.');
    const sql = `SELECT t.*, c.name AS class_name, s.name AS subject_name, u.name AS teacher_name FROM timetable t JOIN classes c ON c.id=t.class_id
      LEFT JOIN subjects s ON s.id=t.subject_id LEFT JOIN users u ON u.id=t.teacher_id WHERE ${cid ? 't.class_id=?' : 't.teacher_id=?'} ORDER BY t.day, t.period`;
    return q(sql, cid || tid);
  }));
  api.post('/timetable', perm('timetable', 'manage'), wrap((req) => {
    const b = req.body, cls = exists('classes', b.class_id, 'class'), sub = exists('subjects', b.subject_id, 'subject'), tch = teacherOrNull(b.teacher_id);
    const day = intIn(b.day, 'Day', 1, 6), per = intIn(b.period, 'Period', 1, 12), room = text(b.room, 40), st = time(b.start_time, 'Start time'), en = time(b.end_time, 'End time');
    if (st && en && mins(en) <= mins(st)) bad('The end time must be after the start time.');
    if (tch) { const c = q1('SELECT c.name FROM timetable t JOIN classes c ON c.id=t.class_id WHERE t.teacher_id=? AND t.day=? AND t.period=? AND t.class_id<>?', tch, day, per, cls); if (c) bad(`That teacher is already teaching ${c.name} in this period.`); }
    if (room) { const c = q1('SELECT c.name FROM timetable t JOIN classes c ON c.id=t.class_id WHERE lower(t.room)=lower(?) AND t.day=? AND t.period=? AND t.class_id<>?', room, day, per, cls); if (c) bad(`${room} is already used by ${c.name} in this period.`); }
    run(`INSERT INTO timetable (class_id,day,period,start_time,end_time,subject_id,teacher_id,room) VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(class_id,day,period) DO UPDATE SET start_time=excluded.start_time,end_time=excluded.end_time,subject_id=excluded.subject_id,teacher_id=excluded.teacher_id,room=excluded.room`, cls, day, per, st, en, sub, tch, room);
    return { ok: true };
  }));
  api.delete('/timetable/:id', perm('timetable', 'manage'), wrap((req) => { run('DELETE FROM timetable WHERE id=?', req.params.id); return { ok: true }; }));

  // ------------------------------------------------------------ library
  const BOOK_SQL = 'SELECT b.*, b.copies - (SELECT COUNT(*) FROM loans l WHERE l.book_id=b.id AND l.returned_on IS NULL) AS available FROM books b';
  const bookVals = (b) => [req_(b.title, 'Title', 200), text(b.author, 120), text(b.isbn, 30), text(b.category, 60), intIn(b.copies === undefined || b.copies === '' ? 1 : b.copies, 'Copies', 1, 1000), text(b.location, 60)];
  api.get('/library/books', perm('library'), wrap(() => q(BOOK_SQL + ' ORDER BY b.title')));
  api.post('/library/books', perm('library', 'manage'), wrap((req) => ({ id: +run('INSERT INTO books (title,author,isbn,category,copies,location,added) VALUES (?,?,?,?,?,?,?)', ...bookVals(req.body), today()).lastInsertRowid })));
  api.put('/library/books/:id', perm('library', 'manage'), wrap((req) => {
    const b = q1(BOOK_SQL + ' WHERE b.id=?', req.params.id); if (!b) bad('Book not found.', 404);
    const v = bookVals(req.body), out = b.copies - b.available;
    if (v[4] < out) bad(`${out} copies are currently on loan, so the total cannot be less than ${out}.`);
    run('UPDATE books SET title=?, author=?, isbn=?, category=?, copies=?, location=? WHERE id=?', ...v, b.id); return { ok: true };
  }));
  api.delete('/library/books/:id', perm('library', 'manage'), wrap((req) => {
    if (q1('SELECT id FROM loans WHERE book_id=?', req.params.id)) bad('This book has loan history and cannot be deleted. Set the copies to match what you still hold.');
    run('DELETE FROM books WHERE id=?', req.params.id); return { ok: true };
  }));
  api.get('/library/students', perm('library', 'manage'), wrap(() => q("SELECT s.id, s.code, s.name, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.status='Active' ORDER BY s.name")));
  api.get('/library/loans', perm('library'), wrap((req) => {
    let rows = q(`SELECT l.*, b.title, s.name AS student_name, s.code, CASE WHEN l.returned_on IS NULL AND l.due_on < ? THEN 1 ELSE 0 END AS overdue
      FROM loans l JOIN books b ON b.id=l.book_id JOIN students s ON s.id=l.student_id ORDER BY l.id DESC LIMIT 500`, today());
    if (level(req.user, 'library') !== 'manage') rows = rows.filter((r) => canSeeStudent(req.user, r.student_id));
    if (req.query.open === '1') rows = rows.filter((r) => !r.returned_on);
    return rows;
  }));
  api.post('/library/loans', perm('library', 'manage'), wrap((req) => {
    const book = q1(BOOK_SQL + ' WHERE b.id=?', req.body.book_id); if (!book) bad('Choose a book.');
    const st = q1("SELECT id FROM students WHERE id=? AND status='Active'", req.body.student_id); if (!st) bad('Choose an active student.');
    if (book.available < 1) bad('No copies of this book are available.');
    if (q1('SELECT id FROM loans WHERE book_id=? AND student_id=? AND returned_on IS NULL', book.id, st.id)) bad('This student already has this book.');
    let due = date(req.body.due_on, 'Due date');
    if (!due) { const d = new Date(); d.setDate(d.getDate() + 14); due = d.toISOString().slice(0, 10); }
    if (due < today()) bad('The due date cannot be in the past.');
    const id = +run('INSERT INTO loans (book_id,student_id,issued_on,due_on,issued_by,notes) VALUES (?,?,?,?,?,?)', book.id, st.id, today(), due, req.user.id, text(req.body.notes, 200)).lastInsertRowid;
    return { id, due_on: due };
  }));
  api.post('/library/loans/:id/return', perm('library', 'manage'), wrap((req) => {
    const l = q1('SELECT * FROM loans WHERE id=?', req.params.id); if (!l) bad('Loan not found.', 404);
    if (l.returned_on) bad('This book was already returned.');
    run('UPDATE loans SET returned_on=? WHERE id=?', today(), l.id); return { ok: true };
  }));

  // ------------------------------------------------------------ inventory and assets
  api.get('/inventory/items', perm('inventory'), wrap(() => q('SELECT *, CASE WHEN min_level > 0 AND quantity <= min_level THEN 1 ELSE 0 END AS low FROM inventory_items ORDER BY name')));
  const itemVals = (b) => [req_(b.name, 'Item name', 120), text(b.category, 60), text(b.unit, 20), intIn(b.min_level === undefined || b.min_level === '' ? 0 : b.min_level, 'Reorder level', 0, 1000000), text(b.location, 80), text(b.notes, 300)];
  api.post('/inventory/items', perm('inventory', 'manage'), wrap((req) => {
    const qty = intIn(req.body.quantity === undefined || req.body.quantity === '' ? 0 : req.body.quantity, 'Quantity', 0, 1000000), v = itemVals(req.body);
    return { id: tx(() => {
      const id = +run('INSERT INTO inventory_items (name,category,unit,min_level,location,notes,quantity) VALUES (?,?,?,?,?,?,?)', ...v, qty).lastInsertRowid;
      if (qty) run("INSERT INTO stock_moves (item_id,change,reason,by_id) VALUES (?,?, 'Opening stock',?)", id, qty, req.user.id); return id; }) };
  }));
  api.put('/inventory/items/:id', perm('inventory', 'manage'), wrap((req) => {
    if (!q1('SELECT id FROM inventory_items WHERE id=?', req.params.id)) bad('Item not found.', 404);
    run('UPDATE inventory_items SET name=?, category=?, unit=?, min_level=?, location=?, notes=? WHERE id=?', ...itemVals(req.body), req.params.id); return { ok: true };
  }));
  api.post('/inventory/items/:id/adjust', perm('inventory', 'manage'), wrap((req) => {
    const it = q1('SELECT * FROM inventory_items WHERE id=?', req.params.id); if (!it) bad('Item not found.', 404);
    const ch = Number(req.body.change); if (!Number.isInteger(ch) || ch === 0 || Math.abs(ch) > 1000000) bad('Enter a whole number to add (positive) or remove (negative).');
    if (it.quantity + ch < 0) bad(`Only ${it.quantity} in stock. You cannot remove ${-ch}.`);
    const reason = req_(req.body.reason, 'Reason', 120);
    tx(() => { run('UPDATE inventory_items SET quantity=quantity+? WHERE id=?', ch, it.id); run('INSERT INTO stock_moves (item_id,change,reason,by_id) VALUES (?,?,?,?)', it.id, ch, reason, req.user.id); });
    return { quantity: it.quantity + ch };
  }));
  api.get('/inventory/items/:id/moves', perm('inventory'), wrap((req) => q('SELECT m.*, u.name AS by_name FROM stock_moves m LEFT JOIN users u ON u.id=m.by_id WHERE m.item_id=? ORDER BY m.id DESC LIMIT 50', req.params.id)));
  api.delete('/inventory/items/:id', perm('inventory', 'manage'), wrap((req) => { run('DELETE FROM inventory_items WHERE id=?', req.params.id); audit(req.user.id, 'inventory_item_deleted', req.params.id, req.ip); return { ok: true }; }));

  const CONDITIONS = ['New', 'Good', 'Fair', 'Poor', 'Damaged'], ASTATUS = ['Active', 'Under repair', 'Disposed', 'Lost'];
  const assetVals = (b) => { const v = Number(b.value || 0); if (!(v >= 0)) bad('Value must be zero or more.');
    return [req_(b.tag, 'Asset tag', 30).toUpperCase(), req_(b.name, 'Asset name', 120), text(b.category, 60), v, text(b.location, 80), CONDITIONS.includes(b.condition) ? b.condition : 'Good',
      text(b.assigned_to, 80), date(b.purchased_on, 'Purchase date'), ASTATUS.includes(b.status) ? b.status : 'Active', text(b.notes, 300)]; };
  api.get('/inventory/assets', perm('inventory'), wrap(() => q('SELECT * FROM assets ORDER BY tag')));
  api.post('/inventory/assets', perm('inventory', 'manage'), wrap((req) => ({ id: +run('INSERT INTO assets (tag,name,category,value,location,condition,assigned_to,purchased_on,status,notes) VALUES (?,?,?,?,?,?,?,?,?,?)', ...assetVals(req.body)).lastInsertRowid })));
  api.put('/inventory/assets/:id', perm('inventory', 'manage'), wrap((req) => {
    if (!q1('SELECT id FROM assets WHERE id=?', req.params.id)) bad('Asset not found.', 404);
    run('UPDATE assets SET tag=?, name=?, category=?, value=?, location=?, condition=?, assigned_to=?, purchased_on=?, status=?, notes=? WHERE id=?', ...assetVals(req.body), req.params.id); return { ok: true };
  }));

  // ------------------------------------------------------------ communication (contact) log
  const KINDS = ['Phone call', 'SMS', 'Meeting', 'Letter', 'Email', 'Home visit'];
  api.get('/contactlog', perm('contactlog'), wrap((req) => {
    const rows = q(`SELECT c.*, s.name AS student_name, s.code, u.name AS by_name FROM contact_log c JOIN students s ON s.id=c.student_id LEFT JOIN users u ON u.id=c.by_id ORDER BY c.contact_date DESC, c.id DESC LIMIT 500`);
    return req.user.role === 'admin' ? rows : rows.filter((r) => canSeeStudent(req.user, r.student_id));
  }));
  api.get('/contactlog/students', perm('contactlog', 'manage'), wrap((req) => {
    const u = req.user;
    if (u.role === 'admin') return q("SELECT id,code,name FROM students WHERE status='Active' ORDER BY name");
    const cls = u.role === 'teacher' ? teacherClassIds(u) : [];
    return q("SELECT id,code,name,class_id FROM students WHERE status='Active' ORDER BY name").filter((s) => cls.includes(s.class_id) || childIds(u).includes(s.id)).map(({ class_id, ...s }) => s);
  }));
  api.post('/contactlog', perm('contactlog', 'manage'), wrap((req) => {
    const b = req.body; if (!q1('SELECT id FROM students WHERE id=?', b.student_id)) bad('Choose a student.');
    if (!canSeeStudent(req.user, b.student_id)) bad('You do not have access to this student.', 403);
    return { id: +run('INSERT INTO contact_log (student_id,kind,direction,summary,contact_date,by_id) VALUES (?,?,?,?,?,?)', b.student_id, KINDS.includes(b.kind) ? b.kind : 'Phone call',
      b.direction === 'Incoming' ? 'Incoming' : 'Outgoing', req_(b.summary, 'Summary', 1000), date(b.contact_date, 'Date') || today(), req.user.id).lastInsertRowid };
  }));
  api.delete('/contactlog/:id', perm('contactlog', 'manage'), wrap((req) => {
    const c = q1('SELECT * FROM contact_log WHERE id=?', req.params.id); if (!c) bad('Record not found.', 404);
    if (req.user.role !== 'admin' && c.by_id !== req.user.id) bad('You can only delete your own records.', 403);
    run('DELETE FROM contact_log WHERE id=?', c.id); return { ok: true };
  }));

  // ------------------------------------------------------------ reports and CSV exports
  api.get('/reports/summary', A, wrap(() => {
    const S = settings(), classes = q('SELECT id,name FROM classes ORDER BY id'), stu = q("SELECT * FROM students WHERE status='Active'");
    const fees = stu.map((s) => D.feeRow(s, S.term, S.year));
    const att = q('SELECT class_id, status, COUNT(*) AS n FROM attendance WHERE term=? AND year=? GROUP BY class_id, status', S.term, S.year);
    return { term: S.term, year: S.year, classes: classes.map((c) => {
      const inClass = stu.filter((s) => s.class_id === c.id), f = fees.filter((x) => x.class_id === c.id), a = Object.fromEntries(att.filter((x) => x.class_id === c.id).map((x) => [x.status, x.n]));
      const tot = (a.P || 0) + (a.A || 0) + (a.L || 0), res = D.classResults(c.id, S.term, S.year, S).filter((r) => r.average !== null);
      return { class: c.name, students: inClass.length, male: inClass.filter((s) => s.gender === 'Male').length, female: inClass.filter((s) => s.gender === 'Female').length,
        attendance_rate: tot ? r1(((a.P || 0) + (a.L || 0)) / tot * 100) : null, fees_due: r1(f.reduce((x, y) => x + y.net, 0)), fees_paid: r1(f.reduce((x, y) => x + y.paid, 0)),
        outstanding: r1(f.reduce((x, y) => x + Math.max(y.balance, 0), 0)), with_results: res.length, average: res.length ? r1(res.reduce((x, y) => x + y.average, 0) / res.length) : null,
        pass_rate: res.length ? r1(res.filter((r) => r.result === 'PASS').length / res.length * 100) : null };
    }), library: { open_loans: q1('SELECT COUNT(*) AS n FROM loans WHERE returned_on IS NULL').n, overdue: q1('SELECT COUNT(*) AS n FROM loans WHERE returned_on IS NULL AND due_on < ?', today()).n },
      inventory: { low_stock: q1('SELECT COUNT(*) AS n FROM inventory_items WHERE min_level > 0 AND quantity <= min_level').n, asset_value: r1(q1("SELECT COALESCE(SUM(value),0) AS v FROM assets WHERE status='Active'").v) } };
  }));

  const csvCell = (v) => { let s = v === null || v === undefined ? '' : String(v); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const toCsv = (head, rows) => '﻿' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  const EXPORTS = {
    students: { roles: ['admin'], run: () => ['ID,Name,Gender,Date of birth,Class,Guardian,Contact,Status,Admitted'.split(','),
      q('SELECT s.*, c.name AS cn FROM students s LEFT JOIN classes c ON c.id=s.class_id ORDER BY s.name').map((s) => [s.code, s.name, s.gender, s.dob, s.cn, s.guardian, s.contact, s.status, s.admitted])] },
    staff: { roles: ['admin'], run: () => ['Staff no,Name,Type,Title,Department,Gender,Phone,Email,Qualification,Employed,Status'.split(','),
      q('SELECT * FROM staff ORDER BY name').map((s) => [s.staff_no, s.name, s.kind, s.role_title, s.department, s.gender, s.phone, s.email, s.qualification, s.employed_on, s.status])] },
    fees: { roles: ['admin', 'bursar'], run: () => { const S = settings(); return ['ID,Student,Class,Term,Year,Total,Discount,Net,Paid,Balance,Status'.split(','),
      q("SELECT * FROM students WHERE status='Active' ORDER BY name").map((s) => { const f = D.feeRow(s, S.term, S.year); return [f.code, f.name, className(f.class_id), S.term, S.year, f.total, f.discount, f.net, f.paid, f.balance, f.status]; })]; } },
    payments: { roles: ['admin', 'bursar'], run: () => ['Receipt,Date,ID,Student,Amount,Method,Term,Year,Remarks'.split(','),
      q('SELECT p.*, s.name, s.code FROM payments p JOIN students s ON s.id=p.student_id ORDER BY p.id').map((p) => [p.receipt, p.date, p.code, p.name, p.amount, p.method, p.term, p.year, p.remarks])] },
    attendance: { roles: ['admin'], run: () => ['Date,ID,Student,Class,Subject,Status,Term,Year'.split(','),
      q('SELECT a.*, s.name, s.code, c.name AS cn, j.name AS sn FROM attendance a JOIN students s ON s.id=a.student_id LEFT JOIN classes c ON c.id=a.class_id LEFT JOIN subjects j ON j.id=a.subject_id ORDER BY a.date, s.name').map((a) => [a.date, a.code, a.name, a.cn, a.sn, a.status, a.term, a.year])] },
    marks: { roles: ['admin'], run: () => { const S = settings(); return ['ID,Student,Class,Subject,Term,Year,Test 1,Test 2,Project,Exam,Final,Grade'.split(','),
      q('SELECT m.*, s.name, s.code, c.name AS cn, j.name AS sn FROM marks m JOIN students s ON s.id=m.student_id LEFT JOIN classes c ON c.id=m.class_id LEFT JOIN subjects j ON j.id=m.subject_id ORDER BY c.id, s.name, j.name')
        .map((m) => { const c = D.calc(m, S); return [m.code, m.name, m.cn, m.sn, m.term, m.year, m.t1, m.t2, m.proj, m.exam, c.complete ? c.final : '', c.complete ? c.grade : '']; })]; } },
    results: { roles: ['admin'], run: () => { const S = settings(), rows = []; for (const c of q('SELECT id,name FROM classes ORDER BY id')) for (const r of D.classResults(c.id, S.term, S.year, S)) rows.push([r.code, r.name, c.name, r.subjects, r.total, r.average, r.grade, r.result, r.position]);
      return ['ID,Student,Class,Subjects,Total,Average,Grade,Result,Position'.split(','), rows]; } },
    admissions: { roles: ['admin'], run: () => ['Applicant,Gender,Date of birth,Class applied,Guardian,Contact,Previous school,Status,Applied on'.split(','),
      q('SELECT a.*, c.name AS cn FROM admissions a LEFT JOIN classes c ON c.id=a.class_id ORDER BY a.id').map((a) => [a.name, a.gender, a.dob, a.cn, a.guardian, a.contact, a.prev_school, a.status, a.applied_on])] },
    library_loans: { roles: ['admin'], run: () => ['Book,ID,Student,Issued,Due,Returned'.split(','),
      q('SELECT l.*, b.title, s.name, s.code FROM loans l JOIN books b ON b.id=l.book_id JOIN students s ON s.id=l.student_id ORDER BY l.id').map((l) => [l.title, l.code, l.name, l.issued_on, l.due_on, l.returned_on])] },
    inventory: { roles: ['admin'], run: () => ['Item,Category,Quantity,Unit,Reorder level,Location'.split(','), q('SELECT * FROM inventory_items ORDER BY name').map((i) => [i.name, i.category, i.quantity, i.unit, i.min_level, i.location])] },
    assets: { roles: ['admin'], run: () => ['Tag,Name,Category,Value,Location,Condition,Assigned to,Purchased,Status'.split(','), q('SELECT * FROM assets ORDER BY tag').map((a) => [a.tag, a.name, a.category, a.value, a.location, a.condition, a.assigned_to, a.purchased_on, a.status])] },
    contact_log: { roles: ['admin'], run: () => ['Date,ID,Student,Type,Direction,Summary,Recorded by'.split(','),
      q('SELECT c.*, s.name, s.code, u.name AS bn FROM contact_log c JOIN students s ON s.id=c.student_id LEFT JOIN users u ON u.id=c.by_id ORDER BY c.contact_date').map((c) => [c.contact_date, c.code, c.name, c.kind, c.direction, c.summary, c.bn])] },
    audit: { roles: ['admin'], run: () => ['When,User,Action,Detail'.split(','), q('SELECT a.*, u.username FROM audit a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id').map((a) => [a.created, a.username, a.action, a.detail])] },
  };
  api.get('/export/:name', wrap((req, res) => {
    const x = EXPORTS[req.params.name];
    if (!x) bad('Unknown report.', 404);
    if (!x.roles.includes(req.user.role)) bad('You do not have access to this report.', 403);
    const [head, rows] = x.run();
    audit(req.user.id, 'export', req.params.name, req.ip);
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${req.params.name}-${today()}.csv"` });
    res.send(toCsv(head, rows));
  }));
  api.get('/export-list', wrap((req) => Object.entries(EXPORTS).filter(([, v]) => v.roles.includes(req.user.role)).map(([k]) => k)));

  // ------------------------------------------------------------ backup restore
  const bkDir = () => path.join(D.tenantDir(), 'backups'); // each school keeps its own backups
  const esc = (p) => p.replace(/'/g, "''");
  function restoreFrom(file) {
    const fd = fs.openSync(file, 'r'); const head = Buffer.alloc(16); fs.readSync(fd, head, 0, 16, 0); fs.closeSync(fd);
    if (head.toString('latin1', 0, 15) !== 'SQLite format 3') bad('That file is not a valid backup.');
    fs.mkdirSync(bkDir(), { recursive: true });
    const safety = path.join(bkDir(), `pre-restore-${Date.now()}.db`);
    db.exec(`VACUUM INTO '${esc(safety)}'`);
    db.exec(`ATTACH DATABASE '${esc(file)}' AS bk`);
    try {
      const bkTables = q("SELECT name FROM bk.sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").map((r) => r.name);
      if (!bkTables.includes('users') || !bkTables.includes('students') || !bkTables.includes('settings')) bad('That file is not a backup of this school system.');
      if (!q1("SELECT COUNT(*) AS n FROM bk.users WHERE role='admin' AND active=1").n) bad('That backup has no active administrator, so restoring it would lock everyone out.');
      const mainTables = q("SELECT name FROM main.sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").map((r) => r.name).filter((n) => n !== 'audit');
      db.exec('PRAGMA foreign_keys=OFF');
      db.exec('BEGIN');
      try {
        for (const t of mainTables) {
          db.exec(`DELETE FROM main."${t}"`);
          if (!bkTables.includes(t)) continue;
          const mc = q(`PRAGMA main.table_info("${t}")`).map((c) => c.name), bc = q(`PRAGMA bk.table_info("${t}")`).map((c) => c.name);
          const cols = mc.filter((c) => bc.includes(c)).map((c) => `"${c}"`).join(',');
          if (cols) db.exec(`INSERT INTO main."${t}" (${cols}) SELECT ${cols} FROM bk."${t}"`);
        }
        db.exec('COMMIT');
      } catch (err) { db.exec('ROLLBACK'); bad('The backup could not be applied, so nothing was changed. (' + err.message + ')'); }
    } finally {
      try { db.exec('PRAGMA foreign_keys=ON'); } catch {}
      try { db.exec('DETACH DATABASE bk'); } catch {}
    }
    return path.basename(safety);
  }
  api.get('/backups', A, wrap(() => { fs.mkdirSync(bkDir(), { recursive: true });
    return fs.readdirSync(bkDir()).filter((f) => /^(auto|pre-restore)-[\w.-]+\.db$/.test(f)).map((f) => { const s = fs.statSync(path.join(bkDir(), f)); return { name: f, size: s.size, modified: s.mtime.toISOString() }; }).sort((a, b) => b.modified.localeCompare(a.modified)); }));
  api.post('/restore/auto', A, wrap((req) => {
    if (req.headers['x-confirm'] !== 'RESTORE') bad('Restore was not confirmed.');
    const name = String(req.body.name || '');
    if (!/^(auto|pre-restore)-[\w.-]+\.db$/.test(name) || !fs.existsSync(path.join(bkDir(), name))) bad('That backup does not exist.', 404);
    const safety = restoreFrom(path.join(bkDir(), name));
    audit(req.user.id, 'restore', `from server backup ${name}; safety copy ${safety}`, req.ip);
    return { ok: true, safety_copy: safety };
  }));
  api.post('/restore/upload', A, express.raw({ type: '*/*', limit: '100mb' }), wrap((req) => {
    if (req.headers['x-confirm'] !== 'RESTORE') bad('Restore was not confirmed.');
    if (!Buffer.isBuffer(req.body) || req.body.length < 100) bad('Choose a backup file first.');
    const tmp = path.join(D.tenantDir(), `upload-${Date.now()}.tmp`);
    fs.writeFileSync(tmp, req.body);
    try { const safety = restoreFrom(tmp); audit(req.user.id, 'restore', `from uploaded file (${req.body.length} bytes); safety copy ${safety}`, req.ip); return { ok: true, safety_copy: safety }; }
    finally { fs.unlink(tmp, () => {}); }
  }));

  // ------------------------------------------------------------ branding
  api.put('/branding', A, wrap((req) => {
    const b = req.body;
    if (b.color !== undefined) {
      if (b.color && !/^#[0-9a-fA-F]{6}$/.test(b.color)) bad('Colour must look like #1F3864.');
      setSetting('brand_color', b.color || null);
    }
    if (b.accent !== undefined) {
      if (b.accent && !/^#[0-9a-fA-F]{6}$/.test(b.accent)) bad('Accent colour must look like #C9A227.');
      setSetting('brand_accent', b.accent || null);
    }
    if (b.logo !== undefined) {
      if (b.logo && (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(b.logo) || b.logo.length > 400000)) bad('The logo must be a PNG, JPG or WEBP picture under 300 KB.');
      setSetting('logo', b.logo || null);
    }
    audit(req.user.id, 'branding_changed', '', req.ip);
    const S = settings(); return { logo: S.logo || null, color: S.brand_color || null, accent: S.brand_accent || null };
  }));
  return { perm, level };
}

module.exports = mount;
module.exports.pub = pub;
