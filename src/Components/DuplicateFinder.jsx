import { useState } from "react";
import { doc, deleteDoc, updateDoc, writeBatch } from "firebase/firestore";
import { db } from "../firebase";
import { useI18n } from "../i18n";
import { findDuplicatePairs } from "../bankImport";
import { formatMoney } from "../format";
import "../bank-import.css";

// Month tab: payments that are in the app twice – once from the bank import and once
// entered by you (e.g. entered by hand before the import recognised them).
// "Delete mine" keeps the bank's transaction; "Not a duplicate" hides the pair for good.
function DuplicateFinder({ homeId, items }) {
  const { lang, t } = useI18n();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");

  const pairs = findDuplicatePairs(items);
  if (pairs.length === 0) return null;

  const kr = (value) => formatMoney(value, lang, { currency: true });
  const total = pairs.reduce((sum, pair) => sum + pair.manual.amount, 0);
  const fail = (err) => {
    console.error("Duplicate clean-up failed:", err);
    setError(t.recurringError);
  };

  const deleteMine = (pair) => deleteDoc(doc(db, "homes", homeId, "expenses", pair.manual.id)).catch(fail);
  const notDuplicate = (pair) =>
    updateDoc(doc(db, "homes", homeId, "expenses", pair.manual.id), { notDuplicate: true }).catch(fail);
  const deleteAll = () => {
    if (!window.confirm(t.dupConfirmAll.replace("{n}", pairs.length))) return;
    const batch = writeBatch(db);
    pairs.forEach((pair) => batch.delete(doc(db, "homes", homeId, "expenses", pair.manual.id)));
    batch.commit().catch(fail);
  };

  return (
    <div className="dup-finder">
      <div className="dup-finder-head">
        <span>
          ⚠ {t.dupFinderBanner.replace("{n}", pairs.length).replace("{amount}", kr(total))}
        </span>
        <button type="button" className="quiet" onClick={() => setOpen(!open)}>
          {open ? t.dupHide : t.dupShow}
        </button>
      </div>

      {open ? (
        <>
          <ul className="dup-pairs">
            {pairs.map((pair) => (
              <li key={pair.manual.id}>
                <div className="dup-side">
                  <small>{t.dupYours}</small>
                  <strong>{pair.manual.description}</strong>
                  <span>
                    {pair.manual.date} · {kr(pair.manual.amount)}
                  </span>
                </div>
                <div className="dup-side">
                  <small>{t.dupBank}</small>
                  <strong>{pair.bank.description}</strong>
                  <span>
                    {pair.bank.date} · {kr(pair.bank.amount)}
                  </span>
                </div>
                <div className="row-actions">
                  <button type="button" className="danger" onClick={() => deleteMine(pair)}>
                    {t.dupDeleteMine}
                  </button>
                  <button type="button" className="quiet" onClick={() => notDuplicate(pair)}>
                    {t.dupNotDuplicate}
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {pairs.length > 1 ? (
            <button type="button" className="danger dup-all" onClick={deleteAll}>
              {t.dupDeleteAll.replace("{n}", pairs.length)}
            </button>
          ) : null}
        </>
      ) : null}

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export default DuplicateFinder;
