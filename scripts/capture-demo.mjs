// Capture only the disposable profile created by the packaged Harness check.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const output = 'analysis/demo'
const dir = mkdtempSync(join(tmpdir(), 'sdt-capture-'))
try {
  execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' })
  execFileSync(process.execPath, ['scripts/ci/real-app-check.mjs'], {
    stdio: 'inherit', env: { ...process.env, SDT_CAPTURE_DIR: dir },
  })
  execFileSync('ffmpeg', [
    '-loglevel', 'error', '-framerate', '1/2', '-i', join(dir, 'frame-%d.png'),
    '-filter_complex', 'split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=bayer',
    '-loop', '0', join(dir, 'demo.gif'),
  ])
  mkdirSync(output, { recursive: true })
  for (const name of ['demo.gif', 'trash.png']) copyFileSync(join(dir, name), join(output, name))
  console.log('Review the synthetic media in', output, 'before updating docs/')
} finally {
  rmSync(dir, { recursive: true, force: true })
}
