package transport

import (
	"net"
	"testing"
	"time"
)

func TestSenderConfigValidateAndGetIPList(t *testing.T) {
	var cfg SenderConfig
	if err := cfg.Validate(); err != ErrNoSourceIP {
		t.Fatalf("expected ErrNoSourceIP, got %v", err)
	}

	ip1 := net.ParseIP("1.1.1.1")
	cfg.SourceIP = ip1
	if err := cfg.Validate(); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if cfg.MTU != 1400 {
		t.Fatalf("expected default MTU 1400, got %d", cfg.MTU)
	}
	if got := cfg.GetIPList(); len(got) != 1 || !got[0].Equal(ip1) {
		t.Fatalf("unexpected GetIPList: %v", got)
	}

	ip2 := net.ParseIP("8.8.8.8")
	cfg.SourceIPs = []net.IP{ip1, ip2}
	if got := cfg.GetIPList(); len(got) != 2 {
		t.Fatalf("expected 2 IPs, got %d", len(got))
	}
}

func TestUDPReceiverCloseRaceFree(t *testing.T) {
	recver, err := NewUDPReceiver(ReceiverConfig{
		ListenPort: 0,
		BufferSize: 65536,
	})
	if err != nil {
		t.Fatalf("NewUDPReceiver: %v", err)
	}

	localAddr := recver.udpConn.LocalAddr().(*net.UDPAddr)
	senderConn, err := net.DialUDP("udp4", nil, &net.UDPAddr{
		IP:   net.IPv4(127, 0, 0, 1),
		Port: localAddr.Port,
	})
	if err != nil {
		recver.Close()
		t.Fatalf("DialUDP: %v", err)
	}
	defer senderConn.Close()

	stopSend := make(chan struct{})
	go func() {
		payload := []byte("hello-spoof")
		for {
			select {
			case <-stopSend:
				return
			default:
				_, _ = senderConn.Write(payload)
				time.Sleep(time.Millisecond)
			}
		}
	}()

	data, _, _, err := recver.Receive()
	if err != nil || string(data) != "hello-spoof" {
		close(stopSend)
		recver.Close()
		t.Fatalf("unexpected receive: data=%q err=%v", string(data), err)
	}

	// Close while packets are actively arriving — must not panic or race.
	if err := recver.Close(); err != nil {
		close(stopSend)
		t.Fatalf("Close: %v", err)
	}
	// Idempotent second Close
	if err := recver.Close(); err != nil {
		close(stopSend)
		t.Fatalf("second Close: %v", err)
	}
	close(stopSend)
}
