// Supabase stops a worker partway through a long read. These keep what was already copied.

export interface Copied {
  problem: string
  program_name: string
  sessions: { rows: unknown[] }[]
}

/** The finished sessions in an answer that was cut off, or null when there are none yet */
export function finishedSessions(text: string): Copied | null {
  let depth = 0
  let inString = false
  let end = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inString) {
      if (c === '\\') i++
      else if (c === '"') inString = false
    } else if (c === '"') inString = true
    else if (c === '{' || c === '[') depth++
    else if (c === '}' || c === ']') {
      depth--
      // Inside { "sessions": [ a session just closed
      if (c === '}' && depth === 2) end = i + 1
    }
  }
  if (!end) return null
  try {
    return JSON.parse(text.slice(0, end) + ']}')
  } catch {
    return null
  }
}

/** Adds the next part of a program to what was already copied */
export function join(before: Copied | null, next: Copied | null): Copied | null {
  if (!before || !next) return before ?? next
  return { ...before, sessions: [...before.sessions, ...next.sessions] }
}
