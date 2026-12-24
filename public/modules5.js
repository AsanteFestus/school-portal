'use strict';
// v3.3 screens: E-library, canteen, receipts, report remarks, SMS & messages, exam timetable, tasks & quizzes, gradebook, resources, school colours.
const toUtc = (v) => (v ? new Date(v).toISOString().slice(0, 16) : '');
const fromUtc = (s) => (s ? new Date(s + ':00Z') : null);
const fmtDT = (s) => (s ? fromUtc(s).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '');
const localInput = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const isAdminU = () => S.user.role === 'admin';
async function upFile(method, url, file, extra) {
  const r = await fetch('/api' + url, { method, headers: { 'content-type': 'application/octet-stream', 'x-requested-with': 'sms', 'x-filename': encodeURIComponent(file ? file.name : 'none') }, body: file || new Blob([]) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Upload failed.'); return j;
}
const fsize = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

// ================================================================ E-LIBRARY
// ================================================================ LIBRARY (physical books + e-books in one place)
function libTabs(cur) {
  const t = [['ebooks', 'E-Books']];
  if (S.user.role !== 'student' && can('library')) t.push(['books', 'Physical Books'], ['loans', 'Physical Loans']);
  if (['admin', 'teacher'].includes(S.user.role)) t.push(['history', 'E-Book Loans']);
  return tabsBar('library', t, cur || 'ebooks');
}
MOD_PAGES.elibrary = async () => MOD_PAGES.library('ebooks'); // old links still work
MOD_PAGES.library = async (tab = 'ebooks') => {
  if (tab === 'books' || tab === 'loans') return MOD_PAGES.libraryPhysical(tab);
  const head = '<h1>Library</h1>' + libTabs(tab);
  if (tab === 'history') {
    const rows = await G('/ebooks/loans/all');
    return head + `<p class="muted">Every e-book loan${S.user.role === 'teacher' ? ' of the books you uploaded' : ''}.</p>` + table(['Book', 'Reader', 'Borrowed', 'Due', 'Returned'], rows.map((l) => [e(l.title), `${e(l.borrower)} <span class="muted">${e(l.role)}</span>`, fmtDT(l.borrowed_at), fmtDT(l.due_at), l.returned_at ? fmtDT(l.returned_at) : (l.due_at > new Date().toISOString().slice(0, 16) ? pill('On loan') : pill('Expired'))]));
  }
  const books = (rc.eb = await G('/ebooks')), up = ['admin', 'teacher'].includes(S.user.role) || can('library', 'manage');
  const subj = [...new Set(books.map((b) => b.subject).filter(Boolean))].sort(), f = S.libF || { q: '', sub: '' };
  const shown = books.filter((b) => (!f.sub || b.subject === f.sub) && (!f.q || (b.title + ' ' + (b.author || '') + ' ' + (b.category || '')).toLowerCase().includes(f.q.toLowerCase())));
  return head + `<p class="muted">Read books online. A book can be read by <b>one person at a time</b>: once someone borrows it, nobody else can borrow or read it until it is returned or the return date passes. Books are read on screen only and cannot be downloaded.</p>
    <div class="bar"><input id="lbq" placeholder="Search title, author or category" value="${e(f.q)}" data-input="lbFilter" style="max-width:280px"><select id="lbs" data-change="lbFilter" style="max-width:200px">${opts(subj.map((x) => [x, x]), f.sub, 'All subjects')}</select>${up ? '<button data-act="ebNew">+ Upload e-book (PDF)</button>' : ''}</div>
    ${shown.length ? `<div class="grid2">${shown.map((b) => `<div class="card book"><h3 style="margin:0">${e(b.title)}</h3><div class="muted">${e(b.author || '')}${b.subject ? ' &middot; ' + e(b.subject) : ''}${b.category ? ' &middot; ' + e(b.category) : ''}</div>
      ${b.description ? `<p>${e(b.description)}</p>` : ''}<p>${pill(b.status)} <span class="muted">${b.status === 'On loan' ? 'until ' + fmtDT(b.due_at) : 'up to ' + b.loan_days + ' days'}</span>${b.avail_from || b.avail_to ? `<br><span class="muted">Open ${b.avail_from ? 'from ' + fmtDate(b.avail_from) : ''} ${b.avail_to ? 'to ' + fmtDate(b.avail_to) : ''}</span>` : ''}${b.borrower ? `<br><span class="muted">Reader: ${e(b.borrower)}</span>` : ''}${b.uploader ? `<br><span class="muted">Added by ${e(b.uploader)}</span>` : ''}</p>
      <div class="bar">${b.mine ? `<a class="btn" href="#/ebook/${b.id}">Read now</a>${btn('ebReturn', 'Return', b.id)}` : b.status === 'Available' ? `<button data-act="ebBorrow" data-id="${b.id}">Borrow</button>` : `<button disabled>${e(b.status)}</button>`}
      ${b.can_preview && !b.mine ? `<a class="btn sec sm" href="#/ebook/${b.id}">Preview</a>` : ''}${b.can_delete && b.status === 'On loan' && !b.mine ? btn('ebReturn', 'Force return', b.id) : ''}${b.can_delete ? btn('ebDel', 'Delete', b.id) : ''}</div></div>`).join('')}</div>` : '<p class="muted">No e-books found.</p>'}`;
};
A.lbFilter = () => { S.libF = { q: ($('#lbq') || {}).value || '', sub: ($('#lbs') || {}).value || '' }; const p = $('#lbq'), pos = p ? p.selectionStart : 0; render().then(() => { const n = $('#lbq'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }); };
// Reader: draws the PDF page by page on canvas inside the app. The file is fetched only for the current borrower and is never offered as a download.
MOD_PAGES.ebook = async (id) => {
  const info = await G(`/ebooks/${id}/info`);
  if (!info.mine && !info.preview) throw new Error('Borrow this book first to read it.');
  return `<div class="bar noprint"><a class="btn sec" href="#/library">Back to library</a>${info.mine ? `<button data-act="ebReturn" data-id="${e(id)}" data-back="1">Return book</button>` : ''}<span class="muted" id="rdInfo">${e(info.title)}${info.due_at ? ' &middot; due ' + e(fmtDT(info.due_at)) : ' &middot; preview'}</span></div>
    <div class="rd" id="rd" data-id="${e(id)}" data-who="${e(info.reader)}"><div class="rdpages" id="rdp"><p class="muted">Opening book...</p></div></div>
    <p class="muted noprint">Read-only. Downloading, printing and copying are switched off. Return the book when you finish so others can read it.</p>`;
};
MOD_PAGES.ebook.after = async () => {
  const box = $('#rd'); if (!box) return; const pages = $('#rdp');
  box.addEventListener('contextmenu', (ev) => ev.preventDefault()); box.addEventListener('copy', (ev) => ev.preventDefault()); box.addEventListener('dragstart', (ev) => ev.preventDefault());
  try {
    const lib = await import('/vendor/pdfjs/pdf.min.mjs'); lib.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
    const res = await fetch(`/api/ebooks/${box.dataset.id}/read`, { headers: { 'x-requested-with': 'sms' }, credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Could not open the book.');
    const pdf = await lib.getDocument({ data: new Uint8Array(await res.arrayBuffer()), isEvalSupported: false, enableXfa: false }).promise;
    pages.innerHTML = ''; const wm = `${box.dataset.who} · ${new Date().toLocaleDateString()}`, width = Math.min(box.clientWidth - 24, 900), dpr = Math.min(window.devicePixelRatio || 1, 2);
    const io = new IntersectionObserver((ents) => ents.forEach(async (en) => {
      if (!en.isIntersecting) return; const h = en.target; io.unobserve(h); const pg = await pdf.getPage(+h.dataset.n), v0 = pg.getViewport({ scale: 1 }), sc = width / v0.width, vp = pg.getViewport({ scale: sc * dpr });
      const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; c.style.width = width + 'px'; c.style.height = (vp.height / dpr) + 'px'; h.innerHTML = ''; h.appendChild(c);
      await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      const g = c.getContext('2d'); g.save(); g.globalAlpha = 0.09; g.fillStyle = '#000'; g.font = `${Math.round(18 * dpr)}px sans-serif`; g.rotate(-0.5);
      for (let y = 0; y < vp.height + 400; y += 150 * dpr) for (let x = -300; x < vp.width + 200; x += 340 * dpr) g.fillText(wm, x, y); g.restore();
    }), { rootMargin: '600px' });
    for (let i = 1; i <= pdf.numPages; i++) { const h = document.createElement('div'); h.className = 'rdpg'; h.dataset.n = i; h.style.minHeight = Math.round(width * 1.3) + 'px'; h.style.width = width + 'px'; h.innerHTML = `<span class="muted">Page ${i}</span>`; pages.appendChild(h); io.observe(h); }
    $('#rdInfo').insertAdjacentText('beforeend', ` · ${pdf.numPages} pages`);
  } catch (x) { pages.innerHTML = `<p class="err">${e(x.message || 'This book could not be opened.')}</p>`; }
};
document.addEventListener('keydown', (ev) => { if ($('#rd') && (ev.ctrlKey || ev.metaKey) && ['s', 'p', 'c', 'u'].includes(ev.key.toLowerCase())) ev.preventDefault(); });
A.ebNew = () => formModal('Upload e-book', [{ n: 'title', label: 'Title', req: 1 }, { n: 'author', label: 'Author' }, { n: 'subject', label: 'Subject', type: 'select', opts: S.subjects.map((x) => [x.name, x.name]), blank: 'General / all subjects' }, { n: 'category', label: 'Category (e.g. Textbook, Novel, Past questions)' },
  { n: 'description', label: 'Short description', type: 'textarea', rows: 2 }, { n: 'days', label: 'Longest loan (days)', type: 'number', value: 7 }, { n: 'from', label: 'Available for loan from (optional)', type: 'date' }, { n: 'to', label: 'Available until (optional)', type: 'date' }, { n: 'file', label: 'PDF file (up to 25 MB)', type: 'file' }],
async (o) => { const f = $('#f_file').files[0]; if (!f) throw new Error('Choose the PDF file.'); if (f.size > 25 * 1048576) throw new Error('The file is larger than 25 MB.');
  const qs = new URLSearchParams({ title: o.title, author: o.author || '', subject: o.subject || '', category: o.category || '', description: o.description || '', days: o.days || 7, from: o.from || '', to: o.to || '' }); $('button[type=submit]', $('#modal')).disabled = true;
  try { await upFile('POST', '/ebooks?' + qs, f); done('E-book uploaded.'); } catch (x) { $('button[type=submit]', $('#modal')).disabled = false; throw x; } }, 'Upload');
A.ebBorrow = (el) => {
  const b = rc.eb.find((x) => x.id === +el.dataset.id), today = new Date().toISOString().slice(0, 10), cap0 = new Date(Date.now() + b.loan_days * 864e5).toISOString().slice(0, 10), cap = b.avail_to && b.avail_to < cap0 ? b.avail_to : cap0;
  formModal('Borrow: ' + b.title, [{ n: 'return_on', label: 'I will return it on', type: 'date', value: cap }], async (o) => {
    try { await api('POST', `/ebooks/${b.id}/borrow`, { return_on: o.return_on }); closeModal(); location.hash = '#/ebook/' + b.id; } catch (x) { if (x.status === 409) { closeModal(); toast(x.message); render(); return; } throw x; } }, 'Borrow and read',
    `Latest return date: ${cap} (${b.loan_days}-day limit). Nobody else can borrow or read this book until you return it or this date passes.`);
  const d = $('#f_return_on'); if (d) { d.min = today; d.max = cap; }
};
A.ebReturn = async (el) => { try { await api('POST', `/ebooks/${el.dataset.id}/return`); toast('Returned.'); if (el.dataset.back) location.hash = '#/library'; else render(); } catch (x) { toast(x.message); } };
A.ebDel = async (el) => { if (!confirm('Delete this e-book?')) return; try { await api('DELETE', '/ebooks/' + el.dataset.id); done('Deleted.'); } catch (x) { toast(x.message); } };

// ================================================================ CANTEEN
MOD_PAGES.canteen = async () => {
  const c = (rc.cn = await G('/canteen'));
  if (!c.staff) return `<h1>Canteen Fees</h1><p class="muted">${e(c.term)}, ${e(c.year)}</p>${c.rows.length ? c.rows.map((r) => `<div class="card"><h3 style="margin-top:0">${e(r.name)} <span class="muted">${e(r.class_name || '')}</span></h3>${kv([['Charged', money(r.charged)], ['Paid', money(r.paid)], ['Balance', money(r.balance)]])}<div class="bar">${pill(r.status)}<button class="sec" data-act="cnHist" data-id="${r.student_id}">Payments &amp; receipts</button></div></div>`).join('') : '<p class="muted">No children linked.</p>'}`;
  rc.cnrows = c.rows.map((r) => ({ ...r, id: r.student_id }));
  return `<h1>Canteen Fees</h1><p class="muted">${e(c.term)}, ${e(c.year)}. Collect, track and print receipts for canteen / feeding fees.</p>
    ${kv([['Charged', money(c.totals.charged)], ['Collected', money(c.totals.paid)], ['Outstanding', money(c.totals.outstanding)]])}
    <div class="bar"><button data-act="cnSet" class="sec">Canteen rates (${money(c.settings.term_fee)} / term, ${money(c.settings.daily_fee)} / day)</button><button data-act="cnBill">Bill a class or the whole school</button><input class="grow" id="cnq" placeholder="Search student" data-input="cnSearch"></div>
    <div id="cnlist">${cnTable(rc.cnrows)}</div>`;
};
const cnTable = (rows) => table(['ID', 'Student', 'Class', 'Charged', 'Paid', 'Balance', 'Status', ''], rows.map((r) => [e(r.code), e(r.name), e(r.class_name || ''), money(r.charged), money(r.paid), `<b>${money(r.balance)}</b>`, pill(r.status),
  `<button class="sm" data-act="cnPay" data-id="${r.student_id}">Pay</button> ${btn('cnCharge', '+ Charge', r.student_id)} ${btn('cnHist', 'History', r.student_id)}`]), 'No students.');
A.cnSearch = () => { const t = $('#cnq').value.toLowerCase(); $('#cnlist').innerHTML = cnTable(rc.cnrows.filter((r) => (r.name + r.code).toLowerCase().includes(t))); };
A.cnSet = () => formModal('Canteen rates', [{ n: 'term_fee', label: 'Fee per term', type: 'number', step: '0.01', value: rc.cn.settings.term_fee }, { n: 'daily_fee', label: 'Fee per day', type: 'number', step: '0.01', value: rc.cn.settings.daily_fee }], async (o) => { await api('PUT', '/canteen/settings', o); done('Saved.'); });
A.cnBill = () => formModal('Bill canteen fees', [{ n: 'class_id', label: 'Class', type: 'select', opts: S.classes.map((c) => [c.id, c.name]), blank: 'Whole school' }, { n: 'kind', label: 'Type', type: 'select', opts: [['Term', 'Term fee'], ['Weekly', 'Weekly'], ['Daily', 'Daily'], ['Other', 'Other']] }, { n: 'amount', label: 'Amount (leave blank for the standard rate)', type: 'number', step: '0.01' }, { n: 'description', label: 'Note (optional)' }],
  async (o) => { if (!o.class_id) delete o.class_id; const r = await api('POST', '/canteen/bill', o); done(`Billed ${r.billed} student(s)${r.skipped ? `, ${r.skipped} already billed` : ''}.`); }, 'Bill');
A.cnCharge = (el) => formModal('Add a canteen charge', [{ n: 'amount', label: 'Amount', type: 'number', step: '0.01', req: 1 }, { n: 'description', label: 'What for' }], async (o) => { await api('POST', '/canteen/charge', { ...o, student_id: el.dataset.id }); done('Charge added.'); });
A.cnPay = (el) => { const r = rc.cnrows.find((x) => String(x.student_id) === el.dataset.id); formModal('Canteen payment: ' + r.name, [{ n: 'amount', label: `Amount (balance ${money(r.balance)})`, type: 'number', step: '0.01', req: 1, value: r.balance > 0 ? r.balance : '' }, { n: 'method', label: 'Method', type: 'select', opts: ['Cash', 'Mobile Money', 'Bank Transfer'].map((x) => [x, x]) }, { n: 'remarks', label: 'Note' }],
  async (o) => { const p = await api('POST', '/canteen/payments', { ...o, student_id: r.student_id }); closeModal(); toast('Payment recorded.'); location.hash = '#/receipt/c-' + p.id; }, 'Record payment'); };
A.cnHist = async (el) => { const h = await G('/canteen/student/' + el.dataset.id); modal(`<h2 style="margin-top:0">${e(h.name)}: canteen account</h2>${kv([['Charged', money(h.charged)], ['Paid', money(h.paid)], ['Balance', money(h.balance)]])}
  <h3>Payments</h3>${table(['Receipt', 'Date', 'Amount', 'Method', ''], h.payments.map((p) => [e(p.receipt), fmtDate(p.date), money(p.amount), e(p.method), `<a class="btn sm sec" href="#/receipt/c-${p.id}">Receipt</a>${S.user.role === 'admin' ? ' ' + delb('/canteen/payments', p.id, p.receipt) : ''}`]), 'No payments yet.')}
  <h3>Charges</h3>${table(['Date', 'Description', 'Amount', ''], h.charges.map((c) => [fmtDate(c.created), e(c.description), money(c.amount), ['admin', 'bursar'].includes(S.user.role) ? delb('/canteen/charges', c.id, c.description) : '']), 'None.')}<div class="bar" style="justify-content:flex-end"><button data-act="close">Close</button></div>`, true); };

// ================================================================ RECEIPTS (school fees + canteen)
MOD_PAGES.receipt = async (id) => {
  const canteen = /^[ck]-/.test(String(id)), r = await G(canteen ? (String(id).startsWith('k-') ? '/classfees/receipt/' : '/canteen/receipt/') + id.slice(2) : '/receipts/' + id).catch((x) => ({ error: x.message }));
  if (r.error) return `<h1>Receipt</h1><div class="card"><p>${e(r.error)}</p></div>`;
  const logo = S.brand && S.brand.logo ? `<img src="${e(S.brand.logo)}" alt="" class="rlogo">` : '';
  const row = (l, v, cls) => `<tr class="${cls || ''}"><td>${l}</td><td class="num">${v}</td></tr>`;
  return `<div class="bar noprint"><button data-act="print">Print receipt</button><button class="sec" data-act="back">Back</button></div>
  <div class="receipt"><div class="rhead">${logo}<div><h2>${e(r.school.name)}</h2><div class="muted">${e(r.school.motto || '')}</div><div class="muted">${[r.school.address, r.school.phone, r.school.email].filter(Boolean).map(e).join(' | ')}</div></div></div>
    <div class="rtitle">${e(r.title)}</div>
    <div class="rmeta"><div><span>Receipt No.</span><b>${e(r.receipt)}</b></div><div><span>Date</span><b>${fmtDate(r.date)}</b></div><div><span>Term</span><b>${e(r.term)}, ${e(r.year)}</b></div></div>
    <div class="rmeta"><div><span>Received from / for</span><b>${e(r.student.name)}</b></div><div><span>Student ID</span><b>${e(r.student.code)}</b></div><div><span>Class</span><b>${e(r.student.class_name || '')}</b></div></div>
    <table class="rtab">${canteen ? row(String(id).startsWith('k-') ? 'Total class fees charged' : 'Total canteen fees this term', money(r.total_due)) : row('Total fees', money(r.gross)) + (r.discount ? row('Discount', '- ' + money(r.discount)) : '') + row('Net fees due', money(r.total_due))}
      ${row('<b>Amount paid now (' + e(r.method) + ')</b>', '<b>' + money(r.amount) + '</b>', 'hl')}${row('Total paid to date', money(r.paid_to_date))}${row('<b>BALANCE</b>', '<b>' + money(r.balance) + '</b>', 'bal')}</table>
    ${r.remarks ? `<p class="muted">Note: ${e(r.remarks)}</p>` : ''}<div class="rsign"><div>Received by: <b>${e(r.received_by)}</b></div><div class="line">Signature / Stamp</div></div>
    <p class="muted center">${r.balance <= 0 ? 'FULLY PAID. Thank you.' : 'Please keep this receipt. Outstanding balance is shown above.'}</p></div>`;
};

// ================================================================ REPORT REMARKS (dropdown lists + type your own)
const RM = ['academic', 'conduct', 'attitude', 'punctuality', 'interest', 'teacher', 'head'];
MOD_PAGES.conduct = async (arg) => {
  rc.bank = await G('/remarks/bank'); const cid = arg || (S.classes[0] && S.classes[0].id) || '';
  let rows = []; if (cid) { try { rows = await G('/remarks?class_id=' + cid); } catch (x) { return `<h1>Report Remarks</h1><div class="card"><p>${e(x.message)}</p></div>`; } }
  rc.rm = rows.map((r) => ({ ...r, id: r.student_id })); const adm = isAdminU();
  return `<h1>Report Remarks</h1><p class="muted">For ${e(S.cfg.term)} ${e(S.cfg.year)}. Pick a ready-made remark from each list, or choose <b>Type my own</b> and write your own. They print on the report card.</p>
    <div class="bar"><select data-change="rmClass">${classOpts(cid)}</select>${adm ? '<button class="sec" data-act="rmBank">Edit the remark lists</button>' : ''}</div>
    ${table(['Student', 'Academic', 'Conduct', 'Attitude', 'Punctuality', 'Interest', 'Class teacher', 'Head teacher', ''], rc.rm.map((r) => [`<b>${e(r.name)}</b>`, ...RM.map((k) => (r.remarks[k] ? `<span class="chip${r.remarks[k].label === 'Custom' ? ' cust' : ''}" title="${e(r.remarks[k].text)}">${e(r.remarks[k].label)}</span>` : '<span class="muted">-</span>')), btn('rmEdit', 'Write remarks', r.student_id)]), 'No students in this class.')}`;
};
A.rmClass = (el) => { location.hash = '#/conduct/' + el.value; };
A.rmEdit = (el) => {
  const r = rc.rm.find((x) => String(x.student_id) === el.dataset.id), adm = isAdminU();
  const block = (k) => { const b = rc.bank[k], cur = r.remarks[k] || {}, can_ = k !== 'head' || adm;
    return `<div class="rmblock"><label for="rl_${k}">${e(b.title)}${can_ ? '' : ' (head teacher only)'}</label><select id="rl_${k}" name="l_${k}" data-change="rmPick" data-k="${k}"${can_ ? '' : ' disabled'}><option value="">-- none --</option>${b.items.map((i) => `<option value="${e(i.label)}"${cur.label === i.label ? ' selected' : ''}>${e(i.label)}</option>`).join('')}<option value="Custom"${cur.label === 'Custom' ? ' selected' : ''}>Type my own...</option></select>
      <textarea name="t_${k}" id="rt_${k}" rows="2" maxlength="400" placeholder="Choose from the list above, or type your own remark here"${can_ ? '' : ' disabled'}>${e(cur.text || '')}</textarea></div>`; };
  F.rmSave = async (form) => {
    const body = {};
    for (const k of RM) { if (k === 'head' && !adm) continue; const lab = form.elements['l_' + k].value, tx = form.elements['t_' + k].value.trim(), had = r.remarks[k];
      if (!lab && !tx) { if (had) body[k] = null; continue; }
      const bk = rc.bank[k].items.find((i) => i.label === lab); body[k] = { label: bk && bk.text === tx ? lab : 'Custom', text: tx }; }
    await api('PUT', '/remarks/' + r.student_id, body); closeModal(); done('Remarks saved.');
  };
  modal(`<h2 style="margin-top:0">Remarks: ${e(r.name)}</h2><form data-form="rmSave" class="rmform">${RM.map(block).join('')}<div class="err" id="merr"></div><div class="bar" style="justify-content:flex-end;position:sticky;bottom:0;background:#fff;padding:8px 0"><button type="button" class="sec" data-act="close">Cancel</button><button type="submit">Save remarks</button></div></form>`, true);
};
A.rmPick = (el) => { const k = el.dataset.k, ta = $('#rt_' + k); if (el.value === 'Custom') { ta.value = ''; ta.focus(); return; } const it = rc.bank[k].items.find((i) => i.label === el.value); ta.value = it ? it.text : ''; };
A.rmBank = () => {
  F.rmBankSave = async (form) => { const bank = {}; for (const k of RM) bank[k] = { items: form.elements['b_' + k].value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const i = l.indexOf('|'); if (i < 1) throw new Error(`"${l.slice(0, 40)}" needs the form: Label | Remark text`); return { label: l.slice(0, i).trim(), text: l.slice(i + 1).trim() }; }) }; await api('PUT', '/remarks/bank', { bank }); closeModal(); done('Remark lists saved.'); };
  modal(`<h2 style="margin-top:0">Edit the remark lists</h2><p class="muted">One remark per line, written as <b>Label | Remark text</b>. These feed the dropdowns teachers use.</p><form data-form="rmBankSave">${RM.map((k) => `<label>${e(rc.bank[k].title)}</label><textarea name="b_${k}" rows="${rc.bank[k].items.length + 1}">${e(rc.bank[k].items.map((i) => i.label + ' | ' + i.text).join('\n'))}</textarea>`).join('')}<div class="err" id="merr"></div><div class="bar" style="justify-content:flex-end"><button type="button" class="sec" data-act="close">Cancel</button><button type="submit">Save lists</button></div></form>`, true);
};

// ================================================================ MESSAGES: online + SMS
MOD_PAGES.sms = async () => {
  const s = (rc.smsd = await G('/sms')), r = S.user.role, aud = r === 'teacher' ? [['class', 'One of my classes']] : [...(r === 'admin' ? [['all', 'Everyone']] : []), ['parents', 'All parents'], ['class', 'A class (parents and students)'], ['defaulters', 'Parents who owe fees'], ...(r === 'admin' ? [['teachers', 'All teachers'], ['students', 'All students']] : [])];
  return `<h1>Messages &amp; SMS</h1><p class="muted">Send a message online (free, arrives in the portal inbox), by SMS to phones (paid from your SMS credit), or both.</p>
    ${s.my_cap ? `<div class="alert">Your SMS allowance this month: <b>${s.my_cap.limit ? s.my_cap.used + ' of ' + s.my_cap.limit + ' used' : 'no limit set'}</b>.</div>` : ''}${r === 'admin' ? '<div class="bar"><button class="sec" data-act="smsCap">Teacher SMS limits</button></div>' : ''}
    <div class="card"><h3 style="margin-top:0">SMS credit</h3>${kv([['SMS credit left', s.balance + ' SMS'], ['Sender name', s.sender || 'Not set']])}${s.configured ? '' : '<div class="alert warn">The SMS gateway is not connected yet. Online messages work now. Ask Festech Global to connect the SMS account to send by SMS.</div>'}
      <p class="muted">SMS is not free. Buy a pack with Mobile Money. One SMS (up to 160 characters) uses one credit per phone.</p>
      <div class="plans">${s.packs.map((p) => `<div class="plan"><h4>${e(p.label)}</h4><div class="price">${money(p.price)}</div><div>${p.units} SMS</div><div class="muted">${money(p.per_sms * 1)} each</div>${s.can_buy ? `<button data-act="smsBuy" data-id="${e(p.key)}">Buy</button>` : ''}</div>`).join('')}</div>${s.can_buy ? '' : '<p class="muted">Only the administrator can buy SMS credit.</p>'}</div>
    <div class="card"><h3 style="margin-top:0">Send a message</h3><form data-form="msgSend"><label for="mAud">Send to</label><select id="mAud" name="audience" data-change="msgAud">${opts(aud, aud[0][0])}</select>
      <div id="mCls"${aud[0][0] === 'class' ? '' : ' hidden'}><label for="mCl">Class</label><select id="mCl" name="class_id">${classOpts('')}</select></div>
      <label for="mSub">Subject (for the online message)</label><input id="mSub" name="subject" maxlength="150"><label for="mBody">Message</label><textarea id="mBody" name="body" rows="4" maxlength="1000" required data-input="msgCount"></textarea><div class="muted" id="mCount">0 characters &middot; 0 SMS per person</div>
      <label class="inl"><input type="checkbox" name="online" checked> Online (portal inbox, free)</label><label class="inl"><input type="checkbox" name="sms"> SMS to phones (uses SMS credit)</label>
      <div class="err" id="merr"></div><div class="bar"><button type="button" class="sec" data-act="msgPreview">Check cost</button><button type="submit">Send</button></div><div id="mPrev" class="muted"></div></form></div>
    ${s.log.length ? `<h2>Recent SMS activity</h2>${table(['Date', 'To', 'Message', 'Credit', 'Status'], s.log.map((l) => [fmtDate(l.created), e(l.to_phone), e((l.body || '').slice(0, 60)), l.status === 'credit' ? '+' + l.units : l.units, pill(l.status === 'sent' ? 'Sent' : l.status === 'credit' ? 'Bought' : 'Failed')]))}` : ''}`;
};
A.msgAud = (el) => { $('#mCls').hidden = el.value !== 'class'; };
A.msgCount = () => { const t = $('#mBody').value, uni = /[^\x00-\x7F]/.test(t), one = uni ? 70 : 160, multi = uni ? 67 : 153; $('#mCount').textContent = `${t.length} characters · ${t.length <= one ? 1 : Math.ceil(t.length / multi)} SMS per person`; };
const msgBody = (form) => { const o = readForm(form); o.online = form.elements.online.checked; o.sms = form.elements.sms.checked; if (o.audience !== 'class') delete o.class_id; return o; };
A.msgPreview = async () => { try { const p = await api('POST', '/comms/preview', msgBody($('form[data-form=msgSend]'))); $('#mPrev').textContent = `${p.users} portal user(s) · ${p.phones} phone number(s) · SMS cost ${p.sms_cost} credit (you have ${p.balance}).`; } catch (x) { $('#mPrev').textContent = x.message; } };
F.msgSend = async (form) => { const o = msgBody(form); if (!o.online && !o.sms) throw new Error('Tick Online, SMS or both.'); const r = await api('POST', '/comms/send', o);
  toast(`Sent. Online: ${r.online}${r.sms ? ` · SMS: ${r.sms.sent} sent${r.sms.failed ? `, ${r.sms.failed} failed (refunded)` : ''}` : ''}`); render(); };
A.smsCap = async () => { const c = await G('/sms/cap'); F.smsCapSave = async (form) => { const o = {}; form.querySelectorAll('input[data-t]').forEach((i) => { o[i.dataset.t] = i.value; }); try { await api('PUT', '/sms/cap', { per_teacher: form.elements.per_teacher.value, overrides: o }); closeModal(); toast('Saved.'); } catch (x) { $('#merr').textContent = x.message; } };
  modal(`<h2 style="margin-top:0">Teacher SMS limits (per month)</h2><p class="muted">Stops one teacher using up the school's credit. 0 means no limit.</p><form data-form="smsCapSave"><label>Default for every teacher</label><input name="per_teacher" type="number" min="0" value="${c.per_teacher}">
    <div class="tw"><table><thead><tr><th>Teacher</th><th>Used</th><th>Own limit (optional)</th></tr></thead><tbody>${c.teachers.map((t) => `<tr><td>${e(t.name)}</td><td>${t.used}</td><td><input type="number" min="0" data-t="${t.id}" value="${t.override ?? ''}" placeholder="default"></td></tr>`).join('')}</tbody></table></div><div class="err" id="merr"></div><div class="bar"><button type="submit">Save</button><button type="button" class="sec" data-act="close">Cancel</button></div></form>`); };
A.smsBuy = async (el) => { try { subData = await G('/subscription'); } catch (x) { return toast(x.message); } const p = rc.smsd.packs.find((x) => x.key === el.dataset.id); (window.PLANX ||= {})[p.key] = { key: p.key, label: `SMS credit: ${p.units} SMS`, price: p.price, months: 0, sms: true }; A.subChoose(el); };

// ================================================================ TIMETABLE: class + exam
const _tt = MOD_PAGES.timetable;
MOD_PAGES.timetable = async (arg) => {
  const ex = arg === 'exam', head = `<div class="tabs noprint"><a href="#/timetable" class="${ex ? '' : 'on'}">Class timetable</a><a href="#/timetable/exam" class="${ex ? 'on' : ''}">Exam timetable</a></div>`;
  if (!ex) return head + (await _tt(arg));
  const rows = await G('/exams'), byDate = {}; rows.forEach((x) => (byDate[x.exam_date] ||= []).push(x));
  const cls = [...new Set(rows.map((x) => x.class_name))].sort();
  return head + `<h1>Exam Timetable</h1><div class="bar noprint"><select id="exfilter" data-change="exFilter">${opts(cls.map((c) => [c, c]), '', 'All classes')}</select><button class="sec" data-act="print">Print</button>${can('exams', 'manage') ? '<a class="btn" href="#/exams">Add / edit exam papers</a>' : ''}</div>
    <div id="exlist">${exTable(byDate, '')}</div>`;
};
const exTable = (byDate, cls) => { const days = Object.keys(byDate).sort(); const out = days.map((d) => { const list = byDate[d].filter((x) => !cls || x.class_name === cls); if (!list.length) return ''; return `<h3>${new Date(d + 'T00:00:00').toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</h3>${table(['Time', 'Class', 'Subject', 'Duration', 'Venue', 'Invigilator'], list.map((x) => [e(x.start_time), `<b>${e(x.class_name)}</b>`, e(x.subject_name), x.duration + ' min', e(x.venue || ''), e(x.invigilator_name || '')]))}`; }).join(''); return out || '<p class="muted">No exams scheduled yet.</p>'; };
A.exFilter = async (el) => { const rows = await G('/exams'), byDate = {}; rows.forEach((x) => (byDate[x.exam_date] ||= []).push(x)); $('#exlist').innerHTML = exTable(byDate, el.value); };

// ================================================================ TASKS: assignments, homework, quizzes, live tests
const KIND = { assignment: 'Assignment', homework: 'Homework', quiz: 'Quiz', test: 'Live test' };
const STATE = { upcoming: 'Not open yet', open: 'Open', closed: 'Closed' };
MOD_PAGES.tasks = async () => {
  const list = (rc.tasks = await G('/tasks')), staff = isStaff();
  if (staff) return `<h1>Assignments, Homework &amp; Quizzes</h1><p class="muted">Share work with a class, set the time and the number of attempts, and let the system mark quizzes instantly. Times are shown in your local time.</p>
    <div class="bar"><button data-act="tkNew">+ New assignment / quiz</button><a class="btn sec" href="#/gradebook">Open gradebook</a></div>
    ${table(['Type', 'Title', 'Class', 'Opens', 'Due', 'Attempts', 'Handed in', 'Status', ''], list.map((t) => [pill(KIND[t.kind]), `<b>${e(t.title)}</b><div class="muted">${e(t.subject_name || '')}</div>`, e(t.class_name), t.open_at ? fmtDT(t.open_at) : 'Now', fmtDT(t.due_at), t.max_attempts, `${t.submitted} / ${t.pupils}`, pill(STATE[t.state] + (t.released ? ' - released' : '')), `<a class="btn sm" href="#/tasksub/${t.id}">Open</a> ${btn('tkDel', 'Delete', t.id)}`]), 'Nothing yet. Press "New assignment / quiz".')}`;
  return `<h1>Assignments &amp; Quizzes</h1>${list.length ? list.map((t) => { const m = t.mine[0]; const can_ = S.user.role === 'student' && t.state !== 'upcoming' && (t.state === 'open' || t.allow_late) && m && m.attempts_used < t.max_attempts;
    return `<div class="card task"><div class="bar" style="justify-content:space-between"><h3 style="margin:0">${e(t.title)}</h3>${pill(KIND[t.kind])}</div><div class="muted">${e(t.subject_name || '')} &middot; ${e(t.teacher_name || '')}</div>
      ${t.instructions ? `<p>${e(t.instructions)}</p>` : ''}${t.att_name && t.state !== 'upcoming' ? `<p><a class="btn sec sm" href="/api/tasks/${t.id}/attachment">Download worksheet: ${e(t.att_name)}</a></p>` : ''}<p>${pill(STATE[t.state])} Due <b>${fmtDT(t.due_at)}</b>${t.duration_min ? ` &middot; ${t.duration_min} minutes` : ''} &middot; ${t.total} marks &middot; ${t.max_attempts} attempt(s)</p>
      ${t.mine.map((m2) => `<p>${S.user.role === 'parent' ? `<b>${e(m2.name)}</b>: ` : ''}${e(m2.status)}${m2.score !== null ? ` &middot; Score <b>${m2.score} / ${t.total}</b>${m2.final ? '' : ' (provisional, your teacher may adjust it)'}` : ''}${m2.late ? ' &middot; late' : ''} &middot; attempts ${m2.attempts_used}/${t.max_attempts}${m2.feedback ? `<br><span class="muted">Teacher: ${e(m2.feedback)}</span>` : ''}${m2.final ? ` <a class="btn sm" href="#/review/${t.id}/${m2.student_id}">Review my answers</a>` : ''}</p>`).join('')}
      ${S.user.role === 'student' ? `<div class="bar">${can_ ? `<a class="btn" href="#/take/${t.id}">${m.attempts_used ? 'Try again' : 'Start'}</a>` : '<span class="muted">Not available to start.</span>'}</div>` : ''}</div>`; }).join('') : '<p class="muted">No work has been shared with your class yet.</p>'}`;
};
A.tkDel = async (el) => { if (!confirm('Delete this and all submissions?')) return; try { await api('DELETE', '/tasks/' + el.dataset.id); done('Deleted.'); } catch (x) { toast(x.message); } };
const QTYPES = { mcq: 'Multiple choice', tf: 'True or False', short: 'Short answer', essay: 'Essay (you mark it)' };
const optRow = (i, k, text = '', on = false) => `<div class="q-optrow"><span class="q-letter">${'ABCDEFGH'[k]}</span><textarea class="q-opt grow-in" rows="2" placeholder="Type answer ${'ABCDEFGH'[k]}${k > 1 ? ' (leave empty if not needed)' : ''}">${e(text)}</textarea><label class="q-ok"><input type="checkbox" class="q-tick" data-change="qTick"${on ? ' checked' : ''}> <span>Correct</span></label></div>`;
const qBlock = (type, i, keep = {}) => `<div class="qb card" data-type="${type}" data-i="${i}">
  <div class="q-head"><label class="q-lbl">Question type <select class="q-type" data-change="qType" aria-label="Question type">${opts(Object.entries(QTYPES), type)}</select></label><button type="button" class="sec sm" data-act="qDel">Remove question</button></div>
  <label>Question <span class="muted">(the box grows as you type)</span></label><textarea class="q-text grow-in" rows="4" placeholder="Type the question here">${e(keep.q || '')}</textarea>
  <label>Marks for this question</label><input class="q-marks" type="number" min="0.5" step="0.5" value="${e(keep.marks || 1)}" style="max-width:140px">
  ${type === 'mcq' ? `<label>Answers <span class="muted">(tick the box beside the correct answer)</span></label><div class="q-opts">${[0, 1, 2, 3].map((k) => optRow(i, k, '', k === 0)).join('')}</div><button type="button" class="sec q-add" data-act="qOpt">+ Add alternative answer</button>` : ''}
  ${type === 'tf' ? `<label>Correct answer</label><div class="q-tf2"><label class="q-radio"><input type="radio" name="tf${i}" value="true" checked> True</label><label class="q-radio"><input type="radio" name="tf${i}" value="false"> False</label></div>` : ''}
  ${type === 'short' ? '<label>Accepted answer(s) <span class="muted">(separate different spellings with |)</span></label><textarea class="q-short grow-in" rows="2" placeholder="Accra | accra"></textarea>' : ''}
  ${type === 'essay' ? '<p class="muted">Students type a long answer. You mark it yourself.</p>' : ''}</div>`;
A.qType = (el) => { const b = el.closest('.qb'); b.outerHTML = qBlock(el.value, b.dataset.i, { q: $('.q-text', b).value, marks: $('.q-marks', b).value }); };
A.qOpt = (el) => { const b = el.closest('.qb'), box = $('.q-opts', b), n = $$('.q-optrow', box).length; if (n >= 8) return toast('Up to 8 answers.'); box.insertAdjacentHTML('beforeend', optRow(b.dataset.i, n)); $$('.q-opt', box)[n].focus(); };
A.qTick = (el) => { const b = el.closest('.qb'); $$('.q-tick', b).forEach((x) => { if (x !== el) x.checked = false; }); if (!el.checked) el.checked = true; };
document.addEventListener('input', (ev) => { const t = ev.target; if (t.classList && t.classList.contains('grow-in')) { t.style.height = 'auto'; t.style.height = Math.max(t.scrollHeight, 60) + 'px'; } });
let qCount = 0;
A.qAdd = (el) => { $('#qlist').insertAdjacentHTML('beforeend', qBlock(el.dataset.id, qCount++)); };
A.qDel = (el) => el.closest('.qb').remove();
A.tkKind = (el) => { const q = ['quiz', 'test'].includes(el.value); $('#tkDur').hidden = !q; $('#tkMarks').hidden = q; };
A.tkNew = () => {
  qCount = 0; const due = new Date(Date.now() + 7 * 864e5);
  F.tkSave = async (form) => {
    const f = form.elements, qs = [...$$('.qb', form)].map((b) => { const t = b.dataset.type, o = { type: t, q: $('.q-text', b).value, marks: +$('.q-marks', b).value || 1 };
      if (t === 'mcq') { const ops = $$('.q-opt', b).map((x) => x.value.trim()); const sel = $$('.q-tick', b).findIndex((x) => x.checked); const idx = ops.map((v, i) => [v, i]).filter(([v]) => v); o.options = idx.map(([v]) => v); o.answer = idx.findIndex(([, i]) => i === sel); if (o.answer < 0) throw new Error('Mark a filled-in option as the correct one.'); }
      if (t === 'tf') o.answer = ($('input[type=radio]:checked', b) || {}).value || 'true'; if (t === 'short') o.answer = $('.q-short', b).value; return o; });
    const made = await api('POST', '/tasks', { kind: f.kind.value, title: f.title.value, class_id: f.class_id.value, subject_id: f.subject_id.value || undefined, instructions: f.instructions.value, open_at: f.open_at.value ? toUtc(f.open_at.value) : undefined, due_at: toUtc(f.due_at.value),
      max_attempts: f.max_attempts.value, duration_min: f.duration_min.value || undefined, total_marks: f.total_marks.value, allow_late: f.allow_late.checked, show_answers: f.show_answers.checked, questions: qs });
    const wf = f.worksheet.files[0]; if (wf) { if (wf.size > 8 * 1048576) throw new Error('The worksheet is larger than 8 MB.'); await upFile('POST', `/tasks/${made.id}/attachment`, wf); }
    closeModal(); done('Shared with the class.'); };
  modal(`<h2 style="margin-top:0">New assignment / quiz</h2><form data-form="tkSave"><label for="tk1">Type</label><select id="tk1" name="kind" data-change="tkKind">${opts(Object.entries(KIND), 'assignment')}</select>
    <label for="tk2">Title</label><input id="tk2" name="title" required maxlength="160"><label for="tk3">Class</label><select id="tk3" name="class_id">${classOpts('')}</select><label for="tk4">Subject</label><select id="tk4" name="subject_id">${opts(S.subjects.map((s) => [s.id, s.name]), '', '-')}</select>
    <label for="tk5">Instructions</label><textarea id="tk5" name="instructions" rows="3"></textarea>
    <div class="row2"><div><label for="tk6">Opens (optional)</label><input id="tk6" type="datetime-local" name="open_at"></div><div><label for="tk7">Due date &amp; time</label><input id="tk7" type="datetime-local" name="due_at" required value="${localInput(due)}"></div></div>
    <div class="row2"><div><label for="tk8">Number of attempts allowed</label><input id="tk8" type="number" name="max_attempts" min="1" max="20" value="1"></div><div id="tkMarks"><label for="tk9">Total marks</label><input id="tk9" type="number" name="total_marks" min="1" value="10"></div><div id="tkDur" hidden><label for="tk10">Time limit (minutes, optional)</label><input id="tk10" type="number" name="duration_min" min="1" max="300"></div></div>
    <label for="tkWs">Worksheet / question paper for students to download (optional: PDF, Word, PowerPoint, Excel or picture, up to 8 MB)</label><input id="tkWs" type="file" name="worksheet">
    <label class="inl"><input type="checkbox" name="allow_late"> Accept late submissions (marked as late)</label>
    <label class="inl"><input type="checkbox" name="show_answers" checked> After release, show students the correct answers</label>
    <h3>Questions (optional for assignments and homework; required for quizzes and tests)</h3><div id="qlist"></div><div class="bar"><button type="button" class="sec sm" data-act="qAdd" data-id="mcq">+ Multiple choice</button><button type="button" class="sec sm" data-act="qAdd" data-id="tf">+ True/False</button><button type="button" class="sec sm" data-act="qAdd" data-id="short">+ Short answer</button><button type="button" class="sec sm" data-act="qAdd" data-id="essay">+ Essay</button></div>
    <p class="muted">Multiple choice, true/false and short answers are marked instantly. Essays and uploaded files are marked by you.</p><div class="err" id="merr"></div><div class="bar" style="justify-content:flex-end"><button type="button" class="sec" data-act="close">Cancel</button><button type="submit">Share with class</button></div></form>`, true);
};
const $$ = (s, r) => [...(r || document).querySelectorAll(s)];

MOD_PAGES.tasksub = async (id) => {
  const d = (rc.tsub = await G(`/tasks/${id}/submissions`)), t = d.task;
  rc.tsrows = d.rows;
  return `<div class="bar noprint"><a class="btn sec" href="#/tasks">All tasks</a><a class="btn sec" href="#/gradebook">Gradebook</a></div><h1>${e(t.title)}</h1><p class="muted">${pill(KIND[t.kind])} ${e(t.class_name)} &middot; due ${fmtDT(t.due_at)} &middot; ${d.total} marks &middot; ${t.max_attempts} attempt(s)</p>
    <div class="card"><b>Worksheet</b>: ${t.att_name ? `${e(t.att_name)} <a class="btn sec sm" href="/api/tasks/${t.id}/attachment">Download</a> ${btn('tkWsDel', 'Remove', t.id)}` : '<span class="muted">none attached</span>'}<div><label for="wsUp">${t.att_name ? 'Replace' : 'Attach'} worksheet (PDF, Word, PowerPoint, Excel or picture, up to 8 MB)</label><input id="wsUp" type="file" data-change="tkWsUp" data-id="${t.id}"></div></div>
    <div class="bar"><button data-act="tkRelease" data-id="${t.id}" data-on="${t.released ? 0 : 1}">${t.released ? 'Withdraw from gradebook' : 'Release marks to gradebook'}</button>${pill(t.released ? 'Released' : 'Not released')}</div>
    <p class="muted">Quiz answers are marked automatically. Open a submission to change the mark before releasing. Students see their provisional score at once; the final mark shows after you release.</p>
    ${table(['Student', 'Try', 'Handed in', 'Auto', 'Mark', 'Grade', 'Originality', ''], d.rows.map((r) => [`<b>${e(r.name)}</b>`, r.attempt, fmtDT(r.submitted_at) + (r.late ? ' <span class="pill Absent">late</span>' : ''), r.auto_score ?? '-', r.score ?? '<span class="muted">to mark</span>', e(r.grade || ''),
      r.plag_pct === null ? '<span class="muted">n/a</span>' : r.plag_level ? `<span class="pill ${r.plag_level === 'High' ? 'Absent' : 'Late'}" title="${e(r.plag_with || '')}">${r.plag_level}: ${r.plag_pct}%</span>` : `<span class="pill Present">${r.plag_pct}%</span>`, btn('tkView', 'Mark / view', r.id)]), 'Nobody has handed in yet.')}
    ${d.missing.length ? `<h3>Not handed in (${d.missing.length})</h3><p>${d.missing.map((m) => e(m.name)).join(', ')}</p>` : ''}`;
};
A.tkWsUp = async (el) => { const f = el.files[0]; if (!f) return; if (f.size > 8 * 1048576) { el.value = ''; return toast('That file is larger than 8 MB.'); } try { await upFile('POST', `/tasks/${el.dataset.id}/attachment`, f); done('Worksheet saved.'); } catch (x) { toast(x.message); } };
A.tkWsDel = async (el) => { try { await api('DELETE', `/tasks/${el.dataset.id}/attachment`); done('Removed.'); } catch (x) { toast(x.message); } };
A.tkFbUp = async (el) => { const f = el.files[0]; if (!f) return; if (f.size > 8 * 1048576) { el.value = ''; return toast('That file is larger than 8 MB.'); } try { const r = await upFile('POST', `/submissions/${el.dataset.id}/feedback-file`, f); $('#fbName').textContent = 'Returned: ' + r.name + '. The student sees it when you release the marks.'; } catch (x) { toast(x.message); } }; async (el) => { try { await api('POST', `/tasks/${el.dataset.id}/release`, { release: el.dataset.on === '1' }); done('Updated.'); } catch (x) { if (/waiting to be marked/.test(x.message) && confirm(x.message + '\n\nRelease anyway?')) { await api('POST', `/tasks/${el.dataset.id}/release`, { release: true, force: true }); done('Released.'); } else toast(x.message); } };
A.tkView = (el) => {
  const r = rc.tsrows.find((x) => String(x.id) === el.dataset.id), t = rc.tsub.task, qs = t.questions || [];
  F.tkMark = async (form) => { await api('PUT', '/submissions/' + r.id, { score: form.elements.score.value, feedback: form.elements.feedback.value }); closeModal(); done('Mark saved.'); };
  const ans = qs.map((x, i) => { const v = r.answers[i]; let ok = ''; if (x.type === 'mcq') ok = Number(v) === x.answer; else if (x.type === 'tf') ok = String(v) === x.answer; else if (x.type === 'short') ok = typeof v === 'string' && x.answer.includes(v.trim().toLowerCase());
    return `<div class="card"><b>${i + 1}. ${e(x.q)}</b> <span class="muted">(${x.marks})</span><br>Answer: ${x.type === 'mcq' ? e(x.options[v] ?? '-') : e(v ?? '-')} ${ok === '' ? '' : ok ? '<span class="pill Present">correct</span>' : `<span class="pill Absent">wrong</span> <span class="muted">Correct: ${x.type === 'mcq' ? e(x.options[x.answer]) : e(Array.isArray(x.answer) ? x.answer.join(' / ') : x.answer)}</span>`}</div>`; }).join('');
  modal(`<h2 style="margin-top:0">${e(r.name)}: try ${r.attempt}</h2>${r.plag_pct !== null ? `<div class="alert ${r.plag_level ? 'warn' : ''}">Originality check: <b>${r.plag_pct}%</b> similar to other submitted work${r.plag_with ? ` (closest: ${e(r.plag_with)})` : ''}. ${r.plag_level ? 'Please review this work.' : ''} <button class="sec sm" data-act="tkRecheck" data-id="${r.id}">Re-check</button></div>` : '<p class="muted">Originality check: not enough typed text to compare.</p>'}
    ${r.body ? `<h3>Written answer</h3><div class="card" style="white-space:pre-wrap">${e(r.body)}</div>` : ''}${r.has_file ? `<p><a class="btn sec" href="/api/submissions/${r.id}/file">Download file: ${e(r.file_name)}</a></p>` : ''}${ans}
    <div class="card"><label for="fbUp">Return a marked or corrected document to the student (optional)</label><input id="fbUp" type="file" data-change="tkFbUp" data-id="${r.id}"><div class="muted" id="fbName"></div></div>
    <form data-form="tkMark"><label for="tkS">Mark out of ${rc.tsub.total}${r.auto_score !== null ? ` (auto-marked ${r.auto_score})` : ''}</label><input id="tkS" name="score" type="number" step="0.5" min="0" max="${rc.tsub.total}" value="${r.score ?? ''}" required><label for="tkF">Feedback to the student</label><textarea id="tkF" name="feedback" rows="2">${e(r.feedback || '')}</textarea><div class="err" id="merr"></div><div class="bar" style="justify-content:flex-end"><button type="button" class="sec" data-act="close">Close</button><button type="submit">Save mark</button></div></form>`, true);
};
A.tkRecheck = async (el) => { try { const r = await api('POST', `/submissions/${el.dataset.id}/recheck`); toast(`Similarity ${r.pct ?? 'n/a'}%${r.with ? ' with ' + r.with : ''}`); } catch (x) { toast(x.message); } };

// student: take a task
let TK = null;
MOD_PAGES.take = async (id) => {
  clearInterval(TK && TK.timer); const t = await G('/tasks/' + id);
  return `<div class="bar noprint"><a class="btn sec" href="#/tasks">Back</a></div><div class="card"><h1 style="margin-top:0">${e(t.title)}</h1><p>${pill(KIND[t.kind])} ${e(t.subject_name || '')} &middot; due <b>${fmtDT(t.due_at)}</b> &middot; ${t.total} marks${t.duration_min ? ` &middot; <b>${t.duration_min} minutes</b> once you start` : ''} &middot; ${t.max_attempts} attempt(s)</p>
    ${t.instructions ? `<p>${e(t.instructions)}</p>` : ''}${t.att_name ? `<p><a class="btn sec" href="/api/tasks/${t.id}/attachment">Download worksheet: ${e(t.att_name)}</a> <span class="muted">Do it, then attach your finished document after pressing Start.</span></p>` : ''}<div class="alert">${t.duration_min ? 'The timer starts when you press Start and cannot be paused. Your work is submitted automatically when time runs out.' : 'Press Start to open the work.'}</div><div class="bar"><button data-act="tkStart" data-id="${t.id}">Start</button></div></div>`;
};
A.tkStart = async (el) => {
  try { const r = await api('POST', `/tasks/${el.dataset.id}/start`), t = await G('/tasks/' + el.dataset.id); TK = { id: t.id, r, t }; tkPaint(); } catch (x) { toast(x.message); }
};
function tkPaint() {
  const { r, t } = TK;
  $('#main').innerHTML = `<div class="card"><div class="bar" style="justify-content:space-between"><h2 style="margin:0">${e(t.title)}</h2>${r.ends_at ? '<b id="tkTimer" class="timer"></b>' : ''}</div>${r.instructions ? `<p>${e(r.instructions)}</p>` : ''}
    <form data-form="tkSubmit">${r.questions.map((x) => `<div class="card"><b>${x.i + 1}. ${e(x.q)}</b> <span class="muted">(${x.marks} mark${x.marks > 1 ? 's' : ''})</span><div>${
      x.type === 'mcq' ? x.options.map((o, k) => `<label class="inl"><input type="radio" name="q${x.i}" value="${k}"${String(r.answers[x.i]) === String(k) ? ' checked' : ''}> ${e(o)}</label>`).join('') :
      x.type === 'tf' ? ['true', 'false'].map((o) => `<label class="inl"><input type="radio" name="q${x.i}" value="${o}"${r.answers[x.i] === o ? ' checked' : ''}> ${o === 'true' ? 'True' : 'False'}</label>`).join('') :
      x.type === 'short' ? `<input name="q${x.i}" value="${e(r.answers[x.i] || '')}" autocomplete="off">` : `<textarea name="q${x.i}" rows="5">${e(r.answers[x.i] || '')}</textarea>`}</div></div>`).join('')}
      ${!r.questions.length || !['quiz', 'test'].includes(t.kind) ? `<label for="tkBody">Your answer (type here)</label><textarea id="tkBody" name="body" rows="8">${e(r.body || '')}</textarea>` : ''}
      ${['assignment', 'homework'].includes(t.kind) ? `<label for="tkFile">Or attach your work (PDF, Word, PowerPoint, Excel or picture, up to 8 MB)</label><input id="tkFile" type="file" data-change="tkUpload"><div class="muted" id="tkFileName">${r.file_name ? 'Attached: ' + e(r.file_name) : ''}</div>` : ''}
      <div class="err" id="merr"></div><div class="bar"><button type="submit">Submit my work</button></div></form></div>`;
  if (r.ends_at) { const end = Date.parse(r.ends_at); clearInterval(TK.timer); const tick = () => { const el = $('#tkTimer'); if (!el) return clearInterval(TK.timer); const s = Math.max(0, Math.round((end - Date.now()) / 1000)); el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} left`; if (s <= 0) { clearInterval(TK.timer); F.tkSubmit($('form[data-form=tkSubmit]')).catch((x) => toast(x.message)); } }; tick(); TK.timer = setInterval(tick, 1000); }
}
A.tkUpload = async (el) => { const f = el.files[0]; if (!f) return; if (f.size > 8 * 1048576) { el.value = ''; return toast('That file is larger than 8 MB.'); } try { const r = await upFile('POST', `/tasks/${TK.id}/upload`, f); $('#tkFileName').textContent = 'Attached: ' + r.file_name; } catch (x) { toast(x.message); } };
F.tkSubmit = async (form) => {
  const answers = {}; TK.r.questions.forEach((x) => { if (x.type === 'mcq' || x.type === 'tf') { const c = form.querySelector(`[name=q${x.i}]:checked`); if (c) answers[x.i] = x.type === 'mcq' ? +c.value : c.value; } else answers[x.i] = form.elements['q' + x.i].value; });
  clearInterval(TK.timer); const res = await api('POST', `/tasks/${TK.id}/submit`, { answers, body: form.elements.body ? form.elements.body.value : '' });
  $('#main').innerHTML = `<div class="card"><h2 style="margin-top:0">Submitted</h2>${res.instant ? `<div class="resultbig"><b>${res.instant.score} / ${res.instant.out_of}</b><span>${res.instant.percent}% &middot; Grade ${e(res.instant.grade || '-')}</span></div><p class="muted">This is your instant score${res.instant.pending_manual ? ' for the questions the system could mark. Your teacher will mark the rest' : ''}. It is provisional: your teacher may adjust it before the final mark is released.</p>` : '<p>Your work was handed in. Your teacher will mark it.</p>'}${res.late ? '<p class="alert warn">This was handed in late.</p>' : ''}
    <p>Attempts left: <b>${res.attempts_left}</b></p><div class="bar"><a class="btn" href="#/tasks">Back to my work</a></div></div>`;
};

// student / parent: review of released work, with the correct answers, score, comments and the teacher's marked document
MOD_PAGES.review = async (arg) => {
  const [id, sid] = String(arg).split('/'), d = await G(`/tasks/${id}/review${sid ? '?student_id=' + sid : ''}`);
  return `<div class="bar noprint"><a class="btn sec" href="#/tasks">Back</a><button class="sec" data-act="print">Print</button></div><h1>${e(d.title)}</h1>
    <div class="resultbig"><b>${d.score} / ${d.total}</b><span>Grade ${e(d.grade || '-')} &middot; try ${d.attempt}</span></div>
    ${d.feedback ? `<div class="card"><b>Teacher's comment</b><p>${e(d.feedback)}</p></div>` : ''}
    ${d.has_marked_file ? `<p><a class="btn" href="/api/submissions/${d.sub_id}/feedback-file">Download my marked document</a></p>` : ''}
    ${d.file_name ? `<p><a class="btn sec" href="/api/submissions/${d.sub_id}/file">My submitted file: ${e(d.file_name)}</a></p>` : ''}
    ${d.body ? `<div class="card"><b>My written answer</b><div style="white-space:pre-wrap">${e(d.body)}</div></div>` : ''}
    ${d.items.map((x, i) => `<div class="card"><b>${i + 1}. ${e(x.q)}</b> <span class="muted">(${x.marks})</span><br>My answer: ${x.type === 'mcq' ? e(x.options[x.your] ?? '-') : e(x.your ?? '-')} ${x.got === null ? '<span class="pill Late">marked by teacher</span>' : x.got > 0 ? `<span class="pill Present">+${x.got}</span>` : '<span class="pill Absent">0</span>'}${x.correct !== undefined && x.correct !== null && !x.got ? `<br><span class="muted">Correct answer: ${e(x.correct)}</span>` : ''}</div>`).join('')}
    ${d.items.length && !d.show_answers ? '<p class="muted">Your teacher has chosen not to show the correct answers.</p>' : ''}`;
};

// ================================================================ GRADEBOOK
MOD_PAGES.gradebook = async (arg) => {
  const staff = isStaff(), cid = staff ? (arg || (S.classes[0] && S.classes[0].id) || '') : '';
  let d; try { d = await G('/gradebook' + (cid ? '?class_id=' + cid : '')); } catch (x) { return `<h1>Gradebook</h1><div class="card"><p>${e(x.message)}</p></div>`; }
  rc.gb = d;
  const head = (t) => `${e(t.title)} <span class="muted">(/${t.total})</span>${staff ? `<br>${t.released ? pill('Released') : pill('Not released')}<br><button class="sm ${t.released ? 'sec' : ''}" data-act="gbRel" data-id="${t.id}" data-on="${t.released ? 0 : 1}">${t.released ? 'Withdraw' : 'Release'}</button>` : ''}`;
  return `<h1>Gradebook</h1><p class="muted">${staff ? 'Scores students have earned on tests, quizzes and assignments. Use Release to show a score to students and parents; the overall % counts released work only.' : 'Marks your teacher has released. Overall % adds up all released work.'}</p><div class="bar noprint">${staff ? `<select data-change="gbClass">${classOpts(cid)}</select>` : ''}${staff && d.tasks.some((t) => !t.released) ? '<button data-act="gbRelAll" data-on="1">Release all</button>' : ''}${staff && d.tasks.some((t) => t.released) ? '<button class="sec" data-act="gbRelAll" data-on="0">Withdraw all</button>' : ''}<button class="sec" data-act="gbCsv">Download CSV</button><button class="sec" data-act="print">Print</button></div>
    ${d.tasks.length ? table(['Student', ...d.tasks.map(head), 'Overall', 'Grade'], d.rows.map((r) => [`<b>${e(r.name)}</b>`, ...r.cells.map((c) => (c ? `${c.score} <span class="muted">${c.pct}%</span>${c.released ? '' : ' <span class="muted">(hidden)</span>'}` : '<span class="muted">-</span>')), r.percent === null ? '-' : `<b>${r.percent}%</b>`, e(r.grade)])) : `<p class="muted">${staff ? 'No tests, quizzes or assignments for this class yet.' : 'Nothing has been released yet.'}</p>`}`;
};
const gbRelease = async (id, on) => { try { await api('POST', `/tasks/${id}/release`, { release: on }); } catch (x) { if (on && /waiting to be marked/.test(x.message) && confirm(x.message + '\n\nRelease anyway?')) await api('POST', `/tasks/${id}/release`, { release: true, force: true }); else throw x; } };
A.gbRel = async (el) => { try { await gbRelease(el.dataset.id, el.dataset.on === '1'); done(el.dataset.on === '1' ? 'Released to students and parents.' : 'Withdrawn.'); } catch (x) { toast(x.message); } };
A.gbRelAll = async (el) => { const on = el.dataset.on === '1', list = rc.gb.tasks.filter((t) => t.released !== on); if (!confirm(`${on ? 'Release' : 'Withdraw'} ${list.length} item(s)?`)) return; try { for (const t of list) await gbRelease(t.id, on); done('Done.'); } catch (x) { toast(x.message); } };
A.gbClass = (el) => { location.hash = '#/gradebook/' + el.value; };
A.gbCsv = () => { const d = rc.gb, q = (v) => { let t = String(v ?? ''); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; }, lines = [['Student', 'ID', ...d.tasks.map((t) => `${t.title} (/${t.total})`), 'Overall %', 'Grade'].map(q).join(','), ...d.rows.map((r) => [r.name, r.code, ...r.cells.map((c) => (c ? c.score : '')), r.percent ?? '', r.grade].map(q).join(','))];
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv' })); a.download = 'gradebook.csv'; a.click(); };

// ================================================================ ONLINE RESOURCES
MOD_PAGES.resources = async () => {
  const list = await G('/resources'), staff = isStaff();
  return `<h1>Online Resources</h1><p class="muted">Slides, notes and videos shared by teachers.</p>${staff ? '<div class="bar"><button data-act="rsNew">+ Upload slides / notes or add a link</button></div>' : ''}
    ${list.length ? `<div class="grid2">${list.map((r) => `<div class="card"><h3 style="margin:0">${e(r.title)}</h3><div class="muted">${e(r.subject_name)} &middot; ${e(r.class_name)} &middot; ${e(r.teacher_name)} &middot; ${fmtDate(r.created)}</div>${r.description ? `<p>${e(r.description)}</p>` : ''}
      <div class="bar">${r.file_name ? `<a class="btn" href="/api/resources/${r.id}/file">Download ${e(r.file_name.split('.').pop().toUpperCase())} (${fsize(r.size)})</a>` : ''}${r.link ? `<a class="btn sec" href="${e(r.link)}" target="_blank" rel="noopener noreferrer">Open link</a>` : ''}${r.mine || isAdminU() ? btn('rsDel', 'Delete', r.id) : ''}</div></div>`).join('')}</div>` : '<p class="muted">Nothing shared yet.</p>'}`;
};
A.rsNew = () => formModal('Share a resource', [{ n: 'title', label: 'Title', req: 1 }, { n: 'description', label: 'Description', type: 'textarea', rows: 2 }, { n: 'class_id', label: 'Class', type: 'select', opts: S.classes.map((c) => [c.id, c.name]), blank: 'All classes' }, { n: 'subject_id', label: 'Subject', type: 'select', opts: S.subjects.map((s) => [s.id, s.name]), blank: '-' },
  { n: 'file', label: 'File (PDF, PPTX, DOCX, XLSX, picture or MP4, up to 20 MB)', type: 'file' }, { n: 'link', label: 'Or a web link (YouTube, Google Drive...)' }],
async (o) => { const f = $('#f_file').files[0]; if (f && f.size > 20 * 1048576) throw new Error('The file is larger than 20 MB.'); const qs = new URLSearchParams({ title: o.title, description: o.description || '', class_id: o.class_id || '', subject_id: o.subject_id || '', link: o.link || '' });
  for (const k of [...qs.keys()]) if (!qs.get(k)) qs.delete(k); await upFile('POST', '/resources?' + qs, f || null); done('Shared.'); }, 'Share');
A.rsDel = async (el) => { if (!confirm('Delete this resource?')) return; try { await api('DELETE', '/resources/' + el.dataset.id); done('Deleted.'); } catch (x) { toast(x.message); } };

// ================================================================ SCHOOL COLOURS (whole interface follows these)
const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgbHex = (a) => '#' + a.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const mixHex = (h, t, p) => rgbHex(hexRgb(h).map((v, i) => v + (t[i] - v) * p));
function themeCss(color, accent) {
  const c = color || '#1F3864', a = accent || '#C9A227';
  return `nav,.top{background:${c}!important}:root{--navy:${c};--gold:${a};--brand:${c};--navy2:${mixHex(c, [255, 255, 255], .14)};--navy3:${mixHex(c, [255, 255, 255], .22)};--navy4:${mixHex(c, [255, 255, 255], .4)};--navy5:${mixHex(c, [255, 255, 255], .55)};--tint:${mixHex(c, [255, 255, 255], .95)};--tint2:${mixHex(c, [255, 255, 255], .88)}}button:not(.sec){background:${c}}.login .crest{background:${c}!important}.btn:not(.sec){background:${c}}`;
}
async function applyBrand() {
  try { const b = await fetch('/api/branding').then((r) => r.json()); S.brand = b; let st = $('#brandcss'); if (!st) { st = document.createElement('style'); st.id = 'brandcss'; document.head.appendChild(st); } st.textContent = b.color || b.accent ? themeCss(b.color, b.accent) : ''; } catch {}
}
function dominantColors(src) {
  return new Promise((ok) => { const img = new Image(); img.onload = () => { const c = document.createElement('canvas'), n = 60; c.width = c.height = n; const x = c.getContext('2d'); x.drawImage(img, 0, 0, n, n); const d = x.getImageData(0, 0, n, n).data, bins = {};
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 200) continue; const r = d[i], g = d[i + 1], b = d[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx > 235 && mn > 225) continue; if (mx < 25) continue; const k = [r, g, b].map((v) => Math.round(v / 32) * 32).join(','); const sat = mx ? (mx - mn) / mx : 0; (bins[k] ||= { n: 0, s: sat, v: [r, g, b] }).n += 1 + sat * 2; }
    const top = Object.values(bins).sort((p, q) => q.n - p.n); if (!top.length) return ok(null); const main = top[0].v, far = top.find((t) => Math.hypot(t.v[0] - main[0], t.v[1] - main[1], t.v[2] - main[2]) > 90);
    ok({ color: rgbHex(main.map((v) => v * 0.85)), accent: far ? rgbHex(far.v) : null }); }; img.onerror = () => ok(null); img.src = src; });
}
MOD_PAGES.branding = async () => {
  const b = await G('/branding');
  return `<h1>School Settings &amp; Branding</h1><div class="card"><p>Name, term, year, grading and fee settings are on <a href="#/settings">School Settings</a>. Choose your <b>school colours</b> and <b>logo</b>: the whole portal (menu, buttons, report cards, receipts) then follows them.</p>
    <form data-form="brand"><label>Logo (PNG, JPG or WEBP, under 300 KB)</label><input type="file" name="logo" accept="image/png,image/jpeg,image/webp" data-change="brLogo">${b.logo ? `<p><img src="${e(b.logo)}" alt="Current logo" style="max-height:80px"> <label class="inl"><input type="checkbox" name="nologo"> Remove logo</label></p>` : ''}
    <div class="bar"><button type="button" class="sec" data-act="brFromLogo">Pick my colours from the logo</button></div>
    <div class="row2"><div><label>Main school colour</label><input type="color" name="color" value="${e(b.color || '#1f3864')}" data-input="brLive"></div><div><label>Accent colour</label><input type="color" name="accent" value="${e(b.accent || '#c9a227')}" data-input="brLive"></div></div>
    <label class="inl"><input type="checkbox" name="nocolor"> Use the default colours</label><div class="brprev" id="brprev"><div class="bp-nav">Menu</div><div class="bp-body"><b>Preview</b><button type="button">Button</button><span class="bp-acc">Accent</span></div></div>
    <div class="err" id="brerr"></div><button style="margin-top:8px">Save branding</button></form></div>`;
};
const brPrev = () => { const f = $('form[data-form=brand]'); if (!f) return; const c = f.elements.color.value, a = f.elements.accent.value; const p = $('#brprev'); if (p) { p.style.setProperty('--pc', c); p.style.setProperty('--pa', a); } };
A.brLive = () => brPrev();
A.brFromLogo = async () => { const f = $('form[data-form=brand]'), file = f.elements.logo.files[0]; let src = file ? URL.createObjectURL(file) : S.brand && S.brand.logo; if (!src) return toast('Choose a logo first.'); const r = await dominantColors(src); if (!r) return toast('Could not read colours from that picture. Pick them by hand.'); f.elements.color.value = r.color; if (r.accent) f.elements.accent.value = r.accent; f.elements.nocolor.checked = false; brPrev(); toast('Colours picked from your logo. Adjust if you like, then save.'); };
A.brLogo = () => { setTimeout(brPrev, 0); };
F.brand = async (form) => {
  const f = form.elements, body = { color: f.nocolor.checked ? '' : f.color.value, accent: f.nocolor.checked ? '' : f.accent.value };
  if (f.nologo && f.nologo.checked) body.logo = '';
  const file = f.logo.files[0];
  if (file) { if (file.size > 280000) return ($('#brerr').textContent = 'That picture is too large. Use one under 300 KB.'); body.logo = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(file); }); }
  try { await api('PUT', '/branding', body); await applyBrand(); toast('Branding saved.'); render(); } catch (x) { $('#brerr').textContent = x.message; }
};
