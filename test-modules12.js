// v4.0: public website + online application, transcripts, online classes, counselling, procurement, governance,
// appointments, exam office, site settings, admission letter, student export, security monitor, AI tools.
const os = require('os'), fs = require('fs'), path = require('path'), http = require('http');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sms-mod12-'));
process.env.NODE_ENV = 'test'; process.env.DATA_DIR = tmp; process.env.DB_FILE = path.join(tmp, 'test.db'); process.env.ADMIN_PASSWORD = 'Admin#2026x'; process.env.ASSISTANT_API_URL = ''; delete process.env.ANTHROPIC_API_KEY;
const assert = require('assert'); const app = require('./server'), D = require('./db');
const srv = app.listen(0); const base = `http://localhost:${srv.address().port}/api`; const sess = {};
async function call(who, method, url, body, raw) { const h = { 'x-requested-with': 'sms', cookie: sess[who] || '', 'x-tenant': 'main' }; if (!raw) h['content-type'] = 'application/json'; else Object.assign(h, raw.headers); const r = await fetch(base + url, { method, headers: h, body: raw ? raw.body : body ? JSON.stringify(body) : undefined }); const sc = r.headers.get('set-cookie'); if (sc) sess[who] = sc.split(';')[0]; let j = null; const t = await r.text(); try { j = JSON.parse(t); } catch {} return { status: r.status, body: j, text: t, headers: r.headers }; }
let n = 0; const ok = (c, m) => { n++; try { assert.ok(c, 'FAILED: ' + m); console.log('  ok - ' + m); } catch (e) { console.log(e.message); process.exit(1); } };
const login = async (who, u, pw) => { const r = await call(who, 'POST', '/login', { username: u, password: pw }); if (r.body && r.body.must_change) await call(who, 'POST', '/password', { current: pw, next: 'NewPass#123x' }); return r; };
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
(async () => {
  await login('a', 'admin', 'Admin#2026x');
  const c1 = (await call('a', 'POST', '/classes', { name: 'JHS 1', fee: 500 })).body.id, c2 = (await call('a', 'POST', '/classes', { name: 'JHS 2', fee: 500 })).body.id;
  const sub = (await call('a', 'POST', '/subjects', { name: 'Maths' })).body.id;
  const ama = (await call('a', 'POST', '/students', { name: 'Ama Mensah', class_id: c1, gender: 'Female' })).body, kofi = (await call('a', 'POST', '/students', { name: 'Kofi Boateng', class_id: c2, gender: 'Male' })).body;
  const mk = async (u, name, role, extra = {}) => (await call('a', 'POST', '/users', { username: u, name, role, ...extra })).body;
  const te = await mk('teach1', 'Teacher One', 'teacher'), te2 = await mk('teach2', 'Teacher Two', 'teacher'), pa = await mk('par1', 'Parent A', 'parent', { children: [ama.id] }), pb = await mk('par2', 'Parent B', 'parent', { children: [kofi.id] }), bu = await mk('burs1', 'Bursar', 'bursar'), eo = await mk('exam1', 'Exam Officer', 'examofficer'), nu = await mk('nurse1', 'Nurse', 'nurse'), st = await mk('stud1', 'Ama Login', 'student', { student_id: ama.id });
  for (const [w, u, o] of [['t', 'teach1', te], ['t2', 'teach2', te2], ['p', 'par1', pa], ['p2', 'par2', pb], ['b', 'burs1', bu], ['e', 'exam1', eo], ['n', 'nurse1', nu], ['s', 'stud1', st]]) await login(w, u, o.temp_password);
  const asg = (await call('a', 'POST', '/assignments', { teacher_id: te.id, class_id: c1, subject_id: sub })).body.id;
  let r;
  // ---- public website and application
  r = await call('x', 'GET', '/public/site'); ok(r.status === 200 && r.body.school_name && Array.isArray(r.body.classes) && r.body.apply_open === true, 'public website data loads without signing in');
  r = await call('x', 'POST', '/public/apply', { name: 'Yaa Owusu', gender: 'Female', class_id: c1, guardian: 'Mr Owusu', contact: '0551234567', email: 'o@x.com' }); ok(r.status === 200 && /^APP-\d{6}$/.test(r.body.reference), 'a parent can apply online and gets a reference'); const ref = r.body.reference;
  r = await call('a', 'GET', '/admissions'); const apx = r.body.find((x) => x.name === 'Yaa Owusu'); ok(apx && apx.status === 'Applied', 'the application appears under Admissions');
  r = await call('x', 'POST', '/public/apply', { name: 'Bot Child', class_id: c1, guardian: 'Bot', contact: '0551111111', website: 'spam' }); ok(r.status === 200 && (await call('a', 'GET', '/admissions')).body.every((x) => x.name !== 'Bot Child'), 'the hidden bot field silently drops spam');
  r = await call('x', 'POST', '/public/apply', { name: 'A', class_id: c1, guardian: 'B', contact: '1' }); ok(r.status === 400, 'incomplete application refused');
  r = await call('x', 'POST', '/public/apply', { name: 'Test Child', class_id: 9999, guardian: 'Mr T', contact: '0551234567' }); ok(r.status === 400, 'unknown class refused');
  r = await call('x', 'GET', `/public/apply-status?ref=${ref}&contact=4567`); ok(r.body.found === true && r.body.status === 'Applied', 'status check works with reference and last 4 digits');
  r = await call('x', 'GET', `/public/apply-status?ref=${ref}&contact=0000`); ok(r.body.found === false, 'wrong digits do not reveal anything');
  let last; for (let i = 0; i < 6; i++) last = await call('x', 'POST', '/public/apply', { name: 'Rate Child ' + i, class_id: c1, guardian: 'Mr Rate', contact: '0551234567' }); ok(last.status === 429 || last.status === 400 && /many|later/i.test(JSON.stringify(last.body)), 'applications are rate limited per address');
  r = await call('a', 'GET', `/admissions/${apx.id}/letter`); ok(r.status === 400 || r.status === 409 || r.status === 403, 'admission letter refused until accepted');
  await call('a', 'PUT', `/admissions/${apx.id}`, { ...apx, status: 'Accepted' }); r = await call('a', 'GET', `/admissions/${apx.id}/letter`); ok(r.status === 200 && r.body.applicant === 'Yaa Owusu', 'admission letter available once accepted');
  r = await call('p', 'GET', `/admissions/${apx.id}/letter`); ok(r.status === 403, 'parents cannot open admission letters');
  // ---- site settings
  r = await call('a', 'PUT', '/site-settings', { about: 'We are a good school.', mission: 'M', vision: 'V', head_message: 'Welcome', head_name: 'Mr Head', apply_open: true }); ok(r.status === 200, 'admin saves website text');
  await call('a', 'POST', '/site-news', { title: 'Open day', body: 'Come along' }); r = await call('x', 'GET', '/public/site'); ok(r.body.about === 'We are a good school.' && r.body.news.length === 1, 'website shows saved text and news');
  r = await call('t', 'PUT', '/site-settings', { about: 'x' }); ok(r.status === 403, 'teacher cannot edit website');
  await call('a', 'PUT', '/site-settings', { about: 'We are a good school.', apply_open: false }); r = await call('x', 'POST', '/public/apply', { name: 'Closed Child', class_id: c1, guardian: 'Mr C', contact: '0551234567' }); ok(r.status === 403, 'closing applications stops new ones'); await call('a', 'PUT', '/site-settings', { about: 'We are a good school.', apply_open: true });
  for (const f of ['school.html', 'school.js']) { const x = await fetch(`http://localhost:${srv.address().port}/${f}`); ok(x.status === 200, f + ' is served'); }
  // ---- transcripts
  await call('t', 'POST', '/marks', { assignment_id: asg, rows: [{ student_id: ama.id, t1: 8, t2: 15, proj: 15, exam: 60 }] });
  r = await call('p', 'GET', `/transcript/${ama.id}`); ok(r.status === 200 && r.body.terms.length === 0, 'parent sees no terms before results are released');
  r = await call('a', 'GET', `/transcript/${ama.id}`); ok(r.body.terms.length === 1 && r.body.terms[0].subjects[0].subject === 'Maths', 'admin sees unreleased terms');
  { const S = D.settings(); D.run("INSERT INTO result_status (student_id, term, year, status, flow, teacher_comment, head_comment) VALUES (?,?,?,'Official','Approved','Good','Well done') ON CONFLICT(student_id, term, year) DO UPDATE SET status='Official', flow='Approved'", ama.id, S.term, S.year); }
  r = await call('p', 'GET', `/transcript/${ama.id}`); ok(r.body.terms.length === 1 && r.body.cumulative_average > 0, 'parent sees a term once it is official');
  r = await call('s', 'GET', `/transcript/${ama.id}`); ok(r.status === 200, 'student sees own transcript');
  r = await call('p2', 'GET', `/transcript/${ama.id}`); ok(r.status === 403, "another parent cannot see someone else's child");
  r = await call('e', 'GET', `/transcript/${ama.id}`); ok(r.status === 200, 'exam officer can open transcripts');
  r = await call('t', 'GET', `/transcript/${ama.id}`); ok(r.status === 403, 'teacher cannot open the transcript endpoint');
  r = await call('a', 'GET', '/transcript/9999'); ok(r.status === 404, 'unknown pupil is 404');
  // ---- online classes
  const oc = { title: 'Fractions live', class_id: c1, subject_id: sub, starts: '2030-01-10T09:00', minutes: 40, provider: 'Zoom', link: 'https://zoom.us/j/123' };
  r = await call('t', 'POST', '/online-classes', oc); ok(r.status === 200, 'teacher schedules an online class'); const ocid = r.body.id;
  r = await call('t', 'POST', '/online-classes', { ...oc, link: 'http://insecure.example' }); ok(r.status === 400, 'meeting link must be https');
  r = await call('t', 'POST', '/online-classes', { ...oc, link: 'javascript:alert(1)' }); ok(r.status === 400, 'script links refused');
  r = await call('t', 'POST', '/online-classes', { ...oc, class_id: c2 }); ok(r.status === 403, 'teacher cannot schedule for a class they do not teach');
  r = await call('p', 'GET', '/online-classes'); ok(r.body.length === 1, 'parent sees the class of their child');
  r = await call('p2', 'GET', '/online-classes'); ok(r.body.length === 0, 'parent of another class sees nothing');
  r = await call('p2', 'POST', `/online-classes/${ocid}/join`); ok(r.status === 403, 'cannot join a class that is not your child\'s');
  r = await call('p', 'POST', `/online-classes/${ocid}/join`); ok(r.status === 200 && r.body.link === 'https://zoom.us/j/123', 'parent joins and receives the link');
  r = await call('t', 'GET', `/online-classes/${ocid}/attendance`); ok(r.body.find((x) => x.name === 'Ama Mensah').joined, 'attendance is recorded');
  r = await call('t2', 'PUT', `/online-classes/${ocid}`, { ...oc, title: 'Hijack' }); ok(r.status === 403, "another teacher cannot edit it");
  r = await call('t', 'PUT', `/online-classes/${ocid}`, { ...oc, title: 'Fractions v2', status: 'Ended' }); ok(r.status === 200, 'owner edits it');
  r = await call('t', 'DELETE', `/online-classes/${ocid}`); ok(r.status === 200, 'owner deletes it');
  // ---- counselling privacy
  r = await call('t', 'POST', '/counselling', { student_id: ama.id, kind: 'Bullying report', summary: 'Reported teasing at break' }); ok(r.status === 200, 'teacher records a welfare note'); const cn = r.body.id;
  await call('n', 'POST', '/counselling', { student_id: kofi.id, kind: 'Welfare', summary: 'Needs lunch support' });
  r = await call('t', 'GET', '/counselling'); ok(r.body.length === 1, 'teacher sees only own notes');
  r = await call('a', 'GET', '/counselling'); ok(r.body.length === 2, 'head sees all notes');
  r = await call('p', 'GET', '/counselling'); ok(r.status === 403, 'parents cannot read counselling notes');
  r = await call('t2', 'PUT', `/counselling/${cn}`, { summary: 'x', status: 'Resolved' }); ok(r.status === 403, 'another teacher cannot change it');
  r = await call('t', 'PUT', `/counselling/${cn}`, { summary: 'Reported teasing at break', status: 'Resolved' }); ok(r.status === 200, 'author updates status');
  r = await call('t', 'DELETE', `/counselling/${cn}`); ok(r.status === 200, 'author deletes own note');
  // ---- procurement
  r = await call('t', 'POST', '/purchases', { item: 'Chalk', qty: 20, est_cost: 40 }); ok(r.status === 200, 'teacher requests an item'); const pu = r.body.id;
  r = await call('b', 'POST', `/purchases/${pu}/step`, { action: 'order' }); ok(r.status === 403 || r.status === 409, 'cannot order before approval');
  r = await call('t', 'POST', `/purchases/${pu}/step`, { action: 'approve' }); ok(r.status === 403, 'teacher cannot approve');
  r = await call('a', 'POST', `/purchases/${pu}/step`, { action: 'approve' }); ok(r.status === 200, 'head approves');
  r = await call('b', 'POST', `/purchases/${pu}/step`, { action: 'order' }); ok(r.status === 200, 'bursar orders');
  r = await call('b', 'POST', `/purchases/${pu}/step`, { action: 'receive' }); ok(r.status === 200, 'bursar receives');
  r = await call('b', 'POST', '/suppliers', { name: 'Kumasi Books', phone: '0244000000' }); ok(r.status === 200, 'bursar adds supplier');
  r = await call('t', 'POST', '/suppliers', { name: 'X' }); ok(r.status === 403, 'teacher cannot add supplier');
  r = await call('t', 'GET', '/procurement'); ok(r.status === 200 && r.body.purchases.length === 1 && !r.body.suppliers.length, 'teacher sees own requests only, no supplier list');
  r = await call('p', 'GET', '/procurement'); ok(r.status === 403, 'parents cannot see procurement');
  // ---- governance
  r = await call('a', 'POST', '/governance/docs?category=Licence&expires=2000-01-01&staff=0', null, { headers: { 'content-type': 'application/octet-stream', 'x-title': 'GES%20licence', 'x-filename': 'licence.pdf' }, body: PDF }); ok(r.status === 200, 'admin uploads a PDF'); const gd = r.body.id;
  r = await call('a', 'POST', '/governance/docs', null, { headers: { 'content-type': 'application/octet-stream', 'x-title': 'bad', 'x-filename': 'x.exe' }, body: Buffer.from('MZ\x90\x00 not a pdf') }); ok(r.status === 400, 'non-document file refused');
  r = await call('a', 'GET', '/governance/alerts'); ok(r.body.length === 1 && r.body[0].days_left < 0, 'expired document raises an alert');
  r = await call('t', 'GET', '/governance/docs'); ok(r.status === 200 && r.body.rows.length === 0, 'staff cannot see head-only documents');
  r = await call('p', 'GET', '/governance/docs'); ok(r.status === 403, 'parents cannot open governance');
  r = await fetch(base + `/governance/docs/${gd}/file`, { headers: { cookie: sess.a } }); ok(r.status === 200 && (await r.arrayBuffer()).byteLength === PDF.length, 'admin downloads the file intact');
  r = await call('a', 'POST', '/governance/meetings', { title: 'PTA Term 1', kind: 'PTA', date: '2030-02-01', minutes: 'Agreed on fees' }); ok(r.status === 200, 'meeting minutes saved');
  r = await call('a', 'DELETE', `/governance/docs/${gd}`); ok(r.status === 200, 'document deleted');
  // ---- appointments
  r = await call('p', 'GET', '/appointments/teachers'); ok(r.body.some((x) => x.id === te.id), 'parent can pick their child\'s teacher');
  r = await call('p', 'POST', '/appointments', { student_id: ama.id, teacher_id: te.id, date: '2031-03-03', time: '10:00', reason: 'Discuss progress' }); ok(r.status === 200, 'parent requests appointment'); const ap = r.body.id;
  r = await call('p', 'POST', '/appointments', { student_id: kofi.id, teacher_id: te.id, date: '2031-03-03', reason: 'Not mine' }); ok(r.status === 403, "cannot book for someone else's child");
  r = await call('p', 'POST', '/appointments', { student_id: ama.id, teacher_id: te.id, date: '2001-01-01', reason: 'Past' }); ok(r.status === 400, 'past dates refused');
  r = await call('t2', 'POST', `/appointments/${ap}/reply`, { status: 'Confirmed' }); ok(r.status === 403, 'only the chosen teacher can reply');
  r = await call('t', 'POST', `/appointments/${ap}/reply`, { status: 'Confirmed', reply: 'See you' }); ok(r.status === 200, 'teacher confirms');
  r = await call('p', 'GET', '/appointments'); ok(r.body[0].status === 'Confirmed', 'parent sees the answer');
  r = await call('p2', 'GET', '/appointments'); ok(r.body.length === 0, 'other parents see nothing');
  // ---- exam office
  r = await call('e', 'POST', '/exam-incidents', { exam: 'End of term Maths', kind: 'Malpractice', student_id: ama.id, description: 'Phone found in the hall' }); ok(r.status === 200, 'exam officer logs an incident');
  r = await call('t', 'GET', '/exam-incidents'); ok(r.status === 403, 'teachers cannot read exam incidents');
  r = await call('a', 'GET', '/exam-incidents'); ok(r.body.length === 1, 'admin reads exam incidents');
  // ---- export and security
  r = await call('a', 'GET', `/students/${ama.id}/export`); ok(r.status === 200 && /attachment/.test(r.headers.get('content-disposition')) && JSON.parse(r.text).student.name === 'Ama Mensah', 'admin exports a pupil\'s data');
  r = await call('p', 'GET', `/students/${ama.id}/export`); ok(r.status === 403, 'parents cannot export');
  for (let i = 0; i < 4; i++) await call('z', 'POST', '/login', { username: 'teach1', password: 'wrong' + i });
  r = await call('a', 'GET', '/security/monitor'); ok(r.status === 200 && r.body.by_ip.length >= 1 && Array.isArray(r.body.no_2fa) && r.body.no_2fa.some((u) => u.username === 'admin'), 'security monitor lists failed logins and accounts without 2FA');
  r = await call('t', 'GET', '/security/monitor'); ok(r.status === 403, 'teachers cannot open security monitor');
  // ---- AI tools without an AI key (fallbacks) and with a mock AI
  r = await call('t', 'POST', '/ai/comment', { student_id: ama.id }); ok(r.status === 200 && r.body.comment && r.body.source !== 'ai', 'report comment works without an AI key');
  r = await call('t', 'POST', '/ai/lesson', { subject: 'Maths', level: 'JHS 1', topic: 'Fractions', minutes: 40 }); ok(r.status === 200 && /Fractions/.test(r.body.plan), 'lesson plan template without AI key');
  r = await call('t', 'POST', '/ai/quiz', { topic: 'Fractions', count: 3 }); ok(r.status === 503, 'quiz maker says AI key is needed');
  r = await call('a', 'POST', '/ai/summarise', { text: 'The board met on Monday. It agreed to repair the roof. Fees stay the same. The next meeting is in May. Everyone left at five.' }); ok(r.status === 200 && r.body.summary, 'summary works without AI key');
  r = await call('p', 'POST', '/ai/comment', { student_id: ama.id }); ok(r.status === 403, 'parents cannot use AI tools');
  r = await call('a', 'GET', '/ai/insights'); ok(r.status === 200 && Array.isArray(r.body.bullets), 'insights give facts without AI');
  r = await call('t', 'GET', '/ai/insights'); ok(r.status === 403, 'insights are for the head only');
  const mock = http.createServer((q, s) => { let b = ''; q.on('data', (d) => b += d); q.on('end', () => { const body = JSON.parse(b), u = JSON.stringify(body.messages); s.setHeader('content-type', 'application/json'); s.end(JSON.stringify({ content: [{ type: 'text', text: /JSON array|quiz/i.test(body.system + u) ? '[{"q":"1/2 + 1/2 = ?","type":"mcq","options":["A. 1","B. 2","C. 0","D. 3"],"answer":"A","why":"Same denominator."}]' : 'Mock AI reply.' }] })); }); });
  await new Promise((rs) => mock.listen(0, rs)); process.env.ANTHROPIC_API_KEY = 'test-key'; process.env.ASSISTANT_API_URL = `http://localhost:${mock.address().port}/v1/messages`;
  r = await call('t', 'POST', '/ai/quiz', { topic: 'Fractions', count: 3, subject: 'Maths' }); ok(r.status === 200 && r.body.questions[0].answer === 'A', 'quiz maker works with the AI key');
  r = await call('t', 'POST', '/ai/comment', { student_id: ama.id }); ok(r.status === 200 && r.body.comment, 'comment still works with AI on');
  mock.close(); delete process.env.ANTHROPIC_API_KEY;
  // ---- assistant knows the new pages and the audit has new-address logins
  r = await call('a', 'POST', '/assistant', { text: 'how do I schedule an online class with zoom' }); ok(r.status === 200 && /Online Classes/.test(JSON.stringify(r.body)), 'assistant explains online classes');
  console.log(`\n${n} checks passed`); srv.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
