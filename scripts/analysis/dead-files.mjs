// Audit the production import graph and public assets. Historical reports and
// tooling invoked directly by contributors are outside this check.
import { build } from 'esbuild'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const files = dir => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter(item => item.isFile()).map(item => join(item.parentPath, item.name).replaceAll('\\', '/'))
const result = await build({
  entryPoints: ['src/host/index.js', 'src/client/index.js'], bundle: true,
  platform: 'node', loader: { '.css': 'text' }, outdir: 'out', metafile: true, write: false,
})
const unused = files('src').filter(file => !Object.hasOwn(result.metafile.inputs, file))
const refs = ['README.md', 'docs/README.zh-CN.md', 'docs/index.html', 'scripts/banner-to-png.mjs', 'CONTRIBUTING.md']
  .map(path => readFileSync(path, 'utf8')).join('\n')
for (const asset of readdirSync('docs').filter(name => /\.(png|webp|gif|svg)$/.test(name))) {
  if (!refs.includes(asset)) unused.push('docs/' + asset)
}
if (unused.length) {
  console.error('Review unreferenced files:', unused.join(', '))
  process.exitCode = 1
} else console.log('All production modules and top-level documentation images are referenced.')
