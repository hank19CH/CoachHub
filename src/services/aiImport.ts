/**
 * Program import: reading files with AI, and saving any reviewed import as a plan.
 *
 * AI reading runs on the server (supabase/functions/smart-import), so it carries on if the coach
 * locks their phone or leaves the page. Each read is a row in ai_imports, which the app checks
 * until the result is there. Sheets with one exercise per row don't need any of this: see sheetImport/.
 */
import { addDays, mondayOf, nextMonday } from '@/utils/dates'
import { supabase } from '@/lib/supabase'
import { AI_CONFIG } from '@/config/ai'
import type { ImportResult } from '@/types/import'
import type { Transcript } from '@/services/sheetImport/transcript'
import { plansService } from '@/services/plans'
import { functionError } from '@/utils/functionError'

// ─── Reading a file with AI ─────────────────────────────────────────

export interface AiImport {
  id: string
  file_name: string
  status: 'reading' | 'done' | 'failed'
  error: string | null
  created_at: string
}

export interface AiAllowance {
  used: number
  limit: number
}

/** The server gives up after 400 seconds; past this the read was cut off */
const CUT_OFF_MS = 8 * 60_000

export async function getAiAllowance(): Promise<AiAllowance> {
  const { data, error } = await (supabase as any).rpc('my_ai_imports')
  if (error) throw new Error(error.message)
  return data
}

export async function getAiImports(limit = 10): Promise<AiImport[]> {
  const { data, error } = await (supabase as any)
    .from('ai_imports')
    .select('id, file_name, status, error, created_at')
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw new Error(error.message)
  return (data as AiImport[]).map(r =>
    r.status === 'reading' && Date.now() - Date.parse(r.created_at) > CUT_OFF_MS
      ? { ...r, status: 'failed', error: 'This took too long to read. Upload it in parts, such as one block at a time.' }
      : r)
}

export async function getTranscript(id: string): Promise<Transcript> {
  const { data, error } = await (supabase as any).from('ai_imports').select('result').eq('id', id).single()
  if (error || !data?.result) throw new Error('This import could not be opened.')
  return data.result
}

/** Starts reading a PDF, photos (as pages, in order) or spreadsheet text. Uses one of the month's imports. */
export async function startAiImport(source: { files: File[] } | { fileName: string; sheetText: string }): Promise<AiAllowance & { id: string }> {
  let body: Record<string, unknown>
  if ('files' in source) {
    const { data } = await supabase.auth.getSession()
    const coachId = data.session?.user.id
    if (!coachId) throw new Error('Please sign in again.')
    const files = await Promise.all(source.files.map(f => (f.type.startsWith('image/') ? shrinkPhoto(f) : f)))
    if (files.reduce((n, f) => n + f.size, 0) > AI_CONFIG.import.maxFileSize) throw new Error('These files are over 10MB together.')
    const paths = await Promise.all(files.map(async file => {
      const path = `${coachId}/${crypto.randomUUID()}`
      const { error } = await supabase.storage.from('program-imports').upload(path, file, { contentType: file.type })
      if (error) throw new Error('The upload failed. Check your connection and try again.')
      return path
    }))
    body = { fileName: source.files[0]!.name, paths }
  } else {
    body = source
  }
  const { data, error } = await supabase.functions.invoke('smart-import', { body })
  if (error) throw new Error(await functionError(error))
  return data
}

/** Phone photos are bigger than Claude looks at (2576px on the long side), so send them at that size */
async function shrinkPhoto(file: File): Promise<Blob> {
  const image = await createImageBitmap(file).catch(() => null)
  if (!image) throw new Error(`${file.name} could not be opened.`)
  const scale = Math.min(1, 2576 / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(image.width * scale)
  canvas.height = Math.round(image.height * scale)
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error(`${file.name} could not be opened.`))), 'image/jpeg', 0.9))
}

// ─── Saving ─────────────────────────────────────────────────────────

/**
 * Parse a weight string from AI into database-compatible fields.
 * "100kg" → { weight_kg: 100 }
 * "225lbs" → { weight_kg: ~102 }
 * "80%" → handled via intensity_percent, skip here
 * Anything else → append to notes
 */
function parseWeight(weight: string): Record<string, any> {
  if (!weight) return {}
  const trimmed = weight.trim().toLowerCase()

  // Skip percentages — already mapped to intensity_percent by AI
  if (trimmed.endsWith('%')) return {}

  // kg value
  const kgMatch = trimmed.match(/^([\d.]+)\s*kg$/i)
  if (kgMatch) return { weight_kg: parseFloat(kgMatch[1]) }

  // lbs → convert to kg
  const lbMatch = trimmed.match(/^([\d.]+)\s*(lbs?|pounds?)$/i)
  if (lbMatch) return { weight_kg: Math.round(parseFloat(lbMatch[1]) * 0.4536 * 10) / 10 }

  // Unrecognized format — don't lose it
  return { intensity_prescription: weight }
}

/**
 * Save imported program to database using Sprint 9 Planner tables.
 *
 * Sprint 12 architecture: sessions are self-contained by default.
 * Exercise data is stored in plan_sessions.session_data JSONB.
 * Workouts records are NOT auto-created (they flood the coach's library).
 *
 * Sessions flagged for library promotion (via libraryFlags) get a linked
 * workouts record with is_library = true + exercises copied to the exercises table.
 *
 * Creates: plan → training_blocks → block_weeks → plan_sessions (with session_data)
 * Optionally: workouts + exercises (only for library-flagged sessions)
 *
 * Returns the plan ID for navigation to /coach/planner/:planId
 */
export async function saveImportedProgram(
  importData: ImportResult,
  libraryFlags?: Set<string>,
): Promise<string> {
  const user = await supabase.auth.getUser()
  const coachId = user.data.user?.id
  if (!coachId) throw new Error('Not authenticated')

  const blocks = importData.blocks
  const planType = importData.detectedPlanType ?? 'block_plan'

  const totalWorkouts = blocks.reduce((s, b) => s + (b.weeks ?? []).reduce((ws, w) => ws + (w.workouts ?? []).length, 0), 0)
  console.log(`[SmartImport Save] Starting: ${blocks.length} blocks, ${totalWorkouts} sessions, planType=${planType}`)

  // 1. Create plan
  //    Session dates are start + day of week (0 = Monday), so the plan has to start on a Monday.
  const startDate = importData.startDate ? mondayOf(importData.startDate) : nextMonday(new Date())

  let plan: any
  try {
    plan = await plansService.createPlan({
      coach_id: coachId,
      name: importData.programName,
      periodization_model: importData.periodization || null,
      status: 'draft',
      start_date: startDate,
      end_date: addDays(startDate, (importData.durationWeeks || 1) * 7 - 1),
      goal_description: importData.periodization ? `Imported via Smart Import — ${importData.periodization} periodization` : 'Imported program',
      ai_generated: false,
      plan_type: planType,
    } as any)
    console.log(`[SmartImport Save] Plan created: ${plan.id}`)
  } catch (err) {
    console.error('[SmartImport Save] Failed to create plan:', err)
    throw err
  }

  // 2. For each block: create training_block, then self-contained plan_sessions
  let savedSessions = 0
  let savedExercises = 0
  let libraryWorkouts = 0

  for (let blockIndex = 0; blockIndex < blocks.length; blockIndex++) {
    const blockData = blocks[blockIndex]

    let trainingBlock: any
    try {
      trainingBlock = await plansService.createBlock({
        plan_id: plan.id,
        name: blockData.name || `Block ${blockIndex + 1}`,
        block_type: blockData.blockType ?? null,
        duration_weeks: blockData.weeks.length,
        order_index: blockIndex,
        ai_generated: false,
      })
      console.log(`[SmartImport Save] Block ${blockIndex + 1}/${blocks.length}: "${blockData.name}" (${blockData.weeks.length} weeks)`)
    } catch (err) {
      console.error(`[SmartImport Save] Failed to create block ${blockIndex + 1}:`, err)
      throw err
    }

    const blockWeeks = await plansService.getBlockWeeks(trainingBlock.id)

    for (let weekIndex = 0; weekIndex < (blockData.weeks ?? []).length; weekIndex++) {
      const weekData = blockData.weeks[weekIndex]
      const blockWeek = blockWeeks.find(bw => bw.week_number === weekData.weekNumber)
      if (!blockWeek) {
        console.warn(`[SmartImport Save] No block_week for week ${weekData.weekNumber} in "${blockData.name}"`)
        continue
      }

      const weekWorkouts = weekData.workouts ?? []
      if (weekWorkouts.length === 0) continue

      const daySessionCounts: Record<number, number> = {}
      const sessionRows: any[] = []

      for (let woi = 0; woi < weekWorkouts.length; woi++) {
        const w = weekWorkouts[woi]
        const dayKey = w.dayOfWeek - 1
        const orderIndex = daySessionCounts[dayKey] || 0
        daySessionCounts[dayKey] = orderIndex + 1

        const sessionExercises = (w.exercises ?? []).map((ex, ei) => ({
          order: ei,
          name: ex.name,
          raw_name: (ex.raw_name && ex.raw_name !== ex.name) ? ex.raw_name : undefined,
          sets: ex.sets != null ? String(ex.sets) : null,
          reps: ex.reps ?? undefined,
          distance_meters: ex.distance_meters ?? undefined,
          duration_seconds: ex.duration_seconds ?? undefined,
          rest_seconds: ex.rest_seconds ?? undefined,
          load_percent: ex.intensity_percent ?? undefined,
          intensity_percent: ex.intensity_percent ?? undefined,
          target_time_seconds: ex.target_time_seconds ?? undefined,
          weight: ex.weight ?? undefined,
          rpe: ex.rpe ?? undefined,
          tempo: ex.tempo ?? undefined,
          category: ex.category ?? undefined,
          notes: ex.notes ?? undefined,
          superset_group: ex.superset_group ?? undefined,
          is_section_header: ex.is_section_header || undefined,
        }))

        savedExercises += sessionExercises.length

        const flagKey = `${blockIndex}-${weekIndex}-${woi}`
        const shouldPromote = libraryFlags?.has(flagKey) ?? false

        if (shouldPromote) {
          const { data: workout, error: wErr } = await (supabase as any)
            .from('workouts')
            .insert({
              coach_id: coachId,
              name: w.name,
              description: w.description || null,
              session_type: w.sessionType || null,
              is_library: true,
              is_template: true,
            })
            .select('id')
            .single()

          if (wErr) throw new Error(wErr.message)

          if (w.exercises?.length) {
            const exerciseRows = w.exercises.map((ex, ei) => ({
              workout_id: workout.id,
              name: ex.name,
              order_index: ei,
              sets: ex.sets ?? null,
              reps: ex.reps ?? null,
              notes: ex.notes ?? null,
              duration_seconds: ex.duration_seconds ?? null,
              distance_meters: ex.distance_meters ?? null,
              rpe: ex.rpe ?? null,
              intensity_percent: ex.intensity_percent ?? null,
              rest_seconds: ex.rest_seconds ?? null,
              target_time_seconds: ex.target_time_seconds ?? null,
              tempo: ex.tempo ?? null,
              category: ex.category ?? null,
              is_section_header: ex.is_section_header || false,
              ...(ex.weight ? parseWeight(ex.weight) : {}),
            }))

            await (supabase as any).from('exercises').insert(exerciseRows)
          }

          sessionRows.push({
            block_week_id: blockWeek.id,
            day_of_week: dayKey,
            order_index: orderIndex,
            session_name: w.name,
            session_data: sessionExercises,
            workout_id: workout.id,
          })
          libraryWorkouts++
        } else {
          sessionRows.push({
            block_week_id: blockWeek.id,
            day_of_week: dayKey,
            order_index: orderIndex,
            session_name: w.name,
            session_data: sessionExercises,
          })
        }
      }

      if (sessionRows.length > 0) {
        const { error: sessErr } = await (supabase as any)
          .from('plan_sessions')
          .insert(sessionRows)

        if (sessErr) {
          console.error(`[SmartImport Save] Session batch insert failed (block ${blockIndex + 1}, week ${weekData.weekNumber}):`, sessErr)
          throw new Error(sessErr.message)
        }

        savedSessions += sessionRows.length
      }
    }
  }

  console.log(`[SmartImport Save] Complete: ${savedSessions} sessions (${libraryWorkouts} promoted), ${savedExercises} exercises saved to plan ${plan.id}`)

  return plan.id
}

/**
 * Save an imported single session directly as a workout (no plan structure).
 * Used when detectedPlanType === 'single_session'.
 */
export async function saveImportedWorkout(
  importData: ImportResult,
): Promise<{ id: string; type: 'workout' }> {
  const user = await supabase.auth.getUser()
  if (!user.data.user) throw new Error('Not authenticated')
  const coachId = user.data.user.id

  const firstWorkout = importData.blocks[0]?.weeks[0]?.workouts[0]

  if (!firstWorkout) throw new Error('No workout found in import data')

  const { data: workout, error: wErr } = await (supabase as any)
    .from('workouts')
    .insert({
      coach_id: coachId,
      name: firstWorkout.name || importData.programName || 'Imported Workout',
      description: firstWorkout.description || null,
      session_type: firstWorkout.sessionType || null,
      is_library: true,
      is_template: true,
    })
    .select('id')
    .single()

  if (wErr) throw new Error(wErr.message)

  if (firstWorkout.exercises?.length) {
    const exerciseRows = firstWorkout.exercises.map((ex, ei) => ({
      workout_id: workout.id,
      name: ex.name,
      order_index: ei,
      sets: ex.sets ?? null,
      reps: ex.reps ?? null,
      notes: ex.notes ?? null,
      duration_seconds: ex.duration_seconds ?? null,
      distance_meters: ex.distance_meters ?? null,
      rpe: ex.rpe ?? null,
      intensity_percent: ex.intensity_percent ?? null,
      rest_seconds: ex.rest_seconds ?? null,
      target_time_seconds: ex.target_time_seconds ?? null,
      tempo: ex.tempo ?? null,
      category: ex.category ?? null,
      is_section_header: ex.is_section_header || false,
      ...(ex.weight ? parseWeight(ex.weight) : {}),
    }))

    const { error: exErr } = await (supabase as any)
      .from('exercises')
      .insert(exerciseRows)

    if (exErr) throw new Error(exErr.message)
  }

  console.log(`[SmartImport] Saved single session as workout ${workout.id} with ${firstWorkout.exercises?.length ?? 0} exercises`)

  return { id: workout.id, type: 'workout' }
}
