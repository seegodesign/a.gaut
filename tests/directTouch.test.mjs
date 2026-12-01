import assert from 'node:assert/strict'
import test from 'node:test'
import { createDirectTouch } from '../src/lib/directTouch.js'
import { getGalleryScreenScale } from '../src/lib/galleryScroll.js'

test('finger and photo travel match in both directions, including fractional movement', () => {
  for (const height of [568, 844, 932]) {
    const scale = getGalleryScreenScale(height)
    for (const direction of [-1, 1]) {
      const drag = createDirectTouch()
      drag.start(200, 0, 0, scale)
      for (let i = 1; i <= 100; i++) {
        const x = 200 + direction * i * 0.05
        const scroll = drag.move(x, i * 16)
        assert.ok(Math.abs(-scroll * scale - (x - 200)) < 1e-10)
      }
      // Reversing through zero must preserve the original finger anchor.
      drag.move(200 - direction * 10, 2000)
      assert.ok(Math.abs(drag.scroll * scale - direction * 10) < 1e-10)
      drag.move(200, 2100)
      assert.equal(drag.scroll, 0)
    }
  }
})

test('holding still cannot drift or run momentum while the finger is down', () => {
  const drag = createDirectTouch()
  drag.start(200, 0, -1234.125, 8)
  drag.move(201, 100)
  const scroll = drag.scroll
  for (const time of [110, 200, 1000, 5000]) assert.equal(drag.advance(time), scroll)
  assert.equal(drag.momentum, false)
})

test('touching during a throw stops it without jumping to a rounded position', () => {
  const drag = createDirectTouch()
  drag.start(200, 0, 0, 8)
  drag.move(160, 50)
  drag.end(60)
  assert.equal(drag.momentum, true)
  const scroll = drag.advance(100)
  drag.start(120, 110, scroll, 8)
  assert.equal(drag.interruptedMomentum, true)
  assert.equal(drag.momentum, false)
  assert.equal(drag.advance(500), scroll)
  drag.end(510, true)
  drag.start(120, 600, scroll, 8)
  assert.equal(drag.interruptedMomentum, false, 'a second tap can select a photo')
})

test('cancel and reduced motion cannot produce a throw', () => {
  const drag = createDirectTouch()
  drag.start(200, 0, 0, 8)
  drag.move(160, 50)
  drag.cancel()
  drag.end(60)
  assert.equal(drag.momentum, false)
  drag.start(200, 0, 0, 8)
  drag.move(160, 50)
  drag.end(60, true)
  assert.equal(drag.momentum, false)
  assert.equal(drag.advance(1000), 5)
})
