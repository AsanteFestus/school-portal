# Running the portal on your own cPanel hosting (no Render needed)

Render is optional. Once your domain and cPanel hosting are ready, everything runs from cPanel.

## Check first (2 minutes)
Log in to cPanel and look for **Setup Node.js App** (under Software). Create an application and see the Node.js versions it offers.
- It offers **Node 22 or higher** and Setup Node.js App exists: follow the steps below.
- It only offers Node 20 or lower, or has no Node.js option: this portal cannot run there (it uses Node's built-in SQLite). Ask the host to enable Node 22+, move to a host or a cPanel plan that offers it, or keep using Render and point your domain at it.
If the version is too low, the site shows a plain message saying so instead of a blank error.

## Steps
1. cPanel > **Setup Node.js App** > **Create Application**. Node version 22 or higher, Application mode **Production**, Application root `school-portal`, Application URL your domain, Application startup file `app.js` (or `server.js`; both work).
2. **File Manager**: open `school-portal`, upload the zip and **Extract** so `server.js` and `app.js` sit directly inside `school-portal/`. Do not upload node_modules.
3. Back in Setup Node.js App, click **Run NPM Install**.
4. Add environment variables:
   - `NODE_ENV` = `production`
   - `SESSION_SECRET` = a long random text (40+ characters)
   - `ADMIN_PASSWORD` = a strong first admin password
   - `PUBLIC_URL` = `https://yourdomain.com`
   - `PAYSTACK_SECRET_KEY` = your Paystack secret key (type it only here; never in a file)
   - `DATA_DIR` = `/home/CPANELUSER/school-data` (create this folder in File Manager **outside** public_html, so the database can never be downloaded)
   - Optional: `SMS_API_KEY`, `SMS_SENDER_ID` (for school SMS)
5. Click **Restart**, then open your domain and sign in as `admin`. Change the password when asked.
6. Turn on HTTPS: cPanel > **SSL/TLS Status** > **Run AutoSSL**. The portal sets secure cookies in production, so use https.
7. Paystack dashboard > Settings > API Keys & Webhooks: webhook URL `https://yourdomain.com/api/subscription/webhook`. Settings > Preferences: your settlement account.
8. Do a real GHS 200 payment as a test.

## Backups and safety
- The portal makes an automatic backup every 6 hours and keeps the last 7 in `DATA_DIR/backups`. Also use cPanel > **Backup** to download your home folder regularly. Keep one copy off the server.
- If you forget the admin password: add `RESET_ADMIN_PASSWORD` in the Node.js App variables, restart, sign in, then delete that variable.
- Updating: upload the new zip, extract over the old files (keep `DATA_DIR`), Run NPM Install, Restart.
- Never put `.pem`, `.env` or keys in the app folder.

## Optional: AI assistant with a language model
The assistant works without any setup. To let it answer free-form questions with a language model, add `ANTHROPIC_API_KEY` (and optionally `ASSISTANT_MODEL`) in the cPanel Node.js App environment variables. Do not store it in any file.

## v3.6 environment variables
Add `DEVELOPER_PASSWORD` (your own console account) and, when ready, `REQUIRE_2FA=1`. Keep `SESSION_SECRET` fixed once set. See DEVELOPER_GUIDE.md.


## v3.8 notes
* Several schools: see DEVELOPER_GUIDE.md (wildcard subdomain or domain aliases). Passenger must serve all of them from the same app root.
* Installable/offline: the site must run on HTTPS for the install button and offline mode to work. After updating the app, ask users to reopen it once so the new version loads.

## v3.9: go-live checklist for cPanel
1. cPanel > **Setup Node.js App**: Node 22 or higher, application root = the folder you uploaded, startup file `app.js`, mode Production. Run **NPM Install**, then **Restart**.
2. Add these **Environment variables** (never put them in files):
   `NODE_ENV=production`, `SESSION_SECRET` (long random text), `PUBLIC_URL=https://your-domain` (single school), `PAYSTACK_SECRET_KEY` (a fresh key), `DEVELOPER_PASSWORD`, optional `SMS_API_KEY`, `SMS_SENDER_ID`, `ANTHROPIC_API_KEY`.
   For several schools also `MULTI_SCHOOL=1`, `PLATFORM_HOST=portal.your-domain`, `PLATFORM_DOMAIN=your-domain`.
3. Turn on **HTTPS** (AutoSSL) for the domain and for every school address.
4. **Paystack dashboard > Settings > API Keys & Webhooks**: set the **Webhook URL** to `https://your-domain/api/subscription/webhook` and the Callback URL to `https://your-domain/api/subscription/callback`. Then in the portal open Subscription and press **Test connection**.
5. First sign-in: the administrator password is printed once in the app's log; sign in, change it, turn on two-step sign-in (Account security).
6. Check `https://your-domain/healthz` shows `ok`. Make one small real MoMo payment and one test SMS before the school starts.
7. Keep `data/` outside `public_html`, and download a backup copy regularly.

## Domain: www.schoolportalonline.com
In the Node.js App environment variables set: `PUBLIC_URL=https://www.schoolportalonline.com`, `CANONICAL_HOST=www.schoolportalonline.com` (sends schoolportalonline.com to www), `NODE_ENV=production`, `SESSION_SECRET`, `PAYSTACK_SECRET_KEY` (regenerate it; never put it in files), optional `ANTHROPIC_API_KEY`. Turn on AutoSSL in cPanel. Paystack: callback `https://www.schoolportalonline.com/api/subscription/callback`, webhook `https://www.schoolportalonline.com/api/subscription/webhook`. The public school page is `https://www.schoolportalonline.com/school.html`.
