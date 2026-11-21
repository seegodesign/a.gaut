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
