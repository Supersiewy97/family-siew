// 照片放大和分排箭头。要登录的页面由 family.js 放好内容后才启动。
function startPage() {
  const dialog = document.querySelector("[data-lightbox]");

  if (dialog) {
    let triggers = [];
    const stack = dialog.querySelector("[data-lightbox-stack]");
    const caption = dialog.querySelector("[data-lightbox-caption]");
    const detail = dialog.querySelector("[data-lightbox-detail]");
    const closeButton = dialog.querySelector("[data-lightbox-close]");
    const previousButton = dialog.querySelector("[data-lightbox-previous]");
    const nextButton = dialog.querySelector("[data-lightbox-next]");
    let currentIndex = 0;
    let lastTrigger = null;

    // 大图旁边的留言，就是页面上那一格暂时搬过来，关掉时放回原位。
    const side = dialog.querySelector("[data-lightbox-talk]");
    const spot = document.createComment("留言原位");

    function placeTalk(trigger) {
      if (side.firstElementChild) spot.replaceWith(side.firstElementChild);
      const talk = trigger?.closest(".sequence-photo, .post")?.querySelector(".talk");
      const show = Boolean(talk?.childElementCount);
      side.hidden = !show;
      dialog.classList.toggle("lightbox--talk", show);
      if (!show) return;
      talk.replaceWith(spot);
      side.append(talk);
      const list = talk.querySelector(".comments__list");
      if (list) list.scrollTop = list.scrollHeight;
    }

    // 照片叠成一叠，最上面的是现在这张，下面露出后两张；拿开的那张放到最底下，轮流看。
    let cards = [];

    function showMedia(card, trigger, front) {
      const film = front ? trigger.dataset.lightboxVideo : "";
      const now = card.firstElementChild;
      if (now?.localName === (film ? "video" : "img")) return;
      const media = document.createElement(film ? "video" : "img");
      if (film) {
        Object.assign(media, { controls: true, playsInline: true, preload: "metadata", poster: trigger.dataset.lightboxSrc, src: film });
        media.setAttribute("aria-label", trigger.dataset.lightboxAlt || "影片");
        media.addEventListener("play", () => musicBox.hush(true));
        for (const kind of ["pause", "ended"]) media.addEventListener(kind, () => musicBox.hush(false));
      } else {
        Object.assign(media, { src: trigger.dataset.lightboxSrc, alt: trigger.dataset.lightboxAlt || "照片", draggable: false });
      }
      if (now?.localName === "video") now.pause();
      card.replaceChildren(media);
    }

    function render(index, step = 0) {
      const count = triggers.length;
      const leaving = cards[currentIndex];
      currentIndex = (index + count) % count;
      cards.forEach((card, order) => {
        const depth = (order - currentIndex + count) % count;
        card.dataset.depth = Math.min(depth, 3);
        card.style.zIndex = count - depth;
        card.setAttribute("aria-hidden", String(depth > 0));
        if (depth < 3 || depth === count - 1) showMedia(card, triggers[order], depth === 0);
      });
      const moving = step > 0 ? leaving : cards[currentIndex];
      if (step && count > 1 && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        const away = { transform: "translateX(-60%) rotate(-9deg)", opacity: 0, zIndex: count + 1 };
        const top = { transform: "none", opacity: 1, zIndex: count + 1 };
        moving.animate(step > 0 ? [top, away] : [away, top], { duration: 320, easing: "ease-out" });
      }
      const trigger = triggers[currentIndex];
      caption.textContent = `${currentIndex + 1} / ${count}`;
      const words = trigger.closest("figure")?.querySelector("figcaption");
      detail.textContent = words ? words.textContent : trigger.dataset.lightboxCaption || "";
      if (dialog.open) placeTalk(trigger);
    }

    const turn = (step) => triggers.length > 1 && render(currentIndex + step, step);

    function open(index) {
      lastTrigger = document.activeElement;
      cards = triggers.map(() => {
        const card = document.createElement("div");
        card.className = "stack__card";
        return card;
      });
      stack.replaceChildren(...cards);
      currentIndex = index;
      previousButton.hidden = nextButton.hidden = triggers.length < 2;
      render(index);
      dialog.showModal();
      placeTalk(triggers[currentIndex]);
      closeButton.focus();
    }

    function close() {
      stack.querySelector("video")?.pause();
      placeTalk(null);
      dialog.close();
      stack.replaceChildren();
      cards = [];
      musicBox.hush(false);
      if (lastTrigger instanceof HTMLElement) lastTrigger.focus();
    }

    // 按照片看下一张；往左滑是下一张，往右滑是上一张。影片要留给它自己的按钮。
    let from = null;
    stack.addEventListener("pointerdown", (event) => {
      from = event.isPrimary && !event.button && event.target.localName === "img" ? event.clientX : null;
    });
    stack.addEventListener("pointercancel", () => (from = null));
    stack.addEventListener("pointerup", (event) => {
      if (from === null || !event.isPrimary) return;
      const moved = event.clientX - from;
      from = null;
      if (triggers.length < 2) return;
      playSound("page");
      turn(moved > 40 ? -1 : 1);
    });

    // 论坛的照片是后来才放进页面的，所以在整个页面上听点击。
    document.addEventListener("click", (event) => {
      const trigger = event.target.closest("[data-lightbox-trigger]");
      if (!trigger) return;
      const group = trigger.closest("[data-lightbox-group]") || document;
      triggers = [...group.querySelectorAll("[data-lightbox-trigger]")];
      open(triggers.indexOf(trigger));
    });

    closeButton.addEventListener("click", close);
    previousButton.addEventListener("click", () => turn(-1));
    nextButton.addEventListener("click", () => turn(1));

    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) close();
    });

    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      close();
    });

    dialog.addEventListener("keydown", (event) => {
      if (event.target.closest("[data-lightbox-talk], video")) return;
      if (event.key === "ArrowLeft") turn(-1);
      if (event.key === "ArrowRight") turn(1);
    });
  }

  startSlides();

  for (const row of document.querySelectorAll("[data-row]")) startRow(row);
}

// 首页可以左右滑的一排。
function startRow(row) {
  const track = row.querySelector("[data-row-track]");
  const arrows = row.querySelector("[data-row-arrows]");
  const previous = row.querySelector("[data-row-previous]");
  const next = row.querySelector("[data-row-next]");

  const update = () => {
    const end = track.scrollWidth - track.clientWidth;
    arrows.hidden = end <= 1;
    previous.disabled = track.scrollLeft <= 1;
    next.disabled = track.scrollLeft >= end - 1;
  };
  const move = (direction) => {
    const behavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    track.scrollBy({ left: direction * track.clientWidth * 0.8, behavior });
  };

  previous.addEventListener("click", () => move(-1));
  next.addEventListener("click", () => move(1));
  track.addEventListener("scroll", update, { passive: true });
  new ResizeObserver(update).observe(track);
}

// 首页的动态图片：每 7 秒换一张。会动的东西要能停下来，所以有暂停按钮。
let changeSlides = () => {};

function startSlides() {
  const box = document.querySelector("[data-slides]");
  const pause = document.querySelector("[data-slides-pause]");
  const topic = document.querySelector("[data-slides-topic]");
  if (!box) return;
  let slides = [...box.children];
  let current = 0;
  let timer = null;
  let wanted = !matchMedia("(prefers-reduced-motion: reduce)").matches;

  const show = (incoming) => {
    for (const slide of box.children) {
      const on = slide === incoming;
      slide.classList.toggle("is-on", on);
      slide.toggleAttribute("aria-hidden", false);
      if (!on) slide.setAttribute("aria-hidden", "true");
    }
    // 现在这张若是话题，旁边写着在聊什么，可以点进去。
    topic.hidden = !incoming.dataset.topic;
    topic.textContent = incoming.dataset.topic ? `在聊：${incoming.dataset.topic}` : "";
    if (incoming.dataset.topic) topic.href = incoming.dataset.topicHref;
  };
  const next = () => {
    const incoming = (current + 1) % slides.length;
    // 下一张还没有载入好，就先等一轮。
    const image = slides[incoming].querySelector("img");
    if (!image.complete || !image.naturalWidth) return;
    current = incoming;
    show(slides[current]);
  };
  const play = () => {
    clearInterval(timer);
    const on = wanted && slides.length > 1;
    timer = on ? setInterval(next, 7000) : null;
    pause.hidden = slides.length < 2;
    pause.textContent = on ? "暂停" : "播放";
    pause.setAttribute("aria-label", on ? "暂停动态图片" : "播放动态图片");
    box.classList.toggle("is-moving", on);
  };
  pause.addEventListener("click", () => {
    wanted = !timer;
    play();
  });

  // 换一批照片：第一张载入好才淡进来，旧的淡出后拿掉。
  changeSlides = async (fresh) => {
    clearInterval(timer);
    slides = fresh;
    current = 0;
    box.append(...fresh);
    await fresh[0].querySelector("img").decode().catch(() => {});
    if (slides !== fresh) return;
    show(fresh[0]);
    play();
    setTimeout(() => {
      if (slides === fresh) box.replaceChildren(...fresh);
    }, 1700);
  };
  play();
}

if (!document.querySelector("[data-gate]")) startPage();
