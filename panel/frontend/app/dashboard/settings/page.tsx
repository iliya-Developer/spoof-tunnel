"use client";
import { useEffect, useState } from "react";
import { api, setToken } from "@/lib/api";
import { useUI } from "@/lib/i18n";

export default function SettingsPage() {
  const { lang, setLang, theme, setTheme, t, toast } = useUI();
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
      <div className="title-row">
        <div className="title-left">
          <h1>{t("settings_title")}</h1>
          <p className="title-sub">{t("settings_sub")}</p>
        </div>
      </div>

      <div className="panel" data-ui>
        <div className="settings-row">
          <div className="settings-info">
            <h3>Interface Preferences</h3>
            <p>Switch between English (LTR) and Persian (RTL), or toggle dark and light terminal themes.</p>
          </div>
          <div className="form-grid">
            <div className="field">
              <label>Language</label>
              <select className="input" value={lang} onChange={(e) => setLang(e.target.value as "en" | "fa")}>
                <option value="en">English (LTR)</option>
                <option value="fa">فارسی (RTL)</option>
              </select>
            </div>
            <div className="field">
              <label>Theme</label>
              <select className="input" value={theme} onChange={(e) => setTheme(e.target.value as "dark" | "light")}>
                <option value="dark">Dark Terminal</option>
                <option value="light">Light Terminal</option>
              </select>
            </div>
          </div>
        </div>

        <div className="settings-row">
          <div className="settings-info">
            <h3>Admin Password</h3>
            <p>Update the panel administrator password. Active sessions remain valid with the refreshed token.</p>
          </div>
          <form onSubmit={handleChangePassword} className="login-form" style={{ maxWidth: 420 }}>
            {error && <div className="login-error">{error}</div>}
            <div className="field">
              <label>Current Password</label>
              <input className="input" type="password" value={oldPass} onChange={(e) => setOldPass(e.target.value)} required />
            </div>
            <div className="field">
              <label>New Password</label>
              <input className="input" type="password" value={newPass} onChange={(e) => setNewPass(e.target.value)} required />
            </div>
            <div className="field">
              <label>Confirm New Password</label>
              <input className="input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
            </div>
            <div>
              <button className="btn primary" type="submit" disabled={loading}>
                {loading ? "Updating..." : "Update Password"}
              </button>
            </div>
          </form>
        </div>

        <div className="settings-row">
          <div className="settings-info">
            <h3>Runtime & Kernel</h3>
            <p>Host capabilities detected by the panel backend.</p>
          </div>
          <div className="kv-list" style={{ maxWidth: 420 }}>
            <div className="kv-row"><span>Panel Version</span><span className="num">{sys?.panel_version || "3.2.0"}</span></div>
            <div className="kv-row"><span>Hostname</span><span className="num">{sys?.hostname || "-"}</span></div>
            <div className="kv-row"><span>OS / Arch</span><span className="num">{sys ? `${sys.os} / ${sys.arch}` : "-"}</span></div>
            <div className="kv-row"><span>XDP Kernel BTF</span><span className="num">{sys?.xdp_supported ? "Supported" : "Not detected"}</span></div>
          </div>
        </div>
      </div>
    </div>
  );
}
