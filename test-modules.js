// Tests for the additional modules: `npm test` runs this after test.js
const os = require('os'), fs = require('fs'), path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sms-mod-'));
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
  const c1 = (await call('a', 'POST', '/classes', { name: 'JHS 1', fee: 650 })).body.id, c2 = (await call('a', 'POST', '/classes', { name: 'JHS 2', fee: 700 })).body.id;
  const c3 = (await call('a', 'POST', '/classes', { name: 'JHS 3', fee: 750 })).body.id;
  const sMath = (await call('a', 'POST', '/subjects', { name: 'Mathematics' })).body.id, sEng = (await call('a', 'POST', '/subjects', { name: 'English' })).body.id;
  const mk = async (u, name, role, extra = {}) => { const r = await call('a', 'POST', '/users', { username: u, name, role, ...extra }); return r.body; };
  const t1 = await mk('teach1', 'Teacher One', 'teacher'), t2 = await mk('teach2', 'Teacher Two', 'teacher'), bur = await mk('bur', 'Bursar', 'bursar');
  await call('a', 'POST', '/students/import', { csv: 'Ama Mensah,Female,2012-03-04,JHS 1,Mr Mensah,0244\nKofi Owusu,Male,2012-05-06,JHS 2,Mrs Owusu,0245' });
  const studs = (await call('a', 'GET', '/students')).body, ama = studs.find((s) => s.name === 'Ama Mensah'), kofi = studs.find((s) => s.name === 'Kofi Owusu');
  const par = await mk('par1', 'Parent One', 'parent', { children: [ama.id] });
  await call('a', 'POST', '/assignments', { teacher_id: t1.id, class_id: c1, subject_id: sMath });
  for (const [w, u, p] of [['t', 'teach1', t1.temp_password], ['t2', 'teach2', t2.temp_password], ['b', 'bur', bur.temp_password], ['p', 'par1', par.temp_password]]) await login(w, u, p);

  // ---- permissions
  let r = await call('t', 'GET', '/my-access'); ok(r.body.timetable === 'view' && r.body.staff === 'none' && r.body.contactlog === 'manage', 'teacher default access: timetable view, staff none');
  r = await call('t', 'GET', '/staff'); ok(r.status === 403, 'teacher blocked from staff register by default');
  r = await call('p', 'GET', '/library/books'); ok(r.status === 403, 'parent blocked from library by default');
  r = await call('t', 'PUT', '/permissions', { perms: {} }); ok(r.status === 403, 'only admin can change permissions');
  r = await call('a', 'PUT', '/permissions', { perms: { teacher: { staff: 'superuser' } } }); ok(r.status === 400, 'invalid permission level rejected');
  r = await call('a', 'PUT', '/permissions', { perms: { teacher: { staff: 'view', timetable: 'view', exams: 'view', library: 'manage', contactlog: 'manage' } } });
  ok(r.status === 200, 'admin saves permissions');
  r = await call('t', 'GET', '/staff'); ok(r.status === 200, 'teacher can now view staff after grant');
  r = await call('t', 'POST', '/staff', { name: 'X' }); ok(r.status === 403, 'view-level teacher cannot add staff');
  r = await call('t', 'GET', '/library/books'); ok(r.status === 200, 'library permission granted to teacher');
  r = await call('a', 'GET', '/my-access'); ok(Object.values(r.body).every((v) => v === 'manage'), 'admin has manage on every module');

  // ---- staff
  r = await call('a', 'POST', '/staff', { name: 'Grace Boateng', kind: 'Non-teaching', role_title: 'Secretary', phone: '0200', status: 'Active' }); ok(r.status === 200, 'staff member added');
  r = await call('a', 'GET', '/staff'); ok(r.body[0].staff_no === 'STF000001' && r.body[0].kind === 'Non-teaching', 'staff number generated');
  r = await call('a', 'POST', '/staff', { name: 'Linked', user_id: 99999 }); ok(r.status === 400, 'staff linked to a non-existent login rejected');

  // ---- admissions, enrolment, promotion
  r = await call('a', 'POST', '/admissions', { name: 'Esi Quaye', gender: 'Female', dob: '2013-01-02', class_id: c1, guardian: 'Mr Quaye', contact: '0555' }); const app1 = r.body.id; ok(r.status === 200, 'application recorded');
  r = await call('a', 'POST', `/admissions/${app1}/enrol`); ok(r.status === 400, 'cannot enrol before acceptance');
  await call('a', 'PUT', `/admissions/${app1}`, { name: 'Esi Quaye', gender: 'Female', dob: '2013-01-02', class_id: c1, status: 'Accepted' });
  r = await call('a', 'POST', `/admissions/${app1}/enrol`); ok(r.status === 200 && /^TS\d{6}$/.test(r.body.code), 'accepted applicant enrolled with a student ID');
  r = await call('a', 'POST', `/admissions/${app1}/enrol`); ok(r.status === 400, 'cannot enrol the same applicant twice');
  r = await call('a', 'GET', '/students?class_id=' + c1); ok(r.body.some((s) => s.name === 'Esi Quaye'), 'enrolled applicant appears in the student register');
  r = await call('a', 'POST', '/promotion', { from_class_id: c1, to_class_id: c2, student_ids: (await call('a', 'GET', '/promotion/students?class_id=' + c1)).body.map((s) => s.id) });
  ok(r.body.moved === 2, 'promotion moved the JHS 1 students to JHS 2');
  r = await call('a', 'POST', '/promotion', { from_class_id: c2, to_class_id: c2, student_ids: [ama.id] }); ok(r.status === 400, 'promoting into the same class rejected');
  r = await call('a', 'POST', '/promotion', { from_class_id: c2, graduate: true, student_ids: [kofi.id] }); ok(r.body.moved === 1, 'graduation recorded');
  r = await call('a', 'GET', '/students'); ok(r.body.find((s) => s.id === kofi.id).status === 'Graduated', 'graduated student status changed');
  r = await call('a', 'GET', '/enrolments'); ok(r.body.some((x) => x.action === 'Admitted') && r.body.some((x) => x.action === 'Promoted') && r.body.some((x) => x.action === 'Graduated'), 'enrolment history lists admission, promotion and graduation');

  // ---- academic years and streams
  r = await call('a', 'POST', '/academic/years', { name: '2027/2028', start_date: '2027-09-01', end_date: '2028-07-31' }); const y = r.body.id; ok(r.status === 200, 'academic year added');
  r = await call('a', 'POST', '/academic/years', { name: '2027/2029' }); ok(r.status === 400, 'invalid academic year format rejected');
  r = await call('a', 'POST', '/academic/years', { name: '2028/2029', start_date: '2029-01-01', end_date: '2028-01-01' }); ok(r.status === 400, 'end date before start date rejected');
  r = await call('a', 'POST', `/academic/years/${y}/current`); r = await call('a', 'GET', '/settings'); ok(r.body.year === '2027/2028', 'setting the current year updates school settings');
  r = await call('a', 'DELETE', `/academic/years/${y}`); ok(r.status === 400, 'cannot delete the current academic year');
  const st1 = (await call('a', 'POST', '/streams', { class_id: c2, name: 'A' })).body.id; await call('a', 'POST', '/streams', { class_id: c2, name: 'B' });
  r = await call('a', 'POST', '/streams', { class_id: c2, name: 'A' }); ok(r.status === 409, 'duplicate stream rejected');
  r = await call('a', 'POST', '/streams/assign', { assignments: [{ student_id: ama.id, stream_id: st1 }] }); ok(r.body.saved === 1, 'student assigned to a stream');
  const other = (await call('a', 'POST', '/streams', { class_id: c3, name: 'A' })).body.id;
  r = await call('a', 'POST', '/streams/assign', { assignments: [{ student_id: ama.id, stream_id: other }] }); ok(r.body.saved === 0, 'stream from a different class is refused');
  await call('a', 'POST', `/academic/years/${(await call('a', 'GET', '/academic')).body.years[0].id}/current`);
  await call('a', 'PUT', '/settings', { year: '2026/2027' });

  // ---- exams
  const ex = { name: 'End of term', class_id: c2, subject_id: sMath, exam_date: '2026-12-01', start_time: '09:00', duration: 120, venue: 'Hall', invigilator_id: t1.id };
  r = await call('a', 'POST', '/exams', ex); const e1 = r.body.id; ok(r.status === 200, 'exam scheduled');
  r = await call('a', 'POST', '/exams', { ...ex, subject_id: sEng, start_time: '10:00', invigilator_id: t2.id }); ok(r.status === 400 && /already has/.test(r.body.error), 'exam clash for the same class rejected');
  r = await call('a', 'POST', '/exams', { ...ex, class_id: c3, subject_id: sEng, start_time: '10:00' }); ok(r.status === 400 && /invigilat/.test(r.body.error), 'invigilator double-booking rejected');
  r = await call('a', 'POST', '/exams', { ...ex, class_id: c3, subject_id: sEng, start_time: '11:30', invigilator_id: t2.id }); ok(r.status === 200, 'non-overlapping exam accepted');
  r = await call('a', 'POST', '/exams', { ...ex, start_time: '25:00' }); ok(r.status === 400, 'invalid time rejected');
  r = await call('a', 'PUT', `/exams/${e1}`, { ...ex, venue: 'Lab' }); ok(r.status === 200, 'editing an exam does not clash with itself');
  r = await call('p', 'GET', '/exams'); ok(r.status === 200 && r.body.length === 1 && r.body[0].class_name === 'JHS 2', 'parent sees exams only for their child\'s class (JHS 2 after the promotion)');
  await call('a', 'PUT', `/students/${ama.id}`, { name: 'Ama Mensah', class_id: c3, status: 'Active' });
  r = await call('p', 'GET', '/exams'); ok(r.body.length === 1 && r.body[0].class_name === 'JHS 3', 'parent now sees only exams for the child\'s current class');
  r = await call('p', 'POST', '/exams', ex); ok(r.status === 403, 'parent cannot schedule exams');

  // ---- timetable
  const slot = { class_id: c1, day: 1, period: 1, subject_id: sMath, teacher_id: t1.id, room: 'Room 1', start_time: '07:30', end_time: '08:15' };
  r = await call('a', 'POST', '/timetable', slot); ok(r.status === 200, 'timetable slot saved');
  r = await call('a', 'POST', '/timetable', { ...slot, class_id: c2 }); ok(r.status === 400 && /already teaching/.test(r.body.error), 'teacher double-booking rejected');
  r = await call('a', 'POST', '/timetable', { ...slot, class_id: c2, teacher_id: t2.id }); ok(r.status === 400 && /already used/.test(r.body.error), 'room double-booking rejected');
  r = await call('a', 'POST', '/timetable', { ...slot, class_id: c2, teacher_id: t2.id, room: 'Room 2' }); ok(r.status === 200, 'different teacher and room accepted');
  r = await call('a', 'POST', '/timetable', { ...slot, subject_id: sEng }); r = await call('a', 'GET', '/timetable?class_id=' + c1); ok(r.body.length === 1 && r.body[0].subject_name === 'English', 'saving the same slot again updates it');
  r = await call('t', 'GET', '/timetable?teacher_id=' + t1.id); ok(r.status === 200 && r.body.length === 1, 'teacher timetable view works');
  r = await call('a', 'POST', '/timetable', { ...slot, day: 9 }); ok(r.status === 400, 'invalid day rejected');
  r = await call('p', 'GET', '/timetable?class_id=' + c1); ok(r.status === 403, 'parent cannot see another class timetable');
  r = await call('p', 'GET', '/timetable?class_id=' + c3); ok(r.status === 200, 'parent can see their child\'s class timetable');
  r = await call('p', 'GET', '/timetable/classes'); ok(r.body.length === 1 && r.body[0].id === c3, 'parent class list is limited to their child');

  // ---- library
  const esi = (await call('a', 'GET', '/students')).body.find((s) => s.name === 'Esi Quaye');
  r = await call('a', 'POST', '/library/books', { title: 'Things Fall Apart', author: 'Chinua Achebe', copies: 1 }); const b1 = r.body.id; ok(r.status === 200, 'book added');
  r = await call('t', 'POST', '/library/loans', { book_id: b1, student_id: ama.id }); ok(r.status === 200, 'teacher with manage access issues a book');
  r = await call('a', 'POST', '/library/loans', { book_id: b1, student_id: esi.id }); ok(r.status === 400 && /available/.test(r.body.error), 'no copies left: second loan refused');
  r = await call('a', 'POST', '/library/loans', { book_id: b1, student_id: esi.id, due_on: '2020-01-01' }); ok(r.status === 400, 'loan with a past due date refused');
  r = await call('a', 'GET', '/library/books'); ok(r.body[0].available === 0, 'availability counts open loans');
  r = await call('a', 'PUT', `/library/books/${b1}`, { title: 'Things Fall Apart', copies: 1 }); ok(r.status === 200, 'book edited');
  r = await call('a', 'DELETE', `/library/books/${b1}`); ok(r.status === 400, 'book with loan history cannot be deleted');
  const loanId = (await call('a', 'GET', '/library/loans?open=1')).body[0].id;
  r = await call('a', 'POST', '/library/loans', { book_id: b1, student_id: ama.id }); ok(r.status === 400, 'student cannot borrow the same book twice');
  r = await call('a', 'POST', `/library/loans/${loanId}/return`); ok(r.status === 200, 'book returned');
  r = await call('a', 'POST', `/library/loans/${loanId}/return`); ok(r.status === 400, 'cannot return twice');
  await call('a', 'PUT', '/permissions', { perms: { teacher: { library: 'view' }, parent: { library: 'view' } } });
  await call('a', 'POST', '/library/loans', { book_id: b1, student_id: ama.id });
  await call('a', 'POST', '/library/loans', { book_id: (await call('a', 'POST', '/library/books', { title: 'Second', copies: 2 })).body.id, student_id: esi.id });
  r = await call('p', 'GET', '/library/loans'); ok(r.status === 200 && r.body.length === 2 && r.body.every((l) => l.student_id === ama.id), 'parent only sees their own child\'s loans');
  r = await call('p', 'POST', '/library/loans', { book_id: b1, student_id: ama.id }); ok(r.status === 403, 'parent cannot issue books');

  // ---- inventory and assets
  r = await call('a', 'POST', '/inventory/items', { name: 'Chalk', quantity: 10, min_level: 5, unit: 'box' }); const i1 = r.body.id; ok(r.status === 200, 'stock item added');
  r = await call('a', 'POST', `/inventory/items/${i1}/adjust`, { change: -20, reason: 'Used' }); ok(r.status === 400, 'cannot remove more stock than exists');
  r = await call('a', 'POST', `/inventory/items/${i1}/adjust`, { change: -6, reason: 'Used in classes' }); ok(r.body.quantity === 4, 'stock reduced');
  r = await call('a', 'GET', '/inventory/items'); ok(r.body[0].low === 1, 'item at or below reorder level is flagged low');
  r = await call('a', 'POST', `/inventory/items/${i1}/adjust`, { change: 1.5, reason: 'x' }); ok(r.status === 400, 'fractional stock change rejected');
  r = await call('a', 'GET', `/inventory/items/${i1}/moves`); ok(r.body.length === 2, 'stock history recorded (opening + usage)');
  r = await call('a', 'POST', '/inventory/assets', { tag: 'pc-001', name: 'Laptop', value: 3500, status: 'Active' }); ok(r.status === 200, 'asset registered');
  r = await call('a', 'POST', '/inventory/assets', { tag: 'PC-001', name: 'Another' }); ok(r.status === 409, 'duplicate asset tag rejected (case-insensitive)');
  r = await call('a', 'POST', '/inventory/assets', { tag: 'PC-002', name: 'X', value: -5 }); ok(r.status === 400, 'negative asset value rejected');
  r = await call('t', 'GET', '/inventory/items'); ok(r.status === 403, 'teacher cannot view inventory by default');

  // ---- contact log
  await call('a', 'PUT', '/permissions', { perms: { teacher: { contactlog: 'manage' } } });
  r = await call('t', 'POST', '/contactlog', { student_id: ama.id, kind: 'Phone call', summary: 'Spoke to parent about homework' }); ok(r.status === 403, 'teacher cannot log contact for a student outside their classes');
  await call('a', 'POST', '/assignments', { teacher_id: t1.id, class_id: c3, subject_id: sEng });
  r = await call('t', 'POST', '/contactlog', { student_id: ama.id, kind: 'Phone call', summary: '=cmd|"/c calc"!A1 homework talk' }); ok(r.status === 200, 'teacher logs contact for a student in their class');
  r = await call('t2', 'GET', '/contactlog'); ok(r.status === 200 && r.body.length === 0, 'another teacher does not see that record');
  r = await call('t', 'GET', '/contactlog/students'); ok(r.body.some((s) => s.id === ama.id) && !r.body.some((s) => s.id === kofi.id), 'contact log student list limited to own classes');
  r = await call('t2', 'DELETE', `/contactlog/${(await call('a', 'GET', '/contactlog')).body[0].id}`); ok(r.status === 403, 'cannot delete someone else\'s contact record');
  r = await call('p', 'GET', '/contactlog'); ok(r.status === 403, 'parents cannot read the internal contact log');

  // ---- reports and exports
  r = await call('a', 'GET', '/reports/summary'); ok(r.status === 200 && Array.isArray(r.body.classes) && r.body.classes.length === 3 && r.body.library.open_loans >= 1, 'summary report built');
  r = await call('a', 'GET', '/export/students'); ok(r.status === 200 && r.body.includes('Ama Mensah') && r.body.startsWith('ID,Name'), 'students CSV export');
  r = await call('a', 'GET', '/export/contact_log'); ok(r.body.includes("'=cmd"), 'CSV cells starting with = are neutralised (formula injection)');
  r = await call('b', 'GET', '/export/students'); ok(r.status === 403, 'bursar cannot export students');
  r = await call('b', 'GET', '/export/fees'); ok(r.status === 200, 'bursar can export fees');
  r = await call('p', 'GET', '/export/fees'); ok(r.status === 403, 'parent cannot export anything');
  r = await call('a', 'GET', '/export/nothing'); ok(r.status === 404, 'unknown report is a 404');
  r = await call('b', 'GET', '/export-list'); ok(JSON.stringify(r.body.sort()) === JSON.stringify(['fees', 'payments']), 'bursar sees only finance exports');

  // ---- branding
  r = await call('a', 'PUT', '/branding', { color: 'red' }); ok(r.status === 400, 'invalid brand colour rejected');
  r = await call('a', 'PUT', '/branding', { logo: 'data:image/svg+xml;base64,PHN2Zz4=' }); ok(r.status === 400, 'SVG logo rejected (only png/jpg/webp)');
  r = await call('a', 'PUT', '/branding', { logo: 'data:image/png;base64,iVBORw0KGgo=", x:url(//evil)' }); ok(r.status === 400, 'logo data URL with injected characters rejected');
  r = await call('a', 'PUT', '/branding', { color: '#0b6e4f', logo: 'data:image/png;base64,iVBORw0KGgo=' }); ok(r.status === 200, 'valid colour and logo saved');
  r = await call('anon', 'GET', '/branding'); ok(r.status === 200 && r.body.color === '#0b6e4f' && r.body.school_name === 'Test School', 'branding is readable on the login page (no login needed)');
  r = await call('t', 'PUT', '/branding', { color: '#000000' }); ok(r.status === 403, 'teacher cannot change branding');

  // ---- backup and restore
  await call('a', 'PUT', '/branding', { color: '', logo: '' });
  const bk = await fetch(base + '/backup', { headers: { cookie: sess.a } }); const bkBuf = Buffer.from(await bk.arrayBuffer()); ok(bk.status === 200 && bkBuf.length > 1000, 'backup downloaded');
  const before = (await call('a', 'GET', '/students')).body.length;
  await call('a', 'POST', '/students', { name: 'Added After Backup', class_id: c1 });
  ok((await call('a', 'GET', '/students')).body.length === before + 1, 'a student was added after the backup');
  const up = (body, h = {}) => fetch(base + '/restore/upload', { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-requested-with': 'sms', cookie: sess.a, ...h }, body });
  r = await up(bkBuf); ok(r.status === 400, 'restore refused without typed confirmation');
  r = await up(Buffer.from('this is definitely not a database file, just text. '.repeat(10)), { 'x-confirm': 'RESTORE' }); ok(r.status === 400, 'non-database file rejected');
  const t = await fetch(base + '/restore/upload', { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-requested-with': 'sms', cookie: sess.t, 'x-confirm': 'RESTORE' }, body: bkBuf }); ok(t.status === 403, 'teacher cannot restore');
  r = await up(bkBuf, { 'x-confirm': 'RESTORE' }); const rj = await r.json(); ok(r.status === 200 && /^pre-restore-/.test(rj.safety_copy), 'restore succeeds and a safety copy is kept');
  ok((await call('a', 'GET', '/students')).body.length === before, 'student added after the backup is gone: data returned to the backup state');
  ok((await call('a', 'GET', '/exams')).body.length === 2, 'new-module data (exams) restored too');
  ok((await call('a', 'GET', '/audit')).body.some((x) => x.action === 'restore'), 'the audit trail survives and records the restore');
  r = await call('a', 'GET', '/backups'); ok(r.body.some((b) => b.name === rj.safety_copy), 'safety copy is listed under server backups');
  r = await call('a', 'POST', '/restore/auto', { name: '../../etc/passwd' }, { 'x-confirm': 'RESTORE' }); ok(r.status === 404, 'restore from server backups rejects path tricks');
  r = await call('a', 'POST', '/restore/auto', { name: rj.safety_copy }, { 'x-confirm': 'RESTORE' }); ok(r.status === 200 && (await call('a', 'GET', '/students')).body.length === before + 1, 'restoring the safety copy brings the later student back');

  console.log(`\nAll ${pass} module checks passed.`); srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
