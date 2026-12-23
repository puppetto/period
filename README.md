# Period

A per-user cron scheduler and CLI in [Blood](https://blood-lang.org/). The single
`period` executable manages jobs, runs commands and keeps local history.
It leaves your system crontab alone. Jobs stay local by default. Optional
[cloud storage](cloud/README.md) lets several clients manage one schedule.

[Website](https://puppetto.com/period) · [Download for Apple silicon](https://github.com/puppetto/period/releases/download/v0.2.1/period-macos-arm64.tar.gz) · [Release checksums](https://github.com/puppetto/period/releases/tag/v0.2.1) · [Benchmarks](https://puppetto.com/period/benchmarks) · [MIT license](LICENSE)

The release archive contains an ad hoc signed executable for Apple silicon
on macOS 15 or later. It has no Apple notarization. If macOS blocks the
download, follow the source build instructions below.

[![Period found the next runs for 10,000 precompiled schedules in 105 microseconds on an Apple M4 Max](site/public/preview.jpg)](https://puppetto.com/period)

## Try it

```sh
period add hello '@every 10s' 'echo "Hello from $PERIOD_JOB"'
period next hello --count 3
period run hello
period start
period list
period logs hello
```

`run` executes immediately. `start` launches the scheduler in the background
and waits for it to be ready. Changes take effect while it runs. To clean up
the example, use `period remove hello`. Use `period stop` to stop the scheduler
and cancel all its active commands.

## Build and install

The project pins Blood 0.0.19 and locks the first-party `schedule` and `time`
packages. Install the [Blood toolchain](https://github.com/anomalyco/blood/tree/v0.0.19#get-started)
and Clang 16 or newer. On Apple Silicon, use the Xcode Command Line Tools.
The first build fetches the locked packages.

```sh
git clone https://github.com/puppetto/period.git
cd period
make test
make install
export PATH="$HOME/.local/bin:$PATH"
period --version
```

`make` builds `./period`. `make install` copies just that file to
`~/.local/bin/period`. Override `PREFIX` or `BLOOD` to change the installation
prefix or compiler path. Both builds use `/bin/sh` and system time zone data.

### Compact build

For an executable **under 100,000 bytes** on Apple Silicon macOS 15 or
newer, install Homebrew LLVM and run `make compact`. The [build script](build-small.sh)
uses `/opt/homebrew/opt/llvm/bin` or `LLVM_BIN`. It checks the macOS code
signature and byte count before replacing the executable. The verified
toolchain uses LLVM 20.1.8 and Blood 0.0.19.

`make` selects this build automatically on Apple Silicon when LLVM is
available. The [compact Blood package](compact/main.blood) implements the
CLI, scheduling, storage policy and job supervision. An [Objective-C bridge](compact/host.m)
uses the Mac's Foundation, libSystem and libcurl for JSON, dates, files,
processes and HTTP. All application code is in the executable. Running it
needs no compiler, separate Blood runtime, helper package or cloud account.

Other hosts and Macs without LLVM use the larger portable Blood build.
Run `make portable` for a separate `./period-portable` executable or
`make clean && LLVM_BIN=off make` to build it as `./period`. The two builds
share the same file formats, job locks and service controls. Only Apple
Silicon macOS has been verified here.

### Verification

- `make test` checks and lints both packages, runs the portable Blood unit
  tests and exercises the selected executable through the CLI.
- `make test-compat` builds both executables on Apple Silicon. Python 3
  compares schedule results, checks the compact size and tests job edits,
  history, cancellation and service control in both directions.
- `make test-cloud` runs the selected CLI against a disposable local
  Workers runtime using Node.js and npm. It needs no cloud account.

All tests use temporary homes. Keep both implementations in sync when
changing commands or storage formats. The help text and login service
templates are shared at build time.

## Everyday commands

| To | Run |
| --- | --- |
| Schedule weekday mornings | `period add report '0 9 * * MON-FRI' './report.sh' --tz America/New_York` |
| Pass literal arguments | `period add greeting @daily -- echo 'one argument' '$HOME'` |
| Set a deadline and retries | `period edit report --timeout 10m --retries 2` |
| Change the schedule | `period edit report --schedule '0 8 * * MON-FRI'` |
| Change the working directory and environment | `period edit report --cwd ~/work --env MODE=weekly` |
| Set a different command | `period edit report --command './weekly.sh'` |
| Rename a job | `period edit greeting --name welcome` |
| Inspect the schedule | `period list` or `period show report` |
| Check the active store and cache | `period provider` |
| Pause or resume future launches | `period pause report` or `period resume report` |
| Test a command, including a paused job | `period run report` |
| Stop just the current run | `period cancel report` |
| Read the most recent output | `period logs report` |
| Review the latest attempts | `period history report --limit 5` or `period history` |
| Remove a job | `period remove report` |
| Inspect or control the service | `period status`, `period start`, `period restart`, `period stop` |
| Run under a supervisor | `period serve` |
| See all options | `period help` |

Names start with an ASCII letter or digit and may also contain dots, dashes
and underscores. Use up to 64 characters. Names must be unique even on
case-insensitive filesystems. Renames and removals retain earlier history
under the original name.

Jobs default to the directory where you added them. The command is a single
shell script passed to `/bin/sh -c`. Use single quotes around the script to
defer expansion until run time. With `-- PROGRAM ARG...` each word is shell
quoted for you. Keep long-running commands in the foreground. Each job gets
its own process group, closed stdin, merged stdout and stderr, and the
launcher's environment except `PERIOD_TOKEN`. `PERIOD_JOB` contains its name. Repeat `--env KEY=VALUE`
to add overrides, or use `--clear-env` to clear saved overrides.

## Timing

```sh
period check '*/15 8-18 * * MON-FRI'
period next '30 1 * * *' --tz America/New_York --from 2026-11-01T04:00:00Z --count 2
period check
```

- The five fields are minute, hour, day of month, month, and weekday. Lists,
  ranges, steps and three-letter names work. Sunday is 0 or 7. When both day
  fields are restricted and neither starts with a star, either can match.
- **Upgrading from compact 0.2.0** · Weekday steps without an explicit end
  now follow Blood’s portable scheduler. They run through Saturday and use
  Sunday as day 0. For the old timing, use `5-7/2` instead of `5/2` for Friday
  and Sunday, or `7` instead of `7/3` for Sunday alone. Preview existing steps
  with `period next NAME` before restarting the service.
- Presets include `@hourly`, `@daily`, `@midnight`, `@weekly`, `@monthly`,
  `@yearly` and `@annually`. `@reboot` fires once at scheduler startup, including
  a restart. Adding or resuming a startup job waits until the next start.
- `@every 30s`, `@every 5m`, `@every 2h` and `@every 1d` use multiples of the
  interval since the Unix epoch. Intervals and timeouts accept a positive
  whole number plus `s`, `m`, `h` or `d`, up to 365 days.
- Calendar jobs use local time by default. Use `--tz UTC` or an IANA zone.
  The spring gap skips missing local times. The autumn fold runs both
  occurrences. `next` previews the timing rule even for paused jobs.
- The service skips missed slots while stopped and skips overlapping runs
  of the same job. Different jobs run concurrently. Pausing, editing and
  removing affect future launches. `cancel` targets one active run and
  suppresses retries. A timeout kills that attempt's process group.
- `--timeout 0` disables the deadline. `--retries N` immediately retries a
  nonzero exit or timeout up to 10 times. Both settings default to zero.
  Each attempt gets its own history entry.

## Storage and automation

Set `PERIOD_HOME` to select a different state directory. The default is
`~/.period`. Use a private local filesystem. In local mode the CLI serializes writes and
replaces `jobs.json` atomically. A malformed edit suspends launches until the
file is repaired. Check `period check` and `service.log` for details. A
foreground service writes diagnostics to stderr. SIGINT and SIGTERM stop it.
SIGHUP reloads the schedule and time zones.

For shared schedules, [configure a Worker](cloud/README.md) and create a
private `provider.json` in your Period home. Choose Durable Objects or R2
for jobs and optionally cache reads in Durable Objects, R2 or Workers KV.
Run `period provider` to check connectivity and cache hits. Only job
definitions leave the machine. Use a single scheduler per remote job set.

History retains the latest 100 attempts across all jobs, with the first
16 KiB of output per attempt as UTF-8 text. `period run` streams the full
combined output and returns the final exit code. Timeouts return 124 and
cancellations return 130. CLI usage and validation errors return 2, I/O
errors return 1.

`list`, `show`, `status`, `next` and `history` support `--json`. JSON timestamps
are UTC. `show --json` and `export` include saved environment values. Treat
commands, backups, environment values and logs as sensitive data.

```sh
umask 077
period export > period-backup.json
PERIOD_HOME="$HOME/.period-restored" period import period-backup.json
```

JSON import preserves enabled states and merges new jobs. A bad record or
name collision rejects the entire import. Use `-` to read from stdin. Only
import files whose commands you trust.

### Bring over a user crontab

```sh
crontab -l | period check --crontab -
crontab -l | period import --crontab -
period list
```

Period names jobs by source line, such as `cron-4`, and imports them paused.
Review with `period show cron-4` and optionally rename with `period edit cron-4
--name backup`. Avoid running the original schedule alongside the copy when
you resume it. The importer accepts user crontabs with shell assignments,
`CRON_TZ`, comments and escaped percent signs. System tables with a user
column, cron mail, custom shells and percent-delimited stdin need manual
conversion. [Crontab syntax](https://man7.org/linux/man-pages/man5/crontab.5.html)

## Optional login service

`period start` lasts for the current session. For automatic login startup,
run `period unit` from the installed binary to print the definition for the
current OS. It embeds the executable and state paths. Stop any standalone
instance first. A supervisor may have a different PATH from the terminal,
so use absolute paths or set `--env PATH=...`.

For [launchd](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/CreatingLaunchdJobs.html)
on macOS, use a per-user LaunchAgent.

```sh
mkdir -p "$HOME/Library/LaunchAgents"
plist="$HOME/Library/LaunchAgents/local.period.plist"
period unit launchd > "$plist"
plutil -lint "$plist"
launchctl bootstrap "gui/$(id -u)" "$plist"
```

To disable it, run `launchctl bootout "gui/$(id -u)/local.period"` and
remove that plist.

For [systemd](https://man7.org/linux/man-pages/man5/systemd.service.5.html)
on Linux, use a user unit.

```sh
mkdir -p "$HOME/.config/systemd/user"
period unit systemd > "$HOME/.config/systemd/user/period.service"
systemctl --user daemon-reload
systemctl --user enable --now period.service
```

To disable it, run `systemctl --user disable --now period.service`.

## Website

The [website source and artwork](site/) include an interactive clock, a fabric
simulation and scripts to render the hourglass. Run the site locally with
`cd site && npm ci && npm run dev`. The website dependencies and artwork are
separate from the scheduler and its release archive.
