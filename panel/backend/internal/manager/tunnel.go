package manager

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/ParsaKSH/spoof-tunnel/panel/internal/db"
	"gorm.io/gorm"
)

// TunnelStatus represents the tunnel process status
type TunnelStatus string

const (
	StatusStopped  TunnelStatus = "stopped"
	StatusRunning  TunnelStatus = "running"
	StatusStarting TunnelStatus = "starting"
	StatusError    TunnelStatus = "error"
)

// StatsSnapshot mirrors the JSON stats written by the spoof core binary.
type StatsSnapshot struct {
	Mode          string `json:"mode"`
	UpBytes       uint64 `json:"up_bytes"`
	DownBytes     uint64 `json:"down_bytes"`
	UpPkts        uint64 `json:"up_pkts"`
	DownPkts      uint64 `json:"down_pkts"`
	UpBps         uint64 `json:"up_bps"`
	DownBps       uint64 `json:"down_bps"`
	AuthDrops     uint64 `json:"auth_drops"`
	ActiveClients int    `json:"active_clients"`
	UptimeSec     int64  `json:"uptime_sec"`
	UpdatedAt     int64  `json:"updated_at"`
}

// Instance represents a single running tunnel process
type Instance struct {
	ID        uint
	cmd       *exec.Cmd
	waitDone  chan struct{}
	status    TunnelStatus
	error     string
	mu        sync.Mutex
	logLines  []string
	logMu     sync.RWMutex
	maxLogs   int
	startTime time.Time

	// Log broadcasting to multiple WebSocket subscribers
	subMu sync.Mutex
	subID int
	subs  map[int]chan string
}

func newInstance(id uint) *Instance {
	return &Instance{
		ID:       id,
		status:   StatusStopped,
		logLines: make([]string, 0, 1000),
		maxLogs:  1000,
		subs:     make(map[int]chan string),
	}
}

// Manager manages multiple tunnel instances
type Manager struct {
	db         *gorm.DB
	binaryPath string
	configDir  string
	instances  map[uint]*Instance
	mu         sync.RWMutex
}

// NewManager creates a new multi-instance tunnel manager
func NewManager(database *gorm.DB, binaryPath, configDir string) *Manager {
	return &Manager{
		db:         database,
		binaryPath: binaryPath,
		configDir:  configDir,
		instances:  make(map[uint]*Instance),
	}
}

// getInstance returns or creates an Instance tracker for the given ID
func (m *Manager) getInstance(id uint) *Instance {
	m.mu.Lock()
	defer m.mu.Unlock()
	inst, ok := m.instances[id]
	if !ok {
		inst = newInstance(id)
		m.instances[id] = inst
	}
	return inst
}

// InstanceStatus returns current status for an instance
func (m *Manager) InstanceStatus(id uint) (TunnelStatus, string) {
	inst := m.getInstance(id)
	inst.mu.Lock()
	defer inst.mu.Unlock()
	return inst.status, inst.error
}

// InstanceStats reads the latest live stats snapshot for an instance.
func (m *Manager) InstanceStats(id uint) StatsSnapshot {
	status, _ := m.InstanceStatus(id)
	if status != StatusRunning {
		return StatsSnapshot{}
	}
	data, err := os.ReadFile(m.statsFilePath(id))
	if err != nil {
		return StatsSnapshot{}
	}
	var snap StatsSnapshot
	if err := json.Unmarshal(data, &snap); err != nil {
		return StatsSnapshot{}
	}
	return snap
}

// StartInstance starts a tunnel instance
func (m *Manager) StartInstance(id uint) error {
	inst := m.getInstance(id)
	inst.mu.Lock()
	defer inst.mu.Unlock()

	if inst.status == StatusRunning || inst.status == StatusStarting {
		return fmt.Errorf("instance %d already running", id)
	}

	var cfg db.TunnelInstance
	if err := m.db.First(&cfg, id).Error; err != nil {
		return fmt.Errorf("instance %d not found: %w", id, err)
	}

	configPath, err := m.generateConfig(cfg)
	if err != nil {
		return fmt.Errorf("generate config: %w", err)
	}

	if strings.TrimSpace(cfg.SpoofIPList) != "" {
		spoofPath := m.spoofIPFilePath(id)
		_ = os.MkdirAll(filepath.Dir(spoofPath), 0755)
		if err := os.WriteFile(spoofPath, []byte(strings.TrimSpace(cfg.SpoofIPList)+"\n"), 0644); err != nil {
			return fmt.Errorf("write spoof IPs: %w", err)
		}
	}

	_ = os.Remove(m.statsFilePath(id))
	inst.status = StatusStarting

	cmd := exec.Command(m.binaryPath, "run", "--config", configPath)
	cmd.Env = append(os.Environ(), "GODEBUG=madvdontneed=1")

	stdout, err := cmd.StdoutPipe()
	if err != nil {
		inst.status = StatusError
		inst.error = err.Error()
		return err
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		inst.status = StatusError
		inst.error = err.Error()
		return err
	}

	if err := cmd.Start(); err != nil {
		inst.status = StatusError
		inst.error = err.Error()
		return err
	}

	waitDone := make(chan struct{})
	inst.cmd = cmd
	inst.waitDone = waitDone
	inst.status = StatusRunning
	inst.error = ""
	inst.startTime = time.Now()

	inst.logMu.Lock()
	inst.logLines = make([]string, 0, 1000)
	inst.logMu.Unlock()

	go streamLogs(inst, stdout)
	go streamLogs(inst, stderr)

	go func() {
		err := cmd.Wait()
		inst.mu.Lock()
		if inst.cmd == cmd {
			if inst.status == StatusRunning {
				inst.status = StatusStopped
				if err != nil {
					inst.status = StatusError
					inst.error = err.Error()
				}
			}
			inst.cmd = nil
			inst.waitDone = nil
		}
		inst.mu.Unlock()
		close(waitDone)
	}()

	log.Printf("[manager] started instance %d (%s)", id, cfg.Name)
	return nil
}

// StopInstance gracefully stops a tunnel instance (SIGTERM first, then SIGKILL after 3s)
// and waits for the process to exit so XDP/sysctl cleanup completes before returning.
func (m *Manager) StopInstance(id uint) error {
	inst := m.getInstance(id)
	inst.mu.Lock()
	cmd := inst.cmd
	waitDone := inst.waitDone
	if cmd == nil || cmd.Process == nil {
		inst.status = StatusStopped
		inst.mu.Unlock()
		return nil
	}
	inst.status = StatusStopped
	proc := cmd.Process
	inst.mu.Unlock()

	log.Printf("[manager] stopping instance %d (SIGTERM)", id)
	_ = proc.Signal(syscall.SIGTERM)

	if waitDone != nil {
		select {
		case <-waitDone:
			return nil
		case <-time.After(3 * time.Second):
			log.Printf("[manager] instance %d did not exit after SIGTERM, sending SIGKILL", id)
			_ = proc.Kill()
			select {
			case <-waitDone:
			case <-time.After(2 * time.Second):
			}
		}
	}
	return nil
}

// RestartInstance stops and waits for full exit before starting again.
func (m *Manager) RestartInstance(id uint) error {
	if err := m.StopInstance(id); err != nil {
		return err
	}
	return m.StartInstance(id)
}

// InstanceUptime returns uptime for an instance
func (m *Manager) InstanceUptime(id uint) time.Duration {
	inst := m.getInstance(id)
	inst.mu.Lock()
	defer inst.mu.Unlock()
	if inst.status != StatusRunning {
		return 0
	}
	return time.Since(inst.startTime)
}

// InstanceLogs returns recent log lines for an instance
func (m *Manager) InstanceLogs(id uint, n int) []string {
	inst := m.getInstance(id)
	inst.logMu.RLock()
	defer inst.logMu.RUnlock()

	if n <= 0 || n > len(inst.logLines) {
		n = len(inst.logLines)
	}
	start := len(inst.logLines) - n
	result := make([]string, n)
	copy(result, inst.logLines[start:])
	return result
}

// SubscribeLogs creates a new log subscription channel for an instance
func (m *Manager) SubscribeLogs(id uint) (int, <-chan string) {
	inst := m.getInstance(id)
	inst.subMu.Lock()
	defer inst.subMu.Unlock()
	inst.subID++
	ch := make(chan string, 100)
	inst.subs[inst.subID] = ch
	return inst.subID, ch
}

// UnsubscribeLogs removes a log subscription
func (m *Manager) UnsubscribeLogs(id uint, subID int) {
	inst := m.getInstance(id)
	inst.subMu.Lock()
	defer inst.subMu.Unlock()
	if ch, ok := inst.subs[subID]; ok {
		close(ch)
		delete(inst.subs, subID)
	}
}

// RemoveInstance cleans up instance state after deletion
func (m *Manager) RemoveInstance(id uint) {
	_ = m.StopInstance(id)
	m.mu.Lock()
	inst, ok := m.instances[id]
	delete(m.instances, id)
	m.mu.Unlock()

	if ok {
		inst.subMu.Lock()
		for subID, ch := range inst.subs {
			close(ch)
			delete(inst.subs, subID)
		}
		inst.subMu.Unlock()
	}

	_ = os.Remove(m.configFilePath(id))
	_ = os.Remove(m.spoofIPFilePath(id))
	_ = os.Remove(m.statsFilePath(id))
}

// StopAll stops all running instances
func (m *Manager) StopAll() {
	m.mu.RLock()
	ids := make([]uint, 0, len(m.instances))
	for id := range m.instances {
		ids = append(ids, id)
	}
	m.mu.RUnlock()

	for _, id := range ids {
		_ = m.StopInstance(id)
	}
}

// AllStatuses returns status for all known instances
func (m *Manager) AllStatuses() map[uint]TunnelStatus {
	m.mu.RLock()
	defer m.mu.RUnlock()
	result := make(map[uint]TunnelStatus, len(m.instances))
	for id, inst := range m.instances {
		inst.mu.Lock()
		result[id] = inst.status
		inst.mu.Unlock()
	}
	return result
}

// BinaryPath returns the path to the spoof binary
func (m *Manager) BinaryPath() string {
	return m.binaryPath
}

// ConfigDir returns the panel data/config directory
func (m *Manager) ConfigDir() string {
	return m.configDir
}

// ── Internal ──

func (m *Manager) configFilePath(id uint) string {
	return filepath.Join(m.configDir, fmt.Sprintf("tunnel-config-%d.json", id))
}

func (m *Manager) spoofIPFilePath(id uint) string {
	return filepath.Join(m.configDir, fmt.Sprintf("spoof-ips-%d.txt", id))
}

func (m *Manager) statsFilePath(id uint) string {
	return filepath.Join(m.configDir, fmt.Sprintf("stats-%d.json", id))
}

func (m *Manager) generateConfig(cfg db.TunnelInstance) (string, error) {
	tunnelCfg := map[string]interface{}{
		"mode":           cfg.Mode,
		"send_transport": cfg.SendTransport,
		"recv_transport": cfg.RecvTransport,
		"spoof_ip":       cfg.SpoofIP,
		"spoof_port":     cfg.SpoofPort,
		"peer_spoof_ip":  cfg.PeerSpoofIP,
		"stats_file":     m.statsFilePath(cfg.ID),
	}

	if strings.TrimSpace(cfg.PSK) != "" {
		tunnelCfg["psk"] = cfg.PSK
	}

	if strings.TrimSpace(cfg.XDPInterface) != "" {
		tunnelCfg["xdp_interface"] = cfg.XDPInterface
	}

	if strings.TrimSpace(cfg.SpoofIPList) != "" {
		spoofPath := m.spoofIPFilePath(cfg.ID)
		tunnelCfg["spoof_ip_file"] = spoofPath
	}

	switch cfg.Mode {
	case "local":
		tunnelCfg["listen"] = cfg.ListenAddr
		tunnelCfg["remote"] = cfg.RemoteAddr
		tunnelCfg["remote_port"] = cfg.RemotePort
		tunnelCfg["recv_port"] = cfg.RecvPort
	case "remote":
		tunnelCfg["listen_port"] = cfg.ListenPort
		tunnelCfg["forward"] = cfg.ForwardAddr
		tunnelCfg["client_ip"] = cfg.ClientIP
		tunnelCfg["client_port"] = cfg.ClientPort
	}

	data, err := json.MarshalIndent(tunnelCfg, "", "  ")
	if err != nil {
		return "", err
	}

	configPath := m.configFilePath(cfg.ID)
	_ = os.MkdirAll(filepath.Dir(configPath), 0755)

	log.Printf("[manager] writing config for instance %d to %s", cfg.ID, configPath)
	return configPath, os.WriteFile(configPath, data, 0600)
}

func streamLogs(inst *Instance, reader io.Reader) {
	scanner := bufio.NewScanner(reader)
	scanner.Buffer(make([]byte, 4096), 65536)

	for scanner.Scan() {
		line := scanner.Text()

		inst.logMu.Lock()
		inst.logLines = append(inst.logLines, line)
		if len(inst.logLines) > inst.maxLogs {
			inst.logLines = inst.logLines[len(inst.logLines)-inst.maxLogs:]
		}
		inst.logMu.Unlock()

		inst.subMu.Lock()
		for _, ch := range inst.subs {
			select {
			case ch <- line:
			default:
			}
		}
		inst.subMu.Unlock()
	}
}
