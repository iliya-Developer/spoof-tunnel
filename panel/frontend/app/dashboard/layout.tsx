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
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <rect x="3" y="3" width="7" height="9" rx="1.5" />
          <rect x="14" y="3" width="7" height="5" rx="1.5" />
          <rect x="14" y="12" width="7" height="9" rx="1.5" />
          <rect x="3" y="16" width="7" height="5" rx="1.5" />
        </svg>
      );
    case "tunnels":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" strokeLinecap="round" />
          <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" strokeLinecap="round" />
        </svg>
      );
    case "tester":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "logs":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M3 12h4l3-7 4 14 3-7h4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "settings":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      );
    default:
      return null;
  }
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { lang, setLang, t } = useUI();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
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
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    document.body.style.overflow = mobileOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobileOpen]);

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
    <div className="app-layout">
      {/* Top Bar */}
      <header className="top-bar">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button
            type="button"
            className="hamburger-btn"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label="Toggle menu"
          >
            <span className={`hamburger-icon ${mobileOpen ? "open" : ""}`}>
              <span />
              <span />
              <span />
            </span>
          </button>
          <div
            style={{
              width: 32,
              height: 32,
              borderRadius: 8,
              background: "linear-gradient(135deg, #6366f1, #8b5cf6)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 12,
              fontWeight: 700,
              color: "white",
              flexShrink: 0,
            }}
          >
            SP
          </div>
          <span className="brand-title">Spoof Tunnel v3.2.1</span>
        </div>

        <div className="header-actions">
          <button
            type="button"
            className="header-link-btn"
            onClick={() => setLang(lang === "en" ? "fa" : "en")}
          >
            {lang === "en" ? "FA" : "EN"}
          </button>
          <a
            href="https://github.com/iliya-Developer/spoof-tunnel"
            target="_blank"
            rel="noopener noreferrer"
            className="header-link-btn"
          >
            <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor">
              <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
            </svg>
            <span className="hide-mobile">GitHub</span>
          </a>
        </div>
      </header>

      <div className="app-body">
        {mobileOpen && <div className="mobile-overlay" onClick={() => setMobileOpen(false)} />}

        {/* Sidebar */}
        <aside className={`sidebar ${collapsed ? "collapsed" : ""} ${mobileOpen ? "mobile-open" : ""}`}>
          <div className="sidebar-mobile-head">
            <span style={{ fontWeight: 600, fontSize: 15 }}>Spoof Tunnel</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMobileOpen(false)}>
              {t("close")}
            </button>
          </div>
          <nav style={{ padding: "14px 10px", flex: 1, display: "grid", gap: 4, alignContent: "start" }}>
            {navItems.map((item) => (
              <Link
                key={item.key}
                href={basePath + item.path}
                className={`sidebar-item ${isActive(item.path, item.key) ? "active" : ""}`}
                onClick={() => setMobileOpen(false)}
                title={item.label}
              >
                <NavIcon name={item.key} />
                <span className="sidebar-label">{item.label}</span>
              </Link>
            ))}
          </nav>

          <div style={{ padding: "12px 10px", borderTop: "1px solid var(--border)", display: "grid", gap: 4 }}>
            <button
              type="button"
              className="sidebar-item hide-mobile"
              onClick={() => setCollapsed(!collapsed)}
              style={{ width: "100%", border: "none", cursor: "pointer", background: "none" }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                {collapsed ? (
                  <path d="M9 18l6-6-6-6" strokeLinecap="round" strokeLinejoin="round" />
                ) : (
                  <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
                )}
              </svg>
              <span className="sidebar-label">{lang === "fa" ? "جمع کردن" : "Collapse"}</span>
            </button>
            <button
              type="button"
              className="sidebar-item"
              onClick={handleLogout}
              style={{ width: "100%", border: "none", cursor: "pointer", background: "none", color: "var(--danger)" }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="sidebar-label">{t("sign_out")}</span>
            </button>
          </div>
        </aside>

        <main className="main-content">{children}</main>
      </div>

      <footer className="app-footer">
        <span>Spoof Tunnel v3.2.1 — Rust + XDP Transport Engine</span>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <a
            href="https://github.com/iliya-Developer/spoof-tunnel"
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: "var(--text-secondary)", textDecoration: "none" }}
          >
            GitHub
          </a>
          <span>iliya-Developer</span>
        </div>
      </footer>
    </div>
  );
}
