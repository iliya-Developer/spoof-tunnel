"use client";
import { useEffect, useState } from "react";
import { api, setToken } from "@/lib/api";
import { useUI } from "@/lib/i18n";

export default function SettingsPage() {
  const { lang, setLang, t, toast } = useUI();
  const [oldPass, setOldPass] = useState("");
  const [newPass, setNewPass] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [sys, setSys] = useState<any>(null);

  useEffect(() => {
    api.system().then(setSys).catch(() => {});
  }, []);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (newPass !== confirm) {
      setError("Passwords do not match");
      return;
    }
    if (newPass.length < 6) {
      setError("Password must be at least 6 characters");
      return;
    }
    setLoading(true);
    try {
      const data = await api.changePassword(oldPass, newPass);
      if (data.token) setToken(data.token);
      toast("Password updated");
      setOldPass("");
      setNewPass("");
      setConfirm("");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t("settings_title")}</h1>
          <p className="page-sub">{t("settings_sub")}</p>
        </div>
      </div>

      <div className="responsive-grid">
        <div className="glass-card">
          <h2 style={{ fontSize: 17, fontWeight: 600, marginBottom: 18 }}>Change Password</h2>
          {error && (
            <div style={{ background: "rgba(239,68,68,0.14)", border: "1px solid var(--danger)", borderRadius: 8, padding: "10px 14px", marginBottom: 16, color: "#f87171", fontSize: 13 }}>
              {error}
            </div>
          )}
          <form onSubmit={handleChangePassword} style={{ display: "grid", gap: 14 }}>
            <div>
              <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>Current Password</label>
              <input className="input" type="password" value={oldPass} onChange={(e) => setOldPass(e.target.value)} required />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>New Password</label>
              <input className="input" type="password" value={newPass} onChange={(e) => setNewPass(e.target.value)} required />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>Confirm New Password</label>
              <input className="input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
            </div>
            <button className="btn btn-primary" type="submit" disabled={loading} style={{ marginTop: 4 }}>
              {loading ? "Updating..." : "Update Password"}
            </button>
          </form>
        </div>

        <div style={{ display: "grid", gap: 20 }}>
          <div className="glass-card">
            <h2 style={{ fontSize: 17, fontWeight: 600, marginBottom: 14 }}>Language</h2>
            <select className="input" value={lang} onChange={(e) => setLang(e.target.value as "en" | "fa")}>
              <option value="en">English (LTR)</option>
              <option value="fa">فارسی (RTL)</option>
            </select>
          </div>

          <div className="glass-card">
            <h2 style={{ fontSize: 17, fontWeight: 600, marginBottom: 14 }}>Runtime & Kernel</h2>
            <div style={{ display: "grid", gap: 10, fontSize: 13 }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "var(--text-secondary)" }}>Panel Version</span>
                <span className="num">{sys?.panel_version || "3.2.1"}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "var(--text-secondary)" }}>Hostname</span>
                <span className="num">{sys?.hostname || "-"}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "var(--text-secondary)" }}>OS / Arch</span>
                <span className="num">{sys ? `${sys.os} / ${sys.arch}` : "-"}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "var(--text-secondary)" }}>XDP Kernel BTF</span>
                <span className="num">{sys?.xdp_supported ? "Supported" : "Not detected"}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
