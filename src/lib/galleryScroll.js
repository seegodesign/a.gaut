export const GALLERY_CAMERA_Z = 12
export const GALLERY_FOV = 42
export const GALLERY_FOREGROUND_Z = 0.75

// World units per scroll pixel. Story count changes the loop length only.
export function getGalleryScrollStrength(compactViewport) {
  return compactViewport ? 0.09 : 0.018
}
export function getGalleryCameraX(scroll, cycleWidth, strength) {
  return ((scroll * strength % cycleWidth) + cycleWidth) % cycleWidth
}

export function getGalleryFocusScroll(scroll, worldX, cycleWidth, strength) {
  const currentX = getGalleryCameraX(scroll, cycleWidth, strength)
  const distance = ((worldX - currentX + cycleWidth / 2) % cycleWidth + cycleWidth) % cycleWidth
    - cycleWidth / 2
  return scroll + distance / strength
}

// Convert world movement to visible pixels at the resting foreground plane.
export function getGalleryScreenScale(viewportHeight, cameraZ = GALLERY_CAMERA_Z, planeZ = GALLERY_FOREGROUND_Z) {
  const visibleHeight = 2 * Math.tan(GALLERY_FOV * Math.PI / 360) * (cameraZ - planeZ)
  return viewportHeight / visibleHeight * getGalleryScrollStrength(true)
}
