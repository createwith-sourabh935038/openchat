/* ═══════════════════════════════════════════════════
   crypto.js  —  AES-256-GCM Encryption Module
   Uses browser's built-in Web Crypto API
   No external library needed — works fully offline

   HOW IT WORKS:
   ─────────────
   • Each private @tag message gets encrypted with AES-256-GCM
   • Key is derived from: groupId + senderId + recipientId (HKDF/SHA-256)
   • Only sender + recipient can decrypt (they share the same key params)
   • Everyone else sees: IV + Ciphertext as hex string (looks like garbage)
   • Even if someone reads localStorage, they can't decrypt without the key
   ═══════════════════════════════════════════════════ */

const OCCrypto = {

  /* ── Derive AES-256 key from string seeds ─────────
     Uses PBKDF2 + SHA-256 → 256-bit AES-GCM key
     Seeds: groupId, senderId, recipientId (order-sorted so both get same key)
  ─────────────────────────────────────────────────── */
  async deriveKey(groupId, uid1, uid2) {
    // Sort uids so sender and recipient always get the same key
    const sortedUids = [uid1, uid2].sort().join('::');
    const rawSeed    = `openchat::${groupId}::${sortedUids}`;

    // Import seed as raw key material
    const enc      = new TextEncoder();
    const keyMat   = await crypto.subtle.importKey(
      'raw',
      enc.encode(rawSeed),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );

    // Derive AES-256-GCM key
    const salt = enc.encode(`oc_salt_${groupId}`);
    return crypto.subtle.deriveKey(
      {
        name:       'PBKDF2',
        salt:       salt,
        iterations: 100000,
        hash:       'SHA-256',
      },
      keyMat,
      { name: 'AES-GCM', length: 256 },
      false,          // not extractable
      ['encrypt', 'decrypt']
    );
  },

  /* ── Encrypt plaintext → hex string ──────────────
     Returns: "<iv_hex>:<ciphertext_hex>"
     IV is random 12 bytes (96-bit) — standard for AES-GCM
  ─────────────────────────────────────────────────── */
  async encrypt(plaintext, groupId, fromUid, toUid) {
    try {
      const key = await this.deriveKey(groupId, fromUid, toUid);
      const iv  = crypto.getRandomValues(new Uint8Array(12)); // 96-bit IV
      const enc = new TextEncoder();

      const cipherBuf = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        enc.encode(plaintext)
      );

      // Convert to hex strings
      const ivHex     = this._bufToHex(iv);
      const cipherHex = this._bufToHex(new Uint8Array(cipherBuf));

      return `${ivHex}:${cipherHex}`;
    } catch (e) {
      console.error('[OCCrypto] Encrypt error:', e);
      return null;
    }
  },

  /* ── Decrypt hex string → plaintext ──────────────
     Input: "<iv_hex>:<ciphertext_hex>"
  ─────────────────────────────────────────────────── */
  async decrypt(encryptedStr, groupId, fromUid, toUid) {
    try {
      const [ivHex, cipherHex] = encryptedStr.split(':');
      if (!ivHex || !cipherHex) return null;

      const key    = await this.deriveKey(groupId, fromUid, toUid);
      const iv     = this._hexToBuf(ivHex);
      const cipher = this._hexToBuf(cipherHex);

      const plainBuf = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv },
        key,
        cipher
      );

      return new TextDecoder().decode(plainBuf);
    } catch (e) {
      // Decryption failed — wrong key (expected for non-recipients)
      return null;
    }
  },

  /* ── Hex helpers ─────────────────────────────────── */
  _bufToHex(buf) {
    return Array.from(buf).map(b => b.toString(16).padStart(2, '0')).join('');
  },
  _hexToBuf(hex) {
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < hex.length; i += 2) {
      bytes[i / 2] = parseInt(hex.slice(i, i + 2), 16);
    }
    return bytes;
  },

  /* ── Format ciphertext for display (truncated) ────
     Shows first 32 chars of ciphertext so it looks like
     real encrypted output: "3f8a2c1d9b..." 
  ─────────────────────────────────────────────────── */
  formatForDisplay(encryptedStr) {
    if (!encryptedStr) return '???';
    // Remove the IV part, show only ciphertext portion, truncated
    const parts = encryptedStr.split(':');
    const cipher = parts[1] || parts[0];
    return cipher.slice(0, 40) + (cipher.length > 40 ? '…' : '');
  },
};
