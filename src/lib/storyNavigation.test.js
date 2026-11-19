import assert from 'node:assert/strict'
import test from 'node:test'
import { preservePortfolioBody } from './storyNavigation.js'

const stories = [{ slug: 'first' }, { slug: 'second' }]

test('Skipping the native snapshot handles its rejected ready promise', async () => {
  let rejectReady
  const ready = new Promise((resolve, reject) => { rejectReady = reject })
  const event = {
    from: new URL('https://example.com/stories/first/'),
    to: new URL('https://example.com/'),
    viewTransition: {
      ready,
      skipTransition() {
        rejectReady(new DOMException('Transition was skipped', 'AbortError'))
      },
    },
  }
  preservePortfolioBody(event, stories, {})
  // Let unhandled rejections surface in the test runner if ready was ignored.
  await new Promise(resolve => setImmediate(resolve))
})

for (const [from, to] of [['/', '/stories/first/'], ['/stories/first/', '/'], ['/stories/first/', '/stories/second/']]) {
  test(`Navigation ${from} → ${to} updates metadata without moving the gallery`, () => {
    const calls = []
    const newDocument = {}
    const swaps = Object.fromEntries(['deselectScripts', 'swapRootAttributes', 'swapHeadElements', 'swapBodyElement'].map(name => [name, (doc) => {
      assert.equal(doc, newDocument)
      calls.push(name)
    }]))
    const event = { from: new URL(from, 'https://example.com'), to: new URL(to, 'https://example.com'), newDocument,
      viewTransition: { skipTransition: () => calls.push('skipSnapshot') }, swap: () => calls.push('replaceBody') }
    preservePortfolioBody(event, stories, swaps)
    event.swap()
    assert.deepEqual(calls, ['skipSnapshot', 'deselectScripts', 'swapRootAttributes', 'swapHeadElements'])
  })
}

test('Contact and unknown story routes retain normal Astro navigation', () => {
  for (const to of ['/contact/', '/stories/missing/']) {
    const swap = () => {}
    const event = { from: new URL('https://example.com/'), to: new URL(to, 'https://example.com'), swap }
    preservePortfolioBody(event, stories, {})
    assert.equal(event.swap, swap)
  }
})

test('A body-preserving swap releases the development staging WebGL iframe', () => {
  const removed = []
  const destination = 'https://example.com/stories/first/'
  const frames = [
    { src: destination, style: { display: 'none' }, remove: () => removed.push('staging') },
    { src: destination, style: { display: 'block' }, remove: () => removed.push('visible') },
    { src: 'https://other.example/', style: { display: 'none' }, remove: () => removed.push('other') },
  ]
  const event = { from: new URL('https://example.com/'), to: new URL(destination), newDocument: {},
    viewTransition: { skipTransition() {} } }
  const swaps = { deselectScripts() {}, swapRootAttributes() {}, swapHeadElements() {} }
  preservePortfolioBody(event, stories, swaps, { body: { querySelectorAll: () => frames } })
  event.swap()
  assert.deepEqual(removed, ['staging'])
})
