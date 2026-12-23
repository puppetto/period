import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { schedules, upcoming } from './timing.js'

const iso = time => new Date(time).toISOString().replace('.000Z', 'Z')

test('a preview starts strictly after the current slot', () => {
  const now = Date.parse('2026-01-01T23:45:00Z')
  assert.deepEqual(upcoming('quarter',now).map(iso),[
    '2026-01-02T00:00:00Z', '2026-01-02T00:15:00Z', '2026-01-02T00:30:00Z',
  ])
  assert.equal(iso(upcoming('hour',now)[0]),'2026-01-02T00:00:00Z')
})

test('a Friday morning job skips the weekend', () => {
  const friday = Date.parse('2026-01-02T09:00:00Z')
  assert.equal(iso(upcoming('weekday',friday-1)[0]), iso(friday))
  assert.equal(iso(upcoming('weekday',friday)[0]), '2026-01-05T09:00:00Z')
})

for (const [key, rule] of Object.entries(schedules)) {
  test(`preview matches Period for ${rule}`, {skip: !process.env.PERIOD_BIN}, () => {
    for (const from of [
      '2026-01-02T08:59:59Z', '2026-01-02T09:00:00Z', '2026-01-03T15:22:19Z',
      '2026-11-01T06:00:00Z', '2026-12-31T23:59:59Z', '2028-02-28T23:45:00Z',
    ]) {
      const output = execFileSync(process.env.PERIOD_BIN, [
        'next', rule, '--tz', 'UTC', '--count', '3', '--from', from, '--json',
      ], { encoding:'utf8' })
      assert.deepEqual(upcoming(key,Date.parse(from)).map(iso), JSON.parse(output))
    }
  })
}
