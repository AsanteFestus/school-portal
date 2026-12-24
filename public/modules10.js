'use strict';
// v3.6 pages: Report Entry (teacher signs -> head remarks + bill -> publish), Account Security (2FA), Developer Console.
(() => {
  const role = () => S.user.role, isHead = () => role() === 'admin', isT = () => role() === 'teacher', isBur = () => role() === 'bursar';
  const STATE = { Draft: 'Draft', Submitted: 'Waiting for the head', Approved: 'Published' };
  const stPill = (s) => `<span class="pill ${s === 'Approved' ? 'Official' : s === 'Submitted' ? 'L' : 'Draft'}">${e(STATE[s] || s)}</span>`;
  let RF = null;

  // ---------------- Report Entry
  MOD_PAGES.reportentry = async (arg) => {
    let classes = S.classes;
    if (isT()) { const mine = S.user.class_teacher_of || []; classes = S.classes.filter((c) => mine.includes(c.id)); }
    if (!classes.length) return `<h1>Report Entry</h1><div class="card"><p>${isT() ? 'Only the class teacher prepares the class report. You are not set as a class teacher yet. Ask the administrator to set you in Teacher Assignments.' : 'There are no classes yet.'}</p></div>`;
    const cid = +arg || classes[0].id, d = RF = await G('/report/flow?class_id=' + cid), L = d.lists;
    const sel = `<select data-change="reClass" aria-label="Class">${opts(classes.map((c) => [c.id, c.name]), cid)}</select>`;
    const steps = `<ol class="steps noprint"><li class="${d.state === 'Draft' ? 'on' : 'done'}"><b>1. Teacher</b><span>Choose remarks, save, then submit and sign</span></li><li class="${d.state === 'Submitted' ? 'on' : d.state === 'Approved' ? 'done' : ''}"><b>2. Head</b><span>Remarks, next term's bill, approve</span></li><li class="${d.state === 'Approved' ? 'on' : ''}"><b>3. Published</b><span>Parents and students can see it</span></li></ol>`;
    const note = d.rows.find((r) => r.return_note);
    const remSel = (list, val, name, id, dis) => `<select data-k="${name}" data-sid="${id}" ${dis ? 'disabled' : ''} aria-label="${name}"><option value="">Choose remark</option>${list.map((x) => `<option${x === val ? ' selected' : ''}>${e(x)}</option>`).join('')}</select>`;
    const editT = d.me.can_edit, editH = d.me.can_review && d.state === 'Submitted', editB = d.me.can_bill;
    let head = '';
    if (isBur()) head = `<p class="muted">Attach next term's bill for each student. The head then publishes the report.</p>`;
    const cols = isBur() ? ['Student', 'Owing now', 'Fee for the class', 'Next term bill', 'Note'] : ['Student', 'Total', 'Avg', 'Grade', 'Pos', "Teacher's remark", ...(isHead() ? ["Head's remark"] : []), ...(isHead() || isBur() ? ['Owing now', 'Next term bill'] : [])];
    const rowsHtml = d.rows.map((r) => {
      const bill = `<input type="number" step="0.01" min="0" class="bill" data-k="next_bill" data-sid="${r.id}" value="${r.next_bill ?? ''}" placeholder="${r.class_fee}" ${editB ? '' : 'disabled'}>`;
      if (isBur()) return `<tr data-sid="${r.id}"><td><b>${e(r.name)}</b><div class="muted">${e(r.code)}</div></td><td>${r.owed < 0 ? 'credit ' + money(-r.owed) : money(r.owed)}</td><td>${money(r.class_fee)}</td><td>${bill}</td><td><input data-k="note" value="${e(r.bill_note)}" ${editB ? '' : 'disabled'}></td></tr>`;
      return `<tr data-sid="${r.id}"><td><b>${e(r.name)}</b><div class="muted">${e(r.code)}</div></td><td>${r.total ?? ''}</td><td>${r.average ?? ''}</td><td>${e(r.grade || '')}</td><td>${r.position || ''}</td>
        <td>${remSel(L.teacher, r.teacher_remark, 'remark', r.id, !editT)}</td>${isHead() ? `<td><input list="hl" data-k="head_remark" data-sid="${r.id}" value="${e(r.head_remark)}" ${editH ? '' : 'disabled'} placeholder="Choose or type"></td>` : ''}${isHead() ? `<td>${r.owed < 0 ? 'credit ' + money(-r.owed) : money(r.owed)}</td><td>${bill}</td>` : ''}</tr>`;
    }).join('');
    const btns = isT() ? (editT ? `<button data-act="reSave">Save for later edit</button><button class="gold" data-act="reSubmit">Submit and sign</button>` : '<span class="muted">Submitted. The report is locked for you.</span>')
      : isHead() ? `${d.state === 'Submitted' ? `<button data-act="reHeadSave">Save remarks and bill</button><button class="gold" data-act="reApprove">Approve and publish</button><button class="sec" data-act="reReturn" data-to="teacher">Return to teacher</button>` : ''}${d.state === 'Approved' ? '<button class="sec" data-act="reReturn" data-to="head">Withdraw (unpublish)</button>' : ''}<button class="sec" data-act="reLists">Edit remark lists</button>`
        : (editB ? '<button data-act="reBillSave">Save bill</button>' : '');
    return `<h1>Report Entry</h1><p class="muted">${e(d.term)} ${e(d.year)} &middot; ${e(d.class.name)} &middot; Class teacher: ${e(d.class.class_teacher || 'not set')} &middot; Status: ${stPill(d.state)}</p>
      <div class="bar noprint">${sel}</div>${steps}${note ? `<div class="alert warn">Returned by the head: ${e(note.return_note)}</div>` : ''}${head}
      ${isHead() ? `<datalist id="hl">${L.head.map((x) => `<option value="${e(x)}">`).join('')}</datalist><div class="bar noprint"><label for="nb" style="margin:0">Next term begins</label><input id="nb" type="date" value="${e(d.next_begins)}" ${editH ? '' : 'disabled'}>${editH ? '<button class="sec sm" data-act="reFillBill">Fill empty bills with the class fee</button>' : ''}</div>` : ''}
      <div class="tw"><table><thead><tr>${cols.map((c) => `<th>${e(c)}</th>`).join('')}</tr></thead><tbody>${rowsHtml}</tbody></table></div>
      <div class="bar noprint">${btns}</div>
      <p class="muted">${isT() ? 'Teachers choose remarks from the list only. After you submit, the head adds remarks and the bill and publishes. Marks entered by subject teachers are not changed here.' : 'Only the class teacher signs the report. The head approves and publishes it.'}</p>`;
  };
  A.reClass = (el) => { location.hash = '#/reportentry/' + el.value; };
  const collect = (k) => [...document.querySelectorAll(`[data-k="${k}"]`)].map((x) => [+x.dataset.sid, x.value]);
  const reDone = (m) => { toast(m); render(); };
  A.reSave = async () => { try { const r = await api('POST', '/report/save', { class_id: RF.class.id, items: collect('remark').map(([student_id, remark]) => ({ student_id, remark })) }); reDone(`Saved as draft (${r.saved} students). You can edit it again later.`); } catch (x) { fail(x); } };
  A.reSubmit = async () => {
    try { await api('POST', '/report/save', { class_id: RF.class.id, items: collect('remark').map(([student_id, remark]) => ({ student_id, remark })) }); } catch (x) { return fail(x); }
    if (!confirm('Submit and sign this class report? It will be locked for you and sent to the head.')) return;
    try { await api('POST', '/report/submit', { class_id: RF.class.id }); reDone('Submitted and signed. It is now with the head.'); } catch (x) { fail(x); }
  };
  const headPayload = () => ({ class_id: RF.class.id, items: collect('head_remark').map(([student_id, remark]) => ({ student_id, remark })), next_begins: ($('#nb') || {}).value || '' });
  const billPayload = () => ({ class_id: RF.class.id, items: collect('next_bill').map(([student_id, v]) => ({ student_id, next_bill: v, note: (document.querySelector(`tr[data-sid="${student_id}"] [data-k="note"]`) || {}).value || '' })) });
  A.reHeadSave = async () => { try { await api('POST', '/report/head', headPayload()); await api('POST', '/report/bill', billPayload()); reDone("Saved the head's remarks and the bill."); } catch (x) { fail(x); } };
  A.reBillSave = async () => { try { await api('POST', '/report/bill', billPayload()); reDone('Bill saved.'); } catch (x) { fail(x); } };
  A.reFillBill = () => { document.querySelectorAll('input.bill').forEach((i) => { if (i.value === '') i.value = i.placeholder; }); toast('Empty bills filled with the class fee. Press Save to keep them.'); };
  A.reApprove = async () => {
    try { await api('POST', '/report/head', headPayload()); await api('POST', '/report/bill', billPayload()); } catch (x) { return fail(x); }
    if (!confirm('Approve and publish? Parents and students will see the report cards and the bill.')) return;
    try { const r = await api('POST', '/report/approve', { class_id: RF.class.id }); reDone(`Published for ${r.published} students.`); }
    catch (x) { if (/without a bill|bill for every/.test(x.message) && confirm(x.message + '\n\nPublish without a bill?')) { try { const r = await api('POST', '/report/approve', { class_id: RF.class.id, skip_bill: true }); return reDone(`Published for ${r.published} students.`); } catch (y) { return fail(y); } } fail(x); }
  };
  A.reReturn = async (el) => { const back = el.dataset.to === 'teacher', note = back ? prompt('Tell the teacher what to fix:') : ''; if (back && note === null) return; if (!back && !confirm('Withdraw this report? Parents will no longer see it.')) return; try { await api('POST', '/report/return', { class_id: RF.class.id, to: el.dataset.to, note }); reDone(back ? 'Returned to the teacher.' : 'Withdrawn.'); } catch (x) { fail(x); } };
  A.reLists = () => formModal('Remark lists', [{ n: 'teacher', label: "Teachers' remarks (one per line)", type: 'textarea', rows: 7, value: RF.lists.teacher.join('\n') }, { n: 'head', label: "Head's remarks (one per line)", type: 'textarea', rows: 6, value: RF.lists.head.join('\n') }], async (v) => { await api('PUT', '/report/remarks', v); done('Lists saved.'); }, 'Save');

  // ---------------- Account Security (everyone)
  MOD_PAGES.security = async () => {
    const d = await G('/account/security'), need2 = S.user.twofa_required;
    return `<h1>Account Security</h1>${need2 ? '<div class="alert bad">Your school requires two-step sign-in for this role. Turn it on below to continue.</div>' : ''}
      <div class="card"><h3 style="margin-top:0">Two-step sign-in ${d.twofa ? pill('On') : '<span class="pill A">Off</span>'}</h3>
        <p class="muted">After your password you type a 6-digit code from an authenticator app (Google Authenticator, Microsoft Authenticator, Authy). Even if someone learns your password, they cannot sign in. Strongly recommended for administrators, heads and bursars.</p>
        ${d.twofa ? `<p>Recovery codes left: <b>${d.recovery_left}</b></p><button class="sec" data-act="tfOff">Turn off</button>` : '<button data-act="tfOn">Turn on two-step sign-in</button>'}</div>
      <div class="card"><h3 style="margin-top:0">Devices</h3><p class="muted">Signed in somewhere you do not trust? Sign out of every phone and computer at once.</p><button class="sec" data-act="tfOut">Sign out everywhere</button></div>
      <h2>Recent sign-in activity</h2>${table(['When', 'What', 'From'], d.history.map((h) => [fmtDT(h.created), e({ login: 'Signed in', login_failed: 'Wrong password attempt', login_2fa_failed: 'Wrong 2-step code', password_changed: 'Password changed', recovery_code_used: 'Recovery code used', twofa_enabled: 'Two-step turned on', twofa_disabled: 'Two-step turned off', signed_out_everywhere: 'Signed out everywhere' }[h.action] || h.action), e(h.ip || '')]), 'Nothing yet.')}
      <p class="muted">If you see a sign-in you do not recognise, change your password and tell the school office.</p>`;
  };
  A.tfOn = async () => {
    try { const r = await api('POST', '/2fa/setup'); F.tf1 = async (form) => { const o = readForm(form); try { const k = await api('POST', '/2fa/enable', { code: o.code }); S.user.twofa = true; S.user.twofa_required = false; modal(`<h2 style="margin-top:0">Save your recovery codes</h2><p>Each code works once if you lose your phone. They will not be shown again. Write them down and keep them safe.</p><div class="codes">${k.recovery_codes.map((c) => `<code>${e(c)}</code>`).join('')}</div><div class="bar"><button data-act="print">Print</button><button data-act="close" data-then="render">I have saved them</button></div>`); } catch (x) { $('#tferr').textContent = x.message; } };
      modal(`<h2 style="margin-top:0">Turn on two-step sign-in</h2><ol><li>Install an authenticator app on your phone.</li><li>Add an account and choose <b>Enter a setup key</b>. Type this key:<div class="codes"><code>${e(r.secret.match(/.{1,4}/g).join(' '))}</code></div></li><li>Type the 6-digit code the app shows:</li></ol><form data-form="tf1"><input name="code" inputmode="numeric" autocomplete="one-time-code" required placeholder="123456"><div class="err" id="tferr"></div><div class="bar"><button type="submit">Turn on</button><button type="button" class="sec" data-act="close">Cancel</button></div></form>`); } catch (x) { fail(x); }
  };
  A.tfOff = () => formModal('Turn off two-step sign-in', [{ n: 'password', label: 'Your password', type: 'password', req: true }, { n: 'code', label: 'Current 6-digit code', req: true }], async (v) => { await api('POST', '/2fa/disable', v); S.user.twofa = false; done('Two-step sign-in is off.'); }, 'Turn off');
  A.tfOut = async () => { if (!confirm('Sign out of every device, including this one?')) return; await api('POST', '/account/signout-all'); S.user = null; render(); };

  // ---------------- Developer Console
  MOD_PAGES.devconsole = async () => {
    const d = await G('/developer/overview'), f = d.flags, s = d.subscription || {}, yes = (b, t) => `<span class="pill ${b ? 'Official' : 'A'}">${b ? t || 'Yes' : 'No'}</span>`;
    return `<h1>Developer Console</h1><p class="muted">${e(d.school)} &middot; version ${e(d.version)} &middot; Node ${e(d.node)} &middot; up ${d.uptime_min} min &middot; ${e(d.env)}</p>
      <div class="grid"><div class="kpi"><span>Active students</span><b>${d.students}</b></div><div class="kpi"><span>Users</span><b>${Object.values(d.users).reduce((a, b) => a + b, 0)}</b></div><div class="kpi"><span>Database size</span><b>${d.db_mb} MB</b></div><div class="kpi"><span>Failed logins (24h)</span><b>${d.failed_logins_24h}</b></div></div>
      <div class="card"><h3 style="margin-top:0">Subscription of this school</h3><p>Trial until <b>${e(s.trial_until || '-')}</b> &middot; Paid until <b>${e(s.paid_until || '-')}</b> &middot; Plan <b>${e(s.plan || '-')}</b> &middot; No-expiry licence ${yes(s.perpetual)}</p>
        <div class="bar"><button data-act="dvExtend">Add days (after a MoMo payment)</button><button class="sec" data-act="dvPerp" data-on="${s.perpetual ? 0 : 1}">${s.perpetual ? 'Remove no-expiry licence' : 'Give no-expiry licence'}</button><button class="danger" data-act="dvSuspend">Suspend school</button></div></div>
      <div class="card"><h3 style="margin-top:0">Safety switches</h3><p class="muted">Maintenance mode pauses the portal for everyone except you. Sign-out-all signs every user out immediately (use after a suspected leak).</p>
        <div class="bar"><button class="sec" data-act="dvMaint" data-on="${d.maintenance.on ? 0 : 1}">${d.maintenance.on ? 'Turn maintenance OFF' : 'Turn maintenance ON'}</button><button class="danger" data-act="dvRevoke">Sign everyone out</button></div></div>
      <h2>Server settings (values are never shown)</h2><div class="tw"><table><tbody>
        <tr><td>Paystack secret key set</td><td>${yes(f.paystack_key, 'Set')}</td></tr><tr><td>SMS key set</td><td>${yes(f.sms_key, 'Set')}</td></tr><tr><td>AI assistant key set</td><td>${yes(f.ai_key, 'Set')} <a href="#" data-act="aiTest">Test the AI</a></td></tr>
        <tr><td>SESSION_SECRET set</td><td>${yes(f.session_secret, 'Set')}</td></tr><tr><td>HTTPS enforced (production)</td><td>${yes(f.https_only)}</td></tr><tr><td>REQUIRE_2FA for admins/heads/bursars</td><td>${yes(f.require_2fa)}</td></tr><tr><td>SUBSCRIPTION_EXEMPT (must be No for paying schools)</td><td>${f.exempt ? '<span class="pill A">YES - never lock</span>' : yes(false)}</td></tr></tbody></table></div>
      <h2>Head and administrator accounts</h2>${table(['Name', 'Username', 'Role', '2-step', 'Last login', ''], d.admins.map((a) => [e(a.name), e(a.username), e(a.role), a.totp_on ? pill('On') : '<span class="pill A">Off</span>', a.last_login ? fmtDT(a.last_login) : '-', `<button class="sm sec" data-act="dvReset" data-id="${a.id}">Reset password</button>`]), 'None')}
      <h2>Recent subscription entries</h2>${table(['Date', 'Reference', 'Plan', 'Amount', 'How', 'Status'], d.payments.map((p) => [fmtDate(p.paid_on), e(p.reference), e(p.plan), p.amount ? money(p.amount) : '-', e(p.method), e(p.status)]), 'None')}
      <h2>Audit trail</h2><div id="dvAudit"><button class="sec" data-act="dvAudit">Load the latest 150 events</button></div>`;
  };
  A.dvExtend = () => formModal('Add subscription days', [{ n: 'days', label: 'Days to add (30 = a month, 90 = a term)', type: 'number', value: 30, req: true }, { n: 'amount', label: 'Amount received (GHS, for your record)', type: 'number', step: '0.01' }, { n: 'note', label: 'Note (e.g. MoMo ref)' }], async (v) => { await api('POST', '/developer/subscription', { action: 'extend', ...v }); done('Added.'); }, 'Add');
  A.dvPerp = async (el) => { if (!confirm('Change the no-expiry licence?')) return; await api('POST', '/developer/subscription', { action: 'perpetual', on: el.dataset.on === '1' }); done('Updated.'); };
  A.dvSuspend = async () => { if (!confirm('Suspend this school? Everyone except you is locked out until you add days or they pay.')) return; await api('POST', '/developer/subscription', { action: 'suspend' }); done('Suspended.'); };
  A.dvMaint = async (el) => { const on = el.dataset.on === '1'; const m = on ? prompt('Message shown to users:', 'The portal is being updated. Please try again shortly.') : ''; if (on && m === null) return; await api('POST', '/developer/maintenance', { on, message: m }); done(on ? 'Maintenance is ON.' : 'Maintenance is OFF.'); };
  A.dvRevoke = async () => { if (!confirm('Sign out every user now?')) return; await api('POST', '/developer/revoke-all'); toast('Everyone was signed out.'); };
  A.dvReset = (el) => formModal('Reset password', [{ n: 'clear_2fa', label: 'Also turn off two-step sign-in (lost phone)', type: 'select', opts: [['', 'No'], ['1', 'Yes']] }], async (v) => { const r = await api('POST', '/developer/reset-user', { user_id: +el.dataset.id, clear_2fa: !!v.clear_2fa }); closeModal(); modal(`<h2 style="margin-top:0">Temporary password</h2><p>Give this to <b>${e(r.username)}</b> now. It is shown only once.</p><div class="codes"><code>${e(r.temp_password)}</code></div><button data-act="close">Done</button>`); }, 'Reset');
  A.dvAudit = async () => { const rows = await G('/developer/audit?limit=150'); $('#dvAudit').innerHTML = table(['When', 'User', 'Action', 'Detail', 'IP'], rows.map((r) => [fmtDT(r.created), e(r.username || '-'), e(r.action), e(r.detail || ''), e(r.ip || '')]), 'Nothing.'); };
})();
