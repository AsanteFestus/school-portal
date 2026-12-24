'use strict';
// v3.9: Alumni, Class Fees (daily / weekly / monthly / termly) and Delete routes for everything the school can add.
const express = require('express');
module.exports = function init() {
  const D = require('./db');
  const { db, q, q1, run, tx, settings } = D;
  const r2 = (n) => Math.round(n * 100) / 100;
  db.exec(`
CREATE TABLE IF NOT EXISTS alumni (id INTEGER PRIMARY KEY, student_id INTEGER, code TEXT, name TEXT NOT NULL, gender TEXT, dob TEXT, guardian TEXT, contact TEXT, last_class TEXT, grad_year TEXT, final_average REAL, phone TEXT, email TEXT, occupation TEXT, further_study TEXT, notes TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP, by_id INTEGER);
CREATE UNIQUE INDEX IF NOT EXISTS ux_alumni_student ON alumni (student_id) WHERE student_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS classfee_items (id INTEGER PRIMARY KEY, class_id INTEGER, name TEXT NOT NULL, amount REAL NOT NULL, frequency TEXT NOT NULL, active INTEGER DEFAULT 1, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS classfee_charges (id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE, item_id INTEGER, period TEXT NOT NULL, label TEXT, amount REAL NOT NULL, term TEXT, year TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP, by_id INTEGER);
CREATE UNIQUE INDEX IF NOT EXISTS ux_cfc ON classfee_charges (student_id, item_id, period) WHERE item_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS classfee_payments (id INTEGER PRIMARY KEY, receipt TEXT UNIQUE, student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE, amount REAL NOT NULL, method TEXT, term TEXT, year TEXT, date TEXT, received_by INTEGER, remarks TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
`);
  const FREQ = ['Daily', 'Weekly', 'Monthly', 'Termly'];
  const ymd = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(new Date(s + 'T00:00:00Z')) ? s : null);
  const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const mondayOf = (s) => { const d = new Date(s + 'T00:00:00Z'), w = (d.getUTCDay() + 6) % 7; return addDays(s, -w); };
  const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const periodOf = (freq, date, S) => {
    if (freq === 'Daily') return { key: date, label: `${DAY[new Date(date + 'T00:00:00Z').getUTCDay()]} ${date}` };
    if (freq === 'Weekly') { const m = mondayOf(date); return { key: 'W' + m, label: 'Week of ' + m }; }
    if (freq === 'Monthly') return { key: 'M' + date.slice(0, 7), label: `${MON[+date.slice(5, 7) - 1]} ${date.slice(0, 4)}` };
    return { key: `T${S.year}-${S.term}`, label: `${S.term} ${S.year}` };
  };

  // Called whenever a student becomes a graduate: keeps their details in the Alumni list.
  function alumniAdd(sid, lastClass, year, byId) {
    const s = q1('SELECT s.*, c.name AS cname FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.id=?', sid); if (!s) return;
    let avg = null; try { const S = settings(), res = D.classResults(s.class_id, S.term, S.year, S).find((r) => r.id === sid); if (res && res.average !== null) avg = res.average; } catch { /* optional */ }
    run('INSERT INTO alumni (student_id,code,name,gender,dob,guardian,contact,last_class,grad_year,final_average,phone,by_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(student_id) WHERE student_id IS NOT NULL DO NOTHING',
      sid, s.code, s.name, s.gender, s.dob, s.guardian, s.contact, lastClass || s.cname || '', String(year || settings().year), avg, s.contact, byId || null);
  }
  D.alumniAdd = alumniAdd;
  // Students already marked Graduated before this version are brought across once.
  for (const s of q("SELECT id FROM students WHERE status='Graduated'")) alumniAdd(s.id, null, null, null);

  function mount(api, X) {
    const { bad, wrap, text, need, audit, today, childIds, canSeeStudent } = X;
    const ADM = need('admin'), FIN = need('admin', 'bursar');
    const num = (v) => Number(v), clean = (v, n) => text(v, n);

    // ------------------------------------------------ Alumni
    api.get('/alumni', ADM, wrap((req) => {
      const w = [], a = []; if (req.query.year) { w.push('grad_year=?'); a.push(String(req.query.year)); }
      if (req.query.q) { w.push('(name LIKE ? OR code LIKE ? OR occupation LIKE ?)'); const k = '%' + String(req.query.q).slice(0, 40) + '%'; a.push(k, k, k); }
      return { years: q('SELECT DISTINCT grad_year FROM alumni ORDER BY grad_year DESC').map((r) => r.grad_year), rows: q('SELECT * FROM alumni' + (w.length ? ' WHERE ' + w.join(' AND ') : '') + ' ORDER BY grad_year DESC, name LIMIT 1000', ...a) };
    }));
    api.post('/alumni', ADM, wrap((req) => {
      const b = req.body, name = clean(b.name, 100); if (!name) bad('Enter the name.');
      const id = +run('INSERT INTO alumni (name,gender,dob,guardian,contact,last_class,grad_year,phone,email,occupation,further_study,notes,by_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)', name, ['Male', 'Female'].includes(b.gender) ? b.gender : null, ymd(b.dob), clean(b.guardian, 100), clean(b.contact, 30), clean(b.last_class, 40), clean(b.grad_year, 9) || settings().year, clean(b.phone, 30), clean(b.email, 100), clean(b.occupation, 100), clean(b.further_study, 120), clean(b.notes, 300), req.user.id).lastInsertRowid;
      audit(req.user.id, 'alumni_added', name, req.ip); return { id };
    }));
    api.put('/alumni/:id', ADM, wrap((req) => {
      const a = q1('SELECT * FROM alumni WHERE id=?', +req.params.id); if (!a) bad('Not found.', 404); const b = req.body;
      run('UPDATE alumni SET name=?,phone=?,email=?,occupation=?,further_study=?,grad_year=?,notes=? WHERE id=?', clean(b.name, 100) || a.name, clean(b.phone, 30), clean(b.email, 100), clean(b.occupation, 100), clean(b.further_study, 120), clean(b.grad_year, 9) || a.grad_year, clean(b.notes, 300), a.id); return { ok: true };
    }));
    api.delete('/alumni/:id', ADM, wrap((req) => { const a = q1('SELECT * FROM alumni WHERE id=?', +req.params.id); if (!a) bad('Not found.', 404); run('DELETE FROM alumni WHERE id=?', a.id); audit(req.user.id, 'alumni_deleted', a.name, req.ip); return { ok: true }; }));

    // ------------------------------------------------ Class fees
    const STU = 'SELECT s.id,s.code,s.name,s.class_id,c.name AS class_name FROM students s LEFT JOIN classes c ON c.id=s.class_id';
    const row = (s) => { const ch = q1('SELECT COALESCE(SUM(amount),0) AS n FROM classfee_charges WHERE student_id=?', s.id).n, pd = q1('SELECT COALESCE(SUM(amount),0) AS n FROM classfee_payments WHERE student_id=?', s.id).n; return { ...s, charged: r2(ch), paid: r2(pd), balance: r2(ch - pd) }; };
    const items = () => q('SELECT i.*, c.name AS class_name FROM classfee_items i LEFT JOIN classes c ON c.id=i.class_id ORDER BY i.active DESC, i.id');
    api.get('/classfees', wrap((req) => {
      const u = req.user, S = settings();
      if (['admin', 'bursar'].includes(u.role)) { const rows = q(STU + " WHERE s.status='Active' ORDER BY s.name").map(row); return { staff: true, term: S.term, year: S.year, items: items(), rows, totals: { charged: r2(rows.reduce((a, r) => a + r.charged, 0)), paid: r2(rows.reduce((a, r) => a + r.paid, 0)), outstanding: r2(rows.reduce((a, r) => a + Math.max(r.balance, 0), 0)) } }; }
      if (u.role === 'parent' || u.role === 'student') return { staff: false, term: S.term, year: S.year, rows: childIds(u).map((id) => q1(STU + ' WHERE s.id=?', id)).filter(Boolean).map(row) };
      bad('Not allowed.', 403);
    }));
    const itemBody = (b) => { const name = clean(b.name, 80); if (!name) bad('Give the fee a name, for example "Extra classes".'); const amount = num(b.amount); if (!(amount > 0)) bad('Enter an amount greater than zero.');
      const freq = FREQ.includes(b.frequency) ? b.frequency : null; if (!freq) bad('Choose how often it is charged: daily, weekly, monthly or termly.');
      const cid = b.class_id ? +b.class_id : null; if (cid && !q1('SELECT id FROM classes WHERE id=?', cid)) bad('Choose a class or all classes.'); return { name, amount: r2(amount), freq, cid }; };
    api.post('/classfees/items', FIN, wrap((req) => { const v = itemBody(req.body); const id = +run('INSERT INTO classfee_items (class_id,name,amount,frequency) VALUES (?,?,?,?)', v.cid, v.name, v.amount, v.freq).lastInsertRowid; audit(req.user.id, 'classfee_item_added', `${v.name} ${v.amount} ${v.freq}`, req.ip); return { id }; }));
    api.put('/classfees/items/:id', FIN, wrap((req) => { const it = q1('SELECT * FROM classfee_items WHERE id=?', +req.params.id); if (!it) bad('Not found.', 404); const v = itemBody({ ...it, ...req.body, frequency: req.body.frequency || it.frequency });
      run('UPDATE classfee_items SET class_id=?,name=?,amount=?,frequency=?,active=? WHERE id=?', v.cid, v.name, v.amount, v.freq, req.body.active === 0 || req.body.active === false ? 0 : 1, it.id); return { ok: true }; }));
    api.delete('/classfees/items/:id', FIN, wrap((req) => { const it = q1('SELECT * FROM classfee_items WHERE id=?', +req.params.id); if (!it) bad('Not found.', 404);
      if (q1('SELECT 1 AS x FROM classfee_charges WHERE item_id=?', it.id)) bad('This fee has already been charged to students. Switch it off instead (Edit, then untick Active), or delete its charges first.', 409);
      run('DELETE FROM classfee_items WHERE id=?', it.id); audit(req.user.id, 'classfee_item_deleted', it.name, req.ip); return { ok: true }; }));
    api.post('/classfees/bill', FIN, wrap((req) => tx(() => {
      const S = settings(), b = req.body, it = q1('SELECT * FROM classfee_items WHERE id=? AND active=1', +b.item_id); if (!it) bad('Choose a fee to charge.');
      const from = ymd(b.date) || today(), to = it.frequency === 'Daily' && ymd(b.to_date) ? ymd(b.to_date) : from; if (to < from) bad('The last day cannot be before the first day.');
      const dates = []; if (it.frequency === 'Daily') { for (let d = from, n = 0; d <= to && n < 70; d = addDays(d, 1), n++) { const wd = new Date(d + 'T00:00:00Z').getUTCDay(); if (wd !== 0 && wd !== 6) dates.push(d); } if (!dates.length) bad('No school days (Monday to Friday) in those dates.'); } else dates.push(from);
      const studs = q("SELECT id FROM students WHERE status='Active'" + (it.class_id ? ' AND class_id=?' : ''), ...(it.class_id ? [it.class_id] : []));
      if (!studs.length) bad('There are no active students in that class.');
      let n = 0, skipped = 0;
      for (const d of dates) { const p = periodOf(it.frequency, d, S); for (const s of studs) { const r = run('INSERT INTO classfee_charges (student_id,item_id,period,label,amount,term,year,by_id) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING', s.id, it.id, p.key, `${it.name} (${p.label})`, it.amount, S.term, S.year, req.user.id); if (r.changes) n++; else skipped++; } }
      audit(req.user.id, 'classfee_billed', `${it.name}: ${n} charges, ${skipped} already existed`, req.ip); return { billed: n, skipped, periods: dates.length };
    })));
    api.post('/classfees/charge', FIN, wrap((req) => { const S = settings(), amt = num(req.body.amount); if (!(amt > 0)) bad('Amount must be greater than zero.'); if (!q1('SELECT id FROM students WHERE id=?', +req.body.student_id)) bad('Choose a student.');
      run('INSERT INTO classfee_charges (student_id,item_id,period,label,amount,term,year,by_id) VALUES (?,?,?,?,?,?,?,?)', +req.body.student_id, null, 'X' + Date.now(), clean(req.body.description, 120) || 'Class fee', r2(amt), S.term, S.year, req.user.id); return { ok: true }; }));
    api.post('/classfees/payments', FIN, wrap((req) => {
      const S = settings(), amt = num(req.body.amount); if (!(amt > 0)) bad('Amount must be greater than zero.'); if (!q1('SELECT id FROM students WHERE id=?', +req.body.student_id)) bad('Choose a student.');
      const method = ['Cash', 'Mobile Money', 'Bank Transfer'].includes(req.body.method) ? req.body.method : 'Cash';
      const id = tx(() => { const pid = +run('INSERT INTO classfee_payments (student_id,amount,method,term,year,date,received_by,remarks) VALUES (?,?,?,?,?,?,?,?)', +req.body.student_id, r2(amt), method, S.term, S.year, ymd(req.body.date) || today(), req.user.id, clean(req.body.remarks, 200)).lastInsertRowid; run('UPDATE classfee_payments SET receipt=? WHERE id=?', `${S.prefix}-CLS-${String(pid).padStart(6, '0')}`, pid); return pid; });
      audit(req.user.id, 'classfee_payment', `#${id} ${amt}`, req.ip); return { id };
    }));
    api.get('/classfees/student/:id', wrap((req) => {
      const sid = +req.params.id; if (!canSeeStudent(req.user, sid) || !['admin', 'bursar', 'parent', 'student'].includes(req.user.role)) bad('Not allowed.', 403);
      const st = q1(STU + ' WHERE s.id=?', sid); if (!st) bad('Student not found.', 404);
      return { ...row(st), charges: q('SELECT * FROM classfee_charges WHERE student_id=? ORDER BY id DESC LIMIT 200', sid), payments: q('SELECT p.*, u.name AS received_name FROM classfee_payments p LEFT JOIN users u ON u.id=p.received_by WHERE p.student_id=? ORDER BY p.id DESC LIMIT 200', sid) };
    }));
    api.get('/classfees/receipt/:id', wrap((req) => {
      const p = q1('SELECT * FROM classfee_payments WHERE id=?', +req.params.id); if (!p) bad('Receipt not found.', 404);
      if (!canSeeStudent(req.user, p.student_id) || !['admin', 'bursar', 'parent', 'student'].includes(req.user.role)) bad('Not allowed.', 403);
      const S = settings(), st = q1(STU + ' WHERE s.id=?', p.student_id);
      const charged = q1('SELECT COALESCE(SUM(amount),0) AS n FROM classfee_charges WHERE student_id=?', p.student_id).n, paid = q1('SELECT COALESCE(SUM(amount),0) AS n FROM classfee_payments WHERE student_id=? AND id<=?', p.student_id, p.id).n;
      return { title: 'CLASS FEE RECEIPT', school: { name: S.school_name, motto: S.motto, address: S.address, phone: S.phone, email: S.email }, receipt: p.receipt, date: p.date, method: p.method, amount: p.amount, remarks: p.remarks, term: p.term, year: p.year,
        student: { name: st.name, code: st.code, class_name: st.class_name }, total_due: r2(charged), paid_to_date: r2(paid), balance: r2(charged - paid), received_by: (q1('SELECT name FROM users WHERE id=?', p.received_by) || {}).name || '' };
    }));
    api.delete('/classfees/charges/:id', FIN, wrap((req) => { const c = q1('SELECT * FROM classfee_charges WHERE id=?', +req.params.id); if (!c) bad('Not found.', 404); run('DELETE FROM classfee_charges WHERE id=?', c.id); audit(req.user.id, 'classfee_charge_deleted', `${c.label} ${c.amount} student ${c.student_id}`, req.ip); return { ok: true }; }));
    api.delete('/classfees/payments/:id', ADM, wrap((req) => { const p = q1('SELECT * FROM classfee_payments WHERE id=?', +req.params.id); if (!p) bad('Not found.', 404); run('DELETE FROM classfee_payments WHERE id=?', p.id); audit(req.user.id, 'classfee_payment_deleted', `${p.receipt} ${p.amount} student ${p.student_id}`, req.ip); return { ok: true }; }));

    // ------------------------------------------------ Delete routes for everything the school can add
    const FK = 'This record is used by other records, so it cannot be deleted. Mark it as inactive instead, or delete the linked records first.';
    const safe = (fn) => { try { return fn(); } catch (e) { if (e && e.status) throw e; if (/constraint/i.test(String(e && e.message))) bad(FK, 409); throw e; } };
    const del = (path, mw, table, label, check) => api.delete(path, ...mw, wrap((req) => {
      const r = q1(`SELECT * FROM ${table} WHERE id=?`, +req.params.id); if (!r) bad('Not found.', 404); if (check) check(r, req);
      safe(() => run(`DELETE FROM ${table} WHERE id=?`, r.id)); audit(req.user.id, label + '_deleted', String(r.name || r.title || r.number || r.id), req.ip); return { ok: true };
    }));
    del('/classes/:id', [ADM], 'classes', 'class', (c) => { if (q1('SELECT 1 AS x FROM students WHERE class_id=?', c.id)) bad('This class still has students (including past ones). Move them to another class first.', 409); });
    del('/subjects/:id', [ADM], 'subjects', 'subject', (s) => { if (q1('SELECT 1 AS x FROM marks WHERE subject_id=?', s.id)) bad('Marks have been recorded for this subject, so it cannot be deleted.', 409); run('DELETE FROM assignments WHERE subject_id=?', s.id); });
    del('/ledger/:id', [FIN], 'ledger', 'ledger', (l) => { if (!l.voided) bad('Cancel the entry first (so the accounts keep a record), then it can be deleted.', 409); });
    del('/visitors/:id', [FIN], 'visitors', 'visitor');
    del('/staff/:id', [need('admin', 'hr')], 'staff', 'staff', (s) => { if (s.user_id && q1("SELECT 1 AS x FROM users WHERE id=? AND active=1", s.user_id)) { /* allowed: login stays */ } });
    del('/certificates/:id', [ADM], 'certificates', 'certificate');
    del('/inventory/assets/:id', [ADM], 'assets', 'asset');
    del('/clubs/:id', [ADM], 'clubs', 'club');
    del('/admissions/:id', [ADM], 'admissions', 'admission');
    del('/canteen/payments/:id', [ADM], 'canteen_payments', 'canteen_payment');
    del('/canteen/charges/:id', [FIN], 'canteen_charges', 'canteen_charge');
    api.delete('/leave/:id', wrap((req) => { const l = q1('SELECT * FROM staff_leave WHERE id=?', +req.params.id); if (!l) bad('Not found.', 404); const u = req.user; if (!(u.role === 'admin' || (l.user_id === u.id && l.status === 'Pending'))) bad('You can only cancel your own leave while it is still waiting.', 403); run('DELETE FROM staff_leave WHERE id=?', l.id); audit(u.id, 'leave_deleted', String(l.id), req.ip); return { ok: true }; }));
    api.delete('/exeat/:id', need('admin', 'teacher', 'parent'), wrap((req) => { const x = q1('SELECT * FROM exeat WHERE id=?', +req.params.id); if (!x) bad('Not found.', 404); const u = req.user; if (!(u.role === 'admin' || (x.requested_by === u.id && x.status === 'Pending'))) bad('You can only cancel your own request while it is still waiting.', 403); run('DELETE FROM exeat WHERE id=?', x.id); audit(u.id, 'exeat_deleted', String(x.id), req.ip); return { ok: true }; }));
    api.delete('/payments/:id', ADM, wrap((req) => { const p = q1('SELECT * FROM payments WHERE id=?', +req.params.id); if (!p) bad('Not found.', 404); safe(() => run('DELETE FROM payments WHERE id=?', p.id)); audit(req.user.id, 'payment_deleted', `${p.receipt} ${p.amount} student ${p.student_id}`, req.ip); return { ok: true }; }));
    api.delete('/students/:id', ADM, wrap((req) => {
      const s = q1('SELECT * FROM students WHERE id=?', +req.params.id); if (!s) bad('Not found.', 404);
      for (const [t, w] of [['payments', 'fee payments'], ['marks', 'marks'], ['canteen_payments', 'canteen payments'], ['classfee_payments', 'class fee payments']]) if (q1(`SELECT 1 AS x FROM ${t} WHERE student_id=?`, s.id)) bad(`This student has ${w} on record, so deleting would destroy school records. Set the student's status to Left instead.`, 409);
      safe(() => tx(() => { run('DELETE FROM students WHERE id=?', s.id); })); audit(req.user.id, 'student_deleted', `${s.code} ${s.name}`, req.ip); return { ok: true };
    }));
    api.delete('/users/:id', ADM, wrap((req) => {
      const u = q1('SELECT * FROM users WHERE id=?', +req.params.id); if (!u || u.role === 'developer') bad('Not found.', 404); if (u.id === req.user.id) bad('You cannot delete your own account.', 409);
      if (u.role === 'admin' && q1("SELECT COUNT(*) AS n FROM users WHERE role='admin' AND active=1 AND id<>?", u.id).n < 1) bad('This is the last administrator. Create another one first.', 409);
      safe(() => tx(() => { run('DELETE FROM assignments WHERE teacher_id=?', u.id); run('DELETE FROM users WHERE id=?', u.id); })); audit(req.user.id, 'user_deleted', `${u.username} (${u.role})`, req.ip); return { ok: true };
    }));
  }
  return { mount };
};
