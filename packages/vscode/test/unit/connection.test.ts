import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it } from 'node:test'
import { createConnection } from '../../src/client/connection.ts'

it('ignores an earlier client that finishes starting after a restart', { skip: process.platform === 'win32' }, async () => {
  const home = mkdtempSync(join(tmpdir(), 'harness-connection-'))
  const clientPath = join(home, 'client')
  writeFileSync(clientPath, `#!/bin/sh
echo "serving AgentService on http://127.0.0.1:41234"
exec sleep 10
`, { mode: 0o755 })
  const connection = createConnection({
    home,
    settings: () => ({ clientPath, agentUrl: '', lockFile: '' }),
    log() {}
  })
  try {
    const first = connection.endpoint()
    assert.equal(connection.endpoint(), first)
    connection.reset()
    const next = connection.endpoint()
    await assert.rejects(first, /cancelled/)
    assert.equal((await next).url, 'http://127.0.0.1:41234')
    assert.equal(connection.endpoint(), next)
  } finally {
    connection.reset()
  }
})

it('retries failed client lookup using the current settings', async () => {
  let attempt = 0
  const connection = createConnection({
    home: tmpdir(),
    settings: () => ({ agentUrl: `invalid-${++attempt}`, clientPath: '', lockFile: '' }),
    log() {}
  })
  await assert.rejects(connection.endpoint(), /loopback/)
  await assert.rejects(connection.endpoint(), /loopback/)
  assert.equal(attempt, 2)
})
