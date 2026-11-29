import test from 'node:test';
import assert from 'node:assert/strict';
import { pbkdf2Sha256, sha256 } from '../js/pbkdf2.js';

const hex = (bytes) => Buffer.from(bytes).toString('hex');

test('SHA-256 murni JS sesuai vektor standar', () => {
  assert.equal(
    hex(sha256(new TextEncoder().encode('abc'))),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  );
});

test('PBKDF2-SHA256 murni JS sesuai RFC 7914', () => {
  assert.equal(
    hex(pbkdf2Sha256('password', new TextEncoder().encode('salt'), 1, 32)),
    '120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b'
  );
  assert.equal(
    hex(pbkdf2Sha256('password', new TextEncoder().encode('salt'), 4096, 32)),
    'c5e478d59288c841aa530db6845c4c8d962893a001ce4e11a4963873aa98134a'
  );
});

test('fallback PBKDF2 menghasilkan hash yang sama dengan Web Crypto', async () => {
  const password = 'kata-sandi-ku123';
  const salt = new TextEncoder().encode('garam-unik-16byte');
  const expected = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: 120000,
      hash: 'SHA-256'
    },
    await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']),
    256
  );
  assert.deepEqual(pbkdf2Sha256(password, salt, 120000, 32), new Uint8Array(expected));
});
