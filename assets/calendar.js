// 家庭日历：活动、每年重复的生日和纪念日，还有谁在哪一天加入。
const KIND_NAMES = { activity: "活动", birthday: "生日", anniversary: "纪念日" };
const dayName = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", weekday: "long" });
const monthName = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long" });

// 日期一律当作本地的那一天，不受时区影响。
const readDay = (text) => {
  const [year, month, day] = text.split("-").map(Number);
  return new Date(year, month - 1, day);
};

// 2 月 29 日的生日，平年放在 2 月 28 日。
function inYear(date, year) {
  const last = new Date(year, date.getMonth() + 1, 0).getDate();
  return new Date(year, date.getMonth(), Math.min(date.getDate(), last));
}

const repeats = (event) => event.kind === "birthday" || event.kind === "anniversary";

// 这件事在某一年的哪一天；那一年没有就是 null。
function dayIn(event, year) {
  if (!repeats(event)) return event.date.getFullYear() === year ? event.date : null;
  return year >= event.date.getFullYear() ? inYear(event.date, year) : null;
}

function yearsText(event, date) {
  const years = date.getFullYear() - event.date.getFullYear();
  if (!repeats(event) || years < 1) return "";
  return event.kind === "birthday" ? `${years} 岁` : `${years} 周年`;
}

async function showCalendar(me) {
  const root = $("[data-calendar]");
  if (!root) return;
  const status = $("[data-calendar-status]", root);
  if (me?.status !== "approved") {
    status.textContent = needLogin(me);
    return;
  }
  const form = $("[data-event-form]", root);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let shown = new Date(now.getFullYear(), now.getMonth(), 1);
  let events = [];
  let editing = null;

  const inMonth = () =>
    events
      .map((event) => ({ event, date: dayIn(event, shown.getFullYear()) }))
      .filter(({ date }) => date?.getMonth() === shown.getMonth())
      .sort((a, b) => a.date - b.date);

  function showNext() {
    const place = $("[data-next-event]", root);
    const coming = events
      .filter((event) => event.kind !== "joined")
      .flatMap((event) =>
        (repeats(event) ? [today.getFullYear(), today.getFullYear() + 1] : [event.date.getFullYear()]).map((year) => ({
          event,
          date: dayIn(event, year),
        })),
      )
      .filter(({ date }) => date && date >= today)
      .sort((a, b) => a.date - b.date);
    if (!coming.length) {
      place.replaceChildren(make("p", "", "还没有接下来的活动。"));
      return;
    }
    const first = coming.filter(({ date }) => date.getTime() === coming[0].date.getTime());
    const days = Math.round((coming[0].date - today) / 86400000);
    const count = days === 0 ? "就是今天" : days === 1 ? "明天" : `还有 ${days} 天`;
    const day = make("p", "next-event__day", dayName.format(coming[0].date));
    day.append(make("span", "", count));
    place.replaceChildren(make("h2", "", "下一个活动"), day);
    for (const { event, date } of first) {
      const line = make("p", "next-event__title", event.title);
      line.append(make("span", "", [KIND_NAMES[event.kind], yearsText(event, date)].filter(Boolean).join("，")));
      place.append(line);
      if (event.note) place.append(make("p", "next-event__note", event.note));
    }
  }

  function showMonth() {
    const items = inMonth();
    $("[data-month-name]", root).textContent = monthName.format(shown);
    const total = new Date(shown.getFullYear(), shown.getMonth() + 1, 0).getDate();
    const cells = Array.from({ length: shown.getDay() }, () => make("td", "month__blank"));
    for (let number = 1; number <= total; number += 1) {
      const cell = make("td");
      const mark = make("span", "month__number", number);
      const date = new Date(shown.getFullYear(), shown.getMonth(), number);
      if (date.getTime() === today.getTime()) {
        cell.className = "month__today";
        cell.setAttribute("aria-current", "date");
      }
      cell.append(mark);
      for (const { event } of items.filter((item) => item.date.getDate() === number)) {
        const tag = make("span", `month__event month__event--${event.kind}`, event.title);
        tag.title = event.title;
        cell.append(tag);
      }
      cells.push(cell);
    }
    while (cells.length % 7) cells.push(make("td", "month__blank"));
    const rows = [];
    while (cells.length) {
      const row = make("tr");
      row.append(...cells.splice(0, 7));
      rows.push(row);
    }
    $("[data-month-days]", root).replaceChildren(...rows);

    $("#month-list-title", root).textContent = `${shown.getMonth() + 1} 月有什么`;
    $("[data-month-list]", root).replaceChildren(
      ...(items.length ? items.map(agendaItem) : [make("li", "agenda__empty", "这个月还没有安排。")]),
    );
  }

  function agendaItem({ event, date }) {
    const item = make("li", `agenda__item agenda__item--${event.kind}`);
    const text = make("div");
    text.append(
      make("strong", "", event.title),
      make("span", "", [KIND_NAMES[event.kind], yearsText(event, date)].filter(Boolean).join("，")),
    );
    if (event.note) text.append(make("p", "", event.note));
    if (me.is_admin && event.id) text.append(button("改", () => edit(event)));
    item.append(make("span", "agenda__day", `${date.getDate()} 日`), text);
    return item;
  }

  function edit(event) {
    editing = event;
    form.reset();
    $("[data-event-title]", form).textContent = event ? `改“${event.title}”` : "加到日历";
    const actions = $("[data-event-actions]", form);
    actions.replaceChildren();
    $("[data-form-status]", form).textContent = "";
    if (!event) return;
    for (const name of ["kind", "title", "day", "note"]) form.elements[name].value = event[name];
    actions.append(
      button("不改了", () => edit(null)),
      carefulButton("从日历删掉", `确定删掉“${event.title}”？`, async () => {
        try {
          await run(db.from("events").delete().eq("id", event.id));
          await refresh();
        } catch (error) {
          $("[data-form-status]", form).textContent = explain(error);
        }
      }),
    );
    form.scrollIntoView({ block: "nearest" });
    form.elements.title.focus();
  }

  async function refresh() {
    const [saved, people] = await Promise.all([
      run(db.from("events").select("id,kind,title,note,day")),
      run(db.from("profiles").select("nickname,created_at").eq("status", "approved")),
    ]);
    events = [
      ...saved.map((event) => ({ ...event, date: readDay(event.day) })),
      ...people.map((person) => {
        const joined = new Date(person.created_at);
        return {
          kind: "joined",
          title: `${person.nickname}加入`,
          note: "",
          date: new Date(joined.getFullYear(), joined.getMonth(), joined.getDate()),
        };
      }),
    ];
    showNext();
    showMonth();
    edit(null);
  }

  for (const step of root.querySelectorAll("[data-month-step]")) {
    step.addEventListener("click", () => {
      const move = Number(step.dataset.monthStep);
      shown = move
        ? new Date(shown.getFullYear(), shown.getMonth() + move, 1)
        : new Date(today.getFullYear(), today.getMonth(), 1);
      showMonth();
    });
  }

  form.hidden = !me.is_admin;
  onSubmit(form, async ({ kind, title, day, note }) => {
    if (!title.trim()) throw stop("要填名称。");
    const values = { kind, title: title.trim(), day, note: note.trim() };
    const table = db.from("events");
    await run(editing ? table.update(values).eq("id", editing.id) : table.insert(values));
    const date = readDay(day);
    // 生日填的是出生那年，所以跳到今年的那个月。
    shown = new Date(repeats(values) ? Math.max(today.getFullYear(), date.getFullYear()) : date.getFullYear(), date.getMonth(), 1);
    await refresh();
    return `“${values.title}”保存好了。`;
  });

  await refresh();
  $("[data-calendar-body]", root).hidden = false;
}
