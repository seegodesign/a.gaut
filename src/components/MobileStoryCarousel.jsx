import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Lenis from 'lenis'
import { getGalleryFocusScroll } from '../lib/galleryScroll.js'
import { getStoryTouchOptions, getTouchThrowDistance, TOUCH_INERTIA_LERP } from '../lib/carouselMotion.js'

export default function MobileStoryCarousel({ images, initialIndex, surfaceRef, navigationRef, reducedMotion, sensitivity, leaving, onIndexChange, onReady }) {
  const contentRef = useRef(null)
  const startIndex = useRef(initialIndex).current
  const lenisRef = useRef(null)
  const [nearby, setNearby] = useState(initialIndex)
  const [failures, setFailures] = useState({})
  const [attempts, setAttempts] = useState({})
  const pointerRef = useRef(null)
  const suppressClick = useRef(false)

  useLayoutEffect(() => {
    const wrapper = surfaceRef.current
    const lenis = new Lenis({
      wrapper,
      content: contentRef.current,
      autoResize: false,
      orientation: 'horizontal',
      gestureOrientation: 'horizontal',
      infinite: images.length > 1,
      smoothWheel: !reducedMotion,
      ...getStoryTouchOptions(sensitivity, reducedMotion, window.innerHeight),
      // A duration overrides touch damping in Lenis. Keep it on navigation
      // only, so dragging follows the finger and release uses the shared decay.
      lerp: reducedMotion ? 1 : 0.02,
      wheelMultiplier: 0.25,
      // Leave vertical gestures to the page, including diagonal swipes.
      virtualScroll: ({ deltaX, deltaY, event }) => !event.type.includes('touch')
        || Math.abs(deltaX) >= Math.abs(deltaY),
    })
    lenisRef.current = lenis
    let width = wrapper.clientWidth
    let active = startIndex
    const update = () => {
      const next = ((Math.round(lenis.animatedScroll / width) % images.length) + images.length) % images.length
      if (!Number.isFinite(next) || next === active) return
      active = next
      setNearby(next)
      onIndexChange(next)
    }
    lenis.on('scroll', update)
    const navigate = (index) => {
      if (!width || images.length < 2) return
      setNearby(index)
      lenis.scrollTo(getGalleryFocusScroll(lenis.animatedScroll, index * width, lenis.limit, 1), {
        immediate: reducedMotion,
        duration: 1.1,
        easing: (t) => 1 - Math.pow(1 - t, 4),
      })
    }
    navigationRef.current = {
      to: navigate,
      move: (direction) => navigate((active + direction + images.length) % images.length),
    }
    lenis.scrollTo(startIndex * width, { immediate: true })
    const resize = () => {
      const page = width ? lenis.animatedScroll / width : startIndex
      width = wrapper.clientWidth
      lenis.options.touchMultiplier = getStoryTouchOptions(sensitivity, reducedMotion, window.innerHeight).touchMultiplier
      lenis.resize()
      lenis.scrollTo(page * width, { immediate: true })
    }
    const observer = new ResizeObserver(resize)
    observer.observe(wrapper)
    const touch = { lastTime: null, velocity: 0 }
    const track = ({ deltaX, event }) => {
      if (event.type === 'touchstart') {
        touch.lastTime = event.timeStamp
        touch.velocity = 0
      } else if (event.type === 'touchmove') {
        const elapsed = event.timeStamp - touch.lastTime
        if (touch.lastTime !== null && elapsed > 0) touch.velocity = deltaX / elapsed
        touch.lastTime = event.timeStamp
      }
    }
    lenis.on('virtual-scroll', track)
    const release = (event) => {
      if (reducedMotion || lenis.isStopped || lenis.isLocked || !event.lenisStopPropagation) return
      if (touch.lastTime === null) return
      lenis.scrollTo(lenis.animatedScroll + getTouchThrowDistance(touch.velocity, touch.lastTime, event.timeStamp), {
        programmatic: false,
        lerp: TOUCH_INERTIA_LERP,
      })
      touch.lastTime = null
      touch.velocity = 0
    }
    wrapper.addEventListener('touchend', release, { passive: true })
    let raf = 0
    const tick = (time) => { lenis.raf(time); raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      observer.disconnect()
      wrapper.removeEventListener('touchend', release)
      navigationRef.current = null
      lenisRef.current = null
      lenis.destroy()
    }
  }, [images, startIndex, surfaceRef, navigationRef, reducedMotion, sensitivity, onIndexChange])

  useEffect(() => {
    if (leaving) lenisRef.current?.stop()
  }, [leaving])

  return (
    <div
      ref={surfaceRef}
      className="story-hero-surface story-carousel"
      style={{ touchAction: reducedMotion ? 'auto' : 'pan-y pinch-zoom' }}
      onPointerDown={(event) => {
        suppressClick.current = false
        pointerRef.current = { x: event.clientX, y: event.clientY }
        if (!event.isPrimary) suppressClick.current = true
      }}
      onPointerMove={(event) => {
        const start = pointerRef.current
        if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) suppressClick.current = true
      }}
      onPointerCancel={() => { suppressClick.current = true }}
    >
      <div ref={contentRef} className="story-carousel-track">
        {/* The final duplicate makes the infinite loop seamless. */}
        {(images.length > 1 ? [...images, images[0]] : images).map((image, i) => {
          const index = i % images.length
          const distance = Math.min(Math.abs(index - nearby), images.length - Math.abs(index - nearby))
          return (
            <button key={i} type="button" className="story-carousel-slide"
              aria-label={failures[index] ? 'Retry photograph' : `View next photograph. ${image.alt}`}
              aria-hidden={i === images.length ? true : undefined}
              tabIndex={i === images.length ? -1 : 0}
              disabled={leaving}
              onClick={(event) => {
                if (event.detail !== 0 && suppressClick.current) return
                if (failures[index]) {
                  setFailures((current) => ({ ...current, [index]: false }))
                  setAttempts((current) => ({ ...current, [index]: (current[index] ?? 0) + 1 }))
                  return
                }
                navigationRef.current?.move(1)
              }}
            >
              {distance <= 2 && <img key={attempts[index] ?? 0} src={image.image} alt={image.alt} decoding="async"
                onLoad={() => { if (index === startIndex) onReady() }}
                onError={() => {
                  setFailures((current) => ({ ...current, [index]: true }))
                  if (index === startIndex) onReady()
                }} />}
              {failures[index] && <span className="story-image-error" role="status">Photograph unavailable. Tap to retry.</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}
