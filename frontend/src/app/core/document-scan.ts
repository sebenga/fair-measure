/** Parse phone scans of IDs / birth certificates into profile fields. */

export interface ScannedIdentity {
  display_name?: string;
  given_name?: string;
  family_name?: string;
  date_of_birth?: string;
  id_number?: string;
  email?: string;
  phone?: string;
  raw_text?: string;
}

/** South African ID numbers encode YYMMDD at the start. */
export function dobFromZaId(raw: string): string | null {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 6) return null;
  const yy = Number(digits.slice(0, 2));
  const mm = Number(digits.slice(2, 4));
  const dd = Number(digits.slice(4, 6));
  if (!mm || mm > 12 || !dd || dd > 31) return null;
  const nowYy = new Date().getFullYear() % 100;
  const century = yy <= nowYy + 1 ? 2000 : 1900;
  const year = century + yy;
  const iso = `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  if (date.getFullYear() !== year || date.getMonth() + 1 !== mm || date.getDate() !== dd) {
    return null;
  }
  return iso;
}

function cleanLine(line: string): string {
  return line.replace(/\s+/g, ' ').trim();
}

function findZaId(text: string): string | null {
  const compact = text.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1');
  const match = compact.match(/(?<!\d)(\d{13})(?!\d)/);
  if (!match) return null;
  return dobFromZaId(match[1]) ? match[1] : null;
}

function findEmail(text: string): string | null {
  const match = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return match ? match[0].toLowerCase() : null;
}

function findPhone(text: string): string | null {
  const match = text.match(/(?:\+?\d{1,3}[\s-]?)?(?:\(?0?\d{2,3}\)?[\s-]?)?\d{3}[\s-]?\d{4}\d?/);
  if (!match) return null;
  const digits = match[0].replace(/\D/g, '');
  return digits.length >= 9 ? match[0].trim() : null;
}

function findDob(text: string, idNumber?: string | null): string | null {
  if (idNumber) {
    const fromId = dobFromZaId(idNumber);
    if (fromId) return fromId;
  }
  const labelled =
    text.match(
      /(?:date of birth|birth date|dob|born|geboortedatum)\s*[:\-]?\s*(\d{1,2}[\/\-.\s]\d{1,2}[\/\-.\s]\d{2,4}|\d{4}[\/\-.\s]\d{1,2}[\/\-.\s]\d{1,2})/i,
    ) ??
    text.match(/\b(\d{4}[\/\-.\s]\d{1,2}[\/\-.\s]\d{1,2})\b/) ??
    text.match(/\b(\d{1,2}[\/\-.\s]\d{1,2}[\/\-.\s]\d{4})\b/);
  if (!labelled) return null;
  return normaliseDate(labelled[1]);
}

function normaliseDate(raw: string): string | null {
  const parts = raw
    .trim()
    .replace(/[.\s]/g, '/')
    .replace(/-/g, '/')
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length !== 3) return null;
  let year: number;
  let month: number;
  let day: number;
  if (parts[0].length === 4) {
    year = Number(parts[0]);
    month = Number(parts[1]);
    day = Number(parts[2]);
  } else {
    day = Number(parts[0]);
    month = Number(parts[1]);
    year = Number(parts[2]);
    if (year < 100) year += year <= new Date().getFullYear() % 100 + 1 ? 2000 : 1900;
  }
  if (!year || !month || month > 12 || !day || day > 31) return null;
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  return iso;
}

function findNames(text: string): { display_name?: string; given_name?: string; family_name?: string } {
  const lines = text
    .split(/\n+/)
    .map(cleanLine)
    .filter((line) => line.length >= 2 && line.length <= 80);

  const surname =
    matchLabel(lines, /(?:surname|family name|last name|van)\s*[:\-]?\s*(.+)/i) ??
    undefined;
  const given =
    matchLabel(lines, /(?:first names?|given names?|forenames?|names?|naam)\s*[:\-]?\s*(.+)/i) ??
    undefined;
  const full =
    matchLabel(lines, /(?:full name|names? in full|name)\s*[:\-]?\s*(.+)/i) ?? undefined;

  if (given || surname) {
    const givenClean = scrubName(given || '');
    const familyClean = scrubName(surname || '');
    const display = [givenClean, familyClean].filter(Boolean).join(' ');
    return {
      display_name: display || undefined,
      given_name: givenClean || undefined,
      family_name: familyClean || undefined,
    };
  }
  if (full) {
    const cleaned = scrubName(full);
    const parts = cleaned.split(/\s+/);
    return {
      display_name: cleaned,
      given_name: parts[0],
      family_name: parts.slice(1).join(' ') || undefined,
    };
  }

  // Fall back to the longest ALL-CAPS person-like line (common on SA IDs).
  const caps = lines
    .filter((line) => /^[A-Z][A-Z\s'-]{2,}$/.test(line) && !/REPUBLIC|IDENTITY|SOUTH|AFRICA|DEPARTMENT|CERTIFICATE|PASSPORT/.test(line))
    .sort((a, b) => b.length - a.length)[0];
  if (caps) {
    const cleaned = scrubName(caps);
    const parts = cleaned.split(/\s+/);
    return {
      display_name: cleaned,
      given_name: parts[0],
      family_name: parts.slice(1).join(' ') || undefined,
    };
  }
  return {};
}

function matchLabel(lines: string[], pattern: RegExp): string | null {
  for (const line of lines) {
    const match = line.match(pattern);
    if (match?.[1]) return match[1];
  }
  return null;
}

function scrubName(value: string): string {
  return value
    .replace(/[^A-Za-zÀ-ÖØ-öø-ÿ'\-\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/** Parse OCR / barcode text into identity fields. */
export function parseIdentityText(text: string): ScannedIdentity {
  const raw = String(text || '').replace(/\u0000/g, ' ');
  const id_number = findZaId(raw) ?? undefined;
  const date_of_birth = findDob(raw, id_number) ?? undefined;
  const email = findEmail(raw) ?? undefined;
  const phone = findPhone(raw) ?? undefined;
  const names = findNames(raw);
  return {
    ...names,
    date_of_birth,
    id_number,
    email,
    phone,
    raw_text: raw.slice(0, 4000),
  };
}

async function ocrWithTesseract(file: Blob): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng');
  try {
    const result = await worker.recognize(file);
    return result.data.text || '';
  } finally {
    await worker.terminate();
  }
}

async function ocrWithBarcode(file: Blob): Promise<string> {
  const Detector = (globalThis as { BarcodeDetector?: new (opts?: { formats?: string[] }) => { detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>> } }).BarcodeDetector;
  if (!Detector || typeof createImageBitmap !== 'function') return '';
  try {
    const bitmap = await createImageBitmap(file);
    const detector = new Detector({
      formats: ['pdf417', 'qr_code', 'data_matrix', 'aztec'],
    });
    const codes = await detector.detect(bitmap);
    bitmap.close?.();
    return codes.map((code) => code.rawValue || '').filter(Boolean).join('\n');
  } catch {
    return '';
  }
}

/** Scan a phone photo/PDF page and return prefilled identity fields. */
export async function scanIdentityDocument(file: File): Promise<ScannedIdentity> {
  if (!file.type.startsWith('image/')) {
    // PDFs: still try tesseract if the runtime can rasterise; otherwise return empty.
    try {
      const text = await ocrWithTesseract(file);
      return parseIdentityText(text);
    } catch {
      return {};
    }
  }
  const barcodeText = await ocrWithBarcode(file);
  const ocrText = await ocrWithTesseract(file);
  return parseIdentityText([barcodeText, ocrText].filter(Boolean).join('\n'));
}
