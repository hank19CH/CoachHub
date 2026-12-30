/** The message an Edge Function sent back. supabase-js hides it behind "non-2xx status code". */
export async function functionError(error: unknown): Promise<string> {
  const response = (error as { context?: unknown }).context
  if (response instanceof Response) {
    const body = await response.json().catch(() => null)
    if (typeof body?.error === 'string') return body.error
  }
  return 'Could not reach the server. Check your connection and try again.'
}
