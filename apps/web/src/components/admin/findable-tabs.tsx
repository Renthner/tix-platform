'use client';

import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { flushSync } from 'react-dom';
import { Tabs } from '@/components/ui/tabs';

/**
 * Tabs whose inactive panels stay searchable with the browser's find-in-page: inactive panels
 * (`forceMount`) get `hidden="until-found"`, and a find match inside one switches to its tab
 * (`beforematch`). Browsers without `hidden=until-found` get a plain `hidden` – same as before.
 * Panels: `<TabsContent forceMount>` with the class
 * `[&[data-state=inactive]:not([hidden])]:hidden` (hides an inactive panel until the effect took
 * over with the `hidden` attribute) – not a constant exported here: a server component would
 * import a client reference. An until-found panel keeps its box: cancel its margin/gap.
 */
export function FindableTabs({
  defaultValue,
  ...props
}: Omit<ComponentProps<typeof Tabs>, 'value' | 'onValueChange' | 'defaultValue'> & {
  defaultValue: string;
}) {
  const [value, setValue] = useState(defaultValue);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const untilFound = 'onbeforematch' in document.body;
    const panels = Array.from(el.querySelectorAll<HTMLElement>('[role="tabpanel"]')).filter(
      (panel) => panel.closest('[data-slot="tabs"]') === el,
    );
    const listeners = panels.map((panel) => {
      if (panel.dataset.state === 'active') panel.removeAttribute('hidden');
      else panel.setAttribute('hidden', untilFound ? 'until-found' : '');
      // Radix panel ids end in "-content-<value>".
      const marker = panel.id.lastIndexOf('-content-');
      const next = marker >= 0 ? panel.id.slice(marker + '-content-'.length) : '';
      const onMatch = () => {
        // Synchronously, so the panel is active before the browser reveals the match.
        if (next) flushSync(() => setValue(next));
      };
      panel.addEventListener('beforematch', onMatch);
      return () => panel.removeEventListener('beforematch', onMatch);
    });
    return () => listeners.forEach((off) => off());
  }, [value]);
  return <Tabs ref={root} value={value} onValueChange={setValue} {...props} />;
}
