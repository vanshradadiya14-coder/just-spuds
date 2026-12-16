import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

const SITE_URL = 'https://www.justspuds.uk'

interface DocumentMetaProps {
  title?: string
  description?: string
  /** Default: this page's own address, without ?query or #hash. */
  canonicalUrl?: string
  /** Keep this page out of search results (not-found pages). */
  noindex?: boolean
}

export function useDocumentMeta({
  title,
  description,
  canonicalUrl,
  noindex = false,
}: DocumentMetaProps) {
  const { pathname } = useLocation()
  const pageUrl = canonicalUrl || SITE_URL + (pathname.replace(/\/+$/, '') || '/')

  useEffect(() => {
    // 1. Document Title
    const baseTitle = 'Just Spuds (JustSpuds) | Fresh British Jacket Potatoes, Aylesbury'
    document.title = title ? `${title} | Just Spuds (JustSpuds) Aylesbury` : baseTitle

    // 2. Meta Description
    const defaultDescription =
      'Just Spuds (JustSpuds) Aylesbury — Hot British jacket potatoes with King Edward spuds, gourmet fillings, baguettes, and paninis baked fresh daily in Market Square, Aylesbury. Order online for pickup or delivery.'
    const metaDesc = document.querySelector('meta[name="description"]')
    if (metaDesc) {
      metaDesc.setAttribute('content', description || defaultDescription)
    }

    // 3. OpenGraph Title & Description
    const ogTitle = document.querySelector('meta[property="og:title"]')
    if (ogTitle) {
      ogTitle.setAttribute('content', title ? `${title} | Just Spuds` : baseTitle)
    }

    const ogDesc = document.querySelector('meta[property="og:description"]')
    if (ogDesc) {
      ogDesc.setAttribute('content', description || defaultDescription)
    }

    // 4. Canonical URL: every page names itself, or search engines drop all but the home page.
    let linkCanonical = document.querySelector('link[rel="canonical"]')
    if (!linkCanonical) {
      linkCanonical = document.createElement('link')
      linkCanonical.setAttribute('rel', 'canonical')
      document.head.appendChild(linkCanonical)
    }
    linkCanonical.setAttribute('href', pageUrl)
    document.querySelector('meta[property="og:url"]')?.setAttribute('content', pageUrl)
  }, [title, description, pageUrl])

  // 5. "Page not found" answers with a normal 200, so tell search engines here.
  useEffect(() => {
    if (!noindex) return
    const tag = document.createElement('meta')
    tag.setAttribute('name', 'robots')
    tag.setAttribute('content', 'noindex')
    document.head.appendChild(tag)
    return () => tag.remove()
  }, [noindex])
}
