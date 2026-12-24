'use strict';
// v3.7: payroll (HR + head), certificates with public verification.
const crypto = require('crypto');
module.exports = function init() {
  const D = require('./db');
  const { db, q, q1, run, tx, settings, setSetting, r1 } = D;
  db.exec(`
CREATE TABLE IF NOT EXISTS salary_profiles (staff_id INTEGER PRIMARY KEY REFERENCES staff(id) ON DELETE CASCADE, basic REAL DEFAULT 0, allowance REAL DEFAULT 0, ssnit INTEGER DEFAULT 1, tax REAL DEFAULT 0, other_deduction REAL DEFAULT 0, bank TEXT, account TEXT, updated TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS payroll_runs (id INTEGER PRIMARY KEY, month TEXT UNIQUE NOT NULL, status TEXT DEFAULT 'Draft', created_by INTEGER, approved_by INTEGER, approved_on TEXT, paid_on TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS payslips (id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE, staff_id INTEGER NOT NULL, name TEXT, title TEXT, basic REAL, allowance REAL, gross REAL, ssnit_emp REAL, ssnit_er REAL, tax REAL, other REAL, net REAL, bank TEXT, account TEXT, UNIQUE (run_id, staff_id));
CREATE TABLE IF NOT EXISTS certificates (id INTEGER PRIMARY KEY, number TEXT UNIQUE NOT NULL, code TEXT NOT NULL, kind TEXT NOT NULL, student_id INTEGER NOT NULL REFERENCES students(id), student_name TEXT, class_name TEXT, note TEXT, issued_on TEXT, issued_by INTEGER, revoked INTEGER DEFAULT 0);
`);
  const KINDS = ['Certificate of Completion', 'Certificate of Good Conduct', 'Certificate of Merit', 'Leaving / Transfer Certificate', 'Testimonial'];
  const rates = () => { const p = settings().payroll || {}; return { ssnit_emp: Number.isFinite(+p.ssnit_emp) ? +p.ssnit_emp : 5.5, ssnit_er: Number.isFinite(+p.ssnit_er) ? +p.ssnit_er : 13 }; };
  const money = (v) => { const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > 1e8) throw Object.assign(new Error('Amounts must be numbers of 0 or more.'), { status: 400 }); return Math.round(n * 100) / 100; };
  const calc = (p, R) => { const gross = r1((p.basic || 0) + (p.allowance || 0)), se = p.ssnit ? r1((p.basic || 0) * R.ssnit_emp / 100) : 0, sr = p.ssnit ? r1((p.basic || 0) * R.ssnit_er / 100) : 0;
    return { gross, ssnit_emp: se, ssnit_er: sr, net: r1(gross - se - (p.tax || 0) - (p.other_deduction || 0)) }; };

  const miss = new Map(); // wrong guesses per address, so codes cannot be brute-forced
  function pub(api, X) { // public: anyone can check a certificate number
    api.get('/certificates/verify/:number', X.wrap((req) => {
      const m = miss.get(req.ip) || { n: 0, t: Date.now() }; if (Date.now() - m.t > 900000) { m.n = 0; m.t = Date.now(); } if (m.n >= 15) X.bad('Too many wrong tries. Please wait 15 minutes.', 429);
      const bump = () => { m.n++; miss.set(req.ip, m); };
      const c = q1('SELECT * FROM certificates WHERE number=?', String(req.params.number).toUpperCase().slice(0, 40)), S = settings();
      if (!c || String(req.query.code || '').toUpperCase() !== c.code) { bump(); return { valid: false }; }
      return { valid: !c.revoked, revoked: !!c.revoked, school: S.school_name, number: c.number, kind: c.kind, student: c.student_name, class_name: c.class_name, issued_on: c.issued_on };
    }));
  }
  function mount(api, X) {
    const { bad, wrap, text, need, audit, canSeeStudent, today } = X;
    const PAY = need('admin', 'hr'), ADM = need('admin');
    api.get('/payroll/profiles', PAY, wrap(() => { const R = rates(); return { rates: R, rows: q("SELECT s.id, s.staff_no, s.name, s.role_title, s.kind, p.* FROM staff s LEFT JOIN salary_profiles p ON p.staff_id=s.id WHERE s.status='Active' ORDER BY s.name").map((r) => ({ staff_id: r.id, staff_no: r.staff_no, name: r.name, title: r.role_title || r.kind, basic: r.basic || 0, allowance: r.allowance || 0, ssnit: r.ssnit === null || r.ssnit === undefined ? 1 : r.ssnit, tax: r.tax || 0, other_deduction: r.other_deduction || 0, bank: r.bank || '', account: r.account || '', set: r.updated !== null && r.updated !== undefined, ...calc({ basic: r.basic || 0, allowance: r.allowance || 0, ssnit: r.ssnit === null || r.ssnit === undefined ? 1 : r.ssnit, tax: r.tax || 0, other_deduction: r.other_deduction || 0 }, R) })) }; }));
    api.put('/payroll/profiles/:id', PAY, wrap((req) => {
      const id = +req.params.id, b = req.body; if (!q1('SELECT id FROM staff WHERE id=?', id)) bad('Staff member not found.', 404);
      run(`INSERT INTO salary_profiles (staff_id,basic,allowance,ssnit,tax,other_deduction,bank,account,updated) VALUES (?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
        ON CONFLICT(staff_id) DO UPDATE SET basic=excluded.basic,allowance=excluded.allowance,ssnit=excluded.ssnit,tax=excluded.tax,other_deduction=excluded.other_deduction,bank=excluded.bank,account=excluded.account,updated=CURRENT_TIMESTAMP`,
        id, money(b.basic || 0), money(b.allowance || 0), b.ssnit === false || b.ssnit === 0 || b.ssnit === '0' ? 0 : 1, money(b.tax || 0), money(b.other_deduction || 0), text(b.bank, 60) || '', text(b.account, 40) || '');
      audit(req.user.id, 'salary_profile', 'staff ' + id, req.ip); return { ok: true };
    }));
    api.put('/payroll/rates', ADM, wrap((req) => { const e = +req.body.ssnit_emp, r = +req.body.ssnit_er; if (!(e >= 0 && e <= 30 && r >= 0 && r <= 30)) bad('Rates must be between 0 and 30 percent.'); setSetting('payroll', { ssnit_emp: e, ssnit_er: r }); audit(req.user.id, 'payroll_rates', `${e}/${r}`, req.ip); return rates(); }));
    api.get('/payroll/runs', PAY, wrap(() => q('SELECT r.*, (SELECT COUNT(*) FROM payslips WHERE run_id=r.id) AS staff, (SELECT COALESCE(SUM(net),0) FROM payslips WHERE run_id=r.id) AS net_total, (SELECT COALESCE(SUM(gross),0) FROM payslips WHERE run_id=r.id) AS gross_total FROM payroll_runs r ORDER BY month DESC')));
    api.post('/payroll/runs', PAY, wrap((req) => {
      const month = String(req.body.month || ''); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) bad('Choose a month.');
      if (q1('SELECT id FROM payroll_runs WHERE month=?', month)) bad('A payroll for that month already exists.', 409);
      const R = rates(), rows = q("SELECT s.id, s.name, s.role_title, s.kind, p.* FROM staff s JOIN salary_profiles p ON p.staff_id=s.id WHERE s.status='Active' AND p.basic>0");
      if (!rows.length) bad('Set a basic salary for at least one staff member first.');
      const id = tx(() => { const rid = +run('INSERT INTO payroll_runs (month,created_by) VALUES (?,?)', month, req.user.id).lastInsertRowid;
        for (const p of rows) { const c = calc(p, R); run('INSERT INTO payslips (run_id,staff_id,name,title,basic,allowance,gross,ssnit_emp,ssnit_er,tax,other,net,bank,account) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)', rid, p.id, p.name, p.role_title || p.kind, p.basic, p.allowance, c.gross, c.ssnit_emp, c.ssnit_er, p.tax, p.other_deduction, c.net, p.bank, p.account); }
        return rid; });
      audit(req.user.id, 'payroll_created', month, req.ip); return { id, staff: rows.length };
    }));
    api.get('/payroll/runs/:id', PAY, wrap((req) => { const r = q1('SELECT * FROM payroll_runs WHERE id=?', +req.params.id); if (!r) bad('Not found.', 404); return { run: r, slips: q('SELECT * FROM payslips WHERE run_id=? ORDER BY name', r.id) }; }));
    api.post('/payroll/runs/:id/approve', ADM, wrap((req) => { // the person who prepared it cannot approve it
      const r = q1('SELECT * FROM payroll_runs WHERE id=?', +req.params.id); if (!r) bad('Not found.', 404); if (r.status !== 'Draft') bad('Already approved.', 409);
      if (r.created_by === req.user.id && q1("SELECT COUNT(*) AS n FROM users WHERE role IN ('admin','headmaster') AND active=1").n > 1) bad('Someone else (the head or another administrator) must approve a payroll you prepared.', 403);
      run("UPDATE payroll_runs SET status='Approved', approved_by=?, approved_on=? WHERE id=?", req.user.id, today(), r.id); audit(req.user.id, 'payroll_approved', r.month, req.ip); return { ok: true };
    }));
    api.post('/payroll/runs/:id/paid', ADM, wrap((req) => { const r = q1('SELECT * FROM payroll_runs WHERE id=?', +req.params.id); if (!r) bad('Not found.', 404); if (r.status !== 'Approved') bad('Approve the payroll first.', 409); run("UPDATE payroll_runs SET status='Paid', paid_on=? WHERE id=?", today(), r.id); audit(req.user.id, 'payroll_paid', r.month, req.ip); return { ok: true }; }));
    api.delete('/payroll/runs/:id', PAY, wrap((req) => { const r = q1('SELECT * FROM payroll_runs WHERE id=?', +req.params.id); if (!r) bad('Not found.', 404); if (r.status !== 'Draft') bad('Only a draft payroll can be deleted.', 409); run('DELETE FROM payroll_runs WHERE id=?', r.id); audit(req.user.id, 'payroll_deleted', r.month, req.ip); return { ok: true }; }));
    // staff see only their own payslips (once approved)
    api.get('/my-payslips', wrap((req) => { const st = q1('SELECT id FROM staff WHERE user_id=?', req.user.id); if (!st) return []; return q("SELECT s.*, r.month FROM payslips s JOIN payroll_runs r ON r.id=s.run_id WHERE s.staff_id=? AND r.status IN ('Approved','Paid') ORDER BY r.month DESC", st.id); }));

    // ---------------- certificates
    api.get('/certificates', wrap((req) => {
      const u = req.user, base = 'SELECT c.*, u.name AS by_name FROM certificates c LEFT JOIN users u ON u.id=c.issued_by';
      if (['admin'].includes(u.role)) return q(base + ' ORDER BY c.id DESC LIMIT 500');
      if (u.role === 'teacher') return q(base + " WHERE c.student_id IN (SELECT id FROM students WHERE class_id IN (SELECT id FROM classes WHERE class_teacher_id=?)) ORDER BY c.id DESC LIMIT 300", u.id);
      if (['parent', 'student'].includes(u.role)) return q(base + ' WHERE c.revoked=0 ORDER BY c.id DESC').filter((c) => canSeeStudent(u, c.student_id));
      bad('Not allowed', 403);
    }));
    api.get('/certificates/kinds', need('admin'), wrap(() => KINDS));
    api.post('/certificates', ADM, wrap((req) => {
      const st = q1('SELECT s.*, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.id=?', +req.body.student_id); if (!st) bad('Choose a student.');
      const kind = String(req.body.kind || ''); if (!KINDS.includes(kind)) bad('Choose a certificate type.');
      const yr = new Date().getUTCFullYear(), n = q1("SELECT COUNT(*) AS n FROM certificates WHERE number LIKE ?", `CERT-${yr}-%`).n + 1, number = `CERT-${yr}-${String(n).padStart(4, '0')}`, code = crypto.randomBytes(4).toString('hex').toUpperCase();
      const id = +run('INSERT INTO certificates (number,code,kind,student_id,student_name,class_name,note,issued_on,issued_by) VALUES (?,?,?,?,?,?,?,?,?)', number, code, kind, st.id, st.name, st.class_name, text(req.body.note, 400) || '', today(), req.user.id).lastInsertRowid;
      audit(req.user.id, 'certificate_issued', `${number} ${st.name}`, req.ip); return { id, number, code };
    }));
    api.post('/certificates/:id/revoke', ADM, wrap((req) => { run('UPDATE certificates SET revoked=1 WHERE id=?', +req.params.id); audit(req.user.id, 'certificate_revoked', String(req.params.id), req.ip); return { ok: true }; }));
  }
  return { mount, pub };
};
