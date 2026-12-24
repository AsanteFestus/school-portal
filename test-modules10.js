// v3.8: many schools on one installation, Exam Officer / Transport Manager, SMS cap, documents, analytics, report builder.
const os = require('os'), fs = require('fs'), path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sms-mod10-'));
process.env.NODE_ENV = 'test'; process.env.DATA_DIR = tmp; process.env.DB_FILE = path.join(tmp, 'test.db'); process.env.ADMIN_PASSWORD = 'Admin#2026x'; process.env.MULTI_SCHOOL = '1'; process.env.DEVELOPER_PASSWORD = 'Dev#Festech2026x';
const assert = require('assert'); const app = require('./server'), D = require('./db');
const srv = app.listen(0); const base = `http://localhost:${srv.address().port}/api`; const sess = {};
async function call(who, method, url, body, tenant = 'main', raw) { const h = { 'x-requested-with': 'sms', cookie: sess[who] || '', 'x-tenant': tenant }; if (!raw) h['content-type'] = 'application/json'; else Object.assign(h, raw.headers); const r = await fetch(base + url, { method, headers: h, body: raw ? raw.body : body ? JSON.stringify(body) : undefined }); const sc = r.headers.get('set-cookie'); if (sc) sess[who] = sc.split(';')[0]; let j = null; try { j = await r.json(); } catch {} return { status: r.status, body: j }; }
let n = 0; const ok = (c, m) => { n++; try { assert.ok(c, 'FAILED: ' + m); console.log('  ok - ' + m); } catch (e) { console.log(e.message); process.exit(1); } };
const login = async (who, u, pw, t = 'main') => { const r = await call(who, 'POST', '/login', { username: u, password: pw }, t); if (r.body && r.body.must_change) await call(who, 'POST', '/password', { current: pw, next: 'NewPass#123x' }, t); return r; };
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
(async () => {
  await login('a', 'admin', 'Admin#2026x');
  const c1 = (await call('a', 'POST', '/classes', { name: 'JHS 1', fee: 500 })).body.id;
  const a1 = (await call('a', 'POST', '/students', { name: 'Ama Mensah', class_id: c1, gender: 'Female' })).body, k1 = (await call('a', 'POST', '/students', { name: 'Kofi Boateng', class_id: c1, gender: 'Male' })).body;
  const mk = async (u, name, role, extra = {}) => (await call('a', 'POST', '/users', { username: u, name, role, ...extra })).body;
  const eo = await mk('exam1', 'Exam Officer', 'examofficer'), tm = await mk('trans1', 'Transport Mgr', 'transportmgr'), t1 = await mk('teach1', 'Mr Teacher', 'teacher'), par = await mk('par1', 'Parent', 'parent', { children: [a1.id] }), par2 = await mk('par2', 'Other', 'parent', { children: [k1.id] });
  ok(eo.username && tm.username, 'Exam Officer and Transport Manager accounts can be created');
  for (const [w, u, o] of [['e', 'exam1', eo], ['t', 'trans1', tm], ['te', 'teach1', t1], ['p', 'par1', par], ['p2', 'par2', par2]]) await login(w, u, o.temp_password);
  let r;
  // ---- roles
  r = await call('e', 'GET', '/assessment/progress'); ok(r.status === 200, 'exam officer can open assessment progress');
  r = await call('e', 'GET', '/results?class_id=' + c1); ok(r.status === 200, 'exam officer can read results');
  r = await call('e', 'GET', '/payments'); ok(r.status === 403, 'exam officer cannot see payments');
  r = await call('e', 'GET', '/users'); ok(r.status === 403, 'exam officer cannot list users');
  r = await call('t', 'GET', '/transport'); ok(r.status === 200, 'transport manager opens routes');
  r = await call('t', 'POST', '/transport', { name: 'Route A', fare: 10 }); ok(r.status === 200, 'transport manager creates a route');
  r = await call('t', 'GET', '/results?class_id=' + c1); ok(r.status === 403, 'transport manager cannot read results');
  r = await call('t', 'GET', '/payroll/profiles'); ok(r.status === 403, 'transport manager cannot open payroll');
  // ---- per-teacher SMS cap
  const http = require('http'); let delivered = 0; const mock = http.createServer((q, s) => { q.on('data', () => {}); q.on('end', () => { delivered++; s.setHeader('content-type', 'application/json'); s.end('{"status":"success"}'); }); }).listen(0);
  process.env.SMS_API_KEY = 'k'; process.env.SMS_SENDER_ID = 'TestSch'; process.env.SMS_API_URL = `http://localhost:${mock.address().port}/sms`;
  D.run("UPDATE students SET contact=? WHERE id=?", '0244000001', a1.id); D.run("UPDATE students SET contact=? WHERE id=?", '0244000002', k1.id); D.run('UPDATE classes SET class_teacher_id=? WHERE id=?', t1.id, c1); D.setSetting('sms', { balance: 100 });
  r = await call('a', 'PUT', '/sms/cap', { per_teacher: 1, overrides: {} }); ok(r.status === 200, 'admin sets a per-teacher SMS limit');
  r = await call('te', 'POST', '/comms/send', { audience: 'class', class_id: c1, subject: 'Hi', body: 'Meeting tomorrow', sms: true, online: false }); ok(r.status === 403 && /allowance/i.test(r.body.error), 'teacher is stopped at the SMS limit (' + r.status + ' ' + (r.body.error || '').slice(0, 60) + ')'); ok(delivered === 0, 'nothing was sent to the provider');
  r = await call('a', 'PUT', '/sms/cap', { per_teacher: 1, overrides: { [t1.id]: 3 } }); r = await call('te', 'POST', '/comms/send', { audience: 'class', class_id: c1, subject: 'Hi', body: 'Meeting tomorrow', sms: true, online: false }); ok(r.status === 200 && r.body.sms && r.body.sms.sent === 2, 'a raised personal limit lets the teacher send');
  r = await call('te', 'POST', '/comms/send', { audience: 'class', class_id: c1, subject: 'Hi', body: 'Meeting tomorrow', sms: true, online: false }); ok(r.status === 403, 'the limit counts what was already used this month'); mock.close();
  for (const [ds, who] of [['students', 'a'], ['fees', 'a'], ['payments', 'a'], ['results', 'a'], ['attendance', 'a'], ['staff', 'a'], ['results', 'e'], ['fees', 'b']]) { if (who === 'b') continue; const cols = (await call(who, 'GET', '/report-builder')).body.find((d) => d.key === ds).columns.map((c) => c[0]); r = await call(who, 'POST', '/report-builder/run', { dataset: ds, columns: cols }); ok(r.status === 200, 'report type "' + ds + '" runs for ' + who); }
  // ---- documents
  const up = (who, sid, extra = '', body = PNG) => call(who, 'POST', `/student-docs?student_id=${sid}&kind=Other${extra}`, undefined, 'main', { headers: { 'content-type': 'application/octet-stream', 'x-filename': 'birth.png', 'x-title': 'Birth%20certificate' }, body });
  r = await up('a', a1.id, '&shared=0'); ok(r.status === 200 && r.body.id, 'admin saves a document'); const d1 = r.body.id;
  r = await up('a', a1.id, '', Buffer.from('MZ not a pdf at all')); ok(r.status === 400, 'a non-document file is refused');
  r = await call('p', 'GET', `/student-docs?student_id=${a1.id}`); ok(r.status === 200 && r.body.length === 0, 'parent does not see unshared documents');
  r = await call('p', 'GET', `/student-docs/${d1}/file`); ok(r.status === 404, 'parent cannot download an unshared file');
  r = await up('a', a1.id, '&shared=1'); const d2 = r.body.id; r = await call('p', 'GET', `/student-docs?student_id=${a1.id}`); ok(r.body.length === 1, 'parent sees a shared document');
  r = await call('p2', 'GET', `/student-docs?student_id=${a1.id}`); ok(r.status === 403, "another family cannot list this child's documents");
  r = await call('p2', 'GET', `/student-docs/${d2}/file`); ok(r.status === 404, "another family cannot download this child's document");
  r = await call('te', 'GET', `/student-docs?student_id=${a1.id}`); ok(r.status === 200 && r.body.length >= 2, 'the class teacher sees all documents of the class');
  const t2 = await mk('teach2', 'Other Teacher', 'teacher'); await login('t2', 'teach2', t2.temp_password); r = await call('t2', 'GET', `/student-docs?student_id=${a1.id}`); ok(r.status === 403, 'a teacher who is not the class teacher cannot see documents');
  r = await up('p', a1.id); ok(r.status === 200, 'parent can upload for own child'); r = await up('p', k1.id); ok(r.status === 403, 'parent cannot upload for another child');
  r = await fetch(base + `/student-docs/${d2}/file`, { headers: { cookie: sess.p, 'x-tenant': 'main' } }); ok(r.status === 200 && r.headers.get('content-disposition').includes('attachment') && r.headers.get('x-content-type-options') === 'nosniff', 'download is an attachment with nosniff');
  r = await call('p', 'DELETE', `/student-docs/${d1}`); ok(r.status === 403 || r.status === 404, "parent cannot delete the school's document");
  r = await call('a', 'DELETE', `/student-docs/${d1}`); ok(r.status === 200, 'admin deletes a document');
  // ---- analytics
  r = await call('a', 'GET', '/analytics'); ok(r.status === 200 && Array.isArray(r.body.classes) && r.body.fees, 'admin analytics has academics and fees');
  r = await call('e', 'GET', '/analytics'); ok(r.status === 200 && r.body.classes && !r.body.fees, 'exam officer sees academics but not money');
  r = await call('te', 'GET', '/analytics'); ok(r.status === 403, 'teacher cannot open analytics'); r = await call('p', 'GET', '/analytics'); ok(r.status === 403, 'parent cannot open analytics');
  // ---- report builder
  r = await call('a', 'GET', '/report-builder'); ok(r.status === 200 && r.body.length >= 5, 'admin sees report types');
  r = await call('e', 'GET', '/report-builder'); ok(r.body.every((d) => d.key !== 'fees' && d.key !== 'payments'), 'exam officer is not offered money reports');
  r = await call('e', 'POST', '/report-builder/run', { dataset: 'fees', columns: ['name'] }); ok(r.status === 403, 'exam officer cannot run a fee report');
  r = await call('a', 'POST', '/report-builder/run', { dataset: 'students', columns: ['name', 'gender', 'password'] }); ok(r.status === 200 && r.body.columns.length === 2 && r.body.rows.length === 2, 'only listed columns are returned; unknown columns ignored');
  r = await call('a', 'POST', '/report-builder/run', { dataset: 'students', columns: ['name'], search: 'kofi' }); ok(r.body.rows.length === 1 && r.body.rows[0].name === 'Kofi Boateng', 'search narrows the report');
  r = await call('a', 'POST', '/report-builder/run', { dataset: 'students; DROP TABLE students', columns: ['name'] }); ok(r.status === 403, 'unknown report type is refused');
  r = await call('a', 'POST', '/report-builder/run', { dataset: 'students', columns: ['name'], class_id: '1 OR 1=1' }); ok(r.status === 200, 'class filter is numeric only');
  r = await call('a', 'POST', '/report-builder/run', { dataset: 'fees', columns: ['name', 'arrears', 'balance'] }); ok(r.status === 200 && r.body.rows.length === 2, 'fee report works');
  r = await call('p', 'POST', '/report-builder/run', { dataset: 'students', columns: ['name'] }); ok(r.status === 403, 'parent cannot build reports');
  // ---- many schools
  await login('dv', 'festech', 'Dev#Festech2026x');
  r = await call('dv', 'GET', '/developer/schools'); ok(r.status === 200 && Array.isArray(r.body), 'developer lists schools');
  r = await call('a', 'GET', '/developer/schools'); ok(r.status === 403, 'school admin cannot manage schools');
  r = await call('dv', 'POST', '/developer/schools', { slug: 'Bad Code!', name: 'x' }); ok(r.status === 400, 'invalid school code refused');
  r = await call('dv', 'POST', '/developer/schools', { slug: 'sunrise', name: 'Sunrise Academy', host: 'sunrise.example.com' }); ok(r.status === 200 && r.body.temp_password, 'developer creates a second school'); const tp = r.body.temp_password;
  r = await call('dv', 'POST', '/developer/schools', { slug: 'sunrise', name: 'Dup' }); ok(r.status === 409, 'duplicate school code refused');
  r = await call('dv', 'POST', '/developer/schools', { slug: 'other', name: 'Other', host: 'sunrise.example.com' }); ok(r.status === 409, 'duplicate web address refused');
  r = await login('s', 'admin', tp, 'sunrise'); ok(r.status === 200, 'new school admin signs in on its own address');
  r = await call('s', 'GET', '/students', undefined, 'sunrise'); ok(r.status === 200 && r.body.length === 0, 'new school starts empty (no data from the first school)');
  r = await call('a', 'GET', '/students'); ok(r.body.length === 2, 'first school data untouched');
  r = await call('s', 'POST', '/classes', { name: 'Basic 1', fee: 100 }, 'sunrise'); ok(r.status === 200, 'second school creates its own class');
  r = await call('a', 'GET', '/classes'); ok(r.body.length === 1 && r.body[0].name === 'JHS 1', 'classes are separate per school');
  r = await call('s', 'GET', '/me', undefined, 'main'); ok(r.status === 401, 'a sunrise session cookie is not valid on the main school');
  r = await call('a', 'GET', '/me', undefined, 'sunrise'); ok(r.status === 401, 'a main session cookie is not valid on sunrise');
  r = await login('x', 'exam1', eo.temp_password, 'sunrise'); ok(r.status === 401 || r.status === 400, "first school's users cannot sign in to the other school");
  r = await call('s', 'GET', '/developer/schools', undefined, 'sunrise'); ok(r.status === 403, 'a school admin cannot list schools from their school');
  r = await call('dv', 'POST', '/developer/schools/sunrise/suspend', { on: true }); ok(r.status === 200, 'developer suspends a school');
  r = await call('s', 'GET', '/students', undefined, 'sunrise'); ok(r.status >= 400, 'suspended school is blocked (' + r.status + ')');
  r = await call('dv', 'POST', '/developer/schools/sunrise/suspend', { on: false }); r = await call('s', 'GET', '/students', undefined, 'sunrise'); ok(r.status === 200 || r.status === 401, 'reactivated school answers again');
  r = await call('a', 'GET', '/students'); ok(r.status === 200, 'first school unaffected by the other school being suspended');
  console.log(`\nAll ${n} v3.8 checks passed.`); srv.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
