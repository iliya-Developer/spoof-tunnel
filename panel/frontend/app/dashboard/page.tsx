"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { getBasePath } from "@/lib/basepath";
import { formatBytes, formatRate, formatUptime, useUI } from "@/lib/i18n";

interface DashInstance {
  id: number;
  name: string;
  mode: string;
  send_transport: string;
  recv_transport: string;
  xdp_interface?: string;
  status: string;
  uptime: number;
  error?: string;
  up_bytes: number;
  down_bytes: number;
  up_bps: number;
  down_bps: number;
}

interface DashData {
  instances: DashInstance[];
  total: number;
  running_count: number;
  stopped_count: number;
  error_count: number;
  total_up_bytes: number;
  total_down_bytes: number;
  total_up_bps: number;
  total_down_bps: number;
}

interface SysData {
  hostname: string;
  os: string;
  arch: string;
  cpus: number;
  goroutines: number;
  memory_mb: number;
  go_version: string;
  xdp_supported?: boolean;
}

interface Sample {
  time: string;
  upBps: number;
  downBps: number;
}

function ThroughputChart({ samples, emptyText }: { samples: Sample[]; emptyText: string }) {
  if (!samples.length) {
    return <div style={{ color: "var(--text-secondary)", padding: "24px 0", textAlign: "center" }}>{emptyText}</div>;
  }
  const w = 760;
  const h = 190;
  const padL = 64;
  const padR = 12;
  const padT = 12;
  const padB = 24;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const maxVal = Math.max(1024, ...samples.map((s) => Math.max(s.upBps, s.downBps)));
  const ticks = [0, maxVal * 0.25, maxVal * 0.5, maxVal * 0.75, maxVal];
  const x = (i: number) => (samples.length <= 1 ? padL + plotW / 2 : padL + (i * plotW) / (samples.length - 1));
  const y = (v: number) => padT + plotH * (1 - v / maxVal);

  const buildPath = (vals: number[]) =>
    vals.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("");

  const upPath = buildPath(samples.map((s) => s.upBps));
  const downPath = buildPath(samples.map((s) => s.downBps));
  const labelIndices = samples.length === 1 ? [0] : [0, Math.floor((samples.length - 1) / 2), samples.length - 1].filter((v, i, a) => a.indexOf(v) === i);

  return (
    <div className="chart-box">
      <svg viewBox={`0 0 ${w} ${h}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label="Live tunnel throughput">
        {ticks.map((v, idx) => {
          const yy = y(v);
          return (
            <g key={idx}>
              <line x1={padL} x2={w - padR} y1={yy} y2={yy} stroke="#242436" strokeWidth={1} />
              <text x={padL - 8} y={yy + 4} textAnchor="end" fontSize={11} fill="#8888a0">
                {formatRate(v)}
              </text>
            </g>
          );
        })}
        {labelIndices.map((idx, pos) => (
          <text
            key={idx}
            x={x(idx)}
            y={h - 6}
            textAnchor={labelIndices.length === 1 ? "middle" : pos === 0 ? "start" : pos === labelIndices.length - 1 ? "end" : "middle"}
            fontSize={11}
            fill="#8888a0"
          >
            {samples[idx].time}
          </text>
        ))}
        {samples.length === 1 ? (
          <>
            <circle cx={x(0)} cy={y(samples[0].upBps)} r={5.5} fill="none" stroke="#6366f1" strokeWidth={2} />
            <circle cx={x(0)} cy={y(samples[0].downBps)} r={3} fill="#22c55e" />
          </>
        ) : (
          <>
            <path d={downPath} fill="none" stroke="#22c55e" strokeWidth={2} strokeLinejoin="round" />
            <path d={upPath} fill="none" stroke="#6366f1" strokeWidth={2} strokeLinejoin="round" />
          </>
        )}
      </svg>
    </div>
  );
}

export default function DashboardPage() {
  const { t, toast } = useUI();
  const [dash, setDash] = useState<DashData | null>(null);
  const [sys, setSys] = useState<SysData | null>(null);
  const [samples, setSamples] = useState<Sample[]>([]);
  const basePath = getBasePath();

  const fetchData = async () => {
    try {
      const [d, s] = await Promise.all([api.dashboard(), api.system()]);
      setDash(d);
      setSys(s);
      const label = new Date().toTimeString().slice(0, 8);
      setSamples((prev) => [
        ...prev.slice(-29),
        { time: label, upBps: d.total_up_bps || 0, downBps: d.total_down_bps || 0 },
      ]);
    } catch {}
  };

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 3000);
    return () => clearInterval(interval);
  }, []);

  const handleAction = async (id: number, action: "start" | "stop") => {
    try {
      if (action === "start") await api.instanceStart(id);
      else await api.instanceStop(id);
      toast(action === "start" ? "Tunnel started" : "Tunnel stopped");
      setTimeout(fetchData, 600);
    } catch (err: any) {
      toast(err.message);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t("overview_title")}</h1>
          <p className="page-sub">{t("overview_sub")}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link href={`${basePath}/dashboard/tester/`} className="btn btn-ghost">
            {t("nav_tester")}
          </Link>
          <Link href={`${basePath}/dashboard/tunnels/`} className="btn btn-primary">
            {t("nav_tunnels")}
          </Link>
        </div>
      </div>

      {/* Summary Glass Cards */}
      <div className="kpi-grid">
        <div className="glass-card" style={{ textAlign: "center" }}>
          <div style={{ fontSize: 11, color: "var(--text-secondary)", textTransform: "uppercase", fontWeight: 600, marginBottom: 8 }}>
            {t("total_tunnels")}
          </div>
          <div className="num" style={{ fontSize: 30, fontWeight: 700 }}>{dash?.total || 0}</div>
        </div>

        <div className="glass-card" style={{ textAlign: "center" }}>
          <div style={{ fontSize: 11, color: "var(--text-secondary)", textTransform: "uppercase", fontWeight: 600, marginBottom: 8, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
            <span className="status-dot running" style={{ width: 8, height: 8 }} />
            {t("running")}
          </div>
          <div className="num" style={{ fontSize: 30, fontWeight: 700, color: "var(--success)" }}>{dash?.running_count || 0}</div>
        </div>

        <div className="glass-card" style={{ textAlign: "center" }}>
          <div style={{ fontSize: 11, color: "var(--text-secondary)", textTransform: "uppercase", fontWeight: 600, marginBottom: 8, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
            <span className="status-dot stopped" style={{ width: 8, height: 8 }} />
            {t("stopped")}
          </div>
          <div className="num" style={{ fontSize: 30, fontWeight: 700, color: "var(--text-secondary)" }}>{dash?.stopped_count || 0}</div>
        </div>

        <div className="glass-card" style={{ textAlign: "center" }}>
          <div style={{ fontSize: 11, color: "var(--text-secondary)", textTransform: "uppercase", fontWeight: 600, marginBottom: 8 }}>
            {t("live_uplink")} / {t("live_downlink")}
          </div>
          <div style={{ display: "grid", gap: 4, justifyItems: "center" }}>
            <div className="num" style={{ fontSize: 18, fontWeight: 700, color: "var(--accent-hover)" }}>
              {formatRate(dash?.total_up_bps || 0)}
            </div>
            <div className="num" style={{ fontSize: 12, color: "var(--success)" }}>
              {formatRate(dash?.total_down_bps || 0)}
            </div>
          </div>
        </div>

        <div className="glass-card kpi-span-full" style={{ textAlign: "center" }}>
          <div style={{ fontSize: 11, color: "var(--text-secondary)", textTransform: "uppercase", fontWeight: 600, marginBottom: 8 }}>
            {t("panel_memory")}
          </div>
          <div className="num" style={{ fontSize: 30, fontWeight: 700 }}>
            {sys?.memory_mb || 0} <span style={{ fontSize: 14, color: "var(--text-secondary)" }}>MB</span>
          </div>
        </div>
      </div>

      {/* Live Throughput Chart */}
      <div className="glass-card" style={{ marginBottom: 24 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14, flexWrap: "wrap", gap: 10 }}>
          <h2 style={{ fontSize: 17, fontWeight: 600, margin: 0 }}>{t("live_throughput")}</h2>
          <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 12, color: "var(--text-secondary)" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span style={{ width: 8, height: 8, borderRadius: 99, background: "#6366f1", display: "inline-block" }} />
              Up ({formatBytes(dash?.total_up_bytes || 0)})
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span style={{ width: 8, height: 8, borderRadius: 99, background: "#22c55e", display: "inline-block" }} />
              Down ({formatBytes(dash?.total_down_bytes || 0)})
            </span>
          </div>
        </div>
        <ThroughputChart samples={samples} emptyText={t("waiting_telemetry")} />
      </div>

      {/* Tunnel Instances */}
      {dash && dash.instances && dash.instances.length > 0 ? (
        <div className="glass-card" style={{ marginBottom: 24 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, gap: 12, flexWrap: "wrap" }}>
            <h2 style={{ fontSize: 17, fontWeight: 600, margin: 0 }}>{t("tunnel_instances")}</h2>
            <Link href={`${basePath}/dashboard/tunnels/`} className="btn btn-ghost btn-sm">
              {t("manage_all")}
            </Link>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Status</th>
                  <th>Name</th>
                  <th>Mode</th>
                  <th>Transports</th>
                  <th>Traffic</th>
                  <th>Uptime</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {dash.instances.map((inst) => (
                  <tr key={inst.id}>
                    <td><span className={`status-dot ${inst.status}`} /></td>
                    <td>
                      <Link href={`${basePath}/dashboard/tunnels/edit/?id=${inst.id}`} style={{ color: "var(--text-primary)", textDecoration: "none", fontWeight: 600 }}>
                        {inst.name}
                      </Link>
                      {inst.xdp_interface && (
                        <div className="num" style={{ fontSize: 11, color: "var(--text-secondary)" }}>XDP: {inst.xdp_interface}</div>
                      )}
                    </td>
                    <td>
                      <span className={`badge ${inst.mode === "local" ? "badge-accent" : "badge-success"}`}>
                        {inst.mode}
                      </span>
                    </td>
                    <td className="num">{inst.send_transport} / {inst.recv_transport}</td>
                    <td className="num">
                      {formatBytes(inst.up_bytes)} / {formatBytes(inst.down_bytes)}
                    </td>
                    <td className="num">{formatUptime(inst.uptime)}</td>
                    <td>
                      <div style={{ display: "flex", gap: 6 }}>
                        {inst.status !== "running" ? (
                          <button type="button" className="btn btn-success btn-sm" onClick={() => handleAction(inst.id, "start")}>
                            {t("start")}
                          </button>
                        ) : (
                          <button type="button" className="btn btn-danger btn-sm" onClick={() => handleAction(inst.id, "stop")}>
                            {t("stop")}
                          </button>
                        )}
                        <Link href={`${basePath}/dashboard/tunnels/edit/?id=${inst.id}`} className="btn btn-ghost btn-sm">
                          {t("config")}
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="glass-card" style={{ textAlign: "center", padding: 40, marginBottom: 24 }}>
          <p style={{ color: "var(--text-secondary)", marginBottom: 16 }}>{t("no_tunnels")}</p>
          <Link href={`${basePath}/dashboard/tunnels/`} className="btn btn-primary">
            + {t("create_tunnel")}
          </Link>
        </div>
      )}

      {/* System Info */}
      {sys && (
        <div className="glass-card">
          <h2 style={{ fontSize: 17, fontWeight: 600, marginBottom: 18 }}>{t("system_info")}</h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 16 }}>
            {[
              [t("hostname_label"), sys.hostname],
              [t("os_arch_label"), `${sys.os} / ${sys.arch}`],
              [t("cpu_cores_label"), sys.cpus],
              ["Goroutines", sys.goroutines],
              [t("go_runtime_label"), sys.go_version],
              [t("xdp_btf_label"), sys.xdp_supported ? t("available_word") : t("unavailable_word")],
            ].map(([label, value]) => (
              <div key={String(label)} className="sys-item">
                <div style={{ fontSize: 12, color: "var(--text-secondary)", marginBottom: 4 }}>{label}</div>
                <div className="num" style={{ fontWeight: 600 }}>{String(value)}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
