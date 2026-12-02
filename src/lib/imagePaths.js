const optimizableUploadPattern = /\.(?:avif|jpe?g|png|tiff?|webp)$/i

// CMS content keeps its original `/uploads/...` path. Public-facing images call
// this helper to use the AVIF mirror generated before Astro starts building.
export function getOptimizedUploadPath(sourcePath) {
  if (
    typeof sourcePath !== 'string'
    || !sourcePath.startsWith('/uploads/')
    || !optimizableUploadPattern.test(sourcePath)
  ) {
    return sourcePath
  }

  return `/optimized${sourcePath}.avif`
}

export function getThumbnailUploadPath(sourcePath) {
  const optimized = getOptimizedUploadPath(sourcePath)
  return optimized === sourcePath ? sourcePath : optimized.replace(/\.avif$/, '.thumb.avif')
}
