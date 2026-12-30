import { supabase } from '@/lib/supabase'
import type { Database } from '@/types/database'

type Post = Database['public']['Tables']['posts']['Row']
type PostInsert = Database['public']['Tables']['posts']['Insert']
type PostMediaInsert = Database['public']['Tables']['post_media']['Insert']

export interface WorkoutPostData {
  completionId: string
  caption: string
  visibility: 'public' | 'followers' | 'private'
  sharedExerciseIds: string[]
  shareSettings: {
    show_duration: boolean
    show_rpe: boolean
    show_workout_name: boolean
    show_exercise_details: boolean
    highlight_pbs_only: boolean
  }
}

export interface UploadedMedia {
  file: File
  url: string
  type: 'image' | 'video'
}

/**
 * Upload media file to Supabase Storage
 */
export async function uploadPostMedia(
  file: File,
  userId: string,
  postId: string
): Promise<string | null> {
  try {
    const fileExt = file.name.split('.').pop()
    const fileName = `${userId}/${postId}/${crypto.randomUUID()}.${fileExt}`

    const { data, error } = await supabase.storage
      .from('post-media')
      .upload(fileName, file, {
        cacheControl: '3600',
        upsert: false,
      })

    if (error) {
      console.error('Error uploading media:', error)
      return null
    }

    const {
      data: { publicUrl },
    } = supabase.storage.from('post-media').getPublicUrl(data.path)

    return publicUrl
  } catch (error) {
    console.error('Error in uploadPostMedia:', error)
    return null
  }
}

/**
 * Create workout post with media
 */
export async function createWorkoutPost(
  postData: WorkoutPostData,
  mediaFiles: UploadedMedia[]
): Promise<Post | null> {
  try {
    // Step 1: Update workout_completions with sharing metadata
    const { error: updateError } = await supabase
      .from('workout_completions')
      .update({
        caption: postData.caption,
        shared_exercise_ids: postData.sharedExerciseIds,
        share_settings: postData.shareSettings,
      })
      .eq('id', postData.completionId)

    if (updateError) {
      console.error('Error updating workout_completions:', updateError)
      return null
    }

    // Step 2: Get athlete_id from workout_completions
    const { data: completion, error: completionError } = await supabase
      .from('workout_completions')
      .select('athlete_id')
      .eq('id', postData.completionId)
      .single()

    if (completionError || !completion) {
      console.error('Error fetching completion:', completionError)
      return null
    }

    // Step 3: Create post record
    const postInsert: PostInsert = {
      author_id: completion.athlete_id,
      content: postData.caption,
      post_type: 'workout',
      workout_completion_id: postData.completionId,
      visibility: postData.visibility,
      is_pinned: false,
      likes_count: 0,
      comments_count: 0,
    }

    const { data: post, error: postError } = await supabase
      .from('posts')
      .insert(postInsert)
      .select()
      .single()

    if (postError || !post) {
      console.error('Error creating post:', postError)
      return null
    }

    // Step 4: Create post_media records for uploaded files
    if (mediaFiles.length > 0) {
      const mediaInserts: PostMediaInsert[] = mediaFiles.map((media, index) => ({
        post_id: post.id,
        media_type: media.type,
        url: media.url,
        display_order: index,
        alt_text: `Workout media ${index + 1}`,
      }))

      const { error: mediaError } = await supabase.from('post_media').insert(mediaInserts)

      if (mediaError) {
        console.error('Error creating post_media:', mediaError)
      }
    }

    // Step 5: Create virtual workout_card media entry
    const workoutCardInsert: PostMediaInsert = {
      post_id: post.id,
      media_type: 'workout_card',
      url: null,
      display_order: mediaFiles.length, // Always last
      alt_text: 'Workout summary card',
    }

    await supabase.from('post_media').insert(workoutCardInsert)

    return post
  } catch (error) {
    console.error('Error in createWorkoutPost:', error)
    return null
  }
}

/**
 * Create a general post (manual type) with optional media
 */
export async function createPost(
  authorId: string,
  caption: string,
  visibility: 'public' | 'followers' | 'private',
  mediaFiles: UploadedMedia[],
  extra: { topic?: string | null; momentKey?: string | null } = {}
): Promise<Post | null> {
  try {
    // Create post record
    const postInsert: PostInsert = {
      author_id: authorId,
      content: caption || null,
      post_type: extra.momentKey ? 'achievement' : 'manual',
      topic: extra.topic ?? null,
      moment_key: extra.momentKey ?? null,
      visibility,
      is_pinned: false,
      likes_count: 0,
      comments_count: 0,
    }

    const { data: post, error: postError } = await supabase
      .from('posts')
      .insert(postInsert)
      .select()
      .single()

    if (postError || !post) {
      console.error('Error creating post:', postError)
      return null
    }

    // Create post_media records for uploaded files
    if (mediaFiles.length > 0) {
      const mediaInserts: PostMediaInsert[] = mediaFiles.map((media, index) => ({
        post_id: post.id,
        media_type: media.type,
        url: media.url,
        display_order: index,
        alt_text: `Post media ${index + 1}`,
      }))

      const { error: mediaError } = await supabase.from('post_media').insert(mediaInserts)

      if (mediaError) {
        console.error('Error creating post_media:', mediaError)
      }
    }

    return post
  } catch (error) {
    console.error('Error in createPost:', error)
    return null
  }
}

/** Change a post's words, topic or audience. The database marks when the words changed. */
export async function updatePost(
  postId: string,
  changes: { content: string | null; topic: string | null; visibility: 'public' | 'followers' | 'private' }
): Promise<void> {
  const { error } = await (supabase.from('posts') as any).update(changes).eq('id', postId)
  if (error) throw new Error(error.message)
}
