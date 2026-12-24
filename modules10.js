'use strict';
// v3.6: report workflow (teacher signs -> head remarks + bill -> approve), arrears, account security (2FA) and the developer console.
const fs = require('fs'), path = require('path');
const SEC = require('./security');

const TEACHER_REMARKS = ['Excellent performance, keep it up', 'Very good, can do better', 'Good effort, needs improvement in Maths', 'Needs serious attention', 'Fair, work harder next term', 'Poor, needs support'];
const HEAD_REMARKS = ['Promoted to the next class', 'Promoted on trial, must improve', 'Excellent result, congratulations', 'Satisfactory result', 'Needs to work much harder', 'Parents please see the Head Teacher'];

module.exports = function init() {
  const D = require('./db');
  const { q, q1, run, tx, settings, setSetting, classResults, feeRow, db } = D;
  const lists = () => { const s = settings().report_remarks || {}; return { teacher: Array.isArray(s.teacher) && s.teacher.length ? s.teacher : TEACHER_REMARKS, head: Array.isArray(s.head) && s.head.length ? s.head : HEAD_REMARKS }; };
  const ymd = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !isNaN(Date.parse(v)) ? String(v) : null);
  const now = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
  const getRS = (sid, S) => q1('SELECT * FROM result_status WHERE student_id=? AND term=? AND year=?', sid, S.term, S.year);
  const ensureRS = (sid, S) => run("INSERT OR IGNORE INTO result_status (student_id,term,year,status,flow) VALUES (?,?,?,'Draft','Draft')", sid, S.term, S.year);

  function mount(api, X) {
    const { bad, wrap, text, need, audit, canSeeStudent, today } = X;
    const STAFF = need('admin', 'teacher', 'bursar', 'examofficer'), HEADS = need('admin'), BILLERS = need('admin', 'bursar');
    const classTeacherIds = (u) => q('SELECT id FROM classes WHERE class_teacher_id=?', u.id).map((r) => r.id);
    function classFor(req, cid) {
      cid = +cid; if (!cid) bad('Choose a class.');
      const c = q1('SELECT * FROM classes WHERE id=?', cid); if (!c) bad('Class not found.', 404);
      if (req.user.role === 'teacher' && !classTeacherIds(req.user).includes(cid)) bad('Only the class teacher prepares and signs the class report.', 403);
      return c;
    }
    const rosterIds = (cid) => q("SELECT id FROM students WHERE class_id=? AND status='Active' ORDER BY name", cid).map((r) => r.id);

    // ------------------------------------------------ remark lists
    api.get('/report/remarks', STAFF, wrap(() => lists()));
    api.put('/report/remarks', HEADS, wrap((req) => {
      const clean = (a) => [...new Set((Array.isArray(a) ? a : String(a || '').split('\n')).map((x) => String(x).trim().slice(0, 120)).filter(Boolean))].slice(0, 40);
      const t = clean(req.body.teacher), h = clean(req.body.head);
      if (!t.length || !h.length) bad('Each list needs at least one remark.');
      setSetting('report_remarks', { teacher: t, head: h }); audit(req.user.id, 'report_remarks_edited', '', req.ip); return lists();
    }));

    // ------------------------------------------------ the class report sheet
    api.get('/report/flow', STAFF, wrap((req) => {
      const S = settings(), c = classFor(req, req.query.class_id), L = lists();
      const res = classResults(c.id, S.term, S.year, S), isBur = req.user.role === 'bursar';
      const ct = c.class_teacher_id ? q1('SELECT name FROM users WHERE id=?', c.class_teacher_id) : null;
      const rows = res.map((r) => {
        const rs = getRS(r.id, S) || {}, f = feeRow({ id: r.id, class_id: c.id, code: r.code, name: r.name }, S.term, S.year);
        const base = { id: r.id, code: r.code, name: r.name, flow: rs.flow || 'Draft', next_bill: rs.next_bill ?? null, bill_note: rs.bill_note || '', owed: f.balance, class_fee: f.net };
        if (isBur) return base;
        return { ...base, total: r.total, average: r.average, grade: r.grade, position: r.position, result: r.result, teacher_remark: rs.teacher_comment || '', head_remark: rs.head_comment || '', return_note: rs.return_note || '',
          teacher_signed: rs.teacher_signed || null, head_signed: rs.head_signed || null };
      });
      const flows = new Set(rows.map((r) => r.flow));
      const state = rows.length && [...flows].every((x) => x === 'Approved') ? 'Approved' : flows.has('Submitted') ? 'Submitted' : 'Draft';
      const any = res.length ? getRS(res[0].id, S) || {} : {};
      return { class: { id: c.id, name: c.name, class_teacher: ct ? ct.name : null, fee: c.fee || 0 }, term: S.term, year: S.year, state, next_begins: any.next_begins || '', lists: L, rows,
        me: { can_edit: req.user.role === 'teacher' && state === 'Draft', can_review: req.user.role === 'admin' && state !== 'Draft', can_bill: ['admin', 'bursar'].includes(req.user.role) && state !== 'Approved' } };
    }));

    // Teacher: save as a draft (can be edited again later)
    api.post('/report/save', need('teacher'), wrap((req) => {
      const S = settings(), c = classFor(req, req.body.class_id), L = lists(), ids = new Set(rosterIds(c.id));
      let saved = 0;
      tx(() => { for (const it of req.body.items || []) {
        const sid = +it.student_id; if (!ids.has(sid)) continue;
        const rem = String(it.remark || '').trim(); if (rem && !L.teacher.includes(rem)) bad('Please choose a remark from the list.');
        ensureRS(sid, S); const rs = getRS(sid, S);
        if ((rs.flow || 'Draft') !== 'Draft') bad('This report was already submitted. Ask the head to return it if it needs changes.', 409);
        run('UPDATE result_status SET teacher_comment=?, teacher_id=? WHERE student_id=? AND term=? AND year=?', rem, req.user.id, sid, S.term, S.year); saved++;
      } });
      audit(req.user.id, 'report_saved', `${c.name}: ${saved}`, req.ip); return { saved };
    }));
    // Teacher: submit = signs the class report and locks it for the teacher
    api.post('/report/submit', need('teacher'), wrap((req) => {
      const S = settings(), c = classFor(req, req.body.class_id), ids = rosterIds(c.id);
      if (!ids.length) bad('There are no students in this class.');
      const missing = ids.filter((sid) => { const rs = getRS(sid, S); return !(rs && rs.teacher_comment && (rs.flow || 'Draft') === 'Draft'); }).length;
      const done = ids.filter((sid) => (getRS(sid, S) || {}).flow === 'Submitted').length;
      if (done === ids.length) bad('Already submitted.', 409);
      if (missing) bad(`Choose a remark for every student before you submit (${missing} still missing).`);
      tx(() => { for (const sid of ids) run("UPDATE result_status SET flow='Submitted', teacher_id=?, teacher_signed=?, submitted=?, return_note=NULL WHERE student_id=? AND term=? AND year=?", req.user.id, now(), now(), sid, S.term, S.year); });
      audit(req.user.id, 'report_submitted', c.name, req.ip); return { submitted: ids.length };
    }));
    // Head/admin: remarks, next term start date
    api.post('/report/head', HEADS, wrap((req) => {
      const S = settings(), c = classFor(req, req.body.class_id), ids = new Set(rosterIds(c.id)); let saved = 0;
      tx(() => {
        for (const it of req.body.items || []) {
          const sid = +it.student_id; if (!ids.has(sid)) continue; ensureRS(sid, S);
          if ((getRS(sid, S).flow) === 'Draft') bad('The class teacher has not submitted this report yet.', 409);
          if (getRS(sid, S).flow === 'Approved') bad('Already published. Withdraw it first to change it.', 409);
          run('UPDATE result_status SET head_comment=? WHERE student_id=? AND term=? AND year=?', text(it.remark, 300) || '', sid, S.term, S.year); saved++;
        }
        if (req.body.next_begins !== undefined) for (const sid of ids) { ensureRS(sid, S); run('UPDATE result_status SET next_begins=? WHERE student_id=? AND term=? AND year=?', ymd(req.body.next_begins), sid, S.term, S.year); }
      });
      audit(req.user.id, 'report_head_remarks', `${c.name}: ${saved}`, req.ip); return { saved };
    }));
    // Head or accountant: the bill for next term
    api.post('/report/bill', BILLERS, wrap((req) => {
      const S = settings(), c = classFor(req, req.body.class_id), ids = new Set(rosterIds(c.id)); let saved = 0;
      tx(() => { for (const it of req.body.items || []) {
        const sid = +it.student_id; if (!ids.has(sid)) continue; ensureRS(sid, S);
        if (getRS(sid, S).flow === 'Approved') bad('Already published. Withdraw it first to change the bill.', 409);
        const n = it.next_bill === '' || it.next_bill === null || it.next_bill === undefined ? null : Number(it.next_bill);
        if (n !== null && (!(n >= 0) || n > 1e7)) bad('Bill amounts must be numbers of 0 or more.');
        run('UPDATE result_status SET next_bill=?, bill_note=? WHERE student_id=? AND term=? AND year=?', n, text(it.note, 200) || '', sid, S.term, S.year); saved++;
      } });
      audit(req.user.id, 'report_bill', `${c.name}: ${saved}`, req.ip); return { saved };
    }));
    // Head/admin: approve and publish
    api.post('/report/approve', HEADS, wrap((req) => {
      const S = settings(), c = classFor(req, req.body.class_id), ids = rosterIds(c.id), who = req.user.name;
      const rows = ids.map((sid) => ({ sid, rs: getRS(sid, S) || {} }));
      if (rows.some((r) => r.rs.flow === 'Draft' || !r.rs.flow)) bad('The class teacher has not submitted and signed this report yet.', 409);
      const noRem = rows.filter((r) => !String(r.rs.head_comment || '').trim()).length; if (noRem) bad(`Add the head's remark for every student first (${noRem} missing).`);
      const noBill = rows.filter((r) => r.rs.next_bill === null || r.rs.next_bill === undefined).length; if (noBill && !req.body.skip_bill) bad(`Attach next term's bill for every student first (${noBill} missing), or choose to publish without a bill.`);
      tx(() => { for (const r of rows) run("UPDATE result_status SET flow='Approved', status='Official', head_id=?, head_signed=? WHERE student_id=? AND term=? AND year=?", req.user.id, now(), r.sid, S.term, S.year); });
      audit(req.user.id, 'report_approved', `${c.name} by ${who}`, req.ip); return { published: rows.length };
    }));
    // Head/admin: send back to the teacher, or withdraw a published report
    api.post('/report/return', HEADS, wrap((req) => {
      const S = settings(), c = classFor(req, req.body.class_id), ids = rosterIds(c.id), back = req.body.to === 'teacher';
      tx(() => { for (const sid of ids) run("UPDATE result_status SET flow=?, status='Draft', return_note=?, head_signed=NULL, head_id=NULL" + (back ? ', teacher_signed=NULL' : '') + ' WHERE student_id=? AND term=? AND year=?', back ? 'Draft' : 'Submitted', text(req.body.note, 300) || '', sid, S.term, S.year); });
      audit(req.user.id, back ? 'report_returned' : 'report_withdrawn', c.name, req.ip); return { ok: true };
    }));

    // ------------------------------------------------ arrears
    api.post('/arrears/adjust', BILLERS, wrap((req) => {
      const sid = +req.body.student_id, n = Number(req.body.amount); if (!q1('SELECT id FROM students WHERE id=?', sid)) bad('Choose a student.');
      if (!Number.isFinite(n) || n === 0 || Math.abs(n) > 1e7) bad('Enter an amount (use a minus sign for money the school owes the parent).');
      run('INSERT INTO arrears_adj (student_id,amount,note,by_id) VALUES (?,?,?,?)', sid, n, text(req.body.note, 200) || 'Opening balance', req.user.id);
      audit(req.user.id, 'arrears_adjusted', `student ${sid}: ${n}`, req.ip); const st = q1('SELECT * FROM students WHERE id=?', sid); return feeRow(st, settings().term, settings().year);
    }));
    api.get('/arrears/adjustments', BILLERS, wrap((req) => q('SELECT a.*, s.name AS student_name, u.name AS by_name FROM arrears_adj a JOIN students s ON s.id=a.student_id LEFT JOIN users u ON u.id=a.by_id ORDER BY a.id DESC LIMIT 200')));
    // the bill a parent sees: arrears + this term's bill = total
    api.get('/bill/:sid', wrap((req) => {
      const sid = +req.params.sid, u = req.user;
      if (!['admin', 'bursar', 'parent', 'student'].includes(u.role) || !canSeeStudent(u, sid)) bad('Not allowed', 403);
      const S = settings(), st = q1('SELECT * FROM students WHERE id=?', sid); if (!st) bad('Not found', 404);
      const f = feeRow(st, S.term, S.year);
      return { term: S.term, year: S.year, arrears: f.arrears, this_term: f.net, paid: f.paid, total: f.balance, credit: f.credit };
    }));

    // ------------------------------------------------ account security: 2FA, history, sign out everywhere
    const me = (req) => q1('SELECT * FROM users WHERE id=?', req.user.id);
    api.get('/account/security', wrap((req) => {
      const u = me(req);
      return { twofa: !!u.totp_on, recovery_left: u.totp_on ? JSON.parse(u.recovery || '[]').length : 0, last_login: u.last_login, last_ip: u.last_ip,
        history: q("SELECT action, ip, created FROM audit WHERE user_id=? AND action IN ('login','login_failed','login_2fa_failed','password_changed','recovery_code_used','twofa_enabled','twofa_disabled','signed_out_everywhere') ORDER BY id DESC LIMIT 30", u.id) };
    }));
    api.post('/2fa/setup', wrap((req) => {
      const u = me(req); if (u.totp_on) bad('Two-step sign-in is already on.');
      const secret = SEC.newSecret(); run('UPDATE users SET totp_secret=? WHERE id=?', SEC.seal(D.derive('totp'), secret), u.id);
      return { secret, uri: SEC.uri(secret, u.username, settings().school_name || 'School Portal') };
    }));
    api.post('/2fa/enable', wrap((req) => {
      const u = me(req); if (u.totp_on || !u.totp_secret) bad('Start the setup first.');
      const secret = SEC.open(D.derive('totp'), u.totp_secret), step = secret && SEC.totpCheck(secret, req.body.code, 0);
      if (!step) bad('That code is not right. Check the time on your phone and try again.');
      const codes = SEC.recoveryCodes();
      run('UPDATE users SET totp_on=1, totp_last=?, recovery=?, token_ver=COALESCE(token_ver,0) WHERE id=?', step, JSON.stringify(codes.map(SEC.hashCode)), u.id);
      audit(u.id, 'twofa_enabled', '', req.ip); return { recovery_codes: codes };
    }));
    api.post('/2fa/disable', wrap((req) => {
      const u = me(req); if (!u.totp_on) bad('Two-step sign-in is not on.');
      if (process.env.REQUIRE_2FA === '1' && ['admin', 'headmaster', 'bursar', 'developer'].includes(u.role)) bad('Your school requires two-step sign-in for this role.', 403);
      if (!D.checkPw(String(req.body.password || ''), u.pw)) bad('Password is wrong.', 403);
      const secret = SEC.open(D.derive('totp'), u.totp_secret); if (!secret || !SEC.totpCheck(secret, req.body.code, 0)) bad('That code is not right.', 403);
      run('UPDATE users SET totp_on=0, totp_secret=NULL, recovery=NULL WHERE id=?', u.id); audit(u.id, 'twofa_disabled', '', req.ip); return { ok: true };
    }));
    api.post('/account/signout-all', wrap((req, res) => {
      run('UPDATE users SET token_ver=COALESCE(token_ver,0)+1 WHERE id=?', req.user.id); audit(req.user.id, 'signed_out_everywhere', '', req.ip);
      res.setHeader('Set-Cookie', 'sms=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'); return { ok: true };
    }));

    // ------------------------------------------------ developer console (role 'developer' only; middleware blocks everyone else)
    const DEV = need('developer');
    const sizeOf = (f) => { try { return fs.statSync(f).size; } catch { return 0; } };
    api.get('/developer/overview', DEV, wrap(() => {
      const S = settings(), sub = S.sub || {}, byRole = Object.fromEntries(q("SELECT role, COUNT(*) AS n FROM users WHERE active=1 GROUP BY role").map((r) => [r.role, r.n]));
      let backups = []; try { backups = fs.readdirSync(path.join(D.DATA, 'backups')).sort().slice(-5); } catch {}
      return { school: S.school_name, version: require('./package.json').version, node: process.version, uptime_min: Math.round(process.uptime() / 60), env: process.env.NODE_ENV || 'development',
        db_mb: Math.round(sizeOf(path.join(D.DATA, 'school.db')) / 1048.576) / 1000, users: byRole, students: q1("SELECT COUNT(*) AS n FROM students WHERE status='Active'").n, subscription: sub,
        maintenance: S.maintenance || { on: false, message: '' }, multi: D.MULTI, tenant: D.tenantId(),
        flags: { paystack_key: !!process.env.PAYSTACK_SECRET_KEY, sms_key: !!process.env.SMS_API_KEY, ai_key: !!process.env.ANTHROPIC_API_KEY, session_secret: !!process.env.SESSION_SECRET, require_2fa: process.env.REQUIRE_2FA === '1', exempt: process.env.SUBSCRIPTION_EXEMPT === '1', https_only: process.env.NODE_ENV === 'production' },
        backups, failed_logins_24h: q1("SELECT COUNT(*) AS n FROM audit WHERE action IN ('login_failed','login_2fa_failed') AND created>=datetime('now','-1 day')").n,
        admins: q("SELECT id,username,name,role,active,totp_on,last_login FROM users WHERE role IN ('admin','headmaster') ORDER BY role,name"), payments: q('SELECT reference,plan,amount,method,status,paid_on,note FROM sub_payments ORDER BY id DESC LIMIT 10') };
    }));
    api.post('/developer/subscription', DEV, wrap((req) => {
      const s = { ...(settings().sub || {}) }, a = String(req.body.action || ''), t = today(), add = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
      if (a === 'extend') { const days = Math.round(Number(req.body.days)); if (!(days >= 1 && days <= 3660)) bad('Days must be 1 to 3660.'); const base = [t, s.paid_until || '', s.trial_until || ''].sort().pop(); s.paid_until = add(base, days); s.plan = s.plan || 'developer'; }
      else if (a === 'suspend') { s.paid_until = null; s.trial_until = '2000-01-01'; s.perpetual = false; }
      else if (a === 'perpetual') s.perpetual = !!req.body.on;
      else bad('Unknown action.');
      setSetting('sub', s);
      run("INSERT INTO sub_payments (reference,plan,months,amount,method,status,paid_on,note) VALUES (?,?,?,?,?, 'paid', ?, ?)", 'DEV-' + Date.now(), a, 0, Number(req.body.amount) || 0, 'developer', t, text(req.body.note, 200) || a);
      audit(req.user.id, 'developer_subscription', a + ' ' + JSON.stringify({ days: req.body.days, on: req.body.on }), req.ip); return { sub: s };
    }));
    api.post('/developer/maintenance', DEV, wrap((req) => { setSetting('maintenance', { on: !!req.body.on, message: text(req.body.message, 200) || 'The portal is being updated. Please try again shortly.' }); audit(req.user.id, 'maintenance', String(!!req.body.on), req.ip); return settings().maintenance; }));
    api.post('/developer/revoke-all', DEV, wrap((req) => { run("UPDATE users SET token_ver=COALESCE(token_ver,0)+1 WHERE role<>'developer'"); audit(req.user.id, 'revoke_all_sessions', '', req.ip); return { ok: true }; }));
    api.post('/developer/reset-user', DEV, wrap((req) => {
      const u = q1("SELECT * FROM users WHERE id=? AND role IN ('admin','headmaster','bursar')", +req.body.user_id); if (!u) bad('Choose an administrator, head or bursar account.');
      const pw = D.randomPassword(); run('UPDATE users SET pw=?, must_change=1, active=1, token_ver=COALESCE(token_ver,0)+1 WHERE id=?', D.hashPw(pw), u.id);
      if (req.body.clear_2fa) run('UPDATE users SET totp_on=0, totp_secret=NULL, recovery=NULL WHERE id=?', u.id);
      audit(req.user.id, 'developer_reset', u.username + (req.body.clear_2fa ? ' (2FA cleared)' : ''), req.ip); return { username: u.username, temp_password: pw };
    }));
    // ---- many schools on one installation (MULTI_SCHOOL=1; managed from the main/platform address only)
    const platform = () => { if (!D.MULTI) bad('Turn on MULTI_SCHOOL=1 on the host to manage several schools.', 400); if (D.tenantId() !== 'main') bad('Manage schools from the platform address.', 403); };
    const slugOk = (v) => /^[a-z0-9][a-z0-9-]{1,29}$/.test(v) && v !== 'main';
    api.get('/developer/schools', DEV, wrap(() => { platform(); const reg = D.readReg();
      return Object.entries(reg).map(([slug, t]) => D.withTenant(slug, () => ({ slug, name: t.name, host: t.host || '', suspended: !!t.suspended, created: t.created, students: q1("SELECT COUNT(*) AS n FROM students WHERE status='Active'").n, users: q1('SELECT COUNT(*) AS n FROM users WHERE active=1').n, sub: (settings().sub || {}) }))); }));
    api.post('/developer/schools', DEV, wrap((req) => {
      platform(); const slug = String(req.body.slug || '').toLowerCase().trim(), name = text(req.body.name, 100), host = (text(req.body.host, 120) || '').toLowerCase();
      if (!slugOk(slug)) bad('School code: 2-30 letters, numbers or dashes.'); if (!name) bad('Enter the school name.');
      const reg = D.readReg(); if (reg[slug]) bad('That school code is taken.', 409); if (host && Object.values(reg).some((t) => t.host === host)) bad('That web address is already used.', 409);
      const dev = q1("SELECT * FROM users WHERE role='developer' ORDER BY id LIMIT 1");
      reg[slug] = { name, host, created: new Date().toISOString().slice(0, 10) }; D.writeReg(reg);
      const pw = D.randomPassword();
      D.withTenant(slug, () => {
        setSetting('school_name', name);
        run("INSERT INTO users (username,name,role,pw,must_change) VALUES ('admin','Administrator','admin',?,1)", D.hashPw(pw));
        if (dev) run("INSERT INTO users (username,name,role,pw,must_change,totp_secret,totp_on,recovery) VALUES (?,?,?,?,0,?,?,?)", dev.username, dev.name, 'developer', dev.pw, dev.totp_secret, dev.totp_on, dev.recovery); // same developer login works in every school
      });
      audit(req.user.id, 'school_created', slug, req.ip); return { slug, admin_username: 'admin', temp_password: pw, address: host || `${slug}.${process.env.PLATFORM_DOMAIN || 'your-domain'}` };
    }));
    api.post('/developer/schools/:slug/suspend', DEV, wrap((req) => { platform(); const reg = D.readReg(), t = reg[req.params.slug]; if (!t) bad('Not found.', 404); t.suspended = !!req.body.on; D.writeReg(reg); audit(req.user.id, 'school_suspend', `${req.params.slug} ${!!req.body.on}`, req.ip); return { ok: true }; }));
    api.put('/developer/schools/:slug', DEV, wrap((req) => { platform(); const reg = D.readReg(), t = reg[req.params.slug]; if (!t) bad('Not found.', 404); const host = (text(req.body.host, 120) || '').toLowerCase(); if (host && Object.entries(reg).some(([k, v]) => k !== req.params.slug && v.host === host)) bad('That web address is already used.', 409); t.host = host; if (text(req.body.name, 100)) t.name = text(req.body.name, 100); D.writeReg(reg); return { ok: true }; }));
    api.get('/developer/audit', DEV, wrap((req) => q("SELECT a.id, a.action, a.detail, a.ip, a.created, u.username FROM audit a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT ?", Math.min(+req.query.limit || 150, 500))));
  }
  return { mount, lists };
};
module.exports.TEACHER_REMARKS = TEACHER_REMARKS;
