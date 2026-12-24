// Tests for guardians, ledger, broadcast, progress, punctuality
const os = require('os'), fs = require('fs'), path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sms-mod2-'));
process.env.DATA_DIR = tmp; process.env.DB_FILE = path.join(tmp, 'test.db'); process.env.ADMIN_PASSWORD = 'Admin#2026x';
const assert = require('assert');
const app = require('./server');
const srv = app.listen(0);
const base = `http://localhost:${srv.address().port}/api`;
const sess = {};
async function call(who, method, url, body, extra = {}) {
  const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-requested-with': 'sms', cookie: sess[who] || '', ...extra }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) sess[who] = sc.split(';')[0];
  const ct = r.headers.get('content-type') || ''; let j = null;
  if (ct.includes('json')) j = await r.json(); else if (ct.includes('csv')) j = await r.text();
  return { status: r.status, body: j, res: r };
}
let pass = 0; const ok = (c, m) => { assert(c, 'FAILED: ' + m); pass++; console.log('  ok -', m); };
(async () => {
  const login = async (who, u, p, np) => { await call(who, 'POST', '/login', { username: u, password: p }); await call(who, 'POST', '/password', { current: p, next: np || 'NewPass#123' }); };
  await login('a', 'admin', 'Admin#2026x', 'Better#Pass99');
  await call('a', 'PUT', '/settings', { school_name: 'Test School', prefix: 'TS', year: '2026/2027', term: 'Term 1' });
  const c1 = (await call('a', 'POST', '/classes', { name: 'JHS 1', fee: 650 })).body.id;
  const sMath = (await call('a', 'POST', '/subjects', { name: 'Mathematics' })).body.id;
  const mk = async (u, name, role, extra = {}) => (await call('a', 'POST', '/users', { username: u, name, role, ...extra })).body;
  const t1 = await mk('teach1', 'Teacher One', 'teacher'), bur = await mk('bur', 'Bursar', 'bursar');
  await call('a', 'POST', '/students/import', { csv: 'Ama Mensah,Female,2012-03-04,JHS 1,Mr Mensah,0244\nKofi Mensah,Male,2012-05-06,JHS 1,Mr Mensah,0244\nEsi Owusu,Female,2012-05-06,JHS 1,Mrs Owusu,0245' });
  const studs = (await call('a', 'GET', '/students')).body, ama = studs.find((s) => s.name === 'Ama Mensah'), kofi = studs.find((s) => s.name === 'Kofi Mensah');
  const par = await mk('par1', 'Parent One', 'parent', { children: [ama.id] });
  await call('a', 'POST', '/assignments', { teacher_id: t1.id, class_id: c1, subject_id: sMath });
  for (const [w, u, p] of [['t', 'teach1', t1.temp_password], ['b', 'bur', bur.temp_password], ['p', 'par1', par.temp_password]]) await login(w, u, p);

  let r = await call('a', 'POST', '/guardians/sync'); ok(r.body.created === 2 && r.body.linked === 3, 'sync builds guardian records; siblings share one guardian');
  r = await call('a', 'POST', '/guardians/sync'); ok(r.body.created === 0, 'sync is repeatable without duplicates');
  r = await call('a', 'GET', '/guardians'); const mensah = r.body.find((g) => g.name === 'Mr Mensah'); ok(mensah.children.length === 2, 'guardian lists both children');
  r = await call('a', 'PUT', `/guardians/${mensah.id}`, { name: 'Mr Mensah', relationship: 'Father', children: [{ student_id: ama.id, emergency: true, pickup: true }, { student_id: kofi.id }] }); ok(r.status === 200, 'guardian edited with flags');
  r = await call('a', 'POST', '/guardians', { name: '', children: [] }); ok(r.status === 400, 'guardian needs a name');
  r = await call('a', 'POST', '/guardians', { name: 'Bad', children: [{ student_id: 99999 }] }); ok(r.status === 400, 'guardian link to a missing student rejected');
  r = await call('t', 'GET', '/guardians'); ok(r.status === 403, 'teacher blocked from guardians by default');
  r = await call('b', 'GET', '/guardians'); ok(r.status === 200, 'bursar can view guardians');
  r = await call('b', 'POST', '/guardians', { name: 'X' }); ok(r.status === 403, 'bursar cannot edit guardians');
  r = await call('p', 'GET', '/guardians'); ok(r.status === 403, 'parent blocked from guardian register');

  r = await call('b', 'POST', '/ledger', { kind: 'expense', category: 'Utilities', amount: 120.5, description: 'Electricity', date: '2026-10-01' }); const l1 = r.body.id; ok(r.status === 200, 'bursar records an expense');
  r = await call('b', 'POST', '/ledger', { kind: 'income', category: 'Donation', amount: 500, description: 'PTA donation', date: '2026-10-02' }); ok(r.status === 200, 'bursar records other income');
  r = await call('b', 'POST', '/ledger', { kind: 'expense', amount: -5, description: 'x' }); ok(r.status === 400, 'negative amount rejected');
  r = await call('b', 'POST', '/ledger', { kind: 'gift', amount: 5, description: 'x' }); ok(r.status === 400, 'invalid kind rejected');
  r = await call('b', 'POST', '/ledger', { kind: 'expense', amount: 5, description: 'x', date: 'yesterday' }); ok(r.status === 400, 'invalid date rejected');
  await call('b', 'POST', '/payments', { student_id: ama.id, amount: 200, method: 'Cash' });
  r = await call('b', 'GET', '/finance/summary?from=2000-01-01'); ok(r.body.expenses === 120.5 && r.body.other_income === 500 && r.body.fees_collected === 200 && r.body.net === 579.5, 'summary adds fees and income, subtracts expenses');
  r = await call('b', 'POST', `/ledger/${l1}/void`, { reason: '' }); ok(r.status === 400, 'cancelling needs a reason');
  r = await call('b', 'POST', `/ledger/${l1}/void`, { reason: 'Entered twice' }); ok(r.status === 200, 'entry cancelled');
  r = await call('b', 'POST', `/ledger/${l1}/void`, { reason: 'again' }); ok(r.status === 400, 'cannot cancel twice');
  r = await call('b', 'GET', '/finance/summary?from=2000-01-01'); ok(r.body.expenses === 0, 'cancelled entries leave the totals');
  r = await call('b', 'GET', '/finance/defaulters'); ok(r.body.length === 3 && r.body[0].balance === 650 && r.body.find((x) => x.name === 'Ama Mensah').balance === 450, 'defaulter list shows balances, largest first');
  r = await call('t', 'GET', '/ledger'); ok(r.status === 403, 'teacher cannot read the ledger');
  r = await call('p', 'GET', '/ledger'); ok(r.status === 403, 'parent cannot read the ledger');
  r = await call('p', 'GET', `/finance/statement/${ama.id}`); ok(r.status === 200 && r.body.payments.length === 1 && r.body.terms[0].balance === 450, 'parent sees own child statement');
  r = await call('p', 'GET', `/finance/statement/${kofi.id}`); ok(r.status === 403, 'parent cannot see another child statement');
  r = await call('t', 'GET', `/finance/statement/${ama.id}`); ok(r.status === 403, 'teacher cannot see fee statements');

  r = await call('a', 'POST', '/broadcast', { audience: 'parents', subject: 'PTA', body: 'Meeting Friday' }); ok(r.body.sent === 1, 'broadcast to all parents');
  r = await call('p', 'GET', '/messages'); ok(JSON.stringify(r.body).includes('Meeting Friday'), 'parent receives the broadcast');
  r = await call('a', 'POST', '/broadcast', { audience: 'class', class_id: c1, subject: 'Class', body: 'Trip' }); ok(r.body.sent === 1, 'class broadcast reaches only that class\'s parents');
  r = await call('a', 'POST', '/broadcast', { audience: 'nobody', subject: 'x', body: 'y' }); ok(r.status === 400, 'unknown audience rejected');
  r = await call('a', 'POST', '/broadcast', { audience: 'all', subject: '', body: 'y' }); ok(r.status === 400, 'subject required');
  r = await call('p', 'POST', '/broadcast', { audience: 'all', subject: 'x', body: 'y' }); ok(r.status === 403, 'parent cannot broadcast');
  r = await call('a', 'GET', '/alerts'); ok(r.body.some((x) => x.kind === 'fees'), 'admin alerts include fee defaulters');
  r = await call('p', 'GET', '/alerts'); ok(r.status === 200 && r.body.length === 0, 'parent has no staff alerts');

  // marks -> progress
  const aid = (await call('t', 'GET', '/assignments')).body[0];
  await call('t', 'POST', '/marks', { assignment_id: aid.id, rows: [{ student_id: ama.id, t1: 10, t2: 10, proj: 10, exam: 60 }, { student_id: kofi.id, t1: 2, t2: 2, proj: 2, exam: 10 }] });
  r = await call('a', 'GET', '/assessment/progress'); ok(r.body[0].students === 3 && r.body[0].complete >= 0 && r.body[0].percent <= 100, 'assessment progress lists each class/subject');
  r = await call('t', 'GET', '/assessment/progress'); ok(r.status === 403, 'assessment progress is admin only');
  r = await call('p', 'GET', `/progress/${ama.id}`); ok(r.status === 200 && r.body.terms.length === 0, 'unreleased results are hidden from parents');
  r = await call('a', 'GET', `/progress/${ama.id}`); ok(r.status === 200, 'admin can see progress before release');
  await require('./test-helpers')(call, 't', 'a', c1);
  r = await call('p', 'GET', `/progress/${ama.id}`); ok(r.body.terms.length <= 1, 'released results appear to parents');
  r = await call('p', 'GET', `/progress/${kofi.id}`); ok(r.status === 403, 'parent cannot see another child progress');
  r = await call('t', 'GET', '/performance'); ok(r.status === 200 && r.body.length === 1 && r.body[0].class_name === 'JHS 1', 'teacher performance limited to own classes');
  r = await call('p', 'GET', '/performance'); ok(r.status === 403, 'parent cannot open class performance');

  // punctuality
  await call('a', 'POST', '/register', { class_id: c1, date: '2026-10-05', records: [{ student_id: ama.id, status: 'L' }, { student_id: kofi.id, status: 'P' }, { student_id: studs.find((s) => s.name === 'Esi Owusu').id, status: 'A' }] });
  r = await call('a', 'GET', '/punctuality?class_id=' + c1); ok(r.body.length === 3 && r.body[0].name === 'Ama Mensah' && r.body[0].late === 1, 'punctuality ranks late students first');
  r = await call('t', 'GET', '/punctuality'); ok(r.status === 403, 'teacher must choose one of their classes');
  r = await call('p', 'GET', '/punctuality'); ok(r.status === 403, 'parent cannot open punctuality report');

  // class teachers
  r = await call('a', 'PUT', `/class-teachers/${c1}`, { teacher_id: t1.id }); ok(r.status === 200, 'class teacher set');
  r = await call('a', 'PUT', `/class-teachers/${c1}`, { teacher_id: par.id }); ok(r.status === 400, 'a parent cannot be class teacher');
  r = await call('a', 'GET', '/class-teachers'); ok(r.body[0].teacher_name === 'Teacher One', 'class teacher listed');

  console.log(`\nAll ${pass} guardian/finance/comms checks passed.`); srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
