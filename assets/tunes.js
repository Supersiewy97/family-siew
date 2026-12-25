// 可以选的背景音乐，全是为这个网页写的原创曲子，用网页自己合成，不用下载声音档。
// 一行是一小节：和弦，然后一格一个音；“-”是让前一个音继续响，“.”是休息，“~”是推上去的滑音。
const SEMITONES = { C: 0, "C#": 1, D: 2, "D#": 3, E: 4, F: 5, "F#": 6, G: 7, "G#": 8, A: 9, "A#": 10, B: 11 };
const CHORDS = {
  D: "D3 A3 D4 F#4 A4",
  A: "A2 E3 A3 C#4 E4",
  Bm: "B2 F#3 B3 D4 F#4",
  G: "G2 D3 G3 B3 D4",
  Em: "E3 B3 E4 G4 B4",
  "F#m": "F#2 C#3 F#3 A3 C#4",
  C: "C3 G3 C4 E4 G4",
  F: "F2 C3 F3 A3 C4",
  "A#": "A#2 F3 A#3 D4 F4",
  Gm: "G2 D3 G3 A#3 D4",
  Am: "A2 E3 A3 C4 E4",
  Dm: "D3 A3 D4 F4 A4",
  E: "E2 B2 E3 G#3 B3",
};

function pitchOf(note) {
  const [, name, octave] = /([A-G]#?)(\d)/.exec(note);
  return 440 * 2 ** ((SEMITONES[name] + (Number(octave) + 1) * 12 - 69) / 12);
}

// 把写好的谱读成一格一格；play 会拿到这一格的音、它响多久、和弦、第几格和第几小节。
function score(sheet, play) {
  const bars = sheet.trim().split("\n").map((bar) => bar.trim().split(/\s+/));
  const width = bars[0].length - 1;
  const notes = bars.flatMap(([, ...rest]) => rest);
  return {
    steps: notes.length,
    play(context, out, step, at) {
      const index = Math.floor(step / width);
      const note = notes[step];
      let hold = 1;
      while (notes[step + hold] === "-") hold += 1;
      play(context, out, at, {
        pitch: /[A-G]/.test(note) ? pitchOf(note) : 0,
        slide: note[0] === "~",
        hold,
        chord: CHORDS[bars[index][0]].split(" ").map(pitchOf),
        place: step % width,
        bar: index,
        quiet: bars[index].slice(1, -1).every((each) => each === "."),
      });
    },
  };
}

// 长笛：柔柔地起音，长音才有一点颤，再加一点气声似的高音。
function flute(context, output, at, pitch, length) {
  const volume = context.createGain();
  const shake = context.createOscillator();
  const depth = context.createGain();
  const end = at + length;
  volume.gain.setValueAtTime(0, at);
  volume.gain.linearRampToValueAtTime(0.06, at + 0.07);
  volume.gain.setValueAtTime(0.06, Math.max(at + 0.07, end - 0.1));
  volume.gain.linearRampToValueAtTime(0, end + 0.08);
  volume.connect(output);
  shake.frequency.value = 5;
  depth.gain.setValueAtTime(0, at);
  depth.gain.linearRampToValueAtTime(length > 0.6 ? 14 : 0, at + 0.6);
  shake.connect(depth);
  const parts = [[1, 1], [2, 0.22], [3, 0.06]].map(([times, loud]) => {
    const wave = context.createOscillator();
    const level = context.createGain();
    wave.frequency.value = pitch * times;
    level.gain.value = loud;
    depth.connect(wave.detune);
    wave.connect(level).connect(volume);
    return wave;
  });
  for (const wave of [shake, ...parts]) {
    wave.start(at);
    wave.stop(end + 0.1);
  }
}

// 游戏机的方波：duty 越小，声音越薄越亮。
const pulses = new Map();
function pulseOf(context, duty) {
  const waves = pulses.get(context) ?? pulses.set(context, {}).get(context);
  if (waves[duty]) return waves[duty];
  const imag = new Float32Array(24);
  const real = new Float32Array(24);
  for (let n = 1; n < imag.length; n += 1) real[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * duty);
  return (waves[duty] = context.createPeriodicWave(real, imag));
}

function chip(context, output, at, pitch, length, loud, { duty = 0.5, triangle = false, shake = false } = {}) {
  const wave = context.createOscillator();
  const volume = context.createGain();
  if (triangle) wave.type = "triangle";
  else wave.setPeriodicWave(pulseOf(context, duty));
  wave.frequency.setValueAtTime(pitch, at);
  // 长音后半段左右晃一点，像以前的游戏机。
  if (shake && length > 0.6) {
    for (let time = 0.35, up = 1; time < length; time += 0.08, up = -up) wave.detune.setValueAtTime(up * 10, at + time);
  }
  volume.gain.setValueAtTime(0, at);
  volume.gain.linearRampToValueAtTime(loud, at + 0.004);
  volume.gain.linearRampToValueAtTime(loud * 0.55, at + length * 0.85);
  volume.gain.linearRampToValueAtTime(0, at + length);
  wave.connect(volume).connect(output);
  wave.start(at);
  wave.stop(at + length + 0.01);
}

// 沙沙的一下：短的像镲，长一点像小鼓。
const hisses = new Map();
function hiss(context, output, at, length, loud) {
  if (!hisses.has(context)) {
    const buffer = context.createBuffer(1, Math.round(context.sampleRate * 0.6), context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    hisses.set(context, buffer);
  }
  const noise = context.createBufferSource();
  const volume = context.createGain();
  noise.buffer = hisses.get(context);
  volume.gain.setValueAtTime(loud, at);
  volume.gain.exponentialRampToValueAtTime(0.0001, at + length);
  noise.connect(volume).connect(output);
  noise.start(at);
  noise.stop(at + length);
}

// 八音盒：一根小钢片，叮一声慢慢散掉。
function musicBoxNote(context, output, at, pitch, loud) {
  tone(context, at, pitch, loud, 1.8, 1, output);
  tone(context, at, pitch * 4, loud * 0.16, 0.3, 1, output);
}

// 铜管：两支有一点点不齐的号，声音先亮后收。
function brass(context, output, at, pitch, length, loud) {
  const bright = context.createBiquadFilter();
  const volume = context.createGain();
  bright.type = "lowpass";
  bright.frequency.setValueAtTime(pitch * 1.5, at);
  bright.frequency.linearRampToValueAtTime(pitch * 5, at + 0.08);
  bright.frequency.linearRampToValueAtTime(pitch * 3, at + Math.max(0.12, length));
  volume.gain.setValueAtTime(0, at);
  volume.gain.linearRampToValueAtTime(loud, at + 0.04);
  volume.gain.setValueAtTime(loud, Math.max(at + 0.04, at + length - 0.08));
  volume.gain.linearRampToValueAtTime(0, at + length + 0.06);
  bright.connect(volume).connect(output);
  for (const cents of [-6, 6]) {
    const horn = context.createOscillator();
    horn.type = "sawtooth";
    horn.frequency.value = pitch;
    horn.detune.value = cents;
    horn.connect(bright);
    horn.start(at);
    horn.stop(at + length + 0.08);
  }
}

// 鼓：咚一声往下沉，加一点打在皮上的声音。
function drum(context, output, at, pitch, loud) {
  tone(context, at, pitch, loud, 0.4, 0.5, output);
  hiss(context, output, at, 0.03, loud * 0.12);
}

// 雪橇铃：几颗小铃一起晃。
function sleigh(context, output, at, loud) {
  for (const pitch of [4300, 5150, 6400]) tone(context, at, pitch, loud, 0.09, 1, output);
  hiss(context, output, at, 0.05, loud * 0.6);
}

// 每个音的时间差一点点，才像人弹的；游戏机的音乐则要准。
const human = (at) => at + Math.random() * 0.014;

// beat 是一格几秒。out.stage 有回音，out.dry 没有。
const TUNES = {
  journey: {
    name: "冒险旅途",
    note: "竖琴和长笛",
    beat: 60 / 92 / 2,
    volume: 0.45,
    ...score(
      `
  D   . . . . . . . .
  C   . . . . . . . .
  G   . . . . . . . .
  D   . . . . . . A4 -
  D   D5 - - E5 F#5 - - -
  A   E5 - C#5 - A4 - - -
  Bm  B4 - D5 - F#5 - E5 D5
  G   D5 - - - B4 - - -
  D   A4 - D5 - F#5 - A5 -
  G   G5 - F#5 E5 D5 - - -
  A   E5 - - F#5 E5 - C#5 -
  A   E5 - - - - - . .
  Bm  F#5 - - G5 F#5 - D5 -
  F#m C#5 - - - A4 - C#5 -
  G   D5 - E5 - G5 - - -
  D   F#5 - - E5 D5 - - -
  Em  E5 - G5 - B5 - - -
  G   A5 - G5 - D5 - E5 -
  A   C#5 - - D5 E5 - - -
  A   E5 - - - - . . .
  D   D5 - - - - - - .
  C   . . . . . . . .
  G   . . . . . . . .
  D   . . . . . . . .
  D   . . . . . . . .
`,
      (context, { stage }, time, { pitch, hold, chord, place, quiet }) => {
        const at = human(time);
        // 竖琴在和弦里上去再下来。
        pluck(context, stage, at, chord[[0, 1, 2, 3, 4, 3, 2, 1][place]], (place ? 0.055 : 0.09) + Math.random() * 0.015);
        if (pitch) flute(context, stage, at, pitch, hold * TUNES.journey.beat);
        // 没有长笛的小节，用铃声点一下。
        if (quiet && place % 4 === 0) ring(context, at, chord[place ? 4 : 3] * 2, stage);
      },
    ),
  },
  oldstreet: {
    name: "老街黄昏",
    note: "古筝，慢慢的",
    beat: 60 / 66 / 2,
    volume: 0.7,
    ...score(
      `
  Em  E4 - G4 A4 ~B4 - - -
  G   A4 - G4 E4 G4 - - -
  G   ~D5 - B4 A4 G4 - A4 -
  Em  E4 - - - - - D4 -
  Em  E4 - G4 A4 ~D5 - B4 -
  D   A4 - - G4 B4 - A4 -
  C   G4 - E4 D4 E4 - G4 -
  D   D4 - - - - - - -
  G   B4 - D5 E5 ~D5 - B4 -
  D   D5 - - B4 A4 - - -
  Em  G4 - A4 B4 ~E5 - D5 -
  Em  B4 - - - - - A4 -
  G   G4 - A4 - D5 - B4 A4
  C   G4 - E4 - G4 - - -
  D   ~A4 - G4 E4 D4 - E4 -
  G   G4 - - - - - - -
`,
      (context, { stage }, time, { pitch, slide, chord, place }) => {
        const at = human(time);
        if (pitch) pluck(context, stage, at, pitch, 0.13 + Math.random() * 0.03, slide);
        const low = { 0: [1, 0.1], 3: [1.5, 0.05], 5: [2, 0.05] }[place];
        if (low) pluck(context, stage, at, chord[0] * low[0], low[1]);
      },
    ),
  },
  pixelrun: {
    name: "像素小跑",
    note: "8-bit 游戏风，轻快",
    beat: 60 / 150 / 2,
    volume: 0.38,
    ...score(
      `
  F   C5 . A4 C5 . F5 . .
  Dm  E5 D5 . A4 . F4 . .
  A#  G4 . A#4 D5 . F5 E5 D5
  C   C5 . G4 . E5 - . .
  F   C5 . A4 C5 . F5 . A5
  Dm  G5 F5 . D5 . A4 . .
  A#  A#4 D5 . C5 . A#4 G4 .
  F   F4 . A4 C5 F5 - . .
  A#  D5 D5 . F5 . D5 . A#4
  F   C5 C5 . A4 . F4 . .
  Gm  A#4 A#4 . D5 . G5 F5 D5
  C   E5 - - C5 . G4 . .
  A#  D5 D5 . F5 . A#5 . A5
  A   A5 . G5 E5 . C#5 . .
  Gm  G5 . F5 . D5 . A#4 .
  C   C5 D5 E5 G5 . E5 C5 .
  F   C5 . A4 C5 . F5 . .
  Dm  E5 D5 . A4 . F4 . .
  A#  G4 . A#4 D5 . F5 E5 D5
  C   C5 . G4 . E5 - . .
  F   A5 . F5 C5 . F5 . A5
  A#  A#5 . A5 G5 . F5 D5 .
  C   E5 . G5 . E5 D5 C5 .
  F   F5 - . C5 F5 - . .
`,
      (context, { dry }, time, { pitch, hold, chord, place }) => {
        const { beat } = TUNES.pixelrun;
        // 后半拍晚一点点，才有一蹦一蹦的感觉。
        const at = time + (place % 2 ? beat * 0.16 : 0);
        if (pitch) chip(context, dry, at, pitch, hold * beat * 0.85, 0.075, { duty: 0.25 });
        const low = { 0: 0, 3: 1, 4: 1, 6: 2 }[place];
        if (low !== undefined) chip(context, dry, at, chord[low], beat * 0.9, 0.15, { triangle: true });
        if (place % 4 === 2) for (const note of chord.slice(3)) chip(context, dry, at, note, beat * 0.45, 0.022);
        if (place % 4 === 2) hiss(context, dry, at, 0.09, 0.035);
        else hiss(context, dry, at, 0.025, 0.014);
      },
    ),
  },
  pixelstars: {
    name: "像素星空",
    note: "8-bit 游戏风，安静",
    beat: 60 / 84 / 2,
    volume: 0.3,
    ...score(
      `
  Am  E5 - - - C5 - B4 A4
  F   A4 - C5 - F5 - - -
  C   E5 - - D5 C5 - G4 -
  G   B4 - D5 - - - . .
  Am  C5 - E5 - A5 - - -
  F   G5 - F5 E5 F5 - C5 -
  G   D5 - - E5 D5 - B4 -
  E   G#4 - B4 - E5 - - -
  F   A5 - - G5 F5 - C5 -
  C   G5 - - E5 C5 - - -
  Dm  F5 - E5 D5 A4 - D5 -
  E   E5 - - D5 B4 - G#4 -
  Am  C5 - B4 - A4 - E4 -
  F   A4 - - C5 F5 - E5 -
  G   D5 - - C5 B4 - D5 -
  Am  A4 - - - - - . .
`,
      (context, { stage }, at, { pitch, hold, chord, place }) => {
        const { beat } = TUNES.pixelstars;
        if (pitch) chip(context, stage, at, pitch, hold * beat * 0.95, 0.06, { shake: true });
        if (place % 4 === 0) chip(context, stage, at, chord[0], beat * 3.6, 0.13, { triangle: true });
        // 一格里快快地弹两个音，像星星在闪。
        const climb = [1, 2, 3, 4];
        for (const half of [0, 1]) {
          chip(context, stage, at + (half * beat) / 2, chord[climb[(place * 2 + half) % 4]] * 2, beat * 0.45, 0.016, { duty: 0.125 });
        }
      },
    ),
  },
  musicbox: {
    name: "八音盒",
    note: "三拍子，像摇篮曲",
    beat: 60 / 100 / 2,
    volume: 0.6,
    ...score(
      `
  G   D5 - B5 - A5 G5
  C   E5 - G5 - - -
  D   F#5 - A5 - G5 F#5
  G   D5 - - - - -
  Em  E5 - G5 - B5 -
  C   C6 - B5 - G5 -
  D   A5 - F#5 - E5 F#5
  G   G5 - - - - -
  C   E5 - C6 - B5 A5
  G   D5 - B5 - - -
  Am  C5 - A5 - G5 E5
  D   F#5 - - - D5 -
  Em  G5 - B5 - A5 G5
  C   E5 - G5 - C6 -
  D   B5 A5 F#5 - A5 -
  G   G5 - - - . .
`,
      (context, { stage }, time, { pitch, chord, place }) => {
        const at = human(time);
        if (pitch) musicBoxNote(context, stage, at, pitch, 0.085);
        if (place === 0) musicBoxNote(context, stage, at, chord[1], 0.05);
        if (place === 2 || place === 4) for (const note of chord.slice(2, 4)) musicBoxNote(context, stage, at, note, 0.022);
      },
    ),
  },
  grand: {
    name: "威风出场",
    note: "号角和大鼓，威风凛凛",
    beat: 60 / 96 / 2,
    volume: 0.3,
    ...score(
      `
  Dm  D4 - - A4 D5 - - -
  Dm  C5 - A4 C5 A4 - - -
  A#  A#4 - - D5 F5 - D5 -
  C   E5 - C5 D5 E5 - - -
  Dm  D5 - - E5 F5 - E5 D5
  Gm  A#4 - D5 - G5 - F5 D5
  A   E5 - - C#5 A4 - C#5 -
  Dm  D5 - - - - - . .
  F   A5 - - G5 F5 - C5 -
  C   G5 - - F5 E5 - C5 -
  Gm  D5 - G5 - A#5 - A5 G5
  A   A5 - - - E5 - C#5 -
  A#  F5 - - D5 A#4 - D5 F5
  C   E5 - G5 - E5 - C5 -
  A   C#5 - E5 - A5 - - -
  Dm  D5 - - - - - - .
`,
      (context, { stage }, at, { pitch, hold, chord, place, bar }) => {
        const { beat } = TUNES.grand;
        if (pitch) brass(context, stage, at, pitch, hold * beat * 0.92, 0.05);
        if (place === 0) for (const note of chord.slice(0, 3)) brass(context, stage, at, note, beat * 7, 0.02);
        const hit = { 0: 0.3, 3: 0.12, 4: 0.22, 6: 0.12, 7: 0.14 }[place];
        if (hit) drum(context, stage, at, place % 4 ? 110 : 82, hit);
        if (place === 0 && bar % 4 === 0) hiss(context, stage, at, 0.6, 0.04);
      },
    ),
  },
  festive: {
    name: "锣鼓迎春",
    note: "笛子、古筝和锣鼓，喜庆",
    beat: 60 / 138 / 2,
    volume: 0.36,
    ...score(
      `
  G   D5 D5 E5 D5 B4 - D5 -
  G   G5 - E5 D5 B4 - . .
  C   E5 E5 G5 E5 D5 - E5 -
  D   A4 - B4 D5 A4 - . .
  G   B4 D5 E5 G5 A5 - G5 -
  Em  E5 - G5 E5 D5 - B4 -
  C   E5 - D5 E5 G5 - E5 D5
  D   D5 - - - D5 . D5 .
  G   G5 G5 A5 G5 E5 - G5 -
  Em  B5 - A5 G5 E5 - . .
  C   G5 A5 G5 E5 D5 - E5 -
  D   A5 - G5 E5 D5 - . .
  G   D5 E5 G5 A5 B5 - A5 -
  Em  G5 - E5 G5 A5 - G5 -
  D   A5 G5 E5 D5 E5 - D5 -
  G   G5 - - - G5 . . .
`,
      (context, { stage }, time, { pitch, hold, chord, place }) => {
        const at = human(time);
        if (pitch) {
          flute(context, stage, at, pitch, hold * TUNES.festive.beat * 0.9);
          pluck(context, stage, at, pitch, 0.07);
        }
        if (place % 4 === 0) pluck(context, stage, at, chord[0], 0.1);
        const hit = { 0: 0.17, 2: 0.07, 3: 0.09, 4: 0.13, 6: 0.09 }[place];
        if (hit) drum(context, stage, time, place % 4 ? 170 : 125, hit);
        if (place === 2 || place === 6) hiss(context, stage, time, 0.14, 0.022);
      },
    ),
  },
  mystery: {
    name: "午夜侦探",
    note: "低音、长笛和钟声，悬疑",
    beat: 60 / 72 / 2,
    volume: 0.6,
    ...score(
      `
  Am  . . E4 - A4 - G#4 -
  Am  C5 - - B4 A4 - . .
  F   . . C5 - F5 - E5 -
  E   G#4 - - - B4 - . .
  Am  . . A4 - D#5 - E5 -
  A#  D5 - - C#5 A#4 - . .
  E   . . B4 - F5 - E5 D5
  E   G#4 - - - - - . .
  Dm  . . F4 - A4 - G#4 -
  Am  E5 - - D#5 E5 - C5 -
  A#  . . D5 - F5 - E5 -
  Am  C5 - - B4 A4 - . .
  F   A4 - C5 - D#5 - - -
  E   D5 - - C5 B4 - G#4 -
  Am  A4 - - - . . E4 -
  E   . . . . G#4 - - -
`,
      (context, { stage }, time, { pitch, hold, chord, place, bar }) => {
        const at = human(time);
        if (pitch) flute(context, stage, at, pitch, hold * TUNES.mystery.beat);
        // 低音像有人轻轻走过来。
        const walk = { 0: 0, 3: 1, 4: 2, 7: 1 }[place];
        if (walk !== undefined) pluck(context, stage, at, chord[walk], place ? 0.07 : 0.13);
        // 墙上的钟，嘀、嗒。
        if (place % 2 === 0) tone(context, time, place % 4 ? 1500 : 2000, 0.012, 0.03, 0.8, stage);
        if (place === 0 && bar % 4 === 3) ring(context, at, chord[3] * 2, stage);
      },
    ),
  },
  christmas: {
    name: "雪夜圣诞",
    note: "雪橇铃和小钟琴，圣诞",
    beat: 60 / 112 / 2,
    volume: 0.5,
    ...score(
      `
  D   F#5 - A5 F#5 D5 - E5 -
  G   G5 - B5 G5 D5 - - -
  Em  E5 - G5 F#5 E5 - B4 -
  A   C#5 - E5 - A5 - - -
  D   F#5 - A5 F#5 D5 - F#5 -
  Bm  B5 - A5 F#5 D5 - - -
  G   G5 F#5 E5 D5 B4 - C#5 -
  A   E5 - - - - - . .
  G   B4 - D5 - G5 - B5 -
  D   A5 - - F#5 D5 - - -
  Em  G5 - F#5 E5 B5 - G5 -
  A   A5 - - - E5 - C#5 -
  D   F#5 - A5 - D6 - A5 -
  G   B5 - - A5 G5 - E5 -
  A   C#5 E5 A5 G5 F#5 - E5 -
  D   D5 - - - - - . .
`,
      (context, { stage }, time, { pitch, chord, place }) => {
        const at = human(time);
        if (pitch) {
          musicBoxNote(context, stage, at, pitch, 0.075);
          ring(context, at, pitch * 2, stage);
        }
        if (place % 4 === 0) pluck(context, stage, at, chord[place ? 1 : 0], 0.09);
        else if (place % 2 === 0) for (const note of chord.slice(2)) musicBoxNote(context, stage, at, note, 0.018);
        sleigh(context, stage, time, place % 2 ? 0.0025 : 0.006);
      },
    ),
  },
};
