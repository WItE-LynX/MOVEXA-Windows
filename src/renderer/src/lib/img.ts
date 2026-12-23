import { b64urlEncode } from '@shared/util'

/** Builds an image URL served through the main-process `movexa-img://` cache proxy. */
export function imgUrl(url?: string, referer?: string): string {
  if (!url) return ''
  if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('movexa-img:')) return url
  if (!/^https?:\/\//i.test(url)) return ''
  const base = `movexa-img://get?u=${b64urlEncode(url)}`
  return referer ? `${base}&r=${b64urlEncode(referer)}` : base
}

/** Derives a usable Referer header value from a provider's domain metadata. */
export function providerReferer(domain?: string): string | undefined {
  const d = (domain || '').trim()
  if (!d) return undefined
  if (/^https?:\/\//i.test(d)) {
    try {
      const u = new URL(d)
      return `${u.origin}/`
    } catch {
      return undefined
    }
  }
  if (d.includes(' ') || d.includes('/')) return undefined
  return `https://${d.replace(/^\/+/, '')}/`
}
