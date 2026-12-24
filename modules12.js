'use strict';
// v3.8: student document vault, advanced analytics, custom report builder.
const express = require('express');
module.exports = function init() {
  const D = require('./db');
  const { db, q, q1, run, settings, classResults, feeRow, calc, r1 } = D;
  db.exec(`CREATE TABLE IF NOT EXISTS student_docs (id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE, title TEXT NOT NULL, kind TEXT, name TEXT, size INTEGER, data BLOB NOT NULL, shared INTEGER DEFAULT 0, by_id INTEGER, created TEXT DEFAULT CURRENT_TIMESTAMP);`);
  const DOC_KINDS = ['Birth certificate', 'Previous school report', 'Transfer letter', 'Medical document', 'Passport photo', 'Consent form', 'Other'];
  const magic = (b) => { if (!b || b.length < 8) return null; const h = b.slice(0, 8).toString('latin1'); if (h.startsWith('%PDF')) return 'application/pdf'; if (b[0] === 0x89 && h.slice(1, 4) === 'PNG') return 'image/png'; if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg'; return null; };

  function mount(api, X) {
    const { bad, wrap, text, need, childIds, canSeeStudent, audit, teacherClassIds } = X;
    const classTeacherOfStudent = (u, sid) => !!q1('SELECT 1 AS x FROM students s JOIN classes c ON c.id=s.class_id WHERE s.id=? AND c.class_teacher_id=?', sid, u.id);
    const canManage = (u, sid) => u.role === 'admin' || (u.role === 'teacher' && classTeacherOfStudent(u, sid));
    // ---------------- documents
    api.get('/student-docs/kinds', wrap(() => DOC_KINDS));
    api.get('/student-docs', wrap((req) => {
      const sid = +req.query.student_id, u = req.user; if (!sid || !q1('SELECT id FROM students WHERE id=?', sid)) bad('Choose a student.');
      if (!canSeeStudent(u, sid) && !canManage(u, sid)) bad('You do not have access to this student.', 403);
      const base = 'SELECT d.id,d.student_id,d.title,d.kind,d.name,d.size,d.shared,d.created,x.name AS by_name FROM student_docs d LEFT JOIN users x ON x.id=d.by_id WHERE d.student_id=?';
      return canManage(u, sid) ? q(base + ' ORDER BY d.id DESC', sid) : q(base + ' AND d.shared=1 ORDER BY d.id DESC', sid);
    }));
    api.post('/student-docs', express.raw({ type: () => true, limit: '6mb' }), wrap((req) => {
      const u = req.user, sid = +req.query.student_id; if (!sid || !q1('SELECT id FROM students WHERE id=?', sid)) bad('Choose a student.');
      const mine = u.role === 'parent' && childIds(u).includes(sid); if (!canManage(u, sid) && !mine) bad('You cannot add documents for this student.', 403);
      const mime = magic(req.body); if (!Buffer.isBuffer(req.body) || !mime) bad('Upload a PDF, PNG or JPG file (up to 6 MB).');
      const title = text(decodeURIComponent(String(req.headers['x-title'] || '')), 120) || 'Document', kind = DOC_KINDS.includes(req.query.kind) ? req.query.kind : 'Other', shared = mine || req.query.shared === '1' ? 1 : 0;
      let name = 'file'; try { name = decodeURIComponent(String(req.headers['x-filename'] || 'file')).replace(/[^\w.\- ()]/g, '_').slice(0, 100); } catch {}
      if (q1('SELECT COUNT(*) AS n FROM student_docs WHERE student_id=?', sid).n >= 40) bad('This student already has 40 documents.');
      const id = +run('INSERT INTO student_docs (student_id,title,kind,name,size,data,shared,by_id) VALUES (?,?,?,?,?,?,?,?)', sid, title, kind, name, req.body.length, req.body, shared, u.id).lastInsertRowid;
      audit(u.id, 'student_doc_added', `student ${sid}: ${title}`, req.ip); return { id };
    }));
    api.get('/student-docs/:id/file', wrap((req, res) => {
      const d = q1('SELECT * FROM student_docs WHERE id=?', +req.params.id); if (!d) bad('Not found.', 404);
      const u = req.user; if (!(canManage(u, d.student_id) || (canSeeStudent(u, d.student_id) && d.shared))) bad('Not found.', 404);
      res.set({ 'Content-Type': magic(d.data) || 'application/octet-stream', 'Content-Disposition': `attachment; filename="${d.name}"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
      audit(u.id, 'student_doc_opened', `doc ${d.id}`, req.ip); res.send(Buffer.from(d.data));
    }));
    api.delete('/student-docs/:id', wrap((req) => { const d = q1('SELECT * FROM student_docs WHERE id=?', +req.params.id); if (!d) bad('Not found.', 404); const u = req.user; if (!(canManage(u, d.student_id) || d.by_id === u.id)) bad('Not allowed.', 403); run('DELETE FROM student_docs WHERE id=?', d.id); audit(u.id, 'student_doc_deleted', d.title, req.ip); return { ok: true }; }));

    // ---------------- analytics
    api.get('/analytics', need('admin', 'examofficer', 'bursar'), wrap((req) => {
      const S = settings(), role = req.user.role, out = { term: S.term, year: S.year, pass_mark: S.pass_mark }, classes = q('SELECT id,name FROM classes ORDER BY id');
      if (role !== 'bursar') {
        const subj = Object.fromEntries(q('SELECT id,name FROM subjects').map((s) => [s.id, s.name])); out.classes = []; out.heat = { subjects: [], rows: [] }; const top = [], risk = []; const gen = {};
        const sset = new Set();
        for (const c of classes) {
          const res = classResults(c.id, S.term, S.year, S), done = res.filter((r) => r.average !== null); if (!res.length) continue;
          const avg = done.length ? r1(done.reduce((a, b) => a + b.average, 0) / done.length) : null, pass = done.length ? r1(done.filter((r) => r.result === 'PASS').length / done.length * 100) : null;
          const att = q1("SELECT COUNT(*) AS n, SUM(CASE WHEN a.status IN ('P','L') THEN 1 ELSE 0 END) AS p FROM attendance a JOIN students s ON s.id=a.student_id WHERE s.class_id=? AND a.subject_id=0 AND a.term=? AND a.year=?", c.id, S.term, S.year);
          out.classes.push({ id: c.id, name: c.name, students: res.length, average: avg, pass_rate: pass, attendance: att.n ? r1(att.p / att.n * 100) : null });
          const per = {}; for (const r of res) for (const s of r.subs) { (per[s.subject_id] ||= []).push(s.final); sset.add(s.subject_id); }
          out.heat.rows.push({ class: c.name, cells: Object.fromEntries(Object.entries(per).map(([k, v]) => [k, r1(v.reduce((a, b) => a + b, 0) / v.length)])) });
          for (const r of done) { top.push({ name: r.name, class: c.name, average: r.average, grade: r.grade }); const g = (q1('SELECT gender FROM students WHERE id=?', r.id) || {}).gender || 'Unknown'; (gen[g] ||= []).push(r.average);
            const a2 = q1("SELECT COUNT(*) AS n, SUM(CASE WHEN status IN ('P','L') THEN 1 ELSE 0 END) AS p FROM attendance WHERE student_id=? AND subject_id=0 AND term=? AND year=?", r.id, S.term, S.year), rate = a2.n >= 5 ? a2.p / a2.n * 100 : null;
            const why = []; if (r.average < S.pass_mark) why.push('below pass mark'); if (rate !== null && rate < 75) why.push('attendance ' + Math.round(rate) + '%'); if (why.length) risk.push({ name: r.name, class: c.name, average: r.average, why: why.join(', ') }); }
        }
        out.heat.subjects = [...sset].map((id) => ({ id, name: subj[id] })); out.top = top.sort((a, b) => b.average - a.average).slice(0, 10); out.risk = risk.sort((a, b) => a.average - b.average).slice(0, 25);
        out.gender = Object.entries(gen).map(([g, v]) => ({ gender: g, students: v.length, average: r1(v.reduce((a, b) => a + b, 0) / v.length) }));
        // trend: average per term over all recorded terms
        const per = {}; for (const m of q('SELECT * FROM marks')) { const c = calc(m, S); if (c.complete) { const k = m.year + ' ' + m.term; (per[k] ||= []).push(c.final); } }
        out.trend = Object.entries(per).sort(([a], [b]) => D.termKey(a.split(' ').slice(1).join(' '), a.split(' ')[0]).localeCompare(D.termKey(b.split(' ').slice(1).join(' '), b.split(' ')[0]))).map(([k, v]) => ({ term: k, average: r1(v.reduce((a, b) => a + b, 0) / v.length), entries: v.length }));
      }
      if (role !== 'examofficer') {
        out.fees = []; for (const c of classes) { const rows = q("SELECT * FROM students WHERE class_id=? AND status='Active'", c.id).map((s) => feeRow(s, S.term, S.year)); if (!rows.length) continue; const billed = rows.reduce((a, b) => a + b.net, 0), paid = rows.reduce((a, b) => a + b.paid, 0), owing = rows.reduce((a, b) => a + Math.max(b.balance, 0), 0);
          out.fees.push({ class: c.name, students: rows.length, billed: r1(billed), paid: r1(paid), owing: r1(owing), rate: billed ? r1(paid / billed * 100) : null }); }
        out.monthly = q("SELECT substr(date,1,7) AS m, SUM(amount) AS total FROM payments GROUP BY 1 ORDER BY 1 DESC LIMIT 12").reverse().map((r) => ({ month: r.m, total: r1(r.total) }));
      }
      return out;
    }));

    // ---------------- custom report builder (only fixed, safe columns can be chosen)
    const cls = (id) => (Number.isInteger(+id) && +id > 0 ? ' AND s.class_id=' + Math.trunc(+id) : '');
    const DS = {
      students: { label: 'Students', roles: ['admin'], cols: [['code', 'Student ID'], ['name', 'Name'], ['gender', 'Gender'], ['class', 'Class'], ['dob', 'Date of birth'], ['guardian', 'Guardian'], ['contact', 'Contact'], ['status', 'Status'], ['admitted', 'Admitted']],
        get: (f) => q(`SELECT s.code,s.name,s.gender,c.name AS class,s.dob,s.guardian,s.contact,s.status,s.admitted FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE 1=1${cls(f.class_id)} ORDER BY s.name`) },
      fees: { label: 'Fees and arrears (this term)', roles: ['admin', 'bursar'], cols: [['code', 'Student ID'], ['name', 'Name'], ['class', 'Class'], ['arrears', 'Arrears brought forward'], ['this_term', 'This term bill'], ['discount', 'Discount'], ['paid', 'Paid this term'], ['balance', 'Total to pay'], ['status', 'Status']],
        get: (f) => q(`SELECT s.* FROM students s WHERE s.status='Active'${cls(f.class_id)} ORDER BY s.name`).map((s) => { const r = feeRow(s, settings().term, settings().year); return { code: s.code, name: s.name, class: (q1('SELECT name FROM classes WHERE id=?', s.class_id) || {}).name, arrears: r.arrears, this_term: r.net, discount: r.discount, paid: r.paid, balance: r.balance, status: r.status }; }) },
      payments: { label: 'Payments received', roles: ['admin', 'bursar'], cols: [['receipt', 'Receipt'], ['date', 'Date'], ['name', 'Student'], ['class', 'Class'], ['amount', 'Amount'], ['method', 'Method'], ['term', 'Term'], ['year', 'Year']],
        get: (f) => q(`SELECT p.receipt,p.date,s.name,c.name AS class,p.amount,p.method,p.term,p.year FROM payments p JOIN students s ON s.id=p.student_id LEFT JOIN classes c ON c.id=s.class_id WHERE 1=1${cls(f.class_id)}${/^\d{4}-\d{2}-\d{2}$/.test(f.from || '') ? " AND p.date>='" + f.from + "'" : ''}${/^\d{4}-\d{2}-\d{2}$/.test(f.to || '') ? " AND p.date<='" + f.to + "'" : ''} ORDER BY p.date DESC`) },
      results: { label: 'Results (this term)', roles: ['admin', 'examofficer'], cols: [['name', 'Student'], ['class', 'Class'], ['subjects', 'Subjects'], ['total', 'Total'], ['average', 'Average'], ['grade', 'Grade'], ['result', 'Pass / Fail'], ['position', 'Position']],
        get: (f) => { const S = settings(), out = []; for (const c of q('SELECT * FROM classes ORDER BY id')) { if (f.class_id && +f.class_id !== c.id) continue; for (const r of classResults(c.id, S.term, S.year, S)) out.push({ name: r.name, class: c.name, subjects: r.subjects, total: r.total, average: r.average, grade: r.grade, result: r.result, position: r.position }); } return out; } },
      attendance: { label: 'Attendance summary (this term)', roles: ['admin', 'examofficer'], cols: [['name', 'Student'], ['class', 'Class'], ['present', 'Present'], ['late', 'Late'], ['absent', 'Absent'], ['rate', 'Attendance %']],
        get: (f) => { const S = settings(); return q(`SELECT s.id,s.name,c.name AS class FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.status='Active'${cls(f.class_id)} ORDER BY s.name`).map((s) => { const a = Object.fromEntries(q('SELECT status,COUNT(*) AS n FROM attendance WHERE student_id=? AND subject_id=0 AND term=? AND year=? GROUP BY status', s.id, S.term, S.year).map((r) => [r.status, r.n])), t = (a.P || 0) + (a.L || 0) + (a.A || 0); return { name: s.name, class: s.class, present: a.P || 0, late: a.L || 0, absent: a.A || 0, rate: t ? r1(((a.P || 0) + (a.L || 0)) / t * 100) : null }; }); } },
      staff: { label: 'Staff', roles: ['admin', 'hr'], cols: [['staff_no', 'Staff no'], ['name', 'Name'], ['kind', 'Type'], ['role_title', 'Title'], ['department', 'Department'], ['phone', 'Phone'], ['status', 'Status'], ['employed_on', 'Employed']],
        get: () => q('SELECT staff_no,name,kind,role_title,department,phone,status,employed_on FROM staff ORDER BY name') },
    };
    api.get('/report-builder', need('admin', 'bursar', 'examofficer', 'hr'), wrap((req) => Object.entries(DS).filter(([, d]) => d.roles.includes(req.user.role)).map(([key, d]) => ({ key, label: d.label, columns: d.cols }))));
    api.post('/report-builder/run', need('admin', 'bursar', 'examofficer', 'hr'), wrap((req) => {
      const b = req.body, d = DS[b.dataset]; if (!d || !d.roles.includes(req.user.role)) bad('Choose a report type.', 403);
      const ids = d.cols.map((c) => c[0]), pick = (Array.isArray(b.columns) ? b.columns : []).filter((c) => ids.includes(c)); if (!pick.length) bad('Choose at least one column.');
      let rows = d.get({ class_id: b.class_id, from: b.from, to: b.to }).slice(0, 5000);
      const sk = ids.includes(b.sort) ? b.sort : null; if (sk) rows = [...rows].sort((x, y) => (typeof x[sk] === 'number' && typeof y[sk] === 'number' ? x[sk] - y[sk] : String(x[sk] ?? '').localeCompare(String(y[sk] ?? '')))) && (b.desc ? rows.reverse() : rows);
      const fq = String(b.search || '').trim().toLowerCase(); if (fq) rows = rows.filter((r) => pick.some((c) => String(r[c] ?? '').toLowerCase().includes(fq)));
      audit(req.user.id, 'report_built', `${b.dataset}: ${rows.length} rows`, req.ip);
      return { label: d.label, columns: d.cols.filter((c) => pick.includes(c[0])), rows: rows.map((r) => Object.fromEntries(pick.map((c) => [c, r[c] ?? '']))) };
    }));
  }
  return { mount };
};
