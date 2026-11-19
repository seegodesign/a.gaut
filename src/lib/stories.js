import { getOptimizedUploadPath, getThumbnailUploadPath } from './imagePaths.js'

// Fail the build for malformed content rather than publishing broken galleries.
export function prepareStories(entries) {
  const slugs = new Set()
  return entries.map((story) => {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(story.slug) || slugs.has(story.slug)) {
      throw new Error(`Invalid or duplicate story slug: ${story.slug}`)
    }
    slugs.add(story.slug)
    if (typeof story.title !== 'string' || !story.title.trim()
      || typeof story.cover?.image !== 'string' || !story.cover.image.trim()
      || !Array.isArray(story.images) || !story.images.length
      || story.images.some((image) => typeof image !== 'string' || !image.trim())) {
      throw new Error(`Story ${story.slug} needs a title, cover, and gallery images.`)
    }
    const optimize = (image, index) => ({
      image: getOptimizedUploadPath(image),
      thumbnail: getThumbnailUploadPath(image),
      alt: `${story.title.trim()}, photograph ${index + 1}`,
    })
    const coverIndex = Math.max(0, story.images.indexOf(story.cover.image))
    return { ...story, cover: optimize(story.cover.image, coverIndex), images: story.images.map(optimize) }
  }).sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || a.slug.localeCompare(b.slug))
}
