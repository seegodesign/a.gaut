import assert from 'node:assert/strict'
import test from 'node:test'
import { prepareStories } from './stories.js'

const story = {
  title: 'Hotel Sacher',
  slug: 'hotel-sacher',
  cover: { image: '/uploads/cover.jpg' },
  images: ['/uploads/room.jpg', '/uploads/cover.jpg'],
}

test('Bulk galleries preserve photo order and resolve AVIFs and thumbnails', () => {
  const [prepared] = prepareStories([story])
  assert.deepEqual(prepared.images.map(image => image.image), [
    '/optimized/uploads/room.jpg.avif',
    '/optimized/uploads/cover.jpg.avif',
  ])
  assert.equal(prepared.images[0].thumbnail, '/optimized/uploads/room.jpg.thumb.avif')
  assert.deepEqual(prepared.images.map(image => image.alt), [
    'Hotel Sacher, photograph 1', 'Hotel Sacher, photograph 2',
  ])
  assert.deepEqual(prepared.cover, prepared.images[1])
  assert.equal(story.images[0], '/uploads/room.jpg')
})

test('Alt text follows renamed stories and reordered photos; separate covers stay separate', () => {
  const [prepared] = prepareStories([{ ...story, title: 'New title', images: [...story.images].reverse() }])
  assert.equal(prepared.cover.alt, 'New title, photograph 1')
  const [separate] = prepareStories([{ ...story, images: ['/uploads/room.jpg'] }])
  assert.equal(separate.images.length, 1)
  assert.equal(separate.cover.alt, 'Hotel Sacher, photograph 1')
})

test('Malformed bulk galleries fail before publishing broken image URLs', () => {
  for (const images of [undefined, [], '', [''], [null], [{ image: '/uploads/room.jpg' }]]) {
    assert.throws(() => prepareStories([{ ...story, images }]), /needs a title, cover, and gallery images/)
  }
})
