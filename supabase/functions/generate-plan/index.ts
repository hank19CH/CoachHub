// Supabase Edge Function: generate-plan
// Uses Claude Sonnet for AI-powered training plan generation and modification
// Tier 2: Modify existing plans | Tier 3: Generate new plans from scratch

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
      tier,
      planId,
      existingPlan,
      modificationRequest,
      coachPrompt,
      athleteContext,
      methodologyContext,
      sport,
      goal,
      durationWeeks,
      athleteLevel,
      sessionsPerWeek,
      equipment,
      injuries,
      conversationHistory,
    } = body

    // Build prompt based on tier
    let prompt = ''

    if (tier === 2) {
      // Tier 2: Modify existing plan
      prompt = `You are a professional strength and conditioning coach. A coach has requested modifications to an existing training plan.

${methodologyContext ? `${methodologyContext}\n` : ''}
**Existing Plan:**
${JSON.stringify(existingPlan, null, 2)}

**Modification Request:**
${modificationRequest}

${athleteContext ? `**Athlete Context:**\n${athleteContext}\n` : ''}

Please generate a modified training plan in JSON format with this structure:
{
  "name": "Plan name",
  "sport": "sport type",
  "periodization_model": "linear|undulating|block|conjugate",
  "goal_description": "brief goal description",
  "training_blocks": [
    {
      "name": "Block name",
      "block_type": "base|build|peak|taper|recovery",
      "duration_weeks": 4,
      "focus_tags": ["tag1", "tag2"],
      "notes": "block notes",
      "block_weeks": [
        {
          "week_number": 1,
          "is_deload": false,
          "volume_modifier": 1.0,
          "intensity_modifier": 1.0,
          "theme": "week theme"
        }
      ]
    }
  ]
}

Return ONLY valid JSON, no markdown formatting.`
    } else {
      // Tier 3: Generate new plan
      prompt = `You are a professional strength and conditioning coach. Generate a complete periodized training plan.

${methodologyContext ? `${methodologyContext}\n` : ''}**Requirements:**
- Sport: ${sport || 'general fitness'}
- Goal: ${goal || 'improve performance'}
- Duration: ${durationWeeks || 12} weeks
- Athlete Level: ${athleteLevel || 'intermediate'}
- Sessions Per Week: ${sessionsPerWeek || 4}
${equipment?.length ? `- Equipment: ${equipment.join(', ')}` : ''}
${injuries ? `- Injuries/Limitations: ${injuries}` : ''}

**Coach Instructions:**
${coachPrompt}

${athleteContext ? `**Athlete Context:**\n${athleteContext}\n` : ''}

Generate a periodized training plan in JSON format with this structure:
{
  "name": "Plan name",
  "sport": "${sport || 'fitness'}",
  "periodization_model": "linear|undulating|block|conjugate",
  "goal_description": "brief goal description",
  "training_blocks": [
    {
      "name": "Block name (e.g., Base Building, Strength Focus)",
      "block_type": "base|build|peak|taper|recovery",
      "duration_weeks": 4,
      "focus_tags": ["strength", "hypertrophy", "etc"],
      "notes": "block-level programming notes",
      "block_weeks": [
        {
          "week_number": 1,
          "is_deload": false,
          "volume_modifier": 1.0,
          "intensity_modifier": 1.0,
          "theme": "week-specific theme or focus"
        }
      ]
    }
  ]
}

Create ${Math.ceil((durationWeeks || 12) / 4)} blocks with appropriate progression. Include deload weeks every 3-4 weeks.
Return ONLY valid JSON, no markdown formatting.`
    }

    const answer = await askClaude({ messages: withHistory(conversationHistory, prompt), maxTokens: 16000 })

    // No plan means Claude asked the coach a question or replied in another shape: the app shows rawText
    const plan = findJsonObject(answer.text)

    // Log to ai_plan_logs
    if (planId) {
      await supabaseClient.from('ai_plan_logs').insert({
        plan_id: planId,
        coach_id: user.id,
        tier,
        action: tier === 2 ? 'modify' : 'generate',
        prompt: prompt.substring(0, 2000),
        response: answer.text.substring(0, 2000),
        model: answer.model,
        tokens_used: answer.inputTokens + answer.outputTokens,
      })
    }

    return json({
      plan,
      rawText: answer.text,
      usage: { input_tokens: answer.inputTokens, output_tokens: answer.outputTokens },
    })
  } catch (error) {
    if (error instanceof ClaudeError) return json({ error: error.message }, error.status)
    console.error('generate-plan error:', error)
    return json({ error: 'Something went wrong. Try again.' }, 500)
  }
})
