# Festech Global - subscription pricing and how the lock works

**Only three plans are offered: Monthly GHS 500, Termly GHS 1,500, Per student per term GHS 8.** The one-time purchase of the system (agreed GHS 3,000) is invoiced separately.

**Current prices (v3.6 onward): monthly GHS 500, flat termly GHS 1,500, per child per term GHS 8. Older notes below that mention 200/600/2,400/10 are superseded.** Prices are in Ghana cedis (GHS). All of them can be changed with environment variables on the host (see README) without touching the code.

| Plan | Price | Covers | Good for |
|---|---|---|---|
| Flat monthly | GHS 500 / month | 1 month | Small and medium schools |
| Flat termly | GHS 1,500 / term | 3 months | The same school paying once a term |
| Per child, per term | GHS 8 x active students | 3 months | Costs that follow enrolment (200 children = GHS 1,600) |
| Calculator | GHS 8 per child = termly total | 3 months | Shows the school the figure before it pays |
| One-time custom build | GHS 20,000 once + GHS 2,400 / year hosting and support | Permanent licence | Large or specialised institutions that want to own the system |

Notes on the numbers
* The brief said "GHS 6000/term" for the flat plan. GHS 200 a month is GHS 600 for a three-month term, so 600 is used. If 6,000 was intended, set `PRICE_TERMLY=6000`.
* The annual flat price is the straight monthly calculation (200 x 12 = 2,400). If you want to reward annual payment, set `PRICE_ANNUAL=2000` (two months free).
* Per-student costs less than the flat termly price until a school reaches 60 students (60 x 10 = 600); above that, flat is cheaper for the school. Quote accordingly: small schools will prefer per-student, big schools flat.
* One-time figure: this is a judgement, not a market quote. Reasoning: a school that stays five years on the annual plan pays GHS 12,000; the one-time buyer also needs set-up, branding, data migration and training (roughly GHS 4,000 to 8,000 of your time), so 20,000 keeps you at least as well off as the subscription route. The yearly GHS 2,400 must cover hosting, backups and support, so you are never paying to keep a client online. Never go below five years of the annual price plus the cost of the work.

Extra costs to quote separately
* Paystack / Mobile Money transaction charges: Paystack deducts its own fee on each payment (check the current rate on your Paystack dashboard). You can pass it on automatically with `PAYSTACK_FEE_PCT` (for example 2 raises a GHS 200 price to GHS 204.08 at checkout).
* SMS and WhatsApp alerts: not included. Buy bundles from a provider and bill the school.
* Set-up and data migration from spreadsheets: one-time fee.
* Support and backups: daily automatic backups (7 days kept) and portal support are included in every plan.

How the lock works
* A new school gets a 14-day free trial (`TRIAL_DAYS` changes it).
* The administrator opens Subscription & Billing, taps **Choose plan**, enters the Mobile Money network and number, and approves the prompt on the phone with the MoMo PIN. The plan starts the moment Paystack confirms the payment and runs for the length of the plan (1 month, 3 months, 12 months).
* When the period ends the portal pauses for everyone. Only the administrator can still sign in, and only to the Subscription page. All data is kept. Paying again adds a new period after the old end date.
* Your own school: set `SUBSCRIPTION_EXEMPT=1` in that site's environment so it never locks. Never set it for a paying school.
