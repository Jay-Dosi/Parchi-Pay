#!/usr/bin/env bash
set -euo pipefail

cleanup() {
  docker compose down -v >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "Building and starting parchi-pay..."
docker compose up -d --build

echo "Waiting for /api/health..."
for i in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:${HOST_PORT:-8080}/api/health >/tmp/parchi-health.json 2>/dev/null; then
    echo "Healthy: $(cat /tmp/parchi-health.json)"
    break
  fi
  if [ "$i" -eq 30 ]; then
    echo "Timed out waiting for healthcheck"
    docker compose logs
    exit 1
  fi
  sleep 2
done

BASE_URL="http://127.0.0.1:${HOST_PORT:-8080}"

echo "Fetching bootstrap..."
FARMER_ID=$(curl -fsS "$BASE_URL/api/bootstrap" | node -e "
  let s=''; process.stdin.on('data',d=>s+=d); process.stdin.on('end',()=>{
    const data = JSON.parse(s);
    const f = data.farmers.find(x => (x.nameEn||'').includes('Ramlal')) || data.farmers[0];
    console.log(f.id);
  });
")

echo "Posting Golden Case 1 settlement for farmer $FARMER_ID..."
RESP=$(curl -fsS -X POST "$BASE_URL/api/settlements" \
  -H 'Content-Type: application/json' \
  -d "{
    \"farmerId\": \"$FARMER_ID\",
    \"commodity\": \"soyabean\",
    \"grams\": 4230000,
    \"bhavPaisePerQuintal\": 465000,
    \"cashAdvancesPaise\": [400000],
    \"overrides\": {
      \"hamali\": { \"basis\": \"per_quintal\", \"rate\": 800 },
      \"tulai\": { \"basis\": \"per_quintal\", \"rate\": 200 },
      \"aadhat\": { \"basis\": \"percent_of_gross\", \"rate\": 100 }
    },
    \"rawUtterance\": \"Ramlal ka soyabean 42 quintal 30 kilo, bhav 4,650, hamali 8 rupaye quintal, tulai 2, aadhat ek pratishat, chaar hazaar nagad diya.\",
    \"expectedPayablePaise\": 19030500
  }")

PAYABLE=$(echo "$RESP" | node -e "let s='';process.stdin.on('data',d=>s+=d);process.stdin.on('end',()=>{const j=JSON.parse(s);console.log(j.lines.payable);})")
if [ "$PAYABLE" != "19030500" ]; then
  echo "Expected payable 19030500, got $PAYABLE"
  exit 1
fi

echo "Smoke check passed! Payable = $PAYABLE paise."
