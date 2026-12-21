"""UI modern SuperIT Event Uploader (pywebview + WebView2).

Tampilan ditulis dalam HTML/CSS (folder ``ui/``), logika tetap di Python.
JavaScript memanggil method kelas :class:`Api` lewat ``window.pywebview.api``;
Python mengirim kejadian ke UI dengan ``window.__ev({...})``.
"""

import json
import os
import sys
import threading
import time
from datetime import date
from typing import Any, Callable, Dict, List, Optional

from . import __version__
from .backend import Backend
from .config import Config
from .defaults import APP_NAME
from .drive import Drive
from .faces import FaceEngine
from .processor import _drop_raw_duplicates, collect_all_images, process_event_photos, sync_master_faces

IMAGE_TYPES = (
    "Foto (*.jpg;*.jpeg;*.png;*.webp;*.bmp;*.heic;*.heif;*.arw;*.nef;*.cr2;*.cr3;*.dng;*.raf;*.orf;*.rw2)",
    "RAW Sony (*.arw)",
    "HEIC iPhone (*.heic;*.heif)",
    "Semua file (*.*)",
)


def ui_dir() -> str:
    """Lokasi folder ui/ (saat dari source maupun hasil PyInstaller)."""
    candidates = []
    if getattr(sys, "frozen", False):
        candidates.append(os.path.join(getattr(sys, "_MEIPASS", ""), "superit_companion", "ui"))
        candidates.append(os.path.join(os.path.dirname(sys.executable), "superit_companion", "ui"))
    candidates.append(os.path.join(os.path.dirname(__file__), "ui"))
    for c in candidates:
        if os.path.isfile(os.path.join(c, "index.html")):
            return c
    return candidates[-1]


def _friendly_error(err: Exception) -> str:
    text = str(err).strip() or repr(err)
    if "row-level security" in text or "42501" in text:
        return (
            "Ditolak Supabase (RLS): policy event belum mengizinkan role akun ini. "
            "Jalankan sql/event-admin-access.sql di SQL Editor Supabase, lalu login ulang."
        )
    if "timed out" in text.lower() or "ConnectTimeout" in text:
        return (
            "Server tidak merespons (timeout). Cek koneksi internet, lalu coba lagi. "
            f"Detail: {text}"
        )
    if "Invalid login credentials" in text:
        return "Email atau password admin salah."
    return text


class Api:
    """Method publik di kelas ini bisa dipanggil dari JavaScript."""

    def __init__(self) -> None:
        self._window = None
        self._cfg = Config.load()
        self._backend: Optional[Backend] = None
        self._engine: Optional[FaceEngine] = None
        self._drive: Optional[Drive] = None
        self._events: List[Dict[str, Any]] = []
        self._files: List[str] = []
        self._all_files: List[str] = []
        self._stop = False
        self._busy = ""
        self._lock = threading.Lock()
        self._last_progress = 0.0

    # ---------- komunikasi ke UI ----------
    def _attach(self, window) -> None:
        self._window = window

    def _emit(self, kind: str, **data: Any) -> None:
        if not self._window:
            return
        payload = json.dumps({"type": kind, **data}, default=str)
        try:
            self._window.evaluate_js(f"window.__ev && window.__ev({payload})")
        except Exception:  # noqa: BLE001
            pass

    def _log(self, msg: str) -> None:
        self._emit("log", text=msg, t=time.strftime("%H:%M:%S"))

    def _progress(self, scope: str) -> Callable[[int, int], None]:
        def cb(done: int, total: int) -> None:
            now = time.time()
            if done < total and now - self._last_progress < 0.15:
                return
            self._last_progress = now
            self._emit("progress", scope=scope, done=done, total=total)

        return cb

    def _run(self, name: str, fn: Callable[[], None]) -> Dict[str, Any]:
        with self._lock:
            if self._busy:
                return {"ok": False, "error": f"Masih ada proses berjalan: {self._busy}."}
            self._busy = name

        def worker() -> None:
            try:
                fn()
            except Exception as err:  # noqa: BLE001
                msg = _friendly_error(err)
                self._log(f"ERROR: {msg}")
                self._emit("error", scope=name, text=msg)
            finally:
                with self._lock:
                    self._busy = ""
                self._emit("busy", scope=name, busy=False)

        self._emit("busy", scope=name, busy=True)
        threading.Thread(target=worker, daemon=True).start()
        return {"ok": True}

    def _ensure_drive(self) -> Drive:
        if self._drive is None:
            assert self._backend is not None
            self._drive = Drive(self._cfg.panel_url, lambda force=False: self._backend.token(force))
        return self._drive

    def _need_conn(self) -> Optional[Dict[str, Any]]:
        if not (self._backend and self._engine):
            return {"ok": False, "error": "Hubungkan dulu di halaman Koneksi."}
        return None

    # ---------- state awal ----------
    def init(self) -> Dict[str, Any]:
        c = self._cfg
        return {
            "app": APP_NAME,
            "version": __version__,
            "today": date.today().isoformat(),
            "config": {
                "email": c.admin_email,
                "password": c.admin_password,
                "remember": c.remember_password,
                "panel_url": c.panel_url,
                "threshold": c.match_threshold,
                "small_faces": c.detect_small_faces,
                "supabase_url": c.supabase_url,
            },
            "connected": bool(self._backend and self._engine),
        }

    # ---------- koneksi ----------
    def connect(self, form: Dict[str, Any]) -> Dict[str, Any]:
        def job() -> None:
            c = self._cfg
            c.admin_email = str(form.get("email") or "").strip()
            c.admin_password = str(form.get("password") or "")
            c.remember_password = bool(form.get("remember", True))
            c.panel_url = str(form.get("panel_url") or c.panel_url).strip().rstrip("/")
            c.match_threshold = float(form.get("threshold") or c.match_threshold)
            c.detect_small_faces = bool(form.get("small_faces", True))
            c.save()
            if not c.admin_email or not c.admin_password:
                raise RuntimeError("Email dan password admin wajib diisi.")

            self._emit("conn", state="connecting")
            self._log("Menghubungkan ke server panel…")
            backend = Backend.connect(c, self._log)
            self._emit("server", url=backend.url)
            backend.sign_in(c.admin_email, c.admin_password)
            self._backend = backend
            self._drive = None
            self._log("Login admin berhasil.")

            drive_text, drive_ok = "tidak dapat dihubungi", False
            try:
                st = self._ensure_drive().status()
                if st.get("connected"):
                    drive_text = st.get("email") or st.get("label") or "akun panel"
                    drive_ok = True
                    self._log(f"Google Drive web app siap: {drive_text}")
                else:
                    drive_text = "belum ada akun aktif di web app"
                    self._log("Google Drive belum aktif di web app (menu Google Drive).")
            except Exception as err:  # noqa: BLE001
                self._log(f"Gagal cek Google Drive: {err}")
            self._emit("drive", text=drive_text, ok=drive_ok)

            self._load_events()
            self._load_stats()
            if self._engine is None:
                self._emit("model", state="loading")
                self._log("Memuat model pengenal wajah…")
                self._engine = FaceEngine()
                self._log("Model siap.")
            self._emit("model", state="ready")
            self._emit("conn", state="connected", email=c.admin_email)

        def guarded() -> None:
            try:
                job()
            except Exception:
                if not (self._backend and self._engine):
                    self._emit("conn", state="failed")
                raise

        return self._run("connect", guarded)

    def save_settings(self, form: Dict[str, Any]) -> Dict[str, Any]:
        c = self._cfg
        if "threshold" in form:
            c.match_threshold = max(0.3, min(0.95, float(form["threshold"])))
        if "small_faces" in form:
            c.detect_small_faces = bool(form["small_faces"])
        if "remember" in form:
            c.remember_password = bool(form["remember"])
        c.save()
        return {"ok": True}

    # ---------- wajah master ----------
    def _load_stats(self) -> None:
        if not self._backend:
            return
        try:
            s = self._backend.face_stats()
            self._emit("stats", **s)
        except Exception as err:  # noqa: BLE001
            self._log(f"Gagal memuat statistik wajah: {err}")

    def refresh_stats(self) -> Dict[str, Any]:
        if not self._backend:
            return {"ok": False, "error": "Hubungkan dulu di halaman Koneksi."}
        threading.Thread(target=self._load_stats, daemon=True).start()
        return {"ok": True}

    def start_sync(self) -> Dict[str, Any]:
        err = self._need_conn()
        if err:
            return err

        def job() -> None:
            n = sync_master_faces(self._backend, self._engine, self._log, self._progress("sync"))
            self._load_stats()
            self._emit("sync_done", indexed=n)

        return self._run("sync", job)

    # ---------- event ----------
    def _load_events(self) -> None:
        if not self._backend:
            return
        self._events = self._backend.list_events()
        items = [
            {"id": e["id"], "nama": e.get("nama_event") or "-", "tanggal": e.get("tanggal_mulai") or ""}
            for e in self._events
        ]
        self._emit("events", items=items)
        self._log(f"{len(items)} event dimuat.")

    def reload_events(self) -> Dict[str, Any]:
        if not self._backend:
            return {"ok": False, "error": "Hubungkan dulu di halaman Koneksi."}
        threading.Thread(target=self._safe(self._load_events), daemon=True).start()
        return {"ok": True}

    def _safe(self, fn: Callable[[], None]) -> Callable[[], None]:
        def wrapper() -> None:
            try:
                fn()
            except Exception as err:  # noqa: BLE001
                self._emit("error", scope="bg", text=_friendly_error(err))

        return wrapper

    def _event(self, event_id: str) -> Optional[Dict[str, Any]]:
        return next((e for e in self._events if str(e.get("id")) == str(event_id)), None)

    def create_event(self, form: Dict[str, Any]) -> Dict[str, Any]:
        if not self._backend:
            return {"ok": False, "error": "Hubungkan dulu di halaman Koneksi."}
        nama = str(form.get("nama") or "").strip()
        if not nama:
            return {"ok": False, "error": "Judul event wajib diisi."}
        try:
            row = self._backend.upsert_event(
                nama, str(form.get("deskripsi") or "").strip(), str(form.get("tanggal") or "").strip()
            )
        except Exception as err:  # noqa: BLE001
            return {"ok": False, "error": _friendly_error(err)}
        self._log(f"Event tersimpan: {row.get('nama_event', nama)}")
        self._load_events()
        return {"ok": True, "id": row.get("id")}

    def delete_event(self, event_id: str) -> Dict[str, Any]:
        if not self._backend:
            return {"ok": False, "error": "Hubungkan dulu di halaman Koneksi."}
        event = self._event(event_id)
        if not event:
            return {"ok": False, "error": "Event tidak ditemukan."}

        def job() -> None:
            try:
                file_ids = self._backend.event_photo_file_ids(event["id"])
            except Exception:  # noqa: BLE001
                file_ids = []
            self._log("Menghapus folder & foto event di Google Drive…")
            try:
                info = self._ensure_drive().delete_event_folder(str(event.get("nama_event") or ""), file_ids)
            except Exception as err:  # noqa: BLE001
                raise RuntimeError(
                    f"Folder event di Google Drive gagal dihapus: {err}. "
                    "Data event tidak dihapus agar tidak ada foto tertinggal."
                ) from err
            self._log(
                f"Drive dibersihkan (file: {info.get('deletedFiles', 0)}, "
                f"folder: {'ya' if info.get('folderDeleted') else 'tidak'})."
            )
            self._backend.delete_event(event["id"])
            self._log(f"Event dihapus: {event.get('nama_event')}")
            self._load_events()

        return self._run("delete", job)

    # ---------- file foto ----------
    def _set_files(self, paths: List[str], append: bool = False) -> Dict[str, Any]:
        found = collect_all_images([p for p in paths if p])
        base = list(self._all_files) if append else []
        seen = set(base)
        base += [f for f in found if f not in seen]
        self._all_files = base
        # Mode RAW+JPEG: ARW yang punya JPG kembaran tidak diunggah dobel.
        self._files = _drop_raw_duplicates(base)
        raw_twins = len(base) - len(self._files)
        size = 0
        for f in self._files:
            try:
                size += os.path.getsize(f)
            except OSError:
                pass
        folder = os.path.dirname(self._files[0]) if self._files else ""
        info = {"count": len(self._files), "bytes": size, "folder": folder, "raw_twins": raw_twins}
        self._emit("files", **info)
        return {"ok": True, **info}

    def pick_files(self) -> Dict[str, Any]:
        import webview

        res = self._window.create_file_dialog(
            webview.OPEN_DIALOG, allow_multiple=True, file_types=IMAGE_TYPES
        )
        if not res:
            return {"ok": False}
        return self._set_files(list(res))

    def pick_folder(self) -> Dict[str, Any]:
        import webview

        res = self._window.create_file_dialog(webview.FOLDER_DIALOG)
        if not res:
            return {"ok": False}
        return self._set_files(list(res) if isinstance(res, (list, tuple)) else [res])

    def drop_paths(self, paths: List[str]) -> Dict[str, Any]:
        return self._set_files(paths, append=True)

    def clear_files(self) -> Dict[str, Any]:
        return self._set_files([])

    # ---------- proses ----------
    def start_process(self, event_id: str) -> Dict[str, Any]:
        err = self._need_conn()
        if err:
            return err
        event = self._event(event_id)
        if not event:
            return {"ok": False, "error": "Pilih event terlebih dahulu."}
        if not self._files:
            return {"ok": False, "error": "Belum ada foto dipilih."}
        files = list(self._files)

        def job() -> None:
            self._stop = False
            stats = process_event_photos(
                self._backend,
                self._engine,
                self._ensure_drive(),
                event,
                files,
                self._log,
                self._progress("process"),
                should_stop=lambda: self._stop,
                small_faces=self._cfg.detect_small_faces,
                report=lambda item: self._emit("item", **item),
            )
            self._emit("process_done", **stats)

        return self._run("process", job)

    def stop(self) -> Dict[str, Any]:
        self._stop = True
        self._log("Menghentikan setelah foto yang sedang berjalan…")
        return {"ok": True}

    def open_url(self, url: str) -> Dict[str, Any]:
        import webbrowser

        if str(url).startswith(("http://", "https://")):
            webbrowser.open(url)
        return {"ok": True}


def _bind_drop(window, api: Api) -> None:
    """Seret-lepas file/folder dari Explorer (pywebview ≥ 5 memberi path lengkap)."""
    try:
        from webview.dom import DOMEventHandler
    except Exception:  # noqa: BLE001
        return

    def on_drop(e: Dict[str, Any]) -> None:
        files = (e.get("dataTransfer") or {}).get("files") or []
        paths = [f.get("pywebviewFullPath") for f in files if f.get("pywebviewFullPath")]
        if paths:
            api.drop_paths(paths)

    def noop(_e: Dict[str, Any]) -> None:
        return None

    try:
        doc = window.dom.document
        doc.events.dragenter += DOMEventHandler(noop, True, True)
        doc.events.dragover += DOMEventHandler(noop, True, True, debounce=500)
        doc.events.drop += DOMEventHandler(on_drop, True, True)
    except Exception:  # noqa: BLE001
        pass


def _uitest(window, api: "Api", result: Dict[str, Any]) -> None:
    """Dipakai CI (--uitest): pastikan WebView2 tampil & jembatan JS→Python jalan."""
    try:
        if not window.events.loaded.wait(60):
            result["error"] = "halaman UI tidak termuat dalam 60 detik"
            return
        time.sleep(1.5)
        result["title"] = window.evaluate_js("document.querySelector('.brand b').textContent")
        result["bridge"] = window.evaluate_js(
            "typeof (window.pywebview && window.pywebview.api && window.pywebview.api.init)"
        )
        result["ver"] = window.evaluate_js("document.getElementById('ver').textContent")
        try:
            import webview.platforms.winforms as wf  # type: ignore

            result["renderer"] = getattr(wf, "renderer", "?")
        except Exception as err:  # noqa: BLE001
            result["renderer"] = f"? ({err})"
    except Exception as err:  # noqa: BLE001
        result["error"] = repr(err)
    finally:
        try:
            window.destroy()
        except Exception:  # noqa: BLE001
            pass


def main(uitest: bool = False) -> int:
    import webview

    api = Api()
    index = os.path.join(ui_dir(), "index.html")
    window = webview.create_window(
        f"{APP_NAME} v{__version__}",
        url=index,
        js_api=api,
        width=1280,
        height=820,
        min_size=(1040, 700),
        background_color="#0b1220",
        text_select=False,
    )
    api._attach(window)
    window.events.loaded += lambda: _bind_drop(window, api)
    storage = os.path.join(os.path.expanduser("~"), ".superit-event-uploader-webview")
    gui = "edgechromium" if sys.platform == "win32" else None
    result: Dict[str, Any] = {}
    webview.start(
        _uitest if uitest else None,
        (window, api, result) if uitest else None,
        gui=gui,
        private_mode=False,
        storage_path=storage,
        debug="--debug" in sys.argv,
    )
    if uitest:
        print(f"UITEST {json.dumps(result)}")
        ok = (
            not result.get("error")
            and result.get("bridge") == "function"
            and result.get("renderer") in ("edgechromium", None)
        )
        print("UITEST OK" if ok else "UITEST GAGAL")
        return 0 if ok else 1
    return 0
