'use strict';
// v3.7 pages: Payroll, My Payslips, Certificates (with public verification).
(() => {
  const adm = () => S.user.role === 'admin', hr = () => S.user.role === 'hr';
  const mon = (m) => new Date(m + '-01T00:00:00Z').toLocaleDateString([], { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const slipHtml = (s, month) => `<div class="slip"><div class="slip-h"><b>${e(S.cfg.school_name)}</b><span>PAYSLIP &middot; ${e(mon(month))}</span></div>
    <div class="slip-who"><b>${e(s.name)}</b> <span class="muted">${e(s.title || '')}</span></div>
    <table><tbody><tr><td>Basic salary</td><td class="num">${money(s.basic)}</td></tr><tr><td>Allowances</td><td class="num">${money(s.allowance)}</td></tr><tr class="sub"><td>Gross pay</td><td class="num">${money(s.gross)}</td></tr>
    <tr><td>SSNIT (employee)</td><td class="num">- ${money(s.ssnit_emp)}</td></tr><tr><td>Income tax (PAYE)</td><td class="num">- ${money(s.tax)}</td></tr><tr><td>Other deductions</td><td class="num">- ${money(s.other)}</td></tr><tr class="tot"><td>NET PAY</td><td class="num">${money(s.net)}</td></tr></tbody></table>
    <p class="muted">Employer SSNIT contribution: ${money(s.ssnit_er)}${s.bank ? ` &middot; Paid to ${e(s.bank)} ${e(s.account)}` : ''}</p></div>`;

  MOD_PAGES.payroll = async (arg) => {
    const tab = arg && /^\d+$/.test(arg) ? 'run' : (arg || 'staff');
    const tabs = tabsBar('payroll', [['staff', 'Salaries'], ['runs', 'Monthly payrolls']], tab === 'run' ? 'runs' : tab);
    if (tab === 'run') {
      const d = await G('/payroll/runs/' + arg), r = d.run, tot = d.slips.reduce((a, s) => ({ g: a.g + s.gross, n: a.n + s.net, se: a.se + s.ssnit_emp, sr: a.sr + s.ssnit_er, t: a.t + s.tax }), { g: 0, n: 0, se: 0, sr: 0, t: 0 });
      rc.pr = d;
      return `<div class="bar noprint"><a class="btn sec" href="#/payroll/runs">Back</a><button data-act="print">Print all payslips</button>${adm() && r.status === 'Draft' ? `<button class="gold" data-act="prApprove" data-id="${r.id}">Approve payroll</button>` : ''}${adm() && r.status === 'Approved' ? `<button data-act="prPaid" data-id="${r.id}">Mark as paid</button>` : ''}${r.status === 'Draft' ? `<button class="sec" data-act="prDel" data-id="${r.id}">Delete draft</button>` : ''}</div>
        <h1>Payroll: ${e(mon(r.month))} ${pill(r.status)}</h1>${kv([['Staff', d.slips.length], ['Gross', money(tot.g)], ['SSNIT employee', money(tot.se)], ['Tax', money(tot.t)], ['Net to pay', money(tot.n)], ['Employer SSNIT', money(tot.sr)]])}
        ${table(['Staff', 'Basic', 'Allowance', 'Gross', 'SSNIT', 'Tax', 'Other', 'Net', 'Bank'], d.slips.map((s) => [`<b>${e(s.name)}</b><div class="muted">${e(s.title || '')}</div>`, money(s.basic), money(s.allowance), money(s.gross), money(s.ssnit_emp), money(s.tax), money(s.other), `<b>${money(s.net)}</b>`, e((s.bank || '') + ' ' + (s.account || ''))]), 'No payslips.')}
        <div class="slips onlyprint">${d.slips.map((s) => slipHtml(s, r.month)).join('')}</div>`;
    }
    if (tab === 'runs') {
      const runs = await G('/payroll/runs');
      return `${tabs}<h1>Monthly payrolls</h1><p class="muted">Prepare the payroll, then the head approves it. The person who prepared it cannot approve it.</p><div class="bar"><button data-act="prNew">+ Prepare a month</button></div>
        ${table(['Month', 'Staff', 'Gross', 'Net', 'Status', ''], runs.map((r) => [`<b>${e(mon(r.month))}</b>`, r.staff, money(r.gross_total), money(r.net_total), pill(r.status), `<a class="btn sm" href="#/payroll/${r.id}">Open</a>`]), 'No payrolls yet.')}`;
    }
    const d = await G('/payroll/profiles'); rc.pp = d;
    return `${tabs}<h1>Salaries</h1><p class="muted">Set each staff member's pay. SSNIT is worked out from basic pay (employee ${d.rates.ssnit_emp}%, employer ${d.rates.ssnit_er}%). Income tax (PAYE) is typed in by you from the current Ghana Revenue Authority tables, because the bands change.${adm() ? ' <a href="#" data-act="prRates">Change SSNIT rates</a>' : ''}</p>
      ${table(['Staff', 'Basic', 'Allowance', 'SSNIT', 'Tax', 'Other', 'Net pay', ''], d.rows.map((r) => [`<b>${e(r.name)}</b><div class="muted">${e(r.title || '')}</div>`, r.set ? money(r.basic) : '<span class="muted">not set</span>', money(r.allowance), r.ssnit ? 'Yes' : 'No', money(r.tax), money(r.other_deduction), r.set ? `<b>${money(r.net)}</b>` : '', `<button class="sm" data-act="prEdit" data-id="${r.staff_id}">${r.set ? 'Edit' : 'Set pay'}</button>`]), 'Add staff first under Teachers & Staff.')}`;
  };
  A.prEdit = (el) => { const r = rc.pp.rows.find((x) => x.staff_id === +el.dataset.id);
    formModal('Pay for ' + r.name, [{ n: 'basic', label: 'Basic salary (monthly)', type: 'number', step: '0.01', value: r.basic, req: true }, { n: 'allowance', label: 'Allowances', type: 'number', step: '0.01', value: r.allowance }, { n: 'ssnit', label: 'Pays SSNIT', type: 'select', opts: [['1', 'Yes'], ['0', 'No']], value: r.ssnit ? '1' : '0' }, { n: 'tax', label: 'Income tax (PAYE) per month', type: 'number', step: '0.01', value: r.tax }, { n: 'other_deduction', label: 'Other deductions (loan, welfare)', type: 'number', step: '0.01', value: r.other_deduction }, { n: 'bank', label: 'Bank or MoMo', value: r.bank }, { n: 'account', label: 'Account / MoMo number', value: r.account }],
      async (v) => { await api('PUT', '/payroll/profiles/' + r.staff_id, { ...v, ssnit: v.ssnit === '1' }); done('Saved.'); }, 'Save'); };
  A.prRates = () => formModal('SSNIT rates', [{ n: 'ssnit_emp', label: 'Employee %', type: 'number', step: '0.1', value: rc.pp.rates.ssnit_emp }, { n: 'ssnit_er', label: 'Employer %', type: 'number', step: '0.1', value: rc.pp.rates.ssnit_er }], async (v) => { await api('PUT', '/payroll/rates', v); done('Saved.'); }, 'Save');
  A.prNew = () => formModal('Prepare payroll', [{ n: 'month', label: 'Month', type: 'month', value: new Date().toISOString().slice(0, 7), req: true }], async (v) => { const r = await api('POST', '/payroll/runs', v); closeModal(); location.hash = '#/payroll/' + r.id; }, 'Prepare');
  const prAct = (path, msg) => async (el) => { if (!confirm(msg)) return; try { await api(path === 'DEL' ? 'DELETE' : 'POST', `/payroll/runs/${el.dataset.id}` + (path === 'DEL' ? '' : '/' + path)); if (path === 'DEL') location.hash = '#/payroll/runs'; else render(); } catch (x) { fail(x); } };
  A.prApprove = prAct('approve', 'Approve this payroll? Staff will be able to see their payslips.'); A.prPaid = prAct('paid', 'Mark this payroll as paid?'); A.prDel = prAct('DEL', 'Delete this draft payroll?');

  MOD_PAGES.payslips = async () => {
    const rows = await G('/my-payslips');
    return `<h1>My Payslips</h1><p class="muted">Your payslips appear here once the head has approved the month's payroll.</p>${rows.length ? `<div class="slips">${rows.map((s) => slipHtml(s, s.month)).join('')}</div><div class="bar noprint"><button data-act="print">Print</button></div>` : '<div class="card"><p>No payslips yet. If you expected one, ask the school office to link your staff record to your login.</p></div>'}`;
  };

  // ---------------- certificates
  MOD_PAGES.certificates = async (arg) => {
    if (arg) { const c = (await G('/certificates')).find((x) => x.id === +arg); if (!c) return '<p>Not found.</p>';
      const logo = S.brand && S.brand.logo ? `<img src="${e(S.brand.logo)}" alt="" class="cert-logo">` : '';
      return `<div class="bar noprint"><a class="btn sec" href="#/certificates">Back</a><button data-act="print">Print</button></div>
        <div class="cert">${logo}<h1>${e(S.cfg.school_name)}</h1><div class="cert-m">${e(S.cfg.motto || '')}</div><div class="cert-k">${e(c.kind)}</div>${c.revoked ? '<div class="cert-void">CANCELLED</div>' : ''}
        <p>This is to certify that</p><div class="cert-n">${e(c.student_name)}</div><p>${e(c.class_name ? 'of ' + c.class_name : '')}</p>${c.note ? `<p class="cert-t">${e(c.note)}</p>` : ''}
        <div class="cert-f"><div>Issued on ${fmtDate(c.issued_on)}</div><div>Head Teacher: ____________________</div></div><div class="cert-v">No. ${e(c.number)} &middot; Verify at ${e(location.origin)}/verify.html &middot; code ${e(c.code)}</div></div>`; }
    const rows = rc.ce = await G('/certificates');
    return `<h1>Certificates</h1><p class="muted">Every certificate has a number and a code. Anyone can check one at <b>${e(location.origin)}/verify.html</b>.</p>${adm() ? '<div class="bar"><button data-act="ceNew">+ Issue a certificate</button></div>' : ''}
      ${table(['Number', 'Student', 'Type', 'Issued', 'Status', ''], rows.map((c) => [e(c.number), `<b>${e(c.student_name)}</b><div class="muted">${e(c.class_name || '')}</div>`, e(c.kind), fmtDate(c.issued_on), c.revoked ? '<span class="pill A">Cancelled</span>' : pill('Valid'), `<a class="btn sm" href="#/certificates/${c.id}">Open / print</a>${adm() && !c.revoked ? ' ' + btn('ceRevoke', 'Cancel', c.id) : ''}${adm() ? ' ' + delb('/certificates', c.id, c.number) : ''}`]), 'No certificates yet.')}`;
  };
  A.ceNew = async () => { const [kinds, st] = await Promise.all([G('/certificates/kinds'), G('/students')]); formModal('Issue a certificate', [{ n: 'student_id', label: 'Student', type: 'select', opts: st.map((s) => [s.id, `${s.name} (${s.class_name || '-'})`]), blank: 'Choose student', req: true }, { n: 'kind', label: 'Type', type: 'select', opts: kinds.map((k) => [k, k]) }, { n: 'note', label: 'Wording (optional, e.g. "has successfully completed JHS 3 in 2026")', type: 'textarea', rows: 3 }], async (v) => { const r = await api('POST', '/certificates', v); closeModal(); location.hash = '#/certificates/' + r.id; }, 'Issue'); };
  A.ceRevoke = async (el) => { if (!confirm('Cancel this certificate? It will show as invalid when checked.')) return; await api('POST', `/certificates/${el.dataset.id}/revoke`); done('Cancelled.'); };
})();
