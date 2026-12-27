"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { getBasePath, getLoginUrl } from "@/lib/basepath";
import { useUI } from "@/lib/i18n";

function NavIcon({ name }: { name: string }) {
  switch (name) {
    case "overview":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
          <rect x="3" y="3" width="7" height="9" rx="1" />
          <rect x="14" y="3" width="7" height="5" rx="1" />
          <rect x="14" y="12" width="7" height="9" rx="1" />
          <rect x="3" y="16" width="7" height="5" rx="1" />
        </svg>
      );
    case "tunnels":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" strokeLinecap="round" />
          <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" strokeLinecap="round" />
        </svg>
      );
    case "tester":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
          <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "logs":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
          <path d="M3 12h4l3-7 4 14 3-7h4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "settings":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      );
    default:
      return null;
  }
}

function ThemeIcon({ theme }: { theme: string }) {
  return theme === "dark" ? (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" strokeLinecap="round" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { lang, setLang, theme, setTheme, t } = useUI();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const basePath = getBasePath();

  const navItems = [
    { key: "overview", path: "/dashboard/", label: t("nav_overview") },
    { key: "tunnels", path: "/dashboard/tunnels/", label: t("nav_tunnels") },
    { key: "tester", path: "/dashboard/tester/", label: t("nav_tester") },
    { key: "logs", path: "/dashboard/logs/", label: t("nav_logs") },
    { key: "settings", path: "/dashboard/settings/", label: t("nav_settings") },
  ];

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) window.location.href = getLoginUrl();
  }, []);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  const isActive = (itemPath: string, key: string) => {
    const full = basePath + itemPath;
    const cleanPath = (pathname || "").replace(/\/+$/, "");
    const cleanFull = full.replace(/\/+$/, "");
    if (key === "overview") return cleanPath === cleanFull;
    return cleanPath === cleanFull || cleanPath.startsWith(cleanFull + "/");
  };

  const handleLogout = () => {
    localStorage.removeItem("token");
    window.location.href = getLoginUrl();
  };

  return (
    <div className="app">
      {/* Desktop Icon Rail */}
      <aside className="rail" aria-label="Primary navigation">
        <div className="brand-mark" title="Spoof Tunnel v3.2.0">
          <svg width="24" height="24" viewBox="0 0 28 28" fill="none" aria-hidden="true">
            <rect x="2" y="2" width="24" height="24" rx="5" stroke="currentColor" strokeWidth="1.8" />
            <path d="M7 14h4l2-5 3 10 2-5h3" stroke="var(--accent)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        <nav className="rail-nav">
          {navItems.map((item) => (
            <Link
              key={item.key}
              href={basePath + item.path}
              className="rail-btn"
              aria-current={isActive(item.path, item.key) ? "page" : undefined}
              title={item.label}
              aria-label={item.label}
            >
              <NavIcon name={item.key} />
            </Link>
          ))}
        </nav>
        <div className="rail-bottom">
          <button
            type="button"
            className="rail-chip"
            onClick={() => setLang(lang === "en" ? "fa" : "en")}
            title="Switch language"
          >
            {lang === "en" ? "FA" : "EN"}
          </button>
          <button
            type="button"
            className="rail-chip"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            title="Switch theme"
            aria-label="Switch theme"
          >
            <ThemeIcon theme={theme} />
          </button>
          <button
            type="button"
            className="rail-btn"
            onClick={handleLogout}
            title={t("sign_out")}
            aria-label={t("sign_out")}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </aside>

      <div style={{ minWidth: 0, display: "flex", flexDirection: "column" }}>
        {/* Mobile Sticky Top Bar */}
        <header className="mobile-bar">
          <div className="mobile-brand">
            <svg width="22" height="22" viewBox="0 0 28 28" fill="none" aria-hidden="true">
              <rect x="2" y="2" width="24" height="24" rx="5" stroke="currentColor" strokeWidth="1.8" />
              <path d="M7 14h4l2-5 3 10 2-5h3" stroke="var(--accent)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>Spoof Tunnel</span>
          </div>
          <div className="mobile-bar-actions">
            <button
              type="button"
              className="rail-chip"
              onClick={() => setLang(lang === "en" ? "fa" : "en")}
            >
              {lang === "en" ? "FA" : "EN"}
            </button>
            <button
              type="button"
              className="rail-chip"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              aria-label="Switch theme"
            >
              <ThemeIcon theme={theme} />
            </button>
            <button
              type="button"
              className="rail-chip"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open menu"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
                <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        </header>

        <main className="canvas">{children}</main>
      </div>

      {/* Mobile 5-Tab Bottom Navigation */}
      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        {navItems.map((item) => (
          <Link
            key={item.key}
            href={basePath + item.path}
            className="mnav-btn"
            aria-current={isActive(item.path, item.key) ? "page" : undefined}
          >
            <NavIcon name={item.key} />
            <span>{item.label}</span>
          </Link>
        ))}
      </nav>

      {/* Mobile Slide-Over Drawer */}
      {drawerOpen && (
        <>
          <div className="mobile-drawer-backdrop" onClick={() => setDrawerOpen(false)} />
          <aside className="mobile-drawer" aria-label="Full navigation">
            <div className="drawer-head">
              <strong>Spoof Tunnel v3.2.0</strong>
              <button type="button" className="btn sm" onClick={() => setDrawerOpen(false)}>
                {t("close")}
              </button>
            </div>
            {navItems.map((item) => (
              <Link
                key={item.key}
                href={basePath + item.path}
                className="drawer-item"
                aria-current={isActive(item.path, item.key) ? "page" : undefined}
                onClick={() => setDrawerOpen(false)}
              >
                <NavIcon name={item.key} />
                <span>{item.label}</span>
              </Link>
            ))}
            <div className="drawer-footer">
              <a
                href="https://github.com/iliya-Developer/spoof-tunnel"
                target="_blank"
                rel="noopener noreferrer"
                className="btn sm"
              >
                GitHub Repository
              </a>
              <button type="button" className="btn danger" onClick={handleLogout}>
                {t("sign_out")}
              </button>
            </div>
          </aside>
        </>
      )}
    </div>
  );
}
