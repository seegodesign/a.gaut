import Scene from './components/Scene.jsx'

// App is the top-level React component. More pages or shared UI could be
// added here later; for now, the whole application is the gallery scene.
export default function App({
  stories,
  siteTitle,
  initialStorySlug,
  introDuration,
  enableTitleLoadingMask,
  randomizePhotoOrder,
  enable3DCarouselDesktop,
  enable3DCarouselMobile,
  useOriginalPhotoAspectRatio,
  enableAutoScrollDesktop,
  autoScrollSpeedDesktop,
  enableAutoScrollMobile,
  autoScrollSpeedMobile,
  mobileSwipeSensitivity,
  enableMobileStoryCarousel,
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
}) {
  return (
    <Scene
      stories={stories}
      siteTitle={siteTitle}
      initialStorySlug={initialStorySlug}
      introDuration={introDuration}
      enableTitleLoadingMask={enableTitleLoadingMask}
      randomizePhotoOrder={randomizePhotoOrder}
      enable3DCarouselDesktop={enable3DCarouselDesktop}
      enable3DCarouselMobile={enable3DCarouselMobile}
      useOriginalPhotoAspectRatio={useOriginalPhotoAspectRatio}
      enableAutoScrollDesktop={enableAutoScrollDesktop}
      autoScrollSpeedDesktop={autoScrollSpeedDesktop}
      enableAutoScrollMobile={enableAutoScrollMobile}
      autoScrollSpeedMobile={autoScrollSpeedMobile}
      mobileSwipeSensitivity={mobileSwipeSensitivity}
      enableMobileStoryCarousel={enableMobileStoryCarousel}
      enablePhotoFloating={enablePhotoFloating}
      enablePhotoHover={enablePhotoHover}
      enablePhotoHoverLightening={enablePhotoHoverLightening}
      enableStoryTitleOnHover={enableStoryTitleOnHover}
      enableDepthDarkening={enableDepthDarkening}
      enableDepthOfField={enableDepthOfField}
      bokehStrength={bokehStrength}
      backgroundOverlayOpacity={backgroundOverlayOpacity}
      enableScrollMotionBlur={enableScrollMotionBlur}
      enableCarouselEdgeFade={enableCarouselEdgeFade}
      enableGalleryEntrance={enableGalleryEntrance}
    />
  )
}
