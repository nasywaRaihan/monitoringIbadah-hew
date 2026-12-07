// Clean client-side 16kHz mono PCM-to-WAV encoder and decoder utility
// Ensures universal mobile compatibility (Android Chrome, iOS Safari, Samsung Internet, Desktop)
// by sending compact, standard RIFF/WAVE audio/wav instead of fragmented MP4/WebM chunks.

export interface EncodedWavResult {
  wavBlob: Blob;
  sampleRate: number;
  durationSec: number;
  peakAmplitude: number; // 0.0 .. 1.0
  rmsAmplitude: number; // 0.0 .. 1.0
}

function writeAsciiString(view: DataView, offset: number, str: string) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

/**
 * Downsamples Float32 PCM samples from sourceSampleRate to 16000 Hz mono Int16 PCM
 * and measures true peak & RMS energy across the recording.
 */
export function encodeFloat32ChunksToWav(
  chunks: Float32Array[],
  sourceSampleRate: number,
  targetSampleRate: number = 16000
): EncodedWavResult | null {
  if (!chunks || chunks.length === 0 || !sourceSampleRate || sourceSampleRate <= 0) {
    return null;
  }

  let totalLength = 0;
  for (const chunk of chunks) {
    totalLength += chunk.length;
  }
  if (totalLength === 0) return null;

  const merged = new Float32Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }

  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < merged.length; i++) {
    const abs = Math.abs(merged[i]);
    if (abs > peak) peak = abs;
    sumSq += merged[i] * merged[i];
  }
  const rms = Math.sqrt(sumSq / merged.length);

  // Downsample using linear interpolation to targetSampleRate (16kHz)
  const ratio = sourceSampleRate / targetSampleRate;
  const targetLength = Math.max(1, Math.round(merged.length / ratio));
  const pcm16 = new Int16Array(targetLength);

  for (let i = 0; i < targetLength; i++) {
    const srcPos = i * ratio;
    const idx0 = Math.min(merged.length - 1, Math.floor(srcPos));
    const idx1 = Math.min(merged.length - 1, idx0 + 1);
    const frac = srcPos - idx0;
    const sample = merged[idx0] * (1 - frac) + merged[idx1] * frac;
    const clamped = Math.max(-1, Math.min(1, sample));
    pcm16[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
  }

  const dataByteLength = pcm16.length * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  writeAsciiString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAsciiString(view, 8, 'WAVE');
  writeAsciiString(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM subchunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, 1, true); // NumChannels = 1 (Mono)
  view.setUint32(24, targetSampleRate, true);
  view.setUint32(28, targetSampleRate * 2, true); // ByteRate
  view.setUint16(32, 2, true); // BlockAlign
  view.setUint16(34, 16, true); // BitsPerSample
  writeAsciiString(view, 36, 'data');
  view.setUint32(40, dataByteLength, true);

  let byteOffset = 44;
  for (let i = 0; i < pcm16.length; i++, byteOffset += 2) {
    view.setInt16(byteOffset, pcm16[i], true);
  }

  return {
    wavBlob: new Blob([buffer], { type: 'audio/wav' }),
    sampleRate: targetSampleRate,
    durationSec: targetLength / targetSampleRate,
    peakAmplitude: peak,
    rmsAmplitude: rms,
  };
}

/**
 * Fallback decoder: decodes a compressed MediaRecorder Blob (webm/mp4/ogg) via Web Audio API
 * into a standard 16kHz mono audio/wav Blob.
 */
export async function decodeAudioBlobToWav(audioBlob: Blob): Promise<EncodedWavResult | null> {
  if (!audioBlob || audioBlob.size === 0) return null;
  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;
  if (!AudioCtx) return null;

  let ctx: AudioContext | null = null;
  try {
    const arrayBuffer = await audioBlob.arrayBuffer();
    ctx = new AudioCtx();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    const numChannels = audioBuffer.numberOfChannels || 1;
    const length = audioBuffer.length;
    if (length === 0) return null;

    const mono = new Float32Array(length);
    for (let ch = 0; ch < numChannels; ch++) {
      const chData = audioBuffer.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        mono[i] += chData[i] / numChannels;
      }
    }

    return encodeFloat32ChunksToWav([mono], audioBuffer.sampleRate || 44100, 16000);
  } catch (err) {
    console.warn('decodeAudioBlobToWav fallback notice:', err);
    return null;
  } finally {
    if (ctx && ctx.state !== 'closed') {
      ctx.close().catch(() => {});
    }
  }
}
