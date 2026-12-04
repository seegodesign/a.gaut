import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { DepthOfField, EffectComposer } from '@react-three/postprocessing'
import Lenis from 'lenis'
import * as THREE from 'three'
import StoryViewer from './StoryViewer.jsx'
import { useStoryNavigation } from '../hooks/useStoryNavigation.js'
import { getStoryPath } from '../lib/storyRoutes.js'
import { getFilterSearch, matchesStoryFilter, storyFilterKey } from '../lib/storyFilters.js'
import { useGalleryFilter } from '../hooks/useGalleryFilter.js'
import { restoreStoryCover, startStoryTransition } from '../lib/storyTransitions.js'
import { GALLERY_CAMERA_Z as CAMERA_Z, GALLERY_FOV, GALLERY_FOREGROUND_Z, getGalleryCameraX, getGalleryFocusScroll, getGalleryScreenScale, getGalleryScrollStrength } from '../lib/galleryScroll.js'
import { createDirectTouch } from '../lib/directTouch.js'
import { DEFAULT_MOBILE_SWIPE_SENSITIVITY, MIN_MOBILE_SWIPE_SENSITIVITY, MAX_MOBILE_SWIPE_SENSITIVITY } from '../lib/carouselMotion.js'

// Three.js uses its own 3D coordinate system. The camera sits at z = 12 and
// looks toward the gallery. Each lane gives photos a height and 3D position.
const ENTRANCE_CAMERA_OFFSET = 30
const ENTRANCE_FADE_SECONDS = 0.18
const ENTRANCE_TRAVEL_SECONDS = 2.4
const LANE_STYLES = {
  1: { height: 3.05, y: 0.55, z: -3.1 },
  2: { height: 3.75, y: 0.05, z: -0.5 },
  3: { height: 6.55, y: -0.35, z: GALLERY_FOREGROUND_Z },
}
const FLAT_CAROUSEL_STYLE = { height: 6.55, y: 0, z: GALLERY_FOREGROUND_Z }
const DEEPEST_LANE_Z = Math.min(...Object.values(LANE_STYLES).map(({ z }) => z))
// Shift the repeating strip left so its first foreground photo is already
// visible on the left side when the camera begins at x = 0.
const GALLERY_START_X = -5.75
const INACTIVE_DEPTH_OFFSET = 1
const INACTIVE_SCALE = 1
const DEFAULT_FOCUS_RANGE = 8
const SELECTED_FOCUS_RANGE = 1.35
const DEFAULT_BOKEH_STRENGTH = 2.2
const MAX_BOKEH_STRENGTH = 10
const FARTHEST_DEPTH_BRIGHTNESS = 0.75
const DEFAULT_BACKGROUND_OVERLAY_OPACITY = 0.9
const BACKDROP_Z = -20
const DEFAULT_AUTO_SCROLL_SPEED = 48
const MIN_AUTO_SCROLL_SPEED = 5
const MAX_AUTO_SCROLL_SPEED = 200
const EDGE_FADE_MIN_WIDTH_PX = 120
const EDGE_FADE_MAX_WIDTH_PX = 300
const EDGE_FADE_VIEWPORT_PORTION = 0.16
const AUTO_SCROLL_MANUAL_PAUSE_MS = 1200
const PRELOAD_INDICATOR_FAILSAFE_MS = 2500
const PRELOAD_PROGRESS_TRANSITION_MS = 700
const SMOOTH_SCROLL_LERP = 0.02
const AUTO_SCROLL_POINTER_DEAD_ZONE = 0.08
const DRAG_ACTIVATION_DISTANCE = 5
const TAP_CENTER_THRESHOLD_PX = 50
const DRAG_SCROLL_MULTIPLIER = 0.35
const DRAG_INERTIA_DURATION_MS = 650
const DRAG_MAX_THROW_VIEWPORTS = 1.5
// Begin downloading photographs just outside the camera view. This gives the
// browser time to decode the next few images without requesting the whole CMS
// library when the page first opens.
const TEXTURE_PRELOAD_MARGIN = 7

// Wrap a number back into the range from 0 up to `cycle`.
// This is what lets the gallery repeat forever instead of reaching an end.
function loopOffset(value, cycle) {
  if (!cycle) return 0
  return ((value % cycle) + cycle) % cycle
}

// Return a repeatable "random-looking" number between 0 and 1.
// Using the image index means the layout stays the same after every refresh.
function seededUnit(index, salt) {
  const raw = Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453
  return raw - Math.floor(raw)
}

// Rasterize only hovered titles; the shader keeps text attached to its photo,
// including depth occlusion, without loading additional photograph textures.
function createHoverTitleTexture(title, aspectRatio, fontFamily, showTapHint = false) {
  const canvas = document.createElement('canvas')
  // Photos within a lane share a height. Match that with a fixed texture
  // height so wide photos do not enlarge the same rasterized font.
  canvas.height = 1280
  canvas.width = Math.max(1, Math.round(canvas.height * aspectRatio))
  const context = canvas.getContext('2d')
  const maxWidth = canvas.width * 0.8
  let fontSize = Math.min(42, canvas.height * 0.08)
  let lines
  do {
    context.font = `500 ${fontSize}px ${fontFamily}`
    lines = ['']
    // Character wrapping also accommodates long titles without spaces.
    for (const word of title.split(/\s+/)) {
      let line = lines[lines.length - 1]
      if (line && context.measureText(`${line} ${word}`).width <= maxWidth) {
        lines[lines.length - 1] = `${line} ${word}`
        continue
      }
      if (line) lines.push('')
      for (const character of word) {
        line = lines[lines.length - 1]
        if (context.measureText(line + character).width > maxWidth) lines.push(character)
        else lines[lines.length - 1] += character
      }
    }
    if ((lines.length * 1.3 + (showTapHint ? 2 : 0)) * fontSize <= canvas.height * 0.75) break
    fontSize *= 0.9
  } while (fontSize > 8)
  context.fillStyle = '#ffffff'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  const titleCenterY = canvas.height / 2 - (showTapHint ? fontSize * 0.7 : 0)
  lines.forEach((line, index) => {
    context.fillText(line, canvas.width / 2, titleCenterY + (index - (lines.length - 1) / 2) * fontSize * 1.3)
  })
  if (showTapHint) {
    context.font = `400 ${fontSize * 0.55}px ${fontFamily}`
    context.fillText('Tap again to view story', canvas.width / 2,
      titleCenterY + (lines.length - 1) / 2 * fontSize * 1.3 + fontSize * 1.5)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.userData.showTapHint = showTapHint
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

// Create a shuffled copy without changing the curated array saved by the CMS.
// This is the Fisher-Yates shuffle: each image swaps with a random earlier one.
function shuffleImages(images) {
  const shuffled = [...images]

  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1))
    ;[shuffled[index], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[index]]
  }

  return shuffled
}

// Follow the visitor's operating-system accessibility preference and update
// immediately if they change it while the site is open.
function usePrefersReducedMotion() {
  const [reducedMotion, setReducedMotion] = useState(() => (
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  ))

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    const updatePreference = (event) => setReducedMotion(event.matches)

    mediaQuery.addEventListener('change', updatePreference)
    return () => mediaQuery.removeEventListener('change', updatePreference)
  }, [])

  return reducedMotion
}

// Use the same breakpoint as the CSS mobile layout. Besides positioning text,
// this lets the WebGL scene avoid desktop-only rendering costs on small screens.
function useCompactViewport() {
  const [compactViewport, setCompactViewport] = useState(() => (
    typeof window !== 'undefined'
      ? window.matchMedia('(max-width: 900px)').matches
      : false
  ))

  useEffect(() => {
    const mediaQuery = window.matchMedia('(max-width: 900px)')
    const updateViewport = (event) => setCompactViewport(event.matches)

    mediaQuery.addEventListener('change', updateViewport)
    return () => mediaQuery.removeEventListener('change', updateViewport)
  }, [])

  return compactViewport
}

// React Three Fiber normally observes its container, but client-only hydration
// can initially report a zero-size canvas before Astro's layout has settled.
// Synchronize once immediately and once on the next frame so texture visibility
// calculations receive the same valid viewport that a browser resize provides.
function CanvasSizeSync() {
  const gl = useThree((state) => state.gl)
  const setSize = useThree((state) => state.setSize)

  useLayoutEffect(() => {
    const container = gl.domElement.parentElement
    if (!container) return undefined

    const syncSize = () => {
      const bounds = container.getBoundingClientRect()
      if (bounds.width <= 0 || bounds.height <= 0) return

      setSize(bounds.width, bounds.height, bounds.top, bounds.left)
    }

    syncSize()
    const frameId = window.requestAnimationFrame(syncSize)
    const resizeObserver = new ResizeObserver(syncSize)
    resizeObserver.observe(container)

    return () => {
      window.cancelAnimationFrame(frameId)
      resizeObserver.disconnect()
    }
  }, [gl, setSize])

  return null
}

// Calculate the lane, size, and 3D position of every gallery image.
function createGalleryLayout(images, useOriginalPhotoAspectRatio = false, enable3DCarousel = true) {
  const lanes = []

  // Avoid putting two neighboring images in the same depth lane.
  images.forEach((_, index) => {
    // Always begin with a large foreground image on the left edge.
    if (index === 0) {
      lanes.push(3)
      return
    }

    const seededLane = Math.floor(seededUnit(index, 4.1) * 3) + 1
    const previousLane = lanes[index - 1] ?? 0
    const options = [1, 2, 3].filter((lane) => lane !== previousLane)
    lanes.push(seededLane === previousLane ? options[Math.floor(seededUnit(index, 5.6) * options.length)] : seededLane)
  })

  if (lanes.length > 1 && lanes[0] === lanes[lanes.length - 1]) {
    const previousLane = lanes[lanes.length - 2]
    lanes[lanes.length - 1] = [1, 2, 3].find((lane) => lane !== lanes[0] && lane !== previousLane)
  }

  let cursor = 0
  const items = images.map((entry, index) => {
    const lane = lanes[index]
    const laneStyle = enable3DCarousel ? LANE_STYLES[lane] : FLAT_CAROUSEL_STYLE
    const aspectRatio = useOriginalPhotoAspectRatio
      && Number.isFinite(entry.aspectRatio) && entry.aspectRatio > 0
      ? entry.aspectRatio
      : 0.8
    const width = laneStyle.height * aspectRatio
    const gap = enable3DCarousel ? 0.42 + seededUnit(index, 9.4) * 0.65 : 0.55
    const overlap = enable3DCarousel ? 0.08 + seededUnit(index, 7.7) * 0.16 : 0
    const item = {
      src: entry.image,
      textureIndex: index,
      lane,
      width,
      height: laneStyle.height,
      x: GALLERY_START_X + cursor + width / 2,
      y: laneStyle.y + (enable3DCarousel ? (seededUnit(index, 11.2) - 0.5) * 0.18 : 0),
      z: laneStyle.z,
    }

    cursor += width + gap - overlap
    return item
  })

  return { items, cycleWidth: Math.max(cursor, 1) }
}

// Render the photographs as flat Three.js meshes (3D rectangles).
// This component also handles hover movement, selection, and focus animation.
function GalleryPlanes({
  images,
  layout,
  selectedKey,
  setSelectedKey,
  onFocusPlane,
  focusPointRef,
  reducedMotion,
  compactViewport,
  enablePhotoFloating,
  enablePhotoHover,
  enablePhotoHoverLightening,
  enableStoryTitleOnHover,
  enableDepthDarkening,
  backgroundOverlayOpacity,
  enableScrollMotionBlur,
  enableCarouselEdgeFade,
  enableGalleryEntrance,
  photosCanReveal,
  motionRef,
  onPreloadProgress,
}) {
  const gl = useThree((state) => state.gl)
  // Astro supplies the covers from the CMS-managed story documents.
  const textureUrls = useMemo(
    () => images.map((entry) => encodeURI(entry.image)),
    [images],
  )
  const geometry = useMemo(() => new THREE.PlaneGeometry(1, 1), [])
  const backdropRef = useRef(null)
  const meshRefs = useRef(new Map())
  const hoveredKeyRef = useRef(null)
  useEffect(() => {
    motionRef.current.tapPreviewKey = null
    hoveredKeyRef.current = null
    return () => { motionRef.current.tapPreviewKey = null }
  }, [layout, compactViewport, motionRef])
  const focusAnimationActiveRef = useRef(false)
  const initialPreloadRef = useRef(null)
  const textureLoader = useMemo(() => new THREE.TextureLoader(), [])
  const scrollBlurUniform = useMemo(() => new THREE.Uniform(0), [])
  // These mutable collections track network requests without re-rendering the
  // full gallery whenever an individual photograph finishes loading.
  const textureState = useMemo(() => ({
    disposed: false,
    failed: new Set(),
    loaded: new Set(),
    loading: new Set(),
    textures: new Map(),
  }), [textureUrls])
  // Make three copies of the gallery: one before, one at, and one after the
  // original. Together with infinite scrolling, this hides the loop seam.
  const instances = useMemo(
    () => [-1, 0, 1].flatMap((copy) => layout.items.map((item) => ({
      ...item,
      key: `${copy}-${item.textureIndex}`,
      baseX: item.x + copy * layout.cycleWidth,
    }))),
    [layout],
  )
  // Start loaded photographs transparent, but keep depth writing enabled so
  // overlapping 3D planes do not blend through one another like glass.
  const materials = useMemo(
    () => images.map(() => {
      const material = new THREE.MeshBasicMaterial({
        color: '#ffffff',
        depthWrite: true,
        opacity: 0,
        side: THREE.FrontSide,
        toneMapped: false,
        transparent: true,
        visible: false,
      })
      const depthBrightnessUniform = new THREE.Uniform(1)
      const focusDimUniform = new THREE.Uniform(0)
      const hoverBrightnessUniform = new THREE.Uniform(1)
      const hoverTitleUniform = new THREE.Uniform(0)
      const hoverTitleMapUniform = new THREE.Uniform(null)
      material.userData.hoverTitleUniform = hoverTitleUniform
      material.userData.hoverTitleMapUniform = hoverTitleMapUniform
      material.userData.hoverBrightnessUniform = hoverBrightnessUniform
      material.userData.depthBrightnessUniform = depthBrightnessUniform
      material.userData.focusDimUniform = focusDimUniform
      const storyOpacityUniform = new THREE.Uniform(1)
      material.userData.storyOpacityUniform = storyOpacityUniform
      const edgeFadeWidthUniform = new THREE.Uniform(0)
      const viewportWidthUniform = new THREE.Uniform(1)
      material.userData.edgeFadeWidthUniform = edgeFadeWidthUniform
      material.userData.viewportWidthUniform = viewportWidthUniform

      material.onBeforeCompile = (shader) => {
        let uniformDeclarations = 'uniform float galleryFocusDim;\nuniform float galleryStoryOpacity;\n'
        let mapFragment = '#include <map_fragment>'
        shader.uniforms.galleryFocusDim = focusDimUniform
        shader.uniforms.galleryStoryOpacity = storyOpacityUniform

        if (enableStoryTitleOnHover) {
          shader.uniforms.galleryHoverTitle = hoverTitleUniform
          shader.uniforms.galleryHoverTitleMap = hoverTitleMapUniform
          uniformDeclarations += 'uniform float galleryHoverTitle;\nuniform sampler2D galleryHoverTitleMap;\n'
        }

        if (enablePhotoHoverLightening) {
          shader.uniforms.galleryHoverBrightness = hoverBrightnessUniform
          uniformDeclarations += 'uniform float galleryHoverBrightness;\n'
        }

        if (enableScrollMotionBlur) {
          // Blur samples remain inside this photo's texture. Clamping the UVs
          // prevents the page background from bleeding into photo edges.
          shader.uniforms.scrollImageBlur = scrollBlurUniform
          uniformDeclarations += 'uniform float scrollImageBlur;\n'
          mapFragment = `#ifdef USE_MAP
              vec2 imageBlurStep = vec2(scrollImageBlur, 0.0);
              vec4 sampledDiffuseColor = texture2D(map, vMapUv) * 0.40;
              sampledDiffuseColor += texture2D(map, clamp(vMapUv - imageBlurStep, vec2(0.001), vec2(0.999))) * 0.22;
              sampledDiffuseColor += texture2D(map, clamp(vMapUv + imageBlurStep, vec2(0.001), vec2(0.999))) * 0.22;
              sampledDiffuseColor += texture2D(map, clamp(vMapUv - imageBlurStep * 2.0, vec2(0.001), vec2(0.999))) * 0.08;
              sampledDiffuseColor += texture2D(map, clamp(vMapUv + imageBlurStep * 2.0, vec2(0.001), vec2(0.999))) * 0.08;
              #ifdef DECODE_VIDEO_TEXTURE
                sampledDiffuseColor = sRGBTransferEOTF(sampledDiffuseColor);
              #endif
              diffuseColor *= sampledDiffuseColor;
            #endif`
        }

        if (enableDepthDarkening) {
          shader.uniforms.galleryDepthBrightness = depthBrightnessUniform
          uniformDeclarations += 'uniform float galleryDepthBrightness;\n'
          mapFragment += '\ndiffuseColor.rgb *= galleryDepthBrightness;'
        }

        if (enableCarouselEdgeFade) {
          shader.uniforms.galleryEdgeFadeWidthPx = edgeFadeWidthUniform
          shader.uniforms.galleryViewportWidthPx = viewportWidthUniform
          uniformDeclarations += 'uniform float galleryEdgeFadeWidthPx;\nuniform float galleryViewportWidthPx;\n'
          mapFragment += `
            float galleryEdgeFade = smoothstep(0.0, galleryEdgeFadeWidthPx, gl_FragCoord.x)
              * smoothstep(0.0, galleryEdgeFadeWidthPx, galleryViewportWidthPx - gl_FragCoord.x);
            diffuseColor.a *= galleryEdgeFade;`
        }

        if (enablePhotoHoverLightening) {
          mapFragment += '\ndiffuseColor.rgb *= galleryHoverBrightness;'
        }

        if (enableStoryTitleOnHover) {
          mapFragment += `
            if (galleryHoverTitle > 0.0) {
              vec4 titleColor = texture2D(galleryHoverTitleMap, vMapUv);
              vec3 titledPhoto = mix(diffuseColor.rgb * 0.32, vec3(1.0), titleColor.a);
              diffuseColor.rgb = mix(diffuseColor.rgb, titledPhoto, galleryHoverTitle);
            }`
        }

        // Darken inactive photographs inside their existing material. Keeping
        // this out of the depth graph prevents a moving photo from ever
        // crossing through a fading scrim.
        mapFragment += '\ndiffuseColor.rgb *= 1.0 - galleryFocusDim;'
        mapFragment += '\ndiffuseColor.a *= galleryStoryOpacity;'
        shader.fragmentShader = `${uniformDeclarations}${shader.fragmentShader}`.replace(
          '#include <map_fragment>',
          mapFragment,
        )
      }
      material.customProgramCacheKey = () => (
        `gallery-material-${enableScrollMotionBlur ? 'blur' : 'sharp'}-${enableDepthDarkening ? 'depth' : 'flat'}-${enableCarouselEdgeFade ? 'edgefade' : 'solid'}-${enablePhotoHoverLightening ? 'hoverlight' : 'plain'}-${enableStoryTitleOnHover ? 'title' : 'untitled'}-v8`
      )

      return material
    }),
    [enableCarouselEdgeFade, enableDepthDarkening, enablePhotoHoverLightening, enableStoryTitleOnHover, enableScrollMotionBlur, images, scrollBlurUniform],
  )
  const backdropMaterial = useMemo(() => new THREE.MeshBasicMaterial({
    color: '#000000',
    transparent: true,
    opacity: 0,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
  }), [])

  useLayoutEffect(() => {
    motionRef.current.restoreStoryCover = (slug) => restoreStoryCover(materials, images, slug)
    motionRef.current.hideGalleryPhotos = () => {
      materials.forEach((material) => { material.userData.storyOpacityUniform.value = 0 })
    }
    return () => {
      motionRef.current.restoreStoryCover = null
      motionRef.current.hideGalleryPhotos = null
    }
  }, [images, materials, motionRef])

  const reportPreloadProgress = useCallback(() => {
    const plannedTextures = initialPreloadRef.current
    if (!plannedTextures) return

    const finishedTextures = [...plannedTextures].filter((textureIndex) => (
      textureState.loaded.has(textureIndex) || textureState.failed.has(textureIndex)
    )).length
    const progress = plannedTextures.size > 0
      ? finishedTextures / plannedTextures.size
      : 1

    onPreloadProgress(progress)
  }, [onPreloadProgress, textureState])

  useEffect(() => {
    // React may replay effects during development; mark this resource group as
    // active each time the setup runs so lazy requests continue after replay.
    textureState.disposed = false
    initialPreloadRef.current = null
    onPreloadProgress(0)

    // React runs this cleanup when the gallery is removed. Disposing GPU
    // resources prevents memory leaks during development and navigation.
    return () => {
      textureState.disposed = true
      textureState.textures.forEach((texture) => texture.dispose())
      geometry.dispose()
      materials.forEach((material) => {
        material.userData.hoverTitleMapUniform.value?.dispose()
        material.dispose()
      })
      backdropMaterial.dispose()
    }
  }, [backdropMaterial, geometry, materials, onPreloadProgress, textureState])

  const requestTexture = useCallback((textureIndex) => {
    if (
      textureState.disposed
      || textureState.loaded.has(textureIndex)
      || textureState.loading.has(textureIndex)
      || textureState.failed.has(textureIndex)
    ) return

    textureState.loading.add(textureIndex)
    textureLoader.load(
      textureUrls[textureIndex],
      (texture) => {
        // A request can finish after a page transition. Dispose it instead of
        // attaching it to materials that React has already removed.
        if (textureState.disposed) {
          texture.dispose()
          return
        }

        // Improve texture sharpness when a photo is viewed at an angle.
        texture.colorSpace = THREE.SRGBColorSpace
        texture.anisotropy = Math.min(gl.capabilities.getMaxAnisotropy(), 4)
        texture.needsUpdate = true
        textureState.loading.delete(textureIndex)
        textureState.loaded.add(textureIndex)
        textureState.textures.set(textureIndex, texture)

        const material = materials[textureIndex]
        material.map = texture
        material.visible = true
        material.needsUpdate = true
        reportPreloadProgress()
      },
      undefined,
      () => {
        // Do not retry a missing or invalid CMS image on every animation frame.
        textureState.loading.delete(textureIndex)
        textureState.failed.add(textureIndex)
        reportPreloadProgress()
      },
    )
  }, [gl, materials, reportPreloadProgress, textureLoader, textureState, textureUrls])

  useEffect(() => () => {
    document.body.style.cursor = ''
    document.querySelector('.scroll-wrapper')?.classList.remove('is-image-hovered')
  }, [])

  useEffect(() => {
    focusAnimationActiveRef.current = true
    if (selectedKey !== null) requestTexture(selectedKey)
  }, [requestTexture, selectedKey])

  // useFrame runs once for every rendered animation frame.
  useFrame(({ camera, clock }, delta) => {
    if (enableCarouselEdgeFade) {
      const viewportWidth = gl.domElement.width || gl.domElement.clientWidth || 1
      const edgeFadeWidth = THREE.MathUtils.clamp(
        viewportWidth * EDGE_FADE_VIEWPORT_PORTION,
        EDGE_FADE_MIN_WIDTH_PX,
        EDGE_FADE_MAX_WIDTH_PX,
      )

      materials.forEach((material) => {
        const edgeFadeWidthUniform = material.userData.edgeFadeWidthUniform
        const viewportWidthUniform = material.userData.viewportWidthUniform
        if (!edgeFadeWidthUniform || !viewportWidthUniform) return

        edgeFadeWidthUniform.value = edgeFadeWidth
        viewportWidthUniform.value = viewportWidth
      })
    }

    // A symmetric horizontal lens blur feels softer than a trailing echo. It is
    // applied inside each photo, so HTML text and transparent canvas edges stay crisp.
    const blurTarget = !enableScrollMotionBlur
      || reducedMotion
      || Math.abs(motionRef.current.velocity) < 0.08
      ? 0
      : THREE.MathUtils.clamp(Math.abs(motionRef.current.velocity) * 0.004, 0, 0.015)
    const blurDamping = blurTarget > scrollBlurUniform.value ? 12 : 6
    scrollBlurUniform.value = THREE.MathUtils.damp(
      scrollBlurUniform.value,
      blurTarget,
      blurDamping,
      delta,
    )

    if (enableDepthDarkening) {
      const nearestDepth = camera.position.z - LANE_STYLES[3].z
      const farthestDepth = camera.position.z
        - (LANE_STYLES[1].z - INACTIVE_DEPTH_OFFSET)

      materials.forEach((material, textureIndex) => {
        // All infinite-loop copies of one texture share the same Z movement,
        // so one representative mesh can drive their shared shader uniform.
        const mesh = meshRefs.current.get(`0-${textureIndex}`)
        const depthBrightnessUniform = material.userData.depthBrightnessUniform
        if (!mesh || !depthBrightnessUniform) return

        const cameraDepth = camera.position.z - mesh.position.z
        const depthProgress = THREE.MathUtils.smoothstep(
          cameraDepth,
          nearestDepth,
          farthestDepth,
        )
        depthBrightnessUniform.value = THREE.MathUtils.lerp(
          1,
          FARTHEST_DEPTH_BRIGHTNESS,
          depthProgress,
        )
      })
    }

    // Wait for CanvasSizeSync to establish a usable projection. Otherwise an
    // invalid aspect ratio can create an empty preload range that only a later
    // browser resize repairs.
    if (!Number.isFinite(camera.aspect) || camera.aspect <= 0) return

    // Cover the actual zoomed-out entrance view, plus a strip on either side.
    // As the camera moves in, return to the normal lazy-loading window.
    // All three loop copies share the same texture.
    const halfViewportWidth = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)
      * (Math.max(CAMERA_Z, camera.position.z) - DEEPEST_LANE_Z)
      * camera.aspect
    const loadDistance = halfViewportWidth + TEXTURE_PRELOAD_MARGIN

    if (initialPreloadRef.current === null) {
      initialPreloadRef.current = new Set(
        instances
          .filter((instance) => Math.abs(instance.baseX - camera.position.x) <= loadDistance + instance.width / 2)
          .map((instance) => instance.textureIndex),
      )
      reportPreloadProgress()
    }

    instances.forEach((instance) => {
      if (Math.abs(instance.baseX - camera.position.x) <= loadDistance + instance.width / 2) {
        requestTexture(instance.textureIndex)
      }
    })

    // Fade decoded photographs in smoothly without causing a React render.
    materials.forEach((material, textureIndex) => {
      if (!textureState.loaded.has(textureIndex) || !photosCanReveal) return

      material.opacity = reducedMotion
        ? 1
        : THREE.MathUtils.damp(material.opacity, 1, enableGalleryEntrance ? 18 : 7, delta)

      // Keep the blend mode stable through entry and exit. Changing between
      // opaque and transparent here can reorder overlapping photographs.
      const active = images[textureIndex].story.slug === motionRef.current.storySlug
      const { storyOpen, storyLeaving, storyBridgeReady } = motionRef.current
      const visible = !motionRef.current.mobileStoryExit
        && (!storyOpen || (storyLeaving && !active) || (active && !storyBridgeReady))
      const uniform = material.userData.storyOpacityUniform
      uniform.value = reducedMotion ? Number(visible)
        : THREE.MathUtils.damp(uniform.value, Number(visible), active ? 18 : 6, delta)
    })

    if (motionRef.current.storyOpen || motionRef.current.isDragging) {
      motionRef.current.tapPreviewKey = null
    }
    const hoveredKey = motionRef.current.tapPreviewKey
      ? (motionRef.current.tapPreviewReady ? motionRef.current.tapPreviewKey : null)
      : hoveredKeyRef.current
    const hovered = instances.find((instance) => instance.key === hoveredKey)
    materials.forEach((material, textureIndex) => {
      const uniform = material.userData.hoverTitleUniform
      const target = enableStoryTitleOnHover
        && !motionRef.current.storyOpen
        && !motionRef.current.isDragging
        && hovered?.textureIndex === textureIndex ? 1 : 0
      uniform.value = reducedMotion || motionRef.current.storyOpen
        ? target
        : THREE.MathUtils.damp(uniform.value, target, 12, delta)
    })

    // Update brightness before the motion early return so lightening also
    // works when floating and hover lift are disabled. Freeze it while the
    // story bridge uses the cover's measured appearance.
    if (!motionRef.current.storyOpen) {
      materials.forEach((material, textureIndex) => {
        const uniform = material.userData.hoverBrightnessUniform
        const target = enablePhotoHoverLightening && hovered?.textureIndex === textureIndex
          ? 1.2
          : 1
        uniform.value = reducedMotion
          ? target
          : THREE.MathUtils.damp(uniform.value, target, 10, delta)
      })
    }

    // Hold the photographed cover in place behind the editorial transition.
    if (motionRef.current.storyOpen) return

    // Floating and an active hover need continuous frames. Otherwise, stop
    // updating meshes once they have returned to their resting positions.
    const hoverActive = enablePhotoHover && hoveredKey !== null
    if ((reducedMotion || (!enablePhotoFloating && !hoverActive))
      && selectedKey === null
      && !focusAnimationActiveRef.current) return

    const selected = selectedKey !== null ? layout.items[selectedKey] : null
    const pushRadius = 10
    const pushDistance = 4.25
    let largestError = 0
    let closestFocusedMesh = null
    let closestFocusedDistance = Infinity

    // Use the same opacity and damping as the background scrim. Each texture
    // has one material shared by all three infinite-gallery copies, so their
    // transitions stay synchronized without extra overlay geometry.
    materials.forEach((material, textureIndex) => {
      const focusDimUniform = material.userData.focusDimUniform
      const targetDim = selected && textureIndex !== selectedKey
        ? backgroundOverlayOpacity
        : 0

      largestError = Math.max(
        largestError,
        Math.abs(focusDimUniform.value - targetDim),
      )
      focusDimUniform.value = reducedMotion
        ? targetDim
        : THREE.MathUtils.damp(focusDimUniform.value, targetDim, 7, delta)
    })

    instances.forEach((instance) => {
      const mesh = meshRefs.current.get(instance.key)
      if (!mesh) return

      let targetX = instance.baseX
      let targetY = instance.y
      let targetZ = instance.z
      let targetScale = 1
      let targetRotationY = 0
      let targetRotationZ = 0

      if (selected && instance.textureIndex === selectedKey) {
        // Bring every copy of the chosen photograph toward the camera.
        const cameraFov = THREE.MathUtils.degToRad(camera.fov)
        const focusDistance = instance.height / (2 * Math.tan(cameraFov / 2) * 0.88)
        targetY = 0
        targetZ = camera.position.z - focusDistance
      } else if (!reducedMotion && !selected) {
        // Only floating adds drift; hover lift stays at a fixed destination.
        const floatTime = clock.elapsedTime + instance.textureIndex * 0.37
        const isHovered = enablePhotoHover && instance.key === hoveredKey
        const hoverBoost = isHovered ? 1 : 0
        const floatAmount = enablePhotoFloating ? 1 : 0

        targetY += Math.sin(floatTime * 0.72) * floatAmount * 0.045
        targetZ += Math.cos(floatTime * 0.61) * floatAmount * 0.025 + hoverBoost * 0.34
      } else if (selected) {
        // Recede and shrink every non-selected photograph so the active image
        // reads as the clear foreground subject.
        targetZ -= INACTIVE_DEPTH_OFFSET
        targetScale = INACTIVE_SCALE

        // Push nearby photographs aside to create space around the selection.
        const distance = loopOffset(instance.x - selected.x + layout.cycleWidth / 2, layout.cycleWidth)
          - layout.cycleWidth / 2
        const absoluteDistance = Math.abs(distance)

        if (absoluteDistance < pushRadius) {
          const direction = distance < 0 ? -1 : 1
          const falloff = 1 - absoluteDistance / pushRadius
          targetX += direction * falloff * falloff * pushDistance
        }
      }

      largestError = Math.max(
        largestError,
        Math.abs(mesh.position.x - targetX),
        Math.abs(mesh.position.y - targetY),
        Math.abs(mesh.position.z - targetZ),
        Math.abs(mesh.scale.x - instance.width * targetScale),
        Math.abs(mesh.scale.y - instance.height * targetScale),
        Math.abs(mesh.rotation.y - targetRotationY),
        Math.abs(mesh.rotation.z - targetRotationZ),
      )

      if (reducedMotion) {
        // Accessibility mode moves directly to the destination without tweening.
        mesh.position.set(targetX, targetY, targetZ)
        mesh.scale.set(instance.width * targetScale, instance.height * targetScale, 1)
        mesh.rotation.set(0, targetRotationY, targetRotationZ)
      } else {
        // `damp` moves toward the target gradually, producing a smooth animation.
        mesh.position.x = THREE.MathUtils.damp(mesh.position.x, targetX, 7, delta)
        mesh.position.y = THREE.MathUtils.damp(mesh.position.y, targetY, 7, delta)
        mesh.position.z = THREE.MathUtils.damp(mesh.position.z, targetZ, 7, delta)
        mesh.scale.x = THREE.MathUtils.damp(mesh.scale.x, instance.width * targetScale, 7, delta)
        mesh.scale.y = THREE.MathUtils.damp(mesh.scale.y, instance.height * targetScale, 7, delta)
        mesh.rotation.y = THREE.MathUtils.damp(mesh.rotation.y, targetRotationY, 5, delta)
        mesh.rotation.z = THREE.MathUtils.damp(mesh.rotation.z, targetRotationZ, 5, delta)
      }

      if (selected && instance.textureIndex === selectedKey) {
        const cameraDistance = Math.abs(mesh.position.x - camera.position.x)
        if (cameraDistance < closestFocusedDistance) {
          closestFocusedDistance = cameraDistance
          closestFocusedMesh = mesh
        }
      }
    })

    if (closestFocusedMesh) {
      focusPointRef.current.copy(closestFocusedMesh.position)
    }

    const backdrop = backdropRef.current
    if (backdrop) {
      const targetOpacity = selected ? backgroundOverlayOpacity : 0

      // Keep the fading scrim locked to the camera even after selection is
      // cleared. Otherwise residual momentum can reveal its edges for a frame
      // before opacity reaches zero.
      if (targetOpacity > 0 || backdropMaterial.opacity > 0.001) {
        const cameraDistance = camera.position.z - backdrop.position.z
        const viewportHeight = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)
          * cameraDistance
        const viewportWidth = viewportHeight * camera.aspect

        // Slightly overscan so subpixel movement cannot expose a canvas edge.
        backdrop.position.x = camera.position.x
        backdrop.position.y = camera.position.y
        backdrop.scale.set(viewportWidth * 1.04, viewportHeight * 1.04, 1)
      }

      largestError = Math.max(
        largestError,
        Math.abs(backdropMaterial.opacity - targetOpacity),
      )
      backdropMaterial.opacity = reducedMotion
        ? targetOpacity
        : THREE.MathUtils.damp(backdropMaterial.opacity, targetOpacity, 7, delta)
    }

    if (!selected && largestError < 0.001) {
      focusAnimationActiveRef.current = false
    }
  })

  return (
    <group dispose={null}>
      {/* This scrim darkens the empty canvas behind every photograph. Inactive
          photos are darkened independently inside their own materials. */}
      <mesh
        ref={backdropRef}
        geometry={geometry}
        material={backdropMaterial}
        position={[0, 0, BACKDROP_Z]}
        raycast={() => null}
        renderOrder={-1}
      />
      {/* Turn each calculated gallery item into a clickable 3D mesh. */}
      {instances.map((item) => (
        <mesh
          key={item.key}
          ref={(mesh) => {
            if (mesh) meshRefs.current.set(item.key, mesh)
            else meshRefs.current.delete(item.key)
          }}
          geometry={geometry}
          material={materials[item.textureIndex]}
          position={[item.baseX, item.y, item.z]}
          scale={[item.width, item.height, 1]}
          onPointerDown={(event) => {
            if (event.pointerType === 'touch') motionRef.current.touchPlaneZ = event.object.position.z
          }}
          onClick={(event) => {
            event.stopPropagation()
            if (motionRef.current.suppressNextClick || event.delta > DRAG_ACTIVATION_DISTANCE) return
            if (compactViewport && motionRef.current.stopOnlyTap) return
            if (compactViewport && motionRef.current.tapPreviewKey !== item.key) {
              const titleMap = materials[item.textureIndex].userData.hoverTitleMapUniform
              if (!titleMap.value || !titleMap.value.userData.showTapHint) {
                titleMap.value?.dispose()
                titleMap.value = createHoverTitleTexture(
                  images[item.textureIndex].story.title,
                  item.width / item.height,
                  getComputedStyle(gl.domElement).fontFamily,
                  true,
                )
              }
              motionRef.current.tapPreviewKey = item.key
              motionRef.current.tapPreviewReady = false
              const previewRequest = {}
              motionRef.current.tapPreviewRequest = previewRequest
              materials[item.textureIndex].userData.hoverTitleUniform.value = 0
              focusAnimationActiveRef.current = true
              const revealPreview = () => {
                if (motionRef.current.tapPreviewKey === item.key
                  && motionRef.current.tapPreviewRequest === previewRequest) {
                  motionRef.current.tapPreviewReady = true
                }
              }
              // Measure the tapped loop copy at its current depth in CSS pixels.
              event.object.updateWorldMatrix(true, false)
              const center = new THREE.Vector3().setFromMatrixPosition(event.object.matrixWorld).project(event.camera)
              const distanceFromCenter = Math.abs(center.x * gl.domElement.getBoundingClientRect().width / 2)
              if (distanceFromCenter <= TAP_CENTER_THRESHOLD_PX) revealPreview()
              else onFocusPlane(item.x, layout.cycleWidth, {
                pauseAutoScroll: false,
                onComplete: revealPreview,
              })
              return
            }
            if (compactViewport && !motionRef.current.tapPreviewReady) return

            // Clicking the selected image again closes it.
            if (selectedKey === item.textureIndex) {
              setSelectedKey(null)
              return
            }

            // Project this exact loop copy before the camera or mesh moves.
            // The HTML story image uses these bounds to continue its motion.
            const mesh = event.object
            const camera = event.camera
            const measure = () => {
              if (!mesh.parent) return null
              mesh.updateWorldMatrix(true, false)
              camera.updateMatrixWorld()
              const rect = gl.domElement.getBoundingClientRect()
              const points = [
                new THREE.Vector3(-0.5, 0.5, 0),
                new THREE.Vector3(0.5, 0.5, 0),
                new THREE.Vector3(0.5, -0.5, 0),
                new THREE.Vector3(-0.5, -0.5, 0),
              ].map((corner) => {
                const projected = mesh.localToWorld(corner).project(camera)
                return {
                  x: rect.left + (projected.x + 1) * rect.width / 2,
                  y: rect.top + (1 - projected.y) * rect.height / 2,
                }
              })
              return {
                points,
                brightness: (materials[item.textureIndex].userData.depthBrightnessUniform?.value ?? 1)
                  * (materials[item.textureIndex].userData.hoverBrightnessUniform?.value ?? 1),
                viewportWidth: window.innerWidth,
                viewportHeight: window.innerHeight,
              }
            }
            setSelectedKey(item.textureIndex, { ...measure(), measure, scroll: motionRef.current.scroll })
          }}
          onPointerEnter={(event) => {
            if (compactViewport || event.pointerType === 'touch') return
            event.stopPropagation()
            const titleMap = materials[item.textureIndex].userData.hoverTitleMapUniform
            if (!compactViewport && enableStoryTitleOnHover && (!titleMap.value || titleMap.value.userData.showTapHint)) {
              titleMap.value?.dispose()
              titleMap.value = createHoverTitleTexture(
                images[item.textureIndex].story.title,
                item.width / item.height,
                getComputedStyle(gl.domElement).fontFamily,
              )
            }
            hoveredKeyRef.current = item.key
            focusAnimationActiveRef.current = true
            document.querySelector('.scroll-wrapper')?.classList.add('is-image-hovered')
          }}
          onPointerLeave={() => {
            if (hoveredKeyRef.current === item.key) {
              hoveredKeyRef.current = null
              focusAnimationActiveRef.current = true
              document.querySelector('.scroll-wrapper')?.classList.remove('is-image-hovered')
            }
          }}
        />
      ))}
    </group>
  )
}

// Keep the Three.js camera synchronized with the horizontal page scroll.
function CameraRig({ layout, motionRef, reducedMotion, enable3DCarousel, enableGalleryEntrance, photosCanReveal }) {
  const dollyRef = useRef(0)
  const entranceTimeRef = useRef(0)
  const entranceCompleteRef = useRef(!enableGalleryEntrance || reducedMotion)

  useFrame(({ camera, size }, delta) => {
    motionRef.current.cameraZ = camera.position.z
    motionRef.current.viewportHeight = size.height
    // Opening a story during entry finishes the camera move immediately so its
    // measured cover and return transition keep the normal gallery framing.
    if (reducedMotion || !enableGalleryEntrance || motionRef.current.storyOpen) {
      if (!entranceCompleteRef.current) camera.position.z = CAMERA_Z
      entranceCompleteRef.current = true
    }
    if (motionRef.current.storyOpen && !motionRef.current.galleryLayoutChanged) return
    motionRef.current.galleryLayoutChanged = false
    const { scroll, scrollStrength, velocity } = motionRef.current
    const cameraX = getGalleryCameraX(scroll, layout.cycleWidth, scrollStrength)
    if (motionRef.current.directTouchActive) {
      camera.position.x = cameraX
      return
    }

    if (reducedMotion) {
      camera.position.x = cameraX
      camera.position.z = CAMERA_Z
      return
    }

    const targetDolly = enable3DCarousel ? Math.min(Math.abs(velocity) * 0.55, 1) : 0
    const damping = targetDolly > dollyRef.current ? 9 : 3.25

    dollyRef.current = THREE.MathUtils.damp(dollyRef.current, targetDolly, damping, delta)
    let entranceOffset = 0
    if (!entranceCompleteRef.current) {
      if (photosCanReveal) entranceTimeRef.current += Math.min(delta, 0.05)
      const progress = THREE.MathUtils.clamp(
        (entranceTimeRef.current - ENTRANCE_FADE_SECONDS) / ENTRANCE_TRAVEL_SECONDS,
        0,
        1,
      )
      // Smootherstep eases both ends and lands exactly at the resting camera.
      entranceOffset = ENTRANCE_CAMERA_OFFSET * (1 - THREE.MathUtils.smootherstep(progress, 0, 1))
      entranceCompleteRef.current = progress === 1
    }
    // Move sideways through the gallery and slightly backward during fast scrolls.
    camera.position.x = cameraX
    camera.position.z = CAMERA_Z + entranceOffset - dollyRef.current * 0.2
  })

  return null
}

// Blur photographs that are outside the current focus distance.
function GalleryDepthOfField({
  selectedKey,
  focusPointRef,
  reducedMotion,
  bokehStrength,
}) {
  const effectRef = useRef(null)
  const focusDistanceRef = useRef(CAMERA_Z - LANE_STYLES[3].z)

  useFrame(({ camera }, delta) => {
    const effect = effectRef.current
    if (!effect) return

    // A tighter range makes the background, which also moves farther away,
    // noticeably blurrier while a photograph is selected.
    const targetFocusRange = selectedKey !== null
      ? SELECTED_FOCUS_RANGE
      : DEFAULT_FOCUS_RANGE
    effect.cocMaterial.focusRange = reducedMotion
      ? targetFocusRange
      : THREE.MathUtils.damp(effect.cocMaterial.focusRange, targetFocusRange, 7, delta)

    if (selectedKey !== null) {
      // When an image is open, tell the effect to focus on that exact position.
      effect.target = focusPointRef.current
      focusDistanceRef.current = camera.position.distanceTo(focusPointRef.current)
      return
    }

    effect.target = null
    const targetDistance = camera.position.z - LANE_STYLES[3].z
    focusDistanceRef.current = reducedMotion
      ? targetDistance
      : THREE.MathUtils.damp(focusDistanceRef.current, targetDistance, 6, delta)

    effect.cocMaterial.focusDistance = focusDistanceRef.current
  })

  return (
    <DepthOfField
      ref={effectRef}
      focusDistance={focusDistanceRef.current}
      focusRange={DEFAULT_FOCUS_RANGE}
      bokehScale={bokehStrength}
      resolutionScale={0.5}
    />
  )
}

// Set up the React Three Fiber canvas and connect all 3D gallery pieces.
function WebGLGallery({
  images,
  filter,
  onCycleWidthChange,
  randomizePhotoOrder,
  useOriginalPhotoAspectRatio,
  enable3DCarousel,
  motionRef,
  onStoryChange,
  activeStorySlug,
  reducedMotion,
  enablePhotoFloating,
  enablePhotoHover,
  enablePhotoHoverLightening,
  enableStoryTitleOnHover,
  enableDepthDarkening,
  enableDepthOfField,
  bokehStrength,
  backgroundOverlayOpacity,
  enableScrollMotionBlur,
  enableCarouselEdgeFade,
  enableGalleryEntrance,
  compactViewport,
  photosCanReveal,
  onPreloadProgress,
}) {
  // Shuffle once when the gallery loads. Turning the CMS setting off uses the
  // curated story order again.
  const displayImages = useMemo(
    () => (randomizePhotoOrder ? shuffleImages(images) : images),
    [images, randomizePhotoOrder],
  )
  const visibleImages = useMemo(() => displayImages.filter((entry) => matchesStoryFilter(entry.story, filter)), [displayImages, filter])
  const layout = useMemo(() => {
    const result = createGalleryLayout(visibleImages, useOriginalPhotoAspectRatio, enable3DCarousel)
    result.items = result.items.map((item, index) => ({ ...item, textureIndex: displayImages.indexOf(visibleImages[index]) }))
    return result
  }, [displayImages, visibleImages, useOriginalPhotoAspectRatio, enable3DCarousel])
  useLayoutEffect(() => {
    motionRef.current.galleryLayoutChanged = true
    onCycleWidthChange(layout.cycleWidth)
  }, [layout, motionRef, onCycleWidthChange])
  const filterKey = storyFilterKey(filter)
  const previousFilterKey = useRef(filterKey)
  useLayoutEffect(() => {
    if (previousFilterKey.current === filterKey) return
    previousFilterKey.current = filterKey
    motionRef.current.resetGallery?.()
    motionRef.current.scroll = 0
    motionRef.current.galleryLayoutChanged = true
  }, [filterKey, motionRef])
  const selectedIndex = displayImages.findIndex((entry) => entry.story.slug === activeStorySlug)
  const selectedKey = selectedIndex < 0 ? null : selectedIndex
  const setSelectedKey = useCallback((index, origin) => {
    onStoryChange(index === null ? null : displayImages[index]?.story ?? null, origin)
  }, [displayImages, onStoryChange])
  const focusPointRef = useRef(new THREE.Vector3(0, 0, LANE_STYLES[3].z))

  useEffect(() => {
    // Give the surrounding HTML scroll area a way to close the selected mesh.
    motionRef.current.clearSelection = () => setSelectedKey(null)
    motionRef.current.openStory = (slug) => {
      const index = displayImages.findIndex((entry) => entry.story.slug === slug)
      if (index < 0) return
      setSelectedKey(index)
      const item = layout.items.find((entry) => entry.textureIndex === index)
      if (!item) return
      motionRef.current.focusPlane?.(item.x, layout.cycleWidth)
    }

    return () => {
      motionRef.current.clearSelection = null
      motionRef.current.openStory = null
    }
  }, [displayImages, layout, motionRef, setSelectedKey])

  useEffect(() => {
    // Keep an opened photograph centered instead of moving it automatically.
    motionRef.current.autoScrollPaused = selectedKey !== null || motionRef.current.storyOpen

    return () => {
      motionRef.current.autoScrollPaused = false
    }
  }, [motionRef, selectedKey])

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.target.closest?.('dialog, button, input, textarea, select, a')) return
      if (event.key === 'Escape') {
        if (selectedKey !== null) {
          event.preventDefault()
          setSelectedKey(null)
        }
        return
      }

      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      if (visibleImages.length === 0) return

      event.preventDefault()
      const direction = event.key === 'ArrowRight' ? 1 : -1
      const selectedVisibleIndex = visibleImages.findIndex((entry) => entry.story.slug === activeStorySlug)
      const startingIndex = selectedVisibleIndex < 0 ? (direction > 0 ? -1 : 0) : selectedVisibleIndex
      const nextIndex = (startingIndex + direction + visibleImages.length) % visibleImages.length
      const nextItem = layout.items[nextIndex]
      setSelectedKey(nextItem.textureIndex)
      motionRef.current.focusPlane?.(nextItem.x, layout.cycleWidth)
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [activeStorySlug, visibleImages, layout, motionRef, selectedKey, setSelectedKey])

  return (
    <Canvas
      className="gallery-canvas"
      camera={{ fov: GALLERY_FOV, near: 0.1, far: 100, position: [0, 0, CAMERA_Z + (enableGalleryEntrance && !reducedMotion ? ENTRANCE_CAMERA_OFFSET : 0)] }}
      // Render mobile overlays at device density, capped at 2× to bound GPU cost.
      dpr={compactViewport ? [1, 2] : [1, 1.25]}
      gl={{
        alpha: true,
        antialias: !compactViewport,
        powerPreference: 'high-performance',
      }}
      // Clicking empty space closes the currently selected photograph.
      onPointerMissed={() => {
        if (!motionRef.current.suppressNextClick && !motionRef.current.stopOnlyTap) {
          motionRef.current.tapPreviewKey = null
          setSelectedKey(null)
        }
      }}
    >
      <CanvasSizeSync />
      <CameraRig
        layout={layout}
        enable3DCarousel={enable3DCarousel}
        motionRef={motionRef}
        reducedMotion={reducedMotion}
        enableGalleryEntrance={enableGalleryEntrance}
        photosCanReveal={photosCanReveal}
      />
      <Suspense fallback={null}>
        <GalleryPlanes
          images={displayImages}
          layout={layout}
          selectedKey={null}
          setSelectedKey={setSelectedKey}
          onFocusPlane={(worldX, cycleWidth, options) => motionRef.current.focusPlane?.(worldX, cycleWidth, options)}
          focusPointRef={focusPointRef}
          reducedMotion={reducedMotion}
          compactViewport={compactViewport}
          enablePhotoFloating={enable3DCarousel && enablePhotoFloating}
          enablePhotoHover={enable3DCarousel && enablePhotoHover}
          enablePhotoHoverLightening={enablePhotoHoverLightening}
          enableStoryTitleOnHover={compactViewport || enableStoryTitleOnHover}
          enableDepthDarkening={enable3DCarousel && enableDepthDarkening}
          backgroundOverlayOpacity={backgroundOverlayOpacity}
          enableScrollMotionBlur={enableScrollMotionBlur}
          enableCarouselEdgeFade={enableCarouselEdgeFade}
          enableGalleryEntrance={enableGalleryEntrance}
          photosCanReveal={photosCanReveal}
          motionRef={motionRef}
          onPreloadProgress={onPreloadProgress}
        />
      </Suspense>
      {/* Mobile skips the expensive depth-of-field pass. Scroll motion blur is
          controlled separately and runs inside each photograph's material. */}
      {enable3DCarousel && enableDepthOfField && !compactViewport && (
        <EffectComposer multisampling={0}>
          <GalleryDepthOfField
            selectedKey={null}
            focusPointRef={focusPointRef}
            reducedMotion={reducedMotion}
            bokehStrength={bokehStrength}
          />
        </EffectComposer>
      )}
    </Canvas>
  )
}

// This is the main page component. It combines the regular HTML header and
// text with the WebGL gallery, then connects scrolling to the 3D camera.
export default function Scene({
  stories,
  siteTitle,
  initialStorySlug = null,
  introDuration,
  enableTitleLoadingMask = true,
  randomizePhotoOrder,
  useOriginalPhotoAspectRatio = false,
  enable3DCarouselDesktop = true,
  enable3DCarouselMobile = true,
  enableAutoScrollDesktop = false,
  autoScrollSpeedDesktop = DEFAULT_AUTO_SCROLL_SPEED,
  enableAutoScrollMobile = false,
  autoScrollSpeedMobile = DEFAULT_AUTO_SCROLL_SPEED,
  mobileSwipeSensitivity = DEFAULT_MOBILE_SWIPE_SENSITIVITY,
  enableMobileStoryCarousel = true,
  enablePhotoFloating = true,
  enablePhotoHover = true,
  enablePhotoHoverLightening = true,
  enableStoryTitleOnHover = true,
  enableDepthDarkening = false,
  enableDepthOfField = true,
  bokehStrength = DEFAULT_BOKEH_STRENGTH,
  backgroundOverlayOpacity = DEFAULT_BACKGROUND_OVERLAY_OPACITY,
  enableScrollMotionBlur = true,
  enableCarouselEdgeFade = true,
  enableGalleryEntrance = true,
}) {
  // Refs keep mutable values between renders without causing another render.
  const wrapperRef = useRef(null)
  const contentRef = useRef(null)
  const motionRef = useRef({
    scroll: 0,
    scrollStrength: getGalleryScrollStrength(false),
    velocity: 0,
    focusPlane: null,
    clearSelection: null,
    autoScrollPaused: false,
    isDragging: false,
    suppressNextClick: false,
  })
  const updateCycleWidth = useCallback((cycleWidth) => {
    motionRef.current.cycleWidth = cycleWidth
    motionRef.current.resizeGallery?.()
  }, [])
  const { activeStory, filter, selectStory, selectFilter } = useStoryNavigation(stories, initialStorySlug)
  const openingFilterKey = useRef(storyFilterKey(filter))
  const storyOriginRef = useRef(null)
  const openStory = useCallback((story, origin) => {
    if (story) {
      openingFilterKey.current = storyFilterKey(filter)
      storyOriginRef.current = startStoryTransition(motionRef.current, story.slug, origin)
    }
    selectStory(story)
  }, [selectStory, filter])
  const setStoryPresence = useCallback((present, slug) => {
    if (!present && !motionRef.current.mobileStoryExit) motionRef.current.restoreStoryCover?.(motionRef.current.storySlug)
    motionRef.current.storyOpen = present
    motionRef.current.storySlug = present ? slug : null
    if (!present) {
      motionRef.current.storyLeaving = false
      motionRef.current.storyBridgeReady = false
      motionRef.current.mobileStoryExit = false
    }
    motionRef.current.autoScrollPaused = present
    motionRef.current.setGalleryPaused?.(present)
  }, [])
  const setStoryTransition = useCallback((state) => {
    Object.assign(motionRef.current, state)
    if (state.mobileStoryExit) motionRef.current.hideGalleryPhotos?.()
    if (motionRef.current.storyLeaving && !motionRef.current.mobileStoryExit && state.storyBridgeReady === false) {
      motionRef.current.restoreStoryCover?.(motionRef.current.storySlug)
    }
  }, [])
  const images = useMemo(() => stories.map((story) => ({ ...story.cover, story })), [stories])
  const closeStory = useCallback(() => {
    selectStory(null)
  }, [selectStory])
  const reducedMotion = usePrefersReducedMotion()
  const compactViewport = useCompactViewport()
  const appliedFilter = useGalleryFilter(filter, motionRef, wrapperRef, reducedMotion)
  const visibleStories = useMemo(() => stories.filter((story) => matchesStoryFilter(story, appliedFilter)), [stories, appliedFilter])
  const parsedBokehStrength = Number(bokehStrength)
  const resolvedBokehStrength = Number.isFinite(parsedBokehStrength)
    ? THREE.MathUtils.clamp(parsedBokehStrength, 0, MAX_BOKEH_STRENGTH)
    : DEFAULT_BOKEH_STRENGTH
  const parsedBackgroundOverlayOpacity = Number(backgroundOverlayOpacity)
  const resolvedBackgroundOverlayOpacity = Number.isFinite(parsedBackgroundOverlayOpacity)
    ? THREE.MathUtils.clamp(parsedBackgroundOverlayOpacity, 0, 1)
    : DEFAULT_BACKGROUND_OVERLAY_OPACITY
  const enableAutoScroll = compactViewport ? enableAutoScrollMobile : enableAutoScrollDesktop
  const parsedSwipeSensitivity = Number(mobileSwipeSensitivity)
  const resolvedSwipeSensitivity = Number.isFinite(parsedSwipeSensitivity) && parsedSwipeSensitivity > 0
    ? THREE.MathUtils.clamp(parsedSwipeSensitivity, MIN_MOBILE_SWIPE_SENSITIVITY, MAX_MOBILE_SWIPE_SENSITIVITY)
    : DEFAULT_MOBILE_SWIPE_SENSITIVITY
  const parsedAutoScrollSpeed = Number(compactViewport ? autoScrollSpeedMobile : autoScrollSpeedDesktop)
  const resolvedAutoScrollSpeed = Number.isFinite(parsedAutoScrollSpeed)
    ? THREE.MathUtils.clamp(
      parsedAutoScrollSpeed,
      MIN_AUTO_SCROLL_SPEED,
      MAX_AUTO_SCROLL_SPEED,
    )
    : DEFAULT_AUTO_SCROLL_SPEED
  const [preloadProgress, setPreloadProgress] = useState(0)
  const [preloadFailsafeReached, setPreloadFailsafeReached] = useState(reducedMotion)
  const [preloadVisualComplete, setPreloadVisualComplete] = useState(reducedMotion)
  const [introTextComplete, setIntroTextComplete] = useState(reducedMotion)
  const visiblePreloadProgress = reducedMotion || preloadFailsafeReached
    ? 1
    : THREE.MathUtils.clamp(preloadProgress, 0, 1)
  // Reveal decoded photographs only after both the text animation and the
  // visible preload fill finish. Stalled requests still release via failsafe.
  const photosCanReveal = reducedMotion
    || (introTextComplete && preloadVisualComplete)

  useEffect(() => {
    if (reducedMotion) {
      setIntroTextComplete(true)
      return undefined
    }

    setIntroTextComplete(false)
    const introTimer = window.setTimeout(
      () => setIntroTextComplete(true),
      introDuration,
    )

    return () => window.clearTimeout(introTimer)
  }, [introDuration, reducedMotion])

  useEffect(() => {
    if (reducedMotion) {
      setPreloadVisualComplete(true)
      return undefined
    }

    if (visiblePreloadProgress < 1) {
      setPreloadVisualComplete(false)
      return undefined
    }

    if (!enableTitleLoadingMask) {
      setPreloadVisualComplete(true)
      return undefined
    }

    // Match the clip-path transition in styles.css so the photographs begin
    // fading in on the same frame that the progress fill reaches its end.
    const completionTimer = window.setTimeout(
      () => setPreloadVisualComplete(true),
      PRELOAD_PROGRESS_TRANSITION_MS,
    )

    return () => window.clearTimeout(completionTimer)
  }, [enableTitleLoadingMask, reducedMotion, visiblePreloadProgress])

  useEffect(() => {
    if (reducedMotion) {
      setPreloadFailsafeReached(true)
      return undefined
    }

    setPreloadFailsafeReached(false)
    const failsafeTimer = window.setTimeout(
      () => setPreloadFailsafeReached(true),
      introDuration + PRELOAD_INDICATOR_FAILSAFE_MS,
    )

    return () => window.clearTimeout(failsafeTimer)
  }, [introDuration, reducedMotion])

  useEffect(() => {
    if (!enableTitleLoadingMask) return
    // Astro owns the semantic H1. React only updates its black preload mask.
    document.querySelector('.brand-signature[data-title]')?.style.setProperty(
      '--preload-remainder',
      `${(1 - visiblePreloadProgress) * 100}%`,
    )
  }, [enableTitleLoadingMask, visiblePreloadProgress])

  useEffect(() => () => {
    document.querySelector('.brand-signature[data-title]')
      ?.style.removeProperty('--preload-remainder')
  }, [])

  useEffect(() => {
    // The client-only Astro island can hydrate before its fixed-position layers
    // have final bounds. A one-time resize after two paints makes R3F and Lenis
    // read those bounds immediately instead of waiting for a real window resize.
    let measurementRafId = 0
    const layoutRafId = window.requestAnimationFrame(() => {
      measurementRafId = window.requestAnimationFrame(() => {
        window.dispatchEvent(new Event('resize'))
      })
    })

    return () => {
      window.cancelAnimationFrame(layoutRafId)
      window.cancelAnimationFrame(measurementRafId)
    }
  }, [])

  useEffect(() => {
    const wrapper = wrapperRef.current
    const content = contentRef.current
    if (!wrapper || !content) return undefined

    const scrollStrength = getGalleryScrollStrength(compactViewport)
    const directTouch = createDirectTouch()
    motionRef.current.scrollStrength = scrollStrength
    const sizeScrollContent = () => {
      const cycleWidth = motionRef.current.cycleWidth ?? 1
      content.style.width = `${wrapper.clientWidth + Math.ceil(cycleWidth / scrollStrength)}px`
    }
    sizeScrollContent()

    // Lenis turns wheel and touch input into smooth, horizontal, infinite scroll.
    const lenis = new Lenis({
      wrapper,
      content,
      // Resize through our observer so Lenis resets retain the camera position.
      autoResize: false,
      orientation: 'horizontal',
      gestureOrientation: compactViewport ? 'horizontal' : 'both',
      smoothWheel: !reducedMotion,
      syncTouch: !reducedMotion,
      infinite: true,
      lerp: reducedMotion ? 1 : SMOOTH_SCROLL_LERP,
      // Lenis's lerp completes at whole-pixel precision, snapping tiny trackpad
      // deltas to their targets. Timed easing preserves fractional movement.
      duration: reducedMotion ? 0 : 1.2,
      easing: (progress) => 1 - Math.pow(1 - progress, 3),
      // Keep phone drags deliberate, then let release momentum settle slowly.
      // Touch inertia uses syncTouchLerp rather than the wheel's lerp above.
      ...(compactViewport ? { syncTouch: false, touchMultiplier: 1, duration: undefined, easing: undefined } : {
        touchMultiplier: 1,
        syncTouchLerp: 0.075,
        touchInertiaExponent: 1.7,
      }),
      wheelMultiplier: 0.25,
      // Mobile finger movement is handled directly in screen space below.
      virtualScroll: ({ event }) => !(compactViewport && event.type.includes('touch')),
    })
    motionRef.current.resizeGallery = () => {
      const previousScroll = lenis.animatedScroll
      sizeScrollContent()
      lenis.resize()
      autoScrollOffset += previousScroll - lenis.animatedScroll
      updateMotion()
    }
    const wrapperResizeObserver = new ResizeObserver(() => motionRef.current.resizeGallery?.())
    wrapperResizeObserver.observe(wrapper)

    motionRef.current.setGalleryPaused = (paused) => {
      if (paused) {
        directTouch.cancel()
        motionRef.current.directTouchActive = false
      }
      const previousScroll = lenis.animatedScroll
      paused ? lenis.stop() : lenis.start()
      autoScrollOffset += previousScroll - lenis.animatedScroll
      updateMotion()
    }
    if (motionRef.current.storyOpen) lenis.stop()

    // Give manual input priority, then resume auto-scroll after its momentum
    // has settled. These events do not run for programmatic camera centering.
    let autoScrollResumeAt = 0
    let pointerScrollFactor = 1
    let suppressClickTimer = 0
    const dragState = {
      pointerId: null,
      startX: 0,
      lastX: 0,
      lastTime: 0,
      velocity: 0,
      dragged: false,
    }
    const handleManualScroll = () => {
      motionRef.current.clearSelection?.()
      autoScrollResumeAt = performance.now() + AUTO_SCROLL_MANUAL_PAUSE_MS
    }
    const handleTouchStart = (event) => {
      if (!compactViewport || lenis.isStopped || lenis.isLocked) return
      if (event.touches.length !== 1) { handleTouchCancel(); return }
      const scroll = motionRef.current.scroll
      // Stop any camera-centering animation or old throw without reading the
      // rounded DOM position back into the visible camera coordinate.
      lenis.scrollTo(lenis.animatedScroll, { immediate: true })
      autoScrollOffset = scroll - lenis.animatedScroll
      autoScrollVelocity = 0
      const scale = getGalleryScreenScale(
        motionRef.current.viewportHeight || window.innerHeight,
        motionRef.current.cameraZ ?? CAMERA_Z,
        motionRef.current.touchPlaneZ ?? GALLERY_FOREGROUND_Z,
      )
      directTouch.start(event.touches[0].clientX, event.timeStamp, scroll, scale)
      // Preserve this through touchend and its synthesized click. The next
      // touchstart resets it, so a deliberate second tap can select a photo.
      motionRef.current.stopOnlyTap = directTouch.interruptedMomentum
      motionRef.current.directTouchActive = true
      autoScrollResumeAt = performance.now() + AUTO_SCROLL_MANUAL_PAUSE_MS
      updateMotion()
    }
    const handleTouchMove = (event) => {
      if (!directTouch.active) return
      if (event.touches.length !== 1) { handleTouchCancel(); return }
      if (event.cancelable) event.preventDefault()
      const scroll = directTouch.move(event.touches[0].clientX, event.timeStamp)
      autoScrollOffset = scroll - lenis.animatedScroll
      if (directTouch.distance > 0) motionRef.current.tapPreviewKey = null
      if (directTouch.distance > DRAG_ACTIVATION_DISTANCE) {
        motionRef.current.isDragging = true
        motionRef.current.suppressNextClick = true
      }
      updateMotion()
    }
    const handleTouchEnd = (event) => {
      if (!directTouch.active) return
      const stoppingTap = motionRef.current.stopOnlyTap && directTouch.distance <= DRAG_ACTIVATION_DISTANCE
      directTouch.end(event.timeStamp, reducedMotion || stoppingTap)
      finishTouch()
    }
    const handleTouchCancel = () => {
      if (!compactViewport) return
      directTouch.cancel()
      finishTouch()
    }
    const finishTouch = () => {
      motionRef.current.directTouchActive = false
      motionRef.current.touchPlaneZ = null
      motionRef.current.isDragging = false
      window.clearTimeout(suppressClickTimer)
      suppressClickTimer = window.setTimeout(() => { motionRef.current.suppressNextClick = false }, 0)
      autoScrollResumeAt = performance.now() + AUTO_SCROLL_MANUAL_PAUSE_MS
    }
    const handlePointerMove = (event) => {
      if (event.pointerType && event.pointerType !== 'mouse') return
      if (window.innerWidth <= 0) return

      const normalizedX = THREE.MathUtils.clamp(
        (event.clientX / window.innerWidth) * 2 - 1,
        -1,
        1,
      )
      const distanceFromCenter = Math.abs(normalizedX)

      if (distanceFromCenter <= AUTO_SCROLL_POINTER_DEAD_ZONE) {
        pointerScrollFactor = 0
        return
      }

      // A square-root curve makes low CMS speeds perceptible soon after the
      // pointer leaves center while still reaching the configured edge speed.
      const scaledDistance = (
        (distanceFromCenter - AUTO_SCROLL_POINTER_DEAD_ZONE)
        / (1 - AUTO_SCROLL_POINTER_DEAD_ZONE)
      )
      pointerScrollFactor = Math.sign(normalizedX) * Math.sqrt(scaledDistance)
    }
    const handlePointerLeave = () => {
      pointerScrollFactor = 0
    }
    const handleDragStart = (event) => {
      if (
        event.pointerType === 'touch'
        || event.isPrimary === false
        || event.button !== 0
      ) return

      dragState.pointerId = event.pointerId
      motionRef.current.stopOnlyTap = false
      dragState.startX = event.clientX
      dragState.lastX = event.clientX
      dragState.lastTime = event.timeStamp
      dragState.velocity = 0
      dragState.dragged = false
      autoScrollResumeAt = performance.now() + AUTO_SCROLL_MANUAL_PAUSE_MS

      // Begin the grab from the exact rendered position, without inheriting a
      // stale manual-scroll target from an earlier wheel or throw animation.
      const previousScroll = lenis.animatedScroll
      lenis.scrollTo(lenis.scroll, { immediate: true })
      autoScrollOffset += previousScroll - lenis.animatedScroll
      updateMotion()
    }
    const handleDragMove = (event) => {
      if (event.pointerId !== dragState.pointerId) return

      const deltaX = event.clientX - dragState.lastX
      const elapsed = Math.max(event.timeStamp - dragState.lastTime, 1)
      const totalDistance = event.clientX - dragState.startX

      dragState.lastX = event.clientX
      dragState.lastTime = event.timeStamp

      if (!dragState.dragged) {
        if (Math.abs(totalDistance) < DRAG_ACTIVATION_DISTANCE) return

        dragState.dragged = true
        motionRef.current.isDragging = true
        motionRef.current.clearSelection?.()
        wrapper.setPointerCapture(event.pointerId)
        wrapper.classList.add('is-dragging')
        document.body.style.cursor = ''
      }

      event.preventDefault()
      const scrollDelta = -deltaX * DRAG_SCROLL_MULTIPLIER
      const instantaneousVelocity = scrollDelta / elapsed
      // Favor recent movement so slowing before release produces less inertia.
      dragState.velocity = THREE.MathUtils.lerp(
        dragState.velocity,
        instantaneousVelocity,
        0.45,
      )
      lenis.scrollTo(lenis.targetScroll + scrollDelta, {
        programmatic: false,
        lerp: 1,
      })
    }
    const finishDrag = (event, allowInertia) => {
      if (event.pointerId !== dragState.pointerId) return

      if (wrapper.hasPointerCapture(event.pointerId)) {
        wrapper.releasePointerCapture(event.pointerId)
      }

      if (dragState.dragged) {
        const releaseDelay = Math.max(event.timeStamp - dragState.lastTime, 0)
        const releaseVelocity = dragState.velocity * Math.exp(-releaseDelay / 90)
        const maximumThrow = wrapper.clientWidth * DRAG_MAX_THROW_VIEWPORTS
        const throwDistance = THREE.MathUtils.clamp(
          releaseVelocity * DRAG_INERTIA_DURATION_MS,
          -maximumThrow,
          maximumThrow,
        )

        if (allowInertia && !reducedMotion && Math.abs(throwDistance) > 1) {
          lenis.scrollTo(lenis.targetScroll + throwDistance, {
            programmatic: false,
            lerp: SMOOTH_SCROLL_LERP,
          })
        }

        // Native click follows pointerup in the same task. Clear this flag on
        // the next task so the drag cannot accidentally select a photograph.
        motionRef.current.suppressNextClick = true
        window.clearTimeout(suppressClickTimer)
        suppressClickTimer = window.setTimeout(() => {
          motionRef.current.suppressNextClick = false
        }, 0)
      }

      autoScrollResumeAt = performance.now() + AUTO_SCROLL_MANUAL_PAUSE_MS
      dragState.pointerId = null
      dragState.dragged = false
      dragState.velocity = 0
      motionRef.current.isDragging = false
      wrapper.classList.remove('is-dragging')
    }
    const handleDragEnd = (event) => finishDrag(event, true)
    const handleDragCancel = (event) => finishDrag(event, false)
    wrapper.addEventListener('wheel', handleManualScroll, { passive: true })
    wrapper.addEventListener('touchstart', handleTouchStart, { passive: true })
    wrapper.addEventListener('touchmove', handleTouchMove, { passive: false })
    wrapper.addEventListener('touchend', handleTouchEnd, { passive: true })
    wrapper.addEventListener('touchcancel', handleTouchCancel, { passive: true })
    wrapper.addEventListener('pointerdown', handleDragStart)
    wrapper.addEventListener('pointermove', handleDragMove)
    wrapper.addEventListener('pointerup', handleDragEnd)
    wrapper.addEventListener('pointercancel', handleDragCancel)
    window.addEventListener('pointermove', handlePointerMove, { passive: true })
    document.documentElement.addEventListener('mouseleave', handlePointerLeave, { passive: true })

    let autoScrollOffset = 0
    let autoScrollVelocity = 0
    const updateMotion = () => {
      // Keep automatic camera travel separate from Lenis's manual momentum.
      // Combining them here avoids resetting Lenis's animation every frame.
      // Use the fractional, unwrapped value so DOM pixel rounding and Lenis's
      // scroll limit cannot affect camera speed or the gallery's loop seam.
      const manualScroll = Number.isFinite(lenis.animatedScroll) ? lenis.animatedScroll : 0
      const manualVelocity = Number.isFinite(lenis.velocity) ? lenis.velocity : 0
      motionRef.current.scroll = manualScroll + autoScrollOffset
      motionRef.current.velocity = manualVelocity + autoScrollVelocity
    }

    motionRef.current.resetGallery = () => {
      directTouch.cancel()
      motionRef.current.directTouchActive = false
      autoScrollOffset = 0
      autoScrollVelocity = 0
      lenis.scrollTo(0, { immediate: true, force: true })
      updateMotion()
    }
    motionRef.current.focusPlane = (worldX, cycleWidth, { pauseAutoScroll = true, onComplete } = {}) => {
      directTouch.cancel()
      motionRef.current.directTouchActive = false
      // Convert a photograph's 3D x position into the matching scroll position.
      if (pauseAutoScroll) motionRef.current.autoScrollPaused = true
      const targetScroll = getGalleryFocusScroll(
        lenis.animatedScroll + autoScrollOffset, worldX, cycleWidth, scrollStrength,
      ) - autoScrollOffset
      lenis.scrollTo(targetScroll, {
        programmatic: false,
        duration: reducedMotion ? 0 : 0.5,
        immediate: reducedMotion,
        easing: (progress) => 1 - Math.pow(1 - progress, 4),
        onComplete,
      })
    }

    lenis.on('scroll', updateMotion)

    // Refresh viewport-relative scroll dimensions after Astro finishes laying
    // out the hydrated island, matching the recalculation a resize would cause.
    const layoutSyncFrame = requestAnimationFrame(() => {
      motionRef.current.resizeGallery?.()
    })

    // requestAnimationFrame asks the browser to update just before each repaint.
    let rafId = 0
    let previousFrameTime = null
    const raf = (time) => {
      const deltaSeconds = previousFrameTime === null
        ? 0
        : Math.min((time - previousFrameTime) / 1000, 0.05)
      previousFrameTime = time
      if (directTouch.active || directTouch.momentum) {
        const previousScroll = motionRef.current.scroll
        autoScrollOffset = directTouch.advance(time) - lenis.animatedScroll
        autoScrollVelocity = directTouch.active ? 0 : directTouch.scroll - previousScroll
      }

      if (
        enableAutoScroll
        && !directTouch.active && !directTouch.momentum
        && !motionRef.current.tapPreviewKey
        && !reducedMotion
        && !motionRef.current.autoScrollPaused
        && dragState.pointerId === null
        && (!compactViewport || (!lenis.isTouching && !lenis.isScrolling))
        && time >= autoScrollResumeAt
        && lenis.limit > 0
      ) {
        // Apply the time-based pointer velocity directly to the camera's scroll
        // coordinate. Lenis remains free to finish manual momentum smoothly.
        const autoScrollDelta = resolvedAutoScrollSpeed
          * pointerScrollFactor
          * deltaSeconds
        autoScrollOffset += autoScrollDelta
        autoScrollVelocity = autoScrollDelta
      } else if (!directTouch.active && !directTouch.momentum) {
        autoScrollVelocity = 0
      }

      lenis.raf(time)
      updateMotion()
      rafId = requestAnimationFrame(raf)
    }

    rafId = requestAnimationFrame(raf)

    // Stop animation work if this page is ever removed from the screen.
    return () => {
      cancelAnimationFrame(rafId)
      cancelAnimationFrame(layoutSyncFrame)
      wrapperResizeObserver.disconnect()
      wrapper.removeEventListener('wheel', handleManualScroll)
      wrapper.removeEventListener('touchstart', handleTouchStart)
      wrapper.removeEventListener('touchmove', handleTouchMove)
      wrapper.removeEventListener('touchend', handleTouchEnd)
      wrapper.removeEventListener('touchcancel', handleTouchCancel)
      wrapper.removeEventListener('pointerdown', handleDragStart)
      wrapper.removeEventListener('pointermove', handleDragMove)
      wrapper.removeEventListener('pointerup', handleDragEnd)
      wrapper.removeEventListener('pointercancel', handleDragCancel)
      window.removeEventListener('pointermove', handlePointerMove)
      document.documentElement.removeEventListener('mouseleave', handlePointerLeave)
      window.clearTimeout(suppressClickTimer)
      motionRef.current.isDragging = false
      motionRef.current.directTouchActive = false
      motionRef.current.suppressNextClick = false
      motionRef.current.stopOnlyTap = false
      motionRef.current.focusPlane = null
      motionRef.current.resetGallery = null
      motionRef.current.resizeGallery = null
      motionRef.current.setGalleryPaused = null
      lenis.destroy()
    }
  }, [compactViewport, enableAutoScroll, reducedMotion, resolvedAutoScrollSpeed, resolvedSwipeSensitivity])

  return (
    <div className="gallery-runtime">
      <nav className="story-access" aria-label="Stories">
        {visibleStories.map((story) => (
          <a key={story.slug} href={getStoryPath(story.slug) + getFilterSearch(filter)} onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            event.preventDefault()
            motionRef.current.openStory?.(story.slug)
          }}>{story.title}</a>
        ))}
      </nav>
      {filter && (
        <div className="gallery-filter" role="status">
          <span><span className="gallery-filter-field">{filter.field}</span> {filter.value}</span>
          <span className="gallery-filter-count">{visibleStories.length} {visibleStories.length === 1 ? 'story' : 'stories'}</span>
          <a href="/" onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            event.preventDefault()
            selectFilter(null)
          }}>All stories</a>
        </div>
      )}
      {visibleStories.length === 0 && <p className="gallery-empty">No stories match this credit.</p>}
      <StoryViewer
        enableMobileStoryCarousel={enableMobileStoryCarousel}
        mobileSwipeSensitivity={resolvedSwipeSensitivity}
        story={activeStory}
        filter={filter}
        onFilter={selectFilter}
        returnToCover={openingFilterKey.current === storyFilterKey(filter)}
        origin={storyOriginRef.current && storyOriginRef.current.slug === activeStory?.slug
          && Math.abs(storyOriginRef.current.scroll - motionRef.current.scroll) < 0.01
          ? storyOriginRef.current : null}
        siteTitle={siteTitle}
        reducedMotion={reducedMotion}
        onClose={closeStory}
        onPresenceChange={setStoryPresence}
        onTransitionChange={setStoryTransition}
      />
      {/* Lenis watches this wrapper and moves through the extra-wide content. */}
      <div className="scroll-wrapper" ref={wrapperRef}>
        <section className="scroll-content" ref={contentRef}>
          <div className="depth-stage">
            <WebGLGallery
              images={images}
              filter={appliedFilter}
              onCycleWidthChange={updateCycleWidth}
              randomizePhotoOrder={randomizePhotoOrder}
              useOriginalPhotoAspectRatio={useOriginalPhotoAspectRatio}
              enable3DCarousel={compactViewport ? enable3DCarouselMobile : enable3DCarouselDesktop}
              motionRef={motionRef}
              onStoryChange={openStory}
              activeStorySlug={activeStory?.slug}
              reducedMotion={reducedMotion}
              enablePhotoFloating={enablePhotoFloating}
              enablePhotoHover={enablePhotoHover}
              enablePhotoHoverLightening={enablePhotoHoverLightening}
              enableStoryTitleOnHover={enableStoryTitleOnHover}
              enableDepthDarkening={enableDepthDarkening}
              enableDepthOfField={enableDepthOfField}
              bokehStrength={resolvedBokehStrength}
              backgroundOverlayOpacity={resolvedBackgroundOverlayOpacity}
              enableScrollMotionBlur={enableScrollMotionBlur}
              enableCarouselEdgeFade={enableCarouselEdgeFade}
              enableGalleryEntrance={enableGalleryEntrance && !initialStorySlug}
              compactViewport={compactViewport}
              photosCanReveal={photosCanReveal}
              onPreloadProgress={setPreloadProgress}
            />
          </div>
        </section>
      </div>
    </div>
  )
}
