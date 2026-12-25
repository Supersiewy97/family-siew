// 相册目录、在网页上开的相簿，和后来加进相册的照片。
const albumSlug = (id) => `album-${id}`;
const photoTalk = (photo) => `/projects/${photo.album}/p${photo.id}/`;
const ALBUM_LIMIT = 10;
const longDay = new Intl.DateTimeFormat("zh-CN", { dateStyle: "long" });

async function loadAlbums() {
  const list = (columns) => run(db.from("album_photos").select(columns).order("id", { ascending: true }));
  let films = true;
  const [albums, photos] = await Promise.all([
    run(db.from("albums").select("id,title,note,day,created_at").order("id", { ascending: false })),
    list("id,album,path,video").catch((error) => {
      // 还没有运行 videos.sql：照片照样看得到，只是不能放影片。
      if (error.code !== "42703") throw error;
      films = false;
      return list("id,album,path");
    }),
  ]);
  const urls = await sign(photos.flatMap((photo) => [photo.path, photo.video]).filter(Boolean));
  return { albums, photos, urls, films };
}

const FILM_KINDS = { "video/mp4": "mp4", "video/quicktime": "mov" };
const FILM_LIMIT = 50 * 1024 * 1024;

// 影片里可能记着拍摄地点。把放这些资料的格子整个清空，画面和声音不动。
async function cleanFilm(file) {
  const broken = () => stop(`“${file.name}”打不开，换成 MP4 再试。`);
  const nameAt = (view, at) => String.fromCharCode(...[4, 5, 6, 7].map((step) => view.getUint8(at + step)));
  const sizeAt = (view, at, left) => {
    const size = view.getUint32(at);
    if (size === 0) return left;
    return size === 1 ? Number(view.getBigUint64(at + 8)) : size;
  };
  const blank = (view, at, size) => {
    const box = new Uint8Array(view.buffer, at, size);
    box.fill(0, view.getUint32(at) === 1 ? 16 : 8);
    box.set([..."free"].map((letter) => letter.charCodeAt(0)), 4);
  };
  const wipe = (view, start, end) => {
    for (let at = start; at + 8 <= end; ) {
      const size = sizeAt(view, at, end - at);
      if (size < 8 || at + size > end) throw broken();
      const name = nameAt(view, at);
      if (["udta", "meta", "uuid"].includes(name)) blank(view, at, size);
      else if (name === "trak") wipe(view, at + 8, at + size);
      at += size;
    }
  };
  const parts = [];
  let found = false;
  for (let at = 0; at + 8 <= file.size; ) {
    const head = new DataView(await file.slice(at, at + 16).arrayBuffer());
    const size = sizeAt(head, 0, file.size - at);
    if (size < 8 || at + size > file.size) throw broken();
    const name = nameAt(head, 0);
    if (["moov", "udta", "meta", "uuid"].includes(name)) {
      const view = new DataView(await file.slice(at, at + size).arrayBuffer());
      if (name === "moov") {
        found = true;
        wipe(view, 8, size);
      } else blank(view, 0, size);
      parts.push(view.buffer);
    } else parts.push(file.slice(at, at + size));
    at += size;
  }
  if (!found) throw broken();
  return new Blob(parts, { type: file.type });
}

// 从影片开头取一格画面当封面；这台设备播不了的影片，家人多半也播不了。
async function filmCover(file) {
  const film = document.createElement("video");
  const source = URL.createObjectURL(file);
  const wait = (kind) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(reject, 20000);
      film.addEventListener(kind, () => (clearTimeout(timer), resolve()), { once: true });
      film.addEventListener("error", () => (clearTimeout(timer), reject()), { once: true });
    });
  try {
    Object.assign(film, { muted: true, playsInline: true, preload: "auto" });
    const ready = wait("loadeddata");
    film.src = source;
    await ready;
    if (film.duration > 1) {
      const moved = wait("seeked");
      film.currentTime = 0.5;
      await moved;
    }
    const { videoWidth: width, videoHeight: height } = film;
    if (!width) throw new Error("没有画面");
    const scale = Math.min(1, 1800 / Math.max(width, height));
    return await drawJpg(film, [0, 0, width, height], Math.round(width * scale), Math.round(height * scale));
  } catch {
    throw stop(`“${file.name}”这个浏览器播不了，换成 MP4（H.264）再试。`);
  } finally {
    film.removeAttribute("src");
    URL.revokeObjectURL(source);
  }
}

async function putFilm(file) {
  const path = `albums/${crypto.randomUUID()}.${FILM_KINDS[file.type]}`;
  await run(db.storage.from("family").upload(path, await cleanFilm(file), { contentType: file.type, cacheControl: "31536000" }));
  return path;
}

// 从“2026 年 10 月 3 日”这样的文字读出日期，用来排先后。
function dayInText(text) {
  const [, year, month, day] = /(\d{4})(?:\D{1,3}(\d{1,2})(?!\d))?(?:\D{1,3}(\d{1,2})(?!\d))?/.exec(text ?? "") ?? [];
  if (!year) return "";
  const part = (value, most) => (value <= most ? value.padStart(2, "0") : "00");
  return `${year}-${part(month, 12)}-${part(day, 31)}`;
}

// 网页原本就有的照片，删除后记在 words 里，一行一张；档案还在，所以放得回来。
const removedKey = (slug) => `album.${slug}.removed`;
const removedOf = (slug) => (changedWords.get(removedKey(slug)) ?? "").split("\n").filter(Boolean);
async function saveRemoved(slug, addresses) {
  const key = removedKey(slug);
  if (addresses.length) {
    const body = addresses.join("\n");
    await run(db.from("words").upsert({ key, body }));
    changedWords.set(key, body);
  } else {
    await run(db.from("words").delete().eq("key", key));
    changedWords.delete(key);
  }
}

// 把删除了的照片从这一页所有地方拿走；封面刚好是它，就换成同一本里的下一张。
function dropRemoved({ photos, urls }) {
  const gone = new Set([...changedWords.keys()].map((key) => /^album\.(.+)\.removed$/.exec(key)?.[1]).filter(Boolean).flatMap(removedOf));
  if (!gone.size) return;
  const lookup = $("[data-photo-index]");
  for (const address of gone) {
    const slug = address.split("/")[2];
    for (const count of document.querySelectorAll(`[data-album-count="${slug}"]`)) count.textContent = Number(count.textContent) - 1;
    const item = lookup && $(`[data-page="${address}"]`, lookup);
    if (!item) continue;
    const { href } = $("a", item);
    for (const card of document.querySelectorAll("[data-album-section] .card")) if (card.href === href) card.parentElement.remove();
    item.remove();
  }
  for (const place of document.querySelectorAll("[data-cover-page]")) {
    if (!gone.has(place.dataset.coverPage)) continue;
    const slug = place.dataset.albumItem;
    const picture = $("picture, img", place);
    const added = photos.find((photo) => photo.album === slug);
    const next = slug && lookup && $(`[data-page^="/projects/${slug}/"]:not([data-album-item]) img`, lookup);
    if (next) picture.replaceWith(next.cloneNode());
    else if (slug && added) picture.replaceWith(albumImage(urls.get(added.path), ""));
    else if (slug && place.closest("[data-photo-index]")) picture.replaceWith(albumImage("", ""));
    else if (slug) {
      const media = $(".card__media", place);
      media.classList.add("card__media--text");
      media.textContent = "还没有照片";
    } else place.remove();
  }
}

// 新的在前面，越往后越久以前；没有日期的排最后。
function sortAlbums(items) {
  const dayOf = ({ dataset }) =>
    dayInText(changedWords.get(`album.${dataset.albumItem}.period`)) || dataset.albumDate || "";
  const sorted = [...items].sort((a, b) => dayOf(b).localeCompare(dayOf(a)));
  for (const item of sorted) item.parentElement.append(item);
}

function albumImage(url, alt, loading = "lazy") {
  const image = make("img");
  Object.assign(image, { alt, loading });
  if (url) image.src = url;
  return image;
}

// 要在留言、论坛和首页之前跑，它们才找得到这些照片。
async function showAlbums(me) {
  const index = $("[data-album-index]");
  const page = $("[data-album-page]");
  const added = $("[data-album-photos]");
  const lookup = $("[data-photo-index]");
  const row = $("[data-album-row]");
  if (!index && !added && !lookup && !row) return;
  const status = $("[data-album-status]");
  if (me?.status !== "approved") {
    if (status && (!index || !db)) status.textContent = needLogin(me);
    return;
  }

  let data;
  try {
    data = await loadAlbums();
  } catch (error) {
    // 原本的相册还能看，只是没有后来加的。
    if (status) status.textContent = explain(error);
    return;
  }
  const { albums, photos, urls, films } = data;
  dropRemoved(data);
  const photosOf = (slug) => photos.filter((photo) => photo.album === slug);
  const albumUrl = (album) => link(`/album/?id=${album.id}`);

  // 没有填日期的，用开相簿那天。
  const albumDay = (album) => album.day || album.created_at.slice(0, 10);

  function tile(album) {
    const mine = photosOf(albumSlug(album.id));
    const card = make("a", "card");
    card.href = albumUrl(album);
    const media = make("span", "card__media");
    if (mine.length) media.append(albumImage(urls.get(mine[0].path), ""));
    else {
      media.classList.add("card__media--text");
      media.textContent = "还没有照片";
    }
    card.append(media, make("strong", "", album.title), make("span", "card__note", `${mine.length} 张照片`));
    const item = make("li");
    Object.assign(item.dataset, { albumItem: albumSlug(album.id), albumDate: albumDay(album) });
    item.append(card);
    return item;
  }

  for (const count of document.querySelectorAll("[data-album-count]")) {
    count.textContent = Number(count.textContent) + photosOf(count.dataset.albumCount).length;
  }
  for (const list of [$("[data-album-list]"), row]) {
    if (!list) continue;
    list.prepend(...albums.map(tile));
    sortAlbums(list.children);
  }
  if (row) showSections();

  // 首页每本相簿一排，照片跟着自己的相簿走。
  function showSections() {
    const added = (photo, title, href) => {
      const card = make("a", "card");
      card.href = `${href}#photo-p${photo.id}`;
      const media = make("span", "card__media");
      media.append(albumImage(urls.get(photo.path), `${title}的${photo.video ? "影片" : "照片"}`));
      media.classList.toggle("is-film", Boolean(photo.video));
      card.append(media);
      const item = make("li");
      item.append(card);
      return item;
    };
    for (const section of document.querySelectorAll("[data-album-section]")) {
      const open = $(".row__heading a", section);
      const title = $("h2", section).textContent;
      const mine = photosOf(section.dataset.albumItem);
      $("[data-row-track]", section).append(...mine.map((photo) => added(photo, title, open.href)));
    }
    const blank = $("[data-album-section-new]");
    for (const album of albums) {
      const slug = albumSlug(album.id);
      const mine = photosOf(slug);
      if (!mine.length) continue;
      const section = blank.content.firstElementChild.cloneNode(true);
      Object.assign(section.dataset, { albumItem: slug, albumDate: albumDay(album) });
      const heading = $("h2", section);
      heading.id = `row-${slug}`;
      heading.textContent = album.title;
      $("[data-row]", section).setAttribute("aria-labelledby", heading.id);
      $(".row__heading a", section).href = albumUrl(album);
      $("[data-row-previous]", section).setAttribute("aria-label", `${album.title}：往前`);
      $("[data-row-next]", section).setAttribute("aria-label", `${album.title}：往后`);
      $("[data-row-track]", section).append(...mine.map((photo) => added(photo, album.title, albumUrl(album))));
      blank.before(section);
      startRow($("[data-row]", section));
    }
    sortAlbums(document.querySelectorAll("[data-album-section]"));
  }

  if (lookup) {
    const remember = (address, title, href, url) => {
      const item = make("li");
      Object.assign(item.dataset, { page: address, title });
      const open = make("a");
      open.href = href;
      open.append(albumImage(url, title));
      item.append(open);
      lookup.append(item);
    };
    const titles = new Map(
      [...lookup.children].map((item) => [item.dataset.page, { title: item.dataset.title, href: $("a", item).href }]),
    );
    for (const album of albums) {
      const address = `/projects/${albumSlug(album.id)}/`;
      titles.set(address, { title: album.title, href: albumUrl(album) });
      remember(address, album.title, albumUrl(album), urls.get(photosOf(albumSlug(album.id))[0]?.path));
    }
    for (const photo of photos) {
      const album = titles.get(`/projects/${photo.album}/`);
      if (album) remember(photoTalk(photo), album.title, `${album.href}#photo-p${photo.id}`, urls.get(photo.path));
    }
  }

  const sheet = $("[data-album-sheet]");
  const form = $("[data-album-form]");
  if (sheet) {
    $("[data-album-sheet-close]", sheet).addEventListener("click", () => sheet.close());
    sheet.addEventListener("click", (event) => {
      if (event.target === sheet) sheet.close();
    });
  }
  const values = ({ title, day, note }) => {
    if (!title.trim()) throw stop("相簿要有名字。");
    return { title: title.trim(), day: day || null, note: note.trim() };
  };

  if (index && me.is_admin) {
    const open = $("[data-album-new]", index);
    open.hidden = false;
    open.addEventListener("click", () => sheet.showModal());
    onSubmit(form, async (fields) => {
      const [album] = await run(db.from("albums").insert(values(fields)).select("id"));
      location.assign(albumUrl(album));
    });
  }

  let slug = added?.dataset.albumPhotos;
  let title = added?.dataset.albumTitle;
  if (page) {
    const album = albums.find((each) => String(each.id) === new URLSearchParams(location.search).get("id"));
    if (!album) {
      status.textContent = "找不到这本相簿，可能已经删掉了。";
      return;
    }
    slug = albumSlug(album.id);
    title = album.title;
    const fill = () => {
      document.title = document.title.replace(/^.* — /, `${album.title} — `);
      $("[data-album-title]", page).textContent = album.title;
      $("[data-album-day]", page).textContent = album.day ? longDay.format(new Date(`${album.day}T00:00`)) : "";
      $("[data-album-note]", page).textContent = album.note;
    };
    fill();
    if (!photosOf(slug).length) status.textContent = "还没有照片。";
    const talk = make("div", "talk");
    Object.assign(talk.dataset, { talk: `/projects/${slug}/`, talkOpen: "" });
    $("[data-album-talk]", page).append(talk);
    $("[data-album-talk]", page).hidden = false;
    if (me.is_admin) {
      const tools = $("[data-album-tools]", page);
      tools.hidden = false;
      tools.append(
        button("改资料", () => {
          for (const name of ["title", "day", "note"]) form.elements[name].value = album[name] ?? "";
          sheet.showModal();
        }),
        carefulButton("删掉相簿", "照片和留言都会删掉，不能恢复。确定？", async () => {
          try {
            const saved = await run(db.from("album_photos").select(films ? "path,video" : "path").eq("album", slug));
            const paths = saved.flatMap((each) => [each.path, each.video]).filter(Boolean);
            await run(db.from("albums").delete().eq("id", album.id));
            if (paths.length) await db.storage.from("family").remove(paths);
            location.assign(link("/projects/"));
          } catch (error) {
            status.textContent = explain(error);
          }
        }),
      );
      onSubmit(form, async (fields) => {
        const next = values(fields);
        await run(db.from("albums").update(next).eq("id", album.id));
        Object.assign(album, next);
        fill();
        sheet.close();
      });
    }
  }
  if (!added) return;

  const addressOf = (figure) => $(".talk", figure).dataset.talk;
  const originals = [...added.querySelectorAll("figure")];
  const isGone = (figure) => removedOf(slug).includes(addressOf(figure));
  for (const figure of originals) if (isGone(figure)) figure.remove();
  const roomLeft = () => Math.max(0, ALBUM_LIMIT - added.querySelectorAll("figure").length);
  const photosForm = $("[data-album-photos-form]");
  function showRoom() {
    const room = roomLeft();
    $("[data-album-room]").textContent = `还能放 ${room} 张`;
    photosForm.hidden = !room;
    $("[data-album-full]").hidden = room > 0;
    for (const count of document.querySelectorAll("[data-album-count]")) count.textContent = added.querySelectorAll("figure").length;
  }

  // 每张照片下面的“删除”。先问一次，再按才删。
  function removeTools(kind, question, work) {
    const tools = make("p", "sequence-photo__tools");
    const note = make("span");
    note.setAttribute("role", "status");
    tools.append(
      carefulButton(`删除${kind}`, question, async () => {
        try {
          await work();
          showRoom();
        } catch (error) {
          note.textContent = explain(error);
        }
      }),
      note,
    );
    return tools;
  }

  photosOf(slug).forEach((photo, order) => {
    const figure = make("figure", "sequence-photo");
    figure.id = `photo-p${photo.id}`;
    const url = urls.get(photo.path) || "";
    const kind = photo.video ? "影片" : "照片";
    const label = `${title}，加进来的${kind} ${order + 1}`;
    const open = make("button", "sequence-photo__button");
    open.type = "button";
    open.setAttribute("aria-label", `全屏查看：${label}`);
    Object.assign(open.dataset, { lightboxTrigger: "", lightboxSrc: url, lightboxAlt: label, lightboxCaption: title });
    if (photo.video) {
      open.dataset.lightboxVideo = urls.get(photo.video) || "";
      open.classList.add("is-film");
    }
    open.append(albumImage(url, label));
    const talk = make("div", "talk");
    talk.dataset.talk = photoTalk(photo);
    const words = make("figcaption");
    words.dataset.words = `photo.p${photo.id}`;
    drawWords(words, me);
    figure.append(open, words, talk);
    if (me.is_admin) {
      figure.append(
        removeTools(kind, `${kind}和留言都会删掉，不能恢复。确定？`, async () => {
          await run(db.from("album_photos").delete().eq("id", photo.id));
          await db.storage.from("family").remove([photo.path, photo.video].filter(Boolean));
          figure.remove();
        }),
      );
    }
    added.append(figure);
  });
  if (location.hash.startsWith("#photo-p")) {
    requestAnimationFrame(() => document.getElementById(location.hash.slice(1))?.scrollIntoView());
  }

  if (!me.is_admin) return;
  for (const figure of originals) {
    figure.append(
      removeTools("照片", "家人会看不到这张，确定？", async () => {
        await saveRemoved(slug, [...removedOf(slug), addressOf(figure)]);
        figure.remove();
        showRestore();
      }),
    );
  }
  // 原本的照片可以放回来；网页上加的照片删了就没有了。
  const restore = make("p", "album-restore page-width");
  added.after(restore);
  function showRestore(message = "") {
    const count = originals.filter(isGone).length;
    restore.replaceChildren(
      ...(count
        ? [
            `删除了 ${count} 张原本的照片。`,
            button("放回来", async () => {
              if (count > roomLeft()) return showRestore(`这本只剩 ${roomLeft()} 个位置，先删除别的照片。`);
              try {
                await saveRemoved(slug, []);
                location.reload();
              } catch (error) {
                showRestore(explain(error));
              }
            }),
            message,
          ]
        : []),
    );
  }
  showRestore();
  showRoom();
  // 按钮先打开选照片的窗口，选好就直接上传。
  const picker = photosForm.elements.photos;
  $("[type=submit]", photosForm).addEventListener("click", (event) => {
    event.preventDefault();
    picker.click();
  });
  picker.addEventListener("change", () => picker.files.length && photosForm.requestSubmit());
  onSubmit(photosForm, async () => {
    const files = [...picker.files];
    picker.value = "";
    const note = $("[data-form-status]", photosForm);
    let first;
    let done = 0;
    // 送出前再数一次，别的窗口可能刚加过。
    const saved = await run(db.from("album_photos").select("id").eq("album", slug));
    const fixed = originals.filter((figure) => !isGone(figure)).length;
    const room = Math.max(0, ALBUM_LIMIT - fixed - saved.length);
    if (files.length > room) throw stop(`每本相簿最多 ${ALBUM_LIMIT} 张，这本还能放 ${room} 张，你选了 ${files.length} 张。`);
    for (const file of files) {
      if (!file.type.startsWith("video/")) continue;
      if (!films) throw stop("资料库还没有更新，还不能放影片。");
      if (!FILM_KINDS[file.type]) throw stop(`“${file.name}”的格式不能用，影片要 MP4 或 MOV。`);
      if (file.size > FILM_LIMIT) throw stop(`“${file.name}”太大，一段影片最多 50 MB。`);
    }
    try {
      // 一张一张存好；中途断了，前面的照片还在。
      for (const file of files) {
        note.textContent = `正在上传：${done + 1} / ${files.length}`;
        const isFilm = file.type.startsWith("video/");
        const stored = [await putPhoto("albums", await (isFilm ? filmCover(file) : shrink(file, 1800)))];
        try {
          if (isFilm) stored.push(await putFilm(file));
          const [path, video] = stored;
          const [saved] = await run(db.from("album_photos").insert({ album: slug, path, ...(video && { video }) }).select("id"));
          first ??= saved.id;
        } catch (error) {
          await db.storage.from("family").remove(stored);
          throw error;
        }
        done += 1;
      }
    } catch (error) {
      if (!done) throw error;
      throw stop(`放好了 ${done} 张，后面的没有放成：${error.shown || explain(error)}重新整理就看得到。`);
    }
    history.replaceState(null, "", `#photo-p${first}`);
    location.reload();
  });
}
