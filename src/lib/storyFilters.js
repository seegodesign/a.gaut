export const STORY_CREDIT_FIELDS = ['publisher', 'designer', 'client']

export function normalizeCredit(value) {
  return typeof value === 'string' ? value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en') : ''
}

export function readStoryFilter(search) {
  const params = new URLSearchParams(search)
  for (const field of STORY_CREDIT_FIELDS) {
    const value = params.get(field)?.trim()
    if (value) return { field, value }
  }
  return null
}

export function storyFilterKey(filter) {
  return filter ? `${filter.field}:${normalizeCredit(filter.value)}` : ''
}

export function matchesStoryFilter(story, filter) {
  return !filter || (STORY_CREDIT_FIELDS.includes(filter.field)
    && normalizeCredit(story[filter.field]) === normalizeCredit(filter.value))
}

export function getFilterSearch(filter) {
  if (!filter || !STORY_CREDIT_FIELDS.includes(filter.field) || !normalizeCredit(filter.value)) return ''
  return `?${new URLSearchParams({ [filter.field]: filter.value.trim() })}`
}
