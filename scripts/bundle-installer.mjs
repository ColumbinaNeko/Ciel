import { copyFileSync, mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'

// Tauri stamps the executable in place. Only stamp an independent copy.
const target = resolve('src-tauri/target/installer')
mkdirSync(resolve(target, 'release'), { recursive: true })
copyFileSync('src-tauri/target/release/ciel.exe', resolve(target, 'release/ciel.exe'))
// Tauri loads WebView2Loader.dll next to the executable; cargo puts it beside ciel.exe in the
// release dir, so the installer payload must carry it too (see bundle.resources in the config).
copyFileSync('src-tauri/target/release/WebView2Loader.dll', resolve(target, 'release/WebView2Loader.dll'))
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
