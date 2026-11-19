import { getStorySlug } from './storyRoutes.js'

export function preservePortfolioBody(event, stories, swaps, currentDocument) {
  const isPortfolio = (path) => path === '/' || getStorySlug(path, stories) !== null
  if (!isPortfolio(event.from.pathname) || !isPortfolio(event.to.pathname)) return
  // Keep WebGL, the dialog, and their running animations in the live DOM.
  // Astro still owns the URL, history, canonical URL, and sharing metadata.
  // Skipping the native snapshot animation rejects its ready promise. Handle
  // that expected rejection while Astro completes the navigation normally.
  event.viewTransition.ready?.catch(() => {})
  event.viewTransition.skipTransition()
  event.swap = () => {
    swaps.deselectScripts(event.newDocument)
    swaps.swapRootAttributes(event.newDocument)
    swaps.swapHeadElements(event.newDocument)
    // Astro's development loader hydrates client-only islands in a staging
    // iframe. Normally replacing the body removes it. Retaining the body must
    // still release that extra WebGL context after its styles have been copied.
    for (const frame of currentDocument?.body.querySelectorAll(':scope > iframe') ?? []) {
      if (frame.style.display === 'none' && frame.src === event.to.href) frame.remove()
    }
  }
}
