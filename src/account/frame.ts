/** One line of JSON that says what a file is, then the file: a save on its way to the account, and a copy in the browser. */
export function frame(label: object, file: Uint8Array): Uint8Array<ArrayBuffer> {
  const line = new TextEncoder().encode(`${JSON.stringify(label)}\n`), out = new Uint8Array(line.length + file.length);
  out.set(line);
  out.set(file, line.length);
  return out;
}

/** Throws for bytes that `frame` didn't write. */
export function unframe(bytes: Uint8Array): { label: Record<string, unknown>; file: Uint8Array } {
  const end = bytes.indexOf(10), label: unknown = JSON.parse(new TextDecoder().decode(bytes.subarray(0, Math.max(end, 0))));
  if (!label || typeof label !== 'object') throw new SyntaxError('No label');
  return { label: label as Record<string, unknown>, file: bytes.slice(end + 1) };
}
