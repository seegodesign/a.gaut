import { getOptimizedUploadPath, getThumbnailUploadPath } from './imagePaths.js'

// Fail the build for malformed content rather than publishing broken galleries.
export function prepareStories(entries) {
  const slugs = new Set()
  return entries.map((story) => {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(story.slug) || slugs.has(story.slug)) {
      throw new Error(`Invalid or duplicate story slug: ${story.slug}`)
    }
    slugs.add(story.slug)
    if (!story.title?.trim() || !story.cover?.image || !story.images?.length
      || story.images.some((image) => !image.image)) {
      throw new Error(`Story ${story.slug} needs a title, cover, and gallery images.`)
    }
    const optimize = (entry) => ({
      ...entry,
      image: getOptimizedUploadPath(entry.image),
      thumbnail: getThumbnailUploadPath(entry.image),
    })
    return { ...story, cover: optimize(story.cover), images: story.images.map(optimize) }
  }).sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || a.slug.localeCompare(b.slug))
}
