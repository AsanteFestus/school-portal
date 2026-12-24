document.getElementById('vf').addEventListener('submit', async (ev) => {
  ev.preventDefault(); const out = document.getElementById('out'); out.textContent = 'Checking...';
  try {
    const r = await fetch('/api/certificates/verify/' + encodeURIComponent(document.getElementById('n').value.trim()) + '?code=' + encodeURIComponent(document.getElementById('c').value.trim())).then((x) => x.json());
    out.innerHTML = '';
    const d = document.createElement('div'); d.className = 'card';
    if (r.valid) { d.innerHTML = '<b style="color:#1b7a2f">VALID</b>'; const p = document.createElement('p'); p.textContent = `${r.kind} issued to ${r.student}${r.class_name ? ' (' + r.class_name + ')' : ''} by ${r.school} on ${r.issued_on}.`; d.appendChild(p); }
    else d.innerHTML = '<b style="color:#b00020">' + (r.revoked ? 'This certificate was cancelled.' : 'No valid certificate matches these details.') + '</b>';
    out.appendChild(d);
  } catch { out.textContent = 'Could not check. Please try again.'; }
});
