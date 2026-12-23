import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createCloth } from './cloth.js'

test('a drop on dry fabric appears, spreads and leaves a stain', t => {
  // Stub only the display surface. The real solver paints every pixel.
  const bounds = { width: 240, height: 180, left: 0, top: 0 }
  const context = {
    createImageData: (w,h) => ({data:new Uint8ClampedArray(w*h*4)}),
    putImageData(image) { this.image = image.data },
    createPattern() {},
    fillRect() {},
  }
  const canvas = { getContext:() => context, getBoundingClientRect:() => bounds }
  const scene = { querySelector:() => canvas, getBoundingClientRect:() => bounds }
  const vessel = { getBoundingClientRect:() => ({ width:90, height:110, left:120, top:28 }) }
  globalThis.document = { createElement:() => ({ getContext:() => ({...context}) }) }
  globalThis.devicePixelRatio = 1
  t.after(() => {
    delete globalThis.document
    delete globalThis.devicePixelRatio
  })
  const cloth = createCloth(scene,vessel)
  cloth.reset()
  const area = () => {
    let count = 0
    for (let x=0; x<90; x++) for (let y=0; y<90; y++) {
      if (context.image[4*(x+y*canvas.width)+1] < 246) count++
    }
    return count
  }
  assert.equal(area(),0)
  cloth.touch(36,36)
  cloth.tick(100,0)
  const first = area()
  assert.ok(first > 0)
  for (let i=2; i<=30; i++) cloth.tick(i*100,0)
  assert.ok(area() > first)
  for (let i=31; i<=150; i++) cloth.tick(i*100,0)
  assert.ok(area() > 0)
})
