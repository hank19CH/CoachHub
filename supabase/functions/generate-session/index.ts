// Supabase Edge Function: generate-session
// Uses Claude Sonnet for AI-powered workout session generation
// Generates exercise prescriptions with sets/reps/load based on block/week context

import { createClient } from 'jsr:@supabase/supabase-js@2'
import { corsPreflightResponse, json } from '../_shared/cors.ts'
import { askClaude, ClaudeError, findJsonObject, withHistory } from '../_shared/claude.ts'

Deno.serve(async (req) => {
  try {
    // CORS headers
    if (req.method === 'OPTIONS') return corsPreflightResponse()

    // JWT verification
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return json({ error: 'Missing authorization header' }, 401)
    }

    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } }
    )

    const {
      data: { user },
      error: userError,
    } = await supabaseClient.auth.getUser()

    if (userError || !user) {
      return json({ error: 'Unauthorized' }, 401)
    }

    // Parse request body
    const body = await req.json()
    const {
      blockType,
      blockFocusTags,
      weekNumber,
      isDeload,
      volumeModifier,
      intensityModifier,
      sessionType,
      sessionFocus,
      targetRpe,
      dayOfWeek,
      athleteLevel,
      injuries,
      equipment,
      coachPrompt,
      athleteContext,
      methodologyContext,
      conversationHistory,
    } = body

    // Build prompt
    const dayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
    const prompt = `You are a professional strength and conditioning coach. Generate a detailed workout session based on the coach's request.

${methodologyContext ? `${methodologyContext}\n` : ''}**Session Context:**
- Block Type: ${blockType || 'general'}
- Block Focus: ${blockFocusTags?.join(', ') || 'general fitness'}
- Week Number: ${weekNumber || 1}
- Deload Week: ${isDeload ? 'YES' : 'NO'}
- Volume Modifier: ${volumeModifier || 1.0}x
- Intensity Modifier: ${intensityModifier || 1.0}x
- Session Type: ${sessionType || 'mixed'}
- Session Focus: ${sessionFocus?.join(', ') || 'general'}
- Target RPE: ${targetRpe || 7}/10
- Day: ${dayOfWeek !== undefined ? dayNames[dayOfWeek] : 'unspecified'}
- Athlete Level: ${athleteLevel || 'intermediate'}
${injuries ? `- Injuries/Limitations: ${injuries}` : ''}
${equipment?.length ? `- Equipment: ${equipment.join(', ')}` : ''}

**Coach Instructions:**
${coachPrompt}

${athleteContext ? `**Athlete Context:**\n${athleteContext}\n` : ''}

IMPORTANT DECISION TREE:
1. If the coach's request is vague or missing critical details (e.g., "create a program" without specifying body parts, session count, or focus), respond with a clarifying question in plain text asking for:
   - How many sessions per week?
   - What body parts or movement patterns to focus on?
   - Any specific exercises they want included?

2. If the coach's request is specific enough (mentions body parts like "lower body", training type like "max strength", or specific exercises), proceed to generate a complete session.

When generating a session, return ONLY valid JSON with this structure:
{
  "name": "Session name",
  "description": "Brief session description",
  "session_type": "${sessionType || 'mixed'}",
  "session_focus": ${sessionFocus ? JSON.stringify(sessionFocus) : '["general"]'},
  "target_rpe": ${targetRpe || 7},
  "estimated_duration_minutes": 60,
  "exercises": [
    {
      "order_index": 0,
      "exercise_name": "Exercise name",
      "category": "strength|cardio|mobility|warmup|cooldown",
      "sets": 3,
      "reps": "10-12",
      "rest_seconds": 90,
      "load_percentage": 70,
      "load_unit": "% 1RM|kg|lbs|bodyweight",
      "rpe": 7,
      "tempo": "3010",
      "notes": "Exercise-specific coaching cues",
      "is_superset": false,
      "superset_group": null
    }
  ]
}

Guidelines:
- ${isDeload ? 'This is a DELOAD week - reduce volume and intensity' : 'Normal training intensity'}
- Apply ${volumeModifier}x volume modifier (adjust sets/reps)
- Apply ${intensityModifier}x intensity modifier (adjust load %)
- Include 4-8 exercises appropriate for the session type
- Start with warmup exercises, end with cooldown/mobility
- Use proper exercise progression and order
- Include specific load prescriptions (% 1RM, kg, or bodyweight)
- Add coaching cues in notes field

Return ONLY valid JSON, no markdown formatting.`

    const answer = await askClaude({ messages: withHistory(conversationHistory, prompt), maxTokens: 8000 })

    // No session means Claude asked the coach a question or replied in another shape: the app shows rawText
    const session = findJsonObject(answer.text)

    return json({
      session,
      rawText: answer.text,
      usage: { input_tokens: answer.inputTokens, output_tokens: answer.outputTokens },
    })
  } catch (error) {
    if (error instanceof ClaudeError) return json({ error: error.message }, error.status)
    console.error('generate-session error:', error)
    return json({ error: 'Something went wrong. Try again.' }, 500)
  }
})
