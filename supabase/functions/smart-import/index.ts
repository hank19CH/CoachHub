// Supabase Edge Function: smart-import
//
// Reads a training program (PDF, photos, or a spreadsheet the column matcher can't handle) with
// Claude Sonnet. This answers at once and reads in the background. The app watches the ai_imports
// row for the result.
//
// Supabase stops a worker 150 s (free plan) or 400 s (paid) after it started, and a worker can
// already be old when a request reaches it. So when a read is cut off, the function calls itself
// with the sessions copied so far, and a new worker carries on from there.
//
// Body: { fileName, paths: string[] }  files the coach uploaded to the program-imports bucket
//   or: { fileName, sheetText: string }
// Answer: 202 { id, used, limit }

import { createClient } from 'jsr:@supabase/supabase-js@2'
import { corsPreflightResponse, json } from '../_shared/cors.ts'
import { askClaude, claudeCost, ClaudeError } from '../_shared/claude.ts'
import { type Copied, finishedSessions, join } from './partial.ts'
import { type Source, toMessages, TRANSCRIBE_PROMPT, TRANSCRIPT_SCHEMA } from './transcribe.ts'

declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void }

const BUCKET = 'program-imports'
const MAX_FILES = 10
const MAX_BYTES = 10 * 1024 * 1024
const MAX_SHEET_CHARS = 200_000
const TIME_LIMIT_MS = 380_000
/** Stop carrying on before the app and database give up on the import, at 10 minutes */
const TOTAL_LIMIT_MS = 8 * 60_000

const url = Deno.env.get('SUPABASE_URL') ?? ''
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const admin = createClient(url, serviceKey, { auth: { persistSession: false } })

const TOO_LONG = 'This program is too long to read in one go. Upload it in parts, such as one block at a time.'

/** A program being read. Everything here is passed on if another worker has to carry on. */
interface Job {
  id: string
  paths?: string[]
  sheetText?: string
  copied: Copied | null
  started: number
  spent: { input_tokens: number; output_tokens: number; cost_usd: number }
}
/** Jobs in this worker, with the answer so far */
const reading = new Map<string, { job: Job; text: string; inputTokens: number }>()

async function finish(id: string, values: Record<string, unknown>) {
  reading.delete(id)
  const { error } = await admin.from('ai_imports').update({ ...values, finished_at: new Date().toISOString() }).eq('id', id).eq('status', 'reading')
  if (error) console.error('Could not save import', id, error.message)
}
const fail = (id: string, error: string, billed = true) => finish(id, { status: 'failed', error, billed })

const addSpent = (a: Job['spent'], input: number, output: number, cost: number) =>
  ({ input_tokens: a.input_tokens + input, output_tokens: a.output_tokens + output, cost_usd: a.cost_usd + cost })

/** Hands a read that was cut off to a new worker */
async function carryOn(id: string) {
  const now = reading.get(id)
  if (!now) return
  reading.delete(id)
  const { job, text, inputTokens } = now
  const more = finishedSessions(text)
  if (!more || Date.now() - job.started > TOTAL_LIMIT_MS) return fail(id, TOO_LONG)
  // Claude reports output tokens only at the end. About 2 characters each in this format.
  const outputTokens = Math.round(text.length / 2)
  const next: Job = {
    ...job,
    copied: join(job.copied, more),
    spent: addSpent(job.spent, inputTokens, outputTokens, claudeCost(inputTokens, outputTokens)),
  }
  const response = await fetch(`${url}/functions/v1/smart-import`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ job: next }),
  }).catch((error) => error)
  if (response?.status !== 202) {
    console.error('Could not carry on with import', id, response?.status ?? response)
    await fail(id, 'Something went wrong while reading this file. Try again.')
  }
}

// Supabase is about to stop this worker
addEventListener('beforeunload', () => {
  for (const id of reading.keys()) EdgeRuntime.waitUntil(carryOn(id))
})

async function load(paths: string[]): Promise<Source> {
  const files = await Promise.all(paths.map(async (path) => {
    const { data, error } = await admin.storage.from(BUCKET).download(path)
    if (error) throw new ClaudeError('The uploaded file could not be opened. Upload it again.')
    const bytes = new Uint8Array(await data.arrayBuffer())
    return { bytes, type: fileType(bytes) }
  }))
  if (files.reduce((n, f) => n + f.bytes.length, 0) > MAX_BYTES) throw new ClaudeError('These files are over 10 MB together.')
  return { files }
}

/** From the content, because a file's name and stated type can be wrong */
function fileType(b: Uint8Array): string {
  const starts = (...sig: number[]) => sig.every((v, i) => b[i] === v)
  if (starts(0x25, 0x50, 0x44, 0x46)) return 'application/pdf'
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (starts(0x89, 0x50, 0x4e, 0x47)) return 'image/png'
  throw new ClaudeError('This is not a PDF, JPG or PNG.')
}

async function read(job: Job) {
  const { id } = job
  const progress = { job, text: '', inputTokens: 0 }
  reading.set(id, progress)
  try {
    const source = job.sheetText ? { sheetText: job.sheetText } : await load(job.paths ?? [])
    const answer = await askClaude({
      system: TRANSCRIBE_PROMPT,
      messages: toMessages(source, job.copied),
      schema: TRANSCRIPT_SCHEMA,
      maxTokens: 64_000,
      timeoutMs: TIME_LIMIT_MS,
      onProgress: (text, inputTokens) => Object.assign(progress, { text, inputTokens }),
    })
    if (!reading.has(id)) return // another worker has it now
    const spent = { model: answer.model, ...addSpent(job.spent, answer.inputTokens, answer.outputTokens, answer.costUsd) }
    const part = JSON.parse(answer.text) as Copied
    const result = join(job.copied, part)!
    if (!result.sessions.some((s) => s.rows.length)) {
      await finish(id, { ...spent, status: 'failed', error: part.problem || 'No exercises were found in this file.' })
    } else {
      await finish(id, { ...spent, status: 'done', result })
    }
  } catch (error) {
    if (!reading.has(id)) return
    if (!(error instanceof ClaudeError)) {
      console.error('Import', id, 'failed:', error)
      return fail(id, 'Something went wrong while reading this file. Try again.')
    }
    if (error.status === 504 || error.status === 413) return carryOn(id)
    if (error.status === 400) return fail(id, 'This file could not be read. If it has a password, remove it and try again.', false)
    await fail(id, error.message, error.billed || !!job.copied)
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return corsPreflightResponse()
  try {
    // This function carrying on with a long program (see the top of the file)
    if (serviceKey && req.headers.get('Authorization') === `Bearer ${serviceKey}`) {
      const { job } = await req.json()
      EdgeRuntime.waitUntil(read(job))
      return json({ id: job.id }, 202)
    }

    const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
      auth: { persistSession: false },
    })
    const { data: { user } } = await caller.auth.getUser()
    if (!user) return json({ error: 'Please sign in again.' }, 401)
    const { data: profile } = await admin.from('profiles').select('user_type').eq('id', user.id).maybeSingle()
    if (profile?.user_type !== 'coach') return json({ error: 'Only coaches can import programs.' }, 403)

    const { fileName, paths, sheetText } = await req.json().catch(() => ({}))
    const sheet = typeof sheetText === 'string' && sheetText.trim() ? sheetText : null
    const files: string[] = Array.isArray(paths) ? paths : []
    if (sheet && sheet.length > MAX_SHEET_CHARS) return json({ error: 'This spreadsheet is too big to read in one go. Choose fewer tabs.' }, 413)
    if (!sheet) {
      if (!files.length || files.length > MAX_FILES) return json({ error: `Upload one PDF, or up to ${MAX_FILES} photos.` }, 400)
      // The service key can open anyone's files, so only accept this coach's folder
      if (!files.every((p) => typeof p === 'string' && p.startsWith(`${user.id}/`) && !p.includes('..'))) return json({ error: 'File not found.' }, 403)
    }
    if (!Deno.env.get('ANTHROPIC_API_KEY')) return json({ error: 'AI import is not set up yet.' }, 503)

    const { data: slot, error } = await admin.rpc('start_ai_import', { p_coach: user.id, p_file_name: String(fileName ?? 'Program').slice(0, 200) })
    if (error) throw error
    if (!slot.id) {
      const message = slot.used >= slot.limit
        ? `You've used your ${slot.limit} AI imports this month. Spreadsheets and the template still import without a limit.`
        : 'Too many files could not be read this month. Try the template, or a spreadsheet with one exercise per row.'
      return json({ error: message, ...slot }, 429)
    }

    EdgeRuntime.waitUntil(read({
      id: slot.id,
      ...(sheet ? { sheetText: sheet } : { paths: files }),
      copied: null,
      started: Date.now(),
      spent: { input_tokens: 0, output_tokens: 0, cost_usd: 0 },
    }))
    return json(slot, 202)
  } catch (error) {
    console.error('smart-import error:', error)
    return json({ error: 'Something went wrong. Try again.' }, 500)
  }
})
