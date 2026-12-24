'use strict';
// v3.5 operations & welfare pages: transport, discipline & incidents, sick bay, visitors, staff leave, lesson plans, ID cards
(() => {
  const role = () => S.user.role, adm = () => role() === 'admin';
  const stOpts = async () => (await G('/students')).map((s) => [s.id, `${s.name} (${s.class_name || '-'})`]);
  const today = () => new Date().toISOString().slice(0, 10);

  // ---------------- transport
  MOD_PAGES.transport = async (arg) => {
    if (['parent', 'student'].includes(role())) { const rows = await G('/transport'); return `<h1>School Transport</h1>${rows.map((r) => `<div class="card"><h3 style="margin-top:0">${e(r.student)}</h3>${r.route ? kv([['Route', r.route.name], ['Vehicle', r.route.vehicle || '-'], ['Driver', `${r.route.driver || '-'} ${r.route.driver_phone ? '(' + r.route.driver_phone + ')' : ''}`], ['Your stop', r.route.stop || '-'], ['Stops', r.route.stops || '-']]) : '<p class="muted">Not on a school bus route.</p>'}</div>`).join('') || '<p class="muted">No child linked to your account.</p>'}`; }
    if (arg) { const id = +arg, riders = await G(`/transport/${id}/riders`), route = (await G('/transport')).find((r) => r.id === id); rc.trRoute = route;
      return `<div class="bar noprint"><a class="btn sec" href="#/transport">Back</a></div><h1>${e(route.name)}</h1><p class="muted">${e(route.vehicle || '')} &middot; ${e(route.driver || '')} ${e(route.driver_phone || '')} &middot; ${route.fee ? money(route.fee) + ' per term' : 'no fee set'}</p>
        ${adm() ? '<div class="bar"><button data-act="trAdd">+ Add students to this route</button></div>' : ''}${table(['Student', 'Class', 'Stop', ''], riders.map((r) => [e(r.name), e(r.class_name || ''), e(r.stop || ''), adm() ? `<button class="sm danger" data-act="trRem" data-id="${r.id}">Remove</button>` : '']), 'No students on this route yet.')}`; }
    const rows = rc.tr = await G('/transport');
    return `<h1>School Transport</h1><p class="muted">Bus routes, drivers and the students who ride each one.</p>${adm() ? '<div class="bar"><button data-act="trNew">+ Add route</button></div>' : ''}${table(['Route', 'Vehicle', 'Driver', 'Fee / term', 'Students', ''], rows.map((r) => [`<b>${e(r.name)}</b><div class="muted">${e(r.stops || '')}</div>`, e(r.vehicle || ''), `${e(r.driver || '')}<div class="muted">${e(r.driver_phone || '')}</div>`, r.fee ? money(r.fee) : '-', r.riders, `<a class="btn sm" href="#/transport/${r.id}">Open</a>${adm() ? ` ${btn('trEdit', 'Edit', r.id)} ${btn('trDel', 'Delete', r.id)}` : ''}`]), 'No routes yet.')}`;
  };
  const trForm = (r = {}) => [{ n: 'name', label: 'Route name', value: r.name, req: 1 }, { n: 'vehicle', label: 'Vehicle / registration number', value: r.vehicle }, { n: 'driver', label: 'Driver', value: r.driver }, { n: 'driver_phone', label: 'Driver phone', value: r.driver_phone }, { n: 'stops', label: 'Main stops', value: r.stops }, { n: 'fee', label: 'Fee per term', type: 'number', value: r.fee || 0 }];
  A.trNew = () => formModal('Add route', trForm(), async (o) => { await api('POST', '/transport', o); done('Route added.'); }, 'Save');
  A.trEdit = (el) => { const r = rc.tr.find((x) => x.id === +el.dataset.id); formModal('Edit route', trForm(r), async (o) => { await api('PUT', '/transport/' + r.id, { ...o, active: !!r.active }); done('Saved.'); }, 'Save'); };
  A.trDel = async (el) => { if (!confirm('Delete this route?')) return; try { await api('DELETE', '/transport/' + el.dataset.id); done('Deleted.'); } catch (x) { toast(x.message); } };
  A.trAdd = async () => { const r = rc.trRoute, o = await stOpts(); formModal('Add students to ' + r.name, [{ n: 'student_ids', label: 'Students (hold Ctrl or Cmd to pick several)', type: 'multi', opts: o }, { n: 'stop', label: 'Pick-up stop (optional)' }], async (v) => { await api('POST', `/transport/${r.id}/riders`, { student_ids: [].concat(v.student_ids || []).map(Number), stop: v.stop }); done('Added.'); }, 'Add'); };
  A.trRem = async (el) => { try { await api('DELETE', `/transport/${rc.trRoute.id}/riders/${el.dataset.id}`); done('Removed.'); } catch (x) { toast(x.message); } };

  // ---------------- incidents
  MOD_PAGES.incidents = async () => {
    const rows = await G('/incidents'), staff = ['admin', 'teacher'].includes(role()); rc.inc = rows;
    return `<h1>Discipline &amp; Recognition</h1><p class="muted">Behaviour records, with positive recognition as well. ${staff ? 'Parents see the entries you leave shared.' : ''}</p>${staff ? '<div class="bar"><button data-act="incNew">+ Log an entry</button></div>' : ''}
      ${table(['Date', 'Student', 'Type', 'What happened', 'Action', ...(staff ? ['By', ''] : [])], rows.map((r) => [fmtDate(r.date), `<b>${e(r.student_name)}</b><div class="muted">${e(r.class_name || '')}</div>`, pill(r.kind), `<b>${e(r.title)}</b><div class="muted">${e(r.description || '')}</div>`, e(r.action || ''), ...(staff ? [e(r.by_name || ''), `${r.share ? '' : '<span class="muted">private </span>'}${btn('incDel', 'Delete', r.id)}`] : [])]), 'No entries.')}`;
  };
  A.incNew = async () => { const o = await stOpts(); formModal('Log an entry', [{ n: 'student_id', label: 'Student', type: 'select', opts: o, blank: 'Choose student', req: 1 }, { n: 'kind', label: 'Type', type: 'select', opts: ['Positive', 'Minor', 'Major', 'Serious'].map((x) => [x, x]), value: 'Minor' }, { n: 'date', label: 'Date', type: 'date', value: today() }, { n: 'title', label: 'Short title', req: 1 }, { n: 'description', label: 'What happened', type: 'textarea', rows: 3 }, { n: 'action', label: 'Action taken' }, { n: 'share', label: 'Parents can see this', type: 'select', opts: [['1', 'Yes'], ['0', 'No, keep private']], value: '1' }], async (v) => { await api('POST', '/incidents', { ...v, share: v.share !== '0' }); done('Saved.'); }, 'Save'); };
  A.incDel = async (el) => { if (!confirm('Delete this entry?')) return; try { await api('DELETE', '/incidents/' + el.dataset.id); done('Deleted.'); } catch (x) { toast(x.message); } };

  // ---------------- sick bay
  MOD_PAGES.sickbay = async () => {
    const rows = await G('/sickbay'), staff = ['admin', 'teacher'].includes(role());
    return `<h1>Sick Bay</h1><p class="muted">Health visits. These records are private to the school and the child's own parent.</p>${staff ? '<div class="bar"><button data-act="sbNew">+ Record a visit</button></div>' : ''}
      ${table(['Date', 'Student', 'Complaint', 'Temp', 'Treatment', 'Outcome', 'Parent told', ...(adm() ? [''] : [])], rows.map((r) => [fmtDate(r.date), `<b>${e(r.student_name)}</b><div class="muted">${e(r.class_name || '')}</div>`, e(r.complaint), e(r.temperature || ''), e(r.treatment || ''), e(r.outcome || ''), r.parent_notified ? 'Yes' : 'No', ...(adm() ? [btn('sbDel', 'Delete', r.id)] : [])]), 'No visits recorded.')}`;
  };
  A.sbNew = async () => { const o = await stOpts(); formModal('Sick bay visit', [{ n: 'student_id', label: 'Student', type: 'select', opts: o, blank: 'Choose student', req: 1 }, { n: 'date', label: 'Date', type: 'date', value: today() }, { n: 'complaint', label: 'Complaint', req: 1 }, { n: 'temperature', label: 'Temperature (optional)' }, { n: 'treatment', label: 'Treatment given', type: 'textarea', rows: 2 }, { n: 'outcome', label: 'Outcome', type: 'select', opts: ['Back to class', 'Rested then returned', 'Sent home', 'Referred to hospital'].map((x) => [x, x]), value: 'Back to class' }, { n: 'parent_notified', label: 'Parent informed', type: 'select', opts: [['0', 'No'], ['1', 'Yes']], value: '0' }], async (v) => { await api('POST', '/sickbay', { ...v, parent_notified: v.parent_notified === '1' }); done('Saved.'); }, 'Save'); };
  A.sbDel = async (el) => { if (!confirm('Delete this record?')) return; await api('DELETE', '/sickbay/' + el.dataset.id); done('Deleted.'); };

  // ---------------- visitors
  MOD_PAGES.visitors = async () => {
    const rows = await G('/visitors'), inside = rows.filter((r) => !r.time_out).length;
    return `<h1>Visitors Book</h1><p class="muted">${inside} visitor(s) currently on the premises.</p><div class="bar"><button data-act="visNew">+ Sign in a visitor</button></div>
      ${table(['In', 'Visitor', 'Purpose', 'To see', 'Badge', 'Out', ''], rows.map((r) => [fmtDT(r.time_in), `<b>${e(r.name)}</b><div class="muted">${e(r.phone || '')} ${e(r.organisation || '')}</div>`, e(r.purpose || ''), e(r.to_see || ''), e(r.badge || ''), r.time_out ? fmtDT(r.time_out) : pill('Inside'), (r.time_out ? '' : btn('visOut', 'Sign out', r.id)) + ' ' + delb('/visitors', r.id, r.name)]), 'No visitors yet.')}`;
  };
  A.visNew = () => formModal('Sign in a visitor', [{ n: 'name', label: 'Visitor name', req: 1 }, { n: 'phone', label: 'Phone' }, { n: 'organisation', label: 'Organisation' }, { n: 'purpose', label: 'Purpose of visit' }, { n: 'to_see', label: 'Whom to see' }, { n: 'id_note', label: 'ID shown (type and last digits)' }, { n: 'badge', label: 'Badge number' }], async (v) => { await api('POST', '/visitors', v); done('Signed in.'); }, 'Sign in');
  A.visOut = async (el) => { try { await api('POST', `/visitors/${el.dataset.id}/out`); done('Signed out.'); } catch (x) { toast(x.message); } };

  // ---------------- staff leave
  MOD_PAGES.leave = async () => {
    const rows = rc.lv = await G('/leave');
    return `<h1>Staff Leave</h1><p class="muted">${adm() ? 'Approve or decline leave requests.' : 'Request leave and see its status.'}</p><div class="bar"><button data-act="lvNew">+ Request leave</button></div>
      ${table([...(adm() ? ['Staff'] : []), 'Type', 'From', 'To', 'Days', 'Reason', 'Status', ''], rows.map((r) => [...(adm() ? [e(r.staff_name)] : []), e(r.kind), fmtDate(r.from_date), fmtDate(r.to_date), r.days, e(r.reason || ''), `${pill(r.status)}${r.note ? `<div class="muted">${e(r.note)}</div>` : ''}`, r.status === 'Pending' ? (adm() && r.user_id !== S.user.id ? `${btn('lvYes', 'Approve', r.id)} ${btn('lvNo', 'Decline', r.id)}` : r.user_id === S.user.id ? btn('lvCancel', 'Cancel', r.id) : '') : '']), 'No leave requests.')}`;
  };
  A.lvNew = () => formModal('Request leave', [{ n: 'kind', label: 'Type of leave', type: 'select', opts: ['Annual', 'Sick', 'Maternity / Paternity', 'Study', 'Compassionate', 'Other'].map((x) => [x, x]) }, { n: 'from_date', label: 'First day', type: 'date', value: today(), req: 1 }, { n: 'to_date', label: 'Last day', type: 'date', value: today(), req: 1 }, { n: 'reason', label: 'Reason', type: 'textarea', rows: 2 }], async (v) => { await api('POST', '/leave', v); done('Request sent.'); }, 'Send request');
  const lvDecide = async (el, approve) => { const note = approve ? '' : prompt('Reason (optional)') || ''; try { await api('POST', `/leave/${el.dataset.id}/decide`, { approve, note }); done(approve ? 'Approved.' : 'Declined.'); } catch (x) { toast(x.message); } };
  A.lvYes = (el) => lvDecide(el, true); A.lvNo = (el) => lvDecide(el, false);
  A.lvCancel = async (el) => { if (!confirm('Cancel this request?')) return; await api('POST', `/leave/${el.dataset.id}/cancel`); done('Cancelled.'); };

  // ---------------- lesson plans
  MOD_PAGES.lessons = async () => {
    const rows = rc.lp = await G('/lessons'), t = role() === 'teacher';
    return `<h1>Lesson Plans</h1><p class="muted">${t ? 'Write your lesson plans and send them to the head for approval.' : 'Plans teachers have submitted for review.'}</p>${t ? '<div class="bar"><button data-act="lpNew">+ New lesson plan</button></div>' : ''}
      ${table([...(t ? [] : ['Teacher']), 'Week', 'Class', 'Subject', 'Topic', 'Status', ''], rows.map((r) => [...(t ? [] : [e(r.teacher_name)]), e(r.week || ''), e(r.class_name || ''), e(r.subject_name || ''), `<b>${e(r.topic)}</b>${r.feedback ? `<div class="muted">Head: ${e(r.feedback)}</div>` : ''}`, pill(r.status), `${btn('lpView', 'Open', r.id)}${t && r.status !== 'Approved' ? ` ${btn('lpEdit', 'Edit', r.id)} ${btn('lpDel', 'Delete', r.id)}` : ''}${!t && r.status === 'Submitted' ? ` ${btn('lpYes', 'Approve', r.id)} ${btn('lpNo', 'Return', r.id)}` : ''}`]), 'No lesson plans yet.')}`;
  };
  const lpFields = async (p = {}) => { const mine = role() === 'teacher' ? await G('/assignments') : []; const cl = [...new Map(mine.map((a) => [a.class_id, a.class_name]))], su = [...new Map(mine.map((a) => [a.subject_id, a.subject_name]))];
    return [{ n: 'week', label: 'Week / date', value: p.week }, { n: 'class_id', label: 'Class', type: 'select', opts: cl, blank: 'Choose', value: p.class_id }, { n: 'subject_id', label: 'Subject', type: 'select', opts: su, blank: 'Choose', value: p.subject_id }, { n: 'topic', label: 'Topic', value: p.topic, req: 1 }, { n: 'objectives', label: 'Objectives (what pupils will be able to do)', type: 'textarea', rows: 3, value: p.objectives }, { n: 'activities', label: 'Teaching and learning activities', type: 'textarea', rows: 4, value: p.activities }, { n: 'resources', label: 'Resources', value: p.resources }, { n: 'assessment', label: 'Assessment / homework', value: p.assessment }, { n: 'submit', label: 'After saving', type: 'select', opts: [['0', 'Keep as draft'], ['1', 'Send to the head for approval']], value: '0' }]; };
  A.lpNew = async () => formModal('New lesson plan', await lpFields(), async (v) => { await api('POST', '/lessons', { ...v, submit: v.submit === '1' }); done('Saved.'); }, 'Save');
  A.lpEdit = async (el) => { const p = rc.lp.find((x) => x.id === +el.dataset.id); formModal('Edit lesson plan', await lpFields(p), async (v) => { await api('PUT', '/lessons/' + p.id, { ...v, submit: v.submit === '1' }); done('Saved.'); }, 'Save'); };
  A.lpDel = async (el) => { if (!confirm('Delete this plan?')) return; try { await api('DELETE', '/lessons/' + el.dataset.id); done('Deleted.'); } catch (x) { toast(x.message); } };
  A.lpView = (el) => { const p = rc.lp.find((x) => x.id === +el.dataset.id); modal(`<h2 style="margin-top:0">${e(p.topic)}</h2><p class="muted">${e(p.teacher_name)} &middot; ${e(p.class_name || '')} &middot; ${e(p.subject_name || '')} &middot; ${e(p.week || '')}</p><h4>Objectives</h4><div style="white-space:pre-wrap">${e(p.objectives || '-')}</div><h4>Activities</h4><div style="white-space:pre-wrap">${e(p.activities || '-')}</div><h4>Resources</h4><div>${e(p.resources || '-')}</div><h4>Assessment</h4><div>${e(p.assessment || '-')}</div><div class="bar"><button data-act="print">Print</button><button class="sec" data-act="close">Close</button></div>`, true); };
  A.lpYes = async (el) => { await api('POST', `/lessons/${el.dataset.id}/review`, { approve: true }); done('Approved.'); };
  A.lpNo = async (el) => { const f = prompt('What should the teacher improve?'); if (!f) return; try { await api('POST', `/lessons/${el.dataset.id}/review`, { approve: false, feedback: f }); done('Returned to the teacher.'); } catch (x) { toast(x.message); } };

  // ---------------- ID cards (print)
  MOD_PAGES.idcards = async (arg) => {
    const cid = arg || (S.classes[0] && S.classes[0].id) || '', rows = cid ? (await G('/students')).filter((s) => String(s.class_id) === String(cid)) : [], b = S.brand || {};
    return `<h1>Student ID Cards</h1><div class="bar noprint"><select data-change="idClass">${classOpts(cid)}</select><button data-act="print">Print cards</button></div><p class="muted noprint">Cards use the school colours and each student's photo. Print on card stock and cut.</p>
      <div class="idgrid">${rows.map((s) => `<div class="idc"><div class="idh">${b.logo ? `<img src="${e(b.logo)}" alt="">` : ''}<div><b>${e(S.cfg.school_name || '')}</b><small>STUDENT ID CARD</small></div></div><div class="idb">${typeof avatar === 'function' ? avatar('student', s.id, s.name, 78) : ''}<div><div class="idn">${e(s.name)}</div><div>ID: <b>${e(s.code)}</b></div><div>Class: ${e(s.class_name || '')}</div><div class="muted">${e(S.cfg.year || '')}</div></div></div><div class="idf">${e(S.cfg.phone || S.cfg.address || '')}</div></div>`).join('') || '<p class="muted">No students in this class.</p>'}</div>`;
  };
  A.idClass = (el) => { location.hash = '#/idcards/' + el.value; };
})();
