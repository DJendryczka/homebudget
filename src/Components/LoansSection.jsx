import { useEffect, useRef, useState } from "react";
import { addDoc, collection, deleteDoc, doc, updateDoc } from "firebase/firestore";
import { auth, db } from "../firebase";
import { useI18n } from "../i18n";
import { compareStrategies, monthFromNow, notCovered } from "../loansMath";
import { LOCALES, amountForInput, formatMoney, parseAmount } from "../format";
import "../recurring.css";
import "../plan.css";

// Interest rate in %: 0 is allowed (e.g. an interest-free instalment plan), max 100
function parseRate(text) {
  const clean = String(text).replace(/\s|%/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,3})?$/.test(clean)) return null;
  const value = Number(clean);
  return value <= 100 ? value : null;
}

const EMPTY = { name: "", balance: "", rate: "", payment: "" };

// Planera: loans and a comparison of payoff strategies.
// extra / onExtra: extra payment per month (shared with "What if")
function LoansSection({ homeId, loans, extra, onExtra }) {
  const { lang, t } = useI18n();
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState("");
  const formRef = useRef(null);
  // The extra field has its own text (so "1500," can be typed); it follows
  // when "What if" sets a new extra amount
  const [extraText, setExtraText] = useState(extra > 0 ? amountForInput(extra, lang) : "");
  useEffect(() => {
    const typed = extraText.trim() === "" ? 0 : parseAmount(extraText);
    if (typed !== extra) setExtraText(extra > 0 ? amountForInput(extra, lang) : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extra]);

  const kr = (value) => formatMoney(value, lang, { decimals: 0, currency: true });
  const monthLabel = (n) => {
    const [year, month] = monthFromNow(n).split("-").map(Number);
    return new Date(year, month - 1, 1).toLocaleString(LOCALES[lang], { month: "short", year: "numeric" });
  };
  const duration = (months) => {
    const years = Math.floor(months / 12);
    const rest = months % 12;
    return [years > 0 ? `${years} ${t.yearsShort}` : "", rest > 0 ? `${rest} ${t.monthsShort}` : ""].filter(Boolean).join(" ");
  };

  const set = (key) => (event) => {
    setForm({ ...form, [key]: event.target.value });
    if (error) setError("");
  };

  const reset = () => {
    setForm(EMPTY);
    setEditingId(null);
    setError("");
  };

  const fail = (err) => {
    console.error("Could not save loan:", err);
    setError(t.recurringError);
  };

  const startEdit = (loan) => {
    setEditingId(loan.id);
    setError("");
    setForm({
      name: loan.name,
      balance: amountForInput(loan.balance, lang),
      rate: amountForInput(loan.rate, lang),
      payment: amountForInput(loan.payment, lang),
    });
    requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }));
  };

  const save = (event) => {
    event.preventDefault();
    if (!homeId || !auth.currentUser) return;
    const balance = parseAmount(form.balance);
    const rate = parseRate(form.rate);
    const payment = parseAmount(form.payment);
    if (!form.name.trim() || balance === null || rate === null || payment === null) {
      setError(t.loanInvalid);
      return;
    }
    const data = { name: form.name.trim(), balance, rate, payment };
    (editingId
      ? updateDoc(doc(db, "homes", homeId, "loans", editingId), data)
      : addDoc(collection(db, "homes", homeId, "loans"), { ...data, createdBy: auth.currentUser.uid, createdAt: new Date() })
    ).catch(fail);
    reset();
  };

  const remove = (loan) => {
    if (!window.confirm(`${t.delete}: ${loan.name}?`)) return;
    deleteDoc(doc(db, "homes", homeId, "loans", loan.id)).catch(fail);
    if (editingId === loan.id) reset();
  };

  const result = loans.length > 0 ? compareStrategies(loans, extra) : null;
  const uncovered = notCovered(loans);
  const totalDebt = loans.reduce((sum, loan) => sum + loan.balance, 0);
  const totalPayment = loans.reduce((sum, loan) => sum + loan.payment, 0);
  const columns = [
    ["current", t.loanCurrent, t.loanCurrentHint],
    ["avalanche", t.loanAvalanche, t.loanAvalancheHint],
    ["snowball", t.loanSnowball, t.loanSnowballHint],
  ];
  const bestInterest = result ? Math.min(result.avalanche.totalInterest, result.snowball.totalInterest) : 0;

  return (
    <div className="setting setting-wide recurring loans">
      <label>{t.loansTitle}</label>
      <p className="home-label">{t.loansHint}</p>

      {loans.length === 0 ? (
        <p className="recurring-empty">{t.loansEmpty}</p>
      ) : (
        <>
          <div className="sinking-total">
            <span>{t.loansTotal}</span>
            <strong>{kr(totalDebt)}</strong>
            <small>{t.loansPaying.replace("{amount}", kr(totalPayment))}</small>
          </div>

          <ul className="recurring-list">
            {loans.map((loan) => (
              <li key={loan.id} className={editingId === loan.id ? "editing" : ""}>
                <div className="recurring-main">
                  <strong>{loan.name}</strong>
                  <span>
                    {formatMoney(loan.rate, lang, { decimals: loan.rate % 1 === 0 ? 0 : 2 })} % ·{" "}
                    {t.sinkingPerMonth.replace("{amount}", kr(loan.payment))}
                  </span>
                </div>
                <span className="recurring-amount">{kr(loan.balance)}</span>
                <div className="row-actions">
                  <button type="button" className="quiet" onClick={() => startEdit(loan)}>
                    {t.edit}
                  </button>
                  <button type="button" className="danger" onClick={() => remove(loan)}>
                    {t.delete}
                  </button>
                </div>
              </li>
            ))}
          </ul>

          {uncovered.length > 0 ? (
            <p className="plan-warnings-text">⚠ {t.loanNotCovered.replace("{names}", uncovered.map((l) => l.name).join(", "))}</p>
          ) : null}

          <label className="loan-extra">
            <span>{t.loanExtra}</span>
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={extraText}
              placeholder="0"
              onChange={(event) => {
                setExtraText(event.target.value);
                const text = event.target.value.trim();
                const value = text === "" ? 0 : parseAmount(text);
                if (value !== null) onExtra(value);
              }}
            />
            <small>{t.loanExtraHint}</small>
          </label>

          <div className="loan-compare">
            {columns.map(([key, title, hint]) => {
              const run = result[key];
              const best = key !== "current" && Math.abs(run.totalInterest - bestInterest) < 1 && !run.never;
              return (
                <div key={key} className={`loan-col ${best ? "best" : ""}`}>
                  <strong>{title}</strong>
                  <small>{hint}</small>
                  {run.never ? (
                    <p className="loan-never">{t.loanNever}</p>
                  ) : (
                    <>
                      <span className="plan-label">{t.loanDebtFree}</span>
                      <span className="loan-big">{monthLabel(run.months)}</span>
                      <small>{duration(run.months)}</small>
                      <span className="plan-label">{t.loanInterest}</span>
                      <span>{kr(run.totalInterest)}</span>
                      {key !== "current" && result.current.totalInterest - run.totalInterest >= 1 ? (
                        <small className="money-in">
                          {t.loanSaves.replace("{amount}", kr(result.current.totalInterest - run.totalInterest))}
                        </small>
                      ) : null}
                      <ol>
                        {run.order.map((step) => (
                          <li key={step.id}>
                            {step.name} <small>{monthLabel(step.month)}</small>
                          </li>
                        ))}
                      </ol>
                    </>
                  )}
                </div>
              );
            })}
          </div>
          <p className="plan-foot">{t.loanDisclaimer}</p>
        </>
      )}

      <form className="recurring-form loan-form" onSubmit={save} ref={formRef}>
        <input value={form.name} onChange={set("name")} placeholder={t.loanName} aria-label={t.loanName} required />
        <input
          value={form.balance}
          onChange={set("balance")}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder={t.loanBalance}
          aria-label={t.loanBalance}
          required
        />
        <input
          value={form.rate}
          onChange={set("rate")}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder={t.loanRate}
          aria-label={t.loanRate}
          required
        />
        <input
          value={form.payment}
          onChange={set("payment")}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder={t.loanPayment}
          aria-label={t.loanPayment}
          required
        />
        <div className="recurring-buttons">
          <button type="submit" className="primary">
            {editingId ? t.save : t.add}
          </button>
          {editingId ? (
            <button type="button" className="quiet" onClick={reset}>
              {t.cancel}
            </button>
          ) : null}
        </div>
      </form>

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export default LoansSection;
