#!/usr/bin/env bash
set -euo pipefail

# Thrace Situation Studio — macOS One-Click Double-Click Launcher
ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT_DIR"

NODE_VER="22.14.0"
RUNTIME_DIR="$ROOT_DIR/.runtime"
LOCAL_NODE_BIN="$RUNTIME_DIR/node/bin"

echo ""
echo "================================================================"
echo "  THRACE SITUATION STUDIO — macOS ONE-CLICK AUTO-LAUNCHER"
echo "================================================================"
echo ""

export PATH="$LOCAL_NODE_BIN:/opt/homebrew/bin:/usr/local/bin:$PATH"

get_node_major() {
  if command -v node >/dev/null 2>&1; then
    node -v 2>/dev/null | sed -E 's/^v([0-9]+).*/\1/' || echo 0
  else
    echo 0
  fi
}

echo "[1/4] Checking Node.js (>= 20) prerequisite..."
MAJOR="$(get_node_major)"
if [ "$MAJOR" -lt 20 ]; then
  ARCH_RAW="$(uname -m)"
  if [ "$ARCH_RAW" = "arm64" ]; then NODE_ARCH="arm64"; else NODE_ARCH="x64"; fi
  TAR_NAME="node-v${NODE_VER}-darwin-${NODE_ARCH}.tar.gz"
  URL="https://nodejs.org/dist/v${NODE_VER}/${TAR_NAME}"
  echo "  Node.js 20+ not found. Downloading portable Node.js v${NODE_VER} (${NODE_ARCH}) — no admin password required..."
  mkdir -p "$RUNTIME_DIR"
  curl -fL "$URL" -o "$RUNTIME_DIR/$TAR_NAME"
  tar -xzf "$RUNTIME_DIR/$TAR_NAME" -C "$RUNTIME_DIR"
  rm -f "$RUNTIME_DIR/$TAR_NAME"
  rm -rf "$RUNTIME_DIR/node"
  mv "$RUNTIME_DIR/node-v${NODE_VER}-darwin-${NODE_ARCH}" "$RUNTIME_DIR/node"
  export PATH="$LOCAL_NODE_BIN:$PATH"
fi

echo "  [GREEN] Node.js ready ($(node -v))"

if [ ! -f "$ROOT_DIR/.env" ] && [ -f "$ROOT_DIR/.env.example" ]; then
  cp "$ROOT_DIR/.env.example" "$ROOT_DIR/.env"
  echo "  [GREEN] Created default .env from .env.example"
fi

echo "[2/4] Checking project dependencies (node_modules)..."
STAMP="$ROOT_DIR/node_modules/.atlas-installed"
if [ ! -f "$STAMP" ] || [ ! -x "$ROOT_DIR/node_modules/.bin/tsx" ] || [ "$ROOT_DIR/package.json" -nt "$STAMP" ]; then
  echo "  Installing packages via npm install (first launch takes ~30-60s)..."
  npm install --no-audit --no-fund
  date -u +"%Y-%m-%dT%H:%M:%SZ" > "$STAMP"
fi
echo "  [GREEN] Dependencies verified."

echo "[3/4] Starting Studio Server & Running Greenlight Diagnostics..."
node "$ROOT_DIR/scripts/launch-and-check.mjs"
