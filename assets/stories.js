// 人物特写和自传。谁能看、谁能写由 supabase/stories.sql 的规则决定。
const STORY_PHOTOS = 10;
const STORY_FIELDS = "id,owner,writer,name,role,intro,body,portrait,photos,published,hidden";
const storyTalk = (id) => `/people/${id}/`;
const storyLink = (id) => link(`/people/story/?id=${id}`);

const storyState = (story) => {
  if (!story) return "还没有写。";
  if (story.hidden && story.published) return "管理员收起来了，家人看不到。";
  if (story.published) return "已经发布，家人看得到。";
  return story.owner ? "草稿，只有你看得到。" : "草稿，只有管理员看得到。";
};

// owner 是自己的编号；代写时是 null。
function storyForm(form, { owner, story, name, role = "", changed }) {
  const state = $("[data-story-state]", form);
  const note = $("[data-form-status]", form);
  const publish = $("[data-story-publish]", form);
  const draft = $("[data-story-draft]", form);
  const view = $("[data-story-view]", form);
  const { portrait: portraitField, photos: photosField } = form.elements;
  let portrait = null;
  let photos = [];
  let publishing = true;
  let edited = false;
  let remove;

  // 选了但还没保存的新照片，和已经放上去的，都先给看一看。
  function tile(source, label, drop) {
    const box = make("div", "story-form__photo");
    const image = make("img");
    Object.assign(image, { src: source, alt: label });
    box.append(image);
    if (drop) {
      const off = button("拿掉", drop);
      off.setAttribute("aria-label", `拿掉${label}`);
      box.append(off);
    }
    return box;
  }
  const preview = (file, label) => {
    const source = URL.createObjectURL(file);
    const box = tile(source, label);
    $("img", box).addEventListener("load", () => URL.revokeObjectURL(source));
    return box;
  };
  let urls = new Map();
  function showPhotos() {
    const chosen = portraitField.files[0];
    $("[data-story-portrait-now]", form).replaceChildren(
      ...(chosen
        ? [preview(chosen, "新选的特写照片")]
        : portrait
          ? [tile(urls.get(portrait) || "", "特写照片", () => {
              portrait = null;
              edited = true;
              showPhotos();
            })]
          : []),
    );
    $("[data-story-photos-now]", form).replaceChildren(
      ...photos.map((path, index) =>
        tile(urls.get(path) || "", `生活照 ${index + 1}`, () => {
          photos = photos.filter((each) => each !== path);
          edited = true;
          showPhotos();
        }),
      ),
      ...[...photosField.files].map((file, index) => preview(file, `新选的生活照 ${index + 1}`)),
    );
  }

  async function fill(next) {
    story = next;
    portrait = story?.portrait ?? null;
    photos = [...(story?.photos ?? [])];
    form.reset();
    form.elements.name.value = story?.name ?? name;
    form.elements.role.value = story?.role ?? role;
    form.elements.intro.value = story?.intro ?? "";
    form.elements.body.value = story?.body ?? "";
    edited = false;
    state.textContent = storyState(story);
    publish.textContent = story?.published ? "保存" : "发布";
    draft.textContent = story?.published ? "收回成草稿" : "存草稿";
    view.hidden = !story;
    view.textContent = owner ? "看我的特写" : "看特写";
    if (story) view.href = storyLink(story.id);
    remove.hidden = !story;
    urls = await sign([portrait, ...photos].filter(Boolean));
    showPhotos();
  }

  remove = carefulButton("删除自传", "文字、照片和留言都会删掉，不能恢复。确定？", async () => {
    try {
      const files = [story.portrait, ...story.photos].filter(Boolean);
      const gone = await run(db.from("stories").delete().eq("id", story.id).select("id"));
      if (gone.length !== 1) throw stop("没有删掉。");
      if (files.length) await db.storage.from("family").remove(files);
      await fill(null);
      note.textContent = "删掉了。";
      changed?.(null);
    } catch (error) {
      note.textContent = error.shown || explain(error);
    }
  });
  $(".form__actions", form).append(remove);

  form.addEventListener("input", () => (edited = true));
  for (const field of [portraitField, photosField]) field.addEventListener("change", showPhotos);
  addEventListener("beforeunload", (event) => {
    if (edited && form.isConnected) event.preventDefault();
  });
  publish.addEventListener("click", () => (publishing = true));
  draft.addEventListener("click", () => {
    publishing = false;
    form.requestSubmit();
    // 名字没填时不会送出；换回来，下一次按 Enter 仍然是发布或保存。
    publishing = true;
  });

  onSubmit(form, async ({ name: typed, role: title, intro, body }) => {
    const published = publishing;
    publishing = true;
    const wasPublished = Boolean(story?.published);
    const text = body.replaceAll("\r\n", "\n").trim();
    if (!typed.trim()) throw stop("名字不能空着。");
    if (published && !text) throw stop("自传还没有写，先写几个字，或存成草稿。");
    const fresh = [...photosField.files];
    if (photos.length + fresh.length > STORY_PHOTOS) {
      throw stop(`生活照最多 ${STORY_PHOTOS} 张，现在一共 ${photos.length + fresh.length} 张。`);
    }
    const folder = `stories/${owner ?? "shared"}`;
    const sent = [];
    let saved;
    try {
      const row = { name: typed.trim(), role: title.trim(), intro: intro.trim(), body: text, portrait, photos: [...photos], published };
      if (portraitField.files[0]) {
        note.textContent = "正在上传特写照片……";
        row.portrait = await putPhoto(folder, await shrink(portraitField.files[0], 1800));
        sent.push(row.portrait);
      }
      for (const [index, file] of fresh.entries()) {
        note.textContent = `正在上传生活照：${index + 1} / ${fresh.length}`;
        const path = await putPhoto(folder, await shrink(file, 1800));
        sent.push(path);
        row.photos.push(path);
      }
      note.textContent = "正在保存……";
      const table = db.from("stories");
      const rows = await run(
        (story ? table.update(row).eq("id", story.id) : table.insert({ ...row, owner })).select(STORY_FIELDS),
      );
      if (rows.length !== 1) throw stop("没有保存。");
      [saved] = rows;
    } catch (error) {
      // 没有保存成，刚传上去的照片也收回。
      if (sent.length) await db.storage.from("family").remove(sent);
      throw error;
    }
    const kept = new Set([saved.portrait, ...saved.photos]);
    const old = [story?.portrait, ...(story?.photos ?? [])].filter((path) => path && !kept.has(path));
    if (old.length) await db.storage.from("family").remove(old);
    await fill(saved);
    changed?.(saved);
    if (!published) return wasPublished ? "收回了，现在是草稿。" : "草稿存好了。";
    return wasPublished ? "保存好了。" : "发布好了。";
  });

  form.hidden = false;
  return fill(story);
}

// “我的账号”里的“我的自传”。
async function showMyStory(me) {
  const root = $("[data-my-story]");
  if (!root || me?.status !== "approved") return;
  root.hidden = false;
  try {
    const story = await run(db.from("stories").select(STORY_FIELDS).eq("owner", me.id).maybeSingle());
    await storyForm($("[data-story-form]", root), { owner: me.id, story, name: me.nickname });
  } catch (error) {
    $("[data-my-story-status]", root).textContent = explain(error);
  }
  if (location.hash === "#my-story") root.scrollIntoView({ behavior: "instant" });
}

// 没有特写照片就用名字的第一个字。
function storyPicture(story, url, className, face) {
  const box = make("span", className);
  if (url) {
    const image = make("img");
    Object.assign(image, { src: url, alt: "" });
    box.append(image);
  } else if (face) {
    box.classList.add(`${className}--face`);
    box.setAttribute("aria-hidden", "true");
    box.append(drawFace(face, 320));
  } else {
    box.classList.add(`${className}--text`);
    box.setAttribute("aria-hidden", "true");
    box.textContent = [...story.name][0];
  }
  return box;
}

async function showPeople(me) {
  const root = $("[data-people]");
  if (!root) return;
  const status = $("[data-people-status]", root);
  if (me?.status !== "approved") {
    status.textContent = needLogin(me);
    return;
  }
  let all = [];
  let missing = "";
  try {
    all = await run(
      db.from("stories").select("id,owner,name,role,intro,portrait,published,hidden").order("id", { ascending: false }),
    );
  } catch (error) {
    // 资料库还没有更新时，角色照样先摆出来。
    missing = explain(error);
  }
  const mine = all.find((story) => story.owner === me.id);
  const tools = $("[data-people-tools]", root);
  const write = make("a", "button", mine ? "改我的自传" : "写我的自传");
  write.href = link("/account/#my-story");
  tools.append(write);
  if (me.is_admin) {
    const forOther = make("a", "text-button", "代写一篇");
    forOther.href = link("/people/story/?new=1");
    tools.append(forOther, button("改角色", editRoles));
  }
  // 自己的草稿在“我的账号”里；管理员在这里还看得到代写的草稿和收起来的。
  const shown = all.filter((story) => (story.published && !story.hidden) || (me.is_admin && (story.published || !story.owner)));
  const [urls, awards] = await Promise.all([sign(shown.map((story) => story.portrait).filter(Boolean)), loadAwards()]);
  const inList = (card) => {
    const item = make("li");
    item.append(card);
    return item;
  };
  // 没有照片时用的卡通头像，一个称呼一个。
  let faces = new Map();
  // 还没有人写的角色：管理员点进去就能代写。
  function emptyCard(role) {
    const card = make(me.is_admin ? "a" : "div", "person-card person-card--empty");
    if (me.is_admin) card.href = link(`/people/story/?new=1&role=${encodeURIComponent(role)}`);
    card.append(
      // 用最后一个字，“外公”和“外婆”才分得出来。
      storyPicture({ name: [...role].at(-1) }, "", "person-card__photo", faces.get(role)),
      make("strong", "", role),
      make("span", "person-card__intro", me.is_admin ? "还没有写，点进去写" : "还没有写"),
    );
    return inList(card);
  }
  function storyCard(story) {
    const card = make("a", "person-card");
    card.href = storyLink(story.id);
    card.append(storyPicture(story, urls.get(story.portrait), "person-card__photo", faces.get(story.role)), make("strong", "", story.name));
    if (story.role && story.role !== story.name) card.append(make("span", "person-card__role", story.role));
    if (story.owner) {
      const marks = make("span", "person-card__marks");
      marks.append(...awardMarks(awardsOf(awards, { member: story.owner })));
      if (marks.childElementCount) card.append(marks);
    }
    if (story.intro) card.append(make("span", "person-card__intro", story.intro));
    if (story.hidden) card.append(make("span", "person-card__mark", "收起来了"));
    else if (!story.published) card.append(make("span", "person-card__mark", "草稿"));
    return inList(card);
  }
  // 角色照先后排在前面，写好的换成那个人；其他人排在后面，新的在前。
  const splitRoles = (text) => [...new Set(text.split(/[\s,，、]+/).filter(Boolean))];
  const rolesNow = () => changedWords.get("people.roles") ?? root.dataset.peopleRoles;
  function draw() {
    const roles = splitRoles(rolesNow());
    const used = new Set();
    faces = new Map([...roles, ...shown.map((story) => story.role)].filter(Boolean).map((role) => [role, faceForRole(role, used)]));
    const cards = roles.flatMap((role) => {
      const found = shown.filter((story) => story.role === role);
      return found.length ? found.map(storyCard) : [emptyCard(role)];
    });
    cards.push(...shown.filter((story) => !roles.includes(story.role)).map(storyCard));
    $("[data-people-list]", root).replaceChildren(...cards);
    status.textContent = missing || (cards.length ? "" : "还没有人写自传。");
  }
  function editRoles() {
    openEditor({
      text: splitRoles(rolesNow()).join("\n"),
      hint: "一行一个，照这个先后排。拿掉角色不会删掉已经写好的自传。",
      ready: wordsReady,
      async save(text) {
        const roles = splitRoles(text);
        if (roles.some((role) => role.length > 20)) throw stop("每个称呼最多 20 个字。");
        await run(db.from("words").upsert({ key: "people.roles", body: roles.join("\n") }));
        changedWords.set("people.roles", roles.join("\n"));
        draw();
      },
    });
  }
  draw();
}

async function showStory(me) {
  const root = $("[data-story-page]");
  if (!root) return;
  const status = $("[data-story-status]", root);
  const show = $("[data-story-show]", root);
  const write = $("[data-story-write]", root);
  const tools = $("[data-story-tools]", root);
  if (me?.status !== "approved") {
    status.textContent = needLogin(me);
    return;
  }
  const query = new URLSearchParams(location.search);
  const id = query.get("id");

  const startWriting = (story) => {
    show.hidden = true;
    write.hidden = false;
    tools.replaceChildren();
    status.textContent = "";
    return storyForm($("[data-story-form]", write), {
      owner: null,
      story,
      name: "",
      role: (query.get("role") ?? "").slice(0, 20),
      // 代写存好以后，网址换成这一篇的，重新整理也还在。
      changed: (saved) => history.replaceState(history.state, "", saved ? storyLink(saved.id) : link("/people/story/?new=1")),
    });
  };
  if (query.has("new") && me.is_admin) {
    await startWriting(null);
    return;
  }

  const story = /^\d+$/.test(id ?? "")
    ? await run(db.from("stories").select(STORY_FIELDS).eq("id", id).maybeSingle())
    : null;
  if (!story) {
    status.textContent = "找不到这一篇，可能收回了或删掉了。";
    return;
  }
  const mine = story.owner === me.id;
  document.title = document.title.replace(/^.* — /, `${story.name} — `);

  function drawTools() {
    status.textContent = story.published && !story.hidden ? "" : storyState(story);
    const list = [];
    if (mine) {
      const edit = make("a", "text-button", "编辑");
      edit.href = link("/account/#my-story");
      list.push(edit);
    } else if (me.is_admin && !story.owner) {
      list.push(button("编辑", () => startWriting(story).catch((error) => (status.textContent = explain(error)))));
    }
    if (me.is_admin && !mine && story.published) {
      const label = story.hidden ? "放出来" : "收起来";
      const question = story.hidden ? "家人会看得到，确定？" : "家人会看不到，确定？";
      list.push(
        carefulButton(label, question, async () => {
          try {
            await run(db.rpc("hide_story", { story: story.id, hide: !story.hidden }));
            story.hidden = !story.hidden;
            drawTools();
          } catch (error) {
            status.textContent = explain(error);
          }
        }),
      );
    }
    tools.replaceChildren(...list);
  }
  drawTools();

  const [urls, people, talk] = await Promise.all([
    sign([story.portrait, ...story.photos].filter(Boolean)),
    family(),
    loadTalk([storyTalk(story.id)]),
  ]);
  const photoButton = (path, label) => {
    const open = make("button");
    open.type = "button";
    Object.assign(open.dataset, { lightboxTrigger: "", lightboxSrc: urls.get(path) || "", lightboxAlt: label });
    const image = make("img");
    Object.assign(image, { src: urls.get(path) || "", alt: label });
    open.append(image);
    return open;
  };
  const head = $("[data-story-head]", root);
  const words = make("div", "story-head__words");
  words.append(make("h1", "", story.name));
  if (story.role && story.role !== story.name) words.append(make("p", "story-head__role", story.role));
  if (story.intro) words.append(make("p", "story-head__intro", story.intro));
  if (story.owner) {
    const open = make("a", "underlined-link", "看个人页");
    open.href = profileLink({ member: story.owner });
    words.append(open);
  }
  if (!story.owner) words.append(make("p", "story-head__writer", `由${personOf(people, story.writer).nickname}代写`));
  head.classList.toggle("story-head--plain", !story.portrait);
  head.replaceChildren(...(story.portrait ? [photoButton(story.portrait, `${story.name}的特写`)] : []), words);
  // 空一行就是新的一段。
  $("[data-story-body]", root).replaceChildren(
    ...story.body.split(/\n\s*\n/).filter((part) => part.trim()).map((part) => make("p", "", part.trim())),
  );
  const photos = $("[data-story-photos]", root);
  photos.hidden = !story.photos.length;
  photos.replaceChildren(...story.photos.map((path, index) => photoButton(path, `${story.name}的生活照 ${index + 1}`)));
  const place = $("[data-story-talk]", root);
  place.className = "talk";
  place.dataset.talk = storyTalk(story.id);
  show.hidden = false;
  renderTalk(place, talk, me, true);
}
