"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import { getBasePath } from "@/lib/basepath";
import { formatBytes, formatRate, formatUptime, useUI } from "@/lib/i18n";

interface TunnelConfig {
  id: number;
  name: string;
  enabled: boolean;
  mode: string;
  send_transport: string;
  recv_transport: string;
  listen_addr: string;
  remote_addr: string;
  remote_port: number;
  recv_port: number;
  listen_port: number;
  forward_addr: string;
  client_ip: string;
  client_port: number;
  spoof_ip: string;
  spoof_port: number;
  peer_spoof_ip: string;
  spoof_ip_list: string;
  xdp_interface: string;
  psk: string;
  status: string;
  uptime: number;
  status_error?: string;
  stats?: {
    up_bytes: number;
    down_bytes: number;
    up_bps: number;
    down_bps: number;
    auth_drops: number;
  };
}

interface NetIface {
  name: string;
  addrs: string[];
  up: boolean;
}

function EditTunnelContent() {
  const { t, toast } = useUI();
  const searchParams = useSearchParams();
  const id = Number(searchParams.get("id"));
  const basePath = getBasePath();

  const [cfg, setCfg] = useState<TunnelConfig | null>(null);
  const [ifaces, setIfaces] = useState<NetIface[]>([]);
  const [xdpSupported, setXdpSupported] = useState(false);
  const [spoofIPs, setSpoofIPs] = useState("");
  const [peerConfig, setPeerConfig] = useState<any>(null);
  const [tab, setTab] = useState<"config" | "ips" | "peer" | "logs">("config");
  const [saving, setSaving] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [paused, setPaused] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const pausedRef = useRef(false);
  const logEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  const loadData = async () => {
    if (!id) return;
    try {
      const [instRes, ips, sysIf] = await Promise.all([
        api.getInstance(id),
        api.getInstanceSpoofIPs(id),
        api.systemInterfaces().catch(() => ({ interfaces: [], xdp_supported: false })),
      ]);
      const instObj = instRes.instance || instRes;
      setCfg({
        ...instObj,
        status: instRes.status || "stopped",
        uptime: instRes.uptime || 0,
        status_error: instRes.error || "",
        stats: instRes.stats,
      });
      setSpoofIPs(ips.content || "");
      setIfaces(sysIf.interfaces || []);
      setXdpSupported(Boolean(sysIf.xdp_supported));
    } catch (err: any) {
      toast(err.message);
    }
  };

  useEffect(() => {
    loadData();
  }, [id]);

  useEffect(() => {
    if (!id) return;
    const interval = setInterval(async () => {
      try {
        const st = await api.instanceStats(id);
        setCfg((prev) => (prev ? { ...prev, status: st.status, uptime: st.uptime, status_error: st.error, stats: st.stats } : prev));
      } catch {}
    }, 3000);
    return () => clearInterval(interval);
  }, [id]);

  useEffect(() => {
    if (tab === "peer" && id) {
      api.instancePeerConfig(id).then((res) => setPeerConfig(res.peer_config || res)).catch(() => {});
    }
  }, [tab, id]);

  useEffect(() => {
    if (tab !== "logs" || !id) return;
    const token = localStorage.getItem("token") || "";
    const wsProto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${wsProto}//${window.location.host}${basePath}/api/instances/${id}/logs?token=${encodeURIComponent(token)}`;
    let closed = false;
    let ws: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (closed) return;
      ws = new WebSocket(wsUrl);
      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => {
        setWsConnected(false);
        if (!closed) retryTimer = setTimeout(connect, 3000);
      };
      ws.onmessage = (e) => {
        if (pausedRef.current) return;
        setLogs((prev) => [...prev.slice(-499), String(e.data)]);
      };
    };
    connect();
    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      ws?.close();
    };
  }, [tab, id, basePath]);

  useEffect(() => {
    if (autoScroll) logEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs, autoScroll]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cfg) return;
    setSaving(true);
    try {
      await api.updateInstance(id, cfg);
      toast("Configuration saved");
      if (tab === "peer") {
        api.instancePeerConfig(id).then((res) => setPeerConfig(res.peer_config || res)).catch(() => {});
      }
    } catch (err: any) {
      toast(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveIPs = async () => {
    setSaving(true);
    try {
      await api.setInstanceSpoofIPs(id, spoofIPs);
      toast("Spoof IP list saved");
    } catch (err: any) {
      toast(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleAction = async (action: "start" | "stop" | "restart") => {
    try {
      if (action === "start") await api.instanceStart(id);
      else if (action === "stop") await api.instanceStop(id);
      else await api.instanceRestart(id);
      toast(`Tunnel ${action}ed`);
      setTimeout(loadData, 600);
    } catch (err: any) {
      toast(err.message);
    }
  };

  const generatePSK = () => {
    if (!cfg) return;
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    setCfg({ ...cfg, psk: hex });
  };

  const copyPeerConfig = () => {
    if (!peerConfig) return;
    navigator.clipboard?.writeText(JSON.stringify(peerConfig, null, 2));
    toast(t("copied"));
  };

  const downloadPeerConfig = () => {
    if (!peerConfig) return;
    const blob = new Blob([JSON.stringify(peerConfig, null, 2) + "\n"], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${cfg?.name || "tunnel"}-peer-config.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!id) {
    return (
      <div className="glass-card" style={{ textAlign: "center", padding: 40 }}>
        <p style={{ color: "var(--text-secondary)", marginBottom: 16 }}>No tunnel ID specified.</p>
        <Link href={`${basePath}/dashboard/tunnels/`} className="btn btn-primary btn-sm">Back to Tunnels</Link>
      </div>
    );
  }

  if (!cfg) {
    return <div className="glass-card" style={{ color: "var(--text-secondary)" }}>Loading tunnel configuration...</div>;
  }

  const ipCount = spoofIPs.split("\n").filter((l) => l.trim() && !l.trim().startsWith("#")).length;

  return (
    <div>
      <div className="page-header">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <Link href={`${basePath}/dashboard/tunnels/`} className="btn btn-ghost btn-sm">Back</Link>
            <span className={`status-dot ${cfg.status}`} />
            <h1 className="page-title">{cfg.name}</h1>
            <span className={`badge ${cfg.mode === "local" ? "badge-accent" : "badge-success"}`}>{cfg.mode}</span>
            <span className={`badge ${cfg.status === "running" ? "badge-success" : cfg.status === "error" ? "badge-danger" : "badge-neutral"}`}>
              {cfg.status}
            </span>
          </div>
          <p className="page-sub num">
            {cfg.send_transport} / {cfg.recv_transport}
            {cfg.xdp_interface ? ` · XDP ${cfg.xdp_interface}` : ""}
            {cfg.status === "running" ? ` · Uptime ${formatUptime(cfg.uptime)} · Up ${formatBytes(cfg.stats?.up_bytes || 0)} (${formatRate(cfg.stats?.up_bps || 0)}) · Down ${formatBytes(cfg.stats?.down_bytes || 0)} (${formatRate(cfg.stats?.down_bps || 0)})` : ""}
          </p>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {cfg.status !== "running" ? (
            <button type="button" className="btn btn-success" onClick={() => handleAction("start")}>{t("start")}</button>
          ) : (
            <>
              <button type="button" className="btn btn-danger" onClick={() => handleAction("stop")}>{t("stop")}</button>
              <button type="button" className="btn btn-ghost" onClick={() => handleAction("restart")}>{t("restart")}</button>
            </>
          )}
        </div>
      </div>

      {cfg.status_error && (
        <div style={{ marginBottom: 16, padding: "10px 14px", borderRadius: 8, background: "rgba(239,68,68,0.14)", border: "1px solid var(--danger)", color: "#f87171", fontSize: 13 }}>
          {cfg.status_error}
        </div>
      )}

      <div className="tabs-bar" role="tablist">
        <button type="button" className={`tab-pill ${tab === "config" ? "active" : ""}`} role="tab" aria-selected={tab === "config"} onClick={() => setTab("config")}>
          Configuration
        </button>
        <button type="button" className={`tab-pill ${tab === "ips" ? "active" : ""}`} role="tab" aria-selected={tab === "ips"} onClick={() => setTab("ips")}>
          Spoof IPs ({ipCount})
        </button>
        <button type="button" className={`tab-pill ${tab === "peer" ? "active" : ""}`} role="tab" aria-selected={tab === "peer"} onClick={() => setTab("peer")}>
          Peer Config
        </button>
        <button type="button" className={`tab-pill ${tab === "logs" ? "active" : ""}`} role="tab" aria-selected={tab === "logs"} onClick={() => setTab("logs")}>
          Live Logs
        </button>
      </div>

      {tab === "config" && (
        <form onSubmit={handleSave} style={{ display: "grid", gap: 20 }}>
          <div className="responsive-grid">
            <div className="glass-card">
              <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 16 }}>General & Transport</h2>
              <div className="responsive-grid" style={{ gap: 14 }}>
                <div>
                  <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>Tunnel Name</label>
                  <input className="input" value={cfg.name} onChange={(e) => setCfg({ ...cfg, name: e.target.value })} required />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>Mode</label>
                  <select className="input" value={cfg.mode} onChange={(e) => setCfg({ ...cfg, mode: e.target.value })}>
                    <option value="local">Local (Client)</option>
                    <option value="remote">Remote (Server)</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>Send Transport</label>
                  <select className="input" value={cfg.send_transport} onChange={(e) => setCfg({ ...cfg, send_transport: e.target.value })}>
                    <option value="tcp">TCP</option>
                    <option value="udp">UDP</option>
                    <option value="icmp">ICMP</option>
                    <option value="icmpv6">ICMPv6</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>Receive Transport</label>
                  <select className="input" value={cfg.recv_transport} onChange={(e) => setCfg({ ...cfg, recv_transport: e.target.value })}>
                    <option value="udp">UDP</option>
                    <option value="tcp">TCP</option>
                    <option value="icmp">ICMP</option>
                    <option value="icmpv6">ICMPv6</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>
                    XDP Interface ({xdpSupported ? "BTF Ready" : "Raw Fallback"})
                  </label>
                  <select
                    className="input"
                    value={cfg.xdp_interface || ""}
                    onChange={(e) => setCfg({ ...cfg, xdp_interface: e.target.value })}
                  >
                    <option value="">Disabled (Standard Raw Socket)</option>
                    {ifaces.map((iface) => (
                      <option key={iface.name} value={iface.name}>
                        {iface.name} {iface.addrs?.length ? `(${iface.addrs[0]})` : ""}
                      </option>
                    ))}
                    {cfg.xdp_interface && !ifaces.some((i) => i.name === cfg.xdp_interface) && (
                      <option value={cfg.xdp_interface}>{cfg.xdp_interface}</option>
                    )}
                  </select>
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>Packet Auth PSK (Optional)</label>
                  <div style={{ display: "flex", gap: 6 }}>
                    <input
                      className="input"
                      value={cfg.psk || ""}
                      onChange={(e) => setCfg({ ...cfg, psk: e.target.value })}
                      placeholder="Optional (empty = v3.1)"
                    />
                    <button type="button" className="btn btn-ghost btn-sm" onClick={generatePSK}>Gen</button>
                  </div>
                </div>
              </div>
            </div>

            <div className="glass-card">
              <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 16 }}>
                {cfg.mode === "local" ? "Local Mode Endpoints" : "Remote Mode Endpoints"}
              </h2>
              {cfg.mode === "local" ? (
                <div className="responsive-grid" style={{ gap: 14 }}>
                  <div>
                    <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>Listen Address (Local Proxy)</label>
                    <input className="input" value={cfg.listen_addr} onChange={(e) => setCfg({ ...cfg, listen_addr: e.target.value })} placeholder="127.0.0.1:5000" />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>Remote Server IP</label>
                    <input className="input" value={cfg.remote_addr} onChange={(e) => setCfg({ ...cfg, remote_addr: e.target.value })} placeholder="1.2.3.4" />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>Remote Port</label>
                    <input className="input" type="number" value={cfg.remote_port} onChange={(e) => setCfg({ ...cfg, remote_port: +e.target.value })} />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>Receive Port</label>
                    <input className="input" type="number" value={cfg.recv_port} onChange={(e) => setCfg({ ...cfg, recv_port: +e.target.value })} />
                  </div>
                </div>
              ) : (
                <div className="responsive-grid" style={{ gap: 14 }}>
                  <div>
                    <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>Listen Port</label>
                    <input className="input" type="number" value={cfg.listen_port} onChange={(e) => setCfg({ ...cfg, listen_port: +e.target.value })} />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>Forward Address (Target Service)</label>
                    <input className="input" value={cfg.forward_addr} onChange={(e) => setCfg({ ...cfg, forward_addr: e.target.value })} placeholder="127.0.0.1:51820" />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>Client IP (Local Server)</label>
                    <input className="input" value={cfg.client_ip} onChange={(e) => setCfg({ ...cfg, client_ip: e.target.value })} placeholder="5.6.7.8" />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>Client Port</label>
                    <input className="input" type="number" value={cfg.client_port} onChange={(e) => setCfg({ ...cfg, client_port: +e.target.value })} />
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="glass-card">
            <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 16 }}>Spoof Parameters</h2>
            <div className="responsive-grid" style={{ gap: 14 }}>
              <div>
                <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>Spoof Source IP (Single Fallback)</label>
                <input className="input" value={cfg.spoof_ip} onChange={(e) => setCfg({ ...cfg, spoof_ip: e.target.value })} placeholder="10.0.0.1" />
              </div>
              <div>
                <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>Spoof Source Port</label>
                <input className="input" type="number" value={cfg.spoof_port} onChange={(e) => setCfg({ ...cfg, spoof_port: +e.target.value })} />
              </div>
              <div>
                <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>Peer Spoof IP (Expected Incoming Source)</label>
                <input className="input" value={cfg.peer_spoof_ip} onChange={(e) => setCfg({ ...cfg, peer_spoof_ip: e.target.value })} placeholder="Optional filter" />
              </div>
              <div style={{ display: "flex", alignItems: "flex-end", paddingBottom: 6 }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
                  <span className="toggle">
                    <input type="checkbox" checked={cfg.enabled} onChange={(e) => setCfg({ ...cfg, enabled: e.target.checked })} />
                    <span className="slider" />
                  </span>
                  <span>Auto-start on panel boot</span>
                </label>
              </div>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 20 }}>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? "Saving..." : t("save")}
              </button>
            </div>
          </div>
        </form>
      )}

      {tab === "ips" && (
        <div className="glass-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, flexWrap: "wrap", gap: 8 }}>
            <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>Spoof IP Pool</h2>
            <span className="badge badge-accent num">{ipCount} active entries</span>
          </div>
          <p style={{ color: "var(--text-secondary)", fontSize: 13, marginBottom: 12 }}>
            One IP, CIDR, or range per line. Lines starting with # are ignored.
          </p>
          <textarea
            className="input ltr"
            style={{ minHeight: 280, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 12 }}
            value={spoofIPs}
            onChange={(e) => setSpoofIPs(e.target.value)}
            placeholder={"1.1.1.1\n10.0.0.0/24\n192.168.1.1-192.168.1.50"}
          />
          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 14 }}>
            <button type="button" className="btn btn-primary" onClick={handleSaveIPs} disabled={saving}>
              {saving ? "Saving..." : "Save Spoof IPs"}
            </button>
          </div>
        </div>
      )}

      {tab === "peer" && (
        <div className="glass-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, flexWrap: "wrap", gap: 8 }}>
            <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>Opposite Server Peer Config</h2>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={copyPeerConfig} disabled={!peerConfig}>{t("copy")}</button>
              <button type="button" className="btn btn-primary btn-sm" onClick={downloadPeerConfig} disabled={!peerConfig}>Download JSON</button>
            </div>
          </div>
          <p style={{ color: "var(--text-secondary)", fontSize: 13, marginBottom: 12 }}>
            Generated configuration for the opposite peer ({cfg.mode === "local" ? "Remote Server" : "Local Client"}) with matching transports, ports, and PSK.
          </p>
          <pre className="conf-preview">
            {peerConfig ? JSON.stringify(peerConfig, null, 2) : "Loading peer configuration..."}
          </pre>
        </div>
      )}

      {tab === "logs" && (
        <div className="glass-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14, flexWrap: "wrap", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span className={`badge ${wsConnected ? "badge-success" : "badge-danger"}`}>
                {wsConnected ? "Connected" : "Disconnected"}
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPaused(!paused)}>
                {paused ? "Resume" : "Pause"}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLogs([])}>Clear</button>
            </div>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 12, color: "var(--text-secondary)", cursor: "pointer" }}>
              <span>Auto-scroll</span>
              <span className="toggle">
                <input type="checkbox" checked={autoScroll} onChange={(e) => setAutoScroll(e.target.checked)} />
                <span className="slider" />
              </span>
            </label>
          </div>
          <div className="log-viewer">
            {logs.length === 0 ? (
              <div style={{ color: "var(--text-secondary)", textAlign: "center", paddingTop: 40 }}>
                Waiting for log output...
              </div>
            ) : (
              logs.map((line, i) => <div key={i}>{line}</div>)
            )}
            <div ref={logEndRef} />
          </div>
        </div>
      )}
    </div>
  );
}

export default function EditTunnelPage() {
  return (
    <Suspense fallback={<div style={{ color: "var(--text-secondary)" }}>Loading...</div>}>
      <EditTunnelContent />
    </Suspense>
  );
}
