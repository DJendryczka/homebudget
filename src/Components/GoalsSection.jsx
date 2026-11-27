import { useRef, useState } from "react";
import { addDoc, collection, deleteDoc, doc, updateDoc } from "firebase/firestore";
import { auth, db } from "../firebase";
import { useI18n } from "../i18n";
import { useGoals } from "../useGoals";
import { goalsSummary } from "../goalsMath";
import { LOCALES, amountForInput, formatMoney, parseAmount } from "../format";
import "../recurring.css";
import "../plan.css";

function defaultDeadline() {
  const date = new Date();
  date.setMonth(date.getMonth() + 6);
  return { month: String(date.getMonth() + 1), year: String(date.getFullYear()) };
}

function emptyForm() {
  const { month, year } = defaultDeadline();
  return { name: "", target: "", saved: "", month, year };
}

// Planera: savings goals with a date – how much per month, and whether it fits in the forecast.
// available = what the month's forecast leaves after irregular expenses (null = no forecast yet)
function GoalsSection({ homeId, available }) {
  const { lang, t } = useI18n();
  const { goals } = useGoals(homeId);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [depositFor, setDepositFor] = useState(null);
  const [deposit, setDeposit] = useState("");
  const [error, setError] = useState("");
  const formRef = useRef(null);

  const summary = goalsSummary(goals);
  const kr = (value) => formatMoney(value, lang, { decimals: 0, currency: true });
  const deadlineLabel = (key) => {
    const [year, month] = key.split("-").map(Number);
    return new Date(year, month - 1, 1).toLocaleString(LOCALES[lang], { month: "long", year: "numeric" });
  };
  const thisYear = new Date().getFullYear();

  const set = (key) => (event) => {
    setForm({ ...form, [key]: event.target.value });
    if (error) setError("");
  };

  const reset = () => {
    setForm(emptyForm());
    setEditingId(null);
    setError("");
  };

  const fail = (err) => {
    console.error("Could not save savings goal:", err);
    setError(t.recurringError);
  };

  const startEdit = (goal) => {
    const [year, month] = goal.deadline.split("-");
    setEditingId(goal.id);
    setError("");
    setForm({
      name: goal.name,
      target: amountForInput(goal.target, lang),
      saved: goal.saved > 0 ? amountForInput(goal.saved, lang) : "",
      month: String(Number(month)),
      year,
    });
    requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }));
  };

  const save = (event) => {
    event.preventDefault();
    if (!homeId || !auth.currentUser) return;
    const target = parseAmount(form.target);
    const saved = form.saved.trim() === "" ? 0 : parseAmount(form.saved);
    if (!form.name.trim() || target === null || saved === null) {
      setError(t.invalidAmount);
      return;
    }
    const data = {
      name: form.name.trim(),
      target,
      saved,
      deadline: `${form.year}-${String(form.month).padStart(2, "0")}`,
    };
    // Not awaited – works without signal too
    (editingId
      ? updateDoc(doc(db, "homes", homeId, "goals", editingId), data)
      : addDoc(collection(db, "homes", homeId, "goals"), { ...data, createdBy: auth.currentUser.uid, createdAt: new Date() })
    ).catch(fail);
    reset();
  };

  const addDeposit = (goal) => {
    const value = parseAmount(deposit);
    if (value === null) {
      setError(t.invalidAmount);
      return;
    }
    updateDoc(doc(db, "homes", homeId, "goals", goal.id), { saved: goal.saved + value }).catch(fail);
    setDepositFor(null);
    setDeposit("");
    setError("");
  };

  const remove = (goal) => {
    if (!window.confirm(`${t.delete}: ${goal.name}?`)) return;
    deleteDoc(doc(db, "homes", homeId, "goals", goal.id)).catch(fail);
    if (editingId === goal.id) reset();
  };

  const fits = available === null || summary.totalMonthly <= available;

  return (
    <div className="setting setting-wide recurring goals">
      <label>{t.goalsTitle}</label>
      <p className="home-label">{t.goalsHint}</p>

      {summary.items.length === 0 ? (
        <p className="recurring-empty">{t.goalsEmpty}</p>
      ) : (
        <>
          {summary.totalMonthly > 0 ? (
            <div className={`sinking-total ${fits ? "" : "goals-short"}`}>
              <span>{t.goalsNeed}</span>
              <strong>{kr(summary.totalMonthly)}</strong>
              {available !== null ? (
                <small>{(fits ? t.goalsFit : t.goalsShort).replace("{left}", kr(Math.max(0, available)))}</small>
              ) : null}
            </div>
          ) : null}

          <ul className="recurring-list">
            {summary.items.map((goal) => (
              <li key={goal.id} className={editingId === goal.id ? "editing" : ""}>
                <div className="recurring-main">
                  <strong>{goal.name}</strong>
                  <span>
                    {kr(goal.target)} · {t.goalBy} {deadlineLabel(goal.deadline)}
                  </span>
                  <div className="sinking-bar">
                    <span style={{ width: `${Math.round(goal.progress * 100)}%` }} />
                  </div>
                  <span>
                    {goal.done
                      ? t.goalDone
                      : goal.overdue
                        ? t.goalOverdue.replace("{amount}", kr(goal.remaining))
                        : t.sinkingProgress.replace("{saved}", kr(goal.saved)).replace("{amount}", kr(goal.target))}
                  </span>
                  {depositFor === goal.id ? (
                    <form
                      className="goal-deposit"
                      onSubmit={(event) => {
                        event.preventDefault();
                        addDeposit(goal);
                      }}
                    >
                      <input
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        autoFocus
                        placeholder={t.amount}
                        aria-label={t.goalDeposit}
                        value={deposit}
                        onChange={(event) => setDeposit(event.target.value)}
                      />
                      <button type="submit" className="primary small">
                        {t.add}
                      </button>
                      <button type="button" className="quiet" onClick={() => setDepositFor(null)}>
                        {t.cancel}
                      </button>
                    </form>
                  ) : null}
                </div>
                <span className="recurring-amount">
                  {goal.done ? "✓" : t.goalPerMonth.replace("{amount}", kr(goal.monthly)).replace("{months}", goal.months)}
                </span>
                <div className="row-actions">
                  {!goal.done ? (
                    <button
                      type="button"
                      className="quiet"
                      onClick={() => {
                        setDepositFor(goal.id);
                        setDeposit("");
                      }}
                    >
                      + {t.goalDeposit}
                    </button>
                  ) : null}
                  <button type="button" className="quiet" onClick={() => startEdit(goal)}>
                    {t.edit}
                  </button>
                  <button type="button" className="danger" onClick={() => remove(goal)}>
                    {t.delete}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <form className="recurring-form goal-form" onSubmit={save} ref={formRef}>
        <input value={form.name} onChange={set("name")} placeholder={t.goalName} aria-label={t.goalName} required />
        <input
          value={form.target}
          onChange={set("target")}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder={t.amount}
          aria-label={t.amount}
          aria-invalid={error === t.invalidAmount}
          required
        />
        <label className="recurring-day">
          <span>{t.goalDeadline}</span>
          <select value={form.month} onChange={set("month")}>
            {Array.from({ length: 12 }, (_, index) => (
              <option key={index + 1} value={String(index + 1)}>
                {new Date(2026, index, 1).toLocaleString(LOCALES[lang], { month: "long" })}
              </option>
            ))}
          </select>
        </label>
        <label className="recurring-day">
          <span>&nbsp;</span>
          <select value={form.year} onChange={set("year")} aria-label={t.goalDeadline}>
            {Array.from({ length: 8 }, (_, index) => thisYear + index).map((year) => (
              <option key={year} value={String(year)}>
                {year}
              </option>
            ))}
          </select>
        </label>
        <input
          value={form.saved}
          onChange={set("saved")}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder={t.goalSaved}
          aria-label={t.goalSaved}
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

export default GoalsSection;
