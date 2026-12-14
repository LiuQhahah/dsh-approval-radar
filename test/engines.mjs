// Guards the one range property that bit this repo.
//
// DSH evaluates `engines.dsh` with semver's `includePrerelease` (dsh-app-boot's
// `unmetRequirements`), so a bare upper bound like `< 0.4.0` still admits
// `0.4.0-rc.1` — an unverified prerelease installs silently. Writing the bound
// as `< 0.4.0-0` excludes every 0.4.0 prerelease while keeping `0.3.0-rc.1`
// installable.
//
// This asserts the range's *shape* rather than evaluating it, deliberately: the
// suite runs with no installed dependencies, so there is no semver to call. A
// shape check still catches the mistake it exists for, because the mistake is
// always the same one — an upper bound written without a `-0` suffix.
//
// Run: node test/engines.mjs
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

const failures = []
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failures.push(`${label}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`)
}

const range = pkg.engines?.dsh
check('engines.dsh is declared as a string', typeof range, 'string')

const terms = typeof range === 'string' ? range.trim().split(/\s+/) : []
const upper = terms.filter(term => term.startsWith('<'))
const lower = terms.filter(term => term.startsWith('>='))

check('exactly one upper bound', upper.length, 1)
check('exactly one lower bound', lower.length, 1)
check('lower bound is the tested minimum', lower[0], '>=0.2.2-rc.5')
check('upper bound excludes prereleases of its version', /-0$/u.test(upper[0] ?? ''), true)

if (failures.length > 0) {
  console.error(`\n${failures.length} failure(s):\n${failures.join('\n')}`)
  process.exit(1)
}
console.log('\nengines: all checks passed')
