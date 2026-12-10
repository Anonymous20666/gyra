export interface VoiceTrimRange {
  startSec: number;
  endSec: number;
}

export interface VoiceGhostParticle {
  id: string;
  /** Vertical position inside the track (0 = top, 100 = bottom) */
  topPct: number;
  /** Slight horizontal jitter in px (-2..2) so cut bars dissolve into organic dust */
  jitterX: number;
  /** Dot diameter in px */
  sizePx: number;
  /** Subtle opacity (0.2..0.65) */
  opacity: number;
}

export interface WaveformBarState {
  index: number;
  /** Normalized amplitude 0.12..1 */
  amplitude: number;
  /** Time center of this bar in seconds */
  timeSec: number;
  status: "active" | "played" | "cut";
  /** Ghost particles rendered when status === "cut" so the user sees their voice is still recoverable */
  particles: VoiceGhostParticle[];
}

export const MIN_TRIM_GAP_SEC = 0.25;

export function clampTrimRange(
  startSec: number,
  endSec: number,
  durationSec: number,
  minGapSec = MIN_TRIM_GAP_SEC,
): VoiceTrimRange {
  const safeDuration = Math.max(0.1, Number.isFinite(durationSec) ? durationSec : 0.1);
  const gap = Math.min(minGapSec, safeDuration * 0.5);
  let start = Math.max(0, Math.min(safeDuration - gap, Number.isFinite(startSec) ? startSec : 0));
  const end = Math.max(start + gap, Math.min(safeDuration, Number.isFinite(endSec) ? endSec : safeDuration));
  if (end - start < gap) {
    start = Math.max(0, end - gap);
  }
  return {
    startSec: Math.round(start * 100) / 100,
    endSec: Math.round(end * 100) / 100,
  };
}

export function formatVoiceDuration(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  if (safe < 60) {
    return `${mins}:${rem < 10 ? "0" : ""}${rem.toFixed(1)}`;
  }
  const secs = Math.floor(rem);
  return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
}

export function normalizeWaveformPeaks(rawSamples: number[], targetBars = 52): number[] {
  const count = Math.max(12, targetBars);
  if (!rawSamples || rawSamples.length === 0) {
    return Array.from({ length: count }, (_, i) => {
      const wave = 0.28 + Math.abs(Math.sin(i * 0.42)) * 0.36;
      return Math.round(wave * 100) / 100;
    });
  }

  const out: number[] = [];
  const step = rawSamples.length / count;
  let maxVal = 0.08;

  for (let i = 0; i < count; i += 1) {
    const lo = Math.floor(i * step);
    const hi = Math.max(lo + 1, Math.floor((i + 1) * step));
    let peak = 0;
    for (let j = lo; j < hi && j < rawSamples.length; j += 1) {
      const v = Math.abs(rawSamples[j] ?? 0);
      if (v > peak) peak = v;
    }
    if (peak > maxVal) maxVal = peak;
    out.push(peak);
  }

  return out.map((v) => {
    const normalized = v / maxVal;
    return Math.round(Math.max(0.14, Math.min(1, normalized)) * 100) / 100;
  });
}

function deterministicHash(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Computes per-bar visual state for the Telegram-inspired non-destructive trim editor.
 * Bars outside [trimStartSec, trimEndSec] turn into dispersed ghost particles tracing
 * the original voice amplitude so users visually know their cut audio is still recoverable.
 */
export function computeWaveformBarStates(
  peaks: number[],
  durationSec: number,
  trimStartSec: number,
  trimEndSec: number,
  playheadSec: number,
): WaveformBarState[] {
  const safeDuration = Math.max(0.1, durationSec);
  const { startSec, endSec } = clampTrimRange(trimStartSec, trimEndSec, safeDuration);
  const total = Math.max(1, peaks.length);

  return peaks.map((rawAmp, index) => {
    const amplitude = Math.max(0.12, Math.min(1, Number.isFinite(rawAmp) ? rawAmp : 0.2));
    const timeSec = ((index + 0.5) / total) * safeDuration;
    const isCut = timeSec < startSec || timeSec > endSec;

    if (isCut) {
      const particleCount = Math.max(2, Math.min(5, Math.round(amplitude * 5)));
      const halfSpanPct = Math.max(12, amplitude * 44);
      const particles: VoiceGhostParticle[] = [];
      for (let p = 0; p < particleCount; p += 1) {
        const ratio = particleCount === 1 ? 0.5 : p / (particleCount - 1);
        const h1 = deterministicHash(index * 31 + p * 17 + 3);
        const h2 = deterministicHash(index * 47 + p * 23 + 11);
        const yFromCenter = (ratio * 2 - 1) * halfSpanPct + (h1 - 0.5) * 8;
        particles.push({
          id: `gp-${index}-${p}`,
          topPct: Math.round(Math.max(8, Math.min(92, 50 + yFromCenter)) * 10) / 10,
          jitterX: Math.round((h2 - 0.5) * 3.4 * 10) / 10,
          sizePx: h1 > 0.6 ? 2.5 : 2,
          opacity: Math.round((0.28 + h2 * 0.34) * 100) / 100,
        });
      }
      return {
        index,
        amplitude,
        timeSec,
        status: "cut",
        particles,
      };
    }

    const status = playheadSec >= timeSec && playheadSec > startSec ? "played" : "active";
    return {
      index,
      amplitude,
      timeSec,
      status,
      particles: [],
    };
  });
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

/**
 * Pure 16-bit mono PCM RIFF/WAV encoder that slices ONLY [startSec, endSec]
 * so trimmed audio is accurately exported for transcription or playback.
 */
export function encodePcmSliceToWav(
  channelData: Float32Array,
  sampleRate: number,
  startSec: number,
  endSec: number,
): ArrayBuffer {
  const safeRate = Math.max(8000, Math.round(sampleRate));
  const totalSamples = channelData.length;
  const startSample = Math.max(0, Math.min(totalSamples, Math.floor(startSec * safeRate)));
  const endSample = Math.max(startSample, Math.min(totalSamples, Math.ceil(endSec * safeRate)));
  const sliceLen = Math.max(1, endSample - startSample);

  const dataByteLength = sliceLen * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, safeRate, true);
  view.setUint32(28, safeRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(view, 36, "data");
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < sliceLen; i += 1) {
    const sample = channelData[startSample + i] ?? 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(offset, int16, true);
    offset += 2;
  }

  return buffer;
}

export function buildPcmPeaks(samples: Float32Array, targetBars = 52): number[] {
  const count = Math.max(12, targetBars);
  if (!samples || samples.length === 0) {
    return normalizeWaveformPeaks([], count);
  }
  const bucketSize = Math.max(1, Math.floor(samples.length / count));
  const pcmPeaks: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const start = i * bucketSize;
    const end = Math.min(samples.length, start + bucketSize);
    let maxSample = 0;
    for (let j = start; j < end; j += 1) {
      const abs = Math.abs(samples[j] ?? 0);
      if (abs > maxSample) maxSample = abs;
    }
    pcmPeaks.push(maxSample);
  }
  return normalizeWaveformPeaks(pcmPeaks, count);
}

/**
 * Linear-interpolation mono PCM resampler so resumed takes recorded at a
 * different sample rate stitch seamlessly with zero pitch distortion.
 */
export function resampleMonoPcm(
  samples: Float32Array,
  fromRate: number,
  toRate: number,
): Float32Array {
  const srcRate = Math.max(8000, Math.round(fromRate));
  const dstRate = Math.max(8000, Math.round(toRate));
  if (srcRate === dstRate || samples.length === 0) {
    return samples.slice();
  }
  const ratio = srcRate / dstRate;
  const outLength = Math.max(1, Math.round(samples.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    const srcPos = i * ratio;
    const idx = Math.floor(srcPos);
    const frac = srcPos - idx;
    const s0 = samples[idx] ?? 0;
    const s1 = samples[Math.min(samples.length - 1, idx + 1)] ?? s0;
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

export interface StitchedVoiceResult {
  samples: Float32Array;
  sampleRate: number;
  durationSec: number;
  trimStartSec: number;
  trimEndSec: number;
  peaks: number[];
}

/**
 * Stitches a resumed voice recording onto an existing paused/trimmed voice clip.
 * - Keeps [0 .. baseTrimEndSec] so any trailing cut beyond baseTrimEndSec is replaced by
 *   the resumed audio, while preserving any leading cut [0 .. baseTrimStartSec] as recoverable
 *   ghost particles.
 * - Applies a subtle 5ms crossfade ramp at the splice boundary to eliminate clicks/pops.
 */
export function stitchVoiceClipPcm(
  baseSamples: Float32Array,
  baseSampleRate: number,
  baseTrimStartSec: number,
  baseTrimEndSec: number,
  appendSamples: Float32Array,
  appendSampleRate: number,
  targetBars = 52,
): StitchedVoiceResult {
  const safeRate = Math.max(8000, Math.round(baseSampleRate));
  const baseDuration = Math.max(0.1, baseSamples.length / safeRate);
  const clamped = clampTrimRange(baseTrimStartSec, baseTrimEndSec, baseDuration);

  const keepEndSample = Math.max(
    0,
    Math.min(baseSamples.length, Math.round(clamped.endSec * safeRate)),
  );
  const resampledAppend = resampleMonoPcm(appendSamples, appendSampleRate, safeRate);

  // Subtle click-free 5ms crossfade when both sides have enough samples
  const fadeSamples = Math.min(
    Math.round(safeRate * 0.005),
    Math.floor(keepEndSample * 0.25),
    Math.floor(resampledAppend.length * 0.25),
  );

  const totalLen = Math.max(1, keepEndSample + resampledAppend.length - fadeSamples);
  const merged = new Float32Array(totalLen);

  if (keepEndSample > 0) {
    merged.set(baseSamples.subarray(0, keepEndSample), 0);
  }

  if (fadeSamples > 0) {
    const overlapStart = keepEndSample - fadeSamples;
    for (let i = 0; i < fadeSamples; i += 1) {
      const t = i / fadeSamples;
      const a = baseSamples[overlapStart + i] ?? 0;
      const b = resampledAppend[i] ?? 0;
      merged[overlapStart + i] = a * (1 - t) + b * t;
    }
    if (resampledAppend.length > fadeSamples) {
      merged.set(resampledAppend.subarray(fadeSamples), keepEndSample);
    }
  } else if (resampledAppend.length > 0) {
    merged.set(resampledAppend, keepEndSample);
  }

  const durationSec = Math.round((merged.length / safeRate) * 100) / 100;
  const trimStartSec = Math.min(clamped.startSec, Math.max(0, durationSec - MIN_TRIM_GAP_SEC));

  return {
    samples: merged,
    sampleRate: safeRate,
    durationSec,
    trimStartSec: Math.round(trimStartSec * 100) / 100,
    trimEndSec: durationSec,
    peaks: buildPcmPeaks(merged, targetBars),
  };
}

