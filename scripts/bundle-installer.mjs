import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'

// Tauri stamps the executable in place. Only stamp an independent copy.
const target = resolve('src-tauri/target/installer')
mkdirSync(resolve(target, 'release'), { recursive: true })
copyFileSync('src-tauri/target/release/ciel.exe', resolve(target, 'release/ciel.exe'))
// Tauri loads WebView2Loader.dll next to the executable, so the installer payload must carry it
// too (see bundle.resources in the config). A clean CI checkout has no copy at target/release:
// webview2-com-sys puts one in its build output (and the crate ships one in the cargo registry).
function findWebView2Loader() {
  const releaseDir = resolve('src-tauri/target/release')
  const direct = resolve(releaseDir, 'WebView2Loader.dll')
  if (existsSync(direct)) return direct
  const newest = (paths) => paths
    .filter((file) => existsSync(file))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0]
  const buildRoot = resolve(releaseDir, 'build')
  if (existsSync(buildRoot)) {
    const candidates = []
    for (const entry of readdirSync(buildRoot, { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.startsWith('webview2-com-sys')) continue
      const pkgDir = resolve(buildRoot, entry.name)
      candidates.push(resolve(pkgDir, 'out/x64/WebView2Loader.dll'))
      // cargo 的构建输出常带一层指纹目录：build/webview2-com-sys/<hash>/out/x64/
      for (const child of readdirSync(pkgDir, { withFileTypes: true })) {
        if (child.isDirectory()) candidates.push(resolve(pkgDir, child.name, 'out/x64/WebView2Loader.dll'))
      }
    }
    const fromBuild = newest(candidates)
    if (fromBuild) return fromBuild
  }
  const registryRoot = resolve(process.env.CARGO_HOME || resolve(homedir(), '.cargo'), 'registry/src')
  if (existsSync(registryRoot)) {
    const fromRegistry = []
    for (const index of readdirSync(registryRoot, { withFileTypes: true })) {
      if (!index.isDirectory()) continue
      const indexDir = resolve(registryRoot, index.name)
      for (const crate of readdirSync(indexDir, { withFileTypes: true })) {
        if (!crate.isDirectory() || !crate.name.startsWith('webview2-com-sys-')) continue
        const dll = resolve(indexDir, crate.name, 'x64/WebView2Loader.dll')
        if (existsSync(dll)) fromRegistry.push(dll)
      }
    }
    const found = newest(fromRegistry)
    if (found) return found
  }
  return null
}
const webView2Loader = findWebView2Loader()
if (!webView2Loader) throw new Error('WebView2Loader.dll not found (looked in target/release, webview2-com-sys build output and cargo registry)')
copyFileSync(webView2Loader, resolve(target, 'release/WebView2Loader.dll'))
execFileSync(process.execPath, [
  'node_modules/@tauri-apps/cli/tauri.js', 'bundle', '--ci', '--bundles', 'nsis',
  '--config', 'src-tauri/tauri.installer.conf.json',
], { stdio: 'inherit', env: { ...process.env, CARGO_TARGET_DIR: target } })

// Keep Tauri's maintenance logic and add the missing page display hooks.
const cwd = resolve(target, 'release/nsis/x64')
const template = readFileSync(resolve(cwd, 'installer.nsi'), 'utf8')
function beforePage(page, hook) {
  const marker = '!insertmacro ' + page
  if (template.split(marker).length !== 2) throw Error('Unexpected Tauri page: ' + page)
  return [marker, hook + '\n' + marker]
}
// These dialogs are built by Tauri, not MUI. Style only after the original
// handlers create the controls, preserving selection and data deletion flags.
const maintenance = readFileSync(resolve(cwd, 'pages/reinstall.nsh'), 'utf8')
const show = 'nsDialogs::Show'
const include = String.raw`!include "pages\reinstall.nsh"`
const confirm = '!define MUI_PAGE_CUSTOMFUNCTION_SHOW un.ConfirmShow'
const unpage = '!insertmacro MUI_UNPAGE_CONFIRM'
for (const [source, anchor] of [[maintenance, show], [maintenance, '30u 50u -30u 8u'], [maintenance, '30u 70u -30u 8u'], [template, include], [template, confirm], [template, unpage]]) {
  if (source.split(anchor).length !== 2) throw Error('Unexpected Tauri maintenance template: ' + anchor)
}
writeFileSync(resolve(cwd, 'ciel-reinstall.nsh'),
  maintenance
    .replaceAll('$(alreadyInstalledLong)', '$(CIEL_SAME)')
    .replaceAll('$(addOrReinstall)', '$(CIEL_REPAIR)')
    .replaceAll('$(olderOrUnknownVersionInstalled)', '$(CIEL_UPDATE)')
    .replaceAll('$(newerVersionInstalled)', '$(CIEL_DOWNGRADE)')
    .replaceAll('$(uninstallBeforeInstalling)', '$(CIEL_REPLACE)')
    .replaceAll('$(dontUninstall)', '$(CIEL_OVERWRITE)')
    .replace('30u 50u -30u 8u', '0 30u 8u 14u')
    .replace('30u 70u -30u 8u', '0 50u 8u 14u')
    .replace(show, '!insertmacro CielMaintenance\n    ' + show) + '\n!insertmacro CielRadioCallbacks\n')
const script = template
  .replace(include, '!include "ciel-reinstall.nsh"')
  .replace(confirm, confirm + 'Styled')
  .replace(unpage, `${unpage}
Function un.ConfirmShowStyled
  Call un.ConfirmShow
  !insertmacro CielUninstallConfirm
FunctionEnd`)
  .replace(...beforePage('MUI_PAGE_DIRECTORY', '!include "${TAURIDIR}\\installer\\directory.nsh"'))
  .replace(...beforePage('MUI_PAGE_INSTFILES', '!insertmacro CielProgress ""'))
  .replace(...beforePage('MUI_UNPAGE_INSTFILES', '!insertmacro CielProgress "un."'))
// Resolve the old Tauri spelling through the current translation in both languages.
  .replaceAll('LangString choowHowToInstall 0 ""', 'LangString choowHowToInstall 0 "$(chooseHowToInstall)"')
writeFileSync(resolve(cwd, 'ciel.nsi'), script)
const cache = resolve(process.env.LOCALAPPDATA, 'tauri')
const tools = readdirSync(cache).filter(name => /^NSIS-\d+(\.\d+)*$/.test(name))
  .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
if (!tools.length) throw Error('Cannot locate Tauri NSIS tools')
const nsis = resolve(cache, tools.at(-1))
execFileSync(resolve(nsis, 'makensis.exe'), ['/V2', '/INPUTCHARSET', 'UTF8', 'ciel.nsi'], {
  cwd, stdio: 'inherit', env: { ...process.env, NSISDIR: nsis }
})
const version = JSON.parse(readFileSync('package.json', 'utf8')).version
renameSync(resolve(cwd, 'nsis-output.exe'), resolve(target, 'release/bundle/nsis', `Ciel_${version}_x64-setup.exe`))
