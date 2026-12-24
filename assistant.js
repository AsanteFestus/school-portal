'use strict';
// Built-in help assistant. Works with no outside service (a curated guide + a few safe live answers).
// If ANTHROPIC_API_KEY is set on the host, answers are written by Claude instead, still grounded in the same guide.
const KB = [
  { k: 'add student register new admission enrol enroll', r: ['admin'], a: 'Open **Students** and press **+ Add student**. To add many at once use **Import (paste CSV)**. For applicants, use **Admissions** to record, accept and enrol them.', go: [['Students', '#/students'], ['Admissions', '#/admissions']] },
  { k: 'teacher assign assignment class subject multiple', r: ['admin'], a: 'Open **Teacher Assignments** and press **+ Assign teacher**. Tick all the subjects and all the classes the teacher teaches, then choose whether the teacher is a **class teacher** (and of which class). Only class teachers take the daily attendance.', go: [['Teacher Assignments', '#/assign']] },
  { k: 'attendance register absent present class teacher', r: ['admin', 'teacher'], a: 'The daily attendance is taken by the **class teacher** under **Class Register**. Subject teachers enter marks only. Admin can take any class register.', go: [['Class Register', '#/register']] },
  { k: 'marks enter score exam class work test', r: ['teacher', 'admin'], a: 'Open **My Classes**, choose the subject and class, type the marks and press **Save marks**. Totals and grades are worked out for you.', go: [['My Classes', '#/work']] },
  { k: 'release result report card publish official parents', r: ['admin'], a: 'Open **Results**, choose the class, then press **Release all in class** (or set each student to Official). Parents and students only see the report card after release. Use **Withdraw all** to hide them again.', go: [['Results', '#/results']] },
  { k: 'release gradebook score task quiz assignment withdraw', r: ['teacher', 'admin'], a: 'Open **Gradebook**, pick the class and press **Release** under the test, quiz or assignment. Students and parents see the score only after release. **Withdraw** hides it again.', go: [['Gradebook', '#/gradebook']] },
  { k: 'grading system scale curriculum nacca waec cambridge edexcel ib american british grade', r: ['admin'], a: 'Open **School Type & Features**. Pick the **Curriculum**, then pick one of its **Grading systems** on the next line (for example NaCCA, WAEC A1-F9, Cambridge IGCSE, Edexcel 9-1, IB 1-7, American A-F). Save to apply it to marks and report cards. You can fine-tune the scale in School Settings.', go: [['School Type & Features', '#/schooltype']] },
  { k: 'fee fees payment pay receipt bursar record', r: ['admin', 'bursar'], a: 'Open **Fees & Payments**, find the student and record the payment. A receipt with the balance is printed. Set fee amounts under **Classes & Subjects** (class fee) and Fee Structure.', go: [['Fees & Payments', '#/fees']] },
  { k: 'pay fees momo mobile money child school fees online', r: ['parent'], a: 'Open **Fees** to see the balance and payment history. Pay at the school office or with the payment details the school gives you. Receipts show what you have paid and what is left.', go: [['Fees', '#/fees']] },
  { k: 'library book borrow loan read return ebook e-book', r: ['admin', 'teacher', 'student', 'parent', 'bursar'], a: 'Open **Library**. Choose a book and press **Borrow**, pick your return date, then **Read now**. A book can be read by one person at a time and is read on screen only. Teachers and admin can upload PDF books with a subject, loan period and dates.', go: [['Library', '#/library']] },
  { k: 'quiz test assignment homework task create upload worksheet document', r: ['teacher', 'admin'], a: 'Open **Tests & Assignments** and press **+ New**. Choose quiz, test or assignment, set the due date, add questions (tick the correct answer so it auto-marks) or attach a worksheet document. Students submit online; you mark, then **Release** the scores.', go: [['Tests & Assignments', '#/tasks']] },
  { k: 'submit homework assignment quiz student take do', r: ['student'], a: 'Open **Tests & Assignments**, choose the work, press **Start**, answer or upload your document and **Submit**. After your teacher releases the marks, press **Review my answers**.', go: [['Tests & Assignments', '#/tasks']] },
  { k: 'timetable class exam schedule', r: ['admin', 'teacher', 'student', 'parent'], a: 'Open **Timetable**. It has two tabs: **Class timetable** and **Exam timetable**.', go: [['Timetable', '#/timetable']] },
  { k: 'sms text message credit bulk send parents', r: ['admin'], a: 'Open **SMS & Credits**. Buy credit in cedis, write the message, preview the cost and send to a class or everyone. Failed messages are refunded to your credit.', go: [['SMS & Credits', '#/sms']] },
  { k: 'subscription plan renew trial paystack expire pay software', r: ['admin'], a: 'Open **Subscription** to see your plan and pay with Paystack (MoMo or card). Your school stays unlocked until the paid period ends.', go: [['Subscription', '#/subscription']] },
  { k: 'password reset forgot change login', r: ['admin', 'teacher', 'student', 'parent', 'bursar'], a: 'Use **Change password** at the bottom of the menu. If you forgot it, ask the school administrator to reset it (Users & Parents, then Reset). A new temporary password is given and you must change it at first login.', go: [] },
  { k: 'report card remarks conduct comment', r: ['admin', 'teacher'], a: 'Open **Report Remarks**. Pick a remark from the lists (conduct, attitude, interest, class teacher, head teacher) or choose **Type my own**.', go: [['Report Remarks', '#/conduct']] },
  { k: 'colour color logo brand theme school branding', r: ['admin'], a: 'Open **Branding**. Upload the logo and choose the school colours (or pick them from the logo). The whole portal and report cards use them.', go: [['Branding', '#/branding']] },
  { k: 'canteen food meal bill', r: ['admin', 'bursar'], a: 'Open **Canteen** to set meal prices, bill students and record payments, with a printable receipt.', go: [['Canteen', '#/canteen']] },
  { k: 'boarding house exeat leave dormitory', r: ['admin', 'teacher'], a: 'Open **Houses & Boarding** for boarders and houses, and **Exeat & Leave** for requests. Turn boarding on under School Type & Features.', go: [['School Type & Features', '#/schooltype']] },
  { k: 'university course credit gpa cgpa transcript lecturer', r: ['admin', 'teacher', 'student', 'parent'], a: 'For university schools choose the **University** school type. Then use **University: Courses & GPA** for courses, registration, results, GPA/CGPA and the printable transcript.', go: [['University', '#/uni']] },
  { k: 'backup data download export safe', r: ['admin'], a: 'Open **Backup & Audit** to download a backup file. The portal also makes an automatic backup every 6 hours. Keep a copy off the server.', go: [['Backup & Audit', '#/audit']] },
  { k: 'print report card pdf', r: ['admin', 'teacher', 'student', 'parent'], a: 'Open the report card and press **Print**. In the print window you can choose **Save as PDF**.', go: [] },
  { k: 'message inbox send chat teacher parent', r: ['admin', 'teacher', 'student', 'parent', 'bursar'], a: 'Open **Messages** to read and send messages. Parents can write to teachers and the school office.', go: [['Messages', '#/messages']] },
  { k: 'notice event announcement', r: ['admin', 'teacher', 'student', 'parent', 'bursar'], a: 'Open **Notices & Events**. Admin and teachers can post notices to everyone or a class, with an optional event date.', go: [['Notices', '#/notices']] },
  { k: 'club society join', r: ['admin', 'teacher', 'student', 'parent'], a: 'Open **Clubs** to see clubs and their patrons, and to join or manage members.', go: [['Clubs', '#/clubs']] },
  { k: 'alumni graduate graduated past former old students leaving', r: ['admin'], a: 'Open **Alumni** under People. A student who is graduated (Admissions > Promotion & Graduation, tick **Graduate instead**) is saved there automatically with the details we had. You can add their phone, email and what they do now, search, print, or add older alumni by hand.', go: [['Alumni', '#/alumni']] },
  { k: 'class fee fees daily weekly monthly termly extra classes charge', r: ['admin', 'bursar'], a: 'Open **Class Fees** (after Canteen Fees). Press **+ Add a class fee**, give it a name, amount, the class (or all classes) and how often it is charged: daily, weekly, monthly or termly. Then press **Charge now** to charge the students for a day, week, month or term. Record payments with **Pay**; a receipt is printed.', go: [['Class Fees', '#/classfees']] },
  { k: 'class fee balance pay child extra classes', r: ['parent', 'student'], a: 'Open **Class Fees** to see what has been charged for your child, what has been paid, and the balance. Pay at the school office; the receipt appears in the details.', go: [['Class Fees', '#/classfees']] },
  { k: 'delete remove cancel wrong mistake record entry', r: ['admin', 'bursar', 'teacher', 'hr'], a: 'Most lists have a red **Delete** button beside **Edit**. The portal asks you to confirm. Records the school needs for its accounts (fees paid, marks) are protected: set a student to **Left** instead of deleting, and cancel a finance entry before deleting it.', go: [] },
  { k: 'payroll salary payslip ssnit tax staff pay', r: ['admin', 'hr'], a: 'Open **Payroll** to set each staff member\'s pay, run payroll for the month and print payslips. Staff see their own under **My Payslips**.', go: [['Payroll', '#/payroll']] },
  { k: 'certificate verify transcript attendance completion', r: ['admin', 'teacher', 'student', 'parent'], a: 'Open **Certificates**. The school issues certificates with a number that anyone can check on the public verify page.', go: [['Certificates', '#/certificates']] },
  { k: 'document documents birth certificate transfer letter medical upload student file', r: ['admin', 'teacher', 'parent'], a: 'Open **Student Documents**, choose the student and press **+ Add a document** (PDF, PNG or JPG up to 6 MB). Parents only see documents the school has shared.', go: [['Student Documents', '#/docvault']] },
  { k: 'analytics chart performance compare class weak subject trend report builder export excel csv', r: ['admin', 'bursar'], a: 'Open **Analytics** for class comparisons, weak subjects and fee collection, and **Report Builder** to tick the columns you want and download for Excel.', go: [['Analytics', '#/analytics'], ['Report Builder', '#/reportbuilder']] },
  { k: 'offline internet network poor connection install app phone home screen', r: ['admin', 'teacher', 'student', 'parent', 'bursar'], a: 'You can install the portal like an app: on Android press **Install app** (or the browser menu, Add to Home screen); on iPhone press Share, then **Add to Home Screen**. Marks and registers saved without internet are sent automatically when you are back online.', go: [] },
  { k: 'hr staff leave employ', r: ['hr'], a: 'Open **Teachers & Staff** for staff records and **Payroll** for pay and payslips.', go: [['Staff', '#/staff']] },
  { k: 'transport bus route rider', r: ['transportmgr', 'admin'], a: 'Open **School Transport** to add routes and vehicles and to put students on a route.', go: [['School Transport', '#/transport']] },
  { k: 'exam officer results approve analytics', r: ['examofficer'], a: 'Open **Analytics** for class results and **Report Builder** for result and attendance lists.', go: [['Analytics', '#/analytics']] },
  { k: 'help support contact', r: ['admin', 'teacher', 'student', 'parent', 'bursar', 'hr', 'nurse', 'librarian', 'examofficer', 'transportmgr'], a: 'For help with the portal contact your school administrator. For the software itself contact Festech Global.', go: [] },
  { k: 'transcript academic history all terms cumulative official', r: ['admin', 'examofficer', 'parent', 'student'], a: 'Open **Transcripts**, choose the pupil and press **Open transcript**. It shows every released term, the average and grade, and the overall average. Press **Print transcript** to print or save as PDF. Parents and pupils only see terms the school has released.', go: [['Transcripts', '#/transcripts']] },
  { k: 'online class zoom meet teams live lesson join virtual', r: ['admin', 'teacher', 'parent', 'student'], a: 'Teachers open **Online Classes**, press **+ Schedule an online class** and paste the Zoom, Google Meet or Teams link. Pupils and parents open **Online Classes** and press **Join class**; attendance is recorded automatically.', go: [['Online Classes', '#/onlineclasses']] },
  { k: 'counselling welfare bullying report private counsellor', r: ['admin', 'teacher', 'nurse'], a: 'Open **Counselling & Welfare** and press **+ New record**. These notes are private: only the head teacher and the person who wrote them can see them.', go: [['Counselling & Welfare', '#/counselling']] },
  { k: 'purchase procurement supplier request buy order', r: ['admin', 'teacher', 'bursar', 'hr'], a: 'Open **Procurement** and press **+ Request an item**. The head approves, then the bursar marks it ordered and received. Suppliers are kept under the **Suppliers** tab.', go: [['Procurement', '#/procurement']] },
  { k: 'governance policy document licence expiry board pta meeting minutes', r: ['admin'], a: 'Open **Governance & Documents** to upload policies, licences and inspection reports with expiry reminders, and to record board or PTA meeting minutes.', go: [['Governance', '#/governance']] },
  { k: 'appointment meet teacher parent book', r: ['admin', 'teacher', 'parent'], a: 'Parents open **Meet a Teacher** and press **+ Request an appointment**. The teacher confirms or suggests another time under **Parent Appointments**.', go: [['Appointments', '#/appointments']] },
  { k: 'website public apply online application admission letter news', r: ['admin'], a: 'Open **School Website** to edit the public page, add news and open or close online applications. Share the link /school.html with parents. New applications appear in **Admissions**; for accepted pupils press **Letter** to print the admission letter.', go: [['School Website', '#/website'], ['Admissions', '#/admissions']] },
  { k: 'ai tools comment lesson plan quiz summarise insights generate', r: ['admin', 'teacher'], a: 'Open **AI Tools** to draft report comments, lesson plans, quizzes and summaries. Always read and edit the draft before using it. Quiz maker and the AI narrative need the AI key set on the host; the other tools work without it.', go: [['AI Tools', '#/aitools']] },
  { k: 'security monitor failed login suspicious two step 2fa', r: ['admin'], a: 'Open **Security Monitor** to see failed sign-ins by address, sign-ins from new addresses, and important accounts that have not turned on two-step sign-in.', go: [['Security Monitor', '#/secmon']] },
  { k: 'exam incident malpractice exam office', r: ['admin', 'examofficer'], a: 'Open **Exam Office** and press **+ Record an incident** to log malpractice, disruptions or missing scripts.', go: [['Exam Office', '#/examoffice']] },
];
const STOP = new Set('the a an is are to of in on for and how do i can my me what where when which you your it this that with at be does should'.split(' '));
const words = (t) => String(t).toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w)).map((w) => w.replace(/(ing|es|s)$/, ''));
function kbAnswer(role, text) {
  const q = words(text); if (!q.length) return null; let best = null, bs = 0;
  for (const e of KB) { if (!e.r.includes(role)) continue; const kw = [...new Set(words(e.k))]; let s = 0; for (const w of q) { if (kw.includes(w)) s += 2; else if (w.length >= 4 && kw.some((k) => k.length >= 4 && (k.startsWith(w) || w.startsWith(k)))) s += 1; } if (s > bs) { bs = s; best = e; } }
  return bs >= 2 ? best : null;
}
const SUGGEST = { admin: ['How do I add a class fee?', 'What happens when a student graduates?', 'How do I release results?', 'How do I assign a teacher to many classes?', 'How do I choose the grading system?', 'How do I buy SMS credit?'], teacher: ['How do I enter marks?', 'How do I create a quiz?', 'How do I release scores in the gradebook?', 'How do I upload a book?'], bursar: ['How do I record a payment?', 'Where is the canteen?'], parent: ['How do I see my child\'s fees?', 'How do I read a book?', 'How much do I owe?'], student: ['How do I submit an assignment?', 'How do I borrow a book?', 'Do I have unread messages?'] };

// A few answers about the signed-in person's own data. Each only uses data that person may already see.
function live(u, text, d) {
  const t = text.toLowerCase();
  if (/unread|new message|inbox/.test(t)) { const n = d.unread(u); return { a: n ? `You have **${n}** unread message${n > 1 ? 's' : ''}.` : 'You have no unread messages.', go: [['Messages', '#/messages']] }; }
  if (/(how much|what).*(owe|balance|outstanding)|fee balance|my balance/.test(t) && ['parent', 'student'].includes(u.role)) { const rows = d.fees(u); return rows.length ? { a: rows.map((r) => `**${r.name}**: balance ${r.balance} (${r.status.toLowerCase()})`).join('\n'), go: [['Fees', '#/fees']] } : { a: 'I could not find a student linked to your account.', go: [] }; }
  if (/(my|assigned).*(class|subject)/.test(t) && u.role === 'teacher') { const rows = d.classes(u); return { a: rows.length ? 'You teach: ' + rows.join('; ') + '.' : 'You are not assigned to any class yet. Ask the administrator to assign you.', go: [['My Classes', '#/work']] }; }
  if (/how many (student|teacher)/.test(t) && u.role === 'admin') { const c = d.counts(); return { a: `There are **${c.students}** active students and **${c.teachers}** teachers.`, go: [['Students', '#/students']] }; }
  return null;
}
const SYSTEM = (u, school) => `You are the in-app assistant for a school management portal${school ? ' used by ' + school : ''} made by Festech Global. The user is a ${u.role}. Help them use the portal: where to click, what a feature does, how to fix common problems. Be brief (under 120 words), friendly and practical. Only describe features in the guide below; if unsure say so and suggest asking the school administrator. Never invent student data, fees or marks, and never ask for passwords.\n\nGUIDE:\n` + KB.filter((e) => e.r.includes(u.role)).map((e) => '- ' + e.a.replace(/\*\*/g, '')).join('\n');

async function llm(u, school, history, text) {
  const key = process.env.ANTHROPIC_API_KEY; if (!key) return null;
  const msgs = [...history.slice(-6).map((m) => ({ role: m.role === 'bot' ? 'assistant' : 'user', content: String(m.text).slice(0, 500) })), { role: 'user', content: text }];
  while (msgs.length && msgs[0].role !== 'user') msgs.shift();
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(process.env.ASSISTANT_API_URL || 'https://api.anthropic.com/v1/messages', { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model: process.env.ASSISTANT_MODEL || 'claude-haiku-5-5', max_tokens: 500, system: SYSTEM(u, school), messages: msgs }) });
    if (!r.ok) { const j = await r.json().catch(() => ({})); lastError = `AI service said ${r.status}: ${(j.error && j.error.message) || 'no details'}`; console.error('assistant:', lastError); return null; }
    const j = await r.json(); const t = (j.content || []).map((c) => c.text || '').join('').trim(); lastError = t ? '' : 'AI service returned no text'; return t || null;
  } catch (e) { lastError = 'Could not reach the AI service: ' + (e && e.message); console.error('assistant:', lastError); return null; } finally { clearTimeout(to); }
}
let lastError = '';
// Generic one-shot call used by the AI tools (report comments, lesson plans, quizzes, insights, summaries).
async function complete(system, user, max = 900) {
  const key = process.env.ANTHROPIC_API_KEY; if (!key) return null;
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 30000);
  try {
    const r = await fetch(process.env.ASSISTANT_API_URL || 'https://api.anthropic.com/v1/messages', { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model: process.env.ASSISTANT_MODEL || 'claude-haiku-5-5', max_tokens: max, system, messages: [{ role: 'user', content: String(user).slice(0, 8000) }] }) });
    if (!r.ok) { const j = await r.json().catch(() => ({})); lastError = `AI service said ${r.status}: ${(j.error && j.error.message) || 'no details'}`; console.error('ai:', lastError); return null; }
    const j = await r.json(); const t = (j.content || []).map((c) => c.text || '').join('').trim(); return t || null;
  } catch (e) { lastError = 'Could not reach the AI service: ' + (e && e.message); console.error('ai:', lastError); return null; } finally { clearTimeout(to); }
}
// Used by the developer / admin "Test AI" button.
async function test() {
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, message: 'No AI key is set. The assistant still answers from the built-in guide. To switch the AI on, add ANTHROPIC_API_KEY in the host environment and restart.' };
  const r = await llm({ role: 'admin' }, '', [], 'Say OK');
  return r ? { ok: true, message: 'The AI is connected and answering.' } : { ok: false, message: lastError || 'The AI did not answer.' };
}
async function reply(u, text, history, d) {
  text = String(text || '').trim().slice(0, 500); if (!text) return { a: 'Type your question and I will help.', go: [] };
  const l = live(u, text, d); if (l) return { ...l, source: 'live' };
  const hit = kbAnswer(u.role, text), ai = await llm(u, d.school(), history || [], text);
  if (ai) return { a: ai, go: hit ? hit.go : [], source: 'ai' };
  if (hit) return { a: hit.a, go: hit.go, source: 'guide' };
  return { a: 'I am not sure about that one. Try asking in other words, for example "how do I release results?" or "how do I borrow a book?". You can also ask your school administrator.', go: [], suggest: SUGGEST[u.role] || [], source: 'none' };
}
module.exports = { reply, SUGGEST, KB, test, complete, lastError: () => lastError };
