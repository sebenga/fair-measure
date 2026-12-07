/** Names pasted from a chat, or taken from a club spreadsheet. */

export interface EntrantNameReport {
  names: string[];
  blank: number;
  duplicate: number;
}

const NAME_HEADERS = new Set([
  'name',
  'full name',
  'team',
  'team name',
  'entrant',
  'player',
  'player name',
  'club',
  'organisation',
  'organization',
]);

/** One name per line, or separated by commas or semicolons. */
export function parseEntrantNames(raw: string): string[] {
  return inspectEntrantNames(raw).names;
}

/** Blank lines and repeated names drop out. A leading bullet or "1." is a marker, not part of the name. */
export function inspectEntrantNames(raw: string): EntrantNameReport {
  const pieces = raw.split(/\n|,|;/);
  if (pieces.length && pieces[pieces.length - 1].trim() === '') pieces.pop();
  return collectNames(pieces);
}

function collectNames(pieces: string[]): EntrantNameReport {
  const seen = new Set<string>();
  const names: string[] = [];
  let blank = 0;
  let duplicate = 0;
  for (const piece of pieces) {
    const name = piece
      .replace(/^\s*(?:[-*•]+|\d+[.)])\s*/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!name) {
      blank += 1;
      continue;
    }
    const key = name.toLowerCase();
    if (seen.has(key)) {
      duplicate += 1;
      continue;
    }
    seen.add(key);
    names.push(name.slice(0, 200));
  }
  return { names, blank, duplicate };
}

/** A spreadsheet. A column named Name (or Team, Club, Organisation) wins; otherwise the first column. */
export function inspectEntrantCsv(text: string): EntrantNameReport {
  const rows = parseCsv(text);
  if (!rows.length) return { names: [], blank: 0, duplicate: 0 };
  const header = rows[0].map((cell) => cell.trim().toLowerCase());
  const column = header.findIndex((cell) => NAME_HEADERS.has(cell));
  const body = column >= 0 ? rows.slice(1) : rows;
  const index = column >= 0 ? column : 0;
  // A cell is already one entrant, even when the name itself contains a comma.
  return collectNames(body.map((row) => row[index] ?? ''));
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const source = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i += 1;
      row.push(cell);
      cell = '';
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}
