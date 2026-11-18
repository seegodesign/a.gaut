export function getStoryPath(slug) {
  return slug ? `/stories/${encodeURIComponent(slug)}/` : '/'
}

export function getStorySlug(pathname, stories) {
  const match = /^\/stories\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/.exec(pathname)
  return match && stories.some((story) => story.slug === match[1]) ? match[1] : null
}
