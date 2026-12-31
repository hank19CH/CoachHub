import { supabase } from '@/lib/supabase'

/** Emails a link that opens /reset-password. That address must be in Supabase's list of allowed redirects. */
export async function sendPasswordReset(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${window.location.origin}/reset-password`,
  })
  if (error) throw error
}

export async function setPassword(password: string): Promise<void> {
  const { error } = await supabase.auth.updateUser({ password })
  if (error) throw error
}

export interface MyCoach {
  id: string
  display_name: string
}

export async function fetchMyCoaches(athleteId: string): Promise<MyCoach[]> {
  const { data, error } = await supabase
    .from('coach_athletes')
    .select('coach:profiles!coach_athletes_coach_id_fkey(id, display_name)')
    .eq('athlete_id', athleteId)
    .eq('status', 'active')
  if (error) throw error
  return (data ?? []).map((r: any) => r.coach).filter(Boolean)
}

/** Ends the link, takes unfinished sessions off the schedule and tells the coach. Results stay. */
export async function leaveCoach(coachId: string): Promise<void> {
  const { error } = await supabase.rpc('leave_coach', { p_coach_id: coachId })
  if (error) throw error
}

/** Every file in a bucket folder the user owns (program imports sit in subfolders). */
async function filesUnder(bucket: string, folder: string): Promise<string[]> {
  const files: string[] = []
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await supabase.storage.from(bucket).list(folder, { limit: 100, offset })
    if (error) throw error
    for (const item of data ?? []) {
      const path = `${folder}/${item.name}`
      if (item.id) files.push(path)
      else files.push(...(await filesUnder(bucket, path))) // no id: a subfolder
    }
    if ((data?.length ?? 0) < 100) return files
  }
}

async function removeFiles(bucket: string, paths: string[]): Promise<void> {
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await supabase.storage.from(bucket).remove(paths.slice(i, i + 100))
    if (error) throw error
  }
}

/**
 * Deletes the signed-in person's account for good: uploaded files first, then the data.
 * Checked before anything goes: the database refuses while a subscription is still running.
 */
export async function deleteMyAccount(userId: string): Promise<void> {
  const { error: checkError } = await supabase.rpc('check_can_delete_account')
  if (checkError) throw checkError

  const { data: avatars, error: avatarError } = await supabase.storage.from('avatars').list('', { search: userId, limit: 100 })
  if (avatarError) throw avatarError
  await removeFiles('avatars', (avatars ?? []).map(f => f.name).filter(n => n.startsWith(userId)))
  for (const bucket of ['post-media', 'program-imports', 'athlete-documents']) {
    await removeFiles(bucket, await filesUnder(bucket, userId))
  }
  const { data: sent, error: sentError } = await supabase
    .from('messages').select('attachment_url').eq('sender_id', userId).not('attachment_url', 'is', null)
  if (sentError) throw sentError
  await removeFiles('message-attachments', (sent ?? []).flatMap((m: any) => m.attachment_url.split('/message-attachments/')[1] ?? []))

  const { error } = await supabase.rpc('delete_my_account')
  if (error) throw error
  await supabase.auth.signOut({ scope: 'local' })
}
