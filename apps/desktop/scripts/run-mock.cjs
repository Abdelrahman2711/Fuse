const { spawnSync } = require('node:child_process');
const { existsSync, mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const profile = mkdtempSync(join(tmpdir(), 'fuse-test-'));
try {
  const env = { ...process.env, FUSE_MOCK_AUTH: '1', FUSE_TEST_PROFILE: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_RENDERER_URL;
  const result = spawnSync(require('electron'), [join(__dirname, 'mock-flow.cjs')], {
    env, stdio: 'inherit', timeout: 90000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0 || !existsSync(join(profile, 'passed'))) {
    throw Error('Electron exited before the mocked chat test passed');
  }
} finally {
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
