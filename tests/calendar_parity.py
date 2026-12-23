"""Exercise both public CLI entry points, including jumps across offset changes."""
import json
import os
from pathlib import Path
import random
import subprocess
import sys
import tempfile

portable, compact = (Path(p).resolve() for p in sys.argv[1:])

def cases():
    # Target both copies of a repeated wall time, gaps of 30 min, 1h and 24h,
    # dates before the epoch, and Gregorian century rules.
    yield "30 1 * * *", "America/New_York", "2026-11-01T04:00:00Z", 4
    yield "30 2 * * *", "America/New_York", "2026-03-07T00:00:00Z", 5
    yield "45 1 * * *", "Australia/Lord_Howe", "2026-04-04T12:00:00Z", 4
    yield "15 2 * * *", "Australia/Lord_Howe", "2026-10-03T12:00:00Z", 4
    yield "@daily", "Pacific/Apia", "2011-12-28T00:00:00Z", 5
    yield "@daily", "Asia/Kathmandu", "1985-12-30T00:00:00Z", 4
    yield "@hourly", "Europe/Berlin", "1969-12-31T20:00:00Z", 10
    yield "0 0 29 feb *", "UTC", "2096-02-29T00:00:00Z", 3
    yield "0 0 31 * *", "UTC", "1999-01-01T00:00:00Z", 25
    yield "*/5 * * * *", "UTC", "2262-04-11T23:45:00Z", 2
    yield "@yearly", "UTC", "2262-01-01T00:00:00Z", 1
    yield "0 0 31 2 mon", "UTC", "1970-01-01T00:00:00Z", 9
    yield "@every 11s", "UTC", "1969-12-31T23:59:49.5Z", 4
    yield "0 0 29 2 *", "America/New_York", "1959-01-01T00:00:00Z", 7
    yield "*/13 * * * *", "America/New_York", "1965-04-25T04:00:00Z", 27
    yield "0 0 * * *", "Pacific/Auckland", "2026-01-01T00:00:00Z", 1000
    # Cover both sides of the 31-byte numeric path, and incomplete fields.
    for size in (30, 31, 32, 33):
        expr = "0" * (size - 8) + " * * * *"
        yield expr, "UTC", "2026-01-01T00:00:00Z", 5
    for expr in ["*/7 10-20/2 1-18/3 1-12/3 0-7/2", "*/7 */11 */4 */5 */7", "0 * * * 7/3",
                 "* * * * 2-", "0 * * * */", "0 0 * * 3//2", "0 0 * * 2/0", "0-60 * * * *"]:
        yield expr, "UTC", "2026-01-01T00:00:00Z", 5
    for day in ["7/3", "7/1", "7-7/3", "*/2", "5/2", "1/2", "5-7/2", "fri/2", "1,7/3", "sun/3"]:
        yield f"0 0 * * {day}", "UTC", "2026-01-01T00:00:00Z", 12
    rng = random.Random(6128)
    fields = [
        ["*", "0", "59", "*/17", "3,6,7", "1-58/13"],
        ["*", "0", "23", "9-17", "2,11,16", "*/4"],
        ["*", "*/2", "15-31/3", "29", "31", "1,4,18", "3-8"],
        ["*", "2", "2,4,6", "jan-mar,nov", "7-12/3", "dec"],
        ["*", "*/2", "sun", "1-5", "0,1,7", "tue,thu", "fri-sat", "6/2"],
    ]
    for _ in range(160):
        expr = " ".join(rng.choice(f) for f in fields)
        zone = rng.choice(["UTC", "Asia/Kathmandu", "Australia/Lord_Howe", "America/New_York"])
        year = rng.choice([1967, 1970, 1999, 2010, 2024, 2026, 2031])
        yield expr, zone, f"{year}-{rng.randint(1,12):02d}-22T23:57:33Z", 8

def run(binary, args, home):
    result = subprocess.run([binary, *args], env=dict(os.environ, PERIOD_HOME=home),
                            capture_output=True, text=True, timeout=10)
    assert result.returncode in (0, 1, 2), (args, binary, result.stderr)
    if result.returncode:
        return result.returncode
    times = json.loads(result.stdout)
    assert len(times) == int(args[-1]) and times == sorted(set(times)), (args, binary, times)
    return times

with tempfile.TemporaryDirectory() as home:
    errors = []
    for i, (expr, tz, start, count) in enumerate(cases(), 1):
        args = ["next", expr, "--tz", tz, "--from", start, "--json", "--count", str(count)]
        reference = run(portable, args, home)
        actual = run(compact, args, home)
        if reference != actual:
            errors.append((args, str(reference)[:230], str(actual)[:230]))
    for err in errors[:8]:
        print(err)
    assert not errors, f"{len(errors)}/{i} calendar cases differed"
    print(f"Matched {i} calendar and interval previews.")
