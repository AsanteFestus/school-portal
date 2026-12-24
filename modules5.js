'use strict';
// v3.3: e-library (one reader at a time), canteen fees, report remarks bank, fee receipts, messages with online + SMS credit,
// assignments / homework / quizzes / live tests with auto-marking, plagiarism check, online resources, gradebook.
const express = require('express');
module.exports = function init() {
  const D = require('./db');
  const SMS = require('./sms');
  const { db, q, q1, run, tx, settings, setSetting, feeRow } = D;

  db.exec(`
CREATE TABLE IF NOT EXISTS ebooks (id INTEGER PRIMARY KEY, title TEXT NOT NULL, author TEXT, category TEXT, description TEXT, loan_days INTEGER DEFAULT 7, size INTEGER, data BLOB NOT NULL, added TEXT DEFAULT CURRENT_TIMESTAMP, added_by INTEGER);
CREATE TABLE IF NOT EXISTS ebook_loans (id INTEGER PRIMARY KEY, ebook_id INTEGER NOT NULL REFERENCES ebooks(id) ON DELETE CASCADE, user_id INTEGER NOT NULL, borrowed_at TEXT NOT NULL, due_at TEXT NOT NULL, returned_at TEXT);
CREATE INDEX IF NOT EXISTS ix_ebook_loans ON ebook_loans (ebook_id, returned_at);
CREATE TABLE IF NOT EXISTS canteen_charges (id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE, term TEXT, year TEXT, kind TEXT, description TEXT, amount REAL NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP, by_id INTEGER);
CREATE TABLE IF NOT EXISTS canteen_payments (id INTEGER PRIMARY KEY, receipt TEXT UNIQUE, student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE, amount REAL NOT NULL, method TEXT, term TEXT, year TEXT, date TEXT, received_by INTEGER, remarks TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS remarks (student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE, term TEXT NOT NULL, year TEXT NOT NULL, data TEXT, by_id INTEGER, updated TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (student_id, term, year));
CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, instructions TEXT, class_id INTEGER NOT NULL, subject_id INTEGER, teacher_id INTEGER NOT NULL, open_at TEXT, due_at TEXT, max_attempts INTEGER DEFAULT 1,
  total_marks REAL DEFAULT 10, duration_min INTEGER, allow_late INTEGER DEFAULT 0, questions TEXT, released INTEGER DEFAULT 0, term TEXT, year TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS task_subs (id INTEGER PRIMARY KEY, task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE, attempt INTEGER NOT NULL, started_at TEXT, submitted_at TEXT,
  answers TEXT, body TEXT, file_name TEXT, file_data BLOB, auto_score REAL, score REAL, feedback TEXT, status TEXT DEFAULT 'started', released INTEGER DEFAULT 0, late INTEGER DEFAULT 0, plag_pct REAL, plag_with TEXT, UNIQUE (task_id, student_id, attempt));
CREATE TABLE IF NOT EXISTS resources (id INTEGER PRIMARY KEY, title TEXT NOT NULL, description TEXT, class_id INTEGER, subject_id INTEGER, link TEXT, file_name TEXT, size INTEGER, data BLOB, teacher_id INTEGER, created TEXT DEFAULT CURRENT_TIMESTAMP);
`);
  for (const col of ['subject TEXT', 'avail_from TEXT', 'avail_to TEXT']) { try { D.db.exec('ALTER TABLE ebooks ADD COLUMN ' + col); } catch {} }
  try { D.db.exec('ALTER TABLE tasks ADD COLUMN show_answers INTEGER DEFAULT 1'); } catch {}
  D.db.exec(`CREATE TABLE IF NOT EXISTS task_files (task_id INTEGER PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE, name TEXT, size INTEGER, data BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS sub_files (sub_id INTEGER PRIMARY KEY REFERENCES task_subs(id) ON DELETE CASCADE, name TEXT, size INTEGER, data BLOB NOT NULL);`);

  const nowIso = () => new Date().toISOString().slice(0, 16); // minutes, UTC (Ghana time)
  const toMs = (s) => (s ? Date.parse(s.length === 16 ? s + ':00Z' : s) : NaN);
  const addDaysIso = (days) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 16);

  // ------------------------------------------------------------ remarks bank (default texts supplied by the school)
  const DEFAULT_BANK = {
    academic: ['Academic Remarks (General Performance)', { Excellent: 'An outstanding academic performance. Consistently excels across all subjects and sets a high standard for the class.', 'Very Good': 'A very good performance this term. Shows a strong grasp of concepts and applies knowledge well.', Average: 'A fair academic performance. Capable of achieving much higher grades with greater focus and consistent study.', 'Needs Improvement': 'Performance is currently below expectations. Requires extra support, regular revision, and closer supervision at home.' }],
    conduct: ['Conduct (Behaviour & Discipline)', { Excellent: 'Exemplary behavior. Respectful to teachers, polite to peers, and strictly obeys all school rules.', Good: 'Well-behaved and cooperative in class. Relates well with classmates and maintains good discipline.', Average: 'Generally well-behaved, though occasionally talkative and easily distracted during lessons.', 'Needs Improvement': 'Frequently disrupts lessons and needs constant reminders to follow classroom rules and respect others.' }],
    attitude: ['Attitude (Approach to Learning)', { Excellent: 'Highly motivated, enthusiastic, and takes full responsibility for learning. Approaches every task with confidence.', Good: 'Shows a positive attitude toward schoolwork, completes assignments on time, and responds well to feedback.', Average: 'Shows an inconsistent attitude toward studies. Works well when supervised, but lacks self-drive.', 'Needs Improvement': 'Displays a lackadaisical attitude toward classwork and homework. Needs urgent encouragement to take studies seriously.' }],
    punctuality: ['Punctuality & Attendance', { Excellent: 'Always punctual to school and lessons, with 100% attendance throughout the term.', Good: 'Regular and punctual at school. Rarely misses lessons without a valid excuse.', Average: 'Attendance is fairly regular, though occasional lateness affects morning lessons.', 'Needs Improvement': 'Frequently late to school and misses vital instructional hours. Parents must ensure prompt arrival.' }],
    interest: ['Interest (Co-curricular & Talents)', { 'Sports & Athletics': 'Shows keen interest and exceptional talent in school sports and athletics.', 'Arts & Culture': 'Demonstrates strong creativity and active interest in music, drama, and cultural activities.', 'Reading & Debate': 'Shows great enthusiasm for reading, quiz competitions, and public speaking.', 'Science & Practical Work': 'Displays strong curiosity in practical science experiments, ICT, and hands-on group projects.', 'Needs Encouragement': 'Quiet and reserved; encouraged to participate more actively in clubs, sports, and group activities.' }],
    teacher: ["Class Teacher's Remarks", { 'Top Performer': 'A brilliant, disciplined, and hardworking student who is a joy to teach. Keep soaring higher!', 'Steady / Improving': 'Has shown steady improvement through persistence and hard work. Keep up the momentum next term.', 'Capable but Playful': 'An intelligent learner who can achieve top grades if playfulness is reduced and focus is improved.', 'Struggling Student': 'Tries hard, but needs extra coaching in core subjects and consistent homework supervision at home.' }],
    head: ["Head Teacher's Remarks", { 'Top Performer': 'An impressive result. Keep up this standard of excellence and continue to be a worthy ambassador of the school.', 'Good / Satisfactory': 'A commendable effort this term. With a little more determination, you will reach the very top.', 'Average / Warning': 'A fair attempt, but there is room for significant improvement. Put in more effort next term.', 'Weak / Action Required': 'Unsatisfactory performance. Parents are advised to meet with the class teacher to discuss an academic support plan.', 'Promoted (End of Year)': 'Promoted to the next class. Congratulations, and prepare well for the challenges ahead.', 'Repeated / Probation (End of Year)': 'Advised to repeat the class to build a stronger academic foundation.' }],
  };
  const defaultBank = () => Object.fromEntries(Object.entries(DEFAULT_BANK).map(([k, [title, items]]) => [k, { title, items: Object.entries(items).map(([label, text]) => ({ label, text })) }]));
  const bank = () => { const b = settings().remarks_bank; const d = defaultBank(); if (!b) return d; for (const k of Object.keys(d)) if (!b[k]) b[k] = d[k]; return b; };
  const remarksFor = (sid, term, year) => { const r = q1('SELECT data FROM remarks WHERE student_id=? AND term=? AND year=?', sid, term, year); try { return r ? JSON.parse(r.data) : null; } catch { return null; } };

  // ------------------------------------------------------------ plagiarism: 5-word shingle overlap against other students' work
  const words = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9\s']/g, ' ').split(/\s+/).filter(Boolean);
  const shingles = (w) => { const s = new Set(); for (let i = 0; i + 5 <= w.length; i++) s.add(w.slice(i, i + 5).join(' ')); return s; };
  const subText = (s) => { let a = ''; try { const o = JSON.parse(s.answers || '{}'); a = Object.values(o).filter((v) => typeof v === 'string' && v.length > 25).join(' '); } catch {} return [s.body || '', a].join(' ').trim(); };
  function plagiarism(sub) {
    const mine = words(subText(sub)); if (mine.length < 25) return { pct: null, with: null };
    const A = shingles(mine); if (!A.size) return { pct: null, with: null };
    const others = q('SELECT ss.id, ss.body, ss.answers, st.name AS student_name, t.title AS task_title FROM task_subs ss JOIN students st ON st.id=ss.student_id JOIN tasks t ON t.id=ss.task_id WHERE ss.student_id<>? AND ss.status<>\'started\' ORDER BY ss.id DESC LIMIT 400', sub.student_id);
    let best = 0, who = null;
    for (const o of others) { const B = shingles(words(subText(o))); if (!B.size) continue; let hit = 0; for (const x of A) if (B.has(x)) hit++; const pct = hit / A.size * 100; if (pct > best) { best = pct; who = `${o.student_name} (${o.task_title})`; } }
    return { pct: Math.round(best), with: best >= 15 ? who : null };
  }
  const plagLevel = (p) => (p === null || p === undefined ? '' : p >= 70 ? 'High' : p >= 40 ? 'Review' : '');

  const gradeOf = (pct) => { const g = [...(settings().grades || [])].sort((a, b) => b[0] - a[0]).find((x) => pct >= x[0]); return g ? g[1] : ''; };

  function mount(api, X) {
    const { bad, wrap, text, need, canSeeStudent, teacherClassIds, childIds, audit, today, perm, level } = X;
    const ADM = need('admin'), STAFF = need('admin', 'teacher'), FIN = need('admin', 'bursar');
    const isStaff = (u) => ['admin', 'teacher'].includes(u.role);
    const awrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).then((r) => { if (r !== undefined && !res.headersSent) res.json(r); }).catch((e) => { if (!res.headersSent) res.status(e.status || 500).json({ error: e.status ? e.message : (console.error(e), 'Something went wrong.') }); });
    const rawFile = (mb) => express.raw({ type: () => true, limit: mb + 'mb' });
    const magic = (b) => { if (!b || b.length < 8) return null; const h = b.slice(0, 8).toString('latin1');
      if (h.startsWith('%PDF')) return 'pdf'; if (h.startsWith('PK')) return 'zip'; if (b[0] === 0xd0 && b[1] === 0xcf) return 'ole'; if (b[0] === 0x89 && h.slice(1, 4) === 'PNG') return 'png'; if (b[0] === 0xff && b[1] === 0xd8) return 'jpg'; if (h.slice(4, 8) === 'ftyp') return 'mp4'; return null; };
    const fname = (req) => { try { return decodeURIComponent(String(req.headers['x-filename'] || 'file')).replace(/[^\w.\- ()]/g, '_').slice(0, 100); } catch { return 'file'; } };
    const sendFile = (res, name, buf, inline) => { const ext = (name.split('.').pop() || '').toLowerCase(); const types = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', mp4: 'video/mp4' };
      res.set({ 'Content-Type': types[ext] || 'application/octet-stream', 'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${name}"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Content-Security-Policy': inline ? "default-src 'none'; object-src 'self'; frame-ancestors 'self'" : "default-src 'none'; frame-ancestors 'none'; sandbox" });
      res.send(Buffer.from(buf)); };

    // ================================================================== E-LIBRARY
    const libMgr = (u) => u.role === 'admin' || level(u, 'library') === 'manage';
    const libRead = (u) => u.role !== 'parent' && (u.role === 'admin' || u.role === 'teacher' || level(u, 'library') !== 'none');
    const canUpload = (u) => u.role === 'admin' || u.role === 'teacher' || libMgr(u);
    const activeLoan = (bookId) => q1('SELECT l.*, u.name AS who FROM ebook_loans l JOIN users u ON u.id=l.user_id WHERE l.ebook_id=? AND l.returned_at IS NULL AND l.due_at>? ORDER BY l.id DESC', bookId, nowIso());
    const dateOk = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !isNaN(Date.parse(v)) ? String(v) : null);
    api.get('/ebooks', wrap((req) => {
      if (!libRead(req.user)) bad('The library is not available to this account.', 403);
      const day = nowIso().slice(0, 10);
      return q('SELECT e.id,e.title,e.author,e.category,e.subject,e.description,e.loan_days,e.size,e.added,e.avail_from,e.avail_to,e.added_by,u.name AS uploader FROM ebooks e LEFT JOIN users u ON u.id=e.added_by ORDER BY e.title').map((b) => {
        const l = activeLoan(b.id), notYet = b.avail_from && day < b.avail_from, ended = b.avail_to && day > b.avail_to;
        return { ...b, status: l ? 'On loan' : notYet ? 'Not yet open' : ended ? 'Closed' : 'Available', mine: !!(l && l.user_id === req.user.id), due_at: l ? l.due_at : null, borrower: l && (libMgr(req.user) || b.added_by === req.user.id) ? l.who : undefined,
          can_delete: libMgr(req.user) || b.added_by === req.user.id, can_preview: libMgr(req.user) || b.added_by === req.user.id };
      });
    }));
    api.post('/ebooks', rawFile(25), wrap((req) => {
      if (!canUpload(req.user)) bad('Only teachers, the librarian or the administrator can upload e-books.', 403);
      if (!Buffer.isBuffer(req.body) || magic(req.body) !== 'pdf') bad('Upload the book as a PDF file.');
      const title = text(req.query.title, 160); if (!title) bad('Enter the book title.');
      const days = Math.min(Math.max(parseInt(req.query.days, 10) || 7, 1), 60), from = req.query.from ? dateOk(req.query.from) : null, to = req.query.to ? dateOk(req.query.to) : null;
      if ((req.query.from && !from) || (req.query.to && !to)) bad('Enter valid availability dates.');
      if (from && to && to < from) bad('The last date must not be before the first date.');
      const id = +run('INSERT INTO ebooks (title,author,category,subject,description,loan_days,size,data,added_by,avail_from,avail_to) VALUES (?,?,?,?,?,?,?,?,?,?,?)', title, text(req.query.author, 120), text(req.query.category, 80), text(req.query.subject, 80), text(req.query.description, 400), days, req.body.length, req.body, req.user.id, from, to).lastInsertRowid;
      audit(req.user.id, 'ebook_uploaded', title, req.ip); return { id };
    }));
    api.delete('/ebooks/:id', wrap((req) => {
      const b = q1('SELECT added_by FROM ebooks WHERE id=?', +req.params.id); if (!b) bad('Book not found.', 404);
      if (!libMgr(req.user) && b.added_by !== req.user.id) bad('You can only delete books you uploaded.', 403);
      if (activeLoan(+req.params.id)) bad('This book is on loan right now. Return it first.');
      run('DELETE FROM ebooks WHERE id=?', +req.params.id); audit(req.user.id, 'ebook_deleted', String(req.params.id), req.ip); return { ok: true };
    }));
    // Borrow for a chosen return date (within the book's maximum loan period and availability window). Only one borrower at a time.
    api.post('/ebooks/:id/borrow', wrap((req) => tx(() => {
      if (!libRead(req.user)) bad('The library is not available to this account.', 403);
      const b = q1('SELECT id,title,loan_days,avail_from,avail_to FROM ebooks WHERE id=?', +req.params.id); if (!b) bad('Book not found.', 404);
      const day = nowIso().slice(0, 10);
      if (b.avail_from && day < b.avail_from) bad(`This book opens for loans on ${b.avail_from}.`);
      if (b.avail_to && day > b.avail_to) bad('Loans for this book have closed.');
      const l = activeLoan(b.id);
      if (l) bad(l.user_id === req.user.id ? 'You already have this book.' : `This book is on loan until ${l.due_at.replace('T', ' ')}. Try again after it is returned.`, 409);
      const mine = q1('SELECT COUNT(*) AS n FROM ebook_loans WHERE user_id=? AND returned_at IS NULL AND due_at>?', req.user.id, nowIso()).n;
      if (mine >= 3) bad('You can hold up to 3 e-books at a time. Return one first.');
      const maxDay = new Date(Date.now() + (b.loan_days || 7) * 864e5).toISOString().slice(0, 10), cap = b.avail_to && b.avail_to < maxDay ? b.avail_to : maxDay;
      const ret = req.body.return_on ? dateOk(req.body.return_on) : cap;
      if (!ret) bad('Choose a valid return date.');
      if (ret < day) bad('The return date cannot be in the past.');
      if (ret > cap) bad(`The latest return date for this book is ${cap}.`);
      const due = ret + 'T23:59';
      run('INSERT INTO ebook_loans (ebook_id,user_id,borrowed_at,due_at) VALUES (?,?,?,?)', b.id, req.user.id, nowIso(), due);
      audit(req.user.id, 'ebook_borrowed', `${b.title} until ${ret}`, req.ip);
      return { ok: true, due_at: due };
    })));
    api.post('/ebooks/:id/return', wrap((req) => {
      const l = activeLoan(+req.params.id); if (!l) bad('This book is not on loan.');
      const up = q1('SELECT added_by FROM ebooks WHERE id=?', +req.params.id);
      if (l.user_id !== req.user.id && !libMgr(req.user) && !(up && up.added_by === req.user.id)) bad('This loan belongs to someone else.', 403);
      run('UPDATE ebook_loans SET returned_at=? WHERE id=?', nowIso(), l.id); return { ok: true };
    }));
    // Loan history for the librarian, admin and the teacher who uploaded the book
    api.get('/ebooks/loans/all', wrap((req) => {
      const mgr = libMgr(req.user); if (!mgr && req.user.role !== 'teacher') bad('Not allowed.', 403);
      return q('SELECT l.id,e.title,u.name AS borrower,u.role,l.borrowed_at,l.due_at,l.returned_at FROM ebook_loans l JOIN ebooks e ON e.id=l.ebook_id JOIN users u ON u.id=l.user_id WHERE (?=1 OR e.added_by=?) ORDER BY l.id DESC LIMIT 200', mgr ? 1 : 0, req.user.id);
    }));
    // Read-only access: the PDF is sent only to the current borrower (or the uploader / librarian for a preview), only to the app's own requests,
    // never as a download. The reader draws it page by page, so there is no file to "save".
    api.get('/ebooks/:id/read', wrap((req, res) => {
      if (req.headers['x-requested-with'] !== 'sms') bad('Open books from inside the library.', 403);
      const b = q1('SELECT * FROM ebooks WHERE id=?', +req.params.id); if (!b) bad('Book not found.', 404);
      const l = activeLoan(b.id), preview = libMgr(req.user) || b.added_by === req.user.id;
      if (!(l && l.user_id === req.user.id) && !preview) bad(l ? 'This book is on loan to someone else.' : 'Borrow the book first to read it.', 403);
      res.set({ 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'inline', 'Cache-Control': 'no-store, private', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
      res.send(Buffer.from(b.data));
    }));
    api.get('/ebooks/:id/info', wrap((req) => {
      const b = q1('SELECT id,title,author,added_by FROM ebooks WHERE id=?', +req.params.id); if (!b) bad('Book not found.', 404);
      const l = activeLoan(b.id), preview = libMgr(req.user) || b.added_by === req.user.id;
      return { id: b.id, title: b.title, author: b.author, mine: !!(l && l.user_id === req.user.id), preview, due_at: l && l.user_id === req.user.id ? l.due_at : null, reader: req.user.name };
    }));

    // ================================================================== CANTEEN
    const cset = () => ({ term_fee: 0, daily_fee: 0, ...(settings().canteen || {}) });
    const canteenRow = (st, S) => {
      const ch = q1('SELECT COALESCE(SUM(amount),0) AS n FROM canteen_charges WHERE student_id=? AND term=? AND year=?', st.id, S.term, S.year).n;
      const pd = q1('SELECT COALESCE(SUM(amount),0) AS n FROM canteen_payments WHERE student_id=? AND term=? AND year=?', st.id, S.term, S.year).n;
      return { student_id: st.id, code: st.code, name: st.name, class_name: st.class_name, charged: ch, paid: pd, balance: Math.round((ch - pd) * 100) / 100, status: ch === 0 ? 'NO CHARGE' : ch - pd <= 0 ? 'PAID' : pd > 0 ? 'PARTIAL' : 'UNPAID' };
    };
    const STU = 'SELECT s.id,s.code,s.name,s.class_id,c.name AS class_name FROM students s LEFT JOIN classes c ON c.id=s.class_id';
    api.get('/canteen', wrap((req) => {
      const S = settings(), u = req.user;
      if (['admin', 'bursar'].includes(u.role)) {
        const rows = q(STU + " WHERE s.status='Active' ORDER BY s.name").map((s) => canteenRow(s, S));
        return { staff: true, settings: cset(), term: S.term, year: S.year, rows, totals: { charged: rows.reduce((a, r) => a + r.charged, 0), paid: rows.reduce((a, r) => a + r.paid, 0), outstanding: rows.reduce((a, r) => a + Math.max(r.balance, 0), 0) } };
      }
      if (u.role === 'parent' || u.role === 'student') return { staff: false, term: S.term, year: S.year, rows: childIds(u).map((id) => q1(STU + ' WHERE s.id=?', id)).filter(Boolean).map((s) => canteenRow(s, S)) };
      bad('Not allowed.', 403);
    }));
    api.put('/canteen/settings', FIN, wrap((req) => {
      const t = Number(req.body.term_fee), d = Number(req.body.daily_fee);
      if (!(t >= 0) || !(d >= 0)) bad('Fees must be zero or more.');
      setSetting('canteen', { term_fee: t, daily_fee: d }); return cset();
    }));
    api.post('/canteen/bill', FIN, wrap((req) => tx(() => {
      const S = settings(), b = req.body, kind = ['Term', 'Weekly', 'Daily', 'Other'].includes(b.kind) ? b.kind : 'Term';
      const amt = b.amount !== undefined && b.amount !== '' ? Number(b.amount) : (kind === 'Daily' ? cset().daily_fee : cset().term_fee);
      if (!(amt > 0)) bad('Enter the canteen amount first.');
      const studs = b.class_id ? q("SELECT id FROM students WHERE status='Active' AND class_id=?", +b.class_id) : q("SELECT id FROM students WHERE status='Active'");
      if (!studs.length) bad('No active students to bill.');
      let n = 0, skipped = 0;
      for (const s of studs) {
        if (kind === 'Term' && q1("SELECT 1 FROM canteen_charges WHERE student_id=? AND term=? AND year=? AND kind='Term'", s.id, S.term, S.year)) { skipped++; continue; }
        run('INSERT INTO canteen_charges (student_id,term,year,kind,description,amount,by_id) VALUES (?,?,?,?,?,?,?)', s.id, S.term, S.year, kind, text(b.description, 120) || `${kind} canteen fee`, amt, req.user.id); n++;
      }
      audit(req.user.id, 'canteen_billed', `${n} students ${amt}`, req.ip); return { billed: n, skipped };
    })));
    api.post('/canteen/charge', FIN, wrap((req) => {
      const S = settings(), amt = Number(req.body.amount); if (!(amt > 0)) bad('Amount must be greater than zero.');
      if (!q1('SELECT id FROM students WHERE id=?', req.body.student_id)) bad('Choose a student.');
      run('INSERT INTO canteen_charges (student_id,term,year,kind,description,amount,by_id) VALUES (?,?,?,?,?,?,?)', req.body.student_id, S.term, S.year, 'Other', text(req.body.description, 120) || 'Canteen charge', amt, req.user.id); return { ok: true };
    }));
    api.post('/canteen/payments', FIN, wrap((req) => {
      const S = settings(), amt = Number(req.body.amount); if (!(amt > 0)) bad('Amount must be greater than zero.');
      if (!q1('SELECT id FROM students WHERE id=?', req.body.student_id)) bad('Choose a student.');
      const method = ['Cash', 'Mobile Money', 'Bank Transfer'].includes(req.body.method) ? req.body.method : 'Cash';
      const id = tx(() => { const pid = +run('INSERT INTO canteen_payments (student_id,amount,method,term,year,date,received_by,remarks) VALUES (?,?,?,?,?,?,?,?)', req.body.student_id, amt, method, S.term, S.year, text(req.body.date, 10) || today(), req.user.id, text(req.body.remarks, 200)).lastInsertRowid;
        run('UPDATE canteen_payments SET receipt=? WHERE id=?', `${S.prefix}-CNT-${String(pid).padStart(6, '0')}`, pid); return pid; });
      audit(req.user.id, 'canteen_payment', `#${id} ${amt}`, req.ip); return { id };
    }));
    api.get('/canteen/student/:id', wrap((req) => {
      const sid = +req.params.id; if (!canSeeStudent(req.user, sid) || !['admin', 'bursar', 'parent', 'student'].includes(req.user.role)) bad('Not allowed.', 403);
      const S = settings(), st = q1(STU + ' WHERE s.id=?', sid); if (!st) bad('Student not found.', 404);
      return { ...canteenRow(st, S), charges: q('SELECT * FROM canteen_charges WHERE student_id=? ORDER BY id DESC LIMIT 100', sid), payments: q('SELECT p.*, u.name AS received_name FROM canteen_payments p LEFT JOIN users u ON u.id=p.received_by WHERE p.student_id=? ORDER BY p.id DESC LIMIT 100', sid) };
    }));
    api.get('/canteen/receipt/:id', wrap((req) => {
      const p = q1('SELECT * FROM canteen_payments WHERE id=?', +req.params.id); if (!p) bad('Receipt not found.', 404);
      if (!canSeeStudent(req.user, p.student_id) || !['admin', 'bursar', 'parent', 'student'].includes(req.user.role)) bad('Not allowed.', 403);
      const S = settings(), st = q1(STU + ' WHERE s.id=?', p.student_id);
      const charged = q1('SELECT COALESCE(SUM(amount),0) AS n FROM canteen_charges WHERE student_id=? AND term=? AND year=?', p.student_id, p.term, p.year).n;
      const paid = q1('SELECT COALESCE(SUM(amount),0) AS n FROM canteen_payments WHERE student_id=? AND term=? AND year=? AND id<=?', p.student_id, p.term, p.year, p.id).n;
      return { title: 'CANTEEN FEE RECEIPT', school: { name: S.school_name, motto: S.motto, address: S.address, phone: S.phone, email: S.email }, receipt: p.receipt, date: p.date, method: p.method, amount: p.amount, remarks: p.remarks, term: p.term, year: p.year,
        student: { name: st.name, code: st.code, class_name: st.class_name }, total_due: charged, paid_to_date: paid, balance: Math.round((charged - paid) * 100) / 100, received_by: (q1('SELECT name FROM users WHERE id=?', p.received_by) || {}).name || '' };
    }));

    // ================================================================== SCHOOL FEE RECEIPT (printable, with balance)
    api.get('/receipts/:id', wrap((req) => {
      const p = q1('SELECT * FROM payments WHERE id=?', +req.params.id); if (!p) bad('Receipt not found.', 404);
      if (!['admin', 'bursar', 'parent', 'student'].includes(req.user.role) || !canSeeStudent(req.user, p.student_id)) bad('Not allowed.', 403);
      const S = settings(), st = q1('SELECT s.*, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.id=?', p.student_id), f = feeRow(st, p.term, p.year);
      const paid = q1('SELECT COALESCE(SUM(amount),0) AS n FROM payments WHERE student_id=? AND term=? AND year=? AND id<=?', p.student_id, p.term, p.year, p.id).n;
      return { title: 'SCHOOL FEES RECEIPT', school: { name: S.school_name, motto: S.motto, address: S.address, phone: S.phone, email: S.email }, receipt: p.receipt, date: p.date, method: p.method, amount: p.amount, remarks: p.remarks, term: p.term, year: p.year,
        student: { name: st.name, code: st.code, class_name: st.class_name }, total_due: f.net, discount: f.discount, gross: f.total, paid_to_date: paid, balance: Math.round((f.net - paid) * 100) / 100, received_by: (q1('SELECT name FROM users WHERE id=?', p.received_by) || {}).name || '' };
    }));

    // ================================================================== REMARKS (dropdown + typed)
    api.get('/remarks/bank', wrap(() => bank()));
    api.put('/remarks/bank', ADM, wrap((req) => {
      const b = req.body && req.body.bank; if (!b || typeof b !== 'object') bad('Nothing to save.');
      const clean = {}; for (const k of Object.keys(DEFAULT_BANK)) { const src = b[k]; if (!src || !Array.isArray(src.items)) bad('Each section needs a list of remarks.'); clean[k] = { title: DEFAULT_BANK[k][0], items: src.items.slice(0, 20).map((i) => ({ label: text(i.label, 60), text: text(i.text, 400) })).filter((i) => i.label && i.text) }; }
      setSetting('remarks_bank', clean); return bank();
    }));
    api.get('/remarks', STAFF, wrap((req) => {
      const cid = +req.query.class_id; if (!cid) bad('Choose a class.');
      if (req.user.role === 'teacher' && !teacherClassIds(req.user).includes(cid)) bad('You are not assigned to this class.', 403);
      const S = settings();
      return q("SELECT id AS student_id, name, code FROM students WHERE class_id=? AND status='Active' ORDER BY name", cid).map((s) => ({ ...s, remarks: remarksFor(s.student_id, S.term, S.year) || {} }));
    }));
    api.put('/remarks/:sid', STAFF, wrap((req) => {
      const sid = +req.params.sid; if (!canSeeStudent(req.user, sid)) bad('You do not have access to this student.', 403);
      const S = settings(), cur = remarksFor(sid, S.term, S.year) || {}, b = req.body || {}, bk = bank();
      for (const k of Object.keys(DEFAULT_BANK)) {
        if (b[k] === undefined) continue;
        if (k === 'head' && req.user.role !== 'admin') bad("Only the head teacher / administrator writes the Head Teacher's remark.", 403);
        const v = b[k]; if (v === null || (!v.text && !v.label)) { delete cur[k]; continue; }
        const t = text(v.text, 400); if (!t) bad('Type the remark or choose one from the list.');
        const label = v.label === 'Custom' || !bk[k].items.some((i) => i.label === v.label) ? 'Custom' : v.label;
        cur[k] = { label, text: t };
      }
      run(`INSERT INTO remarks (student_id,term,year,data,by_id,updated) VALUES (?,?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(student_id,term,year) DO UPDATE SET data=excluded.data,by_id=excluded.by_id,updated=CURRENT_TIMESTAMP`, sid, S.term, S.year, JSON.stringify(cur), req.user.id);
      return { ok: true };
    }));

    // ================================================================== MESSAGES: online + SMS
    const audiencePhones = (b, u) => {
      let users = [], phones = [];
      const parentRows = (ids) => q(`SELECT DISTINCT u.id, u.phone FROM users u WHERE u.active=1 AND u.role='parent' AND u.id IN (SELECT user_id FROM parent_links WHERE student_id IN (${ids.map(() => '?').join(',')}))`, ...ids);
      if (b.audience === 'defaulters') {
        if (!['admin', 'bursar'].includes(u.role)) bad('Only the bursar or administrator can message fee defaulters.', 403);
        const S = settings(), ids = q("SELECT * FROM students WHERE status='Active'").map((s) => feeRow(s, S.term, S.year)).filter((f) => f.balance > 0).map((f) => f.student_id);
        if (!ids.length) bad('Nobody owes fees this term.');
        users = parentRows(ids); phones = q(`SELECT contact FROM students WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids).map((r) => r.contact);
      } else if (b.audience === 'class') {
        const cid = +b.class_id; if (!q1('SELECT id FROM classes WHERE id=?', cid)) bad('Choose a class.');
        if (u.role === 'teacher' && !teacherClassIds(u).includes(cid)) bad('You are not assigned to this class.', 403);
        const ids = q("SELECT id FROM students WHERE status='Active' AND class_id=?", cid).map((r) => r.id); if (!ids.length) bad('No active students in that class.');
        users = [...parentRows(ids), ...q(`SELECT id, phone FROM users WHERE active=1 AND role='student' AND student_id IN (${ids.map(() => '?').join(',')})`, ...ids)];
        phones = q(`SELECT contact FROM students WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids).map((r) => r.contact);
      } else {
        if (u.role === 'teacher') bad('Teachers can message one class at a time.', 403);
        const role = { teachers: 'teacher', parents: 'parent', students: 'student', bursars: 'bursar' }[b.audience];
        users = role ? q("SELECT id, phone FROM users WHERE active=1 AND role=?", role) : b.audience === 'all' ? q('SELECT id, phone FROM users WHERE active=1') : bad('Choose who should receive this.');
        if (b.audience === 'parents' || b.audience === 'all') phones = q("SELECT contact FROM students WHERE status='Active'").map((r) => r.contact);
      }
      users = users.filter((x) => x.id !== u.id);
      return { userIds: [...new Set(users.map((x) => x.id))], phones: [...new Set([...users.map((x) => x.phone), ...phones].map(SMS.intl).filter(Boolean))] };
    };
    // Each teacher has a monthly SMS allowance (0 = no limit). The administrator sets the default and can give one teacher more or less.
    const teacherCap = (u) => { const c = settings().sms_cap || {}, ov = (c.overrides || {})[u.id], limit = ov !== undefined ? +ov : +(c.per_teacher || 0), m0 = new Date().toISOString().slice(0, 7) + '-01';
      const used = u.role === 'teacher' ? q1("SELECT COALESCE(SUM(units),0) AS n FROM sms_log WHERE user_id=? AND status='sent' AND created>=?", u.id, m0).n : 0; return { limit, used }; };
    api.get('/sms/cap', need('admin'), wrap(() => { const c = settings().sms_cap || {}, m0 = new Date().toISOString().slice(0, 7) + '-01'; return { per_teacher: +(c.per_teacher || 0), teachers: q("SELECT id,name FROM users WHERE role='teacher' AND active=1 ORDER BY name").map((t) => ({ ...t, override: (c.overrides || {})[t.id] ?? null, used: q1("SELECT COALESCE(SUM(units),0) AS n FROM sms_log WHERE user_id=? AND status='sent' AND created>=?", t.id, m0).n })) }; }));
    api.put('/sms/cap', need('admin'), wrap((req) => { const d = Math.floor(+req.body.per_teacher || 0); if (d < 0 || d > 100000) bad('Enter 0 (no limit) or a positive number.'); const ov = {}; for (const [k, v] of Object.entries(req.body.overrides || {})) { if (v === '' || v === null) continue; const n = Math.floor(+v); if (!(n >= 0 && n <= 100000) || !q1("SELECT id FROM users WHERE id=? AND role='teacher'", +k)) bad('Bad limit for a teacher.'); ov[+k] = n; } setSetting('sms_cap', { per_teacher: d, overrides: ov }); audit(req.user.id, 'sms_cap', String(d), req.ip); return { ok: true }; }));
    api.get('/sms', need('admin', 'bursar', 'teacher'), wrap((req) => {
      const adm = ['admin', 'bursar'].includes(req.user.role);
      return { my_cap: req.user.role === 'teacher' ? teacherCap(req.user) : null, balance: SMS.balance(), configured: SMS.configured(), packs: SMS.packs(), sender: process.env.SMS_SENDER_ID || '', can_buy: req.user.role === 'admin', log: adm ? q("SELECT * FROM sms_log ORDER BY id DESC LIMIT 60") : [] };
    }));
    api.post('/comms/preview', need('admin', 'bursar', 'teacher'), wrap((req) => {
      const a = audiencePhones(req.body, req.user), units = SMS.segments(req.body.body);
      return { users: a.userIds.length, phones: a.phones.length, per_sms: units, sms_cost: a.phones.length * units, balance: SMS.balance() };
    }));
    api.post('/comms/send', need('admin', 'bursar', 'teacher'), awrap(async (req) => {
      const b = req.body, subject = text(b.subject, 150), body = text(b.body, 1000); if (!subject && b.online !== false) bad('Enter a subject.'); if (!body) bad('Enter the message.');
      if (!b.online && !b.sms) bad('Choose Online, SMS or both.');
      const a = audiencePhones(b, req.user); let online = 0, sms = null;
      if (b.sms) {
        if (!SMS.configured()) bad('SMS sending is not connected yet. Ask Festech Global to add the SMS account, or send online only.', 503);
        if (!a.phones.length) bad('No valid phone numbers were found for this audience.');
        { const cap = teacherCap(req.user), cost = a.phones.length * SMS.segments(body); if (cap.limit > 0 && cap.used + cost > cap.limit) bad(`Your monthly SMS allowance is ${cap.limit} SMS and you have used ${cap.used}. This message needs ${cost}. Ask the administrator to raise your limit, or send it online instead.`, 403); }
        sms = await SMS.sendBulk(a.phones, body, req.user.id); // charges the credit first; throws 402 if there is not enough
      }
      if (b.online) tx(() => { for (const id of a.userIds) run('INSERT INTO messages (from_id,to_id,subject,body) VALUES (?,?,?,?)', req.user.id, id, subject, body); online = a.userIds.length; });
      audit(req.user.id, 'message_sent', `online ${online} sms ${sms ? sms.sent : 0}`, req.ip);
      return { online, sms };
    }));

    // ================================================================== ASSIGNMENTS, HOMEWORK, QUIZZES, LIVE TESTS
    const KINDS = ['assignment', 'homework', 'quiz', 'test'];
    const parseQ = (s) => { try { return JSON.parse(s || '[]'); } catch { return []; } };
    const cleanQuestions = (arr) => {
      if (!Array.isArray(arr)) return [];
      return arr.slice(0, 100).map((x, i) => {
        const type = ['mcq', 'tf', 'short', 'essay'].includes(x.type) ? x.type : bad(`Question ${i + 1}: choose a type.`), marks = Number(x.marks) > 0 ? Number(x.marks) : 1, qt = text(x.q, 500); if (!qt) bad(`Question ${i + 1} is empty.`);
        const o = { type, q: qt, marks };
        if (type === 'mcq') { o.options = (x.options || []).map((v) => text(v, 200)).filter(Boolean).slice(0, 8); if (o.options.length < 2) bad(`Question ${i + 1} needs at least 2 options.`); o.answer = Number(x.answer); if (!(o.answer >= 0 && o.answer < o.options.length)) bad(`Question ${i + 1}: mark the correct option.`); }
        if (type === 'tf') { o.answer = x.answer === true || x.answer === 'true' ? 'true' : 'false'; }
        if (type === 'short') { o.answer = (Array.isArray(x.answer) ? x.answer : String(x.answer || '').split('|')).map((v) => text(v, 100).toLowerCase()).filter(Boolean); if (!o.answer.length) bad(`Question ${i + 1}: enter the accepted answer(s).`); }
        return o;
      });
    };
    // marks earned for one auto-marked question (essays are marked by the teacher)
    const markQ = (x, v) => (x.type === 'mcq' && v !== undefined && v !== null && v !== '' && Number(v) === x.answer) || (x.type === 'tf' && String(v) === x.answer) || (x.type === 'short' && typeof v === 'string' && x.answer.includes(v.trim().toLowerCase())) ? x.marks : 0;
    const publicQ = (qs) => qs.map((x, i) => ({ i, type: x.type, q: x.q, marks: x.marks, options: x.options }));
    const classOfStudent = (id) => (q1('SELECT class_id FROM students WHERE id=?', id) || {}).class_id;
    const taskVisible = (u, t) => isStaff(u) ? (u.role === 'admin' || t.teacher_id === u.id || teacherClassIds(u).includes(t.class_id)) : childIds(u).some((sid) => classOfStudent(sid) === t.class_id);
    const taskOwner = (u, t) => u.role === 'admin' || t.teacher_id === u.id;
    const totalOf = (t) => { const qs = parseQ(t.questions); return qs.length ? qs.reduce((a, x) => a + x.marks, 0) : t.total_marks; };
    const state = (t) => { const n = Date.now(), o = toMs(t.open_at), d = toMs(t.due_at); return Number.isFinite(o) && n < o ? 'upcoming' : Number.isFinite(d) && n > d ? 'closed' : 'open'; };
    const shape = (t) => { const o = { ...t, questions: undefined, question_count: parseQ(t.questions).length, total: totalOf(t), state: state(t), subject_name: (q1('SELECT name FROM subjects WHERE id=?', t.subject_id) || {}).name, class_name: (q1('SELECT name FROM classes WHERE id=?', t.class_id) || {}).name, teacher_name: (q1('SELECT name FROM users WHERE id=?', t.teacher_id) || {}).name, att_name: (q1('SELECT name FROM task_files WHERE task_id=?', t.id) || {}).name || null }; return o; };
    const bestOf = (subs) => subs.filter((s) => s.status !== 'started').sort((a, b) => ((b.released ? b.score : b.auto_score) ?? -1) - ((a.released ? a.score : a.auto_score) ?? -1))[0] || null;
    const bestByScore = (subs) => subs.filter((s) => s.status !== 'started' && s.score !== null).sort((a, b) => b.score - a.score)[0] || null;

    api.get('/tasks', wrap((req) => {
      const u = req.user; let rows;
      if (isStaff(u)) { rows = q('SELECT * FROM tasks ORDER BY due_at DESC, id DESC LIMIT 300').filter((t) => taskVisible(u, t)); }
      else if (['student', 'parent'].includes(u.role)) { const cls = [...new Set(childIds(u).map(classOfStudent).filter(Boolean))]; rows = cls.length ? q(`SELECT * FROM tasks WHERE class_id IN (${cls.map(() => '?').join(',')}) ORDER BY due_at DESC, id DESC LIMIT 300`, ...cls) : []; }
      else bad('Not allowed.', 403);
      return rows.map((t) => {
        const o = shape(t);
        if (isStaff(u)) { const s = q('SELECT status, COUNT(*) AS n FROM task_subs WHERE task_id=? GROUP BY status', t.id); o.submitted = s.filter((x) => x.status !== 'started').reduce((a, x) => a + x.n, 0); o.pupils = q1("SELECT COUNT(*) AS n FROM students WHERE class_id=? AND status='Active'", t.class_id).n; }
        else { o.mine = childIds(u).filter((sid) => classOfStudent(sid) === t.class_id).map((sid) => { const subs = q('SELECT id, task_id, student_id, attempt, started_at, submitted_at, answers, body, file_name, auto_score, score, feedback, status, released, late, plag_pct, plag_with FROM task_subs WHERE task_id=? AND student_id=?', t.id, sid), b = bestOf(subs), nm = q1('SELECT name FROM students WHERE id=?', sid).name;
          return { student_id: sid, name: nm, attempts_used: subs.filter((s) => s.status !== 'started').length, status: b ? (b.released ? 'Graded' : b.status === 'graded' ? 'Auto-marked (provisional)' : 'Submitted (awaiting marking)') : 'Not submitted', score: b ? (b.released ? b.score : b.auto_score) : null, final: !!(b && b.released), feedback: b && b.released ? b.feedback : null, late: b ? !!b.late : false }; }); }
        return o;
      });
    }));
    api.post('/tasks', STAFF, wrap((req) => {
      const b = req.body, kind = KINDS.includes(b.kind) ? b.kind : bad('Choose a type.'), title = text(b.title, 160); if (!title) bad('Enter a title.');
      const cid = +b.class_id; if (!q1('SELECT id FROM classes WHERE id=?', cid)) bad('Choose a class.');
      if (req.user.role === 'teacher' && !teacherClassIds(req.user).includes(cid)) bad('You are not assigned to this class.', 403);
      const qs = cleanQuestions(b.questions || []);
      if (['quiz', 'test'].includes(kind) && !qs.length) bad('Add at least one question to a quiz or test.');
      if (!b.due_at || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(b.due_at)) bad('Set the due date and time.');
      if (b.open_at && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(b.open_at)) bad('The opening date and time is not valid.');
      if (b.open_at && b.open_at >= b.due_at) bad('The due time must be after the opening time.');
      const att = Math.min(Math.max(parseInt(b.max_attempts, 10) || 1, 1), 20), tm = qs.length ? qs.reduce((a, x) => a + x.marks, 0) : Number(b.total_marks) || 10;
      const S = settings();
      const id = +run('INSERT INTO tasks (kind,title,instructions,class_id,subject_id,teacher_id,open_at,due_at,max_attempts,total_marks,duration_min,allow_late,questions,term,year,show_answers) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        kind, title, text(b.instructions, 3000), cid, b.subject_id ? +b.subject_id : null, req.user.id, b.open_at || null, b.due_at, att, tm, b.duration_min ? Math.min(+b.duration_min, 300) : null, b.allow_late ? 1 : 0, JSON.stringify(qs), S.term, S.year, b.show_answers === false || b.show_answers === 0 ? 0 : 1).lastInsertRowid;
      audit(req.user.id, 'task_created', `${kind} ${title}`, req.ip); return { id };
    }));
    api.delete('/tasks/:id', STAFF, wrap((req) => { const t = q1('SELECT * FROM tasks WHERE id=?', +req.params.id); if (!t) bad('Not found.', 404); if (!taskOwner(req.user, t)) bad('This belongs to another teacher.', 403); run('DELETE FROM tasks WHERE id=?', t.id); return { ok: true }; }));
    api.get('/tasks/:id', wrap((req) => {
      const t = q1('SELECT * FROM tasks WHERE id=?', +req.params.id); if (!t || !taskVisible(req.user, t)) bad('Not found.', 404);
      const o = shape(t); if (isStaff(req.user)) o.questions = parseQ(t.questions); return o;
    }));
    // The student's current attempt (creating it if allowed) - never reveals the answers
    function startAttempt(t, sid) {
      if (state(t) === 'upcoming') bad('This has not opened yet. It opens ' + t.open_at.replace('T', ' ') + '.', 403);
      if (state(t) === 'closed' && !t.allow_late) bad('This is closed. The due time has passed.', 403);
      const subs = q('SELECT id, task_id, student_id, attempt, started_at, submitted_at, answers, body, file_name, auto_score, score, feedback, status, released, late, plag_pct, plag_with FROM task_subs WHERE task_id=? AND student_id=? ORDER BY attempt', t.id, sid);
      const open = subs.find((s) => s.status === 'started'); if (open) return open;
      const done = subs.filter((s) => s.status !== 'started').length; if (done >= t.max_attempts) bad(`You have used all ${t.max_attempts} attempt(s).`, 403);
      const id = +run('INSERT INTO task_subs (task_id,student_id,attempt,started_at) VALUES (?,?,?,?)', t.id, sid, (subs.length ? Math.max(...subs.map((s) => s.attempt)) : 0) + 1, new Date().toISOString()).lastInsertRowid;
      return q1('SELECT * FROM task_subs WHERE id=?', id);
    }
    const deadline = (t, s) => { const lim = t.duration_min ? Date.parse(s.started_at) + t.duration_min * 60000 : Infinity, d = toMs(t.due_at); return t.allow_late ? lim : Math.min(d, lim); };
    api.post('/tasks/:id/start', wrap((req) => {
      if (req.user.role !== 'student') bad('Only students can take a task.', 403);
      const t = q1('SELECT * FROM tasks WHERE id=?', +req.params.id); if (!t || !taskVisible(req.user, t)) bad('Not found.', 404);
      const s = tx(() => startAttempt(t, req.user.student_id));
      return { attempt: s.attempt, started_at: s.started_at, ends_at: Number.isFinite(deadline(t, s)) ? new Date(deadline(t, s)).toISOString() : null, questions: publicQ(parseQ(t.questions)), body: s.body || '', answers: (() => { try { return JSON.parse(s.answers || '{}'); } catch { return {}; } })(), file_name: s.file_name || null, instructions: t.instructions };
    }));
    api.post('/tasks/:id/upload', rawFile(8), wrap((req) => {
      if (req.user.role !== 'student') bad('Only students can submit work.', 403);
      const t = q1('SELECT * FROM tasks WHERE id=?', +req.params.id); if (!t || !taskVisible(req.user, t)) bad('Not found.', 404);
      if (!Buffer.isBuffer(req.body) || !magic(req.body)) bad('Upload a PDF, Word, PowerPoint, Excel or picture file (up to 8 MB).');
      const s = tx(() => startAttempt(t, req.user.student_id));
      if (Date.now() > deadline(t, s) + 30000) bad('Time is up for this attempt.', 403);
      run('UPDATE task_subs SET file_name=?, file_data=? WHERE id=?', fname(req), req.body, s.id); return { ok: true, file_name: fname(req) };
    }));
    api.post('/tasks/:id/submit', wrap((req) => {
      if (req.user.role !== 'student') bad('Only students can submit work.', 403);
      const t = q1('SELECT * FROM tasks WHERE id=?', +req.params.id); if (!t || !taskVisible(req.user, t)) bad('Not found.', 404);
      const sid = req.user.student_id, cur = tx(() => startAttempt(t, sid)), nowMs = Date.now(), qs = parseQ(t.questions), a = req.body.answers || {};
      const dl = deadline(t, cur); if (nowMs > dl + 30000) bad('Time is up. This attempt can no longer be submitted.', 403);
      const late = nowMs > toMs(t.due_at) ? 1 : 0, body = text(req.body.body, 20000);
      if (!qs.length && !body && !cur.file_name) bad('Type your answer or attach a file before submitting.');
      let auto = 0, manual = false;
      qs.forEach((x, i) => { if (x.type === 'essay') manual = true; else auto += markQ(x, a[i]); });
      const cleanA = {}; qs.forEach((x, i) => { if (a[i] !== undefined) cleanA[i] = typeof a[i] === 'string' ? text(a[i], 5000) : a[i]; });
      const needsManual = manual || !qs.length;
      const sub = { id: cur.id, student_id: sid, answers: JSON.stringify(cleanA), body };
      const pl = plagiarism(sub);
      run('UPDATE task_subs SET submitted_at=?, answers=?, body=?, auto_score=?, score=?, status=?, late=?, plag_pct=?, plag_with=? WHERE id=?', new Date().toISOString(), sub.answers, body, qs.length ? auto : null, qs.length ? auto : null, needsManual ? 'submitted' : 'graded', late, pl.pct, pl.with, cur.id);
      const total = totalOf(t);
      return { ok: true, instant: qs.length ? { score: auto, out_of: total, percent: Math.round(auto / total * 1000) / 10, grade: gradeOf(auto / total * 100), pending_manual: manual, provisional: true } : null, late: !!late, attempts_left: t.max_attempts - q1("SELECT COUNT(*) AS n FROM task_subs WHERE task_id=? AND student_id=? AND status<>'started'", t.id, sid).n };
    }));
    api.get('/tasks/:id/submissions', STAFF, wrap((req) => {
      const t = q1('SELECT * FROM tasks WHERE id=?', +req.params.id); if (!t || !taskVisible(req.user, t)) bad('Not found.', 404);
      const total = totalOf(t), qs = parseQ(t.questions);
      return { task: { ...shape(t), questions: qs }, total, rows: q("SELECT ss.id,ss.student_id,ss.attempt,ss.submitted_at,ss.auto_score,ss.score,ss.feedback,ss.status,ss.released,ss.late,ss.plag_pct,ss.plag_with,ss.file_name,ss.body,ss.answers,st.name,st.code FROM task_subs ss JOIN students st ON st.id=ss.student_id WHERE ss.task_id=? AND ss.status<>'started' ORDER BY st.name, ss.attempt", t.id)
        .map((r) => ({ ...r, plag_level: plagLevel(r.plag_pct), grade: r.score !== null ? gradeOf(r.score / total * 100) : '', answers: (() => { try { return JSON.parse(r.answers || '{}'); } catch { return {}; } })(), has_file: !!r.file_name })),
        missing: q("SELECT s.id,s.name FROM students s WHERE s.class_id=? AND s.status='Active' AND NOT EXISTS (SELECT 1 FROM task_subs x WHERE x.task_id=? AND x.student_id=s.id AND x.status<>'started') ORDER BY s.name", t.class_id, t.id) };
    }));
    api.put('/submissions/:id', STAFF, wrap((req) => {
      const s = q1('SELECT * FROM task_subs WHERE id=?', +req.params.id); if (!s) bad('Not found.', 404);
      const t = q1('SELECT * FROM tasks WHERE id=?', s.task_id); if (!taskOwner(req.user, t)) bad('This belongs to another teacher.', 403);
      const sc = Number(req.body.score), total = totalOf(t); if (!(sc >= 0 && sc <= total)) bad(`The mark must be between 0 and ${total}.`);
      run("UPDATE task_subs SET score=?, feedback=?, status='graded' WHERE id=?", sc, text(req.body.feedback, 1000), s.id); audit(req.user.id, 'submission_graded', `#${s.id} ${sc}`, req.ip); return { ok: true };
    }));
    api.post('/tasks/:id/release', STAFF, wrap((req) => {
      const t = q1('SELECT * FROM tasks WHERE id=?', +req.params.id); if (!t) bad('Not found.', 404); if (!taskOwner(req.user, t)) bad('This belongs to another teacher.', 403);
      const on = req.body.release === false ? 0 : 1;
      if (on) { const pending = q1("SELECT COUNT(DISTINCT student_id) AS n FROM task_subs x WHERE task_id=? AND status='submitted' AND NOT EXISTS (SELECT 1 FROM task_subs y WHERE y.task_id=x.task_id AND y.student_id=x.student_id AND y.status='graded')", t.id).n; if (pending && !req.body.force) bad(`${pending} submission(s) are still waiting to be marked. Mark them first, or release anyway.`); }
      tx(() => { run('UPDATE tasks SET released=? WHERE id=?', on, t.id); run("UPDATE task_subs SET released=? WHERE task_id=? AND status<>'started'", on, t.id); });
      audit(req.user.id, on ? 'task_released' : 'task_withdrawn', t.title, req.ip); return { ok: true, released: !!on };
    }));
    api.post('/submissions/:id/recheck', STAFF, wrap((req) => {
      const s = q1('SELECT * FROM task_subs WHERE id=?', +req.params.id); if (!s) bad('Not found.', 404);
      const t = q1('SELECT * FROM tasks WHERE id=?', s.task_id); if (!taskOwner(req.user, t)) bad('This belongs to another teacher.', 403);
      const pl = plagiarism(s); run('UPDATE task_subs SET plag_pct=?, plag_with=? WHERE id=?', pl.pct, pl.with, s.id); return { pct: pl.pct, with: pl.with, level: plagLevel(pl.pct) };
    }));
    api.get('/submissions/:id/file', wrap((req, res) => {
      const s = q1('SELECT * FROM task_subs WHERE id=?', +req.params.id); if (!s || !s.file_data) bad('No file.', 404);
      const t = q1('SELECT * FROM tasks WHERE id=?', s.task_id), mine = req.user.role === 'student' && req.user.student_id === s.student_id;
      if (!mine && !(isStaff(req.user) && taskVisible(req.user, t))) bad('Not allowed.', 403);
      sendFile(res, s.file_name || 'work', s.file_data, false);
    }));
    // ---- Worksheet: the teacher attaches a document (PDF / Word / PowerPoint / Excel / picture) for students to download, complete and send back
    api.post('/tasks/:id/attachment', STAFF, rawFile(8), wrap((req) => {
      const t = q1('SELECT * FROM tasks WHERE id=?', +req.params.id); if (!t) bad('Not found.', 404); if (!taskOwner(req.user, t)) bad('This belongs to another teacher.', 403);
      if (!Buffer.isBuffer(req.body) || !magic(req.body)) bad('Upload a PDF, Word, PowerPoint, Excel or picture file (up to 8 MB).');
      run('INSERT INTO task_files (task_id,name,size,data) VALUES (?,?,?,?) ON CONFLICT(task_id) DO UPDATE SET name=excluded.name,size=excluded.size,data=excluded.data', t.id, fname(req), req.body.length, req.body);
      audit(req.user.id, 'task_worksheet', t.title, req.ip); return { ok: true, name: fname(req) };
    }));
    api.delete('/tasks/:id/attachment', STAFF, wrap((req) => { const t = q1('SELECT * FROM tasks WHERE id=?', +req.params.id); if (!t) bad('Not found.', 404); if (!taskOwner(req.user, t)) bad('This belongs to another teacher.', 403); run('DELETE FROM task_files WHERE task_id=?', t.id); return { ok: true }; }));
    api.get('/tasks/:id/attachment', wrap((req, res) => {
      const t = q1('SELECT * FROM tasks WHERE id=?', +req.params.id); if (!t || !taskVisible(req.user, t)) bad('Not found.', 404);
      if (!isStaff(req.user) && state(t) === 'upcoming') bad('This has not opened yet.', 403);
      const f = q1('SELECT * FROM task_files WHERE task_id=?', t.id); if (!f) bad('No worksheet was attached.', 404);
      sendFile(res, f.name, f.data, false);
    }));
    // ---- Teacher sends a marked / corrected document back to the student (shown to the student only once released)
    api.post('/submissions/:id/feedback-file', STAFF, rawFile(8), wrap((req) => {
      const s = q1('SELECT * FROM task_subs WHERE id=?', +req.params.id); if (!s) bad('Not found.', 404);
      const t = q1('SELECT * FROM tasks WHERE id=?', s.task_id); if (!taskOwner(req.user, t)) bad('This belongs to another teacher.', 403);
      if (!Buffer.isBuffer(req.body) || !magic(req.body)) bad('Upload a PDF, Word, PowerPoint, Excel or picture file (up to 8 MB).');
      run('INSERT INTO sub_files (sub_id,name,size,data) VALUES (?,?,?,?) ON CONFLICT(sub_id) DO UPDATE SET name=excluded.name,size=excluded.size,data=excluded.data', s.id, fname(req), req.body.length, req.body);
      audit(req.user.id, 'marked_file_returned', `#${s.id}`, req.ip); return { ok: true, name: fname(req) };
    }));
    api.get('/submissions/:id/feedback-file', wrap((req, res) => {
      const s = q1('SELECT * FROM task_subs WHERE id=?', +req.params.id); if (!s) bad('Not found.', 404);
      const t = q1('SELECT * FROM tasks WHERE id=?', s.task_id), f = q1('SELECT * FROM sub_files WHERE sub_id=?', s.id); if (!f) bad('No file was returned.', 404);
      const own = (['student', 'parent'].includes(req.user.role)) && childIds(req.user).includes(s.student_id) && s.released;
      if (!own && !(isStaff(req.user) && taskVisible(req.user, t))) bad('Not allowed.', 403);
      sendFile(res, f.name, f.data, false);
    }));
    // ---- Review after release: the student's answers beside the correct answers, with the teacher's score and comments
    api.get('/tasks/:id/review', wrap((req) => {
      const t = q1('SELECT * FROM tasks WHERE id=?', +req.params.id); if (!t || !taskVisible(req.user, t)) bad('Not found.', 404);
      if (!['student', 'parent'].includes(req.user.role)) bad('Teachers can open each submission from the submissions list.', 403);
      const mine = childIds(req.user), sid = req.user.role === 'student' ? req.user.student_id : (+req.query.student_id || mine[0]);
      if (!mine.includes(sid)) bad('Not allowed.', 403);
      const subs = q("SELECT id, task_id, student_id, attempt, started_at, submitted_at, answers, body, file_name, auto_score, score, feedback, status, released, late, plag_pct, plag_with FROM task_subs WHERE task_id=? AND student_id=? AND released=1 AND status<>'started'", t.id, sid), b = bestByScore(subs);
      if (!b) bad('The marked work has not been released yet.', 404);
      const qs = parseQ(t.questions); let a = {}; try { a = JSON.parse(b.answers || '{}'); } catch {}
      const show = !!t.show_answers, total = totalOf(t);
      return { title: t.title, kind: t.kind, total, score: b.score, grade: b.score !== null ? gradeOf(b.score / total * 100) : '', feedback: b.feedback || '', attempt: b.attempt, show_answers: show, body: b.body || '', file_name: b.file_name || null,
        has_marked_file: !!q1('SELECT 1 AS x FROM sub_files WHERE sub_id=?', b.id), sub_id: b.id,
        items: qs.map((x, i) => { const v = a[i]; const got = x.type === 'essay' ? null : markQ(x, v);
          return { q: x.q, type: x.type, marks: x.marks, options: x.options, your: v === undefined ? null : v, got, correct: show ? (x.type === 'mcq' ? x.options[x.answer] : x.type === 'short' ? x.answer.join(' / ') : x.type === 'essay' ? null : x.answer) : undefined }; }) };
    }));
    // Gradebook: released scores per student for a class (and optional subject)
    api.get('/gradebook', wrap((req) => {
      const u = req.user; let cid = +req.query.class_id, sids;
      if (isStaff(u)) { if (!cid) bad('Choose a class.'); if (u.role === 'teacher' && !teacherClassIds(u).includes(cid)) bad('You are not assigned to this class.', 403); sids = q("SELECT id FROM students WHERE class_id=? AND status='Active'", cid).map((r) => r.id); }
      else if (['student', 'parent'].includes(u.role)) { sids = childIds(u); if (cid) sids = sids.filter((id) => classOfStudent(id) === cid); if (!sids.length) return { tasks: [], rows: [] }; cid = classOfStudent(sids[0]); }
      else bad('Not allowed.', 403);
      let tasks = q(isStaff(u) ? 'SELECT * FROM tasks WHERE class_id=? ORDER BY due_at' : 'SELECT * FROM tasks WHERE class_id=? AND released=1 ORDER BY due_at', cid); if (req.query.subject_id) tasks = tasks.filter((t) => t.subject_id === +req.query.subject_id);
      const rows = sids.map((id) => { const st = q1('SELECT id,name,code FROM students WHERE id=?', id); let sum = 0, tot = 0;
        const cells = tasks.map((t) => { const b = bestByScore(q('SELECT id, task_id, student_id, attempt, started_at, submitted_at, answers, body, file_name, auto_score, score, feedback, status, released, late, plag_pct, plag_with FROM task_subs WHERE task_id=? AND student_id=? AND status<>\'started\' AND (released=1 OR ?=1)', t.id, id, isStaff(u) ? 1 : 0)), total = totalOf(t); if (b && t.released) { sum += b.score; tot += total; } return b ? { released: !!t.released, score: b.score, total, pct: Math.round(b.score / total * 1000) / 10, grade: gradeOf(b.score / total * 100) } : null; });
        return { student_id: id, name: st.name, code: st.code, cells, percent: tot ? Math.round(sum / tot * 1000) / 10 : null, grade: tot ? gradeOf(sum / tot * 100) : '' }; });
      return { tasks: tasks.map((t) => ({ id: t.id, title: t.title, kind: t.kind, released: !!t.released, total: totalOf(t), subject_name: (q1('SELECT name FROM subjects WHERE id=?', t.subject_id) || {}).name })), rows };
    }));

    // ================================================================== ONLINE RESOURCES (slides, notes)
    const resVisible = (u, r) => isStaff(u) || !r.class_id || childIds(u).some((sid) => classOfStudent(sid) === r.class_id);
    api.get('/resources', wrap((req) => {
      const u = req.user; if (!['admin', 'teacher', 'student', 'parent'].includes(u.role)) bad('Not allowed.', 403);
      return q('SELECT id,title,description,class_id,subject_id,link,file_name,size,teacher_id,created FROM resources ORDER BY id DESC LIMIT 400').filter((r) => resVisible(u, r)).map((r) => ({ ...r, class_name: (q1('SELECT name FROM classes WHERE id=?', r.class_id) || {}).name || 'All classes', subject_name: (q1('SELECT name FROM subjects WHERE id=?', r.subject_id) || {}).name || '', teacher_name: (q1('SELECT name FROM users WHERE id=?', r.teacher_id) || {}).name || '', mine: r.teacher_id === u.id }));
    }));
    api.post('/resources', rawFile(20), wrap((req) => {
      if (!isStaff(req.user)) bad('Only teachers and the administrator can upload.', 403);
      const title = text(req.query.title, 160); if (!title) bad('Enter a title.');
      const cid = req.query.class_id ? +req.query.class_id : null; if (cid && req.user.role === 'teacher' && !teacherClassIds(req.user).includes(cid)) bad('You are not assigned to this class.', 403);
      const link = text(req.query.link, 300); let file = null;
      if (link && !/^https?:\/\//i.test(link)) bad('The link must start with http:// or https://');
      if (Buffer.isBuffer(req.body) && req.body.length) { if (!magic(req.body)) bad('Upload a PDF, PowerPoint, Word, Excel, picture or MP4 file.'); file = req.body; }
      if (!file && !link) bad('Attach a file or paste a link.');
      const id = +run('INSERT INTO resources (title,description,class_id,subject_id,link,file_name,size,data,teacher_id) VALUES (?,?,?,?,?,?,?,?,?)', title, text(req.query.description, 400), cid, req.query.subject_id ? +req.query.subject_id : null, link || null, file ? fname(req) : null, file ? file.length : null, file, req.user.id).lastInsertRowid;
      return { id };
    }));
    api.delete('/resources/:id', wrap((req) => { const r = q1('SELECT teacher_id FROM resources WHERE id=?', +req.params.id); if (!r) bad('Not found.', 404); if (req.user.role !== 'admin' && r.teacher_id !== req.user.id) bad('This belongs to another teacher.', 403); run('DELETE FROM resources WHERE id=?', +req.params.id); return { ok: true }; }));
    api.get('/resources/:id/file', wrap((req, res) => {
      const r = q1('SELECT * FROM resources WHERE id=?', +req.params.id); if (!r || !r.data || !resVisible(req.user, r)) bad('Not found.', 404);
      sendFile(res, r.file_name || 'file', r.data, false);
    }));
  }
  return { mount, remarksFor, bank };
};
