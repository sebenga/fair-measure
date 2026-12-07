import { HttpErrorResponse } from '@angular/common/http';
import { TimeoutError } from 'rxjs';

import type { ApiError } from './models';

/** Where a failed request can be corrected. */
export interface ErrorFix {
  label: string;
  section: 'look' | 'entrants' | 'scoring' | 'schedule' | 'officials' | 'scouting';
  anchor: string;
  /** Absolute in-app path. Empty when the request was not about a competition. */
  url: string;
}

export interface DescribedError {
  message: string;
  fix: ErrorFix | null;
}

const FIELD_FIX: Record<
  string,
  { setting: string; section: ErrorFix['section']; label: string; anchor: string }
> = {
  starts_on: {
    setting: 'start date',
    section: 'schedule',
    label: 'Open Schedule',
    anchor: 'fixture-starts-on',
  },
  ends_on: {
    setting: 'end date',
    section: 'schedule',
    label: 'Open Schedule',
    anchor: 'fixture-ends-on',
  },
  kickoff: {
    setting: 'kick-off time',
    section: 'schedule',
    label: 'Open Schedule',
    anchor: 'fixture-kickoff',
  },
  kickoff_latest: {
    setting: 'latest kick-off',
    section: 'schedule',
    label: 'Open Schedule',
    anchor: 'fixture-kickoff',
  },
  weekdays: {
    setting: 'match days',
    section: 'schedule',
    label: 'Open Schedule',
    anchor: 'fixture-weekdays',
  },
  match_weekdays: {
    setting: 'match days',
    section: 'schedule',
    label: 'Open Schedule',
    anchor: 'fixture-weekdays',
  },
  participant_ids: {
    setting: 'entrants',
    section: 'entrants',
    label: 'Open Entrants',
    anchor: '',
  },
  scoring_category: {
    setting: 'scoring type',
    section: 'scoring',
    label: 'Open Scoring',
    anchor: '',
  },
};

/**
 * Turn an HTTP failure into something worth showing a person.
 *
 * The API wraps every error as `{ error: { code, message, detail } }`. Field
 * keys such as `starts_on` are turned into the name of the setting.
 */
export function extractErrorMessage(error: unknown, fallback = 'Something went wrong.'): string {
  return describeApiError(error, fallback).message;
}

/** Message plus the setup step that fixes a 400, when one is known. */
export function describeApiError(
  error: unknown,
  fallback = 'Something went wrong.',
  requestUrl = '',
): DescribedError {
  if (error instanceof TimeoutError) {
    return {
      message: 'The server is taking too long. It may be waking up. Try again in a moment.',
      fix: null,
    };
  }
  if (!(error instanceof HttpErrorResponse)) {
    return { message: fallback, fix: null };
  }

  if (error.status === 0) {
    return { message: 'Could not reach the server. Check your connection and try again.', fix: null };
  }

  if (isServerRestarting(error)) {
    return { message: 'The server is restarting. Give it a few seconds and try again.', fix: null };
  }

  if (typeof error.error === 'string' && error.error.includes('<html')) {
    return { message: 'The server sent a page instead of data. Retry in a moment.', fix: null };
  }

  const body = error.error as Partial<ApiError> | undefined;
  const envelope = body?.error;
  if (!envelope) {
    return { message: fallback, fix: null };
  }

  const field = firstField(envelope.detail);
  if (field) {
    const known = FIELD_FIX[field.key];
    const message = humaniseField(field.key, field.text, known?.setting);
    return {
      message,
      fix: error.status === 400 ? fixFor(known ?? fixFromProse(message), requestUrl) : null,
    };
  }

  const message = envelope.message && envelope.message !== 'Request failed.' ? envelope.message : fallback;
  return {
    message,
    fix: error.status === 400 ? fixFor(fixFromProse(message), requestUrl) : null,
  };
}

/**
 * The host answered for the app: a gateway error, or its own HTML holding page,
 * which is what Render sends while it restarts or wakes the server.
 */
export function isServerRestarting(error: unknown): boolean {
  if (!(error instanceof HttpErrorResponse)) return false;
  if (error.status === 502 || error.status === 503 || error.status === 504) return true;
  return error.status >= 500 && typeof error.error === 'string' && error.error.includes('<html');
}

function firstField(detail: unknown): { key: string; text: string } | null {
  if (!detail) return null;
  if (Array.isArray(detail)) {
    const first = detail[0];
    return typeof first === 'string' ? { key: '', text: first } : null;
  }
  if (typeof detail !== 'object') return null;
  for (const [key, value] of Object.entries(detail as Record<string, unknown>)) {
    if (typeof value === 'string') return { key, text: value };
    if (Array.isArray(value) && typeof value[0] === 'string') return { key, text: value[0] };
  }
  return null;
}

function humaniseField(field: string, raw: string, setting?: string): string {
  const name = setting || (field ? field.replaceAll('_', ' ').trim() : '');
  if (!name) return raw;
  const lower = raw.toLowerCase();
  if (
    lower.includes('this field is required') ||
    lower.includes('this field may not be blank') ||
    lower.includes('this field may not be null')
  ) {
    return `Set a ${name}.`;
  }
  if (/^this field\b/i.test(raw)) {
    return raw.replace(/^this field/i, `The ${name}`);
  }
  if (!lower.includes(name)) {
    return `${name.charAt(0).toUpperCase()}${name.slice(1)}: ${raw}`;
  }
  return raw;
}

function fixFromProse(message: string): {
  section: ErrorFix['section'];
  label: string;
  anchor: string;
} | null {
  const lower = message.toLowerCase();
  if (lower.includes('participant') || lower.includes('entrant')) {
    return { label: 'Open Entrants', section: 'entrants', anchor: '' };
  }
  if (lower.includes('start date')) {
    return { label: 'Open Schedule', section: 'schedule', anchor: 'fixture-starts-on' };
  }
  if (lower.includes('kick-off') || lower.includes('kickoff')) {
    return { label: 'Open Schedule', section: 'schedule', anchor: 'fixture-kickoff' };
  }
  if (lower.includes('scoring')) {
    return { label: 'Open Scoring', section: 'scoring', anchor: '' };
  }
  return null;
}

function fixFor(
  hint: { section: ErrorFix['section']; label: string; anchor: string } | null | undefined,
  requestUrl: string,
): ErrorFix | null {
  if (!hint) return null;
  const match = /competitions\/([0-9a-f-]{36})/i.exec(requestUrl);
  const id = match?.[1] ?? '';
  const focus = hint.anchor ? `&focus=${encodeURIComponent(hint.anchor)}` : '';
  return {
    label: hint.label,
    section: hint.section,
    anchor: hint.anchor,
    url: id ? `/tabs/competitions/${id}/setup?section=${hint.section}${focus}` : '',
  };
}
