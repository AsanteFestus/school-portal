'use strict';
// v3.8 pages: Student Documents, Analytics, Report Builder, Schools (many schools on one installation).
(() => {
  const dl = (name, text) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv' })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); };
  const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const bar = (v, max, cls = '') => `<div class="mbar ${cls}"><i style="width:${Math.max(0, Math.min(100, max ? v / max * 100 : 0))}%"></i></div>`;

  // ------------------------------------------------ Student Documents
  MOD_PAGES.docvault = async (arg) => {
    let list;
    if (S.user.role === 'parent') list = (await G('/fees')).rows.map((r) => ({ id: r.student_id, name: r.name }));
    else list = (await G('/students')).map((s) => ({ id: s.id, name: s.name + (s.class_name ? ' (' + s.class_name + ')' : '') }));
    const sid = +arg || (list[0] && list[0].id) || 0; rc.dvStu = sid;
    const docs = sid ? await G('/student-docs?student_id=' + sid) : [];
    const mayAdd = true;
    return `<h1>Student Documents</h1><p class="muted">Birth certificates, transfer letters, medical papers and other files kept safely with the student. PDF, PNG or JPG, up to 6 MB. Only the school office and the class teacher can see everything; a parent sees only what is shared.</p>
      <div class="bar"><select data-change="dvPick">${opts(list.map((s) => [s.id, s.name]), sid)}</select>${mayAdd && sid ? '<button data-act="dvAdd">+ Add a document</button>' : ''}</div>
      ${table(['Title', 'Type', 'File', 'Added', 'Shared', ''], docs.map((d) => [`<b>${e(d.title)}</b>`, e(d.kind || ''), e(d.name || '') + ' <span class="muted">' + fsize(d.size) + '</span>', fmtDate(d.created) + (d.by_name ? '<div class="muted">' + e(d.by_name) + '</div>' : ''), d.shared ? pill('Yes') : '<span class="muted">No</span>', `<a class="btn sm" href="/api/student-docs/${d.id}/file">Download</a> <button class="sm danger" data-act="dvDel" data-id="${d.id}">Delete</button>`]), 'No documents for this student yet.')}`;
  };
  A.dvPick = (el) => { location.hash = '#/docvault/' + el.value; };
  A.dvAdd = async () => {
    const kinds = await G('/student-docs/kinds'), parent = S.user.role === 'parent';
    formModal('Add a document', [{ n: 'title', label: 'Title', req: true }, { n: 'kind', label: 'Type', type: 'select', opts: kinds.map((k) => [k, k]) }, ...(parent ? [] : [{ n: 'shared', label: 'Show to the parent', type: 'select', opts: [['0', 'No'], ['1', 'Yes']] }]), { n: 'file', label: 'File (PDF, PNG or JPG)', type: 'file', req: true }],
      async (v) => { const f = $('#f_file').files[0]; if (!f) throw new Error('Choose a file.'); if (f.size > 6 * 1048576) throw new Error('The file is larger than 6 MB.');
        const r = await fetch(`/api/student-docs?student_id=${rc.dvStu}&kind=${encodeURIComponent(v.kind)}&shared=${v.shared === '1' ? 1 : 0}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-requested-with': 'sms', 'x-filename': encodeURIComponent(f.name), 'x-title': encodeURIComponent(v.title) }, body: f });
        const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Upload failed.'); done('Document saved.'); }, 'Upload');
  };
  A.dvDel = async (el) => { if (!confirm('Delete this document?')) return; await api('DELETE', '/student-docs/' + el.dataset.id); done('Deleted.'); };

  // ------------------------------------------------ Analytics
  MOD_PAGES.analytics = async () => {
    const a = await G('/analytics'), out = [`<h1>Analytics</h1><p class="muted">${e(a.term)} ${e(a.year)}. Figures update as marks and payments are entered.</p>`];
    if (a.classes) {
      out.push(`<h2>Classes compared</h2>` + table(['Class', 'Students', 'Average', 'Pass rate', 'Attendance'], a.classes.map((c) => [`<b>${e(c.name)}</b>`, c.students, c.average === null ? '-' : c.average + ' ' + bar(c.average, 100), c.pass_rate === null ? '-' : c.pass_rate + '% ' + bar(c.pass_rate, 100, 'ok'), c.attendance === null ? '-' : c.attendance + '% ' + bar(c.attendance, 100)]), 'No results yet.'));
      if (a.heat.rows.length) out.push(`<h2>Average mark by subject</h2><div class="tw"><table><thead><tr><th>Class</th>${a.heat.subjects.map((s) => `<th>${e(s.name)}</th>`).join('')}</tr></thead><tbody>${a.heat.rows.map((r) => `<tr><td><b>${e(r.class)}</b></td>${a.heat.subjects.map((s) => { const v = r.cells[s.id]; return `<td class="${v === undefined ? '' : v < a.pass_mark ? 'heat-lo' : v >= 70 ? 'heat-hi' : ''}">${v === undefined ? '-' : v}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`);
      out.push(`<h2>Average across terms</h2>` + table(['Term', 'Average', 'Marks recorded'], a.trend.map((t) => [e(t.term), t.average + ' ' + bar(t.average, 100), t.entries]), 'Not enough history yet.'));
      out.push(`<h2>By gender</h2>` + table(['Gender', 'Students', 'Average'], a.gender.map((g) => [e(g.gender), g.students, g.average]), 'No data.'));
      out.push(`<h2>Top 10 students</h2>` + table(['Student', 'Class', 'Average', 'Grade'], a.top.map((t) => [`<b>${e(t.name)}</b>`, e(t.class), t.average, e(t.grade || '')]), 'No data.'));
      out.push(`<h2>Students who need support</h2><p class="muted">Below the pass mark (${a.pass_mark}) or attending less than 75% of days.</p>` + table(['Student', 'Class', 'Average', 'Why'], a.risk.map((t) => [`<b>${e(t.name)}</b>`, e(t.class), t.average, e(t.why)]), 'Nobody is flagged.'));
    }
    if (a.fees) {
      out.push(`<h2>Fee collection by class</h2>` + table(['Class', 'Students', 'Billed', 'Paid', 'Owing', 'Collected'], a.fees.map((f) => [`<b>${e(f.class)}</b>`, f.students, money(f.billed), money(f.paid), money(f.owing), f.rate === null ? '-' : f.rate + '% ' + bar(f.rate, 100, 'ok')]), 'No data.'));
      const mx = Math.max(1, ...a.monthly.map((m) => m.total));
      out.push(`<h2>Money received per month</h2>` + table(['Month', 'Received'], a.monthly.map((m) => [e(m.month), money(m.total) + ' ' + bar(m.total, mx, 'ok')]), 'No payments yet.'));
    }
    return out.join('');
  };

  // ------------------------------------------------ Report Builder
  MOD_PAGES.reportbuilder = async () => {
    const ds = rc.rbDs = await G('/report-builder');
    return `<h1>Report Builder</h1><p class="muted">Choose what you want to see, tick the columns, and download it for Excel. Only information you are allowed to see is offered.</p>
      <div class="card"><form data-form="rbRun"><div class="row2"><label>Report<select name="rtype" data-change="rbCols">${opts(ds.map((d) => [d.key, d.label]))}</select></label>
      <label>Class<select name="class_id">${classOpts('', 'All classes')}</select></label></div>
      <div class="row2"><label>From (payments)<input type="date" name="from"></label><label>To (payments)<input type="date" name="to"></label></div>
      <div id="rbCols" class="checks"></div>
      <div class="row2"><label>Search inside the report<input name="search" placeholder="optional"></label><label>Sort by<select name="sort" id="rbSort"></select></label></div>
      <label class="rbchk"><input type="checkbox" name="desc"> Biggest first</label>
      <div class="bar"><button type="submit">Show report</button><button type="button" class="sec" data-act="rbCsv">Download for Excel</button><button type="button" class="sec" data-act="print">Print</button></div></form></div><div id="rbOut"></div>`;
  };
  const rbFill = () => { const f = $('form[data-form=rbRun]'); if (!f) return; const d = rc.rbDs.find((x) => x.key === f.elements.rtype.value) || rc.rbDs[0]; if (!d) return;
    $('#rbCols').innerHTML = d.columns.map(([k, l]) => `<label class="rbchk"><input type="checkbox" name="col" value="${e(k)}" checked> ${e(l)}</label>`).join('');
    $('#rbSort').innerHTML = '<option value="">Default</option>' + d.columns.map(([k, l]) => `<option value="${e(k)}">${e(l)}</option>`).join(''); };
  A.rbCols = rbFill; new MutationObserver(() => { if ($('#rbCols') && !$('#rbCols').children.length) rbFill(); }).observe(document.body, { childList: true, subtree: true });
  const rbBody = () => { const f = $('form[data-form=rbRun]'), fd = new FormData(f); return { dataset: fd.get('rtype'), class_id: fd.get('class_id') || undefined, from: fd.get('from') || undefined, to: fd.get('to') || undefined, search: fd.get('search') || '', sort: fd.get('sort') || undefined, desc: !!fd.get('desc'), columns: fd.getAll('col') }; };
  const rbShow = async () => { const r = rc.rb = await api('POST', '/report-builder/run', rbBody()); $('#rbOut').innerHTML = `<h2>${e(r.label)} <span class="muted">(${r.rows.length} rows)</span></h2>` + table(r.columns.map((c) => c[1]), r.rows.map((x) => r.columns.map((c) => e(x[c[0]]))), 'Nothing matches.'); return r; };
  F.rbRun = async () => { await rbShow(); };
  A.rbCsv = async () => { const r = rc.rb && JSON.stringify(rbBody()) === rc.rbKey ? rc.rb : await rbShow(); rc.rbKey = JSON.stringify(rbBody()); dl('report.csv', [r.columns.map((c) => csvCell(c[1])).join(','), ...r.rows.map((x) => r.columns.map((c) => csvCell(x[c[0]])).join(','))].join('\r\n')); };

  // ------------------------------------------------ Schools (developer only)
  MOD_PAGES.schools = async () => {
    let list; try { list = await G('/developer/schools'); } catch (x) { return `<h1>Schools</h1><div class="card"><p>${e(x.message)}</p><p class="muted">To host several schools on one installation, set <b>MULTI_SCHOOL=1</b> on the server and open this page from your platform address. Each school gets its own separate database, users, backups and subscription.</p></div>`; }
    rc.sch = list;
    return `<h1>Schools</h1><p class="muted">Each school here has its own private database. A school is reached by its own web address.</p><div class="bar"><button data-act="schNew">+ Add a school</button></div>
      ${table(['School', 'Code', 'Address', 'Students', 'Users', 'Subscription', 'Status', ''], list.map((s) => [`<b>${e(s.name)}</b>`, e(s.slug), e(s.host || '(code.your-domain)'), s.students, s.users, e((s.sub && (s.sub.paid_until || s.sub.trial_until)) || '-'), s.suspended ? '<span class="pill A">Suspended</span>' : pill('Active'), `<button class="sm" data-act="schEdit" data-slug="${e(s.slug)}">Edit</button> <button class="sm ${s.suspended ? '' : 'danger'}" data-act="schSus" data-slug="${e(s.slug)}" data-on="${s.suspended ? 0 : 1}">${s.suspended ? 'Reactivate' : 'Suspend'}</button>`]), 'No schools yet.')}`;
  };
  A.schNew = () => formModal('Add a school', [{ n: 'name', label: 'School name', req: true }, { n: 'slug', label: 'School code (letters, numbers, dashes)', req: true }, { n: 'host', label: 'Own web address (optional, e.g. portal.school.edu.gh)' }],
    async (v) => { const r = await api('POST', '/developer/schools', v); closeModal(); modal(`<h2>School created</h2><p>Give these sign-in details to the school. The password is shown <b>once</b> and must be changed at first login.</p><div class="card"><p>Address: <b>${e(r.address)}</b></p><p>Username: <b>${e(r.admin_username)}</b></p><p>Temporary password: <b>${e(r.temp_password)}</b></p></div><div class="bar"><button data-act="close">Done</button></div>`); }, 'Create');
  A.schEdit = (el) => { const s = rc.sch.find((x) => x.slug === el.dataset.slug); formModal('Edit ' + s.name, [{ n: 'name', label: 'School name', value: s.name }, { n: 'host', label: 'Web address', value: s.host }], async (v) => { await api('PUT', '/developer/schools/' + s.slug, v); done('Saved.'); }, 'Save'); };
  A.schSus = async (el) => { if (!confirm(el.dataset.on === '1' ? 'Suspend this school? Its users cannot sign in.' : 'Reactivate this school?')) return; await api('POST', `/developer/schools/${el.dataset.slug}/suspend`, { on: el.dataset.on === '1' }); done('Updated.'); };
})();
