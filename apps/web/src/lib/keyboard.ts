import type { KeyboardEvent } from 'react';

/**
 * True for the Enter keydown that only confirms an IME composition (Japanese, Chinese, Korean
 * input) – custom enter-to-submit handlers must ignore it. `isComposing` alone is not enough:
 * Safari resets it before the confirming keydown, but that keydown still reports keyCode 229.
 */
export function isImeComposing(event: KeyboardEvent): boolean {
  return event.nativeEvent.isComposing || event.keyCode === 229;
}

/**
 * keydown handler for a single-line input that runs `action` on Enter (instead of a native form
 * submit, e.g. when the input sits inside another form). IME-safe: the Enter that confirms a
 * composition is swallowed without running the action.
 */
export function onEnterKey(action: () => void) {
  return (event: KeyboardEvent) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (isImeComposing(event)) return;
    action();
  };
}
