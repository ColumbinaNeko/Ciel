@echo off
setlocal EnableExtensions
cd /d "%~dp0.." || exit /b 1
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
set "VSROOT="
if not exist "%VSWHERE%" goto missing
pushd "%ProgramFiles(x86)%\Microsoft Visual Studio\Installer" || goto missing
for /f "usebackq delims=" %%I in (`vswhere.exe -latest -products * -version "[17.0,18.0)" -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VSROOT=%%I"
popd
if not defined VSROOT goto missing
call "%VSROOT%\VC\Auxiliary\Build\vcvars64.bat" >nul
if errorlevel 1 goto missing
if not exist "%WindowsSdkDir%Lib\%WindowsSDKVersion%um\x64\kernel32.lib" goto missing
if not exist "%VCToolsInstallDir%bin\Hostx64\x64\link.exe" goto missing
set "CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_LINKER=%VCToolsInstallDir%bin\Hostx64\x64\link.exe"
set "CARGO_BUILD_TARGET="
set "CARGO_TARGET_DIR="
set "RUSTUP_TOOLCHAIN="
echo MSVC %VCToolsVersion% / Windows SDK %WindowsSDKVersion%
node scripts/check-toolchain.mjs || exit /b 1
if "%~1"=="dev" (
  node node_modules\@tauri-apps\cli\tauri.js dev
  goto done
)
if "%~1"=="build" (
  node node_modules\@tauri-apps\cli\tauri.js build --no-bundle -- --locked
  if errorlevel 1 exit /b 1
)
node scripts/check-toolchain.mjs --binary || exit /b 1
if "%~1"=="bundle" node scripts\bundle-installer.mjs
:done
exit /b %errorlevel%
:missing
echo Missing Visual Studio 2022 C++ x64 tools or Windows SDK. See docs/BUILD.md. 1>&2
exit /b 1
