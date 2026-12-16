import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Minus, Plus, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";

export type LogoBox = { size: number; x: number; y: number };

type Range = { min: number; max: number };

const STEPS = [1, 5, 10] as const;

const clamp = (v: number, r: Range) => Math.min(r.max, Math.max(r.min, Math.round(v)));

/**
 * Tombol pengatur logo: geser kiri/kanan/atas/bawah dan perbesar/perkecil
 * dengan langkah 1, 5 atau 10 px. Tombol bisa ditahan untuk mengulang.
 */
export function LogoAdjuster({
  label,
  value,
  onChange,
  defaults,
  size = { min: 8, max: 400 },
  x = { min: -600, max: 600 },
  y = { min: -400, max: 400 },
  sizeLabel = "Ukuran",
  className,
}: {
  label?: string;
  value: LogoBox;
  onChange: (next: LogoBox) => void;
  defaults: LogoBox;
  size?: Range;
  x?: Range;
  y?: Range;
  sizeLabel?: string;
  className?: string;
}) {
  const [step, setStep] = useState<number>(5);
  // Nilai terbaru disimpan di ref supaya tombol yang ditahan tetap akurat.
  const latest = useRef(value);
  latest.current = value;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);

  const apply = (dSize: number, dx: number, dy: number) => {
    const v = latest.current;
    const next = {
      size: clamp(v.size + dSize * step, size),
      x: clamp(v.x + dx * step, x),
      y: clamp(v.y + dy * step, y),
    };
    latest.current = next;
    onChange(next);
  };

  const hold = (dSize: number, dx: number, dy: number) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      // Kunci pointer ke tombol agar tahan-tekan tidak putus saat jari bergeser sedikit.
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* abaikan */
      }
      apply(dSize, dx, dy);
      stop();
      const repeat = (delay: number) => {
        timer.current = setTimeout(() => {
          apply(dSize, dx, dy);
          repeat(70);
        }, delay);
      };
      repeat(400);
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onLostPointerCapture: stop,
    // Keyboard (Enter/Spasi) tetap berfungsi tanpa pointer.
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        apply(dSize, dx, dy);
      }
    },
  });

  const btn =
    "flex size-10 touch-none select-none items-center justify-center rounded-lg border border-input bg-background text-foreground transition hover:bg-secondary active:scale-95";

  return (
    <div className={cn("space-y-3 rounded-xl border border-input p-3", className)}>
      {label ? <p className="text-sm font-medium">{label}</p> : null}

      <div className="flex flex-wrap items-center gap-4">
        {/* Arah geser */}
        <div className="grid grid-cols-3 gap-1" role="group" aria-label="Geser posisi logo">
          <span />
          <button type="button" className={btn} aria-label="Geser ke atas" {...hold(0, 0, -1)}>
            <ArrowUp className="size-4" />
          </button>
          <span />
          <button type="button" className={btn} aria-label="Geser ke kiri" {...hold(0, -1, 0)}>
            <ArrowLeft className="size-4" />
          </button>
          <button
            type="button"
            className={cn(btn, "text-muted-foreground")}
            aria-label="Kembalikan posisi & ukuran awal"
            title="Kembalikan posisi & ukuran awal"
            onClick={() => {
              latest.current = defaults;
              onChange(defaults);
            }}
          >
            <RotateCcw className="size-4" />
          </button>
          <button type="button" className={btn} aria-label="Geser ke kanan" {...hold(0, 1, 0)}>
            <ArrowRight className="size-4" />
          </button>
          <span />
          <button type="button" className={btn} aria-label="Geser ke bawah" {...hold(0, 0, 1)}>
            <ArrowDown className="size-4" />
          </button>
          <span />
        </div>

        <div className="min-w-0 flex-1 space-y-3">
          {/* Ukuran */}
          <div>
            <p className="mb-1 text-xs text-muted-foreground">{sizeLabel}</p>
            <div className="flex items-center gap-2">
              <button type="button" className={btn} aria-label="Perkecil" {...hold(-1, 0, 0)}>
                <Minus className="size-4" />
              </button>
              <span className="min-w-16 text-center text-sm font-semibold tabular-nums">
                {value.size}px
              </span>
              <button type="button" className={btn} aria-label="Perbesar" {...hold(1, 0, 0)}>
                <Plus className="size-4" />
              </button>
            </div>
          </div>

          {/* Langkah */}
          <div>
            <p className="mb-1 text-xs text-muted-foreground">Langkah per klik</p>
            <div className="flex gap-1">
              {STEPS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStep(s)}
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-xs tabular-nums",
                    step === s
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-input hover:bg-secondary",
                  )}
                >
                  {s}px
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <p className="text-xs tabular-nums text-muted-foreground">
        Kiri/kanan: {value.x > 0 ? "+" : ""}
        {value.x}px · Atas/bawah: {value.y > 0 ? "+" : ""}
        {value.y}px
        <span className="block">Tahan tombol untuk menggeser terus.</span>
      </p>
    </div>
  );
}
