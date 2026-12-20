"""Akses Supabase memakai akun admin (bukan service role)."""

from typing import Any, Callable, Dict, List, Optional, Tuple

import requests
from supabase import create_client, Client

from .config import Config

PROXY_PATH = "/api/public/companion/sb"


def _probe(base: str, key: str, timeout: float) -> Optional[str]:
    """None bila server auth Supabase menjawab, selain itu pesan errornya."""
    try:
        r = requests.get(
            base.rstrip("/") + "/auth/v1/health", headers={"apikey": key}, timeout=timeout
        )
        if r.status_code < 500:
            return None
        return f"HTTP {r.status_code}"
    except requests.RequestException as err:
        return type(err).__name__


def resolve_connection(cfg: Config, log: Callable[[str], None]) -> Tuple[str, str, str]:
    """Tentukan alamat Supabase: ikuti web app, langsung bila bisa, jika tidak lewat web app.

    Mengembalikan (url, anon_key, keterangan_jalur).
    """
    url, key, proxy_path = cfg.supabase_url, cfg.supabase_anon_key, PROXY_PATH
    panel = (cfg.panel_url or "").rstrip("/")
    panel_err = ""
    if panel:
        try:
            r = requests.get(panel + "/api/public/companion/config", timeout=20)
            if r.ok and "json" in r.headers.get("content-type", ""):
                data = r.json()
                url = data.get("supabaseUrl") or url
                key = data.get("anonKey") or key
                proxy_path = data.get("proxyPath") or proxy_path
            else:
                panel_err = f"HTTP {r.status_code}"
        except requests.RequestException as err:
            panel_err = type(err).__name__
    if panel_err:
        log(f"Konfigurasi dari web app tidak terbaca ({panel_err}); pakai bawaan aplikasi.")

    direct_err = _probe(url, key, 10)
    if direct_err is None:
        return url, key, "langsung"
    log(f"Server data tidak bisa dihubungi langsung ({direct_err}). Mencoba lewat web app…")

    if panel:
        via = panel + proxy_path
        proxy_err = _probe(via, key, 30)
        if proxy_err is None:
            return via, key, "lewat web app"
    else:
        proxy_err = "alamat web app kosong"
    raise RuntimeError(
        "Tidak bisa terhubung ke server. "
        f"Langsung: {direct_err}; lewat web app: {proxy_err or panel_err}. "
        "Pastikan internet aktif dan alamat web app benar (bisa dibuka di browser)."
    )


def _is_new_api_key(key: str) -> bool:
    """Kunci format baru Supabase (bukan JWT), mis. sb_publishable_..."""
    return key.startswith(("sb_publishable_", "sb_secret_"))


class Backend:
    def __init__(self, cfg: Config, url: Optional[str] = None, key: Optional[str] = None):
        from supabase.lib.client_options import SyncClientOptions

        self.cfg = cfg
        self.url = url or cfg.supabase_url
        real_key = key or cfg.supabase_anon_key
        new_key = _is_new_api_key(real_key)
        # supabase-py 2.15 hanya menerima kunci berbentuk JWT ("Invalid API key"
        # untuk sb_publishable_...). Pakai placeholder saat membuat client, lalu
        # pasang kunci asli di header — sama seperti web app (auth-middleware.ts).
        self.client: Client = create_client(
            self.url,
            "placeholder.placeholder.placeholder" if new_key else real_key,
            SyncClientOptions(postgrest_client_timeout=60),
        )
        if new_key:
            self.client.supabase_key = real_key
            self.client.options.headers["apiKey"] = real_key
            self.client.options.headers.pop("Authorization", None)
        # Bawaan gotrue: HTTP/2 + batas waktu 5 detik -> sering "timed out" di
        # jaringan lambat. Ganti dengan HTTP/1.1 dan batas waktu lebih longgar.
        try:
            from gotrue.http_clients import SyncClient

            auth = self.client.auth
            auth._http_client = SyncClient(timeout=30.0, follow_redirects=True)
            if new_key:
                for h in list(auth._headers):
                    if h.lower() in ("apikey", "authorization"):
                        auth._headers.pop(h)
                auth._headers["apikey"] = real_key
        except Exception:  # noqa: BLE001
            pass
        self.user_id: Optional[str] = None
        self.access_token: Optional[str] = None

    @classmethod
    def connect(cls, cfg: Config, log: Callable[[str], None]) -> "Backend":
        url, key, via = resolve_connection(cfg, log)
        log(f"Server data terhubung ({via}).")
        return cls(cfg, url, key)

    # ---------- auth ----------
    def sign_in(self, email: str, password: str) -> str:
        res = self.client.auth.sign_in_with_password({"email": email, "password": password})
        if not res.user:
            raise RuntimeError("Login gagal")
        self.user_id = res.user.id
        self.access_token = res.session.access_token if res.session else None
        return res.user.id

    def token(self, force_refresh: bool = False) -> str:
        """Access token terbaru; diperbarui otomatis sebelum kedaluwarsa."""
        import time as _time

        if force_refresh:
            try:
                res = self.client.auth.refresh_session()
                if res and res.session and res.session.access_token:
                    self.access_token = res.session.access_token
                    return self.access_token
            except Exception:
                pass

        session = None
        try:
            session = self.client.auth.get_session()
        except Exception:
            session = None

        if session and getattr(session, "expires_at", None):
            # Refresh proaktif kalau sisa umur token < 5 menit.
            if float(session.expires_at) - _time.time() < 300:
                try:
                    res = self.client.auth.refresh_session()
                    if res and res.session and res.session.access_token:
                        self.access_token = res.session.access_token
                        return self.access_token
                except Exception:
                    pass

        if session and session.access_token:
            self.access_token = session.access_token
        if not self.access_token:
            raise RuntimeError("Sesi admin belum aktif. Klik Hubungkan lagi.")
        return self.access_token


    # ---------- worker faces ----------
    def pending_faces(self) -> List[Dict[str, Any]]:
        res = (
            self.client.table("worker_faces")
            .select("id,worker_id,personal_number,reference_photo_url,status")
            .in_("status", ["pending", "failed"])
            .execute()
        )
        return res.data or []

    def set_face_indexed(
        self, face_id: str, embedding: List[float], quality: Optional[float] = None
    ) -> None:
        payload: Dict[str, Any] = {"embedding": embedding, "status": "indexed", "note": None}
        if quality is not None:
            payload["quality"] = float(quality)
        try:
            self.client.table("worker_faces").update(payload).eq("id", face_id).execute()
        except Exception:
            payload.pop("quality", None)
            self.client.table("worker_faces").update(payload).eq("id", face_id).execute()

    def set_face_failed(self, face_id: str, note: str) -> None:
        self.client.table("worker_faces").update({"status": "failed", "note": note}).eq(
            "id", face_id
        ).execute()

    def indexed_count(self) -> int:
        res = (
            self.client.table("worker_faces")
            .select("id", count="exact")
            .eq("status", "indexed")
            .execute()
        )
        return res.count or 0

    def face_stats(self) -> Dict[str, int]:
        """Ringkasan jumlah pekerja & status index wajah."""

        def count(table: str, column: Optional[str] = None, value: Optional[str] = None) -> int:
            q = self.client.table(table).select("id", count="exact")
            if column:
                q = q.eq(column, value)
            return q.execute().count or 0

        try:
            workers = count("employees")
        except Exception:
            workers = 0
        faces = count("worker_faces")
        indexed = count("worker_faces", "status", "indexed")
        pending = count("worker_faces", "status", "pending")
        failed = count("worker_faces", "status", "failed")
        return {
            "workers": workers,
            "faces": faces,
            "indexed": indexed,
            "pending": pending,
            "failed": failed,
            "no_photo": max(workers - faces, 0),
        }

    def match(self, embedding: List[float]) -> List[Dict[str, Any]]:
        res = self.client.rpc(
            "match_worker_faces",
            {
                "query_embedding": embedding,
                "match_threshold": float(self.cfg.match_threshold),
                "match_count": int(self.cfg.match_count),
            },
        ).execute()
        return res.data or []

    # ---------- roles ----------
    def my_roles(self) -> List[str]:
        """Daftar role akun yang sedang login (dibaca dari tabel user_roles)."""
        if not self.user_id:
            return []
        res = self.client.table("user_roles").select("role").eq("user_id", self.user_id).execute()
        return [r["role"] for r in (res.data or [])]

    def is_event_admin(self) -> bool:
        return any(r in ("it_admin", "event_admin", "superadmin") for r in self.my_roles())

    def require_event_admin(self) -> None:
        if not self.is_event_admin():
            raise PermissionError(
                "Akun ini belum punya role 'it_admin', 'event_admin', atau 'superadmin', "
                "sehingga Supabase menolak perubahan data event (RLS). "
                "Jalankan sql/event-admin-access.sql di SQL Editor Supabase."
            )

    # ---------- events ----------
    def list_events(self) -> List[Dict[str, Any]]:
        res = (
            self.client.table("events")
            .select("id,nama_event,tanggal_mulai,drive_folder_id")
            .order("tanggal_mulai", desc=True)
            .limit(200)
            .execute()
        )
        return res.data or []

    def upsert_event(
        self, nama: str, deskripsi: str, tanggal: str, event_id: Optional[str] = None
    ) -> Dict[str, Any]:
        self.require_event_admin()
        payload = {"nama_event": nama, "deskripsi": deskripsi or None, "tanggal_mulai": tanggal}
        if event_id:
            # postgrest-py: update() sudah mengembalikan baris; .select() tidak tersedia di sini.
            res = self.client.table("events").update(payload).eq("id", event_id).execute()
        else:
            res = self.client.table("events").insert(payload).execute()
        return (res.data or [{}])[0]

    def event_photo_file_ids(self, event_id: str) -> List[str]:
        """Semua drive_file_id foto milik satu event (untuk dihapus di Drive)."""
        res = (
            self.client.table("event_photos")
            .select("drive_file_id")
            .eq("event_id", event_id)
            .limit(5000)
            .execute()
        )
        return [r["drive_file_id"] for r in (res.data or []) if r.get("drive_file_id")]

    def delete_event(self, event_id: str) -> None:
        """Hapus event beserta foto & absensinya (FK ON DELETE CASCADE)."""
        self.require_event_admin()
        self.client.table("events").delete().eq("id", event_id).execute()


    def set_event_folder(self, event_id: str, folder_id: str) -> None:
        self.client.table("events").update({"drive_folder_id": folder_id}).eq(
            "id", event_id
        ).execute()

    def photo_exists(self, drive_file_id: str) -> bool:
        res = (
            self.client.table("event_photos")
            .select("id")
            .eq("drive_file_id", drive_file_id)
            .limit(1)
            .execute()
        )
        return bool(res.data)

    def insert_photo(
        self,
        event_id: str,
        drive_file_id: str,
        drive_view_link: str,
        file_name: str,
        matched_worker_ids: List[str],
    ) -> None:
        self.client.table("event_photos").insert(
            {
                "event_id": event_id,
                "drive_file_id": drive_file_id,
                "drive_view_link": drive_view_link,
                "file_name": file_name,
                "matched_worker_ids": matched_worker_ids,
                "uploaded_by": self.user_id,
            }
        ).execute()
