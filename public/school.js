'use strict';
(async () => {
  const e = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (s) => document.querySelector(s), root = $('#site');
  const H = { 'content-type': 'application/json', 'x-requested-with': 'sms' };
  let s;
  try { s = await (await fetch('/api/public/site')).json(); } catch { root.innerHTML = '<p style="padding:30px">The website could not load. Please try again.</p>'; return; }
  if (!s || !s.school_name) { root.innerHTML = '<p style="padding:30px">The website could not load. Please try again.</p>'; return; }
  document.title = s.school_name;
  const para = (t) => t ? `<p style="white-space:pre-wrap">${e(t)}</p>` : '';
  root.innerHTML = `<header class="sw-hero"><h1>${e(s.school_name)}</h1><p>${e(s.motto || '')}</p><p>${[s.address, s.phone, s.email].filter(Boolean).map(e).join(' | ')}</p>
    ${s.apply_open ? '<a class="btn gold" href="#apply">Apply online</a>' : ''}<a class="btn sec" href="/">Parents and staff: sign in</a></header>
  <main class="sw-wrap">
    ${s.about ? `<section class="sw-card"><h2>About us</h2>${para(s.about)}</section>` : ''}
    ${s.mission || s.vision ? `<div class="sw-cols">${s.mission ? `<section class="sw-card"><h2>Our mission</h2>${para(s.mission)}</section>` : ''}${s.vision ? `<section class="sw-card"><h2>Our vision</h2>${para(s.vision)}</section>` : ''}</div>` : ''}
    ${s.head_message ? `<section class="sw-card"><h2>Message from the head teacher</h2>${para(s.head_message)}<b>${e(s.head_name || '')}</b></section>` : ''}
    ${s.news.length ? `<section class="sw-card"><h2>News</h2>${s.news.map((n) => `<div style="margin-bottom:10px"><b>${e(n.title)}</b> <span class="muted">${e(n.date)}</span>${para(n.body)}</div>`).join('')}</section>` : ''}
    <section class="sw-card" id="apply"><h2>Apply for a place</h2>${s.apply_open ? `<form id="af"><div class="sw-hp" aria-hidden="true"><label>Leave empty<input name="website" tabindex="-1" autocomplete="off"></label></div>
      <label>Pupil's full name<input name="name" required maxlength="100"></label>
      <div class="sw-cols"><label>Gender<select name="gender"><option value="">-</option><option>Male</option><option>Female</option></select></label><label>Date of birth<input name="dob" type="date"></label></div>
      <label>Class applied for<select name="class_id" required><option value="">Choose...</option>${s.classes.map((c) => `<option value="${c.id}">${e(c.name)}</option>`).join('')}</select></label>
      <label>Previous school (if any)<input name="prev_school" maxlength="120"></label>
      <label>Parent / guardian name<input name="guardian" required maxlength="100"></label>
      <div class="sw-cols"><label>Phone number<input name="contact" type="tel" required maxlength="30"></label><label>Email (optional)<input name="email" type="email" maxlength="100"></label></div>
      <label>Anything else we should know<textarea name="notes" rows="3" maxlength="300"></textarea></label>
      <div class="err" id="aerr"></div><button type="submit" style="margin-top:10px">Send application</button></form><div id="adone"></div>` : '<p>Online applications are closed at the moment. Please contact the school office.</p>'}</section>
    <section class="sw-card"><h2>Check an application</h2><form id="sf"><div class="sw-cols"><label>Reference (e.g. APP-000123)<input name="ref" required></label><label>Last 4 digits of the phone number<input name="contact" required maxlength="4" inputmode="numeric"></label></div><div id="sres" style="margin-top:8px"></div><button type="submit" style="margin-top:8px">Check</button></form></section>
  </main><footer class="sw-foot">${e(s.school_name)} &middot; Powered by Festech Global School Portal</footer>`;
  const af = $('#af');
  if (af) af.addEventListener('submit', async (ev) => {
    ev.preventDefault(); const btn = af.querySelector('button'); btn.disabled = true; $('#aerr').textContent = '';
    try {
      const r = await fetch('/api/public/apply', { method: 'POST', headers: H, body: JSON.stringify(Object.fromEntries(new FormData(af))) }), j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Could not send. Please try again.');
      af.style.display = 'none'; $('#adone').innerHTML = `<div class="sw-ok"><b>Thank you. Your application has been received.</b><p>Your reference is <b>${e(j.reference)}</b>. Keep it safe. The school will call you. You can check progress below using this reference and the last 4 digits of your phone number.</p></div>`;
    } catch (x) { $('#aerr').textContent = x.message; btn.disabled = false; }
  });
  $('#sf').addEventListener('submit', async (ev) => {
    ev.preventDefault(); const f = new FormData(ev.target), out = $('#sres');
    try { const r = await fetch('/api/public/apply-status?' + new URLSearchParams({ ref: f.get('ref'), contact: f.get('contact') })), j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Something went wrong.'); out.innerHTML = j.found ? `<div class="sw-ok">Application for <b>${e(j.name)}</b>: <b>${e(j.status)}</b></div>` : '<p class="err">No application matches those details.</p>'; } catch (x) { out.innerHTML = `<p class="err">${e(x.message)}</p>`; }
  });
})();
