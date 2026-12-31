import { test } from 'node:test'
import assert from 'node:assert/strict'
import { answersToSave, byForm, cleanQuestions, dueSince, formProblem, showAnswer, trends, visible, type AnswerSet, type Question } from '../src/utils/questionnaire'
import { TEMPLATES } from '../src/config/questionnaireTemplates'

const qs: Question[] = [
  { id: 'a', type: 'yes_no', text: 'Hurt?' },
  { id: 'b', type: 'yes_no', text: 'Seen someone?', show_if: { id: 'a', is: 'Yes' } },
  { id: 'c', type: 'text', text: 'Advice?', show_if: { id: 'b', is: 'Yes' } },
]
const ids = (l: Question[]) => l.map(q => q.id).join('')

test('a follow-up shows only after its answer, and hides with the question it follows', () => {
  assert.equal(ids(visible(qs, {})), 'a')
  assert.equal(ids(visible(qs, { a: 'Yes', b: 'Yes' })), 'abc')
  assert.equal(ids(visible(qs, { a: 'No', b: 'Yes' })), 'a')
})

test('what was typed into a question that is hidden again is not saved, nor are blanks', () => {
  assert.deepEqual(answersToSave(qs, { a: 'No', b: 'Yes', c: 'rest' }), { a: 'No' })
  assert.deepEqual(answersToSave(qs, { a: 'Yes', b: 'Yes', c: '  ' }), { a: 'Yes', b: 'Yes' })
})

test('a pick-several answer can open a follow-up', () => {
  const m: Question[] = [{ id: 'm', type: 'many', text: 'Where?', options: ['Knee', 'Hip'] }, { id: 'n', type: 'text', text: 'Which?', show_if: { id: 'm', is: 'Knee' } }]
  assert.equal(ids(visible(m, { m: ['Hip', 'Knee'] })), 'mn')
  assert.equal(ids(visible(m, { m: ['Hip'] })), 'm')
})

test('every template can be saved as it stands', () => {
  for (const t of TEMPLATES) {
    assert.equal(formProblem(t.title, t.reason, t.questions), '', t.key)
    assert.equal(new Set(t.questions.map(q => q.id)).size, t.questions.length, t.key)
  }
})

test('a form with a broken follow-up is refused in words', () => {
  assert.match(formProblem('T', 'R', [qs[1]!, qs[0]!]), /Question 1 follows/)
  assert.match(formProblem('T', 'R', [{ id: 'o', type: 'one', text: 'Pick', options: ['Red', 'Blue'] }, { id: 'p', type: 'text', text: 'Why', show_if: { id: 'o', is: 'Green' } }]), /no longer a choice/)
  assert.match(formProblem('T', '', qs), /why you ask/)
})

test('changing the type drops the old settings', () => {
  assert.deepEqual(cleanQuestions([{ id: 'x', type: 'text', text: ' Hi ', options: ['a'], max: 5, unit: 'kg' }]), [{ id: 'x', type: 'text', text: 'Hi' }])
})

test('once: due until answered. Repeating: due once a round, and missed rounds do not pile up', () => {
  const once = { start_date: '2026-12-28', every_days: null }, week = { start_date: '2026-12-28', every_days: 7 }
  assert.equal(dueSince(once, null, '2026-12-27'), null)
  assert.equal(dueSince(once, null, '2027-02-01'), '2026-12-28')
  assert.equal(dueSince(once, '2026-12-29', '2027-02-01'), null)
  assert.equal(dueSince(week, '2026-12-30', '2027-01-03'), null)
  assert.equal(dueSince(week, '2026-12-30', '2027-01-04'), '2027-01-04')
  assert.equal(dueSince(week, null, '2027-01-20'), '2027-01-18')
  assert.equal(dueSince({ start_date: '2027-03-01', every_days: 28 }, '2027-03-01', '2027-03-29'), '2027-03-29') // across a clock change
})

test('history groups by form, and a reworded question starts its own trend', () => {
  const set = (day: string, value: number, text = 'Sleep'): AnswerSet => ({ id: day, form_id: 'f', title: 'T', asked_by: 'Cat', answered_on: day, questions: [{ id: 's', type: 'scale', text, max: 5 }], answers: { s: value } })
  const sets = [set('2027-01-01', 2), set('2027-01-02', 4), set('2027-01-03', 5, 'Energy')]
  assert.deepEqual(byForm(sets).map(g => g.map(s => s.answered_on)), [['2027-01-03', '2027-01-02', '2027-01-01']])
  assert.deepEqual(trends(sets).map(t => [t.question.text, t.points.map(p => p.value)]), [['Sleep', [2, 4]]])
})

test('skipped questions say so', () => {
  assert.equal(showAnswer(qs[0]!, undefined), 'Skipped')
  assert.equal(showAnswer({ id: 's', type: 'scale', text: '', max: 5 }, 3), '3 of 5')
  assert.equal(showAnswer({ id: 'n', type: 'number', text: '', unit: 'days' }, 0), '0 days')
})
