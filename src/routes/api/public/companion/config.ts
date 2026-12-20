import { createFileRoute } from "@tanstack/react-router";

// Konfigurasi publik untuk aplikasi desktop companion: alamat Supabase yang
// dipakai browser + anon key (keduanya sudah publik di HTML web app), serta
// jalur cadangan lewat web app bila Supabase tidak bisa dihubungi langsung.
export const Route = createFileRoute("/api/public/companion/config")({
  server: {
    handlers: {
      GET: async () => {
        const { CUSTOM_SUPABASE_URL, CUSTOM_SUPABASE_PUBLISHABLE_KEY } = await import(
          "@/supabase-config"
        );
        const url = process.env["CUSTOM_SUPABASE_URL"] || CUSTOM_SUPABASE_URL;
        const key = process.env["CUSTOM_SUPABASE_PUBLISHABLE_KEY"] || CUSTOM_SUPABASE_PUBLISHABLE_KEY;
        return new Response(
          JSON.stringify({ supabaseUrl: url, anonKey: key, proxyPath: "/api/public/companion/sb" }),
          {
            headers: {
              "content-type": "application/json",
              "cache-control": "no-store",
              "access-control-allow-origin": "*",
            },
          },
        );
      },
    },
  },
});
