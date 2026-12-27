package relay

import (
	"log"
	"net"
	"sync"
	"sync/atomic"
	"time"

	"github.com/ParsaKSH/spoof-tunnel/internal/transport"
)

// LocalConfig configures the local (client) relay.
type LocalConfig struct {
	ListenAddr    string
	RemoteIP      net.IP
	RemotePort    uint16
	RecvPort      uint16
	SpoofIP       net.IP
	SpoofIPs      []net.IP
	SpoofPort     uint16
	PeerSpoofIP   net.IP
	SendTransport string // "tcp", "udp", "icmp", "icmpv6"
	RecvTransport string // "tcp", "udp", "icmp", "icmpv6"
	XDPInterface  string // network interface for XDP (empty = disabled)
	PSK           string // optional pre-shared key for packet authentication
	StatsFile     string // optional JSON stats output path
}

type Local struct {
	cfg     LocalConfig
	udpConn *net.UDPConn
	sender  transport.Sender
	recver  transport.Receiver
	auth    *PacketAuth

	lastAppAddr atomic.Pointer[net.UDPAddr]
	sessionsMu  sync.Mutex
	sessions    map[string]int64

	up        atomic.Uint64
	down      atomic.Uint64
	upPkts    atomic.Uint64
	downPkts  atomic.Uint64
	authDrops atomic.Uint64

	startTime      time.Time
	closed         atomic.Bool
	doneCh         chan struct{}
	wg             sync.WaitGroup
	icmpSuppressed bool
}

func NewLocal(cfg LocalConfig) (*Local, error) {
	if cfg.SendTransport == "" {
		cfg.SendTransport = transport.TransportTCP
	}
	if cfg.RecvTransport == "" {
		cfg.RecvTransport = transport.TransportUDP
	}

	icmpSuppressed := false
	if cfg.RecvTransport == transport.TransportICMP {
		if suppressICMPEchoReply() {
			icmpSuppressed = true
		}
	}

	addr, err := net.ResolveUDPAddr("udp4", cfg.ListenAddr)
	if err != nil {
		if icmpSuppressed {
			restoreICMPEchoReply()
		}
		return nil, err
	}
	udpConn, err := net.ListenUDP("udp4", addr)
	if err != nil {
		if icmpSuppressed {
			restoreICMPEchoReply()
		}
		return nil, err
	}

	senderCfg := transport.SenderConfig{
		SourcePort: cfg.SpoofPort,
		MTU:        1400,
	}
	if len(cfg.SpoofIPs) > 0 {
		senderCfg.SourceIPs = cfg.SpoofIPs
	} else {
		senderCfg.SourceIP = cfg.SpoofIP
	}

	sender, err := transport.NewSender(cfg.SendTransport, senderCfg)
	if err != nil {
		udpConn.Close()
		if icmpSuppressed {
			restoreICMPEchoReply()
		}
		return nil, err
	}

	recver, err := transport.NewReceiver(cfg.RecvTransport, transport.ReceiverConfig{
		ListenPort:   cfg.RecvPort,
		PeerSpoofIP:  cfg.PeerSpoofIP,
		BufferSize:   4 * 1024 * 1024,
		UseXDP:       cfg.XDPInterface != "",
		XDPInterface: cfg.XDPInterface,
	})
	if err != nil {
		udpConn.Close()
		sender.Close()
		if icmpSuppressed {
			restoreICMPEchoReply()
		}
		return nil, err
	}

	return &Local{
		cfg:            cfg,
		udpConn:        udpConn,
		sender:         sender,
		recver:         recver,
		auth:           NewPacketAuth(cfg.PSK),
		sessions:       make(map[string]int64),
		startTime:      time.Now(),
		doneCh:         make(chan struct{}),
		icmpSuppressed: icmpSuppressed,
	}, nil
}

func (l *Local) Run() {
	l.wg.Add(2)
	go func() {
		defer l.wg.Done()
		l.uplinkLoop()
	}()
	go func() {
		defer l.wg.Done()
		l.statsLoop()
	}()
	l.downlinkLoop()
}

func (l *Local) recordClient(addr *net.UDPAddr) {
	l.lastAppAddr.Store(addr)
	now := time.Now().Unix()
	key := addr.String()
	l.sessionsMu.Lock()
	l.sessions[key] = now
	l.sessionsMu.Unlock()
}

func (l *Local) activeClientCount() int {
	cutoff := time.Now().Unix() - 60
	l.sessionsMu.Lock()
	defer l.sessionsMu.Unlock()
	for k, ts := range l.sessions {
		if ts < cutoff {
			delete(l.sessions, k)
		}
	}
	return len(l.sessions)
}

func (l *Local) uplinkLoop() {
	buf := make([]byte, 65536)
	for {
		if l.closed.Load() {
			return
		}
		_ = l.udpConn.SetReadDeadline(time.Now().Add(1 * time.Second))
		n, addr, err := l.udpConn.ReadFromUDP(buf)
		if err != nil {
			if l.closed.Load() {
				return
			}
			continue
		}
		if n == 0 {
			continue
		}
		l.recordClient(addr)
		wire := l.auth.Seal(buf[:n])
		if err := l.sender.Send(wire, l.cfg.RemoteIP, l.cfg.RemotePort); err != nil {
			continue
		}
		l.up.Add(uint64(n))
		l.upPkts.Add(1)
	}
}

func (l *Local) downlinkLoop() {
	for {
		data, _, _, err := l.recver.Receive()
		if err != nil {
			return
		}
		if len(data) == 0 {
			continue
		}
		payload, ok := l.auth.Open(data)
		if !ok {
			l.authDrops.Add(1)
			continue
		}
		appAddr := l.lastAppAddr.Load()
		if appAddr == nil {
			continue
		}
		if _, err := l.udpConn.WriteToUDP(payload, appAddr); err != nil {
			continue
		}
		l.down.Add(uint64(len(payload)))
		l.downPkts.Add(1)
	}
}

func (l *Local) statsLoop() {
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()

	var prevUp, prevDown uint64
	prevTime := time.Now()
	ticks := 0

	for {
		select {
		case <-l.doneCh:
			return
		case now := <-ticker.C:
			up := l.up.Load()
			down := l.down.Load()
			dt := now.Sub(prevTime).Seconds()
			if dt <= 0 {
				dt = 1
			}
			upBps := uint64(float64(up-prevUp) / dt)
			downBps := uint64(float64(down-prevDown) / dt)
			prevUp, prevDown, prevTime = up, down, now

			writeStatsSnapshot(l.cfg.StatsFile, StatsSnapshot{
				Mode:          "local",
				UpBytes:       up,
				DownBytes:     down,
				UpPkts:        l.upPkts.Load(),
				DownPkts:      l.downPkts.Load(),
				UpBps:         upBps,
				DownBps:       downBps,
				AuthDrops:     l.authDrops.Load(),
				ActiveClients: l.activeClientCount(),
				UptimeSec:     int64(now.Sub(l.startTime).Seconds()),
				UpdatedAt:     now.Unix(),
			})

			ticks++
			if ticks%15 == 0 {
				log.Printf("[local] stats: up=%d pkts (%s) | down=%d pkts (%s) | drops=%d",
					l.upPkts.Load(), formatBytes(up),
					l.downPkts.Load(), formatBytes(down),
					l.authDrops.Load())
			}
		}
	}
}

func (l *Local) Close() {
	if l.closed.Swap(true) {
		return
	}
	close(l.doneCh)
	_ = l.udpConn.Close()
	_ = l.sender.Close()
	_ = l.recver.Close()
	l.wg.Wait()
	writeStatsSnapshot(l.cfg.StatsFile, StatsSnapshot{
		Mode:          "local",
		UpBytes:       l.up.Load(),
		DownBytes:     l.down.Load(),
		UpPkts:        l.upPkts.Load(),
		DownPkts:      l.downPkts.Load(),
		AuthDrops:     l.authDrops.Load(),
		ActiveClients: l.activeClientCount(),
		UptimeSec:     int64(time.Since(l.startTime).Seconds()),
		UpdatedAt:     time.Now().Unix(),
	})
	if l.icmpSuppressed {
		restoreICMPEchoReply()
	}
}

func (l *Local) Stats() (up, down uint64) {
	return l.up.Load(), l.down.Load()
}
