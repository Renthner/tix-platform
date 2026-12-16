'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { validityCode } from './issue-code';
import { mapIssueCodesToFields, type FieldMap, validationIssues } from './validation-issues';

export { fieldForPath, mapIssuesToFields, validationIssues } from './validation-issues';
export type { FieldMap, ValidationIssue } from './validation-issues';

/**
 * Field-level validation feedback for client forms that talk to JSON APIs.
 *
 *  - `apply(err)` reads a VALIDATION_FAILED error, remembers the issue code of each affected
 *    control and focuses the first one (document order); returns true when a control matched.
 *  - `check(form, ids)` runs the browser's constraint validation on the given controls before a
 *    request (the server stays authoritative) and works like `apply`; returns true when all valid.
 *  - `onFormBlur` validates an edited control when it loses focus (no errors while typing).
 *  - `invalid(id)` → boolean for `aria-invalid` (always set: "false" until a problem is known, so
 *    untouched required fields are not announced as invalid), `message(id)` the text to show –
 *    `codeMessage(code, id)` translates the issue code, `fallbackMessage` otherwise.
 *  - `clear(id)` removes the error of one control; attach `onChange` of the `<form>` as
 *    `onFormChange` to clear by the changed control's `id` automatically.
 */
export function useFieldErrors(
  fields: FieldMap,
  fallbackMessage: string,
  codeMessage?: (code: string, id: string) => string | undefined,
) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const focusRequest = useRef(0);
  const [round, setRound] = useState(0);
  const edited = useRef(new Set<string>());

  const show = useCallback((mapped: Record<string, string>) => {
    setErrors(mapped);
    focusRequest.current += 1;
    setRound(focusRequest.current);
  }, []);

  const apply = useCallback(
    (err: unknown): boolean => {
      const issues = validationIssues(err);
      if (!issues) return false;
      const mapped = mapIssueCodesToFields(issues, fields);
      if (Object.keys(mapped).length === 0) return false;
      show(mapped);
      return true;
    },
    [fields, show],
  );

  /**
   * Client-side pre-check: constraint validation of the controls `ids` (plus `extra` problems such
   * as an unticked terms box). Shows and focuses the first problem; true when everything is valid.
   */
  const check = useCallback(
    (ids: readonly string[], extra: Record<string, string> = {}): boolean => {
      const found: Record<string, string> = {};
      for (const id of ids) {
        const el = document.getElementById(id) as
          (HTMLElement & { validity?: ValidityState; type?: string }) | null;
        if (!el?.validity) continue;
        const code = validityCode({ validity: el.validity, type: el.type });
        if (code) found[id] = code;
      }
      Object.assign(found, extra);
      if (Object.keys(found).length === 0) return true;
      show(found);
      return false;
    },
    [show],
  );

  // Focus the first invalid control after the error state rendered.
  useEffect(() => {
    if (round === 0) return;
    const elements = Object.keys(errors)
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null);
    elements.sort((a, b) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
    );
    const first = elements[0];
    if (!first) return;
    first.scrollIntoView({ block: 'center', behavior: 'smooth' });
    first.focus({ preventScroll: true });
    // only when a new validation result arrived
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round]);

  const clear = useCallback((id: string) => {
    setErrors((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const reset = useCallback(() => setErrors({}), []);

  return {
    errors,
    apply,
    check,
    clear,
    reset,
    invalid: (id: string): boolean => id in errors,
    message: (id: string): string | undefined =>
      id in errors ? (codeMessage?.(errors[id]!, id) ?? fallbackMessage) : undefined,
    /** Programmatically marks one control (e.g. a custom checkbox) without moving focus. */
    set: (id: string, code: string) => setErrors((prev) => ({ ...prev, [id]: code })),
    onFormChange: (event: { target: EventTarget }) => {
      const id = (event.target as { id?: string }).id;
      if (!id) return;
      edited.current.add(id);
      clear(id);
    },
    onFormBlur: (event: { target: EventTarget }) => {
      const el = event.target as HTMLElement & { validity?: ValidityState; type?: string };
      if (!el.id || !el.validity || !edited.current.has(el.id)) return;
      const code = validityCode({ validity: el.validity, type: el.type });
      if (code) setErrors((prev) => (prev[el.id] === code ? prev : { ...prev, [el.id]: code }));
    },
  };
}
