'use strict';
// v3.9 pages: Alumni, Class Fees, and the shared Delete button.
(() => {
  // One delete button for everything. path example: '/classes', id: 4, name: 'JHS 1'
  window.delb = (path, id, name, label) => `<button class="sm danger" data-act="delItem" data-path="${e(path)}" data-id="${id}" data-name="${e(name || '')}">${label || 'Delete'}</button>`;
  A.delItem = async (el) => {
    const nm = el.dataset.name ? ` "${el.dataset.name}"` : '';
    if (!confirm(`Delete${nm}? This cannot be undone.`)) return;
    el.disabled = true;
    try { await api('DELETE', el.dataset.path + '/' + el.dataset.id); done('Deleted.'); } catch (x) { el.disabled = false; toast(x.message); }
  };
  const st = (r) => (!r.charged ? '<span class="muted">-</span>' : r.balance <= 0 ? pill('PAID') : r.paid > 0 ? pill('PART') : pill('UNPAID'));

  // ------------------------------------------------ Alumni
  MOD_PAGES.alumni = async () => {
    const d = (rc.al = await G('/alumni'));
    return `<h1>Alumni</h1><p class="muted">Every student who graduates is saved here automatically with the details we had for them. You can add their phone, email and what they do now.</p>
      <div class="bar noprint"><button data-act="alNew">+ Add past student</button><select id="alYear" data-change="alFilter"><option value="">All years</option>${d.years.map((y) => `<option>${e(y)}</option>`).join('')}</select><input class="grow" id="alq" placeholder="Search name, ID or work" data-input="alFilter"><button class="sec" data-act="print">Print</button></div>
      <div id="alList">${alTable(d.rows)}</div>`;
  };
  const alTable = (rows) => table(['Name', 'Left class', 'Year', 'Final average', 'Contact', 'Doing now', ''], rows.map((a) => [`<b>${e(a.name)}</b><div class="muted">${e(a.code || '')} ${e(a.gender || '')}</div>`, e(a.last_class || ''), e(a.grad_year || ''), a.final_average === null || a.final_average === undefined ? '-' : a.final_average, `${e(a.phone || a.contact || '')}<div class="muted">${e(a.email || '')}</div>`, `${e(a.occupation || '')}<div class="muted">${e(a.further_study || '')}</div>`, `<span class="noprint">${a.student_id ? `<a class="btn sm sec" href="#/transcript/${a.student_id}">Transcript</a> ` : ''}<button class="sm sec" data-act="alEdit" data-id="${a.id}">Edit</button> ${delb('/alumni', a.id, a.name)}</span>`]), 'No alumni yet. They appear here when you graduate a class under Admissions > Promotion & Graduation.');
  A.alFilter = async () => { const y = $('#alYear').value, t = $('#alq').value; const d = await G('/alumni?' + new URLSearchParams({ ...(y ? { year: y } : {}), ...(t ? { q: t } : {}) })); rc.al = d; $('#alList').innerHTML = alTable(d.rows); };
  const alFields = (a = {}) => [{ n: 'name', label: 'Name', value: a.name, req: 1 }, { n: 'grad_year', label: 'Year they left', value: a.grad_year || '' }, { n: 'phone', label: 'Phone', value: a.phone || '' }, { n: 'email', label: 'Email', type: 'email', value: a.email || '' }, { n: 'occupation', label: 'Work now', value: a.occupation || '' }, { n: 'further_study', label: 'Further school / university', value: a.further_study || '' }, { n: 'notes', label: 'Notes', value: a.notes || '' }];
  A.alNew = () => formModal('Add a past student', [...alFields(), { n: 'last_class', label: 'Last class' }, { n: 'gender', label: 'Gender', type: 'select', opts: [['Male', 'Male'], ['Female', 'Female']], blank: '-' }], async (o) => { await api('POST', '/alumni', o); done('Saved.'); }, 'Save');
  A.alEdit = (el) => { const a = rc.al.rows.find((x) => x.id === +el.dataset.id); formModal('Edit ' + a.name, alFields(a), async (o) => { await api('PUT', '/alumni/' + a.id, o); done('Saved.'); }, 'Save'); };

  // ------------------------------------------------ Class Fees
  const FQ = [['Daily', 'Daily'], ['Weekly', 'Weekly'], ['Monthly', 'Monthly'], ['Termly', 'Termly']];
  MOD_PAGES.classfees = async () => {
    const c = (rc.cf = await G('/classfees'));
    if (!c.staff) return `<h1>Class Fees</h1><p class="muted">${e(c.term)}, ${e(c.year)}</p>${c.rows.length ? c.rows.map((r) => `<div class="card"><h3 style="margin-top:0">${e(r.name)} <span class="muted">${e(r.class_name || '')}</span></h3>${kv([['Charged', money(r.charged)], ['Paid', money(r.paid)], ['Balance', money(r.balance)]])}<div class="bar">${st(r)}<button class="sec" data-act="cfHist" data-id="${r.id}">See details</button></div></div>`).join('') : '<div class="card"><p>No student is linked to your account.</p></div>'}`;
    rc.cfrows = c.rows;
    return `<h1>Class Fees</h1><p class="muted">${e(c.term)}, ${e(c.year)}. Fees charged to a class every day, week, month or term (for example extra classes, feeding, books). Set the fee once, then charge it for a period with one button.</p>
      ${kv([['Charged', money(c.totals.charged)], ['Collected', money(c.totals.paid)], ['Outstanding', money(c.totals.outstanding)]])}
      <h2>Fee schedule</h2><div class="bar"><button data-act="cfItemNew">+ Add a class fee</button></div>
      ${table(['Fee', 'Class', 'Amount', 'How often', 'Status', ''], c.items.map((i) => [`<b>${e(i.name)}</b>`, e(i.class_name || 'All classes'), money(i.amount), pill(i.frequency), i.active ? pill('Active') : '<span class="pill A">Off</span>', `<button class="sm" data-act="cfBill" data-id="${i.id}" ${i.active ? '' : 'disabled'}>Charge now</button> <button class="sm sec" data-act="cfItemEdit" data-id="${i.id}">Edit</button> ${delb('/classfees/items', i.id, i.name)}`]), 'No class fees yet. Press "+ Add a class fee".')}
      <h2>Students</h2><div class="bar"><input class="grow" id="cfq" placeholder="Search student" data-input="cfSearch"></div><div id="cflist">${cfTable(rc.cfrows)}</div>`;
  };
  const cfTable = (rows) => table(['ID', 'Student', 'Class', 'Charged', 'Paid', 'Balance', 'Status', ''], rows.map((r) => [e(r.code), e(r.name), e(r.class_name || ''), money(r.charged), money(r.paid), `<b>${money(r.balance)}</b>`, st(r), `<button class="sm" data-act="cfPay" data-id="${r.id}">Pay</button> ${btn('cfCharge', '+ Charge', r.id)} ${btn('cfHist', 'History', r.id)}`]), 'No students.');
  A.cfSearch = () => { const t = $('#cfq').value.toLowerCase(); $('#cflist').innerHTML = cfTable(rc.cfrows.filter((r) => (r.name + r.code).toLowerCase().includes(t))); };
  const itemFields = (i = {}) => [{ n: 'name', label: 'Fee name (e.g. Extra classes)', value: i.name || '', req: 1 }, { n: 'class_id', label: 'Charged to', type: 'select', opts: S.classes.map((c) => [c.id, c.name]), blank: 'All classes', value: i.class_id || '' }, { n: 'amount', label: 'Amount (GH₵)', type: 'number', step: '0.01', value: i.amount || '', req: 1 }, { n: 'frequency', label: 'How often', type: 'select', opts: FQ, value: i.frequency || 'Termly' }];
  A.cfItemNew = () => formModal('Add a class fee', itemFields(), async (o) => { if (!o.class_id) delete o.class_id; await api('POST', '/classfees/items', o); done('Saved.'); }, 'Save');
  A.cfItemEdit = (el) => { const i = rc.cf.items.find((x) => x.id === +el.dataset.id); formModal('Edit ' + i.name, [...itemFields(i), { n: 'active', label: 'Active', type: 'select', opts: [['1', 'Yes'], ['0', 'No (stop charging)']], value: i.active ? '1' : '0' }], async (o) => { o.active = o.active === '0' ? 0 : 1; o.class_id = o.class_id || null; await api('PUT', '/classfees/items/' + i.id, o); done('Saved.'); }, 'Save'); };
  A.cfBill = (el) => { const i = rc.cf.items.find((x) => x.id === +el.dataset.id), today = new Date().toISOString().slice(0, 10), d = i.frequency === 'Daily';
    formModal(`Charge: ${i.name} (${i.frequency.toLowerCase()}, ${money(i.amount)})`, [{ n: 'date', label: d ? 'First day' : i.frequency === 'Termly' ? 'Date (the current term is charged)' : 'Any date in the period to charge', type: 'date', value: today }, ...(d ? [{ n: 'to_date', label: 'Last day (optional: charges every school day from the first day to this day)', type: 'date' }] : [])],
      async (o) => { if (!o.to_date) delete o.to_date; const r = await api('POST', '/classfees/bill', { ...o, item_id: i.id }); done(`Charged ${r.billed} time(s)${r.skipped ? `, ${r.skipped} already charged` : ''}.`); }, 'Charge students'); };
  A.cfCharge = (el) => formModal('Add a one-off charge', [{ n: 'amount', label: 'Amount', type: 'number', step: '0.01', req: 1 }, { n: 'description', label: 'What for' }], async (o) => { await api('POST', '/classfees/charge', { ...o, student_id: el.dataset.id }); done('Charge added.'); });
  A.cfPay = (el) => { const r = rc.cfrows.find((x) => String(x.id) === el.dataset.id); formModal('Class fee payment: ' + r.name, [{ n: 'amount', label: `Amount (balance ${money(r.balance)})`, type: 'number', step: '0.01', req: 1, value: r.balance > 0 ? r.balance : '' }, { n: 'method', label: 'Method', type: 'select', opts: ['Cash', 'Mobile Money', 'Bank Transfer'].map((x) => [x, x]) }, { n: 'remarks', label: 'Note (optional)' }],
    async (o) => { const p = await api('POST', '/classfees/payments', { ...o, student_id: r.id }); closeModal(); toast('Payment recorded.'); location.hash = '#/receipt/k-' + p.id; }, 'Record payment'); };
  A.cfHist = async (el) => { const h = await G('/classfees/student/' + el.dataset.id), staff = ['admin', 'bursar'].includes(S.user.role), adm = S.user.role === 'admin';
    modal(`<h2 style="margin-top:0">${e(h.name)}: class fee account</h2>${kv([['Charged', money(h.charged)], ['Paid', money(h.paid)], ['Balance', money(h.balance)]])}
    <h3>Payments</h3>${table(['Receipt', 'Date', 'Amount', 'Method', ''], h.payments.map((p) => [e(p.receipt), fmtDate(p.date), money(p.amount), e(p.method), `<a class="btn sm sec" href="#/receipt/k-${p.id}">Receipt</a>${adm ? ' ' + delb('/classfees/payments', p.id, p.receipt) : ''}`]), 'No payments yet.')}
    <h3>Charges</h3>${table(['Date', 'Description', 'Amount', ''], h.charges.map((c) => [fmtDate(c.created), e(c.label), money(c.amount), staff ? delb('/classfees/charges', c.id, c.label) : '']), 'None.')}<div class="bar" style="justify-content:flex-end"><button data-act="close">Close</button></div>`, true); };
})();

A.aiTest = async () => { try { const r = await api('POST', '/assistant/test'); alert(r.message); } catch (x) { alert(x.message); } };
