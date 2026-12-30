import { supabase } from '@/lib/supabase'
import type { ShareMoment } from '@/utils/moments'

/** Recent bests and milestones the athlete hasn't posted. Nothing is posted until they do it. */
export async function getShareMoments(): Promise<ShareMoment[]> {
  const { data, error } = await (supabase as any).rpc('get_share_moments')
  if (error) throw new Error(error.message)
  return data ?? []
}
