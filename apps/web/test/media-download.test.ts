// Content-Disposition of media downloads (run via `pnpm --filter @tix/web test`).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  contentDisposition,
  mediaDownloadName,
  parseByteRange,
} from '../src/lib/media-download.ts';

test('the extension is enforced and path parts are stripped', () => {
  assert.equal(mediaDownloadName('hall', 'glb'), 'hall.glb');
  assert.equal(mediaDownloadName('hall.GLB', 'glb'), 'hall.GLB');
  assert.equal(mediaDownloadName('hall.gltf', 'glb'), 'hall.glb');
  assert.equal(mediaDownloadName('../../etc/passwd', 'glb'), 'etcpasswd.glb');
  assert.equal(mediaDownloadName('..\\x\u0000.glb', 'glb'), 'x.glb');
  assert.equal(mediaDownloadName('', 'glb'), 'download.glb');
  assert.equal(mediaDownloadName('photo.jpg'), 'photo.jpg');
});

test('attachment headers carry an ASCII fallback and an encoded name', () => {
  assert.equal(
    contentDisposition('attachment', 'hall.glb', 'glb'),
    'attachment; filename="hall.glb"',
  );
  const header = contentDisposition('attachment', 'Bühne "Süd".glb', 'glb');
  assert.ok(header.includes('attachment; filename="B_hne__S_d_.glb"'));
  assert.ok(header.includes("filename*=UTF-8''B%C3%BChne%20%22S%C3%BCd%22.glb"));
  assert.ok(!/[\r\n]/.test(header));
});

test('single byte ranges (media players), everything else serves the whole file', () => {
  assert.deepEqual(parseByteRange('bytes=0-1', 100), { start: 0, end: 1 });
  assert.deepEqual(parseByteRange('bytes=90-', 100), { start: 90, end: 99 });
  assert.deepEqual(parseByteRange('bytes=-10', 100), { start: 90, end: 99 });
  assert.deepEqual(parseByteRange('bytes=0-500', 100), { start: 0, end: 99 });
  assert.equal(parseByteRange('bytes=100-', 100), 'unsatisfiable');
  assert.equal(parseByteRange('bytes=-0', 100), 'unsatisfiable');
  assert.equal(parseByteRange('bytes=5-1', 100), null);
  assert.equal(parseByteRange('bytes=0-1,5-6', 100), null);
  assert.equal(parseByteRange('bytes=-', 100), null);
  assert.equal(parseByteRange(null, 100), null);
});
