interface ReadinessDetail {
  sleep_quality: number | null
  energy_level: number | null
  muscle_soreness: number | null
  stress_level: number | null
}

/** The optional answers in one line, leaving out what wasn't answered: "Sleep 4, soreness 2 (of 5)". */
export function describeReadiness(log: ReadinessDetail): string {
  const parts = [
    ['sleep', log.sleep_quality], ['energy', log.energy_level], ['soreness', log.muscle_soreness], ['stress', log.stress_level],
  ].filter(([, v]) => v).map(([name, v]) => `${name} ${v}`)
  if (!parts.length) return ''
  const line = `${parts.join(', ')} (of 5)`
  return line.charAt(0).toUpperCase() + line.slice(1)
}
