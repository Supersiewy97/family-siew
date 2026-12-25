// 管理员在网页上改文字。网页里写好的是原文；改过的存在资料库，打开时换上。
// 页面上的 data-words 是这段文字的名字。
//   data-words-only：只显示，不放编辑按钮（例如整张卡片都是连结的标题）。
//   data-words-into：文字放进 dataset，不直接显示。
const WORDS_LIMIT = 5000;
const originals = new WeakMap();
let changedWords = new Map();
let wordsReady = false;

async function loadWords(me) {
  if (me?.status !== "approved") return;
  try {
    const rows = await run(db.from("words").select("key,body"));
    changedWords = new Map(rows.map((row) => [row.key, row.body]));
    wordsReady = true;
  } catch {
    // 资料库还没有更新或读不到时，照样显示原文。
  }
}

function drawWords(element, me) {
  const { words: key, wordsInto: into } = element.dataset;
  if (!originals.has(element)) originals.set(element, into ? element.dataset[into] : element.textContent);
  const text = changedWords.get(key) ?? originals.get(element);
  if (into) {
    element.dataset[into] = text;
    return;
  }
  const editable = me.is_admin && !("wordsOnly" in element.dataset);
  element.textContent = text;
  element.classList.toggle("words--empty", editable && !text);
  const row = element.closest("[data-words-row]");
  element.hidden = !text && !editable;
  if (row) row.hidden = element.hidden;
  if (!editable) return;
  const edit = button("", () => editWords(element, me), "pencil");
  edit.setAttribute("aria-label", text ? `编辑：${text.slice(0, 12)}` : "写上文字");
  edit.title = "编辑";
  element.append(edit);
}

function showWords(me, root = document) {
  if (me?.status !== "approved") return;
  for (const element of root.querySelectorAll("[data-words]")) drawWords(element, me);
}

function editWords(element, me) {
  const key = element.dataset.words;
  const redraw = () => {
    for (const each of document.querySelectorAll("[data-words]")) if (each.dataset.words === key) drawWords(each, me);
    $(".pencil", element)?.focus();
  };
  openEditor({
    text: changedWords.get(key) ?? originals.get(element),
    hint: "空着保存，家人就看不到这一段。",
    ready: wordsReady,
    async save(body) {
      await run(db.from("words").upsert({ key, body }));
      changedWords.set(key, body);
      redraw();
    },
    reset: changedWords.has(key)
      ? async () => {
          await run(db.from("words").delete().eq("key", key));
          changedWords.delete(key);
          redraw();
        }
      : null,
  });
}

// 编辑文字的对话框，论坛的帖子也用这一个。
function openEditor({ text, hint = "", ready = true, save, reset }) {
  const dialog = make("dialog", "sheet sheet--words");
  const form = make("form", "form");
  form.method = "post";
  const title = make("h2", "", "编辑文字");
  title.id = "editor-title";
  dialog.setAttribute("aria-labelledby", title.id);
  const field = make("textarea");
  Object.assign(field, { name: "body", value: text, maxLength: WORDS_LIMIT });
  field.setAttribute("aria-labelledby", title.id);
  field.rows = text.length > 120 || text.includes("\n") ? 10 : 3;
  const actions = make("div", "form__actions");
  const submit = make("button", "button", "保存");
  submit.type = "submit";
  actions.append(submit, button("取消", () => dialog.close()));
  const status = make("p", "", ready ? "" : MESSAGES.PGRST205);
  status.dataset.formStatus = "";
  status.setAttribute("role", "status");
  if (reset) {
    actions.append(
      carefulButton("恢复原文", "确定恢复？", async () => {
        try {
          await reset();
          dialog.close();
        } catch (error) {
          status.textContent = error.shown || explain(error);
        }
      }),
    );
  }
  form.append(title, field, ...(hint ? [make("small", "", hint)] : []), actions, status);
  onSubmit(form, async ({ body }) => {
    // 表格会把换行变成 \r\n，存之前换回来。
    await save(body.replaceAll("\r\n", "\n").trim());
    playSound("done");
    dialog.close();
  });
  dialog.addEventListener("close", () => dialog.remove());
  dialog.append(form);
  document.body.append(dialog);
  dialog.showModal();
  field.focus();
}
