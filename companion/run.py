#!/usr/bin/env python3
"""Titik masuk SuperIT Event Uploader. Jalankan: python run.py

Catatan penting: di Windows aplikasi dijalankan dengan pythonw.exe (tanpa
konsol), sehingga sys.stdout/sys.stderr bernilai None. Pustaka insightface &
onnxruntime menulis progres unduhan model ke stdout -> error
"'NoneType' object has no attribute 'write'". Karena itu stdout/stderr
dialihkan ke berkas log sebelum modul apa pun diimpor.
"""

import os
import sys


def _ensure_streams() -> None:
    if sys.stdout is not None and sys.stderr is not None:
        return
    log_dir = os.path.join(os.path.expanduser("~"), ".superit-event-uploader-logs")
    try:
        os.makedirs(log_dir, exist_ok=True)
        stream = open(os.path.join(log_dir, "runtime.log"), "a", encoding="utf-8", buffering=1)
    except OSError:
        stream = open(os.devnull, "w", encoding="utf-8")
    if sys.stdout is None:
        sys.stdout = stream
    if sys.stderr is None:
        sys.stderr = stream


_ensure_streams()

LOG_FILE = os.path.join(os.path.expanduser("~"), ".superit-event-uploader-logs", "runtime.log")


def _unblock_files() -> None:
    """Hapus tanda "diunduh dari internet" (Zone.Identifier) pada DLL aplikasi.

    Zip portable yang diekstrak lewat Windows Explorer menandai semua file.
    .NET Framework (dipakai WebView2 lewat pythonnet) menolak memuat DLL
    bertanda itu, sehingga UI baru gagal dan aplikasi jatuh ke tampilan lama.
    """
    if sys.platform != "win32" or not getattr(sys, "frozen", False):
        return
    root = os.path.dirname(os.path.abspath(sys.executable))
    for base, _dirs, files in os.walk(root):
        for name in files:
            if name.lower().endswith((".dll", ".pyd", ".exe")):
                try:
                    os.remove(os.path.join(base, name) + ":Zone.Identifier")
                except OSError:
                    pass


def _selftest() -> int:
    """Uji cepat hasil build (dipakai GitHub Actions): impor modul & muat model wajah."""
    try:
        import numpy as np

        from superit_companion import __version__
        from superit_companion.backend import Backend  # noqa: F401
        from superit_companion.config import _keyring
        from superit_companion.faces import FaceEngine, bundled_model_root

        root = bundled_model_root()
        print(f"SuperIT Event Uploader {__version__} selftest; model root: {root}")
        if not root:
            print("SELFTEST GAGAL: model wajah bawaan tidak ditemukan")
            return 2
        engine = FaceEngine()
        img = np.full((720, 960, 3), 127, dtype=np.uint8)
        print(f"wajah pada gambar kosong: {len(engine.event_embeddings(img))}")
        from superit_companion.webui import ui_dir

        ui = os.path.join(ui_dir(), "index.html")
        print(f"ui: {ui} ({'ada' if os.path.isfile(ui) else 'TIDAK ADA'})")
        if not os.path.isfile(ui):
            print("SELFTEST GAGAL: berkas UI tidak ditemukan")
            return 3
        import webview  # noqa: F401
        import rawpy

        print(f"rawpy (ARW/RAW): libraw {'.'.join(map(str, rawpy.libraw_version))}")

        import pillow_heif

        print(f"pillow-heif (HEIC): libheif {pillow_heif.libheif_version()}")

        if sys.platform == "win32":
            import clr  # noqa: F401  (pythonnet, dipakai WebView2)
        print(f"keyring: {type(_keyring().get_keyring()).__name__ if _keyring() else 'tidak ada'}")
        print("SELFTEST OK")
        return 0
    except Exception as err:  # noqa: BLE001
        import traceback

        traceback.print_exc()
        print(f"SELFTEST GAGAL: {err}")
        return 1


if __name__ == "__main__":
    if "--selftest" in sys.argv:
        sys.exit(_selftest())
    _unblock_files()
    if "--uitest" in sys.argv:
        try:
            from superit_companion.webui import main as web_main

            sys.exit(web_main(uitest=True))
        except Exception:  # noqa: BLE001
            import traceback

            traceback.print_exc()
            print("UITEST GAGAL")
            sys.exit(1)
    reason = ""
    if "--classic" not in sys.argv:
        try:
            from superit_companion.webui import main as web_main

            web_main()
            sys.exit(0)
        except Exception as err:  # noqa: BLE001 - WebView2 tidak tersedia -> tampilan klasik
            import traceback

            traceback.print_exc()
            reason = f"{type(err).__name__}: {err}"
    from superit_companion.app import main

    main(fallback_reason=reason, log_file=LOG_FILE)
