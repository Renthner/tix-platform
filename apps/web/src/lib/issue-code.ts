/**
 * Stable, translatable code of a validation problem – shared by the API (zod issues) and the
 * browser (ValidityState), so field messages say what to fix instead of "please check this field".
 * Messages: `common.fieldErrors.<code>`.
 */
export type FieldIssueCode = 'required' | 'email' | 'pattern' | 'tooLong' | 'tooShort' | 'invalid';

export const FIELD_ISSUE_CODES: readonly FieldIssueCode[] = [
  'required',
  'email',
  'pattern',
  'tooLong',
  'tooShort',
  'invalid',
];

/** Minimal shape of a zod (v4) issue. */
interface ZodIssueLike {
  code: string;
  format?: string;
  origin?: string;
  minimum?: number | bigint;
  input?: unknown;
  message?: string;
}

export function zodIssueCode(issue: ZodIssueLike): FieldIssueCode {
  switch (issue.code) {
    case 'invalid_type':
      // A missing value (undefined / null) is "required"; anything else is a wrong type.
      return issue.input === undefined ||
        issue.input === null ||
        /received (undefined|null)/i.test(issue.message ?? '')
        ? 'required'
        : 'invalid';
    case 'too_small':
      return issue.origin === 'string' && Number(issue.minimum) <= 1 ? 'required' : 'tooShort';
    case 'too_big':
      return 'tooLong';
    case 'invalid_format':
      return issue.format === 'email' ? 'email' : 'pattern';
    default:
      return 'invalid';
  }
}

/** Browser constraint validation → the same codes (client-side pre-check before the request). */
export function validityCode(el: {
  validity: ValidityState;
  type?: string;
}): FieldIssueCode | null {
  const v = el.validity;
  if (v.valid) return null;
  if (v.valueMissing) return 'required';
  if (v.typeMismatch) return el.type === 'email' ? 'email' : 'invalid';
  if (v.patternMismatch) return 'pattern';
  if (v.tooLong) return 'tooLong';
  if (v.tooShort) return 'tooShort';
  return 'invalid';
}
