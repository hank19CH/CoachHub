/** Who may use the app, from where they live. The database enforces it; see 20270114_where_people_live.sql. */
import { supabase } from '@/lib/supabase'
import type { UserType } from '@/types/database'

const db = supabase as any

export interface Region { code: string; name: string; blocked: boolean }
export interface Eligibility {
  status: 'ok' | 'ask' | 'blocked'
  region: string | null
  /** Empty until they have a profile */
  user_type: UserType | null
}

/** US states and territories by name, then "Outside the United States" */
export async function fetchRegions(): Promise<Region[]> {
  const { data, error } = await db.from('regions').select('code, name, blocked').order('name')
  if (error) throw error
  const list = data as Region[]
  return [...list.filter(r => r.code !== 'OTHER'), ...list.filter(r => r.code === 'OTHER')]
}

export async function fetchEligibility(): Promise<Eligibility> {
  const { data, error } = await db.rpc('my_eligibility')
  if (error) throw error
  return data
}

/** blocked: the account is now locked. refused: there was no profile yet, and the sign-in has been removed. */
export async function setRegion(code: string): Promise<'ok' | 'blocked' | 'refused'> {
  const { data, error } = await db.rpc('set_region', { p_region: code })
  if (error) throw error
  return data
}

/** What still has to be cancelled before a locked account can go */
export interface RunningSubscriptions {
  /** They pay for a coach plan */
  plan: boolean
  orders: { id: string; title: string; selling: boolean; ends_at: string | null }[]
}
export async function fetchRunningSubscriptions(): Promise<RunningSubscriptions> {
  const { data, error } = await db.rpc('my_subscriptions')
  if (error) throw error
  return data
}
