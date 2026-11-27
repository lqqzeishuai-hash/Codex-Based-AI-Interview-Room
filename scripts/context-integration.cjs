const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { CodexClient } = require('../src/core/codex.cjs');
const { trackTestThreads } = require('./test-threads.cjs');
const root = path.resolve(__dirname, '..');
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'interview-context-'));
const client = new CodexClient();
const tracker = trackTestThreads(client, path.join(root, 'qa/context-thread-cleanup.json'));
const evidence = { checks: [] };
(async () => {
  try {
    await client.connect();
    // A self-contained persistent fixture replaces the old dependency on a
    // previous interview's rollout (interviews are intentionally ephemeral).
    const { thread: source } = await client.request('thread/start', { cwd: directory, sandbox: 'read-only', approvalPolicy: 'never', ephemeral: false, developerInstructions: '这是虚构的上下文验证，只需记住用户提供的事实，不调用工具。' });
    evidence.sourceThread = source.id;
    await client.runPrompt(source.id, '验证专用虚构项目：库存查询缓存TTL是37秒。只回答“已记住”，不调用工具。', 90000);
    assert.ok((await client.listThreads()).some(thread => thread.id === source.id));
    evidence.checks.push('已有持久会话仍可从本地会话选择器读取');
    const fork = await client.createThread({ cwd: directory, instructions: '只根据继承的对话回答。只读，不调用工具。', sourceThreadId: source.id });
    assert.notEqual(fork.id, source.id); assert.equal(fork.ephemeral, true); assert.equal(fork.path, null);
    evidence.forkThread = fork.id;
    const result = await client.runPrompt(fork.id, '候选人所说的库存查询缓存TTL是多少秒？只回答数值和秒，不调用工具。', 90000);
    assert.match(result.text, /37/); evidence.response = result.text;
    evidence.checks.push('导入已有会话的临时分支继承37秒TTL上下文');
    await tracker.assertHidden(); evidence.checks.push('临时分支在生成回答后仍未进入Codex会话列表');
    evidence.success = true;
  } catch (error) { evidence.error=error.message; throw error; } finally {
    evidence.cleanup = await tracker.cleanup();
    fs.writeFileSync(path.join(root, 'qa/context-results.json'), JSON.stringify(evidence, null, 2));
    const resolved = path.resolve(directory);
    assert.ok(resolved.startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(resolved).startsWith('interview-context-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  }
  console.log(JSON.stringify({ passed: evidence.checks.length, failed: 0, response: evidence.response, cleanupComplete: evidence.cleanup.cleanupComplete }));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
