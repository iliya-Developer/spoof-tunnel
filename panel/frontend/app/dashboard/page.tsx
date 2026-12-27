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
  up_pkts: number;
  down_pkts: number;
  auth_drops: number;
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
  panel_version?: string;
  xdp_supported?: boolean;
}

interface Sample {
  time: string;
  upBps: number;
  downBps: number;
}

function ThroughputChart({ samples, emptyText }: { samples: Sample[]; emptyText: string }) {
  if (!samples.length) {
    return <div className="empty">{emptyText}</div>;
  }
  const w = 760;
  const h = 200;
  const padL = 62;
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
              <line x1={padL} x2={w - padR} y1={yy} y2={yy} stroke="var(--grid)" strokeWidth={1} />
              <text x={padL - 8} y={yy + 4} textAnchor="end" fontSize={11} fill="var(--muted)">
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
            fill="var(--muted)"
          >
            {samples[idx].time}
          </text>
        ))}
        {samples.length === 1 ? (
          <>
            <circle cx={x(0)} cy={y(samples[0].upBps)} r={5.5} fill="none" stroke="var(--accent)" strokeWidth={2} />
            <circle cx={x(0)} cy={y(samples[0].downBps)} r={3} fill="var(--positive)" />
          </>
        ) : (
          <>
            <path d={downPath} fill="none" stroke="var(--positive)" strokeWidth={2} strokeLinejoin="round" />
            <path d={upPath} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" />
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
      const now = new Date();
      const label = now.toTimeString().slice(0, 8);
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
      <div className="title-row">
        <div className="title-left">
          <div className="title-head">
            <h1>{t("overview_title")}</h1>
            <span className={`pill ${(dash?.running_count || 0) > 0 ? "pos" : "warn"}`}>
              {(dash?.running_count || 0) > 0 ? `${dash?.running_count} ${t("active_badge")}` : t("standby")}
            </span>
          </div>
          <p className="title-sub">{t("overview_sub")}</p>
        </div>
        <div className="title-actions">
          <Link href={`${basePath}/dashboard/tester/`} className="btn">
            {t("nav_tester")}
          </Link>
          <Link href={`${basePath}/dashboard/tunnels/`} className="btn primary">
            {t("nav_tunnels")}
          </Link>
        </div>
      </div>

      {/* 4-Cell Status Strip */}
      <div className="strip" data-ui>
        <div className="strip-cell">
          <div className="strip-title">{t("host_label")}</div>
          <div className="strip-val num">{sys?.hostname || "-"}</div>
          <div className="strip-sub num">{sys ? `${sys.os}/${sys.arch} · ${sys.cpus} vCPU` : "-"}</div>
        </div>
        <div className="strip-cell">
          <div className="strip-title">{t("xdp_label")}</div>
          <div className="strip-val">{sys?.xdp_supported ? t("xdp_ready") : t("xdp_raw")}</div>
          <div className="strip-sub">{sys?.xdp_supported ? t("xdp_ready_sub") : t("xdp_raw_sub")}</div>
        </div>
        <div className="strip-cell">
          <div className="strip-title">{t("live_uplink")}</div>
          <div className="strip-val num">{formatRate(dash?.total_up_bps || 0)}</div>
          <div className="strip-sub"><span className="num">{formatBytes(dash?.total_up_bytes || 0)}</span> {t("total_word")}</div>
        </div>
        <div className="strip-cell">
          <div className="strip-title">{t("live_downlink")}</div>
          <div className="strip-val num">{formatRate(dash?.total_down_bps || 0)}</div>
          <div className="strip-sub"><span className="num">{formatBytes(dash?.total_down_bytes || 0)}</span> {t("total_word")}</div>
        </div>
      </div>

      {/* 5-Cell KPI Strip */}
      <div className="kpis" data-ui>
        <div className="kpi">
          <div className="kpi-label">{t("total_tunnels")}</div>
          <div className="kpi-value num">{dash?.total || 0}</div>
          <div className="kpi-sub num">{dash?.error_count || 0} {t("errors_word")}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{t("running")}</div>
          <div className="kpi-value num" style={{ color: "var(--positive)" }}>{dash?.running_count || 0}</div>
          <div className="kpi-sub num">{dash?.stopped_count || 0} {t("stopped")}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{t("total_uplink")}</div>
          <div className="kpi-value num">{formatBytes(dash?.total_up_bytes || 0)}</div>
          <div className="kpi-sub num">{formatRate(dash?.total_up_bps || 0)}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{t("total_downlink")}</div>
          <div className="kpi-value num">{formatBytes(dash?.total_down_bytes || 0)}</div>
          <div className="kpi-sub num">{formatRate(dash?.total_down_bps || 0)}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{t("panel_memory")}</div>
          <div className="kpi-value num">{sys?.memory_mb || 0}<small>MB</small></div>
          <div className="kpi-sub num">{sys?.goroutines || 0} goroutines</div>
        </div>
      </div>

      <div className="grid">
        {/* Throughput Chart */}
        <div className="panel span-8" data-ui>
          <div className="panel-head">
            <h2>{t("live_throughput")}</h2>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <span className="panel-meta" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <span style={{ width: 8, height: 8, borderRadius: 99, background: "var(--accent)", display: "inline-block" }} />
                Up
              </span>
              <span className="panel-meta" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <span style={{ width: 8, height: 8, borderRadius: 99, background: "var(--positive)", display: "inline-block" }} />
                Down
              </span>
              <span className="panel-meta num">{t("rolling_window")}</span>
            </div>
          </div>
          <ThroughputChart samples={samples} emptyText={t("waiting_telemetry")} />
        </div>

        {/* Host & Runtime */}
        <div className="panel span-4" data-ui>
          <div className="panel-head">
            <h2>{t("system_info")}</h2>
            <span className="panel-meta num">v{sys?.panel_version || "3.2.0"}</span>
          </div>
          <div className="kv-list">
            <div className="kv-row"><span>{t("hostname_label")}</span><span className="num">{sys?.hostname || "-"}</span></div>
            <div className="kv-row"><span>{t("os_arch_label")}</span><span className="num">{sys ? `${sys.os}/${sys.arch}` : "-"}</span></div>
            <div className="kv-row"><span>{t("cpu_cores_label")}</span><span className="num">{sys?.cpus || "-"}</span></div>
            <div className="kv-row"><span>{t("go_runtime_label")}</span><span className="num">{sys?.go_version || "-"}</span></div>
            <div className="kv-row"><span>{t("xdp_btf_label")}</span><span className="num">{sys?.xdp_supported ? t("available_word") : t("unavailable_word")}</span></div>
          </div>
        </div>

        {/* Tunnel Instances Table */}
        <div className="panel span-12" data-ui>
          <div className="panel-head">
            <h2>{t("tunnel_instances")}</h2>
            <Link href={`${basePath}/dashboard/tunnels/`} className="card-link">
              <span>{t("manage_all")}</span>
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor"><path d="M6 3l5 5-5 5" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </Link>
          </div>

          {!dash?.instances?.length ? (
            <div className="empty">
              <div style={{ display: "grid", gap: 10, justifyItems: "center" }}>
                <span>{t("no_tunnels")}</span>
                <Link href={`${basePath}/dashboard/tunnels/`} className="btn primary sm">
                  {t("create_tunnel")}
                </Link>
              </div>
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Mode</th>
                    <th>Transports</th>
                    <th>Status</th>
                    <th className="n">Traffic</th>
                    <th className="n">Uptime</th>
                    <th className="n">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {dash.instances.map((inst) => (
                    <tr key={inst.id}>
                      <td>
                        <Link href={`${basePath}/dashboard/tunnels/edit/?id=${inst.id}`} style={{ fontWeight: 600 }}>
                          {inst.name}
                        </Link>
                        {inst.xdp_interface && <span className="cell-sub num">XDP: {inst.xdp_interface}</span>}
                      </td>
                      <td><span className="pill">{inst.mode.toUpperCase()}</span></td>
                      <td className="num">{inst.send_transport} / {inst.recv_transport}</td>
                      <td>
                        <span className={`pill ${inst.status === "running" ? "pos" : inst.status === "error" ? "neg" : ""}`}>
                          {inst.status}
                        </span>
                      </td>
                      <td className="n num">
                        {formatBytes(inst.up_bytes)} / {formatBytes(inst.down_bytes)}
                        <span className="cell-sub">{formatRate(inst.up_bps + inst.down_bps)}</span>
                      </td>
                      <td className="n num">{formatUptime(inst.uptime)}</td>
                      <td className="n">
                        <div style={{ display: "inline-flex", gap: 6 }}>
                          {inst.status !== "running" ? (
                            <button type="button" className="btn sm primary" onClick={() => handleAction(inst.id, "start")}>
                              {t("start")}
                            </button>
                          ) : (
                            <button type="button" className="btn sm danger" onClick={() => handleAction(inst.id, "stop")}>
                              {t("stop")}
                            </button>
                          )}
                          <Link href={`${basePath}/dashboard/tunnels/edit/?id=${inst.id}`} className="btn sm">
                            {t("config")}
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
