// 背景音乐：曲子写在 tunes.js，这里管选曲、播放和换页不断。
// 登录页自己播“威风出场”，登录成功后换成“像素小跑”；按页首的音符可以换曲或关掉，关掉后就不再自己播。
// 播着的时候，下一页开在这一页上面的框里，音乐才不会断。
let band;

// 小小的回音，像在山谷里。
function makeValley(context) {
  const length = Math.round(context.sampleRate * 2.2);
  const echo = context.createBuffer(2, length, context.sampleRate);
  for (let side = 0; side < 2; side += 1) {
    const data = echo.getChannelData(side);
    for (let i = 0; i < length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
  }
  const valley = context.createConvolver();
  valley.buffer = echo;
  return valley;
}

function makeStage(context) {
  const stage = context.createGain();
  const master = context.createGain();
  const wet = context.createGain();
  const valley = makeValley(context);
  wet.gain.value = 0.3;
  stage.connect(master);
  stage.connect(valley).connect(wet).connect(master);
  master.connect(context.destination);
  return { stage, dry: master, master };
}

function rememberMusic(store, key, value) {
  try {
    if (value === undefined) return store().getItem(key);
    store().setItem(key, value);
  } catch {
    // 不让存的浏览器，照样可以播。
  }
  return null;
}
const device = () => localStorage;
const visit = () => sessionStorage;

function startMusic() {
  if (!window.AudioContext) return;
  if (!band) {
    const context = new AudioContext();
    band = { context, ...makeStage(context), step: Number(rememberMusic(visit, "music-step")) || 0, next: 0 };
    band.master.gain.value = 0;
  }
  const { context, master } = band;
  const tune = TUNES[tuneNow];
  const enter = () => {
    // 等声音准备好的时候，可能已经改选另一首了。
    if (master !== band.master) return;
    clearInterval(band.timer);
    master.gain.cancelScheduledValues(context.currentTime);
    master.gain.setTargetAtTime(tune.volume, context.currentTime, 0.6);
    band.next = Math.max(band.next, context.currentTime + 0.1);
    const fill = () => {
      while (band.next < context.currentTime + 1.5) {
        band.step %= tune.steps;
        tune.play(context, band, band.step, band.next);
        band.step += 1;
        band.next += tune.beat;
      }
      rememberMusic(visit, "music-step", band.step);
    };
    fill();
    band.timer = setInterval(fill, 400);
  };
  context.resume().then(() => mayPlay() && enter());
}

function stopMusic() {
  if (!band) return;
  const { context, master } = band;
  clearInterval(band.timer);
  master.gain.cancelScheduledValues(context.currentTime);
  master.gain.setTargetAtTime(0, context.currentTime, 0.12);
  setTimeout(() => {
    if (!mayPlay()) context.suspend();
  }, 700);
}

// 换曲：旧的那首很快收小，新的从头开始。
function changeTune(id) {
  tuneNow = id;
  rememberMusic(visit, "music-step", 0);
  if (!band) return;
  const { context, master, timer } = band;
  clearInterval(timer);
  master.gain.cancelScheduledValues(context.currentTime);
  master.gain.setTargetAtTime(0, context.currentTime, 0.06);
  setTimeout(() => master.disconnect(), 500);
  band = { context, ...makeStage(context), step: 0, next: 0 };
  band.master.gain.value = 0;
}

const savedTune = rememberMusic(device, "music-tune");
let tuneNow = Object.hasOwn(TUNES, savedTune ?? "") ? savedTune : "journey";
let playing = rememberMusic(device, "music") === "on";
const musicRefused = () => rememberMusic(device, "music") === "off";
const atDoor = document.body.classList.contains("login-page");
let hushed = false;
const mayPlay = () => playing && !hushed && !document.hidden;

// 这一页若是开在框里，音乐由外面那一页管。
const musicHost = (() => {
  try {
    return window.parent === window ? null : window.parent.musicBox;
  } catch {
    return null;
  }
})();

window.musicBox = musicHost ?? {
  isOn: () => playing,
  playSound,
  tune: () => tuneNow,
  // 选一首就播；不给名字就是关掉。
  choose(id) {
    rememberMusic(device, "music", id ? "on" : "off");
    if (id) rememberMusic(device, "music-tune", id);
    if (id && id !== tuneNow) changeTune(id);
    else if (Boolean(id) === playing) return;
    playing = Boolean(id);
    if (playing && !hushed) startMusic();
    else stopMusic();
  },
  // 登录页的音乐，不算自己选的，所以不记住。
  welcome() {
    if (musicRefused() || (playing && tuneNow === "grand")) return;
    if (tuneNow !== "grand") changeTune("grand");
    playing = true;
    if (!hushed) startMusic();
  },
  // 看影片时音乐先停，看完再接着播。
  hush(on) {
    if (hushed === on) return;
    hushed = on;
    if (!playing) return;
    if (on) stopMusic();
    else startMusic();
  },
};

if (atDoor) musicBox.welcome();

{
  const opener = document.querySelector("[data-music]");
  const menu = document.querySelector("[data-music-menu]");
  const choices = [["", { name: "不播音乐" }], ...Object.entries(TUNES)].map(([id, { name, note }]) => {
    const choice = document.createElement("button");
    choice.type = "button";
    choice.dataset.tune = id;
    choice.append(name);
    if (note) {
      const small = document.createElement("small");
      small.textContent = note;
      choice.append(small);
    }
    choice.addEventListener("click", () => {
      musicBox.choose(id);
      show();
    });
    return choice;
  });
  const show = () => {
    opener.setAttribute("aria-pressed", String(musicBox.isOn()));
    for (const choice of choices) choice.setAttribute("aria-pressed", String(choice.dataset.tune === (musicBox.isOn() ? musicBox.tune() : "")));
  };
  menu.append(...choices);
  show();
  menu.addEventListener("beforetoggle", (event) => {
    if (event.newState !== "open") return;
    show();
    const { bottom, right } = opener.getBoundingClientRect();
    menu.style.top = `${bottom + 8}px`;
    menu.style.right = `${Math.max(12, document.documentElement.clientWidth - right - 40)}px`;
  });
}

if (!musicHost) {
  if (playing) {
    startMusic();
    // 有些浏览器重新打开网页后，要先按一下才肯出声。
    const wake = (event) => {
      if (playing && band?.context.state !== "running" && !event.target.closest?.("[data-music-menu]")) startMusic();
    };
    for (const kind of ["pointerup", "keydown"]) document.addEventListener(kind, wake, { once: true });
  }
  // 离开这一页去看别的，音乐就停；回来再接着播。
  document.addEventListener("visibilitychange", () => {
    if (!playing || hushed) return;
    if (document.hidden) stopMusic();
    else startMusic();
  });
}

const ownPage = location.pathname + location.search;
let ownTitle;
let frame = null;
let frameLogin;
const loginKeys = () => {
  try {
    return Object.keys(localStorage).filter((key) => /^sb-.*-auth-token$/.test(key));
  } catch {
    return [];
  }
};
const hasLogin = () => loginKeys().length > 0;
const forgetLogin = () => loginKeys().forEach((key) => localStorage.removeItem(key));

// 退出后按“上一页”，浏览器可能拿出登录时的旧画面，所以重新打开一次。
const loginAtStart = hasLogin();
addEventListener("pageshow", (event) => {
  if (event.persisted && loginAtStart && !hasLogin()) location.reload();
});

function showFrame(url) {
  for (const dialog of document.querySelectorAll("dialog[open]")) dialog.close();
  frameLogin = hasLogin();
  ownTitle = document.title;
  frame = document.createElement("iframe");
  frame.className = "frame";
  frame.title = "Family SIEW";
  frame.src = url;
  const opened = frame;
  opened.addEventListener("load", () => {
    const inside = opened.contentWindow;
    if (opened !== frame || !inside || inside.location.origin !== location.origin) return;
    // 网址和标题跟着框里的那一页走，重新整理或收藏都是对的。
    history.replaceState({ framed: true }, "", inside.location.href);
    const copyTitle = () => (document.title = inside.document.title);
    copyTitle();
    new inside.MutationObserver(copyTitle).observe(inside.document.head, { childList: true, subtree: true, characterData: true });
    musicBox.hush(false);
    inside.focus();
  });
  for (const part of document.body.children) part.inert = true;
  document.documentElement.classList.add("has-frame");
  document.body.append(frame);
}

function hideFrame() {
  frame.remove();
  frame = null;
  musicBox.hush(false);
  for (const part of document.body.children) part.inert = false;
  document.documentElement.classList.remove("has-frame");
  document.title = ownTitle;
}

// 登录成功：音乐让一让，小铜铃响一声，再到首页播“像素小跑”。
async function walkIn(url) {
  musicBox.hush(true);
  musicBox.playSound("done");
  await new Promise((go) => setTimeout(go, 900));
  if (!musicRefused()) musicBox.choose("pixelrun");
  if (musicHost || !musicBox.isOn()) {
    musicBox.hush(false);
    location.replace(url);
    return;
  }
  // 首页开在框里，浏览器才肯接着出声；网址换掉，按“上一页”不会回到登录页。
  history.replaceState({ framed: true }, "", url);
  showFrame(url);
}

if (!musicHost) {
  addEventListener("popstate", (event) => {
    const here = location.pathname + location.search;
    if (event.state?.framed) {
      if (!frame && here !== ownPage) showFrame(location.href);
      return;
    }
    // 在框里登录或登出过，外面这一页就是旧的。
    const stale = here !== ownPage || (frame && frameLogin !== hasLogin());
    if (frame) hideFrame();
    if (stale) location.reload();
  });
}

// 点连结：菜单有翻书声，相簿和照片有水滴声，人物有哒哒声。
document.addEventListener("click", (event) => {
  const anchor = event.target.closest("a[href]");
  if (!anchor || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (anchor.target || anchor.hasAttribute("download")) return;
  const url = new URL(anchor.href);
  if (url.origin !== location.origin) {
    if (!musicHost || !url.protocol.startsWith("http")) return;
    event.preventDefault();
    window.parent.location.assign(url);
    return;
  }
  if (url.hash && url.pathname + url.search === location.pathname + location.search) return;
  const sound = anchor.matches(".site-nav a") ? "page" : anchor.matches(".card") ? "drop" : anchor.matches(".person-card") ? "pick" : null;
  if (musicHost) {
    if (sound) musicHost.playSound(sound);
    return;
  }
  if (playing) {
    event.preventDefault();
    if (sound) playSound(sound);
    history.pushState({ framed: true }, "", url);
    showFrame(url.href);
    return;
  }
  // 没有播音乐时是真的换页，会把声音切断，所以等声音响起来再过去。
  if (!sound || !soundOn() || !window.AudioContext) return;
  event.preventDefault();
  playSound(sound);
  setTimeout(() => location.assign(url), 300);
});
