import { useRef, useState } from "react";
import { addDoc, collection, deleteDoc, doc, updateDoc } from "firebase/firestore";
import { auth, db } from "../firebase";
import { useI18n } from "../i18n";
import { BUDGET_KEYS } from "../categories";
import { useSinking } from "../useSinking";
import { nextDue, sinkingSummary } from "../sinkingMath";
import { LOCALES, amountForInput, formatMoney, parseAmount } from "../format";
import "../recurring.css";
import "../plan.css";

// Quick suggestions: [translation key, category, every (months), months ahead to the due date]
const PRESETS = [
  ["presetVehicleTax", "Transport", 12, null],
  ["presetCarInsurance", "Insurance", 12, null],
  ["presetHomeInsurance", "Insurance", 12, null],
  ["presetInspection", "Transport", 12, null],
  ["presetTyres", "Transport", 6, null],
  ["presetChristmas", "Gifts", 12, 12],
  ["presetHoliday", "Entertainment", 12, 7],
  ["presetDentist", "Health", 12, null],
];

function nextMonthNumber() {
  return (new Date().getMonth() + 1) % 12 + 1;
}

const EMPTY = { name: "", amount: "", category: "Insurance", dueMonth: String(nextMonthNumber()), every: "12", saved: "" };

// Settings: irregular expenses (vehicle tax, insurance, Christmas…) and how much to put aside.
function SinkingSettings({ homeId }) {
  const { lang, t } = useI18n();
  const { entries } = useSinking(homeId);
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState("");
  const formRef = useRef(null);

  const today = new Date();
  const summary = sinkingSummary(entries, today);
  const kr = (value) => formatMoney(value, lang, { decimals: 0, currency: true });
  const monthName = (month) => new Date(2026, month - 1, 1).toLocaleString(LOCALES[lang], { month: "long" });
  const dueLabel = (key) => {
    const [year, month] = key.split("-").map(Number);
    return new Date(year, month - 1, 1).toLocaleString(LOCALES[lang], { month: "short", year: "numeric" });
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

  const scrollToForm = () =>
    requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }));

  const applyPreset = ([labelKey, category, every, month]) => {
    setEditingId(null);
    setError("");
    setForm({ ...EMPTY, name: t[labelKey], category, every: String(every), dueMonth: String(month || nextMonthNumber()) });
    scrollToForm();
  };

  const startEdit = (entry) => {
    setEditingId(entry.id);
    setError("");
    setForm({
      name: entry.name,
      amount: amountForInput(entry.amount, lang),
      category: entry.category,
      dueMonth: String(entry.dueMonth),
      every: String(entry.every),
      saved: entry.saved > 0 ? amountForInput(entry.saved, lang) : "",
    });
    scrollToForm();
  };

  const save = (event) => {
    event.preventDefault();
    if (!homeId || !auth.currentUser) return;
    const amount = parseAmount(form.amount);
    const saved = form.saved.trim() === "" ? 0 : parseAmount(form.saved);
    if (!form.name.trim() || amount === null || (form.saved.trim() !== "" && saved === null)) {
      setError(t.invalidAmount);
      return;
    }

    const data = {
      name: form.name.trim(),
      amount,
      category: form.category,
      dueMonth: Number(form.dueMonth),
      every: Number(form.every),
      saved: saved || 0,
    };
    // The saved amount applies to the next due date (for the next cycle it starts from 0)
    data.savedFor = data.saved > 0 ? nextDue(data, today) : null;

    // Not awaited – works without signal too
    const write = editingId
      ? updateDoc(doc(db, "homes", homeId, "sinking", editingId), data)
      : addDoc(collection(db, "homes", homeId, "sinking"), {
          ...data,
          createdBy: auth.currentUser.uid,
          createdAt: new Date(),
        });
    write.catch((err) => {
      console.error("Could not save irregular expense:", err);
      setError(t.recurringError);
    });
    reset();
  };

  const remove = (entry) => {
    if (!window.confirm(`${t.delete}: ${entry.name}?`)) return;
    deleteDoc(doc(db, "homes", homeId, "sinking", entry.id)).catch((err) => {
      console.error("Could not delete irregular expense:", err);
      setError(t.recurringError);
    });
    if (editingId === entry.id) reset();
  };

  return (
    <div className="setting setting-wide recurring sinking">
      <label>{t.sinkingTitle}</label>
      <p className="home-label">{t.sinkingHint}</p>

      {summary.items.length === 0 ? (
        <p className="recurring-empty">{t.sinkingEmpty}</p>
      ) : (
        <>
          <div className="sinking-total">
            <span>{t.sinkingTotal}</span>
            <strong>{kr(summary.totalMonthly)}</strong>
            <small>{t.sinkingSteady.replace("{amount}", kr(summary.totalSteady))}</small>
          </div>
          <ul className="recurring-list">
            {summary.items.map((entry) => (
              <li key={entry.id} className={editingId === entry.id ? "editing" : ""}>
                <div className="recurring-main">
                  <strong>{entry.name}</strong>
                  <span>
                    {dueLabel(entry.dueKey)} · {kr(entry.amount)} · {t[`every${entry.every}`]}
                  </span>
                  {entry.saved > 0 ? (
                    <>
                      <div className="sinking-bar">
                        <span style={{ width: `${Math.round(entry.progress * 100)}%` }} />
                      </div>
                      <span>
                        {t.sinkingProgress.replace("{saved}", kr(entry.saved)).replace("{amount}", kr(entry.amount))}
                      </span>
                    </>
                  ) : null}
                </div>
                <span className="recurring-amount">{t.sinkingPerMonth.replace("{amount}", kr(entry.monthly))}</span>
                <div className="row-actions">
                  <button type="button" className="quiet" onClick={() => startEdit(entry)}>
                    {t.edit}
                  </button>
                  <button type="button" className="danger" onClick={() => remove(entry)}>
                    {t.delete}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="sinking-presets">
        <span>{t.sinkingSuggestions}</span>
        {PRESETS.filter(([labelKey]) => !entries.some((entry) => entry.name === t[labelKey])).map((preset) => (
          <button key={preset[0]} type="button" className="quiet" onClick={() => applyPreset(preset)}>
            + {t[preset[0]]}
          </button>
        ))}
      </div>

      <form className="recurring-form sinking-form" onSubmit={save} ref={formRef}>
        <input value={form.name} onChange={set("name")} placeholder={t.sinkingName} aria-label={t.sinkingName} required />
        <input
          value={form.amount}
          onChange={set("amount")}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder={t.amount}
          aria-label={t.amount}
          aria-invalid={error === t.invalidAmount}
          required
        />
        <select value={form.category} onChange={set("category")} aria-label={t.category}>
          {BUDGET_KEYS.map((key) => (
            <option key={key} value={key}>
              {t.categories[key]}
            </option>
          ))}
        </select>
        <label className="recurring-day">
          <span>{t.sinkingMonth}</span>
          <select value={form.dueMonth} onChange={set("dueMonth")}>
            {Array.from({ length: 12 }, (_, index) => (
              <option key={index + 1} value={String(index + 1)}>
                {monthName(index + 1)}
              </option>
            ))}
          </select>
        </label>
        <label className="recurring-day">
          <span>{t.sinkingEvery}</span>
          <select value={form.every} onChange={set("every")}>
            <option value="12">{t.every12}</option>
            <option value="6">{t.every6}</option>
            <option value="3">{t.every3}</option>
          </select>
        </label>
        <input
          value={form.saved}
          onChange={set("saved")}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder={t.sinkingSaved}
          aria-label={t.sinkingSaved}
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

export default SinkingSettings;
