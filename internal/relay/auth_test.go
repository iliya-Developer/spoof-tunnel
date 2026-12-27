package relay

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestPacketAuthSealAndOpen(t *testing.T) {
	// Disabled mode is pass-through
	noAuth := NewPacketAuth("")
	raw := []byte("wireguard-handshake")
	if got := noAuth.Seal(raw); !bytes.Equal(got, raw) {
		t.Fatalf("expected pass-through seal")
	}
	if opened, ok := noAuth.Open(raw); !ok || !bytes.Equal(opened, raw) {
		t.Fatalf("expected pass-through open")
	}

	// Enabled mode authenticates and rejects tampering / wrong key
	a1 := NewPacketAuth("my-strong-psk")
	a2 := NewPacketAuth("my-strong-psk")
	wrong := NewPacketAuth("wrong-psk")

	sealed := a1.Seal(raw)
	if len(sealed) != len(raw)+authHeaderSize {
		t.Fatalf("unexpected sealed length: %d", len(sealed))
	}
	opened, ok := a2.Open(sealed)
	if !ok || !bytes.Equal(opened, raw) {
		t.Fatalf("expected valid open, got ok=%v", ok)
	}

	if _, ok := wrong.Open(sealed); ok {
		t.Fatalf("expected wrong PSK to fail")
	}

	tampered := append([]byte(nil), sealed...)
	tampered[len(tampered)-1] ^= 0xFF
	if _, ok := a2.Open(tampered); ok {
		t.Fatalf("expected tampered packet to fail")
	}
}

func TestWriteStatsSnapshot(t *testing.T) {
	dir := t.TempDir()
	p := filepath.Join(dir, "stats.json")
	writeStatsSnapshot(p, StatsSnapshot{
		Mode:      "local",
		UpBytes:   1024,
		DownBytes: 2048,
		UpPkts:    10,
		DownPkts:  20,
	})
	data, err := os.ReadFile(p)
	if err != nil {
		t.Fatal(err)
	}
	var got StatsSnapshot
	if err := json.Unmarshal(data, &got); err != nil {
		t.Fatal(err)
	}
	if got.UpBytes != 1024 || got.DownBytes != 2048 || got.Mode != "local" {
		t.Fatalf("unexpected snapshot: %+v", got)
	}
}
