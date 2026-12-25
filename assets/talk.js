// 留言、emoji、论坛、首页动态和家谱。登录和权限的部分在 family.js。
const EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🎉"];
const EMOJI_NAMES = { "👍": "赞", "❤️": "爱心", "😂": "大笑", "😮": "惊讶", "😢": "难过", "🎉": "庆祝" };
// 家里应该要有很多爱：这两种可以一直点，一直累积。
const LOVES = ["👍", "❤️"];
const when = new Intl.DateTimeFormat("zh-CN", { dateStyle: "long", timeStyle: "short" });
const postPage = (id) => `/forum/post/${id}/`;

let familyList;
// 已批准的家人：昵称和头像。每次打开页面只查一次。
function family() {
  familyList ??= (async () => {
    const people = await run(db.from("profiles").select("id,nickname,avatar").eq("status", "approved"));
    const urls = await sign(people.map((person) => person.avatar).filter(Boolean));
    const awards = await loadAwards();
    return new Map(
      people.map((person) => [
        person.id,
        { ...person, url: urls.get(person.avatar), marks: awardsOf(awards, { member: person.id }) },
      ]),
    );
  })();
  return familyList;
}

async function loadTalk(pages) {
  if (!pages.length) return { comments: [], reactions: [], people: await family() };
  const { old } = await loadAwards();
  const [comments, reactions, people] = await Promise.all([
    run(db.from("comments").select("id,page,body,created_at,author").in("page", pages).order("created_at", { ascending: true })),
    run(db.from("reactions").select(old ? "page,author,emoji" : "page,author,emoji,times").in("page", pages)),
    family(),
  ]);
  return { comments, reactions, people, old };
}

const personOf = (people, id) => people.get(id) || { nickname: "已停用的账号" };

// 留言的时间写短一点，完整的时间停在上面就看得到。
function shortTime(time) {
  const date = new Date(time);
  const minutes = Math.floor((Date.now() - date) / 60000);
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} 小时前`;
  const day = `${date.getMonth() + 1}月${date.getDate()}日`;
  return date.getFullYear() === new Date().getFullYear() ? day : `${date.getFullYear()}年${day}`;
}

function byline(person, time) {
  const head = make("p", "byline");
  const stamp = make("time", "", when.format(new Date(time)));
  stamp.dateTime = time;
  // 点头像或名字，去看这个人的个人页。
  const name = make(person.id ? "a" : "span", "byline__name");
  if (person.id) name.href = profileLink({ member: person.id });
  name.append(avatar(person), make("strong", "", person.nickname));
  head.append(name, ...(person.marks ? awardMarks(person.marks) : []), stamp);
  return head;
}

// 家谱里一个人的头像：外圈看男女，还没有头像的照辈分先放一个卡通头像。
function markGender(element, gender) {
  if (gender) element.classList.add(gender === "男" ? "is-male" : "is-female");
  return element;
}
function seatPortrait(people, urls, person, spouse) {
  const generationOf = (one) => {
    const parent = people.find((other) => other.id === one.parent_id);
    return parent ? generationOf(parent) + 1 : 0;
  };
  const path = spouse ? person.spouse_avatar : person.avatar;
  const gender = seatGender(person, spouse);
  const box = markGender(avatar({ nickname: seatName(person, spouse), url: urls.get(path) }), gender);
  if (!path) {
    const last = Math.max(...people.map(generationOf));
    box.replaceChildren(drawFace(faceForPlace(gender, generationOf(person), last, person.id + (spouse ? 1 : 0)), 160));
  }
  return box;
}

// 可以一直点的赞和爱心：数字马上加，点得快的一次送出去。
function loveChip(emoji, who, talk, address, me, attempt) {
  const mine = who.find((reaction) => reaction.author === me.id);
  const others = who.reduce((sum, reaction) => sum + (reaction === mine ? 0 : reaction.times), 0);
  let given = mine?.times ?? 0;
  let waiting = 0;
  let sending = false;
  const names = who.filter((reaction) => reaction !== mine).map((reaction) => `${personOf(talk.people, reaction.author).nickname} ${reaction.times}`);
  const show = () => {
    const sum = others + given;
    chip.textContent = sum ? `${emoji} ${sum}` : emoji;
    chip.classList.toggle("chip--mine", given > 0);
    chip.setAttribute("aria-label", `${EMOJI_NAMES[emoji]}，一共 ${sum} 个，你给了 ${given} 个，可以一直点`);
    chip.title = [...(given ? [`你 ${given}`] : []), ...names].join("、");
  };
  const send = async () => {
    if (sending) return;
    sending = true;
    while (waiting) {
      const taps = Math.min(waiting, 50);
      try {
        await run(db.rpc("send_love", { address, which: emoji, taps }));
        waiting -= taps;
      } catch (error) {
        // 没送出去的不算。
        given -= waiting;
        waiting = 0;
        show();
        await attempt(() => Promise.reject(error));
      }
    }
    sending = false;
  };
  const chip = button("", () => {
    given += 1;
    waiting += 1;
    show();
    send();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const { left, top, width } = chip.getBoundingClientRect();
    const float = make("span", "love", emoji);
    float.setAttribute("aria-hidden", "true");
    float.style.left = `${left + width / 2 - 10 + (Math.random() - 0.5) * 24}px`;
    float.style.top = `${top - 16}px`;
    // 大图打开时，要放在大图里才看得到。
    (chip.closest("dialog") ?? document.body).append(float);
    float.animate(
      [{ opacity: 1, transform: "scale(0.7)" }, { opacity: 0, transform: "translateY(-56px) scale(1.3)" }],
      { duration: 800, easing: "ease-out" },
    ).finished.finally(() => float.remove());
  }, "chip");
  show();
  return chip;
}

function renderTalk(root, talk, me, open = false) {
  const address = root.dataset.talk;
  const comments = talk.comments.filter((comment) => comment.page === address);
  const reactions = talk.reactions.filter((reaction) => reaction.page === address);
  const status = make("p", "talk__status");
  status.setAttribute("role", "status");
  const reload = async (stayOpen) => renderTalk(root, await loadTalk([address]), me, stayOpen);
  const attempt = async (work) => {
    try {
      await work();
    } catch (error) {
      status.textContent = error.shown || explain(error);
    }
  };

  const bar = make("div", "talk__bar");
  const panel = make("div", "talk__panel");
  panel.hidden = !open;
  const picker = make("span", "talk__picker");
  picker.hidden = true;
  let busy = false;
  for (const emoji of EMOJIS) {
    const who = reactions.filter((reaction) => reaction.emoji === emoji);
    if (LOVES.includes(emoji) && !talk.old) {
      bar.append(loveChip(emoji, who, talk, address, me, attempt));
      continue;
    }
    const mine = who.some((reaction) => reaction.author === me.id);
    const chip = button(who.length ? `${emoji} ${who.length}` : emoji, () => {
      if (busy) return;
      busy = true;
      attempt(async () => {
        const table = db.from("reactions");
        await run(
          mine
            ? table.delete().eq("page", address).eq("author", me.id).eq("emoji", emoji)
            : table.insert({ page: address, emoji }),
        );
        await reload(!panel.hidden);
      }).finally(() => (busy = false));
    }, "chip");
    chip.setAttribute("aria-pressed", mine);
    chip.setAttribute("aria-label", `${EMOJI_NAMES[emoji]}，${who.length} 个人`);
    chip.title = who.map((reaction) => personOf(talk.people, reaction.author).nickname).join("、");
    (emoji === EMOJIS[0] || who.length ? bar : picker).append(chip);
  }
  if (picker.childElementCount) {
    const more = button("＋", () => {
      picker.hidden = !picker.hidden;
      more.setAttribute("aria-expanded", !picker.hidden);
    }, "chip");
    more.setAttribute("aria-label", "加别的 emoji");
    more.setAttribute("aria-expanded", "false");
    bar.append(more, picker);
  }
  const toggle = button(comments.length ? `留言 ${comments.length}` : "留言", () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute("aria-expanded", !panel.hidden);
    showLatest();
  });
  toggle.classList.add("talk__toggle");
  toggle.setAttribute("aria-expanded", open);
  bar.append(toggle);

  // 留言多了就在格子里滚动，先看到最新的一则。
  const list = make("ol", "comments__list");
  const showLatest = () => (list.scrollTop = list.scrollHeight);
  if (comments.length) {
    list.tabIndex = 0;
    list.setAttribute("aria-label", "留言");
  }
  for (const comment of comments) {
    const item = make("li", "comment");
    // 留言里只放最新的一个封号和一个标签，其他的在个人页看。
    const person = personOf(talk.people, comment.author);
    const { honors = [], shown = [] } = person.marks ?? {};
    const head = byline({ ...person, marks: { honors: honors.slice(-1), shown: shown.slice(0, 1) } }, comment.created_at);
    const stamp = $("time", head);
    stamp.title = stamp.textContent;
    stamp.textContent = shortTime(comment.created_at);
    const words = make("p", "comment__body", comment.body);
    item.append(head, words);
    if (comment.author === me.id || me.is_admin) {
      item.append(
        carefulButton("删除", "确定删除？", () =>
          attempt(async () => {
            await run(db.from("comments").delete().eq("id", comment.id));
            await reload(true);
          }),
        ),
      );
    }
    // 长的留言先收成三行。
    if (comment.body.length > 90 || comment.body.split("\n").length > 3) {
      words.classList.add("comment__body--short");
      const more = button("看全部", () => {
        const short = words.classList.toggle("comment__body--short");
        more.textContent = short ? "看全部" : "收起";
        more.setAttribute("aria-expanded", !short);
      });
      more.setAttribute("aria-expanded", "false");
      item.append(more);
    }
    list.append(item);
  }
  const form = make("form", "form comments__form");
  const field = make("textarea");
  Object.assign(field, { name: "body", rows: 1, maxLength: 1000, required: true });
  field.setAttribute("aria-label", "写留言");
  field.placeholder = "写留言";
  const send = make("button", "button", "留言");
  send.type = "submit";
  const note = make("p");
  note.dataset.formStatus = "";
  note.setAttribute("role", "status");
  form.append(field, send, note);
  onSubmit(form, async ({ body }) => {
    if (!body.trim()) throw stop("先写几个字。");
    await run(db.from("comments").insert({ page: address, body: body.trim() }));
    await reload(true);
  });
  panel.append(list, form);
  root.replaceChildren(bar, status, panel);
  root.closest(".sequence-photo")?.classList.add("sequence-photo--talk");
  showLatest();
}

async function showTalks(me) {
  const places = [...document.querySelectorAll("[data-talk]")];
  if (!places.length) return;
  if (me?.status !== "approved") {
    for (const place of places) if (place.hasAttribute("data-talk-open")) place.textContent = needLogin(me);
    return;
  }
  const talk = await loadTalk(places.map((place) => place.dataset.talk));
  for (const place of places) renderTalk(place, talk, me, place.hasAttribute("data-talk-open"));
}

const findPhoto = (address) =>
  [...document.querySelectorAll("[data-photo-index] > li")].find((item) => item.dataset.page === address);

async function openPicture(file) {
  const picture = new Image();
  const source = URL.createObjectURL(file);
  try {
    picture.src = source;
    await picture.decode();
    return picture;
  } catch {
    throw stop(`“${file.name}”打不开，换成 JPG 再试。`);
  } finally {
    URL.revokeObjectURL(source);
  }
}

// 把照片的一块画成 JPG。重新画过一次，拍摄地点等资料也就去掉了。
async function drawJpg(picture, [left, top, cropWidth, cropHeight], width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext("2d");
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, width, height);
  pen.drawImage(picture, left, top, cropWidth, cropHeight, 0, 0, width, height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
  if (!blob) throw stop("这张照片处理不了，换一张再试。");
  return blob;
}

async function shrink(file, longest) {
  const picture = await openPicture(file);
  const { naturalWidth: width, naturalHeight: height } = picture;
  const scale = Math.min(1, longest / Math.max(width, height));
  return drawJpg(picture, [0, 0, width, height], Math.round(width * scale), Math.round(height * scale));
}

// 换头像前先调整：拖动位置，用滑杆、滚轮或两根手指放大缩小。
function avatarCrop(form) {
  const box = $("[data-crop]", form);
  const view = $("[data-crop-view]", form);
  const zoom = $("[data-crop-zoom]", form);
  const note = $("[data-form-status]", form);
  const fingers = new Map();
  let picture = null;
  let cartoon = null;
  let x = 0;
  let y = 0;
  let turn = 0;

  // 圆形里看到的那一块，用照片本身的像素计算；x、y 是中心点。
  const side = () => Math.min(picture.naturalWidth, picture.naturalHeight) / Number(zoom.value);
  const area = () => [x - side() / 2, y - side() / 2, side(), side()];

  function draw() {
    if (!picture) return;
    const half = side() / 2;
    x = Math.min(Math.max(x, half), picture.naturalWidth - half);
    y = Math.min(Math.max(y, half), picture.naturalHeight - half);
    const pen = view.getContext("2d");
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, view.width, view.height);
    pen.drawImage(picture, ...area(), 0, 0, view.width, view.height);
  }

  function move(right, down) {
    const perPixel = side() / view.clientWidth;
    x -= right * perPixel;
    y -= down * perPixel;
    draw();
  }

  function setZoom(value) {
    zoom.value = value;
    draw();
  }

  const spread = () => {
    const [a, b] = [...fingers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  view.addEventListener("pointerdown", (event) => {
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try {
      view.setPointerCapture(event.pointerId);
    } catch {
      // 手指已经离开，不用跟。
    }
  });
  view.addEventListener("pointermove", (event) => {
    const before = fingers.get(event.pointerId);
    if (!before || !picture) return;
    const old = fingers.size === 2 ? spread() : 0;
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (fingers.size === 1) move(event.clientX - before.x, event.clientY - before.y);
    if (old) setZoom(Number(zoom.value) * (spread() / old));
  });
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
    view.addEventListener(name, (event) => fingers.delete(event.pointerId));
  }
  view.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      setZoom(Number(zoom.value) * Math.exp(-event.deltaY / 400));
    },
    { passive: false },
  );
  view.addEventListener("keydown", (event) => {
    const steps = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] };
    if (!steps[event.key] || !picture) return;
    event.preventDefault();
    move(...steps[event.key]);
  });
  zoom.addEventListener("input", draw);

  // 卡通头像和照片只能选一样。
  const choices = FACES.map((face) => {
    const choice = button("", () => {
      const again = cartoon === face;
      form.elements.avatar.value = "";
      turn += 1;
      picture = null;
      box.hidden = true;
      note.textContent = "";
      choose(again ? null : face);
    }, "face");
    choice.setAttribute("aria-label", `${face.gender}，${face.name}`);
    choice.append(drawFace(face, 64));
    return choice;
  });
  function choose(face) {
    cartoon = face;
    choices.forEach((choice, index) => choice.setAttribute("aria-pressed", FACES[index] === face));
  }
  for (const gender of ["男", "女"]) {
    const row = make("div", "faces__row");
    row.append(...choices.filter((_, index) => FACES[index].gender === gender));
    $("[data-faces]", form).append(make("p", "", gender), row);
  }
  choose(null);

  form.elements.avatar.addEventListener("change", async () => {
    const mine = (turn += 1);
    const file = form.elements.avatar.files[0];
    choose(null);
    picture = null;
    box.hidden = true;
    note.textContent = "";
    if (!file) return;
    try {
      const opened = await openPicture(file);
      if (mine !== turn) return;
      picture = opened;
      x = picture.naturalWidth / 2;
      y = picture.naturalHeight / 2;
      box.hidden = false;
      setZoom(1);
    } catch (error) {
      if (mine === turn) note.textContent = error.shown || explain(error);
    }
  });

  return {
    async blob() {
      if (cartoon) return new Promise((resolve) => drawFace(cartoon, 320).toBlob(resolve, "image/jpeg", 0.95));
      if (!picture) throw stop("先选一张照片，或一个卡通头像。");
      return drawJpg(picture, area(), 320, 320);
    },
    clear() {
      turn += 1;
      choose(null);
      picture = null;
      box.hidden = true;
      form.reset();
    },
  };
}

async function putPhoto(folder, blob) {
  const path = `${folder}/${crypto.randomUUID()}.jpg`;
  await run(db.storage.from("family").upload(path, blob, { contentType: "image/jpeg" }));
  return path;
}

async function showFeed(me) {
  const root = $("[data-feed]");
  if (!root) return;
  const status = $("[data-feed-status]", root);
  const list = $("[data-feed-list]", root);
  const more = $("[data-feed-more]", root);
  if (me?.status !== "approved") {
    status.textContent = needLogin(me);
    return;
  }
  let last = null;

  async function load(fresh) {
    const items = await run(db.rpc("feed", { before: fresh ? null : last }));
    if (fresh) list.replaceChildren();
    last = items.at(-1)?.active_at ?? last;
    more.hidden = items.length < 20;
    const shown = items.filter((item) => item.post_id || findPhoto(item.page));
    const [talk, urls] = await Promise.all([
      loadTalk(shown.map((item) => item.page)),
      sign(shown.flatMap((item) => item.photos)),
    ]);
    for (const item of shown) list.append(entry(item, talk, urls));
    status.textContent = list.childElementCount ? "" : "还没有人发帖。";
  }

  function entry(item, talk, urls) {
    const post = make("article", "post");
    let media = null;
    if (item.post_id) {
      post.id = `post-${item.post_id}`;
      const head = byline(personOf(talk.people, item.author), item.created_at);
      const body = make("p", "post__body");
      const showBody = () => {
        body.textContent = item.body;
        body.hidden = !item.body;
      };
      showBody();
      if (me.is_admin) {
        head.append(
          button("编辑", () =>
            openEditor({
              text: item.body,
              async save(text) {
                if (!text && !item.photos.length) throw stop("写几个字，不能全部空着。");
                const saved = await run(db.from("posts").update({ body: text }).eq("id", item.post_id).select("id"));
                if (saved.length !== 1) throw stop("没有保存。");
                item.body = text;
                showBody();
              },
            }),
          ),
          carefulButton("删除", "帖子和留言都会删掉，确定？", async () => {
            try {
              await run(db.from("posts").delete().eq("id", item.post_id));
              post.remove();
              if (item.photos.length) await run(db.storage.from("family").remove(item.photos));
            } catch (error) {
              status.textContent = explain(error);
            }
          }),
        );
      }
      post.append(head);
      post.append(body);
      if (item.photos.length) {
        const photos = make("div", "post__photos");
        photos.dataset.lightboxGroup = "";
        item.photos.forEach((path, index) => {
          const open = make("button");
          open.type = "button";
          const label = `照片 ${index + 1}`;
          Object.assign(open.dataset, { lightboxTrigger: "", lightboxSrc: urls.get(path) || "", lightboxAlt: label });
          const image = make("img");
          Object.assign(image, { src: urls.get(path) || "", alt: label, loading: "lazy" });
          open.append(image);
          photos.append(open);
        });
        media = photos;
      }
    } else {
      const source = findPhoto(item.page);
      const link = $("a", source).cloneNode(true);
      link.className = "post__album";
      const title = make("p", "post__source", "相册《");
      const album = make("a", "", source.dataset.title);
      album.href = link.href;
      title.append(album, "》有新留言");
      post.append(title);
      media = link;
    }
    const place = make("div", "talk");
    place.dataset.talk = item.page;
    renderTalk(place, talk, me);
    if (media) {
      const beside = make("div", "post__beside");
      beside.append(media, place);
      post.append(beside);
    } else post.append(place);
    return post;
  }

  more.addEventListener("click", async () => {
    more.disabled = true;
    try {
      await load(false);
    } catch (error) {
      status.textContent = explain(error);
    } finally {
      more.disabled = false;
    }
  });

  const form = $("[data-post-form]", root);
  form.hidden = !me.is_admin;
  const countPhotos = () => {
    const chosen = form.elements.photos.files.length;
    $("[data-post-count]", form).textContent = chosen ? `选了 ${chosen} 张` : "";
  };
  form.addEventListener("change", countPhotos);
  form.addEventListener("reset", () => setTimeout(countPhotos));
  onSubmit(form, async ({ body }) => {
    const files = [...form.elements.photos.files];
    const note = $("[data-form-status]", form);
    if (!body.trim() && !files.length) throw stop("写几个字，或选一张照片。");
    if (files.length > 10) throw stop("一次最多 10 张照片。");
    const photos = [];
    try {
      for (const file of files) {
        note.textContent = `正在上传照片：${photos.length + 1} / ${files.length}`;
        photos.push(await putPhoto("posts", await shrink(file, 1800)));
      }
      await run(db.from("posts").insert({ body: body.trim(), photos }));
    } catch (error) {
      // 帖子没有发成，已经传上去的照片也收回。
      if (photos.length) await db.storage.from("family").remove(photos);
      throw error;
    }
    form.reset();
    await load(true);
    return "发布好了。";
  });

  await load(true);
  if (location.hash.startsWith("#post-")) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}

// 首页的展览区：最新动态，和最近 30 天最多人回应的话题。
async function showHome(me) {
  const latest = $("[data-home-latest]");
  const hot = $("[data-home-hot]");
  if (!latest) return;
  const status = $("[data-home-status]");
  if (me?.status !== "approved") {
    status.textContent = needLogin(me);
    return;
  }
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const { old } = await loadAwards();
  const [items, comments, reactions] = await Promise.all([
    run(db.rpc("feed", { before: null })),
    run(db.from("comments").select("page").gte("created_at", since)),
    run(db.from("reactions").select(old ? "page" : "page,times").gte("created_at", since)),
  ]);
  const counts = new Map();
  for (const [kind, rows] of [["comments", comments], ["reactions", reactions]]) {
    for (const { page: address, times = 1 } of rows) {
      const count = counts.get(address) || { comments: 0, reactions: 0, warmth: 0 };
      count[kind] += times;
      // 热不热闹看有多少人，一个人点很多下不会一直霸占前面。
      count.warmth += 1;
      counts.set(address, count);
    }
  }
  const total = (address) => counts.get(address).warmth;
  const hottest = [...counts.keys()].filter((address) => !address.startsWith("/people/")).sort((a, b) => total(b) - total(a)).slice(0, 8);
  const posts = new Map(items.filter((item) => item.post_id).map((item) => [item.page, item]));
  const missing = [...new Set([...hottest, ...chosenCovers()])]
    .map((address) => address.match(/^\/forum\/post\/(\d+)\/$/)?.[1])
    .filter((id) => id && !posts.has(postPage(id)));
  if (missing.length) {
    for (const post of await run(db.from("posts").select("id,body,photos").in("id", missing))) {
      posts.set(postPage(post.id), { ...post, post_id: post.id });
    }
  }
  const urls = await sign([...posts.values()].flatMap((post) => post.photos.slice(0, 1)));

  function cardFor(address) {
    const post = posts.get(address);
    const photo = post ? null : findPhoto(address);
    if (!post && !photo) return null;
    const card = make("a", "card");
    const media = make("span", "card__media");
    if (photo) {
      card.href = $("a", photo).href;
      media.append($("img", photo).cloneNode(true));
    } else {
      card.href = link(`/forum/#post-${post.post_id}`);
      if (post.photos.length) {
        const image = make("img");
        Object.assign(image, { src: urls.get(post.photos[0]) || "", alt: "", loading: "lazy" });
        media.append(image);
      } else {
        media.classList.add("card__media--text");
        media.textContent = post.body.slice(0, 60);
        media.setAttribute("aria-hidden", "true");
      }
    }
    const count = counts.get(address) || { comments: 0, reactions: 0 };
    const words = [];
    if (count.comments) words.push(`${count.comments} 条留言`);
    if (count.reactions) words.push(`${count.reactions} 个 emoji`);
    card.append(
      media,
      make("strong", "", photo ? photo.dataset.title : post.body.split("\n")[0].slice(0, 40) || "新照片"),
      make("span", "card__note", words.join("，") || "还没有人回应"),
    );
    const item = make("li");
    item.append(card);
    return item;
  }
  const fill = (row, addresses) => {
    const cards = addresses.map(cardFor).filter(Boolean);
    $("[data-row-track]", row).replaceChildren(...cards);
    row.hidden = !cards.length;
  };
  showCover({ me, hottest, posts, urls });
  fill(latest, items.slice(0, 8).map((item) => item.page));
  fill(hot, hottest);
  status.textContent = latest.hidden && hot.hidden ? "论坛还没有新动态。" : "";
}

async function showTree(me) {
  const root = $("[data-tree]");
  if (!root) return;
  const status = $("[data-tree-status]", root);
  const list = $("[data-tree-list]", root);
  if (me?.status !== "approved") {
    status.textContent = needLogin(me);
    list.hidden = true;
    return;
  }
  const first = $("[data-tree-first]", root);
  const sheet = $("[data-tree-sheet]", root);
  const title = $("[data-sheet-title]", sheet);
  const menu = $("[data-sheet-menu]", sheet);
  const form = $("[data-sheet-form]", sheet);
  const note = $("[data-sheet-status]", sheet);
  const faces = $("[data-sheet-faces]", sheet);
  const album = $("[data-sheet-photos]", sheet);
  const faceForm = $("[data-face-form]", sheet);
  const photosForm = $("[data-photos-form]", sheet);
  const crop = avatarCrop(faceForm);
  const fields = form.elements;
  let people = [];
  let awards = null;
  let urls = new Map();
  let current = null;
  let faceField = "avatar";
  let save = null;
  let busy = false;
  const table = () => db.from("people");
  const childrenOf = (id) => people.filter((person) => person.parent_id === id);
  const label = (person) => (person.spouse ? `${person.name}、${person.spouse}` : person.name);
  const lastPosition = (parent) => Math.min(99, Math.max(0, ...childrenOf(parent).map((child) => child.position)) + 1);
  const descendants = (id) => childrenOf(id).flatMap((child) => [child.id, ...descendants(child.id)]);

  const store = () => db.storage.from("family");
  const showFaces = (person) =>
    (person.spouse ? [false, true] : [false]).map((spouse) => seatPortrait(people, urls, person, spouse));
  // 男女也写在名字旁边。
  const nameLine = (tag, name, gender) => {
    const line = make(tag, "", name);
    if (gender) line.append(markGender(make("small", "gender", gender), gender));
    return line;
  };

  // 每一代一种颜色，六代以后从头轮。
  function branch(parent, generation = 0) {
    const branchList = make("ul");
    for (const person of childrenOf(parent)) {
      const item = make("li");
      const card = button("", () => openMenu(person.id), `person generation-${(generation % 6) + 1}`);
      card.dataset.person = person.id;
      const pair = make("span", "person__faces");
      pair.append(...showFaces(person));
      card.append(pair);
      for (const spouse of person.spouse ? [false, true] : [false]) {
        card.append(nameLine(spouse ? "span" : "strong", seatName(person, spouse), seatGender(person, spouse)));
        const marks = make("span", "person__marks");
        marks.append(...awardMarks(awardsOf(awards, { person: person.id, spouse })));
        if (marks.childElementCount) card.append(marks);
      }
      item.append(card);
      if (childrenOf(person.id).length) item.append(branch(person.id, generation + 1));
      branchList.append(item);
    }
    return branchList;
  }

  async function refresh() {
    forgetAwards();
    awards = await loadAwards();
    people = awards.people;
    urls = await sign(people.flatMap((person) => [person.avatar, person.spouse_avatar, ...person.photos]).filter(Boolean));
    // 重画以后留在原来看的地方。
    const place = list.scrollLeft;
    list.hidden = !people.length;
    list.replaceChildren(branch(null));
    list.scrollLeft = place;
    status.textContent = people.length
      ? me.is_admin
        ? "点一个人，就可以加孩子、配偶、头像和照片，也可以赐封号、贴标签。"
        : "点一个人，看他们的照片和个人页。"
      : me.is_admin
        ? "先加最年长的一位，再从那里往下加。"
        : "家谱还没有人。";
    first.hidden = !me.is_admin;
    first.textContent = people.length ? "另外加一支" : "加第一个人";
    first.classList.toggle("button--quiet", people.length > 0);
  }

  // 做完一件事就重画；失败时留在原处说明原因。
  async function act(work) {
    if (busy) return;
    busy = true;
    note.textContent = "";
    try {
      await work();
    } catch (error) {
      note.textContent = error.shown || explain(error);
    } finally {
      busy = false;
    }
  }

  // 一次只显示一个部分：选单、填名字、换头像或放照片。
  function openSheet(heading, part) {
    title.textContent = heading;
    for (const each of [menu, form, faceForm, photosForm]) each.hidden = each !== part;
    faces.hidden = part !== menu;
    album.hidden = part !== menu;
    note.textContent = "";
    if (!sheet.open) sheet.showModal();
  }

  // 要填名字的步骤。again 表示存好后留着，可以继续加下一个。
  function ask(heading, { nameLabel = "名字", name = "", gender, spouse, spouseGender, parent, again = false }, work) {
    openSheet(heading, form);
    $("[data-sheet-label]", form).textContent = nameLabel;
    fields.name.value = name;
    fields.gender.value = gender ?? "";
    $("[data-sheet-spouse]", form).hidden = spouse === undefined;
    fields.spouse.value = spouse ?? "";
    fields.spouseGender.value = spouseGender ?? "";
    $("[data-sheet-parent]", form).hidden = parent === undefined;
    if (parent) {
      fields.parent.replaceChildren(
        new Option("没有上一代", ""),
        ...parent.choices.map((other) => new Option(label(other), other.id)),
      );
      fields.parent.value = parent.now ?? "";
    }
    save = async () => {
      const values = {
        name: fields.name.value.trim(),
        gender: fields.gender.value || null,
        spouse: fields.spouse.value.trim(),
        parent: fields.parent.value,
      };
      values.spouse_gender = values.spouse ? fields.spouseGender.value || null : null;
      await work(values);
      await refresh();
      if (!again) {
        sheet.close();
        return;
      }
      for (const key of ["name", "gender", "spouse", "spouseGender"]) fields[key].value = "";
      note.textContent = `“${values.name}”加好了，可以继续加下一个。`;
      fields.name.focus();
    };
    fields.name.focus();
  }

  const needName = (name) => {
    if (!name) throw stop("要填名字。");
    return name;
  };
  const details = ({ name, gender, spouse, spouse_gender }) => ({ name: needName(name), gender, spouse, spouse_gender });
  const addUnder = (parentId) => (values) =>
    run(table().insert({ ...details(values), parent_id: parentId, position: lastPosition(parentId) }));

  // 拿掉配偶的名字时，配偶的头像也一起拿掉。
  async function change(person, values) {
    const old = values.spouse ? null : person.spouse_avatar;
    await run(table().update(old ? { ...values, spouse_avatar: null } : values).eq("id", person.id));
    if (old) await store().remove([old]);
  }

  // 新的人排在原来的位置，再把这个人接到下面。
  async function addAbove(person, values) {
    const [added] = await run(
      table().insert({ ...details(values), parent_id: null, position: person.position }).select("id"),
    );
    try {
      await run(table().update({ parent_id: added.id, position: 1 }).eq("id", person.id));
    } catch (error) {
      await db.from("people").delete().eq("id", added.id);
      throw error;
    }
  }

  async function shift(person, step) {
    const order = childrenOf(person.parent_id);
    const from = order.findIndex((other) => other.id === person.id);
    order.splice(from + step, 0, ...order.splice(from, 1));
    for (const [index, other] of order.entries()) {
      if (other.position !== index + 1) await run(table().update({ position: index + 1 }).eq("id", other.id));
    }
    await refresh();
    openMenu(person.id);
  }

  function openFace(person, field, name) {
    faceField = field;
    crop.clear();
    $("[data-form-status]", faceForm).textContent = "";
    openSheet(`${name}的头像`, faceForm);
  }

  function photoItem(person, path, index) {
    const item = make("div");
    const open = make("button");
    open.type = "button";
    const url = urls.get(path) || "";
    const text = `${person.name}的照片 ${index + 1}`;
    Object.assign(open.dataset, { lightboxTrigger: "", lightboxSrc: url, lightboxAlt: text });
    const image = make("img");
    Object.assign(image, { src: url, alt: text, loading: "lazy" });
    open.append(image);
    item.append(open);
    if (me.is_admin) {
      item.append(
        carefulButton("拿掉", "确定拿掉？", () =>
          act(async () => {
            await run(table().update({ photos: person.photos.filter((other) => other !== path) }).eq("id", person.id));
            await store().remove([path]);
            await refresh();
            openMenu(person.id);
          }),
        ),
      );
    }
    return item;
  }

  function openMenu(id) {
    const person = people.find((other) => other.id === id);
    const parent = people.find((other) => other.id === person.parent_id);
    const siblings = childrenOf(person.parent_id);
    const place = siblings.indexOf(person);
    const children = childrenOf(id);
    current = id;
    openSheet(label(person), menu);
    faces.replaceChildren(...showFaces(person));
    album.replaceChildren(...person.photos.map((path, index) => photoItem(person, path, index)));
    const sides = person.spouse ? [false, true] : [false];
    menu.replaceChildren(
      ...sides.map((spouse) => {
        const open = make("a", "button button--quiet", `${seatName(person, spouse)}的个人页`);
        open.href = profileLink(wholePerson(awards, { person: id, spouse }));
        return open;
      }),
    );
    if (!me.is_admin) return;
    const add = (text, onClick) => menu.append(button(text, onClick, "button button--quiet"));
    for (const spouse of sides) {
      const name = seatName(person, spouse);
      add(`封${name}、贴标签`, () => {
        const { member } = wholePerson(awards, { person: id, spouse });
        openAwards(member ? { member } : { person: id, spouse }, name, refresh);
      });
    }
    add("加孩子", () => ask(`加${label(person)}的孩子`, { spouse: "", again: true }, addUnder(id)));
    add(person.spouse ? "改配偶" : "加配偶", () =>
      ask(`${person.name}的配偶`, { nameLabel: "配偶的名字", name: person.spouse, gender: person.spouse_gender }, (values) =>
        change(person, { spouse: values.name, spouse_gender: values.name ? values.gender : null }),
      ),
    );
    if (parent) {
      add("加兄弟姐妹", () =>
        ask(`加${person.name}的兄弟姐妹`, { spouse: "", again: true }, addUnder(parent.id)),
      );
    } else {
      add("加上一代", () => ask(`加${person.name}的父母`, { spouse: "" }, (values) => addAbove(person, values)));
    }
    add("改资料", () => {
      const banned = [id, ...descendants(id)];
      ask(
        `改${person.name}的资料`,
        {
          name: person.name,
          gender: person.gender,
          spouse: person.spouse,
          spouseGender: person.spouse_gender,
          parent: { now: person.parent_id, choices: people.filter((other) => !banned.includes(other.id)) },
        },
        (values) => {
          const parentId = values.parent ? Number(values.parent) : null;
          const next = { ...details(values), parent_id: parentId };
          if (parentId !== person.parent_id) next.position = lastPosition(parentId);
          return change(person, next);
        },
      );
    });
    add("换头像", () => openFace(person, "avatar", person.name));
    if (person.spouse) add("换配偶头像", () => openFace(person, "spouse_avatar", person.spouse));
    if (person.photos.length < 10) {
      add("加照片", () => {
        photosForm.reset();
        $("[data-form-status]", photosForm).textContent = "";
        openSheet(`${label(person)}的照片`, photosForm);
      });
    }
    if (place > 0) add("往左移", () => act(() => shift(person, -1)));
    if (place < siblings.length - 1) add("往右移", () => act(() => shift(person, 1)));
    if (children.length) {
      menu.append(make("p", "sheet__hint", "下面还有孩子，所以不能删掉。"));
    } else {
      const remove = carefulButton("从家谱删掉", `确定删掉“${person.name}”？`, () =>
        act(async () => {
          await run(table().delete().eq("id", id));
          await refresh();
          sheet.close();
          const files = [person.avatar, person.spouse_avatar, ...person.photos].filter(Boolean);
          if (files.length) await store().remove(files);
        }),
      );
      menu.append(remove);
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    act(save);
  });
  onSubmit(faceForm, async () => {
    const person = people.find((other) => other.id === current);
    const old = person[faceField];
    const path = await putPhoto("people", await crop.blob());
    try {
      await run(table().update({ [faceField]: path }).eq("id", person.id));
    } catch (error) {
      await store().remove([path]);
      throw error;
    }
    if (old) await store().remove([old]);
    crop.clear();
    await refresh();
    openMenu(person.id);
  });
  onSubmit(photosForm, async () => {
    const person = people.find((other) => other.id === current);
    const files = [...photosForm.elements.photos.files];
    const room = 10 - person.photos.length;
    if (files.length > room) throw stop(`还能放 ${room} 张。`);
    const added = [];
    try {
      for (const file of files) {
        $("[data-form-status]", photosForm).textContent = `正在上传：${added.length + 1} / ${files.length}`;
        added.push(await putPhoto("people", await shrink(file, 1800)));
      }
      await run(table().update({ photos: [...person.photos, ...added] }).eq("id", person.id));
    } catch (error) {
      if (added.length) await store().remove(added);
      throw error;
    }
    await refresh();
    openMenu(person.id);
  });
  $("[data-sheet-close]", sheet).addEventListener("click", () => sheet.close());
  sheet.addEventListener("click", (event) => {
    if (event.target === sheet) sheet.close();
  });
  first.addEventListener("click", () =>
    ask(people.length ? "另外加一支" : "加第一个人", { spouse: "" }, addUnder(null)),
  );
  await refresh();
}

// “关于我们”里的建议表格。写了就送出，只有管理员看得到。
function openFeedback() {
  const form = $("[data-feedback-form]");
  onSubmit(form, async ({ body }) => {
    if (!body.trim()) throw stop("先写几个字。");
    await run(db.from("feedback").insert({ body: body.trim() }));
    form.reset();
    return "送出了，谢谢你。";
  });
}

// 管理页里的建议清单。
async function showInbox(me) {
  const root = $("[data-inbox]");
  if (!root || !me?.is_admin || me.status !== "approved") return;
  root.hidden = false;
  const status = $("[data-inbox-status]", root);
  const list = $("[data-inbox-list]", root);

  async function refresh() {
    const [notes, people] = await Promise.all([
      run(db.from("feedback").select("id,author,body,created_at").order("created_at", { ascending: false })),
      family(),
    ]);
    status.textContent = notes.length ? `${notes.length} 条建议。` : "还没有人写建议。";
    list.replaceChildren(
      ...notes.map((note) => {
        const item = make("li", "comment");
        const head = byline(personOf(people, note.author), note.created_at);
        head.append(
          carefulButton("删除", "确定删除？", async () => {
            try {
              await run(db.from("feedback").delete().eq("id", note.id));
              await refresh();
            } catch (error) {
              status.textContent = explain(error);
            }
          }),
        );
        item.append(head, make("p", "comment__body", note.body));
        return item;
      }),
    );
  }

  try {
    await refresh();
  } catch (error) {
    status.textContent = explain(error);
  }
}
