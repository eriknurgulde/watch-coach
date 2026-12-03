"""Survey an Apple Health export: which record types each source wrote, date ranges, density.

Usage: python inventory.py path/to/export.zip   (or path/to/export.xml)
Streams the XML, so huge exports are fine.
"""
import sys, zipfile, collections
import xml.etree.ElementTree as ET


def open_xml(path):
    if path.lower().endswith(".zip"):
        z = zipfile.ZipFile(path)
        name = next(n for n in z.namelist() if n.endswith("/export.xml") or n == "export.xml")
        return z.open(name)
    return open(path, "rb")


def main(path):
    stats = collections.defaultdict(lambda: {"n": 0, "first": None, "last": None, "days": set(), "values": collections.Counter()})
    for _, el in ET.iterparse(open_xml(path), events=("end",)):
        tag = el.tag
        if tag in ("Record", "Workout"):
            src = el.get("sourceName", "?")
            typ = el.get("type") or el.get("workoutActivityType")
            if tag == "Workout":
                typ = "Workout:" + (typ or "?")
            s = stats[(src, typ)]
            start = el.get("startDate", "")
            s["n"] += 1
            if s["first"] is None or start < s["first"]:
                s["first"] = start
            if s["last"] is None or start > s["last"]:
                s["last"] = start
            s["days"].add(start[:10])
            if typ == "HKCategoryTypeIdentifierSleepAnalysis":
                s["values"][el.get("value")] += 1
            el.clear()
        elif tag in ("HeartRateVariabilityMetadataList", "MetadataEntry", "InstantaneousBeatsPerMinute", "WorkoutStatistics", "WorkoutEvent", "WorkoutRoute", "FileReference"):
            pass
        else:
            el.clear()
    rows = sorted(stats.items(), key=lambda kv: (kv[0][0], -kv[1]["n"]))
    for (src, typ), s in rows:
        short = typ.replace("HKQuantityTypeIdentifier", "").replace("HKCategoryTypeIdentifier", "").replace("HKWorkoutActivityType", "")
        nd = len(s["days"])
        print(f"{src[:28]:28} | {short[:38]:38} | {s['n']:>8} recs | {nd:>4} days | {s['n']/max(nd,1):>7.1f}/day | {s['first'][:10]} .. {s['last'][:10]}")
        if s["values"]:
            print(" " * 31 + "sleep values: " + ", ".join(f"{k.replace('HKCategoryValueSleepAnalysis','')}={v}" for k, v in s["values"].most_common()))


if __name__ == "__main__":
    main(sys.argv[1])
