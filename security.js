'use strict';
// Two-factor sign-in (TOTP, RFC 6238), recovery codes and secret encryption. No outside packages.
const crypto = require('crypto');
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32 = (buf) => { let bits = '', out = ''; for (const b of buf) bits += b.toString(2).padStart(8, '0'); for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]; return out; };
const unb32 = (s) => { let bits = ''; for (const c of String(s).replace(/=+$/, '').toUpperCase()) { const v = B32.indexOf(c); if (v < 0) continue; bits += v.toString(2).padStart(5, '0'); } const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); };
const newSecret = () => b32(crypto.randomBytes(20));
function hotp(secret, counter) {
  const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', unb32(secret)).update(b).digest(), o = h[19] & 15;
  return String((((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1000000).padStart(6, '0');
}
// Returns the time-step that matched (so the same code cannot be used twice) or null. Allows one step either side for clock drift.
function totpCheck(secret, code, lastStep = 0, now = Date.now()) {
  code = String(code || '').replace(/\s/g, ''); if (!/^\d{6}$/.test(code)) return null;
  const step = Math.floor(now / 30000);
  for (const d of [0, -1, 1]) { const s = step + d; if (s > lastStep && crypto.timingSafeEqual(Buffer.from(hotp(secret, s)), Buffer.from(code))) return s; }
  return null;
}
const uri = (secret, account, issuer) => `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&digits=6&period=30`;
function seal(key, plain) { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv), ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]); return [iv, c.getAuthTag(), ct].map((x) => x.toString('base64url')).join('.'); }
function open(key, sealed) { try { const [iv, tag, ct] = String(sealed).split('.').map((x) => Buffer.from(x, 'base64url')); const d = crypto.createDecipheriv('aes-256-gcm', key, iv); d.setAuthTag(tag); return Buffer.concat([d.update(ct), d.final()]).toString('utf8'); } catch { return null; } }
const recoveryCodes = () => Array.from({ length: 8 }, () => crypto.randomBytes(5).toString('hex').replace(/(.{5})(.{5})/, '$1-$2'));
const hashCode = (c) => crypto.createHash('sha256').update(String(c).toLowerCase().replace(/[^a-f0-9]/g, '')).digest('hex');
module.exports = { newSecret, totpCheck, uri, seal, open, recoveryCodes, hashCode, hotp };
