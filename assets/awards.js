// 标签、封号和个人页。谁能赐封、谁能解锁由 supabase/awards.sql 和 honors-many.sql 决定，这里只管画面。
// 照先后排。管理员贴的全部显示；自动解锁的显示一个，没有自己选就用排在最前面的。
const BADGES = [
  ["爷爷", "长辈", "儿子有了孩子", "男"],
  ["奶奶", "长辈", "儿子有了孩子", "女"],
  ["外公", "长辈", "女儿有了孩子", "男"],
  ["外婆", "长辈", "女儿有了孩子", "女"],
  ["爸爸", "长辈", "有了孩子", "男"],
  ["妈妈", "长辈", "有了孩子", "女"],
  ["伯伯", "长辈", "由管理员贴上", "男"],
  ["叔叔", "长辈", "由管理员贴上", "男"],
  ["姑姑", "长辈", "兄弟有了孩子", "女"],
  ["舅舅", "长辈", "姐妹有了孩子", "男"],
  ["阿姨", "长辈", "姐妹有了孩子", "女"],
  ["四代同堂", "长辈", "有了曾孙辈"],
  ["成家", "家人", "家谱里有配偶"],
  ["孙子", "家人", "爸爸的爸妈在家谱里", "男"],
  ["孙女", "家人", "爸爸的爸妈在家谱里", "女"],
  ["外孙", "家人", "妈妈的爸妈在家谱里", "男"],
  ["外孙女", "家人", "妈妈的爸妈在家谱里", "女"],
  ["儿子", "家人", "爸妈在家谱里", "男"],
  ["女儿", "家人", "爸妈在家谱里", "女"],
  ["执笔人", "活动", "发布自己的自传"],
  ["话匣子", "活动", "写了 20 则留言"],
  ["捧场王", "活动", "点了 30 个 emoji"],
  ["第一声", "活动", "写下第一则留言"],
].map(([name, group, how, gender]) => ({ name, group, how, gender }));

const PEOPLE_FIELDS = "id,name,gender,spouse,spouse_gender,parent_id,position,avatar,spouse_avatar,photos";
const byPosition = (table) => table.order("position", { ascending: true }).order("id", { ascending: true });

let awardsLoad;
// 标签、封号、配对和家谱。每次打开页面只查一次，改过以后重查。
function loadAwards() {
  awardsLoad ??= (async () => {
    try {
      const [badges, honors, people, profiles] = await Promise.all([
        run(db.from("badges").select("id,member,person,spouse,badge,given,created_at")),
        run(db.from("honors").select("id,member,person,spouse,title,reason,created_at")),
        run(byPosition(db.from("people").select(`${PEOPLE_FIELDS},account,spouse_account`))),
        run(db.from("profiles").select("id,badge").eq("status", "approved")),
      ]);
      return { badges, honors, people, chosen: new Map(profiles.map((profile) => [profile.id, profile.badge])) };
    } catch (error) {
      // 资料库还没有更新时，其他功能照常。
      if (!["42703", "PGRST205", "42P01"].includes(error.code)) throw error;
      const people = await run(byPosition(db.from("people").select(PEOPLE_FIELDS)));
      return { badges: [], honors: [], people, chosen: new Map(), old: true };
    }
  })();
  return awardsLoad;
}

function forgetAwards() {
  awardsLoad = undefined;
  familyList = undefined;
}

const seatName = (person, spouse) => (spouse ? person.spouse : person.name);
const seatGender = (person, spouse) => (spouse ? person.spouse_gender : person.gender);

// 账号和配对的家谱位置算同一个人，给一边就补上另一边。
function wholePerson(data, { member = null, person = null, spouse = false }) {
  let seat = data.people.find((other) => other.id === person) ?? null;
  if (seat) {
    member = (spouse ? seat.spouse_account : seat.account) ?? null;
  } else if (member) {
    seat = data.people.find((other) => other.account === member || other.spouse_account === member) ?? null;
    spouse = Boolean(seat && seat.spouse_account === member);
  }
  return { member, seat, spouse };
}

function awardsOf(data, who) {
  const { member, seat, spouse } = wholePerson(data, who);
  const mine = (row) =>
    (member && row.member === member) || (seat && row.person === seat.id && row.spouse === spouse);
  const badges = data.badges.filter(mine);
  const names = new Set(badges.map((row) => row.badge));
  const given = new Set(badges.filter((row) => row.given).map((row) => row.badge));
  const chosen = member ? data.chosen.get(member) : null;
  const picked = chosen === "" ? null : names.has(chosen) ? chosen : BADGES.find((badge) => names.has(badge.name))?.name;
  const shown = BADGES.map((badge) => badge.name).filter((name) => given.has(name) || name === picked);
  const honors = data.honors.filter(mine).sort((a, b) => a.id - b.id);
  return { member, seat, spouse, badges, names, given, picked, shown, honors };
}

const honorSeal = (title) => make("span", "honor", title);
const badgeTag = (name) => make("span", "badge", name);
// 名字旁边的封号和标签。
function awardMarks({ honors, shown }) {
  return [...honors.map((honor) => honorSeal(honor.title)), ...shown.map(badgeTag)];
}
// 一行一个封号，后面写理由。
function honorLine({ title, reason }) {
  const item = make("li");
  item.append(honorSeal(title), ...(reason ? [make("span", "", reason)] : []));
  return item;
}

function profileLink({ member, seat, person = seat?.id, spouse }) {
  if (member) return link(`/member/?id=${member}`);
  return link(`/member/?person=${person}${spouse ? "&spouse=1" : ""}`);
}

let awardSheet;
// 管理员用的：配对、赐封和贴标签。成员页、家谱和个人页共用。
async function openAwards(who, name, changed) {
  if (!awardSheet) {
    awardSheet = make("dialog", "sheet");
    awardSheet.setAttribute("aria-label", "封号和标签");
    awardSheet.addEventListener("click", (event) => {
      if (event.target === awardSheet) awardSheet.close();
    });
    document.body.append(awardSheet);
  }
  const status = make("p", "sheet__status");
  status.setAttribute("role", "status");
  const body = make("div", "award-sheet");
  let busy = false;

  async function act(work, done) {
    if (busy) return;
    busy = true;
    status.textContent = "";
    try {
      await work();
      forgetAwards();
      await draw();
      await changed();
      status.textContent = done;
      playSound("done");
    } catch (error) {
      status.textContent = error.shown || explain(error);
    } finally {
      busy = false;
    }
  }

  function pairForm(data, mine) {
    const form = make("form", "form");
    const select = make("select");
    select.setAttribute("aria-label", "是家谱里的谁");
    select.append(new Option("还没有配对", ""));
    for (const person of data.people) {
      for (const spouse of person.spouse ? [false, true] : [false]) {
        const taken = spouse ? person.spouse_account : person.account;
        const text = spouse ? `${person.spouse}（${person.name}的配偶）` : person.name;
        const option = new Option(taken && taken !== mine.member ? `${text}，已配对` : text, `${person.id}:${spouse}`);
        option.disabled = Boolean(taken && taken !== mine.member);
        select.append(option);
      }
    }
    select.value = mine.seat ? `${mine.seat.id}:${mine.spouse}` : "";
    const send = make("button", "button", "保存配对");
    send.type = "submit";
    form.append(make("h3", "", "是家谱里的谁"), select, send);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const [seat, spouse] = select.value.split(":");
      act(
        () => run(db.rpc("link_person", { who: who.member, seat: seat ? Number(seat) : null, is_spouse: spouse === "true" })),
        seat ? "配对好了。" : "配对取消了。",
      );
    });
    return form;
  }

  function honorForm(mine, target) {
    const form = make("form", "form");
    const title = make("input");
    Object.assign(title, { name: "title", maxLength: 8, required: true, placeholder: "最多 8 个字", autocomplete: "off" });
    title.setAttribute("aria-label", "封号");
    const reason = make("input");
    Object.assign(reason, { name: "reason", maxLength: 60, placeholder: "理由（可以不写）", autocomplete: "off" });
    reason.setAttribute("aria-label", "理由");
    const send = make("button", "button", "赐封");
    send.type = "submit";
    const row = make("div", "award-sheet__row");
    row.append(send);
    const list = make("ul", "honor-list");
    list.append(
      ...mine.honors.map((honor) => {
        const item = honorLine(honor);
        item.append(
          carefulButton("收回", "确定收回？", () =>
            act(() => run(db.rpc("take_honor", { honor_id: honor.id })), `“${honor.title}”收回了。`),
          ),
        );
        return item;
      }),
    );
    form.append(make("h3", "", "封号"), ...(mine.honors.length ? [list] : []), title, reason, row);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const text = title.value.trim();
      if (!text) {
        status.textContent = "要写封号。";
        return;
      }
      act(
        () => run(db.rpc("give_honor", { ...target, new_title: text, new_reason: reason.value.trim() })),
        `${name}受封为“${text}”。`,
      );
    });
    return form;
  }

  // 按一下贴上；自己贴的再按一下拿掉，自动解锁的拿不掉。
  function badgePicker(mine, target) {
    const part = make("section");
    const chips = make("div", "award-chips");
    for (const badge of BADGES) {
      const rows = mine.badges.filter((row) => row.badge === badge.name);
      const given = rows.filter((row) => row.given);
      const chip = button(badge.name, () =>
        given.length
          ? act(async () => {
              for (const row of given) await run(db.rpc("take_badge", { badge_id: row.id }));
            }, `“${badge.name}”拿掉了。`)
          : act(() => run(db.rpc("give_badge", { ...target, new_badge: badge.name })), `“${badge.name}”贴上了。`),
      "chip");
      chip.setAttribute("aria-pressed", rows.length > 0);
      chip.disabled = rows.length > 0 && !given.length;
      if (chip.disabled) chip.title = "自动解锁的";
      chips.append(chip);
    }
    part.append(make("h3", "", "标签"), make("p", "sheet__hint", "可以贴很多个，都会显示在名字旁边。按一下贴上，再按一下拿掉。暗色的是自动解锁的。"), chips);
    return part;
  }

  async function draw() {
    const data = await loadAwards();
    if (data.old) {
      body.replaceChildren(make("p", "sheet__hint", MESSAGES.PGRST205));
      return;
    }
    const mine = awardsOf(data, who);
    const target = { who: who.member ?? null, seat: who.member ? null : who.person, is_spouse: Boolean(!who.member && who.spouse) };
    body.replaceChildren(
      ...(who.member ? [pairForm(data, mine)] : []),
      honorForm(mine, target),
      badgePicker(mine, target),
    );
  }
  awardSheet.replaceChildren(make("h2", "", name), body, status, button("关闭", () => awardSheet.close()));
  awardSheet.showModal();
  try {
    await draw();
  } catch (error) {
    status.textContent = explain(error);
  }
}

// “我的账号”里的标签：选一个显示，没有解锁的写出怎么得到。
async function showMyAwards(me) {
  const root = $("[data-my-awards]");
  if (!root || me?.status !== "approved") return;
  $("[data-my-profile]").href = profileLink({ member: me.id });
  const status = $("[data-my-awards-status]", root);
  const list = $("[data-my-awards-list]", root);
  root.hidden = false;
  let busy = false;

  async function draw() {
    const data = await loadAwards();
    if (data.old) {
      status.textContent = MESSAGES.PGRST205;
      return;
    }
    const mine = awardsOf(data, { member: me.id });
    const gender = mine.seat && seatGender(mine.seat, mine.spouse);
    const wear = async (name, done) => {
      if (busy) return;
      busy = true;
      try {
        await run(db.rpc("wear_badge", { new_badge: name }));
        forgetAwards();
        await draw();
        status.textContent = done;
        playSound("pick");
      } catch (error) {
        status.textContent = explain(error);
      } finally {
        busy = false;
      }
    };
    const honor = $("[data-my-honor]", root);
    honor.hidden = !mine.honors.length;
    honor.replaceChildren(...mine.honors.map(honorLine));
    $("[data-my-seat]", root).textContent = mine.seat
      ? `你在家谱里是“${seatName(mine.seat, mine.spouse)}”。`
      : "管理员把你和家谱里的人配对后，家人的标签才会解锁。";
    const items = BADGES.filter((badge) => mine.names.has(badge.name) || !gender || !badge.gender || badge.gender === gender);
    items.sort((a, b) => mine.names.has(b.name) - mine.names.has(a.name));
    list.replaceChildren(
      ...items.map((badge) => {
        const item = make("li");
        const chip = button(badge.name, () => wear(badge.name, `名字旁边会显示“${badge.name}”。`), "chip");
        const given = mine.given.has(badge.name);
        chip.disabled = given || !mine.names.has(badge.name);
        chip.setAttribute("aria-pressed", mine.shown.includes(badge.name));
        item.append(chip, make("span", "", given ? "管理员贴的，会一直显示" : badge.how));
        return item;
      }),
    );
    const hide = $("[data-badge-hide]", root);
    hide.hidden = !mine.picked || mine.given.has(mine.picked);
    hide.onclick = () => wear("", "自动解锁的标签不显示了。");
  }
  try {
    await draw();
  } catch (error) {
    status.textContent = explain(error);
  }
}

// 首页的喜讯：两个星期内的封号和新身份，最多五条。
async function showAwardNews(me) {
  const list = $("[data-home-awards]");
  if (!list || me?.status !== "approved") return;
  const [data, accounts] = await Promise.all([loadAwards(), family()]);
  const since = Date.now() - 14 * 86400000;
  const grand = new Set(BADGES.filter((badge) => badge.group === "长辈").map((badge) => badge.name));
  const news = [
    ...data.honors,
    ...data.badges.filter((row) => row.given || row.member || grand.has(row.badge)),
  ].filter((row) => new Date(row.created_at) > since);
  news.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const seen = new Set();
  const items = [];
  for (const row of news) {
    const who = wholePerson(data, row);
    const name = accounts.get(who.member)?.nickname ?? (who.seat && seatName(who.seat, who.spouse));
    const key = `${who.member ?? `${row.person}:${row.spouse}`} ${row.title ?? row.badge}`;
    if (!name || seen.has(key)) continue;
    seen.add(key);
    const person = make("a", "", name);
    person.href = profileLink(who);
    const item = make("li");
    if (row.title) {
      item.append(person, " 受封为 ", honorSeal(row.title));
      if (row.reason) item.append(` ${row.reason}`);
    } else {
      item.append(person, row.member && !row.given ? " 解锁了 " : " 刚刚成为 ", badgeTag(row.badge));
    }
    items.push(item);
    if (items.length === 5) break;
  }
  list.replaceChildren(...items);
  list.hidden = !items.length;
}

// 自己有新的封号或标签时，在页面下面告诉他，配一声小铜铃。
async function greetAwards(me) {
  if (me?.status !== "approved") return;
  const data = await loadAwards();
  if (data.old) return;
  const { awards_seen } = await run(db.from("profiles").select("awards_seen").eq("id", me.id).maybeSingle());
  const fresh = (row) => new Date(row.created_at) > new Date(awards_seen);
  const mine = awardsOf(data, { member: me.id });
  const names = [...new Set(mine.badges.filter(fresh).map((row) => row.badge))];
  const honors = mine.honors.filter(fresh);
  if (!names.length && !honors.length) return;
  await run(db.rpc("see_awards"));
  const box = make("div", "award-notice");
  box.setAttribute("role", "status");
  const text = make("p");
  if (honors.length) text.append("恭喜，你受封为 ", ...honors.flatMap(({ title }) => [honorSeal(title), " "]));
  if (names.length) text.append(honors.length ? "也解锁了 " : "恭喜，你解锁了 ", ...names.flatMap((name) => [badgeTag(name), " "]));
  const open = make("a", "text-button", "去看看");
  open.href = profileLink({ member: me.id });
  box.append(text, open, button("知道了", () => box.remove()));
  document.body.append(box);
  // 浏览器要等人按过一下才肯出声。
  if (navigator.userActivation?.hasBeenActive) playSound("done");
  else document.addEventListener("pointerdown", () => playSound("done"), { once: true });
}

// 个人页：?id= 是账号，?person= 是家谱里的人（&spouse=1 是配偶）。
async function showProfile(me) {
  const root = $("[data-profile]");
  if (!root) return;
  const status = $("[data-profile-status]", root);
  if (me?.status !== "approved") {
    status.textContent = needLogin(me);
    return;
  }
  const query = new URLSearchParams(location.search);
  const who = query.get("person")
    ? { person: Number(query.get("person")), spouse: query.get("spouse") === "1" }
    : { member: query.get("id") ?? me.id };

  async function draw() {
    const [data, accounts] = await Promise.all([loadAwards(), family()]);
    const mine = awardsOf(data, who);
    const { seat, spouse } = mine;
    const account = accounts.get(mine.member);
    const inTree = seat && seatName(seat, spouse);
    if (!account && !inTree) {
      status.textContent = "找不到这个人。";
      return;
    }
    status.textContent = "";
    const name = account?.nickname ?? inTree;
    document.title = document.title.replace(/^.* — /, `${name} — `);

    const parent = seat && !spouse ? data.people.find((other) => other.id === seat.parent_id) : null;
    const both = (person) => (person.spouse ? [[person, false], [person, true]] : [[person, false]]);
    const circles = seat
      ? [
          ["爸妈", parent ? both(parent) : []],
          ["配偶", seat.spouse ? [[seat, !spouse]] : []],
          ["兄弟姐妹", parent ? data.people.filter((other) => other.parent_id === parent.id && other !== seat).map((other) => [other, false]) : []],
          ["孩子", data.people.filter((other) => other.parent_id === seat.id).map((other) => [other, false])],
        ].filter(([, people]) => people.length)
      : [];
    const photos = seat?.photos ?? [];
    const [urls, stories, details] = await Promise.all([
      sign([seat, ...circles.flatMap(([, people]) => people.map(([person]) => person))]
        .filter(Boolean)
        .flatMap((person) => [person.avatar, person.spouse_avatar])
        .concat(photos)
        .filter(Boolean)),
      mine.member
        ? run(db.from("stories").select("id,intro,published,hidden").eq("owner", mine.member)).catch(() => [])
        : [],
      mine.member ? run(db.from("profiles").select("relation").eq("id", mine.member).maybeSingle()) : null,
    ]);

    const face = account?.url || !seat ? avatar({ nickname: name, url: account?.url }) : seatPortrait(data.people, urls, seat, spouse);
    const words = make("div", "profile-head__words");
    words.append(make("h1", "", name));
    const marks = make("p", "profile-head__marks");
    marks.append(...awardMarks(mine));
    if (marks.childElementCount) words.append(marks);
    if (inTree && inTree !== name) words.append(make("p", "", `家谱里的名字：${inTree}`));
    if (details?.relation) words.append(make("p", "", details.relation));
    const tools = make("div", "people-tools");
    if (mine.member === me.id) {
      const edit = make("a", "text-button", "改我的资料");
      edit.href = link("/account/");
      tools.append(edit);
    }
    if (me.is_admin) {
      tools.append(button("封号和标签", () => openAwards(mine.member ? { member: mine.member } : who, name, draw)));
    }
    if (tools.childElementCount) words.append(tools);
    const head = $("[data-profile-head]", root);
    head.replaceChildren(face, words);

    const parts = [];
    const part = (title, ...content) => {
      const section = make("section", "profile-part");
      section.append(make("h2", "", title), ...content);
      parts.push(section);
    };
    if (mine.honors.length) {
      const list = make("ul", "honor-list");
      list.append(...mine.honors.map(honorLine));
      part("封号", list);
    }
    const story = stories.find((one) => one.published && !one.hidden);
    if (story) {
      const read = make("a", "underlined-link", "看自传");
      read.href = storyLink(story.id);
      part("自传", ...(story.intro ? [make("p", "", story.intro)] : []), read);
    }
    const owned = BADGES.filter((badge) => mine.names.has(badge.name));
    if (owned.length) {
      const tags = make("p", "profile-head__marks");
      tags.append(...owned.map((badge) => badgeTag(badge.name)));
      part("标签", tags);
    }
    if (circles.length) {
      const rows = make("dl", "profile-family");
      for (const [title, people] of circles) {
        const place = make("dd");
        for (const [person, side] of people) {
          const open = make("a");
          open.href = profileLink(wholePerson(data, { person: person.id, spouse: side }));
          open.append(seatPortrait(data.people, urls, person, side), make("span", "", seatName(person, side)));
          place.append(open);
        }
        rows.append(make("dt", "", title), place);
      }
      part("家人", rows);
    }
    if (photos.length) {
      const grid = make("div", "sheet__photos");
      grid.dataset.lightboxGroup = "";
      photos.forEach((path, index) => {
        const open = make("button");
        open.type = "button";
        const text = `${name}的照片 ${index + 1}`;
        Object.assign(open.dataset, { lightboxTrigger: "", lightboxSrc: urls.get(path) || "", lightboxAlt: text });
        const image = make("img");
        Object.assign(image, { src: urls.get(path) || "", alt: text, loading: "lazy" });
        open.append(image);
        grid.append(open);
      });
      part("照片", grid);
    }
    $("[data-profile-parts]", root).replaceChildren(...parts);
  }
  await draw();
}
