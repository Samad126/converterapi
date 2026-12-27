import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

const { runProcess } = await import('../../../src/engines/soffice.engine.ts');

describe('runProcess', () => {
  it('SIGKILLs a child that ignores SIGTERM after its deadline', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'converter-kill-'));
    const outcome = await runProcess({
      bin: process.execPath,
      args: [
        '-e',
        "process.on('SIGTERM', () => {}); require('fs').writeFileSync('" +
          join(workspace, 'pid') +
          "', String(process.pid)); setInterval(() => {}, 1000);",
      ],
      workspace,
      deadline: Date.now() + 1_500,
    });
    assert.equal(outcome.kind, 'timeout');

    const pid = Number(await readFile(join(workspace, 'pid'), 'utf8'));
    await sleep(6_000);
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
    await rm(workspace, { recursive: true, force: true });
  });
});
