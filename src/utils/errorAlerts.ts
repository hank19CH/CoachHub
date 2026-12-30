/**
 * Sends errors from people's browsers to the database, so they are known about before anyone writes in.
 * The app logs every failure with console.error, so that is what this listens to.
 */
export interface AppError {
  message: string
  place: string
  path: string
}

const MAX_PER_VISIT = 10

/** Emails, ids and long numbers out: they can identify someone, and they'd split one fault into many. */
export function scrub(text: string): string {
  return text
    .replace(/[^\s@"'()=<>]+@[^\s@"'()=<>]+\.[a-z]+/gi, '[email]')
    .replace(/[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}/gi, '[id]')
    .replace(/\d{5,}/g, '[number]')
}

/** console.error arguments → what failed and where, or null when there is nothing to fix. */
export function describeError(args: unknown[], pathname: string): AppError | null {
  const err = args.find(a => a && typeof a === 'object') as { message?: unknown } | undefined
  const label = args.filter(a => typeof a === 'string').join(' ').trim()
  const message = typeof err?.message === 'string' ? err.message : label
  // Lost signal is not a fault in the app
  if (!message || /failed to fetch|networkerror|load failed|aborted|invalid login credentials/i.test(message)) return null
  return {
    message: scrub(message).slice(0, 300),
    place: scrub(label).slice(0, 200),
    path: scrub(pathname).replace(/^\/@.+/, '/@[name]').replace(/^\/invite\/.+/, '/invite/[code]').slice(0, 200),
  }
}

export function watchErrors(send: (e: AppError) => Promise<void>): void {
  const sent = new Set<string>()
  const log = console.error

  function handle(args: unknown[]) {
    const e = describeError(args, window.location.pathname)
    if (!e) return
    const key = `${e.place}|${e.message}`
    if (sent.has(key) || sent.size >= MAX_PER_VISIT) return
    sent.add(key)
    send(e).catch(() => { /* reporting must never cause an error of its own */ })
  }

  console.error = (...args: unknown[]) => {
    log.apply(console, args)
    handle(args)
  }
  window.addEventListener('error', ev => handle(['window', ev.error ?? ev.message]))
  window.addEventListener('unhandledrejection', ev => handle(['promise', ev.reason]))
}
