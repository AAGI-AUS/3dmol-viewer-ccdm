#!/bin/bash
# Server setup for the 3Dmol PPI viewer, on a fresh Ubuntu 22.04 instance.
# Run from a clone of this repository, as a user with sudo rights:
#
#   bash deploy/setup.sh INPUT_DATA_DIR [BENCHMARK_DIR]
#
#   INPUT_DATA_DIR  the curated dataset (docs/CURATED_DATASET_VIEWER.md)
#   BENCHMARK_DIR   optional: output of benchmark/build-benchmark.py
#                   (docs/STRUCTURAL_BENCHMARK_VIEWER.md)
#
# The app runs from this clone; the systemd unit and the nginx site are
# installed in the system's standard locations.

set -e

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
INPUT_DATA_DIR="$(realpath "${1:?usage: bash deploy/setup.sh INPUT_DATA_DIR [BENCHMARK_DIR]}")"
BENCHMARK_DIR="${2:-$APP_DIR/data/experimental_benchmark}"
RUN_USER="$(id -un)"

echo "=== 3Dmol Viewer Setup ==="
echo "App dir       : $APP_DIR"
echo "Input data    : $INPUT_DATA_DIR"
echo "Benchmark data: $BENCHMARK_DIR"
echo ""

# ── Node.js ──────────────────────────────────────────────────────────────────
if ! command -v node &>/dev/null; then
  echo "Installing Node.js 20..."
  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
echo "Node $(node --version) / npm $(npm --version)"

# ── nginx ────────────────────────────────────────────────────────────────────
if ! command -v nginx &>/dev/null; then
  echo "Installing nginx..."
  sudo apt-get install -y nginx
fi

# ── App ──────────────────────────────────────────────────────────────────────
cd "$APP_DIR"
npm install --omit=dev

# ── systemd service ───────────────────────────────────────────────────────────
sed -e "s|@USER@|$RUN_USER|" -e "s|@APP_DIR@|$APP_DIR|" \
    -e "s|@INPUT_DATA_DIR@|$INPUT_DATA_DIR|" -e "s|@BENCHMARK_DIR@|$BENCHMARK_DIR|" \
    deploy/3dmol.service | sudo tee /etc/systemd/system/3dmol.service > /dev/null
sudo systemctl daemon-reload
sudo systemctl enable 3dmol
sudo systemctl restart 3dmol

# ── nginx config ──────────────────────────────────────────────────────────────
sudo cp deploy/nginx-3dmol.conf /etc/nginx/sites-available/3dmol
sudo rm -f /etc/nginx/sites-enabled/default
sudo ln -sf /etc/nginx/sites-available/3dmol /etc/nginx/sites-enabled/3dmol
sudo nginx -t && sudo systemctl reload nginx

echo ""
echo "=== Setup complete ==="
echo "IMPORTANT: set your credentials in the 3dmol service (sudo systemctl edit --full 3dmol):"
echo "  Environment=ADMIN_PASSWORD=your-password"
echo "  Environment=JWT_SECRET=your-secret"
echo "Then: sudo systemctl restart 3dmol"
