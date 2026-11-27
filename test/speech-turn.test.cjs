const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function room() {
  const elements = new Map();
  const commands = [];
  const track = { stopped: false, stop() { this.stopped = true; }, addEventListener() {} };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  let onEvent;
  let microphoneRequests = 0;
  let recorder;
  const element = id => {
    if (!elements.has(id)) elements.set(id, {
      value: '', textContent: '', classList: { add() {}, remove() {}, toggle() {} },
      addEventListener() {}, replaceChildren() {}, append() {}, insertAdjacentHTML() {}
    });
    return elements.get(id);
  };
  const context = vm.createContext({
    document: { getElementById: element, querySelectorAll: () => [], addEventListener() {} },
    window: {
      interview: { onEvent: callback => { onEvent = callback; }, invoke: async (method, params) => {
        if (method === 'bootstrap') return new Promise(() => {});
        commands.push({ method, params, trackStopped: track.stopped });
      } },
      addEventListener() {}
    },
    navigator: { mediaDevices: { getUserMedia: async () => { microphoneRequests++; return stream; } } },
    MediaRecorder: class {
      constructor() { recorder = this; this.mimeType = 'audio/webm'; this.state = 'inactive'; }
      start() { this.state = 'recording'; }
      stop() { this.state = 'inactive'; }
    },
    Blob, Date, setTimeout: () => 1, clearTimeout() {}, setInterval() {},
    closeMicrophone: value => value?.getTracks().forEach(item => item.stop()),
    recordingAsWave: async () => 'complete-wave', MAX_RECORDING_MS: 300000
  });
  const run = source => vm.runInContext(source, context);
  run(fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8'));
  run("state.session={status:'active'};state.recognitionReady=true;render=()=>{};");
  return {
    commands, element, run, track,
    emit: event => onEvent({ type: 'speech', event }),
    get microphoneRequests() { return microphoneRequests; },
    async finishMedia() {
      recorder.ondataavailable({ data: new Blob(['whole audio']) });
      await recorder.onstop();
    }
  };
}

test('a recorded answer is transcribed once after finishing and stays editable until sent', async () => {
  const app = room();
  assert.equal(app.microphoneRequests, 0);
  app.element('answer-text').value = '先写的内容';
  await app.run('toggleRecording()');
  assert.equal(app.microphoneRequests, 1);
  assert.equal(app.element('answer-text').value, '先写的内容');
  assert.equal(app.commands.length, 0, 'recording must not start ASR or submit');
  await app.run('sendAnswer()');
  assert.equal(app.commands.length, 0, 'send shortcut must wait for transcription');
  await app.run('toggleRecording()');
  await app.finishMedia();
  const [command] = app.commands;
  assert.equal(command.method, 'speech/transcribe');
  assert.equal(command.params.wav, 'complete-wave');
  assert.equal(command.trackStopped, true);
  assert.equal(app.commands.length, 1);
  app.emit({ type: 'transcribed', id: command.params.id, text: '这是完整的一段话' });
  assert.equal(app.element('answer-text').value, '先写的内容\n这是完整的一段话');
  assert.equal(app.element('mini-answer-text').value, app.element('answer-text').value);
  assert.equal(app.commands.length, 1, 'transcription must not submit the answer');
  app.element('answer-text').value += '。已修订';
  await app.run('sendAnswer()');
  assert.equal(app.commands[1].method, 'session/answer');
  assert.match(app.commands[1].params.text, /已修订$/);
});

test('playback releases the microphone before speaking and discards the interrupted recording', async () => {
  const app = room();
  await app.run('toggleRecording()');
  await app.run("speak('下一道题')");
  await app.finishMedia();
  assert.deepEqual(app.commands.map(command => command.method), ['speech/speak']);
  assert.equal(app.commands[0].trackStopped, true);
  app.emit({ type: 'spoken', id: app.commands[0].params.id });
  assert.equal(app.microphoneRequests, 1, 'playback completion must not restart microphone');
});

test('a cancelled transcription cannot overwrite a draft even if a late result arrives', async () => {
  const app = room();
  app.element('answer-text').value = '保留这段文字';
  await app.run('toggleRecording()');
  await app.run('toggleRecording()');
  await app.finishMedia();
  const id = app.commands[0].params.id;
  await app.run('cancelRecording()');
  assert.equal(app.commands[1].method, 'speech/cancel-transcription');
  assert.equal(app.commands[1].params.id, id);
  app.emit({ type: 'transcribed', id, text: '过期结果' });
  assert.equal(app.element('answer-text').value, '保留这段文字');
});
