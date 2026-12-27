import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

const { startTestServer } = await import('../../support/helpers.ts');

describe('a connection dropped mid-upload', () => {
  it('is logged as client_gone, not as a 500', async (t) => {
    const server = await startTestServer();
    const lines: string[] = [];
    t.mock.method(console, 'log', (line: string) => lines.push(line));
    t.mock.method(console, 'error', (line: string) => lines.push(line));

    const socket = connect(Number(new URL(server.baseUrl).port), '127.0.0.1');
    socket.write(
      'POST /pdf/repair HTTP/1.1\r\nHost: x\r\nContent-Type: multipart/form-data; boundary=b\r\n' +
        'Content-Length: 100000\r\n\r\n--b\r\nContent-Disposition: form-data; name="file"; ' +
        'filename="a.pdf"\r\n\r\n%PDF-',
    );
    await sleep(300);
    socket.destroy();
    await sleep(500);
    await server.close();

    assert.equal(lines.length, 1, lines.join('\n'));
    assert.equal(JSON.parse(lines[0]!).outcome, 'client_gone');
  });
});
