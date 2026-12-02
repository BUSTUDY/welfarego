/**
 * 상업적 이용 100% 자유 내장 효과음(SFX) · 배경음악(BGM) Web Audio 신시사이저
 * 및 오디오 파형(Waveform) 추출 유틸리티
 */

export const BUILTIN_SFX = [
  { id: "sfx-ding", name: "띵동 알림음", duration: 0.9, desc: "안내·자막 등장용 맑은 종소리" },
  { id: "sfx-pop", name: "톡! 팝 효과음", duration: 0.35, desc: "스티커·말풍선 등장" },
  { id: "sfx-whoosh", name: "전환 스우시", duration: 0.6, desc: "화면 전환·슬라이드" },
  { id: "sfx-fanfare", name: "축하 팡파레", duration: 1.8, desc: "행사·생신 축하 화음" },
  { id: "sfx-sparkle", name: "반짝임 매직", duration: 1.1, desc: "강조·포인트 아르페지오" },
  { id: "sfx-shutter", name: "카메라 찰칵", duration: 0.3, desc: "사진 전환·스냅샷" },
  { id: "sfx-click", name: "깔끔한 클릭", duration: 0.2, desc: "버튼·자막 전환" },
  { id: "sfx-applause", name: "따뜻한 박수", duration: 1.8, desc: "공연·행사 마무리" },
];

export const BUILTIN_BGM = [
  { id: "bgm-piano", name: "따뜻한 피아노 힐링", duration: 12.0, desc: "잔잔한 복지관·브이로그 감성" },
  { id: "bgm-upbeat", name: "경쾌한 홍보 리듬", duration: 12.0, desc: "행사 안내·쇼츠용 밝은 리듬" },
  { id: "bgm-marimba", name: "활기찬 마림바", duration: 12.0, desc: "건강체조·어르신 프로그램" },
  { id: "bgm-ambient", name: "차분한 안내 배경음", duration: 12.0, desc: "설명·교육 영상용 부드러운 패드" },
];

function encodeWavFromAudioBuffer(buffer) {
  const numCh = buffer.numberOfChannels;
  const sr = buffer.sampleRate;
  const len = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numCh * bytesPerSample;
  const dataSize = len * blockAlign;
  const ab = new ArrayBuffer(44 + dataSize);
  const view = new DataView(ab);

  const writeStr = (off, s) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numCh, true);
  view.setUint32(24, sr, true);
  view.setUint32(28, sr * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  const channels = [];
  for (let c = 0; c < numCh; c++) channels.push(buffer.getChannelData(c));
  let offset = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < numCh; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([ab], { type: "audio/wav" });
}

function playTone(ctx, dest, freq, start, dur, type = "sine", peak = 0.25, attack = 0.015) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(peak, start + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(gain);
  gain.connect(dest);
  osc.start(start);
  osc.stop(start + dur + 0.02);
}

function createNoiseBuffer(ctx, dur) {
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

export async function synthesizePresetAudio(presetId) {
  const item = [...BUILTIN_SFX, ...BUILTIN_BGM].find((x) => x.id === presetId);
  if (!item) throw new Error("알 수 없는 오디오 프리셋입니다.");
  const sr = 44100;
  const ctx = new OfflineAudioContext(2, Math.ceil(sr * item.duration), sr);
  const master = ctx.createGain();
  master.gain.value = 0.85;
  master.connect(ctx.destination);

  if (presetId === "sfx-ding") {
    playTone(ctx, master, 880, 0, 0.32, "sine", 0.35, 0.01);
    playTone(ctx, master, 1760, 0, 0.22, "triangle", 0.12, 0.01);
    playTone(ctx, master, 1174.66, 0.16, 0.7, "sine", 0.35, 0.01);
    playTone(ctx, master, 2349.32, 0.16, 0.45, "triangle", 0.1, 0.01);
  } else if (presetId === "sfx-pop") {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(240, 0);
    osc.frequency.exponentialRampToValueAtTime(680, 0.08);
    osc.frequency.exponentialRampToValueAtTime(180, 0.22);
    g.gain.setValueAtTime(0.001, 0);
    g.gain.linearRampToValueAtTime(0.45, 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, 0.28);
    osc.connect(g).connect(master);
    osc.start(0);
    osc.stop(0.32);
  } else if (presetId === "sfx-whoosh") {
    const src = ctx.createBufferSource();
    src.buffer = createNoiseBuffer(ctx, 0.6);
    const flt = ctx.createBiquadFilter();
    flt.type = "bandpass";
    flt.Q.value = 2.2;
    flt.frequency.setValueAtTime(220, 0);
    flt.frequency.exponentialRampToValueAtTime(2400, 0.26);
    flt.frequency.exponentialRampToValueAtTime(300, 0.56);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, 0);
    g.gain.linearRampToValueAtTime(0.55, 0.22);
    g.gain.exponentialRampToValueAtTime(0.001, 0.58);
    src.connect(flt).connect(g).connect(master);
    src.start(0);
  } else if (presetId === "sfx-fanfare") {
    const notes = [
      [523.25, 0.0, 0.24],
      [659.25, 0.18, 0.24],
      [783.99, 0.36, 0.24],
      [1046.5, 0.56, 1.15],
      [659.25, 0.56, 1.15],
      [783.99, 0.56, 1.15],
    ];
    notes.forEach(([f, s, d]) => {
      playTone(ctx, master, f, s, d, "triangle", 0.22, 0.02);
      playTone(ctx, master, f * 2, s, d * 0.7, "sine", 0.07, 0.02);
    });
  } else if (presetId === "sfx-sparkle") {
    [1046.5, 1318.5, 1568, 2093, 2637, 3136].forEach((f, i) => {
      playTone(ctx, master, f, i * 0.09, 0.45, "sine", 0.18, 0.01);
    });
  } else if (presetId === "sfx-shutter") {
    for (const t of [0, 0.075]) {
      const src = ctx.createBufferSource();
      src.buffer = createNoiseBuffer(ctx, 0.06);
      const flt = ctx.createBiquadFilter();
      flt.type = "highpass";
      flt.frequency.value = 1800;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.5, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
      src.connect(flt).connect(g).connect(master);
      src.start(t);
    }
  } else if (presetId === "sfx-click") {
    playTone(ctx, master, 1400, 0, 0.05, "triangle", 0.35, 0.003);
    playTone(ctx, master, 700, 0.015, 0.06, "sine", 0.2, 0.003);
  } else if (presetId === "sfx-applause") {
    for (let i = 0; i < 42; i++) {
      const t = Math.random() * 1.35;
      const src = ctx.createBufferSource();
      src.buffer = createNoiseBuffer(ctx, 0.07);
      const flt = ctx.createBiquadFilter();
      flt.type = "bandpass";
      flt.frequency.value = 900 + Math.random() * 1400;
      flt.Q.value = 1.4;
      const g = ctx.createGain();
      const env = Math.sin(((t + 0.1) / 1.55) * Math.PI);
      g.gain.setValueAtTime(0.14 * Math.max(0.2, env), t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
      src.connect(flt).connect(g).connect(master);
      src.start(t);
    }
  } else if (presetId === "bgm-piano") {
    const chords = [
      [261.63, 329.63, 392.0, 523.25], // C
      [220.0, 261.63, 329.63, 440.0],  // Am
      [174.61, 261.63, 349.23, 440.0], // F
      [196.0, 246.94, 392.0, 493.88],  // G
    ];
    for (let bar = 0; bar < 8; bar++) {
      const ch = chords[bar % 4];
      const t0 = bar * 1.5;
      ch.forEach((f, idx) => {
        playTone(ctx, master, f, t0 + idx * 0.22, 1.35, "sine", 0.14, 0.03);
        playTone(ctx, master, f * 2, t0 + idx * 0.22, 0.8, "triangle", 0.035, 0.02);
      });
    }
  } else if (presetId === "bgm-upbeat") {
    const bass = [130.81, 164.81, 196.0, 174.61];
    const lead = [523.25, 659.25, 783.99, 659.25, 880, 783.99, 659.25, 587.33];
    for (let step = 0; step < 32; step++) {
      const t = step * 0.375;
      if (step % 2 === 0) {
        playTone(ctx, master, bass[Math.floor(step / 8) % 4], t, 0.34, "triangle", 0.18, 0.01);
      }
      playTone(ctx, master, lead[step % lead.length], t, 0.26, "sine", 0.12, 0.01);
      if (step % 2 === 1) {
        const src = ctx.createBufferSource();
        src.buffer = createNoiseBuffer(ctx, 0.04);
        const flt = ctx.createBiquadFilter();
        flt.type = "highpass";
        flt.frequency.value = 5000;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.06, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.035);
        src.connect(flt).connect(g).connect(master);
        src.start(t);
      }
    }
  } else if (presetId === "bgm-marimba") {
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const pattern = [0, 2, 3, 5, 4, 3, 2, 1, 0, 3, 4, 2, 5, 4, 3, 2];
    for (let i = 0; i < 48; i++) {
      const t = i * 0.25;
      const f = scale[pattern[i % pattern.length]];
      playTone(ctx, master, f, t, 0.24, "sine", 0.16, 0.005);
      playTone(ctx, master, f * 4, t, 0.07, "sine", 0.04, 0.003);
      if (i % 4 === 0) playTone(ctx, master, f * 0.25, t, 0.45, "triangle", 0.14, 0.01);
    }
  } else if (presetId === "bgm-ambient") {
    const pads = [
      [261.63, 329.63, 392.0, 493.88],
      [220.0, 293.66, 392.0, 440.0],
      [174.61, 261.63, 329.63, 392.0],
      [196.0, 293.66, 392.0, 493.88],
    ];
    pads.forEach((ch, idx) => {
      const t0 = idx * 3.0;
      ch.forEach((f) => playTone(ctx, master, f, t0, 3.1, "sine", 0.09, 0.65));
    });
  }

  const audioBuffer = await ctx.startRendering();
  const wavBlob = encodeWavFromAudioBuffer(audioBuffer);
  const url = URL.createObjectURL(wavBlob);
  return {
    name: item.name,
    duration: audioBuffer.duration,
    audioBuffer,
    blob: wavBlob,
    url,
    peaks: extractWaveformPeaks(audioBuffer, 96),
  };
}

export function extractWaveformPeaks(audioBuffer, numBars = 96) {
  const ch = audioBuffer.getChannelData(0);
  const blockSize = Math.max(1, Math.floor(ch.length / numBars));
  const peaks = new Float32Array(numBars);
  let maxPeak = 0.001;
  for (let i = 0; i < numBars; i++) {
    let peak = 0;
    const start = i * blockSize;
    const end = Math.min(ch.length, start + blockSize);
    for (let j = start; j < end; j += 4) {
      const v = Math.abs(ch[j]);
      if (v > peak) peak = v;
    }
    peaks[i] = peak;
    if (peak > maxPeak) maxPeak = peak;
  }
  for (let i = 0; i < numBars; i++) peaks[i] /= maxPeak;
  return Array.from(peaks);
}
