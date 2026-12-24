'use strict';
// SMS credit: schools BUY credit (never free). Credit is counted in SMS units. Packs are priced in GHS and can be changed with SMS_PACKS.
const D = require('./db');
const { db, q, q1, run, tx, settings, setSetting } = D;
db.exec(`CREATE TABLE IF NOT EXISTS sms_log (id INTEGER PRIMARY KEY, batch TEXT, to_phone TEXT, body TEXT, units INTEGER, status TEXT, error TEXT, user_id INTEGER, created TEXT DEFAULT CURRENT_TIMESTAMP);`);

const DEFAULT_PACKS = [{ key: 'sms:s20', label: 'Starter', price: 20, units: 200 }, { key: 'sms:s50', label: 'Standard', price: 50, units: 550 },
  { key: 'sms:s100', label: 'School', price: 100, units: 1200 }, { key: 'sms:s250', label: 'Bulk', price: 250, units: 3200 }];
function packs() {
  let p = DEFAULT_PACKS;
  try { if (process.env.SMS_PACKS) { const j = JSON.parse(process.env.SMS_PACKS); if (Array.isArray(j) && j.length) p = j.map((x, i) => ({ key: 'sms:c' + i, label: String(x.label || 'Pack ' + (i + 1)), price: Number(x.price), units: Math.floor(Number(x.units)) })).filter((x) => x.price > 0 && x.units > 0); } } catch {}
  return p.map((x) => ({ ...x, per_sms: Math.round(x.price / x.units * 1000) / 1000, months: 0, amount: x.price, sms: true }));
}
const pack = (key) => packs().find((p) => p.key === key) || null;
const balance = () => Math.max(0, Math.floor(Number((settings().sms || {}).balance) || 0));
const setBalance = (n) => setSetting('sms', { ...(settings().sms || {}), balance: Math.max(0, Math.floor(n)) });
const credit = (units, ref) => { setBalance(balance() + units); run("INSERT INTO sms_log (batch,to_phone,body,units,status) VALUES (?,?,?,?, 'credit')", ref || null, '-', 'Credit purchased', units); }; // call inside a transaction
// How many SMS units one message uses (GSM 160 chars, 153 when split; unicode 70/67)
function segments(text) { const t = String(text || ''), uni = /[^\x00-\x7F£¥€]/.test(t), one = uni ? 70 : 160, multi = uni ? 67 : 153; return t.length <= one ? 1 : Math.ceil(t.length / multi); }
const configured = () => !!(process.env.SMS_API_KEY && process.env.SMS_SENDER_ID);
const intl = (p) => { p = String(p || '').replace(/[^\d+]/g, ''); if (p.startsWith('+')) p = p.slice(1); if (/^0\d{9}$/.test(p)) return '233' + p.slice(1); if (/^233\d{9}$/.test(p)) return p; return null; };
// Providers: arkesel (default) or mnotify. SMS_API_URL overrides the address (used by the automated tests).
async function deliver(numbers, message) {
  const prov = (process.env.SMS_PROVIDER || 'arkesel').toLowerCase(), key = process.env.SMS_API_KEY, from = String(process.env.SMS_SENDER_ID).slice(0, 11);
  if (prov === 'mnotify') {
    const r = await fetch((process.env.SMS_API_URL || 'https://api.mnotify.com/api/sms/quick') + '?key=' + encodeURIComponent(key), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ recipient: numbers, sender: from, message, is_schedule: false, schedule_date: '' }), signal: AbortSignal.timeout(25000) });
    const j = await r.json().catch(() => ({})); if (!r.ok || (j.status && j.status !== 'success')) throw new Error(j.message || 'SMS provider refused the message.'); return;
  }
  const r = await fetch(process.env.SMS_API_URL || 'https://sms.arkesel.com/api/v2/sms/send', { method: 'POST', headers: { 'api-key': key, 'content-type': 'application/json' }, body: JSON.stringify({ sender: from, message, recipients: numbers }), signal: AbortSignal.timeout(25000) });
  const j = await r.json().catch(() => ({})); if (!r.ok || (j.status && !['success', 'ok'].includes(String(j.status).toLowerCase()))) throw new Error(j.message || 'SMS provider refused the message.');
}
// Sends to many phones, charging credit first and refunding any failures. Returns {sent, failed, units_used}
async function sendBulk(phones, message, userId) {
  const list = [...new Set(phones.map(intl).filter(Boolean))]; if (!list.length) return { sent: 0, failed: 0, units_used: 0, skipped: phones.length };
  const per = segments(message), cost = per * list.length;
  const ok = tx(() => { if (balance() < cost) return false; setBalance(balance() - cost); return true; });
  if (!ok) { const e = new Error(`Not enough SMS credit. This needs ${cost} SMS units but the school has ${balance()}. Buy more credit first.`); e.status = 402; throw e; }
  const batch = 'B' + Date.now().toString(36); let sent = 0, failed = 0, refund = 0;
  for (let i = 0; i < list.length; i += 50) {
    const chunk = list.slice(i, i + 50);
    try { await deliver(chunk, message); sent += chunk.length; for (const n of chunk) run("INSERT INTO sms_log (batch,to_phone,body,units,status,user_id) VALUES (?,?,?,?, 'sent', ?)", batch, n, message.slice(0, 300), per, userId || null); }
    catch (x) { failed += chunk.length; refund += chunk.length * per; for (const n of chunk) run("INSERT INTO sms_log (batch,to_phone,body,units,status,error,user_id) VALUES (?,?,?,?, 'failed', ?, ?)", batch, n, message.slice(0, 300), per, String(x.message).slice(0, 200), userId || null); }
  }
  if (refund) setBalance(balance() + refund);
  return { sent, failed, units_used: sent * per, balance: balance() };
}
module.exports = { packs, pack, balance, credit, segments, configured, sendBulk, intl };
