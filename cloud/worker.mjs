import { DurableObject } from "cloudflare:workers";

const MAX = 4 * 1024 * 1024;
const CHUNK = 512 * 1024;
const EMPTY = '{"version":1,"jobs":[]}';
const bytes = new TextEncoder();
const hex = (array) => Array.from(new Uint8Array(array), b => b.toString(16).padStart(2, "0")).join("");
const digest = async data => hex(await crypto.subtle.digest("SHA-256", data));
const reply = (status, text = null, headers = {}) =>
  new Response(text, { status, headers: { "Cache-Control": "private, no-store", ...headers } });

// One logical document per object. Small rows keep a full jobs file below
// the per-row limit. The version check and all replacements commit together.
export class PeriodStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS parts (i INTEGER PRIMARY KEY, hash TEXT, data BLOB)");
  }

  head() {
    const hash = this.sql.exec("SELECT hash FROM parts WHERE i = 0").toArray()[0]?.hash;
    return hash ? { tag: hash, hash } : null;
  }

  read() {
    const rows = this.sql.exec("SELECT data FROM parts ORDER BY i").toArray();
    if (!rows.length) return null;
    const result = new Uint8Array(rows.reduce((n, row) => n + row.data.byteLength, 0));
    let offset = 0;
    for (const row of rows) {
      result.set(new Uint8Array(row.data), offset);
      offset += row.data.byteLength;
    }
    return result.buffer;
  }

  save(data, hash, expected) {
    return this.ctx.storage.transactionSync(() => {
      if (expected !== null && (this.head()?.tag ?? "empty") !== expected) return null;
      this.sql.exec("DELETE FROM parts");
      for (let i = 0; i < data.byteLength; i += CHUNK) {
        this.sql.exec("INSERT INTO parts VALUES (?, ?, ?)", i, hash, data.slice(i, i + CHUNK));
      }
      return hash;
    });
  }
}

function provider(env, name, key) {
  if (name === "durable") return env.OBJECTS.getByName(key);
  if (name === "r2") {
    const bucket = env.BUCKET;
    return {
      async head() {
        const obj = await bucket.head(key);
        return obj && { tag: obj.etag, hash: obj.customMetadata.hash };
      },
      async read() {
        const obj = await bucket.get(key);
        return obj ? obj.arrayBuffer() : null;
      },
      async save(data, hash, expected) {
        const onlyIf = expected === "empty" ? new Headers({ "If-None-Match": "*" })
          : expected === null ? undefined : { etagMatches: expected };
        const obj = await bucket.put(key, data, { onlyIf, customMetadata: { hash } });
        return obj?.etag ?? null;
      },
    };
  }
  if (name === "kv") {
    return {
      read: () => env.CACHE.get(key, "arrayBuffer"),
      save: data => env.CACHE.put(key, data, { expirationTtl: 300 }),
    };
  }
  return null;
}

async function jobs(request, env, ctx, source, cache) {
  const root = "period/" + (env.SPACE || "default") + "/" + source;
  const store = provider(env, source, root + "/jobs");
  if (request.method === "PUT") {
    const expected = /^"(empty|[0-9a-f]{32,64})"$/.exec(request.headers.get("If-Match"));
    if (!expected) return reply(428);
    const length = Number(request.headers.get("Content-Length"));
    if (!length || length > MAX) return reply(413);
    const data = await request.arrayBuffer();
    if (data.byteLength !== length) return reply(400);
    try {
      const doc = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data));
      if (doc.version !== 1 || !Array.isArray(doc.jobs)) return reply(400);
    } catch { return reply(400); }
    const tag = await store.save(data, await digest(data), expected[1]);
    return tag ? reply(204, null, { ETag: '"' + tag + '"' }) : reply(412);
  }
  if (request.method !== "GET") return reply(405, null, { Allow: "GET, PUT" });

  // The origin supplies the version and digest even on a cache hit. An old
  // value, a cache failure or a concurrent edit cannot replace a current job.
  const meta = await store.head();
  const etag = '"' + (meta?.tag ?? "empty") + '"';
  if (request.headers.get("If-None-Match") === etag) return reply(304, null, { ETag: etag });
  const send = (data, result) => reply(200, data, {
    ETag: etag, "Content-Type": "application/json", "X-Period-Cache": result,
  });
  if (!meta) return send(EMPTY, "empty");
  const key = root + "/cache" + (cache === "kv" ? "/" + meta.hash : "");
  let replica;
  try {
    replica = provider(env, cache, key);
    const hit = await replica?.read();
    if (hit && await digest(hit) === meta.hash) return send(hit, "hit");
  } catch { /* Cache availability never gates origin access. */ }
  const data = await store.read();
  if (!data || await digest(data) !== meta.hash) return reply(409);
  if (replica) {
    ctx.waitUntil(Promise.resolve().then(() => replica.save(data, meta.hash, null))
      .catch(() => console.warn("Period cache write failed")));
  }
  return send(data, cache === "none" ? "off" : "miss");
}

export default {
  async fetch(request, env, ctx) {
    if (!env.PERIOD_TOKEN) return reply(503);
    const header = bytes.encode(request.headers.get("Authorization") || "");
    const expected = bytes.encode("Bearer " + env.PERIOD_TOKEN);
    if (header.length !== expected.length || !crypto.subtle.timingSafeEqual(header, expected)) return reply(401);
    const path = /^\/v1\/(durable|r2)\/(none|durable|r2|kv)\/jobs$/.exec(new URL(request.url).pathname);
    if (!path) return reply(404);
    try {
      return await jobs(request, env, ctx, path[1], path[2]);
    } catch {
      return reply(503);
    }
  },
};
