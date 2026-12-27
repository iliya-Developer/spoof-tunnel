"use client";
import { useState } from "react";
import { setToken } from "@/lib/api";
import { getBasePath } from "@/lib/basepath";
import { useUI } from "@/lib/i18n";

export default function LoginPage() {
  const { lang, setLang, theme, setTheme, t } = useUI();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const base = getBasePath();
      const apiBase = `${window.location.origin}${base}/api`;

      const res = await fetch(`${apiBase}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.error || "Login failed";
        setError(msg === "invalid credentials" ? "Invalid username or password" : msg);
        return;
      }

      if (data.token) {
        setToken(data.token);
      }
      window.location.href = base + "/dashboard/";
    } catch (err: any) {
      setError(err.message || "Connection error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-shell">
      <div className="login-card" data-ui>
        <div className="login-top">
          <div className="login-brand">
            <svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true">
              <rect x="2" y="2" width="24" height="24" rx="5" stroke="currentColor" strokeWidth="1.8" />
              <path d="M7 14h4l2-5 3 10 2-5h3" stroke="var(--accent)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <h1>{t("brand")}</h1>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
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
              aria-label="Switch theme"
            >
              {theme === "dark" ? (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" strokeLinecap="round" /></svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" strokeLinecap="round" strokeLinejoin="round" /></svg>
              )}
            </button>
          </div>
        </div>

        <p className="login-sub">{t("login_sub")}</p>

        <form onSubmit={handleLogin} className="login-form">
          {error && <div className="login-error">{error}</div>}

          <div className="field">
            <label htmlFor="login-user">{t("username")}</label>
            <input
              id="login-user"
              className="input"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoFocus
              required
            />
          </div>

          <div className="field">
            <label htmlFor="login-pass">{t("password")}</label>
            <input
              id="login-pass"
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          <button className="btn primary" type="submit" disabled={loading} style={{ width: "100%" }}>
            {loading ? t("signing_in") : t("sign_in")}
          </button>
        </form>
      </div>
    </div>
  );
}
