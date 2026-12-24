'use strict';
// School portal front end. No inline handlers (CSP-safe): clicks use data-act, forms use data-form.
const $ = (s, r = document) => r.querySelector(s);
const e = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = { user: null, cfg: null, classes: [], subjects: [], busy: false };
const A = {};   // click actions
const F = {};   // form handlers

async function api(method, url, body) {
  const r = await fetch('/api' + url, { method, headers: { 'content-type': 'application/json', 'x-requested-with': 'sms' }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch {}
  if (r.status === 401 && S.user) { S.user = null; render(); throw new Error('Your session ended. Please log in again.'); }
  if (!r.ok) { const err = new Error((j && j.error) || 'Something went wrong.'); err.status = r.status; err.must_change = j && j.must_change; err.locked = !!(j && j.subscription_required); if (j && j.need_2fa_setup) { location.hash = '#/security'; } throw err; }
  return j;
}
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3200); }
const fail = (err) => toast(err.message || 'Error');
const money = (n) => (S.cfg ? S.cfg.currency : '') + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pill = (t) => `<span class="pill ${e(String(t).split(' ')[0])}">${e(t)}</span>`;
const opts = (list, sel, blank) => (blank ? `<option value="">${e(blank)}</option>` : '') + list.map(([v, l]) => `<option value="${e(v)}"${String(v) === String(sel) ? ' selected' : ''}>${e(l)}</option>`).join('');
const classOpts = (sel, blank) => opts(S.classes.map((c) => [c.id, c.name]), sel, blank);
function table(heads, rows, empty = 'Nothing to show yet.') {
  if (!rows.length) return `<p class="muted">${e(empty)}</p>`;
  return `<div class="tw"><table><thead><tr>${heads.map((h) => `<th>${e(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
const av = (k, i, n, s) => (typeof avatar === 'function' ? avatar(k, i, n, s) : '');
const fmtDate = (d) => (d ? e(String(d).slice(0, 10)) : '');

// ---------------------------------------------------------------- modal helpers
function modal(html, wide) {
  closeModal();
  const o = document.createElement('div'); o.className = 'overlay'; o.id = 'modal';
  o.innerHTML = `<div class="modal${wide ? ' wide' : ''}" role="dialog" aria-modal="true">${html}</div>`;
  o.addEventListener('mousedown', (ev) => { if (ev.target === o) closeModal(); });
  document.body.appendChild(o);
  const f = $('input,select,textarea', o); if (f) f.focus();
}
function closeModal() { const m = $('#modal'); if (m) m.remove(); }
function field(f) {
  const v = f.value ?? '', id = 'f_' + f.n;
  let input;
  if (f.type === 'select') input = `<select id="${id}" name="${f.n}">${opts(f.opts, v, f.blank)}</select>`;
  else if (f.type === 'multi') input = `<select id="${id}" name="${f.n}" multiple size="6">${f.opts.map(([val, l]) => `<option value="${e(val)}"${(f.value || []).map(String).includes(String(val)) ? ' selected' : ''}>${e(l)}</option>`).join('')}</select><span class="muted">Hold Ctrl (or Cmd) to select more than one.</span>`;
  else if (f.type === 'photo') input = typeof photoField === 'function' ? photoField(f) : '';
  else if (f.type === 'textarea') input = `<textarea id="${id}" name="${f.n}" rows="${f.rows || 4}">${e(v)}</textarea>`;
  else input = `<input id="${id}" name="${f.n}" type="${f.type || 'text'}" value="${e(v)}"${f.step ? ` step="${f.step}"` : ''}${f.req ? ' required' : ''}${f.type === 'password' ? ' autocomplete="new-password"' : ''}>`;
  return `<label for="${id}">${e(f.label)}</label>${input}`;
}
function formModal(title, fields, onSubmit, submitText = 'Save', note = '') {
  F._modal = onSubmit;
  modal(`<h2 style="margin-top:0">${e(title)}</h2>${note ? `<p class="muted">${e(note)}</p>` : ''}<form data-form="_modal">${fields.map(field).join('')}<div class="err" id="merr"></div>
    <div class="bar" style="justify-content:flex-end"><button type="button" class="sec" data-act="close">Cancel</button><button type="submit">${e(submitText)}</button></div></form>`);
}
function readForm(form) {
  const o = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.multiple) o[el.name] = [...el.selectedOptions].map((x) => x.value);
    else o[el.name] = el.value;
  }
  return o;
}
function secretModal(title, rows) {
  modal(`<h2 style="margin-top:0">${e(title)}</h2><p class="muted">Copy and give these to the user now. Passwords are not stored in readable form and cannot be shown again. The user must change the password at first login.</p>
    ${table(['Name', 'Username', 'Temporary password'], rows.map((r) => [e(r.name || ''), `<b>${e(r.username)}</b>`, `<code style="font-size:15px">${e(r.temp_password)}</code>`]))}
    <div class="bar noprint" style="justify-content:flex-end"><button class="sec" data-act="print">Print</button><button data-act="close">Done</button></div>`, true);
}

// ---------------------------------------------------------------- shell, nav, router
const NAV = {
  admin: [['dash', 'Dashboard'], ['students', 'Students'], ['users', 'Users & Parents'], ['setup', 'Classes & Subjects'], ['assign', 'Teacher Assignments'], ['results', 'Results'], ['analysis', 'Subject Analysis'],
    ['fees', 'Fees & Payments'], ['clubs', 'Clubs'], ['notices', 'Notices & Events'], ['messages', 'Messages'], ['settings', 'School Settings'], ['audit', 'Audit & Backup']],
  teacher: [['dash', 'Dashboard'], ['work', 'My Classes'], ['clubs', 'Clubs'], ['notices', 'Notices & Events'], ['messages', 'Messages']],
  bursar: [['dash', 'Dashboard'], ['fees', 'Fees & Payments'], ['notices', 'Notices & Events'], ['messages', 'Messages']],
  hr: [['dash', 'Dashboard'], ['notices', 'Notices & Events']], nurse: [['dash', 'Dashboard'], ['notices', 'Notices & Events']], librarian: [['dash', 'Dashboard'], ['notices', 'Notices & Events']], examofficer: [['dash', 'Dashboard'], ['notices', 'Notices & Events']], transportmgr: [['dash', 'Dashboard'], ['notices', 'Notices & Events']],
  parent: [['dash', 'Dashboard'], ['children', 'My Children'], ['fees', 'Fees'], ['clubs', 'Clubs'], ['notices', 'Notices & Events'], ['messages', 'Messages']],
  student: [['dash', 'Dashboard'], ['children', 'My Results'], ['clubs', 'Clubs'], ['notices', 'Notices & Events'], ['messages', 'Messages']],
};
function navHtml(items, page, unread) {
  const link = ([k, l]) => `<a href="#/${k}" class="${page === k || (page === 'report' && k === 'children') ? 'on' : ''}">${e(l)}${k === 'messages' && unread ? `<span class="badge">${unread}</span>` : ''}</a>`;
  let out = '', cur = null;
  const flush = () => { if (cur) { out += `<details class="ng"${cur.items.some(([k]) => k === page) || (S.navOpen && S.navOpen.has(cur.t)) ? ' open' : ''}><summary data-act="navg" data-id="${e(cur.t)}">${e(cur.t)}</summary>${cur.items.map(link).join('')}</details>`; cur = null; } };
  for (const it of items) { if (it[0] === '#') { flush(); cur = { t: it[1], items: [] }; } else if (cur) cur.items.push(it); else out += link(it); }
  flush(); return out;
}
const ROLE = { admin: 'Administrator', headmaster: 'Headmaster / Head Teacher', developer: 'Developer', teacher: 'Teacher', bursar: 'Bursar / Accountant', hr: 'HR Officer', nurse: 'Nurse / Clinic Officer', librarian: 'Librarian', examofficer: 'Examination Officer', transportmgr: 'Transport Manager', parent: 'Parent / Guardian', student: 'Student' };
const route = () => { const h = location.hash.replace(/^#\/?/, '').split('/'); return { page: h[0] || 'dash', arg: h.slice(1).join('/') || undefined }; };

async function boot() {
  try {
    const me = await api('GET', '/me');
    S.user = me.user; S.cfg = me.settings;
    if (S.user.role === 'developer') { S.classes = []; S.subjects = []; S.access = {}; } else if (!S.user.must_change) { try { [S.classes, S.subjects] = await Promise.all([api('GET', '/classes'), api('GET', '/subjects')]); } catch (err) { if (!err.locked) throw err; S.classes = []; S.subjects = []; } } // an expired subscription must not look like a logout
    if (S.user.role !== 'developer' && !S.user.must_change) { try { S.access = await api('GET', '/my-access'); } catch { S.access = {}; } }
    if (typeof applyBrand === 'function') await applyBrand();
  } catch { S.user = null; }
  render();
}
async function render() {
  const app = $('#app');
  if (typeof applyBrand === 'function' && !S.brand) await applyBrand();
  if (!S.user) return loginView(app);
  if (S.user.must_change) return changePwView(app, true);
  const { page, arg } = route(), nav = NAV[S.user.role] || [['dash', 'Console']];
  let unread = 0; try { unread = (await api('GET', '/dashboard')).unread; } catch {}
  if (typeof beforePage === 'function') await beforePage();
  app.innerHTML = `<div class="top noprint"><button data-act="menu" aria-label="Menu">&#9776;</button><b>${e(S.cfg.school_name)}</b></div>
    <div class="shell"><nav class="noprint" id="nav"><div class="brand">${e(S.cfg.school_name)}</div><div class="sub">${e(S.cfg.term)} &middot; ${e(S.cfg.year)}</div>
    ${navHtml(typeof buildNav === 'function' ? buildNav(nav) : nav, page, unread)}
    <div class="me"><b>${e(S.user.name)}</b><br><span style="color:#aebbd6">${e(ROLE[S.user.real_role || S.user.role])}</span>
    <button data-act="sec">Account security</button><button data-act="pw">Change password</button><button data-act="logout">Log out</button></div></nav><main id="main"><p class="muted">Loading...</p></main></div>`;
  const pages = { ...(typeof MOD_PAGES === 'object' ? MOD_PAGES : {}), dash, students, users, setup, assign, results, analysis, fees, clubs, notices, messages, settings, audit, work, children, report };
  const fn = pages[page] || dash;
  try { $('#main').innerHTML = (typeof banner === 'function' ? banner() : '') + await fn(arg); if (typeof brandLogo === 'function') brandLogo(); if (typeof fn.after === 'function') fn.after(arg); if (typeof assistantMount === 'function') assistantMount(); } catch (err) { if (err.locked && typeof lockView === 'function') { $('#main').innerHTML = lockView(); if (typeof brandLogo === 'function') brandLogo(); return; }
    $('#main').innerHTML = `<div class="card"><h2 style="margin-top:0">Cannot open this page</h2><p>${e(err.message)}</p></div>`; }
}
window.addEventListener('hashchange', () => { $('#nav')?.classList.remove('open'); if (S.user && !S.user.must_change) render(); });

// ---------------------------------------------------------------- login & password
async function loginView(app) {
  let pub = { school_name: 'School Portal', motto: '' };
  try { pub = await api('GET', '/public'); } catch {}
  app.innerHTML = `<div class="login"><div class="box"><div class="crest" aria-hidden="true">${e(pub.school_name.split(/\s+/).map((w) => w[0]).join('').slice(0, 3))}</div>
    <h1>${e(pub.school_name)}</h1><span class="muted">${e(pub.motto || 'Sign in to the school portal')}</span>
    <form data-form="login"><label for="u">Username</label><input id="u" name="username" autocomplete="username" required autofocus>
    <label for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" required>
    <div class="err" id="lerr"></div><button style="width:100%;margin-top:6px" type="submit">Log in</button></form>
    <p class="muted" style="margin-top:14px">Parents, teachers, students, the bursar and the administrator all sign in here. Forgot your password? Ask the school office to reset it.</p><p class="muted"><a href="/school.html">School website and online application</a></p></div></div>`;
  if (typeof brandLogo === 'function') brandLogo();
}
F.login = async (form) => {
  const o = readForm(form), btn = $('button', form); btn.disabled = true;
  try {
    const r = await api('POST', '/login', o);
    if (r.need_2fa) { S.ticket = r.ticket; return twoFaView(); }
    await boot(); location.hash = '#/dash';
  } catch (err) { $('#lerr').textContent = err.message; btn.disabled = false; }
};
function twoFaView() {
  $('.login .box form').outerHTML = `<form data-form="twofa"><h2 style="margin:8px 0">Two-step sign-in</h2><p class="muted">Open your authenticator app and type the 6-digit code. Lost your phone? Use one of your recovery codes instead.</p>
    <label for="tc">Code</label><input id="tc" name="code" inputmode="numeric" autocomplete="one-time-code" required autofocus><div class="err" id="lerr"></div><button style="width:100%;margin-top:6px" type="submit">Verify</button>
    <p class="muted"><a href="#" data-act="reload">Start again</a></p></form>`;
}
A.reload = (el, ev) => { if (ev) ev.preventDefault(); location.reload(); };
F.twofa = async (form) => {
  const o = readForm(form), btn = $('button', form); btn.disabled = true;
  try { await api('POST', '/login/2fa', { ticket: S.ticket, code: o.code }); S.ticket = null; await boot(); location.hash = '#/dash'; }
  catch (err) { $('#lerr').textContent = err.message; btn.disabled = false; }
};
function changePwView(app, forced) {
  app.innerHTML = `<div class="login"><div class="box"><h1>${forced ? 'Choose a new password' : 'Change password'}</h1>
    <span class="muted">${forced ? 'For security you must replace your temporary password before continuing.' : ''}</span>
    <form data-form="pw"><label for="c">Current password</label><input id="c" name="current" type="password" autocomplete="current-password" required>
    <label for="n">New password (8+ characters, letters and numbers)</label><input id="n" name="next" type="password" autocomplete="new-password" required>
    <label for="n2">Repeat new password</label><input id="n2" name="again" type="password" autocomplete="new-password" required>
    <div class="err" id="perr"></div><button style="width:100%;margin-top:6px">Save password</button></form>
    <button class="sec" style="width:100%;margin-top:8px" data-act="logout">Log out</button></div></div>`;
}
F.pw = async (form) => {
  const o = readForm(form);
  if (o.next !== o.again) return ($('#perr').textContent = 'The two new passwords do not match.');
  try { await api('POST', '/password', { current: o.current, next: o.next }); toast('Password changed.'); await boot(); location.hash = '#/dash'; }
  catch (err) { $('#perr').textContent = err.message; }
};
A.pw = () => changePwView($('#app'), false);
A.logout = async () => { try { await api('POST', '/logout'); } catch {} S.user = null; location.hash = ''; render(); };
A.menu = () => $('#nav').classList.toggle('open');
A.close = closeModal;
A.print = () => window.print();
A.sec = () => { location.hash = '#/security'; };

// ---------------------------------------------------------------- dashboard
async function dash() {
  if (S.user.role === 'developer') return MOD_PAGES.devconsole();
  if (typeof MOD_PAGES === 'object' && typeof MOD_PAGES.dashx === 'function') { try { return await MOD_PAGES.dashx(); } catch (x) { console.error(x); } }
  const d = await api('GET', '/dashboard'), n = (await api('GET', '/notices')).slice(0, 4);
  return `<h1>Welcome, ${e(S.user.name)}</h1><p class="muted">${e(d.term)} &middot; ${e(d.year)}</p>
    <div class="grid">${d.cards.map(([l, v]) => `<div class="kpi"><span>${e(l)}</span><b>${e(v)}</b></div>`).join('')}</div>
    ${d.unread ? `<p><a href="#/messages">You have ${d.unread} unread message${d.unread > 1 ? 's' : ''}.</a></p>` : ''}
    ${typeof dashAlerts === 'function' ? await dashAlerts() : ''}
    <h2>Latest notices</h2>${n.length ? n.map(noticeCard).join('') : '<p class="muted">No notices yet.</p>'}`;
}
const noticeCard = (n) => `<div class="msg"><b>${e(n.title)}</b> ${n.event_date ? `<span class="pill L">Event: ${fmtDate(n.event_date)}</span>` : ''}<div class="muted">${e(n.author || '')} &middot; ${fmtDate(n.created)} &middot; for ${e(n.audience === 'class' ? n.class_name : n.audience)}</div><div>${e(n.body || '').replace(/\n/g, '<br>')}</div></div>`;

// ---------------------------------------------------------------- students (admin)
let stuCache = [];
async function students() {
  stuCache = await api('GET', '/students');
  return `<h1>Students</h1><div class="bar"><input class="grow" id="stuq" placeholder="Search name or ID" data-input="stusearch"><select id="stucls" data-change="stusearch">${classOpts('', 'All classes')}</select>
    <button data-act="stuNew">+ Add student</button><button class="sec" data-act="stuImport">Import (paste CSV)</button></div><div id="stulist">${stuTable(stuCache)}</div>`;
}
const stuTable = (rows) => table(['ID', 'Name', 'Class', 'Gender', 'Guardian', 'Contact', 'Status', ''], rows.map((s) => [e(s.code), `<span class="who">${av('student', s.id, s.name, 30)}${e(s.name)}</span>`, e(s.class_name), e(s.gender), e(s.guardian), e(s.contact), pill(s.status), `<button class="sm sec" data-act="stuEdit" data-id="${s.id}">Edit</button>  <a class="btn sm sec" href="#/transcript/${s.id}">Transcript</a> <button class="sm sec" data-act="photoSet" data-kind="student" data-id="${s.id}" data-name="${e(s.name)}">Photo</button>${S.user.role === 'admin' ? ' ' + delb('/students', s.id, s.name) : ''}`]));
A.stusearch = () => {
  const t = $('#stuq').value.toLowerCase(), c = $('#stucls').value;
  $('#stulist').innerHTML = stuTable(stuCache.filter((s) => (!t || (s.name + s.code).toLowerCase().includes(t)) && (!c || String(s.class_id) === c)));
};
const stuFields = (s = {}) => [{ n: 'name', label: 'Full name', value: s.name, req: true }, { n: 'gender', label: 'Gender', type: 'select', value: s.gender, opts: [['Male', 'Male'], ['Female', 'Female']], blank: '-' },
  { n: 'dob', label: 'Date of birth', type: 'date', value: s.dob }, { n: 'class_id', label: 'Class', type: 'select', value: s.class_id, opts: S.classes.map((c) => [c.id, c.name]), blank: 'Choose class' },
  { n: 'guardian', label: 'Parent / guardian', value: s.guardian }, { n: 'contact', label: 'Contact phone', value: s.contact }, { n: 'notes', label: 'Notes', value: s.notes },
  { n: '_photo', label: 'Student photo (optional)', type: 'photo', kind: 'student', ref: s.id, who: s.name },
  ...(s.id ? [{ n: 'status', label: 'Status', type: 'select', value: s.status, opts: ['Active', 'Left', 'Suspended', 'Graduated'].map((x) => [x, x]) }] : [])];
A.stuNew = () => formModal('Add student', stuFields(), async (o) => { const r = await api('POST', '/students', o); if (typeof pfUpload === 'function') await pfUpload('student', r.id); toast('Student added.'); render(); });
A.stuEdit = (el) => { const s = stuCache.find((x) => x.id === +el.dataset.id); formModal('Edit student ' + s.code, stuFields(s), async (o) => { await api('PUT', '/students/' + s.id, o); if (typeof pfUpload === 'function') await pfUpload('student', s.id); toast('Saved.'); render(); }); };
A.stuImport = () => formModal('Import students', [{ n: 'csv', label: 'One student per line: name, gender, date of birth, class, guardian, contact', type: 'textarea', rows: 9, value: 'Ama Mensah,Female,2012-03-04,JHS 1,Mr Mensah,0244000000' }],
  async (o) => { const r = await api('POST', '/students/import', o); closeModal(); toast(`${r.imported} imported.`); if (r.errors.length) modal(`<h2 style="margin-top:0">Some rows were skipped</h2><p>${r.errors.map(e).join('<br>')}</p><button data-act="close">OK</button>`); render(); }, 'Import',
  'Class names must match exactly (for example JHS 1). Student IDs are created automatically.');

// ---------------------------------------------------------------- users (admin)
let userCache = [];
async function users() {
  const [u, st] = await Promise.all([api('GET', '/users'), api('GET', '/students')]); userCache = u; S.allStudents = st;
  return `<h1>Users & Parents</h1><div class="bar"><button data-act="userNew">+ Add user</button><button class="sec" data-act="stuAccounts">Create student accounts</button></div>
    <p class="muted">Every person logs in with a username and a temporary password that you give them. They must change it the first time.</p>
    ${table(['Name', 'Username', 'Role', 'Children', 'Last login', 'Status', ''], u.map((x) => [`<span class="who">${av('user', x.id, x.name, 30)}${e(x.name)}</span>`, e(x.username), e(ROLE[x.role]), (x.children || []).map((c) => e(c.name)).join(', '), fmtDate(x.last_login), x.active ? pill('active') : pill('Left'),
      `<button class="sm sec" data-act="userEdit" data-id="${x.id}">Edit</button> <button class="sm sec" data-act="userReset" data-id="${x.id}">Reset password</button> <button class="sm sec" data-act="photoSet" data-kind="user" data-id="${x.id}" data-name="${e(x.name)}">Photo</button> ${x.id === S.user.id ? '' : delb('/users', x.id, x.name)}`]))}`;
}
A.userNew = () => formModal('Add user', [{ n: 'role', label: 'Role', type: 'select', opts: Object.entries(ROLE).filter(([k]) => !['student', 'developer'].includes(k)), value: 'parent' }, { n: 'name', label: 'Full name', req: true }, { n: 'username', label: 'Username (letters, numbers, dot)', req: true },
  { n: 'phone', label: 'Phone' }, { n: 'children', label: 'Children (for parents)', type: 'multi', opts: S.allStudents.map((s) => [s.id, `${s.name} (${s.class_name || '-'})`]), value: [] },
  { n: '_photo', label: 'Photo (optional)', type: 'photo', kind: 'user' }],
  async (o) => { const r = await api('POST', '/users', o); if (typeof pfUpload === 'function') await pfUpload('user', r.id); closeModal(); secretModal('Account created', [{ name: o.name, username: r.username, temp_password: r.temp_password }]); render(); }, 'Create account');
A.userEdit = (el) => { const u = userCache.find((x) => x.id === +el.dataset.id);
  formModal('Edit ' + u.username, [{ n: 'name', label: 'Full name', value: u.name, req: true }, { n: 'phone', label: 'Phone', value: u.phone }, { n: 'active', label: 'Account', type: 'select', value: u.active ? '1' : '0', opts: [['1', 'Active'], ['0', 'Disabled']] },
    { n: '_photo', label: 'Photo', type: 'photo', kind: 'user', ref: u.id, who: u.name },
    ...(u.role === 'parent' ? [{ n: 'children', label: 'Children', type: 'multi', opts: S.allStudents.map((s) => [s.id, `${s.name} (${s.class_name || '-'})`]), value: (u.children || []).map((c) => c.id) }] : [])],
  async (o) => { await api('PUT', '/users/' + u.id, { name: o.name, phone: o.phone, active: o.active === '1', children: o.children }); if (typeof pfUpload === 'function') await pfUpload('user', u.id); toast('Saved.'); render(); }); };
A.userReset = async (el) => { if (!confirm('Reset this password? The old one stops working immediately.')) return; try { const r = await api('POST', `/users/${el.dataset.id}/reset`); secretModal('Password reset', [{ name: '', ...r }]); } catch (x) { fail(x); } };
A.stuAccounts = async () => { if (!confirm('Create a login for every active student who does not have one?')) return; try { const r = await api('POST', '/student-accounts'); if (!r.length) return toast('Every student already has an account.'); secretModal(`${r.length} student accounts created`, r); render(); } catch (x) { fail(x); } };

// ---------------------------------------------------------------- classes and subjects
async function setup() {
  [S.classes, S.subjects] = await Promise.all([api('GET', '/classes'), api('GET', '/subjects')]);
  return `<h1>Classes & Subjects</h1><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr))"><div><h2>Classes and fees per term</h2><div class="bar"><button data-act="clsNew">+ Add class</button></div>
    ${table(['Class', 'Fee per term', ''], S.classes.map((c) => [e(c.name), money(c.fee), `<button class="sm sec" data-act="clsEdit" data-id="${c.id}">Edit</button> ${delb('/classes', c.id, c.name)}`]))}</div>
    <div><h2>Subjects</h2><div class="bar"><button data-act="subNew">+ Add subject</button></div>
    ${table(['Subject', ''], S.subjects.map((s) => [e(s.name), `<button class="sm sec" data-act="subEdit" data-id="${s.id}">Rename</button> ${delb('/subjects', s.id, s.name)}`]))}</div></div>`;
}
A.clsNew = () => formModal('Add class', [{ n: 'name', label: 'Class name', req: true }, { n: 'fee', label: 'Fee per term', type: 'number', step: '0.01', value: 0 }], async (o) => { await api('POST', '/classes', o); render(); });
A.clsEdit = (el) => { const c = S.classes.find((x) => x.id === +el.dataset.id); formModal('Edit class', [{ n: 'name', label: 'Class name', value: c.name }, { n: 'fee', label: 'Fee per term', type: 'number', step: '0.01', value: c.fee }], async (o) => { await api('PUT', '/classes/' + c.id, o); render(); }); };
A.subNew = () => formModal('Add subject', [{ n: 'name', label: 'Subject name', req: true }], async (o) => { await api('POST', '/subjects', o); render(); });
A.subEdit = (el) => { const s = S.subjects.find((x) => x.id === +el.dataset.id); formModal('Rename subject', [{ n: 'name', label: 'Subject name', value: s.name }], async (o) => { await api('PUT', '/subjects/' + s.id, o); render(); }); };

// ---------------------------------------------------------------- assignments
async function assign() {
  const [a, t, sm] = await Promise.all([api('GET', '/assignments'), api('GET', '/teachers'), api('GET', '/assignments/summary')]); S.teachers = t;
  const byT = sm.filter((x) => x.links.length || x.class_teacher_of.length);
  return `<h1>Teacher Assignments</h1><p class="muted">Pick a teacher, tick every subject and every class they teach, and they can enter marks for each subject in each class. Only the <b>class teacher</b> of a class takes its daily attendance.</p>
    <div class="bar"><button data-act="asgNew">+ Assign teacher</button></div>
    <h3>Who teaches what</h3>${byT.length ? table(['Teacher', 'Subjects and classes', 'Class teacher of', ''], byT.map((x) => {
      const subs = {}; x.links.filter((l) => l.active).forEach((l) => { (subs[l.subject_name] = subs[l.subject_name] || []).push(l.class_name); });
      return [e(x.name), Object.keys(subs).map((k) => `<b>${e(k)}</b>: ${subs[k].map(e).join(', ')}`).join('<br>') || '<span class="muted">none</span>', x.class_teacher_of.length ? x.class_teacher_of.map((c) => pill(c.name)).join(' ') : '<span class="muted">No</span>',
        `<button class="sm sec" data-act="asgEdit" data-id="${x.teacher_id}">Edit</button>`];
    })) : '<p class="muted">No teacher has been assigned yet.</p>'}
    <h3>All assignment lines</h3>${table(['Teacher', 'Class', 'Subject', 'Term', 'Year', 'Status', ''], a.map((x) => [e(x.teacher_name), e(x.class_name), e(x.subject_name), e(x.term), e(x.year), x.active ? pill('active') : pill('Left'),
      `<button class="sm sec" data-act="asgToggle" data-id="${x.id}" data-on="${x.active ? 0 : 1}">${x.active ? 'Disable' : 'Enable'}</button> <button class="sm danger" data-act="asgDel" data-id="${x.id}">Delete</button>`]))}`;
}
const chk = (name, list, on = []) => `<div class="chk">${list.map(([v, l]) => `<label class="ck"><input type="checkbox" name="${name}" value="${e(v)}"${on.includes(+v) ? ' checked' : ''}> ${e(l)}</label>`).join('')}</div>`;
async function asgModal(tid) {
  const sm = await api('GET', '/assignments/summary'), cur = tid ? sm.find((x) => x.teacher_id === +tid) : null;
  const subOn = cur ? [...new Set(cur.links.filter((l) => l.active).map((l) => l.subject_id))] : [], clsOn = cur ? [...new Set(cur.links.filter((l) => l.active).map((l) => l.class_id))] : [], ctOn = cur ? cur.class_teacher_of.map((c) => c.id) : [];
  const cls = S.classes.map((c) => [c.id, c.name]);
  modal(`<h2 style="margin-top:0">Assign teacher</h2><form data-form="asgBulk">
    <label for="at">Teacher</label><select id="at" name="teacher_id">${opts(S.teachers.map((t) => [t.id, t.name]), tid || '', 'Choose teacher')}</select>
    <label>Subjects this teacher teaches <span class="muted">(tick one or more)</span></label>${chk('subject_ids', S.subjects.map((x) => [x.id, x.name]), subOn)}
    <label>Classes this teacher teaches them in <span class="muted">(tick one or more)</span></label>${chk('class_ids', cls, clsOn)}
    <p class="muted" style="margin:4px 0">Every ticked subject is assigned in every ticked class.</p>
    <label>Is this teacher a class teacher?</label><div class="chk"><label class="ck"><input type="radio" name="class_teacher" value="0"${ctOn.length ? '' : ' checked'}> No</label><label class="ck"><input type="radio" name="class_teacher" value="1"${ctOn.length ? ' checked' : ''}> Yes</label></div>
    <div id="ctbox" ${ctOn.length ? '' : 'hidden'}><label>Class teacher of <span class="muted">(only the class teacher takes the class attendance)</span></label>${chk('ct_ids', cls, ctOn)}</div>
    <div class="grid" style="grid-template-columns:1fr 1fr"><div><label for="at2">Term</label><select id="at2" name="term">${opts(['Term 1', 'Term 2', 'Term 3'].map((x) => [x, x]), S.cfg.term)}</select></div><div><label for="at3">Academic year</label><input id="at3" name="year" value="${e(S.cfg.year)}"></div></div>
    <div class="err" id="merr"></div><div class="bar" style="justify-content:flex-end"><button type="button" class="sec" data-act="close">Cancel</button><button type="submit">Save assignment</button></div></form>`, true);
}
A.asgNew = () => asgModal();
A.asgEdit = (el) => asgModal(el.dataset.id);
document.addEventListener('change', (ev) => { if (ev.target.name === 'class_teacher') { const b = $('#ctbox'); if (b) b.hidden = ev.target.value !== '1'; } });
F.asgBulk = async (form) => {
  const v = (n) => [...form.querySelectorAll(`[name="${n}"]:checked`)].map((x) => +x.value), ct = form.querySelector('[name=class_teacher]:checked').value === '1';
  const r = await api('POST', '/assignments/bulk', { teacher_id: +form.teacher_id.value, subject_ids: v('subject_ids'), class_ids: v('class_ids'), class_teacher: ct, class_teacher_class_ids: ct ? v('ct_ids') : [], term: form.term.value, year: form.year.value });
  closeModal(); done(`Saved: ${r.added} new subject-class assignment(s)${r.class_teacher_of ? `, class teacher of ${r.class_teacher_of} class(es)` : ''}.${r.replaced.length ? ' Replaced: ' + r.replaced.join(', ') + '.' : ''}`);
};
A.asgToggle = async (el) => { try { await api('PUT', '/assignments/' + el.dataset.id, { active: el.dataset.on === '1' }); render(); } catch (x) { fail(x); } };
A.asgDel = async (el) => { if (!confirm('Delete this assignment? Marks already entered are kept.')) return; try { await api('DELETE', '/assignments/' + el.dataset.id); render(); } catch (x) { fail(x); } };

// ---------------------------------------------------------------- teacher work: marks + attendance
async function work(id) {
  const asg = await api('GET', '/assignments');
  if (!id) return `<h1>My Classes</h1>${asg.length ? `<div class="grid">${asg.map((a) => `<div class="card" style="margin:0"><h3>${e(a.class_name)}</h3><div>${e(a.subject_name)}</div><div class="muted">${e(a.term)} &middot; ${e(a.year)}</div>
      <div class="bar"><a class="btn" href="#/work/${a.id}">Open</a></div></div>`).join('')}</div>` : '<p class="muted">No classes have been assigned to you yet. Please contact the school office.</p>'}`;
  const a = asg.find((x) => x.id === +id); if (!a) throw new Error('That class is not assigned to you.');
  const cfg = S.cfg;
  const head = `<h1>${e(a.class_name)} &middot; ${e(a.subject_name)}</h1><p class="muted">${e(a.term)} ${e(a.year)} &middot; <a href="#/work">Back to my classes</a></p>`;
  const rows = await api('GET', '/marks?assignment_id=' + a.id), RL = (await api('GET', '/report/remarks').catch(() => ({ teacher: [] }))).teacher;
  return head + `<p class="muted">Enter marks out of: Test 1 (${cfg.max_t1}), Test 2 (${cfg.max_t2}), Project (${cfg.max_proj}), Exam (${cfg.max_exam}, scaled by ${cfg.exam_factor}). Leave blank if not yet available.</p>
    <div class="tw"><table><thead><tr><th>Student</th><th>Test 1</th><th>Test 2</th><th>Project</th><th>Exam</th><th>Class work</th><th>Exam scaled</th><th>Final</th><th>Grade</th><th>Teacher's remark</th></tr></thead><tbody>
    ${rows.map((r) => `<tr data-sid="${r.id}" data-name="${e(r.name)}"><td>${e(r.name)}<div class="muted">${e(r.code)}</div></td>${['t1', 't2', 'proj', 'exam'].map((k) => `<td><input type="number" class="mk" data-k="${k}" min="0" max="${cfg['max_' + k]}" step="0.5" value="${e(r[k])}"></td>`).join('')}
    <td>${r.complete ? r.cw : ''}</td><td>${r.complete ? r.exam_scaled : ''}</td><td><b>${r.complete ? r.final : ''}</b></td><td>${r.complete ? e(r.grade) : ''}</td><td><select class="mk" data-k="trem" aria-label="Remark for ${e(r.name)}"><option value="">Choose remark</option>${RL.map((x) => `<option${x === r.trem ? ' selected' : ''}>${e(x)}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table></div>
    <p class="muted">Remarks come from a fixed list. The class teacher also chooses the overall remark for each student in <a href="#/reportentry">Report Entry</a>.</p>
    <div class="bar"><button data-act="saveMarks" data-id="${a.id}">Save marks</button></div>`;
}
A.saveMarks = async (el) => {
  const rows = [...document.querySelectorAll('tr[data-sid]')].map((tr) => { const o = { student_id: +tr.dataset.sid, name: tr.dataset.name }; tr.querySelectorAll('.mk').forEach((i) => (o[i.dataset.k] = i.value)); return o; });
  try { const r = await api('POST', '/marks', { assignment_id: +el.dataset.id, rows }); if (r.queued) { toast('No connection. Saved on this phone; it will be sent automatically when you are back online.'); return; } if (r.errors.length) modal(`<h2 style="margin-top:0">Some marks were not saved</h2><p>${r.errors.map(e).join('<br>')}</p><button data-act="close">OK</button>`); else toast(`Marks saved for ${r.saved} students.`); render(); } catch (x) { fail(x); }
};

// ---------------------------------------------------------------- results (admin)
let resCache = [];
async function results() {
  const cid = S.resClass || (S.classes[0] && S.classes[0].id);
  resCache = cid ? await api('GET', '/results?class_id=' + cid) : [];
  const st = (r) => (r.status === 'Official' ? 'Published' : r.flow === 'Submitted' ? 'Waiting for the head' : 'Draft');
  return `<h1>Results</h1><p class="muted">${e(S.cfg.term)} ${e(S.cfg.year)}. The class teacher signs the report, then the head adds remarks, attaches the bill and publishes it in <a href="#/reportentry/${cid || ''}">Report Entry</a>. Parents and students see a report card only after it is published.</p>
    <div class="bar"><select id="rescls" data-change="resCls">${classOpts(cid)}</select><a class="btn" href="#/reportentry/${cid || ''}">Open Report Entry</a>${S.user.role === 'admin' ? '<button class="sec" data-act="resWithdraw">Withdraw all</button>' : ''}</div>
    <div class="tw"><table><thead><tr><th>Position</th><th>Student</th><th>Subjects</th><th>Average</th><th>Grade</th><th>Result</th><th>Teacher's remark</th><th>Head's remark</th><th>Status</th><th></th></tr></thead><tbody>
    ${resCache.map((r) => `<tr data-sid="${r.id}"><td>${r.position ?? ''}</td><td>${e(r.name)}</td><td>${r.subjects}</td><td><b>${r.average ?? ''}</b></td><td>${e(r.grade)}</td><td>${r.result ? pill(r.result) : ''}</td>
    <td>${e(r.teacher_comment)}</td><td>${e(r.head_comment)}</td><td>${pill(st(r))}</td><td><a class="btn sm" href="#/report/${r.id}">Report</a></td></tr>`).join('')}</tbody></table></div>`;
}
A.resCls = () => { S.resClass = +$('#rescls').value; render(); };
const resSet = async (status) => {
  const rows = [...document.querySelectorAll('tr[data-sid]')]; if (!rows.length) return toast('There are no students in this class.');
  if (!confirm(status === 'Official' ? `Release ${rows.length} report card(s) to parents and students now?` : `Withdraw ${rows.length} report card(s) from parents and students?`)) return;
    try { await api('POST', '/results/status', { items: rows.map((tr) => ({ student_id: +tr.dataset.sid, status })) }); toast(status === 'Official' ? 'Released. Parents and students can now see the report cards.' : 'Withdrawn.'); render(); } catch (x) { fail(x); }
};
A.resWithdraw = () => resSet('Draft');

async function analysis() {
  const cid = S.anClass || '', rows = await api('GET', '/subject-analysis' + (cid ? '?class_id=' + cid : ''));
  return `<h1>Subject Analysis</h1><div class="bar"><select id="ancls" data-change="anCls">${classOpts(cid, 'All classes')}</select></div>
    ${table(['Subject', 'Entries', 'Average', 'Highest', 'Lowest', 'Pass rate'], rows.map((r) => [e(r.subject), r.entries, r.average, r.highest, r.lowest, r.pass_rate + '%']), 'No complete marks yet.')}`;
}
A.anCls = () => { S.anClass = $('#ancls').value; render(); };

// ---------------------------------------------------------------- report card (admin / parent / student)
async function children() {
  let ids = []; if (S.user.role === 'student') ids = [{ id: S.user.student_id, name: S.user.name }];
  else { const me = await api('GET', '/fees'); ids = me.rows.map((r) => ({ id: r.student_id, name: r.name, class_name: r.class_name })); }
  if (!ids.length) return '<h1>My Children</h1><p class="muted">No children are linked to your account yet. Please contact the school office.</p>';
  const cards = await Promise.all(ids.map(async (c) => { const a = await api('GET', `/students/${c.id}/attendance`);
    return `<div class="card"><h2 style="margin-top:0" class="who">${av('student', c.id, c.name, 56)}${e(c.name)} ${c.class_name ? `<span class="muted">${e(c.class_name)}</span>` : ''}</h2>
    <div class="grid"><div class="kpi"><span>Attendance this term</span><b>${a.rate === null ? '-' : a.rate + '%'}</b></div><div class="kpi"><span>Present / Late / Absent</span><b>${a.present} / ${a.late} / ${a.absent}</b></div></div>
    <div class="bar"><a class="btn" href="#/report/${c.id}">View report card</a><button class="sec" data-act="photoSet" data-kind="student" data-id="${c.id}" data-name="${e(c.name)}">Change photo</button></div>
    ${a.recent.length ? `<h3>Recent attendance</h3>${table(['Date', 'Subject', 'Status'], a.recent.map((r) => [fmtDate(r.date), e(r.subject || 'Daily'), pill(r.status === 'P' ? 'Present' : r.status === 'A' ? 'Absent' : 'Late')]))}` : ''}</div>`; }));
  return `<h1>${S.user.role === 'student' ? 'My Results' : 'My Children'}</h1>${cards.join('')}`;
}
async function report(id) {
  const r = await api('GET', '/reportcard/' + id).catch((x) => ({ error: x.message }));
  if (r.error) return `<h1>Report card</h1><div class="card"><p>${e(r.error)}</p></div><a href="javascript:history.back()">Back</a>`;
  const logo = S.brand && S.brand.logo ? `<img src="${e(S.brand.logo)}" alt="" class="rc-logo">` : '';
  const rm = r.remarks || {}, c = r.conduct || {}, pick = (k, old) => (rm[k] && rm[k].text) || old || '';
  const traits = [['Academic', pick('academic')], ['Conduct', pick('conduct', c.conduct)], ['Attitude to learning', pick('attitude', c.attitude)], ['Punctuality & attendance', pick('punctuality', c.punctuality)], ['Interest & talents', pick('interest', c.interest)]].filter((x) => x[1]);
  const g = [...r.grades].sort((a, b) => b[0] - a[0]);
  return `<div class="bar noprint"><button data-act="print">Print report card</button><button class="sec" data-act="back">Back</button></div>
  <div class="rc2"><div class="rc-top">${logo}<div class="rc-school"><h1>${e(r.school.name)}</h1>${r.school.motto ? `<div class="rc-motto">${e(r.school.motto)}</div>` : ''}<div>${[r.school.address, r.school.phone, r.school.email].filter(Boolean).map(e).join(' &middot; ')}</div></div><div class="rc-photo">${av('student', id, r.student.name, 96)}</div></div>
    <div class="rc-title">TERMINAL REPORT CARD<span>${e(r.term)} &middot; ${e(r.year)}${r.status === 'Official' ? '' : ' &middot; DRAFT (NOT YET APPROVED)'}</span></div>
    <div class="rc-info"><div><span>Name</span><b>${e(r.student.name)}</b></div><div><span>Student ID</span><b>${e(r.student.code)}</b></div><div><span>Class</span><b>${e(r.student.class_name || '')}</b></div><div><span>Attendance</span><b>${e(r.attendance)}</b></div>
      ${r.profile && r.profile.programme ? `<div><span>Programme</span><b>${e(r.profile.programme)}</b></div>` : ''}${r.profile && r.profile.house ? `<div><span>House</span><b>${e(r.profile.house)}</b></div>` : ''}${r.curriculum ? `<div><span>Curriculum</span><b>${e(r.curriculum)}</b></div>` : ''}</div>
    <div class="rc-sum"><div><span>Total</span><b>${r.total ?? '-'}</b></div><div><span>Average</span><b>${r.average ?? '-'}%</b></div><div><span>Overall grade</span><b>${e(r.grade || '-')}</b></div><div><span>Position</span><b>${r.position ? r.position + ' / ' + r.class_size : '-'}</b></div><div><span>Result</span><b>${e(r.result || '-')}</b></div></div>
    <h3 class="rc-h">Academic performance</h3>${table(['Subject', 'Class work', 'Exam', 'Total', 'Grade', 'Remark', 'Position'], r.subjects.map((s) => [`<b>${e(s.subject)}</b>`, s.class_work, s.exam, `<b>${s.total}</b>`, `<b>${e(s.grade)}</b>`, e(s.teacher_remark || s.remark), `${s.position}/${s.out_of}`]), 'No marks recorded for this term yet.')}
    ${traits.length ? `<h3 class="rc-h">Conduct, attitude &amp; interests</h3><table class="rc-traits"><tbody>${traits.map((t) => `<tr><th>${e(t[0])}</th><td>${e(t[1])}</td></tr>`).join('')}</tbody></table>` : ''}
    <h3 class="rc-h">Remarks</h3><div class="rc-rem"><div><b>Class teacher</b><p>${e(pick('teacher', r.teacher_comment)) || '&nbsp;'}</p><div class="rc-sign">${r.sign && r.sign.teacher ? `<b>${e(r.sign.teacher)}</b> &middot; signed ${fmtDate(r.sign.teacher_date)}` : 'Signature'}</div></div><div><b>Head teacher</b><p>${e(pick('head', r.head_comment)) || '&nbsp;'}</p><div class="rc-sign">${r.sign && r.sign.head ? `<b>${e(r.sign.head)}</b> &middot; approved ${fmtDate(r.sign.head_date)}` : 'Signature &amp; stamp'}</div></div></div>
${r.bill ? `<h3 class="rc-h">Bill for next term${r.next_begins ? ' (term begins ' + fmtDate(r.next_begins) + ')' : ''}</h3><table class="rc-bill"><tbody><tr><td>${r.bill.arrears < 0 ? 'Credit brought forward' : 'Last term arrears'}</td><td class="num">${money(r.bill.arrears)}</td></tr><tr><td>This term bill${r.bill.note ? ' (' + e(r.bill.note) + ')' : ''}</td><td class="num">${money(r.bill.next_bill)}</td></tr><tr class="tot"><td>TOTAL TO PAY</td><td class="num">${money(r.bill.total)}</td></tr></tbody></table>` : ''}
    <div class="rc-foot"><div><b>Grading key:</b> ${g.map((x) => `${e(x[1])} ${x[0]}%+`).join(' &middot; ')} &middot; Pass mark ${r.pass_mark}%</div><div class="rc-parent">Parent / guardian signature: ______________________ &nbsp; Date: ____________</div></div></div>`;
}
A.back = () => history.back();

// ---------------------------------------------------------------- fees
let feeCache = [];
async function fees() {
  const f = await api('GET', '/fees'); feeCache = f.rows;
  const staff = ['admin', 'bursar'].includes(S.user.role);
  let pays = [];
  if (staff) pays = await api('GET', '/payments');
  else if (f.rows[0]) pays = (await Promise.all(f.rows.map((r) => api('GET', '/payments?student_id=' + r.student_id)))).flat();
  const tot = f.rows.reduce((a, r) => ({ arr: a.arr + r.arrears, net: a.net + r.net, paid: a.paid + r.paid, bal: a.bal + Math.max(r.balance, 0) }), { arr: 0, net: 0, paid: 0, bal: 0 });
  return `<h1>${staff ? 'Fees & Payments' : 'Fees'}</h1><p class="muted">${e(f.term)} ${e(f.year)}</p>
    <div class="grid"><div class="kpi"><span>Last term arrears</span><b>${money(tot.arr)}</b></div><div class="kpi"><span>This term bill</span><b>${money(tot.net)}</b></div><div class="kpi"><span>Paid this term</span><b>${money(tot.paid)}</b></div><div class="kpi"><span>Total to pay</span><b>${money(tot.bal)}</b></div></div>
    ${staff ? '<div class="bar"><input class="grow" id="feeq" placeholder="Search student" data-input="feeSearch"><button data-act="payNew">+ Record payment</button></div>' : ''}
    <div id="feelist">${feeTable(feeCache, staff)}</div>
    <h2>Payment history</h2>${table(['Receipt', 'Date', 'Student', 'Amount', 'Method', ''], pays.map((p) => [e(p.receipt), fmtDate(p.date), e(p.student_name), money(p.amount), e(p.method), `<a class="btn sm sec" href="#/receipt/${p.id}">Print receipt</a>${S.user.role === 'admin' ? ' ' + delb('/payments', p.id, p.receipt) : ''}`]), 'No payments recorded.')}`;
}
const feeTable = (rows, staff) => table(['ID', 'Student', 'Class', 'Arrears', 'This term', 'Discount', 'Paid', 'Total to pay', 'Status', ...(staff ? [''] : [])],
  rows.map((r) => [e(r.code), e(r.name), e(r.class_name), r.arrears < 0 ? `<span class="ok">credit ${money(-r.arrears)}</span>` : money(r.arrears), money(r.total), money(r.discount), money(r.paid), `<b>${r.balance < 0 ? 'credit ' + money(-r.balance) : money(r.balance)}</b>`, pill(r.status), ...(staff ? [`<button class="sm" data-act="payNew" data-id="${r.student_id}">Pay</button> <button class="sm sec" data-act="discNew" data-id="${r.student_id}">Discount</button>`] : [])]));
A.feeSearch = () => { const t = $('#feeq').value.toLowerCase(); $('#feelist').innerHTML = feeTable(feeCache.filter((r) => (r.name + r.code).toLowerCase().includes(t)), true); };
A.payNew = (el) => formModal('Record payment', [{ n: 'student_id', label: 'Student', type: 'select', value: el.dataset.id, opts: feeCache.map((r) => [r.student_id, `${r.name} (balance ${money(r.balance)})`]), blank: 'Choose student' },
  { n: 'amount', label: 'Amount', type: 'number', step: '0.01', req: true }, { n: 'method', label: 'Method', type: 'select', opts: ['Cash', 'Mobile Money', 'Bank Transfer', 'Cheque'].map((x) => [x, x]) }, { n: 'remarks', label: 'Remarks' }],
  async (o) => { const p = await api('POST', '/payments', o); closeModal(); modal(`<h2 style="margin-top:0">Payment recorded</h2><p>Receipt <b>${e(p.receipt)}</b><br>${e(p.student_name)} paid <b>${money(p.amount)}</b> by ${e(p.method)}.<br></p><div class="bar"><a class="btn" href="#/receipt/${p.id}" data-act="close">Print receipt (with balance)</a><button class="sec" data-act="close">Done</button></div>`); render(); }, 'Record payment', 'Payments are permanent. Never edit an old payment; record a new one.');
A.discNew = (el) => { const r = feeCache.find((x) => x.student_id === +el.dataset.id); formModal('Discount for ' + r.name, [{ n: 'amount', label: 'Discount amount for this term', type: 'number', step: '0.01', value: r.discount }], async (o) => { await api('POST', '/discounts', { student_id: r.student_id, amount: o.amount }); toast('Saved.'); render(); }); };

// ---------------------------------------------------------------- clubs
let clubCache = [];
async function clubs() {
  clubCache = await api('GET', '/clubs');
  if (['admin'].includes(S.user.role) && !S.teachers) S.teachers = await api('GET', '/teachers');
  const parent = ['parent', 'student'].includes(S.user.role);
  return `<h1>Clubs</h1>${S.user.role === 'admin' ? '<div class="bar"><button data-act="clubNew">+ New club</button></div>' : ''}
    <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(280px,1fr))">${clubCache.map((c) => `<div class="card club" style="margin:0"><h3>${e(c.name)}</h3><div>${e(c.description)}</div>
    <div class="muted">Patron: ${e(c.patron_name || 'Not assigned')}<br>Meets: ${e(c.meeting || 'TBA')}${c.venue ? ' at ' + e(c.venue) : ''}<br>${c.members} members${c.pending ? ` &middot; <b>${c.pending} waiting for approval</b>` : ''}</div>
    ${(c.my || []).map((m) => `<div>${e(m.name)}: ${pill(m.status === 'active' ? 'active' : 'pending')} <button class="sm danger" data-act="clubLeave" data-id="${c.id}" data-sid="${m.student_id}">${m.status === 'active' ? 'Leave' : 'Cancel'}</button></div>`).join('')}
    <div class="bar">${parent ? `<button class="sm" data-act="clubJoin" data-id="${c.id}">Request to join</button>` : ''}${c.can_manage ? `<button class="sm" data-act="clubMembers" data-id="${c.id}">Members</button>` : ''}${S.user.role === 'admin' || (c.can_manage) ? `<button class="sm sec" data-act="clubEdit" data-id="${c.id}">Edit</button>` : ''}${S.user.role === 'admin' ? ' ' + delb('/clubs', c.id, c.name) : ''}</div></div>`).join('') || '<p class="muted">No clubs yet.</p>'}</div>`;
}
const clubFields = (c = {}) => [{ n: 'name', label: 'Club name', value: c.name, req: true }, { n: 'description', label: 'Description', type: 'textarea', rows: 3, value: c.description },
  ...(S.user.role === 'admin' ? [{ n: 'patron_id', label: 'Patron (teacher)', type: 'select', value: c.patron_id, opts: (S.teachers || []).map((t) => [t.id, t.name]), blank: 'None' }] : []), { n: 'meeting', label: 'Meeting time', value: c.meeting }, { n: 'venue', label: 'Venue', value: c.venue }];
A.clubNew = () => formModal('New club', clubFields(), async (o) => { await api('POST', '/clubs', o); render(); });
A.clubEdit = (el) => { const c = clubCache.find((x) => x.id === +el.dataset.id); formModal('Edit club', clubFields(c), async (o) => { await api('PUT', '/clubs/' + c.id, { ...o, patron_id: o.patron_id || c.patron_id }); render(); }); };
A.clubJoin = async (el) => {
  let kids = []; if (S.user.role === 'student') kids = [[S.user.student_id, S.user.name]]; else kids = (await api('GET', '/fees')).rows.map((r) => [r.student_id, r.name]);
  if (!kids.length) return toast('No child is linked to your account.');
  formModal('Request to join', [{ n: 'student_id', label: 'Child', type: 'select', opts: kids }], async (o) => { const r = await api('POST', `/clubs/${el.dataset.id}/members`, o); toast(r.status === 'pending' ? 'Request sent. The club patron will approve it.' : 'Joined.'); render(); }, 'Send request');
};
A.clubLeave = async (el) => { if (!confirm('Remove this membership or request?')) return; try { await api('DELETE', `/clubs/${el.dataset.id}/members/${el.dataset.sid}`); render(); } catch (x) { fail(x); } };
A.clubMembers = async (el) => {
  try {
    const id = el.dataset.id, m = await api('GET', `/clubs/${id}/members`), st = S.user.role === 'admin' ? await api('GET', '/students') : [];
    modal(`<h2 style="margin-top:0">${e(clubCache.find((c) => c.id === +id).name)} members</h2>${table(['Student', 'Class', 'Status', ''], m.map((x) => [e(x.name), e(x.class_name), pill(x.status), `${x.status === 'pending' ? `<button class="sm" data-act="clubApprove" data-id="${id}" data-sid="${x.student_id}">Approve</button> ` : ''}<button class="sm danger" data-act="clubRemove" data-id="${id}" data-sid="${x.student_id}">Remove</button>`]), 'No members yet.')}
      ${st.length ? `<h3>Add a student</h3><div class="bar"><select id="addst">${opts(st.map((s) => [s.id, `${s.name} (${s.class_name || '-'})`]), '', 'Choose student')}</select><button class="sm" data-act="clubAdd" data-id="${id}">Add</button></div>` : ''}
      <div class="bar" style="justify-content:flex-end"><button data-act="close">Close</button></div>`, true);
  } catch (x) { fail(x); }
};
A.clubApprove = async (el) => { try { await api('POST', `/clubs/${el.dataset.id}/members`, { student_id: el.dataset.sid }); await A.clubMembers({ dataset: { id: el.dataset.id } }); render(); } catch (x) { fail(x); } };
A.clubRemove = async (el) => { try { await api('DELETE', `/clubs/${el.dataset.id}/members/${el.dataset.sid}`); await A.clubMembers({ dataset: { id: el.dataset.id } }); render(); } catch (x) { fail(x); } };
A.clubAdd = async (el) => { const v = $('#addst').value; if (!v) return; try { await api('POST', `/clubs/${el.dataset.id}/members`, { student_id: v }); await A.clubMembers({ dataset: { id: el.dataset.id } }); render(); } catch (x) { fail(x); } };

// ---------------------------------------------------------------- notices
async function notices() {
  const n = await api('GET', '/notices'), canPost = ['admin', 'teacher'].includes(S.user.role);
  return `<h1>Notices & Events</h1>${canPost ? '<div class="bar"><button data-act="noteNew">+ Post notice</button></div>' : ''}${n.map((x) => `<div class="msg"><div style="display:flex;justify-content:space-between;gap:8px"><b>${e(x.title)}</b>${(S.user.role === 'admin' || x.author_id === S.user.id) && canPost ? `<button class="sm danger" data-act="noteDel" data-id="${x.id}">Delete</button>` : ''}</div>
    ${x.event_date ? `<span class="pill L">Event date: ${fmtDate(x.event_date)}</span>` : ''}<div class="muted">${e(x.author || '')} &middot; ${fmtDate(x.created)} &middot; for ${e(x.audience === 'class' ? x.class_name : x.audience)}</div><div>${e(x.body || '').replace(/\n/g, '<br>')}</div></div>`).join('') || '<p class="muted">No notices yet.</p>'}`;
}
A.noteNew = async () => {
  let cls = S.classes; if (S.user.role === 'teacher') { const mine = new Set((await api('GET', '/assignments')).map((a) => a.class_id)); cls = S.classes.filter((c) => mine.has(c.id)); }
  const aud = S.user.role === 'admin' ? [{ n: 'audience', label: 'Send to', type: 'select', opts: [['all', 'Everyone'], ['parents', 'Parents'], ['teachers', 'Teachers'], ['students', 'Students'], ['class', 'One class']] }] : [];
  formModal('Post notice', [{ n: 'title', label: 'Title', req: true }, { n: 'body', label: 'Message', type: 'textarea', rows: 5 }, ...aud, { n: 'class_id', label: S.user.role === 'teacher' ? 'Class' : 'Class (only if sending to one class)', type: 'select', opts: cls.map((c) => [c.id, c.name]), blank: '-' },
    { n: 'event_date', label: 'Event date (optional)', type: 'date' }], async (o) => { await api('POST', '/notices', o); toast('Posted.'); render(); }, 'Post');
};
A.noteDel = async (el) => { if (!confirm('Delete this notice?')) return; try { await api('DELETE', '/notices/' + el.dataset.id); render(); } catch (x) { fail(x); } };

// ---------------------------------------------------------------- messages
async function messages() {
  const box = S.box || 'in', [list, contacts] = await Promise.all([api('GET', '/messages?box=' + box), api('GET', '/contacts')]); S.contacts = contacts;
  return `<h1>Messages</h1><div class="bar"><button data-act="msgNew">+ New message</button><button class="${box === 'in' ? '' : 'sec'}" data-act="box" data-b="in">Inbox</button><button class="${box === 'out' ? '' : 'sec'}" data-act="box" data-b="out">Sent</button></div>
    ${list.map((m) => `<div class="msg ${box === 'in' && !m.read ? 'unread' : ''}"><b>${e(m.subject)}</b> <span class="muted">${box === 'in' ? 'from ' + e(m.from_name) : 'to ' + e(m.to_name)} &middot; ${fmtDate(m.created)}</span><div>${e(m.body).replace(/\n/g, '<br>')}</div>
    ${box === 'in' ? `<div class="bar"><button class="sm sec" data-act="msgReply" data-to="${m.from_id}" data-sub="${e(m.subject)}">Reply</button>${m.read ? '' : `<button class="sm sec" data-act="msgRead" data-id="${m.id}">Mark read</button>`}</div>` : ''}</div>`).join('') || '<p class="muted">No messages.</p>'}`;
}
A.box = (el) => { S.box = el.dataset.b; render(); };
A.msgRead = async (el) => { await api('POST', `/messages/${el.dataset.id}/read`); render(); };
const msgForm = (to, sub) => formModal('New message', [{ n: 'to_id', label: 'To', type: 'select', value: to, opts: S.contacts.map((c) => [c.id, `${c.name} (${ROLE[c.role]})`]), blank: 'Choose person' }, { n: 'subject', label: 'Subject', value: sub, req: true }, { n: 'body', label: 'Message', type: 'textarea', rows: 6 }],
  async (o) => { await api('POST', '/messages', o); toast('Message sent.'); S.box = 'out'; render(); }, 'Send');
A.msgNew = () => msgForm('', '');
A.msgReply = (el) => msgForm(el.dataset.to, 'Re: ' + el.dataset.sub.replace(/^Re: /, ''));

// ---------------------------------------------------------------- settings & audit
async function settings() {
  const s = await api('GET', '/settings');
  return `<h1>School Settings</h1><form class="card" data-form="settings"><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(240px,1fr))">
    ${[['school_name', 'School name'], ['motto', 'Motto'], ['address', 'Address'], ['phone', 'Telephone'], ['email', 'Email'], ['prefix', 'ID prefix (changes only new IDs)'], ['year', 'Academic year'], ['currency', 'Currency symbol']].map(([k, l]) => `<div>${field({ n: k, label: l, value: s[k] })}</div>`).join('')}
    <div>${field({ n: 'term', label: 'Current term', type: 'select', value: s.term, opts: ['Term 1', 'Term 2', 'Term 3'].map((x) => [x, x]) })}</div>
    ${[['pass_mark', 'Pass mark (%)'], ['max_t1', 'Test 1 maximum'], ['max_t2', 'Test 2 maximum'], ['max_proj', 'Project maximum'], ['max_exam', 'Exam maximum (raw)'], ['exam_factor', 'Exam scaling factor']].map(([k, l]) => `<div>${field({ n: k, label: l, type: 'number', step: 'any', value: s[k] })}</div>`).join('')}</div>
    <label for="f_grades">Grading bands (one per line: lowest %, grade, remark). The first band must start at 0.</label><textarea id="f_grades" name="grades" rows="6">${e(s.grades.map((g) => g.join(', ')).join('\n'))}</textarea>
    <div class="err" id="serr"></div><div class="bar"><button>Save settings</button></div></form>
    <p class="muted">Changing the term or year switches every dashboard, result, fee balance and report card to that period. Earlier marks and payments stay stored.</p>`;
}
F.settings = async (form) => {
  const o = readForm(form);
  o.grades = o.grades.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => l.split(',').map((x) => x.trim()));
  try { S.cfg = await api('PUT', '/settings', o); toast('Settings saved.'); render(); } catch (x) { $('#serr').textContent = x.message; }
};
async function audit() {
  const a = await api('GET', '/audit');
  return `<h1>Audit & Backup</h1><div class="card"><h3>Database backup</h3><p class="muted">Download a full copy of the school database. Keep it somewhere safe off this server. The server also keeps its own daily copies (last 7 days).</p><a class="btn" href="/api/backup">Download backup now</a></div>
    <h2>Recent activity</h2>${table(['When', 'User', 'Action', 'Detail'], a.map((x) => [fmtDate(x.created) + ' ' + e(String(x.created).slice(11, 16)), e(x.username || ''), e(x.action), e(x.detail)]))}`;
}

// ---------------------------------------------------------------- global event wiring
document.addEventListener('click', (ev) => { const el = ev.target.closest('[data-act]'); if (!el) return; const fn = A[el.dataset.act]; if (fn) { ev.preventDefault(); Promise.resolve(fn(el, ev)).catch(fail); } });
document.addEventListener('change', (ev) => { const el = ev.target.closest('[data-change]'); if (el && A[el.dataset.change]) A[el.dataset.change](el); });
document.addEventListener('input', (ev) => { const el = ev.target.closest('[data-input]'); if (el && A[el.dataset.input]) A[el.dataset.input](el); });
document.addEventListener('submit', async (ev) => {
  const form = ev.target.closest('form[data-form]'); if (!form) return; ev.preventDefault();
  const fn = F[form.dataset.form]; if (!fn) return;
  const isModal = form.dataset.form === '_modal', btn = $('button[type=submit]', form), before = $('#modal'); if (btn) btn.disabled = true;
  try { await fn(isModal ? readForm(form) : form); if (isModal && before && $('#modal') === before) closeModal(); }
  catch (err) { const m = $('#merr'); if (m) m.textContent = err.message; else fail(err); if (btn) btn.disabled = false; }
});
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeModal(); });
boot();
