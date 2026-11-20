import assert from 'node:assert/strict'
import test from 'node:test'
import { imageReady } from './imageReady.js'

test('A cold image waits for load before decoding', async () => {
  const image = Object.assign(new EventTarget(), {
    complete: false,
    naturalWidth: 0,
    decode: async () => { assert.equal(image.complete, true) },
  })
  let ready = false
  const loading = imageReady(image).then(() => { ready = true })
  await Promise.resolve()
  assert.equal(ready, false)
  image.complete = true
  image.naturalWidth = 1920
  image.dispatchEvent(new Event('load'))
  await loading
  assert.equal(ready, true)
})

test('A usable image survives a decode rejection during navigation', async () => {
  await imageReady({ complete: true, naturalWidth: 1920, decode: async () => {
    throw new DOMException('The source image cannot be decoded', 'EncodingError')
  } })
})

test('A failed cached image reaches the retry path', async () => {
  await assert.rejects(imageReady({ complete: true, naturalWidth: 0 }), /Photograph unavailable/)
})

test('A failed network image reaches the retry path', async () => {
  const image = Object.assign(new EventTarget(), { complete: false, naturalWidth: 0 })
  const loading = imageReady(image)
  image.dispatchEvent(new Event('error'))
  await assert.rejects(loading, /Photograph unavailable/)
})
