#!/usr/bin/env bash
# Deploys the committed code (HEAD) to the server. Usage: ./scripts/deploy.sh
set -euo pipefail
HOST=${DEPLOY_HOST:-ubuntu@10.0.0.1}
DIR=${DEPLOY_DIR:-/applications/asolutions/maria}
WEB_DIR=${DEPLOY_WEB_DIR:-/var/www/maria-coffee}

cd "$(dirname "$0")/.."
[ -z "$(git status --porcelain)" ] || { echo "Commit your changes first (deploy ships HEAD only)"; exit 1; }

echo "Uploading $(git rev-parse --short HEAD) to $HOST:$DIR"
# Replace the code completely (so deleted files disappear); keep secrets (.env*) and installed node_modules
ssh "$HOST" "find $DIR -mindepth 1 -maxdepth 1 ! -name '.env*' ! -name node_modules -exec rm -rf {} +"
git archive --format=tar HEAD | ssh "$HOST" "tar -x -C $DIR"
# Copy the static UI to nginx. Node serves public/ only in development/test.
REV=$(git rev-parse --short HEAD)
ssh "$HOST" "set -e; cd $DIR
  npm ci --omit=dev --silent
  node --env-file=.env db/setup.js > /dev/null
  sudo install -d -m 0755 $WEB_DIR/vendor
  sudo cp -a public/. $WEB_DIR/
  sudo install -m 0644 node_modules/bootstrap/dist/css/bootstrap.min.css $WEB_DIR/vendor/bootstrap.min.css
  sudo find $WEB_DIR -name index.html -exec sudo sed -i -E 's/\\?v=[0-9a-z]+\"/?v=$REV\"/g' {} +
  sudo systemctl restart maria-coffee
  for i in \$(seq 1 20); do curl -sf 127.0.0.1:3091/api/health > /dev/null && break; sleep 1; done
  curl -s 127.0.0.1:3091/api/health; echo"
