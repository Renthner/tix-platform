'use client';

import { useEffect } from 'react';

/**
 * Publishes the height of the sticky shop header as `--tix-header-h` on <html>: the CSS
 * `scroll-padding-top` keeps focused elements and anchor targets below the header (WCAG 2.4.11),
 * also when the header grows (logo / sponsor height, wrapped controls, zoom).
 */
export function StickyHeaderOffset() {
  useEffect(() => {
    const header = document.querySelector<HTMLElement>('header[data-shop-header]');
    if (!header) return;
    const root = document.documentElement;
    const apply = () => root.style.setProperty('--tix-header-h', `${header.offsetHeight}px`);
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(header);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--tix-header-h');
    };
  }, []);
  return null;
}
