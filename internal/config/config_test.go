package config

import (
	"os"
	"path/filepath"
	"testing"
)

func TestMergeLocalAndRemoteIncludesXDPAndPSK(t *testing.T) {
	cfg := &Config{
		Mode:          "local",
		Remote:        "1.2.3.4",
		SpoofIP:       "5.6.7.8",
		XDPInterface:  "ens3",
		PSK:           "secret-key",
		StatsFile:     "/tmp/stats.json",
		SendTransport: "tcp",
		RecvTransport: "udp",
	}

	_, remote, _, _, spoofIP, _, _, _, sendT, recvT, xdp, psk, stats := cfg.MergeLocal("", "", 0, 0, "", 0, "", "", "", "", "", "", "")
	if remote != "1.2.3.4" || spoofIP != "5.6.7.8" || sendT != "tcp" || recvT != "udp" {
		t.Fatalf("unexpected merge values: remote=%s spoof=%s send=%s recv=%s", remote, spoofIP, sendT, recvT)
	}
	if xdp != "ens3" || psk != "secret-key" || stats != "/tmp/stats.json" {
		t.Fatalf("expected xdp/psk/stats merged, got xdp=%q psk=%q stats=%q", xdp, psk, stats)
	}

	// CLI override wins
	_, _, _, _, _, _, _, _, _, _, xdp2, psk2, _ := cfg.MergeRemote(0, "", "9.9.9.9", 0, "", 0, "", "", "", "", "eth0", "override", "")
	if xdp2 != "eth0" || psk2 != "override" {
		t.Fatalf("expected CLI override to win, got xdp=%q psk=%q", xdp2, psk2)
	}
}

func TestLoadIPListFile(t *testing.T) {
	dir := t.TempDir()
	p := filepath.Join(dir, "ips.txt")
	if err := os.WriteFile(p, []byte("# comment\n1.1.1.1\n\n8.8.8.8\n"), 0644); err != nil {
		t.Fatal(err)
	}
	ips, err := LoadIPListFile(p)
	if err != nil {
		t.Fatalf("LoadIPListFile: %v", err)
	}
	if len(ips) != 2 || ips[0].String() != "1.1.1.1" || ips[1].String() != "8.8.8.8" {
		t.Fatalf("unexpected IPs: %v", ips)
	}
}
