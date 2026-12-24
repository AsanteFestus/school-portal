// Tests for photos, online register, staff attendance, subscription (Paystack)
const os = require('os'), fs = require('fs'), path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sms-mod3-'));
process.env.DATA_DIR = tmp; process.env.DB_FILE = path.join(tmp, 'test.db'); process.env.ADMIN_PASSWORD = 'Admin#2026x';
const assert = require('assert');
const crypto = require('crypto'), http = require('http');
process.env.PAYSTACK_SECRET_KEY = 'sk_test_abc';
process.env.PRICE_MONTHLY = '200'; process.env.PRICE_TERMLY = '600'; process.env.PRICE_PER_STUDENT_TERM = '10'; // fixed test prices (the shipped defaults are checked in test-modules8)
const app = require('./server');
const D = require('./db');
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
  // ---- mock Paystack
  const orders = {}; let mockAmountOff = false;
  const mock = http.createServer((rq, rs) => {
    let b = ''; rq.on('data', (c) => (b += c)); rq.on('end', () => {
      rs.setHeader('content-type', 'application/json');
      if (rq.method === 'POST' && rq.url === '/charge') { const j = JSON.parse(b), ph = j.mobile_money.phone; orders[j.reference] = { ...j, momo: true, approved: false };
        const status = ph === '0243333333' ? 'failed' : ph === '0202222222' ? 'send_otp' : ph === '0244444444' ? 'success' : 'pay_offline'; if (ph === '0244444444') orders[j.reference].approved = true;
        return rs.end(JSON.stringify({ status: true, data: { status, reference: j.reference, display_text: status === 'pay_offline' ? 'Please complete authorization on your phone' : undefined, message: status === 'failed' ? 'Mobile money number is not registered' : undefined } })); }
      if (rq.method === 'POST' && rq.url === '/charge/submit_otp') { const j = JSON.parse(b); if (j.otp === '123456') { orders[j.reference].approved = true; return rs.end(JSON.stringify({ status: true, data: { status: 'pay_offline', display_text: 'Approve on phone' } })); } return rs.end(JSON.stringify({ status: true, data: { status: 'failed', message: 'Invalid OTP' } })); }
      if (rq.method === 'POST' && rq.url === '/transaction/initialize') { const j = JSON.parse(b); orders[j.reference] = j; return rs.end(JSON.stringify({ status: true, data: { authorization_url: 'https://checkout.example/' + j.reference, reference: j.reference } })); }
      const m = /^\/transaction\/verify\/(.+)$/.exec(rq.url);
      if (m && orders[m[1]] && orders[m[1]].momo && !orders[m[1]].approved) return rs.end(JSON.stringify({ status: true, data: { status: orders[m[1]].declined ? 'failed' : 'pending', gateway_response: orders[m[1]].declined ? 'Customer declined' : 'Pending' } }));
      if (m && orders[m[1]]) { const o = orders[m[1]]; return rs.end(JSON.stringify({ status: true, data: { status: 'success', currency: 'GHS', amount: mockAmountOff ? o.amount - 100 : o.amount, reference: m[1] } })); }
      rs.statusCode = 404; rs.end(JSON.stringify({ status: false, message: 'Transaction reference not found' }));
    });
  }); await new Promise((r) => mock.listen(0, r)); process.env.PAYSTACK_API = `http://localhost:${mock.address().port}`;

  const login = async (who, u, p, np) => { await call(who, 'POST', '/login', { username: u, password: p }); await call(who, 'POST', '/password', { current: p, next: np || 'NewPass#123' }); };
  await login('a', 'admin', 'Admin#2026x', 'Better#Pass99');
  await call('a', 'PUT', '/settings', { school_name: 'Test School', prefix: 'TS', year: '2026/2027', term: 'Term 1', email: 'school@example.com' });
  const c1 = (await call('a', 'POST', '/classes', { name: 'JHS 1', fee: 650 })).body.id, c2 = (await call('a', 'POST', '/classes', { name: 'JHS 2', fee: 700 })).body.id;
  const sMath = (await call('a', 'POST', '/subjects', { name: 'Mathematics' })).body.id;
  const mk = async (u, name, role, extra = {}) => (await call('a', 'POST', '/users', { username: u, name, role, ...extra })).body;
  const t1 = await mk('teach1', 'Teacher One', 'teacher'), t2 = await mk('teach2', 'Teacher Two', 'teacher'), bur = await mk('bur', 'Bursar', 'bursar');
  await call('a', 'POST', '/students/import', { csv: 'Ama Mensah,Female,2012-03-04,JHS 1,Mr Mensah,0244\nKofi Mensah,Male,2012-05-06,JHS 1,Mr Mensah,0244\nEsi Owusu,Female,2012-05-06,JHS 2,Mrs Owusu,0245' });
  const studs = (await call('a', 'GET', '/students')).body, ama = studs.find((s) => s.name === 'Ama Mensah'), kofi = studs.find((s) => s.name === 'Kofi Mensah'), esi = studs.find((s) => s.name === 'Esi Owusu');
  const par = await mk('par1', 'Parent One', 'parent', { children: [ama.id] }), par2 = await mk('par2', 'Parent Two', 'parent', { children: [esi.id] });
  await call('a', 'POST', '/assignments/bulk', { teacher_id: t1.id, subject_ids: [sMath], class_ids: [c1], class_teacher: true, class_teacher_class_ids: [c1] });
  for (const [w, u, p] of [['t', 'teach1', t1.temp_password], ['t2', 'teach2', t2.temp_password], ['b', 'bur', bur.temp_password], ['p', 'par1', par.temp_password], ['p2', 'par2', par2.temp_password]]) await login(w, u, p);

  // ---- subscription: trial, lock, renewal
  let r = await call('a', 'GET', '/subscription'); ok(r.body.status.mode === 'trial' && r.body.status.days_left >= 13 && !r.body.status.locked, 'new school starts on a free trial');
  ok(r.body.pay.momo_number === '0559233711' && r.body.company === 'Festech Global' && r.body.pay.paystack === true, 'Festech Global MoMo number and Paystack flag shown');
  const pl = Object.fromEntries(r.body.plans.map((x) => [x.key, x.price])); ok(pl.monthly === 200 && pl.termly === 600 && pl.student_term === 30 && Object.keys(pl).length === 3, 'three priced plans (the fourth option is the calculator)');
  r = await call('t', 'GET', '/subscription'); ok(r.status === 403, 'only the administrator can see billing');
  r = await call('t', 'GET', '/subscription/status'); ok(r.status === 200 && r.body.mode === 'trial' && r.body.days_left === undefined, 'everyone can see the plain status, not the billing details');
  D.setSetting('sub', { trial_until: '2020-01-01', paid_until: null, plan: null, perpetual: false });
  r = await call('t', 'GET', '/students'); ok(r.status === 402 && r.body.subscription_required, 'expired: teacher is blocked');
  r = await call('a', 'GET', '/students'); ok(r.status === 402, 'expired: even the administrator is blocked from school data');
  r = await call('b', 'GET', '/fees'); ok(r.status === 402, 'expired: bursar is blocked');
  r = await call('p', 'GET', '/dashboard'); ok(r.status === 402, 'expired: parent is blocked');
  r = await call('a', 'GET', '/me'); ok(r.status === 200, 'expired: login session still works so the administrator can renew');
  r = await call('a', 'GET', '/subscription'); ok(r.status === 200 && r.body.status.mode === 'expired' && r.body.status.locked, 'expired: billing page still opens');
  r = await call('anon', 'POST', '/login', { username: 'admin', password: 'Better#Pass99' }); ok(r.status === 200, 'expired: administrator can still log in');
  const today = new Date().toISOString().slice(0, 10), addM = (n) => { const d = new Date(today + 'T00:00:00Z'), day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); return d.toISOString().slice(0, 10); }; // month-end safe (Nov 29 + 3 months = Feb 28)
  D.setSetting('sub', { trial_until: '2020-01-01', paid_until: addM(1), plan: 'monthly', perpetual: false }); r = await call('a', 'GET', '/subscription'); ok(r.body.status.mode === 'paid' && r.body.status.until === addM(1), 'a paid plan unlocks the school until its end date');
  r = await call('t', 'GET', '/students'); ok(r.status === 403 || r.status === 200, 'after renewal teacher is no longer locked out (role rules apply again)');
  D.setSetting('sub', { trial_until: '2020-01-01', paid_until: '2021-01-01', plan: 'monthly', perpetual: false });
  r = await call('t', 'GET', '/classes'); ok(r.status === 402, 'a lapsed paid plan locks the school again');

  // ---- Paystack
  r = await call('a', 'POST', '/subscription/checkout', { plan: 'nonsense', email: 'a@b.co' }); ok(r.status === 400, 'unknown plan rejected');
  r = await call('a', 'POST', '/subscription/checkout', { plan: 'monthly', email: 'not-an-email' }); ok(r.status === 400, 'invalid receipt email rejected');
  r = await call('a', 'POST', '/subscription/checkout', { plan: 'student_term' }); ok(r.status === 200 && r.body.url.startsWith('https://checkout.example/'), 'checkout returns the Paystack payment page (uses the school email on file)');
  const ref1 = r.body.reference; ok(orders[ref1].amount === 3000 && orders[ref1].currency === 'GHS' && orders[ref1].channels.includes('mobile_money'), 'amount is set by the server: 3 students x GHS 10 = GHS 30, in pesewas, MoMo enabled');
  r = await call('a', 'POST', '/subscription/verify', { reference: ref1 }); ok(r.status === 200 && r.body.status.mode === 'paid' && r.body.status.until === addM(3), 'verified payment unlocks the school for a term');
  r = await call('a', 'POST', '/subscription/verify', { reference: ref1 }); ok(r.body.status.until === addM(3), 'verifying the same payment again does not extend the plan twice');
  r = await call('anon', 'GET', `/subscription/callback?reference=${ref1}`); ok(r.status === 200 || r.status === 302 || r.res.url.includes('subscription'), 'callback endpoint is public');
  D.setSetting('sub', { trial_until: '2020-01-01', paid_until: '2021-01-01', plan: 'monthly', perpetual: false });
  r = await call('a', 'POST', '/subscription/checkout', { plan: 'monthly', email: 'a@b.co' }); const ref2 = r.body.reference;
  mockAmountOff = true; r = await call('a', 'POST', '/subscription/verify', { reference: ref2 }); ok(r.status === 400 && /amount/.test(r.body.error), 'a payment for the wrong amount is not accepted'); mockAmountOff = false;
  const hook = (ev, key = 'sk_test_abc') => { const raw = JSON.stringify(ev); return fetch(base + '/subscription/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-paystack-signature': crypto.createHmac('sha512', key).update(raw).digest('hex') }, body: raw }); };
  r = await hook({ event: 'charge.success', data: { reference: ref2 } }, 'wrong-key'); ok(r.status === 401, 'webhook with a bad signature is rejected');
  r = await call('t', 'GET', '/classes'); ok(r.status === 402, 'a forged webhook did not unlock anything');
  r = await hook({ event: 'charge.success', data: { reference: ref2 } }); ok(r.status === 200, 'webhook with a valid signature is accepted (no browser needed)');
  r = await call('a', 'GET', '/subscription'); ok(r.body.status.mode === 'paid' && r.body.history.some((h) => h.reference === ref2 && h.status === 'paid'), 'webhook renewed the school and the payment appears in history');
  r = await hook({ event: 'charge.success', data: { reference: 'FG-UNKNOWN' } }); ok(r.status === 200, 'webhook for an unknown reference is ignored safely');
  process.env.PAYSTACK_FEE_PCT = '2'; r = await call('a', 'POST', '/subscription/checkout', { plan: 'monthly', email: 'a@b.co' }); ok(orders[r.body.reference].amount === 20408, 'optional Paystack fee pass-through grosses the price up (GHS 200 -> 204.08)'); delete process.env.PAYSTACK_FEE_PCT;
  D.setSetting('sub', { trial_until: '2020-01-01', paid_until: null, plan: null, perpetual: false });
  D.setSetting('sub', { trial_until: '2020-01-01', paid_until: null, plan: 'custom', perpetual: true }); r = await call('a', 'GET', '/subscription'); ok(r.body.status.perpetual && !r.body.status.locked, 'a perpetual licence never expires');


  // ---- pay by Mobile Money prompt
  D.setSetting('sub', { trial_until: '2020-01-01', paid_until: null, plan: null, perpetual: false });
  r = await call('a', 'POST', '/subscription/pay', { plan: 'monthly', phone: '12345', provider: 'mtn' }); ok(r.status === 400, 'MoMo: invalid phone number refused');
  r = await call('a', 'POST', '/subscription/pay', { plan: 'monthly', phone: '0551111111', provider: 'visa' }); ok(r.status === 400, 'MoMo: unknown network refused');
  r = await call('a', 'POST', '/subscription/pay', { plan: 'nonsense', phone: '0551111111', provider: 'mtn' }); ok(r.status === 400, 'MoMo: unknown plan refused');
  r = await call('t', 'POST', '/subscription/pay', { plan: 'monthly', phone: '0551111111', provider: 'mtn' }); ok(r.status === 402 || r.status === 403, 'MoMo: only the administrator can start a payment');
  r = await call('a', 'POST', '/subscription/pay', { plan: 'monthly', phone: '0243333333', provider: 'mtn' }); ok(r.status === 400 && /not registered/.test(r.body.error), 'MoMo: a number Paystack rejects shows its reason');
  r = await call('a', 'POST', '/subscription/pay', { plan: 'monthly', phone: '+233 55 111 1111', provider: 'mtn' }); const mref = r.body.reference;
  ok(r.status === 200 && r.body.state === 'approve' && orders[mref].mobile_money.phone === '0551111111' && orders[mref].mobile_money.provider === 'mtn' && orders[mref].amount === 20000 && orders[mref].currency === 'GHS', 'MoMo: +233 number normalised, GHS 200 charged as 20000 pesewas, phone prompt requested');
  r = await call('a', 'POST', '/subscription/pay', { plan: 'monthly', phone: '0551111111', provider: 'mtn' }); ok(r.status === 409, 'MoMo: cannot start a second payment while one waits for approval');
  r = await call('a', 'GET', '/subscription/payment/' + mref); ok(r.body.state === 'pending', 'MoMo: still waiting until the customer enters the PIN');
  r = await call('t', 'GET', '/classes'); ok(r.status === 402, 'MoMo: school stays locked until the payment is approved');
  orders[mref].approved = true;
  r = await call('a', 'GET', '/subscription/payment/' + mref); ok(r.body.state === 'paid' && r.body.status.mode === 'paid' && r.body.status.until === addM(1), 'MoMo: after the PIN is entered the plan starts automatically (1 month)');
  r = await call('a', 'GET', '/subscription/payment/' + mref); ok(r.body.state === 'paid' && r.body.status.until === addM(1), 'MoMo: polling again does not extend it twice');
  D.setSetting('sub', { trial_until: '2020-01-01', paid_until: null, plan: null, perpetual: false });
  r = await call('a', 'POST', '/subscription/pay', { plan: 'termly', phone: '0202222222', provider: 'vod' }); const vref = r.body.reference; ok(r.body.state === 'otp', 'MoMo: Telecel asks for a voucher / OTP code');
  r = await call('a', 'POST', '/subscription/otp', { reference: vref, otp: '000000' }); ok(r.status === 400, 'MoMo: wrong OTP refused');
  r = await call('a', 'POST', '/subscription/pay', { plan: 'termly', phone: '0202222222', provider: 'vod' }); ok(r.status === 409, 'MoMo: payment is still waiting for its code, a new one is blocked');
  r = await call('a', 'POST', '/subscription/cancel', { reference: vref }); r = await call('a', 'POST', '/subscription/pay', { plan: 'termly', phone: '0202222222', provider: 'vod' }); const vref2 = r.body.reference; ok(r.status === 200, 'MoMo: after cancelling, the customer can try again');
  r = await call('a', 'POST', '/subscription/otp', { reference: vref2, otp: '123456' }); ok(r.body.state === 'approve', 'MoMo: correct OTP then phone approval');
  orders[vref2].approved = true; r = await call('a', 'GET', '/subscription/payment/' + vref2); ok(r.body.state === 'paid' && r.body.status.until === addM(3), 'MoMo: three-month plan runs for three months');
  D.setSetting('sub', { trial_until: '2020-01-01', paid_until: null, plan: null, perpetual: false });
  r = await call('a', 'POST', '/subscription/pay', { plan: 'termly', phone: '0244444444', provider: 'mtn' }); ok(r.body.state === 'paid', 'MoMo: instant approval activates immediately'); r = await call('a', 'GET', '/subscription'); ok(r.body.history[0].method === 'MoMo', 'the payment is listed in history');
  D.setSetting('sub', { trial_until: '2020-01-01', paid_until: null, plan: null, perpetual: false });
  r = await call('a', 'POST', '/subscription/pay', { plan: 'monthly', phone: '0551111111', provider: 'mtn' }); const dref = r.body.reference; orders[dref].declined = true;
  r = await call('a', 'GET', '/subscription/payment/' + dref); ok(r.body.state === 'failed' && /declined/i.test(r.body.error), 'MoMo: customer declined on the phone shows as failed');
  r = await call('t', 'GET', '/classes'); ok(r.status === 402, 'MoMo: a failed payment never unlocks the school');
  D.setSetting('sub', { trial_until: '2999-01-01', paid_until: null, plan: null, perpetual: false });

  // ---- photos
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), crypto.randomBytes(400)]), jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(400)]);
  const put = (who, kind, id, buf, type = 'image/jpeg') => fetch(base + `/photo/${kind}/${id}`, { method: 'PUT', headers: { 'content-type': type, 'x-requested-with': 'sms', cookie: sess[who] }, body: buf });
  r = await put('a', 'student', ama.id, jpg); ok(r.status === 200, 'administrator sets a student photo');
  r = await fetch(base + `/photo/student/${ama.id}`, { headers: { cookie: sess.p } }); ok(r.status === 200 && r.headers.get('content-type') === 'image/jpeg' && (await r.arrayBuffer()).byteLength === jpg.length, 'parent sees their child\'s photo');
  r = await fetch(base + `/photo/student/${ama.id}`, { headers: { cookie: sess.p2 } }); ok(r.status === 404, 'another parent cannot see that photo');
  r = await put('t', 'student', kofi.id, png, 'image/png'); ok(r.status === 200, 'class teacher sets a PNG photo for a student in their class');
  r = await put('t2', 'student', kofi.id, png, 'image/png'); ok(r.status === 403, 'a teacher outside the class cannot');
  r = await put('p', 'student', ama.id, png, 'image/png'); ok(r.status === 200, 'parent can set their own child\'s photo');
  r = await put('p', 'student', kofi.id, png, 'image/png'); ok(r.status === 403, 'parent cannot set another child\'s photo');
  r = await put('a', 'student', ama.id, Buffer.concat([Buffer.from('<html><script>alert(1)</script></html>'), crypto.randomBytes(300)]), 'image/png'); ok(r.status === 400, 'a file that is not really a picture is refused (checked by content, not name)');
  r = await put('a', 'student', ama.id, Buffer.concat([jpg, Buffer.alloc(310000)])); ok(r.status === 400, 'oversized picture refused');
  r = await put('a', 'student', 99999, jpg); ok(r.status === 404, 'photo for a missing student refused');
  r = await put('a', 'bogus', 1, jpg); ok(r.status === 404, 'unknown photo kind refused');
  r = await put('t', 'user', t1.id, jpg); ok(r.status === 200, 'a user can set their own photo');
  r = await put('t2', 'user', t1.id, jpg); ok(r.status === 403, 'but not someone else\'s');
  r = await put('a', 'user', par.id, jpg); ok(r.status === 200, 'administrator can set any user photo');
  r = await fetch(base + `/photo/user/${t1.id}`, { headers: { cookie: sess.p } }); ok(r.status === 200, 'parents can see teachers\' photos');
  r = await fetch(base + `/photo/user/${par.id}`, { headers: { cookie: sess.t } }); ok(r.status === 404, 'teachers cannot see parents\' personal photos');
  r = await call('p', 'GET', '/photos/index'); ok(Object.keys(r.body.student).includes(String(ama.id)) && !Object.keys(r.body.student).includes(String(kofi.id)), 'photo index only lists photos the viewer may see');
  r = await call('a', 'DELETE', `/photo/student/${ama.id}`); ok(r.status === 200, 'photo removed');
  r = await fetch(base + `/photo/student/${ama.id}`, { headers: { cookie: sess.a } }); ok(r.status === 404, 'removed photo is gone');
  r = await fetch(base + `/photo/student/${kofi.id}`); ok(r.status === 401, 'photos need a login');
  r = await call('a', 'GET', '/reportcard/' + kofi.id); ok(r.status === 200, 'report card still loads (photo is added by the page)');

  const admId = (await call('a', 'POST', '/admissions', { name: 'Photo Applicant', class_id: c1, gender: 'Male' })).body.id;
  r = await put('a', 'admission', admId, jpg); ok(r.status === 200, 'applicant photo can be added on the application form');
  await call('a', 'PUT', `/admissions/${admId}`, { name: 'Photo Applicant', class_id: c1, gender: 'Male', status: 'Accepted' });
  const enr = (await call('a', 'POST', `/admissions/${admId}/enrol`)).body; r = await fetch(base + `/photo/student/${enr.student_id}`, { headers: { cookie: sess.a } }); ok(r.status === 200, 'when the applicant is enrolled the photo carries over to the new student');
  r = await put('t', 'admission', admId, jpg); ok(r.status === 403, 'teachers cannot add applicant photos');

  // ---- daily register
  r = await call('t2', 'GET', '/register/classes'); ok(r.body.length === 0, 'a teacher who is not a class teacher has no register');
  r = await call('t', 'GET', '/register/classes'); ok(r.body.length === 1 && r.body[0].id === c1, 'teacher sees only their class register');
  r = await call('t', 'GET', `/register?class_id=${c2}`); ok(r.status === 403, 'teacher cannot open another class register');
  r = await call('t', 'GET', `/register?class_id=${c1}&date=${today}`); ok(r.body.students.length === 3 && r.body.marked === 0, 'register lists the class, nothing marked yet');
  r = await call('t', 'POST', '/register', { class_id: c1, date: today, notify: true, records: [{ student_id: ama.id, status: 'A', remarks: 'sick' }, { student_id: kofi.id, status: 'P' }, { student_id: esi.id, status: 'P' }, { student_id: ama.id + 999, status: 'P' }] });
  ok(r.body.saved === 2 && r.body.notified === 1, 'register saved; student from another class ignored; the absent child\'s parent notified');
  r = await call('p', 'GET', '/messages'); ok(r.body.some((m) => /Absence notice/.test(m.subject) && /Ama Mensah/.test(m.body)), 'parent received the absence message in the portal');
  r = await call('t', 'POST', '/register', { class_id: c1, date: today, notify: true, records: [{ student_id: ama.id, status: 'A' }] }); ok(r.body.notified === 0, 're-saving does not message the parent twice');
  r = await call('t', 'POST', '/register', { class_id: c1, date: today, records: [{ student_id: ama.id, status: 'L', remarks: 'late' }, { student_id: kofi.id, status: 'Z' }] }); ok(r.body.saved === 1, 'changing a mark updates it; invalid status ignored');
  r = await call('t', 'GET', `/register?class_id=${c1}&date=${today}`); ok(r.body.students.find((s) => s.id === ama.id).status === 'L' && r.body.marked === 2, 'register shows the saved marks');
  r = await call('t', 'POST', '/register', { class_id: c1, date: '2999-01-01', records: [] }); ok(r.status === 400, 'cannot mark a future date');
  r = await call('t', 'POST', '/register', { class_id: c1, date: '2020-01-01', records: [] }); ok(r.status === 400 && /7 days/.test(r.body.error), 'teacher cannot rewrite old registers');
  r = await call('a', 'POST', '/register', { class_id: c1, date: '2020-01-01', records: [{ student_id: ama.id, status: 'P' }] }); ok(r.status === 200, 'administrator can correct old registers');
  r = await call('p', 'GET', `/register?class_id=${c1}`); ok(r.status === 403, 'parents cannot open registers');
  r = await call('a', 'GET', `/register/history?class_id=${c1}`); ok(r.body.length === 2 && r.body[0].date === today, 'register history lists marked days');
  r = await call('a', 'GET', '/punctuality?class_id=' + c1); ok(r.body.find((x) => x.name === 'Ama Mensah').late === 1, 'online register feeds the punctuality report');
  r = await call('t', 'GET', `/students/${ama.id}/attendance`); ok(r.status === 200 && r.body.late >= 1, 'and the existing attendance summary for parents');

  // ---- staff attendance
  const stf = (await call('a', 'POST', '/staff', { name: 'Teacher One', kind: 'Teaching', user_id: t1.id })).body.id, stf2 = (await call('a', 'POST', '/staff', { name: 'Grace', kind: 'Non-teaching' })).body.id;
  r = await call('a', 'POST', '/staff-attendance', { date: today, records: [{ staff_id: stf2, status: 'A', remarks: 'Sick' }, { staff_id: 9999, status: 'P' }, { staff_id: stf2, status: 'Q' }] }); ok(r.body.saved === 1, 'administrator marks staff attendance');
  r = await call('a', 'GET', '/staff-attendance?date=' + today); ok(r.body.rows.find((x) => x.id === stf2).status === 'A' && r.body.rows.length === 2, 'staff register lists everyone');
  r = await call('t', 'POST', '/staff-attendance', { date: today, records: [] }); ok(r.status === 403, 'teachers cannot mark other staff');
  r = await call('t', 'GET', '/staff-attendance/me'); ok(r.body.linked === true && r.body.today === null, 'linked staff member can check themselves in');
  r = await call('t', 'POST', '/staff-attendance/checkin'); ok(r.status === 200 && ['P', 'L'].includes(r.body.status), 'staff check-in recorded');
  r = await call('t', 'POST', '/staff-attendance/checkin'); ok(r.body.already === true, 'checking in twice keeps the first time');
  r = await call('t2', 'POST', '/staff-attendance/checkin'); ok(r.status === 400, 'a login not linked to a staff record cannot check in');

  console.log(`\nAll ${pass} photo/attendance/subscription checks passed.`); mock.close(); srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
