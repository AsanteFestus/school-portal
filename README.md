# School Online Portal

One web application for the whole school. Everyone logs in on the same page and sees only their own portal.

| Role | What they can do |
|---|---|
| Administrator | Everything: students, users, classes, fees, results release, clubs, notices, settings, backup, audit log |
| Teacher | Marks and attendance for assigned class/subject only, own clubs, class notices, messages |
| Bursar | Fees, payments, discounts |
| Parent / Guardian | Their own children only: released report cards, attendance, fee balance, club requests, notices, messages with their children's teachers |
| Student | Own released results and attendance, clubs, notices |

Report cards stay hidden from parents and students until the administrator sets them to **Official**.

## Run it on your computer (try it first)

Requires Node.js 22.13 or newer.

    npm install
    npm run seed          # optional demo data, every demo password is Demo@1234
    npm start             # http://localhost:3000

Without the seed, the first start prints a one-time **admin password** in the terminal. You must change it at first login.
Demo logins: `admin`, `kboateng` (teacher), `parent1`, `student1`, `bursar`.

Run `npm test` to execute the 43 automated security and calculation checks.

## Put it online (so parents can reach it)

The app needs a host that keeps files between restarts, because the database is a single file (`DATA_DIR/school.db`).

**Option A - Docker host (Railway, Render, Fly.io, a VPS):**
1. Deploy this folder using the included Dockerfile.
2. Attach a persistent volume mounted at `/data`.
3. Set environment variables: `NODE_ENV=production`, `ADMIN_PASSWORD=<a strong first password>`, `SESSION_SECRET=<long random text>`.
4. The host provides HTTPS. Open the URL and log in as `admin`.

**Option B - A VPS you manage:** install Node 22, run `NODE_ENV=production node server.js` under pm2 or systemd, and put Nginx or Caddy in front for HTTPS.

Do not put it online without HTTPS: passwords would travel in the clear. In production mode the app redirects HTTP to HTTPS and marks the login cookie Secure.

## First-time setup in the app (administrator)
1. School Settings: name, year, term, pass mark, grading.
2. Classes & Subjects: classes with fee per term, subjects.
3. Students: add or paste a CSV.
4. Users & Parents: create teachers, bursar and parents (link each parent to their children). Give each person the temporary password shown; they must change it at first login. "Create student accounts" makes student logins in one click.
5. Teacher Assignments: teacher + class + subject + term.

## Backups
- Server keeps a daily copy for 7 days in `DATA_DIR/backups`.
- Audit & Backup page downloads a full copy on demand. Do this weekly and store it off the server.

## Security built in
Passwords hashed with scrypt; HttpOnly SameSite=Strict session cookie (8 hours); forced password change on first login; login throttling; every API call checks the user's role and ownership (a parent cannot read another family's child); CSRF header required on changes; strict Content-Security-Policy; audit log of logins, payments, marks and settings.

## Known limits
- Single school, single server, SQLite. Comfortable for several thousand students; not for multiple schools.
- No email/SMS sending or online card/mobile-money payment: payments are recorded by the bursar.
- Fee balances are per term and do not carry arrears forward.
- Password resets are done by the administrator (no self-service email reset).
- Developer credit: Festus Asante (Tech Prophet), 0559233711.

## Version 2 additions (new menu sections)

The original sections are unchanged. New sections appear in the menu under People, Academics, Finance & Assets and Administration:

| Area | Menu button |
|---|---|
| Student admission and enrolment | Admissions & Enrolment (applications, enrol, promotion, graduation, history) |
| Teacher and staff management | Teachers & Staff |
| Parent and guardian records | Parents & Guardians (emergency and pick-up contacts) |
| Classes, streams, subjects, academic years | Years, Streams & Classes (subjects stay under Classes & Subjects) |
| Assessment and examination management | Exams & Assessment (exam schedule, marks-entry progress) |
| Report cards and academic performance | Academic Performance / Progress Reports (report cards stay under Results) |
| Attendance and punctuality | Attendance & Punctuality |
| School fees and financial records | Fees & Financial Records (income, expenses, defaulters, printable statements) |
| Timetables and lesson scheduling | Timetables (clash checking) |
| Inventory, library, school assets | Library, Inventory & Assets |
| User accounts and permissions | Accounts & Permissions (what each role can open) |
| School settings and branding | Settings & Branding (colour, logo) |
| Notifications and communication records | Notifications & Communication (broadcasts, parent contact log) |
| Reporting, backup, restoration, auditing | Reports & Exports, Backup & Restore, Audit & Backup |

Upgrading: stop the server, copy the new files over the old ones, keep your `data` folder, run `npm install`, then `npm start`. New tables are created automatically; existing data is untouched.
Optional demo data for the new sections: `npm run seed:modules` (only on a demo database). `npm test` runs all three test suites (195 checks).

## Version 3 additions: photos, online attendance, subscription (Festech Global)

* Photos: students, teachers, staff and parents. Menu: Photos, and "My photo" under your name. Student photos show in the student list, the parent's child card and on the printed report card. Pictures are stored inside the database, so backups include them.
* Mark Attendance (Online): daily class register for teachers and the administrator, optional portal message to parents of absent students, plus staff attendance and one-tap staff sign-in.
* Subscription & Billing: free trial, plans, Paystack (MoMo or card). See PRICING.md. When a plan ends the portal pauses until it is renewed.

Environment variables on the host (Render, Railway ...):

| Variable | Meaning |
|---|---|
| `PAYSTACK_SECRET_KEY` | Your Paystack secret key (sk_live_...). Without it only the MoMo-code route is shown. |
| `PUBLIC_URL` | Your live address, e.g. https://school-portal.onrender.com |
| `FESTECH_MOMO`, `FESTECH_CONTACT` | Default 0559233711 |
| `TRIAL_DAYS` | Free trial length, default 14 |
| `PRICE_MONTHLY`, `PRICE_TERMLY`, `PRICE_ANNUAL`, `PRICE_PER_STUDENT_TERM` | Override prices |
| `PAYSTACK_FEE_PCT` | Optional: add Paystack's fee to the price |
| `SUBSCRIPTION_EXEMPT` | Set to 1 on your own school's site so it never locks |
| `PAYSTACK_FALLBACK_EMAIL` | Receipt email used when the school has none (default billing@festechglobal.com) |
| `RESET_ADMIN_PASSWORD` | Forgot the admin password? Set it, restart, log in, then delete it |

In the Paystack dashboard set the webhook URL to `https://YOUR-ADDRESS/api/subscription/webhook`. Money from Paystack is paid out to the bank or Mobile Money account chosen in your Paystack settings, not by anything in this code.

## v3.2 - Paystack payments, school types, grouped menu

- **Subscribe buttons are always clickable.** If `PAYSTACK_SECRET_KEY` is not set, the button explains how to connect Paystack. When it is set, the administrator sees "Paystack connected (live mode)" and a "Test connection" link.
- **Where the money goes:** a Paystack payment settles to the bank or Mobile Money account saved in your Paystack Dashboard under Settings > Preferences > Settlement account. Set 0559233711 (or the bank account) there. The portal cannot choose the settlement account.
- **Never put the secret key in the code or on GitHub.** It belongs only in the host's Environment tab as `PAYSTACK_SECRET_KEY`. Also set `PUBLIC_URL`, and add the webhook `https://YOUR-DOMAIN/api/subscription/webhook` in Paystack (Settings > API Keys & Webhooks).
- **Menu groups (dropdowns):** People, Academics, Finance & Assets (Fees & Bands, Financial Records, Library, Inventory & Assets), Boarding & Welfare, Communication, Administration.
- **School type (Administration > School Type & Features):** Basic, Senior High, International or Combined. One click adds the standard classes, subjects and grading (nothing is ever deleted). Adds Student Profiles (day/boarder, house, programme, track, CSSPS placement no., curriculum level, medical notes), Conduct & Remarks (printed on the report card), Houses & Boarding and Exeat & Leave.
- Tests: `npm test` now also runs `test-modules4.js`.

## v3.3 - E-library, canteen, remarks, receipts, SMS, quizzes, colours

- **E-Library** (Finance & Assets): upload a PDF; one reader at a time; the book shows "On loan" to everyone else until it is returned or the loan days run out. Readers cannot open it without a loan. (A determined user can still save what the browser shows on screen; this is lending control, not copy protection.)
- **Canteen Fees**: set term/daily rates, bill a class or the whole school, record cash / Mobile Money payments, print receipts with balance, parents see their child's balance.
- **Report Remarks**: the seven supplied lists (academic, conduct, attitude, punctuality, interest, class teacher, head teacher) as dropdowns. Choose "Type my own..." to write a custom remark. The administrator can edit the lists.
- **Fee receipts**: "Print receipt" on every payment, with fees due, paid to date and balance.
- **Messages & SMS**: online (free) and/or SMS. SMS is paid from credit bought with Mobile Money (Starter GHS 20 = 200 SMS, Standard GHS 50 = 550, School GHS 100 = 1200, Bulk GHS 250 = 3200). Change prices with the `SMS_PACKS` env variable. Set `SMS_API_KEY`, `SMS_SENDER_ID` and (optional) `SMS_PROVIDER=arkesel|mnotify` to connect your SMS account. Check your SMS company's price per message so the packs keep a margin.
- **Timetables**: Class timetable and Exam timetable tabs.
- **Assignments, Homework, Quizzes, Live tests**: due dates, attempts, time limits, instant auto-marking of multiple choice / true-false / short answer, teacher can change marks, then "Release to gradebook". File uploads up to 8 MB.
- **Originality check**: compares each submission's typed text with other students' work already in the system and flags 40% (Review) and 70% (High). It is NOT Turnitin and does not search the internet.
- **Online Resources**: teachers upload slides / notes (up to 20 MB) or share links.
- **School colours**: Settings & Branding: pick colours or "pick from my logo"; the menu, buttons, report cards and receipts follow them.
- Times are stored in UTC (Ghana time). Tests: `npm test` runs all six test files.

## v3.4 - Final stage: assignments, one library, documents, university tools, security
* **Teacher Assignments:** pick a teacher, tick all their subjects and all their classes at once. Choose "Is this teacher a class teacher? Yes/No" and which class. Only the class teacher takes the daily attendance; subject teachers enter marks only. (Subject-level attendance was removed.)
* **Library (one place):** Library and E-Library are merged (tabs: E-Books, Physical Books, Physical Loans, E-Book Loans). Admin, the librarian and any teacher can upload a PDF with a subject, a longest loan period and an optional open/close date. A borrower picks a return date within that limit. While a book is on loan nobody else can borrow or read it. Books open only in an on-screen reader (pdf.js, bundled in `public/vendor/pdfjs`, Apache-2.0) with the reader's name as a watermark; there is no download, print or copy. Note: a determined person can still photograph the screen, which no website can stop.
* **Tests, quizzes, assignments:** teachers can attach a worksheet document (PDF/Word/PowerPoint/Excel/picture); students download it, do it and submit a document; the teacher opens it, marks it, enters the score and can return a marked file. Quizzes (multiple choice, true/false, short answer, essay) are auto-marked from the answer key the teacher sets. After release students open "Review my answers" (their answers, the correct answers if the teacher allows, score and comments).
* **University tools:** school type "University / tertiary": courses with credit hours and lecturers, student course registration with a credit limit, continuous assessment + exam marks per course, an editable grading scale, GPA per semester, CGPA, class of degree and a printable transcript. Only published results count.
* **Security (CIA):** sessions end on password change/reset; login throttled per address and per account; Strict-Transport-Security in production; formula-safe CSV; lecturers cannot withdraw published results; teachers cannot change marks once results are Official; uploads limited and checked; database backed up every 6 hours; startup checks Node 22+. The hidden licence-code route and the old duplicate conduct screens were removed.
* **Hosting:** see CPANEL.md (no Render needed; needs Node 22+ on the host).

## What's new in v3.5

- **Gradebook release fixed**: per-task *Release / Withdraw* and *Release all* now save immediately. Results page "Release all in class" / "Withdraw all" also save at once.
- **Curriculum-linked grading systems** (School Type page): choose a curriculum (Ghana NaCCA, Ghana SHS WAEC/WASSCE, Cambridge, Pearson Edexcel, IB, American, British, Nigerian WAEC/NECO, University, Other), then pick its grading system on the next line, with a live preview of the grade bands.
- **Modern dashboard** with KPI cards, SVG charts and role-specific quick actions.
- **AI assistant** (floating chat button). Works offline by default using a built-in guide plus live school figures. To enable a language model, set `ANTHROPIC_API_KEY` (optional `ASSISTANT_MODEL`) in the host environment only. Never put the key in files.
- **New operations & welfare modules**: School Transport, Discipline & Recognition, Sick Bay, Visitors Book, Staff Leave, Lesson Plans (with head's approval), printable Student ID Cards.
- **Installable app (PWA)**: add to home screen on phones; API calls are never cached.
- Security: sessions revoked on password change, tighter login throttling, HSTS, CSV formula guard.

Not included yet: payroll, two-factor login, per-teacher SMS spending cap.

## What's new in v3.6
- **Report workflow:** the class teacher chooses a remark for every student from a dropdown, saves as a draft, then submits and signs. The head then adds remarks, the accountant or head attaches next term's bill, and the head approves and publishes. Admin cannot sign for the teacher. Marks lock after submission.
- **Fees:** unpaid fees carry forward as arrears each term; overpayment shows as credit. The bill shows Last term arrears + This term bill = Total to pay. Opening balances can be entered for students who owed before.
- **Roles:** new Headmaster role (runs the school, no accounts, billing or backups); Bursar is shown as Bursar / Accountant. Menus, dashboard buttons and pages only show what a role can use.
- **Quiz builder:** big question and answer boxes, clear question-type selector, A-H answers with tick box, always-visible "Add alternative answer", True/False radio buttons.
- **Subscription:** Monthly GHS 500, Flat termly GHS 1,500, Per child per term GHS 8, plus a calculator (GHS 8 per child = term total).
- **Security:** two-step sign-in (authenticator app + recovery codes), account security page with sign-in history and "sign out everywhere", stronger passwords for admin/head/bursar, request rate limit, more browser security headers, optional `REQUIRE_2FA=1`.
- **Developer console** (your own account): see DEVELOPER_GUIDE.md.

## What's new in v3.7
- **Payroll:** salary per staff member, SSNIT worked out from basic pay (rates editable), income tax and other deductions typed in, monthly payroll with payslips. HR prepares, the head or admin approves (the preparer cannot approve), then it is marked paid. Staff see only their own approved payslips under My Payslips.
- **New roles:** HR Officer (staff and payroll), Nurse / Clinic Officer (sick bay only), Librarian (library only). Each sees only its own pages.
- **Certificates:** completion, good conduct, merit, leaving/transfer and testimonial, numbered with a code, printable, with a public check page at /verify.html. Certificates can be cancelled.


## What's new in v3.8
* **Many schools on one installation.** Set `MULTI_SCHOOL=1` (and `PLATFORM_HOST` / `PLATFORM_DOMAIN`). Each school has its own SQLite database, users, backups and subscription, chosen by the web address it is opened on. The developer adds, edits and suspends schools from **Schools** in the developer console; a temporary admin password is shown once. Sessions are bound to their school, so a login from one school is rejected on another.
* **Exam Officer and Transport Manager roles** with their own limited menus.
* **Per-teacher SMS limit** (Messages & SMS, admin): monthly allowance for every teacher, with optional personal overrides. Teachers see what they have left.
* **Student Documents**: a vault per student (birth certificate, transfer letter, medical papers...), PDF/PNG/JPG up to 6 MB, checked by file signature, parents see only what is shared.
* **Analytics**: class comparison, subject heat-map, term trend, gender split, top students, students needing support, fee collection, money per month.
* **Report Builder**: choose a report type, tick columns, search, sort, print or download for Excel (fixed whitelist of columns; spreadsheet-formula characters are neutralised).
* **Offline and installable app**: the portal installs to the phone's home screen. Marks and registers saved without a connection wait on the phone and are sent automatically when it is back online; lookups are wiped at login and logout. Fees, results and documents are never stored on the device.
* **Phone app store note**: a Play Store / App Store package can be made from the portal with PWABuilder or Capacitor on a computer with the store tools; it cannot be built inside this project.

## What's new in v3.9
* **Delete buttons** next to Edit wherever the school adds something: classes, subjects, students, users, payments, class and canteen charges, visitors, staff, assets, clubs, admissions, certificates, exeat, alumni, student documents, class fees. Safe by design: a class with students, a subject with marks, or a student with fee payments cannot be deleted (the portal says why and what to do instead), you cannot delete yourself or the last administrator, and finance entries must be cancelled first. Every deletion is written to the audit log.
* **Alumni** (People menu): students who graduate (Promotion & Graduation, or status set to Graduated) are saved automatically with class, year, final average and contacts. Add phone, email, work and further study; search by year or name; add older alumni by hand.
* **Class Fees** (Finance menu, right after Canteen Fees): set a fee once for a class or all classes and choose daily, weekly, monthly or termly. One button charges the period (daily fees can charge a whole range of school days, Monday to Friday). The same period is never charged twice. Payments, receipts and balances for the bursar and for parents.
* **Subscription** shows exactly three plans: Monthly GHS 500, Termly GHS 1,500, Per student per term GHS 8 (the old calculator card is removed). Pay by Mobile Money prompt or card through Paystack.
* **AI assistant**: works with or without a key. Without `ANTHROPIC_API_KEY` it answers from the built-in guide (now covering every page); with a key it uses the language model, and falls back to the guide if the AI is unreachable. **Developer Console > Test the AI** shows the exact reason if it does not connect.
* **Hardening**: clean JSON errors for bad requests, process-level error logging, a database-aware `/healthz`.

## v4.0 (modern upgrade)
New: **Transcripts** (all released terms + overall average, printable; parents see only released terms), **Alumni** transcript links, **Online Classes** (Zoom / Google Meet / Teams links, join attendance), **Counselling & Welfare** (private), **Procurement** (request → approve → order → receive, suppliers), **Governance & Documents** (policies/licences with expiry alerts, board/PTA minutes), **Parent Appointments**, **Exam Office** incidents, **School Website** (`/school.html`: about, news, online application with spam protection, application status check), **Admission letter** printing, **AI Tools** (report comments, lesson plans, quiz maker, summaries, school insights; drafts only, work without a key except the quiz maker), **Security Monitor** (failed logins by address, new-address logins, accounts without 2-step), student data export (admin), idle sign-out after 30 minutes, optional `CANONICAL_HOST` redirect.

Not built (be honest with schools): email/WhatsApp/push notifications, biometric/GPS devices, direct Zoom/Google/Teams API (links are pasted), App Store/Play Store apps (use the installable web app), automatic timetable generation, penetration testing / restore drills.
