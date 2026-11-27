const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { InterviewController } = require('../src/core/controller.cjs');
const { Store } = require('../src/core/store.cjs');

function fixture(t, codex) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'interview-delete-test-'));
  t.after(() => {
    const resolved = path.resolve(directory);
    assert.ok(resolved.startsWith(path.resolve(os.tmpdir()) + path.sep));
    assert.ok(path.basename(resolved).startsWith('interview-delete-test-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  });
  return new InterviewController({ dataDirectory: directory, ...(codex ? { codex } : {}) });
}
function session(id, status = 'completed') {
  return { id, createdAt: '2026-11-17T01:00:00Z', role: '后端工程师', status, threadId: 'retained-codex-thread', messages: [{ role: 'assistant', text: '如何处理重试？' }, { role: 'user', text: '通过幂等键去重。' }], report: '复盘内容', questionReview: { status: 'completed', items: [] }, reviewChat: { messages: [{ role: 'assistant', text: '答疑内容' }] } };
}
test('deleting a record removes its transcript and reviews across restarts, preserving other records and settings', async t => {
  const app = fixture(t), removed = session('remove'), retained = session('retain');
  app.store.saveSettings({ role: '前端工程师' });
  app.store.saveSession(removed); app.store.saveSession(retained);
  assert.deepEqual(await app.invoke('session/delete', { id: removed.id }), { id: removed.id, deleted: true });
  const reopened = new Store(app.store.directory);
  assert.equal(reopened.session(removed.id), null);
  assert.equal(fs.existsSync(path.join(app.store.directory, 'sessions', removed.id + '.json')), false);
  assert.deepEqual(reopened.session(retained.id), retained);
  assert.deepEqual(reopened.sessions().map(s => s.id), [retained.id]);
  assert.equal(reopened.settings().role, '前端工程师');
  await assert.rejects(app.invoke('session/read', { id: removed.id }), /没有找到/);
  await assert.rejects(app.invoke('session/export', { id: removed.id }), /没有可导出/);
  await assert.rejects(app.invoke('session/delete', { id: removed.id }), /没有找到/);
});
test('deleting the last completed current interview clears it without recreating the record', async t => {
  const app = fixture(t); app.current = session('current'); app.publish();
  await app.invoke('session/delete', { id: app.current.id });
  const bootstrap = await app.invoke('bootstrap');
  assert.equal(bootstrap.session, null); assert.deepEqual(bootstrap.history, []);
  await assert.rejects(app.invoke('session/finish'), /还没有开始/);
  await assert.rejects(app.invoke('session/export'), /没有可导出/);
  assert.deepEqual(new Store(app.store.directory).sessions(), []);
});
test('active interviews are protected, including failed turns, while unrelated old records can be deleted', async t => {
  const app = fixture(t); const current = session('active', 'active'); app.current = current; app.publish();
  await assert.rejects(app.invoke('session/delete', { id: current.id }), /先结束当前面试/);
  assert.deepEqual(app.store.session(current.id), current);
  app.store.saveSession(session('older'));
  await app.invoke('session/delete', { id: 'older' });
  assert.deepEqual(app.store.sessions().map(s => s.id), [current.id]);
});
test('deleting outside the sessions directory is rejected without touching settings', async t => {
  const app = fixture(t); const settings = app.store.saveSettings({ role: '平台工程师' });
  for (const id of ['../settings', '..\\settings', '', null, undefined, ['settings'], { id: 'settings' }]) {
    await assert.rejects(app.invoke('session/delete', { id }), /无效的面试编号/);
  }
  assert.deepEqual(app.store.settings(), settings);
});
test('a filesystem deletion failure preserves the current record and allows retry', async t => {
  const app = fixture(t); app.current = session('locked'); app.publish();
  const target = path.join(app.store.directory, 'sessions', 'locked.json');
  fs.renameSync(target, target + '.backup'); fs.mkdirSync(target);
  await assert.rejects(app.invoke('session/delete', { id: 'locked' }), /删除失败/);
  assert.equal((await app.invoke('bootstrap')).session.id, 'locked');
  fs.rmdirSync(target); fs.renameSync(target + '.backup', target);
  await app.invoke('session/delete', { id: 'locked' });
  assert.equal(app.store.session('locked'), null);
});
test('a record cannot be deleted while its coaching request is pending and stays deleted after completion', async t => {
  const codex = new EventEmitter(); let finish;
  codex.createThread = async () => ({ id: 'fake-coach-thread' });
  codex.runPrompt = () => new Promise(resolve => { finish = () => resolve({ text: '使用幂等键处理重试。' }); });
  const app = fixture(t, codex); const record = session('coaching'); app.store.saveSession(record);
  const pending = app.invoke('review/ask', { id: record.id, text: '能举例解释吗？' });
  // Wait for the real review pipeline to reach the model boundary.
  await new Promise(resolve => setImmediate(resolve));
  try {
    await assert.rejects(app.invoke('session/delete', { id: record.id }), /正在生成核对或答疑/);
    assert.ok(app.store.session(record.id));
  } finally { finish(); await pending; }
  await app.invoke('session/delete', { id: record.id });
  assert.equal(new Store(app.store.directory).session(record.id), null);
});
