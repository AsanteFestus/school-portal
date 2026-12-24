'use strict';
// v4.0 pages: Transcript, Online Classes, Counselling, Procurement, Governance, Appointments, Exam Office,
// School Website, AI Tools, Security Monitor, admission letter, idle sign-out.
(() => {
  const isAdm = () => S.user.role === 'admin';
  const tx = (v) => `<div class="muted" style="white-space:pre-wrap">${e(v || '')}</div>`;
  const upload = async (url, file, title) => { const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-requested-with': 'sms', 'x-filename': encodeURIComponent(file.name), 'x-title': encodeURIComponent(title) }, body: file }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Upload failed.'); return j; };

  // ------------------------------------------------ Transcript (printable academic history)
  MOD_PAGES.transcript = async (id) => {
    const t = await G('/transcript/' + id), st = t.student;
    return `<div class="bar noprint"><button data-act="print">Print transcript</button><button class="sec" data-act="back">Back</button></div>
    <div class="receipt transcript"><div class="rhead"><div><h2>${e(t.school.name)}</h2><div class="muted">${e(t.school.motto || '')}</div><div class="muted">${[t.school.address, t.school.phone, t.school.email].filter(Boolean).map(e).join(' | ')}</div></div></div>
      <div class="rtitle">ACADEMIC TRANSCRIPT</div>
      <div class="rmeta"><div><span>Name</span><b>${e(st.name)}</b></div><div><span>Student ID</span><b>${e(st.code)}</b></div><div><span>Class</span><b>${e(st.class_name || '')}</b></div><div><span>Status</span><b>${e(st.status)}${t.alumni ? ' (left ' + e(t.alumni.grad_year) + ')' : ''}</b></div></div>
      ${t.terms.length ? t.terms.map((x) => `<h3 style="margin:14px 0 4px">${e(x.term)}, ${e(x.year)} <span class="muted">${e(x.class_name || '')}${x.official ? '' : ' (not yet released)'}</span></h3>
        <table class="rtab"><thead><tr><th style="text-align:left">Subject</th><th>Score</th><th>Grade</th><th style="text-align:left">Remark</th></tr></thead><tbody>${x.subjects.map((s) => `<tr><td>${e(s.subject)}</td><td class="num">${s.final}</td><td class="num">${e(s.grade)}</td><td>${e(s.remark || '')}</td></tr>`).join('')}
        <tr class="hl"><td><b>Term average</b></td><td class="num"><b>${x.average}</b></td><td class="num"><b>${e(x.grade)}</b></td><td><b>${e(x.result)}</b></td></tr></tbody></table>${x.teacher_comment ? `<p class="muted">Class teacher: ${e(x.teacher_comment)}</p>` : ''}${x.head_comment ? `<p class="muted">Head: ${e(x.head_comment)}</p>` : ''}`).join('') : '<p class="muted">No released results yet.</p>'}
      ${t.cumulative_average !== null ? `<table class="rtab"><tr class="bal"><td><b>Overall average (${t.terms.length} term${t.terms.length > 1 ? 's' : ''})</b></td><td class="num"><b>${t.cumulative_average} (${e(t.cumulative_grade)})</b></td></tr></table>` : ''}
      <p class="muted">Pass mark ${t.pass_mark}. Issued ${fmtDate(t.issued)}. ${e(t.note)}</p><div class="rsign"><div>Issued by the school office</div><div class="line">Head teacher's signature / stamp</div></div></div>`;
  };
  MOD_PAGES.transcripts = async () => { const st = await G('/students'); return `<h1>Transcripts</h1><p class="muted">Academic history across all released terms.</p>` + table(['ID', 'Name', 'Class', ''], st.map((x) => [e(x.code), e(x.name), e(x.class_name || ''), `<a class="btn sm" href="#/transcript/${x.id}">Open transcript</a>`]), 'No pupils.'); };
  A.trOpen = (el) => { location.hash = '#/transcript/' + el.dataset.id; };

  // ------------------------------------------------ Online classes
  MOD_PAGES.onlineclasses = async () => {
    const rows = (rc.oc = await G('/online-classes')), staff = ['admin', 'teacher'].includes(S.user.role), now = new Date().toISOString().slice(0, 16);
    return `<h1>Online Classes</h1><p class="muted">Live lessons on Zoom, Google Meet or Microsoft Teams. The teacher pastes the meeting link; pupils and parents join from here and attendance is recorded.</p>${staff ? '<div class="bar"><button data-act="ocNew">+ Schedule an online class</button></div>' : ''}
    ${table(['When', 'Class', 'Lesson', 'With', 'Status', ''], rows.map((c) => [`<b>${fmtDT(c.starts.replace('T', ' '))}</b><div class="muted">${c.minutes} min</div>`, e(c.class_name), `<b>${e(c.title)}</b><div class="muted">${e(c.subject || '')} ${e(c.notes || '')}</div>`, e(c.teacher), pill(c.status) + (c.joined ? ' <span class="pill P">Joined</span>' : ''),
      staff ? `${c.status !== 'Cancelled' && c.status !== 'Ended' ? `<a class="btn sm" href="${e(c.link)}" target="_blank" rel="noopener noreferrer">Open</a> ` : ''}<button class="sm sec" data-act="ocAtt" data-id="${c.id}">Who joined</button> <button class="sm sec" data-act="ocEdit" data-id="${c.id}">Edit</button> ${delb('/online-classes', c.id, c.title)}`
        : `${c.status === 'Ended' ? (c.recording ? `<a class="btn sm sec" href="${e(c.recording)}" target="_blank" rel="noopener noreferrer">Recording</a>` : '') : `<button class="sm" data-act="ocJoin" data-id="${c.id}">Join class</button>`}`]), 'No online classes scheduled.')}`;
  };
  const ocFields = async (c = {}) => { const subs = await G('/subjects'); return [{ n: 'title', label: 'Lesson title', value: c.title, req: 1 }, { n: 'class_id', label: 'Class', type: 'select', opts: S.classes.map((x) => [x.id, x.name]), value: c.class_id }, { n: 'subject_id', label: 'Subject', type: 'select', opts: subs.map((x) => [x.id, x.name]), blank: '-', value: c.subject_id || '' }, { n: 'starts', label: 'Date and time', type: 'datetime-local', value: c.starts || '', req: 1 }, { n: 'minutes', label: 'Length (minutes)', type: 'number', value: c.minutes || 40 }, { n: 'provider', label: 'Meeting app', type: 'select', opts: ['Zoom', 'Google Meet', 'Microsoft Teams', 'Other'].map((x) => [x, x]), value: c.provider || 'Zoom' }, { n: 'link', label: 'Meeting link (https://...)', value: c.link || '', req: 1 }, { n: 'notes', label: 'Notes for pupils (optional)', value: c.notes || '' }]; };
  A.ocNew = async () => formModal('Schedule an online class', await ocFields(), async (o) => { if (!o.subject_id) delete o.subject_id; await api('POST', '/online-classes', o); done('Class scheduled.'); }, 'Schedule');
  A.ocEdit = async (el) => { const c = rc.oc.find((x) => x.id === +el.dataset.id); formModal('Edit online class', [...(await ocFields(c)), { n: 'status', label: 'Status', type: 'select', opts: ['Scheduled', 'Live', 'Ended', 'Cancelled'].map((x) => [x, x]), value: c.status }, { n: 'recording', label: 'Recording link (optional)', value: c.recording || '' }], async (o) => { if (!o.subject_id) delete o.subject_id; await api('PUT', '/online-classes/' + c.id, o); done('Saved.'); }); };
  A.ocJoin = async (el) => { const r = await api('POST', `/online-classes/${el.dataset.id}/join`, {}); window.open(r.link, '_blank', 'noopener,noreferrer'); done('Opening the class...'); };
  A.ocAtt = async (el) => { const r = await G(`/online-classes/${el.dataset.id}/attendance`); modal(`<h2 style="margin-top:0">Who joined</h2>${table(['ID', 'Pupil', 'Joined'], r.map((x) => [e(x.code), e(x.name), x.joined ? fmtDT(x.joined) : '<span class="muted">Not yet</span>']), 'No pupils.')}<div class="bar" style="justify-content:flex-end"><button data-act="close">Close</button></div>`, true); };

  // ------------------------------------------------ Counselling & welfare
  MOD_PAGES.counselling = async () => {
    const rows = (rc.cn = await G('/counselling'));
    return `<h1>Counselling & Welfare</h1><p class="muted">Private notes and bullying or harassment reports. Only the head teacher and the person who wrote a note can see it. Do not share outside the school's child-protection process.</p><div class="bar"><button data-act="cnNew">+ New record</button></div>
    ${table(['Date', 'Pupil', 'Type', 'Summary', 'Status', ''], rows.map((c) => [fmtDate(c.date), `<b>${e(c.student)}</b><div class="muted">${e(c.code)}</div>`, e(c.kind), tx(c.summary) + (c.follow_up ? `<div class="muted">Next: ${e(c.follow_up)}</div>` : '') + `<div class="muted">By ${e(c.by_name || '')}</div>`, pill(c.status), `<button class="sm sec" data-act="cnEdit" data-id="${c.id}">Update</button> ${delb('/counselling', c.id, '')}`]), 'No records.')}`;
  };
  A.cnNew = async () => { const st = await G('/students'); formModal('New welfare record', [{ n: 'student_id', label: 'Pupil', type: 'select', opts: st.map((s) => [s.id, s.name + (s.class_name ? ' (' + s.class_name + ')' : '')]) }, { n: 'kind', label: 'Type', type: 'select', opts: ['Counselling', 'Welfare', 'Bullying report', 'Other'].map((x) => [x, x]) }, { n: 'date', label: 'Date', type: 'date', value: new Date().toISOString().slice(0, 10) }, { n: 'summary', label: 'What happened / was discussed', type: 'textarea', rows: 5, req: 1 }, { n: 'follow_up', label: 'Next step (optional)' }], async (o) => { await api('POST', '/counselling', o); done('Saved.'); }); };
  A.cnEdit = (el) => { const c = rc.cn.find((x) => x.id === +el.dataset.id); formModal('Update record', [{ n: 'summary', label: 'Summary', type: 'textarea', rows: 5, value: c.summary }, { n: 'status', label: 'Status', type: 'select', opts: ['Open', 'In progress', 'Resolved'].map((x) => [x, x]), value: c.status }, { n: 'follow_up', label: 'Next step', value: c.follow_up || '' }], async (o) => { await api('PUT', '/counselling/' + c.id, o); done('Saved.'); }); };

  // ------------------------------------------------ Procurement
  MOD_PAGES.procurement = async (tab) => {
    const d = (rc.pr = await G('/procurement')), buyer = ['admin', 'bursar'].includes(S.user.role), t = tab || 'requests';
    const head = `<h1>Procurement</h1>` + (buyer ? tabsBar('procurement', [['requests', 'Purchase requests'], ['suppliers', 'Suppliers']], t) : '');
    if (t === 'suppliers' && buyer) return head + `<div class="bar"><button data-act="spNew">+ Add a supplier</button></div>` + table(['Supplier', 'Contact', 'Supplies', ''], d.suppliers.map((s) => [`<b>${e(s.name)}</b>`, `${e(s.contact || '')}<div class="muted">${e(s.phone || '')} ${e(s.email || '')}</div>`, e(s.supplies || ''), `<button class="sm sec" data-act="spEdit" data-id="${s.id}">Edit</button> ${delb('/suppliers', s.id, s.name)}`]), 'No suppliers yet.');
    const step = (p) => { const r = S.user.role, b = (a, l) => `<button class="sm" data-act="prStep" data-id="${p.id}" data-a="${a}">${l}</button>`; return (p.status === 'Requested' && r === 'admin' ? b('approve', 'Approve') + ' ' + `<button class="sm danger" data-act="prStep" data-id="${p.id}" data-a="reject">Reject</button>` : '') + (p.status === 'Approved' && buyer ? b('order', 'Mark ordered') : '') + (p.status === 'Ordered' && buyer ? b('receive', 'Mark received') : ''); };
    return head + `<p class="muted">Anyone on staff can ask for something to be bought. The head approves; the bursar orders and receives it.</p><div class="bar"><button data-act="prNew">+ Request an item</button></div>` +
      table(['Item', 'Qty', 'Est. cost', 'Requested by', 'Status', ''], d.purchases.map((p) => [`<b>${e(p.item)}</b><div class="muted">${e(p.reason || '')}${p.supplier ? ' | ' + e(p.supplier) : ''}</div>`, p.qty, money(p.est_cost), e(p.requester || ''), pill(p.status), step(p) + ' ' + ((isAdm() || (p.status === 'Requested')) ? delb('/purchases', p.id, p.item, p.status === 'Requested' && !isAdm() ? 'Withdraw' : 'Delete') : '')]), 'No requests yet.');
  };
  A.prNew = () => formModal('Request an item', [{ n: 'item', label: 'What do you need?', req: 1 }, { n: 'qty', label: 'How many', type: 'number', value: 1 }, { n: 'est_cost', label: 'Estimated cost (GH₵)', type: 'number', step: '0.01' }, { n: 'reason', label: 'Why it is needed' }], async (o) => { await api('POST', '/purchases', o); done('Request sent.'); }, 'Send request');
  A.prStep = async (el) => { await api('POST', `/purchases/${el.dataset.id}/step`, { action: el.dataset.a }); done('Updated.'); };
  const spF = (s = {}) => [{ n: 'name', label: 'Supplier name', value: s.name, req: 1 }, { n: 'contact', label: 'Contact person', value: s.contact || '' }, { n: 'phone', label: 'Phone', value: s.phone || '' }, { n: 'email', label: 'Email', value: s.email || '' }, { n: 'supplies', label: 'What they supply', value: s.supplies || '' }];
  A.spNew = () => formModal('Add a supplier', spF(), async (o) => { await api('POST', '/suppliers', o); done('Saved.'); });
  A.spEdit = (el) => { const s = rc.pr.suppliers.find((x) => x.id === +el.dataset.id); formModal('Edit supplier', spF(s), async (o) => { await api('PUT', '/suppliers/' + s.id, o); done('Saved.'); }); };

  // ------------------------------------------------ Governance
  MOD_PAGES.governance = async (tab) => {
    const t = tab || 'docs', head = `<h1>Governance & Documents</h1>` + (isAdm() ? tabsBar('governance', [['docs', 'Policies & documents'], ['meetings', 'Board & PTA meetings']], t) : '');
    if (t === 'meetings' && isAdm()) { const m = (rc.mt = await G('/governance/meetings')); return head + `<div class="bar"><button data-act="mtNew">+ Record a meeting</button></div>` + table(['Date', 'Meeting', 'Notes', ''], m.map((x) => [fmtDate(x.date), `<b>${e(x.title)}</b><div class="muted">${e(x.kind)} ${e(x.venue || '')}</div>`, (x.agenda ? '<b>Agenda</b>' + tx(x.agenda) : '') + (x.minutes ? '<b>Minutes</b>' + tx(x.minutes) : ''), `<button class="sm sec" data-act="mtEdit" data-id="${x.id}">Edit</button> ${delb('/governance/meetings', x.id, x.title)}`]), 'No meetings recorded.'); }
    const d = (rc.gd = await G('/governance/docs')), al = isAdm() ? await G('/governance/alerts') : [];
    return head + `${al.length ? `<div class="card" style="border-left:4px solid #c0392b"><b>Documents that expire soon</b>${al.map((a) => `<div>${e(a.title)}: ${a.days_left < 0 ? '<b>expired ' + -a.days_left + ' days ago</b>' : 'expires in ' + a.days_left + ' days'}</div>`).join('')}</div>` : ''}
      <p class="muted">Policies, inspection reports, licences, contracts and other school papers, kept safely with expiry reminders.</p>${isAdm() ? '<div class="bar"><button data-act="gdNew">+ Upload a document</button></div>' : ''}
      ${table(['Title', 'Type', 'Version', 'Expires', 'Staff can see', ''], d.rows.map((x) => [`<b>${e(x.title)}</b><div class="muted">${e(x.name || '')}</div>`, e(x.category), e(x.version || ''), x.expires ? fmtDate(x.expires) + (x.days_left !== null && x.days_left <= 60 ? ` <span class="pill ${x.days_left < 0 ? 'A' : 'L'}">${x.days_left < 0 ? 'Expired' : x.days_left + ' days'}</span>` : '') : '-', x.staff_visible ? 'Yes' : 'No', `<a class="btn sm sec" href="/api/governance/docs/${x.id}/file">Download</a>${isAdm() ? ' ' + delb('/governance/docs', x.id, x.title) : ''}`]), 'No documents yet.')}`;
  };
  A.gdNew = () => formModal('Upload a document', [{ n: 'title', label: 'Title', req: 1 }, { n: 'category', label: 'Type', type: 'select', opts: rc.gd.categories.map((x) => [x, x]) }, { n: 'version', label: 'Version (e.g. 2.1)' }, { n: 'expires', label: 'Expiry date (optional)', type: 'date' }, { n: 'staff', label: 'Show to staff', type: 'select', opts: [['0', 'No (head only)'], ['1', 'Yes']] }, { n: 'file', label: 'File (PDF, PNG or JPG, up to 8 MB)', type: 'file', req: 1 }],
    async (o) => { const f = $('#f_file').files[0]; if (!f) throw new Error('Choose a file.'); if (f.size > 8 * 1048576) throw new Error('The file is larger than 8 MB.'); await upload('/api/governance/docs?' + new URLSearchParams({ category: o.category, version: o.version || '', expires: o.expires || '', staff: o.staff }), f, o.title); done('Uploaded.'); }, 'Upload');
  const mtF = (m = {}) => [{ n: 'title', label: 'Meeting title', value: m.title, req: 1 }, { n: 'kind', label: 'Type', type: 'select', opts: ['Board', 'PTA', 'Staff', 'Committee', 'Other'].map((x) => [x, x]), value: m.kind || 'Board' }, { n: 'date', label: 'Date', type: 'date', value: m.date || new Date().toISOString().slice(0, 10) }, { n: 'venue', label: 'Venue', value: m.venue || '' }, { n: 'attendees', label: 'Who attended', value: m.attendees || '' }, { n: 'agenda', label: 'Agenda', type: 'textarea', value: m.agenda || '' }, { n: 'minutes', label: 'Minutes and decisions', type: 'textarea', rows: 6, value: m.minutes || '' }];
  A.mtNew = () => formModal('Record a meeting', mtF(), async (o) => { await api('POST', '/governance/meetings', o); done('Saved.'); });
  A.mtEdit = (el) => { const m = rc.mt.find((x) => x.id === +el.dataset.id); formModal('Edit meeting', mtF(m), async (o) => { await api('PUT', '/governance/meetings/' + m.id, o); done('Saved.'); }); };

  // ------------------------------------------------ Appointments
  MOD_PAGES.appointments = async () => {
    const rows = await G('/appointments'), parent = S.user.role === 'parent', teacher = S.user.role === 'teacher';
    return `<h1>${parent ? 'Meet a Teacher' : 'Parent Appointments'}</h1><p class="muted">${parent ? 'Ask for a time to speak with your child\'s teacher. The teacher will confirm or suggest another time.' : 'Requests from parents to meet you.'}</p>${parent ? '<div class="bar"><button data-act="apNew">+ Request an appointment</button></div>' : ''}
    ${table(parent ? ['When', 'Teacher', 'About', 'Status', ''] : ['When', 'Parent', 'Pupil', 'About', 'Status', ''], rows.map((a) => parent ? [`<b>${fmtDate(a.date)}</b> ${e(a.time || '')}`, e(a.teacher), e(a.student) + '<div class="muted">' + e(a.reason) + '</div>', pill(a.status) + (a.reply ? `<div class="muted">${e(a.reply)}</div>` : ''), delb('/appointments', a.id, '', 'Cancel')] : [`<b>${fmtDate(a.date)}</b> ${e(a.time || '')}`, e(a.parent), e(a.student), e(a.reason), pill(a.status), `${(teacher || isAdm()) ? `<button class="sm" data-act="apReply" data-id="${a.id}">Reply</button> ` : ''}${isAdm() ? delb('/appointments', a.id, '') : ''}`]), 'No appointments.')}`;
  };
  A.apNew = async () => { const kids = await G('/students'), ts = await G('/appointments/teachers'); formModal('Request an appointment', [{ n: 'student_id', label: 'Which child', type: 'select', opts: kids.map((k) => [k.id, k.name]) }, { n: 'teacher_id', label: 'Teacher', type: 'select', opts: ts.map((x) => [x.id, x.name]) }, { n: 'date', label: 'Date', type: 'date', req: 1 }, { n: 'time', label: 'Time', type: 'time' }, { n: 'reason', label: 'What would you like to discuss?', type: 'textarea', rows: 3, req: 1 }], async (o) => { await api('POST', '/appointments', o); done('Request sent.'); }, 'Send'); };
  A.apReply = (el) => formModal('Reply to the parent', [{ n: 'status', label: 'Answer', type: 'select', opts: [['Confirmed', 'Confirm'], ['Declined', 'Decline'], ['Completed', 'Mark as done']] }, { n: 'reply', label: 'Message (optional, e.g. a different time)' }], async (o) => { await api('POST', `/appointments/${el.dataset.id}/reply`, o); done('Sent.'); }, 'Send');

  // ------------------------------------------------ Exam office
  MOD_PAGES.examoffice = async () => {
    const rows = await G('/exam-incidents');
    return `<h1>Exam Office</h1><p class="muted">Record malpractice, disruptions and missing scripts during examinations.</p><div class="bar"><button data-act="eoNew">+ Record an incident</button></div>
    ${table(['Date', 'Exam', 'Pupil', 'Type', 'What happened', ''], rows.map((x) => [fmtDate(x.date), e(x.exam), x.student ? e(x.student) : '-', pill(x.kind), tx(x.description) + (x.action ? `<div class="muted">Action: ${e(x.action)}</div>` : ''), delb('/exam-incidents', x.id, '')]), 'No incidents recorded.')}`;
  };
  A.eoNew = async () => { const st = await G('/students'); formModal('Record an exam incident', [{ n: 'exam', label: 'Examination', req: 1 }, { n: 'kind', label: 'Type', type: 'select', opts: ['Malpractice', 'Late arrival', 'Disruption', 'Missing script', 'Other'].map((x) => [x, x]) }, { n: 'student_id', label: 'Pupil (if any)', type: 'select', opts: st.map((s) => [s.id, s.name]), blank: '-' }, { n: 'date', label: 'Date', type: 'date', value: new Date().toISOString().slice(0, 10) }, { n: 'description', label: 'What happened', type: 'textarea', req: 1 }, { n: 'action', label: 'Action taken' }], async (o) => { if (!o.student_id) delete o.student_id; await api('POST', '/exam-incidents', o); done('Saved.'); }); };

  // ------------------------------------------------ School website (admin) and admission letter
  MOD_PAGES.website = async () => {
    const w = (rc.ws = await G('/site-settings')), url = location.origin + '/school.html';
    return `<h1>School Website</h1><p class="muted">Your public page and online application form: <a href="/school.html" target="_blank" rel="noopener">${e(url)}</a>. Share this link with parents and on social media.</p>
      <div class="card"><form data-form="wsSave"><label>About the school</label><textarea name="about" rows="4">${e(w.about)}</textarea><div class="row2"><div><label>Mission</label><textarea name="mission" rows="2">${e(w.mission)}</textarea></div><div><label>Vision</label><textarea name="vision" rows="2">${e(w.vision)}</textarea></div></div>
      <label>Message from the head teacher</label><textarea name="head_message" rows="4">${e(w.head_message)}</textarea><label>Head teacher's name</label><input name="head_name" value="${e(w.head_name)}">
      <label>Online applications</label><select name="apply_open"><option value="true"${w.apply_open ? ' selected' : ''}>Open</option><option value="false"${w.apply_open ? '' : ' selected'}>Closed</option></select><div class="bar"><button type="submit">Save website</button></div></form></div>
      <h2>News on the website</h2><div class="bar"><button data-act="wnNew">+ Add news</button></div>${table(['Date', 'Title', ''], w.news.map((n) => [fmtDate(n.date), `<b>${e(n.title)}</b>${tx(n.body)}`, delb('/site-news', n.id, n.title)]), 'No news yet.')}`;
  };
  F.wsSave = async (form) => { const o = readForm(form); await api('PUT', '/site-settings', o); done('Website saved.'); };
  A.wnNew = () => formModal('Add news', [{ n: 'title', label: 'Title', req: 1 }, { n: 'date', label: 'Date', type: 'date', value: new Date().toISOString().slice(0, 10) }, { n: 'body', label: 'Details', type: 'textarea' }], async (o) => { await api('POST', '/site-news', o); done('Added.'); });
  MOD_PAGES.admletter = async (id) => {
    const l = await G(`/admissions/${id}/letter`);
    return `<div class="bar noprint"><button data-act="print">Print letter</button><button class="sec" data-act="back">Back</button></div><div class="receipt transcript"><div class="rhead"><div><h2>${e(l.school.name)}</h2><div class="muted">${e(l.school.motto || '')}</div><div class="muted">${[l.school.address, l.school.phone, l.school.email].filter(Boolean).map(e).join(' | ')}</div></div></div>
      <p>${fmtDate(l.date)} &nbsp; Ref: ${e(l.ref)}</p><p>Dear ${e(l.guardian || 'Parent/Guardian')},</p><div class="rtitle">LETTER OF ADMISSION</div>
      <p>We are pleased to offer <b>${e(l.applicant)}</b> a place in <b>${e(l.class_name || '')}</b> for the <b>${e(l.term)}, ${e(l.year)}</b> academic year at ${e(l.school.name)}.</p>
      ${l.fee ? `<p>The fees for the term are <b>${money(l.fee)}</b>. Please see the bursar for the full schedule of fees and payment options.</p>` : ''}
      <p>Please report to the school office with the pupil's birth certificate, passport photographs and the previous school's report. We look forward to welcoming your child.</p><div class="rsign"><div>Yours faithfully,</div><div class="line">Head Teacher</div></div></div>`;
  };
  A.admLetter = (el) => { location.hash = '#/admletter/' + el.dataset.id; };

  // ------------------------------------------------ AI tools
  MOD_PAGES.aitools = async (tab) => {
    const t = tab || 'comment', staff = isAdm(), tabs = [['comment', 'Report comment'], ['lesson', 'Lesson plan'], ['quiz', 'Quiz maker'], ['summary', 'Summarise']].concat(staff ? [['insights', 'School insights']] : []);
    const head = `<h1>AI Tools</h1><p class="muted">Drafts to save you time. You always check and decide: the AI never makes decisions about admission, discipline or promotion.</p>` + tabsBar('aitools', tabs, t);
    if (t === 'insights' && staff) return head + `<div class="card"><button data-act="aiInsights">Analyse this term</button><div id="aiOut" style="margin-top:12px"></div></div>`;
    if (t === 'comment') { const st = await G('/students'); return head + `<div class="card"><label>Pupil</label><select id="aiStu">${opts(st.map((s) => [s.id, s.name + (s.class_name ? ' (' + s.class_name + ')' : '')]))}</select><div class="bar"><button data-act="aiComment">Suggest a comment</button></div><div id="aiOut"></div></div>`; }
    if (t === 'lesson') return head + `<div class="card"><div class="row2"><div><label>Subject</label><input id="aiSub"></div><div><label>Class / level</label><input id="aiLvl"></div></div><label>Topic</label><input id="aiTopic" placeholder="e.g. Fractions: adding unlike denominators"><label>Lesson length (minutes)</label><input id="aiMin" type="number" value="40"><div class="bar"><button data-act="aiLesson">Write the lesson plan</button></div><div id="aiOut"></div></div>`;
    if (t === 'quiz') return head + `<div class="card"><div class="row2"><div><label>Subject</label><input id="aiSub"></div><div><label>Class / level</label><input id="aiLvl"></div></div><label>Topic</label><input id="aiTopic"><div class="row2"><div><label>How many questions</label><input id="aiN" type="number" value="5" min="1" max="10"></div><div><label>Type</label><select id="aiType"><option value="mcq">Multiple choice (A to D)</option><option value="tf">True / False</option><option value="mixed">Mixed</option></select></div></div><div class="bar"><button data-act="aiQuiz">Make the quiz</button></div><div id="aiOut"></div></div>`;
    return head + `<div class="card"><label>Paste the text (minutes, a letter, a policy...)</label><textarea id="aiText" rows="8"></textarea><div class="bar"><button data-act="aiSummary">Summarise</button></div><div id="aiOut"></div></div>`;
  };
  const aiRun = async (el, path, body, render) => { const out = $('#aiOut'); el.disabled = true; out.innerHTML = '<p class="muted">Working...</p>'; try { const r = path.startsWith('GET ') ? await G(path.slice(4)) : await api('POST', path, body); out.innerHTML = render(r) + `<p class="muted">${e(r.note || '')}</p>`; } catch (x) { out.innerHTML = `<p class="err">${e(x.message)}</p>`; } finally { el.disabled = false; } };
  const box = (t) => `<div class="card" style="white-space:pre-wrap;background:#f7f9fc">${e(t)}</div><button class="sm sec" data-act="aiCopy">Copy</button>`;
  A.aiCopy = (el) => { const t = el.previousElementSibling.innerText; navigator.clipboard && navigator.clipboard.writeText(t).then(() => toast('Copied.')); };
  A.aiComment = (el) => aiRun(el, '/ai/comment', { student_id: $('#aiStu').value }, (r) => box(r.comment));
  A.aiLesson = (el) => aiRun(el, '/ai/lesson', { subject: $('#aiSub').value, level: $('#aiLvl').value, topic: $('#aiTopic').value, minutes: $('#aiMin').value }, (r) => box(r.plan));
  A.aiQuiz = (el) => aiRun(el, '/ai/quiz', { subject: $('#aiSub').value, level: $('#aiLvl').value, topic: $('#aiTopic').value, count: $('#aiN').value, type: $('#aiType').value }, (r) => r.questions.map((q, i) => `<div class="card"><b>${i + 1}. ${e(q.q)}</b>${q.type === 'mcq' ? q.options.map((o, k) => `<div>${'ABCD'[k]}. ${e(String(o).replace(/^[A-D][.)]\s*/, ''))}</div>`).join('') : '<div>True / False</div>'}<div class="muted">Answer: <b>${e(q.answer)}</b>. ${e(q.why)}</div></div>`).join(''));
  A.aiSummary = (el) => aiRun(el, '/ai/summarise', { text: $('#aiText').value }, (r) => box(r.summary));
  A.aiInsights = (el) => aiRun(el, 'GET /ai/insights', null, (r) => `${r.narrative ? box(r.narrative) : ''}<ul>${r.bullets.map((b) => `<li>${e(b)}</li>`).join('')}</ul>${r.at_risk.length ? '<h3>Pupils who may need support</h3>' + table(['Pupil', 'Class', 'Average', 'Why'], r.at_risk.map((x) => [e(x.name), e(x.class), x.average, e(x.why)])) : ''}`);

  // ------------------------------------------------ Security monitor
  MOD_PAGES.secmon = async () => {
    const m = await G('/security/monitor');
    return `<h1>Security Monitor</h1><p class="muted">Failed sign-ins, sign-ins from new places, and accounts that should use two-step sign-in.</p>
      ${m.no_2fa.length ? `<div class="card" style="border-left:4px solid #c0392b"><b>${m.no_2fa.length} important account(s) without two-step sign-in</b>${m.no_2fa.map((u) => `<div>${e(u.name)} <span class="muted">(${e(u.role)}, ${e(u.username)})</span></div>`).join('')}<p class="muted">Ask each person to open Account security and turn it on.</p></div>` : '<div class="card"><b>All important accounts use two-step sign-in.</b></div>'}
      <h2>Addresses with failed sign-ins (7 days)</h2>${table(['Address', 'Failed tries', 'Accounts tried', 'Last', ''], m.by_ip.map((r) => [e(r.ip), r.n, r.accounts, fmtDT(r.last), r.suspicious ? '<span class="pill A">Suspicious</span>' : '']), 'No failed sign-ins.')}
      <h2>Sign-ins from a new address</h2>${table(['When', 'User', 'Change'], m.new_ip.map((r) => [fmtDT(r.created), e(r.username || ''), e(r.detail)]), 'None.')}
      <h2>Recent sign-ins</h2>${table(['When', 'User', 'Role', 'Address'], m.logins.map((r) => [fmtDT(r.created), e(r.username || ''), e(r.role || ''), e(r.ip || '')]), 'None.')}`;
  };

  // ------------------------------------------------ Sign out after being idle (protects shared computers)
  const IDLE = 30 * 60e3, WARN = 2 * 60e3; let last = Date.now(), warned = false;
  ['click', 'keydown', 'mousemove', 'touchstart', 'scroll'].forEach((ev) => addEventListener(ev, () => { if (!warned) last = Date.now(); }, { passive: true }));
  A.idleStay = () => { warned = false; last = Date.now(); const b = document.getElementById('idlebox'); if (b) b.remove(); };
  setInterval(async () => {
    if (!S.user || !S.user.id) return; const idle = Date.now() - last;
    if (idle > IDLE) { try { await fetch('/api/logout', { method: 'POST', headers: { 'x-requested-with': 'sms' } }); } catch { /* offline */ } location.reload(); }
    else if (idle > IDLE - WARN && !warned) { warned = true; const b = document.createElement('div'); b.id = 'idlebox'; b.className = 'offline-bar'; b.style.background = '#1F3864'; b.innerHTML = 'You will be signed out soon because you have been away. <button class="sm" data-act="idleStay" style="margin-left:10px">Stay signed in</button>'; document.body.appendChild(b); }
  }, 15000);
})();
