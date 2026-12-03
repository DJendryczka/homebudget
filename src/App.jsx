import { useEffect, useState } from "react";
import { useOnline } from "./useOnline";
import Auth from "./Components/Auth";
import ExpenseList from "./Components/ExpenseList";
import { PRINT_REPORT_EVENT } from "./Components/MonthReport";
import AddExpense from "./Components/AddExpense";
import BankImport from "./Components/BankImport";
import BottomNav from "./Components/BottomNav";
import PlanPage from "./Components/PlanPage";
import Overview from "./Components/Overview";
import Settings from "./Components/Settings";
import AdminPanel from "./Components/AdminPanel";
import Waiting from "./Components/Waiting";
import { auth, db } from "./firebase";
import { useAuthState } from "react-firebase-hooks/auth";
import { ensureHome } from "./ensureHome";
import { isSuperAdmin } from "./admin";
import { useI18n } from "./i18n";
import { doc, onSnapshot, serverTimestamp, setDoc } from "firebase/firestore";
import "./App.css";
import "./budget.css";
import "./tabs.css";
import "./nav.css";
import "./admin.css";

function App() {
  const [user, loading] = useAuthState(auth);
  const [home, setHome] = useState(null);
  const [homeError, setHomeError] = useState("");
  const [access, setAccess] = useState(null);
  const [tab, setTab] = useState("overview");
  // The bank import can be opened from the bills card ("Check against the bank").
  // (All hooks must sit here, before the early returns below.)
  const [importOpen, setImportOpen] = useState(false);
  // Month to show when the Month tab is opened from an alert (e.g. last month's unpaid bill)
  const [openMonth, setOpenMonth] = useState(null);
  const { t } = useI18n();
  const admin = isSuperAdmin(user);
  const online = useOnline();

  useEffect(() => {
    if (!user || admin) {
      setAccess(admin ? "approved" : null);
      return undefined;
    }

    const ref = doc(db, "accessRequests", user.uid);
    return onSnapshot(ref, (snap) => {
      if (!snap.exists()) {
        setDoc(
          ref,
          {
            email: user.email || "",
            name: user.displayName || "",
            status: "pending",
            requestedAt: serverTimestamp(),
          },
          { merge: true }
        ).catch((error) => console.error("Could not record access request:", error));
        setAccess("pending");
        return;
      }
      setAccess(snap.data().status || "pending");
    });
  }, [user, admin]);

  useEffect(() => {
    if (!user || access !== "approved") {
      setHome(null);
      setHomeError("");
      return;
    }

    let cancelled = false;
    ensureHome(user)
      .then((nextHome) => {
        if (!cancelled) setHome(nextHome);
      })
      .catch((error) => {
        console.error("Could not open home:", error);
        if (!cancelled) setHomeError(t.homeError);
      });

    return () => {
      cancelled = true;
    };
  }, [user, access, t.homeError]);

  if (loading || (user && access === null)) {
    return <p className="app-status">{t.opening}</p>;
  }

  if (!user) return <Auth />;

  if (access !== "approved") {
    return <Waiting status={access} />;
  }

  if (homeError) {
    return <p className="app-status app-status-error">{homeError}</p>;
  }

  if (!home) {
    return <p className="app-status">{t.opening}</p>;
  }

  const tabs = [
    ["overview", t.navOverview],
    ["month", t.navMonth],
    ["plan", t.navPlan],
    ["settings", t.navSettings],
  ];
  if (admin) tabs.push(["admin", t.navAdmin]);

  // Switching tabs starts at the top of the page (important with the bottom bar on the phone)
  const checkBank = () => {
    setImportOpen(true);
    requestAnimationFrame(() =>
      document.getElementById("bank-import")?.scrollIntoView({ behavior: "smooth", block: "start" })
    );
  };

  const changeTab = (id) => {
    setTab(id);
    window.scrollTo(0, 0);
  };

  return (
    <div className="app-shell">
      <div className="budget">
        {!online ? (
          <p className="offline-bar" role="status">
            {t.offline}
          </p>
        ) : null}
        <nav className="tabs">
          {tabs.map(([id, label]) => (
            <button key={id} type="button" className={tab === id ? "active" : ""} onClick={() => changeTab(id)}>
              {label}
            </button>
          ))}
        </nav>

        {/* Phone: "More" = Settings + Admin – switch between them here */}
        {admin && (tab === "settings" || tab === "admin") ? (
          <div className="more-switch">
            <button type="button" className={tab === "settings" ? "active" : ""} onClick={() => changeTab("settings")}>
              {t.navSettings}
            </button>
            <button type="button" className={tab === "admin" ? "active" : ""} onClick={() => changeTab("admin")}>
              {t.navAdmin}
            </button>
          </div>
        ) : null}

        {tab === "overview" ? (
          <Overview
            homeId={home.id}
            homeName={home.name}
            budgets={home.budgets || {}}
            onOpenPlan={() => changeTab("plan")}
            onOpenMonth={(monthKey) => {
              setOpenMonth(monthKey || null);
              changeTab("month");
            }}
            onCheckBank={() => {
              setOpenMonth(null);
              changeTab("month");
              setImportOpen(true);
              setTimeout(
                () => document.getElementById("bank-import")?.scrollIntoView({ behavior: "smooth", block: "start" }),
                150
              );
            }}
          />
        ) : null}
        {tab === "month" ? (
          <>
            <AddExpense homeId={home.id} />
            {/* Month tools: bank import and the printable report side by side */}
            <div className={`month-tools${importOpen ? " import-is-open" : ""}`}>
              <BankImport homeId={home.id} open={importOpen} onOpenChange={setImportOpen} />
              {importOpen ? null : (
                <button
                  type="button"
                  className="import-open print-open"
                  onClick={() => window.dispatchEvent(new Event(PRINT_REPORT_EVENT))}
                >
                  <span aria-hidden="true">⎙</span> <span className="label-long">{t.printReport}</span>
                  <span className="label-short">{t.printReportShort}</span>
                </button>
              )}
            </div>
            <ExpenseList homeId={home.id} budgets={home.budgets || {}} onCheckBank={checkBank} initialMonth={openMonth} />
          </>
        ) : null}
        {tab === "plan" ? <PlanPage homeId={home.id} budgets={home.budgets || {}} /> : null}
        {tab === "settings" ? (
          <Settings
            homeId={home.id}
            homeName={home.name}
            budgets={home.budgets || {}}
            onRename={(name) => setHome({ ...home, name })}
            onBudgets={(budgets) => setHome({ ...home, budgets })}
          />
        ) : null}
        {tab === "admin" && admin ? <AdminPanel /> : null}
      </div>

      <BottomNav tab={tab} onChange={changeTab} t={t} />
    </div>
  );
}

export default App;
