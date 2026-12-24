'use strict';
// School types, student profiles, conduct & remarks, houses & boarding, exeat. Loaded after modules.js.
const TYPE_LABELS = [['basic', 'Basic school (Creche to JHS)'], ['shs', 'Senior High School (WASSCE)'], ['international', 'International school (Cambridge / British style)'], ['combined', 'Combined (Basic + Senior High)'], ['university', 'University / tertiary (credit hours, GPA)']];
const RATE_OPTS = ['Excellent', 'Very Good', 'Good', 'Fair', 'Needs Improvement'].map((x) => [x, x]);
const isAdm = () => S.user.role === 'admin';

MOD_PAGES.schooltype = async () => {
  const c = await G('/schooltype');
  rc.stcat = c.catalog; S.gsCur = c.grading_system;
  setTimeout(() => gsFill(), 0);
  F.stype = async (form) => { const o = readForm(form); const change = o.grading_system && o.grading_system !== c.grading_system; if (change && !confirm('Use this grading system for marks and report cards? It replaces the current grading scale (marks already entered are kept; only the grade letters change).')) return; await api('PUT', '/schooltype', { type: o.type, curriculum: o.curriculum, grading_system: o.grading_system || undefined, boarding: !!form.elements.boarding.checked, houses: o.houses }); await boot(); toast('Saved.'); };
  F.sapply = async (form) => {
    const o = readForm(form), on = (n) => !!form.elements[n].checked;
    if (!confirm('Add the usual classes, subjects and grading for this school type? Nothing existing is deleted or renamed.')) return;
    const r = await api('POST', '/schooltype/apply', { type: o.type, classes: on('classes'), subjects: on('subjects'), grading: on('grading') });
    S.classes = await G('/classes'); S.subjects = await G('/subjects'); await boot(); toast(`Done: ${r.classes} classes and ${r.subjects} subjects added${r.grading ? ', grading updated' : ''}.`);
  };
  return `<h1>School Type &amp; Features</h1><p class="muted">Tell the portal what kind of school this is. It then sets up the matching classes, subjects and grading, and shows the right features (houses, boarding, programmes, conduct on the report card).</p>
    <div class="card"><h3 style="margin-top:0">1. Your school</h3><form data-form="stype">
      <label for="st_type">School type</label><select id="st_type" name="type">${opts(TYPE_LABELS, c.type)}</select>
      <label for="st_cur">Curriculum</label><select id="st_cur" name="curriculum" data-change="stCur">${opts(c.catalog.map((x) => [x.key, x.label]), c.curriculum)}</select>
      <label for="st_gs">Grading system <span class="muted">(the choices follow the curriculum above)</span></label><select id="st_gs" name="grading_system" data-change="stGs"></select>
      <div id="gsPrev" class="gsprev"></div>
      <label class="inl"><input type="checkbox" name="boarding"${c.boarding ? ' checked' : ''}> This school has boarding students (turns on Houses &amp; Boarding and Exeat)</label>
      <label for="st_h">Houses (one per line or separated by commas)</label><textarea id="st_h" name="houses" rows="3">${e(c.houses.join('\n'))}</textarea>
      <div class="bar"><button type="submit">Save</button></div><div class="err" id="merr"></div></form></div>
    <div class="card"><h3 style="margin-top:0">2. One-click setup</h3><p class="muted">Adds the standard classes and subjects, and sets the grading scale. Existing classes, subjects and marks are never deleted.</p>
      <form data-form="sapply"><label for="sa_type">Set up for</label><select id="sa_type" name="type">${opts(TYPE_LABELS, c.type)}</select>
      <label class="inl"><input type="checkbox" name="classes" checked> Add classes (${Object.values(c.presets).map((p) => p.classes).join(' / ')} for the four types)</label>
      <label class="inl"><input type="checkbox" name="subjects" checked> Add subjects</label>
      <label class="inl"><input type="checkbox" name="grading"> Replace the grading scale (Basic: HP/P/AP/D/B &middot; SHS: A1-F9 &middot; International: A*-U). You can edit it later in School Settings.</label>
      <div class="bar"><button type="submit">Apply setup</button></div></form></div>
    <div class="card"><h3 style="margin-top:0">What each type gets</h3><ul><li><b>Basic:</b> Creche to JHS 3, NaCCA-style subjects and grading, conduct, attitude and interest ratings on the report card.</li><li><b>Senior High:</b> SHS 1-3 by programme, WASSCE subjects and A1-F9 grading, houses, boarding, exeat, programme, placement number and track.</li><li><b>International:</b> Reception to Year 13, Cambridge-style subjects and A*-U grading, curriculum on the profile, houses and boarding.</li></ul></div>`;
};

// fills the grading-system list for the chosen curriculum and previews its bands
function gsFill() {
  const cs = $('#st_cur'), gs = $('#st_gs'); if (!cs || !gs || !rc.stcat) return;
  const cat = rc.stcat.find((x) => x.key === cs.value) || rc.stcat[0], keep = gs.value || S.gsCur;
  gs.innerHTML = '<option value="">Keep my current grading scale</option>' + cat.systems.map((x) => `<option value="${e(x.id)}"${x.id === keep ? ' selected' : ''}>${e(x.label)}</option>`).join(''); gsPrev();
}
function gsPrev() {
  const cs = $('#st_cur'), gs = $('#st_gs'), box = $('#gsPrev'); if (!box) return;
  const cat = rc.stcat.find((x) => x.key === cs.value) || rc.stcat[0], sys = cat.systems.find((x) => x.id === gs.value);
  box.innerHTML = sys ? `<p class="muted" style="margin:6px 0">${e(sys.note)}</p><div class="gschips">${[...sys.bands].reverse().map((b) => `<span class="gschip"><b>${e(b[1])}</b> ${b[0]}%+ <small>${e(b[2])}</small></span>`).join('')}</div>` : '<p class="muted" style="margin:6px 0">The grading scale you already have stays as it is.</p>';
}
A.stCur = () => { const gs = $('#st_gs'); if (gs) gs.value = ''; gsFill(); };
A.stGs = () => gsPrev();
MOD_PAGES.profile = async (arg) => {
  const cid = arg && arg !== 'all' ? arg : '', rows = rc.prof = await G('/profiles' + (cid ? '?class_id=' + cid : ''));
  const cfg = rc.stcfg = await G('/schooltype');
  return `<h1>Student Profiles</h1><p class="muted">Boarding status, house, programme, curriculum level and medical notes for each student.</p>
    <div class="bar"><select data-change="profClass">${classOpts(cid, 'All classes')}</select></div>
    ${table(['Student', 'Class', 'Residence', 'House', ...(cfg.type === 'basic' ? [] : ['Programme']), 'Level / track', ''], rows.map((s) => [`<b>${e(s.name)}</b><div class="muted">${e(s.code)}</div>`, e(s.class_name || ''), s.residence === 'Boarder' ? pill('Boarder') : 'Day', e(s.house || ''), ...(cfg.type === 'basic' ? [] : [e(s.programme || '')]), e([s.level, s.track].filter(Boolean).join(' / ')), isAdm() ? btn('profEdit', 'Edit', s.id) : '']), 'No students.')}`;
};
A.profClass = (el) => { location.hash = '#/profile/' + (el.value || 'all'); };
A.profEdit = (el) => {
  const s = find('prof', el.dataset.id), c = rc.stcfg;
  formModal('Profile: ' + s.name, [
    { n: 'residence', label: 'Residence', type: 'select', opts: [['Day', 'Day student'], ['Boarder', 'Boarder']], value: s.residence },
    ...(c.houses.length ? [{ n: 'house', label: 'House', type: 'select', opts: c.houses.map((h) => [h, h]), value: s.house, blank: 'None' }] : [{ n: 'house', label: 'House', value: s.house }]),
    ...(c.type === 'basic' ? [] : [{ n: 'programme', label: 'Programme', type: 'select', opts: c.programmes.map((p) => [p, p]), value: s.programme, blank: 'None' }]),
    ...(c.type === 'shs' || c.type === 'combined' ? [{ n: 'track', label: 'Track (Green / Gold)', type: 'select', opts: [['Green', 'Green'], ['Gold', 'Gold']], value: s.track, blank: 'None' }, { n: 'placement_no', label: 'CSSPS placement number', value: s.placement_no }] : []),
    ...(c.type === 'international' || c.type === 'combined' ? [{ n: 'level', label: 'Curriculum level (e.g. IGCSE, AS, A2, MYP)', value: s.level }] : []),
    { n: 'nationality', label: 'Nationality', value: s.nationality }, { n: 'religion', label: 'Religion', value: s.religion }, { n: 'medical', label: 'Medical notes / allergies', type: 'textarea', rows: 2, value: s.medical }],
  async (o) => { await api('PUT', '/profiles/' + s.id, o); done('Saved.'); });
};

MOD_PAGES.boarding = async () => {
  const b = await G('/boarding');
  return `<h1>Houses &amp; Boarding</h1>${kv([['Active students', b.total_students], ['Boarders', b.boarders], ['Day students', b.total_students - b.boarders], ['Houses', b.houses.length]])}
    <h2>By house</h2>${table(['House', 'Boarders', 'Day students in house'], b.houses.map((h) => [e(h.house), h.boarders, h.day]), 'No boarders recorded yet. Set a student to Boarder in Student Profiles.')}
    <h2>Boarders</h2>${table(['Student', 'Class', 'House'], b.list.map((s) => [`<b>${e(s.name)}</b> <span class="muted">${e(s.code)}</span>`, e(s.class_name || ''), e(s.house || '-')]), 'No boarders yet.')}`;
};

MOD_PAGES.exeat = async () => {
  const rows = rc.exe = await G('/exeat');
  return `<h1>Exeat &amp; Leave</h1><p class="muted">Permission for boarders to leave school. Requests from teachers and parents wait for the administrator's approval.</p>
    <div class="bar"><button data-act="exNew">+ New request</button></div>
    ${table(['Student', 'Type', 'Out', 'Back', 'Reason', 'Status', ''], rows.map((x) => [`<b>${e(x.student_name)}</b>`, e(x.kind), fmtDate(x.date_out), x.date_back ? fmtDate(x.date_back) : '', e(x.reason || ''), pill(x.status),
      isAdm() ? (x.status === 'Pending' ? btn('exDecide', 'Approve', x.id + ':Approved', '') + ' ' + btn('exDecide', 'Reject', x.id + ':Rejected') : x.status === 'Approved' ? btn('exDecide', 'Mark returned', x.id + ':Returned') : '') + ' ' + delb('/exeat', x.id, x.student_name || '') : (x.status === 'Pending' ? delb('/exeat', x.id, '', 'Cancel') : '')]), 'No requests yet.')}`;
};
A.exNew = async () => {
  let studs = []; try { studs = await G('/my-boarders'); } catch {}
  if (!studs.length) return toast('No boarders found. Set a student to Boarder in Student Profiles first.');
  formModal('New exeat / leave request', [{ n: 'student_id', label: 'Student', type: 'select', opts: studs.map((s) => [s.id, s.name]), req: 1 }, { n: 'kind', label: 'Type', type: 'select', opts: ['Exeat', 'Weekend leave', 'Medical leave', 'Vacation leave'].map((x) => [x, x]) },
    { n: 'date_out', label: 'Date going out', type: 'date', req: 1 }, { n: 'date_back', label: 'Date returning', type: 'date' }, { n: 'reason', label: 'Reason', type: 'textarea', rows: 2 }],
  async (o) => { const r = await api('POST', '/exeat', o); done(r.status === 'Approved' ? 'Approved and recorded.' : 'Request sent for approval.'); });
};
A.exDecide = async (el) => { const [id, status] = el.dataset.id.split(':'); await api('PUT', '/exeat/' + id, { status }); done('Updated.'); };
