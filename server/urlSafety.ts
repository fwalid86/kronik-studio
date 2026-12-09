import net from 'node:net';

function isPrivateOrReservedIPv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateOrReservedIPv6(rawIp: string): boolean {
  const ip = rawIp.toLowerCase().replace(/^\[|\]$/g, '');
  if (ip === '::' || ip === '::1') return true;
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // ULA fc00::/7
  if (ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) {
    return true; // link-local fe80::/10
  }
  if (ip.startsWith('::ffff:')) {
    const v4 = ip.slice('::ffff:'.length);
    if (net.isIPv4(v4)) return isPrivateOrReservedIPv4(v4);
  }
  return false;
}

/**
 * Memastikan URL mengarah ke HTTP/HTTPS publik yang aman (mencegah SSRF ke localhost,
 * metadata cloud, atau jaringan privat internal).
 */
export function isSafePublicHttpUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 2048) return false;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return false;

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === 'metadata'
  ) {
    return false;
  }

  // Tolak IP integer atau hex murni seperti http://2130706433 or 0x7f000001
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) return false;

  const cleanHost = host.replace(/^\[|\]$/g, '');
  const ipVersion = net.isIP(cleanHost);
  if (ipVersion === 4) {
    return !isPrivateOrReservedIPv4(cleanHost);
  }
  if (ipVersion === 6) {
    return !isPrivateOrReservedIPv6(cleanHost);
  }

  if (!host.includes('.')) return false;
  return true;
}

export function sanitizePublicHttpUrl(rawUrl: string): string | null {
  if (!isSafePublicHttpUrl(rawUrl)) return null;
  try {
    return new URL(rawUrl.trim()).href;
  } catch {
    return null;
  }
}

// Filter ketat untuk mencegah gambar vulgar, pornografi, ketelanjangan, atau anatomi kelamin/medis eksplisit muncul di studio
const UNSAFE_NSFW_PATTERN =
  /\b(penis|phallus|phallic|glans|foreskin|prepuce|scrotum|scrotal|testicle|testicles|testis|testes|erection|erectile|ejaculat\w*|semen|sperm|vagina|vaginal|vulva|clitoris|labia|cervix|perineum|anus|anal|rectum|genital|genitalia|pubic|pubis|nipple|nipples|areola|breasts?|boobs?|tits|naked|nudity|nude|topless|nsfw|porn\w*|erotic\w*|hentai|fetish|bdsm|masturbat\w*|intercourse|coitus|orgasm|dildo|condom|prostitut\w*|brothel|stripper|lingerie|boudoir|uncensored|xxx|circumcis\w*|micropenis|hypospadias|priapism|urolog\w*|urogenital|gynecolog\w*|androlog\w*|kelamin|kemaluan|kontol|memek|bugil|telanjang|porno\w*|mesum|zakar|pelir|payudara|puting|syur)\b/i;

const UNSAFE_URL_SUBSTRINGS = [
  'penis',
  'phallus',
  'vulva',
  'vagina',
  'scrotum',
  'testicle',
  'genital',
  'nudity',
  'nude_',
  '_nude',
  'naked',
  'nsfw',
  'erotica',
  'porn',
  'hentai',
  'clitoris',
  'nipple',
  'circumcision',
  'micropenis',
  'foreskin',
  'erection',
  'kelamin',
  'kemaluan',
  'bugil',
  'telanjang',
];

export function isUnsafeOrNsfwImage(url: string, title?: string, extra?: string): boolean {
  const combined = `${url || ''} ${title || ''} ${extra || ''}`;
  const normalizedUrl = String(url || '').toLowerCase().replace(/[-_/+%20.]+/g, ' ');
  if (UNSAFE_NSFW_PATTERN.test(combined) || UNSAFE_NSFW_PATTERN.test(normalizedUrl)) {
    return true;
  }
  const lowerUrl = String(url || '').toLowerCase();
  const lowerTitle = String(title || '').toLowerCase();
  for (const sub of UNSAFE_URL_SUBSTRINGS) {
    if (lowerUrl.includes(sub) || lowerTitle.includes(sub)) {
      return true;
    }
  }
  return false;
}
