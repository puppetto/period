"""Exercise repeated schedules, plan eviction, data ownership and noncreating lock probes."""
import fcntl
import json
import os
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo
import subprocess
import sys
from tempfile import TemporaryDirectory

binary = Path(sys.argv[1]).resolve()

with TemporaryDirectory() as work:
    home = Path(work)
    env = dict(os.environ, PERIOD_HOME=work)
    def run(*args, success=True):
        proc = subprocess.run([binary, *args], capture_output=True, env=env, text=True, timeout=10)
        assert (proc.returncode == 0 if success else proc.returncode in (1, 2)), (args, proc.stderr)
        return proc.stdout

    zones = ["UTC", "America/New_York", "Australia/Lord_Howe", "Asia/Kathmandu"]
    jobs = []
    for i in range(320):
        rules = f"{i % 60} {i // 60} * * *"
        jobs.append(dict(name=f"job-{i}", schedule=rules, tz=zones[i % 4],
                         cwd="/", command="echo '\u00e9'\n# slash \\ and quote \"",
                         env={"VALUE": f"row {i}\t\u2764"} if i % 2 else {}))
    jobs.extend([dict(jobs[0], name="copy"), dict(jobs[1], name="sleeping", paused=True),
                 dict(jobs[2], name="boot", schedule="@reboot")])
    file = home / "jobs.json"
    file.write_text(json.dumps({"version": 1, "jobs": jobs}))
    rows = json.loads(run("list", "--json"))
    assert len(rows) == len(jobs) and not list(home.glob("job-*.lock"))
    for job, row in zip(jobs, rows):
        assert row["name"] == job["name"] and row["tz"] == job["tz"] and not row["running"]
        if job["name"] in ("boot", "sleeping"):
            assert row["next"] is None
        else:
            # The next occurrence is always at this job's own local minute and hour.
            wall = datetime.fromisoformat(row["next"].replace("Z", "+00:00")).astimezone(ZoneInfo(job["tz"]))
            assert [str(wall.minute), str(wall.hour)] == job["schedule"].split()[:2], (job, row)
    assert rows[0]["next"] == rows[-3]["next"]
    export = json.loads(run("export"))["jobs"]
    for job, row in zip(jobs, export):
        assert all(row[k] == v for k, v in job.items()), (job, row)

    lock = home / "job-job-101.lock"
    with lock.open("wb") as fd:
        fcntl.flock(fd, fcntl.LOCK_EX)
        assert [row["name"] for row in json.loads(run("list", "--json")) if row["running"]] == ["job-101"]
    assert not any(row["running"] for row in json.loads(run("list", "--json")))
    lock.unlink()
    lock.symlink_to(file)
    run("list", "--json", success=False)
    for suffix in [".Z", "Zx", "Z+00:00", "+00:0", "-0000", " ", "+a0:11", ".123", "+24:59"]:
        run("next", "@daily", "--from", "2026-05-01T00:00:00" + suffix, success=False)
    print("Compact table, time zone, JSON and lock checks passed.")
