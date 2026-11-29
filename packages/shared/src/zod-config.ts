import { z } from 'zod';

/**
 * Zod probes `new Function("")` to decide whether it may JIT-compile object parsers. Under our
 * CSP (no `script-src 'unsafe-eval'`) that probe raises a violation report in the browser, so
 * JIT is switched off everywhere. Every module that builds zod schemas imports this file first
 * (not the package barrel: client code that needs no schema must not pull zod into its bundle).
 */
z.config({ jitless: true });
