// Shared by the homepage and the optional mobile story carousel.
import { getGalleryScreenScale } from './galleryScroll.js'
export const TOUCH_INERTIA_LERP = 0.025
export const TOUCH_INERTIA_DECAY_PER_MS = TOUCH_INERTIA_LERP * 60 / 1000
export const DEFAULT_MOBILE_SWIPE_SENSITIVITY = 0.35
export const MIN_MOBILE_SWIPE_SENSITIVITY = 0.05
export const MAX_MOBILE_SWIPE_SENSITIVITY = 2

export function getMobileTouchOptions(sensitivity, reducedMotion) {
  return {
    // Lenis gives timed easing priority over damping, including touch moves.
    duration: undefined,
    easing: undefined,
    syncTouch: !reducedMotion,
    touchMultiplier: sensitivity,
    syncTouchLerp: TOUCH_INERTIA_LERP,
    touchInertiaExponent: 1.6,
  }
}

export function getTouchThrowDistance(velocity, lastTime, time) {
  const releaseDelay = Math.max(time - lastTime - 32, 0)
  return velocity * Math.exp(-releaseDelay / 90) / TOUCH_INERTIA_DECAY_PER_MS
}

export function getStoryTouchOptions(sensitivity, reducedMotion, viewportHeight) {
  return getMobileTouchOptions(sensitivity * getGalleryScreenScale(viewportHeight), reducedMotion)
}
