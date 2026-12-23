#!/bin/sh
# Exercise the actual binary without touching a user's jobs or login services.
set -eu
period=${1:-./period}
scratch=$(mktemp -d "${TMPDIR:-/tmp}/period-cli.XXXXXXXX")
export PERIOD_HOME="$scratch/home"
cleanup_period_tests() {
    "$period" stop >/dev/null 2>&1 || true
    rm -rf "$scratch"
}
trap cleanup_period_tests EXIT
trap 'exit 1' HUP INT TERM

expect_failure() {
    if "$@" >"$scratch/out" 2>"$scratch/err"; then
        echo "Expected failure from $*" >&2
        exit 1
    fi
    test -s "$scratch/err"
}

wait_for_text() {
    attempts=0
    until grep -Fq "$1" "$2" 2>/dev/null; do
        attempts=$((attempts + 1))
        if [ "$attempts" -gt 120 ]; then
            echo "Timed out looking for $1 in $2" >&2
            cat "$PERIOD_HOME/service.log" >&2 || true
            exit 1
        fi
        sleep 0.05
    done
}

"$period" --version | grep -q 'Period'
test "$("$period" list --json)" = '[]'
if [ "$(uname -s)" = Darwin ]; then
    "$period" unit > "$scratch/period.plist"
    plutil -lint "$scratch/period.plist"
fi
"$period" next '0 9 * * MON-FRI' --tz America/New_York --count 2 \
    --from 2026-12-24T21:00:00Z --json | grep -Fq '["2026-12-25T14:00:00Z","2026-12-28T14:00:00Z"]'
expect_failure "$period" check '0 0 31 FEB *'
expect_failure "$period" add ../bad @daily true
expect_failure "$period" add bad @daily true --tz Not/AZone
expect_failure "$period" add bad @daily true --unknown

"$period" add literal @daily --paused -- echo 'two words' "don't" '; false'
test "$("$period" run literal)" = "two words don't ; false"
test "$("$period" logs literal)" = "two words don't ; false"
"$period" edit literal --command 'exit 7' --retries 1
code=0
"$period" run literal || code=$?
test "$code" = 7
"$period" history literal --json | grep -q '"attempt":2,"status":"failed","code":7'
"$period" edit literal --command 'head -c 65536 /dev/zero' --retries 0
"$period" run literal > "$scratch/burst"
test "$(wc -c < "$scratch/burst")" -eq 65536
"$period" logs literal > "$scratch/retained" 2> "$scratch/notice"
test "$(wc -c < "$scratch/retained")" -eq 16384
grep -q truncated "$scratch/notice"
"$period" remove literal

# Writers racing to append unrelated jobs must all survive.
pids=""
for name in a b c d e f; do
    "$period" add "$name" @daily true --paused > /dev/null 2>&1 &
    pids="$pids $!"
done
for pid in $pids; do wait "$pid"; done
for name in a b c d e f; do "$period" show "$name" > /dev/null; done

printf '%s\n' 'MODE="ok 123"' '@daily echo "$MODE"' > "$scratch/table"
"$period" check --crontab "$scratch/table"
"$period" import --crontab - < "$scratch/table"
"$period" edit cron-2 --name imported
test "$("$period" run imported)" = "ok 123"
"$period" export > "$scratch/backup"
PERIOD_HOME="$scratch/restore" "$period" import - < "$scratch/backup"
PERIOD_HOME="$scratch/restore" "$period" export | cmp "$scratch/backup" -
expect_failure "$period" import "$scratch/backup"
printf '%s\n' '@daily true' '60 * * * * false' > "$scratch/broken"
expect_failure "$period" import --crontab "$scratch/broken"
"$period" export | cmp "$scratch/backup" -

"$period" add boot @reboot 'echo start >> events' --cwd "$scratch"
"$period" add fast '@every 1s' 'echo "$MODE" >> events' --cwd "$scratch" --env MODE=tick
"$period" add slow '@every 1s' 'echo slow >> events; sleep 20' --cwd "$scratch"
"$period" add skipped '@every 1s' 'echo excluded >> events' --cwd "$scratch" --paused
"$period" start
"$period" status --json | grep -q '"running":true'
expect_failure "$period" serve
wait_for_text start "$scratch/events"
wait_for_text slow "$scratch/events"
wait_for_text tick "$scratch/events"
expect_failure "$period" run slow
grep -q 'already running' "$scratch/err"
"$period" edit fast --env MODE=updated
wait_for_text updated "$scratch/events"
if grep -q excluded "$scratch/events"; then exit 1; fi
"$period" pause fast
"$period" resume skipped
wait_for_text excluded "$scratch/events"
test "$(grep -c '^start$' "$scratch/events")" -eq 1
test "$(grep -c '^slow$' "$scratch/events")" -eq 1
"$period" pause slow
"$period" cancel slow
"$period" history slow --json | grep -q '"status":"cancelled"'
"$period" status --json | grep -q '"running":true'
expect_failure "$period" cancel slow
"$period" restart
"$period" pause skipped
cp "$PERIOD_HOME/jobs.json" "$scratch/valid"
printf '{bad edit' > "$PERIOD_HOME/jobs.json"
wait_for_text 'Scheduling suspended' "$PERIOD_HOME/service.log"
cp "$scratch/valid" "$PERIOD_HOME/jobs.json"
"$period" edit fast --env MODE=recovered
"$period" resume fast
wait_for_text recovered "$scratch/events"
"$period" stop
"$period" status --json | grep -q '"running":false'
test "$(grep -c '^start$' "$scratch/events")" -eq 2

# Corrupted jobs must never be replaced by an empty document on the next edit.
printf '{broken' > "$PERIOD_HOME/jobs.json"
expect_failure "$period" add x @daily true
test "$(cat "$PERIOD_HOME/jobs.json")" = '{broken'
expect_failure "$period" start
echo 'Period CLI checks passed'
