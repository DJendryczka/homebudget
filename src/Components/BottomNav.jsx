// Bottom navigation bar on the phone (like a banking app).
// "More" groups Settings and (for the admin) the Admin tab.

const ICONS = {
  overview: (
    <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
  ),
  month: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M3 10h18M8 3v4M16 3v4M7.5 14h3M7.5 17h6" />
    </>
  ),
  plan: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" />
    </>
  ),
  more: (
    <>
      <circle cx="5" cy="12" r="1.6" fill="currentColor" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" />
      <circle cx="19" cy="12" r="1.6" fill="currentColor" />
    </>
  ),
};

function BottomNav({ tab, onChange, t }) {
  const items = [
    ["overview", t.navOverview],
    ["month", t.navMonth],
    ["plan", t.navPlan],
    ["more", t.navMore],
  ];
  const activeId = tab === "settings" || tab === "admin" ? "more" : tab;

  return (
    <nav className="bottom-nav" aria-label={t.navMore}>
      {items.map(([id, label]) => (
        <button
          key={id}
          type="button"
          className={activeId === id ? "active" : ""}
          aria-current={activeId === id ? "page" : undefined}
          onClick={() => onChange(id === "more" ? "settings" : id)}
        >
          <svg
            viewBox="0 0 24 24"
            width="24"
            height="24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            {ICONS[id]}
          </svg>
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}

export default BottomNav;
