#!/usr/bin/env bash
# Deploys the committed code (HEAD) to the server. Usage: ./scripts/deploy.sh
set -euo pipefail
HOST=${DEPLOY_HOST:-ubuntu@10.0.0.1}
DIR=${DEPLOY_DIR:-/applications/asolutions/maria}

cd "$(dirname "$0")/.."
[ -z "$(git status --porcelain)" ] || { echo "Commit your changes first (deploy ships HEAD only)"; exit 1; }

echo "Uploading $(git rev-parse --short HEAD) to $HOST:$DIR"
# Replace the code completely (so deleted files disappear); keep secrets (.env*) and installed node_modules
ssh "$HOST" "find $DIR -mindepth 1 -maxdepth 1 ! -name '.env*' ! -name node_modules -exec rm -rf {} +"
git archive --format=tar HEAD | ssh "$HOST" "tar -x -C $DIR"
# Cloudflare caches JS/CSS in browsers for hours: stamp asset URLs with the commit so each deploy loads fresh files
REV=$(git rev-parse --short HEAD)
ssh "$HOST" "find $DIR/public -name index.html -exec sed -i -E 's/\\?v=[0-9a-z]+\"/?v=$REV\"/g' {} +"
ssh "$HOST" "set -e; cd $DIR
  npm ci --omit=dev --silent
  node --env-file=.env db/setup.js > /dev/null
  sudo systemctl restart maria-coffee
  for i in \$(seq 1 20); do curl -sf 127.0.0.1:3091/api/health > /dev/null && break; sleep 1; done
  curl -s 127.0.0.1:3091/api/health; echo"
