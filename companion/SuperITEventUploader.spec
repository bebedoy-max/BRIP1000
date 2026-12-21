# -*- mode: python ; coding: utf-8 -*-
"""Spec PyInstaller untuk SuperIT Event Uploader (mode folder / onedir).

Dipakai GitHub Actions (.github/workflows/companion-build.yml):
    pyinstaller --noconfirm --clean SuperITEventUploader.spec

Hasil: dist/SuperITEventUploader/SuperITEventUploader.exe + folder _internal.
Mode folder dipilih (bukan satu file) agar aplikasi langsung terbuka tanpa
mengekstrak ratusan MB ke folder temp setiap kali dijalankan. Folder models/
(model wajah buffalo_l) disalin di samping EXE oleh workflow.
"""

import os

from PyInstaller.utils.hooks import collect_all, collect_data_files, collect_submodules

datas = []
binaries = []
hiddenimports = []

for pkg in (
    "insightface",
    "onnxruntime",
    "cv2",
    "supabase",
    "gotrue",
    "postgrest",
    "storage3",
    "realtime",
    "supafunc",
    "PIL",
    "keyring",
    "pythonnet",
    "rawpy",
    "pillow_heif",
    "clr_loader",
):
    try:
        d, b, h = collect_all(pkg)
        datas += d
        binaries += b
        hiddenimports += h
    except Exception:
        pass

# pywebview: jangan collect_all (ikut menarik webview.__pyinstaller yang mengimpor
# PyInstaller sendiri dan membuat build gagal). Ambil modul & aset JS-nya saja.
hiddenimports += collect_submodules("webview", filter=lambda n: "__pyinstaller" not in n)
datas += collect_data_files("webview", excludes=["**/__pyinstaller/**"])

hiddenimports += collect_submodules("superit_companion")
hiddenimports += collect_submodules("keyring.backends")
hiddenimports += [
    "tkinter",
    "tkinter.ttk",
    "tkinter.filedialog",
    "tkinter.messagebox",
    "sklearn.utils._typedefs",
    "numpy",
    "requests",
    "win32ctypes.core",
    "clr",
    "webview.platforms.edgechromium",
    "webview.platforms.winforms",
]

# Aset UI (HTML/CSS/JS) bila ada.
if os.path.isdir(os.path.join("superit_companion", "ui")):
    datas += [(os.path.join("superit_companion", "ui"), os.path.join("superit_companion", "ui"))]

icon = os.path.join("installer", "app.ico")

a = Analysis(
    ["run.py"],
    pathex=["."],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    runtime_hooks=[],
    excludes=["matplotlib", "pytest", "notebook", "IPython"],
    noarchive=False,
)

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="SuperITEventUploader",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=icon if os.path.exists(icon) else None,
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name="SuperITEventUploader",
)
