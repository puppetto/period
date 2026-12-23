"""Compare separate native binaries and exercise upgrades in an isolated home."""
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from time import monotonic, sleep

portable, compact = (Path(p).resolve() for p in sys.argv[1:])
assert compact.stat().st_size < 100_000, "compact executable exceeded 100 kB"

def run(binary, *args, code=0):
    result = subprocess.run(
        [binary, *args], env=env, capture_output=True, timeout=12, text=True,
    )
    assert result.returncode == code, (binary, args, result.returncode, result.stderr)
    return result.stdout

def compare(*args):
    values = []
    for binary in (portable, compact):
        result = subprocess.run([binary, *args], env=env, capture_output=True, timeout=12, text=True)
        assert result.returncode in (0, 1, 2), (args, result.stderr)
        values.append((result.returncode, result.stdout.replace(str(binary), "<period>")))
    assert values[0] == values[1], (args, values)

def timing():
    compare("next", "@daily", "--from", "2026-01-01T00:00:00Z", "--tz", "UTC", "--count", "2")
    cases = [
        ("UTC", "2026-11-01T04:00:32Z"),
        ("America/New_York", "2026-11-01T03:59:00Z"),
        ("America/Los_Angeles", "2026-03-08T00:00:00Z"),
        ("Asia/Kathmandu", "2026-09-13T12:30:00Z"),
        ("Australia/Lord_Howe", "2026-04-04T10:00:00Z"),
        ("Europe/Berlin", "2026-10-24T04:00:00+03:00"),
    ]
    expressions = [
        "@hourly", "@weekly", "@monthly", "@annually", "@reboot", "@every 7s",
        "30 1 * * *", "0 2 * * *", "0 6 * * 5-7", "*/10 1-3 * Jan-Mar,Nov 1-7/2",
        "15 2 29 FEB *", "0 8 30,31 2,4 5", "0 0 */2 * */2", "0 0 31 4 *",
        "50 9 * * MON-FRI", "@midnight", "10/2 1 * * *", "0 0 * * 7", "0 0 * * Sun",
    ]
    for zone, start in cases:
        for expr in expressions:
            compare("next", expr, "--from", start, "--tz", zone, "--count", "4", "--json")
    for start in [
        "2026-03-30T00:00:00", "2026-02-30T00:00:00Z", "2025-12-01", "bad",
        "2026-11-01T04:00:01.999999999Z", "2027-01-02T00:00:00Zx",
        "2026-01-01T00:00:00-08:00", "2026-01-01T00:00:00+0100", "2026-12-31T23:59:60Z",
    ]:
        compare("next", "@every 1s", "--from", start, "--count", "1", "--json")
    for expr in [
        "@every", "0 0 0 * *", "0 0 * * FRI-SUN", "@YEARLY", "@EVERY 1s", "@DAILY",
        "0 0 * 13 *", "0x0 0 1 2 *", "0 1/3 * * *", "0 0 * * 0-7", "* * * * *",
        "30 24 * * *", "5/0 * * * *", "0 9 31 feb 3", "0 0 30 2 */2", "0 0 30 2 0-7",
        "0 0 31 APR *", "@every 0s", "@every 365d", "@every 367d", "@every 12m",
        "@every 1y", "@every 10ms",
    ]:
        compare("check", expr)
    for zone in [
        "America/Los_Angeles", "local", "UTC", "GMT", "GMT+3", "../../etc/passwd",
        "../zoneinfo/UTC", "Not/AZone", "Asia/Kolkata", "Etc/UTC", "US/Pacific",
    ]:
        compare("check", "@daily", "--tz", zone)

def upgrade(home):
    compare("--help")
    compare("unit", "launchd")
    compare("unit", "systemd")
    compare("import", str(home / "missing"))
    run(portable, "add", "existing", "@hourly", 'echo "$MESSAGE"', "--env", "MESSAGE=hello", "--paused")
    assert run(portable, "run", "existing") == "hello\n"
    compare("logs", "existing")
    compare("export")
    compare("provider")
    run(compact, "edit", "existing", "--name", "renamed", "--env", "MESSAGE=escaped ' ✓")
    assert run(portable, "run", "renamed") == "escaped ' ✓\n"
    assert run(compact, "logs", "renamed") == "escaped ' ✓\n"
    run(compact, "add", "deadline", "@daily", "sleep 20", "--timeout", "1s", "--paused")
    run(compact, "run", "deadline", code=124)
    history = json.loads(run(portable, "history", "deadline", "--json"))
    assert history[0]["status"] == "timeout"
    compare("export")
    compare("logs", "existing")

    # Each scheduler must accept a cancel ticket and a stop from the other CLI.
    event = home / "started"
    run(portable, "add", "boot", "@reboot", "echo ready > started; sleep 30", "--cwd", str(home))
    for server, client in [(compact, portable), (portable, compact)]:
        try:
            run(server, "start")
            deadline = monotonic() + 5
            while not event.exists():
                assert monotonic() < deadline, "startup job did not run"
                sleep(0.05)
            assert json.loads(run(client, "status", "--json"))["running"]
            run(client, "cancel", "boot")
            run(client, "stop")
            assert not json.loads(run(server, "status", "--json"))["running"]
            assert json.loads(run(client, "history", "boot", "--json"))[0]["status"] == "cancelled"
            event.unlink()
        finally:
            run(server, "stop")

with TemporaryDirectory(prefix="period-upgrade-") as scratch:
    home = Path(scratch).resolve() / "home & 100%"
    env = dict(os.environ, PERIOD_HOME=str(home))
    timing()
    print("Schedule comparisons passed")
    upgrade(home)
    print("Bidirectional job, history and service compatibility passed")
