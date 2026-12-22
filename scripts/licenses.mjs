// Collects the licences of the libraries that end up in the built app → app/public/licenses.txt
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
const root = new URL('../app/node_modules/', import.meta.url).pathname
const PACKAGES = ['react', 'react-dom', 'scheduler', 'ts-fsrs', 'cubing', 'random-uint-below', '@cubing/lazy-promise', 'workbox-window', 'workbox-core', 'workbox-precaching', 'workbox-routing']
const out = ['Facet uses the following libraries. Facet itself is under the MIT licence.\n']
for (const name of PACKAGES) {
  if (!existsSync(`${root}${name}/package.json`)) { console.warn('not installed:', name); continue }
  const p = JSON.parse(readFileSync(`${root}${name}/package.json`, 'utf8'))
  const repo = (typeof p.repository === 'string' ? p.repository : p.repository?.url ?? p.homepage ?? '').replace(/^git\+/, '').replace(/\.git$/, '')
  const file = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'license'].map((f) => `${root}${name}/${f}`).find(existsSync)
  out.push(`${'='.repeat(72)}\n${p.name} ${p.version}\nLicence: ${p.license}\nSource: ${repo || `https://www.npmjs.com/package/${p.name}`}\n`)
  if (/MPL/.test(p.license)) out.push(`Used unmodified under the Mozilla Public License 2.0: https://www.mozilla.org/MPL/2.0/\nThe source code of this version: https://www.npmjs.com/package/${p.name}/v/${p.version}\n`)
  if (file) out.push(readFileSync(file, 'utf8').trim() + '\n')
}
// Comlink is built into cubing.js and has no package of its own here.
const apache = readFileSync(`${root}typescript/LICENSE`, 'utf8').trim()
if (!apache.includes('Apache License')) throw new Error('the text of Apache-2.0 was not found')
out.push(`${'='.repeat(72)}\nComlink (built into cubing.js as comlink-everywhere)\nCopyright Google LLC\nLicence: Apache-2.0\nSource: https://github.com/GoogleChromeLabs/comlink\n\n${apache}\n`)
writeFileSync(new URL('../app/public/licenses.txt', import.meta.url), out.join('\n'))
