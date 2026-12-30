/** Opens the phone's share sheet, or copies the link where there isn't one. True if it was copied. */
export async function shareLink(path: string, title: string): Promise<boolean> {
  const url = new URL(path, window.location.origin).href
  if (navigator.share) {
    try {
      await navigator.share({ title, url })
      return false
    } catch (e) {
      if ((e as Error).name === 'AbortError') return false // closed without sharing
    }
  }
  await navigator.clipboard.writeText(url)
  return true
}
