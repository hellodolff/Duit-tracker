import { serve } from "https://deno.land/std@0.224.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

function normalizeSymbol(raw = "") {
  const s = String(raw || "").trim().toUpperCase().replace(/[^A-Z0-9.]/g, "");
  if (!s) return "";
  // IDX saham/ETF biasanya diakhiri .JK di Yahoo Finance.
  return s.includes(".") ? s : `${s}.JK`;
}

async function fetchYahoo(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1d`;
  const res = await fetch(url, {
    headers: {
      "accept": "application/json",
      "user-agent": "Mozilla/5.0",
    },
  });
  if (!res.ok) throw new Error(`Yahoo HTTP ${res.status} untuk ${symbol}`);
  const data = await res.json();
  const meta = data?.chart?.result?.[0]?.meta;
  const price = meta?.regularMarketPrice ?? meta?.previousClose ?? null;
  const name = meta?.shortName || meta?.longName || symbol.replace(/\.JK$/, "");
  const currency = meta?.currency || "IDR";
  if (price == null || Number.isNaN(Number(price))) {
    const err = data?.chart?.error?.description || `Harga tidak ditemukan untuk ${symbol}`;
    throw new Error(err);
  }
  return { symbol: symbol.replace(/\.JK$/, ""), yahoo_symbol: symbol, name, price, currency, source: "yahoo-finance" };
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const url = new URL(req.url);
    const symbolsParam = url.searchParams.get("symbols") || "";
    const symbols = [...new Set(symbolsParam.split(",").map((s) => normalizeSymbol(s)).filter(Boolean))].slice(0, 30);

    if (!symbols.length) {
      return new Response(JSON.stringify({ quotes: [], error: "Parameter symbols wajib diisi, contoh: ?symbols=BBCA,TLKM,RDNX" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const results = await Promise.all(symbols.map(async (symbol) => {
      try {
        return { ok: true, quote: await fetchYahoo(symbol) };
      } catch (error) {
        return { ok: false, symbol: symbol.replace(/\.JK$/, ""), error: String(error?.message || error) };
      }
    }));

    const quotes = results.filter((r) => r.ok).map((r) => {
      const q = r.quote;
      return {
        symbol: q.symbol,
        name: q.name,
        // Aplikasi mengharapkan IDR. Yahoo IDX biasanya IDR.
        price: q.price,
        price_idr: q.currency === "IDR" ? q.price : q.price,
        currency: q.currency,
        source: q.source,
      };
    });
    const errors = results.filter((r) => !r.ok).map((r) => ({ symbol: r.symbol, error: r.error }));

    return new Response(JSON.stringify({ quotes, errors, fetched_at: new Date().toISOString() }), {
      headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "public, max-age=30" },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: String(error?.message || error) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
