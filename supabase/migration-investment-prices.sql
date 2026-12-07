-- Migrasi harga otomatis investasi (crypto + saham/ETF IDX).
-- Jalankan sekali untuk database yang sudah ada.

alter table public.investments add column if not exists symbol text not null default '';
alter table public.investments add column if not exists market text not null default 'manual';
alter table public.investments add column if not exists auto_price boolean not null default false;
alter table public.investments add column if not exists price_source text not null default 'manual';
alter table public.investments add column if not exists last_price_at timestamptz;
alter table public.investments drop constraint if exists investments_market_check;
alter table public.investments add constraint investments_market_check check (market in ('manual','crypto','idx'));

-- Tidak ada perubahan RLS: kolom baru tetap dilindungi policy investments yang ada.
