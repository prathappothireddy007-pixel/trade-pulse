#!/usr/bin/env bash
set -euo pipefail

echo "=== TradePulse Pro Persistent VPS Static-IP Verification ==="
IPV4=$(curl -4 -fsS https://api.ipify.org || true)
IPV6=$(curl -6 -fsS https://api64.ipify.org 2>/dev/null || true)

if [ -z "$IPV4" ]; then
  echo "ERROR: Could not determine public IPv4 address."
  exit 1
fi

echo "Observed Primary Public IPv4 : $IPV4"
if [ -n "$IPV6" ] && [ "$IPV6" != "$IPV4" ]; then
  echo "Observed Public IPv6        : $IPV6"
fi

echo "Checking local persistent backend health..."
curl -fsS http://127.0.0.1:8000/api/settings/health
echo ""
echo "Next steps:"
echo "1. Register '$IPV4' as Primary Static IP in Upstox My Apps (https://account.upstox.com/developer/apps)."
echo "2. Set EXPECTED_STATIC_OUTBOUND_IP=$IPV4 in deploy/vps/.env.vps."
echo "3. Point Vercel frontend API calls (vercel.json /api/* or VITE_API_BASE_URL) to https://\$API_DOMAIN."
echo "4. Only enable ALLOW_LIVE_TRADING=true after Upstox OAuth + Risk Management checks succeed."
