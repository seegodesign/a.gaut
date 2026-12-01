export function startStoryTransition(motion, slug, origin) {
  // Freeze the clicked mesh before pausing Lenis. Stopping smooth scrolling
  // can round its fractional position or wrap it at the infinite loop seam.
  motion.storyOpen = true
  motion.storySlug = slug
  motion.storyLeaving = false
  motion.mobileStoryExit = false
  motion.storyBridgeReady = !origin
  motion.autoScrollPaused = true
  motion.setGalleryPaused?.(true)
  // The projected corners still describe the frozen mesh. Validate future
  // navigation against the stopped scroll value, not the pre-stop value.
  return origin ? { ...origin, slug, scroll: motion.scroll } : null
}

// The returning DOM cover is removed immediately after this handoff. Restore
// its WebGL counterpart synchronously, without waiting for a damped frame loop.
export function restoreStoryCover(materials, images, slug) {
  materials.forEach((material, index) => {
    if (images[index].story.slug === slug) material.userData.storyOpacityUniform.value = 1
  })
}

// Mobile browser chrome can resize the canvas while the story is open. The
// frozen mesh is still the destination, but its old screen coordinates aren't.
export function resolveStoryOrigin(origin, viewportWidth, viewportHeight) {
  const current = origin?.measure ? origin.measure() : origin
  return current?.viewportWidth === viewportWidth && current?.viewportHeight === viewportHeight
    ? current : null
}

// Map a flat image to the four projected corners of its WebGL cover. Keeping
// the perspective terms avoids a visible snap on tilted/floating photographs.
export function imageQuadTransform(points, target) {
  const [p0, p1, p2, p3] = points.map((point) => ({
    x: point.x - target.left,
    y: point.y - target.top,
  }))
  const dx1 = p1.x - p2.x
  const dx2 = p3.x - p2.x
  const dx3 = p0.x - p1.x + p2.x - p3.x
  const dy1 = p1.y - p2.y
  const dy2 = p3.y - p2.y
  const dy3 = p0.y - p1.y + p2.y - p3.y
  const denominator = dx1 * dy2 - dx2 * dy1
  if (Math.abs(denominator) < 0.00001 || !target.width || !target.height) return 'none'
  const g = (dx3 * dy2 - dx2 * dy3) / denominator
  const h = (dx1 * dy3 - dx3 * dy1) / denominator
  const a = p1.x - p0.x + g * p1.x
  const b = p3.x - p0.x + h * p3.x
  const d = p1.y - p0.y + g * p1.y
  const e = p3.y - p0.y + h * p3.y
  return `matrix3d(${[
    a / target.width, d / target.width, 0, g / target.width,
    b / target.height, e / target.height, 0, h / target.height,
    0, 0, 1, 0,
    p0.x, p0.y, 0, 1,
  ].join(',')})`
}
