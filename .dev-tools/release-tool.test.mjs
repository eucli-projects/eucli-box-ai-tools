import test from 'node:test';
import assert from 'node:assert/strict';
import { buildVersionEntryTemplate } from './release-tool.mjs';

const gitState = {
  commit: '0123456789abcdef0123456789abcdef01234567',
  commitTime: '2026-12-24T08:00:00.000Z',
  recorded: true,
};

test('buildVersionEntryTemplate includes normalized capabilities and strips host-derived flags', () => {
  const entry = buildVersionEntryTemplate(
    {
      id: 'ai-image',
      version: '0.2.0',
      releaseNotes: '## 0.2.0\n\n- test',
      toolDef: {
        eucliBoxCompatibility: { minimumVersion: '0.1.0', maximumVersionExclusive: '0.2.0' },
        capabilities: [
          {
            id: 'session-attachments',
            access: 'read',
            name: '读取会话图片',
            description: '读取参考图',
            grantRequired: true,
            domain: 'session-attachments',
            delivery: 'request',
          },
          {
            id: 'session-attachments',
            access: 'write',
            name: '写入会话图片',
          },
        ],
      },
    },
    gitState,
  );

  assert.deepEqual(entry.capabilities, [
    {
      id: 'session-attachments',
      access: 'read',
      name: '读取会话图片',
      description: '读取参考图',
    },
    {
      id: 'session-attachments',
      access: 'write',
      name: '写入会话图片',
    },
  ]);
});

test('buildVersionEntryTemplate emits explicit empty capabilities array when tool declares none', () => {
  const entry = buildVersionEntryTemplate(
    {
      id: 'context7',
      version: '0.2.0',
      releaseNotes: '## 0.2.0\n\n- test',
      toolDef: {
        eucliBoxCompatibility: { minimumVersion: '0.1.0', maximumVersionExclusive: '0.2.0' },
      },
    },
    gitState,
  );

  assert.ok(Array.isArray(entry.capabilities));
  assert.equal(entry.capabilities.length, 0);
});
