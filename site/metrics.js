const old = 'Compact 0.2.0'

export function ranking(rows, schedule, zone) {
  return rows.filter(r => r.mode === zone && r.case === schedule && r.engine !== old)
    .sort((a,b) => a.median_ns - b.median_ns)
}

export function jobs(rows, operation, workload, size) {
  return rows.filter(r => r.mode === operation && r.case === workload && r.size === size && r.engine !== old)
    .sort((a,b) => a.engine.localeCompare(b.engine))
}

export function duration(ns) {
  const [scale, unit] = ns >= 1e6 ? [1e6, 'ms'] : ns >= 1000 ? [1000, 'µs'] : [1, 'ns']
  return (ns / scale).toLocaleString('en-US', { maximumSignificantDigits: 3 }) + ' ' + unit
}
