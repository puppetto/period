export const schedules = {
  quarter: '*/15 * * * *',
  hour: '0 * * * *',
  weekday: '0 9 * * MON-FRI',
}

// Mirror only the three displayed UTC examples. The CLI handles arbitrary cron syntax.
export function upcoming(rule, now) {
  const times = []
  if (rule === 'weekday') {
    const d = new Date(now)
    d.setUTCHours(9, 0, 0, 0)
    while (times.length < 3) {
      if (+d > now && d.getUTCDay() !== 0 && d.getUTCDay() !== 6) times.push(+d)
      d.setUTCDate(d.getUTCDate()+1)
    }
  } else {
    const interval = (rule === 'hour' ? 60 : 15) * 60000
    const start = Math.floor(now / interval)
    for (let i=1; i<=3; i++) times.push((start+i)*interval)
  }
  return times
}

export function pad(number) {
  return String(number).padStart(2,'0')
}

export function watch() {
  const runs = document.querySelector('#runs')
  const slots = document.querySelector('#slots')
  const hand = document.querySelector('#hand')
  const orbit = document.querySelector('#orbit')
  const dial = document.querySelector('#dial')
  const remaining = document.querySelector('#remaining')
  const preview = document.querySelector('#rule')
  const day = new Intl.DateTimeFormat('en-US', {weekday:'short',month:'short',day:'numeric',timeZone:'UTC'})
  let active = 'quarter'
  let next = 0
  let previous = -1
  // Seconds on the outer ring, scheduled hours on the inner 24-hour dial.
  for(let i=0; i<120; i++) {
    const spoke = i%5 === 0
    const color = spoke ? '#d7d1cb' : '#726c68'
    dial.insertAdjacentHTML('beforeend', `<line x1="0" y1="-218" x2="0" y2="${spoke?-199:-210}" stroke="${color}" transform="rotate(${i*3})"/>`)
    if (i%15 === 0) {
      const a = i*Math.PI/60
      dial.insertAdjacentHTML('beforeend', `<text x="${Math.sin(a)*185}" y="${-Math.cos(a)*185+4}">${pad(i/5)}</text>`)
    }
  }

  function update(now, animate) {
    if (now >= next || now < previous) {
      runs.replaceChildren()
      slots.replaceChildren()
      const times = upcoming(active,now)
      next = times[0]
      const hours = new Set()
      for (const time of times) {
        const d = new Date(time)
        const row = document.createElement('li')
        const clock = document.createElement('time')
        clock.dateTime = d.toISOString()
        clock.textContent = clock.dateTime.slice(11,19)
        row.append(day.format(d), clock)
        runs.append(row)
        const angle = d.getUTCHours()*15 + d.getUTCMinutes()/4
        if (!hours.has(angle)) {
          slots.insertAdjacentHTML('beforeend', `<circle r="4" cy="-167" stroke="#191717" fill="${hours.size?'#eee7dd':'#ff4447'}" transform="rotate(${angle})"/>`)
          hours.add(angle)
        }
      }
    }
    previous = now
    const seconds = Math.ceil((next-now)/1000)
    const countdown = [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(pad).join(':')
    if (remaining.textContent !== countdown) remaining.textContent = countdown
    if (animate) {
      const phase = now%60000 / 60000
      hand.setAttribute('transform', `rotate(${phase*360})`)
      orbit.setAttribute('stroke-dasharray', `${phase} 1`)
    }
  }

  const choices = document.querySelectorAll('[data-rule]')
  choices.forEach(button => button.addEventListener('click', () => {
    active = button.dataset.rule
    choices.forEach(option => option.setAttribute('aria-pressed', String(option === button)))
    preview.textContent = `period next '${schedules[active]}' --tz UTC --count 3`
    next = 0
    update(Date.now(), false)
    document.querySelector('#status').textContent = `Next run ${runs.firstChild.innerText} UTC`
  }))
  update(Date.now(), true)
  return update
}
