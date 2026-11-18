import { useCallback, useEffect, useState } from 'react'
import { navigate, swapFunctions } from 'astro:transitions/client'
import { getStoryPath, getStorySlug } from '../lib/storyRoutes.js'
import { preservePortfolioBody } from '../lib/storyNavigation.js'

// Astro owns history and document metadata; the persisted island owns the viewer.
export function useStoryNavigation(stories, initialSlug) {
  const [slug, setSlug] = useState(initialSlug)

  useEffect(() => {
    const syncRoute = () => setSlug(getStorySlug(window.location.pathname, stories))
    const keepPortfolioBody = (event) => preservePortfolioBody(event, stories, swapFunctions, document)
    syncRoute()
    document.addEventListener('astro:before-swap', keepPortfolioBody)
    document.addEventListener('astro:page-load', syncRoute)
    return () => {
      document.removeEventListener('astro:before-swap', keepPortfolioBody)
      document.removeEventListener('astro:page-load', syncRoute)
    }
  }, [stories])

  const selectStory = useCallback((story) => {
    const nextSlug = story?.slug ?? null
    const path = getStoryPath(nextSlug)
    setSlug(nextSlug)
    if (window.location.pathname !== path) void navigate(path)
  }, [])

  return [stories.find((story) => story.slug === slug) ?? null, selectStory]
}
