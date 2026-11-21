import assert from 'node:assert/strict'
import test from 'node:test'
import { getGalleryCameraX, getGalleryFocusScroll, getGalleryScrollStrength } from './galleryScroll.js'

const closeTo = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`)

test('the same fractional input moves the same distance for every gallery length', () => {
  for (const compact of [false, true]) {
    const strength = getGalleryScrollStrength(compact)
    for (const cycleWidth of [1, 4, 12.3, 48, 200]) {
      for (const delta of [-0.25, 0.125, 0.25, 1]) {
        const start = cycleWidth / 2 / strength
        closeTo(getGalleryCameraX(start + delta, cycleWidth, strength)
          - getGalleryCameraX(start, cycleWidth, strength), delta * strength)
      }
    }
  }
})

test('camera wraps continuously in both directions using the exact world width', () => {
  const strength = getGalleryScrollStrength(false)
  const width = 12.34567
  const cyclePixels = width / strength
  closeTo(getGalleryCameraX(cyclePixels + 0.125, width, strength), 0.125 * strength)
  closeTo(getGalleryCameraX(-0.125, width, strength), width - 0.125 * strength)
  closeTo(getGalleryCameraX(cyclePixels * 100 + 0.125, width, strength), 0.125 * strength)
})

test('keyboard focus takes the shortest route and includes automatic scroll', () => {
  const strength = getGalleryScrollStrength(false)
  const width = 12.34567
  for (const currentX of [0.1, width - 0.1]) {
    for (const worldX of [-5.75, 0.05, width - 0.05]) {
      const manualScroll = currentX / strength - 50
      const autoScroll = 50
      const currentScroll = manualScroll + autoScroll
      const target = getGalleryFocusScroll(currentScroll, worldX, width, strength)
      closeTo(getGalleryCameraX(target, width, strength), ((worldX % width) + width) % width)
      assert.ok(Math.abs(target - currentScroll) * strength <= width / 2)
    }
  }
})
