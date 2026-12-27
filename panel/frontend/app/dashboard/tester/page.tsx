"use client";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useUI } from "@/lib/i18n";

type TesterResult = {
  ip: string;
  received: number;
  sent: number;
  loss_pct: number;
  passed: boolean;
};

type TesterState = {
  status: string;
  mode: string;
  error?: string;
  progress: number;
  total_ips: number;
  passed_count: number;
  recv_count: number;
  results: TesterResult[];
};

type InstanceItem = {
  id: number;
  name: string;
  mode: string;
};

export default function TesterPage() {
  const { t, toast } = useUI();
  const [tab, setTab] = useState<"receiver" | "sender">("receiver");
  const [state, setState] = useState<TesterState>({
    status: "idle",
    mode: "",
    progress: 0,
    total_ips: 0,
    passed_count: 0,
    recv_count: 0,
    results: [],
  });
  const [instances, setInstances] = useState<InstanceItem[]>([]);
  const [applyTargetId, setApplyTargetId] = useState<number>(0);
  const [inputType, setInputType] = useState<"text" | "file_path">("text");
  const [ipList, setIpList] = useState("");
  const [serverFilePath, setServerFilePath] = useState("");
  const [protocol, setProtocol] = useState("icmp");
  const [dstIP, setDstIP] = useState("");
  const [dstPort, setDstPort] = useState(80);
  const [timeout, setTimeout_] = useState(30);
  const [packetCount, setPacketCount] = useState(10);
  const [maxLoss, setMaxLoss] = useState(20);
  const [concurrency, setConcurrency] = useState(100);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.listInstances().then((list: InstanceItem[]) => {
      setInstances(list || []);
      if (list && list.length > 0) setApplyTargetId(list[0].id);
    }).catch(() => {});
    api.testerStatus().then((s) => {
      if (s && s.status) setState({ ...s, results: s.results || [] });
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (state.status === "running") {
      pollRef.current = setInterval(async () => {
        try {
          const s = await api.testerStatus();
          setState({ ...s, results: s.results || [] });
          if (s.status !== "running" && pollRef.current) {
            clearInterval(pollRef.current);
          }
        } catch {}
      }, 2000);
    }
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [state.status]);

  const handleStart = async () => {
    if (inputType === "text" && !ipList.trim()) { setError("Enter source IPs"); return; }
    if (inputType === "file_path" && !serverFilePath.trim()) { setError("Enter server file path"); return; }
    if (tab === "sender" && !dstIP.trim()) { setError("Enter destination IP"); return; }
    setError("");
    setLoading(true);
    try {
      await api.testerStart({
        mode: tab,
        protocol,
        ip_list: inputType === "text" ? ipList : "",
        file_path: inputType === "file_path" ? serverFilePath : "",
        dst_ip: dstIP,
        dst_port: dstPort,
        timeout,
        packet_count: packetCount,
        max_packet_loss: maxLoss,
        concurrency,
      });
      setState({ status: "running", mode: tab, progress: 0, total_ips: 0, passed_count: 0, recv_count: 0, results: [] });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleStop = async () => {
    try {
      await api.testerStop();
      setState((prev) => ({ ...prev, status: "idle" }));
    } catch {}
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const result = await api.testerUpload(file);
      setIpList(result.content);
      toast("IP list uploaded");
    } catch (err: any) {
      setError(err.message);
    }
    e.target.value = "";
  };

  const results = state.results || [];
  const passedCount = state.passed_count || results.filter((r) => r.passed).length;
  const totalIPs = state.total_ips || results.length;
  const receivedCount = results.length;

  const handleCopyPassedIPs = () => {
    const ips = results.filter((r) => r.passed).map((r) => r.ip).join("\n");
    navigator.clipboard?.writeText(ips);
    toast(t("copied"));
  };

  const handleDownloadPassedIPs = () => {
    const ips = results.filter((r) => r.passed).map((r) => r.ip).join("\n") + "\n";
    const blob = new Blob([ips], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "spoof-ips.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleApplyToTunnel = async () => {
    if (!applyTargetId) return;
    try {
      const res = await api.testerApply(applyTargetId);
      toast(`Applied ${res.applied_count} passed IPs to tunnel`);
    } catch (err: any) {
      toast(err.message);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t("tester_title")}</h1>
          <p className="page-sub">{t("tester_sub")}</p>
        </div>
      </div>

      <div className="tabs-bar" role="tablist">
        <button type="button" className={`tab-pill ${tab === "receiver" ? "active" : ""}`} role="tab" aria-selected={tab === "receiver"} onClick={() => { setTab("receiver"); setError(""); }}>
          Receiver (Remote Server)
        </button>
        <button type="button" className={`tab-pill ${tab === "sender" ? "active" : ""}`} role="tab" aria-selected={tab === "sender"} onClick={() => { setTab("sender"); setError(""); }}>
          Sender (Local Server)
        </button>
      </div>

      <div className="responsive-grid">
        <div className="glass-card">
          <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 16 }}>
            {tab === "receiver" ? "Receiver Config" : "Sender Config"}
          </h2>

          <div style={{ display: "grid", gap: 14 }}>
            <div>
              <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>Protocol</label>
              <select className="input" value={protocol} onChange={(e) => setProtocol(e.target.value)}>
                <option value="icmp">ICMP</option>
                <option value="tcp">TCP</option>
              </select>
            </div>

            {tab === "sender" && (
              <div className="responsive-grid" style={{ gap: 12 }}>
                <div>
                  <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>Destination IP (Receiver)</label>
                  <input className="input" value={dstIP} onChange={(e) => setDstIP(e.target.value)} placeholder="1.2.3.4" />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>Concurrency</label>
                  <input className="input" type="number" value={concurrency} onChange={(e) => setConcurrency(+e.target.value)} min={1} max={1000} />
                </div>
              </div>
            )}

            {protocol === "tcp" && (
              <div>
                <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>
                  {tab === "sender" ? "Destination Port" : "Filter Port (0 = all)"}
                </label>
                <input className="input" type="number" value={dstPort} onChange={(e) => setDstPort(+e.target.value)} />
              </div>
            )}

            <div className="responsive-grid" style={{ gap: 12 }}>
              {tab === "receiver" && (
                <div>
                  <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>Timeout (seconds)</label>
                  <input className="input" type="number" value={timeout} onChange={(e) => setTimeout_(+e.target.value)} min={5} max={300} />
                </div>
              )}
              <div>
                <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>Packets Per IP</label>
                <input className="input" type="number" value={packetCount} onChange={(e) => setPacketCount(+e.target.value)} min={1} max={100} />
              </div>
            </div>

            {tab === "receiver" && (
              <div>
                <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>
                  Max Packet Loss: <strong className="num" style={{ color: "var(--text-primary)" }}>{maxLoss}%</strong>
                </label>
                <input type="range" min={0} max={100} value={maxLoss} onChange={(e) => setMaxLoss(+e.target.value)} style={{ width: "100%", accentColor: "var(--accent)" }} />
              </div>
            )}

            <div>
              <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 8 }}>IP List Source</label>
              <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                  <input type="radio" checked={inputType === "text"} onChange={() => setInputType("text")} />
                  Manual / Upload
                </label>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                  <input type="radio" checked={inputType === "file_path"} onChange={() => setInputType("file_path")} />
                  Server File Path
                </label>
              </div>
            </div>

            {inputType === "text" ? (
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                  <label style={{ fontSize: 12, color: "var(--text-secondary)" }}>Source IPs (IP, CIDR, range)</label>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => fileInputRef.current?.click()}>Upload File</button>
                  <input type="file" ref={fileInputRef} onChange={handleFileUpload} style={{ display: "none" }} accept=".txt,.csv,.list" />
                </div>
                <textarea
                  className="input ltr"
                  value={ipList}
                  onChange={(e) => setIpList(e.target.value)}
                  placeholder={"1.1.1.1\n10.0.0.0/24\n192.168.1.1-192.168.1.100"}
                  style={{ minHeight: 120, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 12 }}
                />
              </div>
            ) : (
              <div>
                <label style={{ display: "block", fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>
                  Server File Path (under /etc/spoof-tunnel, /opt, /root, /tmp)
                </label>
                <input className="input" value={serverFilePath} onChange={(e) => setServerFilePath(e.target.value)} placeholder="/etc/spoof-tunnel/ips.txt" />
              </div>
            )}

            {error && (
              <div style={{ padding: "8px 12px", borderRadius: 8, background: "rgba(239,68,68,0.14)", border: "1px solid var(--danger)", color: "#f87171", fontSize: 13 }}>
                {error}
              </div>
            )}

            {state.status !== "running" ? (
              <button type="button" className="btn btn-primary" onClick={handleStart} disabled={loading}>
                {loading ? "Starting..." : `Start ${tab === "receiver" ? "Receiver" : "Sender"}`}
              </button>
            ) : (
              <button type="button" className="btn btn-danger" onClick={handleStop}>
                Stop Test
              </button>
            )}
          </div>
        </div>

        <div className="glass-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 8 }}>
            <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>Status & Results</h2>
            <span className={`badge ${state.status === "running" || state.status === "done" ? "badge-success" : "badge-neutral"}`}>
              {state.status} {state.mode ? `(${state.mode})` : ""}
            </span>
          </div>

          {state.status === "running" && (
            <div style={{ marginBottom: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6, fontSize: 12 }}>
                <span style={{ color: "var(--text-secondary)" }}>Progress</span>
                <span className="num" style={{ color: "var(--accent-hover)" }}>{state.progress}%</span>
              </div>
              <div style={{ height: 6, background: "var(--bg-secondary)", borderRadius: 3, overflow: "hidden" }}>
                <div style={{ width: `${state.progress}%`, height: "100%", background: "linear-gradient(90deg, var(--accent), #8b5cf6)", transition: "width 0.4s" }} />
              </div>
            </div>
          )}

          {state.error && (
            <div style={{ padding: "8px 12px", borderRadius: 8, background: "rgba(239,68,68,0.14)", border: "1px solid var(--danger)", color: "#f87171", fontSize: 13, marginBottom: 16 }}>
              {state.error}
            </div>
          )}

          {(results.length > 0 || state.recv_count > 0) ? (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10, marginBottom: 16 }}>
                <div style={{ background: "var(--bg-secondary)", borderRadius: 10, padding: 12, textAlign: "center" }}>
                  <div className="num" style={{ fontSize: 22, fontWeight: 700 }}>{totalIPs}</div>
                  <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>Total IPs</div>
                </div>
                <div style={{ background: "rgba(34,197,94,0.12)", borderRadius: 10, padding: 12, textAlign: "center" }}>
                  <div className="num" style={{ fontSize: 22, fontWeight: 700, color: "var(--success)" }}>{passedCount}</div>
                  <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>Passed</div>
                </div>
                <div style={{ background: "rgba(99,102,241,0.12)", borderRadius: 10, padding: 12, textAlign: "center" }}>
                  <div className="num" style={{ fontSize: 22, fontWeight: 700, color: "var(--accent-hover)" }}>{receivedCount}</div>
                  <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>Received</div>
                </div>
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={handleCopyPassedIPs}>Copy Passed IPs</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={handleDownloadPassedIPs}>Download .txt</button>
                </div>
                {instances.length > 0 && passedCount > 0 && (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <select
                      className="input"
                      value={applyTargetId}
                      onChange={(e) => setApplyTargetId(Number(e.target.value))}
                      style={{ width: "auto", padding: "6px 28px 6px 10px", fontSize: 12 }}
                    >
                      {instances.map((inst) => (
                        <option key={inst.id} value={inst.id}>{inst.name}</option>
                      ))}
                    </select>
                    <button type="button" className="btn btn-primary btn-sm" onClick={handleApplyToTunnel}>
                      Apply to Tunnel
                    </button>
                  </div>
                )}
              </div>

              <div className="table-wrap" style={{ maxHeight: 360, overflowY: "auto", border: "1px solid var(--border)", borderRadius: 10 }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>IP Address</th>
                      <th>Received</th>
                      <th>Loss</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.map((r, i) => (
                      <tr key={i}>
                        <td className="num"><code>{r.ip}</code></td>
                        <td className="num">{r.received}/{r.sent}</td>
                        <td className="num" style={{ color: r.loss_pct <= 10 ? "var(--success)" : r.loss_pct <= 30 ? "var(--warning)" : "var(--danger)", fontWeight: 600 }}>
                          {r.loss_pct.toFixed(1)}%
                        </td>
                        <td>
                          <span className={`badge ${r.passed ? "badge-success" : "badge-danger"}`}>{r.passed ? "PASS" : "FAIL"}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div style={{ textAlign: "center", padding: "40px 16px", color: "var(--text-secondary)" }}>
              <p>Start a test to inspect spoofable source IPs.</p>
              <p style={{ fontSize: 12, marginTop: 6 }}>Run Receiver on the remote server first, then Sender on the local server.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
