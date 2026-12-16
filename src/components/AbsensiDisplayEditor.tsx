import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { LogoAdjuster } from "@/components/LogoAdjuster";
import {
  centerLogoStyle,
  compressImage,
  cornerLogoStyle,
  defaultAbsensiDisplay as d,
  pickImage,
  themePresets,
  themeVars,
  type AbsensiDisplay,
} from "@/lib/absensi-ui";

type ImageKey = "logo" | "logoLeft" | "logoRight" | "background" | "cardBackground";

const imageFields: { key: ImageKey; label: string; max: number; quality: number }[] = [
  { key: "logo", label: "Logo tengah", max: 400, quality: 0.85 },
  { key: "logoLeft", label: "Logo pojok kiri atas", max: 400, quality: 0.85 },
  { key: "logoRight", label: "Logo pojok kanan atas", max: 400, quality: 0.85 },
  { key: "background", label: "Background", max: 1400, quality: 0.75 },
  { key: "cardBackground", label: "Background kolom absen", max: 900, quality: 0.8 },
];

const devices = {
  desktop: { label: "Komputer", w: 1440, h: 810 },
  mobile: { label: "HP", w: 390, h: 844 },
} as const;
type Device = keyof typeof devices;

/** Pratinjau halaman absensi (skala kecil) memakai CSS yang sama dengan halaman publik. */
function AbsensiPreview({ value, device }: { value: AbsensiDisplay; device: Device }) {
  const { w, h } = devices[device];
  const wrap = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.3);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const update = () => setScale(Math.min(1, el.clientWidth / w));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [w]);

  const pageStyle = {
    ...themeVars(value.themeColor),
    ...(value.background ? { backgroundImage: `url(${value.background})` } : {}),
    minHeight: h,
    height: h,
    overflow: "hidden",
  } as React.CSSProperties;

  return (
    <div ref={wrap} className={device === "mobile" ? "mx-auto w-full max-w-[260px]" : "w-full"}>
      <div
        className="overflow-hidden rounded-lg border border-border/60"
        style={{ height: h * scale }}
      >
        <div
          className="absensi-root pointer-events-none"
          style={{ width: w, transform: `scale(${scale})`, transformOrigin: "top left" }}
          aria-hidden
        >
          <div className="page" style={pageStyle}>
            <div className="page-overlay" />
            {value.logoLeft ? (
              <img
                className="corner-logo corner-logo-left"
                style={cornerLogoStyle("left", value)}
                src={value.logoLeft}
                alt=""
              />
            ) : null}
            {value.logoRight ? (
              <img
                className="corner-logo corner-logo-right"
                style={cornerLogoStyle("right", value)}
                src={value.logoRight}
                alt=""
              />
            ) : null}
            <div className="card-wrap">
              <div className="header-block">
                {value.logo ? (
                  <img
                    className="logo-free"
                    style={centerLogoStyle(value)}
                    src={value.logo}
                    alt=""
                  />
                ) : (
                  <div className="logo-circle">B</div>
                )}
                <h1 className="event-title">NAMA ACARA</h1>
                <p className="event-sub">Nama Kantor · Tanggal</p>
              </div>
              <div
                className="form-card"
                style={
                  {
                    height: 470,
                    ...(value.cardBackground
                      ? { "--card-bg": `url(${value.cardBackground})` }
                      : {}),
                  } as React.CSSProperties
                }
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Editor tampilan absensi (dipakai di pengaturan event dan default tampilan). */
export function AbsensiDisplayEditor({
  value,
  onChange,
}: {
  value: AbsensiDisplay;
  onChange: (patch: Partial<AbsensiDisplay>) => void;
}) {
  const [device, setDevice] = useState<Device>("desktop");

  async function uploadImage(f: (typeof imageFields)[number]) {
    const img = await pickImage();
    if (img)
      onChange({ [f.key]: await compressImage(img, f.max, f.quality) } as Partial<AbsensiDisplay>);
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {imageFields.map((f) => (
          <div key={f.key} className="space-y-2">
            <Label>{f.label}</Label>
            <div className="flex items-center gap-3">
              <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border/60 text-[10px] text-muted-foreground">
                {value[f.key] ? (
                  <img
                    src={value[f.key] as string}
                    alt={f.label}
                    className="size-full object-cover"
                  />
                ) : (
                  "Kosong"
                )}
              </div>
              <div className="flex flex-col gap-1">
                <Button size="sm" variant="secondary" onClick={() => void uploadImage(f)}>
                  Ganti
                </Button>
                {value[f.key] ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => onChange({ [f.key]: null } as Partial<AbsensiDisplay>)}
                  >
                    Hapus
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label>Posisi & ukuran logo</Label>
          <div className="flex gap-1">
            {(Object.keys(devices) as Device[]).map((k) => (
              <Button
                key={k}
                type="button"
                size="sm"
                variant={device === k ? "default" : "outline"}
                onClick={() => setDevice(k)}
              >
                Pratinjau {devices[k].label}
              </Button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="min-w-0 lg:sticky lg:top-4 lg:self-start">
            <AbsensiPreview value={value} device={device} />
          </div>
          <div className="grid min-w-0 gap-3">
            <LogoAdjuster
              label="Logo tengah"
              sizeLabel="Tinggi maksimum"
              value={{ size: value.logoSize, x: value.logoX, y: value.logoY }}
              defaults={{ size: d.logoSize, x: d.logoX, y: d.logoY }}
              onChange={(v) => onChange({ logoSize: v.size, logoX: v.x, logoY: v.y })}
              size={{ min: 16, max: 480 }}
            />
            <LogoAdjuster
              label="Logo pojok kiri atas"
              value={{ size: value.logoLeftSize, x: value.logoLeftX, y: value.logoLeftTop }}
              defaults={{ size: d.logoLeftSize, x: d.logoLeftX, y: d.logoLeftTop }}
              onChange={(v) => onChange({ logoLeftSize: v.size, logoLeftX: v.x, logoLeftTop: v.y })}
              size={{ min: 8, max: 400 }}
              y={{ min: -100, max: 600 }}
            />
            <LogoAdjuster
              label="Logo pojok kanan atas"
              value={{ size: value.logoRightSize, x: value.logoRightX, y: value.logoRightTop }}
              defaults={{ size: d.logoRightSize, x: d.logoRightX, y: d.logoRightTop }}
              onChange={(v) =>
                onChange({ logoRightSize: v.size, logoRightX: v.x, logoRightTop: v.y })
              }
              size={{ min: 8, max: 400 }}
              y={{ min: -100, max: 600 }}
            />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Pratinjau menyesuaikan ukuran layar contoh. Klik Simpan agar perubahan tampil di link
          absensi.
        </p>
      </div>

      <div className="space-y-2">
        <Label>Tema warna aplikasi</Label>
        <div className="flex flex-wrap gap-2">
          {themePresets.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => onChange({ themeColor: t.key })}
              className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
                value.themeColor === t.key ? "border-primary" : "border-border/60"
              }`}
            >
              <span className="inline-block size-4 rounded-full" style={{ background: t.accent }} />
              {t.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
