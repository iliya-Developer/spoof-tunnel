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
      <div className="page-header">
        <div>
          <h1 className="page-title">{t("tunnels_title")}</h1>
          <p className="page-sub">{t("tunnels_sub")}</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setShowCreate(true)}>
          + {t("new_tunnel")}
        </button>
      </div>

      {loading ? (
        <div className="glass-card" style={{ color: "var(--text-secondary)" }}>Loading tunnels...</div>
      ) : instances.length === 0 ? (
        <div className="glass-card" style={{ textAlign: "center", padding: 48 }}>
          <p style={{ color: "var(--text-secondary)", marginBottom: 16 }}>{t("no_tunnels")}</p>
          <button type="button" className="btn btn-primary" onClick={() => setShowCreate(true)}>
            + {t("create_tunnel")}
          </button>
        </div>
      ) : (
        <div style={{ display: "grid", gap: 16 }}>
          {instances.map((inst) => (
            <div key={inst.id} className="glass-card">
              <div className="instance-card">
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
                    <span className={`status-dot ${inst.status}`} />
                    <Link
                      href={`${basePath}/dashboard/tunnels/edit/?id=${inst.id}`}
                      style={{ fontSize: 17, fontWeight: 600, color: "var(--text-primary)", textDecoration: "none" }}
                    >
                      {inst.name}
                    </Link>
                    <span className={`badge ${inst.mode === "local" ? "badge-accent" : "badge-success"}`}>
                      {inst.mode}
                    </span>
                    <span className={`badge ${inst.status === "running" ? "badge-success" : inst.status === "error" ? "badge-danger" : "badge-neutral"}`}>
                      {inst.status}
                    </span>
                    {inst.xdp_interface && <span className="badge badge-success">XDP: {inst.xdp_interface}</span>}
                    {inst.psk && <span className="badge badge-accent">PSK</span>}
                  </div>

                  <div className="num" style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 12, color: "var(--text-secondary)" }}>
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
                </div>

                <div className="instance-actions">
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 12, color: "var(--text-secondary)", marginInlineEnd: 6 }}>
                    <span>AutoStart</span>
                    <span className="toggle">
                      <input
                        type="checkbox"
                        checked={inst.enabled}
                        onChange={(e) => handleAutoStart(inst.id, e.target.checked)}
                      />
                      <span className="slider" />
                    </span>
                  </label>

                  {inst.status !== "running" ? (
                    <button
                      type="button"
                      className="btn btn-success btn-sm"
                      onClick={() => handleAction(inst.id, "start")}
                      disabled={actionLoading === inst.id}
                    >
                      {t("start")}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => handleAction(inst.id, "stop")}
                        disabled={actionLoading === inst.id}
                      >
                        {t("stop")}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => handleAction(inst.id, "restart")}
                        disabled={actionLoading === inst.id}
                      >
                        {t("restart")}
                      </button>
                    </>
                  )}
                  <Link href={`${basePath}/dashboard/logs/?id=${inst.id}`} className="btn btn-ghost btn-sm">
                    {t("nav_logs")}
                  </Link>
                  <Link href={`${basePath}/dashboard/tunnels/edit/?id=${inst.id}`} className="btn btn-ghost btn-sm">
                    {t("config")}
                  </Link>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ color: "var(--danger)" }}
                    onClick={() => setDeleteTarget(inst)}
                  >
                    {t("delete")}
                  </button>
                </div>
              </div>

              {inst.status_error && (
                <div style={{ marginTop: 12, padding: "8px 12px", borderRadius: 8, background: "rgba(239,68,68,0.14)", color: "#f87171", fontSize: 12 }}>
                  {inst.status_error}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Create Modal */}
      {showCreate && (
        <div className="modal-overlay" onClick={() => setShowCreate(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 18, fontWeight: 600, marginBottom: 18 }}>{t("create_tunnel")}</h2>
            <form onSubmit={handleCreate} style={{ display: "grid", gap: 14 }}>
              <div>
                <label htmlFor="new-tunnel-name" style={{ display: "block", fontSize: 13, color: "var(--text-secondary)", marginBottom: 6 }}>Name</label>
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
              <div>
                <label htmlFor="new-tunnel-mode" style={{ display: "block", fontSize: 13, color: "var(--text-secondary)", marginBottom: 6 }}>Mode</label>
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
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
                <button type="button" className="btn btn-ghost" onClick={() => setShowCreate(false)}>{t("cancel")}</button>
                <button type="submit" className="btn btn-primary">{t("create_tunnel")}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="modal-overlay" onClick={() => setDeleteTarget(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 18, fontWeight: 600, marginBottom: 10 }}>Delete tunnel</h2>
            <p style={{ color: "var(--text-secondary)", marginBottom: 20 }}>
              Delete <strong>{deleteTarget.name}</strong>? Running processes will be stopped and config files removed.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className="btn btn-ghost" onClick={() => setDeleteTarget(null)}>{t("cancel")}</button>
              <button type="button" className="btn btn-danger" onClick={confirmDelete}>{t("delete")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
