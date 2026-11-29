/**
 * `Clear-Site-Data` after a sign-out (shop customer and admin). Standalone (no imports): shared by
 * the sign-out actions, the client trigger in the root layout and the route handler.
 *
 * Server actions cannot set arbitrary response headers, so a sign-out sets the short-lived flag
 * cookie below; the next page of the same browser (`ClearSiteDataTrigger`) then POSTs to the
 * route, which answers with the header and removes the flag. That way the header arrives after
 * the session has ended, also when the landing page comes from the page cache.
 *
 * Only `"cache"`: it drops cached authenticated pages (HTTP cache, and in Chromium the
 * back/forward cache) so the next person at a shared box-office PC cannot page back into them.
 * Deliberately NOT `"cookies"` – it would end the anonymous cart session (`tix_sid`), the other
 * still signed-in session (shop and admin sign-outs are independent unless linked), the theme,
 * locale and cookie-notice preferences, and it applies to the whole registrable domain (other
 * apps on sibling subdomains). NOT `"storage"` – the app keeps no personal data in web storage
 * (only tab ids, scroll positions, seat-hold snapshots and the editor's single-key-shortcut
 * accessibility preference), and wiping it would drop that preference and orphan a box-office
 * tab that is still open in another window.
 */
export const CLEAR_SITE_DATA_COOKIE = 'tix_csd';
export const CLEAR_SITE_DATA_PATH = '/api/session/clear-site-data';
export const CLEAR_SITE_DATA_VALUE = '"cache"';
/** The flag only has to survive the redirect after the sign-out. */
export const CLEAR_SITE_DATA_COOKIE_MAX_AGE_SECONDS = 300;
