import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { Miniflare } from "miniflare";

const binary = resolve(process.argv[2] || "./period");
const root = await mkdtemp(join(tmpdir(), "period-cloud-"));
const token = randomUUID();
const mf = new Miniflare({
  host: "127.0.0.1", port: 0,
  workers: [{
    name: "period-store", modules: true, scriptPath: "cloud/worker.mjs",
    compatibilityDate: "2026-01-01", bindings: { PERIOD_TOKEN: token },
    durableObjects: { OBJECTS: { className: "PeriodStore", useSQLite: true } },
    r2Buckets: ["BUCKET"], kvNamespaces: ["CACHE"],
  }],
});
const run = promisify(execFile);
const client = home => async (...args) => {
  const result = await run(binary, args, {
    env: { ...process.env, PERIOD_HOME: home, PERIOD_TOKEN: token }, timeout: 15000,
  });
  assert.ok(!result.stdout.includes(token) && !result.stderr.includes(token));
  return result.stdout.trim();
};

async function settings(home, options) {
  await mkdir(home, { recursive: true, mode: 0o700 });
  await writeFile(join(home, "provider.json"), JSON.stringify({ token, ...options }), { mode: 0o600 });
}

async function until(condition) {
  for (let i = 0; i < 100; i++) {
    if (await condition()) return;
    await sleep(100);
  }
  assert.fail("Timed out waiting for " + condition);
}

const home = join(root, "one");
const other = join(root, "two");
const a = client(home);
const b = client(other);
let proxy;
try {
  const url = (await mf.ready).origin;
  const headers = { Authorization: "Bearer " + token };
  for (const source of ["durable", "r2"]) {
    const endpoint = url + "/v1/" + source + "/none/jobs";
    const get = () => fetch(endpoint, { headers });
    const put = (tag, body) => fetch(endpoint, { method: "PUT", headers: { ...headers, "If-Match": tag }, body });
    await settings(home, { url, source });
    assert.match(await a("provider"), /Jobs +0/);
    assert.equal((await fetch(endpoint)).status, 401);
    assert.equal((await put("bad", "{}")).status, 428);
    assert.equal((await put('"empty"', "bad")).status, 400);
    await a("add", source, "@daily", 'echo "job $PERIOD_JOB $PERIOD_TOKEN"', "--paused");
    const before = await get();
    const original = await before.text();
    const tag = before.headers.get("etag");
    assert.equal((await put('"empty"', original)).status, 412);
    const conditional = await fetch(endpoint, { headers: { ...headers, "If-None-Match": tag } });
    assert.equal(conditional.status, 304);
    assert.equal(conditional.headers.get("etag"), tag);
    for (const cache of ["none", "durable", "kv", "r2"]) {
      await settings(other, { url, source, cache });
      if (cache === "none") assert.match(await b("provider"), /none \(off\)/);
      else {
        assert.match(await b("provider"), /\(miss\)/);
        await until(async () => (await b("provider")).includes("(hit)"));
      }
      assert.equal(await b("export"), original);
    }
    // A corrupt cache cannot inject a job or replace one with an old version.
    const bucket = await mf.getR2Bucket("BUCKET", "period-store");
    await bucket.put("period/default/" + source + "/cache", '{"version":1,"jobs":[]}');
    assert.equal(await b("export"), original);
    await b("resume", source);
    assert.equal((await put(tag, original)).status, 412);
    assert.equal(JSON.parse(await a("export")).jobs[0].paused, false);
    assert.equal(await a("run", source), "job " + source);
    assert.equal(await b("history", "--json"), "[]");
    await assert.rejects(readFile(join(home, "jobs.json")), { code: "ENOENT" });
    await a("remove", source);
    // A single job can cross the Durable Object row boundary.
    const large = original.replace("echo", "x".repeat(550000));
    assert.equal((await put((await get()).headers.get("etag"), large)).status, 204);
    assert.equal(await (await get()).text(), large);
    await a("remove", source);
    console.log(source + " source passed with all four cache choices");
  }
  await settings(home, { url, source: "kv" });
  await assert.rejects(a("provider"), /remote source/);
  await settings(home, { url, source: "durable", cache: "invalid" });
  await assert.rejects(a("provider"), /for the cache/);
  await settings(home, { url: "http://example.org", source: "r2" });
  await assert.rejects(a("provider"), /HTTPS/);
  await settings(home, { url: "https://user@example.org", source: "r2" });
  await assert.rejects(a("provider"), /credentials/);
  await settings(home, { url, source: "r2", refresh_seconds: 0 });
  await assert.rejects(a("start"), /refresh_seconds/);
  await settings(home, { url, source: "durable", token: "wrong" });
  await assert.rejects(a("list"), /401/);
  await chmod(join(home, "provider.json"), 0o644);
  await assert.rejects(a("provider"), /chmod 600/);
  await chmod(join(home, "provider.json"), 0o600);

  // Only the scheduler sees this proxy. A second CLI updates the real Worker.
  let outage = false;
  let pending = false;
  proxy = createServer(async (req, res) => {
    if (outage) {
      pending = true;
      await sleep(3200);
      res.writeHead(503).end();
      return;
    }
    const result = await fetch(url + req.url, { headers: {
      ...headers, "If-None-Match": req.headers["if-none-match"] || "",
    } });
    res.writeHead(result.status, { ETag: result.headers.get("etag") });
    res.end(Buffer.from(await result.arrayBuffer()));
  });
  await new Promise(resolve => proxy.listen(0, "127.0.0.1", resolve));
  await settings(home, { url: "http://127.0.0.1:" + proxy.address().port, source: "durable", cache: "kv", refresh_seconds: 2 });
  await settings(other, { url, source: "durable", cache: "r2" });
  await b("add", "ticker", "@every 1s", "echo before >> events", "--cwd", root);
  await b("add", "slow", "@reboot", "sleep 25");
  await a("start");
  const events = () => readFile(join(root, "events"), "utf8").catch(() => "");
  await until(async () => (await events()).includes("before"));
  await b("edit", "ticker", "--command", "echo after >> events");
  await until(async () => (await events()).includes("after"));
  outage = true;
  await until(() => pending);
  const started = Date.now();
  await a("cancel", "slow");
  assert.ok(Date.now() - started < 2000, "the pending HTTP request blocked cancellation");
  await until(async () => (await readFile(join(home, "service.log"), "utf8")).includes("Scheduling suspended"));
  const frozen = await events();
  await sleep(1500);
  assert.equal(await events(), frozen);
  outage = false;
  await until(async () => (await events()).length > frozen.length);
  await a("stop");
  console.log("Cloud reload, cancellation, source outage and recovery passed");
} finally {
  await a("stop").catch(() => {});
  proxy?.close();
  await mf.dispose();
  await rm(root, { recursive: true, force: true });
}
