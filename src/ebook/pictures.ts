export type PictureType = "jpeg" | "png" | "gif" | "webp" | "avif" | "bmp" | "svg";

/** Told by the first bytes, never by the name. */
export function pictureType(data: Uint8Array): PictureType | undefined {
  if (startsWith(data, [0xff, 0xd8, 0xff])) return "jpeg";
  if (startsWith(data, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (startsWith(data, "GIF8")) return "gif";
  if (startsWith(data, "RIFF") && startsWith(data, "WEBP", 8)) return "webp";
  if (startsWith(data, "ftypavi", 4)) return "avif";
  if (startsWith(data, "BM")) return "bmp";
  const start = new TextDecoder().decode(data.subarray(0, 2000));
  return /^\s*</.test(start) && /<svg[\s>]/.test(start) ? "svg" : undefined;
}

function startsWith(data: Uint8Array, signature: string | readonly number[], at = 0): boolean {
  if (data.length < at + signature.length) return false;
  for (let i = 0; i < signature.length; i++) {
    const expected = typeof signature === "string" ? signature.charCodeAt(i) : signature[i];
    if (data[at + i] !== expected) return false;
  }
  return true;
}

export function fromBase64(text: string): Uint8Array | undefined {
  try {
    return Uint8Array.from(atob(text), (sign) => sign.charCodeAt(0));
  } catch {
    return undefined;
  }
}
