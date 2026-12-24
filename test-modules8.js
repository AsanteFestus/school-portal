// v3.6: report workflow, arrears carry-forward, headmaster/developer roles, 2FA, subscription options.
const os = require('os'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sms-mod8-'));
process.env.DATA_DIR = tmp; process.env.DB_FILE = path.join(tmp, 'test.db'); process.env.ADMIN_PASSWORD = 'Admin#2026x'; process.env.DEVELOPER_PASSWORD = 'Dev#Festech2026';
delete process.env.PRICE_MONTHLY; delete process.env.PRICE_TERMLY; delete process.env.PRICE_PER_STUDENT_TERM;
const assert = require('assert'), SEC = require('./security');
const app = require('./server'), D = require('./db');
const srv = app.listen(0); const base = `http://localhost:${srv.address().port}/api`; const sess = {};
async function call(who, method, url, body) {
  const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-requested-with': 'sms', cookie: sess[who] || '' }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) sess[who] = sc.split(';')[0];
  let j = null; try { j = await r.json(); } catch {} return { status: r.status, body: j };
}
let n = 0; const ok = (c, m) => { n++; try { assert.ok(c, 'FAILED: ' + m); console.log('  ok - ' + m); } catch (e) { console.log(e.message); process.exit(1); } };
const login = async (who, u, pw) => { let r = await call(who, 'POST', '/login', { username: u, password: pw }); if (r.body.must_change) await call(who, 'POST', '/password', { current: pw, next: 'NewPass#123x' }); return r; };
const mk = async (u, name, role, extra = {}) => (await call('a', 'POST', '/users', { username: u, name, role, ...extra })).body;
const code = (secret, ahead = 0) => SEC.hotp(secret, Math.floor(Date.now() / 30000) + ahead); // 'ahead' = the next 30-second code (a code can only be used once)
(async () => {
  await login('a', 'admin', 'Admin#2026x');
  const c1 = (await call('a', 'POST', '/classes', { name: 'JHS 1', fee: 500 })).body.id, c2 = (await call('a', 'POST', '/classes', { name: 'JHS 2', fee: 500 })).body.id;
  const sMath = (await call('a', 'POST', '/subjects', { name: 'Maths' })).body.id;
  const a1 = (await call('a', 'POST', '/students', { name: 'Ama Mensah', class_id: c1, gender: 'Female' })).body, k1 = (await call('a', 'POST', '/students', { name: 'Kofi Boateng', class_id: c1, gender: 'Male' })).body;
  const t1 = await mk('teach1', 'Mr Teacher', 'teacher'), t2 = await mk('teach2', 'Mrs Other', 'teacher'), par = await mk('par1', 'Parent One', 'parent', { children: [a1.id] });
  const bur = await mk('bur', 'Bursar', 'bursar'), head = await mk('head', 'Head Master', 'headmaster', { password: 'Head#Master2026' }), stu = await mk('stu1', 'Ama Student', 'student', { student_id: a1.id });
  ok(!!head.temp_password, 'headmaster account can be created');
  let r = await call('a', 'POST', '/users', { username: 'weak', name: 'Weak', role: 'bursar', password: 'abc12345' }); ok(r.status === 400, 'privileged roles need a stronger password');
  for (const [w, u, p] of [['t', 'teach1', t1.temp_password], ['t2', 'teach2', t2.temp_password], ['p', 'par1', par.temp_password], ['b', 'bur', bur.temp_password], ['h', 'head', 'Head#Master2026'], ['s', 'stu1', stu.temp_password]]) await login(w, u, p);
  let asg = (await call('a', 'POST', '/assignments', { teacher_id: t1.id, class_id: c1, subject_id: sMath })).body.id;
  await call('a', 'PUT', '/classes/' + c1, { name: 'JHS 1', fee: 500, class_teacher_id: t1.id }); D.run('UPDATE classes SET class_teacher_id=? WHERE id=?', t1.id, c1);
  r = await call('t', 'POST', '/marks', { assignment_id: asg, rows: [{ student_id: a1.id, name: 'Ama', t1: 10, t2: 10, proj: 10, exam: 60, trem: 'Needs serious attention' }, { student_id: k1.id, name: 'Kofi', t1: 5, t2: 5, proj: 5, exam: 30 }] }); ok(r.body.saved === 2, 'marks saved with a per-subject remark');
  r = await call('t', 'POST', '/marks', { assignment_id: asg, rows: [{ student_id: a1.id, t1: 10, trem: 'I type my own words' }] }); ok(r.body.errors.length === 1, 'a remark typed outside the list is refused');

  // ---- role visibility: head acts as admin for school work but not for accounts/billing/backup
  r = await call('h', 'GET', '/me'); ok(r.body.user.head === true && r.body.user.real_role === 'headmaster', 'head sees head flag');
  r = await call('h', 'GET', '/students'); ok(r.status === 200, 'head can see students');
  r = await call('h', 'GET', '/users'); ok(r.status === 403, 'head cannot manage user accounts');
  r = await call('h', 'POST', '/users', { username: 'x1', name: 'X', role: 'admin' }); ok(r.status === 403, 'head cannot create accounts');
  r = await call('h', 'GET', '/backup'); ok(r.status === 403, 'head cannot download the database');
  r = await call('h', 'GET', '/subscription'); ok(r.status === 403, 'head cannot open billing');
  r = await call('h', 'GET', '/developer/overview'); ok(r.status === 403, 'head cannot open the developer console');
  r = await call('a', 'GET', '/developer/overview'); ok(r.status === 403, 'school admin cannot open the developer console');

  // ---- report workflow
  r = await call('a', 'GET', '/report/flow?class_id=' + c1); ok(r.status === 200 && r.body.me.can_edit === false, 'admin can view but not edit the teacher side');
  r = await call('a', 'POST', '/report/save', { class_id: c1, items: [] }); ok(r.status === 403, 'admin cannot prepare or sign the teacher report');
  r = await call('a', 'POST', '/report/submit', { class_id: c1 }); ok(r.status === 403, 'admin cannot sign for the teacher');
  r = await call('t2', 'GET', '/report/flow?class_id=' + c1); ok(r.status === 403, 'another teacher cannot open this class report');
  r = await call('p', 'GET', '/report/flow?class_id=' + c1); ok(r.status === 403, 'parent cannot open the report sheet');
  r = await call('t', 'GET', '/report/flow?class_id=' + c1); ok(r.body.rows.length === 2 && r.body.lists.teacher.length >= 6 && r.body.me.can_edit, 'class teacher sees the sheet and the remark list');
  r = await call('t', 'POST', '/report/save', { class_id: c1, items: [{ student_id: a1.id, remark: 'free text not allowed' }] }); ok(r.status === 400, 'remark must come from the dropdown list');
  r = await call('t', 'POST', '/report/save', { class_id: c1, items: [{ student_id: a1.id, remark: 'Excellent performance, keep it up' }] }); ok(r.body.saved === 1, 'save for later edit (draft)');
  r = await call('t', 'POST', '/report/submit', { class_id: c1 }); ok(r.status === 400 && /remark for every student/.test(r.body.error), 'cannot submit with a student still without a remark');
  r = await call('t', 'POST', '/report/save', { class_id: c1, items: [{ student_id: k1.id, remark: 'Fair, work harder next term' }] });
  r = await call('a', 'POST', '/report/head', { class_id: c1, items: [{ student_id: a1.id, remark: 'x' }] }); ok(r.status === 409, 'head cannot remark before the teacher submits');
  r = await call('t', 'POST', '/report/submit', { class_id: c1 }); ok(r.body.submitted === 2, 'teacher submits (signs) the report');
  r = await call('t', 'POST', '/report/save', { class_id: c1, items: [{ student_id: a1.id, remark: 'Poor, needs support' }] }); ok(r.status === 409, 'after submit the report is locked for the teacher');
  r = await call('t', 'POST', '/marks', { assignment_id: asg, rows: [{ student_id: a1.id, t1: 1 }] }); ok(r.body.errors.length === 1, 'marks locked once the report is submitted');
  r = await call('p', 'GET', '/reportcard/' + a1.id); ok(r.status === 403, 'parent still cannot see it');
  r = await call('h', 'POST', '/report/approve', { class_id: c1 }); ok(r.status === 400 && /head's remark/.test(r.body.error), 'approve needs the head remark for everyone');
  r = await call('h', 'POST', '/report/head', { class_id: c1, items: [{ student_id: a1.id, remark: 'Promoted to the next class' }, { student_id: k1.id, remark: 'Needs to work much harder' }], next_begins: '2027-01-10' }); ok(r.body.saved === 2, 'head adds remarks');
  r = await call('h', 'POST', '/report/approve', { class_id: c1 }); ok(r.status === 400 && /bill/.test(r.body.error), 'approve needs next term\'s bill attached (or an explicit skip)');
  r = await call('b', 'POST', '/report/bill', { class_id: c1, items: [{ student_id: a1.id, next_bill: 500, note: 'Term 2 fees' }, { student_id: k1.id, next_bill: 500 }] }); ok(r.body.saved === 2, 'accountant attaches next term bill');
  r = await call('t', 'POST', '/report/bill', { class_id: c1, items: [] }); ok(r.status === 403, 'teacher cannot attach bills');
  r = await call('b', 'POST', '/report/approve', { class_id: c1 }); ok(r.status === 403, 'accountant cannot approve');
  r = await call('h', 'POST', '/report/approve', { class_id: c1 }); ok(r.body.published === 2, 'head approves and publishes');
  r = await call('p', 'GET', '/reportcard/' + a1.id); ok(r.status === 200 && r.body.head_comment === 'Promoted to the next class' && r.body.teacher_comment === 'Excellent performance, keep it up', 'parent now sees the report with both remarks');
  ok(r.body.sign.teacher === 'Mr Teacher' && r.body.sign.head === 'Head Master', 'report card carries the teacher and head signatures');
  ok(r.body.subjects[0].teacher_remark === 'Needs serious attention', 'subject remark from marks entry is on the card');
  ok(r.body.bill && r.body.bill.next_bill === 500 && r.body.bill.arrears === 500 && r.body.bill.total === 1000, 'bill = arrears (500 unpaid) + next term (500) = 1000');
  r = await call('s', 'GET', '/reportcard/' + a1.id); ok(r.status === 200, 'student sees own report');
  r = await call('t', 'POST', '/report/return', { class_id: c1 }); ok(r.status === 403, 'teacher cannot reopen a published report');
  r = await call('h', 'POST', '/report/return', { class_id: c1, to: 'teacher', note: 'Check Kofi remark' }); r = await call('p', 'GET', '/reportcard/' + a1.id); ok(r.status === 403, 'returning it hides it from parents again');
  r = await call('t', 'GET', '/report/flow?class_id=' + c1); ok(r.body.me.can_edit && r.body.rows[0].return_note === 'Check Kofi remark', 'teacher can edit again and sees the head\'s note');
  r = await call('a', 'POST', '/results/status', { items: [{ student_id: a1.id, status: 'Official' }] }); ok(r.status === 409, 'old release button cannot bypass the workflow');
  r = await call('t', 'POST', '/report/submit', { class_id: c1 }); r = await call('h', 'POST', '/report/approve', { class_id: c1 }); ok(r.body.published === 2, 'resubmitted and published again');

  // ---- arrears carry forward
  r = await call('b', 'POST', '/payments', { student_id: a1.id, amount: 300, method: 'Cash', date: new Date().toISOString().slice(0, 10) });
  let f = (await call('b', 'GET', '/fees')).body.rows.find((x) => x.student_id === a1.id); ok(f.arrears === 0 && f.net === 500 && f.paid === 300 && f.balance === 200, 'term 1: 500 billed, 300 paid, 200 owing');
  await call('a', 'PUT', '/settings', { term: 'Term 2' });
  f = (await call('b', 'GET', '/fees')).body.rows.find((x) => x.student_id === a1.id); ok(f.arrears === 200 && f.net === 500 && f.balance === 700, 'term 2: arrears 200 + bill 500 = total 700');
  r = await call('p', 'GET', '/bill/' + a1.id); ok(r.body.arrears === 200 && r.body.this_term === 500 && r.body.total === 700, 'parent bill shows arrears, this term and total');
  await call('b', 'POST', '/payments', { student_id: a1.id, amount: 900, method: 'MoMo', date: new Date().toISOString().slice(0, 10) });
  f = (await call('b', 'GET', '/fees')).body.rows.find((x) => x.student_id === a1.id); ok(f.balance === -200 && f.credit === 200 && f.status === 'PAID', 'overpayment shows as credit (negative arrears)');
  await call('a', 'PUT', '/settings', { term: 'Term 3' });
  f = (await call('b', 'GET', '/fees')).body.rows.find((x) => x.student_id === a1.id); ok(f.arrears === -200 && f.balance === 300, 'credit carries into the next term: -200 + 500 = 300');
  r = await call('b', 'POST', '/arrears/adjust', { student_id: k1.id, amount: 150, note: 'Owed from last year' }); f = (await call('b', 'GET', '/fees')).body.rows.find((x) => x.student_id === k1.id); ok(f.arrears > 0, 'opening balance can be entered for a student who owed before the system');
  r = await call('t', 'POST', '/arrears/adjust', { student_id: k1.id, amount: 1 }); ok(r.status === 403, 'teacher cannot adjust arrears');
  r = await call('p', 'GET', '/bill/' + k1.id); ok(r.status === 403, "parent cannot see another family's bill");

  // ---- 2FA
  r = await call('h', 'POST', '/2fa/setup'); const secret = r.body.secret; ok(/^[A-Z2-7]{32}$/.test(secret), 'setup gives an authenticator key');
  r = await call('h', 'POST', '/2fa/enable', { code: '000000' }); ok(r.status === 400, 'wrong code does not enable 2FA');
  r = await call('h', 'POST', '/2fa/enable', { code: code(secret) }); const rec = r.body.recovery_codes; ok(rec.length === 8, 'enabled; 8 recovery codes shown once');
  const stored = D.q1("SELECT totp_secret FROM users WHERE username='head'").totp_secret; ok(!stored.includes(secret), 'secret is encrypted in the database');
  r = await call('h2', 'POST', '/login', { username: 'head', password: 'Head#Master2026' }); ok(r.status === 401 || r.body.need_2fa, 'login needs the second step'); 
  r = await call('h2', 'POST', '/login', { username: 'head', password: 'NewPass#123x' }); ok(r.body.need_2fa && !sess.h2, 'password alone gives no session when 2FA is on'); const ticket = r.body.ticket;
  r = await call('h2', 'GET', '/students'); ok(r.status === 401, 'no access with only the first step');
  r = await call('h2', 'POST', '/login/2fa', { ticket, code: '123456' }); ok(r.status === 401, 'wrong code refused');
  r = await call('h2', 'POST', '/login/2fa', { ticket, code: code(secret, 1) }); ok(r.status === 200 && r.body.twofa, 'correct code signs in');
  r = await call('h3', 'POST', '/login', { username: 'head', password: 'NewPass#123x' }); const tk2 = r.body.ticket;
  r = await call('h3', 'POST', '/login/2fa', { ticket: tk2, code: code(secret, 1) }); ok(r.status === 401, 'the same code cannot be used twice');
  r = await call('h3', 'POST', '/login/2fa', { ticket: tk2, code: rec[0] }); ok(r.status === 200, 'a recovery code works once');
  r = await call('h3', 'POST', '/login', { username: 'head', password: 'NewPass#123x' }); r = await call('h3', 'POST', '/login/2fa', { ticket: r.body.ticket, code: rec[0] }); ok(r.status === 401, 'a used recovery code is dead');
  r = await call('h', 'GET', '/account/security'); ok(r.body.twofa && r.body.recovery_left === 7 && r.body.history.length > 0, 'security page shows 2FA state and login history');
  r = await call('h', 'POST', '/2fa/disable', { password: 'wrong', code: code(secret) }); ok(r.status === 403, 'turning 2FA off needs the password');

  // ---- developer console
  r = await call('d', 'POST', '/login', { username: 'festech', password: 'Dev#Festech2026' }); ok(r.status === 200 && r.body.role === 'developer', 'developer signs in');
  r = await call('d', 'GET', '/students'); ok(r.status === 403, 'developer cannot read school records');
  r = await call('d', 'GET', '/developer/overview'); ok(r.status === 200 && r.body.flags && r.body.users.teacher === 2 && !JSON.stringify(r.body).includes('sk_'), 'overview works and reveals no secrets');
  r = await call('a', 'GET', '/users'); ok(!r.body.some((u) => u.role === 'developer'), 'developer account is invisible to school admins');
  r = await call('d', 'POST', '/developer/subscription', { action: 'extend', days: 30, note: 'MoMo paid' }); ok(r.status === 200 && r.body.sub.paid_until, 'developer extends subscription');
  r = await call('d', 'POST', '/developer/maintenance', { on: true, message: 'Updating' }); r = await call('t', 'GET', '/students'); ok(r.status === 503, 'maintenance mode pauses everyone else');
  r = await call('d', 'GET', '/developer/overview'); ok(r.status === 200, 'developer still works in maintenance');
  await call('d', 'POST', '/developer/maintenance', { on: false });
  r = await call('d', 'POST', '/developer/reset-user', { user_id: D.q1("SELECT id FROM users WHERE username='head'").id, clear_2fa: true }); ok(r.body.temp_password, 'developer can reset a locked-out head and clear 2FA');
  r = await call('d', 'POST', '/developer/revoke-all'); r = await call('t', 'GET', '/students'); ok(r.status === 401, 'revoke-all signs everyone out');
  await call('d', 'POST', '/developer/subscription', { action: 'suspend' }); await login('a2', 'admin', 'NewPass#123x'); r = await call('a2', 'GET', '/students'); ok(r.status === 402, 'suspend locks the school');
  r = await call('d', 'GET', '/developer/overview'); ok(r.status === 200, 'developer is never locked out by the subscription gate');

  // ---- subscription options
  D.setSetting('sub', { trial_until: '2099-01-01', paid_until: null, plan: null, perpetual: false });
  r = await call('a2', 'GET', '/subscription'); const pl = Object.fromEntries(r.body.plans.map((x) => [x.key, x.price]));
  ok(pl.monthly === 500 && pl.termly === 1500 && r.body.calc_rate === 8 && Object.keys(pl).length === 3, 'plans: monthly 500, flat termly 1,500, per-child 8 + calculator rate 8');
  ok(pl.student_term === 8 * Math.max(D.q1("SELECT COUNT(*) AS n FROM students WHERE status='Active'").n, 1), 'per child per term = 8 x students');
  console.log(`\nAll ${n} v3.6 checks passed.`); srv.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
