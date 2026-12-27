#!/bin/bash

# Spoof Tunnel + Panel Installer
# Usage:
#   Install:   bash <(curl -Ls https://raw.githubusercontent.com/iliya-Developer/spoof-tunnel/main/panel/install.sh)
#   Custom:    bash install.sh --user admin --pass MySecret123 --port 2053
#   Upgrade:   bash install.sh --upgrade
#   Uninstall: bash install.sh --uninstall
#   Mirror:    GITHUB_MIRROR=https://ghproxy.net/ bash install.sh

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
BOLD='\033[1m'
DIM='\033[2m'
NC='\033[0m'

REPO="iliya-Developer/spoof-tunnel"
INSTALL_DIR="/usr/local/bin"
DATA_DIR="/etc/spoof-panel"
SERVICE_NAME="spoof-panel"
MIRROR="${GITHUB_MIRROR:-}"

ACTION="install"
CUSTOM_USER="${PANEL_USER:-}"
CUSTOM_PASS="${PANEL_PASS:-}"
CUSTOM_PORT="${PANEL_PORT:-}"
NON_INTERACTIVE=0

while [ $# -gt 0 ]; do
    case "$1" in
        --uninstall)       ACTION="uninstall"; shift ;;
        --upgrade)         ACTION="upgrade"; shift ;;
        --non-interactive) NON_INTERACTIVE=1; shift ;;
        --user)            CUSTOM_USER="${2:-}"; shift 2 ;;
        --pass)            CUSTOM_PASS="${2:-}"; shift 2 ;;
        --port)            CUSTOM_PORT="${2:-}"; shift 2 ;;
        --help|-h)
            cat << 'EOF'
Spoof Tunnel + Panel Installer

Options:
  --user <username>    Set admin username (default: prompt or random)
  --pass <password>    Set admin password (default: prompt or random)
  --port <port>        Set panel port (default: prompt or random)
  --upgrade            Upgrade binaries while keeping DB and credentials
  --uninstall          Remove binaries, systemd service, and sysctl config
  --non-interactive    Skip prompts and auto-generate missing values
EOF
            exit 0
            ;;
        *)
            echo -e "${RED}Unknown option: $1${NC}"
            exit 1
            ;;
    esac
done

step() { echo -e "${CYAN}[*]${NC} $1"; }
ok()   { echo -e "${GREEN}[+]${NC} $1"; }
warn() { echo -e "${YELLOW}[!]${NC} $1"; }
fail() { echo -e "${RED}[x]${NC} $1"; exit 1; }

echo ""
echo -e "${BOLD}${CYAN}Spoof Tunnel + Panel Installer${NC}"
echo -e "${DIM}──────────────────────────────────────────────────${NC}"

if [ "$EUID" -ne 0 ]; then
    fail "Please run as root (sudo)."
fi

if [ "$ACTION" = "uninstall" ]; then
    step "Stopping and removing ${SERVICE_NAME}..."
    systemctl stop "${SERVICE_NAME}" 2>/dev/null || true
    systemctl disable "${SERVICE_NAME}" 2>/dev/null || true
    rm -f "/etc/systemd/system/${SERVICE_NAME}.service"
    systemctl daemon-reload
    rm -f "${INSTALL_DIR}/spoof-panel" "${DATA_DIR}/spoof" /etc/sysctl.d/99-spoof-tunnel.conf
    ok "Uninstalled binaries and service. Database preserved at ${DATA_DIR}/panel.db"
    exit 0
fi

ARCH=$(uname -m)
case "$ARCH" in
    x86_64)  ARCH="amd64" ;;
    aarch64) ARCH="arm64" ;;
    *)       fail "Unsupported architecture: $ARCH" ;;
esac

OS=$(uname -s | tr '[:upper:]' '[:lower:]')
if [ "$OS" != "linux" ]; then
    fail "Unsupported OS: $OS (Linux required)"
fi
ok "Platform: ${OS}/${ARCH}"

# Prompt for optional custom credentials/port before downloading
prompt_tty() {
    local prompt_text="$1"
    local var_name="$2"
    local secret="${3:-0}"
    local input=""
    if [ "$NON_INTERACTIVE" -eq 1 ]; then
        return 0
    fi
    if (exec 3<>/dev/tty) 2>/dev/null; then
        if [ "$secret" -eq 1 ]; then
            printf "%b" "$prompt_text" > /dev/tty
            IFS= read -r -s input < /dev/tty || true
            printf "\n" > /dev/tty
        else
            printf "%b" "$prompt_text" > /dev/tty
            IFS= read -r input < /dev/tty || true
        fi
        printf -v "$var_name" '%s' "$input"
    elif [ -t 0 ]; then
        if [ "$secret" -eq 1 ]; then
            printf "%b" "$prompt_text"
            IFS= read -r -s input || true
            printf "\n"
        else
            printf "%b" "$prompt_text"
            IFS= read -r input || true
        fi
        printf -v "$var_name" '%s' "$input"
    fi
}

if [ "$ACTION" = "install" ]; then
    if [ -z "$CUSTOM_USER" ]; then
        prompt_tty "${CYAN}[?]${NC} Admin username ${DIM}(Enter to auto-generate)${NC}: " CUSTOM_USER 0
    fi
    if [ -z "$CUSTOM_PASS" ]; then
        prompt_tty "${CYAN}[?]${NC} Admin password ${DIM}(Enter to auto-generate)${NC}: " CUSTOM_PASS 1
    fi
    if [ -z "$CUSTOM_PORT" ]; then
        prompt_tty "${CYAN}[?]${NC} Panel port     ${DIM}(Enter for random 10000-60000)${NC}: " CUSTOM_PORT 0
    fi
fi

# Validate or generate credentials
USER_MODE="custom"
if [ -z "$CUSTOM_USER" ]; then
    USERNAME=$(head -c 100 /dev/urandom | tr -dc 'a-z0-9' | head -c 8)
    USER_MODE="random"
else
    USERNAME="$CUSTOM_USER"
fi

PASS_MODE="custom"
if [ -z "$CUSTOM_PASS" ]; then
    PASSWORD=$(head -c 100 /dev/urandom | tr -dc 'a-zA-Z0-9' | head -c 16)
    PASS_MODE="random"
else
    PASSWORD="$CUSTOM_PASS"
fi

pick_free_port() {
    local p
    for _ in $(seq 1 20); do
        p=$(shuf -i 10000-60000 -n 1)
        if ! ss -tln 2>/dev/null | grep -q ":${p} "; then
            echo "$p"
            return 0
        fi
    done
    shuf -i 10000-60000 -n 1
}

PORT_MODE="custom"
if [ -z "$CUSTOM_PORT" ]; then
    PORT=$(pick_free_port)
    PORT_MODE="random"
else
    if ! [[ "$CUSTOM_PORT" =~ ^[0-9]+$ ]] || [ "$CUSTOM_PORT" -lt 1 ] || [ "$CUSTOM_PORT" -gt 65535 ]; then
        fail "Invalid port: ${CUSTOM_PORT} (must be 1-65535)"
    fi
    PORT="$CUSTOM_PORT"
fi

# Apply kernel sysctl tuning required for asymmetric IP spoofing
step "Configuring kernel sysctl (rp_filter=0, ip_forward=1)..."
cat > /etc/sysctl.d/99-spoof-tunnel.conf << 'EOF'
net.ipv4.conf.all.rp_filter = 0
net.ipv4.conf.default.rp_filter = 0
net.ipv4.ip_forward = 1
EOF
sysctl --system >/dev/null 2>&1 || true

# Fetch latest release tag
step "Fetching latest release from GitHub..."
RELEASES_JSON=$(curl -fsSL --connect-timeout 15 "https://api.github.com/repos/${REPO}/releases?per_page=15" || true)
PANEL_TAG=$(echo "$RELEASES_JSON" | grep -o '"tag_name": *"[^"]*"' | sed 's/"tag_name": *"\([^"]*\)"/\1/' | grep -E '^(panel-v|v)' | head -1 || true)
CORE_TAG=$(echo "$RELEASES_JSON" | grep -o '"tag_name": *"[^"]*"' | sed 's/"tag_name": *"\([^"]*\)"/\1/' | grep -E '^v' | head -1 || true)

if [ -z "$PANEL_TAG" ]; then
    fail "Could not find any releases in ${REPO}"
fi
ok "Release selected: ${PANEL_TAG}"

download_bin() {
    local url="$1"
    local dest="$2"
    if [ -n "$MIRROR" ]; then
        url="${MIRROR%/}/${url}"
    fi
    curl -fL --retry 3 --connect-timeout 15 --progress-bar -o "$dest" "$url"
    if [ ! -s "$dest" ] || [ "$(wc -c < "$dest")" -lt 100000 ]; then
        return 1
    fi
    chmod +x "$dest"
}

TMP_DIR=$(mktemp -d)
trap 'rm -rf "$TMP_DIR"' EXIT

PANEL_URL="https://github.com/${REPO}/releases/download/${PANEL_TAG}/spoof-panel-${OS}-${ARCH}"
step "Downloading spoof-panel (${PANEL_TAG})..."
download_bin "$PANEL_URL" "${TMP_DIR}/spoof-panel" || fail "Failed to download spoof-panel binary"

SPOOF_URL="https://github.com/${REPO}/releases/download/${PANEL_TAG}/spoof-${OS}-${ARCH}"
step "Downloading spoof core..."
if ! download_bin "$SPOOF_URL" "${TMP_DIR}/spoof" 2>/dev/null; then
    if [ -n "$CORE_TAG" ] && [ "$CORE_TAG" != "$PANEL_TAG" ]; then
        warn "Core binary not in ${PANEL_TAG}, trying ${CORE_TAG}..."
        download_bin "https://github.com/${REPO}/releases/download/${CORE_TAG}/spoof-${OS}-${ARCH}" "${TMP_DIR}/spoof" || true
    fi
fi

systemctl stop "${SERVICE_NAME}" 2>/dev/null || true

mkdir -p "${DATA_DIR}"
mv "${TMP_DIR}/spoof-panel" "${INSTALL_DIR}/spoof-panel"
CORE_STATUS="missing (place binary at ${DATA_DIR}/spoof)"
if [ -f "${TMP_DIR}/spoof" ]; then
    mv "${TMP_DIR}/spoof" "${DATA_DIR}/spoof"
    if command -v setcap >/dev/null 2>&1; then
        setcap cap_net_raw,cap_net_admin,cap_bpf+ep "${DATA_DIR}/spoof" 2>/dev/null || true
    fi
    CORE_STATUS="${DATA_DIR}/spoof"
else
    warn "spoof core binary was not found in release assets; place it at ${DATA_DIR}/spoof"
fi

export SPOOF_DATA_DIR="${DATA_DIR}"

detect_server_ip() {
    local ip=""
    ip=$(curl -fsS4 --max-time 3 https://api.ipify.org 2>/dev/null || true)
    if [[ ! "$ip" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
        ip=$(curl -fsS4 --max-time 3 https://ifconfig.me 2>/dev/null || true)
    fi
    if [[ ! "$ip" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
        ip=$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src") print $(i+1)}' | head -1 || true)
    fi
    if [[ ! "$ip" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
        ip=$(hostname -I 2>/dev/null | awk '{print $1}' || echo "YOUR_SERVER_IP")
    fi
    echo "$ip"
}

if [ "$ACTION" = "upgrade" ] && [ -f "${DATA_DIR}/panel.db" ]; then
    step "Restarting ${SERVICE_NAME}..."
    systemctl start "${SERVICE_NAME}"
    sleep 2
    SERVER_IP=$(detect_server_ip)
    EXISTING_PORT=$(sed -n 's/.*-port \([0-9]*\).*/\1/p' "/etc/systemd/system/${SERVICE_NAME}.service" 2>/dev/null | head -1 || true)
    echo ""
    echo -e "${GREEN}${BOLD}Upgrade Complete${NC}"
    echo -e "${DIM}──────────────────────────────────────────────────${NC}"
    echo -e "  ${BOLD}Release:${NC}   ${PANEL_TAG}"
    echo -e "  ${BOLD}Panel:${NC}     ${INSTALL_DIR}/spoof-panel"
    echo -e "  ${BOLD}Core:${NC}      ${CORE_STATUS}"
    if [ -n "$EXISTING_PORT" ]; then
        echo -e "  ${BOLD}Port:${NC}      ${EXISTING_PORT} (${SERVER_IP})"
    fi
    echo -e "  ${BOLD}Database:${NC}  ${DATA_DIR}/panel.db (preserved)"
    echo -e "${DIM}──────────────────────────────────────────────────${NC}"
    echo -e "  ${DIM}Status:${NC}    systemctl status ${SERVICE_NAME}"
    echo -e "  ${DIM}Logs:${NC}      journalctl -u ${SERVICE_NAME} -f"
    echo ""
    exit 0
fi

step "Initializing panel database and credentials..."
if ! SETUP_OUTPUT=$("${INSTALL_DIR}/spoof-panel" -setup-user "${USERNAME}" -setup-pass "${PASSWORD}" -setup-port "${PORT}" 2>&1); then
    echo "$SETUP_OUTPUT"
    fail "Panel setup failed"
fi

WEB_PATH=$(echo "$SETUP_OUTPUT" | sed -n 's/.*Web Path:[[:space:]]*\(\/[^[:space:]║]*\).*/\1/p' | head -1)
if [ -z "$WEB_PATH" ]; then
    echo "$SETUP_OUTPUT"
    fail "Failed to parse Web Path from setup output"
fi

step "Installing systemd service (${SERVICE_NAME})..."
cat > "/etc/systemd/system/${SERVICE_NAME}.service" << EOF
[Unit]
Description=Spoof Tunnel Control Panel
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=${INSTALL_DIR}/spoof-panel -port ${PORT}
Environment=SPOOF_DATA_DIR=${DATA_DIR}
Restart=on-failure
RestartSec=5
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable "${SERVICE_NAME}" >/dev/null 2>&1
systemctl start "${SERVICE_NAME}"

step "Verifying panel health..."
HEALTH_OK=0
for _ in $(seq 1 10); do
    if curl --noproxy '*' -sf "http://127.0.0.1:${PORT}${WEB_PATH}/api/auth/check" >/dev/null 2>&1; then
        HEALTH_OK=1
        break
    fi
    sleep 1
done
if [ "$HEALTH_OK" -ne 1 ]; then
    fail "Panel health check failed! Inspect logs: journalctl -u ${SERVICE_NAME} -n 50"
fi

SERVER_IP=$(detect_server_ip)
PANEL_URL_FINAL="http://${SERVER_IP}:${PORT}${WEB_PATH}/"

echo ""
echo -e "${GREEN}${BOLD}Spoof Tunnel + Panel Installed Successfully${NC}"
echo -e "${DIM}──────────────────────────────────────────────────${NC}"
echo -e "  ${BOLD}Panel URL:${NC}  ${CYAN}${PANEL_URL_FINAL}${NC}"
echo -e "  ${BOLD}Username:${NC}   ${USERNAME} ${DIM}(${USER_MODE})${NC}"
echo -e "  ${BOLD}Password:${NC}   ${PASSWORD} ${DIM}(${PASS_MODE})${NC}"
echo -e "  ${BOLD}Port:${NC}       ${PORT} ${DIM}(${PORT_MODE})${NC}"
echo -e "  ${BOLD}Web Path:${NC}   ${WEB_PATH}"
echo -e "${DIM}──────────────────────────────────────────────────${NC}"
echo -e "  ${BOLD}Release:${NC}    ${PANEL_TAG}"
echo -e "  ${BOLD}Panel Bin:${NC}  ${INSTALL_DIR}/spoof-panel"
echo -e "  ${BOLD}Core Bin:${NC}   ${CORE_STATUS}"
echo -e "  ${BOLD}Data Dir:${NC}   ${DATA_DIR}"
echo -e "${DIM}──────────────────────────────────────────────────${NC}"
echo -e "  ${DIM}Status:${NC}     systemctl status ${SERVICE_NAME}"
echo -e "  ${DIM}Logs:${NC}       journalctl -u ${SERVICE_NAME} -f"
echo -e "  ${DIM}Restart:${NC}    systemctl restart ${SERVICE_NAME}"
echo -e "  ${DIM}Upgrade:${NC}    bash <(curl -Ls https://raw.githubusercontent.com/${REPO}/main/panel/install.sh) --upgrade"
echo -e "  ${DIM}Uninstall:${NC}  bash <(curl -Ls https://raw.githubusercontent.com/${REPO}/main/panel/install.sh) --uninstall"
echo -e "${DIM}──────────────────────────────────────────────────${NC}"
echo -e "${YELLOW}Save these credentials now — the password is not stored in plaintext.${NC}"
echo ""
