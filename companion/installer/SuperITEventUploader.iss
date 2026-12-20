; Installer Windows SuperIT Event Uploader (Inno Setup 6).
; Dibangun otomatis oleh .github/workflows/companion-build.yml:
;   ISCC.exe /DAppVersion=1.3.0 /DSourceDir=..\dist\SuperITEventUploader installer\SuperITEventUploader.iss
; Dipasang per pengguna (tanpa hak admin) di %LOCALAPPDATA%\Programs.

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef SourceDir
  #define SourceDir "..\dist\SuperITEventUploader"
#endif
#ifndef OutputDir
  #define OutputDir "..\dist"
#endif

#define AppName "SuperIT Event Uploader"
#define AppExe "SuperITEventUploader.exe"

[Setup]
AppId={{6F4C2A1E-8B3D-4E7A-9C55-2B1D7E0A9F31}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=SuperIT BRI BO Pringsewu
AppPublisherURL=https://www.bripringsewu.web.id
DefaultDirName={localappdata}\Programs\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
OutputDir={#OutputDir}
OutputBaseFilename=SuperITEventUploader-{#AppVersion}-Setup
SetupIconFile=app.ico
UninstallDisplayIcon={app}\{#AppExe}
; ISCC 32-bit: ultra64 + multi-thread kehabisan memori, jadi pakai lzma2/max
; dengan kompresor di proses terpisah.
Compression=lzma2/max
SolidCompression=yes
LZMAUseSeparateProcess=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=yes

[Languages]
; Bahasa Indonesia bukan bahasa resmi bawaan Inno Setup, jadi wizard memakai bahasa Inggris.
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Buat shortcut di Desktop"; GroupDescription: "Shortcut tambahan:"

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[InstallDelete]
; Bersihkan file versi lama agar tidak tercampur.
Type: filesandordirs; Name: "{app}\_internal"

[Icons]
Name: "{group}\{#AppName}"; Filename: "{app}\{#AppExe}"
Name: "{group}\Hapus {#AppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#AppExe}"; Description: "Jalankan {#AppName} sekarang"; Flags: nowait postinstall skipifsilent
