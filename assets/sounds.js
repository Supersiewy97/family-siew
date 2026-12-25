// 小声效：木鱼、古筝、水滴、哒哒声、翻书声和小铜铃，都是现场合成，不用下载声音档。
// 按页首的喇叭可以关掉，这台设备会记住。背景音乐在 tunes.js 和 music.js。
const SOUNDS = {
  tap: (context, at) => knock(context, at, 640),
  open: (context, at) => [196, 293.7, 392].forEach((pitch, i) => pluck(context, context.destination, at + i * 0.08, pitch, 0.075)),
  page: (context, at) => turnPage(context, at),
  drop: (context, at) => drip(context, at),
  pick: (context, at) => patter(context, at),
  done: (context, at) => {
    ring(context, at, 1046.5);
    ring(context, at + 0.22, 1396.9);
  },
};
let audio;

function soundOn() {
  try {
    return localStorage.getItem("sound") !== "off";
  } catch {
    return true;
  }
}

function playSound(name) {
  if (!soundOn() || !window.AudioContext) return;
  audio ??= new AudioContext();
  if (audio.state === "suspended") audio.resume();
  drawSound(audio, name);
}

function drawSound(context, name) {
  SOUNDS[name](context, context.currentTime);
}

function tone(context, at, pitch, loud, length, drop = 1, output = context.destination) {
  const wave = context.createOscillator();
  const volume = context.createGain();
  wave.frequency.setValueAtTime(pitch, at);
  if (drop !== 1) wave.frequency.exponentialRampToValueAtTime(pitch * drop, at + length);
  volume.gain.setValueAtTime(0, at);
  volume.gain.linearRampToValueAtTime(loud, at + 0.003);
  volume.gain.exponentialRampToValueAtTime(0.0001, at + length);
  wave.connect(volume).connect(output);
  wave.start(at);
  wave.stop(at + length);
}

// 木鱼：很短，音高往下掉一点。
function knock(context, at, pitch) {
  tone(context, at, pitch, 0.05, 0.09, 0.8);
  tone(context, at, pitch * 2.4, 0.014, 0.03);
}

// 哒哒：指尖在木桌上轻轻点两下，第二下更轻、高一点。
function patter(context, at) {
  tone(context, at, 880, 0.035, 0.045, 0.7);
  tone(context, at + 0.085, 1040, 0.024, 0.04, 0.7);
}

// 小铜铃：几个不成倍数的音叠在一起，才有铜的味道。
function ring(context, at, pitch, output = context.destination) {
  for (const [times, loud, length] of [[1, 0.026, 1.4], [2.76, 0.01, 0.7], [5.4, 0.004, 0.3]]) {
    tone(context, at, pitch * times, loud, length, 1, output);
  }
}

// 水滴：音高很快往上滑，“咚”一声，再弹起一小滴。
function drip(context, at) {
  tone(context, at, 420, 0.09, 0.15, 2.6);
  tone(context, at + 0.14, 640, 0.045, 0.12, 2.3);
}

// 翻书：纸张掀起来沙的一声，再轻轻落下。
function turnPage(context, at) {
  const rate = context.sampleRate;
  const length = 0.42;
  const buffer = context.createBuffer(1, Math.round(rate * length), rate);
  const data = buffer.getChannelData(0);
  const bump = (time, middle, width) => Math.exp(-(((time - middle) / width) ** 2));
  let grain = 1;
  for (let i = 0; i < data.length; i += 1) {
    // 每千分之四秒换一次轻重，才有纸的沙沙感。
    if (i % Math.round(rate * 0.004) === 0) grain = 0.35 + Math.random() * 0.65;
    const time = i / rate;
    data[i] = (Math.random() * 2 - 1) * grain * (bump(time, 0.11, 0.06) + 0.55 * bump(time, 0.27, 0.035));
  }
  const paper = context.createBufferSource();
  const colour = context.createBiquadFilter();
  const volume = context.createGain();
  paper.buffer = buffer;
  colour.type = "bandpass";
  colour.Q.value = 0.8;
  colour.frequency.setValueAtTime(1400, at);
  colour.frequency.linearRampToValueAtTime(4200, at + 0.18);
  colour.frequency.linearRampToValueAtTime(1800, at + length);
  volume.gain.value = 0.16;
  paper.connect(colour).connect(volume).connect(context.destination);
  paper.start(at);
}

// 古筝：一小段杂音在“弦”里来回跑，越跑越柔，就成了拨弦声（Karplus-Strong）。
const strings = new Map();
function stringOf(context, pitch) {
  const key = `${context.sampleRate}:${Math.round(pitch)}`;
  if (strings.has(key)) return strings.get(key);
  const rate = context.sampleRate;
  const size = Math.round(rate / pitch - 0.5);
  const buffer = context.createBuffer(1, Math.round(rate * 3.2), rate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < size; i += 1) {
    last = last * 0.45 + (Math.random() * 2 - 1) * 0.55;
    data[i] = last;
  }
  const middle = data.slice(0, size).reduce((sum, value) => sum + value, 0) / size;
  for (let i = 0; i < size; i += 1) data[i] -= middle;
  // 每个音大约 2.4 秒后静下来，高音低音差不多长。
  const keep = Math.min(0.9995, 10 ** (-3 / (pitch * 2.4)));
  let peak = 0;
  for (let i = size; i < data.length; i += 1) {
    data[i] = keep * 0.5 * (data[i - size] + (data[i - size - 1] ?? 0));
  }
  for (const value of data) peak = Math.max(peak, Math.abs(value));
  const fade = rate * 0.3;
  for (let i = 0; i < data.length; i += 1) data[i] = (data[i] / peak) * Math.min(1, (data.length - i) / fade);
  const string = { buffer, speed: (pitch * (size + 0.5)) / rate };
  strings.set(key, string);
  return string;
}

// slide 是从低一点的音推上去。
function pluck(context, output, at, pitch, loud, slide = false) {
  const { buffer, speed } = stringOf(context, pitch);
  const source = context.createBufferSource();
  const volume = context.createGain();
  source.buffer = buffer;
  source.playbackRate.setValueAtTime(slide ? speed * 0.891 : speed, at);
  if (slide) {
    source.playbackRate.setValueAtTime(speed * 0.891, at + 0.09);
    source.playbackRate.linearRampToValueAtTime(speed, at + 0.24);
  }
  volume.gain.value = loud;
  source.connect(volume).connect(output);
  source.start(at);
}

document.addEventListener("click", (event) => {
  const pressed = event.target.closest("button, summary, input[type=file]:not([hidden])");
  if (!pressed || pressed.type === "submit" || pressed.matches("[data-sound], [data-music]")) return;
  if (pressed.matches("[data-lightbox-trigger]")) playSound("drop");
  else if (pressed.matches(".cover-tile, input")) playSound("pick");
  else if (pressed.matches(".person, .pencil")) playSound("open");
  else if (pressed.matches(".lightbox__nav, [data-row-arrows] button, [data-month-step]")) playSound("page");
  else playSound("tap");
});

// 从电脑或手机选好了照片。
document.addEventListener("change", (event) => {
  if (event.target.matches("input[type=file]") && event.target.files.length) playSound("pick");
});

{
  const toggle = document.querySelector("[data-sound]");
  const show = () => toggle.setAttribute("aria-pressed", String(soundOn()));
  show();
  toggle.addEventListener("click", () => {
    try {
      localStorage.setItem("sound", soundOn() ? "off" : "on");
    } catch {
      return;
    }
    show();
    playSound("tap");
  });
}
