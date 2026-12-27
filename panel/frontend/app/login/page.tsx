"use client";
import { useState } from "react";
import { setToken } from "@/lib/api";
import { getBasePath } from "@/lib/basepath";
import { useUI } from "@/lib/i18n";

export default function LoginPage() {
  const { lang, setLang, t } = useUI();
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
    <div className="login-bg">
      <div className="login-box">
        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>
          <button
            type="button"
            className="header-link-btn"
            onClick={() => setLang(lang === "en" ? "fa" : "en")}
          >
            {lang === "en" ? "FA" : "EN"}
          </button>
        </div>

        <div style={{ textAlign: "center", marginBottom: 28 }}>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 16,
              background: "linear-gradient(135deg, #6366f1, #8b5cf6)",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 22,
              fontWeight: 700,
              color: "white",
              marginBottom: 14,
            }}
          >
            SP
          </div>
          <h1 style={{ fontSize: 24, fontWeight: 700, margin: "0 0 4px" }}>Spoof Panel</h1>
          <p style={{ color: "var(--text-secondary)", fontSize: 13, margin: 0 }}>{t("login_sub")}</p>
        </div>

        {error && (
          <div
            style={{
              background: "rgba(239, 68, 68, 0.14)",
              border: "1px solid var(--danger)",
              borderRadius: 8,
              padding: "10px 14px",
              marginBottom: 18,
              color: "#f87171",
              fontSize: 13,
            }}
          >
            {error}
          </div>
        )}

        <form onSubmit={handleLogin} style={{ display: "grid", gap: 16 }}>
          <div>
            <label htmlFor="login-user" style={{ display: "block", fontSize: 13, color: "var(--text-secondary)", marginBottom: 6 }}>
              {t("username")}
            </label>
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

          <div>
            <label htmlFor="login-pass" style={{ display: "block", fontSize: 13, color: "var(--text-secondary)", marginBottom: 6 }}>
              {t("password")}
            </label>
            <input
              id="login-pass"
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          <button
            className="btn btn-primary"
            type="submit"
            disabled={loading}
            style={{ width: "100%", padding: "12px", fontSize: 15, marginTop: 4 }}
          >
            {loading ? t("signing_in") : t("sign_in")}
          </button>
        </form>
      </div>
    </div>
  );
}
