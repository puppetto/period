import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ranking, jobs, duration } from './metrics.js'

const file = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const report = JSON.parse(file('measurements.json'))

test('every next-run comparison covers seven engines and the winning median', () => {
  assert.equal(Object.keys(report.schedules).length, 8)
  for (const zone of ['next','named']) for (const key of Object.keys(report.schedules)) {
    const rows = ranking(report.data, key, zone)
    assert.equal(rows.length, 7)
    assert.equal(new Set(rows.map(r => r.engine)).size, 7)
    assert.equal(rows[0].engine, 'Period compact')
    assert.ok(rows[0].median_ns < rows[1].median_ns)
    for (const r of rows) {
      assert.ok(r.q1_ns <= r.median_ns && r.median_ns <= r.q3_ns)
      assert.ok(r.median_ns >= 10 && r.median_ns <= 1e6)
      assert.equal(r.samples, 15)
    }
  }
})

test('scale data covers both builds for every workload and excludes the previous version', () => {
  for (const kind of ['distinct','mixed']) for (const n of [10,100,1000,10000]) {
    for (const mode of ['scan','sweep','list','check']) {
      const rows = jobs(report.sizes, mode, kind, n)
      assert.deepEqual(rows.map(r => r.engine), ['Period compact','Period portable'])
      assert.ok(rows.every(r => r.median_ns > 0))
    }
  }
  const [small, large] = jobs(report.sizes, 'check', 'distinct', 10000)
  assert.equal(duration(small.median_ns), '42.3 ms')
  assert.equal(duration(large.median_ns), '4.75 ms')
})

test('landing page and social metadata describe the measured in-memory sweep', () => {
  const [compact, portable] = jobs(report.sizes, 'sweep', 'distinct', 10000)
  const home = file('index.html')
  assert.equal((portable.median_ns / compact.median_ns).toFixed(1), '13.6')
  for (const build of [compact, portable]) {
    const value = Math.round(build.median_ns / 1000).toLocaleString('en-US')
    assert.ok(home.includes(`<strong>${value} µs</strong>`))
  }
  for (const [page, path] of [['index.html','/period'], ['benchmarks.html','/period/benchmarks']]) {
    const html = file(page)
    assert.ok(html.includes(`<link rel="canonical" href="https://puppetto.com${path}">`))
    assert.ok(html.includes(`property="og:url" content="https://puppetto.com${path}"`))
    assert.ok(html.includes('name="twitter:card" content="summary_large_image"'))
    assert.ok(html.includes('property="og:image:width" content="1200"'))
    assert.ok(html.includes('property="og:image:height" content="630"'))
    const image = html.match(/property="og:image" content="([^"]+)"/)[1]
    assert.ok(html.includes(`name="twitter:image" content="${image}"`))
    assert.ok(file('public/' + new URL(image).pathname.split('/').at(-1)).length)
  }
})
