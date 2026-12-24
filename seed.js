// Demo data: `npm run seed`. Creates sample classes, students, staff, parents, clubs, marks and fees.
// DO NOT run on a live school database. All demo accounts use the password Demo@1234
const D = require('./db');
const { q1, run, hashPw, settings } = D;
if (q1('SELECT id FROM students LIMIT 1')) { console.log('Database already has students. Seed cancelled.'); process.exit(1); }
const PW = hashPw('Demo@1234');
const S = settings();
const user = (u, n, r, sid) => +run('INSERT INTO users (username,name,role,pw,must_change,student_id) VALUES (?,?,?,?,0,?)', u, n, r, PW, sid).lastInsertRowid;
let adminId = (q1("SELECT id FROM users WHERE role='admin'") || {}).id;
if (!adminId) adminId = user('admin', 'Administrator', 'admin');
else run("UPDATE users SET pw=?, must_change=0 WHERE role='admin'", PW);
const classes = ['KG 1', 'KG 2', 'Primary 1', 'Primary 2', 'Primary 3', 'Primary 4', 'Primary 5', 'Primary 6', 'JHS 1', 'JHS 2', 'JHS 3'];
const cid = {}; classes.forEach((c, i) => { cid[c] = +run('INSERT INTO classes (name,fee) VALUES (?,?)', c, 400 + i * 30).lastInsertRowid; });
const subs = ['English Language', 'Mathematics', 'Integrated Science', 'Social Studies', 'Computing', 'Creative Arts'];
const sid = {}; subs.forEach((s) => { sid[s] = +run('INSERT INTO subjects (name) VALUES (?)', s).lastInsertRowid; });
const t1 = user('kboateng', 'Kofi Boateng', 'teacher'), t2 = user('aowusu', 'Abena Owusu', 'teacher'), t3 = user('yadjei', 'Yaw Adjei', 'teacher');
const bursar = user('bursar', 'Efua Bursar', 'bursar');
const fn = ['Kwame', 'Ama', 'Kofi', 'Abena', 'Yaw', 'Akosua', 'Kojo', 'Efua', 'Nana', 'Adwoa', 'Kwesi', 'Esi', 'Fiifi', 'Maame', 'Papa'];
const ln = ['Mensah', 'Owusu', 'Boateng', 'Asante', 'Adjei', 'Appiah', 'Quaye', 'Darko', 'Amoah', 'Ofori'];
const girls = ['Ama', 'Abena', 'Akosua', 'Efua', 'Adwoa', 'Esi', 'Maame'];
const students = [];
for (let i = 0; i < 30; i++) {
  const cl = i < 15 ? 'JHS 1' : 'JHS 2', name = `${fn[i % 15]} ${ln[(i * 3) % 10]}`;
  const id = +run("INSERT INTO students (name,gender,dob,class_id,guardian,contact,status,admitted) VALUES (?,?,?,?,?,?, 'Active','2024-09-08')", name,
    girls.includes(fn[i % 15]) ? 'Female' : 'Male', `201${i < 15 ? 2 : 1}-0${1 + (i % 9)}-1${i % 9}`, cid[cl], 'Parent of ' + name, '0244000' + String(100 + i)).lastInsertRowid;
  run('UPDATE students SET code=? WHERE id=?', S.prefix + String(id).padStart(6, '0'), id);
  students.push({ id, cl, name });
}
const asg = [];
for (const [t, cl, sub] of [[t1, 'JHS 1', 'Mathematics'], [t1, 'JHS 2', 'Mathematics'], [t2, 'JHS 1', 'English Language'], [t2, 'JHS 2', 'English Language'], [t3, 'JHS 1', 'Integrated Science'], [t3, 'JHS 2', 'Integrated Science']])
  asg.push({ t, cl, sub, id: +run('INSERT INTO assignments (teacher_id,class_id,subject_id,term,year) VALUES (?,?,?,?,?)', t, cid[cl], sid[sub], S.term, S.year).lastInsertRowid });
let seedv = 7; const rnd = (a, b) => { seedv = (seedv * 9301 + 49297) % 233280; return a + Math.floor((seedv / 233280) * (b - a + 1)); };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
for (const a of asg) for (const s of students.filter((x) => x.cl === a.cl)) {
  const qv = [0.4, 0.55, 0.65, 0.75, 0.85, 0.92][rnd(0, 5)];
  run('INSERT INTO marks (student_id,subject_id,class_id,term,year,t1,t2,proj,exam,teacher_id) VALUES (?,?,?,?,?,?,?,?,?,?)', s.id, sid[a.sub], cid[a.cl], S.term, S.year,
    clamp(Math.round(10 * qv + rnd(-2, 1)), 0, 10), clamp(Math.round(20 * qv + rnd(-3, 2)), 0, 20), clamp(Math.round(20 * qv + rnd(-2, 2)), 0, 20), clamp(Math.round(100 * qv + rnd(-10, 8)), 15, 100), a.t);
  for (const d of ['2026-09-21', '2026-09-22', '2026-09-23'])
    run('INSERT OR IGNORE INTO attendance (student_id,date,status,class_id,subject_id,teacher_id,term,year) VALUES (?,?,?,?,?,?,?,?)', s.id, d, ['P', 'P', 'P', 'P', 'A', 'L'][rnd(0, 5)], cid[a.cl], sid[a.sub], a.t, S.term, S.year);
}
for (let i = 0; i < 6; i++) { const p = user('parent' + (i + 1), 'Parent ' + (i + 1) + ' ' + ln[i], 'parent'); run('INSERT INTO parent_links VALUES (?,?)', p, students[i].id); if (i < 3) run('INSERT INTO parent_links VALUES (?,?)', p, students[i + 15].id); }
user('student1', students[0].name, 'student', students[0].id);
for (const s of students.slice(0, 20)) {
  const pid = +run('INSERT INTO payments (student_id,amount,method,term,year,date,received_by) VALUES (?,?,?,?,?,?,?)', s.id, [200, 300, 500, 740][rnd(0, 3)], ['Cash', 'Mobile Money'][rnd(0, 1)], S.term, S.year, '2026-09-15', bursar).lastInsertRowid;
  run('UPDATE payments SET receipt=? WHERE id=?', `${S.prefix}-RCP-${String(pid).padStart(6, '0')}`, pid);
}
const clubs = [['Science & Robotics Club', 'Hands-on experiments and robotics projects.', t3, 'Wednesdays 2:30pm', 'Science Lab'], ['Debate Club', 'Public speaking and debating.', t2, 'Fridays 2:00pm', 'Hall'],
  ['Football Club', 'Inter-school football training.', t1, 'Tue & Thu 3:00pm', 'School field'], ['Choir', 'School choir and music.', t2, 'Mondays 2:30pm', 'Music room']];
for (const c of clubs) run('INSERT INTO clubs (name,description,patron_id,meeting,venue) VALUES (?,?,?,?,?)', ...c);
for (const [c, s] of [[1, 0], [1, 1], [2, 2], [3, 3], [3, 0]]) run("INSERT INTO club_members (club_id,student_id,status) VALUES (?,?, 'active')", c, students[s].id);
run("INSERT INTO club_members (club_id,student_id,status) VALUES (4,?, 'pending')", students[1].id);
run("INSERT INTO notices (title,body,audience,event_date,author_id) VALUES ('Welcome to the new term','School reopens in good order. Please check the new online portal for results, fees and clubs.','all',NULL,?)", adminId);
run("INSERT INTO notices (title,body,audience,event_date,author_id) VALUES ('PTA Meeting','Parents are invited to the PTA meeting at 10am in the school hall.','parents','2026-10-24',?)", adminId);
run("INSERT INTO result_status (student_id,term,year,status,teacher_comment,head_comment) VALUES (?,?,?, 'Official','Hardworking and respectful.','Keep it up.')", students[0].id, S.term, S.year);
console.log('Demo data created. Log in as admin / kboateng / parent1 / student1 / bursar - password Demo@1234');
require('./seed-modules');
