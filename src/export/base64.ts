const DIGITS = new TextEncoder().encode('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/');
const PAD = '='.charCodeAt(0);

/**
 * The bytes in base64, as bytes too: text this long can pass what a browser allows (a very large map's picture is
 * hundreds of MB). With `before` and `after`, that many empty bytes are left around it for the rest of a file, so
 * the picture is held only once.
 */
export function base64Bytes(bytes: Uint8Array, before = 0, after = 0): Uint8Array {
  const n = bytes.length, whole = n - (n % 3);
  const out = new Uint8Array(before + Math.ceil(n / 3) * 4 + after);
  let o = before;
  for (let i = 0; i < whole; i += 3) {
    const v = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out[o++] = DIGITS[v >> 18];
    out[o++] = DIGITS[(v >> 12) & 63];
    out[o++] = DIGITS[(v >> 6) & 63];
    out[o++] = DIGITS[v & 63];
  }
  if (whole < n) {
    const two = n - whole === 2, v = (bytes[whole] << 16) | (two ? bytes[whole + 1] << 8 : 0);
    out[o++] = DIGITS[v >> 18];
    out[o++] = DIGITS[(v >> 12) & 63];
    out[o++] = two ? DIGITS[(v >> 6) & 63] : PAD;
    out[o] = PAD;
  }
  return out;
}
