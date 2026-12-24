'use strict';
const assert = require('assert'), os = require('os'), path = require('path'), fs = require('fs');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sms6-')); process.env.ADMIN_PASSWORD = 'Admin#2026x'; process.env.PAYSTACK_SECRET_KEY = 'sk_test_x'; delete process.env.ANTHROPIC_API_KEY;
const app = require('./server'); const sess = {}; const srv = app.listen(0), base = `http://localhost:${srv.address().port}/api`;
async function call(who, method, url, body) {
  const r = await fetch(base + url, { method, headers: { 'x-requested-with': 'sms', 'content-type': 'application/json', cookie: sess[who] || '' }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) sess[who] = sc.split(';')[0]; let j = null; try { j = await r.json(); } catch {} return { status: r.status, body: j };
}
let pass = 0; const ok = (c, m) => { assert(c, 'FAILED: ' + m); pass++; console.log('  ok -', m); };
(async () => {
  const login = async (who, u, p) => { await call(who, 'POST', '/login', { username: u, password: p }); await call(who, 'POST', '/password', { current: p, next: 'NewPass#123' }); };
  await login('a', 'admin', 'Admin#2026x');
  await call('a', 'PUT', '/settings', { school_name: 'Test School', prefix: 'TS', year: '2026/2027', term: 'Term 1' });
  let r;
  console.log('v3.5');
  await call('a', 'POST', '/classes', { name: 'JHS 1' }); await call('a', 'POST', '/subjects', { name: 'Mathematics' });
  const cl = (await call('a', 'GET', '/classes')).body, J1 = cl[0].id;
  await call('a', 'POST', '/students/import', { csv: 'Ama Mensah,Female,2013-03-04,JHS 1,Mr Mensah,0244000001\nKofi Boateng,Male,2012-05-04,JHS 1,Mr B,0244000002' });
  const studs = (await call('a', 'GET', '/students')).body;
  const mk = async (u, name, role, extra = {}) => (await call('a', 'POST', '/users', { username: u, name, role, ...extra })).body;
  const tc = await mk('mensah', 'Mr Mensah', 'teacher'), pa = await mk('parent1', 'Mr Mensah Snr', 'parent', { children: [studs.find((x) => x.name === 'Ama Mensah').id] });
  for (const [w, u, p] of [['t', 'mensah', tc.temp_password], ['p', 'parent1', pa.temp_password]]) await login(w, u, p);
  // dashboard insights
  r = await call('a', 'GET', '/dashboard/insights'); ok(r.status === 200 && r.body.classes.length >= 1 && r.body.gender.length === 2 && r.body.fees && Array.isArray(r.body.birthdays), 'admin dashboard insights (classes, gender, fees, birthdays)');
  r = await call('t', 'GET', '/dashboard/insights'); ok(r.status === 200 && !r.body.fees, 'teachers get class insights without fee figures');
  r = await call('p', 'GET', '/dashboard/insights'); ok(r.status === 200 && Object.keys(r.body).length === 0, 'parents get no school-wide insights');
  // assistant
  r = await call('a', 'POST', '/assistant', { text: 'How do I release results?' }); ok(r.status === 200 && /Release all in class/.test(r.body.a) && r.body.go.length, 'assistant answers a how-to with a link');
  r = await call('a', 'POST', '/assistant', { text: 'how do I choose the grading system for cambridge' }); ok(/Grading system/i.test(r.body.a), 'assistant explains grading systems');
  r = await call('t', 'POST', '/assistant', { text: 'How do I release results?' }); ok(!/Release all in class/.test(r.body.a), 'a teacher is not given admin-only instructions');
  r = await call('p', 'POST', '/assistant', { text: 'how much do I owe in fees' }); ok(r.status === 200 && /Ama Mensah/.test(r.body.a) && !/Kofi/.test(r.body.a), 'parent sees only their own child fee balance');
  r = await call('t', 'POST', '/assistant', { text: 'which classes do I teach' }); ok(r.status === 200, 'teacher asks about own classes');
  r = await call('a', 'POST', '/assistant', { text: 'zzzz qqqq' }); ok(r.body.source === 'none' && r.body.suggest.length, 'unknown question gets a polite fallback with suggestions');
  r = await call('a', 'POST', '/assistant', { text: 'x'.repeat(5000) }); ok(r.status === 200, 'very long input is trimmed, not crashed');
  { const rr = await fetch(base + '/assistant', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'sms' }, body: '{"text":"hi"}' }); ok(rr.status === 401, 'assistant needs a login'); }
  for (let i = 0; i < 41; i++) r = await call('p', 'POST', '/assistant', { text: 'hello' }); ok(r.status === 429, 'assistant is rate limited per user');

  // ---- operations & welfare
  const sub = (await call('a', 'GET', '/subjects')).body[0].id, bu = await mk('bursar1', 'Mrs Bursar', 'bursar'); await login('b', 'bursar1', bu.temp_password);
  const tc2 = await mk('other', 'Mr Other', 'teacher'); await login('t2', 'other', tc2.temp_password);
  await call('a', 'POST', '/assignments/bulk', { teacher_id: tc.id, subject_ids: [sub], class_ids: [J1] });
  const ama = studs.find((x) => x.name === 'Ama Mensah').id, kofi = studs.find((x) => x.name === 'Kofi Boateng').id;
  // transport
  r = await call('a', 'POST', '/transport', { name: 'Route A - Spintex', vehicle: 'GT 1234-20', driver: 'Mr Driver', driver_phone: '0244111222', stops: 'Baatsona, Sakumono', fee: 150 }); const rt = r.body.id; ok(r.status === 200, 'admin adds a bus route');
  r = await call('a', 'POST', '/transport', { name: 'Route A - Spintex' }); ok(r.status === 400, 'duplicate route name rejected');
  r = await call('t', 'POST', '/transport', { name: 'X' }); ok(r.status === 403, 'teacher cannot add routes');
  r = await call('a', 'POST', `/transport/${rt}/riders`, { student_ids: [ama], stop: 'Baatsona' }); ok(r.body.added === 1, 'student put on the bus');
  r = await call('p', 'GET', '/transport'); ok(r.body[0].route && r.body[0].route.name === 'Route A - Spintex' && r.body[0].route.driver_phone, 'parent sees their child\'s route, driver and stop');
  r = await call('a', 'GET', `/transport/${rt}/riders`); ok(r.body.length === 1, 'rider list');
  // incidents
  r = await call('t', 'POST', '/incidents', { student_id: ama, kind: 'Minor', title: 'Late to class', description: 'Arrived 20 minutes late', action: 'Warning' }); const inc = r.body.id; ok(r.status === 200, 'teacher logs an incident for a student in their class');
  r = await call('t2', 'POST', '/incidents', { student_id: ama, title: 'x' }); ok(r.status === 403, 'a teacher outside the class cannot');
  r = await call('t', 'POST', '/incidents', { student_id: kofi, kind: 'Positive', title: 'Helped a classmate', share: false }); const inc2 = r.body.id;
  r = await call('p', 'GET', '/incidents'); ok(r.body.length === 1 && r.body[0].title === 'Late to class', 'parent sees the shared incident of their own child only');
  r = await call('t2', 'DELETE', `/incidents/${inc}`); ok(r.status === 403, 'another teacher cannot delete it');
  r = await call('t', 'DELETE', `/incidents/${inc}`); ok(r.status === 200, 'the author can');
  // sick bay
  r = await call('t', 'POST', '/sickbay', { student_id: ama, complaint: 'Headache', temperature: '37.8', treatment: 'Paracetamol, rested', outcome: 'Back to class', parent_notified: true }); ok(r.status === 200, 'sick bay visit recorded');
  r = await call('p', 'GET', '/sickbay'); ok(r.body.length === 1, 'parent sees their child\'s sick bay visit');
  r = await call('t2', 'GET', '/sickbay'); ok(r.body.length === 0, 'a teacher outside the class sees nothing');
  r = await call('b', 'GET', '/sickbay'); ok(r.status === 403, 'the bursar has no access to health records');
  // visitors
  r = await call('b', 'POST', '/visitors', { name: 'Mr Visitor', phone: '0200000000', purpose: 'Meet the head', to_see: 'Headmaster', badge: 'V12' }); const vis = r.body.id; ok(r.status === 200, 'front desk signs a visitor in');
  r = await call('b', 'POST', `/visitors/${vis}/out`); ok(r.status === 200, 'and out');
  r = await call('b', 'POST', `/visitors/${vis}/out`); ok(r.status === 400, 'cannot sign out twice');
  r = await call('t', 'GET', '/visitors'); ok(r.status === 403, 'teachers cannot read the visitor book');
  // staff leave
  const d = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  r = await call('t', 'POST', '/leave', { kind: 'Annual', from_date: d(10), to_date: d(14), reason: 'Family' }); const lv = r.body.id; ok(r.status === 200, 'teacher requests leave');
  r = await call('t', 'POST', '/leave', { kind: 'Annual', from_date: d(12), to_date: d(16) }); ok(r.status === 400, 'overlapping leave rejected');
  r = await call('t', 'POST', '/leave', { kind: 'Annual', from_date: d(20), to_date: d(18) }); ok(r.status === 400, 'end before start rejected');
  r = await call('t2', 'GET', '/leave'); ok(r.body.length === 0, 'staff see only their own leave');
  r = await call('t', 'POST', `/leave/${lv}/decide`, {}); ok(r.status === 403, 'a teacher cannot approve leave');
  r = await call('a', 'POST', `/leave/${lv}/decide`, { approve: true }); ok(r.body.status === 'Approved', 'admin approves');
  r = await call('a', 'POST', `/leave/${lv}/decide`, { approve: false }); ok(r.status === 400, 'a decision cannot be changed');
  // lesson plans
  r = await call('t', 'POST', '/lessons', { class_id: J1, subject_id: sub, week: 'Week 3', topic: 'Fractions', objectives: 'Add fractions', activities: 'Group work', submit: true }); const lp = r.body.id; ok(r.status === 200, 'teacher submits a lesson plan');
  r = await call('t', 'POST', '/lessons', { class_id: J1 + 99, topic: 'Nope' }); ok(r.status === 403, 'plans only for classes the teacher teaches');
  r = await call('t2', 'GET', '/lessons'); ok(r.body.length === 0, 'other teachers cannot read it');
  r = await call('a', 'GET', '/lessons'); ok(r.body.length === 1, 'admin sees submitted plans');
  r = await call('a', 'POST', `/lessons/${lp}/review`, { approve: false }); ok(r.status === 400, 'returning needs feedback');
  r = await call('a', 'POST', `/lessons/${lp}/review`, { approve: false, feedback: 'Add assessment' }); ok(r.body.status === 'Returned', 'admin returns it with feedback');
  r = await call('t', 'PUT', `/lessons/${lp}`, { class_id: J1, subject_id: sub, topic: 'Fractions', assessment: 'Quiz', submit: true }); ok(r.status === 200, 'teacher fixes and resubmits');
  r = await call('a', 'POST', `/lessons/${lp}/review`, { approve: true }); ok(r.body.status === 'Approved', 'approved');
  r = await call('t', 'PUT', `/lessons/${lp}`, { topic: 'Changed' }); ok(r.status === 400, 'an approved plan is locked');
  console.log(`\nAll ${pass} v3.5 checks passed.`); srv.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
