#!/usr/bin/env python3
"""Seed ~35 days of SYNTHETIC Watch Coach data into a LOCAL dev server.

  python tools/seed_local.py [BASE_URL] [--key-file .dev.vars] [--days 35]

BASE_URL defaults to http://127.0.0.1:8788 and must be localhost/127.0.0.1/::1 -- the script refuses anything else.
Samples are sent with src="TEST" (so POST /api/purge-test removes them); journal rows use real date ids with
"test": true in data (purge-test only removes ids starting with TEST, so use /api/wipe locally to clear them).
The synthetic journal has a causal effect baked in (alcohol / late caffeine / late meal / screens in bed ->
worse next-morning HRV, resting HR and sleep) so an impact analysis has something to find.
"""
import argparse, json, math, random, sys, urllib.request, urllib.error
from datetime import datetime, timedelta
from urllib.parse import urlparse

p = argparse.ArgumentParser()
p.add_argument("base", nargs="?", default="http://127.0.0.1:8788")
p.add_argument("--key-file", default=".dev.vars")
p.add_argument("--days", type=int, default=35)
a = p.parse_args()

host = (urlparse(a.base).hostname or "").lower()
if host not in ("localhost", "127.0.0.1", "::1") and not host.endswith(".localhost"):
    sys.exit(f"REFUSING: {a.base!r} is not a localhost URL. This script only seeds synthetic data into a local dev server.")

key = ""
for ln in open(a.key_file, encoding="utf-8"):
    if ln.startswith("SYNC_KEY="):
        key = ln.split("=", 1)[1].strip().strip("\"'")
if not key:
    sys.exit("no SYNC_KEY= line in " + a.key_file)

UA = "TEST-seed-local/1.0"
def post(path, body, ctype, extra=None):
    h = {"Authorization": "Bearer " + key, "Content-Type": ctype, "User-Agent": UA}
    h.update(extra or {})
    req = urllib.request.Request(a.base.rstrip("/") + path, data=body.encode(), headers=h, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        sys.exit(f"{path} -> HTTP {e.code}: {e.read()[:200]!r}")

rnd = random.Random(20261201)
now = datetime.now().replace(second=0, microsecond=0)
today = now.replace(hour=0, minute=0)
T = lambda d: d.strftime("%y%m%d%H%M")  # yyMMddHHmm (wall time)
lines = []
def add(code, s, e, v): 
    if s <= now: lines.append(f"{code}|{T(s)}|{T(min(e, now))}|{v}|TEST")

# ---- journal first (drives the physiology) ------------------------------------------------------------
TAGS = ["caffeine_late", "alcohol", "screens_bed", "late_meal", "stressful"]
JDAYS = 26  # evenings d-26 .. d-1 (evening of d-1 affects recovery of d)
rate = {"caffeine_late": .4, "alcohol": .3, "screens_bed": .5, "late_meal": .35, "stressful": .4}
journal = {}
for i in range(JDAYS, 0, -1):
    day = (today - timedelta(days=i)).date()
    tags = {t: (rnd.random() < rate[t]) for t in TAGS}
    journal[day.isoformat()] = {"day": day.isoformat(), "tags": tags}
for t in TAGS:  # guarantee >=3 yes and >=3 no per tag (so an impact analysis has data)
    ks = list(journal)
    ys = [k for k in ks if journal[k]["tags"][t]]
    while len(ys) < 4:
        k = rnd.choice([k for k in ks if k not in ys]); journal[k]["tags"][t] = True; ys.append(k)
    ns = [k for k in ks if not journal[k]["tags"][t]]
    while len(ns) < 4:
        k = rnd.choice(ys); journal[k]["tags"][t] = False; ys.remove(k); ns.append(k)
# a couple of days with a tag left unanswered (null) like the real UI
for k in rnd.sample(list(journal), 3):
    journal[k]["tags"][rnd.choice(TAGS)] = None
PEN = {"alcohol": (-14, 5, -.7), "caffeine_late": (-5, 2, -.5), "late_meal": (-4, 2, -.3), "screens_bed": (-3, 1, -.3), "stressful": (-6, 3, -.2)}  # hrv, rhr, sleep h
def penalty(day):  # effect on the night that ENDS the morning after the journal evening
    j = journal.get((day - timedelta(days=1)).isoformat()); h = r = s = 0
    if j:
        for t, on in j["tags"].items():
            if on: h += PEN[t][0]; r += PEN[t][1]; s += PEN[t][2]
    return h, r, s

# ---- physiology ---------------------------------------------------------------------------------------
workouts = []
for i in range(a.days, -1, -1):
    d = today - timedelta(days=i); wd = d.weekday()  # Mon=0
    if wd in (0, 3): workouts.append((d.replace(hour=18, minute=rnd.choice((0, 10, 20))), 70 + rnd.randint(-8, 10), "Traditional Strength Training", (95, 142)))
    if wd in (5, 6): workouts.append((d.replace(hour=9), 90, "Badminton", (118, 168)))
wk = {}  # minute-> target hr during workouts
for s, mins, typ, (lo, hi) in workouts:
    add("W", s, s + timedelta(minutes=mins), typ)
    for m in range(mins):
        tt = s + timedelta(minutes=m)
        base = lo + (hi - lo) * (0.5 + 0.5 * math.sin(m / 3.7)) * min(1, m / 8 + .3)
        wk[tt] = int(base + rnd.gauss(0, 4))
        add("H", tt, tt, wk[tt])

for i in range(a.days, -1, -1):
    d = today - timedelta(days=i)
    hp, rp, sp = penalty(d)
    # sleep: night ends this morning
    bed = (d - timedelta(days=1)).replace(hour=23) + timedelta(minutes=rnd.randint(-40, 50) + (25 if sp < 0 else 0))
    dur = int((7.6 + sp + rnd.gauss(0, .35)) * 60)
    end = bed + timedelta(minutes=dur)
    add("S", bed, end, "inbed")
    t = bed + timedelta(minutes=rnd.randint(8, 18)); cyc = 0
    while t < end - timedelta(minutes=10):
        for kind, mn in (("core", 30 + rnd.randint(-5, 8)), ("deep", (35 - cyc * 7) + rnd.randint(-5, 5)), ("core", 20), ("rem", 12 + cyc * 7 + rnd.randint(-3, 4))):
            mn = max(6, mn); e = min(t + timedelta(minutes=mn), end)
            if t >= end: break
            add("S", t, e, kind); t = e
        if rnd.random() < .5 and t < end:
            add("S", t, t + timedelta(minutes=4), "awake"); t += timedelta(minutes=4)
        cyc += 1
    rhr = 54 + rp + rnd.gauss(0, 1.5)
    hrv = max(20, 62 + hp + rnd.gauss(0, 5))
    add("R", d.replace(hour=7), d.replace(hour=7), int(round(rhr)))
    add("V", end - timedelta(minutes=30), end - timedelta(minutes=30), round(hrv, 1))
    add("B", bed + timedelta(hours=3), bed + timedelta(hours=3), round(14.2 + rnd.gauss(0, .5), 1))
    add("O", bed + timedelta(hours=3), bed + timedelta(hours=3), round(min(100, 96.5 + rnd.gauss(0, .8)), 1))
    # heart rate every 10 min across the day (workout minutes are already dense)
    for m in range(0, 1440, 10):
        tt = d + timedelta(minutes=m)
        if tt in wk or tt > now: continue
        if bed <= tt <= end: v = rhr - 2 + 4 * math.sin(m / 55) + rnd.gauss(0, 2.2) - (3 if hp > -8 else 0)
        else:
            act = max(0, math.sin((m - 420) / 1440 * 2 * math.pi * 1.0)); v = 66 + 14 * act + rnd.gauss(0, 7) + (14 if rnd.random() < .06 else 0)
        add("H", tt, tt, int(max(40, min(190, round(v)))))
    # steps: hourly 07..22
    tot = 0
    for h in range(7, 23):
        n = int(max(0, rnd.gauss(520 if h not in (8, 12, 18) else 1100, 220))); tot += n
        add("P", d.replace(hour=h), d.replace(hour=h, minute=59), n)

# ---- POST samples -----------------------------------------------------------------------------------
tot = {"lines": 0, "upserted": 0, "bad": 0}
for i in range(0, len(lines), 2000):
    r = post("/api/ingest", "\n".join(lines[i:i + 2000]) + "\n", "text/plain", {"X-Client": "TEST-seed"})
    for k in tot: tot[k] += r.get(k, 0)
print("samples:", tot, "| workouts:", len(workouts))

# ---- POST journal -----------------------------------------------------------------------------------
items = []
for k, j in journal.items():
    day = datetime.fromisoformat(k); tags = j["tags"]
    meals = [{"at": int(day.replace(hour=hh).timestamp() * 1000), "protein_g": pr, "kcal": kc, "desc": ds, "src": "tap"}
             for hh, pr, kc, ds in ((8, 25, 450, "oats + whey"), (13, 40, 700, "chicken rice"), (20 if not tags["late_meal"] else 23, 35, 650, "dinner"))]
    items.append({"id": k, "cts": int(day.replace(hour=22).timestamp() * 1000), "data": {
        "day": k, "water_ml": rnd.randrange(1500, 3500, 250), "protein_g": sum(m["protein_g"] for m in meals), "kcal": sum(m["kcal"] for m in meals),
        "meals": meals, "tags": tags, "soreness": rnd.randint(1, 4), "mood": rnd.randint(2, 5), "note": "", "test": True,
        "cts": int(day.replace(hour=22).timestamp() * 1000)}})
r = post("/api/journal", json.dumps({"items": items}), "application/json")
print("journal:", r, "| tag yes/no:", {t: (sum(1 for j in journal.values() if j['tags'][t] is True), sum(1 for j in journal.values() if j['tags'][t] is False)) for t in TAGS})
