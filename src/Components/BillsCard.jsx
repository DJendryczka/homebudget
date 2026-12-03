import { useState } from "react";
import { arrayRemove, arrayUnion, collection, doc, updateDoc, writeBatch } from "firebase/firestore";
import { auth, db } from "../firebase";
import { useI18n } from "../i18n";
import { billStatuses } from "../billsMath";
import { LOCALES, amountForInput, formatMoney, parseAmount } from "../format";
import "../recurring.css";
import "../bills.css";

const ICONS = { paid: "✓", notInBank: "!", unpaid: "!", unknown: "?", upcoming: "◷", skipped: "–" };

// Month tab: checklist of the month's recurring bills (and income) with a status for each:
// paid / not in the bank / not paid / unknown / upcoming / skipped. "Paid" adds the transaction,
// "Check against the bank" opens the CSV import. Something you added in the app but the bank
// statement doesn't show is "not in the bank" until you pay it or mark it paid from another account.
function BillsCard({ homeId, monthKey, recurring, items, onCheckBank, balance = null }) {
  const { lang, t } = useI18n();
  const [amounts, setAmounts] = useState({});
  const [error, setError] = useState("");

  if (recurring.length === 0) return null;

  const { rows, coverage, counts } = billStatuses(recurring, items, monthKey, new Date(), balance);
  if (rows.length === 0) return null;

  const kr = (value) => formatMoney(value, lang, { currency: true });
  const shortDate = (iso) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString(LOCALES[lang], { day: "numeric", month: "short" });
  const [year, month] = monthKey.split("-").map(Number);
  const monthName = new Date(year, month - 1, 1).toLocaleString(LOCALES[lang], { month: "long" });
  const amountText = (entry) => amounts[entry.id] ?? amountForInput(entry.amount, lang);
  const open = rows.filter((row) => row.status !== "paid" && row.status !== "skipped");
  // "Mark all as paid" adds transactions – not for bills that already have your entry
  const toAdd = open.filter((row) => row.status !== "notInBank");

  const label = (row) => {
    const income = row.entry.type === "income";
    if (row.status === "paid") return income ? t.billReceived : t.billPaid;
    if (row.status === "unpaid") return income ? t.billNotReceived : t.billUnpaid;
    if (row.status === "notInBank") return t.billNotInBank;
    return { unknown: t.billUnknown, upcoming: t.billUpcoming, skipped: t.billSkipped }[row.status];
  };

  // "Paid" – adds the transaction(s) with the amount you entered, dated on the due date.
  // Not awaited, works without signal (see AddExpense).
  const markPaid = (list) => {
    if (!auth.currentUser) return;
    const values = list.map((row) => parseAmount(amountText(row.entry)));
    if (values.some((value) => value === null)) {
      setError(t.invalidAmount);
      return;
    }
    setError("");
    try {
      const batch = writeBatch(db);
      list.forEach((row, index) => {
        batch.set(doc(collection(db, "homes", homeId, "expenses")), {
          description: row.entry.description,
          amount: values[index],
          category: row.entry.category,
          type: row.entry.type,
          date: row.due,
          // The day you said it was paid – the bank booking is looked for around it
          paidOn: new Date().toLocaleDateString("sv-SE"),
          ...(row.entry.type === "transfer" ? { direction: "out" } : {}),
          createdAt: new Date(),
          createdBy: auth.currentUser.uid,
          recurringId: row.entry.id,
        });
      });
      batch.commit().catch((err) => {
        console.error("Could not mark bills as paid:", err);
        setError(t.addError);
      });
    } catch (err) {
      console.error("Could not mark bills as paid:", err);
      setError(t.addError);
    }
  };

  // Your entry is right – the money went from (or came to) another account
  const markPaidElsewhere = (item) => {
    setError("");
    updateDoc(doc(db, "homes", homeId, "expenses", item.id), { paidElsewhere: true }).catch((err) => {
      console.error("Could not update transaction:", err);
      setError(t.addError);
    });
  };

  // A late bank payment (e.g. 3 December for the November bill) – count it in the bill's month
  const moveToBillMonth = (row) => {
    setError("");
    updateDoc(doc(db, "homes", homeId, "expenses", row.match.id), {
      date: row.due,
      bankDate: row.match.bankDate || row.match.date,
    }).catch((err) => {
      console.error("Could not move transaction:", err);
      setError(t.addError);
    });
  };

  // Paid late, just now – wait for the bank to show it
  const markPaidNow = (item) => {
    setError("");
    updateDoc(doc(db, "homes", homeId, "expenses", item.id), { paidOn: new Date().toLocaleDateString("sv-SE") }).catch(
      (err) => {
        console.error("Could not update transaction:", err);
        setError(t.addError);
      }
    );
  };

  // You marked it paid (late), the bank statement doesn't reach that day yet
  const waiting = (row) =>
    row.status === "paid" && !row.bank && row.manual && row.manual.paidOn && !row.manual.paidElsewhere && Boolean(coverage);

  const source = (row) => {
    const income = row.entry.type === "income";
    if (row.bank && row.late) return `${t.billFromBank} · ${t.billLate}`;
    if (row.bank && row.bank.bankDate && row.bank.bankDate > row.bank.date)
      return `${t.billFromBank} ${shortDate(row.bank.bankDate)} · ${t.billLate}`;
    if (row.bank) return t.billFromBank;
    if (row.manual.paidElsewhere) return (income ? t.billReceivedElsewhere : t.billPaidElsewhere).toLowerCase();
    if (row.status === "paid" && row.manual.paidOn && coverage)
      return t.paidWaiting.replace("{date}", shortDate(row.manual.paidOn));
    if (row.status === "paid") return coverage ? t.billNotConfirmed : t.billAddedInApp;
    return t.billAddedInApp;
  };

  const setSkipped = (entry, skip) => {
    setError("");
    updateDoc(doc(db, "homes", homeId, "recurring", entry.id), {
      skippedMonths: skip ? arrayUnion(monthKey) : arrayRemove(monthKey),
    }).catch((err) => {
      console.error("Could not update recurring transaction:", err);
      setError(t.recurringError);
    });
  };

  const summary = [
    ["paid", t.billsPaidCount],
    ["notInBank", t.billsNotInBankCount],
    ["unpaid", t.billsUnpaidCount],
    ["unknown", t.billsUnknownCount],
    ["upcoming", t.billsUpcomingCount],
  ].filter(([status]) => counts[status] > 0);

  return (
    <div className="bills">
      <div className="due-head">
        <div>
          <h3>{t.billsTitle.replace("{month}", monthName)}</h3>
          <div className="bills-summary">
            {summary.map(([status, text]) => (
              <span key={status} className={`bill-chip ${status}`}>
                {ICONS[status]} {text.replace("{n}", counts[status])}
              </span>
            ))}
          </div>
          <p>{coverage ? t.billsCoverage.replace("{date}", shortDate(coverage)) : t.billsNoCoverage}</p>
          {counts.unknown > 0 ? <p>{t.billsUnknownHint}</p> : null}
        </div>
        <div className="bills-actions">
          {onCheckBank ? (
            <button type="button" className={counts.unknown > 0 || !coverage ? "primary" : "quiet"} onClick={onCheckBank}>
              {t.checkBank}
            </button>
          ) : null}
          {toAdd.length > 1 ? (
            <button type="button" className="quiet" onClick={() => markPaid(toAdd)}>
              {t.markAllPaid}
            </button>
          ) : null}
        </div>
      </div>

      {open.length === 0 && !rows.some(waiting) ? <p className="bills-done">✓ {t.billsAllPaid.replace("{month}", monthName)}</p> : null}

      <ul className="bills-list">
        {rows.map((row) => (
          <li key={row.entry.id} className={`bill ${row.status}${waiting(row) ? " waiting" : ""}`}>
            <span className={`bill-status ${row.status}`} title={label(row)}>
              {waiting(row) ? "◷" : ICONS[row.status]}
            </span>
            <div className="recurring-main">
              <strong>{row.entry.description}</strong>
              <span>
                {label(row)}
                {row.match ? ` · ${shortDate(row.match.date)} · ${source(row)}` : ` · ${t.billDue} ${shortDate(row.due)}`}
              </span>
              {row.status === "notInBank" ? <span className="bill-hint">{t.billNotInBankHint}</span> : null}
            </div>

            {row.status === "paid" || row.status === "notInBank" ? (
              <span className="bill-amount">{kr(row.match.amount)}</span>
            ) : row.status === "skipped" ? (
              <span className="bill-amount muted">{kr(row.entry.amount)}</span>
            ) : (
              <label className="due-amount">
                <input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  aria-label={`${t.amount}: ${row.entry.description}`}
                  value={amountText(row.entry)}
                  onChange={(event) => {
                    setAmounts({ ...amounts, [row.entry.id]: event.target.value });
                    if (error) setError("");
                  }}
                />
              </label>
            )}

            <div className="row-actions">
              {row.status === "skipped" ? (
                <button type="button" className="quiet" onClick={() => setSkipped(row.entry, false)}>
                  {t.undoSkip}
                </button>
              ) : row.status === "paid" && row.late && row.bank ? (
                <button type="button" className="quiet" onClick={() => moveToBillMonth(row)}>
                  {t.countIn.replace("{month}", monthName)}
                </button>
              ) : row.status === "notInBank" ? (
                <>
                  <button type="button" className="primary small" onClick={() => markPaidNow(row.manual)}>
                    {row.entry.type === "income" ? t.receivedNow : t.paidNow}
                  </button>
                  <button type="button" className="quiet" onClick={() => markPaidElsewhere(row.manual)}>
                    {row.entry.type === "income" ? t.billReceivedElsewhere : t.billPaidElsewhere}
                  </button>
                </>
              ) : row.status !== "paid" ? (
                <>
                  <button type="button" className="primary small" onClick={() => markPaid([row])}>
                    {row.entry.type === "income" ? t.billReceived : t.billPaid}
                  </button>
                  <button type="button" className="quiet" onClick={() => setSkipped(row.entry, true)}>
                    {t.skip}
                  </button>
                </>
              ) : null}
            </div>
          </li>
        ))}
      </ul>

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export default BillsCard;
