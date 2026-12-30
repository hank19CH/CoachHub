/**
 * Coach demo videos are pasted links. Pure functions (unit tested): what the link is and how to play it.
 * YouTube and Vimeo play in an embedded player, video files play directly, anything else
 * (Instagram, Google Drive, …) opens in a new tab.
 */
export type VideoSource =
  | { kind: 'embed'; src: string }
  | { kind: 'file'; src: string }
  | { kind: 'link'; src: string }

/** A pasted link as a full https URL, or null when it isn't a web link (never javascript:, data:, …). */
export function normalizeVideoUrl(text: string | null | undefined): string | null {
  const t = (text ?? '').trim()
  if (!t || /\s/.test(t)) return null
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(t) ? t : `https://${t}`)
    return /^https?:$/.test(url.protocol) && url.hostname.includes('.') ? url.href : null
  } catch {
    return null
  }
}

/** "90", "90s", "1m30s" → 90 */
function startSeconds(t: string | null): number {
  const m = t?.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/)
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0
}

export function videoSource(text: string | null | undefined): VideoSource | null {
  const href = normalizeVideoUrl(text)
  if (!href) return null
  const url = new URL(href)
  const host = url.hostname.replace(/^(www|m|music)\./, '')
  const path = url.pathname.split('/').filter(Boolean)

  if (host === 'youtu.be' || host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const id = host === 'youtu.be' ? path[0]
      : ['shorts', 'embed', 'live', 'v'].includes(path[0] ?? '') ? path[1]
      : url.searchParams.get('v')
    if (id && /^[\w-]{11}$/.test(id)) {
      const start = startSeconds(url.searchParams.get('t') ?? url.searchParams.get('start'))
      return { kind: 'embed', src: `https://www.youtube-nocookie.com/embed/${id}?playsinline=1&rel=0${start ? `&start=${start}` : ''}` }
    }
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const i = path.findIndex(p => /^\d+$/.test(p))
    if (i >= 0) {
      // Unlisted videos carry a key: vimeo.com/123/abc123 or ?h=abc123
      const key = url.searchParams.get('h') ?? (/^[a-z\d]+$/i.test(path[i + 1] ?? '') ? path[i + 1] : null)
      return { kind: 'embed', src: `https://player.vimeo.com/video/${path[i]}${key ? `?h=${key}` : ''}` }
    }
  }
  if (/\.(mp4|m4v|mov|webm)$/i.test(url.pathname)) return { kind: 'file', src: href }
  return { kind: 'link', src: href }
}
