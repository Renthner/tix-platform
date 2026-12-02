import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

interface JournalEntry {
  idx: number;
  when: number;
  tag: string;
}

describe('migration journal', () => {
  const journal = JSON.parse(
    readFileSync(resolve(__dirname, '../migrations/meta/_journal.json'), 'utf8'),
  ) as { entries: JournalEntry[] };

  it('has strictly increasing timestamps (drizzle skips migrations that are not newer)', () => {
    journal.entries.forEach((entry, i) => {
      expect(entry.idx).toBe(i);
      if (i > 0) {
        expect(entry.when, `${entry.tag} after ${journal.entries[i - 1]!.tag}`).toBeGreaterThan(
          journal.entries[i - 1]!.when,
        );
      }
    });
  });

  it('has no timestamp in the future', () => {
    for (const entry of journal.entries) {
      expect(entry.when, entry.tag).toBeLessThanOrEqual(Date.now());
    }
  });
});
