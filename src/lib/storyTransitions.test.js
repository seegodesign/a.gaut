import assert from 'node:assert/strict'
import test from 'node:test'
import { imageQuadTransform, resolveStoryOrigin, restoreStoryCover, startStoryTransition } from './storyTransitions.js'

for (const [label, movingScroll, stoppedScroll] of [
  ['fractional momentum', 120.43, 120],
  ['infinite scroll wrapping', 4999.8, 0],
]) {
  test(`Opening a cover preserves its projected origin after stopping ${label}`, () => {
    const points = [{ x: 10, y: 20 }, { x: 100, y: 20 }, { x: 100, y: 200 }, { x: 10, y: 200 }]
    const origin = { points, scroll: movingScroll, viewportWidth: 1200, viewportHeight: 800 }
    const motion = {
      scroll: movingScroll,
      setGalleryPaused(paused) {
        assert.equal(paused, true)
        assert.equal(this.storyOpen, true)
        this.scroll = stoppedScroll
      },
    }
    const captured = startStoryTransition(motion, 'first', origin)
    assert.equal(captured.scroll, motion.scroll)
    assert.equal(captured.points, points)
    assert.equal(captured.slug, 'first')
    assert.equal(motion.storyBridgeReady, false)
    assert.equal(motion.autoScrollPaused, true)
    assert.equal(origin.scroll, movingScroll)
  })
}

test('Opening without a clicked mesh uses the regular story reveal', () => {
  const motion = { scroll: 0 }
  assert.equal(startStoryTransition(motion, 'first'), null)
  assert.equal(motion.storyBridgeReady, true)
})

test('Returning after mobile browser chrome resizes uses the live mesh bounds', () => {
  const current = {
    viewportWidth: 390, viewportHeight: 740,
    points: [{ x: 10, y: 140 }, { x: 170, y: 145 }, { x: 175, y: 400 }, { x: 15, y: 395 }],
  }
  const origin = {
    viewportWidth: 390, viewportHeight: 664,
    points: Array(4).fill({ x: 0, y: 0 }),
    measure: () => current,
  }
  const destination = resolveStoryOrigin(origin, 390, 740)
  assert.equal(destination, current)
  const target = { left: 20, top: -80, width: 350, height: 480 }
  const matrix = imageQuadTransform(destination.points, target)
  ;[[0, 0], [350, 0], [350, 480], [0, 480]].forEach(([x, y], index) => {
    const point = project(matrix, x, y)
    assert.ok(Math.abs(point.x + target.left - current.points[index].x) < 0.00001)
    assert.ok(Math.abs(point.y + target.top - current.points[index].y) < 0.00001)
  })
})

test('A removed mesh or stale unmeasurable origin falls back to a fade', () => {
  const origin = { viewportWidth: 390, viewportHeight: 664 }
  assert.equal(resolveStoryOrigin(origin, 390, 740), null)
  assert.equal(resolveStoryOrigin({ ...origin, measure: () => null }, 390, 664), null)
  assert.equal(resolveStoryOrigin(null, 390, 664), null)
  assert.equal(resolveStoryOrigin(origin, 390, 664), origin)
})

function project(matrix, x, y) {
  const values = matrix.slice(9, -1).split(',').map(Number)
  const w = values[3] * x + values[7] * y + values[15]
  return {
    x: (values[0] * x + values[4] * y + values[12]) / w,
    y: (values[1] * x + values[5] * y + values[13]) / w,
  }
}

for (const [label, points] of [
  ['flat cover', [{ x: 120, y: 70 }, { x: 310, y: 70 }, { x: 310, y: 330 }, { x: 120, y: 330 }]],
  ['perspective cover', [{ x: 100, y: 90 }, { x: 290, y: 60 }, { x: 325, y: 300 }, { x: 110, y: 330 }]],
  ['partly offscreen cover', [{ x: -80, y: 80 }, { x: 150, y: 90 }, { x: 140, y: 350 }, { x: -70, y: 370 }]],
]) {
  test(`Image transition matches all four corners of a ${label}`, () => {
    const target = { left: 400, top: 100, width: 900, height: 650 }
    const matrix = imageQuadTransform(points, target)
    const corners = [[0, 0], [target.width, 0], [target.width, target.height], [0, target.height]]
    corners.forEach(([x, y], i) => {
      const result = project(matrix, x, y)
      assert.ok(Math.abs(result.x + target.left - points[i].x) < 0.00001)
      assert.ok(Math.abs(result.y + target.top - points[i].y) < 0.00001)
    })
  })
}

test('Degenerate image bounds fall back without an invalid transform', () => {
  assert.equal(imageQuadTransform(Array(4).fill({ x: 0, y: 0 }), { left: 0, top: 0, width: 0, height: 0 }), 'none')
})

test('The cover is fully visible on the first and every subsequent dismissal', () => {
  const images = [{ story: { slug: 'active' } }, { story: { slug: 'other' } }]
  const materials = images.map(() => ({ userData: { storyOpacityUniform: { value: 0 } } }))
  for (let dismissal = 0; dismissal < 3; dismissal += 1) {
    materials[0].userData.storyOpacityUniform.value = 0
    restoreStoryCover(materials, images, 'active')
    assert.equal(materials[0].userData.storyOpacityUniform.value, 1)
    assert.equal(materials[1].userData.storyOpacityUniform.value, 0)
  }
})

test('Restoring a cover is safe when navigating away before a story is active', () => {
  const images = [{ story: { slug: 'active' } }]
  const materials = [{ userData: { storyOpacityUniform: { value: 0.5 } } }]
  restoreStoryCover(materials, images, null)
  assert.equal(materials[0].userData.storyOpacityUniform.value, 0.5)
})
