// 首页封面。平常放“萧”字老街和大家聊得最多的照片；管理员选过，就只放选的那几张。
// 选了哪些存在 words 里，名字是 home.cover，一行一张。
const COVER_KEY = "home.cover";
const COVER_LIMIT = 6;
const chosenCovers = () => (changedWords.get(COVER_KEY) ?? "").split("\n").filter(Boolean);

function showCover({ me, hottest, posts, urls }) {
  const box = $("[data-slides]");
  const own = [...box.children];

  // 每张可以当封面的照片：地址、照片、标题、点进去哪里。
  const findCover = (address) => {
    const original = own[Number(address.match(/^cover:(\d+)$/)?.[1] ?? -1)];
    if (original) return { address, image: $("img", original), focus: original.style.getPropertyValue("--focus") };
    const post = posts.get(address);
    if (post?.photos.length && urls.get(post.photos[0])) {
      const image = make("img");
      Object.assign(image, { src: urls.get(post.photos[0]), alt: "论坛帖子的照片" });
      return { address, image, title: post.body.split("\n")[0].slice(0, 20) || "新照片", href: link(`/forum/#post-${post.post_id}`) };
    }
    const photo = post ? null : findPhoto(address);
    const image = photo && $("img", photo);
    return image?.getAttribute("src") ? { address, image, title: photo.dataset.title, href: $("a", photo).href } : null;
  };
  const covers = (addresses) => addresses.map(findCover).filter(Boolean);
  const hot = covers(hottest);

  function slideFor({ image, focus, title, href }) {
    const slide = make("div", "slide");
    slide.setAttribute("aria-hidden", "true");
    slide.style.setProperty("--focus", focus || "center 35%");
    const copy = image.cloneNode();
    if (copy.sizes) copy.sizes = "(min-width: 1000px) 1024px, 100vw";
    copy.loading = "eager";
    slide.append(copy);
    if (href) Object.assign(slide.dataset, { topic: title, topicHref: href });
    return slide;
  }

  function draw() {
    const chosen = covers(chosenCovers());
    if (chosen.length) changeSlides(chosen.map(slideFor));
    else if (hot.length) changeSlides([findCover("cover:0"), ...hot.slice(0, COVER_LIMIT - 1)].map(slideFor));
    else changeSlides(own.map((_, order) => slideFor(findCover(`cover:${order}`))));
  }
  draw();

  if (!me.is_admin) return;
  const open = $("[data-cover-edit]");
  open.hidden = false;
  open.addEventListener("click", () => {
    const albums = [...document.querySelectorAll("[data-photo-index] > li")].map((item) => item.dataset.page);
    const all = [...chosenCovers(), "cover:0", ...hottest, ...own.map((_, order) => `cover:${order}`), ...posts.keys(), ...albums];
    // 相册的封面和里面的照片常常是同一张，只列一次；选过的和热门的排前面。
    const seen = new Set();
    const choices = covers([...new Set(all)]).filter(({ image }) => {
      const source = image.getAttribute("src").split("?")[0];
      return !seen.has(source) && seen.add(source);
    });
    pickCover(choices, new Set(hot.map(({ address }) => address)), draw);
  });
}

function pickCover(choices, hot, redraw) {
  const dialog = make("dialog", "sheet sheet--cover");
  const form = make("form", "form");
  form.method = "post";
  const title = make("h2", "", "选封面照片");
  title.id = "cover-title";
  dialog.setAttribute("aria-labelledby", title.id);
  const known = new Set(choices.map(({ address }) => address));
  let picked = chosenCovers().filter((address) => known.has(address));
  const status = make("p", "", wordsReady ? "" : MESSAGES.PGRST205);
  status.dataset.formStatus = "";
  status.setAttribute("role", "status");

  const grid = make("div", "cover-grid");
  const tiles = choices.map(({ address, image, title: name }) => {
    const tile = button("", () => {
      if (picked.includes(address)) picked = picked.filter((each) => each !== address);
      else if (picked.length < COVER_LIMIT) picked.push(address);
      else {
        status.textContent = `最多选 ${COVER_LIMIT} 张，先拿掉一张。`;
        return;
      }
      status.textContent = "";
      mark();
    }, "cover-tile");
    const copy = image.cloneNode();
    copy.loading = "lazy";
    if (copy.sizes) copy.sizes = "160px";
    copy.alt = image.alt || name || "照片";
    tile.append(copy, make("span", "cover-tile__order"));
    if (hot.has(address)) tile.append(make("span", "cover-tile__hot", "热门"));
    grid.append(tile);
    return [address, tile];
  });
  function mark() {
    for (const [address, tile] of tiles) {
      const order = picked.indexOf(address) + 1;
      tile.setAttribute("aria-pressed", String(order > 0));
      $(".cover-tile__order", tile).textContent = order || "";
    }
  }
  mark();

  const save = async (addresses) => {
    if (addresses.length) {
      const body = addresses.join("\n");
      await run(db.from("words").upsert({ key: COVER_KEY, body }));
      changedWords.set(COVER_KEY, body);
    } else {
      await run(db.from("words").delete().eq("key", COVER_KEY));
      changedWords.delete(COVER_KEY);
    }
    playSound("done");
    dialog.close();
    redraw();
  };
  const actions = make("div", "form__actions");
  const submit = make("button", "button", "保存");
  submit.type = "submit";
  actions.append(
    submit,
    button("改用热门话题", () => save([]).catch((error) => (status.textContent = explain(error)))),
    button("取消", () => dialog.close()),
  );
  form.append(
    title,
    make("small", "", `按照先后选，最多 ${COVER_LIMIT} 张。一张都不选，就自动放大家聊得最多的照片。`),
    grid,
    status,
    actions,
  );
  onSubmit(form, () => save(picked));
  dialog.addEventListener("close", () => dialog.remove());
  dialog.append(form);
  document.body.append(dialog);
  dialog.showModal();
}
