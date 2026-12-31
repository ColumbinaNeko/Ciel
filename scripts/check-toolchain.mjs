import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const read = file => readFileSync(file, 'utf8').trim()
const run = (file, ...args) => execFileSync(file, args, { encoding: 'utf8' }).trim()
if (process.argv.includes('--binary')) {
  const deps = run('dumpbin.exe', '/nologo', '/dependents', 'src-tauri/target/release/ciel.exe')
  if (/WebView2Loader\.dll|lib(?:gcc|winpthread|stdc\+\+).*\.dll/i.test(deps)) {
    throw Error('Unexpected dynamic loader or MinGW dependency. Rebuild with npm run build:desktop.')
  }
  console.log(deps)
} else {
  const rust = run('rustc', '-vV')
  const host = /^host: (.+)$/m.exec(rust)?.[1]
  const version = /^release: (.+)$/m.exec(rust)?.[1]
  const pinned = /channel\s*=\s*"([^"]+)"/.exec(read('rust-toolchain.toml'))?.[1]
  if (host !== 'x86_64-pc-windows-msvc' || version !== pinned) throw Error('Expected Rust ' + pinned + '-x86_64-pc-windows-msvc')
  const npm = JSON.parse(read('package.json')).packageManager
  const node = read('.node-version')
  const actual = process.env.npm_config_user_agent?.split(' ')[0]
  if (process.versions.node !== node || actual !== npm.replace('@', '/')) {
    throw Error('Expected Node ' + node + ' and ' + npm + '. See docs/BUILD.md.')
  }
  console.log('Node', node, npm, 'Rust', version + '-' + host)
}
