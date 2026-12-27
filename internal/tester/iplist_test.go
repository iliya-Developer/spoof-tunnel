package tester

import (
	"encoding/binary"
	"net"
	"testing"
)

func TestParseIPRangesAndCIDR(t *testing.T) {
	set, err := ParseIPRangesFromString("192.168.1.1\n10.0.0.0/30\n172.16.0.1-172.16.0.3\n")
	if err != nil {
		t.Fatalf("ParseIPRangesFromString: %v", err)
	}
	if set.Total() != 8 {
		t.Fatalf("expected 8 IPs, got %d", set.Total())
	}
	ipU32 := binary.BigEndian.Uint32(net.ParseIP("10.0.0.2").To4())
	if !set.Contains(ipU32) {
		t.Fatalf("expected 10.0.0.2 in set")
	}
	missU32 := binary.BigEndian.Uint32(net.ParseIP("10.0.0.5").To4())
	if set.Contains(missU32) {
		t.Fatalf("did not expect 10.0.0.5 in set")
	}

	// /0 CIDR must not overflow
	all, err := ParseIPRangesFromString("0.0.0.0/0\n")
	if err != nil {
		t.Fatalf("0.0.0.0/0 failed: %v", err)
	}
	if all.Total() != 1<<32 {
		t.Fatalf("expected 2^32 total for /0, got %d", all.Total())
	}
}

func TestBuildPackets(t *testing.T) {
	src := net.ParseIP("1.2.3.4")
	dst := net.ParseIP("5.6.7.8")
	syn := BuildTCPSyn(src, dst, 443)
	if len(syn) != 40 || syn[9] != 6 || syn[33] != 0x02 {
		t.Fatalf("unexpected TCP SYN packet")
	}
	icmp := BuildICMPEcho(src, dst, 1, 2)
	if len(icmp) != 28 || icmp[9] != 1 || icmp[20] != 8 {
		t.Fatalf("unexpected ICMP Echo packet")
	}
}
