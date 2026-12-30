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
// Leave modest headroom above 0.4.4. Review payload changes before raising limits.
const limits = { 'index.js': 81920, 'client.js': 65536 }
for (const [path, limit] of Object.entries(limits)) {
  const bytes = pack.files.find(file => file.path === path)?.size
  assert.ok(bytes > 0 && bytes <= limit, path + ' measured ' + bytes + ' bytes, limit ' + limit)
}
assert.ok(pack.unpackedSize <= 204800, 'Unpacked package exceeds 200 KiB')
const files = new Set(pack.files.map(file => file.path))
for (const name of [pkg.main, pkg.dsh.bundle.patch, ...Object.values(pkg.exports)]) {
  if (name.includes('*')) continue
  assert.ok(files.has(name.replace(/^\.\//, '')), 'Missing package file: ' + name)
}
for (const lang of ['en', 'zh']) {
  const file = 'locale/' + lang + '.json'
  assert.ok(files.has(file))
  const detail = JSON.parse(readFileSync(file, 'utf8')).meta.detail
  assert.equal(detail, lang === 'en' ? 'README.md' : 'docs/README.zh-CN.md')
  assert.ok(files.has(detail))
  const markdown = readFileSync(detail, 'utf8')
  assert.doesNotMatch(markdown, /<a\s+id=/i)
  for (const asset of ['readme-banner.webp', 'demo.gif', 'trash.png']) assert.ok(markdown.includes(asset))
}
for (const file of files) assert.doesNotMatch(file, /^(src|tests|scripts|node_modules)\//)
console.log(files.size, 'files,', pack.unpackedSize, 'unpacked bytes, no runtime dependencies')
