; LaptopGestures-Setup.exe: installs Laptop Gestures for the current user, without administrator rights.
; Built by ../build.sh, which passes VERSION and SIZE_KB. /S installs or uninstalls without questions.
Unicode true
!include MUI2.nsh
!include x64.nsh
!include WinVer.nsh
!include LogicLib.nsh
!include Sections.nsh

!define UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\LaptopGestures"
!define RUN "Software\Microsoft\Windows\CurrentVersion\Run"

Name "Laptop Gestures"
OutFile "..\dist\LaptopGestures-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\LaptopGestures"
RequestExecutionLevel user
SetCompress off                 ; LaptopGestures.exe is compressed already
ShowInstDetails nevershow
ShowUninstDetails nevershow
BrandingText "Laptop Gestures ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Laptop Gestures"
VIAddVersionKey "FileDescription" "Laptop Gestures Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "GPL"

!define MUI_ICON "..\src\LaptopGestures\app.ico"
!define MUI_UNICON "..\src\LaptopGestures\app.ico"
!define MUI_WELCOMEPAGE_TEXT "This installs Laptop Gestures ${VERSION} for you on this PC. An older version is replaced; your settings stay."
!define MUI_COMPONENTSPAGE_NODESC
!define MUI_FINISHPAGE_RUN "$INSTDIR\LaptopGestures.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open Laptop Gestures"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

; Ends a running Laptop Gestures, also one that was started from another folder.
!macro CloseApp un
Function ${un}CloseApp
  System::Call 'kernel32::OpenMutexW(i 0x100000, i 0, w "Local\LaptopGestures-running") p .r0'
  ${If} $0 P<> 0
    System::Call 'kernel32::CloseHandle(p r0)'
    MessageBox MB_OKCANCEL|MB_ICONINFORMATION "Laptop Gestures is running and will be closed now." /SD IDOK IDOK +2
    Abort
    nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM LaptopGestures.exe'
    Pop $0
    Sleep 1500
  ${EndIf}
FunctionEnd
!macroend
!insertmacro CloseApp ""
!insertmacro CloseApp "un."

Section "Laptop Gestures" Main
  SectionIn RO
  Call CloseApp
  SetOutPath "$INSTDIR"
  File "..\dist\LaptopGestures.exe"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\Laptop Gestures.lnk" "$INSTDIR\LaptopGestures.exe"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayName" "Laptop Gestures"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayIcon" "$INSTDIR\LaptopGestures.exe"
  WriteRegStr HKCU "${UNINSTALL}" "Publisher" "Laptop Gestures"
  WriteRegStr HKCU "${UNINSTALL}" "URLInfoAbout" "https://github.com/Htnameh50959/LaptopGestures"
  WriteRegStr HKCU "${UNINSTALL}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNINSTALL}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNINSTALL}" "EstimatedSize" ${SIZE_KB}
  WriteRegDWORD HKCU "${UNINSTALL}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL}" "NoRepair" 1
SectionEnd

Section "Shortcut on the desktop" Desktop
SectionEnd
Section "Start with Windows (gestures work only while it runs)" Startup
SectionEnd

Section "-options"
  ${If} ${SectionIsSelected} ${Desktop}
    CreateShortcut "$DESKTOP\Laptop Gestures.lnk" "$INSTDIR\LaptopGestures.exe"
  ${Else}
    Delete "$DESKTOP\Laptop Gestures.lnk"
  ${EndIf}
  ${If} ${SectionIsSelected} ${Startup}
    WriteRegStr HKCU "${RUN}" "LaptopGestures" '"$INSTDIR\LaptopGestures.exe" --tray'      ; as the app's own switch writes it
  ${Else}
    DeleteRegValue HKCU "${RUN}" "LaptopGestures"
  ${EndIf}
SectionEnd

Function .onInit
  ${IfNot} ${RunningX64}
  ${OrIfNot} ${AtLeastBuild} 19041
    MessageBox MB_OK|MB_ICONSTOP "Laptop Gestures needs 64-bit Windows 11, or Windows 10 version 2004 or newer." /SD IDOK
    Abort
  ${EndIf}
  ; an update keeps what was chosen before
  ReadRegStr $0 HKCU "${UNINSTALL}" "InstallLocation"
  ${If} $0 != ""
    ${IfNot} ${FileExists} "$DESKTOP\Laptop Gestures.lnk"
      !insertmacro UnselectSection ${Desktop}
    ${EndIf}
    ReadRegStr $1 HKCU "${RUN}" "LaptopGestures"
    ${If} $1 == ""
      !insertmacro UnselectSection ${Startup}
    ${EndIf}
  ${EndIf}
FunctionEnd

Section "Uninstall"
  Call un.CloseApp
  ; Puts back Windows' own three- and four-finger gestures, if they were handed over.
  nsExec::Exec '"$INSTDIR\LaptopGestures.exe" --restore-touchpad'
  Pop $0
  Delete "$INSTDIR\LaptopGestures.exe"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\Laptop Gestures.lnk"
  Delete "$DESKTOP\Laptop Gestures.lnk"
  DeleteRegValue HKCU "${RUN}" "LaptopGestures"
  DeleteRegKey HKCU "${UNINSTALL}"
  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also delete your Laptop Gestures settings?" /SD IDNO IDNO keep
    RMDir /r "$LOCALAPPDATA\LaptopGestures"
  keep:
SectionEnd
