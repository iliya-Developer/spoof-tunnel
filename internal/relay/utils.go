package relay

import (
	"encoding/json"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sync"
)

var (
	icmpSuppressMu    sync.Mutex
	icmpSuppressCount int
)

// StatsSnapshot represents live tunnel telemetry written periodically for the panel.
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

func writeStatsSnapshot(path string, snap StatsSnapshot) {
	if path == "" {
		return
	}
	data, err := json.Marshal(snap)
	if err != nil {
		return
	}
	_ = os.MkdirAll(filepath.Dir(path), 0755)
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0644); err == nil {
		_ = os.Rename(tmp, path)
	}
}

// suppressICMPEchoReply disables kernel automatic ICMP echo replies with ref-counting
// so multiple concurrent ICMP tunnels do not clobber each other on shutdown.
func suppressICMPEchoReply() bool {
	icmpSuppressMu.Lock()
	defer icmpSuppressMu.Unlock()

	if icmpSuppressCount > 0 {
		icmpSuppressCount++
		return true
	}

	switch runtime.GOOS {
	case "linux":
		err := exec.Command("sysctl", "-w", "net.ipv4.icmp_echo_ignore_all=1").Run()
		if err != nil {
			log.Printf("[warn] failed to suppress ICMP echo replies: %v", err)
			return false
		}
		log.Printf("[info] suppressed kernel ICMP echo replies (sysctl net.ipv4.icmp_echo_ignore_all=1)")
		icmpSuppressCount = 1
		return true
	case "freebsd", "openbsd":
		err := exec.Command("sysctl", "net.inet.icmp.bmcastecho=0").Run()
		if err != nil {
			log.Printf("[warn] failed to suppress ICMP echo replies on %s: %v", runtime.GOOS, err)
			return false
		}
		log.Printf("[info] suppressed kernel ICMP echo replies (sysctl net.inet.icmp.bmcastecho=0)")
		icmpSuppressCount = 1
		return true
	default:
		log.Printf("[warn] ICMP echo reply suppression not supported on %s", runtime.GOOS)
		return false
	}
}

// restoreICMPEchoReply re-enables kernel automatic ICMP echo replies when the last ICMP tunnel stops.
func restoreICMPEchoReply() {
	icmpSuppressMu.Lock()
	defer icmpSuppressMu.Unlock()

	if icmpSuppressCount <= 0 {
		return
	}
	icmpSuppressCount--
	if icmpSuppressCount > 0 {
		return
	}

	switch runtime.GOOS {
	case "linux":
		err := exec.Command("sysctl", "-w", "net.ipv4.icmp_echo_ignore_all=0").Run()
		if err != nil {
			log.Printf("[warn] failed to restore ICMP echo replies: %v", err)
			return
		}
		log.Printf("[info] restored kernel ICMP echo replies (sysctl net.ipv4.icmp_echo_ignore_all=0)")
	case "freebsd", "openbsd":
		err := exec.Command("sysctl", "net.inet.icmp.bmcastecho=1").Run()
		if err != nil {
			log.Printf("[warn] failed to restore ICMP echo replies on %s: %v", runtime.GOOS, err)
			return
		}
		log.Printf("[info] restored kernel ICMP echo replies")
	}
}

// formatBytes formats byte count to human-readable string.
func formatBytes(b uint64) string {
	const (
		KB = 1024
		MB = KB * 1024
		GB = MB * 1024
	)
	switch {
	case b >= GB:
		return fmt.Sprintf("%.2f GB", float64(b)/float64(GB))
	case b >= MB:
		return fmt.Sprintf("%.2f MB", float64(b)/float64(MB))
	case b >= KB:
		return fmt.Sprintf("%.2f KB", float64(b)/float64(KB))
	default:
		return fmt.Sprintf("%d B", b)
	}
}
