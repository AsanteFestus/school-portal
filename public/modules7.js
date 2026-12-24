'use strict';
// v3.5: modern dashboard (charts, shortcuts, upcoming) - drawn with inline SVG, no external library
(() => {
  const P = { home: 'M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z', users: 'M16 11a4 4 0 1 0-8 0M3 21a7 7 0 0 1 18 0', cap: 'M2 9l10-5 10 5-10 5zM6 12v5c0 1 3 3 6 3s6-2 6-3v-5', coin: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v10M9.5 9.5c0-1 1-1.5 2.5-1.5s2.5.7 2.5 1.7c0 2-5 1.3-5 3.6 0 1 1 1.7 2.5 1.7s2.5-.5 2.5-1.5', alert: 'M12 3l10 18H2zM12 10v5M12 18v.5', check: 'M4 12l5 5L20 6', book: 'M4 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4zM20 4h-7', mail: 'M3 5h18v14H3zM3 6l9 7 9-7', cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', pen: 'M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3', star: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z', msg: 'M4 5h16v11H9l-5 4z', chart: 'M4 20V4M4 20h16M8 16v-5M13 16V8M18 16v-9', bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4', plus: 'M12 5v14M5 12h14', gift: 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-2-4-6-3-5 0M12 7c2-4 6-3 5 0' };
  const ico = (n, c = 'currentColor') => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P[n] || P.star}"/></svg>`;
  const iconFor = (l) => /student|child|class/i.test(l) ? 'cap' : /teacher|parent|account|staff/i.test(l) ? 'users' : /fee|collect|outstanding|paid|balance|unpaid/i.test(l) ? 'coin' : /attend/i.test(l) ? 'check' : /result|report|grade|mark/i.test(l) ? 'chart' : /club/i.test(l) ? 'star' : 'home';
  const tint = ['#2f6fed', '#0f9d76', '#e08a00', '#8a4fff', '#d6336c', '#0b7285'];
  const hour = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
  const num = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? (n / 1e3).toFixed(1) + 'k' : String(Math.round(n)));

  function bars(rows, key = 'n', label = 'name') {
    if (!rows.length) return '<p class="muted">Nothing to show yet.</p>';
    const max = Math.max(...rows.map((r) => r[key]), 1), w = 520, h = 190, bw = Math.min(46, (w - 30) / rows.length - 8);
    return `<svg viewBox="0 0 ${w} ${h + 44}" class="chart" role="img" aria-label="Bar chart">${rows.map((r, i) => { const x = 20 + i * ((w - 30) / rows.length), bh = Math.max(2, r[key] / max * h);
      return `<g><rect x="${x}" y="${h - bh + 18}" width="${bw}" height="${bh}" rx="5" fill="${tint[i % tint.length]}" opacity=".9"><title>${e(r[label])}: ${r[key]}</title></rect><text x="${x + bw / 2}" y="${h - bh + 13}" text-anchor="middle" class="cv">${r[key]}</text><text x="${x + bw / 2}" y="${h + 34}" text-anchor="middle" class="cl">${e(String(r[label]).slice(0, 9))}</text></g>`; }).join('')}</svg>`;
  }
  function line(rows) {
    if (rows.length < 2) return '<p class="muted">Take the daily register for a few days and the attendance trend will appear here.</p>';
    const w = 520, h = 170, step = (w - 50) / (rows.length - 1), pts = rows.map((r, i) => [30 + i * step, h - r.pct / 100 * (h - 10) + 6]);
    return `<svg viewBox="0 0 ${w} ${h + 30}" class="chart" role="img" aria-label="Attendance trend"><g class="grid">${[0, 50, 100].map((v) => `<line x1="30" x2="${w - 10}" y1="${h - v / 100 * (h - 10) + 6}" y2="${h - v / 100 * (h - 10) + 6}"/><text x="2" y="${h - v / 100 * (h - 10) + 10}" class="cl">${v}%</text>`).join('')}</g>
      <polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="#2f6fed" stroke-width="3" stroke-linejoin="round"/>${pts.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="#fff" stroke="#2f6fed" stroke-width="2"><title>${fmtDate(rows[i].date)}: ${rows[i].pct}%</title></circle>`).join('')}
      <text x="30" y="${h + 24}" class="cl">${fmtDate(rows[0].date)}</text><text x="${w - 10}" y="${h + 24}" text-anchor="end" class="cl">${fmtDate(rows[rows.length - 1].date)}</text></svg>`;
  }
  function donut(parts, centre) {
    const tot = parts.reduce((a, b) => a + b.v, 0) || 1; let acc = 0; const R = 54, C = 2 * Math.PI * R;
    return `<div class="donutw"><svg viewBox="0 0 140 140" class="donut" role="img" aria-label="Chart"><circle cx="70" cy="70" r="${R}" fill="none" stroke="#e8ecf3" stroke-width="18"/>${parts.map((p) => { const len = p.v / tot * C, el = `<circle cx="70" cy="70" r="${R}" fill="none" stroke="${p.c}" stroke-width="18" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-acc}" transform="rotate(-90 70 70)"><title>${e(p.l)}: ${p.v}</title></circle>`; acc += len; return el; }).join('')}
      <text x="70" y="66" text-anchor="middle" class="dc">${e(centre[0])}</text><text x="70" y="84" text-anchor="middle" class="cl">${e(centre[1])}</text></svg>
      <ul class="leg">${parts.map((p) => `<li><i style="background:${p.c}"></i>${e(p.l)} <b>${p.v}</b></li>`).join('')}</ul></div>`;
  }
  const actions = {
    admin: [['students', 'Add student', 'plus'], ['fees', 'Record payment', 'coin'], ['notices', 'Post notice', 'bell'], ['reportentry', 'Report entry & publish', 'chart'], ['library', 'Library', 'book'], ['tasks', 'Tests & assignments', 'pen']],
    teacher: [['work', 'My classes', 'cap'], ['reportentry', 'Report entry', 'chart'], ['tasks', 'Tests & assignments', 'pen'], ['register', 'Class register', 'check'], ['library', 'Library', 'book'], ['gradebook', 'Gradebook', 'chart'], ['messages', 'Messages', 'mail']],
    bursar: [['fees', 'Fees & payments', 'coin'], ['reportentry', 'Next term bills', 'chart'], ['notices', 'Notices', 'bell'], ['messages', 'Messages', 'mail']],
    parent: [['children', 'My children', 'cap'], ['fees', 'Fees', 'coin'], ['gradebook', 'Gradebook', 'chart'], ['library', 'Library', 'book'], ['messages', 'Messages', 'mail']],
    student: [['children', 'My results', 'chart'], ['tasks', 'Tests & assignments', 'pen'], ['library', 'Library', 'book'], ['gradebook', 'Gradebook', 'star'], ['messages', 'Messages', 'mail']],
  };
  MOD_PAGES.dashx = async () => {
    const d = await G('/dashboard'), role = S.user.role; let ins = {}, notices = [], alerts = [];
    try { [ins, notices, alerts] = await Promise.all([G('/dashboard/insights').catch(() => ({})), G('/notices').catch(() => []), G('/alerts').catch(() => [])]); } catch {}
    const acts = (actions[role] || []).filter((a) => a[0] !== 'reportentry' || role !== 'teacher' || (S.user.class_teacher_of || []).length); // you only see what you can use
    const kpis = d.cards.map(([l, v], i) => `<div class="kc"><span class="ki" style="background:${tint[i % tint.length]}1a;color:${tint[i % tint.length]}">${ico(iconFor(l))}</span><div><small>${e(l)}</small><b>${e(v)}</b></div></div>`).join('');
    const fees = ins.fees ? `<div class="card cd"><h3>Fees this term</h3>${donut([{ l: 'Fully paid', v: ins.fees.fully_paid, c: '#0f9d76' }, { l: 'Part paid', v: ins.fees.part, c: '#e08a00' }, { l: 'Unpaid', v: ins.fees.unpaid, c: '#d6336c' }], [num(ins.fees.fully_paid + ins.fees.part + ins.fees.unpaid), 'students'])}<p class="muted" style="margin:8px 0 0">Collected <b>${money(ins.fees.paid)}</b> &middot; Outstanding <b>${money(ins.fees.due)}</b></p></div>` : '';
    const monthly = ins.monthly && ins.monthly.length ? `<div class="card cd"><h3>Fees collected by month</h3>${bars(ins.monthly.map((m) => ({ name: m.m.slice(5) + '/' + m.m.slice(2, 4), n: Math.round(m.total) })))}</div>` : '';
    const att = `<div class="card cd"><h3>Attendance, last 14 days</h3>${line(ins.attendance || [])}</div>`;
    const shown = (ins.classes || []).filter((c) => c.n > 0), cls = shown.length ? `<div class="card cd"><h3>Students per class</h3>${bars(shown.slice(0, 12))}</div>` : '';
    const gender = ins.gender && ins.gender.length ? `<div class="card cd"><h3>Students by gender</h3>${donut(ins.gender.map((g, i) => ({ l: g.g, v: g.n, c: ['#2f6fed', '#d6336c', '#8a94a6'][i % 3] })), [num(ins.gender.reduce((a, b) => a + b.n, 0)), 'students'])}</div>` : '';
    const side = `<div class="card cd"><h3>Needs attention</h3>${alerts.length ? alerts.slice(0, 6).map((x) => `<a class="al" href="${e(x.link)}">${ico('alert', '#d6336c')}<span>${e(x.text)}</span></a>`).join('') : '<p class="muted">All clear. Nothing needs your attention.</p>'}${ins.pending && ins.pending.admissions ? `<a class="al" href="#/admissions">${ico('users', '#2f6fed')}<span>${ins.pending.admissions} new admission application(s)</span></a>` : ''}${d.unread ? `<a class="al" href="#/messages">${ico('mail', '#2f6fed')}<span>${d.unread} unread message(s)</span></a>` : ''}</div>
      ${ins.events && ins.events.length ? `<div class="card cd"><h3>Upcoming events</h3>${ins.events.map((v) => `<div class="ev"><b>${fmtDate(v.event_date)}</b><span>${e(v.title)}</span></div>`).join('')}</div>` : ''}
      ${ins.birthdays && ins.birthdays.length ? `<div class="card cd"><h3>${ico('gift')} Birthdays soon</h3>${ins.birthdays.map((b) => `<div class="ev"><b>${b.days === 0 ? 'Today' : b.days === 1 ? 'Tomorrow' : 'In ' + b.days + ' days'}</b><span>${e(b.name)} turns ${b.age}</span></div>`).join('')}</div>` : ''}
      ${ins.recent && ins.recent.length ? `<div class="card cd"><h3>Recent payments</h3>${ins.recent.map((p) => `<div class="ev"><b>${money(p.amount)}</b><span>${e(p.name)} <small class="muted">${fmtDate(p.date)}</small></span></div>`).join('')}</div>` : ''}`;
    return `<section class="hero"><div><small>${e(S.cfg.term)} &middot; ${e(S.cfg.year)} &middot; ${new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</small><h1>${hour()}, ${e(String(S.user.name).split(' ')[0])}</h1><p>${e(S.cfg.school_name || '')}</p></div></section>
      <div class="qa">${acts.map((a) => `<a href="#/${a[0]}" class="qb">${ico(a[2])}<span>${e(a[1])}</span></a>`).join('')}</div>
      <div class="kg">${kpis}</div>
      <div class="dg"><div class="dm">${att}${role === 'parent' || role === 'student' ? '' : cls}${monthly}${fees}${gender}${role === 'parent' || role === 'student' ? `<div class="card cd"><h3>Latest notices</h3>${notices.length ? notices.slice(0, 4).map(noticeCard).join('') : '<p class="muted">No notices yet.</p>'}</div>` : ''}</div><div class="ds">${side}${role === 'parent' || role === 'student' ? '' : `<div class="card cd"><h3>Latest notices</h3>${notices.length ? notices.slice(0, 3).map((n) => `<div class="ev"><b>${fmtDate(n.created)}</b><span>${e(n.title)}</span></div>`).join('') : '<p class="muted">No notices yet.</p>'}<p style="margin:8px 0 0"><a href="#/notices">All notices</a></p></div>`}</div></div>`;
  };
})();
