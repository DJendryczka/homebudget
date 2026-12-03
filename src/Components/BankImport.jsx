import { useMemo, useRef, useState } from "react";
import { arrayUnion, collection, doc, getDoc, setDoc, writeBatch } from "firebase/firestore";
import { auth, db } from "../firebase";
import { useI18n } from "../i18n";
import { useExpenses } from "../useExpenses";
import { CATEGORY_KEYS } from "../categories";
import { LOCALES, formatMoney } from "../format";
import {
  decodeFile,
  firstWord,
  markDuplicates,
  parseBankCsv,
  suggestCategory,
  suggestType,
  withBankNames,
} from "../bankImport";
import { useRecurring } from "../useRecurring";
import { latePayments } from "../billsMath";
import { amountClass, signOf } from "../txType";
import "../bank-import.css";

const BATCH_SIZE = 400; // Firestore allows max 500 writes per batch

function fill(text, n) {
  return text.replace("{n}", n);
}

// Import of a bank statement (CSV): preview with suggested categories,
// duplicates unchecked, then save in batches. Changed categories are
// remembered on the home (categoryRules) for the next import.
function BankImport({ homeId, open: openProp, onOpenChange }) {
  const { lang, t } = useI18n();
  const { items } = useExpenses(homeId);
  const { recurring } = useRecurring(homeId);
  const fileRef = useRef(null);
  // Can be opened from outside (the "Check against the bank" button in the bills card)
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const setOpen = (value) => (onOpenChange ? onOpenChange(value) : setOpenState(value));
  const [rows, setRows] = useState([]);
  const [month, setMonth] = useState("all");
  const [learned, setLearned] = useState({});
  const [learnedTypes, setLearnedTypes] = useState({});
  const [fileBalance, setFileBalance] = useState(null); // balance from the file
  const [savedBalance, setSavedBalance] = useState(null); // balance already on the home
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null); // { kind: "ok" | "error" | "info", text }
  const [pending, setPending] = useState(0);

  const months = useMemo(
    () => [...new Set(rows.map((row) => row.date.slice(0, 7)))].sort((a, b) => b.localeCompare(a)),
    [rows]
  );
  const visible = month === "all" ? rows : rows.filter((row) => row.date.startsWith(month));
  const selected = visible.filter((row) => row.selected);

  const monthLabel = (key) => {
    const [year, m] = key.split("-").map(Number);
    return new Date(year, m - 1, 1).toLocaleString(LOCALES[lang], { month: "long", year: "numeric" });
  };

  const reset = () => {
    setRows([]);
    setMonth("all");
    setLearned({});
    setLearnedTypes({});
    setFileBalance(null);
    setSavedBalance(null);
    setNotice(null);
    setPending(0);
    if (fileRef.current) fileRef.current.value = "";
  };

  const readFile = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setNotice(null);
    try {
      const parsed = parseBankCsv(decodeFile(await file.arrayBuffer()));
      if (parsed.error) {
        setRows([]);
        setNotice({ kind: "error", text: t.importBadFile });
        return;
      }

      const homeSnap = await getDoc(doc(db, "homes", homeId));
      const rules = homeSnap.exists() ? homeSnap.data().categoryRules || {} : {};
      const typeRules = homeSnap.exists() ? homeSnap.data().typeRules || {} : {};
      setLearned(rules);
      setLearnedTypes(typeRules);
      // The bank's file name often carries the export day ("Kontohändelser2026-12-02_1.csv"):
      // the balance is still right on that day, and it tells how far the statement reaches
      const exported = file.name.match(/(\d{4}-\d{2}-\d{2})/)?.[1];
      const todayIso = new Date().toLocaleDateString("sv-SE");
      setFileBalance(
        parsed.latestBalance && exported && exported > parsed.latestBalance.date && exported <= todayIso
          ? { ...parsed.latestBalance, date: exported }
          : parsed.latestBalance
      );
      setSavedBalance(homeSnap.exists() ? homeSnap.data().balance || null : null);
      setPending(parsed.skippedPending);

      const suggested = parsed.rows.map((row) => ({
        ...row,
        type: suggestType(row, typeRules),
        category: suggestCategory(row, rules),
      }));
      const marked = markDuplicates(suggested, withBankNames(items, recurring));
      // A payment early this month for last month's bill the bank never showed – counted in the
      // bill's month by default ("Count in November")
      const late = latePayments(recurring, items, marked);
      const next = marked.map((row) => ({
        lateFor: late[row.importId] || null,
        lateMode: late[row.importId] ? "bill" : "bank",
        ...row,
        // A possible duplicate is by default merged into the existing transaction
        // (it gets the bank's exact amount and date) instead of being added twice
        selected: row.duplicate !== "existing",
        mode: row.duplicate === "possible" ? "merge" : "new",
        changed: false,
        changedType: false,
      }));
      setRows(next);
      // Start with the latest month – "All months" is one click away
      const latest = next.reduce((max, row) => (row.date > max ? row.date : max), "").slice(0, 7);
      setMonth(latest || "all");
      if (next.every((row) => row.duplicate === "existing")) {
        setNotice({ kind: "info", text: t.importNothing });
      }
    } catch (err) {
      console.error("Could not read bank file:", err);
      setNotice({ kind: "error", text: t.importBadFile });
    } finally {
      setBusy(false);
    }
  };

  const update = (importId, patch) => {
    setRows((current) => current.map((row) => (row.importId === importId ? { ...row, ...patch } : row)));
  };

  // A category changed by hand also applies to other rows from the same shop
  // that you haven't changed yourself.
  const changeCategory = (target, category) => {
    setRows((current) =>
      current.map((row) => {
        if (row.importId === target.importId) return { ...row, category, changed: true };
        if (row.key === target.key && !row.changed) return { ...row, category };
        return row;
      })
    );
  };

  // ⇄ – transfer between your own accounts (not counted). Also applies to other rows
  // from the same place that you haven't changed yourself.
  const toggleTransfer = (target) => {
    const makeTransfer = target.type !== "transfer";
    setRows((current) =>
      current.map((row) => {
        const type = makeTransfer ? "transfer" : row.baseType;
        if (row.importId === target.importId) return { ...row, type, changedType: true };
        if (row.key === target.key && !row.changedType && row.duplicate !== "existing") return { ...row, type };
        return row;
      })
    );
  };

  const selectVisible = (value) => {
    const ids = new Set(visible.filter((row) => row.duplicate !== "existing").map((row) => row.importId));
    setRows((current) => current.map((row) => (ids.has(row.importId) ? { ...row, selected: value } : row)));
  };

  const runImport = async () => {
    if (busy || selected.length === 0 || !auth.currentUser) return;
    setBusy(true);
    setNotice(null);
    try {
      // Names the bank uses for your bills: "Santander Consumer Bank" merged into "MG leasing"
      // teaches the bill that "santander" is its name in the bank – next time it's found by name,
      // even when the amount has changed
      const learnNames = {};
      selected.forEach((row) => {
        const entry =
          row.mode === "merge" && row.duplicateOf?.recurringId
            ? recurring.find((bill) => bill.id === row.duplicateOf.recurringId)
            : null;
        const word = firstWord(row.description);
        if (!entry || word === "" || word === firstWord(entry.description)) return;
        if ((entry.bankNames || []).includes(word) || (entry.bankNames || []).length >= 10) return;
        learnNames[entry.id] = word;
      });

      for (let start = 0; start < selected.length; start += BATCH_SIZE) {
        const batch = writeBatch(db);
        selected.slice(start, start + BATCH_SIZE).forEach((row) => {
          if (row.mode === "merge" && row.duplicateOf) {
            // Your own transaction stays (description, category, type) but gets the bank's
            // exact amount and date, and the import id so the next import recognises it
            // A late payment keeps its own date – the November bill paid on 3 December stays in
            // November – and remembers the day the bank booked it: when you marked it "paid now",
            // or when the bank booked it in another month than your entry
            const late = Boolean(row.duplicateOf.paidOn) || row.date.slice(0, 7) !== row.duplicateOf.date.slice(0, 7);
            batch.update(doc(db, "homes", homeId, "expenses", row.duplicateOf.id), {
              amount: row.amount,
              ...(late ? { bankDate: row.date } : { date: row.date }),
              importId: row.importId,
              ...(row.duplicateOf.type === "transfer" ? { direction: row.direction } : {}),
            });
            return;
          }
          const moveToBill = row.lateFor && row.lateMode === "bill";
          batch.set(doc(collection(db, "homes", homeId, "expenses")), {
            description: row.description.slice(0, 200),
            amount: row.amount,
            category: row.category,
            type: row.type,
            // A late payment counts in its bill's month; the bank's day is kept as bankDate
            date: moveToBill ? row.lateFor.due : row.date,
            ...(moveToBill ? { bankDate: row.date } : {}),
            ...(row.type === "transfer" ? { direction: row.direction } : {}),
            createdAt: new Date(),
            createdBy: auth.currentUser.uid,
            importId: row.importId,
          });
        });
        await batch.commit();
      }

      const learnBatch = writeBatch(db);
      Object.entries(learnNames).forEach(([id, word]) => {
        learnBatch.update(doc(db, "homes", homeId, "recurring", id), { bankNames: arrayUnion(word) });
      });
      if (Object.keys(learnNames).length > 0) {
        // Not worth failing the import over
        await learnBatch.commit().catch((err) => console.error("Could not save bank names:", err));
      }

      // Remember categories you changed (shop -> category) for next time
      const changes = {};
      rows
        .filter((row) => row.changed && row.key && learned[row.key] !== row.category)
        .forEach((row) => {
          changes[row.key] = row.category;
        });
      const typeChanges = {};
      rows
        .filter((row) => row.changedType && row.key)
        .forEach((row) => {
          const isTransfer = row.type === "transfer";
          if (learnedTypes[row.key] !== isTransfer) typeChanges[row.key] = isTransfer;
        });
      const update = {};
      if (Object.keys(changes).length > 0) update.categoryRules = changes;
      if (Object.keys(typeChanges).length > 0) update.typeRules = typeChanges;
      // The account balance from the file – only if it is newer than the one already saved
      if (fileBalance && (!savedBalance || fileBalance.date >= savedBalance.date)) {
        update.balance = { amount: fileBalance.amount, date: fileBalance.date, source: "import" };
      }
      if (Object.keys(update).length > 0) {
        await setDoc(doc(db, "homes", homeId), update, { merge: true });
        setLearned({ ...learned, ...changes });
        setLearnedTypes({ ...learnedTypes, ...typeChanges });
        if (update.balance) setSavedBalance(update.balance);
      }

      const done = new Set(selected.map((row) => row.importId));
      setRows((current) =>
        current.map((row) => (done.has(row.importId) ? { ...row, duplicate: "existing", selected: false } : row))
      );
      const merged = selected.filter((row) => row.mode === "merge" && row.duplicateOf).length;
      setNotice({
        kind: "ok",
        text:
          merged > 0
            ? t.importDoneMerged.replace("{n}", selected.length - merged).replace("{m}", merged)
            : fill(t.importDone, selected.length),
      });
    } catch (err) {
      console.error("Import failed:", err);
      setNotice({ kind: "error", text: t.addError });
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button type="button" className="import-open" id="bank-import" onClick={() => setOpen(true)}>
        <span aria-hidden="true">⇪</span> <span className="label-long">{t.importOpen}</span>
        <span className="label-short">{t.importOpenShort}</span>
      </button>
    );
  }

  return (
    <section className="import" id="bank-import">
      <div className="import-head">
        <div>
          <h2>{t.importTitle}</h2>
          <p>{t.importHint}</p>
        </div>
        <button
          type="button"
          className="quiet"
          onClick={() => {
            reset();
            setOpen(false);
          }}
        >
          {t.close}
        </button>
      </div>

      <label className="import-file">
        <input ref={fileRef} type="file" accept=".csv,text/csv,text/plain" onChange={readFile} disabled={busy} />
        <span>{t.chooseFile}</span>
      </label>

      {notice ? (
        <p className={`import-notice ${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>
          {notice.text}
        </p>
      ) : null}

      {rows.length > 0 ? (
        <>
          {pending > 0 ? <p className="import-meta">{fill(t.importPending, pending)}</p> : null}
          <p className="import-meta">{t.importLearn}</p>
          <p className="import-meta">⇄ = {t.transferToggle}</p>

          <div className="import-toolbar">
            <select value={month} onChange={(event) => setMonth(event.target.value)}>
              <option value="all">
                {t.importAllMonths} ({rows.length})
              </option>
              {months.map((key) => (
                <option key={key} value={key}>
                  {monthLabel(key)} ({rows.filter((row) => row.date.startsWith(key)).length})
                </option>
              ))}
            </select>
            <button type="button" className="quiet" onClick={() => selectVisible(true)}>
              {t.selectAll}
            </button>
            <button type="button" className="quiet" onClick={() => selectVisible(false)}>
              {t.selectNone}
            </button>
          </div>

          <ul className="import-list">
            {visible.map((row) => (
              <li
                key={row.importId}
                className={`${row.selected ? "" : "off"} ${row.duplicate === "existing" ? "done" : ""}`}
              >
                <input
                  type="checkbox"
                  checked={row.selected}
                  disabled={row.duplicate === "existing"}
                  aria-label={row.description}
                  onChange={(event) => update(row.importId, { selected: event.target.checked })}
                />
                <div className="import-main">
                  <strong>{row.description}</strong>
                  <span>
                    {row.date}
                    {row.duplicate === "existing" ? <em className="import-badge existing">{t.dupExisting}</em> : null}
                  </span>
                </div>
                <span className={`import-amount ${amountClass(row)}`}>
                  {signOf(row)}
                  {row.type === "transfer" ? (row.direction === "in" ? "+" : "−") : ""}
                  {formatMoney(row.amount, lang, { currency: true })}
                </span>
                <button
                  type="button"
                  className={`import-swap ${row.type === "transfer" ? "on" : ""}`}
                  aria-pressed={row.type === "transfer"}
                  title={t.transferToggle}
                  aria-label={`${t.transferToggle}: ${row.description}`}
                  disabled={row.duplicate === "existing"}
                  onClick={() => toggleTransfer(row)}
                >
                  ⇄
                </button>
                <select
                  className={row.category === "Other" ? "uncat" : ""}
                  value={row.category}
                  disabled={row.duplicate === "existing"}
                  aria-label={t.category}
                  onChange={(event) => changeCategory(row, event.target.value)}
                >
                  {CATEGORY_KEYS.map((key) => (
                    <option key={key} value={key}>
                      {t.categories[key]}
                    </option>
                  ))}
                </select>
                {row.lateFor && row.duplicate !== "existing" ? (
                  <div className="import-dup import-late">
                    <span>
                      {t.lateFor
                        .replace("{name}", row.lateFor.entry.description)
                        .replace("{month}", monthLabel(row.lateFor.monthKey))}
                    </span>
                    <select
                      value={row.lateMode}
                      aria-label={t.lateFor}
                      onChange={(event) => update(row.importId, { lateMode: event.target.value })}
                    >
                      <option value="bill">{t.countIn.replace("{month}", monthLabel(row.lateFor.monthKey))}</option>
                      <option value="bank">{t.countIn.replace("{month}", monthLabel(row.date.slice(0, 7)))}</option>
                    </select>
                  </div>
                ) : null}
                {row.duplicate === "possible" && row.duplicateOf ? (
                    <div className="import-dup">
                      <span>
                        {t.dupAlready
                          .replace("{name}", row.duplicateOf.description)
                          .replace("{amount}", formatMoney(row.duplicateOf.amount, lang, { currency: true }))
                          .replace("{date}", row.duplicateOf.date)}
                      </span>
                      <select
                        value={row.mode}
                        aria-label={t.dupPossible}
                        onChange={(event) => update(row.importId, { mode: event.target.value })}
                      >
                        <option value="merge">{t.dupMerge}</option>
                        <option value="new">{t.dupNew}</option>
                      </select>
                    </div>
                  ) : null}
              </li>
            ))}
          </ul>

          <div className="import-footer">
            <button type="button" className="primary" disabled={busy || selected.length === 0} onClick={runImport}>
              {fill(t.importSelected, selected.length)}
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}

export default BankImport;
