// 低像素卡通头像：每个都是 16×16 格，用小方块画成。方块写成 [颜色, 左, 上, 宽, 高]。
const { FACES, FAMILY_FACES } = (() => {
  const ink = "#2b2230";
  const short = (hair) => [[hair, 4, 2, 8, 1], [hair, 3, 3, 10, 2], [hair, 3, 5, 1, 2], [hair, 12, 5, 1, 2]];
  const long = (hair, end) => [
    [hair, 4, 2, 8, 1],
    [hair, 3, 3, 10, 2],
    [hair, 2, 4, 2, end - 4],
    [hair, 12, 4, 2, end - 4],
    [hair, 4, 5, 3, 1],
  ];
  const rim = "#47505c";
  const lens = "#d9f0fa";
  const glasses = [
    [rim, 4, 6, 3, 1],
    [rim, 9, 6, 3, 1],
    [rim, 7, 7, 2, 1],
    [lens, 4, 7, 2, 2],
    [lens, 10, 7, 2, 2],
  ];
  const face = (gender, name, back, shirt, skin, over, behind = []) => ({
    gender,
    name,
    blocks: [
      [back, 0, 0, 16, 16],
      ...behind,
      [shirt, 3, 13, 10, 3],
      [shirt, 2, 14, 12, 2],
      [skin, 6, 11, 4, 3],
      [skin, 4, 4, 8, 7],
      [skin, 5, 11, 6, 1],
      [skin, 3, 7, 1, 2],
      [skin, 12, 7, 1, 2],
      [ink, 6, 7, 1, 2],
      [ink, 9, 7, 1, 2],
      ["#c4574f", 7, 10, 2, 1],
      ...(gender === "女" ? [["#f29a94", 5, 9, 1, 1], ["#f29a94", 10, 9, 1, 1]] : []),
      ...over,
    ],
  });
  const light = "#f8cfa8";
  const tan = "#e3a878";
  const grey = "#d9dde2";
  const white = "#f1f1ec";
  const FACES = [
    face("男", "短发", "#8fc1e8", "#2f5d8a", light, short("#2d2326")),
    face("男", "刺猬头", "#f3cf73", "#c94f3d", tan, [
      ...short("#3a2a22"),
      ...[4, 6, 8, 10].map((left) => ["#3a2a22", left, 1, 1, 1]),
    ]),
    face("男", "戴眼镜", "#a9d5b5", "#3f4a5a", light, [...short("#4a3324"), ["#4a3324", 4, 5, 4, 1], ...glasses]),
    face("男", "戴帽子", "#d9c5ee", "#3d8f6b", tan, [
      ["#2d2326", 3, 5, 1, 2],
      ["#2d2326", 12, 5, 1, 2],
      ["#d8493f", 4, 1, 8, 1],
      ["#d8493f", 3, 2, 10, 2],
      ["#9e2f2a", 3, 4, 12, 1],
    ]),
    face("男", "留胡子", "#f0b49c", "#4d4f7c", light, [
      ...short("#5b3a26"),
      ["#5b3a26", 4, 9, 1, 2],
      ["#5b3a26", 11, 9, 1, 2],
      ["#5b3a26", 6, 9, 4, 1],
      ["#5b3a26", 5, 11, 6, 1],
    ]),
    face("男", "爷爷", "#b9cbd6", "#7a5a43", light, [
      [grey, 3, 4, 1, 3],
      [grey, 12, 4, 1, 3],
      [grey, 6, 9, 4, 1],
      [grey, 6, 5, 1, 1],
      [grey, 9, 5, 1, 1],
    ]),
    face("女", "长发", "#f5b8c4", "#8b4fa0", light, long("#2d2326", 14)),
    face("女", "短发", "#9ed8d2", "#e0703f", light, long("#6b3f28", 10)),
    face("女", "丸子头", "#f3cf73", "#d1567a", tan, [...short("#33241f"), ["#33241f", 6, 0, 4, 2]]),
    face("女", "双马尾", "#c3dcf5", "#e9a13b", light, [...short("#8a4b2a"), ["#8a4b2a", 4, 5, 3, 1]], [
      ["#8a4b2a", 1, 6, 2, 6],
      ["#8a4b2a", 13, 6, 2, 6],
      ["#d8493f", 2, 5, 1, 1],
      ["#d8493f", 13, 5, 1, 1],
    ]),
    face("女", "戴眼镜", "#cfe3a8", "#36728c", light, [...long("#3a2a22", 12), ...glasses]),
    face("女", "奶奶", "#d9c5ee", "#9b4a5f", light, [
      ...short(grey),
      [grey, 6, 0, 4, 2],
      [grey, 2, 4, 1, 3],
      [grey, 13, 4, 1, 3],
      ...glasses,
    ]),
  ];

  // 人物页还没有照片的角色，照辈分配头像：长辈白发、有皱纹，父母有几根白发，晚辈黑发。
  const named = (name) => FACES.find((each) => each.name === name);
  const wrinkles = [["#dba57f", 4, 9, 1, 1], ["#dba57f", 11, 9, 1, 1], ["#dba57f", 6, 5, 4, 1]];
  const FAMILY_FACES = {
    男: [
      [named("爷爷"), face("男", "外公", "#c9b79a", "#3f5a4a", light, [
        [white, 3, 5, 1, 3],
        [white, 12, 5, 1, 3],
        ...wrinkles,
        ...glasses,
        [white, 5, 9, 6, 1],
        [white, 5, 11, 6, 2],
        [white, 6, 13, 4, 1],
      ])],
      [face("男", "爸爸", "#8fb3c9", "#34495e", tan, [
        ...short("#3a3032"),
        ["#3a3032", 4, 5, 2, 1],
        [grey, 3, 5, 1, 2],
        [grey, 12, 5, 1, 2],
        ["#c98e62", 5, 9, 1, 1],
        ["#c98e62", 10, 9, 1, 1],
      ]), FACES[4], FACES[2]],
      [FACES[0], FACES[1], FACES[3]],
    ],
    女: [
      [named("奶奶"), face("女", "外婆", "#e3c3b0", "#4f6f8f", light, [
        ...short(white),
        ...[4, 6, 8, 10].map((left) => [white, left, 1, 2, 1]),
        [white, 2, 4, 1, 5],
        [white, 13, 4, 1, 5],
        [white, 3, 5, 2, 1],
        [white, 11, 5, 2, 1],
        ...wrinkles,
      ])],
      [face("女", "妈妈", "#efc7a0", "#b5475c", light, [
        ...long("#4a2f2a", 11),
        [grey, 9, 3, 1, 1],
        [grey, 10, 4, 1, 1],
        ["#f0b35b", 3, 10, 1, 1],
        ["#f0b35b", 12, 10, 1, 1],
      ]), FACES[7], FACES[10]],
      [FACES[6], FACES[8], FACES[9]],
    ],
    // 性别还没填：发型不长不短，不猜男女。
    没填: [
      [["#c9b79a", "#5a6b4a", light, grey], ["#b9cbd6", "#7a5a43", tan, white], ["#d6c3dd", "#4f6f8f", light, white]],
      [["#8fb3c9", "#34495e", tan, "#5f5a62"], ["#efc7a0", "#5f7f6b", light, "#84705f"], ["#a9d5b5", "#7c4d5f", light, "#6b6468"]],
      [["#f3cf73", "#3d8f6b", light, "#2d2326"], ["#9ed8d2", "#e0703f", tan, "#33241f"], ["#c3dcf5", "#8b4fa0", light, "#6b3f28"]],
    ].map((faces, age) =>
      faces.map(([back, shirt, skin, hair]) =>
        face("", "", back, shirt, skin, [
          ...short(hair),
          [hair, 3, 5, 1, 4],
          [hair, 12, 5, 1, 4],
          [hair, 4, 5, 2, 1],
          ...(age === 0 ? [...wrinkles, ...glasses] : []),
          ...(age === 1 ? [[grey, 3, 5, 1, 3], [grey, 12, 5, 1, 3], [grey, 9, 3, 2, 1], ["#c98e62", 5, 9, 1, 1], ["#c98e62", 10, 9, 1, 1]] : []),
        ]),
      ),
    ),
  };
  return { FACES, FAMILY_FACES };
})();

// 家谱里的人：最上面一代最年长，最下面一代最年轻。照编号挑，每次打开都一样。
function faceForPlace(gender, generation, last, number) {
  const age = Math.min(2, Math.round((generation * 2) / Math.max(2, last)));
  const pool = FAMILY_FACES[gender || "没填"][age];
  return pool[number % pool.length];
}

// 从称呼看出辈分和男女，例如“外婆”是最年长的女性；看不出来就没有。
function faceForRole(role, used = new Set()) {
  const mate = /老[公婆]/.test(role);
  const age = !mate && /[太曾祖爷奶公婆姥]/.test(role) ? 0 : mate || /[爸父爹妈母娘伯叔姑姨舅婶丈]/.test(role) ? 1 : /[哥弟姐姊妹嫂夫儿女孙侄甥婿媳]/.test(role) ? 2 : -1;
  if (age < 0) return null;
  const woman = !/[公爷丈父夫婿]$/.test(role) && /[太奶婆姥妈母娘姑姨婶姐姊妹嫂女媳]/.test(role);
  const pool = FAMILY_FACES[woman ? "女" : "男"][age];
  const picked = pool.find((each) => !used.has(each)) ?? pool[0];
  used.add(picked);
  return picked;
}

function drawFace(face, size) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const pen = canvas.getContext("2d");
  const unit = size / 16;
  for (const [color, left, top, width, height] of face.blocks) {
    pen.fillStyle = color;
    pen.fillRect(left * unit, top * unit, width * unit, height * unit);
  }
  return canvas;
}
