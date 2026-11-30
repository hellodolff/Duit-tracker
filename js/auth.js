import { db, friendlySupabaseError } from './db.js';
import { AUTH_ENABLED, PBKDF2_ITERATIONS } from './config.js';
import { uuid, nowISO } from './utils.js';
import { pbkdf2Sha256 } from './pbkdf2.js';

const SESSION_KEY = 'ruang-uang-session';
const GUEST_ID = '00000000-0000-4000-8000-000000000001';

const encoder = new TextEncoder();
const toBase64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const fromBase64 = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));

function randomBytes(length) {
  const bytes = new Uint8Array(length);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
    return bytes;
  }
  // Fallback hanya untuk salt (bukan kunci rahasia). Web Crypto tetap dipakai bila tersedia.
  for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return bytes;
}

async function derive(password, saltBytes) {
  if (globalThis.crypto?.subtle?.deriveBits) {
    const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: saltBytes, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
      key,
      256
    );
    return toBase64(bits);
  }
  // WKWebView iOS tertentu tidak mengekspos crypto.subtle. Fallback murni JS
  // memakai iteration count yang sama agar kompatibel dengan akun lama.
  return toBase64(pbkdf2Sha256(password, saltBytes, PBKDF2_ITERATIONS, 32));
}

function setSession(id) {
  localStorage.setItem(SESSION_KEY, id);
}

function getSessionId() {
  return localStorage.getItem(SESSION_KEY);
}

async function guestUser() {
  let profile = await db.get('profiles', GUEST_ID);
  if (!profile) {
    const now = nowISO();
    profile = {
      id: GUEST_ID,
      full_name: 'Pengguna',
      email: 'pengguna@lokal',
      currency: 'IDR',
      date_format: 'DD/MM/YYYY',
      theme: 'light',
      allow_negative: false,
      created_at: now,
      updated_at: now
    };
    await db.commit({ puts: { profiles: [profile] } });
  }
  return profile;
}

export const auth = {
  async currentUser() {
    if (!AUTH_ENABLED) return guestUser();
    if (db.mode === 'supabase') {
      const client = db.getClient();
      const { data, error } = await client.auth.getUser();
      if (error || !data.user) return null;
      const profiles = await db.getAll('profiles');
      return profiles.find((p) => p.id === data.user.id) || {
        id: data.user.id,
        email: data.user.email,
        full_name: data.user.user_metadata?.full_name || 'Pengguna',
        currency: 'IDR',
        date_format: 'DD/MM/YYYY',
        theme: 'light',
        allow_negative: false
      };
    }
    const id = getSessionId();
    if (!id) return null;
    return db.get('profiles', id) || null;
  },

  async signUp({ name, email, password }) {
    if (!AUTH_ENABLED) throw new Error('Pendaftaran dinonaktifkan pada mode pribadi.');
    const cleanEmail = email.trim().toLowerCase();
    if (!name.trim()) throw new Error('Nama tidak boleh kosong.');
    if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) throw new Error('Alamat email tidak valid.');
    if (password.length < 8) throw new Error('Kata sandi minimal 8 karakter.');

    if (db.mode === 'supabase') {
      try {
        const client = db.getClient();
        const { data, error } = await client.auth.signUp({
          email: cleanEmail,
          password,
          options: { data: { full_name: name.trim() } }
        });
        if (error) throw new Error(error.message);
        if (data.user && !data.session) {
          throw new Error('Akun dibuat. Verifikasi email kamu terlebih dahulu sebelum masuk.');
        }
        return data.user;
      } catch (err) {
        throw friendlySupabaseError(err);
      }
    }

    const profiles = await db.getAll('profiles');
    if (profiles.some((p) => p.email === cleanEmail)) throw new Error('Email sudah terdaftar.');
    const salt = randomBytes(16);
    const profile = {
      id: uuid(),
      full_name: name.trim(),
      email: cleanEmail,
      password_hash: await derive(password, salt),
      salt: toBase64(salt),
      currency: 'IDR',
      date_format: 'DD/MM/YYYY',
      theme: 'light',
      allow_negative: false,
      created_at: nowISO(),
      updated_at: nowISO()
    };
    await db.commit({ puts: { profiles: [profile] } });
    setSession(profile.id);
    return profile;
  },

  async signIn({ email, password }) {
    if (!AUTH_ENABLED) throw new Error('Login dinonaktifkan pada mode pribadi.');
    const cleanEmail = email.trim().toLowerCase();
    if (db.mode === 'supabase') {
      try {
        const client = db.getClient();
        const { data, error } = await client.auth.signInWithPassword({ email: cleanEmail, password });
        if (error) throw new Error('Email atau kata sandi salah.');
        return data.user;
      } catch (err) {
        throw friendlySupabaseError(err);
      }
    }
    const profiles = await db.getAll('profiles');
    const profile = profiles.find((p) => p.email === cleanEmail);
    if (!profile) throw new Error('Email atau kata sandi salah.');
    const hash = await derive(password, fromBase64(profile.salt));
    if (hash !== profile.password_hash) throw new Error('Email atau kata sandi salah.');
    setSession(profile.id);
    return profile;
  },

  async signOut() {
    if (!AUTH_ENABLED) return;
    if (db.mode === 'supabase') {
      const { error } = await db.getClient().auth.signOut();
      if (error) throw new Error(error.message);
    }
    localStorage.removeItem(SESSION_KEY);
  },

  async updateProfile(patch) {
    const user = await this.currentUser();
    if (!user) throw new Error('Sesi berakhir. Silakan masuk kembali.');
    const next = { ...user, ...patch, id: user.id, updated_at: nowISO() };
    if (db.mode === 'local') {
      await db.commit({ puts: { profiles: [next] } });
    } else {
      const client = db.getClient();
      const { error } = await client.from('profiles').update({
        full_name: next.full_name,
        date_format: next.date_format,
        theme: next.theme,
        allow_negative: next.allow_negative,
        updated_at: next.updated_at
      }).eq('id', user.id);
      if (error) throw new Error(error.message);
    }
    return next;
  }
};
