/**
 * `POST /pdf/ocr/jobs`. A PDF that already has text takes the passthrough path,
 * so these run without tesseract.
 */
import assert from 'node:assert/strict';
import { mkdtemp, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

const { startTestServer } = await import('../../support/helpers.ts');
type TestServer = Awaited<ReturnType<typeof startTestServer>>;
const { buildMinimalPdf } = await import('../../../src/lib/probe-documents.ts');
const { createConvertJob, discardConvertJob, startConvertJob } = await import(
  '../../../src/jobs/convert-jobs.service.ts'
);

let server: TestServer;

before(async () => {
  server = await startTestServer();
});

after(async () => {
  await server.close();
});

function submit(fields: Record<string, string> = {}): Promise<Response> {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(buildMinimalPdf(['This is a real text page']))]), 'scan.pdf');
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  return fetch(`${server.baseUrl}/pdf/ocr/jobs`, { method: 'POST', body: form });
}

describe('POST /pdf/ocr/jobs', () => {
  it('answers 202, finishes in the background and serves the PDF', async () => {
    const accepted = await submit();
    assert.equal(accepted.status, 202);
    const { id } = (await accepted.json()) as { id: string };

    let status = 'running';
    for (let attempt = 0; attempt < 30 && status !== 'done' && status !== 'failed'; attempt += 1) {
      const poll = await fetch(`${server.baseUrl}/convert/jobs/${id}?wait=2`);
      ({ status } = (await poll.json()) as { status: string });
    }
    assert.equal(status, 'done');

    const download = await fetch(`${server.baseUrl}/convert/jobs/${id}/download`);
    assert.equal(download.status, 200);
    assert.equal(download.headers.get('content-type'), 'application/pdf');
    assert.equal(Buffer.from(await download.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
  });

  it('refuses a bad "force" before accepting the job', async () => {
    const response = await submit({ force: 'maybe' });
    assert.equal(response.status, 400);
  });
});

describe('POST /convert/jobs/{id}/discard', () => {
  it('forgets the job', async () => {
    const { id } = (await (await submit()).json()) as { id: string };

    const discarded = await fetch(`${server.baseUrl}/convert/jobs/${id}/discard`, { method: 'POST' });
    assert.equal(discarded.status, 204);
    assert.equal((await fetch(`${server.baseUrl}/convert/jobs/${id}`)).status, 404);
  });

  it('aborts a running job and removes its workspace', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'converter-discard-'));
    const job = createConvertJob({ workspace });
    let aborted = false;
    startConvertJob(
      job,
      (signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            aborted = true;
            reject(signal.reason);
          });
        }),
    );

    await discardConvertJob(job.id);
    await sleep(200);

    assert.equal(aborted, true);
    await assert.rejects(stat(workspace), { code: 'ENOENT' });
  });
});
