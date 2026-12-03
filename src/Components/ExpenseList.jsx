import { useCallback, useEffect, useState } from "react";
import { deleteDoc, doc, updateDoc } from "firebase/firestore";
import { db } from "../firebase";
import { useI18n } from "../i18n";
import { useExpenses } from "../useExpenses";
import { CATEGORY_KEYS } from "../categories";
import { spentByCategory, sumByType } from "../totals";
import { LOCALES, amountForInput, formatMoney, parseAmount } from "../format";
import BudgetBars from "./BudgetBars";
import TypeOptions from "./TypeOptions";
import { amountClass, signOf, typeLabel } from "../txType";
import BillsCard from "./BillsCard";
import DuplicateFinder from "./DuplicateFinder";
import MonthReport, { PRINT_REPORT_EVENT } from "./MonthReport";
import { notInBank, withBankNames } from "../bankImport";
import { useHomeDoc } from "../useHomeDoc";
import { useRecurring } from "../useRecurring";
import "./../edit-row.css";
import "../budget-ui.css";
import "../tx-list.css";

function currentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function EditRow({ exp, onCancel, onSave }) {
  const { lang, t } = useI18n();
  const [description, setDescription] = useState(exp.description);
  const [amount, setAmount] = useState(amountForInput(exp.amount, lang));
  const [category, setCategory] = useState(exp.category);
  const [type, setType] = useState(exp.type);
  const [date, setDate] = useState(exp.date);
  const [invalid, setInvalid] = useState(false);
  const options = CATEGORY_KEYS.includes(category) ? CATEGORY_KEYS : [category, ...CATEGORY_KEYS];

  const save = () => {
    const value = parseAmount(amount);
    if (value === null || !description.trim() || !date) {
      setInvalid(true);
      return;
    }
    const next = { description: description.trim(), amount: value, category, type, date };
    // When it becomes a transfer: keep the direction (an expense went "out", income came "in")
    if (type === "transfer") next.direction = exp.direction || (exp.type === "income" ? "in" : "out");
    onSave(next);
  };

  return (
    <tr className="edit-row">
      <td className="c-date">
        <input type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
      </td>
      <td className="c-desc">
        <input value={description} onChange={(event) => setDescription(event.target.value)} required />
      </td>
      <td className="c-cat">
        <select value={category} onChange={(event) => setCategory(event.target.value)}>
          {options.map((key) => (
            <option key={key} value={key}>
              {t.categories[key] || key}
            </option>
          ))}
        </select>
      </td>
      <td className="c-type">
        <select value={type} onChange={(event) => setType(event.target.value)}>
          <TypeOptions t={t} />
        </select>
      </td>
      <td className="c-amount">
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={amount}
          aria-invalid={invalid}
          onChange={(event) => {
            setAmount(event.target.value);
            setInvalid(false);
          }}
          required
        />
      </td>
      <td className="c-actions">
        {invalid ? <span className="form-error">{t.invalidAmount}</span> : null}
        <div className="row-actions">
          <button className="quiet" type="button" onClick={save}>
            {t.save}
          </button>
          <button className="danger" type="button" onClick={onCancel}>
            {t.cancel}
          </button>
        </div>
      </td>
    </tr>
  );
}

function ExpenseList({ homeId, budgets = {}, onCheckBank, initialMonth }) {
  // The saved balance tells how far the last bank statement reaches
  const home = useHomeDoc(homeId);
  const { lang, t } = useI18n();
  const { items } = useExpenses(homeId);
  const { recurring } = useRecurring(homeId);
  const [selectedMonth, setSelectedMonth] = useState(initialMonth || currentMonth);
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filterCategory, setFilterCategory] = useState("all");
  const [allMonths, setAllMonths] = useState(false);
  const [printing, setPrinting] = useState(false);
  const stopPrinting = useCallback(() => setPrinting(false), []);
  // "Print report" sits next to the bank import (in App) – it asks for the month shown here
  useEffect(() => {
    const print = () => setPrinting(true);
    window.addEventListener(PRINT_REPORT_EVENT, print);
    return () => window.removeEventListener(PRINT_REPORT_EVENT, print);
  }, []);

  const grouped = items.reduce((groups, item) => {
    if (!groups[item.monthKey]) groups[item.monthKey] = [];
    groups[item.monthKey].push(item);
    return groups;
  }, {});

  const monthOptions = [...new Set([...Object.keys(grouped), selectedMonth])].sort((a, b) => b.localeCompare(a));
  const currentExpenses = grouped[selectedMonth] || [];
  const totalIncome = sumByType(currentExpenses, "income");
  const totalExpense = sumByType(currentExpenses, "expense");
  const balance = totalIncome - totalExpense;
  const totalTransfers = sumByType(currentExpenses, "transfer");
  const money = (value) => formatMoney(value, lang, { currency: true });
  // Your own entries the bank statement doesn't show (not paid yet?)
  const missing = notInBank(withBankNames(items, recurring), home?.balance);
  // All of them (the statement only covers recent weeks), newest first – click one to open its month
  const missingAll = items.filter((item) => missing.has(item.id));
  const shortDate = (iso) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString(LOCALES[lang], { day: "numeric", month: "short" });

  // Search and filter – only affect the list; the tiles and budgets show the whole month
  const filtering = query.trim() !== "" || filterCategory !== "all" || allMonths;
  const source = allMonths ? items : currentExpenses;
  const needle = query.trim().toLowerCase();
  const shown = filtering
    ? source.filter((item) => {
        if (filterCategory !== "all" && item.category !== filterCategory) return false;
        if (!needle) return true;
        const categoryName = (t.categories[item.category] || item.category).toLowerCase();
        return item.description.toLowerCase().includes(needle) || categoryName.includes(needle);
      })
    : currentExpenses;
  const shownExpense = sumByType(shown, "expense");
  const shownIncome = sumByType(shown, "income");
  const categoryOptions = CATEGORY_KEYS.filter((key) => source.some((item) => item.category === key));
  const clearFilter = () => {
    setQuery("");
    setFilterCategory("all");
    setAllMonths(false);
  };

  // Changes are not awaited: they are applied on the device at once and sent
  // to the server when there's a connection (also without signal).
  const handleDelete = (id) => {
    if (!homeId || !window.confirm(t.deleteConfirm)) return;
    setError("");
    deleteDoc(doc(db, "homes", homeId, "expenses", id)).catch((err) => {
      console.error("Delete failed:", err);
      setError(t.deleteError);
    });
  };

  // Paid late, just now – wait for the bank to show it
  const markPaidNow = (id) => {
    if (!homeId) return;
    setError("");
    updateDoc(doc(db, "homes", homeId, "expenses", id), { paidOn: new Date().toLocaleDateString("sv-SE") }).catch(
      (err) => {
        console.error("Update failed:", err);
        setError(t.updateError);
      }
    );
  };

  // The entry is right – it went from another account or in cash
  const markPaidElsewhere = (id) => {
    if (!homeId) return;
    setError("");
    updateDoc(doc(db, "homes", homeId, "expenses", id), { paidElsewhere: true }).catch((err) => {
      console.error("Update failed:", err);
      setError(t.updateError);
    });
  };

  const handleSave = (id, next) => {
    if (!homeId) return;
    setError("");
    setEditingId(null);
    updateDoc(doc(db, "homes", homeId, "expenses", id), next).catch((err) => {
      console.error("Update failed:", err);
      setError(t.updateError);
    });
  };

  return (
    <section className="panel">
      <DuplicateFinder homeId={homeId} items={withBankNames(items, recurring)} />

      <BillsCard
        homeId={homeId}
        monthKey={selectedMonth}
        recurring={recurring}
        items={items}
        onCheckBank={onCheckBank}
        balance={home?.balance}
      />

      {missingAll.length > 0 ? (
        <div className="not-in-bank" role="status">
          <strong>! {t.notInBankBanner}</strong>
          <div className="not-in-bank-list">
            {missingAll.map((item) => (
              <button
                key={item.id}
                type="button"
                className={item.monthKey === selectedMonth ? "active" : ""}
                onClick={() => setSelectedMonth(item.monthKey)}
              >
                {item.description} · {shortDate(item.date)} · {money(item.amount)}
              </button>
            ))}
          </div>
          <span>{t.notInBankBannerHint}</span>
        </div>
      ) : null}

      <div className="totals">
        <div className="total total-in">
          <span>{t.income}</span>
          <strong>{money(totalIncome)}</strong>
        </div>
        <div className="total total-out">
          <span>{t.expenses}</span>
          <strong>{money(totalExpense)}</strong>
        </div>
        <div className={`total ${balance >= 0 ? "total-ok" : "total-bad"}`}>
          <span>{t.balance}</span>
          <strong>{money(balance)}</strong>
        </div>
      </div>

      {totalTransfers > 0 ? (
        <p className="transfers-note">⇄ {t.transfersNote.replace("{amount}", money(totalTransfers))}</p>
      ) : null}

      <BudgetBars budgets={budgets} spent={spentByCategory(currentExpenses)} />

      <label className="month">
        {t.month}
        <select value={selectedMonth} onChange={(event) => setSelectedMonth(event.target.value)}>
          {monthOptions.map((month) => (
            <option key={month} value={month}>
              {month}
            </option>
          ))}
        </select>
      </label>

      {printing ? (
        <MonthReport
          items={items}
          monthKey={selectedMonth}
          budgets={budgets}
          recurring={recurring}
          home={home}
          onDone={stopPrinting}
        />
      ) : null}

      <div className="tx-filter">
        <input
          type="search"
          value={query}
          placeholder={t.searchPlaceholder}
          aria-label={t.searchPlaceholder}
          onChange={(event) => setQuery(event.target.value)}
        />
        <select
          value={filterCategory}
          aria-label={t.category}
          onChange={(event) => setFilterCategory(event.target.value)}
        >
          <option value="all">{t.allCategories}</option>
          {categoryOptions.map((key) => (
            <option key={key} value={key}>
              {t.categories[key] || key}
            </option>
          ))}
        </select>
        <label className="tx-filter-all">
          <input type="checkbox" checked={allMonths} onChange={(event) => setAllMonths(event.target.checked)} />
          {t.allMonths}
        </label>
      </div>

      {filtering ? (
        <div className="tx-filter-summary" role="status">
          <span>{shown.length === 1 ? t.matchOne : t.matches.replace("{n}", shown.length)}</span>
          {shownExpense > 0 ? <strong className="money-out">−{money(shownExpense)}</strong> : null}
          {shownIncome > 0 ? <strong className="money-in">+{money(shownIncome)}</strong> : null}
          <button type="button" className="quiet" onClick={clearFilter}>
            {t.clearFilter}
          </button>
        </div>
      ) : null}

      {error ? (
        <p className="form-error list-error" role="alert">
          {error}
        </p>
      ) : null}

      {shown.length > 0 ? (
        <table className="sheet tx-list">
          <thead>
            <tr>
              <th>{t.date}</th>
              <th>{t.description}</th>
              <th>{t.category}</th>
              <th>{t.type}</th>
              <th>{t.amount}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((exp) =>
              editingId === exp.id ? (
                <EditRow
                  key={exp.id}
                  exp={exp}
                  onCancel={() => setEditingId(null)}
                  onSave={(next) => handleSave(exp.id, next)}
                />
              ) : (
                <tr key={exp.id} className={missing.has(exp.id) ? "tx-missing" : undefined}>
                  <td className="c-date">{exp.date}</td>
                  <td className="c-desc">
                    {exp.description}
                    {exp.pending ? (
                      <span className="pending-sync" title={t.pendingSync} aria-label={t.pendingSync} />
                    ) : null}
                    {missing.has(exp.id) ? (
                      <span className="tx-flag">
                        <span className="tx-flag-label">! {t.billNotInBank}</span>
                        <button type="button" className="link-button" onClick={() => markPaidNow(exp.id)}>
                          {exp.type === "income" ? t.receivedNow : t.paidNow}
                        </button>
                        <button type="button" className="link-button" onClick={() => markPaidElsewhere(exp.id)}>
                          {exp.type === "income" ? t.billReceivedElsewhere : t.billPaidElsewhere}
                        </button>
                      </span>
                    ) : !exp.importId && exp.paidOn && !exp.paidElsewhere ? (
                      <span className="tx-flag">
                        <span className="tx-flag-wait">◷ {t.paidWaiting.replace("{date}", shortDate(exp.paidOn))}</span>
                      </span>
                    ) : null}
                  </td>
                  <td className="c-cat">{t.categories[exp.category] || exp.category}</td>
                  <td className="c-type">
                    <span className={`tag tag-${exp.type === "income" ? "in" : exp.type === "transfer" ? "transfer" : "out"}`}>
                      {typeLabel(exp.type, t)}
                    </span>
                  </td>
                  <td className={`c-amount ${amountClass(exp)}`}>
                    {signOf(exp)}
                    {money(exp.amount)}
                  </td>
                  <td className="c-actions">
                    <div className="row-actions">
                      <button className="quiet" type="button" onClick={() => setEditingId(exp.id)}>
                        {t.edit}
                      </button>
                      <button className="danger" type="button" onClick={() => handleDelete(exp.id)}>
                        {t.delete}
                      </button>
                    </div>
                  </td>
                </tr>
              )
            )}
          </tbody>
        </table>
      ) : (
        <p className="empty">{filtering ? t.noMatches : `${t.empty} ${selectedMonth}.`}</p>
      )}
    </section>
  );
}

export default ExpenseList;
