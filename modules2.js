'use strict';
// Second batch of school modules: guardian records, finance ledger & statements, broadcast messages,
// performance/progress, assessment tracker, punctuality, class teachers, dashboard alerts.
module.exports = function mount2(api, X) {
  const { D, bad, wrap, text, req_, need, A, childIds, teacherClassIds, canSeeStudent, audit, today, perm, level } = X;
  const { db, q, q1, run, tx, settings, r1 } = D;

  db.exec(`
CREATE TABLE IF NOT EXISTS guardians (id INTEGER PRIMARY KEY, name TEXT NOT NULL, relationship TEXT, phone TEXT, email TEXT, address TEXT, occupation TEXT, notes TEXT, user_id INTEGER);
CREATE TABLE IF NOT EXISTS guardian_links (guardian_id INTEGER NOT NULL REFERENCES guardians(id) ON DELETE CASCADE, student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  emergency INTEGER DEFAULT 0, pickup INTEGER DEFAULT 0, PRIMARY KEY (guardian_id, student_id));
CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, category TEXT, amount REAL NOT NULL, date TEXT NOT NULL, description TEXT, reference TEXT,
  voided INTEGER DEFAULT 0, void_reason TEXT, by_id INTEGER, created TEXT DEFAULT CURRENT_TIMESTAMP);
`);
  if (!q('PRAGMA table_info(classes)').some((c) => c.name === 'class_teacher_id')) db.exec('ALTER TABLE classes ADD COLUMN class_teacher_id INTEGER');

  const date = (v, label) => { const t = text(v, 10); if (!t) return null; if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) bad(label + ' must be a valid date.'); return t; };
  const flag = (v) => (v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0);
  const amount = (v) => { const n = Number(v); if (!(n > 0) || n > 1e9) bad('Enter an amount greater than zero.'); return Math.round(n * 100) / 100; };

  // ------------------------------------------------------------ guardians
  const guardianRows = (u) => {
    const links = q('SELECT l.*, s.name AS student_name, s.code, c.name AS class_name FROM guardian_links l JOIN students s ON s.id=l.student_id LEFT JOIN classes c ON c.id=s.class_id');
    let rows = q('SELECT * FROM guardians ORDER BY name').map((g) => ({ ...g, children: links.filter((l) => l.guardian_id === g.id) }));
    if (level(u, 'guardians') !== 'manage') rows = rows.filter((g) => g.children.some((c) => canSeeStudent(u, c.student_id)));
    return rows;
  };
  function saveChildren(gid, children) {
    if (!Array.isArray(children)) return;
    run('DELETE FROM guardian_links WHERE guardian_id=?', gid);
    for (const c of children) {
      if (!q1('SELECT id FROM students WHERE id=?', c.student_id)) bad('Choose valid students.');
      run('INSERT OR REPLACE INTO guardian_links (guardian_id,student_id,emergency,pickup) VALUES (?,?,?,?)', gid, c.student_id, flag(c.emergency), flag(c.pickup));
    }
  }
  const gvals = (b) => [req_(b.name, 'Name', 120), text(b.relationship, 40), text(b.phone, 40), text(b.email, 120), text(b.address, 200), text(b.occupation, 80), text(b.notes, 300)];
  api.get('/guardians', perm('guardians'), wrap((req) => guardianRows(req.user)));
  api.post('/guardians', perm('guardians', 'manage'), wrap((req) => tx(() => {
    const id = +run('INSERT INTO guardians (name,relationship,phone,email,address,occupation,notes) VALUES (?,?,?,?,?,?,?)', ...gvals(req.body)).lastInsertRowid;
    saveChildren(id, req.body.children); audit(req.user.id, 'guardian_added', req.body.name, req.ip); return { id };
  })));
  api.put('/guardians/:id', perm('guardians', 'manage'), wrap((req) => tx(() => {
    if (!q1('SELECT id FROM guardians WHERE id=?', req.params.id)) bad('Guardian not found.', 404);
    run('UPDATE guardians SET name=?,relationship=?,phone=?,email=?,address=?,occupation=?,notes=? WHERE id=?', ...gvals(req.body), req.params.id);
    saveChildren(+req.params.id, req.body.children); return { ok: true };
  })));
  api.delete('/guardians/:id', perm('guardians', 'manage'), wrap((req) => { run('DELETE FROM guardians WHERE id=?', req.params.id); audit(req.user.id, 'guardian_deleted', req.params.id, req.ip); return { ok: true }; }));
  // builds guardian records from the guardian name/phone already typed on each student; siblings share one record
  api.post('/guardians/sync', perm('guardians', 'manage'), wrap((req) => tx(() => {
    let created = 0, linked = 0;
    const sts = q("SELECT s.* FROM students s WHERE s.status='Active' AND s.guardian IS NOT NULL AND s.guardian<>'' AND NOT EXISTS (SELECT 1 FROM guardian_links l WHERE l.student_id=s.id)");
    for (const s of sts) {
      let g = q1('SELECT id FROM guardians WHERE lower(name)=lower(?) AND COALESCE(phone,\'\')=COALESCE(?,\'\')', s.guardian, s.contact || '');
      if (!g) { g = { id: +run('INSERT INTO guardians (name,phone,relationship) VALUES (?,?,?)', s.guardian, s.contact || null, 'Guardian').lastInsertRowid }; created++; }
      run('INSERT OR IGNORE INTO guardian_links (guardian_id,student_id) VALUES (?,?)', g.id, s.id); linked++;
    }
    audit(req.user.id, 'guardians_synced', `${created} created`, req.ip); return { created, linked };
  })));

  // ------------------------------------------------------------ finance ledger
  api.get('/ledger', perm('ledger'), wrap((req) => {
    const from = date(req.query.from, 'From') || '0000-01-01', to = date(req.query.to, 'To') || '9999-12-31';
    return q('SELECT l.*, u.name AS by_name FROM ledger l LEFT JOIN users u ON u.id=l.by_id WHERE l.date BETWEEN ? AND ? ORDER BY l.date DESC, l.id DESC LIMIT 1000', from, to);
  }));
  api.post('/ledger', perm('ledger', 'manage'), wrap((req) => {
    const b = req.body; if (!['income', 'expense'].includes(b.kind)) bad('Choose income or expense.');
    const d = date(b.date, 'Date') || today();
    const id = +run('INSERT INTO ledger (kind,category,amount,date,description,reference,by_id) VALUES (?,?,?,?,?,?,?)', b.kind, text(b.category, 60) || 'General', amount(b.amount), d, req_(b.description, 'Description', 200), text(b.reference, 60), req.user.id).lastInsertRowid;
    audit(req.user.id, 'ledger_' + b.kind, `${b.amount} ${b.description}`, req.ip); return { id };
  }));
  api.post('/ledger/:id/void', perm('ledger', 'manage'), wrap((req) => {
    const l = q1('SELECT * FROM ledger WHERE id=?', req.params.id); if (!l) bad('Entry not found.', 404);
    if (l.voided) bad('This entry is already cancelled.');
    run('UPDATE ledger SET voided=1, void_reason=? WHERE id=?', req_(req.body.reason, 'A reason', 200), l.id);
    audit(req.user.id, 'ledger_voided', `#${l.id} ${l.amount}`, req.ip); return { ok: true };
  }));
  api.get('/finance/summary', perm('ledger'), wrap((req) => {
    const S = settings(), from = date(req.query.from, 'From') || S.year.slice(0, 4) + '-01-01', to = date(req.query.to, 'To') || '9999-12-31';
    const fees = q1('SELECT COALESCE(SUM(amount),0) AS t FROM payments WHERE date BETWEEN ? AND ?', from, to).t;
    const rows = q('SELECT kind, category, SUM(amount) AS total FROM ledger WHERE voided=0 AND date BETWEEN ? AND ? GROUP BY kind, category ORDER BY total DESC', from, to);
    const other = rows.filter((r) => r.kind === 'income').reduce((a, r) => a + r.total, 0), exp = rows.filter((r) => r.kind === 'expense').reduce((a, r) => a + r.total, 0);
    const owing = defaulters().reduce((a, r) => a + r.balance, 0);
    return { from, to, fees_collected: r1(fees), other_income: r1(other), expenses: r1(exp), net: r1(fees + other - exp), outstanding_fees: r1(owing), by_category: rows };
  }));
  function defaulters(classId) {
    const S = settings();
    return q("SELECT s.*, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.status='Active'" + (classId ? ' AND s.class_id=' + (+classId) : '') + ' ORDER BY s.name')
      .map((s) => ({ ...D.feeRow(s, S.term, S.year), class_name: s.class_name, guardian: s.guardian, contact: s.contact })).filter((r) => r.balance > 0).sort((a, b) => b.balance - a.balance);
  }
  api.get('/finance/defaulters', perm('ledger'), wrap((req) => defaulters(req.query.class_id)));
  api.get('/finance/statement/:sid', wrap((req) => {
    const sid = +req.params.sid;
    if (!canSeeStudent(req.user, sid) || (req.user.role === 'teacher')) bad('You do not have access to this student.', 403);
    const st = q1('SELECT s.*, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.id=?', sid); if (!st) bad('Student not found.', 404);
    const S = settings(), terms = q('SELECT DISTINCT year, term FROM payments WHERE student_id=? UNION SELECT ?, ?', sid, S.year, S.term).map((r) => ({ ...r, ...D.feeRow(st, r.term, r.year) }));
    const payments = q('SELECT receipt, amount, method, term, year, date, remarks FROM payments WHERE student_id=? ORDER BY date DESC, id DESC', sid);
    return { student: { id: st.id, code: st.code, name: st.name, class_name: st.class_name, guardian: st.guardian }, school: { name: S.school_name, address: S.address, phone: S.phone, currency: S.currency }, terms, payments, printed: today() };
  }));

  api.get('/ledger/export.csv', perm('ledger'), wrap((req, res) => {
    const cell = (v) => { let t = v === null || v === undefined ? '' : String(v); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    const rows = q('SELECT * FROM ledger ORDER BY date, id').map((l) => [l.date, l.kind, l.category, l.amount, l.description, l.reference, l.voided ? 'Cancelled: ' + (l.void_reason || '') : 'Valid']);
    audit(req.user.id, 'export', 'ledger', req.ip);
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="ledger-${today()}.csv"` });
    res.send('\ufeff' + [['Date', 'Type', 'Category', 'Amount', 'Description', 'Reference', 'Status'], ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n');
  }));

  // ------------------------------------------------------------ broadcast & alerts
  const AUD = { all: "SELECT id FROM users WHERE active=1", teachers: "SELECT id FROM users WHERE active=1 AND role='teacher'", parents: "SELECT id FROM users WHERE active=1 AND role='parent'",
    students: "SELECT id FROM users WHERE active=1 AND role='student'", bursars: "SELECT id FROM users WHERE active=1 AND role='bursar'" };
  api.post('/broadcast', perm('comms', 'manage'), wrap((req) => tx(() => {
    const b = req.body, subject = req_(b.subject, 'Subject', 150), body = req_(b.body, 'Message', 2000);
    let ids;
    if (b.audience === 'class') {
      if (!q1('SELECT id FROM classes WHERE id=?', b.class_id)) bad('Choose a class.');
      ids = q("SELECT DISTINCT u.id FROM users u WHERE u.active=1 AND ((u.role='parent' AND u.id IN (SELECT p.user_id FROM parent_links p JOIN students s ON s.id=p.student_id WHERE s.class_id=?)) OR (u.role='student' AND u.student_id IN (SELECT id FROM students WHERE class_id=?)))", b.class_id, b.class_id).map((r) => r.id);
    } else if (AUD[b.audience]) ids = q(AUD[b.audience]).map((r) => r.id);
    else bad('Choose who should receive this.');
    ids = ids.filter((id) => id !== req.user.id);
    if (!ids.length) bad('No active users match that audience.');
    for (const id of ids) run('INSERT INTO messages (from_id,to_id,subject,body) VALUES (?,?,?,?)', req.user.id, id, subject, body);
    return { sent: ids.length };
  })));
  api.get('/alerts', wrap((req) => {
    const out = [], S = settings(), isA = req.user.role === 'admin';
    if (isA || level(req.user, 'ledger') !== 'none') { const d = defaulters(); if (d.length) out.push({ kind: 'fees', text: `${d.length} student(s) owe fees this term`, link: '#/finance' }); }
    if (isA || level(req.user, 'library') !== 'none') { const n = q1('SELECT COUNT(*) AS n FROM loans WHERE returned_on IS NULL AND due_on < ?', today()).n; if (n) out.push({ kind: 'library', text: `${n} overdue library loan(s)`, link: '#/library' }); }
    if (isA || level(req.user, 'inventory') !== 'none') { const n = q1('SELECT COUNT(*) AS n FROM inventory_items WHERE quantity <= min_level AND min_level > 0').n; if (n) out.push({ kind: 'stock', text: `${n} stock item(s) at or below reorder level`, link: '#/inventory' }); }
    if (isA || level(req.user, 'admissions') !== 'none') { const n = q1("SELECT COUNT(*) AS n FROM admissions WHERE status IN ('Applied','Interview')").n; if (n) out.push({ kind: 'admissions', text: `${n} admission application(s) waiting`, link: '#/admissions' }); }
    if (isA) { const n = q1("SELECT COUNT(*) AS n FROM students s WHERE s.status='Active' AND NOT EXISTS (SELECT 1 FROM result_status r WHERE r.student_id=s.id AND r.term=? AND r.year=? AND r.status='Official')", S.term, S.year).n; if (n) out.push({ kind: 'results', text: `${n} student(s) without released results this term`, link: '#/results' }); }
    return out;
  }));

  // ------------------------------------------------------------ performance, assessment tracker, punctuality
  api.get('/progress/:sid', wrap((req) => {
    const sid = +req.params.sid; if (!canSeeStudent(req.user, sid)) bad('You do not have access to this student.', 403);
    const S = settings(), staff = ['admin', 'teacher'].includes(req.user.role);
    const periods = q('SELECT DISTINCT year, term, class_id FROM marks WHERE student_id=? ORDER BY year, term', sid);
    const terms = [];
    for (const p of periods) {
      const rs = q1('SELECT status FROM result_status WHERE student_id=? AND term=? AND year=?', sid, p.term, p.year);
      const official = rs && rs.status === 'Official';
      if (!official && !staff) continue;
      const me = D.classResults(p.class_id, p.term, p.year, S).find((r) => r.id === sid);
      if (!me || me.average === null) continue;
      terms.push({ year: p.year, term: p.term, official: !!official, average: me.average, grade: me.grade, result: me.result, position: me.position, class_size: me.class_size, subjects: me.subs.map((x) => ({ subject: x.subject, pct: x.pct, grade: x.grade })) });
    }
    const st = q1('SELECT id, name, code FROM students WHERE id=?', sid); return { student: st, terms };
  }));
  api.get('/performance', need('admin', 'teacher'), wrap((req) => {
    const S = settings(); let ids = teacherClassIds(req.user);
    if (req.user.role === 'admin') ids = q('SELECT id FROM classes ORDER BY name').map((c) => c.id);
    return ids.map((cid) => {
      const rows = D.classResults(cid, S.term, S.year, S).filter((r) => r.average !== null), c = q1('SELECT name FROM classes WHERE id=?', cid);
      const total = q1("SELECT COUNT(*) AS n FROM students WHERE class_id=? AND status='Active'", cid).n;
      const sorted = [...rows].sort((a, b) => b.average - a.average);
      return { class_id: cid, class_name: c.name, students: total, with_results: rows.length, average: rows.length ? r1(rows.reduce((a, r) => a + r.average, 0) / rows.length) : null,
        pass_rate: rows.length ? Math.round(rows.filter((r) => r.result === 'PASS').length / rows.length * 100) : null,
        top: sorted.slice(0, 3).map((r) => ({ name: r.name, average: r.average })), needs_support: sorted.slice(-3).filter((r) => r.result === 'FAIL').map((r) => ({ name: r.name, average: r.average })) };
    });
  }));
  api.get('/assessment/progress', need('admin', 'examofficer'), wrap(() => {
    const S = settings();
    return q('SELECT a.class_id, a.subject_id, c.name AS class_name, s.name AS subject_name, u.name AS teacher_name FROM assignments a JOIN classes c ON c.id=a.class_id JOIN subjects s ON s.id=a.subject_id JOIN users u ON u.id=a.teacher_id WHERE a.active=1 ORDER BY c.name, s.name').map((a) => {
      const total = q1("SELECT COUNT(*) AS n FROM students WHERE class_id=? AND status='Active'", a.class_id).n;
      const marks = q('SELECT m.* FROM marks m JOIN students st ON st.id=m.student_id WHERE m.class_id=? AND m.subject_id=? AND m.term=? AND m.year=? AND st.status=\'Active\'', a.class_id, a.subject_id, S.term, S.year);
      const done = marks.filter((m) => D.calc(m, S).complete).length;
      return { ...a, students: total, complete: done, percent: total ? Math.round(done / total * 100) : 0 };
    });
  }));
  api.get('/punctuality', need('admin', 'teacher'), wrap((req) => {
    const S = settings(), from = date(req.query.from, 'From') || '0000-01-01', to = date(req.query.to, 'To') || '9999-12-31';
    const cid = req.query.class_id ? +req.query.class_id : null;
    if (req.user.role === 'teacher' && (!cid || !teacherClassIds(req.user).includes(cid))) bad('Choose one of your classes.', 403);
    const rows = q(`SELECT s.id, s.code, s.name, c.name AS class_name, SUM(a.status='P') AS present, SUM(a.status='L') AS late, SUM(a.status='A') AS absent, COUNT(a.id) AS sessions
      FROM students s LEFT JOIN classes c ON c.id=s.class_id JOIN attendance a ON a.student_id=s.id AND a.date BETWEEN ? AND ? AND a.term=? AND a.year=?
      WHERE s.status='Active'` + (cid ? ' AND s.class_id=' + cid : '') + ' GROUP BY s.id ORDER BY late DESC, absent DESC, s.name', from, to, S.term, S.year);
    return rows.map((r) => ({ ...r, attendance_rate: r.sessions ? Math.round((r.present + r.late) / r.sessions * 100) : null, late_rate: r.sessions ? Math.round(r.late / r.sessions * 100) : null }));
  }));

  // ------------------------------------------------------------ class teachers
  api.get('/class-teachers', perm('academic'), wrap(() => q("SELECT c.id, c.name, c.class_teacher_id, u.name AS teacher_name FROM classes c LEFT JOIN users u ON u.id=c.class_teacher_id ORDER BY c.name")));
  api.put('/class-teachers/:id', perm('academic', 'manage'), wrap((req) => {
    if (!q1('SELECT id FROM classes WHERE id=?', req.params.id)) bad('Class not found.', 404);
    const t = req.body.teacher_id || null; if (t && !q1("SELECT id FROM users WHERE id=? AND role='teacher'", t)) bad('Choose a valid teacher.');
    run('UPDATE classes SET class_teacher_id=? WHERE id=?', t, req.params.id); audit(req.user.id, 'class_teacher_set', `${req.params.id}`, req.ip); return { ok: true };
  }));
};
