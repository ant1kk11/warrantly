#!/usr/bin/env bash
# Кладёт в приложение то, что нужно для работы без интернета:
# шрифты Onest и Unbounded, библиотеку чтения QR-кодов jsQR и клиент Supabase.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp="$(mktemp -d)"
npm install --prefix "$tmp" --no-audit --no-fund --silent jsqr@1.4.0 @fontsource/onest@5 @fontsource/unbounded@5 @supabase/supabase-js@2
mkdir -p app/vendor app/fonts
cp "$tmp/node_modules/jsqr/dist/jsQR.js" app/vendor/jsQR.js
cp "$tmp/node_modules/@supabase/supabase-js/dist/umd/supabase.js" app/vendor/supabase.js
for f in onest unbounded; do
  mkdir -p "app/fonts/$f/files"
  for w in 400 500 600 700; do cp "$tmp/node_modules/@fontsource/$f/$w.css" "app/fonts/$f/" ; done
  cp "$tmp"/node_modules/@fontsource/$f/files/*-{latin,cyrillic}-*-normal.woff2 "app/fonts/$f/files/" 2>/dev/null || true
  cp "$tmp"/node_modules/@fontsource/$f/files/*-{latin,cyrillic}-*-normal.woff "app/fonts/$f/files/" 2>/dev/null || true
done
echo "vendor: готово"
