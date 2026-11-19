import { useLayoutEffect, useRef, useState } from 'react'
import { storyFilterKey } from '../lib/storyFilters.js'

// Relayout under the outgoing story page, or crossfade when clearing a filter
// on the homepage. Textures and the WebGL canvas remain mounted throughout.
export function useGalleryFilter(filter, motionRef, wrapperRef, reducedMotion) {
  const [appliedFilter, setAppliedFilter] = useState(filter)
  const appliedKey = useRef(storyFilterKey(filter))
  const key = storyFilterKey(filter)
  useLayoutEffect(() => {
    if (appliedKey.current === key) return undefined
    const wrapper = wrapperRef.current
    let cancelled = false
    let animation
    const apply = () => {
      appliedKey.current = key
      setAppliedFilter(filter)
    }
    if (reducedMotion || motionRef.current.storyOpen || !wrapper) {
      apply()
      return undefined
    }
    const change = async () => {
      wrapper.inert = true
      animation = wrapper.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: 'both' })
      try { await animation.finished } catch { return }
      if (cancelled) return
      apply()
      await new Promise(requestAnimationFrame)
      if (cancelled) return
      animation.cancel()
      animation = wrapper.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, easing: 'ease-out', fill: 'both' })
      try { await animation.finished } catch { return }
      if (!cancelled) {
        animation.cancel()
        wrapper.inert = false
      }
    }
    void change()
    return () => { cancelled = true; animation?.cancel(); wrapper.inert = false }
  }, [key, reducedMotion, motionRef, wrapperRef])
  return appliedFilter
}
