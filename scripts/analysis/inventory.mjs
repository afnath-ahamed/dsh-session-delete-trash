import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { PLUGIN_VERSION } from '../../index.js'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
assert.equal(PLUGIN_VERSION, pkg.version)
assert.deepEqual(Object.keys(pkg.dependencies ?? {}), [])
const result = JSON.parse(execFileSync(process.execPath, [
  process.env.npm_execpath, 'pack', '--dry-run', '--json', '--ignore-scripts',
], { encoding: 'utf8' }))
const pack = Array.isArray(result) ? result[0] : result[pkg.name]
const files = new Set(pack.files.map(file => file.path))
for (const name of [pkg.main, pkg.dsh.bundle.patch, ...Object.values(pkg.exports)]) {
  if (name.includes('*')) continue
  assert.ok(files.has(name.replace(/^\.\//, '')), 'Missing package file: ' + name)
}
for (const lang of ['en', 'zh']) {
  const file = 'locale/' + lang + '.json'
  assert.ok(files.has(file))
  assert.ok(files.has(JSON.parse(readFileSync(file, 'utf8')).meta.detail))
}
for (const file of files) assert.doesNotMatch(file, /^(src|tests|scripts|node_modules)\//)
console.log(files.size, 'files,', pack.unpackedSize, 'unpacked bytes, no runtime dependencies')
