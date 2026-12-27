"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { getBasePath } from "@/lib/basepath";
import { useUI } from "@/lib/i18n";

interface InstanceItem {
  id: number;
  name: string;
  mode: string;
  status: string;
}

function LogsContent() {
  const { t } = useUI();
  const searchParams = useSearchParams();
  const initialId = Number(searchParams.get("id")) || 0;
  const basePath = getBasePath();

  const [instances, setInstances] = useState<InstanceItem[]>([]);
  const [selectedId, setSelectedId] = useState<number>(initialId);
  const [logs, setLogs] = useState<string[]>([]);
  const [connected, setConnected] = useState(false);
  const [paused, setPaused] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [filter, setFilter] = useState("");
  const logEndRef = useRef<HTMLDivElement>(null);
  const pausedRef = useRef(false);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    api.listInstances().then((list: InstanceItem[]) => {
      setInstances(list || []);
      if (!selectedId && list && list.length > 0) {
        const running = list.find((i) => i.status === "running");
        setSelectedId(running ? running.id : list[0].id);
      }
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    setLogs([]);
    const token = localStorage.getItem("token") || "";
    const wsProto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${wsProto}//${window.location.host}${basePath}/api/instances/${selectedId}/logs?token=${encodeURIComponent(token)}`;

    let closed = false;
    let ws: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (closed) return;
      ws = new WebSocket(wsUrl);
      ws.onopen = () => setConnected(true);
      ws.onclose = () => {
        setConnected(false);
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
  }, [selectedId, basePath]);

  useEffect(() => {
    if (autoScroll) logEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs, autoScroll]);

  const classifyLine = (line: string) => {
    const low = line.toLowerCase();
    if (low.includes("error") || low.includes("fatal")) return "log-error";
    if (low.includes("warn")) return "log-warn";
    if (line.includes("[") && line.includes("]")) return "log-info";
    return "";
  };

  const visibleLogs = filter.trim()
    ? logs.filter((l) => l.toLowerCase().includes(filter.trim().toLowerCase()))
    : logs;

  const downloadLogs = () => {
    const blob = new Blob([logs.join("\n") + "\n"], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tunnel-${selectedId}-logs.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <h1 className="page-title">{t("logs_title")}</h1>
            <span className={`badge ${connected ? "badge-success" : "badge-danger"}`}>
              {connected ? "Connected" : "Disconnected"}
            </span>
          </div>
          <p className="page-sub">{t("logs_sub")}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPaused(!paused)}>
            {paused ? "Resume" : "Pause"}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={downloadLogs} disabled={!logs.length}>
            Download
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLogs([])}>
            Clear
          </button>
        </div>
      </div>

      <div className="glass-card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 14, flexWrap: "wrap" }}>
          <div style={{ display: "flex", gap: 10, flex: 1, flexWrap: "wrap", minWidth: 0 }}>
            <select
              className="input"
              value={selectedId || ""}
              onChange={(e) => setSelectedId(Number(e.target.value))}
              style={{ maxWidth: 260 }}
            >
              {instances.length === 0 && <option value="">No tunnels available</option>}
              {instances.map((inst) => (
                <option key={inst.id} value={inst.id}>
                  {inst.name} ({inst.mode} · {inst.status})
                </option>
              ))}
            </select>
            <input
              className="input"
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter log lines..."
              style={{ maxWidth: 300 }}
            />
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
          {visibleLogs.length === 0 ? (
            <div style={{ color: "var(--text-secondary)", textAlign: "center", paddingTop: 40 }}>
              {selectedId ? "Waiting for log output from this tunnel..." : "Create a tunnel first to view logs."}
            </div>
          ) : (
            visibleLogs.map((line, i) => (
              <div key={i} className={classifyLine(line)}>{line}</div>
            ))
          )}
          <div ref={logEndRef} />
        </div>
      </div>
    </div>
  );
}

export default function LogsPage() {
  return (
    <Suspense fallback={<div style={{ color: "var(--text-secondary)" }}>Loading...</div>}>
      <LogsContent />
    </Suspense>
  );
}
