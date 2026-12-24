// Demo data for the added sections (staff, exams, timetable, library, inventory, ledger...). `npm run seed:modules`
// Needs the demo students from `npm run seed`. DO NOT run on a live school database.
require('./server'); // creates the new tables
const D = require('./db');
const { q, q1, run, settings } = D, S = settings(), today = new Date().toISOString().slice(0, 10);
if (!q1('SELECT id FROM students LIMIT 1')) { console.log('Run `npm run seed` first.'); process.exit(1); }
if (q1('SELECT id FROM staff LIMIT 1') || q1('SELECT id FROM books LIMIT 1')) { console.log('Module demo data already exists. Cancelled.'); process.exit(0); }
const U = (n) => (q1('SELECT id FROM users WHERE username=?', n) || {}).id, admin = U('admin');
const cls = (n) => q1('SELECT id FROM classes WHERE name=?', n).id, sub = (n) => q1('SELECT id FROM subjects WHERE name=?', n).id;
for (const [n, k, t, d, g, u] of [['Kofi Boateng', 'Teaching', 'Class teacher', 'Mathematics', 'Male', 'kboateng'], ['Abena Owusu', 'Teaching', 'Subject teacher', 'English', 'Female', 'aowusu'], ['Yaw Adjei', 'Teaching', 'Science teacher', 'Science', 'Male', 'yadjei'],
  ['Grace Mensah', 'Non-teaching', 'School secretary', 'Administration', 'Female', null], ['Samuel Tetteh', 'Non-teaching', 'Security officer', 'Support', 'Male', null]]) {
  const id = +run('INSERT INTO staff (name,kind,role_title,department,gender,phone,employed_on,status,user_id) VALUES (?,?,?,?,?,?,?,?,?)', n, k, t, d, g, '0244000000', '2022-09-01', 'Active', u ? U(u) : null).lastInsertRowid;
  run('UPDATE staff SET staff_no=? WHERE id=?', 'STF' + String(id).padStart(6, '0'), id);
}
run("INSERT OR IGNORE INTO academic_years (name,start_date,end_date) VALUES (?,?,?)", S.year, S.year.slice(0, 4) + '-09-01', (+S.year.slice(0, 4) + 1) + '-07-31');
for (const c of ['JHS 1', 'JHS 2']) for (const s of ['A', 'B']) run('INSERT OR IGNORE INTO streams (class_id,name) VALUES (?,?)', cls(c), s);
run('UPDATE classes SET class_teacher_id=? WHERE id=?', U('kboateng'), cls('JHS 1'));
const tt = [['English Language', 'aowusu', 'Room 1'], ['Mathematics', 'kboateng', 'Room 2'], ['Integrated Science', 'yadjei', 'Lab'], ['Social Studies', 'aowusu', 'Room 3'], ['Computing', 'yadjei', 'ICT lab']];
const times = [['07:30', '08:15'], ['08:15', '09:00'], ['09:30', '10:15']];
[...Array(5).keys()].forEach((d) => times.forEach((tm, p) => { const [s, t, r] = tt[(d + p) % 5]; run('INSERT OR IGNORE INTO timetable (class_id,day,period,start_time,end_time,subject_id,teacher_id,room) VALUES (?,?,?,?,?,?,?,?)', cls('JHS 1'), d + 1, p + 1, tm[0], tm[1], sub(s), U(t), r); }));
const nextWeek = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
[['Mathematics', 'JHS 1', 7, '09:00', 'kboateng', 'Hall'], ['English Language', 'JHS 1', 8, '09:00', 'aowusu', 'Hall'], ['Integrated Science', 'JHS 1', 9, '09:00', 'yadjei', 'Lab']].forEach(([s, c, d, t, v, venue]) =>
  run('INSERT INTO exams (name,term,year,class_id,subject_id,exam_date,start_time,duration,venue,max_marks,invigilator_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)', 'End of term exam', S.term, S.year, cls(c), sub(s), nextWeek(d), t, 90, venue, 100, U(v)));
const books = [['Things Fall Apart', 'Chinua Achebe', 'Novel', 3], ['Anansi Stories', 'Various', 'Folktales', 2], ['Integrated Science for JHS', 'Ghana Education Service', 'Textbook', 10], ['Oxford Mathematics Dictionary', 'Oxford', 'Reference', 1]];
for (const [t, a, c, n] of books) run('INSERT INTO books (title,author,category,copies,location,added) VALUES (?,?,?,?,?,?)', t, a, c, n, 'Shelf A', today);
const stu = q("SELECT id FROM students WHERE status='Active' ORDER BY id LIMIT 3");
run('INSERT INTO loans (book_id,student_id,issued_on,due_on,issued_by) VALUES (1,?,?,?,?)', stu[0].id, nextWeek(-20), nextWeek(-6), admin);
run('INSERT INTO loans (book_id,student_id,issued_on,due_on,issued_by) VALUES (2,?,?,?,?)', stu[1].id, nextWeek(-2), nextWeek(12), admin);
for (const [n, c, qn, u, m] of [['Chalk', 'Stationery', 40, 'box', 10], ['Exercise books', 'Stationery', 6, 'dozen', 20], ['Cleaning soap', 'Cleaning', 15, 'pack', 5]]) {
  const id = +run('INSERT INTO inventory_items (name,category,quantity,unit,min_level,location) VALUES (?,?,?,?,?,?)', n, c, qn, u, m, 'Store room').lastInsertRowid; run('INSERT INTO stock_moves (item_id,change,reason,by_id) VALUES (?,?,?,?)', id, qn, 'Opening stock', admin); }
[['PC-001', 'Desktop computer', 'ICT', 3500, 'ICT lab'], ['PC-002', 'Desktop computer', 'ICT', 3500, 'ICT lab'], ['PRJ-001', 'Projector', 'Teaching aids', 4200, 'Hall'], ['GEN-001', 'Generator', 'Utilities', 9000, 'Store']].forEach(([t, n, c, v, l]) =>
  run('INSERT INTO assets (tag,name,category,value,location,purchased_on) VALUES (?,?,?,?,?,?)', t, n, c, v, l, '2024-01-15'));
for (const [k, c, a, d] of [['income', 'Donations', 1500, 'PTA donation'], ['expense', 'Utilities', 420, 'Electricity bill'], ['expense', 'Maintenance', 260, 'Repair of classroom door']]) run('INSERT INTO ledger (kind,category,amount,date,description,by_id) VALUES (?,?,?,?,?,?)', k, c, a, today, d, admin);
run("INSERT INTO contact_log (student_id,kind,direction,summary,contact_date,by_id) VALUES (?,?,?,?,?,?)", stu[0].id, 'Phone call', 'Outgoing', 'Called parent about late coming. Parent promised to help.', today, U('kboateng'));
console.log('Module demo data created (staff, streams, timetable for JHS 1, exams, library, stock, assets, ledger).');
