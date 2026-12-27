package relay

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/binary"
	"sync/atomic"
)

const (
	authMagic0     = 'S'
	authMagic1     = 'P'
	authHeaderSize = 14 // [magic:2][seq:4][hmac_trunc:8]
)

// PacketAuth provides optional lightweight HMAC-SHA256 packet authentication.
// When PSK is empty, Seal and Open are zero-overhead pass-throughs.
type PacketAuth struct {
	enabled bool
	key     [32]byte
	seq     atomic.Uint32
}

func NewPacketAuth(psk string) *PacketAuth {
	if psk == "" {
		return &PacketAuth{enabled: false}
	}
	return &PacketAuth{
		enabled: true,
		key:     sha256.Sum256([]byte(psk)),
	}
}

func (a *PacketAuth) Enabled() bool {
	return a != nil && a.enabled
}

func (a *PacketAuth) Seal(payload []byte) []byte {
	if a == nil || !a.enabled {
		return payload
	}
	out := make([]byte, authHeaderSize+len(payload))
	out[0] = authMagic0
	out[1] = authMagic1
	seq := a.seq.Add(1)
	binary.BigEndian.PutUint32(out[2:6], seq)
	copy(out[authHeaderSize:], payload)

	mac := hmac.New(sha256.New, a.key[:])
	mac.Write(out[:6])
	mac.Write(payload)
	sum := mac.Sum(nil)
	copy(out[6:authHeaderSize], sum[:8])
	return out
}

func (a *PacketAuth) Open(pkt []byte) ([]byte, bool) {
	if a == nil || !a.enabled {
		return pkt, true
	}
	if len(pkt) <= authHeaderSize || pkt[0] != authMagic0 || pkt[1] != authMagic1 {
		return nil, false
	}
	payload := pkt[authHeaderSize:]
	mac := hmac.New(sha256.New, a.key[:])
	mac.Write(pkt[:6])
	mac.Write(payload)
	expected := mac.Sum(nil)
	if !hmac.Equal(pkt[6:authHeaderSize], expected[:8]) {
		return nil, false
	}
	return payload, true
}
