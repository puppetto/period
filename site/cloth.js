// The loom and the simulation share a stable seed so a resize restores the composition.
function randomSource(seed) {
  return () => {
    seed = (1664525 * seed + 1013904223) >>> 0
    return seed / 4294967296
  }
}

function weave(canvas, width, height) {
  const dpr = Math.min(devicePixelRatio, 2)
  canvas.width = width * dpr
  canvas.height = height * dpr
  const tile = document.createElement('canvas')
  const n = tile.width = tile.height = 288
  const thread = tile.getContext('2d')
  const pixels = thread.createImageData(n, n)
  const rand = randomSource(913)
  const yarn = Array.from({ length: n }, () => rand() * 46)
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const up = (Math.floor(x/3) + Math.floor(y/3)) % 2
      const axis = up ? x : y
      const shade = (axis % 3 === 0 ? 66 : 9) + yarn[axis] + rand() * 46
      const index = (x + y*n) * 4
      pixels.data.fill(255 - shade, index, index + 3)
      pixels.data[index+3] = 255
    }
  }
  thread.putImageData(pixels, 0, 0)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = ctx.createPattern(tile, 'repeat')
  ctx.fillRect(0, 0, canvas.width, canvas.height)
}

function turbulence(rand) {
  const grid = Float32Array.from({ length: 65536 }, () => rand() - .5)
  const cell = (x,y) => grid[(x & 255) + (y & 255) * 256]
  const mix = (a,b,r) => a + (b-a)*r
  return (u,v) => {
    const x = Math.floor(u), y = Math.floor(v)
    return mix(mix(cell(x,y), cell(x+1,y), u-x), mix(cell(x,y+1), cell(x+1,y+1), u-x), v-y)
  }
}

export function createCloth(scene, vessel) {
  const canvas = scene.querySelector('#fluid')
  const ctx = canvas.getContext('2d', { alpha: false })
  const random = randomSource(78)
  const noise = turbulence(random)
  let w, h, size, x0, y0, wet, next, absorbed, warp, weft, pixels, last
  let energy = 0, front = 0
  let bounds

  // Seed a pool or droplet with broken edges that follow the fabric's grain.
  function drip(cx, cy, rx, ry, dose, tilt = 0, rough = 0) {
    const pad = 1.6
    const x1 = Math.max(1, Math.floor(cx - rx*pad))
    const x2 = Math.min(w-1, Math.ceil(cx + rx*pad))
    const y1 = Math.max(1, Math.floor(cy - (ry+rx*Math.abs(tilt))*pad))
    const y2 = Math.min(h-1, Math.ceil(cy + (ry+rx*Math.abs(tilt))*pad))
    for (let y=y1; y<y2; y++) {
      for (let x=x1; x<x2; x++) {
        const i = x + y*w
        const dx = (x-cx)/rx
        const dy = (y-cy-(x-cx)*tilt)/ry
        let r = Math.sqrt(dx*dx + dy*dy)
        if (rough) {
          r += rough * (.55*noise(x/38,y/24) + .29*noise(x/12,y/11)
            + .2*noise(x/4,y/3) + .17*noise(x/2,y) + .11*noise(x,y/4))
        }
        const load = Math.min(1, Math.max(0, (1-r)*3)) * dose * (1-.42*r)
        wet[i] = Math.min(2.2, wet[i] + load)
      }
    }
    energy = Math.max(energy, 120)
  }

  function reset() {
    const rect = scene.getBoundingClientRect()
    const glass = vessel.getBoundingClientRect()
    if (bounds && bounds.width === rect.width && bounds.height === rect.height) return
    bounds = rect
    const ratio = Math.min(1.2, 1080 / rect.width, 930 / rect.height)
    w = canvas.width = Math.round(rect.width * ratio)
    h = canvas.height = Math.round(rect.height * ratio)
    size = glass.height * ratio
    x0 = (glass.left-rect.left + glass.width*.39) * ratio
    y0 = (glass.top-rect.top + glass.height*.91) * ratio
    weave(scene.querySelector('#weave'), rect.width, rect.height)
    const rand = randomSource(702)
    wet = new Float32Array(w*h)
    next = new Float32Array(w*h)
    absorbed = new Float32Array(w*h)
    warp = Float32Array.from(wet, () => .018+.18*rand()**2)
    weft = Float32Array.from(wet, () => .012+.145*rand()**2)
    pixels = ctx.createImageData(w,h)
    pixels.data.fill(255)
    drip(x0, y0, .316*size, .114*size, 1.95, -.09, 1.15)
    drip(x0+.184*size, y0-.014*size, .245*size, .08*size, 1.18, -.23, 1.3)
    drip(x0-.12*size, y0+.08*size, .175*size, .066*size, 1.1, -.28, 1.1)
    for(let i=0; i<186; i++) {
      const a = rand()*Math.PI*2
      const d = .76 + .87*rand()**2
      const dx = Math.cos(a)*d*.344
      const dy = Math.sin(a)*d*.128 - dx*.13
      const r = (.0018+.015*rand()**5)*size
      drip(x0+dx*size, y0+dy*size, r, r*(.5+.38*rand()), 1+rand(), -.19, .32)
    }
    front = 0
    last = 0
    render()
  }

  // An explicit diffusion step. Opposing cells use the same edge conductivity.
  // Local evaporation arrests the wet front as the pigment sinks into the yarn.
  function flow() {
    for (let y=1; y<h-1; y++) {
      for (let i=y*w+1; i<(y+1)*w-1; i++) {
        const v = wet[i]
        if (!(v || wet[i-1] || wet[i+1] || wet[i-w] || wet[i+w])) { next[i] = 0; continue }
        const flux = (wet[i-1]-v)*warp[i-1] + (wet[i+1]-v)*warp[i]
          + (wet[i-w]-v)*weft[i-w] + (wet[i+w]-v)*weft[i]
        // Only mobile pigment travels. Some binds to each thread and
        // remains visible when the liquid has evaporated.
        const bind = Math.min(v*.008, Math.max(0, 1.2-absorbed[i]))
        absorbed[i] += bind
        next[i] = Math.max(0, v + flux - bind - Math.min(.00026, v*.003))
      }
    }
    const buffer = wet
    wet = next
    next = buffer
    energy--
  }

  function render() {
    const data = pixels.data
    for(let i=0; i<wet.length; i++) {
      const index = i*4
      const dye = wet[i] + absorbed[i]*.84
      if (dye < .004) {
        if (data[index+1] !== 255) data.fill(255,index,index+3)
        continue
      }
      const ink = Math.min(1.6,dye*(.76 + warp[i]*1.9 + weft[i]*.84))
      const soak = Math.min(1, Math.sqrt(ink*2.25))
      data[index] = 255 - (26 + 79*ink)*soak
      data[index+1] = 255 - 252*soak
      data[index+2] = 255 - 235*soak
    }
    ctx.putImageData(pixels,0,0)
  }

  function tick(now, progress) {
    if (now-last < 60) return
    last = now
    // Feed a fresh front along the diagonal fold as the cloth comes forward.
    // A jump down the page still produces a gradual, connected stain.
    const limit = Math.min(40, Math.floor(progress*40))
    if (front < limit) {
      front++
      const f = front/40
      const dx = .16 + .235*f
      const dy = -.026 - .155*f - .016*Math.sin(f*11)
      drip(x0+size*dx, y0+size*dy, size*.119, size*.082, .21, -.47, 1.1)
      drip(x0+size*(dx+.134), y0+size*(dy-.05+.045*random()), size*.014, size*.01, .56, -.38, .87)
    }
    if (energy>0) {
      flow()
      render()
    }
  }

  function pulse(t) {
    const x = x0 + Math.sin(t*1.77)*size*.244
    const y = y0 + Math.cos(t*1.34)*size*.076
    drip(x,y,size*.048,size*.033,.24)
  }

  function touch(clientX,clientY) {
    const rect = canvas.getBoundingClientRect()
    const x = w*(clientX-rect.left)/rect.width
    const y = h*(clientY-rect.top)/rect.height
    const radius = Math.max(4,size*.023)
    drip(x,y,radius,radius*.92,1.6,.02,.5)
    for (let i=0; i<4; i++) {
      const a = random()*Math.PI*2
      drip(x+radius*1.9*Math.cos(a), y+radius*1.4*Math.sin(a), radius*.17,radius*.18,1.1)
    }
  }
  return { reset, tick, pulse, touch }
}
