import { useCallback, useEffect, useState } from 'react'
import { navigate, swapFunctions } from 'astro:transitions/client'
import { getStoryPath, getStorySlug } from '../lib/storyRoutes.js'
import { getFilterSearch, readStoryFilter } from '../lib/storyFilters.js'
import { preservePortfolioBody } from '../lib/storyNavigation.js'

// Astro owns history and metadata; the URL also preserves the filtered index
// while a story is open, so Index, refresh, and Back/Forward retain its context.
export function useStoryNavigation(stories, initialSlug) {
  const [route, setRoute] = useState(() => ({
    slug: initialSlug,
    filter: typeof window === 'undefined' ? null : readStoryFilter(window.location.search),
  }))
  useEffect(() => {
    const syncRoute = () => setRoute({
      slug: getStorySlug(window.location.pathname, stories),
      filter: readStoryFilter(window.location.search),
    })
    const keepPortfolioBody = (event) => preservePortfolioBody(event, stories, swapFunctions, document)
    syncRoute()
    document.addEventListener('astro:before-swap', keepPortfolioBody)
    document.addEventListener('astro:page-load', syncRoute)
    return () => {
      document.removeEventListener('astro:before-swap', keepPortfolioBody)
      document.removeEventListener('astro:page-load', syncRoute)
    }
  }, [stories])

  const changeRoute = useCallback((next) => {
    const path = getStoryPath(next.slug) + getFilterSearch(next.filter)
    setRoute(next)
    if (window.location.pathname + window.location.search !== path) void navigate(path)
  }, [])
  const selectStory = useCallback((story) => changeRoute({ slug: story?.slug ?? null, filter: route.filter }), [changeRoute, route.filter])
  const selectFilter = useCallback((filter) => changeRoute({ slug: null, filter }), [changeRoute])

  return {
    activeStory: stories.find((story) => story.slug === route.slug) ?? null,
    filter: route.filter,
    selectStory,
    selectFilter,
  }
}
