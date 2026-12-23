import './compare.js'
import { gsap } from 'gsap'
import download from '@phosphor-icons/core/regular/download-simple.svg?raw'
import upRight from '@phosphor-icons/core/regular/arrow-up-right.svg?raw'
import down from '@phosphor-icons/core/regular/arrow-down.svg?raw'
import up from '@phosphor-icons/core/regular/arrow-up.svg?raw'
import plus from '@phosphor-icons/core/regular/plus.svg?raw'
import copy from '@phosphor-icons/core/regular/copy.svg?raw'
import check from '@phosphor-icons/core/regular/check.svg?raw'
import github from '@phosphor-icons/core/fill/github-logo-fill.svg?raw'
import pause from '@phosphor-icons/core/fill/pause-fill.svg?raw'
import play from '@phosphor-icons/core/fill/play-fill.svg?raw'
import { createCloth } from './cloth.js'
import { pad, watch } from './timing.js'

const select = s => document.querySelector(s)
const all = s => [...document.querySelectorAll(s)]
const icons = { download, upRight, down, up, github }
all('[data-icon]').forEach(el => {
  el.innerHTML = icons[el.dataset.icon]
  el.setAttribute('aria-hidden','true')
})
const icon = svg => `<i aria-hidden="true">${svg}</i>`
all('summary').forEach(summary => summary.insertAdjacentHTML('beforeend',icon(plus)))
all('[data-dialog]').forEach(button => button.onclick = () => select('#'+button.dataset.dialog).showModal())

const menu = select('#menu')
const sections = all('nav a')
function setMenu(open) {
  document.body.classList.toggle('menu-open', open)
  menu.setAttribute('aria-expanded', String(open))
  select('main').inert = open
  select('footer').inert = open
  if(open) sections[0].focus({preventScroll:true})
}
menu.onclick = () => setMenu(menu.getAttribute('aria-expanded') === 'false')
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
    setMenu(false)
    menu.focus()
  }
})
sections.forEach(link => link.addEventListener('click', () => setMenu(false)))

const binary = select('#setup').textContent
const build = [
  'git clone https://github.com/puppetto/period.git &&',
  'cd period && make test && make install',
  'export PATH="$HOME/.local/bin:$PATH"',
  'period --version',
].join('\n')
const methods = all('[data-method]')
methods.forEach(button => button.onclick = () => {
  const source = button.dataset.method === 'source'
  select('#setup').textContent = source ? build : binary
  select('#binary').hidden = source
  select('#source').hidden = !source
  methods.forEach(el => el.setAttribute('aria-pressed',String(el === button)))
})
all('[data-copy]').forEach(button => {
  const text = select('#' + button.dataset.copy)
  button.innerHTML = icon(copy)
  const label = button.getAttribute('aria-label')
  let timer
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(text.textContent)
      button.innerHTML = icon(check)
      button.setAttribute('aria-label','Copied')
      select('#status').textContent = 'Copied to clipboard'
    } catch {
      window.getSelection().selectAllChildren(text)
      select('#status').textContent = 'Command selected. Use your copy shortcut.'
    }
    clearTimeout(timer)
    timer = setTimeout(() => {
      button.innerHTML = icon(copy)
      button.setAttribute('aria-label', label)
      select('#status').textContent = ''
    },1800)
  })
})

const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const compact = matchMedia('(max-width:760px),(max-aspect-ratio:4/5)')
const motion = select('#motion')
const scene = select('#scene')
const vessel = select('#vessel')
const sheet = select('#sheet')
const glass = select('#glass')
const digital = select('#digital')
const needle = select('#needle')
const clock = watch()
const frames = []
let paused = reduced.matches || Boolean(navigator.connection?.saveData)
let ready = false
let lastFrame = 24
let second = 0
let height = 0
let scrollProgress = 0
let timeline
let cloth
let heroVisible = true
let clockVisible = false
let sync = true
let pointer = null

for (let i=0; i<=60; i++) {
  const tick = document.createElement('span')
  if (i%15 === 0) tick.dataset.n = pad(i)
  select('#ticks').append(tick)
}

function loadLoop() {
  if (frames.length) return
  const folder = import.meta.env.BASE_URL + (compact.matches ? 'art/small/' : 'art/')
  const loading = Array.from({length:30}, (_,i) => {
    const frame = new Image()
    frame.src = `${folder}${pad(i)}.webp`
    frames.push(frame)
    return frame.decode()
  })
  // Keep a complete still life when a browser blocks one of the frames.
  Promise.all(loading).then(() => { ready = true }).catch(() => { frames.length = 0 })
}

const words = select('#story')
for (const node of [...words.childNodes]) {
  if (node.nodeType !== Node.TEXT_NODE) continue
  node.replaceWith(...node.textContent.split(/(\s+)/).map(word => {
    if (!word.trim()) return word
    const span = document.createElement('span')
    span.textContent = word
    return span
  }))
}
const story = all('#story span')
function measure() {
  if (menu.offsetWidth === 0) setMenu(false)
  timeline?.kill()
  gsap.set([vessel,sheet,select("#fluid"),...story], {clearProps:'transform,opacity,filter'})
  height = scene.offsetHeight
  cloth?.reset()
  if (!paused) {
    const small = compact.matches
    timeline = gsap.timeline({paused:true, defaults:{ease:'none'}})
      .to(sheet, {scale:small?1.07:1.17, yPercent:small?0:-1, duration:1.15}, 0)
      .to(vessel, {rotation:-18, xPercent:small?4:8, yPercent:small?7:-3, scale:small?1:1.09, duration:.66}, 0)
      .to(vessel, {rotation:small?2:10, scale:small ? .98 : 1.095, yPercent:small?4:2, duration:.49}, .66)
      .from(story, {opacity:.14, y:9, duration:.19, stagger:.055}, .36)
    if (small) {
      timeline.to([vessel,'#fluid'],{opacity:.05,duration:.22},.04)
        .to([vessel,'#fluid'],{opacity:1,duration:.31},.65)
    }
  } else timeline = null
  sync = true
}

function setMotion(stop) {
  paused = stop
  overview.classList.toggle('still',stop)
  const label = paused?'Play animation':'Pause animation'
  motion.innerHTML = icon(paused?play:pause)
  motion.title = label
  motion.setAttribute('aria-label',label)
  motion.hidden = false
  if (!paused) loadLoop()
  measure()
}
motion.onclick = () => setMotion(!paused)
reduced.addEventListener('change', e => setMotion(e.matches))

const watchFace = select('#watch')
const watchSection = select('#timing')
let active
function position() {
  sync = false
  scrollProgress = Math.max(0, Math.min(1.15,scrollY/height))
  timeline?.time(scrollProgress)
  const panel = watchSection.getBoundingClientRect()
  const distance = (panel.top + (panel.height - innerHeight)/2) / panel.height
  const offset = paused || compact.matches ? 0 : Math.max(-1,Math.min(1,distance))
  watchFace.style.transform = `translateY(${-offset*10}%) scale(${1-.11*Math.abs(offset)})`
  const focused = sections.filter(link => select(link.hash).getBoundingClientRect().top <= innerHeight*.36).at(-1)
  const next = scrollY+innerHeight >= document.documentElement.scrollHeight-2 ? sections.at(-1) : focused
  if (active !== next) {
    active?.removeAttribute('aria-current')
    next?.setAttribute('aria-current','location')
    active = next
  }
}

const visible = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (entry.target === scene) heroVisible = entry.isIntersecting
    else clockVisible = entry.isIntersecting
  }
})
visible.observe(scene)
visible.observe(select('#watch'))
window.addEventListener('scroll', () => { sync = true }, {passive:true})
new ResizeObserver(measure).observe(scene)
new ResizeObserver(() => { sync = true }).observe(document.body)
const overview = select('#overview')
overview.addEventListener('pointerdown', e => {
  if (paused || !e.isPrimary || e.button !== 0 || e.target.closest('a, button, .intro, #rhythm > div')) return
  pointer = [e.clientX,e.clientY]
})
overview.addEventListener('pointermove', e => {
  if (e.buttons === 1 && e.isPrimary && pointer) pointer = [e.clientX,e.clientY]
})
function drawPointer() {
  if (pointer) cloth?.touch(...pointer)
}
for (const name of ['pointerup','pointercancel','blur']) {
  window.addEventListener(name, () => {drawPointer(); pointer = null})
}

// All motion and DOM measurements share a single animation tick. Nothing
// further is painted on offscreen canvases or on a hidden browser tab.
function tick() {
  if (document.hidden) return
  if (sync) position()
  const now = Date.now()
  const t = Math.floor(now/1000)
  if ((clockVisible && !paused) || second !== t) clock(now, !paused && clockVisible)
  if (heroVisible) {
    if (second !== t) {
      digital.textContent = new Date(now).toISOString().slice(11,19)
      if (!paused) cloth?.pulse(t)
    }
    if (!paused || !needle.style.top) needle.style.top = `${now%60000/600}%`
    if (!paused) {
      const frame = Math.floor(now%1000*.03)
      if (ready && frame !== lastFrame) {
        glass.src = frames[frame].src
        lastFrame = frame
      }
      drawPointer()
      cloth?.tick(now,scrollProgress)
    }
  }
  second = t
}

if (select('#fluid').getContext('2d', {alpha:false})) cloth = createCloth(scene,vessel)
setMotion(paused)
tick()
gsap.ticker.add(tick)

if (!paused) {
  const enter = elements => gsap.from(elements,{
    autoAlpha:0, y:22, filter:'blur(7px)', ease:'power3.out', duration:.82, stagger:.07,
    clearProps:'opacity,visibility,transform,filter',
  })
  if (scrollY === 0) enter('.intro > *')
  const reveal = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      if (!paused) enter(entry.target)
      reveal.unobserve(entry.target)
    }
  }, {threshold:.12})
  all('.reveal').forEach(el => reveal.observe(el))
}
