// Database, security helpers and grading logic
const { DatabaseSync } = require('node:sqlite');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA, { recursive: true });
const { AsyncLocalStorage } = require('node:async_hooks');
const als = new AsyncLocalStorage();
const PRAGMAS = 'PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;';
const mainDb = new DatabaseSync(process.env.DB_FILE || path.join(DATA, 'school.db'));
mainDb.exec(PRAGMAS);
// Every schema statement run while the program starts is remembered, so a new school's empty database can be built with exactly the same tables.
const schemaLog = []; let recording = true;
const current = () => (als.getStore() || {}).db || mainDb;
const db = new Proxy({}, { get(_, prop) {
  const cur = current();
  if (prop === 'exec' && cur === mainDb) return (sql) => { if (recording && /CREATE|ALTER|DROP INDEX/i.test(sql)) schemaLog.push(String(sql)); return mainDb.exec(sql); };
  const v = cur[prop]; return typeof v === 'function' ? v.bind(cur) : v;
} });
const MULTI = process.env.MULTI_SCHOOL === '1';
const TDIR = path.join(DATA, 'tenants'), REG = path.join(DATA, 'tenants.json');
const readReg = () => { try { return JSON.parse(fs.readFileSync(REG, 'utf8')); } catch { return {}; } };
const writeReg = (r) => { fs.mkdirSync(DATA, { recursive: true }); const t = REG + '.tmp'; fs.writeFileSync(t, JSON.stringify(r, null, 1), { mode: 0o600 }); fs.renameSync(t, REG); };
const opened = new Map();
function openTenant(slug) {
  if (opened.has(slug)) return opened.get(slug);
  const reg = readReg()[slug]; if (!reg) return null;
  const dir = path.join(TDIR, slug); fs.mkdirSync(dir, { recursive: true });
  const h = new DatabaseSync(path.join(dir, 'school.db')); h.exec(PRAGMAS);
  for (const sql of schemaLog) { try { h.exec(sql); } catch {} } // existing tables are untouched; new ones and new columns are added
  opened.set(slug, h); return h;
}
const tenantId = () => (als.getStore() || {}).id || 'main';
const tenantDir = () => { const id = tenantId(); return id === 'main' ? DATA : path.join(TDIR, id); };
const withTenant = (id, fn) => (id === 'main' ? als.run({ id: 'main', db: mainDb }, fn) : als.run({ id, db: openTenant(id) }, fn));
const tenantIds = () => ['main', ...Object.keys(readReg())];

const clean = (p) => p.map((v) => (v === undefined ? null : typeof v === 'boolean' ? +v : v));
const q = (sql, ...p) => db.prepare(sql).all(...clean(p));
const q1 = (sql, ...p) => db.prepare(sql).get(...clean(p));
const run = (sql, ...p) => db.prepare(sql).run(...clean(p));
const tx = (fn) => {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
};

db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL,
  phone TEXT, pw TEXT NOT NULL, active INTEGER DEFAULT 1, must_change INTEGER DEFAULT 1,
  student_id INTEGER, created TEXT DEFAULT CURRENT_TIMESTAMP, last_login TEXT);
CREATE TABLE IF NOT EXISTS classes (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, fee REAL DEFAULT 0);
CREATE TABLE IF NOT EXISTS subjects (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY, code TEXT UNIQUE, name TEXT NOT NULL, gender TEXT, dob TEXT, class_id INTEGER REFERENCES classes(id),
  guardian TEXT, contact TEXT, status TEXT DEFAULT 'Active', admitted TEXT, notes TEXT);
CREATE TABLE IF NOT EXISTS parent_links (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE, PRIMARY KEY (user_id, student_id));
CREATE TABLE IF NOT EXISTS assignments (
  id INTEGER PRIMARY KEY, teacher_id INTEGER NOT NULL REFERENCES users(id), class_id INTEGER NOT NULL REFERENCES classes(id),
  subject_id INTEGER NOT NULL REFERENCES subjects(id), term TEXT NOT NULL, year TEXT NOT NULL, active INTEGER DEFAULT 1,
  UNIQUE (teacher_id, class_id, subject_id, term, year));
CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL REFERENCES students(id), date TEXT NOT NULL, status TEXT NOT NULL,
  class_id INTEGER, subject_id INTEGER NOT NULL DEFAULT 0, teacher_id INTEGER, term TEXT, year TEXT, remarks TEXT,
  UNIQUE (student_id, date, subject_id));
CREATE TABLE IF NOT EXISTS marks (
  id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL REFERENCES students(id), subject_id INTEGER NOT NULL REFERENCES subjects(id),
  class_id INTEGER NOT NULL, term TEXT NOT NULL, year TEXT NOT NULL, t1 REAL, t2 REAL, proj REAL, exam REAL, teacher_id INTEGER,
  updated TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE (student_id, subject_id, term, year));
CREATE TABLE IF NOT EXISTS result_status (
  student_id INTEGER NOT NULL, term TEXT NOT NULL, year TEXT NOT NULL, status TEXT DEFAULT 'Draft',
  teacher_comment TEXT, head_comment TEXT, PRIMARY KEY (student_id, term, year));
CREATE TABLE IF NOT EXISTS term_ledger (student_id INTEGER NOT NULL, term TEXT NOT NULL, year TEXT NOT NULL, net REAL NOT NULL, PRIMARY KEY (student_id, term, year));
CREATE TABLE IF NOT EXISTS arrears_adj (id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL, amount REAL NOT NULL, note TEXT, by_id INTEGER, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS discounts (student_id INTEGER NOT NULL, term TEXT NOT NULL, year TEXT NOT NULL, amount REAL DEFAULT 0,
  PRIMARY KEY (student_id, term, year));
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY, receipt TEXT UNIQUE, student_id INTEGER NOT NULL REFERENCES students(id), amount REAL NOT NULL,
  method TEXT, term TEXT, year TEXT, date TEXT, received_by INTEGER, remarks TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS clubs (
  id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, description TEXT, patron_id INTEGER REFERENCES users(id),
  meeting TEXT, venue TEXT, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS club_members (
  club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE, student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  role TEXT DEFAULT 'Member', status TEXT DEFAULT 'active', joined TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (club_id, student_id));
CREATE TABLE IF NOT EXISTS notices (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT, audience TEXT NOT NULL, class_id INTEGER, event_date TEXT,
  author_id INTEGER, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY, from_id INTEGER NOT NULL, to_id INTEGER NOT NULL, subject TEXT, body TEXT,
  created TEXT DEFAULT CURRENT_TIMESTAMP, read INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, user_id INTEGER, action TEXT, detail TEXT, ip TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
`);

// ------------------------------------------------------------------ settings
const DEFAULTS = {
  school_name: "DADDY'S SCHOOL COMPLEX", motto: 'Knowledge, Discipline, Excellence', address: '', phone: '', email: '',
  prefix: 'DSC', year: '2026/2027', term: 'Term 1', pass_mark: 50, currency: '₵',
  max_t1: 10, max_t2: 20, max_proj: 20, max_exam: 100, exam_factor: 0.5,
  grades: [[0, 'F', 'Fail'], [50, 'D', 'Pass'], [60, 'C', 'Good'], [70, 'B', 'Very Good'], [80, 'A', 'Excellent']],
};
function settings() {
  const s = { ...DEFAULTS };
  for (const r of q('SELECT key, value FROM settings')) { try { s[r.key] = JSON.parse(r.value); } catch { s[r.key] = r.value; } }
  return s;
}
function setSetting(k, v) {
  run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, JSON.stringify(v));
}

// Change the current term/year together; the finishing term's bills are frozen first so unpaid fees carry forward as arrears.
function setTermYear(term, year) {
  const S0 = settings(), nt = term === undefined ? S0.term : term, ny = year === undefined ? S0.year : year;
  if (nt !== S0.term || ny !== S0.year) snapshotTerm(S0.term, S0.year);
  setSetting('term', nt); setSetting('year', ny);
}

// ------------------------------------------------------------------ passwords and tokens
function hashPw(pw) {
  const salt = crypto.randomBytes(16);
  return salt.toString('hex') + ':' + crypto.scryptSync(pw, salt, 64).toString('hex');
}
function checkPw(pw, stored) {
  const [s, h] = String(stored).split(':');
  if (!s || !h) return false;
  const a = crypto.scryptSync(pw, Buffer.from(s, 'hex'), 64), b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function secret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const f = path.join(DATA, '.secret');
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8');
  const s = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(f, s, { mode: 0o600 });
  return s;
}
const SECRET = secret();
const b64 = (b) => Buffer.from(b).toString('base64url');
function sign(payload) { const p = b64(JSON.stringify(payload)); return p + '.' + crypto.createHmac('sha256', SECRET).update(p).digest('base64url'); }
function verify(tok) {
  if (!tok || !tok.includes('.')) return null;
  const [p, sig] = tok.split('.');
  const good = crypto.createHmac('sha256', SECRET).update(p).digest('base64url');
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  try { const d = JSON.parse(Buffer.from(p, 'base64url').toString()); return d.exp > Date.now() ? d : null; } catch { return null; }
}
function randomPassword() {
  const a = 'abcdefghjkmnpqrstuvwxyz', A = a.toUpperCase(), n = '23456789';
  const pick = (s) => s[crypto.randomInt(s.length)];
  return pick(A) + pick(a) + pick(a) + pick(a) + pick(n) + pick(n) + pick(a) + pick(A) + pick(n) + pick(a);
}
function strongEnough(pw, role) {
  if (typeof pw !== 'string' || pw.length < 8 || !/[a-z]/i.test(pw) || !/\d/.test(pw)) return false;
  if (['admin', 'headmaster', 'bursar', 'developer'].includes(role)) return pw.length >= 10 && /[a-z]/.test(pw) && /[A-Z]/.test(pw); // accounts that can touch money or every record need a stronger password
  return true;
}
const derive = (label) => crypto.createHash('sha256').update(label + '|' + SECRET).digest(); // per-purpose key for encrypting secrets at rest

// ------------------------------------------------------------------ grading and results
function gradeOf(pct, S = settings()) {
  let g = S.grades[0];
  for (const b of S.grades) if (pct >= b[0]) g = b;
  return { grade: g[1], remark: g[2] };
}
const r1 = (n) => Math.round(n * 100) / 100;
function calc(m, S = settings()) {
  const has = (v) => v !== null && v !== undefined && v !== '';
  if (![m.t1, m.t2, m.proj, m.exam].every(has)) return { complete: false };
  const cw = +m.t1 + +m.t2 + +m.proj, ex = +m.exam * S.exam_factor, fin = cw + ex;
  const top = S.max_t1 + S.max_t2 + S.max_proj + S.max_exam * S.exam_factor;
  const pct = (fin / top) * 100;
  return { complete: true, cw: r1(cw), exam_scaled: r1(ex), final: r1(fin), pct: r1(pct), ...gradeOf(pct, S) };
}
function rank(values, v) { return values.filter((x) => x > v).length + 1; }

function classResults(classId, term, year, S = settings()) {
  const students = q("SELECT id, code, name FROM students WHERE class_id=? AND status='Active' ORDER BY name", classId);
  const marks = q('SELECT m.*, s.name AS subject FROM marks m JOIN subjects s ON s.id=m.subject_id WHERE m.class_id=? AND m.term=? AND m.year=?', classId, term, year);
  const by = {};
  for (const m of marks) { const c = calc(m, S); if (!c.complete) continue; (by[m.student_id] ||= []).push({ ...m, ...c }); }
  const rows = students.map((st) => {
    const subs = by[st.id] || [];
    const total = r1(subs.reduce((a, b) => a + b.final, 0));
    const avg = subs.length ? r1(total / subs.length) : null;
    const g = avg === null ? {} : gradeOf(avg, S);
    return { ...st, subjects: subs.length, total, average: avg, grade: g.grade || null,
      result: avg === null ? null : avg >= S.pass_mark ? 'PASS' : 'FAIL', subs };
  });
  const avgs = rows.filter((r) => r.average !== null).map((r) => r.average);
  rows.forEach((r) => { r.position = r.average === null ? null : rank(avgs, r.average); r.class_size = avgs.length; });
  return rows;
}

const termKey = (t, y) => String(y || '') + '|' + (String(t || '').match(/\d+/) || ['0'])[0].padStart(2, '0');
function netFee(st, term, year) {
  const cls = q1('SELECT fee FROM classes WHERE id=?', st.class_id) || {};
  const disc = (q1('SELECT amount FROM discounts WHERE student_id=? AND term=? AND year=?', st.id, term, year) || {}).amount || 0;
  return { total: cls.fee || 0, disc, net: (cls.fee || 0) - disc };
}
// Arrears brought in = opening balance + (fees billed in earlier terms - everything paid in earlier terms). Negative means credit (overpaid).
function arrearsIn(st, term, year) {
  const cur = termKey(term, year);
  const led = q('SELECT term, year, net FROM term_ledger WHERE student_id=?', st.id).filter((l) => termKey(l.term, l.year) < cur).reduce((a, l) => a + l.net, 0);
  const paid = q('SELECT term, year, amount FROM payments WHERE student_id=?', st.id).filter((p) => termKey(p.term, p.year) < cur).reduce((a, p) => a + p.amount, 0);
  const adj = (q1('SELECT COALESCE(SUM(amount),0) AS t FROM arrears_adj WHERE student_id=?', st.id)).t;
  return r1(adj + led - paid);
}
function feeRow(st, term, year) {
  const { total, disc, net } = netFee(st, term, year);
  const paid = (q1('SELECT COALESCE(SUM(amount),0) AS t FROM payments WHERE student_id=? AND term=? AND year=?', st.id, term, year)).t;
  const arrears = arrearsIn(st, term, year), balance = r1(arrears + net - paid);
  return { student_id: st.id, code: st.code, name: st.name, class_id: st.class_id, total, discount: disc, net, paid: r1(paid), arrears, term_balance: r1(net - paid), balance,
    credit: balance < 0 ? -balance : 0, status: net === 0 && arrears === 0 ? 'NO FEES' : balance <= 0 ? 'PAID' : paid > 0 ? 'PART PAID' : 'UNPAID' };
}
// Freeze each active student's bill for a term (called just before the term/year changes) so it can carry forward as arrears later.
function snapshotTerm(term, year) {
  for (const st of q("SELECT * FROM students WHERE status='Active'")) run('INSERT OR REPLACE INTO term_ledger (student_id,term,year,net) VALUES (?,?,?,?)', st.id, term, year, netFee(st, term, year).net);
}

function audit(userId, action, detail, ip) { run('INSERT INTO audit (user_id,action,detail,ip) VALUES (?,?,?,?)', userId, action, detail, ip); }

for (const c of ['flow TEXT DEFAULT \'Draft\'', 'teacher_id INTEGER', 'teacher_signed TEXT', 'head_id INTEGER', 'head_signed TEXT', 'next_bill REAL', 'bill_note TEXT', 'next_begins TEXT', 'return_note TEXT', 'submitted TEXT']) { try { db.exec('ALTER TABLE result_status ADD COLUMN ' + c); } catch {} }
try { db.exec('ALTER TABLE marks ADD COLUMN trem TEXT'); } catch {}
for (const c of ['totp_secret TEXT', 'totp_on INTEGER DEFAULT 0', 'totp_last INTEGER DEFAULT 0', 'recovery TEXT', 'last_ip TEXT']) { try { db.exec('ALTER TABLE users ADD COLUMN ' + c); } catch {} }
try { db.exec('ALTER TABLE users ADD COLUMN token_ver INTEGER DEFAULT 0'); } catch {} // session version: bumped on password change/reset to sign old sessions out

const endRecording = () => { recording = false; };
module.exports = { db, DATA, als, MULTI, TDIR, readReg, writeReg, openTenant, tenantId, tenantDir, withTenant, tenantIds, schemaLog, endRecording, mainDb, q, q1, run, tx, settings, setSetting, DEFAULTS, hashPw, checkPw, sign, verify, randomPassword, strongEnough, derive,
  calc, gradeOf, classResults, feeRow, termKey, snapshotTerm, setTermYear, audit, r1, rank };
