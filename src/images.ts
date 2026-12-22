const MAX_BYTES = 10 * 1024 * 1024;
/** Width of the small copy: sharp enough for the RSVP page's banner, which is up to 1280px wide. */
const SMALL_WIDTH = 1920;

/** File types hosts may upload, recognized by content because browsers guess the type from the file name. */
const SIGNATURES: [type: string, pattern: RegExp][] = [
  ["image/jpeg", /^\xff\xd8\xff/],
  ["image/png", /^\x89PNG\r\n\x1a\n/],
  ["image/gif", /^GIF8[79]a/],
  ["image/webp", /^RIFF[^]{4}WEBP/],
];
export const IMAGE_TYPES = SIGNATURES.map(([type]) => type).join(",");

/** Reads the picture chosen in a form. Returns neither value if none was chosen. */
export async function parseImage(form: FormData): Promise<{ upload?: File; error?: string }> {
  const file = form.get("image");
  if (!(file instanceof File) || !file.size) return {};
  if (file.size > MAX_BYTES) return { error: "Choose a picture under 10 MB." };
  const start = String.fromCharCode(...new Uint8Array(await file.slice(0, 16).arrayBuffer()));
  return SIGNATURES.some(([, pattern]) => pattern.test(start)) ? { upload: file } : { error: "Choose a JPEG, PNG, WebP, or GIF picture." };
}

const smallKey = (key: string) => `${key}-small`;
export const imageUrl = (key: string) => `/images/${key}`;
export const smallImageUrl = (key: string) => imageUrl(smallKey(key));
/** Style that crops a picture to the part its host chose. Only one axis overflows, so one number covers both. */
export const cropStyle = (position: number) => `object-position:${position}% ${position}%`;

/**
 * Stores a full-size and a small copy of a picture, both without metadata. The upload itself is never stored.
 * The key is random, so URLs can't be guessed and can be cached forever. Returns null if the picture can't be converted.
 */
export async function storeImage(env: Env, file: File): Promise<string | null> {
  let full, small;
  try {
    [full, small] = await Promise.all([
      toWebp(env.IMAGES.input(file.stream()), 90),
      toWebp(env.IMAGES.input(file.stream()).transform({ width: SMALL_WIDTH, fit: "scale-down" }), 80),
    ]);
  } catch (err) {
    // Workers Logs prints only an error's stack, which leaves out why Cloudflare Images refused the picture.
    const { code, message } = err as ImagesError;
    console.error("Couldn't convert a picture", { code, message, type: file.type, size: file.size }, err);
    return null;
  }
  const key = crypto.randomUUID();
  const httpMetadata = { contentType: "image/webp" };
  await Promise.all([
    env.UPLOADS.put(key, full, { httpMetadata }),
    env.UPLOADS.put(smallKey(key), small, { httpMetadata }),
  ]);
  return key;
}

export const deleteImage = (env: Env, key: string) => env.UPLOADS.delete([key, smallKey(key)]);

async function toWebp(image: ImageTransformer, quality: number) {
  const output = await image.output({ format: "image/webp", quality });
  return stripMetadata(new Uint8Array(await output.response().arrayBuffer()));
}

const WEBP_CHUNKS = ["VP8X", "ICCP", "ANIM", "ANMF", "ALPH", "VP8 ", "VP8L"];

/**
 * Keeps only the chunks of a WebP file needed to draw it, which drops EXIF, XMP, and anything else that may
 * hold a location. Cloudflare doesn't document which metadata the Images binding keeps, so don't rely on it.
 */
export function stripMetadata(webp: Uint8Array): Uint8Array<ArrayBuffer> {
  const text = (at: number) => String.fromCharCode(...webp.subarray(at, at + 4));
  if (text(0) !== "RIFF" || text(8) !== "WEBP") throw new Error("Not a WebP file");
  const view = new DataView(webp.buffer, webp.byteOffset, webp.byteLength);
  const out = new Uint8Array(webp.length);
  out.set(webp.subarray(0, 12));
  let length = 12;
  for (let at = 12; at + 8 <= webp.length;) {
    const size = view.getUint32(at + 4, true);
    const end = at + 8 + size + (size % 2); // Chunks are padded to an even length.
    if (end > webp.length) throw new Error("Truncated WebP file");
    if (WEBP_CHUNKS.includes(text(at))) {
      out.set(webp.subarray(at, end), length);
      if (text(at) === "VP8X") out[length + 8]! &= ~0b1100; // Flags that say EXIF and XMP are present.
      length += end - at;
    }
    at = end;
  }
  new DataView(out.buffer).setUint32(4, length - 8, true);
  return out.slice(0, length);
}
