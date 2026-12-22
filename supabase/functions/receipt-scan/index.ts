import { serve } from "https://deno.land/std@0.224.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MAX_IMAGE_CHARS = 6_000_000;

const SCHEMA = {
  type: "OBJECT",
  properties: {
    amount: { type: "INTEGER", description: "Nominal total yang dibayar dalam Rupiah, tanpa titik." },
    date: { type: "STRING", description: "Tanggal transaksi format YYYY-MM-DD, atau string kosong kalau tidak ada." },
    merchant: { type: "STRING", description: "Nama toko atau perusahaan, maksimal 40 karakter." },
    category: { type: "STRING", description: "Satu nama dari daftar kategori yang diberikan, atau string kosong." },
  },
  required: ["amount"],
};

const PROMPT = `Kamu membaca foto struk belanja Indonesia.
Ambil data berikut:
- amount: angka pada baris berlabel TOTAL atau GRAND TOTAL. Abaikan baris lain seperti SUBTOTAL, POTONGAN, DISKON, KEMBALI, NON TUNAI, ANDA HEMAT, poin, dan harga per item.
- date: tanggal transaksi di struk dalam format YYYY-MM-DD. Tanggal seperti 17.12.26 atau 17/12/2026 berarti 17 Desember 2026. Kosongkan kalau tidak ada.
- merchant: nama toko atau perusahaan di bagian atas struk, maksimal 40 karakter.
- category: pilih satu nama persis dari daftar kategori ini: {CATEGORIES}. Kosongkan kalau tidak ada yang cocok.
Hanya ambil angka dari struk, jangan mengarang. Kalau gambar bukan struk atau nominal tidak terbaca, isi amount dengan 0.`;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function parseAmount(value: unknown) {
  const digits = String(value ?? "").replace(/\D/g, "");
  const amount = digits ? Number(digits) : 0;
  return Number.isSafeInteger(amount) ? amount : 0;
}

function normalize(payload: any) {
  const amount = parseAmount(payload?.amount);
  if (amount <= 0) return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(payload?.date || "") ? payload.date : "";
  const merchant = String(payload?.merchant || "").trim().slice(0, 40);
  const category = String(payload?.category || "").trim().slice(0, 40);
  return { amount, date, merchant, category };
}

const MODEL = "gemini-3.5-flash-lite";

function callGemini(apiKey: string, payload: string) {
  return fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(25000),
      body: payload,
    },
  );
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Gunakan POST." }, 405);

  try {
    const apiKey = Deno.env.get("GEMINI_API_KEY");
    if (!apiKey) return json({ error: "GEMINI_API_KEY belum diset di Supabase secrets." }, 500);

    const body = await req.json().catch(() => null);
    const image = String(body?.image || "");
    const mimeType = String(body?.mimeType || "image/jpeg");
    if (!image) return json({ error: "Foto struk wajib dikirim." }, 400);
    if (image.length > MAX_IMAGE_CHARS) return json({ error: "Foto terlalu besar." }, 413);
    if (!/^image\/(jpeg|png|webp)$/.test(mimeType)) return json({ error: "Format foto tidak didukung." }, 400);

    const categories = Array.isArray(body?.categories)
      ? body.categories.map((name: unknown) => String(name).trim().slice(0, 40)).filter(Boolean).slice(0, 40)
      : [];
    const prompt = PROMPT.replace("{CATEGORIES}", categories.length ? categories.join(", ") : "(tidak ada)");

    const payload = JSON.stringify({
      contents: [{
        parts: [
          { text: prompt },
          { inlineData: { mimeType, data: image } },
        ],
      }],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
        responseSchema: SCHEMA,
      },
    });

    let res = await callGemini(apiKey, payload);
    if (res.status === 503) {
      await res.body?.cancel();
      await new Promise((resolve) => setTimeout(resolve, 1200));
      res = await callGemini(apiKey, payload);
    }

    if (res.status === 429) return json({ error: "Kuota Gemini habis atau terlalu sering. Coba lagi nanti." }, 429);
    if (!res.ok) {
      console.error("Gemini error", res.status, await res.text());
      return json({ error: "Gemini gagal membaca gambar." }, 502);
    }

    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((part: any) => part?.text || "").join("") || "";
    let parsed = null;
    try {
      parsed = normalize(JSON.parse(text || "{}"));
    } catch {
      parsed = null;
    }

    if (!parsed) {
      return json({ error: "Nominal tidak terbaca. Foto terlalu buram atau bukan struk. Coba foto ulang, atau isi manual." }, 422);
    }

    // Hanya field yang dipakai app yang dikembalikan; teks mentah struk tidak pernah dikirim balik.
    return json(parsed);
  } catch (error) {
    console.error("receipt-scan error", error);
    return json({ error: "Gagal membaca struk. Coba lagi." }, 500);
  }
});
