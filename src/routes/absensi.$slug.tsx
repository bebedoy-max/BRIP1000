import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  centerLogoStyle,
  compressImage,
  cornerLogoStyle,
  formatDateID,
  themeVars,
  type AbsensiSettings,
} from "@/lib/absensi-ui";
import { AbsensiNewEmployeeForm } from "@/components/AbsensiNewEmployeeForm";
import {
  getAbsensiEmployee,
  getAbsensiEvent,
  matchAbsensiEmployee,
  searchAbsensiEmployees,
  submitAbsensi,
} from "@/lib/absensi.functions";

export const Route = createFileRoute("/absensi/$slug")({
  head: () => ({
    meta: [
      { title: "Absensi Event — BRI BO Pringsewu" },
      {
        name: "description",
        content:
          "Formulir absensi digital event BRI Branch Office Pringsewu: isi data peserta dan ambil foto selfie di lokasi.",
      },
      { property: "og:title", content: "Absensi Event — BRI BO Pringsewu" },
      {
        property: "og:description",
        content: "Absensi digital peserta event BRI Branch Office Pringsewu.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AbsensiPage,
});

const emptyForm = {
  nama: "",
  personalNumber: "",
  unitKerja: "",
  noTelp: "",
  fotoSelfie: null as string | null,
};

type FieldKey = "nama" | "personalNumber" | "unitKerja" | "noTelp" | "fotoSelfie";

type Suggestion = { id: string; nama: string; pnHint: string; unitKerja: string };
type EmployeeDetail = {
  id: string;
  nama: string;
  personalNumber: string;
  unitKerja: string;
  noTelp: string;
};

function AbsensiPage() {
  const { slug } = Route.useParams();
  const [settings, setSettings] = useState<AbsensiSettings | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState<Partial<Record<FieldKey, string | null>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [showPhotoOptions, setShowPhotoOptions] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  /** Pekerja yang dipilih dari saran (dipakai untuk aturan "hanya pekerja terdaftar"). */
  const [picked, setPicked] = useState<Suggestion | null>(null);
  /** Nama tidak ditemukan di Data Pekerja → tawarkan opsi "pekerja baru". */
  const [namaUnknown, setNamaUnknown] = useState(false);
  const [isNewEmployee, setIsNewEmployee] = useState(false);
  /** Pekerja baru baru saja menambahkan dirinya ke Data Pekerja. */
  const [justRegistered, setJustRegistered] = useState(false);
  const [showSuggest, setShowSuggest] = useState(false);
  const namaPickedRef = useRef(false);

  useEffect(() => {
    const term = form.nama.trim();
    if (namaPickedRef.current) {
      namaPickedRef.current = false;
      return;
    }
    if (term.length < 2) {
      setSuggestions([]);
      return;
    }
    let alive = true;
    const t = setTimeout(() => {
      searchAbsensiEmployees({ data: { term, slug } })
        .then((rows) => {
          if (!alive) return;
          setSuggestions(rows as typeof suggestions);
          setShowSuggest(true);
        })
        .catch(() => {});
    }, 220);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [form.nama]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    getAbsensiEvent({ data: { slug } })
      .then((s) => (s ? setSettings(s as AbsensiSettings) : setNotFound(true)))
      .catch(() => setNotFound(true));
    return () => stopCamera();
  }, [slug]);

  useEffect(() => {
    const video = videoRef.current;
    if (!cameraOn || !video || !streamRef.current) return;
    video.srcObject = streamRef.current;
    video.muted = true;
    video.play().catch(() => {});
  }, [cameraOn]);

  async function startCamera() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user" },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOn(true);
      setShowPhotoOptions(false);
      setErrors((prev) => ({ ...prev, fotoSelfie: null }));
    } catch {
      setErrors((prev) => ({
        ...prev,
        fotoSelfie: "Tidak bisa mengakses kamera. Periksa izin kamera pada perangkat.",
      }));
    }
  }

  function stopCamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOn(false);
  }

  function capturePhoto() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    const w = video.videoWidth || video.clientWidth;
    const h = video.videoHeight || video.clientHeight;
    if (!w || !h) {
      setErrors((prev) => ({
        ...prev,
        fotoSelfie: "Kamera belum siap. Tunggu gambar muncul lalu coba lagi.",
      }));
      return;
    }
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
    if (!dataUrl || dataUrl.length < 1000) {
      setErrors((prev) => ({
        ...prev,
        fotoSelfie: "Foto gagal diambil. Coba lagi atau gunakan tombol unggah foto.",
      }));
      return;
    }
    setForm((f) => ({ ...f, fotoSelfie: dataUrl }));
    stopCamera();
  }

  function handleFilePhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setForm((f) => ({ ...f, fotoSelfie: reader.result as string }));
      setErrors((prev) => ({ ...prev, fotoSelfie: null }));
      setShowPhotoOptions(false);
      stopCamera();
    };
    reader.readAsDataURL(file);
  }

  function retakePhoto() {
    setForm((f) => ({ ...f, fotoSelfie: null }));
    setShowPhotoOptions(true);
  }

  /**
   * Isi form dari Data Pekerja. Nama mengikuti database; PN, unit kerja & no. telp
   * terisi otomatis tapi tetap bisa diubah pekerja (data terbaru dari pekerja).
   */
  function applyEmployee(emp: EmployeeDetail) {
    setPicked({ id: emp.id, nama: emp.nama, pnHint: "", unitKerja: emp.unitKerja });
    setNamaUnknown(false);
    setIsNewEmployee(false);
    const units = settings?.unitKerjaList ?? [];
    const unit = units.find((u) => u.toUpperCase() === emp.unitKerja.toUpperCase());
    const nama = emp.nama.toUpperCase();
    setForm((f) => {
      // Nama berubah karena dicocokkan: jangan munculkan saran lagi.
      if (f.nama !== nama) namaPickedRef.current = true;
      return {
        ...f,
        nama,
        personalNumber: emp.personalNumber.replace(/\D/g, "").slice(0, 8) || f.personalNumber,
        unitKerja: unit ?? f.unitKerja,
        noTelp: f.noTelp || emp.noTelp.replace(/\D/g, "").slice(0, 15),
      };
    });
    setErrors((er) => ({ ...er, nama: null, personalNumber: null, unitKerja: null, noTelp: null }));
    setShowSuggest(false);
    setSuggestions([]);
  }

  async function pickSuggestion(s: Suggestion) {
    namaPickedRef.current = true;
    setPicked(s);
    setNamaUnknown(false);
    setIsNewEmployee(false);
    setForm((f) => ({ ...f, nama: s.nama.toUpperCase() }));
    setErrors((er) => ({ ...er, nama: null }));
    setShowSuggest(false);
    setSuggestions([]);
    try {
      const emp = await getAbsensiEmployee({ data: { id: s.id, slug } });
      if (emp) applyEmployee(emp);
    } catch {
      /* data tambahan gagal diambil: pekerja tetap bisa isi manual */
    }
  }

  /** Setelah selesai mengetik nama: ambil otomatis pekerja yang namanya mirip >= 70%. */
  async function autoMatchNama() {
    const nama = form.nama.trim();
    if (picked || nama.length < 3) return;
    try {
      const r = await matchAbsensiEmployee({ data: { nama, slug } });
      if (r.status === "match") applyEmployee(r.emp);
      else if (r.status === "none") setNamaUnknown(true);
      else if (r.status === "ambiguous") {
        setSuggestions(r.candidates);
        setShowSuggest(true);
        setErrors((er) => ({
          ...er,
          nama: "Ada beberapa pekerja dengan nama mirip. Pilih nama Anda dari daftar saran.",
        }));
      }
    } catch {
      /* abaikan: pencocokan tetap dilakukan saat absen dikirim */
    }
  }

  function update(key: keyof typeof emptyForm, value: string) {
    let v = value;
    if (key === "nama") {
      v = value.toUpperCase();
      setPicked(null);
    }
    if (key === "personalNumber") v = value.replace(/\D/g, "").slice(0, 8);
    if (key === "noTelp") v = value.replace(/\D/g, "").slice(0, 15);
    setForm((f) => ({ ...f, [key]: v }));
    setErrors((e) => ({ ...e, [key]: null }));
  }

  function validate(s: AbsensiSettings) {
    const fields = s.fields;
    const errs: Partial<Record<FieldKey, string>> = {};
    if (fields.nama && !form.nama.trim()) errs.nama = "Nama wajib diisi.";
    if (fields.personalNumber) {
      if (!form.personalNumber.trim()) errs.personalNumber = "Personal Number wajib diisi.";
      else if (!/^\d{8}$/.test(form.personalNumber))
        errs.personalNumber = "Personal Number harus 8 digit angka.";
    }
    if (fields.unitKerja && !form.unitKerja) errs.unitKerja = "Pilih unit kerja.";
    if (fields.noTelp) {
      if (!form.noTelp.trim()) errs.noTelp = "Nomor telepon wajib diisi.";
      else if (!/^\d{9,15}$/.test(form.noTelp))
        errs.noTelp = "Nomor telepon hanya angka (9-15 digit).";
    }
    if (fields.fotoSelfie && !form.fotoSelfie)
      errs.fotoSelfie = "Ambil foto selfie terlebih dahulu.";
    setErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    // Pekerja baru: simpan dulu Data Pekerja lewat form di atas.
    if (settings?.rules.onlyEmployees && isNewEmployee && !picked) return;
    if (!settings || !validate(settings)) return;
    setSubmitting(true);
    setSubmitError(null);
    const record: {
      slug: string;
      nama?: string;
      personalNumber?: string;
      unitKerja?: string;
      noTelp?: string;
      fotoSelfie?: string | null;
      employeeId?: string | null;
    } = { slug, employeeId: picked?.id ?? null };
    const fields = settings.fields;
    if (fields.nama) record.nama = form.nama.trim();
    if (fields.personalNumber) record.personalNumber = form.personalNumber.trim();
    if (fields.unitKerja) record.unitKerja = form.unitKerja;
    if (fields.noTelp) record.noTelp = form.noTelp.trim();
    if (fields.fotoSelfie && form.fotoSelfie) {
      record.fotoSelfie = await compressImage(form.fotoSelfie);
    }
    try {
      const res = await submitAbsensi({ data: record });
      if (res.ok) {
        if (res.nama) setForm((f) => ({ ...f, nama: res.nama ?? f.nama }));
        setSubmitted(true);
      } else {
        // Ditolak aturan (bukan pekerja terdaftar / sudah absen): tampilkan di field-nya.
        const field: FieldKey =
          res.field === "personalNumber" && fields.personalNumber ? "personalNumber" : "nama";
        if (res.notRegistered) setNamaUnknown(true);
        setErrors((prev) => ({ ...prev, [field]: res.message }));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      setSubmitError(
        /ditutup|tidak ditemukan/i.test(msg)
          ? msg
          : "Gagal mengirim absensi. Periksa koneksi lalu coba lagi.",
      );
    }
    setSubmitting(false);
  }

  function resetForm() {
    setForm(emptyForm);
    setPicked(null);
    setNamaUnknown(false);
    setIsNewEmployee(false);
    setJustRegistered(false);
    setSubmitted(false);
    setErrors({});
  }

  if (notFound) {
    return (
      <div className="absensi-root">
        <div className="page">
          <div className="page-overlay" />
          <div className="card-wrap">
            <div className="form-card" style={{ textAlign: "center" }}>
              <p className="success-title">Absensi tidak ditemukan</p>
              <p className="success-sub">Tautan absensi tidak valid atau sudah dihapus admin.</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!settings) {
    return (
      <div className="absensi-root">
        <div className="page">
          <div className="page-overlay" />
        </div>
      </div>
    );
  }

  const fields = settings.fields;
  const bgStyle = {
    ...themeVars(settings.themeColor),
    ...(settings.background ? { backgroundImage: `url(${settings.background})` } : {}),
  } as React.CSSProperties;
  const cardStyle = settings.cardBackground
    ? ({ "--card-bg": `url(${settings.cardBackground})` } as React.CSSProperties)
    : undefined;

  return (
    <div className="absensi-root">
      <div className="page" style={bgStyle}>
        <div className="page-overlay" />
        {settings.logoLeft && (
          <img
            className="corner-logo corner-logo-left"
            style={cornerLogoStyle("left", settings)}
            src={settings.logoLeft}
            alt="Logo kiri"
          />
        )}
        {settings.logoRight && (
          <img
            className="corner-logo corner-logo-right"
            style={cornerLogoStyle("right", settings)}
            src={settings.logoRight}
            alt="Logo kanan"
          />
        )}
        <div className="card-wrap">
          <div className="header-block">
            {settings.logo ? (
              <img
                className="logo-free"
                style={centerLogoStyle(settings)}
                src={settings.logo}
                alt="Logo acara"
              />
            ) : (
              <div className="logo-circle">{(settings.officeName || "B").charAt(0)}</div>
            )}

            <h1 className="event-title">{settings.eventName}</h1>
            <p className="event-sub">
              {settings.officeName} &middot; {formatDateID(settings.eventDate)}
            </p>
          </div>

          <div className="form-card" style={cardStyle}>
            {!settings.isOpen ? (
              <div className="success-wrap">
                <p className="success-title">Absensi ditutup</p>
                <p className="success-sub">
                  Panitia sudah menutup absensi untuk acara ini. Hubungi admin acara bila perlu.
                </p>
              </div>
            ) : submitted ? (
              <div className="success-wrap">
                <div className="success-icon">&#10003;</div>
                <p className="success-title">Absensi berhasil dicatat</p>
                <p className="success-sub">
                  Terima kasih, {form.nama || "rekan"}. Selamat mengikuti acara!
                </p>
                <button className="btn-outline" onClick={resetForm} style={{ marginTop: 18 }}>
                  Absen peserta lain
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit}>
                {fields.nama && (
                  <div className="field-group" style={{ position: "relative" }}>
                    <label className="field-label">Nama</label>
                    <input
                      className="field-input"
                      placeholder="Nama lengkap"
                      value={form.nama}
                      autoComplete="off"
                      onChange={(e) => update("nama", e.target.value)}
                      onFocus={() => suggestions.length > 0 && setShowSuggest(true)}
                      onBlur={() => {
                        setTimeout(() => setShowSuggest(false), 150);
                        void autoMatchNama();
                      }}
                      style={{ textTransform: "uppercase" }}
                    />
                    {showSuggest && suggestions.length > 0 && (
                      <ul
                        style={{
                          position: "absolute",
                          zIndex: 30,
                          left: 0,
                          right: 0,
                          margin: "4px 0 0",
                          padding: 4,
                          listStyle: "none",
                          background: "var(--navy-card)",
                          border: "1px solid var(--navy-border)",
                          borderRadius: 10,
                          boxShadow: "0 12px 28px rgba(0,0,0,.35)",
                          maxHeight: 260,
                          overflowY: "auto",
                        }}
                      >
                        {suggestions.map((s, i) => (
                          <li key={`${s.nama}-${i}`}>
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => void pickSuggestion(s)}
                              style={{
                                display: "block",
                                width: "100%",
                                textAlign: "left",
                                padding: "8px 10px",
                                borderRadius: 8,
                                background: "transparent",
                                border: "none",
                                color: "var(--app-text)",
                                cursor: "pointer",
                                fontSize: 14,
                              }}
                            >
                              <span style={{ fontWeight: 600 }}>{s.nama}</span>
                              <span
                                style={{ display: "block", fontSize: 12, color: "var(--text-dim)" }}
                              >
                                {[s.pnHint, s.unitKerja].filter(Boolean).join(" · ")}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    {settings.rules.onlyEmployees && !errors.nama && !picked ? (
                      <p style={{ margin: "6px 0 0", fontSize: 12, color: "var(--text-dim)" }}>
                        Ketik nama lengkap Anda atau pilih dari daftar saran (khusus pekerja
                        terdaftar).
                      </p>
                    ) : null}
                    {errors.nama && <p className="error-text">{errors.nama}</p>}
                    {settings.rules.onlyEmployees && namaUnknown && !picked ? (
                      <label
                        style={{
                          display: "flex",
                          alignItems: "flex-start",
                          gap: 8,
                          marginTop: 8,
                          fontSize: 13,
                          color: "var(--app-text)",
                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={isNewEmployee}
                          onChange={(e) => {
                            setIsNewEmployee(e.target.checked);
                            setErrors((er) => ({ ...er, nama: null }));
                          }}
                          style={{ marginTop: 2, accentColor: "var(--gold)" }}
                        />
                        <span>
                          Saya pekerja baru, belum ada di Data Pekerja.
                          <span
                            style={{ display: "block", fontSize: 12, color: "var(--text-dim)" }}
                          >
                            Isi form data pekerja, lalu lanjutkan absen.
                          </span>
                        </span>
                      </label>
                    ) : null}
                  </div>
                )}

                {justRegistered && picked ? (
                  <p
                    style={{
                      margin: "-6px 0 14px",
                      fontSize: 13,
                      color: "var(--gold)",
                    }}
                  >
                    ✓ Data Anda sudah ditambahkan ke Data Pekerja. Silakan lanjutkan absen.
                  </p>
                ) : null}

                {settings.rules.onlyEmployees && isNewEmployee && !picked ? (
                  <AbsensiNewEmployeeForm
                    slug={slug}
                    nama={form.nama}
                    initial={{
                      personalNumber: form.personalNumber,
                      unitKerja: form.unitKerja,
                      noTelp: form.noTelp,
                    }}
                    unitKerjaList={settings.unitKerjaList || []}
                    onRegistered={(emp) => {
                      applyEmployee(emp);
                      setJustRegistered(true);
                    }}
                  />
                ) : (
                  <>
                    {fields.personalNumber && (
                      <div className="field-group">
                        <label className="field-label">Personal Number</label>
                        <input
                          className="field-input"
                          placeholder="Contoh: 00123456"
                          inputMode="numeric"
                          maxLength={8}
                          value={form.personalNumber}
                          onChange={(e) => update("personalNumber", e.target.value)}
                        />
                        {errors.personalNumber && (
                          <p className="error-text">{errors.personalNumber}</p>
                        )}
                      </div>
                    )}

                    {fields.unitKerja && (
                      <div className="field-group">
                        <label className="field-label">Unit Kerja</label>
                        <select
                          className="field-select"
                          value={form.unitKerja}
                          onChange={(e) => update("unitKerja", e.target.value)}
                        >
                          <option value="">Pilih unit kerja</option>
                          {(settings.unitKerjaList || []).map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                        {errors.unitKerja && <p className="error-text">{errors.unitKerja}</p>}
                      </div>
                    )}

                    {fields.noTelp && (
                      <div className="field-group">
                        <label className="field-label">Nomor Telp.</label>
                        <input
                          className="field-input"
                          placeholder="08xxxxxxxxxx"
                          inputMode="numeric"
                          value={form.noTelp}
                          onChange={(e) => update("noTelp", e.target.value)}
                        />
                        {errors.noTelp && <p className="error-text">{errors.noTelp}</p>}
                      </div>
                    )}

                    {fields.fotoSelfie && (
                      <div className="field-group">
                        <label className="field-label">Foto Selfie di Lokasi</label>
                        <div className="selfie-box">
                          <canvas ref={canvasRef} style={{ display: "none" }} />
                          {form.fotoSelfie ? (
                            <>
                              <img src={form.fotoSelfie} alt="Foto selfie peserta" />
                              <button type="button" className="btn-outline" onClick={retakePhoto}>
                                Ambil ulang foto
                              </button>
                            </>
                          ) : cameraOn ? (
                            <>
                              <video
                                ref={videoRef}
                                autoPlay
                                muted
                                playsInline
                                onLoadedMetadata={() => videoRef.current?.play().catch(() => {})}
                                style={{ transform: "scaleX(-1)" }}
                              />
                              <div className="selfie-actions">
                                <button type="button" className="btn-gold" onClick={capturePhoto}>
                                  Jepret Foto
                                </button>
                                <button type="button" className="btn-outline" onClick={stopCamera}>
                                  Tutup Kamera
                                </button>
                              </div>
                            </>
                          ) : showPhotoOptions ? (
                            <div className="selfie-actions">
                              <button type="button" className="btn-outline" onClick={startCamera}>
                                Kamera
                              </button>
                              <label
                                className="btn-outline"
                                style={{ textAlign: "center", cursor: "pointer" }}
                              >
                                Upload
                                <input
                                  type="file"
                                  accept="image/*"
                                  style={{ display: "none" }}
                                  onChange={handleFilePhoto}
                                />
                              </label>
                              <button
                                type="button"
                                className="btn-outline"
                                onClick={() => setShowPhotoOptions(false)}
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="btn-gold"
                              onClick={() => setShowPhotoOptions(true)}
                            >
                              Ambil Foto
                            </button>
                          )}
                        </div>
                        {errors.fotoSelfie && <p className="error-text">{errors.fotoSelfie}</p>}
                      </div>
                    )}

                    <button className="btn-gold" type="submit" disabled={submitting}>
                      {submitting ? "Mengirim..." : "Kirim Absensi"}
                    </button>
                    {submitError ? (
                      <p className="error-text" style={{ textAlign: "center", marginTop: 8 }}>
                        {submitError}
                      </p>
                    ) : null}
                    {Object.values(errors).some(Boolean) && !submitError ? (
                      <p className="error-text" style={{ textAlign: "center", marginTop: 8 }}>
                        Periksa kembali isian yang bertanda merah.
                      </p>
                    ) : null}
                  </>
                )}
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
