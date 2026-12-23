# Cloud storage for Period

The optional [Worker](worker.mjs) stores schedules. Period runs them on your
computer. Use one scheduler per schedule set. Multiple CLI clients can edit
the same jobs, but locks, history, output and cancellation stay on each host.

**Treat write access as shell access to the scheduler.** The Worker token
allows reading and changing commands and their saved environment variables.
Use a dedicated Worker and private storage for each trust boundary. Keep
secrets out of jobs, backups and source control.

## Choose a source and a cache

| Provider | `source` | `cache` | Worker binding |
| --- | --- | --- | --- |
| [Durable Objects](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/) | `durable` | `durable` | `OBJECTS`, included |
| [R2](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/) | `r2` | `r2` | `BUCKET` |
| [Workers KV](https://developers.cloudflare.com/kv/concepts/how-kv-works/) | — | `kv` | `CACHE` |
| No cache | — | `none` | — |

Start with `durable` and `none`. The [example configuration](wrangler.jsonc)
already includes that setup. To use R2 or KV, add the corresponding top-level
[bindings](https://developers.cloudflare.com/workers/wrangler/configuration/)
to `wrangler.jsonc` with your own resource names. Include only the ones you use.

```json
{
  "r2_buckets": [{ "binding": "BUCKET", "bucket_name": "your-private-bucket" }],
  "kv_namespaces": [{ "binding": "CACHE", "id": "your-namespace-id" }]
}
```

## Connect a scheduler

1. From this directory, choose a unique Worker name in `wrangler.jsonc`.
   To check the bundle locally, run `npx wrangler@4 deploy --dry-run`.
   To provision the Worker in your account, run `npx wrangler@4 deploy`.
   Save its HTTPS origin. Cloud usage may incur charges.
2. Generate a private random token, for example with `openssl rand -hex 32`.
   Run `npx wrangler@4 secret put PERIOD_TOKEN` and paste it at the prompt.
   The Worker rejects requests until this [secret](https://developers.cloudflare.com/workers/configuration/secrets/)
   is set.
3. On each trusted client, select a separate home for cloud jobs. Create
   `provider.json` privately and open it with your editor. The compact
   macOS executable uses the system libcurl. The portable build uses
   [curl](https://curl.se/docs/manpage.html) 8.3 or newer at `/usr/bin/curl`.

```sh
export PERIOD_HOME="$HOME/.period-cloud"
umask 077
mkdir -p "$PERIOD_HOME"
touch "$PERIOD_HOME/provider.json"
chmod 600 "$PERIOD_HOME/provider.json"
vi "$PERIOD_HOME/provider.json"
```

Use the same token and the Worker origin without a trailing slash.

```json
{
  "source": "durable",
  "cache": "none",
  "url": "https://your-worker.your-account.workers.dev",
  "token": "replace-with-your-private-token",
  "refresh_seconds": 5
}
```

4. Check the connection and review the jobs before starting.

```sh
period provider
period list
period start
```

Keep `PERIOD_HOME` set for subsequent commands in that shell. To return to
the default local store, run `period stop` followed by `unset PERIOD_HOME`.
Stop the service before changing provider settings. Changing the source
selects a separate job set. To transfer schedules, export from the old
source and import into the new one. Verify working directories, time zones
and permissions on the scheduler before enabling jobs.

## Consistency and availability

- The scheduler checks for changes every `refresh_seconds` (1–3600, default
  5). An unchanged version requires only a metadata check. A pause or edit
  can take one refresh plus network time to reach the scheduler.
- The Worker checks cached bytes against the source document's SHA-256
  digest. Missing, stale or corrupted cache data falls back to the source.
  KV entries expire after five minutes. Durable Objects and R2 each keep
  one replaceable cache copy per source. The Worker can use a separate
  key prefix per deployment via the optional `SPACE` variable.
- Writes require the revision the client read. A conflicting edit fails.
  Run `period list` and review the change before retrying. Each source holds
  one JSON document up to 4 MiB. Use the CLI for edits.
- If a refresh fails, Period suspends new scheduled launches until a valid
  document arrives. Existing commands continue under their normal deadlines.
  Period retries automatically and skips missed slots. Check `service.log`
  for failures. `period stop` and `period cancel NAME` work offline.
- Plain HTTP is accepted only at `127.0.0.1:PORT` for local tests.
  From the parent directory, `make test-cloud` runs the CLI against a
  disposable local Workers runtime with all three bindings. No account is
  needed.
