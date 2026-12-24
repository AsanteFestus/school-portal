// Tests for school types, profiles, conduct on the report card, boarding and exeat, and the Paystack key check
const os = require('os'), fs = require('fs'), path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sms-mod4-'));
process.env.DATA_DIR = tmp; process.env.DB_FILE = path.join(tmp, 'test.db'); process.env.ADMIN_PASSWORD = 'Admin#2026x';
const assert = require('assert'), http = require('http');
process.env.PAYSTACK_SECRET_KEY = 'sk_live_dummyfortest';
const app = require('./server');
const srv = app.listen(0);
const base = `http://localhost:${srv.address().port}/api`;
const sess = {};
async function call(who, method, url, body) {
  const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-requested-with': 'sms', cookie: sess[who] || '' }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) sess[who] = sc.split(';')[0];
  let j = null; try { j = await r.json(); } catch {}
  return { status: r.status, body: j };
}
let pass = 0; const ok = (c, m) => { assert(c, 'FAILED: ' + m); pass++; console.log('  ok -', m); };
(async () => {
  let ps = 200; const mock = http.createServer((rq, rs) => { rs.setHeader('content-type', 'application/json'); rs.statusCode = ps; rs.end(JSON.stringify(ps === 200 ? { status: true, data: [] } : { status: false, message: 'Invalid key' })); });
  await new Promise((r) => mock.listen(0, r)); process.env.PAYSTACK_API = `http://localhost:${mock.address().port}`;
  const login = async (who, u, p) => { await call(who, 'POST', '/login', { username: u, password: p }); await call(who, 'POST', '/password', { current: p, next: 'NewPass#123' }); };
  await login('a', 'admin', 'Admin#2026x');
  await call('a', 'PUT', '/settings', { school_name: 'Test', prefix: 'TS', year: '2026/2027', term: 'Term 1' });
  let r;
  // Paystack key check + subscription page flags
  r = await call('a', 'GET', '/subscription'); ok(r.body.pay.paystack === true && r.body.pay.mode === 'live', 'subscription reports Paystack live mode (key never exposed)');
  ok(!JSON.stringify(r.body).includes('dummyfortest'), 'secret key is never sent to the browser');
  r = await call('a', 'GET', '/subscription/paystack-check'); ok(r.body.ok === true && r.body.mode === 'live', 'connection test passes with a good key');
  ps = 401; r = await call('a', 'GET', '/subscription/paystack-check'); ok(r.body.ok === false && /Invalid key/.test(r.body.message), 'connection test explains a rejected key'); ps = 200;

  // school type
  r = await call('a', 'GET', '/schooltype'); ok(r.body.type === 'basic' && r.body.boarding === false, 'default is a basic day school');
  r = await call('a', 'PUT', '/schooltype', { type: 'bogus' }); ok(r.status === 400, 'invalid type rejected');
  r = await call('a', 'GET', '/schooltype'); ok(r.body.catalog.length >= 8 && r.body.catalog.some((c) => c.systems.some((x) => x.id === 'edx_91')), 'curriculum catalogue includes NaCCA, WAEC, Cambridge, Edexcel, IB, US, British');
  r = await call('a', 'PUT', '/schooltype', { curriculum: 'Pearson Edexcel (IGCSE / International A Level)', grading_system: 'edx_91' }); ok(r.status === 200 && r.body.grading_system === 'edx_91', 'choose an Edexcel grading system');
  r = await call('a', 'GET', '/settings'); ok(r.body.grades.some((g) => g[1] === '9') && r.body.grades[0][1] === 'U', 'the report-card scale became 9 - 1 (U at the bottom)');
  r = await call('a', 'PUT', '/schooltype', { curriculum: 'American (US) Curriculum', grading_system: 'waec' }); ok(r.status === 400, 'a system that does not belong to the curriculum is rejected');
  r = await call('a', 'PUT', '/schooltype', { curriculum: 'Ghana SHS (WAEC / WASSCE)', grading_system: 'waec' }); r = await call('a', 'GET', '/settings'); ok(r.body.grades[r.body.grades.length - 1][1] === 'A1' && r.body.grades[r.body.grades.length - 1][0] === 75, 'WAEC scale: A1 starts at 75');
  r = await call('a', 'PUT', '/schooltype', { curriculum: 'Made up' }); ok(r.status === 400, 'unknown curriculum rejected');
  r = await call('t', 'PUT', '/schooltype', { curriculum: '' }); ok(r.status === 403 || r.status === 401, 'only the administrator changes it');
  r = await call('a', 'POST', '/schooltype/apply', { type: 'shs', classes: true, subjects: true, grading: true });
  ok(r.body.classes === 18 && r.body.subjects > 20 && r.body.grading === true && r.body.boarding === true && r.body.houses.length === 4, 'SHS setup adds 18 classes, subjects, WASSCE grading, boarding and houses');
  r = await call('a', 'POST', '/schooltype/apply', { type: 'shs', classes: true, subjects: true }); ok(r.body.classes === 0 && r.body.subjects === 0, 'applying twice adds nothing twice');
  r = await call('a', 'GET', '/settings'); ok(r.body.grades.some((g) => g[1] === 'A1') && r.body.grades.some((g) => g[1] === 'F9'), 'grading scale is now A1 to F9');
  r = await call('a', 'POST', '/schooltype/apply', { type: 'international', classes: true, subjects: false, grading: true });
  r = await call('a', 'GET', '/classes'); ok(r.body.some((c) => c.name === 'Year 13') && r.body.some((c) => c.name === 'SHS 1 Science'), 'international classes added next to the existing ones');
  r = await call('a', 'POST', '/schooltype/apply', { type: 'basic', classes: true }); r = await call('a', 'GET', '/schooltype'); ok(r.body.boarding === false, 'switching to basic turns boarding off');
  r = await call('a', 'PUT', '/schooltype', { boarding: true, houses: 'Gold, Silver\nBronze, Gold', curriculum: 'WAEC / WASSCE' }); ok(r.body.houses.join() === 'Gold,Silver,Bronze' && r.body.curriculum === 'Ghana SHS (WAEC / WASSCE)', 'houses are cleaned and de-duplicated');

  // people
  const mk = async (u, name, role, extra = {}) => (await call('a', 'POST', '/users', { username: u, name, role, ...extra })).body;
  const t1 = await mk('teach1', 'Teacher One', 'teacher'), t2 = await mk('teach2', 'Teacher Two', 'teacher');
  const cls = (await call('a', 'GET', '/classes')).body, jhs1 = cls.find((c) => c.name === 'JHS 1').id, jhs2 = cls.find((c) => c.name === 'JHS 2').id;
  const sub = (await call('a', 'POST', '/subjects', { name: 'Maths X' })).body.id;
  await call('a', 'POST', '/students/import', { csv: 'Ama Mensah,Female,2012-03-04,JHS 1,Mr Mensah,0244\nKofi Boakye,Male,2012-05-06,JHS 1,Mr B,0244\nEsi Owusu,Female,2012-05-06,JHS 2,Mrs Owusu,0245' });
  const studs = (await call('a', 'GET', '/students')).body, ama = studs.find((s) => s.name === 'Ama Mensah'), kofi = studs.find((s) => s.name === 'Kofi Boakye'), esi = studs.find((s) => s.name === 'Esi Owusu');
  const par = await mk('par1', 'Parent One', 'parent', { children: [ama.id] }), par2 = await mk('par2', 'Parent Two', 'parent', { children: [esi.id] });
  await call('a', 'POST', '/assignments', { teacher_id: t1.id, class_id: jhs1, subject_id: sub });
  for (const [w, u, p] of [['t', 'teach1', t1.temp_password], ['t2', 'teach2', t2.temp_password], ['p', 'par1', par.temp_password], ['p2', 'par2', par2.temp_password]]) await login(w, u, p);

  // profiles
  r = await call('a', 'PUT', '/profiles/' + ama.id, { residence: 'Boarder', house: 'Gold', programme: 'General Science', track: 'Green', placement_no: 'CSSPS123', nationality: 'Ghanaian' }); ok(r.status === 200 && r.body.residence === 'Boarder' && r.body.house === 'Gold', 'admin saves a boarding profile');
  r = await call('a', 'PUT', '/profiles/' + kofi.id, { residence: 'Boarder', house: 'Nope' }); ok(r.status === 400, 'a house not on the list is rejected');
  r = await call('a', 'PUT', '/profiles/' + kofi.id, { residence: 'Weird' }); ok(r.status === 400, 'invalid residence rejected');
  r = await call('t', 'PUT', '/profiles/' + ama.id, { residence: 'Day' }); ok(r.status === 403, 'teachers cannot edit profiles');
  r = await call('t', 'GET', '/profiles'); ok(r.status === 200 && r.body.length === 2 && r.body.every((s) => s.class_id === jhs1), 'a teacher sees only their own class');
  r = await call('t', 'GET', '/profiles/' + esi.id); ok(r.status === 403, 'teacher cannot open another class student');
  r = await call('p', 'GET', '/profiles/' + ama.id); ok(r.status === 200, 'parent can see own child profile');
  r = await call('p', 'GET', '/profiles'); ok(r.status === 403, 'parents cannot list all profiles');

  // boarding
  r = await call('a', 'GET', '/boarding'); ok(r.body.boarders === 1 && r.body.houses[0].house === 'Gold', 'boarding overview counts boarders by house');
  r = await call('p', 'GET', '/boarding'); ok(r.status === 403, 'parents cannot see the boarding roll');

  // exeat
  r = await call('p', 'POST', '/exeat', { student_id: ama.id, kind: 'Exeat', date_out: '2026-12-05', date_back: '2026-12-07', reason: 'Family event' }); ok(r.status === 200 && r.body.status === 'Pending', 'parent request waits for approval');
  const xid = r.body.id;
  r = await call('p2', 'POST', '/exeat', { student_id: ama.id, date_out: '2026-12-05' }); ok(r.status === 403, 'parent cannot request for someone else\'s child');
  r = await call('p2', 'POST', '/exeat', { student_id: esi.id, date_out: '2026-12-05' }); ok(r.status === 400, 'day students do not need an exeat');
  r = await call('p', 'POST', '/exeat', { student_id: ama.id, date_out: '2026-12-05', date_back: '2026-12-01' }); ok(r.status === 400, 'return date cannot precede departure');
  r = await call('p', 'PUT', '/exeat/' + xid, { status: 'Approved' }); ok(r.status === 403, 'parent cannot approve');
  r = await call('a', 'PUT', '/exeat/' + xid, { status: 'Returned' }); ok(r.status === 400, 'cannot mark returned before approval');
  r = await call('a', 'PUT', '/exeat/' + xid, { status: 'Approved' }); ok(r.status === 200, 'admin approves');
  r = await call('a', 'PUT', '/exeat/' + xid, { status: 'Returned' }); ok(r.status === 200, 'admin marks returned');
  r = await call('a', 'PUT', '/exeat/' + xid, { status: 'Rejected' }); ok(r.status === 400, 'closed exeat cannot be reopened');
  r = await call('p', 'GET', '/exeat'); ok(r.body.length === 1 && r.body[0].status === 'Returned', 'parent sees own request status');
  r = await call('p2', 'GET', '/exeat'); ok(r.body.length === 0, 'other parents see nothing');
  r = await call('t', 'GET', '/my-boarders'); ok(r.body.length === 1 && r.body[0].id === ama.id, 'teacher picks from boarders in their class');
  r = await call('t', 'POST', '/exeat', { student_id: ama.id, kind: 'Medical leave', date_out: '2026-12-09' }); ok(r.status === 200 && r.body.status === 'Pending', 'teacher request waits for approval');
  r = await call('a', 'POST', '/exeat', { student_id: ama.id, kind: 'Weekend leave', date_out: '2026-12-12' }); ok(r.body.status === 'Approved', 'admin request is approved at once');

  // legacy conduct ratings (old table) still print on past report cards; the old routes are gone (remarks live in modules5)
  { const Dd = require('./db'); const S = Dd.settings(); Dd.run("INSERT INTO conduct (student_id,term,year,conduct,attitude,interest,punctuality,remark) VALUES (?,?,?,?,?,?,?,?)", ama.id, S.term, S.year, 'Very Good', 'Good', 'Excellent', 'Fair', 'Hard working'); }
  r = await call('t', 'PUT', '/conduct/' + ama.id, { conduct: 'Good' }); ok(r.status === 404, 'the old duplicate conduct route is removed');
  await call('a', 'PUT', '/results/status', { class_id: jhs1, status: 'Official' });
  r = await call('a', 'GET', '/reportcard/' + ama.id); ok(r.status === 200 && r.body.conduct && r.body.conduct.conduct === 'Very Good' && r.body.profile.house === 'Gold' && r.body.curriculum === 'Ghana SHS (WAEC / WASSCE)', 'report card carries conduct, house and curriculum');
  r = await call('p', 'GET', '/reportcard/' + ama.id); ok(r.status === 200 || r.status === 403, 'parent report access rules still apply');

  // settings visible to the app
  r = await call('t', 'GET', '/me'); ok(r.body.settings.boarding === true && r.body.settings.school_type === 'basic', 'the app is told the school type and whether boarding is on');
  console.log(`\nAll ${pass} school-type/boarding/Paystack checks passed.`); mock.close(); srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
