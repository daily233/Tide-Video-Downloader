Unicode True
RequestExecutionLevel user
ManifestDPIAware true
SetCompressor /SOLID lzma
!include "MUI2.nsh"
!include "../dist/version.nsh"
!define HOSTKEY "Software\Google\Chrome\NativeMessagingHosts\com.daily233.tide"
!define APP "潮汐 · 视频下载助手"
!define REGKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\TideVideoDownloader"
Name "${APP}"
OutFile "..\dist\Tide-Video-Downloader-${VERSION}-Setup.exe"
InstallDir "$LOCALAPPDATA\Tide-Video-Downloader"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APP}"
VIAddVersionKey "FileDescription" "Tide Video Downloader 安装助手"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Tide Video Downloader"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "安装潮汐视频下载助手"
!define MUI_WELCOMEPAGE_TEXT "将为当前用户安装 Chrome 扩展文件，无需管理员权限。$\r$\n$\r$\n安装后需在 Chrome 手动加载扩展。会注册本机更新助手，默认每 12 小时从 GitHub 检查并自动更新扩展，可在设置中关闭。$\r$\n$\r$\n更新前请先完成下载任务。"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "扩展文件已就绪"
!define MUI_FINISHPAGE_TEXT "1. 在 Chrome 地址栏输入 chrome://extensions/ 并回车。$\r$\n$\r$\n2. 打开开发者模式，点击“加载已解压的扩展程序”。$\r$\n$\r$\n3. 选择下面的文件夹。$\r$\n$INSTDIR\Tide$\r$\n$\r$\n从 2.1 升级请先停用旧版，再加载新目录。"
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "打开扩展文件夹"
!define MUI_FINISHPAGE_RUN_FUNCTION OpenFolder
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

Function .onInit
  StrCpy $INSTDIR "$LOCALAPPDATA\Tide-Video-Downloader"
FunctionEnd
Function OpenFolder
  ExecShell "open" "$INSTDIR\Tide"
FunctionEnd
Section "Tide"
  SetOutPath "$INSTDIR\Tide"
  File /r /x installed.json "..\Tide\*"
  File "installed.json"
  SetOutPath "$INSTDIR"
  File "..\dist\TideUpdater.exe"
  File "host.json"
  WriteRegStr HKCU "${HOSTKEY}" "" "$INSTDIR\host.json"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "${REGKEY}" "DisplayName" "${APP}"
  WriteRegStr HKCU "${REGKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${REGKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${REGKEY}" "InstallLocation" "$INSTDIR"
  WriteRegDWORD HKCU "${REGKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${REGKEY}" "NoRepair" 1
SectionEnd
Section "Uninstall"
  !include "../dist/remove.nsh"
  ReadRegStr $0 HKCU "${HOSTKEY}" ""
  StrCmp $0 "$INSTDIR\host.json" 0 +2
  DeleteRegKey HKCU "${HOSTKEY}"
  Delete "$INSTDIR\host.json"
  Delete "$INSTDIR\TideUpdater.exe"
  DeleteRegKey HKCU "${REGKEY}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
