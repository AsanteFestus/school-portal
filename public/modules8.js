'use strict';
// v3.5: in-app assistant (floating chat). Answers come from the server, which never exposes anyone else's data.
(() => {
  let hist = [], open = false, busy = false, sug = [];
  const md = (t) => e(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
  const row = (m) => `<div class="cm ${m.role}"><div class="cb">${m.role === 'bot' ? md(m.text) : e(m.text)}${(m.go || []).length ? `<div class="cg">${m.go.map((g) => `<a href="${e(g[1])}" data-act="chatGo">${e(g[0])} &rarr;</a>`).join('')}</div>` : ''}</div></div>`;
  function paint() {
    const w = document.getElementById('chatw'); if (!w) return;
    const log = w.querySelector('.clog'); log.innerHTML = hist.length ? hist.map(row).join('') + (busy ? '<div class="cm bot"><div class="cb typing"><i></i><i></i><i></i></div></div>' : '') : `<div class="cm bot"><div class="cb">Hello ${e(String(S.user.name).split(' ')[0])}! I am your portal assistant. Ask me how to do something, or try one of these:</div></div><div class="chips">${sug.map((x) => `<button type="button" class="chip" data-act="chatAsk" data-q="${e(x)}">${e(x)}</button>`).join('')}</div>`;
    log.scrollTop = log.scrollHeight;
  }
  async function ask(text) {
    text = String(text || '').trim(); if (!text || busy) return; hist.push({ role: 'you', text }); busy = true; paint();
    try { const r = await api('POST', '/assistant', { text, history: hist.slice(-8, -1).map((m) => ({ role: m.role, text: m.text })) }); hist.push({ role: 'bot', text: r.a, go: r.go || [] }); if (r.suggest && r.suggest.length) sug = r.suggest; }
    catch (x) { hist.push({ role: 'bot', text: x.message || 'Sorry, I could not answer just now.' }); }
    busy = false; paint();
  }
  window.assistantMount = () => {
    const have = document.getElementById('chatw');
    if (!S.user || S.user.must_change) { if (have) have.remove(); const b = document.getElementById('chatb'); if (b) b.remove(); hist = []; return; }
    if (have) return;
    const b = document.createElement('button'); b.id = 'chatb'; b.type = 'button'; b.className = 'chatb noprint'; b.setAttribute('aria-label', 'Open assistant'); b.dataset.act = 'chatToggle'; b.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v11H9l-5 4z"/><path d="M8.5 9.5h7M8.5 12.5h4"/></svg>';
    const w = document.createElement('div'); w.id = 'chatw'; w.className = 'chatw noprint'; w.hidden = true; w.setAttribute('role', 'dialog'); w.setAttribute('aria-label', 'Assistant');
    w.innerHTML = '<div class="chead"><div><b>Portal assistant</b><small>Ask how to do anything</small></div><button type="button" class="cx" data-act="chatToggle" aria-label="Close">&times;</button></div><div class="clog"></div><form class="cform" data-form="chatSend"><input name="q" maxlength="500" placeholder="Type your question..." autocomplete="off" aria-label="Your question"><button type="submit">Send</button></form>';
    document.body.append(w, b);
    api('GET', '/assistant/suggest').then((r) => { sug = r.suggest || []; paint(); }).catch(() => {});
  };
  A.chatToggle = () => { const w = document.getElementById('chatw'); if (!w) return; open = w.hidden; w.hidden = !open; if (open) { paint(); const i = w.querySelector('input'); if (i) i.focus(); } };
  A.chatAsk = (el) => ask(el.dataset.q);
  A.chatGo = () => { if (window.innerWidth < 700) { const w = document.getElementById('chatw'); if (w) w.hidden = true; } };
  F.chatSend = async (form) => { const i = form.q, t = i.value; i.value = ''; await ask(t); };
})();
