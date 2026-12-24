'use strict';
// v4.0: transcripts, online classes, public school website + online application, counselling & welfare,
// procurement, governance documents and meetings, parent-teacher appointments, exam malpractice log,
// student data export, security monitor and AI tools.
const express = require('express');
module.exports = function init() {
  const D = require('./db');
  const { db, q, q1, run, tx, settings, setSetting, calc, gradeOf, r1 } = D;
  const AI = require('./assistant');
  db.exec(`
CREATE TABLE IF NOT EXISTS online_classes (id INTEGER PRIMARY KEY, title TEXT NOT NULL, class_id INTEGER NOT NULL, subject_id INTEGER, teacher_id INTEGER, starts TEXT NOT NULL, minutes INTEGER DEFAULT 40, provider TEXT, link TEXT, recording TEXT, notes TEXT, status TEXT DEFAULT 'Scheduled', created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS online_class_att (id INTEGER PRIMARY KEY, oc_id INTEGER NOT NULL REFERENCES online_classes(id) ON DELETE CASCADE, student_id INTEGER NOT NULL, joined TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE (oc_id, student_id));
CREATE TABLE IF NOT EXISTS counselling (id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL, kind TEXT, date TEXT, summary TEXT, status TEXT DEFAULT 'Open', follow_up TEXT, by_id INTEGER, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS suppliers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, contact TEXT, phone TEXT, email TEXT, supplies TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS purchases (id INTEGER PRIMARY KEY, item TEXT NOT NULL, qty INTEGER DEFAULT 1, est_cost REAL DEFAULT 0, supplier_id INTEGER, reason TEXT, status TEXT DEFAULT 'Requested', requested_by INTEGER, decided_by INTEGER, decided_on TEXT, ordered_on TEXT, received_on TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS school_docs (id INTEGER PRIMARY KEY, title TEXT NOT NULL, category TEXT, version TEXT, expires TEXT, note TEXT, name TEXT, size INTEGER, data BLOB NOT NULL, staff_visible INTEGER DEFAULT 0, by_id INTEGER, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS meetings (id INTEGER PRIMARY KEY, kind TEXT, title TEXT NOT NULL, date TEXT, venue TEXT, agenda TEXT, minutes TEXT, attendees TEXT, by_id INTEGER, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS appointments (id INTEGER PRIMARY KEY, parent_id INTEGER NOT NULL, teacher_id INTEGER NOT NULL, student_id INTEGER NOT NULL, date TEXT NOT NULL, time TEXT, reason TEXT, status TEXT DEFAULT 'Requested', reply TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS exam_incidents (id INTEGER PRIMARY KEY, exam TEXT, student_id INTEGER, kind TEXT, description TEXT, date TEXT, action TEXT, by_id INTEGER, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS site_news (id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT, date TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
`);
  const T = (v, max = 200) => String(v === undefined || v === null ? '' : v).trim().slice(0, max);
  const ymd = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(new Date(s + 'T00:00:00Z')) ? s : null);
  const magic = (b) => { if (!Buffer.isBuffer(b) || b.length < 8) return null; if (b.slice(0, 4).toString('latin1') === '%PDF') return 'application/pdf'; if (b[0] === 0x89 && b.slice(1, 4).toString('latin1') === 'PNG') return 'image/png'; if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg'; return null; };
  const hits = new Map(); const limit = (key, max, ms, bad) => { const n = Date.now(), h = (hits.get(key) || []).filter((t) => n - t < ms); if (h.length >= max) bad('Too many requests. Please try again later.', 429); h.push(n); hits.set(key, h); };

  // ---- public routes (no sign-in): school website and online application
  function pub(api, X) {
    const { wrap, bad } = X;
    const siteInfo = () => { const S = settings(); return { school_name: S.school_name, motto: S.motto, address: S.address, phone: S.phone, email: S.email, logo: S.logo || null, about: S.site_about || '', mission: S.site_mission || '', vision: S.site_vision || '', head_message: S.site_head || '', head_name: S.site_head_name || '', apply_open: S.site_apply_open !== false, news: q('SELECT id,title,body,date FROM site_news ORDER BY date DESC, id DESC LIMIT 12'), classes: q('SELECT id,name FROM classes ORDER BY id'), year: S.year }; };
    api.get('/public/site', wrap(() => siteInfo()));
    api.post('/public/apply', wrap((req) => {
      const b = req.body || {}; if (b.website) return { ok: true, reference: 'APP-000000' }; // hidden field: bots fill it, people do not
      if (settings().site_apply_open === false) bad('Applications are closed at the moment.', 403);
      limit('apply|' + req.ip, 5, 3600e3, bad); limit('apply|all', 300, 86400e3, bad);
      const name = T(b.name, 100), guardian = T(b.guardian, 100), contact = T(b.contact, 30).replace(/[^\d+ ]/g, '');
      if (name.length < 3) bad('Enter the pupil\'s full name.'); if (guardian.length < 3) bad('Enter the parent or guardian\'s name.'); if (contact.replace(/\D/g, '').length < 9) bad('Enter a phone number we can call.');
      const cid = +b.class_id; if (!cid || !q1('SELECT id FROM classes WHERE id=?', cid)) bad('Choose the class applied for.');
      const email = T(b.email, 100); if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) bad('That email address does not look right.');
      const id = +run('INSERT INTO admissions (name,gender,dob,class_id,guardian,contact,prev_school,status,applied_on,notes) VALUES (?,?,?,?,?,?,?,?,?,?)', name, ['Male', 'Female'].includes(b.gender) ? b.gender : null, ymd(b.dob), cid, guardian, contact, T(b.prev_school, 120), 'Applied', new Date().toISOString().slice(0, 10), ('Online application. ' + (email ? 'Email: ' + email + '. ' : '') + T(b.notes, 300)).trim()).lastInsertRowid;
      D.audit(null, 'online_application', `#${id} ${name}`, req.ip);
      return { ok: true, reference: 'APP-' + String(id).padStart(6, '0') };
    }));
    api.get('/public/apply-status', wrap((req) => {
      limit('status|' + req.ip, 20, 900e3, bad);
      const id = parseInt(String(req.query.ref || '').replace(/\D/g, ''), 10), tail = String(req.query.contact || '').replace(/\D/g, '').slice(-4);
      const a = id && tail.length === 4 ? q1('SELECT status,decided_on,name,contact FROM admissions WHERE id=?', id) : null;
      if (!a || String(a.contact || '').replace(/\D/g, '').slice(-4) !== tail) return { found: false };
      return { found: true, name: a.name, status: a.status, decided_on: a.decided_on };
    }));
  }

  function mount(api, X) {
    const { bad, wrap, need, audit, today, childIds, teacherClassIds, canSeeStudent } = X; const text = T;
    const ADM = need('admin'), STAFF = need('admin', 'teacher', 'bursar', 'hr', 'nurse', 'librarian', 'examofficer', 'transportmgr');
    const nm = (id) => (q1('SELECT name FROM users WHERE id=?', id) || {}).name || '';
    const cap = (k, max, ms, req) => limit(k + '|' + req.user.id, max, ms, bad);

    // ------------------------------------------------ Transcript
    api.get('/transcript/:sid', wrap((req) => {
      const sid = +req.params.sid, u = req.user, st = q1('SELECT s.*, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.id=?', sid); if (!st) bad('Student not found.', 404);
      const staff = ['admin', 'examofficer'].includes(u.role); if (!staff && !(['parent', 'student'].includes(u.role) && canSeeStudent(u, sid))) bad('Not allowed.', 403);
      const S = settings(), by = {};
      for (const m of q('SELECT m.*, s.name AS subject, c.name AS class_name FROM marks m JOIN subjects s ON s.id=m.subject_id LEFT JOIN classes c ON c.id=m.class_id WHERE m.student_id=? ORDER BY m.year, m.term, s.name', sid)) {
        const c = calc(m, S); if (!c.complete) continue; (by[m.year + '|' + m.term] ||= { year: m.year, term: m.term, class_name: m.class_name, subjects: [] }).subjects.push({ subject: m.subject, final: c.final, grade: c.grade, remark: c.remark });
      }
      const terms = Object.values(by).map((t) => { const rs = q1('SELECT status, teacher_comment, head_comment FROM result_status WHERE student_id=? AND term=? AND year=?', sid, t.term, t.year) || {}; const avg = r1(t.subjects.reduce((a, b) => a + b.final, 0) / t.subjects.length);
        return { ...t, official: rs.status === 'Official', average: avg, grade: gradeOf(avg, S).grade, result: avg >= S.pass_mark ? 'PASS' : 'FAIL', teacher_comment: rs.teacher_comment || '', head_comment: rs.head_comment || '' }; })
        .filter((t) => staff || t.official).sort((a, b) => D.termKey(a.term, a.year).localeCompare(D.termKey(b.term, b.year)));
      const cum = terms.length ? r1(terms.reduce((a, b) => a + b.average, 0) / terms.length) : null;
      audit(u.id, 'transcript_viewed', `student ${sid}`, req.ip);
      return { school: { name: S.school_name, motto: S.motto, address: S.address, phone: S.phone, email: S.email }, student: { id: st.id, code: st.code, name: st.name, gender: st.gender, dob: st.dob, class_name: st.class_name, status: st.status, admitted: st.admitted }, terms, cumulative_average: cum, cumulative_grade: cum === null ? null : gradeOf(cum, S).grade,
        alumni: q1('SELECT grad_year, last_class FROM alumni WHERE student_id=?', sid) || null, pass_mark: S.pass_mark, issued: today(), note: staff ? 'Includes terms not yet released to parents.' : '' };
    }));

    // ------------------------------------------------ Online classes
    const ocRow = (c, u) => ({ ...c, class_name: (q1('SELECT name FROM classes WHERE id=?', c.class_id) || {}).name, subject: c.subject_id ? (q1('SELECT name FROM subjects WHERE id=?', c.subject_id) || {}).name : '', teacher: nm(c.teacher_id) });
    const ocBody = (b, u) => {
      const title = text(b.title, 120); if (!title) bad('Give the class a title.');
      const cid = +b.class_id; if (!cid || !q1('SELECT id FROM classes WHERE id=?', cid)) bad('Choose a class.');
      if (u.role === 'teacher' && !teacherClassIds(u).includes(cid)) bad('You do not teach that class.', 403);
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(b.starts || ''))) bad('Choose the date and time.');
      const link = String(b.link || '').trim(); if (!/^https:\/\/[^\s<>"']{4,300}$/i.test(link)) bad('Paste the meeting link (it must start with https://).');
      const minutes = Math.max(5, Math.min(300, Math.round(+b.minutes || 40)));
      return { title, cid, sid: b.subject_id ? +b.subject_id : null, starts: b.starts, minutes, provider: ['Zoom', 'Google Meet', 'Microsoft Teams', 'Other'].includes(b.provider) ? b.provider : 'Other', link, notes: text(b.notes, 400) };
    };
    api.get('/online-classes', wrap((req) => {
      const u = req.user; let rows;
      if (u.role === 'admin') rows = q('SELECT * FROM online_classes ORDER BY starts DESC LIMIT 200');
      else if (u.role === 'teacher') { const ids = teacherClassIds(u); rows = q('SELECT * FROM online_classes ORDER BY starts DESC LIMIT 300').filter((c) => c.teacher_id === u.id || ids.includes(c.class_id)); }
      else if (['parent', 'student'].includes(u.role)) { const cl = [...new Set(childIds(u).map((id) => (q1('SELECT class_id FROM students WHERE id=?', id) || {}).class_id))]; rows = q('SELECT * FROM online_classes ORDER BY starts DESC LIMIT 300').filter((c) => cl.includes(c.class_id) && c.status !== 'Cancelled'); }
      else bad('Not allowed.', 403);
      const mine = childIds(u);
      return rows.map((c) => { const o = ocRow(c, u); if (['parent', 'student'].includes(u.role)) { o.joined = mine.some((s) => q1('SELECT 1 AS x FROM online_class_att WHERE oc_id=? AND student_id=?', c.id, s)); if (c.status === 'Ended') delete o.link; } return o; });
    }));
    api.post('/online-classes', need('admin', 'teacher'), wrap((req) => { const v = ocBody(req.body, req.user); const id = +run('INSERT INTO online_classes (title,class_id,subject_id,teacher_id,starts,minutes,provider,link,notes) VALUES (?,?,?,?,?,?,?,?,?)', v.title, v.cid, v.sid, req.user.id, v.starts, v.minutes, v.provider, v.link, v.notes).lastInsertRowid; audit(req.user.id, 'online_class_added', v.title, req.ip); return { id }; }));
    const ocOwn = (req) => { const c = q1('SELECT * FROM online_classes WHERE id=?', +req.params.id); if (!c) bad('Not found.', 404); if (!(req.user.role === 'admin' || c.teacher_id === req.user.id)) bad('Not allowed.', 403); return c; };
    api.put('/online-classes/:id', need('admin', 'teacher'), wrap((req) => { const c = ocOwn(req), v = ocBody({ ...c, class_id: c.class_id, ...req.body }, req.user); const status = ['Scheduled', 'Live', 'Ended', 'Cancelled'].includes(req.body.status) ? req.body.status : c.status; const rec = String(req.body.recording || '').trim(); if (rec && !/^https:\/\//i.test(rec)) bad('The recording link must start with https://');
      run('UPDATE online_classes SET title=?,class_id=?,subject_id=?,starts=?,minutes=?,provider=?,link=?,notes=?,status=?,recording=? WHERE id=?', v.title, v.cid, v.sid, v.starts, v.minutes, v.provider, v.link, v.notes, status, rec || c.recording, c.id); return { ok: true }; }));
    api.delete('/online-classes/:id', need('admin', 'teacher'), wrap((req) => { const c = ocOwn(req); run('DELETE FROM online_classes WHERE id=?', c.id); audit(req.user.id, 'online_class_deleted', c.title, req.ip); return { ok: true }; }));
    api.post('/online-classes/:id/join', need('parent', 'student'), wrap((req) => {
      const c = q1('SELECT * FROM online_classes WHERE id=?', +req.params.id); if (!c || c.status === 'Cancelled' || c.status === 'Ended') bad('This class is not open.', 404);
      const mine = childIds(req.user).filter((s) => (q1('SELECT class_id FROM students WHERE id=?', s) || {}).class_id === c.class_id); if (!mine.length) bad('This class is not for your child\'s class.', 403);
      const sid = req.user.role === 'student' ? mine[0] : (mine.includes(+req.body.student_id) ? +req.body.student_id : mine[0]);
      run('INSERT INTO online_class_att (oc_id,student_id) VALUES (?,?) ON CONFLICT DO NOTHING', c.id, sid); return { link: c.link };
    }));
    api.get('/online-classes/:id/attendance', need('admin', 'teacher'), wrap((req) => { const c = ocOwn(req); return q("SELECT s.id, s.code, s.name, a.joined FROM students s LEFT JOIN online_class_att a ON a.student_id=s.id AND a.oc_id=? WHERE s.class_id=? AND s.status='Active' ORDER BY s.name", c.id, c.class_id); }));

    // ------------------------------------------------ Counselling, welfare and bullying reports
    const CK = ['Counselling', 'Welfare', 'Bullying report', 'Other'];
    api.get('/counselling', need('admin', 'teacher', 'nurse'), wrap((req) => q('SELECT c.*, s.name AS student, s.code, u.name AS by_name FROM counselling c JOIN students s ON s.id=c.student_id LEFT JOIN users u ON u.id=c.by_id' + (req.user.role === 'admin' ? '' : ' WHERE c.by_id=?') + ' ORDER BY c.id DESC LIMIT 300', ...(req.user.role === 'admin' ? [] : [req.user.id]))));
    api.post('/counselling', need('admin', 'teacher', 'nurse'), wrap((req) => { const b = req.body, sid = +b.student_id; if (!q1('SELECT id FROM students WHERE id=?', sid)) bad('Choose a student.'); const summary = text(b.summary, 1500); if (summary.length < 5) bad('Write what happened or was discussed.');
      const id = +run('INSERT INTO counselling (student_id,kind,date,summary,status,follow_up,by_id) VALUES (?,?,?,?,?,?,?)', sid, CK.includes(b.kind) ? b.kind : 'Other', ymd(b.date) || today(), summary, 'Open', text(b.follow_up, 400), req.user.id).lastInsertRowid; audit(req.user.id, 'counselling_added', `student ${sid} ${b.kind}`, req.ip); return { id }; }));
    api.put('/counselling/:id', need('admin', 'teacher', 'nurse'), wrap((req) => { const c = q1('SELECT * FROM counselling WHERE id=?', +req.params.id); if (!c) bad('Not found.', 404); if (!(req.user.role === 'admin' || c.by_id === req.user.id)) bad('Not allowed.', 403); const b = req.body;
      run('UPDATE counselling SET summary=?, status=?, follow_up=? WHERE id=?', text(b.summary, 1500) || c.summary, ['Open', 'In progress', 'Resolved'].includes(b.status) ? b.status : c.status, text(b.follow_up, 400), c.id); return { ok: true }; }));
    api.delete('/counselling/:id', need('admin', 'teacher', 'nurse'), wrap((req) => { const c = q1('SELECT * FROM counselling WHERE id=?', +req.params.id); if (!c) bad('Not found.', 404); if (!(req.user.role === 'admin' || c.by_id === req.user.id)) bad('Not allowed.', 403); run('DELETE FROM counselling WHERE id=?', c.id); audit(req.user.id, 'counselling_deleted', String(c.id), req.ip); return { ok: true }; }));

    // ------------------------------------------------ Procurement
    const BUYERS = need('admin', 'bursar'), REQ = need('admin', 'bursar', 'teacher', 'hr', 'nurse', 'librarian', 'examofficer', 'transportmgr');
    api.get('/procurement', REQ, wrap((req) => { const own = !['admin', 'bursar'].includes(req.user.role);
      return { suppliers: own ? [] : q('SELECT * FROM suppliers ORDER BY name'), purchases: q('SELECT p.*, s.name AS supplier, u.name AS requester FROM purchases p LEFT JOIN suppliers s ON s.id=p.supplier_id LEFT JOIN users u ON u.id=p.requested_by' + (own ? ' WHERE p.requested_by=?' : '') + ' ORDER BY p.id DESC LIMIT 300', ...(own ? [req.user.id] : [])) }; }));
    api.post('/suppliers', BUYERS, wrap((req) => { const b = req.body, name = text(b.name, 100); if (!name) bad('Enter the supplier name.'); const id = +run('INSERT INTO suppliers (name,contact,phone,email,supplies) VALUES (?,?,?,?,?)', name, text(b.contact, 80), text(b.phone, 30), text(b.email, 100), text(b.supplies, 200)).lastInsertRowid; return { id }; }));
    api.put('/suppliers/:id', BUYERS, wrap((req) => { const s = q1('SELECT * FROM suppliers WHERE id=?', +req.params.id); if (!s) bad('Not found.', 404); const b = req.body; run('UPDATE suppliers SET name=?,contact=?,phone=?,email=?,supplies=? WHERE id=?', text(b.name, 100) || s.name, text(b.contact, 80), text(b.phone, 30), text(b.email, 100), text(b.supplies, 200), s.id); return { ok: true }; }));
    api.delete('/suppliers/:id', BUYERS, wrap((req) => { const s = q1('SELECT * FROM suppliers WHERE id=?', +req.params.id); if (!s) bad('Not found.', 404); if (q1('SELECT 1 AS x FROM purchases WHERE supplier_id=?', s.id)) bad('This supplier has purchase records. Delete those first.', 409); run('DELETE FROM suppliers WHERE id=?', s.id); return { ok: true }; }));
    api.post('/purchases', REQ, wrap((req) => { const b = req.body, item = text(b.item, 120); if (!item) bad('What do you need?'); const qty = Math.max(1, Math.min(100000, Math.round(+b.qty || 1))), cost = Math.max(0, +b.est_cost || 0);
      const id = +run('INSERT INTO purchases (item,qty,est_cost,supplier_id,reason,requested_by) VALUES (?,?,?,?,?,?)', item, qty, cost, b.supplier_id && ['admin', 'bursar'].includes(req.user.role) ? +b.supplier_id : null, text(b.reason, 300), req.user.id).lastInsertRowid; audit(req.user.id, 'purchase_requested', item, req.ip); return { id }; }));
    api.post('/purchases/:id/step', REQ, wrap((req) => { const p = q1('SELECT * FROM purchases WHERE id=?', +req.params.id); if (!p) bad('Not found.', 404); const a = String(req.body.action), u = req.user;
      const T = { approve: ['Requested', 'Approved', ['admin']], reject: ['Requested', 'Rejected', ['admin']], order: ['Approved', 'Ordered', ['admin', 'bursar']], receive: ['Ordered', 'Received', ['admin', 'bursar']] }[a]; if (!T) bad('Unknown action.');
      if (!T[2].includes(u.role)) bad('You are not allowed to do that step.', 403); if (p.status !== T[0]) bad(`This request is ${p.status}, so it cannot be moved that way.`, 409);
      run('UPDATE purchases SET status=?, decided_by=COALESCE(decided_by,?), decided_on=COALESCE(decided_on,?), ordered_on=CASE WHEN ?=\'Ordered\' THEN ? ELSE ordered_on END, received_on=CASE WHEN ?=\'Received\' THEN ? ELSE received_on END WHERE id=?', T[1], u.id, today(), T[1], today(), T[1], today(), p.id); audit(u.id, 'purchase_' + a, p.item, req.ip); return { ok: true }; }));
    api.delete('/purchases/:id', REQ, wrap((req) => { const p = q1('SELECT * FROM purchases WHERE id=?', +req.params.id); if (!p) bad('Not found.', 404); const u = req.user; if (!(u.role === 'admin' || (p.requested_by === u.id && p.status === 'Requested'))) bad('You can only withdraw your own request while it is still waiting.', 403); run('DELETE FROM purchases WHERE id=?', p.id); audit(u.id, 'purchase_deleted', p.item, req.ip); return { ok: true }; }));

    // ------------------------------------------------ Governance: documents and meetings
    const DOCCAT = ['Policy', 'Inspection report', 'Accreditation / licence', 'Contract', 'Financial document', 'Examination document', 'Consent form', 'Other'];
    const days = (d) => (d ? Math.ceil((new Date(d + 'T00:00:00Z') - new Date(today() + 'T00:00:00Z')) / 864e5) : null);
    api.get('/governance/docs', STAFF, wrap((req) => { const adm = req.user.role === 'admin'; return { categories: DOCCAT, rows: q('SELECT id,title,category,version,expires,note,name,size,staff_visible,created FROM school_docs' + (adm ? '' : ' WHERE staff_visible=1') + ' ORDER BY id DESC LIMIT 300').map((d) => ({ ...d, days_left: days(d.expires) })) }; }));
    api.post('/governance/docs', ADM, express.raw({ type: () => true, limit: '8mb' }), wrap((req) => {
      const mime = magic(req.body); if (!mime) bad('Upload a PDF, PNG or JPG file (up to 8 MB).'); let title = 'Document', name = 'file'; try { title = text(decodeURIComponent(String(req.headers['x-title'] || '')), 120) || 'Document'; name = decodeURIComponent(String(req.headers['x-filename'] || 'file')).replace(/[^\w.\- ()]/g, '_').slice(0, 100); } catch { /* keep defaults */ }
      const id = +run('INSERT INTO school_docs (title,category,version,expires,note,name,size,data,staff_visible,by_id) VALUES (?,?,?,?,?,?,?,?,?,?)', title, DOCCAT.includes(req.query.category) ? req.query.category : 'Other', text(req.query.version || '', 20), ymd(req.query.expires), text(req.query.note || '', 200), name, req.body.length, req.body, req.query.staff === '1' ? 1 : 0, req.user.id).lastInsertRowid; audit(req.user.id, 'school_doc_added', title, req.ip); return { id };
    }));
    api.get('/governance/docs/:id/file', STAFF, wrap((req, res) => { const d = q1('SELECT * FROM school_docs WHERE id=?', +req.params.id); if (!d || (req.user.role !== 'admin' && !d.staff_visible)) bad('Not found.', 404);
      res.set({ 'Content-Type': magic(d.data) || 'application/octet-stream', 'Content-Disposition': `attachment; filename="${d.name}"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }); audit(req.user.id, 'school_doc_opened', d.title, req.ip); res.send(Buffer.from(d.data)); }));
    api.delete('/governance/docs/:id', ADM, wrap((req) => { const d = q1('SELECT title FROM school_docs WHERE id=?', +req.params.id); if (!d) bad('Not found.', 404); run('DELETE FROM school_docs WHERE id=?', +req.params.id); audit(req.user.id, 'school_doc_deleted', d.title, req.ip); return { ok: true }; }));
    api.get('/governance/alerts', ADM, wrap(() => q("SELECT id,title,category,expires FROM school_docs WHERE expires IS NOT NULL AND expires<>'' ORDER BY expires").map((d) => ({ ...d, days_left: days(d.expires) })).filter((d) => d.days_left <= 60)));
    const MK = ['Board', 'PTA', 'Staff', 'Committee', 'Other'];
    api.get('/governance/meetings', ADM, wrap(() => q('SELECT * FROM meetings ORDER BY date DESC, id DESC LIMIT 200')));
    api.post('/governance/meetings', ADM, wrap((req) => { const b = req.body, title = text(b.title, 120); if (!title) bad('Give the meeting a title.'); const id = +run('INSERT INTO meetings (kind,title,date,venue,agenda,minutes,attendees,by_id) VALUES (?,?,?,?,?,?,?,?)', MK.includes(b.kind) ? b.kind : 'Other', title, ymd(b.date) || today(), text(b.venue, 100), text(b.agenda, 1500), text(b.minutes, 4000), text(b.attendees, 600), req.user.id).lastInsertRowid; return { id }; }));
    api.put('/governance/meetings/:id', ADM, wrap((req) => { const m = q1('SELECT * FROM meetings WHERE id=?', +req.params.id); if (!m) bad('Not found.', 404); const b = req.body; run('UPDATE meetings SET kind=?,title=?,date=?,venue=?,agenda=?,minutes=?,attendees=? WHERE id=?', MK.includes(b.kind) ? b.kind : m.kind, text(b.title, 120) || m.title, ymd(b.date) || m.date, text(b.venue, 100), text(b.agenda, 1500), text(b.minutes, 4000), text(b.attendees, 600), m.id); return { ok: true }; }));
    api.delete('/governance/meetings/:id', ADM, wrap((req) => { if (!q1('SELECT id FROM meetings WHERE id=?', +req.params.id)) bad('Not found.', 404); run('DELETE FROM meetings WHERE id=?', +req.params.id); return { ok: true }; }));

    // ------------------------------------------------ Parent-teacher appointments
    api.get('/appointments/teachers', need('parent'), wrap((req) => { const cl = childIds(req.user).map((s) => (q1('SELECT class_id FROM students WHERE id=?', s) || {}).class_id).filter(Boolean); if (!cl.length) return [];
      const ids = new Set(); for (const c of cl) { q('SELECT teacher_id FROM assignments WHERE class_id=?', c).forEach((r) => ids.add(r.teacher_id)); const ct = (q1('SELECT class_teacher_id FROM classes WHERE id=?', c) || {}).class_teacher_id; if (ct) ids.add(ct); }
      return [...ids].map((id) => q1("SELECT id,name FROM users WHERE id=? AND active=1 AND role='teacher'", id)).filter(Boolean); }));
    api.get('/appointments', need('parent', 'teacher', 'admin'), wrap((req) => { const u = req.user, col = u.role === 'parent' ? 'a.parent_id' : u.role === 'teacher' ? 'a.teacher_id' : null;
      return q(`SELECT a.*, s.name AS student, t.name AS teacher, p.name AS parent FROM appointments a JOIN students s ON s.id=a.student_id LEFT JOIN users t ON t.id=a.teacher_id LEFT JOIN users p ON p.id=a.parent_id ${col ? 'WHERE ' + col + '=?' : ''} ORDER BY a.date DESC, a.time DESC LIMIT 200`, ...(col ? [u.id] : [])); }));
    api.post('/appointments', need('parent'), wrap((req) => { const b = req.body, sid = +b.student_id; if (!childIds(req.user).includes(sid)) bad('Choose your child.', 403); const tid = +b.teacher_id; if (!q1("SELECT id FROM users WHERE id=? AND role='teacher' AND active=1", tid)) bad('Choose a teacher.');
      const date = ymd(b.date); if (!date || date < today()) bad('Choose a date from today onwards.'); const time = /^\d{2}:\d{2}$/.test(String(b.time || '')) ? b.time : ''; const reason = text(b.reason, 300); if (reason.length < 3) bad('Tell the teacher what you would like to discuss.');
      cap('appt', 10, 86400e3, req); const id = +run('INSERT INTO appointments (parent_id,teacher_id,student_id,date,time,reason) VALUES (?,?,?,?,?,?)', req.user.id, tid, sid, date, time, reason).lastInsertRowid; return { id }; }));
    api.post('/appointments/:id/reply', need('teacher', 'admin'), wrap((req) => { const a = q1('SELECT * FROM appointments WHERE id=?', +req.params.id); if (!a) bad('Not found.', 404); if (!(req.user.role === 'admin' || a.teacher_id === req.user.id)) bad('Not allowed.', 403); const st = ['Confirmed', 'Declined', 'Completed'].includes(req.body.status) ? req.body.status : null; if (!st) bad('Choose Confirmed, Declined or Completed.'); run('UPDATE appointments SET status=?, reply=? WHERE id=?', st, text(req.body.reply, 300), a.id); return { ok: true }; }));
    api.delete('/appointments/:id', need('parent', 'admin'), wrap((req) => { const a = q1('SELECT * FROM appointments WHERE id=?', +req.params.id); if (!a) bad('Not found.', 404); if (!(req.user.role === 'admin' || a.parent_id === req.user.id)) bad('Not allowed.', 403); run('DELETE FROM appointments WHERE id=?', a.id); return { ok: true }; }));

    // ------------------------------------------------ Examination office: malpractice and incident log
    const EO = need('admin', 'examofficer'), EK = ['Malpractice', 'Late arrival', 'Disruption', 'Missing script', 'Other'];
    api.get('/exam-incidents', EO, wrap(() => q('SELECT e.*, s.name AS student, s.code FROM exam_incidents e LEFT JOIN students s ON s.id=e.student_id ORDER BY e.id DESC LIMIT 300')));
    api.post('/exam-incidents', EO, wrap((req) => { const b = req.body, exam = text(b.exam, 100), desc = text(b.description, 1000); if (!exam) bad('Which examination?'); if (desc.length < 5) bad('Describe what happened.'); if (b.student_id && !q1('SELECT id FROM students WHERE id=?', +b.student_id)) bad('Student not found.');
      const id = +run('INSERT INTO exam_incidents (exam,student_id,kind,description,date,action,by_id) VALUES (?,?,?,?,?,?,?)', exam, b.student_id ? +b.student_id : null, EK.includes(b.kind) ? b.kind : 'Other', desc, ymd(b.date) || today(), text(b.action, 400), req.user.id).lastInsertRowid; audit(req.user.id, 'exam_incident_added', exam, req.ip); return { id }; }));
    api.delete('/exam-incidents/:id', EO, wrap((req) => { if (!q1('SELECT id FROM exam_incidents WHERE id=?', +req.params.id)) bad('Not found.', 404); run('DELETE FROM exam_incidents WHERE id=?', +req.params.id); return { ok: true }; }));

    // ------------------------------------------------ School website settings, news, admission letters
    api.get('/site-settings', ADM, wrap(() => { const S = settings(); return { about: S.site_about || '', mission: S.site_mission || '', vision: S.site_vision || '', head_message: S.site_head || '', head_name: S.site_head_name || '', apply_open: S.site_apply_open !== false, news: q('SELECT * FROM site_news ORDER BY date DESC, id DESC') }; }));
    api.put('/site-settings', ADM, wrap((req) => { const b = req.body; setSetting('site_about', text(b.about, 2000)); setSetting('site_mission', text(b.mission, 600)); setSetting('site_vision', text(b.vision, 600)); setSetting('site_head', text(b.head_message, 2000)); setSetting('site_head_name', text(b.head_name, 80)); setSetting('site_apply_open', !(b.apply_open === false || b.apply_open === 'false' || b.apply_open === '0')); audit(req.user.id, 'site_settings', '', req.ip); return { ok: true }; }));
    api.post('/site-news', ADM, wrap((req) => { const t = text(req.body.title, 120); if (!t) bad('Give the news a title.'); return { id: +run('INSERT INTO site_news (title,body,date) VALUES (?,?,?)', t, text(req.body.body, 1500), ymd(req.body.date) || today()).lastInsertRowid }; }));
    api.delete('/site-news/:id', ADM, wrap((req) => { if (!q1('SELECT id FROM site_news WHERE id=?', +req.params.id)) bad('Not found.', 404); run('DELETE FROM site_news WHERE id=?', +req.params.id); return { ok: true }; }));
    api.get('/admissions/:id/letter', ADM, wrap((req) => { const a = q1('SELECT a.*, c.name AS class_name FROM admissions a LEFT JOIN classes c ON c.id=a.class_id WHERE a.id=?', +req.params.id); if (!a) bad('Not found.', 404); if (!['Accepted', 'Enrolled'].includes(a.status)) bad('Accept the application before printing the admission letter.', 409);
      const S = settings(); return { school: { name: S.school_name, motto: S.motto, address: S.address, phone: S.phone, email: S.email }, applicant: a.name, guardian: a.guardian, class_name: a.class_name, year: S.year, term: S.term, fee: (q1('SELECT fee FROM classes WHERE id=?', a.class_id) || {}).fee || 0, date: today(), ref: 'ADM-' + String(a.id).padStart(5, '0') }; }));

    // ------------------------------------------------ Student data export (Data Protection Act: access and portability)
    api.get('/students/:id/export', ADM, wrap((req, res) => {
      const sid = +req.params.id, st = q1('SELECT * FROM students WHERE id=?', sid); if (!st) bad('Not found.', 404);
      const get = (sql) => { try { return q(sql, sid); } catch { return []; } };
      const out = { exported: new Date().toISOString(), school: settings().school_name, student: st, marks: get('SELECT * FROM marks WHERE student_id=?'), results: get('SELECT * FROM result_status WHERE student_id=?'), attendance: get('SELECT * FROM attendance WHERE student_id=?'), payments: get('SELECT * FROM payments WHERE student_id=?'), canteen_payments: get('SELECT * FROM canteen_payments WHERE student_id=?'), class_fee_charges: get('SELECT * FROM classfee_charges WHERE student_id=?'), class_fee_payments: get('SELECT * FROM classfee_payments WHERE student_id=?'), documents: get('SELECT id,title,kind,name,size,created FROM student_docs WHERE student_id=?'), alumni: get('SELECT * FROM alumni WHERE student_id=?') };
      res.set({ 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="student-${st.code || sid}.json"`, 'Cache-Control': 'private, no-store' }); audit(req.user.id, 'student_exported', `student ${sid}`, req.ip); res.send(JSON.stringify(out, null, 2));
    }));

    // ------------------------------------------------ Security monitor
    api.get('/security/monitor', ADM, wrap(() => {
      const failed = q("SELECT a.created, a.detail AS username, a.ip FROM audit a WHERE a.action='login_failed' AND a.created > datetime('now','-7 day') ORDER BY a.id DESC LIMIT 100");
      const byIp = q("SELECT ip, COUNT(*) AS n, COUNT(DISTINCT detail) AS accounts, MAX(created) AS last FROM audit WHERE action='login_failed' AND created > datetime('now','-7 day') GROUP BY ip ORDER BY n DESC LIMIT 10");
      return { failed, by_ip: byIp.map((r) => ({ ...r, suspicious: r.n >= 10 || r.accounts >= 4 })),
        logins: q("SELECT a.created, u.username, u.role, a.ip FROM audit a LEFT JOIN users u ON u.id=a.user_id WHERE a.action='login' ORDER BY a.id DESC LIMIT 40"),
        new_ip: q("SELECT a.created, u.username, a.detail, a.ip FROM audit a LEFT JOIN users u ON u.id=a.user_id WHERE a.action='new_ip_login' ORDER BY a.id DESC LIMIT 20"),
        no_2fa: q("SELECT id, username, name, role FROM users WHERE active=1 AND totp_on=0 AND role IN ('admin','bursar','hr') ORDER BY role, name"),
        locked: q("SELECT COUNT(*) AS n FROM users WHERE active=0").n };
    }));

    // ------------------------------------------------ AI tools (always drafts: a person decides)
    const NOTE = 'This is a draft written by AI. Please read and edit it before you use it.';
    const needAI = (key, bad) => bad('This tool needs the AI to be switched on. Ask the person who hosts the portal to add ANTHROPIC_API_KEY (see Developer Console > Test the AI).', 503);
    const facts = (sid) => { const S = settings(), st = q1('SELECT s.*, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.id=?', sid); if (!st) return null;
      const res = D.classResults(st.class_id, S.term, S.year, S).find((r) => r.id === sid) || {}, subs = (res.subs || []).map((x) => ({ subject: x.subject, final: x.final })).sort((a, b) => b.final - a.final);
      const a = q1("SELECT COUNT(*) AS n, SUM(CASE WHEN status IN ('P','L') THEN 1 ELSE 0 END) AS p FROM attendance WHERE student_id=? AND subject_id=0 AND term=? AND year=?", sid, S.term, S.year);
      return { first: String(st.name).split(' ')[0], name: st.name, class_name: st.class_name, average: res.average ?? null, position: res.position ?? null, class_size: res.class_size ?? null, grade: res.grade ?? null, best: subs.slice(0, 2), weak: subs.slice(-2).reverse(), attendance: a && a.n >= 5 ? Math.round(a.p / a.n * 100) : null, pass_mark: S.pass_mark, term: S.term }; };
    const ruleComment = (f) => { if (f.average === null) return `${f.first} has no complete results for ${f.term} yet.`; const s = []; s.push(f.average >= 70 ? `${f.first} has worked very well this term with an average of ${f.average}%` : f.average >= f.pass_mark ? `${f.first} has made steady progress this term with an average of ${f.average}%` : `${f.first} found this term difficult, with an average of ${f.average}%`);
      if (f.best.length) s[0] += `, doing best in ${f.best.map((x) => x.subject).join(' and ')}.`; else s[0] += '.';
      if (f.weak.length && f.weak[0].final < f.pass_mark + 10) s.push(`More practice is needed in ${f.weak.map((x) => x.subject).join(' and ')}.`);
      if (f.attendance !== null && f.attendance < 85) s.push(`Attendance was ${f.attendance}% and should improve.`); return s.join(' '); };
    const awrap = (fn) => async (req, res) => { try { const out = await fn(req, res); if (out !== undefined) res.json(out); } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); console.error('ai route:', e); res.status(500).json({ error: 'Something went wrong. Please try again.' }); } };
    const AIROLE = need('admin', 'teacher');
    api.post('/ai/comment', AIROLE, awrap(async (req) => {
      cap('ai', 40, 3600e3, req); const sid = +req.body.student_id, f = facts(sid); if (!f) bad('Choose a student.'); if (!canSeeStudent(req.user, sid) && req.user.role !== 'admin') bad('Not allowed.', 403);
      const t = await AI.complete('You write short, kind, honest school report comments for a Ghanaian school. Two or three sentences, plain English, no markdown. Use only the facts given. Do not mention other children. Never invent facts.', `Facts: ${JSON.stringify(f)}\nWrite the comment for ${f.first}.`, 250);
      return { comment: t || ruleComment(f), source: t ? 'ai' : 'rules', note: t ? NOTE : 'Written from the marks and attendance by rules. Switch on the AI for richer comments.', facts: f };
    }));
    api.post('/ai/lesson', AIROLE, awrap(async (req) => {
      cap('ai', 40, 3600e3, req); const b = req.body, topic = text(b.topic, 150), subject = text(b.subject, 80), level = text(b.level, 60), mins = Math.max(20, Math.min(120, Math.round(+b.minutes || 40))); if (topic.length < 3) bad('Enter the topic.');
      const t = await AI.complete('You are an experienced Ghanaian teacher who writes clear lesson plans following the NaCCA curriculum style. Reply in plain text with these headings: Objectives, Prior knowledge, Materials, Introduction, Main activities (with timings), Assessment questions, Plenary, Homework. Keep it practical and short.', `Subject: ${subject || 'General'}\nClass/level: ${level || 'not stated'}\nTopic: ${topic}\nLesson length: ${mins} minutes`, 900);
      if (t) return { plan: t, source: 'ai', note: NOTE };
      return { source: 'rules', note: 'Template only. Switch on the AI for a full plan.', plan: `Objectives\nBy the end of the lesson pupils can explain and apply: ${topic}.\n\nPrior knowledge\nCheck what pupils already know about ${topic} with 3 quick questions.\n\nMaterials\nTextbook, chalkboard / markers, pupils' exercise books.\n\nIntroduction (5 min)\nLink ${topic} to something pupils see every day.\n\nMain activities (${mins - 15} min)\n1. Teacher explains with examples on the board.\n2. Pupils work in pairs on 3 practice problems.\n3. Groups share answers.\n\nAssessment questions\nAsk 3 oral questions and set 5 written questions on ${topic}.\n\nPlenary (5 min)\nSummarise the 3 key points.\n\nHomework\nShort exercise on ${topic}.` };
    }));
    api.post('/ai/quiz', AIROLE, awrap(async (req) => {
      cap('ai', 40, 3600e3, req); const b = req.body, topic = text(b.topic, 150), n = Math.max(1, Math.min(10, Math.round(+b.count || 5))); if (topic.length < 3) bad('Enter the topic.');
      const t = await AI.complete('You write quiz questions for school pupils. Reply with ONLY a JSON array, no other text. Each item: {"q": question, "type": "mcq" or "tf", "options": ["A text","B text","C text","D text"] (mcq only), "answer": "A"|"B"|"C"|"D" for mcq or "True"|"False" for tf, "why": one short sentence}. Questions must be correct and suitable for the stated level.', `Subject: ${text(b.subject, 80) || 'General'}\nLevel: ${text(b.level, 60) || 'not stated'}\nTopic: ${topic}\nNumber of questions: ${n}\nType: ${b.type === 'tf' ? 'true/false' : b.type === 'mixed' ? 'mixed multiple choice and true/false' : 'multiple choice'}`, 1500);
      if (!t) needAI('quiz', bad);
      let arr; try { arr = JSON.parse(t.slice(t.indexOf('['), t.lastIndexOf(']') + 1)); } catch { bad('The AI answer could not be read. Please try again.', 502); }
      const out = (Array.isArray(arr) ? arr : []).slice(0, n).map((x) => ({ q: text(x.q, 300), type: x.type === 'tf' ? 'tf' : 'mcq', options: x.type === 'tf' ? [] : (Array.isArray(x.options) ? x.options : []).slice(0, 4).map((o) => text(o, 150)), answer: text(String(x.answer || ''), 20), why: text(x.why, 200) })).filter((x) => x.q && x.answer);
      if (!out.length) bad('The AI did not return usable questions. Please try again.', 502); return { questions: out, source: 'ai', note: NOTE + ' Check every answer before giving it to pupils.' };
    }));
    api.post('/ai/summarise', need('admin', 'teacher', 'bursar', 'hr', 'examofficer'), awrap(async (req) => {
      cap('ai', 40, 3600e3, req); const tx = String(req.body.text || '').trim().slice(0, 6000); if (tx.length < 80) bad('Paste at least a few sentences to summarise.');
      const t = await AI.complete('You summarise school documents and minutes. Give a short summary (max 6 bullet points, "- " each) then a line "Actions:" listing any actions and who owns them. Use only the text given.', tx, 500);
      if (t) return { summary: t, source: 'ai', note: NOTE };
      const sent = tx.replace(/\s+/g, ' ').match(/[^.!?]+[.!?]/g) || [tx]; return { summary: sent.slice(0, 4).map((x) => '- ' + x.trim()).join('\n'), source: 'rules', note: 'First sentences only. Switch on the AI for a real summary.' };
    }));
    api.get('/ai/insights', need('admin'), awrap(async (req) => {
      cap('ai', 20, 3600e3, req); const S = settings(), cls = [], risk = [], subj = {}; let billed = 0, paid = 0;
      for (const c of q('SELECT id,name FROM classes')) { const res = D.classResults(c.id, S.term, S.year, S), done = res.filter((r) => r.average !== null); if (!done.length) continue;
        cls.push({ class: c.name, students: done.length, average: r1(done.reduce((a, b) => a + b.average, 0) / done.length), pass_rate: Math.round(done.filter((r) => r.result === 'PASS').length / done.length * 100) });
        for (const r of done) { for (const s of r.subs) (subj[s.subject] ||= []).push(s.final); const a = q1("SELECT COUNT(*) AS n, SUM(CASE WHEN status IN ('P','L') THEN 1 ELSE 0 END) AS p FROM attendance WHERE student_id=? AND subject_id=0 AND term=? AND year=?", r.id, S.term, S.year), rate = a.n >= 5 ? a.p / a.n * 100 : null;
          const why = []; if (r.average < S.pass_mark) why.push('below pass mark'); if (rate !== null && rate < 75) why.push(`attendance ${Math.round(rate)}%`); if (why.length) risk.push({ name: r.name, class: c.name, average: r.average, why: why.join(', ') }); } }
      for (const st of q("SELECT * FROM students WHERE status='Active'")) { const f = D.feeRow(st, S.term, S.year); billed += f.net; paid += f.paid; }
      const weak = Object.entries(subj).map(([k, v]) => ({ subject: k, average: r1(v.reduce((a, b) => a + b, 0) / v.length) })).sort((a, b) => a.average - b.average).slice(0, 3);
      const data = { term: S.term, year: S.year, classes: cls, weakest_subjects: weak, students_needing_support: risk.length, fee_collection_percent: billed ? Math.round(paid / billed * 100) : null };
      const bullets = []; if (cls.length) { const low = [...cls].sort((a, b) => a.pass_rate - b.pass_rate)[0]; bullets.push(`${low.class} has the lowest pass rate (${low.pass_rate}%) and an average of ${low.average}.`); } if (weak.length) bullets.push(`Weakest subjects this term: ${weak.map((w) => `${w.subject} (${w.average})`).join(', ')}.`);
      bullets.push(risk.length ? `${risk.length} pupil(s) need support (below the pass mark or poor attendance). See Analytics for names.` : 'No pupil is flagged for support right now.'); if (data.fee_collection_percent !== null) bullets.push(`Fee collection stands at ${data.fee_collection_percent}% of what was billed this term.`);
      const t = await AI.complete('You advise a Ghanaian school head. From the figures given write a short, practical briefing: 3 to 5 sentences, then up to 3 bullet actions starting with "- ". Never name individual pupils. Say these are suggestions for the head to decide.', JSON.stringify(data), 500);
      return { data, bullets, narrative: t || null, source: t ? 'ai' : 'rules', note: t ? NOTE : 'These points come from the school\'s figures. Switch on the AI for a written briefing.', at_risk: risk.sort((a, b) => a.average - b.average).slice(0, 15) };
    }));
  }
  return { mount, pub };
};
