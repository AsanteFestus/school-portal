'use strict';
// v3.5 operations & welfare: transport, discipline & incidents, sick bay, visitors, staff leave, lesson plans.
module.exports = function init() {
  const D = require('./db');
  const { db, q, q1, run, tx, settings } = D;
  db.exec(`
CREATE TABLE IF NOT EXISTS transport_routes (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, vehicle TEXT, driver TEXT, driver_phone TEXT, stops TEXT, fee REAL DEFAULT 0, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS transport_riders (route_id INTEGER NOT NULL REFERENCES transport_routes(id) ON DELETE CASCADE, student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE, stop TEXT, PRIMARY KEY (route_id, student_id));
CREATE TABLE IF NOT EXISTS incidents (id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE, date TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'Minor', title TEXT NOT NULL, description TEXT, action TEXT, share INTEGER DEFAULT 1, by_id INTEGER, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS sickbay (id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE, date TEXT NOT NULL, complaint TEXT NOT NULL, temperature TEXT, treatment TEXT, outcome TEXT, parent_notified INTEGER DEFAULT 0, by_id INTEGER, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS visitors (id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, organisation TEXT, purpose TEXT, to_see TEXT, id_note TEXT, badge TEXT, time_in TEXT NOT NULL, time_out TEXT, by_id INTEGER);
CREATE TABLE IF NOT EXISTS staff_leave (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, from_date TEXT NOT NULL, to_date TEXT NOT NULL, days INTEGER, reason TEXT, status TEXT DEFAULT 'Pending', decided_by INTEGER, decided_on TEXT, note TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS lesson_plans (id INTEGER PRIMARY KEY, teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, class_id INTEGER REFERENCES classes(id), subject_id INTEGER REFERENCES subjects(id), week TEXT, topic TEXT NOT NULL, objectives TEXT, activities TEXT, resources TEXT, assessment TEXT, status TEXT DEFAULT 'Draft', feedback TEXT, reviewed_by INTEGER, created TEXT DEFAULT CURRENT_TIMESTAMP, updated TEXT DEFAULT CURRENT_TIMESTAMP);
`);
  const KINDS = ['Positive', 'Minor', 'Major', 'Serious'], LEAVE = ['Annual', 'Sick', 'Maternity / Paternity', 'Study', 'Compassionate', 'Other'];
  const ymd = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !isNaN(Date.parse(v)) ? String(v) : null);
  const nowMin = () => new Date().toISOString().slice(0, 16);

  function mount(api, X) {
    const { bad, wrap, text, need, childIds, canSeeStudent, audit, teacherClassIds } = X;
    const ADM = need('admin'), STAFF = need('admin', 'teacher'), CLINIC = need('admin', 'teacher', 'nurse'), DESK = need('admin', 'bursar'), TRANS = need('admin', 'transportmgr'), TREAD = need('admin', 'transportmgr', 'bursar');
    const stuOK = (u, sid) => { const s = q1("SELECT id,name,class_id FROM students WHERE id=? AND status='Active'", +sid); if (!s) bad('Choose an active student.'); if (u.role === 'teacher' && !teacherClassIds(u).includes(s.class_id)) bad('That student is not in one of your classes.', 403); return s; };

    // ================================================================ TRANSPORT
    api.get('/transport', wrap((req) => {
      const u = req.user;
      if (u.role === 'parent' || u.role === 'student') return childIds(u).map((sid) => ({ student: (q1('SELECT name FROM students WHERE id=?', sid) || {}).name, route: q1('SELECT r.name,r.vehicle,r.driver,r.driver_phone,r.stops,t.stop FROM transport_riders t JOIN transport_routes r ON r.id=t.route_id WHERE t.student_id=? AND r.active=1', sid) || null }));
      if (!['admin', 'bursar', 'teacher', 'transportmgr'].includes(u.role)) bad('Not allowed.', 403);
      return q('SELECT r.*, (SELECT COUNT(*) FROM transport_riders t WHERE t.route_id=r.id) AS riders FROM transport_routes r ORDER BY r.name');
    }));
    const route = (b) => { const name = text(b.name, 80); if (!name) bad('Enter the route name.'); const fee = Number(b.fee || 0); if (!(fee >= 0)) bad('The fee must be a number.'); return [name, text(b.vehicle, 60), text(b.driver, 80), text(b.driver_phone, 30), text(b.stops, 500), fee]; };
    api.post('/transport', TRANS, wrap((req) => { const r = route(req.body); try { return { id: +run('INSERT INTO transport_routes (name,vehicle,driver,driver_phone,stops,fee) VALUES (?,?,?,?,?,?)', ...r).lastInsertRowid }; } catch { bad('A route with that name already exists.'); } }));
    api.put('/transport/:id', TRANS, wrap((req) => { const r = route(req.body); run('UPDATE transport_routes SET name=?,vehicle=?,driver=?,driver_phone=?,stops=?,fee=?,active=? WHERE id=?', ...r, req.body.active === false ? 0 : 1, +req.params.id); return { ok: true }; }));
    api.delete('/transport/:id', TRANS, wrap((req) => { run('DELETE FROM transport_routes WHERE id=?', +req.params.id); return { ok: true }; }));
    api.get('/transport/:id/riders', TREAD, wrap((req) => q('SELECT s.id,s.name,s.code,c.name AS class_name,t.stop FROM transport_riders t JOIN students s ON s.id=t.student_id LEFT JOIN classes c ON c.id=s.class_id WHERE t.route_id=? ORDER BY s.name', +req.params.id)));
    api.post('/transport/:id/riders', TRANS, wrap((req) => tx(() => {
      const rid = +req.params.id; if (!q1('SELECT id FROM transport_routes WHERE id=?', rid)) bad('Route not found.', 404);
      const ids = [...new Set((req.body.student_ids || []).map(Number))].filter(Boolean); if (!ids.length) bad('Choose at least one student.'); let n = 0;
      for (const sid of ids) { if (!q1("SELECT id FROM students WHERE id=? AND status='Active'", sid)) bad('A chosen student was not found.'); run('DELETE FROM transport_riders WHERE student_id=?', sid); run('INSERT INTO transport_riders (route_id,student_id,stop) VALUES (?,?,?)', rid, sid, text(req.body.stop, 80)); n++; }
      audit(req.user.id, 'transport_assigned', `route ${rid}: ${n}`, req.ip); return { added: n };
    })));
    api.delete('/transport/:id/riders/:sid', TRANS, wrap((req) => { run('DELETE FROM transport_riders WHERE route_id=? AND student_id=?', +req.params.id, +req.params.sid); return { ok: true }; }));

    // ================================================================ DISCIPLINE & INCIDENTS (and positive recognition)
    api.get('/incidents', wrap((req) => {
      const u = req.user, base = 'SELECT i.*, s.name AS student_name, s.code, c.name AS class_name, u.name AS by_name FROM incidents i JOIN students s ON s.id=i.student_id LEFT JOIN classes c ON c.id=s.class_id LEFT JOIN users u ON u.id=i.by_id';
      if (u.role === 'admin') return q(base + ' ORDER BY i.date DESC, i.id DESC LIMIT 500');
      if (u.role === 'teacher') { const ids = teacherClassIds(u); return q(base + ` WHERE (i.by_id=? OR s.class_id IN (${ids.length ? ids.map(Number).join(',') : '0'})) ORDER BY i.date DESC, i.id DESC LIMIT 300`, u.id); }
      if (['parent', 'student'].includes(u.role)) { const ids = childIds(u); return ids.length ? q(base + ` WHERE i.share=1 AND i.student_id IN (${ids.map(Number).join(',')}) ORDER BY i.date DESC`) : []; }
      bad('Not allowed.', 403);
    }));
    api.post('/incidents', STAFF, wrap((req) => {
      const b = req.body, s = stuOK(req.user, b.student_id), kind = KINDS.includes(b.kind) ? b.kind : 'Minor', date = ymd(b.date) || new Date().toISOString().slice(0, 10), title = text(b.title, 120);
      if (!title) bad('Enter a short title for what happened.');
      const id = +run('INSERT INTO incidents (student_id,date,kind,title,description,action,share,by_id) VALUES (?,?,?,?,?,?,?,?)', s.id, date, kind, title, text(b.description, 1500), text(b.action, 400), b.share === false ? 0 : 1, req.user.id).lastInsertRowid;
      audit(req.user.id, 'incident_logged', `${kind}: ${s.name}`, req.ip); return { id };
    }));
    api.delete('/incidents/:id', wrap((req) => { const i = q1('SELECT * FROM incidents WHERE id=?', +req.params.id); if (!i) bad('Not found.', 404); if (req.user.role !== 'admin' && !(req.user.role === 'teacher' && i.by_id === req.user.id)) bad('Only the administrator or the person who wrote it can delete it.', 403); run('DELETE FROM incidents WHERE id=?', i.id); audit(req.user.id, 'incident_deleted', String(i.id), req.ip); return { ok: true }; }));

    // ================================================================ SICK BAY (private health visits)
    api.get('/sickbay', wrap((req) => {
      const u = req.user, base = 'SELECT k.*, s.name AS student_name, s.code, c.name AS class_name, u.name AS by_name FROM sickbay k JOIN students s ON s.id=k.student_id LEFT JOIN classes c ON c.id=s.class_id LEFT JOIN users u ON u.id=k.by_id';
      if (u.role === 'admin' || u.role === 'nurse') return q(base + ' ORDER BY k.date DESC, k.id DESC LIMIT 500');
      if (u.role === 'teacher') { const ids = teacherClassIds(u); return q(base + ` WHERE (k.by_id=? OR s.class_id IN (${ids.length ? ids.map(Number).join(',') : '0'})) ORDER BY k.date DESC, k.id DESC LIMIT 300`, u.id); }
      if (u.role === 'parent') { const ids = childIds(u); return ids.length ? q(base + ` WHERE k.student_id IN (${ids.map(Number).join(',')}) ORDER BY k.date DESC`) : []; }
      bad('Not allowed.', 403);
    }));
    api.post('/sickbay', CLINIC, wrap((req) => {
      const b = req.body, s = stuOK(req.user, b.student_id), complaint = text(b.complaint, 200); if (!complaint) bad('Enter what the student complained of.');
      const id = +run('INSERT INTO sickbay (student_id,date,complaint,temperature,treatment,outcome,parent_notified,by_id) VALUES (?,?,?,?,?,?,?,?)', s.id, ymd(b.date) || new Date().toISOString().slice(0, 10), complaint, text(b.temperature, 10), text(b.treatment, 400), text(b.outcome, 60), b.parent_notified ? 1 : 0, req.user.id).lastInsertRowid;
      audit(req.user.id, 'sickbay_visit', s.name, req.ip); return { id };
    }));
    api.delete('/sickbay/:id', ADM, wrap((req) => { run('DELETE FROM sickbay WHERE id=?', +req.params.id); return { ok: true }; }));

    // ================================================================ VISITORS (front desk)
    api.get('/visitors', DESK, wrap((req) => q('SELECT v.*, u.name AS by_name FROM visitors v LEFT JOIN users u ON u.id=v.by_id ORDER BY v.id DESC LIMIT 300')));
    api.post('/visitors', DESK, wrap((req) => {
      const b = req.body, name = text(b.name, 100); if (!name) bad('Enter the visitor name.');
      const id = +run('INSERT INTO visitors (name,phone,organisation,purpose,to_see,id_note,badge,time_in,by_id) VALUES (?,?,?,?,?,?,?,?,?)', name, text(b.phone, 30), text(b.organisation, 100), text(b.purpose, 200), text(b.to_see, 100), text(b.id_note, 60), text(b.badge, 20), nowMin(), req.user.id).lastInsertRowid; return { id };
    }));
    api.post('/visitors/:id/out', DESK, wrap((req) => { const v = q1('SELECT * FROM visitors WHERE id=?', +req.params.id); if (!v) bad('Not found.', 404); if (v.time_out) bad('This visitor has already signed out.'); run('UPDATE visitors SET time_out=? WHERE id=?', nowMin(), v.id); return { ok: true }; }));

    // ================================================================ STAFF LEAVE
    const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
    api.get('/leave', wrap((req) => {
      const u = req.user; if (!['admin', 'teacher', 'bursar'].includes(u.role)) bad('Not allowed.', 403);
      return q('SELECT l.*, u.name AS staff_name, d.name AS decided_name FROM staff_leave l JOIN users u ON u.id=l.user_id LEFT JOIN users d ON d.id=l.decided_by' + (u.role === 'admin' ? '' : ' WHERE l.user_id=?') + ' ORDER BY l.id DESC LIMIT 300', ...(u.role === 'admin' ? [] : [u.id]));
    }));
    api.post('/leave', wrap((req) => {
      const u = req.user; if (!['teacher', 'bursar', 'admin'].includes(u.role)) bad('Not allowed.', 403);
      const b = req.body, from = ymd(b.from_date), to = ymd(b.to_date); if (!from || !to) bad('Choose the first and last day of leave.'); if (to < from) bad('The last day cannot be before the first day.');
      if (from < new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10)) bad('That start date is too far in the past.');
      if (q1("SELECT id FROM staff_leave WHERE user_id=? AND status IN ('Pending','Approved') AND from_date<=? AND to_date>=?", u.id, to, from)) bad('You already have leave that overlaps those dates.');
      const id = +run('INSERT INTO staff_leave (user_id,kind,from_date,to_date,days,reason) VALUES (?,?,?,?,?,?)', u.id, LEAVE.includes(b.kind) ? b.kind : 'Other', from, to, days(from, to), text(b.reason, 400)).lastInsertRowid;
      audit(u.id, 'leave_requested', `${from} to ${to}`, req.ip); return { id };
    }));
    api.post('/leave/:id/decide', ADM, wrap((req) => {
      const l = q1('SELECT * FROM staff_leave WHERE id=?', +req.params.id); if (!l) bad('Not found.', 404); if (l.status !== 'Pending') bad('This request has already been decided.');
      const st = req.body.approve === false ? 'Rejected' : 'Approved'; if (l.user_id === req.user.id) bad('You cannot approve your own leave. Another administrator must.', 403);
      run('UPDATE staff_leave SET status=?,decided_by=?,decided_on=?,note=? WHERE id=?', st, req.user.id, new Date().toISOString().slice(0, 10), text(req.body.note, 300), l.id); audit(req.user.id, 'leave_' + st.toLowerCase(), String(l.id), req.ip); return { status: st };
    }));
    api.post('/leave/:id/cancel', wrap((req) => { const l = q1('SELECT * FROM staff_leave WHERE id=?', +req.params.id); if (!l || l.user_id !== req.user.id) bad('Not found.', 404); if (l.status !== 'Pending') bad('Only a pending request can be cancelled.'); run('DELETE FROM staff_leave WHERE id=?', l.id); return { ok: true }; }));

    // ================================================================ LESSON PLANS (teacher writes, head reviews)
    api.get('/lessons', wrap((req) => {
      const u = req.user; if (!['admin', 'teacher'].includes(u.role)) bad('Not allowed.', 403);
      const sql = 'SELECT p.*, u.name AS teacher_name, c.name AS class_name, s.name AS subject_name FROM lesson_plans p JOIN users u ON u.id=p.teacher_id LEFT JOIN classes c ON c.id=p.class_id LEFT JOIN subjects s ON s.id=p.subject_id';
      return u.role === 'admin' ? q(sql + " WHERE p.status<>'Draft' ORDER BY p.updated DESC LIMIT 300") : q(sql + ' WHERE p.teacher_id=? ORDER BY p.updated DESC LIMIT 300', u.id);
    }));
    const plan = (b, u) => {
      const topic = text(b.topic, 160); if (!topic) bad('Enter the topic.');
      const cid = b.class_id ? +b.class_id : null, sid = b.subject_id ? +b.subject_id : null;
      if (u.role === 'teacher' && (cid || sid)) { const w = ['teacher_id=?', 'active=1'], p = [u.id]; if (cid) { w.push('class_id=?'); p.push(cid); } if (sid) { w.push('subject_id=?'); p.push(sid); } if (!q1('SELECT id FROM assignments WHERE ' + w.join(' AND '), ...p)) bad('You are not assigned to that class and subject.', 403); }
      return [cid, sid, text(b.week, 40), topic, text(b.objectives, 1500), text(b.activities, 2000), text(b.resources, 800), text(b.assessment, 800)];
    };
    api.post('/lessons', need('teacher'), wrap((req) => { const p = plan(req.body, req.user); return { id: +run("INSERT INTO lesson_plans (teacher_id,class_id,subject_id,week,topic,objectives,activities,resources,assessment,status) VALUES (?,?,?,?,?,?,?,?,?,?)", req.user.id, ...p, req.body.submit ? 'Submitted' : 'Draft').lastInsertRowid }; }));
    api.put('/lessons/:id', need('teacher'), wrap((req) => {
      const l = q1('SELECT * FROM lesson_plans WHERE id=? AND teacher_id=?', +req.params.id, req.user.id); if (!l) bad('Not found.', 404); if (l.status === 'Approved') bad('An approved plan cannot be changed. Write a new one.');
      const p = plan(req.body, req.user); run("UPDATE lesson_plans SET class_id=?,subject_id=?,week=?,topic=?,objectives=?,activities=?,resources=?,assessment=?,status=?,updated=CURRENT_TIMESTAMP WHERE id=?", ...p, req.body.submit ? 'Submitted' : 'Draft', l.id); return { ok: true };
    }));
    api.delete('/lessons/:id', need('teacher'), wrap((req) => { const l = q1('SELECT * FROM lesson_plans WHERE id=? AND teacher_id=?', +req.params.id, req.user.id); if (!l) bad('Not found.', 404); if (l.status === 'Approved') bad('An approved plan cannot be deleted.'); run('DELETE FROM lesson_plans WHERE id=?', l.id); return { ok: true }; }));
    api.post('/lessons/:id/review', ADM, wrap((req) => {
      const l = q1("SELECT * FROM lesson_plans WHERE id=? AND status<>'Draft'", +req.params.id); if (!l) bad('Not found.', 404);
      const st = req.body.approve === false ? 'Returned' : 'Approved'; if (st === 'Returned' && !text(req.body.feedback, 400)) bad('Say what the teacher should improve.');
      run('UPDATE lesson_plans SET status=?,feedback=?,reviewed_by=?,updated=CURRENT_TIMESTAMP WHERE id=?', st, text(req.body.feedback, 400), req.user.id, l.id); audit(req.user.id, 'lesson_' + st.toLowerCase(), String(l.id), req.ip); return { status: st };
    }));
  }
  return { mount };
};
