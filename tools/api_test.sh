#!/usr/bin/env bash
# Watch Coach API smoke test.
#   tools/api_test.sh [BASE_URL] [KEY_FILE]
#   BASE_URL default http://127.0.0.1:8789 ; KEY_FILE default .dev.vars (SYNC_KEY=...) ; a raw key file also works
#   (e.g. data/sync-key.txt for the live site). The key is NEVER printed.
#   VISION=1  also makes one real Workers AI vision call (costs a few neurons).
# Live-safe: writes only ids starting with "TEST" / src "TEST" / client "TEST-apitest", and purges them at the end.
# On localhost it additionally writes a few non-TEST rows to prove purge-test leaves them alone
# (skipped for any other host).
cd "$(dirname "$0")/.." || exit 2
BASE="${1:-http://127.0.0.1:8789}"; BASE="${BASE%/}"
KEYFILE="${2:-.dev.vars}"
PY=$(command -v python3 || command -v python) || { echo "python needed"; exit 2; }
if grep -q '^SYNC_KEY=' "$KEYFILE" 2>/dev/null; then KEY=$(grep '^SYNC_KEY=' "$KEYFILE" | head -1 | cut -d= -f2- | tr -d '\r"'"'"' ')
else KEY=$(head -c 100 "$KEYFILE" 2>/dev/null | tr -d '\r\n '); fi
[ -n "$KEY" ] || { echo "no key found in $KEYFILE"; exit 2; }
H="Authorization: Bearer $KEY"; UA="TEST-apitest/1.0 (curl)"
LOCAL=0; case "$BASE" in http://127.0.0.1*|http://localhost*|http://\[::1\]*) LOCAL=1;; esac
PASS=0; FAIL=0
ok()  { PASS=$((PASS+1)); printf '  ok   %s\n' "$1"; }
bad() { FAIL=$((FAIL+1)); printf '  FAIL %s  (%s)\n' "$1" "$2"; }
check() { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1" "got '$2' want '$3'"; fi; }
# curl helpers: body in $B, status in $S
TMP=$(mktemp); trap 'rm -f "$TMP"' EXIT
req() { # method path [body]  (body goes via a temp file: big payloads exceed the argv limit)
  local out; if [ -n "$3" ]; then printf '%s' "$3" > "$TMP"; out=$(curl -s -m 120 -A "$UA" -H "$H" -H "content-type: application/json" -X "$1" --data-binary @"$TMP" -w $'\n%{http_code}' "$BASE$2")
  else out=$(curl -s -m 120 -A "$UA" -H "$H" -X "$1" -w $'\n%{http_code}' "$BASE$2"); fi
  S="${out##*$'\n'}"; B="${out%$'\n'*}"; }
js() { printf '%s' "$B" | "$PY" -c "import sys,json
try: d=json.load(sys.stdin)
except Exception: print('<nojson>'); sys.exit()
print($1)" 2>/dev/null; }
now() { "$PY" -c "import time;print(int(time.time()*1000))"; }
echo "API test -> $BASE (local=$LOCAL)"

echo "# auth"
S=$(curl -s -o /dev/null -w '%{http_code}' -m 60 -A "$UA" "$BASE/api/status"); check "401 without key" "$S" 401
S=$(curl -s -o /dev/null -w '%{http_code}' -m 60 -A "$UA" -H "Authorization: Bearer wrong" "$BASE/api/journal?since=0"); check "401 wrong key" "$S" 401
S=$(curl -s -o /dev/null -w '%{http_code}' -m 60 -A "$UA" -X POST --data '{}' "$BASE/api/purge-test"); check "401 purge-test w/o key" "$S" 401
req GET /api/nope; check "404 unknown route" "$S" 404

echo "# status / data"
req GET /api/status; check "status 200" "$S" 200; check "status has total" "$(js "'total' in d")" True
req GET "/api/data?since=0&limit=5"; check "data 200" "$S" 200

echo "# ingest (workout hardening)"
T0=2612011000
LINES=$(printf 'W|2612011431|2612011531|HKWorkoutActivityTypeBadminton|TEST|45|300|2.1\nW|1 Dec 2026 at 09:00|1 Dec 2026 at 10:30|Traditional Strength Training|TEST\nW|2612011200|2612011300||TEST\nW|2612011400|2612011430|FunctionalStrengthTraining|TEST|junk\nW|2612011500|2612011530|Other|TEST\nH|2612011000|2612011000|61|TEST\nH|2612011000|2612011000|999|TEST\nS|2612010000|2612010100|deep|TEST\nR|2612011000|2612011000|52|TEST\nP|2612011000|2612012000|1234|TEST\n')
B=$(curl -s -m 60 -A "$UA" -H "$H" -H "X-Client: TEST-apitest" -H "content-type: text/plain" --data-binary "$LINES" "$BASE/api/ingest");
check "ingest lines=10" "$(js "d['lines']")" 10
check "ingest bad=1 (HR 999)" "$(js "d['bad']")" 1
check "ingest upserted=9" "$(js "d['upserted']")" 9
B=$(curl -s -m 60 -A "$UA" -H "$H" "$BASE/api/data?since=0&limit=50000")
WL=$(printf '%s' "$B" | grep '^W|' | grep '|TEST$')
echo "$WL" | grep -q '|Badminton|TEST'; check "HK prefix stripped -> Badminton" "$?" 0
echo "$WL" | grep -q '|Traditional Strength Training|TEST'; check "long date + type kept" "$?" 0
echo "$WL" | grep -q '|Workout|TEST'; check "empty type -> Workout" "$?" 0
echo "$WL" | grep -q '|Functional Strength Training|TEST'; check "CamelCase split" "$?" 0
echo "$WL" | grep -q '|Other|TEST'; check "Other kept" "$?" 0
B=$(curl -s -m 60 -A "$UA" -H "$H" -H "X-Client: TEST-apitest" -H "content-type: text/plain" --data-binary "$LINES" "$BASE/api/ingest")
check "re-ingest is no-op" "$(js "d['upserted']")" 0

echo "# docs: journal / sessions / plans"
for K in journal sessions plans; do
  ID="TEST-$K-1"; C1=$(now); C0=$((C1-5000)); C2=$((C1+5000))
  req POST /api/$K "{\"items\":[{\"id\":\"$ID\",\"data\":{\"v\":1,\"test\":true},\"cts\":$C1}]}"
  check "$K POST 200" "$S" 200; check "$K saved=1" "$(js "d['saved']")" 1
  req GET "/api/$K?since=0"; check "$K GET has item" "$(js "[i['data'].get('v') for i in d['items'] if i['id']=='$ID']")" "[1]"
  CUR=$(js "d['cursor']")
  req POST /api/$K "{\"items\":[{\"id\":\"$ID\",\"data\":{\"v\":0},\"cts\":$C0}]}"
  check "$K older cts not saved" "$(js "d['saved']")" 0
  req GET "/api/$K?since=0"; check "$K LWW kept newer" "$(js "[i['data'].get('v') for i in d['items'] if i['id']=='$ID']")" "[1]"
  sleep 0.05
  req POST /api/$K "{\"items\":[{\"id\":\"$ID\",\"data\":{\"v\":2},\"cts\":$C2}]}"
  check "$K newer cts saved" "$(js "d['saved']")" 1
  req GET "/api/$K?since=$CUR"; check "$K since=cursor returns only change" "$(js "[i['data'].get('v') for i in d['items'] if i['id']=='$ID']")" "[2]"
  req GET "/api/$K?since=$(js "d['cursor']")"; check "$K since=latest -> empty" "$(js "len(d['items'])")" 0
  req POST /api/$K "{\"items\":[{\"id\":\"$ID\",\"data\":{\"v\":3},\"cts\":$((C2+1)),\"deleted\":true}]}"
  req GET "/api/$K?since=0"; check "$K tombstone returned" "$(js "[i['deleted'] for i in d['items'] if i['id']=='$ID']")" "[True]"
done
echo "# docs: validation"
req POST /api/journal '{"items":[{"id":"bad id!","data":{},"cts":1}]}'; check "bad id -> 400" "$S" 400
req POST /api/journal '{"items":[{"id":"TEST-x","data":"str","cts":1}]}'; check "non-object data -> 400" "$S" 400
req POST /api/journal '{"items":[{"id":"TEST-x","data":{},"cts":"abc"}]}'; check "bad cts -> 400" "$S" 400
req POST /api/journal '{"nope":1}'; check "missing items -> 400" "$S" 400
req POST /api/journal 'not json'; check "bad json -> 400" "$S" 400
BIG=$("$PY" -c "print('{\"items\":[{\"id\":\"TEST-big\",\"data\":{\"x\":\"'+'a'*70000+'\"},\"cts\":1}]}')")
req POST /api/journal "$BIG"; check "data > 64KB -> 413" "$S" 413
MANY=$("$PY" -c "import json;print(json.dumps({'items':[{'id':'TEST-m%d'%i,'data':{},'cts':1} for i in range(501)]}))")
req POST /api/journal "$MANY"; check "501 items -> 400" "$S" 400
req POST /api/journal '{"items":[]}'; check "empty items ok" "$S" 200
req GET /api/sessions?since=abc; check "garbage since tolerated" "$S" 200

echo "# docs: pagination (2100 TEST rows in 5 posts, sessions)"
NOW=$(now)
for b in 0 1 2 3 4; do
  P=$("$PY" -c "import json;print(json.dumps({'items':[{'id':'TEST-pg-%d-%d'%($b,i),'data':{'n':$b*420+i},'cts':$NOW} for i in range(420)]}))")
  req POST /api/sessions "$P"; [ "$S" = 200 ] || bad "pg post $b" "$S"
done
SINCE=0; SEEN=""; PAGES=0; MORE=1
while [ "$MORE" = 1 ] && [ $PAGES -lt 20 ]; do
  req GET "/api/sessions?since=$SINCE"; PAGES=$((PAGES+1))
  SEEN="$SEEN
$(js "'\n'.join(i['id'] for i in d['items'] if i['id'].startswith('TEST-pg-'))")"
  [ "$(js "d.get('more',False)")" = True ] && MORE=1 || MORE=0
  SINCE=$(js "d['cursor']")
done
check "pagination: more=true seen (>1 page)" "$([ $PAGES -gt 1 ] && echo y || echo n)" y
check "pagination: 2100 unique TEST rows, none lost" "$(printf '%s' "$SEEN" | grep -c . )/$(printf '%s' "$SEEN" | grep . | sort -u | wc -l | tr -d ' ')" "2100/2100"

echo "# vision"
req POST /api/vision '{"image":"nope"}'; check "vision bad image -> 400" "$S" 400
req POST /api/vision 'zzz'; check "vision bad json -> 400" "$S" 400
HUGE=$("$PY" -c "print('{\"image\":\"data:image/jpeg;base64,'+'A'*1600000+'\"}')")
req POST /api/vision "$HUGE"; check "vision >1.5MB -> 413" "$S" 413
if [ "${VISION:-0}" = 1 ]; then
  IMG=$("$PY" - <<'PYEOF'
import base64, io
try:
    from PIL import Image, ImageDraw
    im = Image.new("RGB", (256, 256), (240, 235, 220)); d = ImageDraw.Draw(im)
    d.ellipse((30, 30, 226, 226), fill=(250, 250, 250), outline=(180, 180, 180), width=4)
    d.ellipse((70, 80, 150, 160), fill=(200, 120, 60)); d.ellipse((140, 110, 200, 170), fill=(90, 160, 70))
    b = io.BytesIO(); im.save(b, "JPEG", quality=80); raw = b.getvalue()
except Exception:
    raw = base64.b64decode("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=")
print("data:image/jpeg;base64," + base64.b64encode(raw).decode())
PYEOF
)
  req POST /api/vision "{\"image\":\"$IMG\",\"note\":\"test plate\"}"
  check "vision real call 200" "$S" 200
  check "vision fields sane" "$(js "d['ok'] and 0<=d['protein_g']<=250 and 0<=d['kcal']<=3000 and d['confidence'] in ('low','medium','high') and isinstance(d['items'],list)")" True
  echo "       model=$(js "d.get('model')") protein=$(js "d.get('protein_g')") kcal=$(js "d.get('kcal')")"
else echo "  (real vision call skipped; VISION=1 to run)"; fi

if [ $LOCAL = 1 ]; then
  echo "# purge-test leaves non-TEST rows alone (local only)"
  CK=$(now)
  req POST /api/journal "{\"items\":[{\"id\":\"keep-apitest\",\"data\":{\"keep\":true},\"cts\":$CK}]}"
  curl -s -m 60 -A "$UA" -H "$H" -H "X-Client: keepclient" --data-binary 'H|2001010000|2001010000|60|KEEP' "$BASE/api/ingest" >/dev/null
fi
echo "# purge-test"
req POST /api/purge-test; check "purge 200" "$S" 200
check "purge removed samples" "$([ "$(js "d['samples']")" -ge 8 ] && echo y || echo n)" y
check "purge removed 2100+ sessions" "$([ "$(js "d['sessions']")" -ge 2101 ] && echo y || echo n)" y
check "purge removed journal" "$([ "$(js "d['journal']")" -ge 1 ] && echo y || echo n)" y
req GET "/api/journal?since=0"; check "no TEST journal left" "$(js "sum(1 for i in d['items'] if i['id'].startswith('TEST'))")" 0
req GET "/api/plans?since=0"; check "no TEST plans left" "$(js "sum(1 for i in d['items'] if i['id'].startswith('TEST'))")" 0
DATA=$(curl -s -m 60 -A "$UA" -H "$H" "$BASE/api/data?since=0&limit=50000"); printf '%s' "$DATA" | grep -q '|TEST$'; check "no TEST samples left" "$?" 1
if [ $LOCAL = 1 ]; then
  req GET "/api/journal?since=0"; check "non-TEST doc survived purge" "$(js "sum(1 for i in d['items'] if i['id']=='keep-apitest')")" 1
  printf '%s' "$DATA" | grep -q '|KEEP$'; check "non-TEST sample survived purge" "$?" 0
  # tidy: tombstone the keep doc (rows can't be deleted via API without wipe)
  req POST /api/journal "{\"items\":[{\"id\":\"keep-apitest\",\"data\":{},\"cts\":$((CK+1)),\"deleted\":true}]}"
fi
echo "# wipe guard (no confirm -> 400; NOT actually wiping)"
req POST /api/wipe '{}'; check "wipe without confirm -> 400" "$S" 400

echo; echo "passed=$PASS failed=$FAIL"; [ $FAIL = 0 ]
