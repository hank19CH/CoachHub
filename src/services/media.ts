import { supabase } from '@/lib/supabase'

// Photos and videos in posts and chats are private files (migration 20270107). The database keeps
// each file's plain address; these swap it for a signed link, which storage only gives to someone
// who can see the post or chat.

const LIFETIME_SECONDS = 24 * 60 * 60
const STORED = /\/storage\/v1\/object\/public\/(post-media|message-attachments)\/(.+)$/

// Reusing a link lets the browser reuse the file it already downloaded
const signed = new Map<string, { url: string; until: number }>()

/** Which private file an address points to, or null for anything else (such as an avatar). */
export function privateFile(url: string): { bucket: string; path: string } | null {
  const match = url.match(STORED)
  return match ? { bucket: match[1]!, path: decodeURIComponent(match[2]!) } : null
}

/** Signs many addresses in one request per bucket. An address that can't be opened comes back as null. */
export async function signFiles(urls: (string | null | undefined)[]): Promise<Map<string, string | null>> {
  const result = new Map<string, string | null>()
  const wanted = new Map<string, Map<string, string>>() // bucket → path → stored address
  for (const url of urls) {
    if (!url || result.has(url)) continue
    const file = privateFile(url)
    const known = signed.get(url)
    if (!file) result.set(url, url)
    else if (known && known.until > Date.now()) result.set(url, known.url)
    else {
      result.set(url, null)
      if (!wanted.has(file.bucket)) wanted.set(file.bucket, new Map())
      wanted.get(file.bucket)!.set(file.path, url)
    }
  }

  await Promise.all([...wanted].map(async ([bucket, paths]) => {
    const { data, error } = await supabase.storage.from(bucket).createSignedUrls([...paths.keys()], LIFETIME_SECONDS)
    if (error) {
      console.error('Error opening files:', error)
      return
    }
    for (const file of data) {
      const url = file.path && paths.get(file.path)
      if (!url || !file.signedUrl) continue
      result.set(url, file.signedUrl)
      signed.set(url, { url: file.signedUrl, until: Date.now() + (LIFETIME_SECONDS * 1000) / 2 })
    }
  }))
  return result
}

export async function signFile(url: string): Promise<string | null> {
  return (await signFiles([url])).get(url) ?? null
}
