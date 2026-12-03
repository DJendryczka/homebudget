import { useState } from "react";
import { useI18n } from "../i18n";
import { averageByCategory, previousMonths } from "../history";
import { simulate } from "../loansMath";
import { formatMoney } from "../format";
import "../plan.css";

function currentKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

// Planera: "What if" – move the sliders and see what it gives per month and per year,
// and how much sooner the loans would be paid off.
function WhatIfSection({ items, loans, extra, onExtra }) {
  const { lang, t } = useI18n();
  const [change, setChange] = useState({}); // category -> percent (−50 … +30)
  const [applied, setApplied] = useState(false);

  const { averages, months } = averageByCategory(items, previousMonths(currentKey()));
  const rows = Object.entries(averages)
    // Savings and loan payments aren't costs to cut (loans have their own section)
    .filter(([key, average]) => average >= 100 && !["Savings", "Pension", "Buffertkonto", "Credit"].includes(key))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);

  const kr = (value) => formatMoney(value, lang, { decimals: 0, currency: true });
  const saving = rows.reduce((sum, [key, average]) => sum - (average * (change[key] || 0)) / 100, 0);
  const touched = Object.values(change).some((value) => value !== 0);

  // Effect on the loans: "highest interest first" with today's extra vs extra + the saving
  let loanEffect = null;
  if (loans.length > 0 && saving > 0) {
    const before = simulate(loans, "avalanche", extra);
    const after = simulate(loans, "avalanche", extra + saving);
    if (!before.never && !after.never && before.months > after.months) {
      loanEffect = { months: before.months - after.months, interest: before.totalInterest - after.totalInterest };
    }
  }

  return (
    <div className="setting setting-wide whatif">
      <label>{t.whatIfTitle}</label>
      <p className="home-label">{t.whatIfHint}</p>

      {months.length === 0 || rows.length === 0 ? (
        <p className="recurring-empty">{t.noHistory}</p>
      ) : (
        <>
          <ul className="whatif-list">
            {rows.map(([key, average]) => {
              const percent = change[key] || 0;
              const next = average * (1 + percent / 100);
              return (
                <li key={key}>
                  <div className="whatif-head">
                    <span>{t.categories[key] || key}</span>
                    <small>
                      {kr(average)} → <strong>{kr(next)}</strong>
                    </small>
                  </div>
                  <div className="whatif-slider">
                    <input
                      type="range"
                      min="-50"
                      max="30"
                      step="5"
                      value={percent}
                      aria-label={t.categories[key] || key}
                      onChange={(event) => {
                        setChange({ ...change, [key]: Number(event.target.value) });
                        setApplied(false);
                      }}
                    />
                    <span className={percent < 0 ? "money-in" : percent > 0 ? "money-out" : ""}>
                      {percent > 0 ? "+" : ""}
                      {percent} %
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className={`whatif-result ${saving < 0 ? "worse" : ""}`}>
            {touched ? (
              <>
                <strong>
                  {saving >= 0
                    ? t.whatIfSave.replace("{month}", kr(saving)).replace("{year}", kr(saving * 12))
                    : t.whatIfCost.replace("{month}", kr(-saving)).replace("{year}", kr(-saving * 12))}
                </strong>
                {loanEffect ? (
                  <span>
                    {t.whatIfLoans
                      .replace("{months}", loanEffect.months)
                      .replace("{interest}", kr(loanEffect.interest))}
                  </span>
                ) : null}
                <div className="whatif-actions">
                  {loans.length > 0 && saving > 0 ? (
                    <button
                      type="button"
                      className="primary"
                      disabled={applied}
                      onClick={() => {
                        onExtra(Math.round(extra + saving));
                        setApplied(true);
                      }}
                    >
                      {applied ? t.whatIfApplied : t.whatIfApply}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="quiet"
                    onClick={() => {
                      setChange({});
                      setApplied(false);
                    }}
                  >
                    {t.whatIfReset}
                  </button>
                </div>
              </>
            ) : (
              <span>{t.whatIfStart}</span>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default WhatIfSection;
