// One place for every call to Claude: the model, how it is called, and what can go wrong.
//
// Claude Sonnet 5.6 rejects temperature, prefilled answers and "thinking off". It also always
// thinks a little first, which counts toward max_tokens, so leave room.

import Anthropic from 'npm:@anthropic-ai/sdk@1.25.0'

export const CLAUDE_MODEL = 'claude-sonnet-5-6'
/** USD per million tokens */
const PRICE = { input: 2, output: 10 }
export const claudeCost = (input: number, output: number) => (input * PRICE.input + output * PRICE.output) / 1e6

/** `message` is safe to show the coach; the details go to the function log. */
export class ClaudeError extends Error {
  /** `billed`: Claude did some of the work, so the call cost money */
  constructor(message: string, readonly status = 502, readonly billed = false) {
    super(message)
  }
}

export interface ClaudeAnswer {
  text: string
  model: string
  inputTokens: number
  outputTokens: number
  costUsd: number
}

interface Ask {
  messages: Anthropic.Beta.BetaMessageParam[]
  system?: string
  /** JSON Schema the answer has to follow */
  schema?: Record<string, unknown>
  maxTokens: number
  effort?: 'low' | 'medium' | 'high'
  /** Edge Functions must answer within 150 s, unless the work runs in the background */
  timeoutMs?: number
  /** Called as the answer arrives, with all of it so far and the tokens read */
  onProgress?: (text: string, inputTokens: number) => void
}

export async function askClaude({ messages, system, schema, maxTokens, effort = 'medium', timeoutMs = 140_000, onProgress }: Ask): Promise<ClaudeAnswer> {
  if (!Deno.env.get('ANTHROPIC_API_KEY')) throw new ClaudeError('AI features are not set up yet.', 503)
  const signal = AbortSignal.timeout(timeoutMs)
  let message: Anthropic.Beta.BetaMessage
  try {
    const stream = new Anthropic().beta.messages.stream({
      model: CLAUDE_MODEL,
      max_tokens: maxTokens,
      system,
      messages,
      output_config: { effort, ...(schema ? { format: { type: 'json_schema' as const, schema } } : {}) },
      // If a safety check wrongly declines a request, Anthropic retries it on another Sonnet
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    }, { signal })
    if (onProgress) stream.on('text', (_, soFar) => onProgress(soFar, stream.currentMessage?.usage.input_tokens ?? 0))
    message = await stream.finalMessage()
  } catch (error) {
    if (signal.aborted) throw new ClaudeError('This took too long to finish.', 504, true)
    const status = error instanceof Anthropic.APIError ? error.status : undefined
    console.error('Claude request failed:', status, error instanceof Error ? error.message : error)
    if (status === 401 || status === 403) throw new ClaudeError('AI features are not set up correctly.', 503)
    if (status === 400 || status === 413) throw new ClaudeError('The AI could not accept this request.', 400)
    throw new ClaudeError('The AI service is busy. Try again in a few minutes.', 503)
  }

  const { stop_reason, usage } = message
  if (stop_reason !== 'end_turn') {
    console.error('Claude stopped early:', stop_reason, 'output tokens:', usage.output_tokens)
    if (stop_reason === 'refusal') throw new ClaudeError('The AI declined this request.', 422, true)
    if (stop_reason === 'max_tokens' || stop_reason === 'model_context_window_exceeded') throw new ClaudeError('This is too long to handle in one go.', 413, true)
    throw new ClaudeError('The AI did not give a usable answer. Try again.', 502, true)
  }

  // Thinking comes first, so pick the answer by type
  const text = message.content.findLast((b) => b.type === 'text')?.text ?? ''
  const inputTokens = usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0)
  return {
    text,
    model: message.model,
    inputTokens,
    outputTokens: usage.output_tokens,
    costUsd: claudeCost(inputTokens, usage.output_tokens),
  }
}

/** The JSON object in an answer, or null when the answer is something else (such as a question back) */
export function findJsonObject(text: string): Record<string, unknown> | null {
  try {
    return JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] ?? '')
  } catch {
    return null
  }
}

/** A chat's last messages followed by the new prompt. The first message has to be the user's. */
export function withHistory(history: unknown, prompt: string): Anthropic.Beta.BetaMessageParam[] {
  const recent = (Array.isArray(history) ? history : [])
    .filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string' && m.content)
    .slice(-10)
    .map((m): Anthropic.Beta.BetaMessageParam => ({ role: m.role, content: m.content }))
  while (recent[0]?.role === 'assistant') recent.shift()
  return [...recent, { role: 'user', content: prompt }]
}
