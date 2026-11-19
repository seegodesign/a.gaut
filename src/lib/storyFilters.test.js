import assert from 'node:assert/strict'
import test from 'node:test'
import { getFilterSearch, matchesStoryFilter, readStoryFilter, storyFilterKey } from './storyFilters.js'

const stories = [
  { slug: 'one', publisher: '  The   Local Project ', designer: 'Studio A', client: '' },
  { slug: 'two', publisher: 'THE LOCAL PROJECT', designer: 'Studio B', client: 'Acme & Co.' },
  { slug: 'three', publisher: 'Elsewhere', designer: 'The Local Project', client: 'Acme & Co.' },
  { slug: 'four', publisher: '', designer: '', client: '' },
]

test('Credit filtering ignores case and spacing, and matches only its own field', () => {
  const filter = { field: 'publisher', value: 'the local project' }
  assert.deepEqual(stories.filter(story => matchesStoryFilter(story, filter)).map(story => story.slug), ['one', 'two'])
  assert.equal(storyFilterKey(filter), storyFilterKey({ field: 'publisher', value: ' THE  LOCAL PROJECT ' }))
})

test('Designer and client links filter the complete credit, not substrings', () => {
  assert.deepEqual(stories.filter(story => matchesStoryFilter(story, { field: 'designer', value: 'Studio A' })).map(story => story.slug), ['one'])
  assert.deepEqual(stories.filter(story => matchesStoryFilter(story, { field: 'client', value: 'Acme & Co.' })).map(story => story.slug), ['two', 'three'])
  assert.equal(stories.filter(story => matchesStoryFilter(story, { field: 'client', value: 'Acme' })).length, 0)
})

test('Filtered URLs round-trip punctuation and non-ASCII credit names', () => {
  const filter = { field: 'designer', value: 'François & Partners / 東京' }
  assert.deepEqual(readStoryFilter(getFilterSearch(filter)), filter)
  assert.deepEqual(readStoryFilter(new URL(`/stories/one/${getFilterSearch(filter)}`, 'https://example.com').search), filter)
})

test('Clearing the filter restores every story; missing and unsupported parameters are ignored', () => {
  assert.equal(stories.filter(story => matchesStoryFilter(story, null)).length, stories.length)
  assert.equal(getFilterSearch(null), '')
  assert.equal(getFilterSearch({ field: 'date', value: '2026' }), '')
  assert.equal(readStoryFilter('?publisher=  &date=2026'), null)
  assert.equal(readStoryFilter('?unexpected=value'), null)
})
