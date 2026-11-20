// decode() can reject even when the browser has a usable image (for example
// while a document transition is in progress). Loading is the fallback; a
// genuinely broken image must still reach the viewer's retry state.
export async function imageReady(image) {
  if (!image.complete) {
    await new Promise((resolve, reject) => {
      const cleanup = () => {
        image.removeEventListener('load', loaded)
        image.removeEventListener('error', failed)
      }
      const loaded = () => { cleanup(); resolve() }
      const failed = () => { cleanup(); reject(new Error('Photograph unavailable')) }
      image.addEventListener('load', loaded, { once: true })
      image.addEventListener('error', failed, { once: true })
    })
  }
  if (!image.naturalWidth) throw new Error('Photograph unavailable')
  try {
    await image.decode()
  } catch (error) {
    if (!image.complete || !image.naturalWidth) throw error
  }
}
