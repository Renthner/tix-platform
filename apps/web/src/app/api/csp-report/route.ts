import { DomainError, readBodyText } from '@tix/core';
import {
  CSP_REPORT_MAX_BYTES,
  CspReportLog,
  isCspReportContentType,
  parseCspReports,
} from '@/lib/csp-report';
import { clientIp, enforceRateLimit } from '@/server/http';
import { logger } from '@/server/logger';

export const dynamic = 'force-dynamic';

/** Report bodies per client address and minute (one page load sends a handful at most). */
const REPORTS_PER_MINUTE = 60;

const globalForCsp = globalThis as typeof globalThis & { __tixCspReportLog?: CspReportLog };

const noContent = () =>
  new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });

/**
 * POST – CSP violation reports sent by browsers (`report-to csp` / `report-uri`, see
 * `server/csp.ts`). No authentication (browsers send no credentials with reports); size- and
 * rate-limited; only a minimised form of each report is logged (`lib/csp-report.ts`), deduplicated
 * and capped per minute. Nothing is stored. Always 204 for accepted requests – also when a report
 * is dropped – so the endpoint reveals nothing.
 */
export async function POST(request: Request) {
  if (!isCspReportContentType(request.headers.get('content-type'))) {
    return new Response(null, { status: 415, headers: { 'cache-control': 'no-store' } });
  }
  try {
    await enforceRateLimit('csp-report', await clientIp(), REPORTS_PER_MINUTE, 60_000);
    const text = await readBodyText(request, CSP_REPORT_MAX_BYTES);
    globalForCsp.__tixCspReportLog ??= new CspReportLog();
    const sink = globalForCsp.__tixCspReportLog;
    for (const violation of parseCspReports(text)) {
      const decision = sink.record(violation);
      if (!decision.log) continue;
      logger.warn(
        {
          csp: violation,
          ...(decision.repeats ? { repeats: decision.repeats } : {}),
          ...(decision.dropped ? { droppedByCap: decision.dropped } : {}),
        },
        '[csp] violation report',
      );
    }
  } catch (err) {
    if (err instanceof DomainError && err.status === 413) {
      return new Response(null, { status: 413, headers: { 'cache-control': 'no-store' } });
    }
    // Rate limited, unreadable body or Redis unavailable: drop the report silently.
    if (!(err instanceof DomainError)) logger.debug({ err }, '[csp] report dropped');
  }
  return noContent();
}
