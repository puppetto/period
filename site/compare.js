import results from './measurements.json'
import { duration, jobs, ranking } from './metrics.js'

const byId = id => document.getElementById(id)
const choice = key => document.querySelector(`[data-${key}][aria-pressed="true"]`).dataset[key]
const count = n => n.toLocaleString('en-US')
const text = (tag, content, name) => {
  const el = document.createElement(tag)
  if (name) el.className = name
  el.textContent = content
  return el
}
const row = (name, time, track, label = duration(time)) => {
  const item = document.createElement('div')
  item.className = 'chart-row'
  item.append(text('span', name), track, text('strong', label))
  return item
}

// Each division is a factor of ten. Always keep the same domain so switching
// schedules or time zones moves the dots relative to the same reference.
function showEngines() {
  const key = byId('expression').value
  const zone = choice('zone')
  const rows = ranking(results.data, key, zone)
  byId('expression-code').textContent = results.schedules[key]
  const graph = byId('ranking')
  const markers = rows.map(({engine, median_ns}, i) => {
    const track = text('div', '', 'track')
    track.setAttribute('aria-hidden', 'true')
    const dot = text('i', '')
    dot.style.left = (Math.log10(median_ns) - 1) * 20 + '%'
    track.append(dot)
    const item = row(engine, median_ns, track)
    if (i === 0) item.classList.add('lead')
    item.setAttribute('role', 'listitem')
    return item
  })
  const axis = text('div', '', 'axis')
  for (const tick of ['10 ns','100 ns','1 µs','10 µs','100 µs','1 ms']) {
    axis.append(text('span', tick))
  }
  const labels = text('div', '', 'chart-row legend')
  labels.setAttribute('aria-hidden', 'true')
  labels.append(axis)
  graph.replaceChildren(...markers, labels)
  const [winner, second] = rows
  const factor = (second.median_ns / winner.median_ns).toFixed(1)
  byId('finding').textContent = `${winner.engine} took ${duration(winner.median_ns)} per date, ${factor}× as fast as ${second.engine}.`
}

const operations = {
  sweep: ['leads in memory', 'One next run per schedule, with parsing complete and no commands executed.'],
  scan: ['checks jobs faster', 'Each pass checks which jobs are due at a minute boundary. No commands run.'],
  list: ['lists jobs faster', 'A new process reads idle jobs, checks locks, computes next runs and returns JSON.'],
  check: ['validates faster', 'A new process reads and validates the entire jobs file, including its settings.'],
}
function showScale() {
  const operation = byId('operation').value
  const workload = byId('workload').value
  const size = Number(choice('count'))
  const rows = jobs(results.sizes, operation, workload, size)
  const [winner, other] = [...rows].sort((a,b) => a.median_ns - b.median_ns)
  const ratio = other.median_ns / winner.median_ns
  const [headline, description] = operations[operation]
  byId('multiple').textContent = ratio.toFixed(ratio < 1.05 ? 2 : 1) + '×'
  const name = winner.engine === 'Period compact' ? 'Compact' : 'Portable'
  byId('scale-win').textContent = name + ' ' + headline
  const kind = workload === 'distinct' ? 'distinct schedules' : 'eight recurring schedules'
  byId('scale-note').textContent = `${count(size)} jobs with ${kind} in UTC. ${description}`
  byId('bars').replaceChildren(...rows.map(({engine, median_ns}) => {
    const bar = text('div', '', 'bar')
    const fill = text('i', '')
    fill.style.width = median_ns / other.median_ns * 100 + '%'
    bar.append(fill)
    const label = operation === 'sweep' && size === 10000
      ? count(Math.round(median_ns / 1000)) + ' µs' : duration(median_ns)
    const item = row(engine, median_ns, bar, label)
    if (engine === winner.engine) item.classList.add('lead')
    return item
  }))
}
function bindToggle(key, render) {
  const buttons = document.querySelectorAll(`[data-${key}]`)
  for (const button of buttons) button.addEventListener('click', () => {
    for (const other of buttons) other.setAttribute('aria-pressed', String(button === other))
    render()
  })
}
bindToggle('zone', showEngines)
bindToggle('count', showScale)
byId('expression').addEventListener('change', showEngines)
for (const id of ['operation', 'workload']) byId(id).addEventListener('change', showScale)
showEngines()
showScale()
document.querySelectorAll('.toolbar').forEach(group => { group.hidden = false })
