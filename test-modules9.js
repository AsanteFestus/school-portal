// v3.7: payroll, certificates, HR / nurse / librarian roles.
const os = require('os'), fs = require('fs'), path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sms-mod9-'));
process.env.DATA_DIR = tmp; process.env.DB_FILE = path.join(tmp, 'test.db'); process.env.ADMIN_PASSWORD = 'Admin#2026x';
const assert = require('assert'); const app = require('./server'), D = require('./db');
const srv = app.listen(0); const base = `http://localhost:${srv.address().port}/api`; const sess = {};
async function call(who, method, url, body) { const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-requested-with': 'sms', cookie: sess[who] || '' }, body: body ? JSON.stringify(body) : undefined }); const sc = r.headers.get('set-cookie'); if (sc) sess[who] = sc.split(';')[0]; let j = null; try { j = await r.json(); } catch {} return { status: r.status, body: j }; }
let n = 0; const ok = (c, m) => { n++; try { assert.ok(c, 'FAILED: ' + m); console.log('  ok - ' + m); } catch (e) { console.log(e.message); process.exit(1); } };
const login = async (who, u, pw) => { const r = await call(who, 'POST', '/login', { username: u, password: pw }); if (r.body.must_change) await call(who, 'POST', '/password', { current: pw, next: 'NewPass#123x' }); return r; };
const mk = async (u, name, role, extra = {}) => (await call('a', 'POST', '/users', { username: u, name, role, ...extra })).body;
(async () => {
  await login('a', 'admin', 'Admin#2026x');
  const c1 = (await call('a', 'POST', '/classes', { name: 'JHS 1', fee: 500 })).body.id;
  const a1 = (await call('a', 'POST', '/students', { name: 'Ama Mensah', class_id: c1, gender: 'Female' })).body, k1 = (await call('a', 'POST', '/students', { name: 'Kofi Boateng', class_id: c1, gender: 'Male' })).body;
  const t1 = await mk('teach1', 'Mr Teacher', 'teacher'), par = await mk('par1', 'Parent', 'parent', { children: [a1.id] }), par2 = await mk('par2', 'Other', 'parent', { children: [k1.id] });
  const hr = await mk('hr1', 'HR Officer', 'hr', { password: 'Hr#Officer2026' }), nurse = await mk('nur1', 'Nurse', 'nurse'), lib = await mk('lib1', 'Librarian', 'librarian');
  ok(hr.username && nurse.username && lib.username, 'HR, nurse and librarian accounts can be created');
  for (const [w, u, p] of [['t', 'teach1', t1.temp_password], ['p', 'par1', par.temp_password], ['p2', 'par2', par2.temp_password], ['h', 'hr1', 'Hr#Officer2026'], ['n', 'nur1', nurse.temp_password], ['l', 'lib1', lib.temp_password]]) await login(w, u, p);
  let r = await call('a', 'POST', '/staff', { name: 'Mr Teacher', kind: 'Teaching', role_title: 'Teacher', status: 'Active', user_id: t1.id }); const st1 = r.body.id;
  r = await call('a', 'POST', '/staff', { name: 'Grace Boateng', kind: 'Non-teaching', role_title: 'Secretary', status: 'Active' }); const st2 = r.body.id; ok(st1 && st2, 'two staff records');
  // ---- roles
  r = await call('n', 'GET', '/students'); ok(r.status === 200 && r.body.length === 2, 'nurse can pick students');
  r = await call('n', 'POST', '/sickbay', { student_id: a1.id, complaint: 'Headache' }); ok(r.status === 200, 'nurse records a sick-bay visit');
  r = await call('n', 'GET', '/sickbay'); ok(r.status === 200 && r.body.length === 1, 'nurse sees the sick-bay log');
  r = await call('n', 'POST', '/incidents', { student_id: a1.id, title: 'x', kind: 'Minor' }); ok(r.status === 403, 'nurse cannot log discipline');
  r = await call('n', 'GET', '/payroll/profiles'); ok(r.status === 403, 'nurse cannot open payroll');
  r = await call('l', 'GET', '/library/books'); ok(r.status === 200, 'librarian can open the library');
  r = await call('l', 'GET', '/sickbay'); ok(r.status === 403, 'librarian cannot see health records');
  r = await call('h', 'GET', '/students'); ok(r.status === 403, 'HR officer cannot read student records');
  r = await call('h', 'GET', '/staff'); ok(r.status === 200, 'HR officer manages staff');
  // ---- payroll
  r = await call('h', 'GET', '/payroll/profiles'); ok(r.status === 200 && r.body.rates.ssnit_emp === 5.5 && r.body.rows.length === 2, 'HR sees salary list with SSNIT rates');
  r = await call('h', 'PUT', '/payroll/profiles/' + st1, { basic: 2000, allowance: 500, ssnit: true, tax: 150, other_deduction: 50 }); ok(r.status === 200, 'HR sets a salary');
  r = await call('h', 'PUT', '/payroll/profiles/' + st2, { basic: -5 }); ok(r.status === 400, 'negative pay refused');
  r = await call('t', 'GET', '/payroll/profiles'); ok(r.status === 403, 'teacher cannot see payroll');
  r = await call('h', 'GET', '/payroll/profiles'); const row = r.body.rows.find((x) => x.staff_id === st1); ok(row.gross === 2500 && row.net === 2500 - 110 - 150 - 50, 'net = gross 2500 - SSNIT 110 - tax 150 - other 50');
  r = await call('h', 'POST', '/payroll/runs', { month: '2026-12' }); const run1 = r.body.id; ok(r.body.staff === 1, 'payroll prepared (staff with a salary only)');
  r = await call('h', 'POST', '/payroll/runs', { month: '2026-12' }); ok(r.status === 409, 'one payroll per month');
  r = await call('t', 'GET', '/my-payslips'); ok(r.body.length === 0, 'teacher sees nothing before approval');
  r = await call('h', 'POST', `/payroll/runs/${run1}/approve`); ok(r.status === 403, 'HR cannot approve payroll');
  r = await call('a', 'POST', `/payroll/runs/${run1}/paid`); ok(r.status === 409, 'cannot pay before approval');
  r = await call('a', 'POST', `/payroll/runs/${run1}/approve`); ok(r.status === 200, 'admin approves');
  r = await call('t', 'GET', '/my-payslips'); ok(r.body.length === 1 && r.body[0].net === 2190, 'teacher sees only own approved payslip');
  r = await call('h', 'DELETE', `/payroll/runs/${run1}`); ok(r.status === 409, 'approved payroll cannot be deleted');
  r = await call('a', 'POST', `/payroll/runs/${run1}/paid`); ok(r.status === 200, 'marked paid');
  r = await call('p', 'GET', '/my-payslips'); ok(r.body.length === 0, 'a parent has no payslips');
  // ---- certificates
  r = await call('a', 'POST', '/certificates', { student_id: a1.id, kind: 'Certificate of Merit', note: 'Best in Maths' }); const cert = r.body; ok(/^CERT-\d{4}-0001$/.test(cert.number) && cert.code.length === 8, 'certificate issued with number and code');
  r = await call('t', 'POST', '/certificates', { student_id: a1.id, kind: 'Certificate of Merit' }); ok(r.status === 403, 'only admin issues certificates');
  r = await call('p', 'GET', '/certificates'); ok(r.body.length === 1, 'parent sees own child certificate');
  r = await call('p2', 'GET', '/certificates'); ok(r.body.length === 0, "another family's certificate is hidden");
  r = await fetch(base + `/certificates/verify/${cert.number}?code=${cert.code}`).then((x) => x.json()); ok(r.valid && r.student === 'Ama Mensah', 'anyone can verify with number and code');
  r = await fetch(base + `/certificates/verify/${cert.number}?code=WRONG123`).then((x) => x.json()); ok(r.valid === false, 'wrong code is not valid');
  await call('a', 'POST', `/certificates/${(await call('a', 'GET', '/certificates')).body[0].id}/revoke`); r = await fetch(base + `/certificates/verify/${cert.number}?code=${cert.code}`).then((x) => x.json()); ok(r.valid === false, 'cancelled certificate no longer verifies');
  for (let i = 0; i < 16; i++) await fetch(base + '/certificates/verify/CERT-2026-9999?code=AAAAAAAA'); r = await fetch(base + `/certificates/verify/${cert.number}?code=${cert.code}`); ok(r.status === 429, 'guessing is throttled');
  console.log(`\nAll ${n} v3.7 checks passed.`); srv.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
