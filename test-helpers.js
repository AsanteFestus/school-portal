// Shared by the tests: runs the real report workflow (teacher saves + submits, head adds remark and approves).
module.exports = async function publishClass(call, teacherWho, adminWho, classId, headRemark = 'Well done') {
  const D = require('./db'), me = (await call(teacherWho, 'GET', '/me')).body.user;
  D.run('UPDATE classes SET class_teacher_id=? WHERE id=?', me.id, classId);
  let r = await call(teacherWho, 'GET', '/report/flow?class_id=' + classId); const ids = r.body.rows.map((x) => x.id);
  r = await call(teacherWho, 'POST', '/report/save', { class_id: classId, items: ids.map((id) => ({ student_id: id, remark: 'Very good, can do better' })) });
  r = await call(teacherWho, 'POST', '/report/submit', { class_id: classId });
  r = await call(adminWho, 'POST', '/report/head', { class_id: classId, items: ids.map((id) => ({ student_id: id, remark: headRemark })) });
  r = await call(adminWho, 'POST', '/report/approve', { class_id: classId, skip_bill: true }); return r;
};
