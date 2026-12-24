'use strict';
// School types (Basic, Senior High, International, Combined): one-click setup presets, student profiles (house, boarding, programme, curriculum),
// conduct & remarks for the report card, houses & boarding, and exeat / leave requests.
module.exports = function init() {
  const D = require('./db'), GR = require('./grading');
  const { db, q, q1, run, tx, settings, setSetting } = D;

  db.exec(`
CREATE TABLE IF NOT EXISTS student_ext (student_id INTEGER PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE, residence TEXT DEFAULT 'Day', house TEXT, programme TEXT, track TEXT, placement_no TEXT,
  nationality TEXT, religion TEXT, medical TEXT, level TEXT, updated TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS conduct (student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE, term TEXT NOT NULL, year TEXT NOT NULL, conduct TEXT, attitude TEXT, interest TEXT, punctuality TEXT, remark TEXT,
  by_id INTEGER, updated TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (student_id, term, year));
CREATE TABLE IF NOT EXISTS exeat (id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE, kind TEXT DEFAULT 'Exeat', date_out TEXT, date_back TEXT, reason TEXT,
  status TEXT DEFAULT 'Pending', requested_by INTEGER, decided_by INTEGER, decided_on TEXT, returned_on TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
`);

  const TYPES = ['basic', 'shs', 'international', 'combined', 'university'];
  const RATINGS = ['Excellent', 'Very Good', 'Good', 'Fair', 'Needs Improvement'];
  const PROGRAMMES = ['General Arts', 'General Science', 'Business', 'Visual Arts', 'Home Economics', 'Agricultural Science', 'Technical'];
  const range = (a, b, f) => Array.from({ length: b - a + 1 }, (_, i) => f(a + i));
  const SHORT = { 'General Arts': 'Arts', 'General Science': 'Science', Business: 'Business', 'Visual Arts': 'Visual Arts', 'Home Economics': 'Home Econ', 'Agricultural Science': 'Agric', Technical: 'Technical' };
  const PRESETS = {
    basic: {
      label: 'Basic school (Creche to JHS)',
      classes: ['Creche', 'Nursery 1', 'Nursery 2', 'KG 1', 'KG 2', ...range(1, 6, (n) => 'Basic ' + n), 'JHS 1', 'JHS 2', 'JHS 3'],
      subjects: ['English Language', 'Mathematics', 'Integrated Science', 'Social Studies', 'Our World Our People', 'Religious & Moral Education', 'Creative Arts', 'Computing', 'Ghanaian Language', 'French', 'Physical Education', 'Career Technology'],
      grades: [[0, 'B', 'Beginning'], [40, 'D', 'Developing'], [54, 'AP', 'Approaching Proficiency'], [68, 'P', 'Proficient'], [80, 'HP', 'Highly Proficient']],
      boarding: false,
    },
    shs: {
      label: 'Senior High School (WASSCE)',
      classes: PROGRAMMES.slice(0, 6).flatMap((p) => range(1, 3, (n) => `SHS ${n} ${SHORT[p]}`)),
      subjects: ['English Language', 'Core Mathematics', 'Integrated Science', 'Social Studies', 'Physics', 'Chemistry', 'Biology', 'Elective Mathematics', 'Economics', 'Geography', 'History', 'Government', 'Literature in English', 'Financial Accounting', 'Cost Accounting', 'Business Management', 'Elective ICT', 'French', 'Ghanaian Language', 'Christian Religious Studies', 'Physical Education', 'Graphic Design', 'Picture Making', 'Food and Nutrition', 'Management in Living', 'General Agriculture', 'Animal Husbandry'],
      grades: [[0, 'F9', 'Fail'], [35, 'E8', 'Pass'], [40, 'D7', 'Pass'], [45, 'C6', 'Credit'], [50, 'C5', 'Credit'], [55, 'C4', 'Credit'], [60, 'B3', 'Good'], [70, 'B2', 'Very Good'], [80, 'A1', 'Excellent']],
      boarding: true,
    },
    international: {
      label: 'International school (Cambridge / British style)',
      classes: ['Nursery', 'Reception', ...range(1, 13, (n) => 'Year ' + n)],
      subjects: ['English Language', 'Mathematics', 'Science', 'Biology', 'Chemistry', 'Physics', 'Computer Science', 'Business Studies', 'Economics', 'History', 'Geography', 'French', 'Art & Design', 'Physical Education', 'Global Perspectives', 'Literature in English'],
      grades: [[0, 'U', 'Ungraded'], [20, 'G', 'Pass'], [30, 'F', 'Pass'], [40, 'E', 'Pass'], [50, 'D', 'Satisfactory'], [60, 'C', 'Good'], [70, 'B', 'Very Good'], [80, 'A', 'Excellent'], [90, 'A*', 'Outstanding']],
      boarding: true,
    },
  };
  PRESETS.university = { label: 'University / tertiary (credit hours, GPA)', classes: range(1, 4, (n) => `Level ${n}00`), subjects: ['General Studies', 'Communication Skills', 'Introduction to Computing', 'Research Methods'],
    grades: [[0, 'F', 'Fail'], [50, 'D', 'Pass'], [55, 'D+', 'Pass'], [60, 'C', 'Good'], [65, 'C+', 'Good'], [70, 'B', 'Very Good'], [75, 'B+', 'Very Good'], [80, 'A', 'Excellent']], boarding: true };
  PRESETS.combined = { label: 'Combined (Basic + Senior High)', classes: [...PRESETS.basic.classes, 'SHS 1', 'SHS 2', 'SHS 3'], subjects: [...new Set([...PRESETS.basic.subjects, ...PRESETS.shs.subjects])], grades: PRESETS.basic.grades, boarding: true };

  const cfg = () => { const S = settings(); return { type: S.school_type || 'basic', curriculum: GR.ALIAS[S.curriculum] || S.curriculum || '', grading_system: S.grading_system || '', catalog: GR.catalog(), boarding: S.boarding === undefined ? false : !!S.boarding, houses: S.houses || [], programmes: PROGRAMMES, ratings: RATINGS }; };

  function mount(api, X) {
    const { bad, wrap, text, need, canSeeStudent, teacherClassIds, audit } = X;
    const ADM = need('admin'), STAFF = need('admin', 'teacher');
    const S = () => settings();
    const pick = (v, list, label) => { if (v === undefined || v === null || v === '') return null; if (!list.includes(v)) bad(label + ' is not valid.'); return v; };

    api.get('/schooltype', wrap(() => ({ ...cfg(), presets: Object.fromEntries(Object.entries(PRESETS).map(([k, v]) => [k, { label: v.label, classes: v.classes.length, subjects: v.subjects.length }])) })));
    api.put('/schooltype', ADM, wrap((req) => {
      const b = req.body;
      if (b.type !== undefined) { if (!TYPES.includes(b.type)) bad('Choose a valid school type.'); setSetting('school_type', b.type); }
      if (b.curriculum !== undefined) { const c = GR.ALIAS[text(b.curriculum, 80)] || text(b.curriculum, 80); if (c && !GR.CURRICULA[c]) bad('Choose a curriculum from the list.'); setSetting('curriculum', c); }
      if (b.grading_system) { // choose a grading system of the chosen curriculum; it replaces the scale used on marks and report cards
        const cur = GR.CURRICULA[text(b.curriculum !== undefined ? b.curriculum : (settings().curriculum || ''), 80)] || GR.CURRICULA[''], id = String(b.grading_system);
        if (!GR.SYSTEMS[id] || !cur.systems.includes(id)) bad('That grading system does not belong to the chosen curriculum.');
        setSetting('grades', GR.SYSTEMS[id].bands.map((x) => [...x])); setSetting('grading_system', id);
      }
      if (b.boarding !== undefined) setSetting('boarding', b.boarding ? 1 : 0);
      if (b.houses !== undefined) {
        const h = [...new Set((Array.isArray(b.houses) ? b.houses : String(b.houses).split(/[,\n]/)).map((x) => text(x, 40)).filter(Boolean))].slice(0, 20);
        setSetting('houses', h);
      }
      audit(req.user.id, 'school_type_changed', String(b.type || ''), req.ip);
      return cfg();
    }));
    // Adds the usual classes / subjects / grading for the school type. It only ever ADDS missing ones; nothing is deleted or renamed.
    api.post('/schooltype/apply', ADM, wrap((req) => {
      const b = req.body, type = b.type || cfg().type, P = PRESETS[type]; if (!P) bad('Choose a valid school type.');
      const out = { classes: 0, subjects: 0, grading: false };
      tx(() => {
        setSetting('school_type', type); setSetting('boarding', P.boarding ? 1 : 0);
        if (b.classes) for (const n of P.classes) out.classes += run('INSERT OR IGNORE INTO classes (name) VALUES (?)', n).changes;
        if (b.subjects) for (const n of P.subjects) out.subjects += run('INSERT OR IGNORE INTO subjects (name) VALUES (?)', n).changes;
        if (b.grading) { setSetting('grades', P.grades); out.grading = true; }
        if (type === 'shs' && !(S().houses || []).length) setSetting('houses', ['House 1', 'House 2', 'House 3', 'House 4']);
      });
      audit(req.user.id, 'school_type_applied', `${type} +${out.classes} classes +${out.subjects} subjects grading=${out.grading}`, req.ip);
      return { ...out, ...cfg() };
    }));

    // ---- student profiles
    const profile = (sid) => q1('SELECT s.id,s.name,s.code,s.class_id,c.name AS class_name, e.* FROM students s LEFT JOIN classes c ON c.id=s.class_id LEFT JOIN student_ext e ON e.student_id=s.id WHERE s.id=?', sid);
    api.get('/profiles', STAFF, wrap((req) => {
      const w = ["s.status='Active'"], p = [];
      if (req.user.role === 'teacher') { const ids = teacherClassIds(req.user); if (!ids.length) return []; w.push(`s.class_id IN (${ids.map(() => '?').join(',')})`); p.push(...ids); }
      if (req.query.class_id) { w.push('s.class_id=?'); p.push(+req.query.class_id); }
      if (req.query.residence) { w.push("COALESCE(e.residence,'Day')=?"); p.push(req.query.residence); }
      if (req.query.house) { w.push('e.house=?'); p.push(req.query.house); }
      return q(`SELECT s.id,s.name,s.code,s.class_id,c.name AS class_name, COALESCE(e.residence,'Day') AS residence, e.house,e.programme,e.track,e.placement_no,e.nationality,e.religion,e.medical,e.level
        FROM students s LEFT JOIN classes c ON c.id=s.class_id LEFT JOIN student_ext e ON e.student_id=s.id WHERE ${w.join(' AND ')} ORDER BY c.id, s.name`, ...p);
    }));
    api.get('/profiles/:id', wrap((req) => { if (!canSeeStudent(req.user, +req.params.id)) bad('You do not have access to this student.', 403); const r = profile(+req.params.id); if (!r) bad('Student not found.', 404); return r; }));
    api.put('/profiles/:id', ADM, wrap((req) => {
      const id = +req.params.id; if (!q1('SELECT id FROM students WHERE id=?', id)) bad('Student not found.', 404);
      const b = req.body, c = cfg();
      const residence = b.residence === undefined ? 'Day' : pick(b.residence, ['Day', 'Boarder'], 'Residence') || 'Day';
      const house = b.house ? text(b.house, 40) : null;
      if (house && c.houses.length && !c.houses.includes(house)) bad('That house is not on the school\'s house list.');
      const programme = b.programme ? text(b.programme, 60) : null;
      run(`INSERT INTO student_ext (student_id,residence,house,programme,track,placement_no,nationality,religion,medical,level,updated) VALUES (?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
        ON CONFLICT(student_id) DO UPDATE SET residence=excluded.residence,house=excluded.house,programme=excluded.programme,track=excluded.track,placement_no=excluded.placement_no,nationality=excluded.nationality,religion=excluded.religion,medical=excluded.medical,level=excluded.level,updated=CURRENT_TIMESTAMP`,
      id, residence, house, programme, b.track ? text(b.track, 20) : null, b.placement_no ? text(b.placement_no, 40) : null, b.nationality ? text(b.nationality, 60) : null, b.religion ? text(b.religion, 60) : null, b.medical ? text(b.medical, 400) : null, b.level ? text(b.level, 60) : null);
      audit(req.user.id, 'profile_saved', 'student ' + id, req.ip);
      return profile(id);
    }));

    // ---- boarding overview
    api.get('/boarding', STAFF, wrap((req) => {
      let rows = q(`SELECT s.id,s.name,s.code,c.name AS class_name, e.residence, e.house FROM students s LEFT JOIN classes c ON c.id=s.class_id JOIN student_ext e ON e.student_id=s.id WHERE s.status='Active' AND e.residence='Boarder' ORDER BY e.house, s.name`);
      if (req.user.role === 'teacher') { const ids = teacherClassIds(req.user); rows = rows.filter((r) => ids.includes(q1('SELECT class_id FROM students WHERE id=?', r.id).class_id)); }
      const total = q1("SELECT COUNT(*) AS n FROM students WHERE status='Active'").n;
      const houses = {}; for (const r of rows) { const h = r.house || 'No house'; houses[h] = (houses[h] || 0) + 1; }
      const day = q("SELECT e.house, COUNT(*) AS n FROM student_ext e JOIN students s ON s.id=e.student_id WHERE s.status='Active' AND e.house IS NOT NULL AND e.residence='Day' GROUP BY e.house");
      return { total_students: total, boarders: rows.length, houses: Object.entries(houses).map(([house, n]) => ({ house, boarders: n, day: (day.find((d) => d.house === house) || {}).n || 0 })), list: rows, configured_houses: cfg().houses };
    }));

    // (Report remarks are now in modules5 /remarks. The old conduct table is only read, so report cards of past terms still show their ratings.)

    // ---- exeat & leave
    const myStudentIds = (u) => (u.role === 'admin' ? null : u.role === 'teacher' ? q('SELECT id FROM students WHERE class_id IN (' + (teacherClassIds(u).concat([-1])).map(() => '?').join(',') + ')', ...teacherClassIds(u).concat([-1])).map((r) => r.id) : q('SELECT student_id AS id FROM parent_links WHERE user_id=?', u.id).map((r) => r.id));
    api.get('/my-boarders', need('admin', 'teacher', 'parent'), wrap((req) => {
      const ids = myStudentIds(req.user), rows = q("SELECT s.id,s.name,s.code FROM students s JOIN student_ext e ON e.student_id=s.id WHERE s.status='Active' AND e.residence='Boarder' ORDER BY s.name");
      return ids ? rows.filter((r) => ids.includes(r.id)) : rows;
    }));
    api.get('/exeat', need('admin', 'teacher', 'parent'), wrap((req) => {
      const rows = q('SELECT x.*, s.name AS student_name, s.code FROM exeat x JOIN students s ON s.id=x.student_id ORDER BY x.id DESC LIMIT 300');
      const ids = myStudentIds(req.user); return ids ? rows.filter((r) => ids.includes(r.student_id)) : rows;
    }));
    api.post('/exeat', need('admin', 'teacher', 'parent'), wrap((req) => {
      const b = req.body, sid = +b.student_id; if (!sid || !canSeeStudent(req.user, sid)) bad('Choose one of your students.', 403);
      if (!q1("SELECT 1 FROM student_ext WHERE student_id=? AND residence='Boarder'", sid)) bad('Only boarders need an exeat. Set the student\'s residence to Boarder in Student Profiles first.');
      const kind = pick(b.kind || 'Exeat', ['Exeat', 'Weekend leave', 'Medical leave', 'Vacation leave'], 'Type');
      if (!b.date_out || !/^\d{4}-\d{2}-\d{2}$/.test(b.date_out)) bad('Enter the date going out.');
      if (b.date_back && (!/^\d{4}-\d{2}-\d{2}$/.test(b.date_back) || b.date_back < b.date_out)) bad('The return date cannot be before the date going out.');
      const status = req.user.role === 'admin' ? 'Approved' : 'Pending';
      const r = run('INSERT INTO exeat (student_id,kind,date_out,date_back,reason,status,requested_by,decided_by,decided_on) VALUES (?,?,?,?,?,?,?,?,?)', sid, kind, b.date_out, b.date_back || null, text(b.reason, 300), status, req.user.id,
        status === 'Approved' ? req.user.id : null, status === 'Approved' ? new Date().toISOString().slice(0, 10) : null);
      audit(req.user.id, 'exeat_created', `student ${sid} ${kind}`, req.ip);
      return { id: Number(r.lastInsertRowid), status };
    }));
    api.put('/exeat/:id', ADM, wrap((req) => {
      const x = q1('SELECT * FROM exeat WHERE id=?', +req.params.id); if (!x) bad('Request not found.', 404);
      const st = pick(req.body.status, ['Approved', 'Rejected', 'Returned'], 'Decision'); if (!st) bad('Choose a decision.');
      if (st === 'Returned' && x.status !== 'Approved') bad('Only an approved exeat can be marked returned.');
      if (st !== 'Returned' && x.status === 'Returned') bad('This exeat is already closed.');
      run('UPDATE exeat SET status=?, decided_by=?, decided_on=?, returned_on=? WHERE id=?', st, req.user.id, new Date().toISOString().slice(0, 10), st === 'Returned' ? new Date().toISOString().slice(0, 10) : x.returned_on, x.id);
      audit(req.user.id, 'exeat_' + st.toLowerCase(), 'exeat ' + x.id, req.ip);
      return { ok: true };
    }));
  }
  return { mount, cfg, conductFor: (sid, term, year) => q1('SELECT conduct,attitude,interest,punctuality,remark FROM conduct WHERE student_id=? AND term=? AND year=?', sid, term, year) || null, profileFor: (sid) => q1('SELECT residence,house,programme,track,placement_no,level FROM student_ext WHERE student_id=?', sid) || null };
};
