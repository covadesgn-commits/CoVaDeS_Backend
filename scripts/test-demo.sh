#!/usr/bin/env bash
# Lance les tests sur la base de démonstration sans toucher au serveur de travail :
# un serveur temporaire (port 5001) est démarré sur MONGODB_URI_DEMO (.env), les tests tournent, puis il est arrêté.
# Usage : npm run test:demo            (toute la suite)
#         npm run test:demo -- tests/factoryAdvanced.test.js
cd "$(dirname "$0")/.." || exit 1
DEMO=$(grep -o "^MONGODB_URI_DEMO=.*" .env | cut -d= -f2-)
if [ -z "$DEMO" ]; then
  echo "Ajoutez MONGODB_URI_DEMO (base dont le nom finit par _demo) dans .env."
  exit 1
fi
LOG=$(mktemp -t covades-test-server.XXXXXX.log)
MONGODB_URI="$DEMO" PORT=5001 node server.js > "$LOG" 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT
for _ in $(seq 1 40); do
  curl -s -o /dev/null localhost:5001/api/public/stats && break
  sleep 1
done
if [ $# -eq 0 ]; then
  FILES=$(node -e "console.log(require('./package.json').scripts.test.split(' ').filter((a) => a.startsWith('tests/')).join(' '))")
else
  FILES="$*"
fi
# shellcheck disable=SC2086
MONGODB_URI="$DEMO" TEST_API_URL=http://localhost:5001/api node --test --test-concurrency=1 $FILES
