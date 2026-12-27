package api

import (
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/ParsaKSH/spoof-tunnel/internal/tester"
	"github.com/ParsaKSH/spoof-tunnel/panel/internal/auth"
	"github.com/ParsaKSH/spoof-tunnel/panel/internal/db"
	"github.com/ParsaKSH/spoof-tunnel/panel/internal/manager"
	"github.com/gin-gonic/gin"
	"github.com/gorilla/websocket"
)

// ── Auth Handlers ──

func (s *Server) handleAuthCheck(c *gin.Context) {
	var count int64
	s.db.Model(&db.User{}).Count(&count)
	c.JSON(http.StatusOK, gin.H{"needs_setup": count == 0})
}

func (s *Server) handleSetup(c *gin.Context) {
	var count int64
	s.db.Model(&db.User{}).Count(&count)
	if count > 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "already set up"})
		return
	}

	var req struct {
		Username string `json:"username" binding:"required"`
		Password string `json:"password" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	hash, err := auth.HashPassword(req.Password)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "hash failed"})
		return
	}

	user := db.User{
		Username:     req.Username,
		PasswordHash: hash,
	}
	if err := s.db.Create(&user).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	token, _ := auth.GenerateToken(user.ID, user.Username)
	c.JSON(http.StatusOK, gin.H{"token": token, "username": user.Username})
}

func (s *Server) handleLogin(c *gin.Context) {
	var req struct {
		Username string `json:"username" binding:"required"`
		Password string `json:"password" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	var user db.User
	if err := s.db.Where("username = ?", req.Username).First(&user).Error; err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "invalid credentials"})
		return
	}

	if !auth.CheckPassword(req.Password, user.PasswordHash) {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "invalid credentials"})
		return
	}

	s.db.Model(&user).Update("last_login", time.Now())

	token, err := auth.GenerateToken(user.ID, user.Username)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "token generation failed"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"token": token, "username": user.Username})
}

func (s *Server) handleMe(c *gin.Context) {
	userID := c.GetUint("user_id")
	var user db.User
	s.db.First(&user, userID)
	c.JSON(http.StatusOK, user)
}

// ── Dashboard & System ──

func (s *Server) handleDashboard(c *gin.Context) {
	var instances []db.TunnelInstance
	s.db.Order("id asc").Find(&instances)

	type instanceInfo struct {
		ID            uint   `json:"id"`
		Name          string `json:"name"`
		Mode          string `json:"mode"`
		SendTransport string `json:"send_transport"`
		RecvTransport string `json:"recv_transport"`
		XDPInterface  string `json:"xdp_interface,omitempty"`
		Status        string `json:"status"`
		Uptime        float64 `json:"uptime"`
		Error         string `json:"error,omitempty"`
		UpBytes       uint64 `json:"up_bytes"`
		DownBytes     uint64 `json:"down_bytes"`
		UpBps         uint64 `json:"up_bps"`
		DownBps       uint64 `json:"down_bps"`
		UpPkts        uint64 `json:"up_pkts"`
		DownPkts      uint64 `json:"down_pkts"`
		AuthDrops     uint64 `json:"auth_drops"`
		ActiveClients int    `json:"active_clients"`
	}

	items := make([]instanceInfo, 0, len(instances))
	var running, stopped, errored int
	var totalUpBytes, totalDownBytes, totalUpBps, totalDownBps uint64

	for _, inst := range instances {
		status, errMsg := s.manager.InstanceStatus(inst.ID)
		uptime := s.manager.InstanceUptime(inst.ID)
		stats := s.manager.InstanceStats(inst.ID)

		totalUpBytes += stats.UpBytes
		totalDownBytes += stats.DownBytes
		totalUpBps += stats.UpBps
		totalDownBps += stats.DownBps

		items = append(items, instanceInfo{
			ID:            inst.ID,
			Name:          inst.Name,
			Mode:          inst.Mode,
			SendTransport: inst.SendTransport,
			RecvTransport: inst.RecvTransport,
			XDPInterface:  inst.XDPInterface,
			Status:        string(status),
			Uptime:        uptime.Seconds(),
			Error:         errMsg,
			UpBytes:       stats.UpBytes,
			DownBytes:     stats.DownBytes,
			UpBps:         stats.UpBps,
			DownBps:       stats.DownBps,
			UpPkts:        stats.UpPkts,
			DownPkts:      stats.DownPkts,
			AuthDrops:     stats.AuthDrops,
			ActiveClients: stats.ActiveClients,
		})
		switch status {
		case "running":
			running++
		case "error":
			errored++
		default:
			stopped++
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"instances":        items,
		"total":            len(instances),
		"running_count":    running,
		"stopped_count":    stopped,
		"error_count":      errored,
		"total_up_bytes":   totalUpBytes,
		"total_down_bytes": totalDownBytes,
		"total_up_bps":     totalUpBps,
		"total_down_bps":   totalDownBps,
	})
}

func (s *Server) handleSystem(c *gin.Context) {
	hostname, _ := os.Hostname()

	var m runtime.MemStats
	runtime.ReadMemStats(&m)

	_, btfErr := os.Stat("/sys/kernel/btf/vmlinux")

	c.JSON(http.StatusOK, gin.H{
		"hostname":      hostname,
		"os":            runtime.GOOS,
		"arch":          runtime.GOARCH,
		"cpus":          runtime.NumCPU(),
		"goroutines":    runtime.NumGoroutine(),
		"memory_mb":     m.Alloc / 1024 / 1024,
		"go_version":    runtime.Version(),
		"panel_version": "3.2.0",
		"xdp_supported": runtime.GOOS == "linux" && btfErr == nil,
	})
}

func (s *Server) handleSystemInterfaces(c *gin.Context) {
	ifaces, err := net.Interfaces()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	type ifaceInfo struct {
		Name  string   `json:"name"`
		Up    bool     `json:"up"`
		Addrs []string `json:"addrs"`
	}

	out := make([]ifaceInfo, 0, len(ifaces))
	for _, iface := range ifaces {
		if iface.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, _ := iface.Addrs()
		addrStrs := make([]string, 0, len(addrs))
		for _, a := range addrs {
			addrStrs = append(addrStrs, a.String())
		}
		out = append(out, ifaceInfo{
			Name:  iface.Name,
			Up:    iface.Flags&net.FlagUp != 0,
			Addrs: addrStrs,
		})
	}

	_, btfErr := os.Stat("/sys/kernel/btf/vmlinux")
	c.JSON(http.StatusOK, gin.H{
		"interfaces":    out,
		"xdp_supported": runtime.GOOS == "linux" && btfErr == nil,
	})
}

// ── Instance CRUD ──

func validateInstance(inst *db.TunnelInstance) error {
	if inst.Mode != "local" && inst.Mode != "remote" {
		return fmt.Errorf("mode must be 'local' or 'remote'")
	}
	validTransport := func(t string) bool {
		return t == "tcp" || t == "udp" || t == "icmp" || t == "icmpv6"
	}
	if !validTransport(inst.SendTransport) {
		return fmt.Errorf("invalid send_transport: %q", inst.SendTransport)
	}
	if !validTransport(inst.RecvTransport) {
		return fmt.Errorf("invalid recv_transport: %q", inst.RecvTransport)
	}
	validPort := func(name string, p int) error {
		if p < 1 || p > 65535 {
			return fmt.Errorf("%s must be between 1 and 65535", name)
		}
		return nil
	}
	if err := validPort("spoof_port", inst.SpoofPort); err != nil {
		return err
	}
	if inst.Mode == "local" {
		if err := validPort("remote_port", inst.RemotePort); err != nil {
			return err
		}
		if err := validPort("recv_port", inst.RecvPort); err != nil {
			return err
		}
		if inst.ListenAddr != "" {
			if _, _, err := net.SplitHostPort(inst.ListenAddr); err != nil {
				return fmt.Errorf("invalid listen_addr %q: %w", inst.ListenAddr, err)
			}
		}
		if inst.RemoteAddr != "" {
			if ip := net.ParseIP(inst.RemoteAddr); ip == nil || ip.To4() == nil {
				return fmt.Errorf("invalid remote_addr IPv4: %q", inst.RemoteAddr)
			}
		}
	} else {
		if err := validPort("listen_port", inst.ListenPort); err != nil {
			return err
		}
		if err := validPort("client_port", inst.ClientPort); err != nil {
			return err
		}
		if inst.ForwardAddr != "" {
			if _, _, err := net.SplitHostPort(inst.ForwardAddr); err != nil {
				return fmt.Errorf("invalid forward_addr %q: %w", inst.ForwardAddr, err)
			}
		}
		if inst.ClientIP != "" {
			if ip := net.ParseIP(inst.ClientIP); ip == nil || ip.To4() == nil {
				return fmt.Errorf("invalid client_ip IPv4: %q", inst.ClientIP)
			}
		}
	}
	if inst.SpoofIP != "" {
		if ip := net.ParseIP(inst.SpoofIP); ip == nil || ip.To4() == nil {
			return fmt.Errorf("invalid spoof_ip IPv4: %q", inst.SpoofIP)
		}
	}
	if inst.PeerSpoofIP != "" {
		if ip := net.ParseIP(inst.PeerSpoofIP); ip == nil || ip.To4() == nil {
			return fmt.Errorf("invalid peer_spoof_ip IPv4: %q", inst.PeerSpoofIP)
		}
	}
	return nil
}

func applyInstanceDefaults(inst *db.TunnelInstance) {
	if strings.TrimSpace(inst.Name) == "" {
		inst.Name = "Tunnel"
	}
	if inst.Mode == "" {
		inst.Mode = "local"
	}
	if inst.SendTransport == "" {
		inst.SendTransport = "tcp"
	}
	if inst.RecvTransport == "" {
		inst.RecvTransport = "udp"
	}
	if inst.SpoofPort == 0 {
		inst.SpoofPort = 443
	}
	if inst.ListenAddr == "" {
		inst.ListenAddr = "127.0.0.1:5000"
	}
	if inst.RemotePort == 0 {
		inst.RemotePort = 8090
	}
	if inst.RecvPort == 0 {
		inst.RecvPort = 5001
	}
	if inst.ListenPort == 0 {
		inst.ListenPort = 8090
	}
	if inst.ForwardAddr == "" {
		inst.ForwardAddr = "127.0.0.1:51820"
	}
	if inst.ClientPort == 0 {
		inst.ClientPort = 5001
	}
}

func (s *Server) handleListInstances(c *gin.Context) {
	var instances []db.TunnelInstance
	s.db.Order("id asc").Find(&instances)

	type instanceWithStatus struct {
		db.TunnelInstance
		Status string                `json:"status"`
		Uptime float64               `json:"uptime"`
		Error  string                `json:"status_error,omitempty"`
		Stats  manager.StatsSnapshot `json:"stats"`
	}

	result := make([]instanceWithStatus, 0, len(instances))
	for _, inst := range instances {
		status, errMsg := s.manager.InstanceStatus(inst.ID)
		uptime := s.manager.InstanceUptime(inst.ID)
		stats := s.manager.InstanceStats(inst.ID)
		result = append(result, instanceWithStatus{
			TunnelInstance: inst,
			Status:         string(status),
			Uptime:         uptime.Seconds(),
			Error:          errMsg,
			Stats:          stats,
		})
	}

	c.JSON(http.StatusOK, result)
}

func (s *Server) handleCreateInstance(c *gin.Context) {
	var inst db.TunnelInstance
	if err := c.ShouldBindJSON(&inst); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	applyInstanceDefaults(&inst)
	if err := validateInstance(&inst); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	inst.ID = 0
	if err := s.db.Create(&inst).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusCreated, inst)
}

func (s *Server) handleGetInstance(c *gin.Context) {
	id, err := parseID(c)
	if err != nil {
		return
	}

	var inst db.TunnelInstance
	if err := s.db.First(&inst, id).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "instance not found"})
		return
	}

	status, errMsg := s.manager.InstanceStatus(id)
	uptime := s.manager.InstanceUptime(id)
	stats := s.manager.InstanceStats(id)

	c.JSON(http.StatusOK, gin.H{
		"instance": inst,
		"status":   string(status),
		"uptime":   uptime.Seconds(),
		"error":    errMsg,
		"stats":    stats,
	})
}

func (s *Server) handleUpdateInstance(c *gin.Context) {
	id, err := parseID(c)
	if err != nil {
		return
	}

	var existing db.TunnelInstance
	if err := s.db.First(&existing, id).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "instance not found"})
		return
	}

	createdAt := existing.CreatedAt
	if err := c.ShouldBindJSON(&existing); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	existing.ID = id
	existing.CreatedAt = createdAt
	applyInstanceDefaults(&existing)
	if err := validateInstance(&existing); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	if err := s.db.Save(&existing).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, existing)
}

func (s *Server) handleDeleteInstance(c *gin.Context) {
	id, err := parseID(c)
	if err != nil {
		return
	}

	s.manager.RemoveInstance(id)

	if err := s.db.Delete(&db.TunnelInstance{}, id).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// ── Instance AutoStart ──

func (s *Server) handleInstanceAutoStart(c *gin.Context) {
	id, err := parseID(c)
	if err != nil {
		return
	}

	var req struct {
		Enabled bool `json:"enabled"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	var inst db.TunnelInstance
	if err := s.db.First(&inst, id).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "instance not found"})
		return
	}

	if err := s.db.Model(&db.TunnelInstance{}).Where("id = ?", id).Update("enabled", req.Enabled).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"ok": true, "enabled": req.Enabled})
}

// ── Instance Control & Telemetry ──

func (s *Server) handleInstanceStart(c *gin.Context) {
	id, err := parseID(c)
	if err != nil {
		return
	}
	if err := s.manager.StartInstance(id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"status": "started"})
}

func (s *Server) handleInstanceStop(c *gin.Context) {
	id, err := parseID(c)
	if err != nil {
		return
	}
	if err := s.manager.StopInstance(id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"status": "stopped"})
}

func (s *Server) handleInstanceRestart(c *gin.Context) {
	id, err := parseID(c)
	if err != nil {
		return
	}
	if err := s.manager.RestartInstance(id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"status": "restarted"})
}

func (s *Server) handleInstanceStatus(c *gin.Context) {
	id, err := parseID(c)
	if err != nil {
		return
	}
	status, errMsg := s.manager.InstanceStatus(id)
	c.JSON(http.StatusOK, gin.H{
		"status": string(status),
		"error":  errMsg,
		"uptime": s.manager.InstanceUptime(id).Seconds(),
	})
}

func (s *Server) handleInstanceStats(c *gin.Context) {
	id, err := parseID(c)
	if err != nil {
		return
	}
	status, errMsg := s.manager.InstanceStatus(id)
	c.JSON(http.StatusOK, gin.H{
		"status": string(status),
		"error":  errMsg,
		"uptime": s.manager.InstanceUptime(id).Seconds(),
		"stats":  s.manager.InstanceStats(id),
	})
}

func (s *Server) handleInstancePeerConfig(c *gin.Context) {
	id, err := parseID(c)
	if err != nil {
		return
	}
	var inst db.TunnelInstance
	if err := s.db.First(&inst, id).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "instance not found"})
		return
	}

	var peer map[string]interface{}
	if inst.Mode == "local" {
		peer = map[string]interface{}{
			"mode":           "remote",
			"listen_port":    inst.RemotePort,
			"forward":        "127.0.0.1:51820",
			"client_ip":      "<LOCAL_SERVER_PUBLIC_IP>",
			"client_port":    inst.RecvPort,
			"spoof_ip":       firstNonEmpty(inst.PeerSpoofIP, "<SERVER_SPOOF_IP>"),
			"spoof_port":     inst.RemotePort,
			"peer_spoof_ip":  inst.SpoofIP,
			"send_transport": inst.RecvTransport,
			"recv_transport": inst.SendTransport,
		}
	} else {
		peer = map[string]interface{}{
			"mode":           "local",
			"listen":         "127.0.0.1:5000",
			"remote":         "<REMOTE_SERVER_PUBLIC_IP>",
			"remote_port":    inst.ListenPort,
			"recv_port":      inst.ClientPort,
			"spoof_ip":       firstNonEmpty(inst.PeerSpoofIP, "<CLIENT_SPOOF_IP>"),
			"spoof_port":     443,
			"peer_spoof_ip":  inst.SpoofIP,
			"send_transport": inst.RecvTransport,
			"recv_transport": inst.SendTransport,
		}
	}
	if strings.TrimSpace(inst.PSK) != "" {
		peer["psk"] = inst.PSK
	}
	c.JSON(http.StatusOK, gin.H{"peer_config": peer})
}

// WebSocket log streaming per instance
var upgrader = websocket.Upgrader{
	CheckOrigin: func(r *http.Request) bool {
		origin := r.Header.Get("Origin")
		if origin == "" {
			return true
		}
		u, err := url.Parse(origin)
		if err != nil {
			return false
		}
		return strings.EqualFold(u.Host, r.Host)
	},
}

func (s *Server) handleInstanceLogs(c *gin.Context) {
	id, err := parseID(c)
	if err != nil {
		return
	}

	conn, err := upgrader.Upgrade(c.Writer, c.Request, nil)
	if err != nil {
		return
	}
	defer conn.Close()

	for _, line := range s.manager.InstanceLogs(id, 100) {
		_ = conn.WriteMessage(websocket.TextMessage, []byte(line))
	}

	subID, logCh := s.manager.SubscribeLogs(id)
	defer s.manager.UnsubscribeLogs(id, subID)

	done := make(chan struct{})
	go func() {
		for {
			if _, _, err := conn.ReadMessage(); err != nil {
				close(done)
				return
			}
		}
	}()

	for {
		select {
		case line, ok := <-logCh:
			if !ok {
				return
			}
			if err := conn.WriteMessage(websocket.TextMessage, []byte(line)); err != nil {
				return
			}
		case <-done:
			return
		}
	}
}

// ── Instance Spoof IPs ──

func (s *Server) handleGetInstanceSpoofIPs(c *gin.Context) {
	id, err := parseID(c)
	if err != nil {
		return
	}

	var inst db.TunnelInstance
	if err := s.db.First(&inst, id).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "instance not found"})
		return
	}

	content := strings.TrimSpace(inst.SpoofIPList)
	count := 0
	if content != "" {
		count = len(strings.Split(content, "\n"))
	}

	c.JSON(http.StatusOK, gin.H{"content": content, "count": count})
}

func (s *Server) handleSetInstanceSpoofIPs(c *gin.Context) {
	id, err := parseID(c)
	if err != nil {
		return
	}

	var req struct {
		Content string `json:"content"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	content := strings.TrimSpace(req.Content)
	if err := s.db.Model(&db.TunnelInstance{}).Where("id = ?", id).Update("spoof_ip_list", content).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	count := 0
	if content != "" {
		count = len(strings.Split(content, "\n"))
	}

	c.JSON(http.StatusOK, gin.H{"ok": true, "count": count})
}

// ── Tester Handlers ──

func isSafeTesterFilePath(rawPath, configDir string) (string, error) {
	if strings.Contains(rawPath, "..") {
		return "", fmt.Errorf("path traversal is not allowed")
	}
	cleaned := filepath.Clean(rawPath)
	if !filepath.IsAbs(cleaned) {
		return "", fmt.Errorf("file_path must be an absolute path")
	}
	allowedRoots := []string{"/etc/spoof-panel", "/tmp", "/opt", "/root"}
	if configDir != "" {
		allowedRoots = append(allowedRoots, filepath.Clean(configDir))
	}
	allowed := false
	for _, root := range allowedRoots {
		if cleaned == root || strings.HasPrefix(cleaned, root+string(filepath.Separator)) {
			allowed = true
			break
		}
	}
	if !allowed {
		return "", fmt.Errorf("file_path must reside under /etc/spoof-panel, /tmp, /opt, or /root")
	}
	info, err := os.Stat(cleaned)
	if err != nil {
		return "", err
	}
	if !info.Mode().IsRegular() {
		return "", fmt.Errorf("file_path must point to a regular file")
	}
	return cleaned, nil
}

func (s *Server) handleTesterStart(c *gin.Context) {
	var req struct {
		Mode          string  `json:"mode" binding:"required"`
		Protocol      string  `json:"protocol" binding:"required"`
		IPList        string  `json:"ip_list"`
		FilePath      string  `json:"file_path"`
		DstIP         string  `json:"dst_ip"`
		DstPort       int     `json:"dst_port"`
		Timeout       int     `json:"timeout"`
		PacketCount   int     `json:"packet_count"`
		MaxPacketLoss float64 `json:"max_packet_loss"`
		Concurrency   int     `json:"concurrency"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	if req.Protocol != "icmp" && req.Protocol != "tcp" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "protocol must be 'icmp' or 'tcp'"})
		return
	}
	if req.Mode == "sender" {
		if ip := net.ParseIP(req.DstIP); ip == nil || ip.To4() == nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "valid IPv4 dst_ip is required for sender mode"})
			return
		}
	}

	var ranges *tester.IPRangeSet
	var err error

	if req.FilePath != "" {
		safePath, errPath := isSafeTesterFilePath(req.FilePath, s.manager.ConfigDir())
		if errPath != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid file_path: " + errPath.Error()})
			return
		}
		f, errFile := os.Open(safePath)
		if errFile != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "cannot open file path: " + errFile.Error()})
			return
		}
		defer f.Close()
		ranges, err = tester.ParseIPRangesFromReader(f)
	} else if req.IPList != "" {
		ranges, err = tester.ParseIPRangesFromString(req.IPList)
	} else {
		c.JSON(http.StatusBadRequest, gin.H{"error": "either ip_list or file_path must be provided"})
		return
	}

	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid IP list: " + err.Error()})
		return
	}

	if ranges.Total() == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "IP list is empty"})
		return
	}

	cfg := tester.TesterConfig{
		Mode:          req.Mode,
		Protocol:      req.Protocol,
		DstIP:         req.DstIP,
		DstPort:       req.DstPort,
		Timeout:       req.Timeout,
		PacketCount:   req.PacketCount,
		MaxPacketLoss: req.MaxPacketLoss,
		Concurrency:   req.Concurrency,
	}

	switch req.Mode {
	case "sender":
		if err := s.tester.RunSender(cfg, ranges); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
			return
		}
	case "receiver":
		if err := s.tester.RunReceiver(cfg, ranges); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
			return
		}
	default:
		c.JSON(http.StatusBadRequest, gin.H{"error": "mode must be 'sender' or 'receiver'"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"status": "started", "ip_count": ranges.Total()})
}

func (s *Server) handleTesterStatus(c *gin.Context) {
	state := s.tester.State()
	if state.Status == "done" || (state.Status == "running" && state.Mode == "receiver") {
		results, err := s.tester.Results()
		if err == nil {
			state.Results = results
		}
	}
	c.JSON(http.StatusOK, state)
}

func (s *Server) handleTesterStop(c *gin.Context) {
	s.tester.Stop()
	c.JSON(http.StatusOK, gin.H{"status": "stopped"})
}

func (s *Server) handleTesterResults(c *gin.Context) {
	state := s.tester.State()
	results, _ := s.tester.Results()
	c.JSON(http.StatusOK, gin.H{
		"status":  state.Status,
		"results": results,
	})
}

func (s *Server) handleTesterDownload(c *gin.Context) {
	passedIPs, err := s.tester.PassedIPs()
	if err != nil || len(passedIPs) == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": "no results"})
		return
	}

	content := strings.Join(passedIPs, "\n") + "\n"
	c.Header("Content-Disposition", "attachment; filename=spoof-ips.txt")
	c.Data(http.StatusOK, "text/plain", []byte(content))
}

func (s *Server) handleTesterUpload(c *gin.Context) {
	const maxUploadBytes = 10 << 20 // 10 MB
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxUploadBytes)

	file, _, err := c.Request.FormFile("file")
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "upload failed (max 10 MB): " + err.Error()})
		return
	}
	defer file.Close()

	data, err := io.ReadAll(io.LimitReader(file, maxUploadBytes+1))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "read file: " + err.Error()})
		return
	}
	if len(data) > maxUploadBytes {
		c.JSON(http.StatusRequestEntityTooLarge, gin.H{"error": "file exceeds 10 MB limit"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"content": string(data)})
}

func (s *Server) handleTesterApply(c *gin.Context) {
	id, err := parseID(c)
	if err != nil {
		return
	}
	var inst db.TunnelInstance
	if err := s.db.First(&inst, id).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "instance not found"})
		return
	}

	passedIPs, err := s.tester.PassedIPs()
	if err != nil || len(passedIPs) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "no passed IPs available from tester"})
		return
	}

	content := strings.Join(passedIPs, "\n")
	if err := s.db.Model(&db.TunnelInstance{}).Where("id = ?", id).Update("spoof_ip_list", content).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"ok": true, "count": len(passedIPs), "instance_id": id})
}

// ── Settings ──

func (s *Server) handleChangePassword(c *gin.Context) {
	userID := c.GetUint("user_id")
	var req struct {
		OldPassword string `json:"old_password" binding:"required"`
		NewPassword string `json:"new_password" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if len(req.NewPassword) < 6 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "new password must be at least 6 characters"})
		return
	}

	var user db.User
	if err := s.db.First(&user, userID).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "user not found"})
		return
	}

	if !auth.CheckPassword(req.OldPassword, user.PasswordHash) {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "wrong password"})
		return
	}

	hash, err := auth.HashPassword(req.NewPassword)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "hash failed"})
		return
	}
	s.db.Model(&user).Update("password_hash", hash)

	token, _ := auth.GenerateToken(user.ID, user.Username)
	c.JSON(http.StatusOK, gin.H{"ok": true, "token": token})
}

// ── Helpers ──

func parseID(c *gin.Context) (uint, error) {
	idStr := c.Param("id")
	id, err := strconv.ParseUint(idStr, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid id"})
		return 0, err
	}
	return uint(id), nil
}

func firstNonEmpty(a, b string) string {
	if strings.TrimSpace(a) != "" {
		return a
	}
	return b
}
