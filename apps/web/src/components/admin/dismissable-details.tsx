'use client';

import { useEffect, useRef, type ComponentProps } from 'react';

/**
 * Native `<details>` used as a dropdown panel (filter panels whose inputs must stay inside their
 * form, so no portaled popover) with the dismissal a dropdown needs: a click/tap outside, Escape
 * (focus returns to the `<summary>`) and tabbing out close it, and opening one closes the other
 * dropdown panels. Content of portaled Radix popups opened from inside the panel counts as inside.
 */
export function DismissableDetails({ children, ...props }: ComponentProps<'details'>) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const inside = (target: EventTarget | null) =>
      target instanceof Node &&
      (el.contains(target) ||
        (target instanceof Element && !!target.closest('[data-radix-popper-content-wrapper]')));
    const onPointerDown = (e: PointerEvent) => {
      if (el.open && !inside(e.target)) el.open = false;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !el.open) return;
      e.preventDefault();
      el.open = false;
      el.querySelector('summary')?.focus();
    };
    // Tabbing to a control outside closes the panel (a vanished relatedTarget – content
    // remounted after a filter applied – does not).
    const onFocusOut = (e: FocusEvent) => {
      if (el.open && e.relatedTarget && !inside(e.relatedTarget)) el.open = false;
    };
    const onToggle = () => {
      if (!el.open) return;
      document.querySelectorAll<HTMLDetailsElement>('details[data-dropdown][open]').forEach((d) => {
        if (d !== el) d.open = false;
      });
    };
    document.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('keydown', onKeyDown);
    el.addEventListener('focusout', onFocusOut);
    el.addEventListener('toggle', onToggle);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('keydown', onKeyDown);
      el.removeEventListener('focusout', onFocusOut);
      el.removeEventListener('toggle', onToggle);
    };
  }, []);
  return (
    <details ref={ref} data-dropdown="" {...props}>
      {children}
    </details>
  );
}
