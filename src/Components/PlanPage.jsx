import { useState } from "react";
import { useI18n } from "../i18n";
import { useExpenses } from "../useExpenses";
import PlanCard from "./PlanCard";
import SinkingSettings from "./SinkingSettings";
import GoalsSection from "./GoalsSection";
import LoansSection from "./LoansSection";
import WhatIfSection from "./WhatIfSection";
import { useLoans } from "../useLoans";
import { usePlanData } from "../usePlanData";
import "../plan.css";

// "Planera" tab: everything about what's ahead.
function PlanPage({ homeId, budgets = {} }) {
  const { t } = useI18n();
  const { items } = useExpenses(homeId);
  const data = usePlanData(homeId, items, budgets);
  const { loans } = useLoans(homeId);
  // Extra loan payment per month – shared by "Loans" and "What if"
  const [extra, setExtra] = useState(0);
  // What the month's forecast leaves after irregular expenses – used by goals
  const available = data.forecast.months.length > 0 ? data.forecast.left - data.sinking.totalMonthly : null;

  return (
    <section className="panel plan-page">
      <h2 className="plan-page-title">{t.navPlan}</h2>

      <PlanCard homeId={homeId} data={data} />

      <div className="dash-card plan-section">
        <GoalsSection homeId={homeId} available={available} />
      </div>

      <div className="dash-card plan-section">
        <SinkingSettings homeId={homeId} />
      </div>

      <div className="dash-card plan-section">
        <LoansSection homeId={homeId} loans={loans} extra={extra} onExtra={setExtra} />
      </div>

      <div className="dash-card plan-section">
        <WhatIfSection items={items} loans={loans} extra={extra} onExtra={setExtra} />
      </div>
    </section>
  );
}

export default PlanPage;
