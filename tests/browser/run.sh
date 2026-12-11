#!/usr/bin/env bash
# Browser tests: preview mode (smoke.cjs) and signed-in member/admin screens
# against a fake backend (signedin.cjs). Needs Node and Playwright's Chromium.
#   tests/browser/run.sh
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -f .vendor/d3.esm.js ]; then
  # The site loads d3 and supabase-js from a CDN; tests serve local copies.
  mkdir -p .vendor && cd .vendor
  echo "{\"name\":\"vendor\",\"private\":true}" > package.json && npm i --silent d3@7.9.0 @supabase/supabase-js@2.89.0 esbuild >/dev/null
  npx esbuild --bundle --format=esm node_modules/d3/src/index.js --outfile=d3.esm.js --log-level=warning
  echo "export * from '@supabase/supabase-js';" > sb.js
  npx esbuild --bundle --format=esm sb.js --outfile=supabase.esm.js --log-level=warning
  cd ..
fi
# pdf.js for Library documents (the site loads it from a CDN).
[ -d .vendor/node_modules/pdfjs-dist ] || (cd .vendor && npm i --silent pdfjs-dist@4.10.38 >/dev/null)
(cd ../../site && python3 -m http.server 8765 >/dev/null 2>&1) & SERVER=$!
trap 'kill $SERVER' EXIT
sleep 1
if [ "${1:-}" = shots ]; then node help-shots.cjs; HELP_SHOTS=1 node related.cjs; HELP_SHOTS=1 node ged-from.cjs; HELP_SHOTS=1 node spouse-children.cjs; exit; fi  # retake the help page pictures
node ../kin.test.mjs >/dev/null
node ../coming-up.test.mjs >/dev/null
node ../siblings.test.mjs >/dev/null
node smoke.cjs
node signedin.cjs
node owner.cjs
node claimgate.cjs
node library-shots.cjs
node library-docs.cjs
node completeness.cjs
node visitor.cjs
node viewas.cjs
node senior-admin.cjs
node my-line.cjs
node start-from.cjs
node book.cjs
node book-continued.cjs
node book-frames.cjs
node book-couple-names.cjs
node book-broken-photos.cjs
node ai-shots.cjs
node faces.cjs
node album-names.cjs
node storage.cjs
node related.cjs
node ged-from.cjs
node spouse-children.cjs
# Help and Ancestors pages share the tree's top bar.
(cd ../.. && node scripts/build-public-pages.mjs --from site/data/seed.json >/dev/null)
node page-header-shots.cjs >/dev/null
