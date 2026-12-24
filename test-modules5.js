// v3.3 tests: e-library, canteen, remarks, receipts, SMS credit, tasks/quizzes/plagiarism, resources
const os = require('os'), fs = require('fs'), path = require('path'), http = require('http');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sms-mod5-'));
process.env.DATA_DIR = tmp; process.env.ADMIN_PASSWORD = 'Admin#2026x'; process.env.PAYSTACK_SECRET_KEY = 'sk_test_x';
const assert = require('assert');
const app = require('./server'), D = require('./db');
const srv = app.listen(0), base = `http://localhost:${srv.address().port}/api`, sess = {};
async function call(who, method, url, body, raw) {
  const h = { 'x-requested-with': 'sms', cookie: sess[who] || '' }; if (!raw) h['content-type'] = 'application/json'; else { h['content-type'] = 'application/octet-stream'; h['x-filename'] = raw.name || 'f.pdf'; }
  const r = await fetch(base + url, { method, headers: h, body: raw ? raw.data : body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) sess[who] = sc.split(';')[0];
  const ct = r.headers.get('content-type') || ''; let j = null; if (ct.includes('json')) j = await r.json().catch(() => null); else j = Buffer.from(await r.arrayBuffer());
  return { status: r.status, body: j, headers: r.headers };
}
let pass = 0; const ok = (c, m) => { assert(c, 'FAILED: ' + m); pass++; console.log('  ok -', m); };
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
const iso = (ms) => new Date(Date.now() + ms).toISOString().slice(0, 16);
(async () => {
  // mock Paystack + mock SMS gateway
  let lastAmt = 0, smsFail = false, smsSent = [];
  const mock = http.createServer((rq, rs) => { let b = ''; rq.on('data', (d) => (b += d)); rq.on('end', () => { rs.setHeader('content-type', 'application/json'); const j = b ? JSON.parse(b) : {};
    if (rq.url.startsWith('/charge')) { lastAmt = j.amount; return rs.end(JSON.stringify({ status: true, data: { status: 'pay_offline', display_text: 'Approve' } })); }
    if (rq.url.startsWith('/transaction/verify')) return rs.end(JSON.stringify({ status: true, data: { status: 'success', amount: lastAmt, currency: 'GHS' } }));
    if (rq.url.startsWith('/sms')) { if (smsFail) { rs.statusCode = 500; return rs.end(JSON.stringify({ status: 'error', message: 'down' })); } smsSent.push(j); return rs.end(JSON.stringify({ status: 'success' })); }
    rs.end('{}'); }); });
  await new Promise((r) => mock.listen(0, r)); process.env.PAYSTACK_API = `http://localhost:${mock.address().port}`;
  const login = async (who, u, p) => { await call(who, 'POST', '/login', { username: u, password: p }); await call(who, 'POST', '/password', { current: p, next: 'NewPass#123' }); };
  await login('a', 'admin', 'Admin#2026x');
  await call('a', 'PUT', '/settings', { school_name: 'Test School', prefix: 'TS', year: '2026/2027', term: 'Term 1' });
  await call('a', 'POST', '/schooltype/apply', { type: 'basic', classes: true, subjects: false, grading: true });
  const cls = (await call('a', 'GET', '/classes')).body, J1 = cls.find((c) => c.name === 'JHS 1').id, J2 = cls.find((c) => c.name === 'JHS 2').id;
  D.run('UPDATE classes SET fee=500 WHERE id=?', J1);
  const sub = (await call('a', 'POST', '/subjects', { name: 'Science Z' })).body.id;
  await call('a', 'POST', '/students/import', { csv: 'Ama Mensah,Female,2012-03-04,JHS 1,Mr Mensah,0244000001\nKofi Boakye,Male,2012-05-06,JHS 1,Mr B,0244000002\nEsi Owusu,Female,2012-05-06,JHS 2,Mrs Owusu,0244000003' });
  const studs = (await call('a', 'GET', '/students')).body, id = (n) => studs.find((s) => s.name === n).id, ama = id('Ama Mensah'), kofi = id('Kofi Boakye'), esi = id('Esi Owusu');
  const mk = async (u, name, role, extra = {}) => (await call('a', 'POST', '/users', { username: u, name, role, ...extra })).body;
  const t1 = await mk('teach1', 'Teacher One', 'teacher'), t2 = await mk('teach2', 'Teacher Two', 'teacher'), bur = await mk('bursar1', 'Bursar', 'bursar');
  const s1 = await mk('stud1', 'Ama U', 'student', { student_id: ama }), s2 = await mk('stud2', 'Kofi U', 'student', { student_id: kofi }), s3 = await mk('stud3', 'Esi U', 'student', { student_id: esi });
  const p1 = await mk('par1', 'Parent One', 'parent', { children: [ama], phone: '0244111111' }), p2 = await mk('par2', 'Parent Two', 'parent', { children: [esi] });
  await call('a', 'POST', '/assignments', { teacher_id: t1.id, class_id: J1, subject_id: sub });
  for (const [w, u, p] of [['t', 'teach1', t1.temp_password], ['t2', 'teach2', t2.temp_password], ['b', 'bursar1', bur.temp_password], ['s1', 'stud1', s1.temp_password], ['s2', 'stud2', s2.temp_password], ['s3', 'stud3', s3.temp_password], ['p1', 'par1', p1.temp_password], ['p2', 'par2', p2.temp_password]]) await login(w, u, p);
  let r;

  console.log('E-library');
  r = await call('a', 'POST', '/ebooks?title=Physics%20Basics&author=A%20Writer&days=7', null, { data: PDF }); ok(r.status === 200 && r.body.id, 'admin uploads an e-book PDF');
  const bk = r.body.id;
  r = await call('a', 'POST', '/ebooks?title=Bad', null, { data: Buffer.from('not a pdf at all') }); ok(r.status === 400, 'non-PDF is rejected');
  r = await call('s1', 'POST', '/ebooks?title=Sneaky', null, { data: PDF }); ok(r.status === 403, 'students cannot upload');
  r = await call('s1', 'GET', '/ebooks'); ok(r.body.length === 1 && r.body[0].status === 'Available' && !('data' in r.body[0]), 'book is listed as Available without file data');
  r = await call('s1', 'GET', `/ebooks/${bk}/read`); ok(r.status === 403, 'cannot read before borrowing');
  r = await call('s1', 'POST', `/ebooks/${bk}/borrow`); ok(r.status === 200 && r.body.due_at, 'student borrows the e-book');
  r = await call('s2', 'POST', `/ebooks/${bk}/borrow`); ok(r.status === 409 && /on loan/.test(r.body.error), 'a second reader is refused while it is on loan');
  r = await call('s2', 'GET', `/ebooks/${bk}/read`); ok(r.status === 403, 'second reader cannot open the file');
  r = await call('s2', 'GET', '/ebooks'); ok(r.body[0].status === 'On loan' && r.body[0].borrower === undefined && r.body[0].mine === false, 'others see On loan without learning who has it');
  r = await call('s1', 'GET', `/ebooks/${bk}/read`); ok(r.status === 200 && r.headers.get('content-type').startsWith('application/octet-stream') && !/attachment/.test(r.headers.get('content-disposition')) && r.body.slice(0, 4).toString() === '%PDF', 'borrower gets the PDF bytes for the on-screen reader (no download type)');
  { const rr = await fetch(base + `/ebooks/${bk}/read`, { headers: { cookie: sess.s1 } }); ok(rr.status === 403, 'plain browser navigation (no app header) cannot fetch the file'); }
  r = await call('p1', 'GET', '/ebooks'); ok(r.status === 403, 'parents have no e-library access');
  r = await call('t', 'POST', '/ebooks?title=Maths%20Revision&subject=Mathematics&days=5&from=2000-01-01&to=2999-12-31', null, { data: PDF }); const tb = r.body.id; ok(r.status === 200 && tb, 'a teacher can upload a book for their subject');
  r = await call('t', 'POST', '/ebooks?title=Bad%20dates&from=2030-01-01&to=2029-01-01', null, { data: PDF }); ok(r.status === 400, 'availability end cannot be before its start');
  r = await call('s1', 'POST', `/ebooks/${tb}/borrow`, { return_on: '2999-12-30' }); ok(r.status === 400 && /latest return date/.test(r.body.error), 'cannot borrow beyond the longest loan period');
  r = await call('s1', 'POST', `/ebooks/${tb}/borrow`, { return_on: '2000-01-01' }); ok(r.status === 400, 'return date cannot be in the past');
  { const d = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10); r = await call('s1', 'POST', `/ebooks/${tb}/borrow`, { return_on: d }); ok(r.status === 200 && r.body.due_at === d + 'T23:59', 'student borrows until a chosen date'); }
  r = await call('s2', 'GET', `/ebooks/${tb}/read`); ok(r.status === 403, 'another student cannot read a book that is on loan');
  r = await call('t', 'GET', `/ebooks/${tb}/read`); ok(r.status === 200, 'the uploading teacher can preview their own book');
  r = await call('t', 'GET', '/ebooks'); ok(r.body.find((x) => x.id === tb).borrower === 'Student One' || r.body.find((x) => x.id === tb).borrower, 'uploader sees who has the book');
  r = await call('t', 'GET', '/ebooks/loans/all'); ok(r.body.length === 1 && r.body[0].title === 'Maths Revision', 'teacher sees loans only of own books');
  r = await call('t2', 'DELETE', `/ebooks/${tb}`); ok(r.status === 403, 'another teacher cannot delete it');
  r = await call('s1', 'POST', `/ebooks/${tb}/return`); ok(r.status === 200, 'student returns the teacher book');
  r = await call('t', 'DELETE', `/ebooks/${tb}`); ok(r.status === 200, 'the uploader can delete their own book');
  r = await call('a', 'POST', '/ebooks?title=Future&from=2999-01-01', null, { data: PDF }); const fb = r.body.id; r = await call('s1', 'POST', `/ebooks/${fb}/borrow`, {}); ok(r.status === 400 && /opens for loans/.test(r.body.error), 'a book outside its availability window cannot be borrowed');
  await call('a', 'DELETE', `/ebooks/${fb}`);
  r = await call('s2', 'POST', `/ebooks/${bk}/return`); ok(r.status === 403, 'only the borrower (or librarian) can return');
  r = await call('s1', 'POST', `/ebooks/${bk}/return`); ok(r.status === 200, 'borrower returns it');
  r = await call('s1', 'GET', `/ebooks/${bk}/read`); ok(r.status === 403, 'access ends after return');
  r = await call('s2', 'POST', `/ebooks/${bk}/borrow`); ok(r.status === 200, 'next reader can now borrow');
  D.run('UPDATE ebook_loans SET due_at=? WHERE ebook_id=?', '2000-01-01T00:00', bk);
  r = await call('s1', 'POST', `/ebooks/${bk}/borrow`); ok(r.status === 200, 'an overdue loan expires automatically and frees the book');
  r = await call('s2', 'GET', `/ebooks/${bk}/read`); ok(r.status === 403, 'expired reader loses access');
  r = await call('a', 'DELETE', `/ebooks/${bk}`); ok(r.status === 400, 'cannot delete a book that is on loan');

  console.log('Canteen');
  r = await call('b', 'PUT', '/canteen/settings', { term_fee: 150, daily_fee: 5 }); ok(r.body.term_fee === 150, 'bursar sets canteen fees');
  r = await call('t', 'PUT', '/canteen/settings', { term_fee: 1 }); ok(r.status === 403, 'teachers cannot set canteen fees');
  r = await call('b', 'POST', '/canteen/bill', { class_id: J1, kind: 'Term' }); ok(r.body.billed === 2, 'bills every student in the class');
  r = await call('b', 'POST', '/canteen/bill', { class_id: J1, kind: 'Term' }); ok(r.body.billed === 0 && r.body.skipped === 2, 'does not bill the same term twice');
  r = await call('b', 'POST', '/canteen/payments', { student_id: ama, amount: 100, method: 'Mobile Money' }); ok(r.status === 200, 'records a canteen payment');
  const cp = r.body.id;
  r = await call('b', 'GET', '/canteen'); const row = r.body.rows.find((x) => x.student_id === ama); ok(row.charged === 150 && row.paid === 100 && row.balance === 50 && row.status === 'PARTIAL', 'balance and status are correct');
  ok(r.body.totals.charged === 300 && r.body.totals.outstanding === 200, 'totals add up');
  r = await call('b', 'GET', '/canteen/receipt/' + cp); ok(r.body.receipt === 'TS-CNT-000001' && r.body.balance === 50 && r.body.paid_to_date === 100, 'canteen receipt shows balance');
  r = await call('p1', 'GET', '/canteen'); ok(r.body.staff === false && r.body.rows.length === 1 && r.body.rows[0].balance === 50, 'parent sees only their child canteen balance');
  r = await call('p2', 'GET', '/canteen/receipt/' + cp); ok(r.status === 403, 'another parent cannot open the receipt');
  r = await call('b', 'POST', '/canteen/payments', { student_id: ama, amount: -5 }); ok(r.status === 400, 'negative amount rejected');

  console.log('School fee receipt');
  r = await call('b', 'POST', '/payments', { student_id: ama, amount: 200, method: 'Cash' }); const pid = r.body.id;
  r = await call('b', 'POST', '/payments', { student_id: ama, amount: 100, method: 'Cash' }); const pid2 = r.body.id;
  r = await call('b', 'GET', '/receipts/' + pid2); ok(r.body.amount === 100 && r.body.paid_to_date === 300 && typeof r.body.balance === 'number' && r.body.student.name === 'Ama Mensah', 'receipt carries amount, paid to date and balance');
  r = await call('b', 'GET', '/receipts/' + pid); ok(r.body.paid_to_date === 200 && r.body.balance === r.body.total_due - 200, 'an earlier receipt shows the balance at that time');
  r = await call('p1', 'GET', '/receipts/' + pid); ok(r.status === 200, 'parent can print their child receipt');
  r = await call('p2', 'GET', '/receipts/' + pid); ok(r.status === 403, "another parent cannot");

  console.log('Remarks');
  r = await call('t', 'GET', '/remarks/bank'); ok(Object.keys(r.body).length === 7 && r.body.head.items.length === 6 && r.body.interest.items.length === 5, 'all 7 remark lists are loaded with the supplied wording');
  ok(r.body.academic.items[0].text.startsWith('An outstanding academic performance'), 'wording matches');
  r = await call('t', 'PUT', '/remarks/' + ama, { academic: { label: 'Excellent', text: 'An outstanding academic performance.' }, conduct: { label: 'Custom', text: 'Typed by the teacher: very helpful in class.' }, teacher: { label: 'Top Performer', text: 'Keep soaring.' } }); ok(r.status === 200, 'teacher saves dropdown + typed remarks');
  r = await call('t', 'PUT', '/remarks/' + ama, { head: { label: 'Top Performer', text: 'x' } }); ok(r.status === 403, 'teacher cannot write the head teacher remark');
  r = await call('a', 'PUT', '/remarks/' + ama, { head: { label: 'Promoted (End of Year)', text: 'Promoted to the next class.' } }); ok(r.status === 200, 'admin writes the head teacher remark');
  r = await call('t', 'PUT', '/remarks/' + esi, { conduct: { label: 'Good', text: 'x' } }); ok(r.status === 403, 'teacher cannot remark another class');
  r = await call('t', 'PUT', '/remarks/' + ama, { attitude: { label: 'Good', text: '' } }); ok(r.status === 400, 'empty text is rejected');
  r = await call('t', 'GET', '/remarks?class_id=' + J1); const rr = r.body.find((x) => x.student_id === ama).remarks; ok(rr.academic.label === 'Excellent' && rr.conduct.label === 'Custom' && rr.head.text.startsWith('Promoted'), 'remarks load back');
  await call('a', 'PUT', '/results/status', { class_id: J1, status: 'Official' });
  r = await call('a', 'GET', '/reportcard/' + ama); ok(r.body.remarks && r.body.remarks.academic.text.startsWith('An outstanding'), 'report card carries the remarks');

  console.log('Messages & SMS credit');
  r = await call('a', 'GET', '/sms'); ok(r.body.balance === 0 && r.body.packs.length === 4 && r.body.packs[0].price === 20, 'SMS starts with no free credit; packs are priced in cedis');
  r = await call('a', 'POST', '/comms/send', { audience: 'class', class_id: J1, subject: 'Hi', body: 'Hello parents', sms: true }); ok(r.status === 503, 'SMS is refused until a gateway is configured');
  process.env.SMS_API_KEY = 'k'; process.env.SMS_SENDER_ID = 'TestSchool'; process.env.SMS_API_URL = `http://localhost:${mock.address().port}/sms`;
  r = await call('a', 'POST', '/comms/send', { audience: 'class', class_id: J1, subject: 'Hi', body: 'Hello parents', sms: true }); ok(r.status === 402 && /Not enough SMS credit/.test(r.body.error), 'no credit means no SMS');
  r = await call('a', 'POST', '/comms/send', { audience: 'class', class_id: J1, subject: 'Hi', body: 'Hello parents', online: true }); ok(r.body.online >= 1 && r.body.sms === null, 'online message is free and reaches the inbox');
  r = await call('p1', 'GET', '/messages'); ok(r.body.some((m) => m.subject === 'Hi'), 'parent receives it online');
  r = await call('t2', 'POST', '/sms/buy', {}); ok(r.status === 404, 'no stray buy route');
  r = await call('t', 'POST', '/subscription/pay', { plan: 'sms:s20', phone: '0244123456', provider: 'mtn' }); ok(r.status === 403, 'only the admin can buy credit');
  r = await call('a', 'POST', '/subscription/pay', { plan: 'sms:s20', phone: '0244123456', provider: 'mtn' }); ok(r.status === 200 && r.body.state === 'approve' && lastAmt === 2000, 'buying SMS credit sends a GHS 20.00 Mobile Money prompt');
  const ref = r.body.reference;
  r = await call('a', 'GET', '/subscription/payment/' + ref); ok(r.body.state === 'paid', 'payment confirmed by Paystack');
  r = await call('a', 'GET', '/subscription/payment/' + ref); r = await call('a', 'GET', '/sms'); ok(r.body.balance === 200, 'credit added exactly once (200 SMS)');
  r = await call('a', 'GET', '/subscription'); ok(r.body.status.mode !== undefined, 'subscription page still works');
  r = await call('a', 'POST', '/comms/preview', { audience: 'class', class_id: J1, body: 'Hello parents' }); ok(r.body.phones >= 2 && r.body.per_sms === 1 && r.body.sms_cost === r.body.phones, 'preview shows the SMS cost');
  r = await call('a', 'POST', '/comms/send', { audience: 'class', class_id: J1, subject: 'Hi', body: 'Hello parents', sms: true, online: true }); const used = r.body.sms.units_used; ok(r.status === 200 && r.body.sms.sent >= 2 && smsSent.length >= 1, 'SMS and online sent together');
  r = await call('a', 'GET', '/sms'); ok(r.body.balance === 200 - used && r.body.log.some((l) => l.status === 'sent'), 'credit is deducted and logged');
  const before = r.body.balance; smsFail = true;
  r = await call('a', 'POST', '/comms/send', { audience: 'class', class_id: J1, subject: 'x', body: 'Hello parents', sms: true }); ok(r.status === 200 && r.body.sms.failed >= 2 && r.body.sms.sent === 0, 'gateway failure is reported'); smsFail = false;
  r = await call('a', 'GET', '/sms'); ok(r.body.balance === before, 'failed SMS are refunded');
  const phonesN = (await call('a', 'POST', '/comms/preview', { audience: 'class', class_id: J1, body: 'y' })).body.phones; r = await call('a', 'POST', '/comms/send', { audience: 'class', class_id: J1, subject: 'x', body: 'y'.repeat(400), sms: true }); ok(r.status === 200, 'long message uses several units'); r = await call('a', 'GET', '/sms'); ok(before - r.body.balance === 3 * phonesN, 'a 400-character SMS costs 3 units per phone');
  r = await call('t', 'POST', '/comms/send', { audience: 'class', class_id: J2, subject: 'x', body: 'y', online: true }); ok(r.status === 403, 'teacher cannot message a class they do not teach');
  r = await call('t', 'POST', '/comms/send', { audience: 'defaulters', subject: 'x', body: 'y', online: true }); ok(r.status === 403, 'teacher cannot message defaulters');
  r = await call('b', 'POST', '/comms/send', { audience: 'defaulters', subject: 'Fees', body: 'Please pay', online: true }); ok(r.status === 200 && r.body.online >= 1, 'bursar messages fee defaulters');

  console.log('Assignments, quizzes, auto-marking');
  const Q = [{ type: 'mcq', q: '2+2?', options: ['3', '4', '5'], answer: 1, marks: 2 }, { type: 'tf', q: 'Sun is a star', answer: true, marks: 1 }, { type: 'short', q: 'Capital of Ghana', answer: 'Accra|accra', marks: 2 }, { type: 'essay', q: 'Explain gravity', marks: 5 }];
  r = await call('t', 'POST', '/tasks', { kind: 'quiz', title: 'Quiz 1', class_id: J2, due_at: iso(36e5), questions: Q }); ok(r.status === 403, 'teacher cannot post to a class they do not teach');
  r = await call('t', 'POST', '/tasks', { kind: 'quiz', title: 'Quiz 1', class_id: J1, due_at: iso(36e5), max_attempts: 2, questions: [] }); ok(r.status === 400, 'a quiz needs questions');
  r = await call('t', 'POST', '/tasks', { kind: 'quiz', title: 'Quiz 1', class_id: J1, subject_id: sub, due_at: iso(36e5), max_attempts: 2, questions: Q }); ok(r.status === 200, 'teacher creates a quiz with a due time and 2 attempts'); const qz = r.body.id;
  r = await call('s1', 'GET', '/tasks'); ok(r.body.length === 1 && r.body[0].total === 10 && r.body[0].state === 'open', 'student sees the quiz (total 10 marks)');
  r = await call('s3', 'GET', '/tasks'); ok(r.body.length === 0, 'a student in another class does not see it');
  r = await call('s1', 'GET', '/tasks/' + qz); ok(r.body.questions === undefined, 'task details never include the answers');
  r = await call('s1', 'POST', `/tasks/${qz}/start`); ok(r.status === 200 && r.body.questions.length === 4 && !JSON.stringify(r.body).includes('"answer"'), 'starting the quiz does not reveal answers');
  r = await call('s1', 'POST', `/tasks/${qz}/submit`, { answers: { 0: 1, 1: 'true', 2: ' ACCRA ', 3: 'Gravity pulls things together because of mass and the curvature of spacetime around objects.' } });
  ok(r.status === 200 && r.body.instant.score === 5 && r.body.instant.out_of === 10 && r.body.instant.pending_manual === true && r.body.attempts_left === 1, 'instant auto-mark: 5/10, essay pending');
  r = await call('s1', 'POST', `/tasks/${qz}/start`); r = await call('s1', 'POST', `/tasks/${qz}/submit`, { answers: { 0: 0, 1: 'false', 2: 'Kumasi', 3: 'Different essay text about the nature of attraction between masses in the universe.' } }); ok(r.body.instant.score === 0 && r.body.attempts_left === 0, 'second attempt used');
  r = await call('s1', 'POST', `/tasks/${qz}/start`); ok(r.status === 403 && /all 2/.test(r.body.error), 'no third attempt');
  r = await call('s1', 'GET', '/tasks'); ok(r.body[0].mine[0].score === 5 && r.body[0].mine[0].final === false && /Submitted/.test(r.body[0].mine[0].status), 'student sees best score as provisional until release');
  r = await call('t', 'GET', `/tasks/${qz}/submissions`); const sb = r.body.rows.find((x) => x.attempt === 1); ok(r.body.rows.length === 2 && sb.auto_score === 5 && r.body.missing.length === 1, 'teacher sees both attempts and who has not submitted');
  r = await call('t', 'PUT', '/submissions/' + sb.id, { score: 11 }); ok(r.status === 400, 'mark above the total is rejected');
  r = await call('t', 'PUT', '/submissions/' + sb.id, { score: 8, feedback: 'Good essay' }); ok(r.status === 200, 'teacher modifies the score (essay marked)');
  r = await call('s1', 'POST', `/tasks/${qz}/release`, {}); ok(r.status === 403, 'students cannot release');
  r = await call('t2', 'POST', `/tasks/${qz}/release`, {}); ok(r.status === 403, 'another teacher cannot release');
  r = await call('t', 'POST', '/tasks', { kind: 'quiz', title: 'Quiz 2', class_id: J1, due_at: iso(36e5), questions: [{ type: 'essay', q: 'Discuss', marks: 10 }] }); const q2 = r.body.id;
  await call('s2', 'POST', `/tasks/${q2}/submit`, { answers: { 0: 'My answer about the topic that is long enough to count as an answer here.' } });
  r = await call('t', 'POST', `/tasks/${q2}/release`, {}); ok(r.status === 400 && /waiting to be marked/.test(r.body.error), 'release warns about unmarked work');
  r = await call('t', 'POST', `/tasks/${qz}/release`, {}); ok(r.status === 200 && r.body.released === true, 'teacher releases to the gradebook');
  r = await call('s1', 'GET', '/tasks'); const mq = r.body.find((x) => x.id === qz).mine[0]; ok(mq.score === 8 && mq.final === true && mq.feedback === 'Good essay', 'student now sees the final mark and feedback (best attempt)');
  // review after release + marked file
  r = await call('s1', 'GET', `/tasks/${qz}/review`); ok(r.status === 200 && r.body.score === 8 && r.body.feedback === 'Good essay' && r.body.items.length === 4, 'student reviews the released work with score and comment');
  ok(r.body.items[0].got === 2 && r.body.items[0].correct === '4' && r.body.items[1].correct === 'true' && r.body.items[2].got === 2, 'review shows what the student got on each auto-marked question and the correct answer');
  r = await call('s2', 'GET', `/tasks/${qz}/review`); ok(r.status === 404, 'a student with no released work gets nothing');
  r = await call('s3', 'GET', `/tasks/${qz}/review`); ok(r.status === 404, 'a student of another class cannot review it');
  r = await call('p1', 'GET', `/tasks/${qz}/review`); ok(r.status === 200, 'a parent reviews their own child');
  { const sub = (await call('t', 'GET', `/tasks/${qz}/submissions`)).body.rows.find((x) => x.attempt === 1).id;
    r = await call('t', 'POST', `/submissions/${sub}/feedback-file`, null, { data: PDF, name: 'marked.pdf' }); ok(r.status === 200, 'teacher uploads the marked document');
    r = await call('t2', 'POST', `/submissions/${sub}/feedback-file`, null, { data: PDF }); ok(r.status === 403, 'another teacher cannot');
    r = await call('s1', 'GET', `/submissions/${sub}/feedback-file`); ok(r.status === 200 && r.headers.get('content-disposition').startsWith('attachment'), 'student downloads the marked document');
    r = await call('s2', 'GET', `/submissions/${sub}/feedback-file`); ok(r.status === 403, 'another student cannot download it');
    r = await call('s1', 'GET', `/tasks/${qz}/review`); ok(r.body.has_marked_file === true, 'review says a marked file is available'); }
  r = await call('p1', 'GET', '/gradebook'); ok(r.body.rows[0].cells[0].score === 8 && r.body.rows[0].cells[0].pct === 80 && r.body.rows[0].grade, 'parent sees the released score in the gradebook with a grade');
  r = await call('t', 'GET', '/gradebook?class_id=' + J1); ok(r.body.rows.length === 2 && r.body.tasks.filter((t) => t.released).length === 1 && r.body.tasks.some((t) => !t.released), 'teacher gradebook lists the class');
  r = await call('t', 'GET', '/gradebook?class_id=' + J2); ok(r.status === 403, 'teacher cannot open another class gradebook');
  // worksheet attachment
  r = await call('t', 'POST', '/tasks', { kind: 'assignment', title: 'Worksheet 1', class_id: J1, subject_id: sub, due_at: iso(36e5), total_marks: 20, show_answers: false }); const ws = r.body.id;
  r = await call('t', 'POST', `/tasks/${ws}/attachment`, null, { data: Buffer.from('not a real document at all') }); ok(r.status === 400, 'worksheet must be a real document');
  r = await call('t', 'POST', `/tasks/${ws}/attachment`, null, { data: PDF, name: 'sheet.pdf' }); ok(r.status === 200, 'teacher attaches a worksheet');
  r = await call('t2', 'POST', `/tasks/${ws}/attachment`, null, { data: PDF }); ok(r.status === 403, 'another teacher cannot change it');
  r = await call('s1', 'GET', '/tasks'); ok(r.body.find((x) => x.id === ws).att_name === 'sheet.pdf' && !('data' in r.body[0]), 'the student sees there is a worksheet, never the raw data');
  r = await call('s1', 'GET', `/tasks/${ws}/attachment`); ok(r.status === 200 && r.body.slice(0, 4).toString() === '%PDF', 'student downloads the worksheet');
  r = await call('s3', 'GET', `/tasks/${ws}/attachment`); ok(r.status === 404, 'a student of another class cannot');
  r = await call('s1', 'POST', `/tasks/${ws}/upload`, null, { data: PDF, name: 'answers.pdf' }); ok(r.status === 200, 'student uploads the completed work');
  r = await call('s1', 'POST', `/tasks/${ws}/submit`, { body: '' }); ok(r.status === 200, 'student submits the document');
  { const sub2 = (await call('t', 'GET', `/tasks/${ws}/submissions`)).body.rows[0]; ok(sub2.file_name === 'answers.pdf', 'teacher sees the submitted file');
    r = await call('t', 'GET', `/submissions/${sub2.id}/file`); ok(r.status === 200, 'teacher opens the student document');
    await call('t', 'PUT', '/submissions/' + sub2.id, { score: 15, feedback: 'See the marked copy' }); await call('t', 'POST', `/tasks/${ws}/release`, {});
    r = await call('s1', 'GET', `/tasks/${ws}/review`); ok(r.status === 200 && r.body.score === 15 && r.body.show_answers === false && r.body.items.length === 0, 'document assignment: score and comment are returned (no answer key)'); }

  console.log('Timing and plagiarism');
  r = await call('t', 'POST', '/tasks', { kind: 'homework', title: 'Future HW', class_id: J1, open_at: iso(36e5), due_at: iso(72e5) }); const fut = r.body.id;
  r = await call('s1', 'POST', `/tasks/${fut}/submit`, { body: 'early answer' }); ok(r.status === 403 && /not opened/.test(r.body.error), 'cannot submit before the opening time');
  r = await call('t', 'POST', '/tasks', { kind: 'homework', title: 'Past HW', class_id: J1, open_at: iso(-72e5), due_at: iso(-36e5) }); const past = r.body.id;
  r = await call('s1', 'POST', `/tasks/${past}/submit`, { body: 'late answer' }); ok(r.status === 403 && /closed/.test(r.body.error), 'cannot submit after the due time');
  r = await call('t', 'POST', '/tasks', { kind: 'homework', title: 'Late OK', class_id: J1, due_at: iso(-36e5), allow_late: true }); const lateOk = r.body.id;
  r = await call('s1', 'POST', `/tasks/${lateOk}/submit`, { body: 'a late but allowed answer' }); ok(r.status === 200 && r.body.late === true, 'late work is accepted when allowed, and flagged late');
  r = await call('t', 'POST', '/tasks', { kind: 'test', title: 'Timed test', class_id: J1, due_at: iso(36e5), duration_min: 10, questions: [{ type: 'mcq', q: 'x?', options: ['a', 'b'], answer: 0, marks: 1 }] }); const tt = r.body.id;
  r = await call('s1', 'POST', `/tasks/${tt}/start`); ok(r.body.ends_at, 'a timed test has an end time');
  D.run('UPDATE task_subs SET started_at=? WHERE task_id=?', new Date(Date.now() - 20 * 60000).toISOString(), tt);
  r = await call('s1', 'POST', `/tasks/${tt}/submit`, { answers: { 0: 0 } }); ok(r.status === 403 && /Time is up/.test(r.body.error), 'a test attempt cannot be submitted after its time limit');
  r = await call('t', 'POST', '/tasks', { kind: 'assignment', title: 'Essay HW', class_id: J1, due_at: iso(36e5), total_marks: 20 }); const hw = r.body.id;
  const essay = 'The industrial revolution changed the way people lived and worked because machines replaced hand tools and factories grew in cities across Britain during the eighteenth century.';
  r = await call('s1', 'POST', `/tasks/${hw}/submit`, { body: essay }); ok(r.status === 200 && r.body.instant === null, 'a written assignment is not auto-marked');
  r = await call('s2', 'POST', `/tasks/${hw}/submit`, { body: essay.replace('Britain', 'Europe') }); r = await call('t', 'GET', `/tasks/${hw}/submissions`);
  const flagged = r.body.rows.find((x) => x.name === 'Kofi Boakye'); ok(flagged.plag_pct >= 70 && flagged.plag_level === 'High' && /Ama Mensah/.test(flagged.plag_with), 'copied work is flagged High and names the source student');
  const clean = (await call('s2', 'POST', `/tasks/${hw}/submit`, { body: 'x' })).status; ok(clean === 403, 'single-attempt homework cannot be re-submitted');
  r = await call('t', 'GET', `/tasks/${hw}/submissions`); ok(r.body.rows.find((x) => x.name === 'Ama Mensah').plag_level === '', 'the original is not flagged');
  r = await call('s2', 'POST', `/tasks/${hw}/upload`, null, { data: PDF, name: 'x.pdf' }); ok(r.status === 403, 'upload after the single attempt is used is refused');
  r = await call('t', 'POST', '/tasks', { kind: 'homework', title: 'File HW', class_id: J1, due_at: iso(36e5) }); const fh = r.body.id;
  r = await call('s1', 'POST', `/tasks/${fh}/upload`, null, { data: PDF, name: 'my work.pdf' }); ok(r.status === 200, 'student uploads a file for homework');
  r = await call('s1', 'POST', `/tasks/${fh}/submit`, { body: '' }); ok(r.status === 200, 'file alone is enough to submit');
  r = await call('t', 'GET', `/tasks/${fh}/submissions`); const fid = r.body.rows[0].id; r = await call('t', 'GET', `/submissions/${fid}/file`); ok(r.status === 200 && r.body.slice(0, 4).toString() === '%PDF', 'teacher downloads the submitted file');
  r = await call('s2', 'GET', `/submissions/${fid}/file`); ok(r.status === 403, "another student cannot open someone's file");
  r = await call('s1', 'POST', `/tasks/${fh}/upload`, null, { data: Buffer.from('MZ not allowed exe bytes'), name: 'a.exe' }); ok(r.status === 400 || r.status === 403, 'executables are refused');

  console.log('Resources');
  r = await call('t', 'POST', `/resources?title=Week%201%20Slides&class_id=${J1}&subject_id=${sub}`, null, { data: Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(50)]), name: 'week1.pptx' }); ok(r.status === 200, 'teacher uploads slides (PPTX)'); const rid = r.body.id;
  r = await call('t', 'POST', `/resources?title=Link&class_id=${J2}`, null, { data: Buffer.alloc(0) }); ok(r.status === 403, 'teacher cannot post to a class they do not teach');
  r = await call('t', 'POST', `/resources?title=Video&class_id=${J1}&link=https%3A%2F%2Fyoutu.be%2Fabc`, null, { data: Buffer.alloc(0) }); ok(r.status === 200, 'a video link can be shared');
  r = await call('s1', 'GET', '/resources'); ok(r.body.length === 2, 'students in the class see the resources');
  r = await call('s3', 'GET', '/resources'); ok(r.body.length === 0, 'other classes do not');
  r = await call('s1', 'GET', `/resources/${rid}/file`); ok(r.status === 200 && /attachment/.test(r.headers.get('content-disposition')), 'students download the slides');
  r = await call('s3', 'GET', `/resources/${rid}/file`); ok(r.status === 404, 'other classes cannot download');
  r = await call('s1', 'POST', '/resources?title=Hack', null, { data: PDF }); ok(r.status === 403, 'students cannot upload resources');
  r = await call('t2', 'DELETE', '/resources/' + rid); ok(r.status === 403, 'another teacher cannot delete it');
  r = await call('t', 'DELETE', '/resources/' + rid); ok(r.status === 200, 'owner deletes it');

  console.log('Branding accent');
  r = await call('a', 'PUT', '/branding', { color: '#0b5d3b', accent: '#e0a800' }); r = await fetch(base + '/branding').then((x) => x.json()); ok(r.color === '#0b5d3b' && r.accent === '#e0a800', 'school colour and accent are saved and public');
  r = await call('a', 'PUT', '/branding', { accent: 'red' }); ok(r.status === 400, 'invalid colour rejected');

    // sessions are signed out when the password changes
  { const old = sess.s1; r = await call('s1', 'POST', '/password', { current: 'NewPass#123', next: 'Another#Pass456' }); const mine = r.status; ok(mine === 200, 'student changes password');
    const rr = await fetch(base + '/me', { headers: { cookie: old } }); ok(rr.status === 401, 'the old session cookie stops working after a password change'); r = await call('s1', 'GET', '/me'); ok(r.status === 200, 'the new session issued at the change keeps working'); }
console.log(`\nAll ${pass} v3.3 checks passed.`); mock.close(); srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });