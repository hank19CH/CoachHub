/** Starting points a coach can edit. The questions were written for this app, not copied from a published screening form.
 * They ask what a coach needs to plan training; nothing here diagnoses or scores risk. */
import type { Question } from '@/utils/questionnaire'

export interface Template { key: string; title: string; about: string; reason: string; questions: Question[] }

const scale = (id: string, text: string, low: string, high: string, max: 5 | 10 = 10): Question => ({ id, type: 'scale', text, max, low, high })

export const TEMPLATES: Template[] = [
  {
    key: 'readiness', title: 'Daily readiness', about: 'Five quick ratings and one question about pain',
    reason: 'To match today\'s session to how you feel.',
    questions: [
      scale('ready', 'How ready do you feel to train?', 'Not at all', 'Fully'),
      scale('sleep', 'How well did you sleep?', 'Badly', 'Very well', 5),
      scale('energy', 'How is your energy?', 'Drained', 'Full', 5),
      scale('sore', 'How sore are you?', 'Not sore', 'Very sore', 5),
      scale('stress', 'How stressed do you feel?', 'Calm', 'Very stressed', 5),
      { id: 'pain', type: 'yes_no', text: 'Does anything hurt?' },
      { id: 'where', type: 'text', text: 'Where, and when do you notice it?', show_if: { id: 'pain', is: 'Yes' } },
    ],
  },
  {
    key: 'weekly', title: 'Weekly check-in', about: 'How the week went and what comes next',
    reason: 'To adjust next week around how this one went.',
    questions: [
      scale('week', 'How did training go this week?', 'Badly', 'Very well'),
      scale('recover', 'How well are you recovering between sessions?', 'Badly', 'Very well'),
      { id: 'well', type: 'text', text: 'What went well?' },
      { id: 'hard', type: 'text', text: 'What was hard?' },
      { id: 'pain', type: 'yes_no', text: 'Did any pain change how you trained?' },
      { id: 'pain_more', type: 'text', text: 'What happened, and what did you change?', show_if: { id: 'pain', is: 'Yes' } },
      { id: 'days', type: 'number', text: 'How many days can you train next week?', unit: 'days' },
    ],
  },
  {
    key: 'injury', title: 'Injury history', about: 'Current problems and past injuries',
    reason: 'To plan training around current and past injuries.',
    questions: [
      { id: 'now', type: 'yes_no', text: 'Do you have an injury or pain now?' },
      { id: 'now_where', type: 'text', text: 'Where is it, and when did it start?', show_if: { id: 'now', is: 'Yes' } },
      { id: 'now_hurts', type: 'text', text: 'Which movements make it worse?', show_if: { id: 'now', is: 'Yes' } },
      { ...scale('now_level', 'How bad is it on a normal training day?', 'Barely there', 'Stops me training'), show_if: { id: 'now', is: 'Yes' } },
      { id: 'care', type: 'yes_no', text: 'Is a doctor or therapist helping you with it?', show_if: { id: 'now', is: 'Yes' } },
      { id: 'limits', type: 'text', text: 'What have they told you to avoid?', show_if: { id: 'care', is: 'Yes' } },
      { id: 'past', type: 'yes_no', text: 'In the past two years, has an injury stopped you training for more than a week?' },
      { id: 'past_what', type: 'text', text: 'What was it, and roughly when?', show_if: { id: 'past', is: 'Yes' } },
      { id: 'past_left', type: 'yes_no', text: 'Does it still affect you?', show_if: { id: 'past', is: 'Yes' } },
      { id: 'past_how', type: 'text', text: 'How?', show_if: { id: 'past_left', is: 'Yes' } },
    ],
  },
  {
    key: 'health', title: 'Health check-in', about: 'Anything that should change how you train',
    reason: 'To know about anything that should change how you train.',
    questions: [
      { id: 'told', type: 'yes_no', text: 'Has a health professional told you to limit or avoid any exercise?' },
      { id: 'told_what', type: 'text', text: 'What should you limit or avoid?', show_if: { id: 'told', is: 'Yes' } },
      { id: 'changed', type: 'yes_no', text: 'Has anything about your health changed in the past few months that affects training?' },
      { id: 'changed_what', type: 'text', text: 'What should your coach know?', show_if: { id: 'changed', is: 'Yes' } },
      scale('sleep', 'How has your sleep been over the past month?', 'Bad', 'Very good', 5),
      scale('stress', 'How stressful has life been over the past month?', 'Calm', 'Very stressful', 5),
      { id: 'else', type: 'text', text: 'Anything else you want your coach to plan around?' },
    ],
  },
  {
    key: 'background', title: 'Training background and goals', about: 'For someone starting with you',
    reason: 'To start your plan at the right level.',
    questions: [
      { id: 'goal', type: 'text', text: 'What do you most want to achieve?' },
      { id: 'by', type: 'date', text: 'Is there a date you are working toward?' },
      { id: 'years', type: 'number', text: 'How long have you trained regularly?', unit: 'years' },
      { id: 'days', type: 'number', text: 'How many days a week can you train?', unit: 'days' },
      { id: 'mins', type: 'one', text: 'How long can a session be?', options: ['30 minutes', '45 minutes', '60 minutes', '90 minutes or more'] },
      { id: 'kit', type: 'many', text: 'What can you use?', options: ['Track', 'Full gym', 'Dumbbells or kettlebells', 'Resistance bands', 'Bodyweight only'] },
      { id: 'recent', type: 'text', text: 'What has your training looked like over the past month?' },
      { id: 'like', type: 'text', text: 'What do you enjoy, and what do you avoid?' },
    ],
  },
]
