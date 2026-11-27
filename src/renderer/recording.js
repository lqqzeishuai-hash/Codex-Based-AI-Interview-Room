'use strict';

// Keep the capture private to the renderer until this answer is finished.
const MAX_RECORDING_MS = 5 * 60 * 1000;

function closeMicrophone(stream) {
  for (const track of stream?.getTracks() ?? []) track.stop();
}

async function recordingAsWave(recording) {
  const sampleRate = 16000;
  const context = new AudioContext({ sampleRate });
  let audio;
  try {
    audio = await context.decodeAudioData(await recording.arrayBuffer());
  } finally {
    await context.close();
  }
  const sampleCount = Math.min(audio.length, sampleRate * MAX_RECORDING_MS / 1000);
  const bytes = new ArrayBuffer(44 + sampleCount * 2);
  const wave = new DataView(bytes);
  function tag(offset, text) {
    for (let i = 0; i < text.length; i++) wave.setUint8(offset + i, text.charCodeAt(i));
  }
  tag(0, 'RIFF'); wave.setUint32(4, bytes.byteLength - 8, true);
  tag(8, 'WAVE'); tag(12, 'fmt '); wave.setUint32(16, 16, true);
  wave.setUint16(20, 1, true); wave.setUint16(22, 1, true);
  wave.setUint32(24, sampleRate, true); wave.setUint32(28, sampleRate * 2, true);
  wave.setUint16(32, 2, true); wave.setUint16(34, 16, true);
  tag(36, 'data'); wave.setUint32(40, sampleCount * 2, true);
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
  for (let i = 0; i < sampleCount; i++) {
    let mixed = 0;
    for (const channel of channels) mixed += channel[i];
    const sample = Math.max(-1, Math.min(1, mixed / channels.length));
    wave.setInt16(44 + i * 2, sample * (sample < 0 ? 32768 : 32767), true);
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',', 2)[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([bytes], { type: 'audio/wav' }));
  });
}
