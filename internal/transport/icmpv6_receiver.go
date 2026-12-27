package transport

// #include "spoof_transport.h"
import "C"
import (
	"net"
	"sync"
	"sync/atomic"
	"unsafe"
)

// ICMPv6Receiver listens for ICMPv6 Echo Request packets (proto 58) over IPv4.
type ICMPv6Receiver struct {
	handle C.SpoofHandle
	closed atomic.Bool
	pktCh  chan receivedPacket
	doneCh chan struct{}
	wg     sync.WaitGroup
}

func NewICMPv6Receiver(cfg ReceiverConfig) (*ICMPv6Receiver, error) {
	var peerIP *C.uint8_t
	if cfg.PeerSpoofIP != nil {
		ip4 := cfg.PeerSpoofIP.To4()
		if ip4 != nil {
			peerIP = (*C.uint8_t)(unsafe.Pointer(&ip4[0]))
		}
	}

	h := C.spoof_icmpv6_receiver_new(peerIP, C.int32_t(cfg.BufferSize))
	if h == nil {
		return nil, &rawSocketError{msg: "create ICMPv6 recv socket", err: ErrConnectionClosed}
	}

	r := &ICMPv6Receiver{
		handle: h,
		pktCh:  make(chan receivedPacket, 256),
		doneCh: make(chan struct{}),
	}
	r.wg.Add(1)
	go r.readLoop()
	return r, nil
}

func (r *ICMPv6Receiver) readLoop() {
	defer r.wg.Done()
	defer close(r.pktCh)

	buf := make([]byte, 65536)
	var srcIPBuf [4]byte

	for {
		select {
		case <-r.doneCh:
			return
		default:
		}

		n := C.spoof_icmpv6_receiver_recv(
			r.handle,
			(*C.uint8_t)(unsafe.Pointer(&buf[0])),
			C.uintptr_t(len(buf)),
			(*C.uint8_t)(unsafe.Pointer(&srcIPBuf[0])),
		)

		select {
		case <-r.doneCh:
			return
		default:
		}

		if n < 0 {
			if r.closed.Load() {
				return
			}
			continue
		}
		if n == 0 {
			continue
		}

		data := make([]byte, int(n))
		copy(data, buf[:int(n)])

		pkt := receivedPacket{
			data:  data,
			srcIP: net.IPv4(srcIPBuf[0], srcIPBuf[1], srcIPBuf[2], srcIPBuf[3]),
		}

		select {
		case r.pktCh <- pkt:
		case <-r.doneCh:
			return
		default:
			select {
			case <-r.pktCh:
			default:
			}
			select {
			case r.pktCh <- pkt:
			case <-r.doneCh:
				return
			}
		}
	}
}

func (r *ICMPv6Receiver) Receive() ([]byte, net.IP, uint16, error) {
	pkt, ok := <-r.pktCh
	if !ok {
		return nil, nil, 0, ErrConnectionClosed
	}
	return pkt.data, pkt.srcIP, 0, nil
}

func (r *ICMPv6Receiver) Close() error {
	if r.closed.Swap(true) {
		return nil
	}
	close(r.doneCh)
	r.wg.Wait()
	C.spoof_icmpv6_receiver_close(r.handle)
	return nil
}
