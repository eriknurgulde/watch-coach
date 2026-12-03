"""Watch Coach — laptop side (optional).

    python coach.py                 # newest export*.zip in Downloads -> open dashboard on this PC
    python coach.py path/to/export.zip
    python coach.py --convert-only  # just write data/history.txt (to copy onto the phone)
    python coach.py --upload [--key KEY] [--base URL]   # push data/history.txt to the cloud API
                                    # (key from WATCHCOACH_KEY if --key omitted)

Everything stays on this computer: the server listens on 127.0.0.1 only.
"""
import sys, os, re, glob, json, zipfile, collections, http.server, threading, webbrowser
import urllib.request, urllib.error
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(ROOT, "web")
DATA = os.path.join(ROOT, "data")
HISTORY = os.path.join(DATA, "history.txt")
STAMP = os.path.join(DATA, "source.json")
PORT = int(os.environ.get("PORT", "8781"))

TYPES = {
    "HKQuantityTypeIdentifierHeartRate": "H",
    "HKQuantityTypeIdentifierRestingHeartRate": "R",
    "HKQuantityTypeIdentifierHeartRateVariabilitySDNN": "V",
    "HKQuantityTypeIdentifierRespiratoryRate": "B",
    "HKQuantityTypeIdentifierOxygenSaturation": "O",
    "HKCategoryTypeIdentifierSleepAnalysis": "S",
    "HKQuantityTypeIdentifierStepCount": "P",
}
SLEEP = {"InBed": "inbed", "AsleepUnspecified": "asleep", "Asleep": "asleep", "Awake": "awake",
         "AsleepCore": "core", "AsleepDeep": "deep", "AsleepREM": "rem"}


def wall(ts):
    """'2026-03-11 08:00:00 +0500' -> '2603110800' (local wall time as recorded)."""
    return ts[2:4] + ts[5:7] + ts[8:10] + ts[11:13] + ts[14:16]


def clean(s):
    return re.sub(r"[|\n\r]", " ", s or "")


def convert(zip_path, out_path):
    z = zipfile.ZipFile(zip_path)
    name = next(n for n in z.namelist() if n.endswith("export.xml") and "cda" not in n)
    lines = ["#watchcoach v1 laptop-import"]
    steps = collections.defaultdict(float)  # (day, source) -> sum
    n = 0
    for _, el in ET.iterparse(z.open(name)):
        if el.tag == "Record":
            code = TYPES.get(el.get("type"))
            if code:
                src = clean(el.get("sourceName"))
                s, e, v = wall(el.get("startDate")), wall(el.get("endDate")), el.get("value", "")
                if code == "P":
                    steps[(s[:6], src)] += float(v or 0)
                else:
                    if code == "S":
                        v = SLEEP.get(v.replace("HKCategoryValueSleepAnalysis", ""), "asleep")
                    elif code == "O":
                        v = str(round(float(v) * 100, 1)) if float(v) <= 1 else v
                    lines.append(f"{code}|{s}|{e}|{v}|{src}")
                    n += 1
        elif el.tag == "Workout":
            src = clean(el.get("sourceName"))
            kind = (el.get("workoutActivityType") or "").replace("HKWorkoutActivityType", "")
            lines.append(f"W|{wall(el.get('startDate'))}|{wall(el.get('endDate'))}|{clean(kind)}|{src}")
        if el.tag in ("Record", "Workout"):
            el.clear()
    for (day, src), total in sorted(steps.items()):
        lines.append(f"P|{day}0000|{day}2359|{round(total)}|{src}")
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    return n + len(steps)


def newest_export():
    downloads = os.path.join(os.path.expanduser("~"), "Downloads")
    zips = [p for p in glob.glob(os.path.join(downloads, "*.zip")) if re.search(r"export", os.path.basename(p), re.I)]
    return max(zips, key=os.path.getmtime) if zips else None


def ensure_history(zip_path):
    if not zip_path:
        print("No export*.zip found in Downloads — starting with whatever the dashboard already has.")
        return
    st = os.stat(zip_path)
    stamp = {"path": zip_path, "size": st.st_size, "mtime": st.st_mtime}
    try:
        if json.load(open(STAMP)) == stamp and os.path.exists(HISTORY):
            print(f"Using cached import of {os.path.basename(zip_path)}")
            return
    except Exception:
        pass
    print(f"Reading {zip_path} (this can take a minute)...")
    count = convert(zip_path, HISTORY)
    json.dump(stamp, open(STAMP, "w"))
    print(f"Imported {count} records -> {HISTORY}")


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=WEB, **kw)

    def do_GET(self):
        if self.path.split("?")[0] == "/history.txt":
            if not os.path.exists(HISTORY):
                self.send_error(404)
                return
            body = open(HISTORY, "rb").read()
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()

    def log_message(self, *a):
        pass


DEFAULT_BASE = "https://YOUR-PROJECT.pages.dev"


def opt_value(name):
    """Value of '--name VALUE' or '--name=VALUE' in argv, else None."""
    argv = sys.argv[1:]
    for i, a in enumerate(argv):
        if a == name and i + 1 < len(argv):
            return argv[i + 1]
        if a.startswith(name + "="):
            return a.split("=", 1)[1]
    return None


def upload(base, key, chunk=3000):
    if not key:
        sys.exit("Need the sync key: set WATCHCOACH_KEY or pass --key.")
    lines = [l for l in open(HISTORY, encoding="utf-8").read().splitlines() if l.strip() and not l.startswith("#")]
    total = len(lines)
    print(f"Uploading {total} lines from {HISTORY} to {base}/api/ingest in chunks of {chunk}")
    sent = new = bad = 0
    for i in range(0, total, chunk):
        body = (chr(10).join(lines[i:i + chunk]) + chr(10)).encode("utf-8")
        req = urllib.request.Request(base.rstrip("/") + "/api/ingest", data=body, method="POST", headers={
            "Authorization": "Bearer " + key, "Content-Type": "text/plain; charset=utf-8", "X-Client": "coach.py",
            "User-Agent": "WatchCoach-uploader/1.0"})  # Cloudflare blocks Python's default User-Agent (403)
        for attempt in (1, 2, 3):
            try:
                with urllib.request.urlopen(req, timeout=120) as r:
                    res = json.load(r)
                break
            except urllib.error.HTTPError as e:
                if e.code == 401:
                    sys.exit("Rejected (401): wrong sync key.")
                if e.code == 403:
                    sys.exit("Blocked (403) by Cloudflare's bot protection, not a key problem.")
                if attempt == 3:
                    sys.exit(f"Upload failed at line {i}: HTTP {e.code} {e.read()[:200]!r}")
            except Exception as e:
                if attempt == 3:
                    sys.exit(f"Upload failed at line {i}: {e}")
        sent += res.get("lines", 0); new += res.get("upserted", 0); bad += res.get("bad", 0)
        print(f"  {min(i + chunk, total)}/{total}  (new/changed so far: {new}, skipped: {bad})")
    print(f"Done. {sent} lines sent, {new} new or changed, {bad} skipped. Safe to re-run: duplicates are ignored.")


def main():
    if "--upload" in sys.argv:
        if not os.path.exists(HISTORY):
            ensure_history(newest_export())
        if not os.path.exists(HISTORY):
            sys.exit("No data/history.txt and no export*.zip in Downloads to build it from.")
        upload(opt_value("--base") or DEFAULT_BASE, opt_value("--key") or os.environ.get("WATCHCOACH_KEY"))
        return
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    zip_path = args[0] if args else newest_export()
    ensure_history(zip_path)
    if "--convert-only" in sys.argv:
        return
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    url = f"http://127.0.0.1:{PORT}/"
    print(f"Dashboard: {url}   (Ctrl+C to stop)")
    if "--no-browser" not in sys.argv:
        threading.Timer(0.5, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
