# HomeBudget

A household budget app for tracking income and expenses together with the people you live with.
Installable on your phone as a PWA. UI in Swedish, Polish and English.

## Features

- **Google sign-in** with manual approval: new users wait until the admin approves them
- **Shared home**: transactions and budgets belong to a home, not to a single person
- **Transactions**: income, expenses and **transfers** (⇄, money moved between your own accounts –
  not counted as income or expenses) with category and date, editing and deletion
- **Monthly budgets** per category with progress bars; "Suggest from history" fills them in from the
  average of the last 3 full months (rounded up to the nearest 100)
- **Recurring transactions** (rent, electricity, salary…) defined once in Settings, and a **bills
  checklist** per month under Month: each bill is *paid* (a matching transaction from the bank import
  or added in the app – from 10 days before the due date), *upcoming*, *not paid* (due date passed and
  the bank data covers it) or *unknown* (no bank data that far yet – "Check against the bank" opens
  the import). A bill you only added in the app is *not in the bank* once the statement covers that
  period and shows no payment – pay it, or mark it "paid from another account". "Paid" adds the
  transaction; bills can be skipped for a month.
- **Not in the bank:** after a bank import, every transaction you added yourself that the statement
  should show but doesn't is flagged in the Month list (with a banner) – not paid yet, or mark it
  "paid from another account" (cash, another account). The Översikt alert includes them too
  (this month and last month) and opens the right month.
- **How far the statement reaches:** the export day in the bank file's name
  ("Kontohändelser2026-12-02_1.csv") is saved with the balance, so a payment you added on the
  30th is checked by a file exported on the 2nd. Payments added after the last statement are
  listed in Översikt as "not checked yet" with a button to import a new file.
- **Paid late:** "Paid now" on a flagged payment saves the day you paid (`paidOn`); it waits for the
  bank (◷) instead of being flagged. The next import matches the bank booking around that day –
  any name, almost the same amount, preferring the same name, the same category and bill payments
  over card purchases – and the payment keeps its own month (the bank's day is saved as `bankDate`).
- **Late payments without your own entry:** a bill's bank payment may come up to two weeks into the
  next month (never so late that it could be next month's payment). The bills card then shows it as
  paid *late* with "Count in November"; the import recognises such rows ("Late payment for X in
  November") and counts them in the bill's month by default (the bank's day is kept as `bankDate`).
  When a bank payment is merged into your entry from another month, the entry keeps its month.
- **Bank names for bills:** a recurring bill can carry the names the bank uses for it (`bankNames`,
  e.g. "santander" for "MG leasing"). They are learned when an import merges a bank payment into a
  bill's transaction, and can be typed in Settings. With a bank name the bill is matched by name,
  so its amount may change (±25 % from 1 000 kr) and the bank may take it up to 20 days after the due day.
  Needs the updated `firestore.rules`.
- **Monthly report:** "Print report" in Month prints the selected month on one A4 page (or saves it as
  PDF from the print dialog): summary, bank balance, warnings (counted twice, not in the bank) and
  expenses per category with budget and the average of the months before. Översikt warns about
  unpaid bills this month and last month
- **Duplicate finder** (Month): payments that are in the app twice – from the bank import and
  entered by you – with "Delete mine" (keeps the bank's), "Not a duplicate", or delete all at once
- **Bank import (CSV)**: tested with ICA Banken (also recognises the usual Swedbank/Handelsbanken/SEB/Nordea
  column names). Preview with suggested categories, pending amounts skipped, already imported rows and
  possible duplicates unchecked. Categories you change are remembered per home (`categoryRules`)
- **Navigation**: tabs at the top on desktop; on phones a bottom bar (Översikt · Månad · Planera · Mer),
  "Mer" holds Settings and Admin
- **Planera tab** – everything about what's ahead:
  - *Left until next payday* and the *month forecast* (below)
  - **Savings goals** with a date: how much per month, deposits, and whether it fits in the forecast
  - **Irregular expenses** (below)
  - **Loans**: payoff comparison – as today / highest interest first / smallest debt first – with
    debt-free date, total interest and order; optional extra per month. A calculation, not advice
  - **What if**: sliders per category (from the 3-month average) → per month and per year, and how
    much sooner the loans would be paid off; can be added to the loans as extra
- **Planning** (Planera, with a summary in Översikt): *left to spend until payday* – account balance (from the bank import's
  Saldo column or entered by hand) minus recurring bills before the next payday (from the recurring
  salary or the history, moved to the Friday before on weekends and to 23 Dec at Christmas), per day;
  and a *forecast for the month* – the month so far plus what usually comes in the rest of the month
  (history) or recurring items still due, with budget warnings
- **Irregular expenses** (Settings): costs that come once or a few times a year (vehicle tax,
  insurance, inspection, tyres, Christmas…) with quick suggestions; the app works out how much to put
  aside each month to be ready by the due month (minus what is already put aside for that cycle).
  The Planning card shows the monthly total, what's left after setting it aside and what's coming up
- **Overview**: "Compared with average" – the month's expenses per category against the 3 months
  before (for the current month only up to today's date, in both); yearly totals, savings pots (Sparande, Pension, Buffertkonto), monthly chart,
  where the money goes, and a side-by-side comparison of two months
- **PWA**: add to the home screen on iPhone/Android
- **Works without signal**: the service worker keeps the app files on the device and Firestore's local
  cache keeps the data; changes made offline are saved on the device (marked with a dot) and sent
  automatically when the connection is back
- **Search and filter** in the Month tab: by description or category, optionally across all months,
  with the number of matches and their total

## Stack

React 19 · Vite · Firebase Authentication · Cloud Firestore

## Deploy

Nothing deploys automatically on push – publish from your own computer:

```bash
npm run build
firebase deploy --only hosting           # the app
firebase deploy --only firestore:rules   # security rules from firestore.rules
```

`firebase.json` sets `Cache-Control: no-cache`, so the home-screen app picks up a new
version right after a deploy.

## Getting started

```bash
npm install
npm run dev      # dev server
npm run build    # production build to dist/
npm run lint
```

The Firebase config is in `src/firebase.jsx`. The Firebase web API key is public by design –
access to data is controlled by the security rules.

## Firestore

Security rules are in [`firestore.rules`](firestore.rules).

| Collection | Contents |
|---|---|
| `accessRequests/{uid}` | Access request, `status`: `pending` / `approved` / `denied` |
| `users/{uid}` | Profile and `homeId` |
| `homes/{homeId}` | Home name, owner, `budgets` per category, learned import rules (`categoryRules`, `typeRules`), account `balance` {amount, date, source} |
| `homes/{homeId}/members/{uid}` | Members of the home |
| `homes/{homeId}/expenses/{id}` | Transactions: `type` expense / income / transfer (+ `direction` in/out), `recurringId`, `importId` |
| `homes/{homeId}/recurring/{id}` | Recurring transactions: amount, category, `day` of month, `skippedMonths` |
| `homes/{homeId}/sinking/{id}` | Irregular expenses: `amount`, `dueMonth`, `every` (3/6/12 months), `saved` + `savedFor` (cycle) |
| `homes/{homeId}/goals/{id}` | Savings goals: `target`, `saved`, `deadline` (YYYY-MM) |
| `homes/{homeId}/loans/{id}` | Loans: `balance`, `rate` (% per year), `payment` (per month) |

## Structure

```
src/
  App.jsx              login → approval → home → tabs
  categories.js        list of categories (the single source)
  totals.js            sums per type / category
  bankImport.js        CSV parsing, category rules and duplicate detection for bank imports
  history.js           averages over past months, budget suggestions, month vs average
  plan.js              payday, balance, bills before payday, safe to spend, month forecast
  sinkingMath.js       irregular expenses: next due month, monthly amount to put aside
  goalsMath.js         savings goals: months left, monthly amount
  loansMath.js         loan payoff simulation (as today / avalanche / snowball)
  usePlanData.js       planning numbers shared by Planera and Översikt
  recurringMath.js     dates and "what is still due" for recurring items (also matches imported rows)
  txType.js            expense / income / transfer helpers
  useExpenses.js       live list of transactions for a home
  useRecurring.js      live list of recurring transactions + what is due in a month
  ensureHome.js        creates a home on first login (+ migration of old data)
  i18n.jsx             translations sv / pl / en
  admin.js             admin e-mail
  base.css             base styles
  Components/
    Overview.jsx       Overview tab
    AddExpense.jsx     add form
    ExpenseList.jsx    Month tab: totals, budgets, transaction list
    BudgetBars.jsx     budget bars (shared)
    RecurringSettings.jsx  recurring transactions in Settings
    RecurringDue.jsx   "To add" card in the Month tab
    BankImport.jsx     bank statement import (CSV)
    Settings.jsx       language, home name, budgets
    AdminPanel.jsx     approving users
```

### Adding a category

1. Add the key in `src/categories.js`
2. Add a translation under `categories` in `src/i18n.jsx` (sv, pl, en)

## Installing on iPhone

Open the app in Safari → **Share** → **Add to Home Screen**.
