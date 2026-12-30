import { execFileSync } from 'node:child_process'
import { statSync } from 'node:fs'

// Import once per fresh process. Exclude process startup from the timer.
for (const file of ['index.js', 'client.js']) {
  const code = `
    global.window = { __ModuleLoader__: { load() {} } }
    const start = performance.now()
    import('./${file}').then(() => console.log(performance.now() - start))
  `
  const times = Array.from({ length: 11 }, () => Number(execFileSync(process.execPath, ['-e', code])))
  times.sort((a, b) => a - b)
  console.log(file, statSync(file).size, 'bytes, median cold import (11 runs):', times[5].toFixed(3), 'ms')
}
