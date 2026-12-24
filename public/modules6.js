'use strict';
// v3.4 university tools: courses, registration, results (CA + exam), GPA / CGPA, transcript
(() => {
  const adm = () => S.user.role === 'admin', lec = () => S.user.role === 'teacher', stu = () => S.user.role === 'student', par = () => S.user.role === 'parent';
  const tabsFor = () => adm() ? [['courses', 'Courses'], ['register', 'Registration'], ['transcript', 'Transcripts'], ['settings', 'Grading']] : lec() ? [['mine', 'My Courses']] : stu() ? [['register', 'Register Courses'], ['transcript', 'My Results & Transcript']] : [['transcript', 'Results & Transcript']];
  const kids = async () => (par() ? (await G('/students')) : stu() ? [{ id: S.user.student_id, name: S.user.name }] : (await G('/students')));
  MOD_PAGES.uni = async (arg) => {
    const [tab0, id] = String(arg || '').split('/'), tabs = tabsFor(), tab = tabs.some((t) => t[0] === tab0) || tab0 === 'results' ? tab0 : tabs[0][0];
    const head = `<h1>University: Courses &amp; GPA</h1>` + tabsBar('uni', tabs, tab === 'results' ? (adm() ? 'courses' : 'mine') : tab);
    if (tab === 'courses' || tab === 'mine') {
      const cs = (rc.uc = await G('/uni/courses')), list = lec() ? cs.filter((c) => c.mine) : cs, lecs = adm() ? await G('/teachers') : [];
      rc.ulec = lecs;
      return head + `${adm() ? '<div class="bar"><button data-act="ucNew">+ Add course</button></div>' : '<p class="muted">Courses you lecture. Open one to enter continuous assessment and exam marks.</p>'}` +
        table(['Code', 'Title', 'Credits', 'Level', 'Lecturer', 'Registered', ''], list.map((c) => [`<b>${e(c.code)}</b>${c.active ? '' : ' ' + pill('Inactive')}`, e(c.title), c.credits, e(c.level || ''), e(c.lecturer || '-'), c.enrolled,
          `<a class="btn sm" href="#/uni/results/${c.id}">Results</a>${adm() ? ` ${btn('ucEdit', 'Edit', c.id)} ${btn('ucDel', 'Delete', c.id)}` : ''}`]), 'No courses yet.');
    }
    if (tab === 'results') {
      const d = (rc.ures = await G(`/uni/courses/${id}/results`)), c = d.course;
      return head + `<div class="bar noprint"><a class="btn sec" href="#/uni/${adm() ? 'courses' : 'mine'}">Back</a></div><h2>${e(c.code)} &middot; ${e(c.title)}</h2><p class="muted">${e(d.term)} ${e(d.year)} &middot; ${c.credits} credit hours &middot; continuous assessment out of ${d.ca_max}, exam out of ${d.exam_max}.</p>
        ${d.rows.length ? `<form data-form="urSave">${table(['Student', 'Index', `CA /${d.ca_max}`, `Exam /${d.exam_max}`, 'Total', 'Grade', ''], d.rows.map((r) => [e(r.name), e(r.code || ''), `<input class="ur" data-reg="${r.reg_id}" data-f="ca" type="number" step="0.5" min="0" max="${d.ca_max}" value="${r.ca ?? ''}" style="width:80px">`, `<input class="ur" data-reg="${r.reg_id}" data-f="exam" type="number" step="0.5" min="0" max="${d.exam_max}" value="${r.exam ?? ''}" style="width:80px">`, r.total ?? '-', e(r.grade || '-'), r.published ? pill('Published') : '']))}
        <div class="err" id="merr"></div><div class="bar"><button type="submit">Save marks</button><button type="button" class="sec" data-act="urPub" data-id="${c.id}" data-on="1">Publish to students</button><button type="button" class="sec" data-act="urPub" data-id="${c.id}" data-on="0">Withdraw</button></div></form>` : '<p class="muted">No student has registered for this course this semester.</p>'}`;
    }
    if (tab === 'register') {
      const sid = stu() ? S.user.student_id : +S.uniSid || 0, students = adm() ? await G('/students') : [];
      const pick = adm() ? `<div class="bar"><select id="uSid" data-change="uPick" style="max-width:320px">${opts(students.map((s) => [s.id, `${s.name} (${s.code || ''})`]), sid, 'Choose student')}</select></div>` : '';
      if (!sid) return head + pick + '<p class="muted">Choose a student.</p>';
      const [reg, cs] = await Promise.all([G('/uni/registration' + (adm() ? '?student_id=' + sid : '')), G('/uni/courses')]), have = new Set(reg.regs.map((r) => r.course_id));
      return head + pick + `<p>${e(reg.term)} ${e(reg.year)} &middot; registered <b>${reg.credits}</b> of ${reg.max_credits} credit hours</p><h3>Registered courses</h3>${table(['Code', 'Title', 'Credits', ''], reg.regs.map((r) => [e(r.code), e(r.title), r.credits, `<button class="sm danger" data-act="uDrop" data-id="${r.id}">Drop</button>`]), 'None yet.')}
        <h3>Available courses</h3><form data-form="uReg" data-sid="${sid}">${table(['', 'Code', 'Title', 'Credits'], cs.filter((c) => c.active && !have.has(c.id)).map((c) => [`<input type="checkbox" name="cid" value="${c.id}">`, e(c.code), e(c.title), c.credits]), 'No other courses.')}<div class="err" id="merr"></div><div class="bar"><button type="submit">Register ticked courses</button></div></form>`;
    }
    if (tab === 'transcript') {
      const list = await kids(), sid = list.length === 1 ? list[0].id : +S.uniSid || 0, pick = list.length !== 1 ? `<div class="bar noprint"><select id="uSid" data-change="uPick" style="max-width:320px">${opts(list.map((s) => [s.id, s.name]), sid, 'Choose student')}</select></div>` : '';
      if (!sid) return head + pick + '<p class="muted">Choose a student.</p>';
      const t = await G('/uni/transcript/' + sid);
      return head + pick + `<div class="bar noprint"><button class="sec" data-act="print">Print transcript</button></div><div class="card transcript"><h2 style="margin:0">${e(t.school)}</h2><h3 style="margin:2px 0 10px">Academic Transcript</h3><p><b>${e(t.student.name)}</b> &middot; ${e(t.student.code || '')} &middot; ${e(t.student.class_name || '')}</p>
        ${t.groups.length ? t.groups.map((g) => `<h4 style="margin:14px 0 4px">${e(g.year)} &middot; ${e(g.term)}</h4>${table(['Code', 'Course', 'Credits', 'CA', 'Exam', 'Total', 'Grade', 'Points'], g.courses.map((c) => [e(c.code), e(c.title), c.credits, c.ca ?? '', c.exam ?? '', c.total, `<b>${e(c.grade)}</b>`, c.points]))}<p>Credits ${g.credits} &middot; <b>GPA ${g.gpa.toFixed(2)}</b> &middot; Cumulative credits ${g.cum_credits} &middot; <b>CGPA ${g.cgpa.toFixed(2)}</b></p>`).join('') : '<p class="muted">No published results yet.</p>'}
        ${t.credits ? `<div class="resultbig"><b>CGPA ${t.cgpa.toFixed(2)}</b><span>${t.credits} credit hours &middot; ${e(t.classification)}</span></div>` : ''}
        <p class="muted" style="font-size:12px">Grading: ${t.scale.map((x) => `${x[1]} ${x[0]}+ (${x[2]})`).join(', ')}. Only published results appear. Not valid without the school stamp.</p></div>`;
    }
    if (tab === 'settings') {
      const c = await G('/uni/settings');
      return head + `<form data-form="uSet"><p class="muted">Grading scale: lowest mark for each grade, the letter and the grade points. Continuous assessment and exam must add up to 100.</p>
        <div id="scale">${c.scale.map((x, i) => `<div class="row3"><input name="m" type="number" min="0" max="100" value="${x[0]}" aria-label="Minimum mark"><input name="l" value="${e(x[1])}" maxlength="4" aria-label="Letter"><input name="p" type="number" step="0.1" min="0" max="5" value="${x[2]}" aria-label="Points"></div>`).join('')}</div>
        <div class="row3"><div><label for="uca">Continuous assessment (max)</label><input id="uca" name="ca_max" type="number" value="${c.ca_max}"></div><div><label for="uex">Exam (max)</label><input id="uex" name="exam_max" type="number" value="${c.exam_max}"></div><div><label for="umc">Max credits per semester</label><input id="umc" name="max_credits" type="number" value="${c.max_credits}"></div></div>
        <div class="err" id="merr"></div><div class="bar"><button type="submit">Save grading</button></div></form>`;
    }
  };
  A.uPick = (el) => { S.uniSid = el.value; render(); };
  A.ucNew = () => ucForm();
  A.ucEdit = (el) => ucForm(rc.uc.find((c) => c.id === +el.dataset.id));
  function ucForm(c) {
    const lecs = rc.ulec || [];
    formModal(c ? 'Edit course' : 'Add course', [{ n: 'code', label: 'Course code (e.g. CSC 101)', value: c ? c.code : '', req: 1 }, { n: 'title', label: 'Course title', value: c ? c.title : '', req: 1 }, { n: 'credits', label: 'Credit hours', type: 'number', value: c ? c.credits : 3 }, { n: 'level', label: 'Level (e.g. Level 100)', value: c ? c.level || '' : '' },
      { n: 'department', label: 'Department', value: c ? c.department || '' : '' }, { n: 'lecturer_id', label: 'Lecturer', type: 'select', opts: lecs.map((t) => [t.id, t.name]), blank: 'Not assigned', value: c ? c.lecturer_id || '' : '' }],
      async (o) => { await api(c ? 'PUT' : 'POST', c ? '/uni/courses/' + c.id : '/uni/courses', { ...o, active: c ? c.active : true }); done('Saved.'); }, 'Save');
  }
  A.ucDel = async (el) => { if (!confirm('Delete this course?')) return; try { await api('DELETE', '/uni/courses/' + el.dataset.id); done('Deleted.'); } catch (x) { toast(x.message); } };
  F.urSave = async (form) => { const m = {}; $$('input.ur', form).forEach((i) => { (m[i.dataset.reg] ||= { reg_id: +i.dataset.reg })[i.dataset.f] = i.value; }); const r = await api('PUT', `/uni/courses/${rc.ures.course.id}/results`, { rows: Object.values(m) }); done(`Saved ${r.saved} student(s).`); };
  A.urPub = async (el) => { const url = `/uni/courses/${el.dataset.id}/publish`, on = el.dataset.on === '1'; try { await api('POST', url, { publish: on }); done(on ? 'Published to students.' : 'Withdrawn.'); } catch (x) { if (on && /no marks yet/.test(x.message) && confirm(x.message)) { await api('POST', url, { publish: true, force: true }); done('Published.'); } else toast(x.message); } };
  F.uReg = async (form) => { const ids = [...form.querySelectorAll('[name=cid]:checked')].map((c) => +c.value); if (!ids.length) throw new Error('Tick at least one course.'); await api('POST', '/uni/register', { course_ids: ids, student_id: adm() ? +form.dataset.sid : undefined }); done('Registered.'); };
  A.uDrop = async (el) => { try { await api('DELETE', '/uni/register/' + el.dataset.id); done('Dropped.'); } catch (x) { toast(x.message); } };
  F.uSet = async (form) => { const ms = [...form.querySelectorAll('[name=m]')], ls = [...form.querySelectorAll('[name=l]')], ps = [...form.querySelectorAll('[name=p]')];
    await api('PUT', '/uni/settings', { scale: ms.map((m, i) => [m.value, ls[i].value, ps[i].value]), ca_max: form.ca_max.value, exam_max: form.exam_max.value, max_credits: form.max_credits.value }); done('Grading saved.'); };
})();
