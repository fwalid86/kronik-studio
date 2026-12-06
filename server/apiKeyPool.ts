/**
 * Pool kunci API dengan rotasi otomatis.
 *
 * Mendukung penyimpanan banyak kunci API per provider. Kunci dapat diberikan
 * sebagai daftar yang dipisahkan koma/spasi/baris baru pada satu variabel
 * lingkungan (mis. GEMINI_API_KEY="key1,key2,key3") atau melalui variabel
 * bernomor (mis. GEMINI_API_KEY_2, GEMINI_API_KEY_3, ...).
 *
 * Saat satu kunci terkena limit (HTTP 429 / quota / rate limit), pemanggil
 * dapat mencoba kunci berikutnya secara otomatis.
 */

const INVALID_PLACEHOLDERS = new Set(['MY_GEMINI_API_KEY', '']);

export function getApiKeys(envName: string): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();

  const add = (raw: string | undefined) => {
    if (!raw) return;
    for (const part of raw.split(/[\s,;]+/)) {
      const value = part.trim();
      if (!value || INVALID_PLACEHOLDERS.has(value) || seen.has(value)) continue;
      seen.add(value);
      keys.push(value);
    }
  };

  add(process.env[envName]);

  let i = 2;
  while (process.env[`${envName}_${i}`]) {
    add(process.env[`${envName}_${i}`]);
    i += 1;
    if (i > 50) break;
  }

  return keys;
}

export function hasApiKey(envName: string): boolean {
  return getApiKeys(envName).length > 0;
}

export function isRateLimitError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? `${error.message} ${(error as { status?: unknown }).status ?? ''}`
      : String(error);
  const lowered = message.toLowerCase();
  if (/\b429\b/.test(message)) return true;
  if (lowered.includes('rate limit')) return true;
  if (lowered.includes('quota')) return true;
  if (lowered.includes('resource exhausted')) return true;
  if (lowered.includes('too many requests')) return true;
  if (lowered.includes('service unavailable')) return true;
  if (lowered.includes('unavailable')) return true;
  if (lowered.includes('high demand')) return true;
  // Google GenAI SDK sometimes exposes status
  const status = (error as { status?: number; code?: number })?.status ?? (error as { code?: number })?.code;
  if (status === 429) return true;
  if (status === 503) return true;
  return false;
}

// Round-robin start index per env name so load spreads across keys.
const startIndex = new Map<string, number>();

export function getRotatedKeys(envName: string): string[] {
  const keys = getApiKeys(envName);
  if (keys.length === 0) return keys;
  const start = startIndex.get(envName) ?? 0;
  const ordered = keys.slice(start).concat(keys.slice(0, start));
  // advance start for next call (best-effort round robin)
  startIndex.set(envName, (start + 1) % keys.length);
  return ordered;
}

/**
 * Jalankan fn(key) dengan mencoba kunci secara berurutan. Jika terjadi error
 * limit (rate limit/quota), coba kunci berikutnya. Error non-limit dilempar
 * langsung. Jika semua kunci limit, lempar error terakhir.
 */
export async function withKeyRotation<T>(
  envName: string,
  fn: (key: string) => Promise<T>,
  onStatus?: (message: string) => void
): Promise<T> {
  const keys = getRotatedKeys(envName);
  if (keys.length === 0) {
    throw new Error(`Tidak ada kunci API untuk ${envName}.`);
  }

  let lastError: unknown;
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    onStatus?.(`Mencoba kunci API ${i + 1}/${keys.length}...`);
    try {
      const result = await fn(key);
      if (i > 0) onStatus?.(`Kunci API ${i + 1} berhasil digunakan.`);
      return result;
    } catch (error) {
      lastError = error;
      if (!isRateLimitError(error)) {
        onStatus?.(`Kunci API ${i + 1} gagal: ${error instanceof Error ? error.message : String(error)}`);
        throw error;
      }
      onStatus?.(
        `Kunci API ${i + 1} terkena limit, mencoba kunci berikutnya (${i + 2}/${keys.length})...`
      );
      // coba kunci berikutnya
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(String(lastError));
}
