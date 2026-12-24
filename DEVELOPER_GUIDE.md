# Developer guide: managing the portal (Festech Global)

This is your side of the system. Schools never see any of it.

## Your developer account
1. In the host's environment variables set `DEVELOPER_PASSWORD` (10+ characters, capitals, small letters, numbers). Optional: `DEVELOPER_USERNAME` (default `festech`).
2. Restart the app once. The account is created. Log in at the normal login page.
3. Turn on two-step sign-in straight away (Account Security).
4. You can then delete `DEVELOPER_PASSWORD` from the environment; the account stays.
The developer account can open only the Developer Console and Account Security. It cannot read students, marks, fees or messages, and school admins cannot see it in their user list.

## Developer Console
* **Overview:** version, uptime, database size, user counts, failed logins in the last 24 hours.
* **Subscription:** add days after a MoMo payment, give or remove a no-expiry licence, suspend a school. Every change is written to the payment history and the audit trail.
* **Maintenance mode:** pauses the portal for everyone except you (use before updates).
* **Sign everyone out:** use after any suspected leak.
* **Server settings:** shows only whether keys are set (Paystack, SMS, AI, SESSION_SECRET, HTTPS, REQUIRE_2FA, SUBSCRIPTION_EXEMPT). Values are never shown.
* **Head and admin accounts:** reset a forgotten password and, if a phone was lost, turn off their two-step sign-in. The temporary password is shown once.
* **Audit trail:** the latest 150 events with user and IP address.

## Host environment variables
| Variable | Purpose |
|---|---|
| `NODE_ENV=production` | HTTPS only, secure cookies |
| `SESSION_SECRET` | long random text; also protects stored 2FA secrets. Never change it later or 2FA codes stop working |
| `ADMIN_PASSWORD` | first administrator password |
| `DEVELOPER_PASSWORD`, `DEVELOPER_USERNAME` | your account (above) |
| `REQUIRE_2FA=1` | admins, heads, bursars and the developer must use two-step sign-in |
| `PAYSTACK_SECRET_KEY` | only here, never in files or GitHub |
| `PUBLIC_URL` | the live address |
| `PRICE_MONTHLY` (500), `PRICE_TERMLY` (1500), `PRICE_PER_STUDENT_TERM` (8) | prices |
| `SUBSCRIPTION_EXEMPT=1` | only for your own school |
| `ANTHROPIC_API_KEY` | optional AI assistant mode |

## Routine
* Weekly: download a backup (admin: Audit & Backup) and store it off the server.
* After each payment you receive by MoMo outside Paystack: add days in the console.
* Monthly: update Node and `npm audit`, review the audit trail for repeated failed logins.
* Lost phone (2FA): Console > reset user > tick "turn off two-step".

## Honest security statement
The system uses hashed passwords, optional-to-required two-step sign-in, session revocation, login throttling, request limits, strict browser security headers, role and ownership checks on every request, encrypted 2FA secrets and a full audit trail. No software can be promised to be unhackable. The main remaining risks are outside the code: a leaked key, a weak or shared password, an unpatched host, or someone being tricked into giving their password. Use two-step sign-in, keep keys only in the host environment, keep Node updated and keep off-server backups.


## v3.8: several schools on one installation
1. In the host environment set `MULTI_SCHOOL=1`, `PLATFORM_HOST=portal.yourdomain.com` (your own address) and, for subdomains, `PLATFORM_DOMAIN=yourdomain.com`.
2. Point each school's address at the same app (a wildcard DNS record `*.yourdomain.com`, or one CNAME/A record per school). On cPanel create a wildcard subdomain or add each school as a domain alias pointing at the app folder.
3. Sign in at the platform address as developer, open **Schools**, add a school (code, name, optional own address). Give the school its temporary admin password; it must be changed at first login.
4. Data lives in `data/tenants/<code>/` (database, uploads, backups). Back up the whole `data` folder. Suspending a school pauses only that school.
5. The developer login works in every school; school admins can only see their own school.
Remember: keep `SESSION_SECRET`, `PAYSTACK_SECRET_KEY`, `ANTHROPIC_API_KEY`, `SMS_API_KEY` in the host environment only.
