package relay

import (
	"log"
	"net"
	"sync"
	"sync/atomic"
	"time"

	"github.com/ParsaKSH/spoof-tunnel/internal/transport"
)

// RemoteConfig configures the remote (server) relay.
type RemoteConfig struct {
	ListenPort    uint16
	ForwardAddr   string
	ClientIP      net.IP
	ClientPort    uint16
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

type Remote struct {
	cfg     RemoteConfig
	recver  transport.Receiver
	sender  transport.Sender
	udpConn *net.UDPConn
	fwdAddr *net.UDPAddr
	auth    *PacketAuth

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

func NewRemote(cfg RemoteConfig) (*Remote, error) {
	if cfg.SendTransport == "" {
		cfg.SendTransport = transport.TransportUDP
	}
	if cfg.RecvTransport == "" {
		cfg.RecvTransport = transport.TransportTCP
	}

	icmpSuppressed := false
	if cfg.RecvTransport == transport.TransportICMP {
		if suppressICMPEchoReply() {
			icmpSuppressed = true
		}
	}

	recver, err := transport.NewReceiver(cfg.RecvTransport, transport.ReceiverConfig{
		ListenPort:   cfg.ListenPort,
		PeerSpoofIP:  cfg.PeerSpoofIP,
		BufferSize:   4 * 1024 * 1024,
		UseXDP:       cfg.XDPInterface != "",
		XDPInterface: cfg.XDPInterface,
	})
	if err != nil {
		if icmpSuppressed {
			restoreICMPEchoReply()
		}
		return nil, err
	}

	fwdAddr, err := net.ResolveUDPAddr("udp4", cfg.ForwardAddr)
	if err != nil {
		recver.Close()
		if icmpSuppressed {
			restoreICMPEchoReply()
		}
		return nil, err
	}

	udpConn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4zero, Port: 0})
	if err != nil {
		recver.Close()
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
		recver.Close()
		udpConn.Close()
		if icmpSuppressed {
			restoreICMPEchoReply()
		}
		return nil, err
	}

	return &Remote{
		cfg:            cfg,
		recver:         recver,
		sender:         sender,
		udpConn:        udpConn,
		fwdAddr:        fwdAddr,
		auth:           NewPacketAuth(cfg.PSK),
		startTime:      time.Now(),
		doneCh:         make(chan struct{}),
		icmpSuppressed: icmpSuppressed,
	}, nil
}

func (r *Remote) Run() {
	r.wg.Add(2)
	go func() {
		defer r.wg.Done()
		r.uplinkLoop()
	}()
	go func() {
		defer r.wg.Done()
		r.statsLoop()
	}()
	r.downlinkLoop()
}

func (r *Remote) uplinkLoop() {
	for {
		data, _, _, err := r.recver.Receive()
		if err != nil {
			return
		}
		if len(data) == 0 {
			continue
		}
		payload, ok := r.auth.Open(data)
		if !ok {
			r.authDrops.Add(1)
			continue
		}
		if _, err := r.udpConn.WriteToUDP(payload, r.fwdAddr); err != nil {
			continue
		}
		r.up.Add(uint64(len(payload)))
		r.upPkts.Add(1)
	}
}

func (r *Remote) downlinkLoop() {
	buf := make([]byte, 65536)
	for {
		if r.closed.Load() {
			return
		}
		_ = r.udpConn.SetReadDeadline(time.Now().Add(1 * time.Second))
		n, _, err := r.udpConn.ReadFromUDP(buf)
		if err != nil {
			if r.closed.Load() {
				return
			}
			continue
		}
		if n == 0 {
			continue
		}
		wire := r.auth.Seal(buf[:n])
		if err := r.sender.Send(wire, r.cfg.ClientIP, r.cfg.ClientPort); err != nil {
			continue
		}
		r.down.Add(uint64(n))
		r.downPkts.Add(1)
	}
}

func (r *Remote) statsLoop() {
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()

	var prevUp, prevDown uint64
	prevTime := time.Now()
	ticks := 0

	for {
		select {
		case <-r.doneCh:
			return
		case now := <-ticker.C:
			up := r.up.Load()
			down := r.down.Load()
			dt := now.Sub(prevTime).Seconds()
			if dt <= 0 {
				dt = 1
			}
			upBps := uint64(float64(up-prevUp) / dt)
			downBps := uint64(float64(down-prevDown) / dt)
			prevUp, prevDown, prevTime = up, down, now

			writeStatsSnapshot(r.cfg.StatsFile, StatsSnapshot{
				Mode:          "remote",
				UpBytes:       up,
				DownBytes:     down,
				UpPkts:        r.upPkts.Load(),
				DownPkts:      r.downPkts.Load(),
				UpBps:         upBps,
				DownBps:       downBps,
				AuthDrops:     r.authDrops.Load(),
				ActiveClients: 1,
				UptimeSec:     int64(now.Sub(r.startTime).Seconds()),
				UpdatedAt:     now.Unix(),
			})

			ticks++
			if ticks%15 == 0 {
				log.Printf("[remote] stats: up=%d pkts (%s) | down=%d pkts (%s) | drops=%d",
					r.upPkts.Load(), formatBytes(up),
					r.downPkts.Load(), formatBytes(down),
					r.authDrops.Load())
			}
		}
	}
}

func (r *Remote) Close() {
	if r.closed.Swap(true) {
		return
	}
	close(r.doneCh)
	_ = r.recver.Close()
	_ = r.sender.Close()
	_ = r.udpConn.Close()
	r.wg.Wait()
	writeStatsSnapshot(r.cfg.StatsFile, StatsSnapshot{
		Mode:          "remote",
		UpBytes:       r.up.Load(),
		DownBytes:     r.down.Load(),
		UpPkts:        r.upPkts.Load(),
		DownPkts:      r.downPkts.Load(),
		AuthDrops:     r.authDrops.Load(),
		ActiveClients: 1,
		UptimeSec:     int64(time.Since(r.startTime).Seconds()),
		UpdatedAt:     time.Now().Unix(),
	})
	if r.icmpSuppressed {
		restoreICMPEchoReply()
	}
}

func (r *Remote) Stats() (up, down uint64) {
	return r.up.Load(), r.down.Load()
}
