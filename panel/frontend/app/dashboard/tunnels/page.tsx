"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { getBasePath } from "@/lib/basepath";
import { formatBytes, formatRate, formatUptime, useUI } from "@/lib/i18n";

interface Instance {
  id: number;
  name: string;
  mode: string;
  status: string;
  uptime: number;
  status_error?: string;
  send_transport: string;
  recv_transport: string;
  remote_addr?: string;
  client_ip?: string;
  xdp_interface?: string;
  psk?: string;
  enabled: boolean;
  stats?: {
    up_bytes: number;
    down_bytes: number;
    up_bps: number;
    down_bps: number;
    auth_drops: number;
  };
}

export default function TunnelsPage() {
  const { t, toast } = useUI();
  const [instances, setInstances] = useState<Instance[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newMode, setNewMode] = useState("local");
  const [deleteTarget, setDeleteTarget] = useState<Instance | null>(null);
  const [actionLoading, setActionLoading] = useState<number | null>(null);
  const basePath = getBasePath();

  const fetchInstances = async () => {
    try {
      const data = await api.listInstances();
      setInstances(data);
    } catch {}
    setLoading(false);
  };

  useEffect(() => {
    fetchInstances();
    const interval = setInterval(fetchInstances, 3000);
    return () => clearInterval(interval);
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      await api.createInstance({ name: newName.trim(), mode: newMode });
      setShowCreate(false);
      setNewName("");
      toast("Tunnel created");
      fetchInstances();
    } catch (err: any) {
      toast(err.message);
    }
  };

  const handleAction = async (id: number, action: "start" | "stop" | "restart") => {
    setActionLoading(id);
    try {
      if (action === "start") await api.instanceStart(id);
      else if (action === "stop") await api.instanceStop(id);
      else await api.instanceRestart(id);
      toast(`Tunnel ${action}ed`);
      setTimeout(fetchInstances, 600);
    } catch (err: any) {
      toast(err.message);
    } finally {
      setActionLoading(null);
    }
  };

  const handleAutoStart = async (id: number, enabled: boolean) => {
    try {
      await api.instanceAutoStart(id, enabled);
      toast(enabled ? "AutoStart enabled" : "AutoStart disabled");
      fetchInstances();
    } catch (err: any) {
      toast(err.message);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteInstance(deleteTarget.id);
      toast(`Deleted ${deleteTarget.name}`);
      setDeleteTarget(null);
      fetchInstances();
    } catch (err: any) {
      toast(err.message);
    }
  };

  return (
    <div>
      <div className="title-row">
        <div className="title-left">
          <h1>{t("tunnels_title")}</h1>
          <p className="title-sub">{t("tunnels_sub")}</p>
        </div>
        <div className="title-actions">
          <button type="button" className="btn primary" onClick={() => setShowCreate(true)}>
            {t("new_tunnel")}
          </button>
        </div>
      </div>

      {loading ? (
        <div className="panel"><div className="panel-meta">Loading tunnels...</div></div>
      ) : instances.length === 0 ? (
        <div className="panel">
          <div className="empty">
            <div style={{ display: "grid", gap: 12, justifyItems: "center" }}>
              <span>{t("no_tunnels")}</span>
              <button type="button" className="btn primary" onClick={() => setShowCreate(true)}>
                {t("create_tunnel")}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid">
          {instances.map((inst) => (
            <div key={inst.id} className="panel span-12" data-ui>
              <div className="toolbar" style={{ marginBottom: 10 }}>
                <div className="toolbar-group">
                  <Link href={`${basePath}/dashboard/tunnels/edit/?id=${inst.id}`} style={{ fontSize: 16, fontWeight: 600 }}>
                    {inst.name}
                  </Link>
                  <span className="pill">{inst.mode.toUpperCase()}</span>
                  <span className={`pill ${inst.status === "running" ? "pos" : inst.status === "error" ? "neg" : ""}`}>
                    {inst.status}
                  </span>
                  {inst.xdp_interface && <span className="pill pos">XDP: {inst.xdp_interface}</span>}
                  {inst.psk && <span className="pill">PSK</span>}
                </div>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 12 }}>
                  <span style={{ color: "var(--muted)" }}>AutoStart</span>
                  <input
                    className="switch"
                    type="checkbox"
                    checked={inst.enabled}
                    onChange={(e) => handleAutoStart(inst.id, e.target.checked)}
                  />
                </label>
              </div>

              <div className="toolbar" style={{ marginBottom: 0 }}>
                <div className="toolbar-group panel-meta num" style={{ gap: 14 }}>
                  <span>Send: {inst.send_transport}</span>
                  <span>Recv: {inst.recv_transport}</span>
                  {inst.remote_addr && <span>Remote: {inst.remote_addr}</span>}
                  {inst.client_ip && <span>Client: {inst.client_ip}</span>}
                  {inst.status === "running" && (
                    <>
                      <span>Uptime: {formatUptime(inst.uptime)}</span>
                      <span>Up: {formatBytes(inst.stats?.up_bytes || 0)} ({formatRate(inst.stats?.up_bps || 0)})</span>
                      <span>Down: {formatBytes(inst.stats?.down_bytes || 0)} ({formatRate(inst.stats?.down_bps || 0)})</span>
                    </>
                  )}
                </div>

                <div className="toolbar-group">
                  {inst.status !== "running" ? (
                    <button
                      type="button"
                      className="btn sm primary"
                      onClick={() => handleAction(inst.id, "start")}
                      disabled={actionLoading === inst.id}
                    >
                      {t("start")}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="btn sm danger"
                        onClick={() => handleAction(inst.id, "stop")}
                        disabled={actionLoading === inst.id}
                      >
                        {t("stop")}
                      </button>
                      <button
                        type="button"
                        className="btn sm"
                        onClick={() => handleAction(inst.id, "restart")}
                        disabled={actionLoading === inst.id}
                      >
                        {t("restart")}
                      </button>
                    </>
                  )}
                  <Link href={`${basePath}/dashboard/logs/?id=${inst.id}`} className="btn sm">
                    {t("nav_logs")}
                  </Link>
                  <Link href={`${basePath}/dashboard/tunnels/edit/?id=${inst.id}`} className="btn sm">
                    {t("config")}
                  </Link>
                  <button
                    type="button"
                    className="btn sm danger"
                    onClick={() => setDeleteTarget(inst)}
                  >
                    {t("delete")}
                  </button>
                </div>
              </div>

              {inst.status_error && (
                <div className="login-error" style={{ marginTop: 12 }}>{inst.status_error}</div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Create Modal */}
      {showCreate && (
        <div className="modal-backdrop" onClick={() => setShowCreate(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 18, fontWeight: 600, marginBottom: 16 }}>{t("create_tunnel")}</h2>
            <form onSubmit={handleCreate} className="login-form">
              <div className="field">
                <label htmlFor="new-tunnel-name">Name</label>
                <input
                  id="new-tunnel-name"
                  className="input"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. DE-Relay"
                  autoFocus
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="new-tunnel-mode">Mode</label>
                <select
                  id="new-tunnel-mode"
                  className="input"
                  value={newMode}
                  onChange={(e) => setNewMode(e.target.value)}
                >
                  <option value="local">Local (Client)</option>
                  <option value="remote">Remote (Server)</option>
                </select>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 6 }}>
                <button type="button" className="btn" onClick={() => setShowCreate(false)}>{t("cancel")}</button>
                <button type="submit" className="btn primary">{t("create_tunnel")}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="modal-backdrop" onClick={() => setDeleteTarget(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 18, fontWeight: 600, marginBottom: 10 }}>Delete tunnel</h2>
            <p style={{ color: "var(--muted)", marginBottom: 18 }}>
              Delete <strong>{deleteTarget.name}</strong>? Running processes will be stopped and config files removed.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className="btn" onClick={() => setDeleteTarget(null)}>{t("cancel")}</button>
              <button type="button" className="btn danger" onClick={confirmDelete}>{t("delete")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
