"""Deteksi wajah + embedding 512 dimensi (insightface / buffalo_l)."""

import os
import sys
from typing import List, Optional, Tuple

import numpy as np


def _safe_streams() -> None:
    """pythonw.exe (Windows) membuat stdout/stderr = None; insightface menulis
    progres unduhan model ke sana dan gagal dengan NoneType.write."""
    if sys.stdout is not None and sys.stderr is not None:
        return
    try:
        log_dir = os.path.join(os.path.expanduser("~"), ".superit-event-uploader-logs")
        os.makedirs(log_dir, exist_ok=True)
        stream = open(os.path.join(log_dir, "runtime.log"), "a", encoding="utf-8", buffering=1)
    except OSError:
        stream = open(os.devnull, "w", encoding="utf-8")
    if sys.stdout is None:
        sys.stdout = stream
    if sys.stderr is None:
        sys.stderr = stream


def bundled_model_root() -> Optional[str]:
    """Folder berisi models/buffalo_l yang ikut dipaketkan di installer/portable.

    Bila ada, model tidak perlu diunduh lagi saat pertama dipakai (bisa offline).
    """
    bases = []
    if getattr(sys, "frozen", False):
        bases.append(os.path.dirname(sys.executable))
        meipass = getattr(sys, "_MEIPASS", None)
        if meipass:
            bases.append(meipass)
    bases.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    for base in bases:
        if os.path.isfile(os.path.join(base, "models", "buffalo_l", "det_10g.onnx")):
            return base
    return None


class FaceEngine:
    def __init__(self, det_size: int = 640):
        _safe_streams()
        from insightface.app import FaceAnalysis

        # Hanya deteksi + embedding yang dipakai; model landmark/umur/gender dilewati
        # sehingga proses per foto jauh lebih cepat.
        kwargs = {
            "name": "buffalo_l",
            "providers": ["CPUExecutionProvider"],
            "allowed_modules": ["detection", "recognition"],
        }
        root = bundled_model_root()
        if root:
            kwargs["root"] = root
        self.app = FaceAnalysis(**kwargs)
        # Turunkan ambang deteksi agar foto master kecil/terkompresi tidak mudah ditolak.
        # Kualitas tetap disimpan dari det_score supaya admin bisa menilai ulang foto yang lemah.
        self.app.prepare(ctx_id=-1, det_size=(det_size, det_size), det_thresh=0.2)

    @staticmethod
    def _normalize(vec: np.ndarray) -> List[float]:
        norm = np.linalg.norm(vec)
        if norm == 0:
            return vec.astype(float).tolist()
        return (vec / norm).astype(float).tolist()

    def embeddings(self, image: np.ndarray) -> List[List[float]]:
        """Semua wajah pada satu gambar (sekali deteksi pada ukuran asli)."""
        faces = self.app.get(image)
        return [self._normalize(f.normed_embedding) for f in faces]

    def event_embeddings(self, image: np.ndarray, small_faces: bool = True) -> List[List[float]]:
        """Semua wajah pada foto event.

        Foto rombongan sering berisi wajah kecil/jauh yang hilang saat gambar diperkecil
        ke ukuran deteksi (640 px). Dengan ``small_faces`` gambar besar juga dipindai per
        potongan 2x2 (bertumpuk), lalu wajah yang sama dari beberapa potongan digabung.
        """
        h, w = image.shape[:2]
        found: List[Tuple[Tuple[float, float, float, float], np.ndarray]] = []

        def overlaps(a, b) -> bool:
            ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
            iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
            inter = ix * iy
            if inter <= 0:
                return False
            smaller = min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]))
            return smaller > 0 and inter / smaller > 0.4

        def add(faces, ox: int = 0, oy: int = 0, crop=None) -> None:
            # Foto event: ambang lebih ketat agar pola mirip wajah tidak ikut dicocokkan.
            for f in self._usable_faces(faces, min_score=0.5):
                box = getattr(f, "bbox", None)
                if box is None:
                    continue
                gx = (float(box[0]) + ox, float(box[1]) + oy, float(box[2]) + ox, float(box[3]) + oy)
                if crop is not None:
                    # Wajah terpotong di tepi potongan (bukan tepi foto) → embedding jelek.
                    cx1, cy1, cx2, cy2 = crop
                    m = 3
                    if (
                        (gx[0] <= cx1 + m and cx1 > 0)
                        or (gx[1] <= cy1 + m and cy1 > 0)
                        or (gx[2] >= cx2 - m and cx2 < w)
                        or (gx[3] >= cy2 - m and cy2 < h)
                    ):
                        continue
                if any(overlaps(gx, other) for other, _ in found):
                    continue
                vec = np.asarray(f.normed_embedding, dtype=np.float32)
                n = float(np.linalg.norm(vec))
                if n:
                    found.append((gx, vec / n))

        add(self.app.get(image))
        if small_faces and min(h, w) >= 1200:
            tile_w, tile_h = w // 2, h // 2
            ox, oy = tile_w // 4, tile_h // 4
            for row in range(2):
                for col in range(2):
                    x1 = max(0, col * tile_w - ox)
                    y1 = max(0, row * tile_h - oy)
                    x2 = min(w, (col + 1) * tile_w + ox)
                    y2 = min(h, (row + 1) * tile_h + oy)
                    add(self.app.get(image[y1:y2, x1:x2]), x1, y1, (x1, y1, x2, y2))
        return [vec.astype(float).tolist() for _, vec in found]

    def single_embedding(self, image: np.ndarray) -> Optional[List[float]]:
        res = self.single_face(image)
        return res[0] if res else None

    @staticmethod
    def _enhance(image: np.ndarray) -> np.ndarray:
        """Perbaiki kontras lokal + sharpen ringan untuk foto kecil/blur/kompresi."""
        import cv2

        lab = cv2.cvtColor(image, cv2.COLOR_BGR2LAB)
        l_channel, a_channel, b_channel = cv2.split(lab)
        clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
        l_channel = clahe.apply(l_channel)
        enhanced = cv2.cvtColor(cv2.merge((l_channel, a_channel, b_channel)), cv2.COLOR_LAB2BGR)
        blurred = cv2.GaussianBlur(enhanced, (0, 0), 1.0)
        return cv2.addWeighted(enhanced, 1.35, blurred, -0.35, 0)

    @staticmethod
    def _rotations(image: np.ndarray) -> List[np.ndarray]:
        import cv2

        return [
            cv2.rotate(image, cv2.ROTATE_90_CLOCKWISE),
            cv2.rotate(image, cv2.ROTATE_90_COUNTERCLOCKWISE),
            cv2.rotate(image, cv2.ROTATE_180),
        ]

    @staticmethod
    def _tiles(image: np.ndarray) -> List[np.ndarray]:
        """Potong gambar besar agar wajah jauh tidak terlalu mengecil saat dideteksi."""
        h, w = image.shape[:2]
        if min(h, w) < 520:
            return []

        tiles: List[np.ndarray] = []
        for grid in (2, 3):
            tile_w = max(w // grid, 1)
            tile_h = max(h // grid, 1)
            overlap_x = tile_w // 4
            overlap_y = tile_h // 4
            for row in range(grid):
                for col in range(grid):
                    x1 = max(0, col * tile_w - overlap_x)
                    y1 = max(0, row * tile_h - overlap_y)
                    x2 = min(w, (col + 1) * tile_w + overlap_x)
                    y2 = min(h, (row + 1) * tile_h + overlap_y)
                    crop = image[y1:y2, x1:x2]
                    if crop.size and min(crop.shape[:2]) >= 160:
                        tiles.append(crop)
        return tiles

    @staticmethod
    def _usable_faces(faces, min_score: float = 0.12) -> List[object]:
        usable = []
        for face in faces:
            if getattr(face, "normed_embedding", None) is None:
                continue
            score = float(getattr(face, "det_score", 0.0) or 0.0)
            if score >= min_score:
                usable.append(face)
        return usable

    def _detect(self, image: np.ndarray):
        """Deteksi bertahap: asli, peningkatan kualitas, upscale, rotasi, lalu crop scan."""
        import cv2

        attempts: List[Tuple[str, np.ndarray]] = [("asli", image), ("kontras", self._enhance(image))]
        h, w = image.shape[:2]
        for scale in (2.0, 3.0):
            if max(h, w) * scale > 4000:
                break
            resized = cv2.resize(image, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_CUBIC)
            attempts.append((f"upscale {scale:g}x", resized))
            attempts.append((f"upscale {scale:g}x + kontras", self._enhance(resized)))

        attempts.extend(("rotasi", rotated) for rotated in self._rotations(image))
        attempts.extend(("crop", tile) for tile in self._tiles(image))

        for _label, candidate in attempts:
            faces = self._usable_faces(self.app.get(candidate))
            if faces:
                return faces
        return []

    def single_face(self, image: np.ndarray):
        """(embedding, kualitas 0..1) dari wajah utama pada foto master.

        Jika ada beberapa wajah, ambil wajah terbesar/paling yakin (bukan gagal).
        """
        faces = self._detect(image)
        if not faces:
            return None

        def rank(f):
            box = getattr(f, "bbox", None)
            area = 0.0
            if box is not None:
                area = float(max(0.0, box[2] - box[0]) * max(0.0, box[3] - box[1]))
            return area * float(getattr(f, "det_score", 0.0) or 0.0)

        face = max(faces, key=rank)
        score = float(getattr(face, "det_score", 0.0) or 0.0)
        return self._normalize(face.normed_embedding), max(0.0, min(1.0, score))


# Format RAW kamera yang didukung (dibaca lewat LibRaw/rawpy). ARW = Sony.
RAW_EXT = {".arw", ".srf", ".sr2", ".nef", ".nrw", ".cr2", ".cr3", ".dng", ".raf", ".orf", ".rw2", ".pef"}


def is_raw(path) -> bool:
    return isinstance(path, str) and os.path.splitext(path)[1].lower() in RAW_EXT


# Foto iPhone / HP Android modern (HEIF). Dibaca lewat pillow-heif.
HEIC_EXT = {".heic", ".heif", ".hif"}


def is_heic(path) -> bool:
    return isinstance(path, str) and os.path.splitext(path)[1].lower() in HEIC_EXT


def needs_jpeg(path) -> bool:
    """Format yang tidak bisa dipratinjau Drive/browser -> diunggah sebagai JPEG."""
    return is_raw(path) or is_heic(path)


_heif_ready = False


def _enable_heif() -> None:
    global _heif_ready
    if _heif_ready:
        return
    try:
        from pillow_heif import register_heif_opener

        register_heif_opener()
    except Exception:  # noqa: BLE001
        pass
    _heif_ready = True


def read_raw(path: str) -> Optional["np.ndarray"]:
    """Dekode file RAW (mis. Sony .ARW) menjadi gambar BGR 8-bit siap pakai."""
    import rawpy

    with rawpy.imread(path) as raw:
        rgb = raw.postprocess(use_camera_wb=True, output_bps=8, no_auto_bright=False)
    import cv2

    return cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)


def read_image(path_or_bytes) -> Optional["np.ndarray"]:
    import cv2

    if is_raw(path_or_bytes):
        try:
            return read_raw(path_or_bytes)
        except Exception:  # noqa: BLE001
            return None

    _enable_heif()
    try:
        from PIL import Image, ImageOps

        if isinstance(path_or_bytes, (bytes, bytearray)):
            import io

            pil_image = Image.open(io.BytesIO(path_or_bytes))
        else:
            pil_image = Image.open(path_or_bytes)
        pil_image = ImageOps.exif_transpose(pil_image).convert("RGB")
        rgb = np.array(pil_image)
        return cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    except Exception:
        pass

    if isinstance(path_or_bytes, (bytes, bytearray)):
        buf = np.frombuffer(path_or_bytes, dtype=np.uint8)
        return cv2.imdecode(buf, cv2.IMREAD_COLOR)
    return cv2.imread(path_or_bytes)
