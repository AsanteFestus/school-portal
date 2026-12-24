// v3.8: many schools on one installation, Exam Officer / Transport Manager, SMS cap, documents, analytics, report builder.
const os = require('os'), fs = require('fs'), path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sms-mod11-'));
process.env.NODE_ENV = 'test'; process.env.DATA_DIR = tmp; process.env.DB_FILE = path.join(tmp, 'test.db'); process.env.ADMIN_PASSWORD = 'Admin#2026x'; process.env.ASSISTANT_API_URL = '';
const assert = require('assert'); const app = require('./server'), D = require('./db');
const srv = app.listen(0); const base = `http://localhost:${srv.address().port}/api`; const sess = {};
async function call(who, method, url, body, tenant = 'main', raw) { const h = { 'x-requested-with': 'sms', cookie: sess[who] || '', 'x-tenant': tenant }; if (!raw) h['content-type'] = 'application/json'; else Object.assign(h, raw.headers); const r = await fetch(base + url, { method, headers: h, body: raw ? raw.body : body ? JSON.stringify(body) : undefined }); const sc = r.headers.get('set-cookie'); if (sc) sess[who] = sc.split(';')[0]; let j = null; try { j = await r.json(); } catch {} return { status: r.status, body: j }; }
let n = 0; const ok = (c, m) => { n++; try { assert.ok(c, 'FAILED: ' + m); console.log('  ok - ' + m); } catch (e) { console.log(e.message); process.exit(1); } };
const login = async (who, u, pw, t = 'main') => { const r = await call(who, 'POST', '/login', { username: u, password: pw }, t); if (r.body && r.body.must_change) await call(who, 'POST', '/password', { current: pw, next: 'NewPass#123x' }, t); return r; };
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
(async () => {
  await login('a', 'admin', 'Admin#2026x');
  const c1 = (await call('a', 'POST', '/classes', { name: 'JHS 3', fee: 500 })).body.id, c2 = (await call('a', 'POST', '/classes', { name: 'Empty class', fee: 100 })).body.id;
  const sub = (await call('a', 'POST', '/subjects', { name: 'Maths' })).body.id, sub2 = (await call('a', 'POST', '/subjects', { name: 'Art' })).body.id;
  const ama = (await call('a', 'POST', '/students', { name: 'Ama Mensah', class_id: c1, gender: 'Female' })).body, kofi = (await call('a', 'POST', '/students', { name: 'Kofi Boateng', class_id: c1, gender: 'Male' })).body, yaw = (await call('a', 'POST', '/students', { name: 'Yaw Extra', class_id: c1, gender: 'Male' })).body;
  const mk = async (u, name, role, extra = {}) => (await call('a', 'POST', '/users', { username: u, name, role, ...extra })).body;
  const bu = await mk('burs1', 'Bursar', 'bursar'), pa = await mk('par1', 'Parent', 'parent', { children: [ama.id] }), pb = await mk('par2', 'Parent B', 'parent', { children: [kofi.id] }), te = await mk('teach1', 'Teacher', 'teacher');
  for (const [w, u, o] of [['b', 'burs1', bu], ['p', 'par1', pa], ['p2', 'par2', pb], ['t', 'teach1', te]]) await login(w, u, o.temp_password);
  let r;
  // ---- plans
  r = await call('a', 'GET', '/subscription'); ok(r.status === 200 && r.body.plans.length === 3 && r.body.plans.map((p) => p.key).join() === 'monthly,termly,student_term', 'exactly three plans: monthly, termly, per child');
  const pr = Object.fromEntries(r.body.plans.map((p) => [p.key, p.price])); ok(pr.monthly === 500 && pr.termly === 1500 && pr.student_term === 8 * r.body.students, 'prices are 500, 1500 and 8 per child');
  // ---- class fees
  r = await call('b', 'POST', '/classfees/items', { name: 'Extra classes', amount: 5, frequency: 'Daily', class_id: c1 }); ok(r.status === 200, 'bursar adds a daily class fee'); const dly = r.body.id;
  r = await call('b', 'POST', '/classfees/items', { name: 'Books', amount: 30, frequency: 'Monthly' }); const mon = r.body.id;
  r = await call('b', 'POST', '/classfees/items', { name: 'Sports', amount: 20, frequency: 'Weekly', class_id: c1 }); const wk = r.body.id;
  r = await call('b', 'POST', '/classfees/items', { name: 'Feeding', amount: 150, frequency: 'Termly' }); const tm = r.body.id;
  r = await call('b', 'POST', '/classfees/items', { name: 'Bad', amount: 5, frequency: 'Yearly' }); ok(r.status === 400, 'only daily, weekly, monthly or termly are accepted');
  r = await call('b', 'POST', '/classfees/items', { name: 'Zero', amount: 0, frequency: 'Daily' }); ok(r.status === 400, 'amount must be above zero');
  r = await call('p', 'POST', '/classfees/items', { name: 'Hack', amount: 1, frequency: 'Daily' }); ok(r.status === 403, 'parent cannot add class fees');
  // Mon 2026-12-07 to Sun 2026-12-13 = 5 school days x 3 students
  r = await call('b', 'POST', '/classfees/bill', { item_id: dly, date: '2026-12-07', to_date: '2026-12-13' }); ok(r.body.billed === 15 && r.body.periods === 5, 'daily fee is charged for school days only (' + r.body.billed + ')');
  r = await call('b', 'POST', '/classfees/bill', { item_id: dly, date: '2026-12-07', to_date: '2026-12-09' }); ok(r.body.billed === 0 && r.body.skipped === 9, 'charging the same days twice does not double charge');
  r = await call('b', 'POST', '/classfees/bill', { item_id: wk, date: '2026-12-10' }); ok(r.body.billed === 3, 'weekly fee charged once per student');
  r = await call('b', 'POST', '/classfees/bill', { item_id: wk, date: '2026-12-08' }); ok(r.body.billed === 0, 'any day of the same week counts as the same week');
  r = await call('b', 'POST', '/classfees/bill', { item_id: mon, date: '2026-12-15' }); ok(r.body.billed === 3, 'monthly fee for all classes'); r = await call('b', 'POST', '/classfees/bill', { item_id: mon, date: '2026-12-31' }); ok(r.body.billed === 0, 'same month not charged twice');
  r = await call('b', 'POST', '/classfees/bill', { item_id: tm }); ok(r.body.billed === 3, 'termly fee charged'); r = await call('b', 'POST', '/classfees/bill', { item_id: tm }); ok(r.body.billed === 0, 'same term not charged twice');
  r = await call('b', 'GET', '/classfees'); const am = r.body.rows.find((x) => x.id === ama.id); ok(am.charged === 25 + 20 + 30 + 150 && am.balance === 225, 'student total is the sum of all charges (' + am.charged + ')');
  r = await call('b', 'POST', '/classfees/payments', { student_id: ama.id, amount: 100, method: 'Mobile Money' }); ok(r.status === 200, 'bursar records a payment'); const pid = r.body.id;
  r = await call('b', 'GET', `/classfees/receipt/${pid}`); ok(/-CLS-000001$/.test(r.body.receipt) && r.body.balance === 125, 'receipt shows the balance');
  r = await call('p', 'GET', '/classfees'); ok(r.status === 200 && r.body.rows.length === 1 && r.body.rows[0].balance === 125, 'parent sees only own child');
  r = await call('p2', 'GET', `/classfees/student/${ama.id}`); ok(r.status === 403, "another family cannot see this child's class fees");
  r = await call('p2', 'GET', `/classfees/receipt/${pid}`); ok(r.status === 403, "another family cannot open this child's receipt");
  r = await call('b', 'DELETE', `/classfees/items/${dly}`); ok(r.status === 409, 'a fee that was already charged cannot be deleted');
  r = await call('b', 'PUT', `/classfees/items/${dly}`, { active: 0 }); ok(r.status === 200, 'it can be switched off instead'); r = await call('b', 'POST', '/classfees/bill', { item_id: dly, date: '2026-12-14' }); ok(r.status === 400, 'a switched-off fee cannot be charged');
  r = await call('b', 'DELETE', `/classfees/payments/${pid}`); ok(r.status === 403, 'bursar cannot delete a recorded payment');
  r = await call('a', 'DELETE', `/classfees/payments/${pid}`); ok(r.status === 200, 'administrator can delete a payment');
  const one = (await call('b', 'GET', `/classfees/student/${ama.id}`)).body.charges[0]; r = await call('b', 'DELETE', `/classfees/charges/${one.id}`); ok(r.status === 200, 'a wrong charge can be deleted');
  r = await call('b', 'POST', '/classfees/items', { name: 'Unused', amount: 1, frequency: 'Daily' }); r = await call('b', 'DELETE', `/classfees/items/${r.body.id}`); ok(r.status === 200, 'an unused fee can be deleted');
  // ---- alumni
  r = await call('a', 'GET', '/alumni'); ok(r.status === 200 && r.body.rows.length === 0, 'alumni list starts empty');
  r = await call('a', 'POST', '/promotion', { from_class_id: c1, graduate: true, student_ids: [ama.id, kofi.id] }); ok(r.status === 200 && r.body.moved === 2, 'graduating two students');
  r = await call('a', 'GET', '/alumni'); ok(r.body.rows.length === 2 && r.body.rows.some((x) => x.name === 'Ama Mensah' && x.last_class === 'JHS 3' && x.grad_year === '2026/2027'), 'graduates appear in Alumni with class and year');
  await call('a', 'PUT', `/students/${yaw.id}`, { name: 'Yaw Extra', class_id: c1, status: 'Graduated' }); r = await call('a', 'GET', '/alumni'); ok(r.body.rows.length === 3, 'setting status to Graduated also adds to Alumni');
  await call('a', 'PUT', `/students/${yaw.id}`, { name: 'Yaw Extra', class_id: c1, status: 'Graduated' }); r = await call('a', 'GET', '/alumni'); ok(r.body.rows.length === 3, 'no duplicate alumni');
  const al = r.body.rows[0]; r = await call('a', 'PUT', `/alumni/${al.id}`, { name: al.name, phone: '0240000000', occupation: 'Nurse' }); ok(r.status === 200, 'alumni details can be updated');
  r = await call('a', 'GET', '/alumni?q=Nurse'); ok(r.body.rows.length === 1, 'alumni search works');
  r = await call('a', 'POST', '/alumni', { name: 'Old Pupil', grad_year: '2010/2011' }); ok(r.status === 200, 'an older alumnus can be added by hand');
  r = await call('p', 'GET', '/alumni'); ok(r.status === 403, 'parents cannot open Alumni'); r = await call('t', 'GET', '/alumni'); ok(r.status === 403, 'teachers cannot open Alumni');
  r = await call('a', 'DELETE', `/alumni/${al.id}`); ok(r.status === 200, 'an alumni record can be deleted');
  // ---- deletes
  r = await call('a', 'DELETE', `/classes/${c1}`); ok(r.status === 409, 'a class that still has students cannot be deleted');
  r = await call('a', 'DELETE', `/classes/${c2}`); ok(r.status === 200, 'an empty class can be deleted');
  const asg = (await call('a', 'POST', '/assignments', { teacher_id: te.id, class_id: c1, subject_id: sub })).body.id;
  await call('t', 'POST', '/marks', { assignment_id: asg, rows: [{ student_id: ama.id, t1: 8, t2: 15, proj: 15, exam: 60 }] });
  r = await call('a', 'DELETE', `/subjects/${sub}`); ok(r.status === 409, 'a subject with marks cannot be deleted');
  r = await call('a', 'DELETE', `/subjects/${sub2}`); ok(r.status === 200, 'an unused subject can be deleted');
  r = await call('a', 'POST', '/payments', { student_id: kofi.id, amount: 50, method: 'Cash' }); const kp = r.body.id;
  r = await call('a', 'DELETE', `/students/${kofi.id}`); ok(r.status === 409, 'a student with fee payments cannot be deleted');
  r = await call('b', 'DELETE', `/payments/${kp}`); ok(r.status === 403, 'bursar cannot delete a school-fee payment');
  r = await call('a', 'DELETE', `/payments/${kp}`); ok(r.status === 200, 'administrator can delete a payment'); r = await call('a', 'DELETE', `/students/${kofi.id}`); ok(r.status === 200, 'a student without records can then be deleted');
  r = await call('a', 'GET', '/users'); const me = r.body.find((u) => u.username === 'admin'); r = await call('a', 'DELETE', `/users/${me.id}`); ok(r.status === 409, 'you cannot delete your own account');
  r = await call('a', 'DELETE', `/users/${te.id}`); ok(r.status === 200 || r.status === 409, 'a teacher can be deleted or is protected (' + r.status + ')');
  r = await call('b', 'DELETE', `/users/${pb.id}`); ok(r.status === 403, 'bursar cannot delete users');
  r = await call('p', 'DELETE', `/students/${ama.id}`); ok(r.status === 403, 'parent cannot delete students');
  r = await call('a', 'DELETE', '/students/99999'); ok(r.status === 404, 'deleting something that does not exist is a clean 404');
  r = await call('a', 'POST', '/ledger', { kind: 'expense', category: 'Test', amount: 10, date: '2026-12-01', description: 'x' }); const lg = r.body.id; r = await call('a', 'DELETE', `/ledger/${lg}`); ok(r.status === 409, 'a finance entry must be cancelled before it can be deleted');
  // ---- assistant
  r = await call('a', 'POST', '/assistant', { text: 'How do I add a class fee that is charged daily?' }); ok(r.body.source === 'guide' && /Class Fees/.test(r.body.a), 'assistant explains Class Fees from the guide');
  r = await call('a', 'POST', '/assistant', { text: 'where do graduated students go, alumni?' }); ok(/Alumni/.test(r.body.a), 'assistant explains Alumni');
  r = await call('a', 'POST', '/assistant', { text: 'zzzz qqqq' }); ok(r.body.source === 'none' && r.body.suggest.length > 0, 'unknown question gets suggestions, not an error');
  r = await call('a', 'POST', '/assistant/test'); ok(r.status === 200 && r.body.ok === false && /No AI key/.test(r.body.message), 'AI test explains that no key is set');
  r = await call('p', 'POST', '/assistant/test'); ok(r.status === 403, 'parents cannot run the AI test');
  const http = require('http'); const mock = http.createServer((q, s) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => { s.setHeader('content-type', 'application/json'); if (q.headers['x-api-key'] !== 'sk-test') { s.statusCode = 401; return s.end('{"error":{"message":"invalid x-api-key"}}'); } s.end(JSON.stringify({ content: [{ type: 'text', text: 'AI says: open Class Fees.' }] })); }); }).listen(0);
  process.env.ASSISTANT_API_URL = `http://localhost:${mock.address().port}/v1/messages`; process.env.ANTHROPIC_API_KEY = 'sk-test';
  r = await call('a', 'POST', '/assistant', { text: 'how do I charge extra classes?' }); ok(r.body.source === 'ai' && /AI says/.test(r.body.a), 'with a key the answer comes from the AI');
  r = await call('a', 'POST', '/assistant/test'); ok(r.body.ok === true, 'AI test succeeds with a good key');
  process.env.ANTHROPIC_API_KEY = 'sk-wrong'; r = await call('a', 'POST', '/assistant', { text: 'how do I charge extra classes?' }); ok(r.body.source === 'guide', 'if the AI fails the built-in guide still answers');
  r = await call('a', 'POST', '/assistant/test'); ok(r.body.ok === false && /401/.test(r.body.message), 'AI test shows the real reason it failed'); mock.close(); delete process.env.ANTHROPIC_API_KEY;
  // ---- hardening
  r = await fetch(base + '/classes', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'sms', cookie: sess.a, 'x-tenant': 'main' }, body: '{bad json' }); ok(r.status === 400 && (await r.json()).error, 'malformed JSON gets a clean 400, not a crash');
  r = await fetch(base.replace('/api', '') + '/healthz'); ok(r.status === 200, 'health check answers');
  console.log(`\nAll ${n} v3.9 checks passed.`); srv.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
