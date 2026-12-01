import { getTouchThrowDistance, TOUCH_INERTIA_DECAY_PER_MS } from './carouselMotion.js'

// Keep an unwrapped, fractional position. Rounding it at the loop causes tiny
// movements to disappear or acquire a different speed in each direction.
export function createDirectTouch() {
  return {
    active: false,
    momentum: false,
    scroll: 0,
    start(x, time, scroll, pixelsPerScroll) {
      this.active = true
      this.interruptedMomentum = this.momentum
      this.momentum = false
      this.startX = this.lastX = x
      this.lastTime = time
      this.startScroll = this.scroll = scroll
      this.scale = pixelsPerScroll
      this.velocity = 0
      this.distance = 0
    },
    move(x, time) {
      if (!this.active) return this.scroll
      const elapsed = time - this.lastTime
      if (elapsed > 0) this.velocity = (this.lastX - x) / this.scale / elapsed
      this.lastX = x
      this.lastTime = time
      this.distance = Math.max(this.distance, Math.abs(x - this.startX))
      this.scroll = this.startScroll + (this.startX - x) / this.scale
      return this.scroll
    },
    end(time, reducedMotion = false) {
      if (!this.active) return
      this.active = false
      this.throw = reducedMotion ? 0 : getTouchThrowDistance(this.velocity, this.lastTime, time)
      this.momentum = Math.abs(this.throw * this.scale) > 0.1
      this.releaseTime = time
      this.releaseScroll = this.scroll
    },
    advance(time) {
      if (this.momentum) {
        const remaining = Math.exp(-(time - this.releaseTime) * TOUCH_INERTIA_DECAY_PER_MS)
        this.scroll = this.releaseScroll + this.throw * (1 - remaining)
        if (remaining * Math.abs(this.throw * this.scale) < 0.1) this.momentum = false
      }
      return this.scroll
    },
    cancel() { this.active = false; this.momentum = false; this.velocity = 0 },
  }
}
