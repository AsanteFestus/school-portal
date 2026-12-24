#!/usr/bin/env node
// Forgot the administrator password? Run this on the computer that holds the school data:
//   node tools/reset-admin.js "NewPassword123"
// Then log in as `admin` with that password; you will be asked to choose a new one.
const D = require('../db');
const pw = process.argv[2];
if (!pw || !D.strongEnough(pw)) { console.log('Usage: node tools/reset-admin.js "NewPassword123"   (8+ characters, letters and numbers)'); process.exit(1); }
const a = D.q1("SELECT id, username FROM users WHERE role='admin' ORDER BY id LIMIT 1");
if (!a) { console.log('No administrator account exists yet. Start the server once and it will create one.'); process.exit(1); }
D.run('UPDATE users SET pw=?, must_change=1, active=1 WHERE id=?', D.hashPw(pw), a.id);
D.audit(a.id, 'admin_password_reset', 'by tools/reset-admin.js', '');
console.log(`Password for "${a.username}" has been reset. Log in and you will be asked to choose a new one.`);
