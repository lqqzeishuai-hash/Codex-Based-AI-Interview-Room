const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { CodexClient } = require('../src/core/codex.cjs');

// Record IDs as soon as app-server reports creation, including forked threads.
// Cleanup never selects threads by title or touches unrecorded user threads.
function trackTestThreads(client, evidencePath) {
  const evidence = { startedAt: new Date().toISOString(), created: [], cleanupComplete: false };
  const save = () => { fs.mkdirSync(path.dirname(evidencePath), { recursive: true }); fs.writeFileSync(evidencePath, JSON.stringify(evidence, null, 2)); };
  const record = thread => {
    if (!thread?.id || evidence.created.some(entry => entry.id === thread.id)) return;
    evidence.created.push({ id: thread.id, ephemeral: thread.ephemeral, path: thread.path, cwd: thread.cwd, parentThreadId: thread.forkedFromId || null, createdAt: new Date().toISOString(), confirmedAbsent: false });
    save();
  };
  const request = client.request.bind(client);
  client.request = async (method, params, ...rest) => {
    const result = await request(method, params, ...rest);
    if (method === 'thread/start' || method === 'thread/fork') record(result.thread);
    return result;
  };
  const handle = client.handle.bind(client);
  client.handle = message => { if (message.method === 'thread/started') record(message.params?.thread); return handle(message); };
  save();

  async function listedIds(observer, archived) {
    const ids = []; let cursor;
    do {
      const page = await observer.request('thread/list', { limit: 100, archived, modelProviders: [], sourceKinds: [], ...(cursor ? { cursor } : {}) });
      ids.push(...page.data.map(thread => thread.id)); cursor = page.nextCursor;
    } while (cursor);
    return ids;
  }
  async function assertHidden() {
    const ids = await listedIds(client, false);
    for (const entry of evidence.created.filter(thread => thread.ephemeral)) {
      assert.equal(entry.path, null, `临时线程 ${entry.id} 不应有磁盘路径`);
      assert.ok(!ids.includes(entry.id), `临时线程 ${entry.id} 不应进入 Codex 历史列表`);
    }
    evidence.hiddenWhileConnected = true; save();
  }
  let cleanupPromise;
  function cleanup() { return cleanupPromise ||= cleanupNow(); }
  async function cleanupNow() {
    const child = client.child;
    const exited = child && child.exitCode === null ? new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('测试 app-server 退出超时，不能确认已释放连接')), 10000);
      child.once('exit', () => { clearTimeout(timer); resolve(); });
    }) : Promise.resolve();
    await client.close(); await exited;
    evidence.connectionClosedAt = new Date().toISOString(); save();
    const observer = new CodexClient();
    try {
      if (evidence.created.length) await observer.connect();
      // Forks are recorded after their parents, so release children first.
      for (const entry of [...evidence.created].reverse()) {
        for (let attempt = 1; attempt <= 3; attempt++) {
          try {
            await observer.request('thread/delete', { threadId: entry.id });
            entry.deleteResult = 'success'; break;
          } catch (error) {
            entry.deleteError = error.message; save();
            // Closing their owner destroys ephemeral threads without a rollout.
            if (entry.ephemeral) break;
            if (attempt === 3) throw error;
            await new Promise(resolve => setTimeout(resolve, 200));
          }
        }
        let missing = false;
        try { await observer.request('thread/read', { threadId: entry.id, includeTurns: true }); }
        catch (error) {
          entry.readAfterCleanup = error.message;
          missing = /not found|not loaded|no rollout|does not exist|unable to (?:find|load)|cannot find/i.test(error.message);
          if (!missing) throw error;
        }
        assert.ok(missing, `测试线程 ${entry.id} 仍能读取`);
        if (entry.path) assert.ok(!fs.existsSync(entry.path), `测试线程 ${entry.id} 的rollout仍存在`);
        entry.confirmedAbsent = true; entry.cleanedAt = new Date().toISOString(); save();
      }
      if (evidence.created.length) {
        const active = await listedIds(observer, false); const archived = await listedIds(observer, true);
        for (const entry of evidence.created) assert.ok(!active.includes(entry.id) && !archived.includes(entry.id), `测试线程 ${entry.id} 仍在列表`);
        evidence.remainingRecordedIds = evidence.created.filter(entry => active.includes(entry.id) || archived.includes(entry.id)).map(entry => entry.id);
      }
      evidence.cleanupComplete = true; save();
    } catch (error) { evidence.cleanupError = error.message; save(); throw error; }
    finally { await observer.close(); }
    return evidence;
  }
  const onSignal = signal => {
    cleanup().then(() => process.exit(signal === 'SIGINT' ? 130 : 143), error => { console.error(error.stack); process.exit(1); });
  };
  const onInterrupt = () => onSignal('SIGINT');
  const onTerminate = () => onSignal('SIGTERM');
  process.once('SIGINT', onInterrupt); process.once('SIGTERM', onTerminate);
  return { evidence, assertHidden, cleanup };
}
module.exports = { trackTestThreads };
