package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"github.com/ParsaKSH/spoof-tunnel/panel/internal/auth"
	"github.com/ParsaKSH/spoof-tunnel/panel/internal/db"
	"github.com/ParsaKSH/spoof-tunnel/panel/internal/manager"
)

func newTestServer(t *testing.T) (*Server, string) {
	t.Helper()
	dir := t.TempDir()
	database, err := db.InitDB(filepath.Join(dir, "test.db"))
	if err != nil {
		t.Fatalf("InitDB: %v", err)
	}
	auth.SetSecret("test-secret-key-1234567890")
	mgr := manager.NewManager(database, "/bin/true", dir)
	srv := NewServer(database, mgr, "/secret123")
	return srv, "/secret123/api"
}

func doJSON(t *testing.T, srv *Server, method, path, token string, body interface{}) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatal(err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	w := httptest.NewRecorder()
	srv.Router().ServeHTTP(w, req)
	return w
}

func TestPanelAuthCRUDValidationAndSecurity(t *testing.T) {
	srv, base := newTestServer(t)

	// 1. Auth check -> needs_setup=true
	w := doJSON(t, srv, "GET", base+"/auth/check", "", nil)
	if w.Code != http.StatusOK || !bytes.Contains(w.Body.Bytes(), []byte(`"needs_setup":true`)) {
		t.Fatalf("unexpected auth/check: %d %s", w.Code, w.Body.String())
	}

	// 2. Setup admin user
	w = doJSON(t, srv, "POST", base+"/auth/setup", "", map[string]string{
		"username": "admin",
		"password": "strongpassword",
	})
	if w.Code != http.StatusOK {
		t.Fatalf("setup failed: %d %s", w.Code, w.Body.String())
	}
	var setupResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &setupResp)
	if setupResp.Token == "" {
		t.Fatalf("expected JWT token from setup")
	}

	// 3. Protected route without token -> 401
	w = doJSON(t, srv, "GET", base+"/dashboard", "", nil)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", w.Code)
	}

	// 4. Invalid instance validation -> 400
	w = doJSON(t, srv, "POST", base+"/instances", setupResp.Token, map[string]interface{}{
		"name":           "Bad",
		"mode":           "invalid-mode",
		"send_transport": "tcp",
		"recv_transport": "udp",
	})
	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid mode, got %d %s", w.Code, w.Body.String())
	}

	// 5. Create valid local instance with PSK
	w = doJSON(t, srv, "POST", base+"/instances", setupResp.Token, map[string]interface{}{
		"name":           "DE-Node",
		"mode":           "local",
		"send_transport": "tcp",
		"recv_transport": "udp",
		"remote_addr":    "198.51.100.10",
		"remote_port":    8090,
		"recv_port":      5001,
		"spoof_ip":       "203.0.113.5",
		"spoof_port":     443,
		"psk":            "tunnel-psk-123",
	})
	if w.Code != http.StatusCreated {
		t.Fatalf("create instance failed: %d %s", w.Code, w.Body.String())
	}

	// 6. Peer config generation
	w = doJSON(t, srv, "GET", base+"/instances/1/peer-config", setupResp.Token, nil)
	if w.Code != http.StatusOK || !bytes.Contains(w.Body.Bytes(), []byte(`"mode":"remote"`)) || !bytes.Contains(w.Body.Bytes(), []byte(`"psk":"tunnel-psk-123"`)) {
		t.Fatalf("unexpected peer-config: %d %s", w.Code, w.Body.String())
	}

	// 7. Tester path traversal rejected
	w = doJSON(t, srv, "POST", base+"/tester/start", setupResp.Token, map[string]interface{}{
		"mode":      "receiver",
		"protocol":  "icmp",
		"file_path": "/etc/passwd",
	})
	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for /etc/passwd path traversal, got %d %s", w.Code, w.Body.String())
	}

	// 8. System interfaces endpoint
	w = doJSON(t, srv, "GET", base+"/system/interfaces", setupResp.Token, nil)
	if w.Code != http.StatusOK || !bytes.Contains(w.Body.Bytes(), []byte(`"interfaces"`)) {
		t.Fatalf("unexpected system/interfaces: %d %s", w.Code, w.Body.String())
	}
}
