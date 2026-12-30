import { supabase } from '@/lib/supabase'
import { signFiles } from '@/services/media'
import type { PostWithAuthor } from '@/types/database'

// Every screen that shows posts loads them here. The database decides who can see which post.

export type FeedPost = PostWithAuthor & { is_liked: boolean }

const POST = '*, author:profiles!author_id(*), media:post_media(*)'
export const PAGE_SIZE = 20

/** Opens the photos and videos, and marks what the signed-in person has liked. */
async function complete(rows: any[]): Promise<FeedPost[]> {
  if (!rows.length) return []
  const { data: { session } } = await supabase.auth.getSession()
  const [files, liked] = await Promise.all([
    signFiles(rows.flatMap(p => (p.media ?? []).map((m: any) => m.url))),
    session
      ? supabase.from('likes').select('post_id').eq('user_id', session.user.id).in('post_id', rows.map(p => p.id))
      : null,
  ])
  const likedIds = new Set(((liked?.data ?? []) as { post_id: string }[]).map(l => l.post_id))
  return rows
    .filter(p => p.author)
    .map(p => ({
      ...p,
      media: (p.media ?? []).map((m: any) => ({ ...m, url: m.url ? files.get(m.url) ?? null : null })),
      is_liked: likedIds.has(p.id),
    }))
}

export interface Page {
  posts: FeedPost[]
  /** How far to skip for the next page, or null at the end */
  next: number | null
}

/** Public posts, ranked by recency, interests, follows and activity (rank_posts in the database). */
async function ranked(skip: number, size: number, onlyNewPeople: boolean): Promise<Page> {
  const { data, error } = await (supabase as any).rpc('rank_posts', { page_size: size, skip, only_new_people: onlyNewPeople })
  if (error) throw new Error(error.message)
  const ids = ((data ?? []) as { id: string }[]).map(r => r.id)
  if (!ids.length) return { posts: [], next: null }

  const { data: rows, error: rowsError } = await supabase.from('posts').select(POST).in('id', ids)
  if (rowsError) throw new Error(rowsError.message)
  const place = new Map(ids.map((id, i) => [id, i]))
  const sorted = [...(rows as any[])].sort((a, b) => place.get(a.id)! - place.get(b.id)!)
  return { posts: await complete(sorted), next: ids.length < size ? null : skip + size }
}

export const getForYou = (skip = 0) => ranked(skip, PAGE_SIZE, false)

/** Posts from people you don't follow yet. */
export const getPostsToDiscover = async () => (await ranked(0, 12, true)).posts

/** Posts by the people you follow and you, newest first. */
export async function getFollowing(userId: string, skip = 0): Promise<Page> {
  const { data: follows, error: followsError } = await supabase
    .from('follows').select('following_id').eq('follower_id', userId).eq('status', 'active')
  if (followsError) throw new Error(followsError.message)

  const { data, error } = await supabase
    .from('posts').select(POST)
    .in('author_id', [userId, ...((follows ?? []) as { following_id: string }[]).map(f => f.following_id)])
    .in('visibility', ['public', 'followers'])
    .order('created_at', { ascending: false })
    .range(skip, skip + PAGE_SIZE - 1)
  if (error) throw new Error(error.message)
  return { posts: await complete(data ?? []), next: (data?.length ?? 0) < PAGE_SIZE ? null : skip + PAGE_SIZE }
}

/** One person's posts, as far as the viewer may see them. */
export async function getPostsBy(authorId: string): Promise<FeedPost[]> {
  const { data, error } = await supabase
    .from('posts').select(POST).eq('author_id', authorId)
    .order('created_at', { ascending: false }).limit(20)
  if (error) throw new Error(error.message)
  return complete(data ?? [])
}

export async function getPost(postId: string): Promise<FeedPost | null> {
  const { data, error } = await supabase.from('posts').select(POST).eq('id', postId).maybeSingle()
  if (error) throw new Error(error.message)
  return data ? (await complete([data]))[0] ?? null : null
}
