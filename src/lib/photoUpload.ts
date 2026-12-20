/** Photo uploads for hotels and rooms. The server checks again (hotel-api lib/photoUpload.js). */
export const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_MB = 10;

export type Uploaded = { url: string; width: number; height: number; small: boolean };

/** Sends the files one by one → what was stored, and why the others were not. */
export async function uploadPhotos(files: File[], endpoint: string): Promise<{ done: Uploaded[]; skipped: string[] }> {
  const done: Uploaded[] = [];
  const skipped: string[] = [];
  for (const f of files) {
    if (!UPLOAD_TYPES.includes(f.type)) { skipped.push(`${f.name} (not JPEG, PNG or WebP)`); continue; }
    if (f.size > MAX_MB * 1024 * 1024) { skipped.push(`${f.name} (over ${MAX_MB} MB)`); continue; }
    try {
      const r = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': f.type }, body: f });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d?.data?.url) done.push(d.data);
      else skipped.push(`${f.name} (${d.error || `HTTP ${r.status}`})`);
    } catch { skipped.push(`${f.name} (no connection)`); }
  }
  return { done, skipped };
}

/** "dsc1.jpg is 700 × 460" lines for photos that will look soft on the hotel page. */
export const smallNote = (done: Uploaded[]) => {
  const small = done.filter((u) => u.small);
  return small.length
    ? `Small photo${small.length > 1 ? 's' : ''} (${small.map((u) => `${u.width} × ${u.height}`).join(', ')}): may look blurry on the hotel page. At least 1000 × 600 is better.`
    : '';
};
