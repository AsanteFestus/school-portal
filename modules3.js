'use strict';
// Photos, online daily register + staff attendance, and the Festech Global subscription (plans, lock on expiry, Paystack, signed renewal codes).
const crypto = require('crypto');
const express = require('express');

const COMPANY = 'Festech Global';
const SMS = require('./sms');
const TRIAL_DAYS = Number(process.env.TRIAL_DAYS || 14);
const num = (v, d) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
// Prices in GHS. The owner can change them with environment variables without touching the code.
const PLANS = () => ({
  monthly: { label: 'Monthly', months: 1, amount: num(process.env.PRICE_MONTHLY, 500), note: 'Whole school, any number of students' },
  termly: { label: 'Flat termly', months: 3, amount: num(process.env.PRICE_TERMLY, 1500), note: 'Whole school, flat price no matter how many students' },
  student_term: { label: 'Per child, per term', months: 3, per_student: num(process.env.PRICE_PER_STUDENT_TERM, 8), note: 'Pay only for the children you have' },
});
const CALC_RATE = () => num(process.env.PRICE_PER_STUDENT_TERM, 8);
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
function addMonths(s, n) { const d = new Date(s + 'T00:00:00Z'), day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(day, last)); return iso(d); }
const daysBetween = (a, b) => Math.round((new Date(a + 'T00:00:00Z') - new Date(b + 'T00:00:00Z')) / 864e5);

module.exports = function init() {
  const D = require('./db');
  const { db, q, q1, run, tx, settings, setSetting } = D;
  const today = () => iso(new Date());
  const OFF = process.env.SUBSCRIPTION_OFF === '1' || process.env.SUBSCRIPTION_EXEMPT === '1'; // SUBSCRIPTION_EXEMPT=1: for the developer's own school only. Never set it for a paying school.

  db.exec(`
CREATE TABLE IF NOT EXISTS photos (kind TEXT NOT NULL, ref INTEGER NOT NULL, mime TEXT NOT NULL, data BLOB NOT NULL, updated TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (kind, ref));
CREATE TABLE IF NOT EXISTS staff_attendance (id INTEGER PRIMARY KEY, staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE, date TEXT NOT NULL, status TEXT NOT NULL, time_in TEXT, remarks TEXT, by_id INTEGER, UNIQUE (staff_id, date));
CREATE TABLE IF NOT EXISTS sub_payments (id INTEGER PRIMARY KEY, reference TEXT UNIQUE NOT NULL, plan TEXT NOT NULL, months INTEGER, amount REAL, students INTEGER, method TEXT, status TEXT DEFAULT 'pending', email TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP, paid_on TEXT, note TEXT);
`);

  // ------------------------------------------------------------ subscription state
  function sub() {
    let s = settings().sub;
    if (!s) { s = { trial_until: addDays(today(), TRIAL_DAYS), paid_until: null, plan: null, perpetual: false }; setSetting('sub', s); }
    return s;
  }
  function status() {
    const s = sub(), t = today();
    if (OFF || s.perpetual) return { mode: 'paid', plan: s.plan, until: null, days_left: null, locked: false, perpetual: true };
    const paid = s.paid_until && s.paid_until >= t, trial = s.trial_until && s.trial_until >= t;
    const until = paid ? s.paid_until : trial ? s.trial_until : (s.paid_until && s.paid_until > (s.trial_until || '') ? s.paid_until : s.trial_until);
    return { mode: paid ? 'paid' : trial ? 'trial' : 'expired', plan: s.plan, until, days_left: daysBetween(until, t), locked: !paid && !trial, perpetual: false };
  }
  const activeStudents = () => q1("SELECT COUNT(*) AS n FROM students WHERE status='Active'").n;
  function priceOf(key, extra) {
    if (String(key).startsWith('sms:')) { const k = SMS.pack(key); return k ? { key, label: `SMS credit: ${k.units} SMS`, months: 0, students: null, price: k.price, sms_units: k.units } : null; }
    const p = PLANS()[key]; if (!p) return null;
    const n = Math.max(activeStudents(), Math.min(Math.floor(Number(extra) || 0), 100000)), amount = p.per_student ? Math.round(p.per_student * Math.max(n, 1) * 100) / 100 : p.amount;
    return { key, ...p, students: n, price: amount };
  }
  function activate({ plan, months, perpetual, reference, method, amount, students, note }) {
    return tx(() => {
      const s = sub(), t = today();
      if (perpetual) s.perpetual = true;
      else { const base = [t, s.paid_until || '', s.trial_until || ''].sort().pop(); s.paid_until = addMonths(base, months); }
      s.plan = plan; setSetting('sub', s);
      run("INSERT INTO sub_payments (reference,plan,months,amount,students,method,status,paid_on,note) VALUES (?,?,?,?,?,?, 'paid', ?, ?) ON CONFLICT(reference) DO UPDATE SET status='paid', paid_on=excluded.paid_on",
        reference, plan, months || 0, amount || 0, students || null, method, t, note || null);
      D.audit(null, 'subscription_paid', `${plan} via ${method} until ${s.paid_until || 'no expiry'}`, '');
      return status();
    });
  }

  // ------------------------------------------------------------ Paystack
  const PSK = () => process.env.PAYSTACK_SECRET_KEY || '';
  const PSAPI = () => (process.env.PAYSTACK_API || 'https://api.paystack.co').replace(/\/$/, '');
  async function paystack(method, path, body) {
    const r = await fetch(PSAPI() + path, { method, headers: { Authorization: 'Bearer ' + PSK(), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
    const j = await r.json().catch(() => ({})); if (!r.ok || j.status === false) { const e = new Error(j.message || 'Paystack could not be reached.'); e.status = 502; throw e; } return j;
  }
  // Asks Paystack what happened to a payment and activates the plan once (and only once) when it succeeded.
  // state: paid | pending | failed
  async function settleReference(ref) {
    const row = q1('SELECT * FROM sub_payments WHERE reference=?', ref);
    if (!row) return { ok: false, state: 'failed', error: 'Unknown payment reference.' };
    if (row.status === 'paid') return { ok: true, state: 'paid', already: true };
    if (row.status === 'failed') return { ok: false, state: 'failed', error: row.note || 'The payment was not completed.' };
    const v = (await paystack('GET', '/transaction/verify/' + encodeURIComponent(ref))).data || {};
    if (['failed', 'abandoned', 'reversed'].includes(v.status)) {
      const why = v.gateway_response && !/^(success|approved)$/i.test(v.gateway_response) ? v.gateway_response : 'The payment was declined or cancelled.';
      run("UPDATE sub_payments SET status='failed', note=? WHERE reference=? AND status='pending'", why, ref);
      return { ok: false, state: 'failed', error: why };
    }
    if (v.status !== 'success') return { ok: false, state: 'pending', error: 'Payment was not completed yet.' };
    if (v.currency && v.currency !== 'GHS') return { ok: false, state: 'failed', error: 'Wrong currency.' };
    if (Math.round(Number(v.amount)) !== Math.round(row.amount * 100)) return { ok: false, state: 'failed', error: 'The amount paid does not match the plan price.' };
    if (q1('SELECT status FROM sub_payments WHERE reference=?', ref).status === 'paid') return { ok: true, state: 'paid', already: true }; // settled by another request while we waited
    if (String(row.plan).startsWith('sms:')) { // SMS credit purchase: add the credit once
      const k = SMS.pack(row.plan); if (!k) return { ok: false, state: 'failed', error: 'Unknown SMS pack.' };
      tx(() => { if (q1('SELECT status FROM sub_payments WHERE reference=?', ref).status !== 'paid') { run("UPDATE sub_payments SET status='paid', paid_on=? WHERE reference=?", today(), ref); SMS.credit(k.units, ref); D.audit(null, 'sms_credit_bought', `${k.units} SMS for GHS ${row.amount}`, ''); } });
      return { ok: true, state: 'paid' };
    }
    activate({ plan: row.plan, months: row.months, reference: ref, method: row.method === 'MoMo' ? 'Mobile Money' : 'Paystack', amount: row.amount, students: row.students, note: row.note });
    return { ok: true, state: 'paid' };
  }
  const PROVIDERS = { mtn: 'MTN MoMo', vod: 'Telecel Cash', atl: 'AirtelTigo Money' };
  function normPhone(v) { let p = String(v || '').replace(/[\s()-]/g, ''); if (p.startsWith('+233')) p = '0' + p.slice(4); else if (/^233\d{9}$/.test(p)) p = '0' + p.slice(3); return /^0\d{9}$/.test(p) ? p : null; }
  // turns Paystack's charge answer into what the screen should do next
  function chargeState(d) {
    const s = (d && d.status) || '';
    if (s === 'success') return 'check';
    if (s === 'failed') return 'failed';
    if (s === 'send_otp') return 'otp';
    return 'approve'; // pay_offline, pending, send_pin ...: the customer approves on the phone
  }

  // ------------------------------------------------------------ public routes (before login)
  function pub(api, { wrap, bad }) {
    // Paystack sends the browser here after payment; we verify with Paystack ourselves, never trusting the URL.
    api.get('/subscription/callback', async (req, res) => {
      let ok = false; try { ok = (await settleReference(String(req.query.reference || req.query.trxref || ''))).ok; } catch (e) { console.error('paystack callback', e.message); }
      res.redirect('/#/subscription/' + (ok ? 'paid' : 'failed'));
    });
    api.post('/subscription/webhook', async (req, res) => {
      try {
        const sig = String(req.headers['x-paystack-signature'] || ''), raw = req.rawBody || Buffer.from('');
        const mine = crypto.createHmac('sha512', PSK() || 'x').update(raw).digest('hex');
        if (!PSK() || sig.length !== mine.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(mine))) return res.sendStatus(401);
        const ev = req.body || {};
        if (ev.event === 'charge.success' && ev.data && ev.data.reference) {
          const ref = String(ev.data.reference); // with many schools one webhook address serves all, so find the school that owns this payment
          if (D.MULTI) { for (const id of D.tenantIds()) { const hit = await D.withTenant(id, async () => (q1('SELECT 1 AS x FROM sub_payments WHERE reference=?', ref) ? (await settleReference(ref), true) : false)); if (hit) break; } }
          else await settleReference(ref);
        }
        res.sendStatus(200);
      } catch (e) { console.error('paystack webhook', e.message); res.sendStatus(500); }
    });
  }

  // ------------------------------------------------------------ gate: nothing but renewal works once expired
  const OPEN = ['/me', '/password', '/my-access', '/branding', '/public'];
  function gate(req, res, next) {
    if (!status().locked || req.user.role === 'developer' || OPEN.includes(req.path) || /^\/(subscription|2fa|account|login)/.test(req.path)) return next();
    res.status(402).json({ error: `The school's ${COMPANY} subscription has expired. Please ask the school administrator to renew it.`, subscription_required: true });
  }

  // ------------------------------------------------------------ routes (after login)
  function mount(api, X) {
    const { bad, wrap, text, req_, need, A, canSeeStudent, teacherClassIds, audit, perm, level } = X;
    const ADM = need('admin');
    // wrap() in server.js is synchronous, so async handlers (Paystack calls) get their own wrapper that also catches rejected promises
    const awrap = (fn) => async (req, res) => { try { const out = await fn(req, res); if (out !== undefined) res.json(out); } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); console.error(e); res.status(500).json({ error: 'Server error' }); } };

    // ---- subscription
    api.get('/subscription/status', wrap((req) => { const s = status(); return req.user.role === 'admin' ? s : { mode: s.mode, locked: s.locked }; }));
    api.get('/subscription', ADM, wrap(() => ({
      company: COMPANY, status: status(), students: activeStudents(), calc_rate: CALC_RATE(), plans: Object.keys(PLANS()).map((k) => priceOf(k)),
      history: q('SELECT reference,plan,months,amount,method,status,paid_on,created FROM sub_payments ORDER BY id DESC LIMIT 30'),
      pay: { paystack: !!PSK(), mode: /^sk_live_/.test(PSK()) ? 'live' : PSK() ? 'test' : 'off', momo_number: process.env.FESTECH_MOMO || '0559233711', momo_name: process.env.FESTECH_MOMO_NAME || COMPANY, contact: process.env.FESTECH_CONTACT || '0559233711' },
    })));
    api.get('/subscription/paystack-check', ADM, awrap(async () => {
      if (!PSK()) return { ok: false, message: 'PAYSTACK_SECRET_KEY is not set on the server.' };
      try { await paystack('GET', '/bank?country=ghana&perPage=1'); return { ok: true, mode: /^sk_live_/.test(PSK()) ? 'live' : 'test', message: 'Paystack accepted the key.' }; }
      catch (x) { return { ok: false, message: 'Paystack did not accept the key: ' + x.message }; }
    }));
    api.post('/subscription/checkout', ADM, awrap(async (req) => {
      if (!PSK()) bad('Online card / MoMo payment is not switched on yet. Use the MoMo payment option below.', 503);
      const p = priceOf(req.body.plan, req.body.students); if (!p) bad('Choose a plan.');
      const email = text(req.body.email, 120) || settings().email;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email || '')) bad('Enter a valid email address for the payment receipt.');
      const feePct = Math.min(num(process.env.PAYSTACK_FEE_PCT, 0), 10), charge = feePct > 0 ? Math.round(p.price / (1 - feePct / 100) * 100) / 100 : p.price; // optional: pass Paystack's fee on to the school
      const reference = 'FG-' + Date.now().toString(36).toUpperCase() + crypto.randomBytes(3).toString('hex').toUpperCase();
      const base = (process.env.PUBLIC_URL || `${req.headers['x-forwarded-proto'] || req.protocol}://${req.headers.host}`).replace(/\/$/, '');
      const j = await paystack('POST', '/transaction/initialize', { email, amount: Math.round(charge * 100), currency: 'GHS', reference, callback_url: base + '/api/subscription/callback',
        channels: ['mobile_money', 'card'], metadata: { plan: p.key, school: settings().school_name, company: COMPANY } });
      run("INSERT INTO sub_payments (reference,plan,months,amount,students,method,status,email) VALUES (?,?,?,?,?, 'Paystack', 'pending', ?)", reference, p.key, p.months, charge, p.students, email);
      audit(req.user.id, 'subscription_checkout', `${p.key} GHS ${charge}`, req.ip);
      return { url: j.data.authorization_url, reference };
    }));
    // Pay by Mobile Money: the customer picks a plan, enters their MoMo number, and Paystack sends the PIN prompt to their phone.
    api.post('/subscription/pay', ADM, awrap(async (req) => {
      if (!PSK()) bad('Online payment is not switched on yet. Please contact Festech Global.', 503);
      const b = req.body, p = priceOf(b.plan, b.students); if (!p) bad('Choose a plan.');
      const phone = normPhone(b.phone); if (!phone) bad('Enter a valid Ghana MoMo number, like 0244123456.');
      if (!PROVIDERS[b.provider]) bad('Choose your Mobile Money network.');
      const email = text(b.email, 120) || settings().email || process.env.PAYSTACK_FALLBACK_EMAIL || 'billing@festechglobal.com';
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) bad('Enter a valid email address or leave it blank.');
      if (q1("SELECT id FROM sub_payments WHERE status='pending' AND method='MoMo' AND created > datetime('now','-3 minutes')")) bad('A payment is already waiting for approval on a phone. Wait a minute or finish it first.', 409);
      const feePct = Math.min(num(process.env.PAYSTACK_FEE_PCT, 0), 10), charge = feePct > 0 ? Math.round(p.price / (1 - feePct / 100) * 100) / 100 : p.price;
      const reference = 'FG-' + Date.now().toString(36).toUpperCase() + crypto.randomBytes(3).toString('hex').toUpperCase();
      const j = await paystack('POST', '/charge', { email, amount: Math.round(charge * 100), currency: 'GHS', reference, mobile_money: { phone, provider: b.provider },
        metadata: { plan: p.key, school: settings().school_name, company: COMPANY } });
      const d = j.data || {}, state = chargeState(d);
      run("INSERT INTO sub_payments (reference,plan,months,amount,students,method,status,email,note) VALUES (?,?,?,?,?, 'MoMo', ?, ?, ?)", reference, p.key, p.months, charge, p.students,
        state === 'failed' ? 'failed' : 'pending', email, `${PROVIDERS[b.provider]} ${phone.slice(0, 4)}***${phone.slice(-3)}`);
      audit(req.user.id, 'subscription_momo', `${p.key} GHS ${charge} ${PROVIDERS[b.provider]}`, req.ip);
      if (state === 'failed') bad(d.message || d.display_text || d.gateway_response || 'The payment could not be started. Check the number and network.');
      if (state === 'check') { const r = await settleReference(reference); return { reference, state: r.state, message: 'Payment received.' }; }
      return { reference, state, amount: charge, message: d.display_text || (state === 'otp' ? 'Enter the code (voucher) sent to your phone.' : 'Approve the payment on your phone by entering your Mobile Money PIN.') };
    }));
    api.post('/subscription/otp', ADM, awrap(async (req) => {
      const ref = String(req.body.reference || ''), otp = text(req.body.otp, 20);
      if (!q1("SELECT id FROM sub_payments WHERE reference=? AND status='pending'", ref)) bad('That payment is not waiting for a code.');
      if (!otp) bad('Enter the code you received.');
      const d = (await paystack('POST', '/charge/submit_otp', { otp, reference: ref })).data || {}, state = chargeState(d);
      if (state === 'failed') bad(d.message || 'That code was not accepted. Check it and try again, or cancel and start again.'); // stays pending so the customer can retype it
      if (state === 'check') return { reference: ref, state: (await settleReference(ref)).state };
      return { reference: ref, state, message: d.display_text || 'Approve the payment on your phone.' };
    }));
    api.post('/subscription/cancel', ADM, wrap((req) => { run("UPDATE sub_payments SET status='failed', note='Cancelled' WHERE reference=? AND status='pending'", String(req.body.reference || '')); return { ok: true }; }));
    api.get('/subscription/payment/:ref', ADM, awrap(async (req) => {
      const r = await settleReference(String(req.params.ref));
      return { state: r.state, error: r.state === 'failed' ? r.error : undefined, status: r.state === 'paid' ? status() : undefined };
    }));
    api.post('/subscription/verify', ADM, awrap(async (req) => {
      const r = await settleReference(String(req.body.reference || '')); if (!r.ok) bad(r.state === 'pending' ? 'This payment has not been approved yet.' : r.error); return { status: status() };
    }));
    // ---- photos
    const KINDS = ['student', 'user', 'staff', 'admission'];
    const MAGIC = [['image/jpeg', [0xff, 0xd8, 0xff]], ['image/png', [0x89, 0x50, 0x4e, 0x47]]];
    const sniff = (b) => { for (const [m, sig] of MAGIC) if (sig.every((x, i) => b[i] === x)) return m; return b.length > 12 && b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP' ? 'image/webp' : null; };
    function canSeePhoto(u, kind, ref) {
      if (u.role === 'admin') return true;
      if (kind === 'student') return canSeeStudent(u, ref);
      if (kind === 'user') { if (+ref === u.id) return true; const t = q1('SELECT role FROM users WHERE id=?', ref); return !!t && ['teacher', 'bursar', 'admin'].includes(t.role); }
      if (kind === 'staff') return level(u, 'staff') !== 'none';
      if (kind === 'admission') return level(u, 'admissions') !== 'none';
      return false;
    }
    function canSetPhoto(u, kind, ref) {
      if (u.role === 'admin') return true;
      if (kind === 'student') return ['teacher', 'parent', 'student'].includes(u.role) && canSeeStudent(u, ref);
      if (kind === 'user') return +ref === u.id;
      if (kind === 'staff') return level(u, 'staff') === 'manage';
      if (kind === 'admission') return level(u, 'admissions') === 'manage';
      return false;
    }
    const exists = (kind, ref) => !!q1(`SELECT id FROM ${{ student: 'students', user: 'users', staff: 'staff', admission: 'admissions' }[kind]} WHERE id=?`, ref);
    api.get('/photos/index', wrap((req) => {
      const out = { student: {}, user: {}, staff: {}, admission: {} };
      for (const r of q('SELECT kind, ref, updated FROM photos')) if (canSeePhoto(req.user, r.kind, r.ref)) out[r.kind][r.ref] = r.updated;
      return out;
    }));
    api.get('/photo/:kind/:id', (req, res) => {
      const { kind, id } = req.params;
      if (!KINDS.includes(kind) || !canSeePhoto(req.user, kind, +id)) return res.status(404).end();
      const p = q1('SELECT mime, data, updated FROM photos WHERE kind=? AND ref=?', kind, +id); if (!p) return res.status(404).end();
      res.set({ 'Content-Type': p.mime, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' }).send(Buffer.from(p.data));
    });
    api.put('/photo/:kind/:id', express.raw({ type: 'image/*', limit: '400kb' }), wrap((req) => {
      const { kind } = req.params, ref = +req.params.id;
      if (!KINDS.includes(kind) || !exists(kind, ref)) bad('Person not found.', 404);
      if (!canSetPhoto(req.user, kind, ref)) bad('You cannot change this photo.', 403);
      const b = req.body; if (!Buffer.isBuffer(b) || b.length < 200) bad('Choose a picture first.');
      if (b.length > 300000) bad('That picture is too large. Please use a smaller one.');
      const mime = sniff(b); if (!mime) bad('Use a JPG, PNG or WEBP picture.');
      run("INSERT INTO photos (kind,ref,mime,data,updated) VALUES (?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(kind,ref) DO UPDATE SET mime=excluded.mime, data=excluded.data, updated=CURRENT_TIMESTAMP", kind, ref, mime, b);
      audit(req.user.id, 'photo_set', `${kind} ${ref}`, req.ip); return { ok: true };
    }));
    api.delete('/photo/:kind/:id', wrap((req) => {
      const { kind } = req.params, ref = +req.params.id;
      if (!KINDS.includes(kind) || !canSetPhoto(req.user, kind, ref)) bad('You cannot change this photo.', 403);
      run('DELETE FROM photos WHERE kind=? AND ref=?', kind, ref); return { ok: true };
    }));
    api.get('/people', need('admin'), wrap(() => q("SELECT id, name, username, role FROM users WHERE active=1 AND role<>'developer' ORDER BY role, name")));

    // ---- daily class register (online attendance)
    const regClasses = (u) => {
      if (u.role === 'admin') return q('SELECT id, name FROM classes ORDER BY id');
      if (u.role !== 'teacher') return [];
      // only the class teacher takes the class register; subject teachers do not
      return q('SELECT id, name FROM classes WHERE class_teacher_id=? ORDER BY id', u.id);
    };
    const regGuard = (u, cid) => { if (!regClasses(u).some((c) => c.id === +cid)) bad('You cannot take the register for this class.', 403); };
    const okDate = (v) => { const d = text(v, 10) || today(); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) bad('Choose a valid date.'); if (d > today()) bad('You cannot mark attendance for a future date.'); return d; };
    api.get('/register/classes', need('admin', 'teacher'), wrap((req) => regClasses(req.user)));
    api.get('/register', need('admin', 'teacher'), wrap((req) => {
      const cid = +req.query.class_id; regGuard(req.user, cid); const d = okDate(req.query.date);
      const rows = q("SELECT s.id, s.code, s.name, a.status, a.remarks FROM students s LEFT JOIN attendance a ON a.student_id=s.id AND a.date=? AND a.subject_id=0 WHERE s.class_id=? AND s.status='Active' ORDER BY s.name", d, cid);
      return { class_id: cid, date: d, marked: rows.filter((r) => r.status).length, students: rows };
    }));
    api.post('/register', need('admin', 'teacher'), wrap((req) => {
      const cid = +req.body.class_id; regGuard(req.user, cid); const d = okDate(req.body.date), S = settings();
      if (req.user.role === 'teacher' && daysBetween(today(), d) > 7) bad('Teachers can only change the register for the last 7 days. Ask the administrator.');
      const ids = new Set(q("SELECT id FROM students WHERE class_id=? AND status='Active'", cid).map((s) => s.id));
      let saved = 0, notified = 0;
      tx(() => {
        for (const r of Array.isArray(req.body.records) ? req.body.records : []) {
          if (!ids.has(+r.student_id) || !['P', 'L', 'A'].includes(r.status)) continue;
          run(`INSERT INTO attendance (student_id,date,status,class_id,subject_id,teacher_id,term,year,remarks) VALUES (?,?,?,?,0,?,?,?,?)
            ON CONFLICT(student_id,date,subject_id) DO UPDATE SET status=excluded.status, remarks=excluded.remarks, teacher_id=excluded.teacher_id`, +r.student_id, d, r.status, cid, req.user.id, S.term, S.year, text(r.remarks, 100));
          saved++;
          if (r.status === 'A' && req.body.notify) {
            const st = q1('SELECT name FROM students WHERE id=?', +r.student_id), subj = `Absence notice ${d}: ${st.name}`;
            for (const p of q("SELECT u.id FROM users u JOIN parent_links l ON l.user_id=u.id WHERE l.student_id=? AND u.active=1", +r.student_id))
              if (!q1('SELECT id FROM messages WHERE to_id=? AND subject=?', p.id, subj)) { run('INSERT INTO messages (from_id,to_id,subject,body) VALUES (?,?,?,?)', req.user.id, p.id, subj, `${st.name} was marked absent from school on ${d}. If this is a mistake or you have a reason, please contact the school office.`); notified++; }
          }
        }
      });
      audit(req.user.id, 'register_saved', `class ${cid} ${d}: ${saved}`, req.ip); return { saved, notified };
    }));
    api.get('/register/history', need('admin', 'teacher'), wrap((req) => {
      const cid = +req.query.class_id; regGuard(req.user, cid);
      return q("SELECT date, SUM(status='P') AS present, SUM(status='L') AS late, SUM(status='A') AS absent, COUNT(*) AS total FROM attendance WHERE class_id=? AND subject_id=0 GROUP BY date ORDER BY date DESC LIMIT 20", cid);
    }));

    // ---- staff attendance
    api.get('/staff-attendance', perm('staff'), wrap((req) => {
      const d = okDate(req.query.date);
      return { date: d, rows: q("SELECT s.id, s.staff_no, s.name, s.role_title, a.status, a.time_in, a.remarks FROM staff s LEFT JOIN staff_attendance a ON a.staff_id=s.id AND a.date=? WHERE s.status<>'Left' ORDER BY s.name", d) };
    }));
    api.post('/staff-attendance', perm('staff', 'manage'), wrap((req) => {
      const d = okDate(req.body.date); let saved = 0;
      tx(() => { for (const r of Array.isArray(req.body.records) ? req.body.records : []) {
        if (!['P', 'L', 'A', 'V'].includes(r.status) || !q1('SELECT id FROM staff WHERE id=?', +r.staff_id)) continue;
        run('INSERT INTO staff_attendance (staff_id,date,status,remarks,by_id) VALUES (?,?,?,?,?) ON CONFLICT(staff_id,date) DO UPDATE SET status=excluded.status, remarks=excluded.remarks, by_id=excluded.by_id', +r.staff_id, d, r.status, text(r.remarks, 100), req.user.id); saved++; } });
      return { saved };
    }));
    // a staff member signs themselves in online (late after 08:00 unless STAFF_START says otherwise)
    api.post('/staff-attendance/checkin', wrap((req) => {
      const st = q1("SELECT id FROM staff WHERE user_id=? AND status<>'Left'", req.user.id); if (!st) bad('Your login is not linked to a staff record. Ask the administrator.');
      const now = new Date(), hhmm = now.toISOString().slice(11, 16), start = process.env.STAFF_START || '08:00', t = today();
      const ex = q1('SELECT status, time_in FROM staff_attendance WHERE staff_id=? AND date=?', st.id, t);
      if (ex && ex.time_in) return { status: ex.status, time_in: ex.time_in, already: true };
      const s = hhmm > start ? 'L' : 'P';
      run('INSERT INTO staff_attendance (staff_id,date,status,time_in,by_id) VALUES (?,?,?,?,?) ON CONFLICT(staff_id,date) DO UPDATE SET status=excluded.status, time_in=excluded.time_in', st.id, t, s, hhmm, req.user.id);
      return { status: s, time_in: hhmm };
    }));
    api.get('/staff-attendance/me', wrap((req) => {
      const st = q1('SELECT id FROM staff WHERE user_id=?', req.user.id); if (!st) return { linked: false };
      return { linked: true, today: q1('SELECT status, time_in FROM staff_attendance WHERE staff_id=? AND date=?', st.id, today()) || null };
    }));
  }

  return { pub, gate, mount, status };
};
