; Added directly before MUI_PAGE_DIRECTORY, after the welcome page.
!insertmacro MUI_DIRECTORYPAGE_INTERFACE
!define MUI_PAGE_CUSTOMFUNCTION_SHOW CielDirectory
!define MUI_DIRECTORYPAGE_BGCOLOR "252D42"
!define MUI_DIRECTORYPAGE_TEXTCOLOR "F2F5FB"

; Preserve the native horizontal layout and size, using fractions of the
; actual page height for vertical positions at different display scales.
!macro CielPlace HWND PERCENT
  System::Call 'user32::GetWindowRect(p ${HWND}, p r0)'
  System::Call 'user32::MapWindowPoints(p 0, p $mui.DirectoryPage, p r0, i 2)'
  System::Call '*$0(i .r1, i .r2, i .r3, i .r4)'
  IntOp $3 $3 - $1
  IntOp $4 $4 - $2
  !if "${HWND}" == "$mui.DirectoryPage.Directory"
    IntOp $3 $3 + $1
    StrCpy $1 0
  !endif
  IntOp $2 $5 * ${PERCENT}
  IntOp $2 $2 / 100
  System::Call 'user32::MoveWindow(p ${HWND}, i r1, i r2, i r3, i r4, i 1)'
!macroend

Function CielDirectory
  System::Call 'UXTHEME::SetWindowTheme(p $mui.DirectoryPage.Directory, w "DarkMode_Explorer", p 0)'
  !insertmacro CielButton $mui.DirectoryPage.BrowseButton
  SetCtlColors $mui.DirectoryPage "F2F5FB" "141927"
  SetCtlColors $mui.DirectoryPage.Text "C8D0E5" "141927"
  SetCtlColors $mui.DirectoryPage.SpaceRequired "AEBAD7" "141927"
  SetCtlColors $mui.DirectoryPage.SpaceAvailable "AEBAD7" "141927"
  ShowWindow $mui.DirectoryPage.DirectoryBox 0
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  System::Alloc 16
  Pop $0
  System::Call 'user32::GetClientRect(p $mui.DirectoryPage, p r0)'
  System::Call '*$0(i, i, i, i .r5)'
  ; Shorten the stock explanation so it cannot cover the input.
  System::Call 'user32::GetClientRect(p $mui.DirectoryPage.Text, p r0)'
  System::Call '*$0(i, i, i .r1, i)'
  IntOp $2 $5 / 5
  System::Call 'user32::SetWindowPos(p $mui.DirectoryPage.Text, p 0, i 0, i 0, i r1, i r2, i 22)'
  !insertmacro CielPlace $mui.DirectoryPage.Directory 22
  !insertmacro CielPlace $mui.DirectoryPage.BrowseButton 21
  !insertmacro CielPlace $mui.DirectoryPage.SpaceRequired 42
  !insertmacro CielPlace $mui.DirectoryPage.SpaceAvailable 50
  System::Free $0
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd
