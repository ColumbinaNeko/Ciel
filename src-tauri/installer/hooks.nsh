; Ciel installer UI hooks.
; Tauri's NSIS template includes this file right after MUI2.nsh and before the pages are declared,
; so everything defined here wins over the MUI defaults (and can use $(...) LangStrings that the
; custom language files define later).

; Match Ciel's panel and text tokens. Keep directory fields and navigation native.
!define MUI_HEADERIMAGE_RIGHT
!undef /noerrors MUI_BGCOLOR
!define MUI_BGCOLOR "141927"
!undef /noerrors MUI_TEXTCOLOR
!define MUI_TEXTCOLOR "F2F5FB"
!define MUI_INSTFILESPAGE_COLORS "C8D0E5 1C2233"


!define MUI_WELCOMEPAGE_TITLE "$(CIEL_WELCOME_TITLE)"
!define MUI_WELCOMEPAGE_TEXT "$(CIEL_WELCOME_TEXT)"
!define MUI_DIRECTORYPAGE_TEXT_TOP "$(CIEL_DIR_TEXT)"
!define MUI_FINISHPAGE_TITLE "$(CIEL_FINISH_TITLE)"
!define MUI_FINISHPAGE_TEXT "$(CIEL_FINISH_TEXT)"
!define MUI_FINISHPAGE_RUN_TEXT "$(CIEL_FINISH_RUN)"
!define MUI_INSTFILESPAGE_FINISHHEADER_TEXT "$(CIEL_INSTALL_DONE)"
!define MUI_INSTFILESPAGE_FINISHHEADER_SUBTEXT "$(CIEL_INSTALL_DONE_SUB)"

; Tauri defines MUI_FINISHPAGE_SHOWREADME_TEXT (= $(createDesktop)) right before inserting the finish
; page, so its label is overridden through the dedicated pre-finish hook instead of at file top.
; The checkbox remains Tauri's "create desktop shortcut" action.
; Themed checkboxes ignore the MUI foreground colour on dark backgrounds.
; Macro expansion delays the variable references until the finish page exists.
!macro CIEL_FINISH_COLORS
  Function CielFinishColors
    !insertmacro CielChoice $mui.FinishPage.Run
    !insertmacro CielChoice $mui.FinishPage.ShowReadme
  FunctionEnd
!macroend
!macro NSIS_HOOK_PREFINISHPAGE
  ; Tauri defines VERSION here, before the MUI language macros.
  !include "${TAURIDIR}\installer\lang\en.nsh"
  !include "${TAURIDIR}\installer\lang\zh-CN.nsh"
  !insertmacro MUI_FINISHPAGE_INTERFACE
  !insertmacro CIEL_FINISH_COLORS
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW CielFinishColors
  !undef MUI_FINISHPAGE_SHOWREADME_TEXT
  !define MUI_FINISHPAGE_SHOWREADME_TEXT "$(CIEL_FINISH_SHORTCUT)"
!macroend

SetFont "Microsoft YaHei UI" 9
; MUI shows these again when leaving a full-window page. Keep the handles
; valid for its callbacks but remove the decorative controls' paint area.
!macro CielHideDecoration HANDLE
  System::Call 'user32::SetWindowPos(p ${HANDLE}, p 0, i 0, i 0, i 0, i 0, i 150)'
!macroend
!macro CielButton HANDLE
  System::Call 'UXTHEME::SetWindowTheme(p ${HANDLE}, w "DarkMode_Explorer", p 0)'
  Push $0
  Push $1
  Push $2
  Push $3
  System::Alloc 16
  Pop $0
  System::Call 'user32::GetClientRect(p ${HANDLE}, p r0)'
  System::Call '*$0(i, i, i .r1, i .r2)'
  System::Free $0
  IntOp $3 $2 / 3
  IntOp $1 $1 - 1
  IntOp $2 $2 - 1
  System::Call 'gdi32::CreateRoundRectRgn(i 2, i 2, i r1, i r2, i r3, i r3) p .r0'
  System::Call 'user32::SetWindowRgn(p ${HANDLE}, p r0, i 1) i .r1'
  ${If} $1 == 0
    System::Call 'gdi32::DeleteObject(p r0)'
  ${EndIf}
  Pop $3
  Pop $2
  Pop $1
  Pop $0
!macroend

; Scale from actual dialog geometry, not fixed screen pixels.
!macro CielLayout HANDLE ACTION
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  System::Alloc 16
  Pop $0
  System::Call 'user32::GetWindowRect(p ${HANDLE}, p r0)'
  System::Call 'user32::GetParent(p ${HANDLE}) p .r1'
  System::Call 'user32::MapWindowPoints(p 0, p r1, p r0, i 2)'
  System::Call '*$0(i .r1, i .r2, i .r3, i .r4)'
  System::Free $0
  IntOp $3 $3 - $1
  IntOp $4 $4 - $2
  !if "${ACTION}" == "back"
    IntOp $0 $4 / 3
    IntOp $1 $1 - $0
  !else
    IntOp $4 $4 / 3
    IntOp $2 $2 + $4
  !endif
  System::Call 'user32::MoveWindow(p ${HANDLE}, i r1, i r2, i r3, i r4, i 1)'
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
!macroend

; Called after MUI has resolved the child controls for this page.
!macro CielProgress PREFIX
  !insertmacro MUI_INSTFILESPAGE_INTERFACE
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW ${PREFIX}CielProgressShow
  Function ${PREFIX}CielProgressShow
    SetCtlColors $mui.InstFilesPage "F2F5FB" "141927"
    SetCtlColors $mui.InstFilesPage.Text "C8D0E5" "141927"
    !insertmacro CielButton $mui.InstFilesPage.ShowLogButton
    !insertmacro CielLayout $mui.InstFilesPage.ProgressBar progress
    ; Disable the native green theme before applying Win32 COLORREF (BGR).
    System::Call 'UXTHEME::SetWindowTheme(p $mui.InstFilesPage.ProgressBar, w " ", w " ")'
    SendMessage $mui.InstFilesPage.ProgressBar 0x2001 0 0x422D25
    SendMessage $mui.InstFilesPage.ProgressBar 0x0409 0 0xE8937C
  FunctionEnd
!macroend
; Native radio/check themes can override SetCtlColors on dark pages.
!macro CielChoice HANDLE
  System::Call 'UXTHEME::SetWindowTheme(p ${HANDLE}, w "DarkMode_Explorer", p 0)'
  SetCtlColors ${HANDLE} "F2F5FB" "141927"
!macroend

; Keep the native radio's accessible name and keyboard behaviour. The themed
; radio paints black captions, so render its visible label separately.
!macro CielRadioLabel HANDLE TEXT TOP CALLBACK
  Push $0
  nsDialogs::CreateControl STATIC ${WS_CHILD}|${WS_VISIBLE}|${SS_NOTIFY}|${SS_CENTERIMAGE} 0 12u ${TOP} -12u 14u "${TEXT}"
  Pop $0
  Push $1
  System::Call 'user32::IsWindowEnabled(p ${HANDLE}) i .r1'
  ${If} $1 != 0
    SetCtlColors $0 "F2F5FB" "141927"
    ${NSD_OnClick} $0 ${CALLBACK}
  ${Else}
    SetCtlColors $0 "8992A8" "141927"
  ${EndIf}
  Pop $1
  Pop $0
!macroend
!macro CielSelectRadio NAME HANDLE
  Function ${NAME}
    Exch $0
    SendMessage ${HANDLE} ${BM_CLICK} 0 0
    System::Call 'user32::SetFocus(p ${HANDLE})'
    Pop $0
  FunctionEnd
!macroend
!macro CielRadioCallbacks
!insertmacro CielSelectRadio CielSelectFirst $ReinstallFirstOption
!insertmacro CielSelectRadio CielSelectSecond $ReinstallSecondOption
!macroend

!macro CielMaintenance
  SetCtlColors $ReinstallDialog "F2F5FB" "141927"
  SetCtlColors $ReinstallLabel "C8D0E5" "141927"
  !insertmacro CielChoice $ReinstallFirstOption
  !insertmacro CielChoice $ReinstallSecondOption
  !insertmacro CielRadioLabel $ReinstallFirstOption $ReinstallFirstOptionText 30u CielSelectFirst
  !insertmacro CielRadioLabel $ReinstallSecondOption $ReinstallSecondOptionText 50u CielSelectSecond
!macroend

!macro CielUninstallConfirm
  SetCtlColors $ConfirmPageDialog "F2F5FB" "141927"
  SetCtlColors $mui.UnConfirmPage.Text "C8D0E5" "141927"
  SetCtlColors $mui.UnConfirmPage.DirectoryText "AEBAD7" "141927"
  SetCtlColors $mui.UnConfirmPage.Directory "F2F5FB" "252D42"
  !insertmacro CielChoice $DeleteAppDataCheckbox
!macroend

!define MUI_CUSTOMFUNCTION_GUIINIT CielFrame
!define MUI_CUSTOMFUNCTION_UNGUIINIT un.CielFrame
!macro CielFrameInit PREFIX
Function ${PREFIX}CielFrame
  SetCtlColors $HWNDPARENT "F2F5FB" "141927"
  ; Header separator is a separate control in modern_headerbmpr.exe.
  Push $0
  GetDlgItem $0 $HWNDPARENT 1036
  ${If} $0 != 0
    !insertmacro CielHideDecoration $0
  ${EndIf}
  Pop $0
  !insertmacro CielHideDecoration $mui.Branding.Text
  !insertmacro CielHideDecoration $mui.Branding.Background
  !insertmacro CielHideDecoration $mui.Line.Standard
  !insertmacro CielHideDecoration $mui.Line.FullWindow
  !insertmacro CielLayout $mui.Button.Back back
  SendMessage $mui.Button.Next ${WM_SETFONT} $mui.Header.Text.Font 1
  !insertmacro CielButton $mui.Button.Back
  !insertmacro CielButton $mui.Button.Next
  !insertmacro CielButton $mui.Button.Cancel
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 20, *i 1, i 4)'
FunctionEnd
!macroend
!insertmacro CielFrameInit ""
!insertmacro CielFrameInit "un."
