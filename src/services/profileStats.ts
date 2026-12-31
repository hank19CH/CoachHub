/** Stats a person chooses to show on their profile. Nothing is shown until they choose. */
import { supabase } from '@/lib/supabase'
import { formatPbValue } from '@/utils/setResults'

export const MAX_SHOWN_STATS = 6

export interface ProfileStat {
  key: string
  name: string | null
  pb_type: 'weight' | 'reps' | 'time' | 'distance' | null
  value: number
  self_reported: boolean
}

export const bestKey = (b: { exercise_name: string; pb_type: string }) => `best:${b.exercise_name}|${b.pb_type}`

/** What others see: only chosen stats, and only for people who may see the profile. */
export async function getProfileStats(userId: string): Promise<ProfileStat[]> {
  const { data, error } = await (supabase as any).rpc('get_profile_stats', { account: userId })
  if (error) throw error
  return data ?? []
}

export async function saveShownStats(userId: string, keys: string[]): Promise<void> {
  const { data, error } = await (supabase.from('profiles') as any)
    .update({ shown_stats: keys }).eq('id', userId).select('id')
  if (error) throw error
  // A row the access rules hide is skipped without an error
  if (!data?.length) throw new Error('Your choice was not saved')
}

export function describeStat(s: ProfileStat): { label: string; value: string } {
  if (s.key === 'sessions') return { label: 'Sessions finished', value: String(s.value) }
  if (s.key === 'athletes') return { label: 'Athletes coached', value: String(s.value) }
  return { label: s.name ?? '', value: s.pb_type ? formatPbValue(s.pb_type, Number(s.value)) : String(s.value) }
}
