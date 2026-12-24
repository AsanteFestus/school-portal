'use strict';
// v3.4: university / tertiary tools - course catalogue, course registration, continuous assessment + exam results,
// GPA / CGPA on an editable scale, class of degree, printable transcript.
module.exports = function init() {
  const D = require('./db');
  const { db, q, q1, run, tx, settings, setSetting } = D;
  db.exec(`
CREATE TABLE IF NOT EXISTS courses (id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, title TEXT NOT NULL, credits REAL NOT NULL DEFAULT 3, level TEXT, semester TEXT, department TEXT, lecturer_id INTEGER, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS course_regs (id INTEGER PRIMARY KEY, course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE, student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE, term TEXT NOT NULL, year TEXT NOT NULL,
  ca REAL, exam REAL, total REAL, grade TEXT, points REAL, published INTEGER DEFAULT 0, UNIQUE (course_id, student_id, term, year));
`);
  const DEF = { scale: [[80, 'A', 4], [75, 'B+', 3.5], [70, 'B', 3], [65, 'C+', 2.5], [60, 'C', 2], [55, 'D+', 1.5], [50, 'D', 1], [0, 'F', 0]], ca_max: 40, exam_max: 60, max_credits: 24 };
  const cfg = () => { const u = settings().uni || {}; return { ...DEF, ...u }; };
  const gradeFor = (total) => { const g = [...cfg().scale].sort((a, b) => b[0] - a[0]).find((x) => total >= x[0]) || [0, 'F', 0]; return { grade: g[1], points: g[2] }; };
  const CLASSES = [[3.6, 'First Class'], [3.0, 'Second Class Upper'], [2.5, 'Second Class Lower'], [2.0, 'Third Class'], [1.0, 'Pass'], [0, 'Fail']];
  const classOf = (cgpa) => (CLASSES.find((c) => cgpa >= c[0]) || CLASSES[5])[1];
  const r2 = (n) => Math.round(n * 100) / 100;

  // GPA per term and cumulative, from PUBLISHED results only
  function transcript(sid) {
    const rows = q(`SELECT r.id, r.term, r.year, r.ca, r.exam, r.total, r.grade, r.points, c.code, c.title, c.credits FROM course_regs r JOIN courses c ON c.id=r.course_id WHERE r.student_id=? AND r.published=1 AND r.total IS NOT NULL ORDER BY r.year, r.term, c.code`, sid);
    const groups = []; let cc = 0, cp = 0;
    for (const r of rows) {
      let g = groups.find((x) => x.year === r.year && x.term === r.term); if (!g) groups.push(g = { year: r.year, term: r.term, courses: [], credits: 0, points: 0 });
      g.courses.push(r); g.credits += r.credits; g.points += r.credits * r.points;
    }
    for (const g of groups) { cc += g.credits; cp += g.points; g.gpa = g.credits ? r2(g.points / g.credits) : 0; g.cum_credits = cc; g.cgpa = cc ? r2(cp / cc) : 0; delete g.points; }
    const cgpa = cc ? r2(cp / cc) : 0;
    return { groups, credits: cc, cgpa, classification: cc ? classOf(cgpa) : '' };
  }

  function mount(api, X) {
    const { bad, wrap, text, need, childIds, audit } = X;
    const ADM = need('admin'), isStaff = (u) => ['admin', 'teacher'].includes(u.role);
    const num = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
    const mine = (u, c) => u.role === 'admin' || c.lecturer_id === u.id;

    api.get('/uni/settings', wrap((req) => { if (req.user.role === 'parent') bad('Not allowed.', 403); return cfg(); }));
    api.put('/uni/settings', ADM, wrap((req) => {
      const b = req.body, c = cfg(), sc = Array.isArray(b.scale) ? b.scale.map((x) => [Number(x[0]), text(x[1], 4), Number(x[2])]) : c.scale;
      if (!sc.length || sc.some((x) => !(x[0] >= 0 && x[0] <= 100) || !x[1] || !(x[2] >= 0 && x[2] <= 5))) bad('Each grade needs a minimum mark (0-100), a letter and points (0-5).');
      if (!sc.some((x) => x[0] === 0)) bad('Include a grade that starts at 0.');
      const ca = b.ca_max !== undefined ? Number(b.ca_max) : c.ca_max, ex = b.exam_max !== undefined ? Number(b.exam_max) : c.exam_max;
      if (!(ca >= 0 && ex > 0 && ca + ex === 100)) bad('Continuous assessment and exam marks must add up to 100.');
      const mc = b.max_credits !== undefined ? Number(b.max_credits) : c.max_credits; if (!(mc >= 1 && mc <= 60)) bad('Maximum credits per semester must be between 1 and 60.');
      setSetting('uni', { scale: sc, ca_max: ca, exam_max: ex, max_credits: mc }); audit(req.user.id, 'uni_settings', '', req.ip); return cfg();
    }));

    api.get('/uni/courses', wrap((req) => {
      if (req.user.role === 'parent') bad('Not allowed.', 403);
      const S = settings();
      return q('SELECT c.*, u.name AS lecturer, (SELECT COUNT(*) FROM course_regs r WHERE r.course_id=c.id AND r.term=? AND r.year=?) AS enrolled FROM courses c LEFT JOIN users u ON u.id=c.lecturer_id WHERE c.active=1 OR ?=1 ORDER BY c.code', S.term, S.year, req.user.role === 'admin' ? 1 : 0)
        .map((c) => ({ ...c, mine: c.lecturer_id === req.user.id }));
    }));
    const clean = (b) => {
      const code = text(b.code, 20).toUpperCase().replace(/\s+/g, ' '), title = text(b.title, 160), cr = Number(b.credits);
      if (!code || !title) bad('Enter the course code and title.'); if (!(cr > 0 && cr <= 12)) bad('Credit hours must be between 0.5 and 12.');
      let lec = null; if (b.lecturer_id) { lec = +b.lecturer_id; if (!q1("SELECT id FROM users WHERE id=? AND role='teacher' AND active=1", lec)) bad('Choose a valid lecturer.'); }
      return { code, title, cr, level: text(b.level, 40), semester: text(b.semester, 40), dept: text(b.department, 80), lec };
    };
    api.post('/uni/courses', ADM, wrap((req) => {
      const c = clean(req.body); if (q1('SELECT id FROM courses WHERE code=?', c.code)) bad('That course code already exists.');
      const id = +run('INSERT INTO courses (code,title,credits,level,semester,department,lecturer_id) VALUES (?,?,?,?,?,?,?)', c.code, c.title, c.cr, c.level, c.semester, c.dept, c.lec).lastInsertRowid; audit(req.user.id, 'course_added', c.code, req.ip); return { id };
    }));
    api.put('/uni/courses/:id', ADM, wrap((req) => {
      const old = q1('SELECT * FROM courses WHERE id=?', +req.params.id); if (!old) bad('Course not found.', 404); const c = clean(req.body);
      if (q1('SELECT id FROM courses WHERE code=? AND id<>?', c.code, old.id)) bad('That course code already exists.');
      run('UPDATE courses SET code=?,title=?,credits=?,level=?,semester=?,department=?,lecturer_id=?,active=? WHERE id=?', c.code, c.title, c.cr, c.level, c.semester, c.dept, c.lec, req.body.active === false ? 0 : 1, old.id); return { ok: true };
    }));
    api.delete('/uni/courses/:id', ADM, wrap((req) => {
      if (q1('SELECT id FROM course_regs WHERE course_id=? LIMIT 1', +req.params.id)) bad('Students are registered for this course. Make it inactive instead of deleting it.');
      run('DELETE FROM courses WHERE id=?', +req.params.id); return { ok: true };
    }));

    // Registration: a student registers for this semester's courses (within the credit limit); admin can register on a student's behalf
    api.get('/uni/registration', wrap((req) => {
      const S = settings(), sid = req.user.role === 'student' ? req.user.student_id : +req.query.student_id;
      if (req.user.role === 'parent') { if (!childIds(req.user).includes(sid)) bad('Not allowed.', 403); } else if (req.user.role === 'teacher') bad('Not allowed.', 403); else if (!sid) bad('Choose a student.');
      const regs = q('SELECT r.id,r.course_id,c.code,c.title,c.credits,r.published FROM course_regs r JOIN courses c ON c.id=r.course_id WHERE r.student_id=? AND r.term=? AND r.year=? ORDER BY c.code', sid, S.term, S.year);
      return { term: S.term, year: S.year, max_credits: cfg().max_credits, credits: regs.reduce((a, r) => a + r.credits, 0), regs };
    }));
    api.post('/uni/register', wrap((req) => tx(() => {
      const u = req.user, S = settings(); if (!['student', 'admin'].includes(u.role)) bad('Only students (or the administrator) can register courses.', 403);
      const sid = u.role === 'student' ? u.student_id : +req.body.student_id; if (!q1("SELECT id FROM students WHERE id=? AND status='Active'", sid)) bad('Choose an active student.');
      const ids = [...new Set((req.body.course_ids || []).map(Number))].filter(Boolean); if (!ids.length) bad('Choose at least one course.');
      let cur = q1('SELECT COALESCE(SUM(c.credits),0) AS n FROM course_regs r JOIN courses c ON c.id=r.course_id WHERE r.student_id=? AND r.term=? AND r.year=?', sid, S.term, S.year).n, added = 0;
      for (const id of ids) {
        const c = q1('SELECT * FROM courses WHERE id=? AND active=1', id); if (!c) bad('A chosen course is not available.');
        if (q1('SELECT id FROM course_regs WHERE course_id=? AND student_id=? AND term=? AND year=?', id, sid, S.term, S.year)) continue;
        if (cur + c.credits > cfg().max_credits) bad(`That would be more than ${cfg().max_credits} credit hours for the semester.`);
        run('INSERT INTO course_regs (course_id,student_id,term,year) VALUES (?,?,?,?)', id, sid, S.term, S.year); cur += c.credits; added++;
      }
      audit(u.id, 'course_registered', `student ${sid}: +${added}`, req.ip); return { added, credits: cur };
    })));
    api.delete('/uni/register/:id', wrap((req) => {
      const r = q1('SELECT * FROM course_regs WHERE id=?', +req.params.id); if (!r) bad('Not found.', 404);
      if (!(req.user.role === 'admin' || (req.user.role === 'student' && req.user.student_id === r.student_id))) bad('Not allowed.', 403);
      if (r.total !== null) bad('Results have been entered for this course. It can no longer be dropped.');
      run('DELETE FROM course_regs WHERE id=?', r.id); return { ok: true };
    }));

    // Lecturer: class list and results for a course (CA + exam), then publish
    function lecturerCourse(req) { const c = q1('SELECT * FROM courses WHERE id=?', +req.params.id); if (!c) bad('Course not found.', 404); if (!isStaff(req.user) || !mine(req.user, c)) bad('You are not the lecturer for this course.', 403); return c; }
    api.get('/uni/courses/:id/results', wrap((req) => {
      const c = lecturerCourse(req), S = settings(), k = cfg(), term = req.query.term || S.term, year = req.query.year || S.year;
      return { course: c, ca_max: k.ca_max, exam_max: k.exam_max, term, year, rows: q('SELECT r.id AS reg_id, s.name, s.code, r.ca, r.exam, r.total, r.grade, r.points, r.published FROM course_regs r JOIN students s ON s.id=r.student_id WHERE r.course_id=? AND r.term=? AND r.year=? ORDER BY s.name', c.id, term, year) };
    }));
    api.put('/uni/courses/:id/results', wrap((req) => tx(() => {
      const c = lecturerCourse(req), k = cfg(); let n = 0;
      for (const x of req.body.rows || []) {
        const r = q1('SELECT * FROM course_regs WHERE id=? AND course_id=?', +x.reg_id, c.id); if (!r) bad('A student in the list is not registered for this course.');
        if (r.published && req.user.role !== 'admin') bad('Published results can only be changed by the administrator.', 403);
        const ca = num(x.ca), ex = num(x.exam);
        if ((ca !== null && !(ca >= 0 && ca <= k.ca_max)) || (ex !== null && !(ex >= 0 && ex <= k.exam_max))) bad(`Continuous assessment is out of ${k.ca_max} and the exam out of ${k.exam_max}.`);
        const total = ca === null && ex === null ? null : r2((ca || 0) + (ex || 0)), g = total === null ? { grade: null, points: null } : gradeFor(total);
        run('UPDATE course_regs SET ca=?,exam=?,total=?,grade=?,points=? WHERE id=?', ca, ex, total, g.grade, g.points, r.id); n++;
      }
      audit(req.user.id, 'course_results_saved', `${c.code}: ${n}`, req.ip); return { saved: n };
    })));
    api.post('/uni/courses/:id/publish', wrap((req) => {
      const c = lecturerCourse(req), S = settings(), on = req.body.publish === false ? 0 : 1;
      if (!on && req.user.role !== 'admin') bad('Only the administrator can withdraw published results.', 403);
      if (on && q1('SELECT id FROM course_regs WHERE course_id=? AND term=? AND year=? AND total IS NULL LIMIT 1', c.id, S.term, S.year) && !req.body.force) bad('Some students have no marks yet. Publish anyway?');
      run('UPDATE course_regs SET published=? WHERE course_id=? AND term=? AND year=? AND total IS NOT NULL', on, c.id, S.term, S.year); audit(req.user.id, on ? 'course_published' : 'course_withdrawn', c.code, req.ip); return { published: !!on };
    }));

    api.get('/uni/transcript/:sid', wrap((req) => {
      const sid = +req.params.sid, u = req.user;
      if (u.role === 'student' ? u.student_id !== sid : u.role === 'parent' ? !childIds(u).includes(sid) : u.role !== 'admin') bad('Not allowed.', 403);
      const st = q1('SELECT s.id,s.name,s.code,c.name AS class_name FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.id=?', sid); if (!st) bad('Student not found.', 404);
      return { student: st, school: settings().school_name, scale: cfg().scale, ...transcript(sid) };
    }));
  }
  return { mount, transcript };
};
