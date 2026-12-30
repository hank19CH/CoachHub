/**
 * Type check that fails only on new errors. scripts/type-errors.json lists how many each older file had
 * when this was added; lower a number (or run with --update) as they are fixed.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const LIST = new URL('./type-errors.json', import.meta.url)
const run = spawnSync(process.execPath, ['node_modules/vue-tsc/bin/vue-tsc.js', '--build', '--force'], { encoding: 'utf8', maxBuffer: 1e8 })
const errors = (run.stdout + run.stderr).split('\n').filter(l => /error TS\d+/.test(l))
if (run.error || (run.status !== 0 && !errors.length)) {
  console.error(run.error ?? run.stdout + run.stderr)
  process.exit(1)
}

const now = {}
for (const e of errors) {
  const file = e.split('(')[0]
  now[file] = (now[file] ?? 0) + 1
}
if (process.argv.includes('--update')) {
  writeFileSync(LIST, JSON.stringify(now, null, 2) + '\n')
  process.exit(0)
}
const known = JSON.parse(readFileSync(LIST, 'utf8'))
const worse = Object.keys(now).filter(f => now[f] > (known[f] ?? 0))
for (const f of worse) {
  console.error(`${f}: ${now[f]} type errors, ${known[f] ?? 0} allowed`)
  console.error(errors.filter(e => e.startsWith(f + '(')).join('\n'))
}
console.log(`${errors.length} type errors, ${worse.length ? 'some of them new' : 'none new'}`)
process.exit(worse.length ? 1 : 0)
