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
      <div className="title-row">
        <div className="title-left">
          <h1>{t("tester_title")}</h1>
          <p className="title-sub">{t("tester_sub")}</p>
        </div>
      </div>

      <div className="tabs" role="tablist">
        <button type="button" className="tab-btn" role="tab" aria-selected={tab === "receiver"} onClick={() => { setTab("receiver"); setError(""); }}>
          Receiver (Remote Server)
        </button>
        <button type="button" className="tab-btn" role="tab" aria-selected={tab === "sender"} onClick={() => { setTab("sender"); setError(""); }}>
          Sender (Local Server)
        </button>
      </div>

      <div className="grid">
        <div className="panel span-5" data-ui>
          <div className="panel-head">
            <h2>{tab === "receiver" ? "Receiver Config" : "Sender Config"}</h2>
          </div>

          <div className="login-form">
            <div className="field">
              <label>Protocol</label>
              <select className="input" value={protocol} onChange={(e) => setProtocol(e.target.value)}>
                <option value="icmp">ICMP</option>
                <option value="tcp">TCP</option>
              </select>
            </div>

            {tab === "sender" && (
              <div className="form-grid">
                <div className="field">
                  <label>Destination IP (Receiver)</label>
                  <input className="input" value={dstIP} onChange={(e) => setDstIP(e.target.value)} placeholder="1.2.3.4" />
                </div>
                <div className="field">
                  <label>Concurrency</label>
                  <input className="input" type="number" value={concurrency} onChange={(e) => setConcurrency(+e.target.value)} min={1} max={1000} />
                </div>
              </div>
            )}

            {protocol === "tcp" && (
              <div className="field">
                <label>{tab === "sender" ? "Destination Port" : "Filter Port (0 = all)"}</label>
                <input className="input" type="number" value={dstPort} onChange={(e) => setDstPort(+e.target.value)} />
              </div>
            )}

            <div className="form-grid">
              {tab === "receiver" && (
                <div className="field">
                  <label>Timeout (seconds)</label>
                  <input className="input" type="number" value={timeout} onChange={(e) => setTimeout_(+e.target.value)} min={5} max={300} />
                </div>
              )}
              <div className="field">
                <label>Packets Per IP</label>
                <input className="input" type="number" value={packetCount} onChange={(e) => setPacketCount(+e.target.value)} min={1} max={100} />
              </div>
            </div>

            {tab === "receiver" && (
              <div className="field">
                <label>Max Packet Loss: <strong className="num">{maxLoss}%</strong></label>
                <input type="range" min={0} max={100} value={maxLoss} onChange={(e) => setMaxLoss(+e.target.value)} style={{ accentColor: "var(--accent)" }} />
              </div>
            )}

            <div className="field">
              <label>IP List Source</label>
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
              <div className="field">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <label>Source IPs (IP, CIDR, range)</label>
                  <button type="button" className="btn xs" onClick={() => fileInputRef.current?.click()}>Upload File</button>
                  <input type="file" ref={fileInputRef} onChange={handleFileUpload} style={{ display: "none" }} accept=".txt,.csv,.list" />
                </div>
                <textarea
                  className="input ltr"
                  value={ipList}
                  onChange={(e) => setIpList(e.target.value)}
                  placeholder={"1.1.1.1\n10.0.0.0/24\n192.168.1.1-192.168.1.100"}
                  style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 12 }}
                />
              </div>
            ) : (
              <div className="field">
                <label>Server File Path (under /etc/spoof-tunnel, /opt, /root, /tmp)</label>
                <input className="input" value={serverFilePath} onChange={(e) => setServerFilePath(e.target.value)} placeholder="/etc/spoof-tunnel/ips.txt" />
              </div>
            )}

            {error && <div className="login-error">{error}</div>}

            {state.status !== "running" ? (
              <button type="button" className="btn primary" onClick={handleStart} disabled={loading}>
                {loading ? "Starting..." : `Start ${tab === "receiver" ? "Receiver" : "Sender"}`}
              </button>
            ) : (
              <button type="button" className="btn danger" onClick={handleStop}>
                Stop Test
              </button>
            )}
          </div>
        </div>

        <div className="panel span-7" data-ui>
          <div className="panel-head">
            <h2>Status & Results</h2>
            <span className={`pill ${state.status === "running" ? "pos" : state.status === "done" ? "pos" : ""}`}>
              {state.status.toUpperCase()} {state.mode ? `(${state.mode})` : ""}
            </span>
          </div>

          {state.status === "running" && (
            <div style={{ marginBottom: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6, fontSize: 12 }}>
                <span style={{ color: "var(--muted)" }}>Progress</span>
                <span className="num">{state.progress}%</span>
              </div>
              <div style={{ height: 6, background: "var(--raised)", borderRadius: 3, overflow: "hidden" }}>
                <div style={{ width: `${state.progress}%`, height: "100%", background: "var(--accent)", transition: "width 0.4s" }} />
              </div>
            </div>
          )}

          {state.error && <div className="login-error" style={{ marginBottom: 16 }}>{state.error}</div>}

          {(results.length > 0 || state.recv_count > 0) ? (
            <>
              <div className="kpis" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", marginBottom: 16 }}>
                <div className="kpi">
                  <div className="kpi-label">Total IPs</div>
                  <div className="kpi-value num">{totalIPs}</div>
                </div>
                <div className="kpi">
                  <div className="kpi-label">Passed</div>
                  <div className="kpi-value num" style={{ color: "var(--positive)" }}>{passedCount}</div>
                </div>
                <div className="kpi">
                  <div className="kpi-label">Received</div>
                  <div className="kpi-value num">{receivedCount}</div>
                </div>
              </div>

              <div className="toolbar">
                <div className="toolbar-group">
                  <button type="button" className="btn sm" onClick={handleCopyPassedIPs}>Copy Passed IPs</button>
                  <button type="button" className="btn sm" onClick={handleDownloadPassedIPs}>Download .txt</button>
                </div>
                {instances.length > 0 && passedCount > 0 && (
                  <div className="toolbar-group">
                    <select
                      className="input"
                      value={applyTargetId}
                      onChange={(e) => setApplyTargetId(Number(e.target.value))}
                      style={{ minHeight: 32, padding: "4px 8px", width: "auto" }}
                    >
                      {instances.map((inst) => (
                        <option key={inst.id} value={inst.id}>{inst.name}</option>
                      ))}
                    </select>
                    <button type="button" className="btn sm primary" onClick={handleApplyToTunnel}>
                      Apply to Tunnel
                    </button>
                  </div>
                )}
              </div>

              <div className="table-wrap" style={{ maxHeight: 360, overflowY: "auto" }}>
                <table>
                  <thead>
                    <tr>
                      <th>IP Address</th>
                      <th className="n">Received</th>
                      <th className="n">Loss</th>
                      <th className="n">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.map((r, i) => (
                      <tr key={i}>
                        <td className="num"><code>{r.ip}</code></td>
                        <td className="n num">{r.received}/{r.sent}</td>
                        <td className="n num" style={{ color: r.loss_pct <= 10 ? "var(--positive)" : r.loss_pct <= 30 ? "var(--warning)" : "var(--negative)" }}>
                          {r.loss_pct.toFixed(1)}%
                        </td>
                        <td className="n">
                          <span className={`pill ${r.passed ? "pos" : "neg"}`}>{r.passed ? "PASS" : "FAIL"}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="empty">
              <div>
                <p>Start a test to inspect spoofable source IPs.</p>
                <p className="panel-meta" style={{ marginTop: 6 }}>Run Receiver on the remote server first, then Sender on the local server.</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
