// Node version guard: the portal needs Node 22.5+ for the built-in SQLite. On an older host show a clear page instead of a blank error.
{
  const [maj, min] = process.versions.node.split('.').map(Number); let hasSqlite = true;
  try { require('node:sqlite'); } catch { hasSqlite = false; }
  if (maj < 22 || (maj === 22 && min < 5) || !hasSqlite) {
    const msg = `This portal needs Node.js 22 or newer. This server is running Node ${process.versions.node}. In cPanel > Setup Node.js App choose Node 22 or 24 and click Restart. If cPanel does not offer it, ask your host to enable it.`;
    console.error(msg);
    require('http').createServer((req, res) => { res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }); res.end(msg); }).listen(process.env.PORT || 3000);
    return module.exports = null;
  }
}
const express = require('express');
const path = require('path');
const fs = require('fs');
const D = require('./db');
const { q, q1, run, tx, settings, setSetting, hashPw, checkPw, sign, verify, randomPassword, strongEnough, calc, classResults, feeRow, audit, r1, rank } = D;

const M = require('./modules');
const M3 = require('./modules3')();
const M4 = require('./modules4')();
const M5 = require('./modules5')();
const M6 = require('./modules6')();
const M9 = require('./modules9')();
const M10 = require('./modules10')();
const M11 = require('./modules11')();
const M12 = require('./modules12')();
const M13 = require('./modules13')();
const M14 = require('./modules14')();
const app = express();
const PROD = process.env.NODE_ENV === 'production';
app.disable('x-powered-by');
app.use((req, res, next) => { if (process.env.NODE_ENV === 'production') res.setHeader('Strict-Transport-Security', 'max-age=15552000'); next(); });
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb', verify: (req, res, buf) => { req.rawBody = buf; } })); // raw body is needed to check Paystack's webhook signature
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin', 'X-Permitted-Cross-Domain-Policies': 'none',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
  });
  if (PROD && req.headers['x-forwarded-proto'] === 'http') return res.redirect(301, 'https://' + req.headers.host + req.originalUrl);
  next();
});
// Send visitors to one official address (e.g. schoolportalonline.com -> www.schoolportalonline.com). Set CANONICAL_HOST in the host environment.
if (process.env.CANONICAL_HOST) app.use((req, res, next) => { const h = (req.headers.host || '').toLowerCase(); if (h && h !== process.env.CANONICAL_HOST.toLowerCase() && h !== 'localhost' && !h.startsWith('localhost:') && !h.startsWith('127.') && req.path !== '/healthz') return res.redirect(301, 'https://' + process.env.CANONICAL_HOST + req.originalUrl); next(); });
app.get('/healthz', (req, res) => { try { D.q1('SELECT 1 AS ok'); res.type('text').send('ok'); } catch (e) { res.status(500).type('text').send('database problem'); } });
// Many schools on one installation: each school has its own database, chosen by the web address it is opened on.
if (D.MULTI) app.use((req, res, next) => {
  const host = String(req.headers.host || '').split(':')[0].toLowerCase(), reg = D.readReg(), dom = (process.env.PLATFORM_DOMAIN || '').toLowerCase();
  let id = null;
  if (process.env.NODE_ENV === 'test' && req.headers['x-tenant']) id = String(req.headers['x-tenant']);
  else if (host === (process.env.PLATFORM_HOST || '').toLowerCase() || host === 'localhost' || host === '127.0.0.1') id = 'main';
  else for (const [slug, t] of Object.entries(reg)) if ((t.host && t.host.toLowerCase() === host) || (dom && host === slug + '.' + dom)) { id = slug; break; }
  if (!id || (id !== 'main' && !reg[id])) return res.status(404).type('text').send('This school address is not registered.');
  if (id !== 'main' && reg[id].suspended) return res.status(503).type('text').send('This school portal is paused. Please contact Festech Global.');
  D.withTenant(id, next);
});
app.use(express.static(path.join(__dirname, 'public'), { maxAge: 0 }));

// ---------------------------------------------------------------- helpers
const bad = (m, s = 400) => { const e = new Error(m); e.status = s; throw e; };
const wrap = (fn) => (req, res) => {
  try { const out = fn(req, res); if (out !== undefined) res.json(out); }
  catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) });
    if (/UNIQUE/.test(e.message)) return res.status(409).json({ error: 'That record already exists.' });
    console.error(e); res.status(500).json({ error: 'Server error' });
  }
};
const text = (v, max = 200) => (v === undefined || v === null ? null : String(v).trim().slice(0, max));
const req_ = (v, label, max) => { const t = text(v, max); if (!t) bad(label + ' is required.'); return t; };
const numOrNull = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
const today = () => new Date().toISOString().slice(0, 10);
const cookie = (req, n) => (req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).find(([k]) => k === n)?.[1];

// ---------------------------------------------------------------- bootstrap admin
if (!q1("SELECT id FROM users WHERE role='admin'")) {
  const pw = process.env.ADMIN_PASSWORD || randomPassword();
  run('INSERT INTO users (username,name,role,pw,must_change) VALUES (?,?,?,?,1)', 'admin', 'Administrator', 'admin', hashPw(pw));
  console.log('\n==============================================================');
  console.log(' First run: administrator account created');
  console.log('   username: admin');
  console.log('   password: ' + pw + '   (you must change it at first login)');
  console.log('==============================================================\n');
}

// The developer (Festech Global) account is created only when DEVELOPER_PASSWORD is set in the host's environment. It manages the system, not school records.
if (process.env.DEVELOPER_PASSWORD && !q1("SELECT id FROM users WHERE role='developer'")) {
  if (strongEnough(process.env.DEVELOPER_PASSWORD, 'developer')) { run('INSERT INTO users (username,name,role,pw,must_change) VALUES (?,?,?,?,0)', (process.env.DEVELOPER_USERNAME || 'festech').toLowerCase(), 'Festech Global (Developer)', 'developer', hashPw(process.env.DEVELOPER_PASSWORD)); console.log('Developer account created.'); }
  else console.log('DEVELOPER_PASSWORD ignored: it needs 10+ characters with capitals, small letters and numbers.');
}

// ---------------------------------------------------------------- auth
const attempts = new Map();
const WINDOW = 15 * 60 * 1000;
function throttled(key, max = 8) { const a = attempts.get(key); return !!a && a.n >= max && Date.now() - a.t < WINDOW; }
function fail(key) { const a = attempts.get(key); if (!a || Date.now() - a.t > WINDOW) attempts.set(key, { n: 1, t: Date.now() }); else a.n++; }
setInterval(() => { const now = Date.now(); for (const [k, v] of attempts) if (now - v.t > WINDOW) attempts.delete(k); }, 5 * 60 * 1000).unref();

app.use('/api', (req, res, next) => {
  if (!['GET', 'HEAD'].includes(req.method) && req.headers['x-requested-with'] !== 'sms' && req.path !== '/subscription/webhook') return res.status(403).json({ error: 'Forbidden' });
  next();
});
// Overall request limit per address (stops floods and scripted scraping; normal use is far below this)
const hits = new Map();
app.use('/api', (req, res, next) => {
  const now = Date.now(), k = req.ip, h = hits.get(k);
  if (!h || now - h.t > 60000) hits.set(k, { n: 1, t: now }); else if (++h.n > (process.env.NODE_ENV === 'test' ? 1e9 : 600)) return res.status(429).json({ error: 'Too many requests. Please slow down.' });
  next();
});
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (now - v.t > 60000) hits.delete(k); }, 60000).unref();
const api = express.Router();
app.use('/api', api);
// Last line of defence: a bad request or an unexpected error never crashes the site or leaks details.
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (res.headersSent) return;
  if (err && (err.type === 'entity.parse.failed' || err instanceof SyntaxError)) return res.status(400).json({ error: 'The request could not be read. Please try again.' });
  if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'That is too large to send.' });
  if (err && err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
  console.error('Unexpected error:', err && err.stack || err);
  res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
});

const PRIV = ['admin', 'headmaster', 'bursar', 'developer'];
function publicUser(u) { return { id: u.id, username: u.username, name: u.name, role: u.role, must_change: !!u.must_change, student_id: u.student_id, head: !!u.head, real_role: u.real_role || u.role, twofa: !!u.totp_on, twofa_required: REQ2FA && PRIV.includes(u.real_role || u.role) && !u.totp_on }; }
const DUMMY_PW = hashPw('not-a-real-password-1A');
const REQ2FA = process.env.REQUIRE_2FA === '1';
const SEC = require('./security');
function startSession(res, u, req) {
  if (u.last_ip && u.last_ip !== req.ip) audit(u.id, 'new_ip_login', `${u.last_ip} -> ${req.ip}`, req.ip);
  run('UPDATE users SET last_login=CURRENT_TIMESTAMP, last_ip=? WHERE id=?', req.ip, u.id);
  const exp = Date.now() + 8 * 3600 * 1000;
  res.setHeader('Set-Cookie', `sms=${sign({ uid: u.id, exp, v: u.token_ver || 0, t: D.tenantId() })}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${8 * 3600}${PROD ? '; Secure' : ''}`);
  audit(u.id, 'login', '', req.ip);
}

api.post('/login', wrap((req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase().slice(0, 60), pw = String(req.body.password || '').slice(0, 200);
  const key = D.tenantId() + '|' + req.ip + '|' + username, ukey = 'u|' + D.tenantId() + '|' + username; // per address AND per account, so rotating addresses cannot guess forever
  if (throttled(key) || throttled(ukey, 30)) bad('Too many attempts. Try again in 15 minutes.', 429);
  const u = q1('SELECT * FROM users WHERE lower(username)=?', username);
  if (!u) checkPw(pw, DUMMY_PW); // spend the same time whether or not the username exists
  if (!u || !u.active || !checkPw(pw, u.pw)) { fail(key); fail(ukey); audit(u?.id, 'login_failed', username, req.ip); bad('Wrong username or password.', 401); }
  attempts.delete(key); attempts.delete(ukey);
  if (u.totp_on) { audit(u.id, 'login_password_ok', 'waiting for 2FA code', req.ip); return { need_2fa: true, ticket: sign({ uid: u.id, p: '2fa', exp: Date.now() + 5 * 60 * 1000, t: D.tenantId() }) }; }
  startSession(res, u, req);
  return publicUser(u);
}));
api.post('/login/2fa', wrap((req, res) => {
  const t = verify(String(req.body.ticket || '')), code = String(req.body.code || '').trim();
  if (!t || t.p !== '2fa' || t.exp < Date.now() || (t.t || 'main') !== D.tenantId()) bad('That sign-in has timed out. Please start again.', 401);
  const u = q1('SELECT * FROM users WHERE id=? AND active=1', t.uid), key = '2fa|' + t.uid;
  if (!u || !u.totp_on) bad('Please start again.', 401);
  if (throttled(key, 6)) bad('Too many wrong codes. Try again in 15 minutes.', 429);
  const secret = SEC.open(D.derive('totp'), u.totp_secret); let ok = false;
  const step = secret && SEC.totpCheck(secret, code, u.totp_last || 0);
  if (step) { run('UPDATE users SET totp_last=? WHERE id=?', step, u.id); ok = true; }
  else if (/[a-f0-9]{5}-?[a-f0-9]{5}/i.test(code)) { // a one-time recovery code
    const list = JSON.parse(u.recovery || '[]'), h = SEC.hashCode(code), i = list.indexOf(h);
    if (i >= 0) { list.splice(i, 1); run('UPDATE users SET recovery=? WHERE id=?', JSON.stringify(list), u.id); audit(u.id, 'recovery_code_used', list.length + ' left', req.ip); ok = true; }
  }
  if (!ok) { fail(key); audit(u.id, 'login_2fa_failed', '', req.ip); bad('That code is not right.', 401); }
  attempts.delete(key); startSession(res, u, req);
  return publicUser(u);
}));
api.post('/logout', wrap((req, res) => { res.setHeader('Set-Cookie', 'sms=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'); return { ok: true }; }));
api.get('/public', wrap(() => { const S = settings(); return { school_name: S.school_name, motto: S.motto }; }));
const X = () => ({ D, bad, wrap, text, req_, need, A, childIds, teacherClassIds, canSeeStudent, audit, today, newStudent });
M.pub(api, { D, wrap });
M3.pub(api, { wrap, bad });
M11.pub(api, { wrap, bad });
M14.pub(api, { wrap, bad, text });

api.use((req, res, next) => {
  const d = verify(cookie(req, 'sms'));
  const u = d && q1('SELECT * FROM users WHERE id=? AND active=1', d.uid);
  if (!u || (d.t || 'main') !== D.tenantId() || (d.v || 0) !== (u.token_ver || 0)) return res.status(401).json({ error: 'Please log in.' }); // a password change or reset signs every old session out
  req.user = u;
  if (u.role === 'headmaster') { // the head runs the school but cannot touch accounts, billing, backups or developer tools
    req.user = { ...u, role: 'admin', real_role: 'headmaster', head: true };
    if (HEAD_DENY.test(req.path) || (/^\/(schooltype|permissions)/.test(req.path) && req.method !== 'GET') || (/^\/subscription/.test(req.path) && !/^\/subscription\/status/.test(req.path))) return res.status(403).json({ error: 'This part is managed by the system administrator.' });
  } else if (u.role === 'developer') {
    if (!/^\/(me|password|logout|developer|2fa|account|public|branding|assistant)/.test(req.path)) return res.status(403).json({ error: 'The developer account only manages the system, not school records.' });
  } else if (/^\/developer/.test(req.path)) return res.status(403).json({ error: 'You do not have access to this.' });
  const mt = settings().maintenance; if (mt && mt.on && u.role !== 'developer' && !/^\/(me|logout|public|branding)/.test(req.path)) return res.status(503).json({ error: mt.message || 'The portal is being updated. Please try again shortly.', maintenance: true });
  if (REQ2FA && PRIV.includes(u.role) && !u.totp_on && !/^\/(me|password|logout|2fa|account|public|branding)/.test(req.path)) return res.status(403).json({ error: 'Turn on two-step sign-in (Account Security) to continue.', need_2fa_setup: true });
  next();
});
const HEAD_DENY = /^\/(users|student-accounts|restore|backup|backups)/;
const need = (...roles) => (req, res, next) => (roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'You do not have access to this.' }));
const A = need('admin');

function pubSettings() { const S = settings(); return { school_name: S.school_name, motto: S.motto, year: S.year, term: S.term, currency: S.currency, pass_mark: S.pass_mark,
  max_t1: S.max_t1, max_t2: S.max_t2, max_proj: S.max_proj, max_exam: S.max_exam, exam_factor: S.exam_factor, grades: S.grades, school_type: S.school_type || 'basic', curriculum: S.curriculum || '', boarding: !!S.boarding }; }
api.get('/me', wrap((req) => ({ user: { ...publicUser(req.user), class_teacher_of: req.user.role === 'teacher' ? classTeacherOf(req.user) : [] }, settings: pubSettings() })));

api.post('/password', wrap((req, res) => {
  const { current, next } = req.body;
  if (!checkPw(String(current || ''), req.user.pw)) bad('Current password is wrong.', 403);
  if (!strongEnough(next, req.user.real_role || req.user.role)) bad(['admin', 'bursar', 'headmaster', 'developer'].includes(req.user.real_role || req.user.role) ? 'Your role needs a strong password: at least 10 characters with capital letters, small letters and numbers.' : 'New password must be at least 8 characters with letters and numbers.');
  run('UPDATE users SET pw=?, must_change=0, token_ver=COALESCE(token_ver,0)+1 WHERE id=?', hashPw(next), req.user.id);
  res.setHeader('Set-Cookie', `sms=${sign({ uid: req.user.id, exp: Date.now() + 8 * 3600 * 1000, v: (req.user.token_ver || 0) + 1, t: D.tenantId() })}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${8 * 3600}${PROD ? '; Secure' : ''}`);
  audit(req.user.id, 'password_changed', '', req.ip);
  return { ok: true };
}));
api.use((req, res, next) => (req.user.must_change ? res.status(403).json({ error: 'Please change your password first.', must_change: true }) : next()));
api.use(M3.gate); // once the subscription has run out, only renewal works

// ---------------------------------------------------------------- access helpers
function childIds(u) {
  if (u.role === 'parent') return q('SELECT student_id FROM parent_links WHERE user_id=?', u.id).map((r) => r.student_id);
  if (u.role === 'student' && u.student_id) return [u.student_id];
  return [];
}
// classes a teacher may see: classes they teach a subject in, plus classes they are the class teacher of
function teacherClassIds(u) { return [...new Set([...q('SELECT DISTINCT class_id FROM assignments WHERE teacher_id=? AND active=1', u.id).map((r) => r.class_id), ...classTeacherOf(u)])]; }
function classTeacherOf(u) { return q('SELECT id FROM classes WHERE class_teacher_id=?', u.id).map((r) => r.id); }
function canSeeStudent(u, sid) {
  if (u.role === 'admin' || u.role === 'bursar') return true;
  if (u.role === 'teacher') { const s = q1('SELECT class_id FROM students WHERE id=?', sid); return !!s && teacherClassIds(u).includes(s.class_id); }
  return childIds(u).includes(+sid);
}
function mustSee(u, sid) { if (!canSeeStudent(u, sid)) bad('You do not have access to this student.', 403); }

// ---------------------------------------------------------------- settings
api.get('/settings', A, wrap(() => settings()));
api.put('/settings', A, wrap((req) => {
  const b = req.body;
  if (b.term !== undefined && !['Term 1', 'Term 2', 'Term 3'].includes(b.term)) bad('Term must be Term 1, Term 2 or Term 3.');
  for (const k of ['school_name', 'motto', 'address', 'phone', 'email', 'prefix', 'currency']) if (b[k] !== undefined) setSetting(k, text(b[k], 200));
  if (b.term !== undefined || b.year !== undefined) D.setTermYear(b.term === undefined ? undefined : text(b.term, 200), b.year === undefined ? undefined : text(b.year, 200));
  for (const k of ['pass_mark', 'max_t1', 'max_t2', 'max_proj', 'max_exam', 'exam_factor']) if (b[k] !== undefined) { const n = Number(b[k]); if (!(n >= 0)) bad(k + ' must be a number.'); setSetting(k, n); }
  if (b.grades) {
    const g = b.grades.map((x) => [Number(x[0]), String(x[1]).slice(0, 3), String(x[2]).slice(0, 30)]).sort((a, c) => a[0] - c[0]);
    if (!g.length || g[0][0] !== 0 || g.some((x) => isNaN(x[0]))) bad('Grading bands must start at 0.');
    setSetting('grades', g);
  }
  audit(req.user.id, 'settings_changed', Object.keys(b).join(','), req.ip);
  return pubSettings();
}));

// ---------------------------------------------------------------- classes, subjects
api.get('/classes', wrap(() => q('SELECT * FROM classes ORDER BY id')));
api.post('/classes', A, wrap((req) => { const r = run('INSERT INTO classes (name,fee) VALUES (?,?)', req_(req.body.name, 'Name', 40), Number(req.body.fee) || 0); return { id: +r.lastInsertRowid }; }));
api.put('/classes/:id', A, wrap((req) => { run('UPDATE classes SET name=?, fee=? WHERE id=?', req_(req.body.name, 'Name', 40), Number(req.body.fee) || 0, req.params.id); return { ok: true }; }));
api.get('/subjects', wrap(() => q('SELECT * FROM subjects ORDER BY name')));
api.post('/subjects', A, wrap((req) => { const r = run('INSERT INTO subjects (name) VALUES (?)', req_(req.body.name, 'Name', 60)); return { id: +r.lastInsertRowid }; }));
api.put('/subjects/:id', A, wrap((req) => { run('UPDATE subjects SET name=? WHERE id=?', req_(req.body.name, 'Name', 60), req.params.id); return { ok: true }; }));

// ---------------------------------------------------------------- students
const STU_SQL = 'SELECT s.*, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id=s.class_id';
function newStudent(b) {
  const S = settings();
  const r = run('INSERT INTO students (name,gender,dob,class_id,guardian,contact,status,admitted,notes) VALUES (?,?,?,?,?,?,?,?,?)',
    req_(b.name, 'Name', 100), ['Male', 'Female'].includes(b.gender) ? b.gender : null, text(b.dob, 10), b.class_id || null, text(b.guardian), text(b.contact, 30),
    'Active', text(b.admitted, 10) || today(), text(b.notes, 300));
  const id = +r.lastInsertRowid;
  run('UPDATE students SET code=? WHERE id=?', S.prefix + String(id).padStart(6, '0'), id);
  return id;
}
api.get('/students', need('admin', 'teacher', 'bursar', 'nurse', 'librarian', 'examofficer', 'transportmgr'), wrap((req) => {
  let rows = q(STU_SQL + ' ORDER BY s.name');
  if (req.user.role === 'teacher') { const ids = teacherClassIds(req.user); rows = rows.filter((s) => ids.includes(s.class_id)).map(({ guardian, contact, ...r }) => r); }
  if (['bursar', 'librarian', 'transportmgr', 'examofficer'].includes(req.user.role)) rows = rows.map(({ notes, ...r }) => r);
  if (req.query.class_id) rows = rows.filter((s) => s.class_id === +req.query.class_id);
  return rows;
}));
api.post('/students', A, wrap((req) => { const id = newStudent(req.body); audit(req.user.id, 'student_added', String(id), req.ip); return { id }; }));
api.put('/students/:id', A, wrap((req) => {
  const b = req.body;
  run('UPDATE students SET name=?, gender=?, dob=?, class_id=?, guardian=?, contact=?, status=?, notes=? WHERE id=?', req_(b.name, 'Name', 100),
    ['Male', 'Female'].includes(b.gender) ? b.gender : null, text(b.dob, 10), b.class_id || null, text(b.guardian), text(b.contact, 30),
    ['Active', 'Left', 'Suspended', 'Graduated'].includes(b.status) ? b.status : 'Active', text(b.notes, 300), req.params.id);
  if (b.status === 'Graduated' && D.alumniAdd) D.alumniAdd(+req.params.id, null, null, req.user.id);
  audit(req.user.id, 'student_updated', req.params.id, req.ip);
  return { ok: true };
}));
api.post('/students/import', A, wrap((req) => {
  const lines = String(req.body.csv || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) bad('Paste at least one row.');
  const classes = Object.fromEntries(q('SELECT id,name FROM classes').map((c) => [c.name.toLowerCase(), c.id]));
  const report = []; let ok = 0;
  tx(() => lines.forEach((line, i) => {
    const f = line.split(',').map((x) => x.trim());
    if (i === 0 && /^name$/i.test(f[0])) return;
    try {
      const cid = classes[(f[3] || '').toLowerCase()];
      if (!f[0]) throw new Error('Name missing');
      if (!cid) throw new Error('Class "' + f[3] + '" not found');
      newStudent({ name: f[0], gender: f[1], dob: f[2], class_id: cid, guardian: f[4], contact: f[5] }); ok++;
    } catch (e) { report.push(`Row ${i + 1}: ${e.message}`); }
  }));
  audit(req.user.id, 'students_imported', `${ok} ok, ${report.length} errors`, req.ip);
  return { imported: ok, errors: report };
}));

// ---------------------------------------------------------------- users
const userList = () => q('SELECT id,username,name,role,phone,active,student_id,last_login FROM users WHERE role<>\'developer\' ORDER BY role,name').map((u) => ({
  ...u, children: u.role === 'parent' ? q('SELECT s.id,s.name,s.code FROM parent_links p JOIN students s ON s.id=p.student_id WHERE p.user_id=?', u.id) : undefined }));
api.get('/users', A, wrap(() => userList()));
api.get('/teachers', need('admin', 'bursar', 'teacher'), wrap(() => q("SELECT id,name FROM users WHERE role='teacher' AND active=1 ORDER BY name")));
api.post('/users', A, wrap((req) => {
  const b = req.body, role = b.role;
  if (!['admin', 'headmaster', 'teacher', 'parent', 'student', 'bursar', 'hr', 'nurse', 'librarian', 'examofficer', 'transportmgr'].includes(role)) bad('Choose a valid role.');
  const username = req_(b.username, 'Username', 40).toLowerCase();
  if (!/^[a-z0-9._-]{3,40}$/.test(username)) bad('Username: 3-40 letters, numbers, dot, dash or underscore.');
  const pw = b.password ? String(b.password) : randomPassword();
  if (b.password && !strongEnough(pw, role)) bad('Password too weak (admin, head and bursar passwords need 10+ characters with capitals, small letters and numbers).');
  const id = tx(() => {
    const r = run('INSERT INTO users (username,name,role,phone,pw,must_change,student_id) VALUES (?,?,?,?,?,1,?)', username, req_(b.name, 'Name', 100), role, text(b.phone, 30), hashPw(pw), role === 'student' ? b.student_id || null : null);
    const uid = +r.lastInsertRowid;
    if (role === 'parent') for (const sid of b.children || []) run('INSERT OR IGNORE INTO parent_links (user_id,student_id) VALUES (?,?)', uid, sid);
    return uid;
  });
  audit(req.user.id, 'user_created', `${username} (${role})`, req.ip);
  return { id, username, temp_password: pw };
}));
api.put('/users/:id', A, wrap((req) => {
  const b = req.body, u = q1("SELECT * FROM users WHERE id=? AND role<>'developer'", req.params.id);
  if (!u) bad('User not found.', 404);
  if (u.id === req.user.id && b.active === false) bad('You cannot deactivate your own account.');
  tx(() => {
    run('UPDATE users SET name=?, phone=?, active=? WHERE id=?', req_(b.name, 'Name', 100), text(b.phone, 30), b.active === false ? 0 : 1, u.id);
    if (u.role === 'parent' && Array.isArray(b.children)) {
      run('DELETE FROM parent_links WHERE user_id=?', u.id);
      for (const sid of b.children) run('INSERT OR IGNORE INTO parent_links (user_id,student_id) VALUES (?,?)', u.id, sid);
    }
  });
  audit(req.user.id, 'user_updated', u.username, req.ip);
  return { ok: true };
}));
api.post('/users/:id/reset', A, wrap((req) => {
  const u = q1("SELECT * FROM users WHERE id=? AND role<>'developer'", req.params.id);
  if (!u) bad('User not found.', 404);
  const pw = randomPassword();
  run('UPDATE users SET pw=?, must_change=1, token_ver=COALESCE(token_ver,0)+1 WHERE id=?', hashPw(pw), u.id);
  audit(req.user.id, 'password_reset', u.username, req.ip);
  return { username: u.username, temp_password: pw };
}));
api.post('/student-accounts', A, wrap((req) => {
  const made = [];
  tx(() => {
    for (const s of q("SELECT * FROM students WHERE status='Active' AND code IS NOT NULL")) {
      if (q1('SELECT id FROM users WHERE student_id=?', s.id)) continue;
      const pw = randomPassword();
      run("INSERT INTO users (username,name,role,pw,must_change,student_id) VALUES (?,?, 'student',?,1,?)", s.code.toLowerCase(), s.name, hashPw(pw), s.id);
      made.push({ username: s.code.toLowerCase(), name: s.name, temp_password: pw });
    }
  });
  audit(req.user.id, 'student_accounts_created', String(made.length), req.ip);
  return made;
}));

// ---------------------------------------------------------------- assignments
const ASG = `SELECT a.*, u.name AS teacher_name, c.name AS class_name, s.name AS subject_name FROM assignments a
  JOIN users u ON u.id=a.teacher_id JOIN classes c ON c.id=a.class_id JOIN subjects s ON s.id=a.subject_id`;
api.get('/assignments', wrap((req) => {
  if (req.user.role === 'admin') return q(ASG + ' ORDER BY a.year DESC, a.term, c.id, s.name');
  if (req.user.role === 'teacher') return q(ASG + ' WHERE a.teacher_id=? AND a.active=1 ORDER BY c.id, s.name', req.user.id);
  bad('Not allowed', 403);
}));
api.post('/assignments', A, wrap((req) => {
  const b = req.body, S = settings();
  const t = q1("SELECT id FROM users WHERE id=? AND role='teacher'", b.teacher_id);
  if (!t || !b.class_id || !b.subject_id) bad('Choose teacher, class and subject.');
  const r = run('INSERT INTO assignments (teacher_id,class_id,subject_id,term,year,active) VALUES (?,?,?,?,?,1)', b.teacher_id, b.class_id, b.subject_id, text(b.term) || S.term, text(b.year) || S.year);
  return { id: +r.lastInsertRowid };
}));
// Assign one teacher to many subjects in many classes at once, and optionally make them class teacher of some classes
api.post('/assignments/bulk', A, wrap((req) => {
  const b = req.body, S = settings(), subs = [...new Set((b.subject_ids || []).map(Number))].filter(Boolean), cls = [...new Set((b.class_ids || []).map(Number))].filter(Boolean), ct = [...new Set((b.class_teacher_class_ids || []).map(Number))].filter(Boolean);
  const t = q1("SELECT id FROM users WHERE id=? AND role='teacher' AND active=1", b.teacher_id); if (!t) bad('Choose a teacher.');
  if (!!b.class_teacher && !ct.length) bad('You said this teacher is a class teacher. Choose which class.');
  if (!b.class_teacher && !(subs.length && cls.length)) bad('Choose at least one subject and one class.');
  if ((subs.length || cls.length) && !(subs.length && cls.length)) bad('Choose both the subjects and the classes.');
  for (const id of subs) if (!q1('SELECT id FROM subjects WHERE id=?', id)) bad('A chosen subject does not exist.');
  for (const id of [...cls, ...ct]) if (!q1('SELECT id FROM classes WHERE id=?', id)) bad('A chosen class does not exist.');
  const term = text(b.term) || S.term, year = text(b.year) || S.year; let added = 0, reactivated = 0, replaced = [];
  tx(() => {
    for (const c of cls) for (const sb of subs) {
      const ex = q1('SELECT id,active FROM assignments WHERE teacher_id=? AND class_id=? AND subject_id=? AND term=? AND year=?', t.id, c, sb, term, year);
      if (!ex) { run('INSERT INTO assignments (teacher_id,class_id,subject_id,term,year,active) VALUES (?,?,?,?,?,1)', t.id, c, sb, term, year); added++; }
      else if (!ex.active) { run('UPDATE assignments SET active=1 WHERE id=?', ex.id); reactivated++; }
    }
    if (b.class_teacher) for (const c of ct) { const cur = q1('SELECT c.class_teacher_id AS id, u.name FROM classes c LEFT JOIN users u ON u.id=c.class_teacher_id WHERE c.id=?', c); if (cur.id && cur.id !== t.id) replaced.push(`${cur.name} (class ${c})`); run('UPDATE classes SET class_teacher_id=? WHERE id=?', t.id, c); }
  });
  audit(req.user.id, 'teacher_assigned', `teacher ${t.id}: +${added} subject-class links, class teacher of ${b.class_teacher ? ct.join(',') : 'none'}`, req.ip);
  return { added, reactivated, class_teacher_of: b.class_teacher ? ct.length : 0, replaced };
}));
api.get('/assignments/summary', A, wrap(() => q("SELECT id,name FROM users WHERE role='teacher' AND active=1 ORDER BY name").map((t) => ({ teacher_id: t.id, name: t.name,
  links: q("SELECT a.id,a.class_id,a.subject_id,a.active,a.term,a.year,c.name AS class_name,s.name AS subject_name FROM assignments a JOIN classes c ON c.id=a.class_id JOIN subjects s ON s.id=a.subject_id WHERE a.teacher_id=? ORDER BY a.year DESC,a.term,c.id,s.name", t.id),
  class_teacher_of: q('SELECT id,name FROM classes WHERE class_teacher_id=? ORDER BY id', t.id) }))));
api.put('/assignments/:id', A, wrap((req) => { run('UPDATE assignments SET active=? WHERE id=?', req.body.active ? 1 : 0, req.params.id); return { ok: true }; }));
api.delete('/assignments/:id', A, wrap((req) => { run('DELETE FROM assignments WHERE id=?', req.params.id); return { ok: true }; }));
function myAssignment(u, id) {
  const a = q1('SELECT * FROM assignments WHERE id=?', id);
  if (!a) bad('Assignment not found.', 404);
  if (u.role !== 'admin' && !(u.role === 'teacher' && a.teacher_id === u.id && a.active)) bad('This is not your class.', 403);
  return a;
}

// ---------------------------------------------------------------- attendance
// The daily class register (class teachers only) lives in modules3.js. Subject teachers record marks only.
api.get('/students/:id/attendance', wrap((req) => {
  mustSee(req.user, req.params.id);
  const S = settings();
  const rows = q('SELECT status,COUNT(*) AS n FROM attendance WHERE student_id=? AND term=? AND year=? GROUP BY status', req.params.id, S.term, S.year);
  const c = Object.fromEntries(rows.map((r) => [r.status, r.n])), total = (c.P || 0) + (c.A || 0) + (c.L || 0);
  const recent = q('SELECT a.date,a.status,s.name AS subject FROM attendance a LEFT JOIN subjects s ON s.id=a.subject_id WHERE a.student_id=? ORDER BY a.date DESC LIMIT 15', req.params.id);
  return { present: c.P || 0, absent: c.A || 0, late: c.L || 0, total, rate: total ? r1(((c.P || 0) + (c.L || 0)) / total * 100) : null, recent };
}));

// ---------------------------------------------------------------- marks
api.get('/marks', need('admin', 'teacher'), wrap((req) => {
  const a = myAssignment(req.user, req.query.assignment_id), S = settings();
  const students = q("SELECT id,code,name FROM students WHERE class_id=? AND status='Active' ORDER BY name", a.class_id);
  const ex = Object.fromEntries(q('SELECT * FROM marks WHERE class_id=? AND subject_id=? AND term=? AND year=?', a.class_id, a.subject_id, a.term, a.year).map((m) => [m.student_id, m]));
  return students.map((s) => { const m = ex[s.id] || {}; return { ...s, t1: m.t1 ?? '', t2: m.t2 ?? '', proj: m.proj ?? '', exam: m.exam ?? '', trem: m.trem || '', ...calc(m, S) }; });
}));
api.post('/marks', need('admin', 'teacher'), wrap((req) => {
  const a = myAssignment(req.user, req.body.assignment_id), S = settings();
  const lim = { t1: S.max_t1, t2: S.max_t2, proj: S.max_proj, exam: S.max_exam };
  const ids = new Set(q('SELECT id FROM students WHERE class_id=?', a.class_id).map((s) => s.id));
  const errors = []; let saved = 0;
  tx(() => { for (const r of req.body.rows || []) {
    if (!ids.has(+r.student_id)) continue;
    if (req.user.role !== 'admin' && q1("SELECT 1 AS x FROM result_status WHERE student_id=? AND term=? AND year=? AND (status='Official' OR flow IN ('Submitted','Approved'))", +r.student_id, S.term, S.year)) { errors.push(`${r.name || r.student_id}: the class report was already submitted, ask the head to return it before changing marks`); continue; }
    const trem = String(r.trem || '').trim(); if (trem && !M10.lists().teacher.includes(trem)) { errors.push(`${r.name || r.student_id}: choose a remark from the list`); continue; }
    const m = {}; let okRow = true;
    for (const k of Object.keys(lim)) {
      const v = numOrNull(r[k]);
      if (v !== null && (isNaN(v) || v < 0 || v > lim[k])) { errors.push(`${r.name || r.student_id}: ${k.toUpperCase()} must be between 0 and ${lim[k]}`); okRow = false; }
      m[k] = v;
    }
    if (!okRow) continue;
    run(`INSERT INTO marks (student_id,subject_id,class_id,term,year,t1,t2,proj,exam,teacher_id,trem,updated) VALUES (?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
      ON CONFLICT(student_id,subject_id,term,year) DO UPDATE SET t1=excluded.t1,t2=excluded.t2,proj=excluded.proj,exam=excluded.exam,trem=excluded.trem,teacher_id=excluded.teacher_id,updated=CURRENT_TIMESTAMP`,
      r.student_id, a.subject_id, a.class_id, a.term, a.year, m.t1, m.t2, m.proj, m.exam, req.user.id, trem || null); saved++; } });
  audit(req.user.id, 'marks_saved', `assignment ${a.id}: ${saved} rows`, req.ip);
  return { saved, errors };
}));

// ---------------------------------------------------------------- results and report cards
api.get('/results', need('admin', 'examofficer'), wrap((req) => {
  const S = settings(), cid = +req.query.class_id;
  if (!cid) bad('Choose a class.');
  const st = Object.fromEntries(q('SELECT * FROM result_status WHERE term=? AND year=?', S.term, S.year).map((r) => [r.student_id, r]));
  return classResults(cid, S.term, S.year, S).map(({ subs, ...r }) => ({ ...r, status: st[r.id]?.status || 'Draft', flow: st[r.id]?.flow || 'Draft', teacher_comment: st[r.id]?.teacher_comment || '', head_comment: st[r.id]?.head_comment || '' }));
}));
api.post('/results/status', A, wrap((req) => {
  const S = settings(), items = req.body.items || [];
  // Publishing goes through the report workflow: the class teacher must have submitted (signed) first. Withdrawing sends it back to the head.
  let blocked = 0;
  tx(() => items.forEach((i) => {
    const cur = q1('SELECT flow FROM result_status WHERE student_id=? AND term=? AND year=?', +i.student_id, S.term, S.year) || {};
    if (i.status === 'Official') {
      if (!['Submitted', 'Approved'].includes(cur.flow)) { blocked++; return; }
      run("UPDATE result_status SET status='Official', flow='Approved', head_id=COALESCE(head_id,?), head_signed=COALESCE(head_signed,?) WHERE student_id=? AND term=? AND year=?", req.user.id, new Date().toISOString().slice(0, 19).replace('T', ' '), +i.student_id, S.term, S.year);
    } else if (cur.flow) run("UPDATE result_status SET status='Draft', flow=CASE WHEN flow='Approved' THEN 'Submitted' ELSE flow END WHERE student_id=? AND term=? AND year=?", +i.student_id, S.term, S.year);
  }));
  if (blocked && blocked === items.length) bad('Nothing was released: the class teacher has not submitted and signed the report yet (see Report Entry).', 409);
  audit(req.user.id, 'results_status', `${items.length} students`, req.ip);
  return { saved: items.length - blocked, blocked };
}));
api.get('/subject-analysis', need('admin', 'examofficer'), wrap((req) => {
  const S = settings(), cid = req.query.class_id ? +req.query.class_id : null;
  const rows = cid ? q('SELECT m.*, s.name AS subject FROM marks m JOIN subjects s ON s.id=m.subject_id WHERE m.term=? AND m.year=? AND m.class_id=?', S.term, S.year, cid)
    : q('SELECT m.*, s.name AS subject FROM marks m JOIN subjects s ON s.id=m.subject_id WHERE m.term=? AND m.year=?', S.term, S.year);
  const by = {};
  for (const m of rows) { const c = calc(m, S); if (c.complete) (by[m.subject] ||= []).push(c.final); }
  return Object.entries(by).map(([subject, v]) => ({ subject, entries: v.length, average: r1(v.reduce((a, b) => a + b, 0) / v.length), highest: Math.max(...v), lowest: Math.min(...v),
    pass_rate: r1((v.filter((x) => x >= S.pass_mark).length / v.length) * 100) }));
}));
api.get('/reportcard/:id', wrap((req) => {
  const sid = +req.params.id, u = req.user;
  if (!['admin', 'parent', 'student'].includes(u.role)) bad('Not allowed', 403);
  mustSee(u, sid);
  const S = settings(), st = q1(STU_SQL + ' WHERE s.id=?', sid);
  if (!st) bad('Student not found.', 404);
  const rs = q1('SELECT * FROM result_status WHERE student_id=? AND term=? AND year=?', sid, S.term, S.year) || {};
  if (u.role !== 'admin' && rs.status !== 'Official') bad('Results for this term have not been released yet.', 403);
  const rows = classResults(st.class_id, S.term, S.year, S), me = rows.find((r) => r.id === sid) || { subs: [] };
  const bySub = {};
  rows.forEach((r) => r.subs.forEach((s) => (bySub[s.subject_id] ||= []).push(s.final)));
  const subjects = me.subs.map((s) => ({ subject: s.subject, class_work: s.cw, exam: s.exam_scaled, total: s.final, grade: s.grade, remark: s.remark, teacher_remark: (q1('SELECT trem FROM marks WHERE student_id=? AND subject_id=? AND term=? AND year=?', sid, s.subject_id, S.term, S.year) || {}).trem || '', position: rank(bySub[s.subject_id], s.final), out_of: bySub[s.subject_id].length }));
  const att = q('SELECT status,COUNT(*) AS n FROM attendance WHERE student_id=? AND term=? AND year=? GROUP BY status', sid, S.term, S.year);
  const c = Object.fromEntries(att.map((r) => [r.status, r.n])), tot = (c.P || 0) + (c.A || 0) + (c.L || 0);
  return { school: { name: S.school_name, motto: S.motto, address: S.address, phone: S.phone, email: S.email }, term: S.term, year: S.year, status: rs.status || 'Draft',
    student: { name: st.name, code: st.code, class_name: st.class_name }, subjects, total: me.total, average: me.average, grade: me.grade, result: me.result, position: me.position,
    class_size: me.class_size, attendance: tot ? `${(c.P || 0) + (c.L || 0)} of ${tot} sessions (${Math.round(((c.P || 0) + (c.L || 0)) / tot * 100)}%)` : 'No records',
    conduct: M4.conductFor(sid, S.term, S.year), remarks: M5.remarksFor(sid, S.term, S.year), profile: M4.profileFor(sid), school_type: S.school_type || 'basic', curriculum: S.curriculum || '',
    teacher_comment: rs.teacher_comment || '', head_comment: rs.head_comment || '', grades: S.grades, pass_mark: S.pass_mark,
    sign: { teacher: rs.teacher_id ? (q1('SELECT name FROM users WHERE id=?', rs.teacher_id) || {}).name : null, teacher_date: rs.teacher_signed ? rs.teacher_signed.slice(0, 10) : null,
      head: rs.head_id ? (q1('SELECT name FROM users WHERE id=?', rs.head_id) || {}).name : null, head_date: rs.head_signed ? rs.head_signed.slice(0, 10) : null },
    next_begins: rs.next_begins || null,
    bill: rs.next_bill === null || rs.next_bill === undefined ? null : (() => { const f = feeRow(q1('SELECT * FROM students WHERE id=?', sid), S.term, S.year); return { arrears: f.balance, next_bill: rs.next_bill, note: rs.bill_note || '', total: r1(f.balance + rs.next_bill) }; })() };
}));

// ---------------------------------------------------------------- fees
api.get('/fees', wrap((req) => {
  const S = settings(), u = req.user;
  if (!['admin', 'bursar', 'parent'].includes(u.role)) bad('Not allowed', 403);
  let students = q("SELECT * FROM students WHERE status='Active' ORDER BY name");
  if (u.role === 'parent') { const ids = childIds(u); students = students.filter((s) => ids.includes(s.id)); }
  const cls = Object.fromEntries(q('SELECT id,name FROM classes').map((c) => [c.id, c.name]));
  return { term: S.term, year: S.year, rows: students.map((s) => ({ ...feeRow(s, S.term, S.year), class_name: cls[s.class_id] })) };
}));
api.get('/payments', wrap((req) => {
  const u = req.user;
  if (!['admin', 'bursar', 'parent'].includes(u.role)) bad('Not allowed', 403);
  const sid = req.query.student_id ? +req.query.student_id : null;
  if (u.role === 'parent' && !(sid && childIds(u).includes(sid))) bad('Choose one of your children.', 403);
  const base = 'SELECT p.*, s.name AS student_name, s.code FROM payments p JOIN students s ON s.id=p.student_id';
  return sid ? q(base + ' WHERE p.student_id=? ORDER BY p.id DESC LIMIT 300', sid) : q(base + ' ORDER BY p.id DESC LIMIT 300');
}));
api.post('/payments', need('admin', 'bursar'), wrap((req) => {
  const b = req.body, S = settings(), amt = Number(b.amount);
  if (!(amt > 0)) bad('Amount must be greater than zero.');
  if (!q1('SELECT id FROM students WHERE id=?', b.student_id)) bad('Choose a student.');
  const method = ['Cash', 'Mobile Money', 'Bank Transfer', 'Cheque'].includes(b.method) ? b.method : 'Cash';
  const id = tx(() => {
    const r = run('INSERT INTO payments (student_id,amount,method,term,year,date,received_by,remarks) VALUES (?,?,?,?,?,?,?,?)', b.student_id, amt, method, S.term, S.year, text(b.date, 10) || today(), req.user.id, text(b.remarks, 200));
    const pid = +r.lastInsertRowid;
    run('UPDATE payments SET receipt=? WHERE id=?', `${S.prefix}-RCP-${String(pid).padStart(6, '0')}`, pid);
    return pid;
  });
  audit(req.user.id, 'payment', `#${id} ${amt}`, req.ip);
  return q1('SELECT p.*, s.name AS student_name FROM payments p JOIN students s ON s.id=p.student_id WHERE p.id=?', id);
}));
api.post('/discounts', need('admin', 'bursar'), wrap((req) => {
  const S = settings(), amt = Number(req.body.amount);
  if (!(amt >= 0)) bad('Discount must be zero or more.');
  run('INSERT INTO discounts (student_id,term,year,amount) VALUES (?,?,?,?) ON CONFLICT(student_id,term,year) DO UPDATE SET amount=excluded.amount', req.body.student_id, S.term, S.year, amt);
  audit(req.user.id, 'discount', `${req.body.student_id}: ${amt}`, req.ip);
  return { ok: true };
}));

// ---------------------------------------------------------------- clubs
const clubManager = (u, c) => u.role === 'admin' || (u.role === 'teacher' && c.patron_id === u.id);
api.get('/clubs', wrap((req) => {
  const u = req.user, mine = new Set(childIds(u));
  return q(`SELECT c.*, p.name AS patron_name,
    (SELECT COUNT(*) FROM club_members m WHERE m.club_id=c.id AND m.status='active') AS members,
    (SELECT COUNT(*) FROM club_members m WHERE m.club_id=c.id AND m.status='pending') AS pending_count
    FROM clubs c LEFT JOIN users p ON p.id=c.patron_id WHERE c.active=1 ORDER BY c.name`).map(({ pending_count, ...c }) => ({ ...c,
    can_manage: clubManager(u, c),
    pending: clubManager(u, c) ? pending_count : undefined,
    my: mine.size ? q('SELECT m.student_id, m.status, s.name FROM club_members m JOIN students s ON s.id=m.student_id WHERE m.club_id=?', c.id).filter((m) => mine.has(m.student_id)) : [] }));
}));
api.post('/clubs', A, wrap((req) => {
  const b = req.body; const r = run('INSERT INTO clubs (name,description,patron_id,meeting,venue) VALUES (?,?,?,?,?)', req_(b.name, 'Name', 80), text(b.description, 400), b.patron_id || null, text(b.meeting, 80), text(b.venue, 80));
  return { id: +r.lastInsertRowid };
}));
api.put('/clubs/:id', wrap((req) => {
  const c = q1('SELECT * FROM clubs WHERE id=?', req.params.id); if (!c) bad('Club not found.', 404);
  if (!clubManager(req.user, c)) bad('Only the administrator or club patron can edit.', 403);
  const b = req.body;
  run('UPDATE clubs SET name=?, description=?, patron_id=?, meeting=?, venue=?, active=? WHERE id=?', req_(b.name, 'Name', 80), text(b.description, 400),
    req.user.role === 'admin' ? b.patron_id || null : c.patron_id, text(b.meeting, 80), text(b.venue, 80), b.active === false ? 0 : 1, c.id);
  return { ok: true };
}));
api.get('/clubs/:id/members', wrap((req) => {
  const c = q1('SELECT * FROM clubs WHERE id=?', req.params.id); if (!c) bad('Club not found.', 404);
  if (!clubManager(req.user, c)) bad('Only the administrator or club patron can see the member list.', 403);
  return q(`SELECT m.student_id, m.role, m.status, s.name, s.code, cl.name AS class_name FROM club_members m JOIN students s ON s.id=m.student_id
    LEFT JOIN classes cl ON cl.id=s.class_id WHERE m.club_id=? ORDER BY m.status, s.name`, c.id);
}));
api.post('/clubs/:id/members', wrap((req) => {
  const c = q1('SELECT * FROM clubs WHERE id=?', req.params.id); if (!c) bad('Club not found.', 404);
  const sid = +req.body.student_id, u = req.user;
  if (!q1('SELECT id FROM students WHERE id=?', sid)) bad('Choose a student.');
  if (clubManager(u, c)) { run("INSERT INTO club_members (club_id,student_id,role,status) VALUES (?,?,?, 'active') ON CONFLICT(club_id,student_id) DO UPDATE SET status='active', role=excluded.role", c.id, sid, text(req.body.role, 30) || 'Member'); return { status: 'active' }; }
  if (!['parent', 'student'].includes(u.role) || !childIds(u).includes(sid)) bad('You can only request for your own child.', 403);
  run("INSERT OR IGNORE INTO club_members (club_id,student_id,status) VALUES (?,?, 'pending')", c.id, sid);
  return { status: 'pending' };
}));
api.delete('/clubs/:id/members/:sid', wrap((req) => {
  const c = q1('SELECT * FROM clubs WHERE id=?', req.params.id); if (!c) bad('Club not found.', 404);
  if (!clubManager(req.user, c) && !childIds(req.user).includes(+req.params.sid)) bad('Not allowed.', 403);
  run('DELETE FROM club_members WHERE club_id=? AND student_id=?', c.id, req.params.sid);
  return { ok: true };
}));

// ---------------------------------------------------------------- notices and events
api.get('/notices', wrap((req) => {
  const u = req.user, rows = q('SELECT n.*, a.name AS author, c.name AS class_name FROM notices n LEFT JOIN users a ON a.id=n.author_id LEFT JOIN classes c ON c.id=n.class_id ORDER BY n.id DESC LIMIT 100');
  if (u.role === 'admin') return rows;
  const kids = childIds(u).map((id) => q1('SELECT class_id FROM students WHERE id=?', id)?.class_id);
  const mineClass = new Set([...kids, ...(u.role === 'teacher' ? teacherClassIds(u) : [])]);
  return rows.filter((n) => n.author_id === u.id || n.audience === 'all' || n.audience === u.role + 's' || (n.audience === 'class' && mineClass.has(n.class_id)));
}));
api.post('/notices', need('admin', 'teacher'), wrap((req) => {
  const b = req.body, u = req.user;
  let audience = ['all', 'teachers', 'parents', 'students', 'class'].includes(b.audience) ? b.audience : 'all';
  if (u.role === 'teacher') { audience = 'class'; if (!teacherClassIds(u).includes(+b.class_id)) bad('Choose one of your classes.', 403); }
  if (audience === 'class' && !b.class_id) bad('Choose a class.');
  const r = run('INSERT INTO notices (title,body,audience,class_id,event_date,author_id) VALUES (?,?,?,?,?,?)', req_(b.title, 'Title', 120), text(b.body, 2000), audience, audience === 'class' ? b.class_id : null, text(b.event_date, 10), u.id);
  return { id: +r.lastInsertRowid };
}));
api.delete('/notices/:id', need('admin', 'teacher'), wrap((req) => {
  const n = q1('SELECT * FROM notices WHERE id=?', req.params.id); if (!n) bad('Not found.', 404);
  if (req.user.role !== 'admin' && n.author_id !== req.user.id) bad('You can only delete your own notices.', 403);
  run('DELETE FROM notices WHERE id=?', n.id); return { ok: true };
}));

// ---------------------------------------------------------------- messages
function contacts(u) {
  const admins = q("SELECT id,name,role FROM users WHERE role='admin' AND active=1");
  if (u.role === 'admin') return q('SELECT id,name,role FROM users WHERE active=1 AND id<>? ORDER BY role,name', u.id);
  if (u.role === 'bursar') return admins;
  if (u.role === 'teacher') {
    const cls = teacherClassIds(u); if (!cls.length) return admins;
    const parents = q(`SELECT DISTINCT p.id,p.name,p.role FROM users p JOIN parent_links l ON l.user_id=p.id JOIN students s ON s.id=l.student_id WHERE p.active=1 AND s.class_id IN (${cls.map(Number).join(',')})`);
    return [...admins, ...parents];
  }
  const classes = childIds(u).map((id) => q1('SELECT class_id FROM students WHERE id=?', id)?.class_id).filter(Boolean);
  const teachers = classes.length ? q(`SELECT DISTINCT t.id,t.name,t.role FROM users t JOIN assignments a ON a.teacher_id=t.id WHERE t.active=1 AND a.active=1 AND a.class_id IN (${classes.map(Number).join(',')})`) : [];
  return [...admins, ...teachers];
}
api.get('/contacts', wrap((req) => contacts(req.user)));
api.get('/messages', wrap((req) => {
  const col = req.query.box === 'out' ? 'm.from_id' : 'm.to_id';
  return q(`SELECT m.*, f.name AS from_name, t.name AS to_name FROM messages m JOIN users f ON f.id=m.from_id JOIN users t ON t.id=m.to_id WHERE ${col}=? ORDER BY m.id DESC LIMIT 100`, req.user.id);
}));
api.post('/messages', wrap((req) => {
  const to = +req.body.to_id;
  if (!contacts(req.user).some((c) => c.id === to)) bad('You cannot message that person.', 403);
  const r = run('INSERT INTO messages (from_id,to_id,subject,body) VALUES (?,?,?,?)', req.user.id, to, req_(req.body.subject, 'Subject', 120), req_(req.body.body, 'Message', 3000));
  return { id: +r.lastInsertRowid };
}));
api.post('/messages/:id/read', wrap((req) => { run('UPDATE messages SET read=1 WHERE id=? AND to_id=?', req.params.id, req.user.id); return { ok: true }; }));

// ---------------------------------------------------------------- dashboard
const money = (S, n) => S.currency + r1(n).toLocaleString('en-US');
api.get('/dashboard', wrap((req) => {
  const S = settings(), u = req.user, cards = [], unread = q1('SELECT COUNT(*) AS n FROM messages WHERE to_id=? AND read=0', u.id).n;
  const allFees = () => q("SELECT * FROM students WHERE status='Active'").map((s) => feeRow(s, S.term, S.year));
  if (u.role === 'admin') {
    const f = allFees();
    const att = q('SELECT status,COUNT(*) AS n FROM attendance WHERE term=? AND year=? GROUP BY status', S.term, S.year), c = Object.fromEntries(att.map((r) => [r.status, r.n])), tot = (c.P || 0) + (c.A || 0) + (c.L || 0);
    cards.push(['Active students', q1("SELECT COUNT(*) AS n FROM students WHERE status='Active'").n], ['Teachers', q1("SELECT COUNT(*) AS n FROM users WHERE role='teacher' AND active=1").n],
      ['Parent accounts', q1("SELECT COUNT(*) AS n FROM users WHERE role='parent' AND active=1").n], ['Clubs', q1('SELECT COUNT(*) AS n FROM clubs WHERE active=1').n],
      ['Fees collected (this term)', money(S, f.reduce((a, b) => a + b.paid, 0))], ['Fees outstanding', money(S, f.reduce((a, b) => a + Math.max(b.balance, 0), 0))],
      ['Attendance rate', tot ? Math.round(((c.P || 0) + (c.L || 0)) / tot * 100) + '%' : '-'], ['Results released', q1("SELECT COUNT(*) AS n FROM result_status WHERE status='Official' AND term=? AND year=?", S.term, S.year).n]);
  } else if (u.role === 'teacher') {
    const a = q('SELECT * FROM assignments WHERE teacher_id=? AND active=1', u.id), cls = [...new Set(a.map((x) => x.class_id))];
    cards.push(['My class-subjects', a.length], ['Classes', cls.length], ['Students', cls.length ? q1(`SELECT COUNT(*) AS n FROM students WHERE status='Active' AND class_id IN (${cls.map(Number).join(',')})`).n : 0],
      ['Clubs I patron', q1('SELECT COUNT(*) AS n FROM clubs WHERE patron_id=? AND active=1', u.id).n]);
  } else if (u.role === 'bursar') {
    const f = allFees();
    cards.push(['Fees collected', money(S, f.reduce((a, b) => a + b.paid, 0))], ['Outstanding', money(S, f.reduce((a, b) => a + Math.max(b.balance, 0), 0))],
      ['Students fully paid', f.filter((x) => x.status === 'PAID').length], ['Unpaid', f.filter((x) => x.status === 'UNPAID').length]);
  } else {
    for (const id of childIds(u)) {
      const st = q1(STU_SQL + ' WHERE s.id=?', id); if (!st) continue;
      const f = feeRow(st, S.term, S.year);
      cards.push([st.name + ' (' + (st.class_name || '-') + ')', 'Fee balance ' + money(S, f.balance)]);
    }
  }
  return { term: S.term, year: S.year, cards, unread, role: u.role };
}));

// ---------------------------------------------------------------- help assistant
const ASSIST = require('./assistant'), asked = new Map();
api.get('/assistant/suggest', wrap((req) => ({ suggest: ASSIST.SUGGEST[req.user.role] || [], ai: !!process.env.ANTHROPIC_API_KEY })));
api.post('/assistant/test', need('admin', 'developer'), async (req, res) => { try { res.json(await ASSIST.test()); } catch (e) { res.json({ ok: false, message: String(e.message || e) }); } });
api.post('/assistant', async (req, res) => { try {
  const u = req.user, now = Date.now(), hist = (asked.get(D.tenantId() + ':' + u.id) || []).filter((t) => now - t < 3600e3);
  if (hist.length >= 40) bad('You have asked a lot of questions this hour. Please try again later.', 429);
  asked.set(D.tenantId() + ':' + u.id, [...hist, now]);
  const S0 = settings();
  const deps = { school: () => S0.school_name, unread: (x) => q1('SELECT COUNT(*) AS n FROM messages WHERE to_id=? AND read=0', x.id).n,
    fees: (x) => childIds(x).map((id) => { const st = q1(STU_SQL + ' WHERE s.id=?', id); if (!st) return null; const f = feeRow(st, S0.term, S0.year); return { name: st.name, balance: money(S0, f.balance), status: f.status }; }).filter(Boolean),
    classes: (x) => q('SELECT c.name AS cn, s.name AS sn FROM assignments a JOIN classes c ON c.id=a.class_id JOIN subjects s ON s.id=a.subject_id WHERE a.teacher_id=? AND a.active=1', x.id).map((r) => `${r.sn} (${r.cn})`),
    counts: () => ({ students: q1("SELECT COUNT(*) AS n FROM students WHERE status='Active'").n, teachers: q1("SELECT COUNT(*) AS n FROM users WHERE role='teacher' AND active=1").n }) };
  res.json(await ASSIST.reply(u, req.body.text, Array.isArray(req.body.history) ? req.body.history : [], deps));
} catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); console.error(e); res.status(500).json({ error: 'Server error' }); } });

// charts and shortcuts for the dashboard (staff only)
api.get('/dashboard/insights', wrap((req) => {
  const S = settings(), u = req.user, day = new Date().toISOString().slice(0, 10); if (!['admin', 'bursar', 'teacher'].includes(u.role)) return {};
  const out = {}, scope = u.role === 'teacher' ? teacherClassIds(u) : null, inScope = (col) => (scope ? (scope.length ? ` AND ${col} IN (${scope.map(Number).join(',')})` : ' AND 1=0') : '');
  out.classes = q(`SELECT c.name, COUNT(s.id) AS n FROM classes c LEFT JOIN students s ON s.class_id=c.id AND s.status='Active' WHERE 1=1${inScope('c.id')} GROUP BY c.id ORDER BY c.id`);
  out.gender = q(`SELECT COALESCE(NULLIF(gender,''),'Not set') AS g, COUNT(*) AS n FROM students WHERE status='Active'${inScope('class_id')} GROUP BY 1`);
  const since = new Date(Date.now() - 13 * 864e5).toISOString().slice(0, 10);
  out.attendance = q(`SELECT date, SUM(CASE WHEN status IN ('P','L') THEN 1 ELSE 0 END) AS here, COUNT(*) AS n FROM attendance WHERE subject_id=0 AND date>=?${inScope('class_id')} GROUP BY date ORDER BY date`, since).map((r) => ({ date: r.date, pct: Math.round(r.here / r.n * 100) }));
  if (u.role !== 'teacher') {
    const f = q("SELECT * FROM students WHERE status='Active'").map((x) => feeRow(x, S.term, S.year));
    out.fees = { paid: f.reduce((a, b) => a + b.paid, 0), due: f.reduce((a, b) => a + Math.max(b.balance, 0), 0), fully_paid: f.filter((x) => x.status === 'PAID').length, unpaid: f.filter((x) => x.status === 'UNPAID').length, part: f.filter((x) => x.status !== 'PAID' && x.status !== 'UNPAID').length };
    const m0 = new Date(); m0.setUTCDate(1); m0.setUTCMonth(m0.getUTCMonth() - 5); out.monthly = q('SELECT substr(date,1,7) AS m, SUM(amount) AS total FROM payments WHERE date>=? GROUP BY 1 ORDER BY 1', m0.toISOString().slice(0, 10));
    out.recent = q('SELECT p.amount, p.date, p.method, s.name FROM payments p JOIN students s ON s.id=p.student_id ORDER BY p.id DESC LIMIT 6');
    out.pending = { admissions: q1("SELECT COUNT(*) AS n FROM admissions WHERE status='Applied'").n };
  }
  const bd = q("SELECT name, dob FROM students WHERE status='Active' AND dob IS NOT NULL AND dob<>''" + inScope('class_id')), t0 = new Date(day + 'T00:00:00Z');
  out.birthdays = bd.map((b) => { const d = new Date(b.dob + 'T00:00:00Z'); if (isNaN(d)) return null; let n = new Date(Date.UTC(t0.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); if (n < t0) n = new Date(Date.UTC(t0.getUTCFullYear() + 1, d.getUTCMonth(), d.getUTCDate())); const days = Math.round((n - t0) / 864e5); return days <= 14 ? { name: b.name, days, age: n.getUTCFullYear() - d.getUTCFullYear() } : null; }).filter(Boolean).sort((a, b) => a.days - b.days).slice(0, 6);
  out.events = q("SELECT title, event_date FROM notices WHERE event_date IS NOT NULL AND event_date>=? ORDER BY event_date LIMIT 5", day);
  return out;
}));

// ---------------------------------------------------------------- admin tools
api.get('/audit', A, wrap(() => q('SELECT a.*, u.username FROM audit a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 200')));
api.get('/backup', A, (req, res) => {
  const f = path.join(D.DATA, `backup-${Date.now()}.db`);
  try {
    D.db.exec(`VACUUM INTO '${f.replace(/'/g, "''")}'`);
    audit(req.user.id, 'backup_downloaded', '', req.ip);
    res.download(f, `school-backup-${today()}.db`, () => fs.unlink(f, () => {}));
  } catch (e) { console.error(e); res.status(500).json({ error: 'Backup failed' }); }
});
const P = M(api, X());
require('./modules2')(api, { ...X(), ...P });
M3.mount(api, { ...X(), ...P });
M4.mount(api, { ...X(), ...P });
M5.mount(api, { ...X(), ...P });
M6.mount(api, { ...X(), ...P });
M9.mount(api, { ...X(), ...P });
M10.mount(api, { ...X(), ...P });
M11.mount(api, { ...X(), ...P });
M12.mount(api, { ...X(), ...P });
M13.mount(api, { ...X(), ...P });
M14.mount(api, { ...X(), ...P });
D.endRecording(); // every table now exists, so new schools can be built from the same list
api.use((req, res) => res.status(404).json({ error: 'Not found' }));

if (require.main === module || typeof PhusionPassenger !== 'undefined' || process.env.PORTAL_START === '1') { // also starts under cPanel's Node.js App (Passenger)
  // Forgot the admin password on a hosted site? Set RESET_ADMIN_PASSWORD in the host's environment, restart, log in, then delete the variable.
  if (process.env.RESET_ADMIN_PASSWORD) {
    const a = q1("SELECT id FROM users WHERE role='admin' ORDER BY id LIMIT 1");
    if (a && strongEnough(process.env.RESET_ADMIN_PASSWORD)) { run('UPDATE users SET pw=?, must_change=1, active=1 WHERE id=?', hashPw(process.env.RESET_ADMIN_PASSWORD), a.id); audit(a.id, 'admin_password_reset', 'via RESET_ADMIN_PASSWORD', ''); console.log('Administrator password was reset from RESET_ADMIN_PASSWORD. Remove that variable now.'); }
    else console.log('RESET_ADMIN_PASSWORD was ignored: it needs 8+ characters with letters and numbers.');
  }
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`School system running on http://localhost:${port}`));
  const autoBackup = () => { for (const id of D.tenantIds()) { try { D.withTenant(id, () => {
    const bdir = path.join(D.tenantDir(), 'backups'); fs.mkdirSync(bdir, { recursive: true });
    const f = path.join(bdir, `auto-${today()}.db`); if (!fs.existsSync(f)) D.db.exec(`VACUUM INTO '${f.replace(/'/g, "''")}'`);
    fs.readdirSync(bdir).filter((x) => x.startsWith('auto-')).sort().slice(0, -7).forEach((x) => fs.unlinkSync(path.join(bdir, x)));
  }); } catch (e) { console.error('auto-backup failed for', id, e.message); } } };
  autoBackup(); setInterval(autoBackup, 6 * 3600 * 1000);
  if (/public_html|www/.test(D.DATA) && !process.env.DATA_DIR_OK) console.warn('WARNING: DATA_DIR looks like a web folder. Keep the database outside public_html so it can never be downloaded.');
  const stop = () => { for (const id of D.tenantIds()) { try { D.withTenant(id, () => D.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')); } catch {} } process.exit(0); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
  // A surprise error in one request must never take the whole site (and every school on it) down.
  process.on('uncaughtException', (e) => console.error('uncaughtException:', e && e.stack || e));
  process.on('unhandledRejection', (e) => console.error('unhandledRejection:', e && e.stack || e));
}
module.exports = app;
