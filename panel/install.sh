#!/bin/bash

# Spoof Tunnel + Panel Installer
# Usage:
#   Install:   bash <(curl -Ls https://raw.githubusercontent.com/iliya-Developer/spoof-tunnel/main/panel/install.sh)
#   Upgrade:   bash install.sh --upgrade
#   Uninstall: bash install.sh --uninstall
#   Mirror:    GITHUB_MIRROR=https://ghproxy.net/ bash install.sh

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m'

REPO="iliya-Developer/spoof-tunnel"
INSTALL_DIR="/usr/local/bin"
DATA_DIR="/etc/spoof-panel"
SERVICE_NAME="spoof-panel"
MIRROR="${GITHUB_MIRROR:-}"

ACTION="install"
for arg in "$@"; do
    case "$arg" in
        --uninstall) ACTION="uninstall" ;;
        --upgrade)   ACTION="upgrade" ;;
        --help|-h)
            echo "Usage: $0 [--upgrade | --uninstall]"
            exit 0
            ;;
    esac
done

echo -e "${CYAN}"
echo "╔══════════════════════════════════════════╗"
echo "║         Spoof Panel Installer            ║"
echo "╚══════════════════════════════════════════╝"
echo -e "${NC}"

if [ "$EUID" -ne 0 ]; then
    echo -e "${RED}Please run as root (sudo)${NC}"
    exit 1
fi

if [ "$ACTION" = "uninstall" ]; then
    echo -e "${YELLOW}Stopping and removing ${SERVICE_NAME}...${NC}"
    systemctl stop "${SERVICE_NAME}" 2>/dev/null || true
    systemctl disable "${SERVICE_NAME}" 2>/dev/null || true
    rm -f "/etc/systemd/system/${SERVICE_NAME}.service"
    systemctl daemon-reload
    rm -f "${INSTALL_DIR}/spoof-panel" "${DATA_DIR}/spoof" /etc/sysctl.d/99-spoof-tunnel.conf
    echo -e "${GREEN}Uninstalled binaries and service. Database preserved at ${DATA_DIR}/panel.db${NC}"
    exit 0
fi

ARCH=$(uname -m)
case "$ARCH" in
    x86_64)  ARCH="amd64" ;;
    aarch64) ARCH="arm64" ;;
    *)
        echo -e "${RED}Unsupported architecture: $ARCH${NC}"
        exit 1
        ;;
esac

OS=$(uname -s | tr '[:upper:]' '[:lower:]')
if [ "$OS" != "linux" ]; then
    echo -e "${RED}Unsupported OS: $OS (Linux required)${NC}"
    exit 1
fi
echo -e "${GREEN}Detected: ${OS}/${ARCH}${NC}"

# Apply kernel sysctl tuning required for asymmetric IP spoofing
echo -e "${YELLOW}Configuring kernel sysctl (rp_filter=0, ip_forward=1)...${NC}"
cat > /etc/sysctl.d/99-spoof-tunnel.conf << 'EOF'
net.ipv4.conf.all.rp_filter = 0
net.ipv4.conf.default.rp_filter = 0
net.ipv4.ip_forward = 1
EOF
sysctl --system >/dev/null 2>&1 || true

# Fetch latest release tag (prefer panel-v* or v*)
echo -e "${YELLOW}Fetching latest release...${NC}"
RELEASES_JSON=$(curl -fsSL "https://api.github.com/repos/${REPO}/releases?per_page=15" || true)
PANEL_TAG=$(echo "$RELEASES_JSON" | grep -o '"tag_name": *"[^"]*"' | sed 's/"tag_name": *"\([^"]*\)"/\1/' | grep -E '^(panel-v|v)' | head -1 || true)
CORE_TAG=$(echo "$RELEASES_JSON" | grep -o '"tag_name": *"[^"]*"' | sed 's/"tag_name": *"\([^"]*\)"/\1/' | grep -E '^v' | head -1 || true)

if [ -z "$PANEL_TAG" ]; then
    echo -e "${RED}Could not find any releases in ${REPO}${NC}"
    exit 1
fi
echo -e "${GREEN}Panel release: ${PANEL_TAG}${NC}"

download_bin() {
    local url="$1"
    local dest="$2"
    if [ -n "$MIRROR" ]; then
        url="${MIRROR%/}/${url}"
    fi
    curl -fL --retry 3 --connect-timeout 15 -o "$dest" "$url"
    if [ ! -s "$dest" ] || [ "$(wc -c < "$dest")" -lt 100000 ]; then
        echo -e "${RED}Downloaded file looks invalid or too small: $dest${NC}"
        return 1
    fi
    chmod +x "$dest"
}

TMP_DIR=$(mktemp -d)
trap 'rm -rf "$TMP_DIR"' EXIT

PANEL_URL="https://github.com/${REPO}/releases/download/${PANEL_TAG}/spoof-panel-${OS}-${ARCH}"
echo -e "${YELLOW}Downloading spoof-panel...${NC}"
download_bin "$PANEL_URL" "${TMP_DIR}/spoof-panel"

SPOOF_URL="https://github.com/${REPO}/releases/download/${PANEL_TAG}/spoof-${OS}-${ARCH}"
echo -e "${YELLOW}Downloading spoof core...${NC}"
if ! download_bin "$SPOOF_URL" "${TMP_DIR}/spoof" 2>/dev/null; then
    if [ -n "$CORE_TAG" ] && [ "$CORE_TAG" != "$PANEL_TAG" ]; then
        echo -e "${YELLOW}Trying core release ${CORE_TAG}...${NC}"
        download_bin "https://github.com/${REPO}/releases/download/${CORE_TAG}/spoof-${OS}-${ARCH}" "${TMP_DIR}/spoof" || true
    fi
fi

systemctl stop "${SERVICE_NAME}" 2>/dev/null || true

mkdir -p "${DATA_DIR}"
mv "${TMP_DIR}/spoof-panel" "${INSTALL_DIR}/spoof-panel"
if [ -f "${TMP_DIR}/spoof" ]; then
    mv "${TMP_DIR}/spoof" "${DATA_DIR}/spoof"
    if command -v setcap >/dev/null 2>&1; then
        setcap cap_net_raw,cap_net_admin,cap_bpf+ep "${DATA_DIR}/spoof" 2>/dev/null || true
    fi
else
    echo -e "${YELLOW}Warning: spoof core binary was not found in release assets; place it at ${DATA_DIR}/spoof${NC}"
fi

export SPOOF_DATA_DIR="${DATA_DIR}"

if [ "$ACTION" = "upgrade" ] && [ -f "${DATA_DIR}/panel.db" ]; then
    echo -e "${GREEN}Upgraded binaries while preserving existing database and credentials.${NC}"
    systemctl start "${SERVICE_NAME}"
    systemctl status "${SERVICE_NAME}" --no-pager || true
    exit 0
fi

PORT=$(shuf -i 10000-60000 -n 1)
USERNAME=$(head -c 100 /dev/urandom | tr -dc 'a-z0-9' | head -c 8)
PASSWORD=$(head -c 100 /dev/urandom | tr -dc 'a-zA-Z0-9' | head -c 16)

SETUP_OUTPUT=$("${INSTALL_DIR}/spoof-panel" -setup-user "${USERNAME}" -setup-pass "${PASSWORD}" -setup-port "${PORT}")
echo "$SETUP_OUTPUT"

WEB_PATH=$(echo "$SETUP_OUTPUT" | sed -n 's/.*Web Path:[[:space:]]*\(\/[^[:space:]║]*\).*/\1/p' | head -1)
if [ -z "$WEB_PATH" ]; then
    echo -e "${RED}Failed to parse Web Path from setup output${NC}"
    exit 1
fi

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
systemctl enable "${SERVICE_NAME}"
systemctl start "${SERVICE_NAME}"

sleep 2
if ! curl -sf "http://127.0.0.1:${PORT}${WEB_PATH}/api/auth/check" >/dev/null; then
    echo -e "${RED}Panel health check failed! Check: journalctl -u ${SERVICE_NAME} -n 50${NC}"
    exit 1
fi

SERVER_IP=$(curl -s4 --max-time 5 ifconfig.me 2>/dev/null || hostname -I | awk '{print $1}')

echo ""
echo -e "${GREEN}"
echo "╔══════════════════════════════════════════════════╗"
echo "║       Installation Complete!                     ║"
echo "╠══════════════════════════════════════════════════╣"
printf "║  URL:      http://%-30s║\n" "${SERVER_IP}:${PORT}${WEB_PATH}/"
printf "║  Username: %-38s║\n" "${USERNAME}"
printf "║  Password: %-38s║\n" "${PASSWORD}"
printf "║  Web Path: %-38s║\n" "${WEB_PATH}"
echo "╠══════════════════════════════════════════════════╣"
echo "║  Service: systemctl status spoof-panel           ║"
echo "║  Logs:    journalctl -u spoof-panel -f           ║"
echo "╚══════════════════════════════════════════════════╝"
echo -e "${NC}"
echo -e "${YELLOW}Save these credentials! They won't be shown again.${NC}"
