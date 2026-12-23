import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scanHardware } from './hardware.ts';

test('scanHardware reports this machine', async () => {
  const { cpu, ram } = await scanHardware();
  assert.ok(cpu.model.length > 0);
  assert.ok(cpu.logicalCores > 0);
  assert.ok(ram.freeBytes > 0 && ram.freeBytes <= ram.totalBytes);
});
