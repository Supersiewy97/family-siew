// 注册、登录、账号、管理和登录后才能看的页面。论坛、留言和家谱在 talk.js，相簿在 albums.js，日历在 calendar.js，自传在 stories.js。
// 这里只管画面；谁能看、谁能写由 supabase/ 里的规则决定。
const page = document.documentElement.dataset;
const db = page.backendUrl
  ? supabase.createClient(page.backendUrl, page.backendKey)
  : null;
const link = (path) => `${page.root}${path}`;
const $ = (selector, parent = document) => parent.querySelector(selector);

const NOT_CONNECTED = "账号功能还没有接通。";
const OFFLINE = "连不上，等一下再试。";
const MESSAGES = {
  invalid_credentials: "Email 或密码不对。忘记密码就找管理员换一个新的。",
  user_already_exists: "这个 email 已经注册过，直接登录就行。",
  email_exists: "这个 email 已经注册过，直接登录就行。",
  weak_password: "这个密码太容易猜，换一个长一点的。",
  same_password: "新密码和现在的一样，换一个不同的。",
  email_address_invalid: "这个 email 不能用，检查有没有打错。",
  email_not_confirmed: "这个账号还没有启用，告诉管理员。",
  over_request_rate_limit: "试太多次了，过几分钟再试。",
  signup_disabled: "现在不开放注册。",
  // 网页比资料库新：还没有运行 supabase/ 里新的规则。
  42703: "资料库还没有更新，这个功能还不能用。",
  PGRST202: "资料库还没有更新，这个功能还不能用。",
  PGRST205: "资料库还没有更新，这个功能还不能用。",
};
const explain = (error) => MESSAGES[error?.code] || OFFLINE;

function make(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function button(text, onClick, className = "text-button") {
  const element = make("button", className, text);
  element.type = "button";
  element.addEventListener("click", onClick);
  return element;
}

// 不能随手按错的动作：第一次按只是询问，再按一次才做。
function carefulButton(text, question, action) {
  let armed = false;
  let timer;
  const element = button(text, () => {
    if (armed) {
      clearTimeout(timer);
      armed = false;
      element.textContent = text;
      action();
      return;
    }
    armed = true;
    element.textContent = question;
    timer = setTimeout(() => {
      armed = false;
      element.textContent = text;
    }, 5000);
  });
  return element;
}

function onSubmit(form, work) {
  if (!form) return;
  const status = $("[data-form-status]", form);
  const submit = $("[type=submit]", form);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    if (!db) {
      status.textContent = NOT_CONNECTED;
      return;
    }
    submit.disabled = true;
    status.textContent = "";
    try {
      const done = await work(Object.fromEntries(new FormData(form)));
      status.textContent = done || "";
      if (done) playSound("done");
    } catch (error) {
      status.textContent = error.shown || explain(error);
    } finally {
      submit.disabled = false;
    }
  });
}

const stop = (message) => Object.assign(new Error(message), { shown: message });

async function run(request) {
  const { data, error } = await request;
  if (error) throw error;
  return data;
}

// 私人照片的网址，两小时后失效。
async function sign(paths) {
  const wanted = [...new Set(paths)];
  if (!wanted.length) return new Map();
  const signed = await run(db.storage.from("family").createSignedUrls(wanted, 7200));
  return new Map(signed.filter((item) => item.signedUrl).map((item) => [item.path, item.signedUrl]));
}

// 没有放头像的人，用名字的第一个字。
function avatar(person) {
  const circle = make("span", "avatar");
  circle.setAttribute("aria-hidden", "true");
  if (person.url) {
    const image = make("img");
    image.src = person.url;
    image.alt = "";
    circle.append(image);
  } else {
    circle.textContent = [...person.nickname][0].toUpperCase();
  }
  return circle;
}

function needLogin(me) {
  if (!db) return NOT_CONNECTED;
  if (!me) return "家人登录后才能看。";
  return me.status === "pending" ? "等管理员批准后就能看。" : "这个账号现在不能使用。";
}

function showEntry(me) {
  const entry = $("[data-login-entry]");
  entry.className = "site-me";
  entry.href = link("/account/");
  entry.setAttribute("aria-label", `我的账号：${me.nickname}`);
  entry.replaceChildren(avatar(me), make("span", "", me.nickname));
  $("[data-logout]").hidden = false;
}

$("[data-logout]").addEventListener("click", async () => {
  const { error } = await db.auth.signOut({ scope: "local" });
  // 断网时也要退得出去：直接清掉这台设备上的登录。
  if (error) forgetLogin();
  // 连外面那一页一起换掉，登录时的画面才不会留在下面。
  (musicHost ? window.parent : window).location.replace(link("/login/"));
});

async function loadMe() {
  if (!db) return null;
  const { session } = await run(db.auth.getSession());
  if (!session) return null;
  const profile = await run(
    db.from("profiles").select("id,nickname,status,is_admin,avatar").eq("id", session.user.id).maybeSingle(),
  );
  if (!profile) {
    // 账号已经被删掉，这台设备上的登录也没用了。
    await db.auth.signOut({ scope: "local" });
    return null;
  }
  if (profile.avatar) profile.url = (await sign([profile.avatar])).get(profile.avatar);
  return profile;
}

onSubmit($("[data-login-form]"), async ({ email, password }) => {
  await run(db.auth.signInWithPassword({ email: email.trim(), password }));
  const me = await loadMe();
  await walkIn(link(me?.status === "approved" ? "/" : "/account/"));
});

onSubmit($("[data-join-form]"), async ({ email, password, nickname, relation }) => {
  if (!nickname.trim() || !relation.trim()) throw stop("昵称和“你是谁家的”都要填。");
  const { session } = await run(
    db.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { nickname: nickname.trim(), relation: relation.trim() } },
    }),
  );
  if (!session) throw stop("注册收到了，但账号还不能登录。告诉管理员。");
  location.assign(link("/account/"));
});

function showAccount(me) {
  const root = $("[data-account]");
  if (!root) return;
  const status = $("[data-account-status]", root);
  if (!me) {
    location.replace(link("/login/"));
    return;
  }
  status.textContent = {
    pending: `${me.nickname}，注册好了，等管理员批准。批准后这里会改变，不会另外寄信。`,
    approved: `${me.nickname}，欢迎回家。`,
    blocked: "这个账号现在不能使用。有问题就直接找管理员。",
  }[me.status];
  $("[data-account-body]", root).hidden = false;
  $("[data-account-admin]", root).hidden = !(me.is_admin && me.status === "approved");

  const nicknameForm = $("[data-nickname-form]", root);
  nicknameForm.hidden = me.status !== "approved";
  nicknameForm.elements.nickname.value = me.nickname;
  onSubmit(nicknameForm, async ({ nickname }) => {
    const name = nickname.trim();
    if (!name) throw stop("昵称不能空着。");
    const saved = await run(
      db.from("profiles").update({ nickname: name }).eq("id", me.id).select("nickname"),
    );
    if (saved.length !== 1) throw stop("昵称没有保存。");
    me.nickname = name;
    status.textContent = `${name}，欢迎回家。`;
    showEntry(me);
    showAvatar();
    return "昵称保存好了。";
  });

  const avatarForm = $("[data-avatar-form]", root);
  const openAvatar = $("[data-avatar-open]", root);
  $("[data-account-face]", root).hidden = me.status !== "approved";
  const toggleAvatar = (open) => {
    avatarForm.hidden = !open;
    openAvatar.setAttribute("aria-expanded", open);
    openAvatar.textContent = open ? "先不换" : "换头像";
  };
  openAvatar.addEventListener("click", () => toggleAvatar(avatarForm.hidden));
  const removeAvatar = $("[data-avatar-remove]", root);
  function showAvatar() {
    $("[data-avatar-now]", root).replaceChildren(avatar(me));
    removeAvatar.hidden = !me.avatar;
  }
  async function saveAvatar(path) {
    const old = me.avatar;
    const saved = await run(db.from("profiles").update({ avatar: path }).eq("id", me.id).select("avatar"));
    if (saved.length !== 1) throw stop("头像没有保存。");
    me.avatar = path;
    me.url = path ? (await sign([path])).get(path) : undefined;
    showEntry(me);
    showAvatar();
    if (old) await db.storage.from("family").remove([old]);
  }
  showAvatar();
  const crop = avatarCrop(avatarForm);
  onSubmit(avatarForm, async () => {
    const path = await putPhoto(`avatars/${me.id}`, await crop.blob());
    try {
      await saveAvatar(path);
    } catch (error) {
      if (me.avatar !== path) await db.storage.from("family").remove([path]);
      throw error;
    }
    crop.clear();
    toggleAvatar(false);
    status.textContent = "头像换好了。";
    return "头像换好了。";
  });
  removeAvatar.addEventListener("click", async () => {
    const note = $("[data-form-status]", avatarForm);
    try {
      await saveAvatar(null);
      note.textContent = "现在用名字的第一个字。";
    } catch (error) {
      note.textContent = error.shown || explain(error);
    }
  });

  const passwordForm = $("[data-password-form]", root);
  onSubmit(passwordForm, async ({ password }) => {
    await run(db.auth.updateUser({ password }));
    passwordForm.reset();
    return "密码换好了，下次用新的登录。";
  });
}

const STATUS_NAMES = { pending: "等待批准", approved: "已批准", blocked: "已停用" };

function temporaryPassword() {
  // 去掉容易看错的 0 O 1 l I，方便念给家人听。共 32 个字，取余数才平均。
  const letters = "abcdefghjkmnpqrstuvwxyz23456789A";
  return [...crypto.getRandomValues(new Uint8Array(12))].map((n) => letters[n % 32]).join("");
}

async function showMembers(me) {
  const root = $("[data-members]");
  if (!root) return;
  const status = $("[data-members-status]", root);
  const list = $("[data-members-list]", root);
  if (!me) {
    location.replace(link("/login/"));
    return;
  }
  if (!me.is_admin || me.status !== "approved") {
    status.textContent = "只有管理员能看这一页。";
    return;
  }

  let awards = null;
  async function act(work) {
    try {
      await work();
    } catch (error) {
      status.textContent = explain(error);
    }
  }

  async function refresh() {
    const members = await run(db.rpc("list_members"));
    const waiting = members.filter((member) => member.status === "pending").length;
    status.textContent = waiting ? `${waiting} 个人等你批准。` : "没有人在等批准。";
    awards = await loadAwards();
    list.replaceChildren(...members.map(row));
  }

  function row(member) {
    const item = make("li", "member");
    const text = make("div", "member__text");
    const mine = awardsOf(awards, { member: member.id });
    const name = make("p", "member__name");
    name.append(make("strong", "", member.nickname), ...awardMarks(mine));
    if (member.status === "approved") {
      const open = make("a", "", member.nickname);
      open.href = profileLink({ member: member.id });
      name.firstChild.replaceChildren(open);
    }
    text.append(
      name,
      make("span", "", member.relation || "没有写是谁家的"),
      make("span", "", member.email),
      ...(mine.seat ? [make("span", "", `家谱里是“${seatName(mine.seat, mine.spouse)}”`)] : []),
    );
    const actions = make("div", "member__actions");
    actions.append(make("span", "member__status", member.is_admin ? "管理员" : STATUS_NAMES[member.status]));
    const change = (newStatus) => () =>
      act(async () => {
        await run(db.rpc("set_member_status", { member: member.id, new_status: newStatus }));
        await refresh();
      });
    if (member.status === "approved") {
      actions.append(button("封号和标签", () => openAwards({ member: member.id }, member.nickname, refresh)));
    }
    if (!member.is_admin) {
      if (member.status !== "approved") actions.append(button(member.status === "pending" ? "批准" : "恢复", change("approved")));
      if (member.status !== "blocked") {
        const label = member.status === "pending" ? "拒绝" : "停用";
        actions.append(carefulButton(label, `确定${label}？`, change("blocked")));
      }
      actions.append(
        carefulButton("换密码", "确定换密码？", () =>
          act(async () => {
            const password = temporaryPassword();
            await run(db.rpc("reset_member_password", { member: member.id, new_password: password }));
            $(".member__password", item)?.remove();
            const note = make("p", "member__password", "新密码（只显示这一次）：");
            note.append(make("code", "", password));
            item.append(note);
          }),
        ),
      );
    }
    item.append(text, actions);
    return item;
  }

  await refresh();
}

// 要登录的页面：公开网页里只有入口，内容和照片从私人存储拿。
async function openGate(me) {
  const gate = $("[data-gate]");
  if (!gate) return true;
  const status = $("[data-gate-status]", gate);
  if (me?.status !== "approved") {
    status.textContent = needLogin(me);
    $("[data-gate-actions]", gate).hidden = !db || Boolean(me);
    return false;
  }

  status.textContent = "正在打开……";
  const box = db.storage.from("family");
  const { data: file, error } = await box.download(`pages/${gate.dataset.gate}`);
  if (error) {
    status.textContent = "这一页打不开。可能还没有上传，或者网络断了。";
    return false;
  }
  // DOMParser 不会载入照片，所以可以先换好网址再放进页面。
  const content = new DOMParser().parseFromString(await file.text(), "text/html");
  const marker = /\/private-photos\/([A-Za-z0-9_-]+\.webp)/g;
  const places = [];
  for (const element of content.querySelectorAll("[src], [srcset], [data-lightbox-src]")) {
    for (const name of ["src", "srcset", "data-lightbox-src"]) {
      const value = element.getAttribute(name);
      if (value?.includes("/private-photos/")) places.push([element, name, value]);
    }
  }
  const names = [...new Set(places.flatMap(([, , value]) => [...value.matchAll(marker)].map((m) => m[1])))];
  if (names.length) {
    const urls = await sign(names.map((name) => `photos/${name}`));
    for (const [element, name, value] of places) {
      element.setAttribute(name, value.replace(marker, (_, photo) => urls.get(`photos/${photo}`) || ""));
    }
  }
  document.title = content.title;
  $("#main").replaceChildren(...content.body.childNodes);
  startPage();
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  return true;
}

(async () => {
  try {
    const me = await loadMe();
    if (me) {
      showEntry(me);
    }
    const words = loadWords(me);
    if (!db) {
      for (const status of document.querySelectorAll("[data-account-status], [data-members-status]")) {
        status.textContent = NOT_CONNECTED;
      }
    } else {
      showAccount(me);
      await showMembers(me);
      await showInbox(me);
    }
    const opened = await openGate(me);
    await words;
    showWords(me);
    if (opened) {
      await showAlbums(me);
      await Promise.all([showTalks(me), showFeed(me), showHome(me), showTree(me), showCalendar(me), showPeople(me), showStory(me), showMyStory(me), showMyAwards(me), showAwardNews(me), showProfile(me)]);
      openFeedback();
      await greetAwards(me);
    }
  } catch (error) {
    for (const status of document.querySelectorAll(
      "[data-account-status], [data-members-status], [data-gate-status], [data-feed-status], [data-home-status], [data-tree-status], [data-calendar-status], [data-people-status], [data-story-status], [data-profile-status]",
    )) {
      status.textContent = explain(error);
    }
  }
})();
