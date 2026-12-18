import { useEffect, useState } from "react";
import { listAbsensiJabatan, registerAbsensiEmployee } from "@/lib/absensi.functions";
import { statusKaryawanOptions } from "@/lib/absensi-ui";

export type RegisteredEmployee = {
  id: string;
  nama: string;
  personalNumber: string;
  unitKerja: string;
  noTelp: string;
};

type RegField = "nama" | "personalNumber" | "unitKerja" | "noTelp" | "jabatanId" | "statusKaryawan";

/**
 * Form Data Pekerja untuk pekerja baru di halaman absensi publik. Setelah disimpan,
 * pekerja langsung masuk Data Pekerja lalu melanjutkan absen seperti pekerja terdaftar.
 * Memakai gaya kelas CSS halaman absensi (.field-group, .field-input, ...).
 */
export function AbsensiNewEmployeeForm({
  slug,
  nama,
  initial,
  unitKerjaList,
  onRegistered,
}: {
  slug: string;
  nama: string;
  initial: { personalNumber: string; unitKerja: string; noTelp: string };
  unitKerjaList: string[];
  onRegistered: (emp: RegisteredEmployee) => void;
}) {
  const [jabatan, setJabatan] = useState<{ id: string; nama: string }[]>([]);
  const [form, setForm] = useState({
    personalNumber: initial.personalNumber,
    unitKerja: initial.unitKerja,
    noTelp: initial.noTelp,
    jabatanId: "",
    statusKaryawan: "",
  });
  const [errors, setErrors] = useState<Partial<Record<RegField, string>>>({});
  const [saving, setSaving] = useState(false);
  const [failMsg, setFailMsg] = useState<string | null>(null);

  useEffect(() => {
    listAbsensiJabatan({ data: { slug } })
      .then((rows) => setJabatan(rows))
      .catch(() => setJabatan([]));
  }, [slug]);

  function set(key: keyof typeof form, value: string) {
    let v = value;
    if (key === "personalNumber") v = value.replace(/\D/g, "").slice(0, 8);
    if (key === "noTelp") v = value.replace(/\D/g, "").slice(0, 15);
    setForm((f) => ({ ...f, [key]: v }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  }

  function validate() {
    const e: Partial<Record<RegField, string>> = {};
    if (nama.trim().length < 3) e.nama = "Isi nama lengkap Anda di kolom Nama di atas.";
    if (!/^\d{8}$/.test(form.personalNumber))
      e.personalNumber = "Personal Number harus 8 digit angka.";
    if (!form.jabatanId) e.jabatanId = "Pilih jabatan.";
    if (!form.unitKerja) e.unitKerja = "Pilih unit kerja.";
    if (!form.statusKaryawan) e.statusKaryawan = "Pilih status karyawan.";
    if (!/^\d{9,15}$/.test(form.noTelp)) e.noTelp = "Nomor telepon hanya angka (9-15 digit).";
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function simpan() {
    setFailMsg(null);
    if (!validate()) return;
    setSaving(true);
    try {
      const res = await registerAbsensiEmployee({ data: { slug, nama, ...form } });
      if (res.ok) onRegistered(res.emp);
      else if (res.field === "nama") setFailMsg(res.message);
      else setErrors((e) => ({ ...e, [res.field]: res.message }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      setFailMsg(
        /ditutup|tidak ditemukan|Terlalu banyak|tidak tersedia/i.test(msg)
          ? msg
          : "Gagal menyimpan data pekerja. Periksa koneksi lalu coba lagi.",
      );
    }
    setSaving(false);
  }

  const err = (k: RegField) => (errors[k] ? <p className="error-text">{errors[k]}</p> : null);

  return (
    <div
      style={{
        border: "1px solid var(--navy-border)",
        borderRadius: 12,
        padding: "14px 14px 4px",
        margin: "4px 0 16px",
        background: "rgba(255,255,255,0.03)",
      }}
    >
      <p style={{ margin: "0 0 4px", fontWeight: 700, color: "var(--gold)", fontSize: 15 }}>
        Data Pekerja Baru
      </p>
      <p style={{ margin: "0 0 14px", fontSize: 12, color: "var(--text-dim)" }}>
        Lengkapi data berikut. Data Anda akan ditambahkan ke Data Pekerja, lalu Anda bisa langsung
        melanjutkan absen.
      </p>
      {errors.nama ? (
        <p className="error-text" style={{ marginTop: -8 }}>
          {errors.nama}
        </p>
      ) : null}

      <div className="field-group">
        <label className="field-label">Personal Number</label>
        <input
          className="field-input"
          placeholder="8 digit angka"
          inputMode="numeric"
          maxLength={8}
          value={form.personalNumber}
          onChange={(e) => set("personalNumber", e.target.value)}
        />
        {err("personalNumber")}
      </div>

      <div className="field-group">
        <label className="field-label">Jabatan</label>
        <select
          className="field-select"
          value={form.jabatanId}
          onChange={(e) => set("jabatanId", e.target.value)}
        >
          <option value="">Pilih jabatan</option>
          {jabatan.map((j) => (
            <option key={j.id} value={j.id}>
              {j.nama}
            </option>
          ))}
        </select>
        {err("jabatanId")}
      </div>

      <div className="field-group">
        <label className="field-label">Unit Kerja</label>
        <select
          className="field-select"
          value={form.unitKerja}
          onChange={(e) => set("unitKerja", e.target.value)}
        >
          <option value="">Pilih unit kerja</option>
          {unitKerjaList.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
        {err("unitKerja")}
      </div>

      <div className="field-group">
        <label className="field-label">Status Karyawan</label>
        <select
          className="field-select"
          value={form.statusKaryawan}
          onChange={(e) => set("statusKaryawan", e.target.value)}
        >
          <option value="">Pilih status karyawan</option>
          {statusKaryawanOptions.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        {err("statusKaryawan")}
      </div>

      <div className="field-group">
        <label className="field-label">Nomor Telepon</label>
        <input
          className="field-input"
          placeholder="08xxxxxxxxxx"
          inputMode="numeric"
          value={form.noTelp}
          onChange={(e) => set("noTelp", e.target.value)}
        />
        {err("noTelp")}
      </div>

      <button
        type="button"
        className="btn-gold"
        disabled={saving}
        onClick={() => void simpan()}
        style={{ marginBottom: 10 }}
      >
        {saving ? "Menyimpan..." : "Simpan ke Data Pekerja & Lanjut Absen"}
      </button>
      {failMsg ? (
        <p className="error-text" style={{ textAlign: "center", margin: "0 0 10px" }}>
          {failMsg}
        </p>
      ) : null}
    </div>
  );
}
