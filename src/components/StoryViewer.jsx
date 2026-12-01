import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { imageQuadTransform, resolveStoryOrigin } from '../lib/storyTransitions.js'
import { getFilterSearch } from '../lib/storyFilters.js'
import { imageReady } from '../lib/imageReady.js'
import MobileStoryCarousel from './MobileStoryCarousel.jsx'

const EXIT_DURATION = 620
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'
const SWIPE_MIN_DISTANCE = 40
const TAP_MAX_DISTANCE = 10

function formatDate(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('en', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(date)
}

// Retain the outgoing page until its reverse transition is finished, including
// when Back/Forward changes the route rather than the visitor using Index.
export default function StoryViewer({ story, origin, siteTitle, reducedMotion, onClose, onPresenceChange, onTransitionChange, filter, onFilter, returnToCover, enableMobileStoryCarousel, mobileSwipeSensitivity }) {
  const [retained, setRetained] = useState(story ? { story, origin } : null)
  useEffect(() => {
    if (story) setRetained({ story, origin })
  }, [story, origin])
  const finishExit = useCallback(() => setRetained(null), [])

  const presentation = story ? { story, origin } : retained
  if (!presentation) return null
  return (
    <StoryPage
      key={presentation.story.slug}
      {...presentation}
      siteTitle={siteTitle}
      reducedMotion={reducedMotion}
      leaving={!story}
      onClose={onClose}
      onPresenceChange={onPresenceChange}
      onTransitionChange={onTransitionChange}
      onExitComplete={finishExit}
      filter={filter}
      onFilter={onFilter}
      returnToCover={returnToCover}
      enableMobileStoryCarousel={enableMobileStoryCarousel}
      mobileSwipeSensitivity={mobileSwipeSensitivity}
    />
  )
}

function StoryPage({ story, origin, siteTitle, reducedMotion, leaving, onClose, onPresenceChange, onTransitionChange, onExitComplete, filter, onFilter, returnToCover, enableMobileStoryCarousel, mobileSwipeSensitivity }) {
  const dialogRef = useRef(null)
  const initialFocusRef = useRef(null)
  const surfaceRef = useRef(null)
  const carouselNavigationRef = useRef(null)
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 900px)').matches)
  useEffect(() => {
    const query = window.matchMedia('(max-width: 900px)')
    const update = () => setMobile(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  const useCarousel = mobile && enableMobileStoryCarousel !== false
  const swipeRef = useRef(null)
  const suppressPhotoClickRef = useRef(false)
  const bridgeRef = useRef(null)
  const paperRef = useRef(null)
  const interruptedBridge = useRef(null)
  const openingOrigin = useRef(origin)
  const hasBridge = !reducedMotion && origin && typeof window !== 'undefined' && origin.viewportWidth === window.innerWidth
    && origin.viewportHeight === window.innerHeight
  const [ready, setReady] = useState(!hasBridge)
  const [bridgeActive, setBridgeActive] = useState(Boolean(hasBridge))
  const [exiting, setExiting] = useState(false)
  const firstFrameReady = useMemo(() => {
    let resolve
    const promise = new Promise((done) => { resolve = done })
    return { promise, resolve }
  }, [])
  const coverIndex = story.images.findIndex((image) => image.image === story.cover.image)
  const [index, setIndex] = useState(Math.max(0, coverIndex))
  const [frame, setFrame] = useState(null)
  const frameRef = useRef(null)
  const [previousFrame, setPreviousFrame] = useState(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const entry = story.images[index]
  // Mount the first image immediately. Its real load event can release the
  // opening transition even if an off-DOM decode is delayed by navigation.
  const displayedFrame = frame ?? { ...entry, index, initial: true }
  const move = (direction) => {
    if (useCarousel) {
      if (!leaving) carouselNavigationRef.current?.move(direction)
      return
    }
    if (!leaving) setIndex((current) => (current + direction + story.images.length) % story.images.length)
  }
  const handlePhotoPointerDown = (event) => {
    suppressPhotoClickRef.current = false
    swipeRef.current = null
    if (event.pointerType !== 'touch' || leaving
      || !window.matchMedia('(max-width: 900px)').matches) return
    if (!event.isPrimary) {
      suppressPhotoClickRef.current = true
      return
    }
    swipeRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const handlePhotoPointerMove = (event) => {
    const swipe = swipeRef.current
    if (!swipe || swipe.pointerId !== event.pointerId) return
    if (Math.hypot(event.clientX - swipe.x, event.clientY - swipe.y) > TAP_MAX_DISTANCE) {
      suppressPhotoClickRef.current = true
    }
  }
  const handlePhotoPointerUp = (event) => {
    const swipe = swipeRef.current
    if (!swipe || swipe.pointerId !== event.pointerId) return
    swipeRef.current = null
    const deltaX = event.clientX - swipe.x
    const deltaY = event.clientY - swipe.y
    if (Math.hypot(deltaX, deltaY) > TAP_MAX_DISTANCE) suppressPhotoClickRef.current = true
    if (Math.abs(deltaX) >= SWIPE_MIN_DISTANCE && Math.abs(deltaX) > Math.abs(deltaY) * 1.25) {
      move(deltaX < 0 ? 1 : -1)
    }
  }
  const cancelPhotoSwipe = () => {
    if (swipeRef.current) suppressPhotoClickRef.current = true
    swipeRef.current = null
  }
  const handlePhotoClick = (event) => {
    // Touch browsers may emit a click after pointerup; a swipe advances once.
    // Keyboard activation has no pointer gesture and should always work.
    if (event.detail !== 0 && suppressPhotoClickRef.current) return
    if (failed) setAttempt((current) => current + 1)
    else move(1)
  }

  useLayoutEffect(() => {
    onPresenceChange(true, story.slug)
    return () => onPresenceChange(false)
  }, [onPresenceChange, story.slug])

  useLayoutEffect(() => {
    onTransitionChange({ storyLeaving: leaving })
  }, [leaving, onTransitionChange])

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    const show = () => {
      // Astro preserves this page's DOM; older browsers need to restore the
      // dialog's top-layer membership after the persisted island moves.
      if (!dialog.matches(':modal')) {
        if (dialog.open) dialog.close()
        dialog.showModal()
        // Start on the story content rather than the first header link.
        initialFocusRef.current?.focus({ preventScroll: true })
      }
    }
    show()
    document.addEventListener('astro:after-swap', show)
    return () => {
      document.removeEventListener('astro:after-swap', show)
      dialog.close()
    }
  }, [])

  useEffect(() => {
    if (useCarousel) return
    let cancelled = false
    const image = new Image()
    setFailed(false)
    image.fetchPriority = 'high'
    image.src = entry.image
    // Keep the previous photograph on screen until the next has decoded.
    imageReady(image).then(() => {
      if (cancelled) return
      setPreviousFrame(frameRef.current)
      frameRef.current = { ...entry, index, initial: frameRef.current === null }
      setFrame(frameRef.current)
      firstFrameReady.resolve()
    }).catch(() => {
      if (!cancelled) {
        setFailed(true)
        firstFrameReady.resolve()
      }
    })
    return () => { cancelled = true }
  }, [entry, index, attempt, useCarousel])

  useEffect(() => {
    if (!previousFrame) return undefined
    const timer = window.setTimeout(() => setPreviousFrame(null), reducedMotion ? 0 : 700)
    return () => window.clearTimeout(timer)
  }, [previousFrame, reducedMotion])

  useLayoutEffect(() => {
    const capturedSource = !leaving || returnToCover ? openingOrigin.current : null
    const bridge = bridgeRef.current
    let cancelled = false
    let animation
    let handoffTimer
    let exitTimer
    let handoffFrame = 0
    let paintedFrame = 0
    const beginExit = () => {
      if (!leaving) return
      const paper = paperRef.current
      paper.style.setProperty('--story-exit-opacity', window.getComputedStyle(paper).opacity)
      setExiting(true)
    }
    const finishExit = () => {
      if (cancelled) return
      // Restore the actual cover before removing the DOM image that conceals
      // it. This must also run for direct URLs, resize, and decode failures.
      onTransitionChange({ storyBridgeReady: false })
      onExitComplete()
    }
    const fallback = () => {
      window.clearTimeout(handoffTimer)
      animation?.cancel()
      setReady(true)
      setBridgeActive(false)
      beginExit()
      onTransitionChange({ storyBridgeReady: !leaving })
      if (leaving) exitTimer = window.setTimeout(finishExit, reducedMotion ? 0 : EXIT_DURATION)
    }
    const cleanup = () => {
      cancelled = true
      window.clearTimeout(handoffTimer)
      window.clearTimeout(exitTimer)
      window.cancelAnimationFrame(handoffFrame)
      window.cancelAnimationFrame(paintedFrame)
      if (animation?.playState === 'running') {
        const style = window.getComputedStyle(bridge)
        interruptedBridge.current = { transform: style.transform, opacity: style.opacity, filter: style.filter }
      }
      animation?.cancel()
    }
    if (leaving && mobile) {
      // Finish fading the story before allowing the gallery to reveal itself.
      onTransitionChange({ mobileStoryExit: true, storyBridgeReady: true })
      setReady(true)
      setBridgeActive(false)
      const dialog = dialogRef.current
      animation = dialog.animate([
        { opacity: window.getComputedStyle(dialog).opacity },
        { opacity: 0 },
      ], { duration: reducedMotion ? 0 : 300, easing: 'ease', fill: 'forwards' })
      void animation.finished.then(finishExit, () => {})
      return cleanup
    }
    if (reducedMotion || !capturedSource) {
      fallback()
      return cleanup
    }
    // A cold load or stalled decoder must not keep the hero hidden behind the
    // bridge indefinitely. Keep loading the photograph after this fallback.
    exitTimer = window.setTimeout(leaving ? finishExit : () => {
      cancelled = true
      fallback()
    }, leaving ? 1500 : 4000)
    const animate = async () => {
      try { await imageReady(bridge) } catch {
        if (!cancelled) {
          window.clearTimeout(exitTimer)
          fallback()
        }
        return
      }
      if (!leaving) await firstFrameReady.promise
      if (cancelled) return
      window.clearTimeout(exitTimer)
      const source = resolveStoryOrigin(
        leaving ? capturedSource : { ...capturedSource, measure: undefined },
        window.innerWidth,
        window.innerHeight,
      )
      if (!source) {
        fallback()
        return
      }
      const bounds = surfaceRef.current.getBoundingClientRect()
      const ratio = bridge.naturalWidth / bridge.naturalHeight
      const width = Math.min(bounds.width, bounds.height * ratio)
      const height = width / ratio
      if (!width || !height) {
        window.clearTimeout(exitTimer)
        fallback()
        return
      }
      const left = bounds.left + (bounds.width - width) / 2
      const top = bounds.top + (bounds.height - height) / 2
      Object.assign(bridge.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` })
      const transform = imageQuadTransform(source.points, { left, top, width, height })
      const brightness = `brightness(${source.brightness ?? 1})`
      const interrupted = interruptedBridge.current
      interruptedBridge.current = null
      setReady(true)
      beginExit()
      onTransitionChange({ storyBridgeReady: true })
      // There is one visible owner of the image during the move. Reveal the
      // decoded hero only once the cover has reached exactly the same bounds.
      if (!leaving) handoffTimer = window.setTimeout(() => setBridgeActive(false), 950 * 0.78)
      animation = bridge.animate(leaving ? [
        { ...(interrupted ?? { transform: 'none', opacity: 0, filter: 'brightness(1)' }), easing: 'linear' },
        { transform: 'none', opacity: 1, offset: 0.12, easing: EASE },
        { transform, filter: brightness, opacity: 1, offset: 0.82 },
        { transform, filter: brightness, opacity: 1 },
      ] : [
        { ...(interrupted ?? { transform, filter: brightness, opacity: 1 }), easing: EASE },
        { transform: 'none', filter: 'brightness(1)', opacity: 1, offset: 0.78 },
        { transform: 'none', filter: 'brightness(1)', opacity: 0 },
      ], { duration: leaving ? EXIT_DURATION : 950, easing: 'linear', fill: 'both' })
      if (leaving) {
        // Completion follows the real animation, including decode time. A
        // separate 620ms dismissal timer could cancel the cover handoff early.
        void animation.finished.then(() => {
          if (cancelled) return
          onTransitionChange({ storyBridgeReady: false })
          // Keep the DOM cover opaque until WebGL has drawn the restored mesh.
          handoffFrame = requestAnimationFrame(() => {
            paintedFrame = requestAnimationFrame(finishExit)
          })
        }, () => {})
      }
    }
    void animate()
    return cleanup
  }, [leaving, mobile, reducedMotion, firstFrameReady, onTransitionChange, onExitComplete, returnToCover])

  const close = (event) => {
    // Preserve ordinary link behavior for copying/opening the Index in a tab.
    if (event?.metaKey || event?.ctrlKey || event?.shiftKey || event?.altKey) return
    event?.preventDefault()
    if (!leaving) onClose()
  }

  return (
    <dialog
      ref={dialogRef}
      className={`story-viewer${leaving ? ' is-leaving' : ''}${leaving && exiting ? ' is-exiting' : ''}${!ready ? ' is-preparing' : ''}${bridgeActive && !leaving ? ' has-image-bridge' : ''}`}
      aria-labelledby="story-title"
      data-lenis-prevent
      onCancel={close}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        event.stopPropagation()
        move(event.key === 'ArrowRight' ? 1 : -1)
      }}
    >
      <div ref={paperRef} className="story-paper" />
      <header className="story-masthead">
        <a href={`/${getFilterSearch(filter)}`} onClick={close} className="brand-signature story-wordmark">{siteTitle}</a>
        <a href={`/${getFilterSearch(filter)}`} onClick={close} className="story-index">BACK</a>
      </header>
      <div ref={initialFocusRef} className="story-layout" tabIndex={-1}>
        <aside className="story-sidebar">
          <div className="story-information">
            <h2 id="story-title">{story.title}</h2>
            {story.description && <p className="story-description">{story.description}</p>}
            <dl className="story-credits">
              {['date', 'publisher', 'designer', 'client'].map((field) => story[field] && (
                <div key={field}>
                  <dt>{field[0].toUpperCase() + field.slice(1)}</dt>
                  <dd>{field === 'date'
                    ? <time dateTime={story.date}>{formatDate(story.date)}</time>
                    : <a href={`/${getFilterSearch({ field, value: story[field] })}`} onClick={(event) => {
                      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                      event.preventDefault()
                      if (!leaving) onFilter({ field, value: story[field] })
                    }} aria-label={`View stories with ${field} ${story[field]}`}>{story[field]}</a>}</dd>
                </div>
              ))}
            </dl>
          </div>
          <nav className="story-thumbnails" aria-label="Photographs in this story">
            {story.images.map((image, imageIndex) => (
              <button
                key={`${image.image}-${imageIndex}`}
                type="button"
                aria-label={`View ${image.alt}`}
                aria-current={imageIndex === index ? 'true' : undefined}
                onClick={() => {
                  if (leaving) return
                  if (useCarousel) carouselNavigationRef.current?.to(imageIndex)
                  else setIndex(imageIndex)
                  if (mobile) dialogRef.current?.scrollTo({
                    top: 0,
                    behavior: reducedMotion ? 'instant' : 'smooth',
                  })
                }}
              >
                {/* This story mounts in a closed dialog before showModal(). Load
                    its small thumbnails immediately so visibility checks during
                    dialog/navigation transitions cannot leave them deferred. */}
                <img src={image.thumbnail} alt="" loading="eager" decoding="async" width="180" height="180" />
              </button>
            ))}
          </nav>
          <a href={`/${getFilterSearch(filter)}`} onClick={close} className="story-back">BACK</a>
        </aside>
        <figure className="story-photograph">
          {useCarousel ? <MobileStoryCarousel
            images={story.images}
            initialIndex={index}
            surfaceRef={surfaceRef}
            navigationRef={carouselNavigationRef}
            reducedMotion={reducedMotion}
            sensitivity={mobileSwipeSensitivity}
            leaving={leaving}
            onIndexChange={setIndex}
            onReady={firstFrameReady.resolve}
          /> : <button
            ref={surfaceRef}
            type="button"
            className="story-hero-surface"
            data-has-sequence={story.images.length > 1}
            onPointerDown={handlePhotoPointerDown}
            onPointerMove={handlePhotoPointerMove}
            onPointerUp={handlePhotoPointerUp}
            onPointerCancel={cancelPhotoSwipe}
            onLostPointerCapture={cancelPhotoSwipe}
            onClick={handlePhotoClick}
            aria-label={failed ? 'Retry photograph' : story.images.length > 1 ? 'View next photograph. Swipe left or right on mobile, or use arrow keys to move in either direction.' : 'Photograph'}
          >
            {previousFrame && <img key={`previous-${previousFrame.image}-${previousFrame.index}`} className="story-image-previous" src={previousFrame.image} alt="" />}
            <img
              key={`${displayedFrame.image}-${attempt}`}
              className={`story-image-current${displayedFrame.initial && hasBridge ? ' is-initial' : ''}`}
              src={displayedFrame.image}
              alt={displayedFrame.alt || `${story.title}, photograph ${displayedFrame.index + 1}`}
              fetchPriority="high"
              onLoad={() => firstFrameReady.resolve()}
              onError={() => { setFailed(true); firstFrameReady.resolve() }}
            />
            {failed && <span className="story-image-error" role="status">Photograph unavailable. Click to retry.</span>}
          </button>}
          <figcaption className="story-image-note">
            <span className="story-count" role="status" aria-live="polite" aria-label={`Photograph ${index + 1} of ${story.images.length}`}>
              {String(index + 1).padStart(2, '0')}<span aria-hidden="true"> / </span>{String(story.images.length).padStart(2, '0')}
            </span>
          </figcaption>
        </figure>
      </div>
      <img ref={bridgeRef} className="story-image-bridge" src={story.cover.image} alt="" aria-hidden="true" />
    </dialog>
  )
}
