const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("../server/app");
const { newRoom, enter, command, privateView } = require("../server/engine");
async function launch(opts = {}) {
  const app = createApp({ database: ":memory:", devAuth: true, ...opts });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + app.server.address().port;
  return {
    ...app,
    base,
    async close() {
      await new Promise((r) => app.server.close(r));
      app.store.close();
    },
    async boards() {
      const response = await fetch(base + "/api/boards");
      return { status: response.status, data: await response.json() };
    },
  };
}
test("公开板子目录、按需详情和兼容响应分别校验版本，不缓存错误", async () => {
  const app = await launch();
  try {
    const url = app.base + "/api/boards";
    const full = await fetch(url), all = await full.json();
    const summary = await fetch(url + "?view=summary");
    const text = await summary.text(), list = JSON.parse(text);
    assert.equal(summary.headers.get("cache-control"), "public, max-age=300");
    const etag = summary.headers.get("etag");
    assert.ok(etag);
    assert.notEqual(etag, full.headers.get("etag"));
    assert.deepEqual(list.boards, all.boards.map(({ detail, ...row }) => row));
    assert.ok(Buffer.byteLength(text) < Buffer.byteLength(JSON.stringify(all)) / 10);
    const headers = { "If-None-Match": etag };
    const same = await fetch(url + "?view=summary", { headers });
    assert.equal(same.status, 304);
    assert.equal(await same.text(), "");
    for (const board of all.boards) {
      const response = await fetch(url + "?board=" + board.id, { headers });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { boards: [board] });
      assert.notEqual(response.headers.get("etag"), etag);
    }
    const missing = await fetch(url + "?board=__proto__");
    assert.equal(missing.status, 404);
    assert.equal(missing.headers.get("cache-control"), "no-store");
  } finally { await app.close(); }
});
const KINDS = new Set(["lines", "blocks", "roles"]);
function isValidSection(section) {
  return (
    typeof section.title === "string" &&
    section.title.length > 0 &&
    KINDS.has(section.kind) &&
    Array.isArray(section.items) &&
    section.items.length > 0 &&
    section.items.every((item) => {
      if (section.kind === "roles")
        return (
          item &&
          typeof item.name === "string" &&
          item.name.length > 0 &&
          typeof item.text === "string" &&
          item.text.length > 0 &&
          (item.meta === undefined || typeof item.meta === "string")
        );
      return typeof item === "string" && item.length > 0;
    })
  );
}
test("每个可用板子都带符合契约的板子详情，未收录板子为 null", async () => {
  const a = await launch();
  try {
    const { status, data } = await a.boards();
    assert.equal(status, 200);
    assert.ok(Array.isArray(data.boards) && data.boards.length > 0);
    for (const board of data.boards) {
      assert.equal(typeof board.id, "string");
      assert.equal(typeof board.name, "string");
      if (!board.available) {
        assert.equal(board.detail, null);
        continue;
      }
      assert.ok(board.detail, `板子 ${board.id} 缺板子详情`);
      assert.equal(typeof board.detail.summary, "string");
      assert.ok(board.detail.summary.length > 0);
      assert.ok(
        Array.isArray(board.detail.sections) &&
          board.detail.sections.length > 0,
        `板子 ${board.id} 缺章节`,
      );
      for (const section of board.detail.sections)
        assert.ok(isValidSection(section), `板子 ${board.id} 章节不合法`);
      if (board.detail.byCapacity) {
        assert.deepEqual(Object.keys(board.detail.byCapacity).map(Number), board.counts);
        for (const capacity of board.counts) {
          const detail = board.detail.byCapacity[capacity];
          assert.ok(detail.summary.length > 0);
          assert.ok(detail.sections.length > 0);
          for (const section of detail.sections)
            assert.ok(isValidSection(section), `板子 ${board.id}/${capacity} 章节不合法`);
        }
      }
    }
  } finally {
    await a.close();
  }
});
test("板子详情回归：可用板子仍保留角色配置，十二骑士技能卡与猎人规则齐全", async () => {
  const a = await launch();
  try {
    const { data } = await a.boards();
    const available = data.boards.filter((b) => b.available);
    for (const board of available) {
      assert.ok(board.roleConfigurations, `板子 ${board.id} 丢失角色配置`);
      assert.equal(
        Object.keys(board.roleConfigurations).length,
        board.counts.length,
      );
    }
    const knights = data.boards.find((b) => b.id === "knights");
    const roleSections = knights.detail.sections.filter(
      (s) => s.kind === "roles",
    );
    assert.ok(
      roleSections.length >= 4,
      "十二骑士的角色技能未按 A/B 牌堆与阵营分组",
    );
    assert.ok(
      roleSections[0].title.includes("B牌") &&
        roleSections[0].title.includes("好人"),
      "角色技能首组应为 B牌好人",
    );
    assert.ok(
      roleSections[1].title.includes("B牌") &&
        roleSections[1].title.includes("坏人"),
      "角色技能第二组应为 B牌坏人",
    );
    const cards = roleSections.flatMap((s) => s.items);
    assert.ok(cards.length >= 10, "十二骑士技能卡少于 10 张");
    const hunter = cards.find((item) => item.name.includes("猎人"));
    assert.ok(hunter, "十二骑士缺少猎人技能卡");
    assert.ok(hunter.text.includes("自爆"), "猎人卡未说明主动自爆");
    assert.ok(hunter.text.includes("相邻") && hunter.text.includes("预选"), "猎人卡应说明相邻主动枪与预选被动枪");
    assert.ok(cards.some((item) => item.name === "石像鬼"));
    assert.ok(!cards.some((item) => item.name === "红守卫"));
    assert.match(cards.find((item) => item.name === "圣骑士").text, /反伤/);
    const hunters = cards.filter((item) => item.name.includes("猎人"));
    assert.equal(hunters.length, 2, "蓝/红猎人应拆分到各自阵营分组");
    const bGood = roleSections.find(
      (s) => s.title.includes("B牌") && s.title.includes("好人"),
    );
    assert.ok(
      bGood.items.some((item) => item.name === "圣骑士"),
      "圣骑士应归入 B牌好人组",
    );
  } finally {
    await a.close();
  }
});
test("十二骑士10人局开局：A牌去红蓝兰斯洛特为6蓝4红，B牌总数不变，共用骑士技能模式", () => {
  const room = newRoom("654321", "p1", "房主", "knights-10", 10);
  for (let i = 2; i <= 10; i++) enter(room, `p${i}`, `玩家${i}`);
  room.players.forEach((p) =>
    command(room, p.uid, {
      type: "ready",
      stage: room.stage,
      ready: true,
    }),
  );
  command(room, "p1", { type: "start", stage: room.stage, flexible: true });
  assert.equal(room.phase, "tools");
  assert.ok(room.knights, "10人局应进入骑士技能模式");
  assert.equal(room.knights.deck.length, 12, "B牌堆应与12人局一致（12张）");
  assert.equal(room.knights.conversions.length, 7, "转换牌堆不变");
  assert.equal(
    room.knights.players[room.players[0].uid].armor,
    ["merlin", "percival", "morgana"].includes(room.roles[room.players[0].uid]),
  );
  const display = room.players.map((p) => privateView(room, p.uid).role);
  assert.equal(new Set(display).size, 9, "两位忠臣显示名相同，去重后应为 9 种");
  assert.equal(
    display.filter((r) => r === "亚瑟的忠臣").length,
    2,
    "应有两位忠臣",
  );
  assert.ok(!display.includes("蓝兰斯洛特") && !display.includes("红兰斯洛特"), "A牌应无兰斯洛特");
  const roles = new Set(display);
  for (const expected of [
    "梅林",
    "派西维尔",
    "亚瑟的忠臣",
    "蓝刀客·加雷斯",
    "蓝刀客·加赫雷斯",
    "红刀客·奥伯伦",
    "刺客",
    "莫德雷德",
    "莫甘娜",
  ])
    assert.ok(roles.has(expected), `缺少初始身份 ${expected}`);
});
test("/api/boards 提供 knights-10 板子与详情，A牌描述与技能卡均无兰斯洛特", async () => {
  const a = await launch();
  try {
    const { data } = await a.boards();
    const board = data.boards.find((b) => b.id === "knights-10");
    assert.ok(board, "缺少 knights-10 板子");
    assert.equal(board.available, true);
    assert.deepEqual(board.counts, [10]);
    assert.ok(board.roleConfigurations && board.roleConfigurations[10]);
    assert.ok(board.detail, "knights-10 缺板子详情");
    const deck = board.detail.sections
      .find((s) => s.title === "AB 牌堆与身份构成")
      .items.join("");
    assert.ok(deck.startsWith("A 牌 10 张"), "knights-10 A牌应为 10 张");
    assert.ok(deck.includes("无红蓝兰斯洛特"), "A牌描述未说明去掉兰斯洛特");
    const roleSections = board.detail.sections.filter((s) => s.kind === "roles");
    assert.ok(roleSections.length >= 4, "knights-10 角色技能未分组");
    assert.ok(
      roleSections
        .flatMap((s) => s.items)
        .every((i) => !i.name.includes("兰斯洛特")),
      "knights-10 技能卡仍含兰斯洛特",
    );
    assert.ok(!board.detail.sections.some(s => ["组队与表决", "目标与胜负"].includes(s.title)), "复杂板不展示基础规则");
    assert.equal(
      data.boards.find((b) => b.id === "knights").counts[0],
      12,
      "12人骑士板子不受影响",
    );
  } finally {
    await a.close();
  }
});
test("十二骑士11人局开局：A牌去红兰斯洛特为7蓝4红，蓝兰斯洛特对梅林可见，B牌堆不变", () => {
  const room = newRoom("765432", "p1", "房主", "knights-11", 11);
  for (let i = 2; i <= 11; i++) enter(room, `p${i}`, `玩家${i}`);
  room.players.forEach((p) =>
    command(room, p.uid, {
      type: "ready",
      stage: room.stage,
      ready: true,
    }),
  );
  command(room, "p1", { type: "start", stage: room.stage, flexible: true });
  assert.equal(room.phase, "tools");
  assert.ok(room.knights, "11人局应进入骑士技能模式");
  assert.equal(room.knights.deck.length, 12, "B牌堆应与12人局一致（12张）");
  assert.equal(room.knights.conversions.length, 7, "转换牌堆不变");
  const display = room.players.map((p) => privateView(room, p.uid).role);
  assert.equal(new Set(display).size, 10, "两位忠臣显示名相同，去重后应为 10 种");
  assert.equal(
    display.filter((r) => r === "亚瑟的忠臣").length,
    2,
    "应有两位忠臣",
  );
  assert.ok(display.includes("蓝兰斯洛特"), "A牌应有蓝兰斯洛特");
  assert.ok(!display.includes("红兰斯洛特"), "A牌应无红兰斯洛特");
  const roles = new Set(display);
  for (const expected of [
    "梅林",
    "派西维尔",
    "亚瑟的忠臣",
    "蓝刀客·加雷斯",
    "蓝刀客·加赫雷斯",
    "蓝兰斯洛特",
    "红刀客·奥伯伦",
    "刺客",
    "莫德雷德",
    "莫甘娜",
  ])
    assert.ok(roles.has(expected), `缺少初始身份 ${expected}`);
  const seatIn = (seat, text) => {
    const head = text.indexOf("：") + 1;
    const tail = text.indexOf("（");
    return text
      .slice(head, tail === -1 ? undefined : tail)
      .split("、")
      .includes(String(seat));
  };
  const merlin = room.players.find((p) => room.roles[p.uid] === "merlin");
  const lance = room.players.find((p) => room.roles[p.uid] === "blueLancelot");
  const mordred = room.players.find((p) => room.roles[p.uid] === "mordred");
  const info = privateView(room, merlin.uid).information;
  assert.ok(seatIn(lance.seat, info), `梅林视野应含蓝兰斯洛特座位 ${lance.seat}，实际「${info}」`);
  assert.ok(!seatIn(mordred.seat, info), `梅林视野不应含莫德雷德座位 ${mordred.seat}，实际「${info}」`);
  assert.ok(info.includes("蓝兰斯洛特"), "梅林提示应点名蓝兰斯洛特");
});
test("/api/boards 提供 knights-11 板子与详情，A牌描述点明梅林视野规则", async () => {
  const a = await launch();
  try {
    const { data } = await a.boards();
    const board = data.boards.find((b) => b.id === "knights-11");
    assert.ok(board, "缺少 knights-11 板子");
    assert.equal(board.available, true);
    assert.deepEqual(board.counts, [11]);
    assert.ok(board.roleConfigurations && board.roleConfigurations[11]);
    assert.ok(board.detail, "knights-11 缺板子详情");
    const deck = board.detail.sections
      .find((s) => s.title === "AB 牌堆与身份构成")
      .items.join("");
    assert.ok(deck.startsWith("A 牌 11 张"), "knights-11 A牌应为 11 张");
    assert.ok(deck.includes("无红兰斯洛特"), "A牌描述未说明去掉红兰斯洛特");
    assert.ok(
      deck.includes("蓝兰斯洛特被梅林视为坏人"),
      "A牌描述未说明梅林视野规则",
    );
    const roleSections = board.detail.sections.filter((s) => s.kind === "roles");
    assert.ok(roleSections.length >= 4, "knights-11 角色技能未分组");
    const cards = roleSections.flatMap((s) => s.items);
    assert.ok(
      cards.some((i) => i.name === "蓝刀客 · 兰斯洛特"),
      "knights-11 应保留蓝兰斯洛特技能卡",
    );
    assert.equal(
      cards.filter((i) => i.name.includes("红刀客 · 兰斯洛特")).length,
      0,
      "knights-11 技能卡仍含红兰斯洛特",
    );
    assert.ok(
      cards.find((i) => i.name === "蓝刀客 · 兰斯洛特").text.includes("梅林视为坏人"),
      "蓝兰斯洛特卡未说明梅林视野",
    );
    assert.ok(!board.detail.sections.some(s => ["组队与表决", "目标与胜负"].includes(s.title)), "复杂板不展示基础规则");
  } finally {
    await a.close();
  }
});
 test("骑士技能速查覆盖全部12张B牌，保留完整技能与提前起刀特例", () => {
  const details = require("../server/board-info");
  for (const id of ["knights", "knights-10", "knights-11", "knights-13"]) {
    const sections = details[id].sections;
    const cards = sections.slice(0, 2).flatMap(s => s.items);
    assert.equal(cards.length, 12);
    assert.ok(cards.every(c => c.brief && c.text.length > c.brief.length));
    assert.ok(sections.find(s => s.title === "补充约定").items.some(t => t.includes("提前起刀")));
    assert.ok(!sections.some(s => ["目标与胜负", "组队与表决"].includes(s.title)));
  }
});

test("十二骑士13人局仅多一名忠臣，B牌、转换、任务与初始视野沿用12人局", () => {
  const { TEAMS, BOARDS } = require("../server/engine");
  const rooms = [12, 13].map((size) => {
    const room = newRoom("654321", "p1", "房主", size === 12 ? "knights" : "knights-13", size);
    for (let i = 2; i <= size; i++) enter(room, `p${i}`, `玩家${i}`);
    room.players.forEach((p) => command(room, p.uid, { type: "ready", stage: room.stage, ready: true }));
    command(room, "p1", { type: "start", stage: room.stage });
    assert.equal(room.phase, "tools");
    assert.equal(Object.keys(room.knights.players).length, size);
    for (const p of room.players) assert.equal(room.knights.players[p.uid].armor, ["merlin", "percival", "morgana"].includes(room.roles[p.uid]));
    return room;
  });
  const [base, room] = rooms;
  assert.deepEqual(Object.values(room.roles).sort(), [...Object.values(base.roles), "servant"].sort());
  assert.equal(room.players.filter(p => privateView(room, p.uid).faction === "好人阵营").length, 8);
  assert.deepEqual([...room.knights.deck].sort(), [...base.knights.deck].sort());
  assert.deepEqual([...room.knights.conversions].sort(), [...base.knights.conversions].sort());
  assert.deepEqual(TEAMS[13], TEAMS[12]);
  for (const r of rooms) {
    // 对齐前12个座位，逐个比较私密视野，确保不误用11人局的蓝兰斯洛特规则。
    r.roles = { ...base.knights.initialRoles, ...(r.capacity === 13 ? { p13: "servant" } : {}) };
    r.knights.initialRoles = { ...r.roles };
  }
  for (const p of base.players) {
    assert.equal(privateView(room, p.uid).information, privateView(base, p.uid).information);
  }
  assert.equal(privateView(room, "p13").role, "亚瑟的忠臣");
  for (const b of BOARDS.filter(b => b.id !== "knights-13")) {
    assert.ok(!b.counts.includes(13), `${b.id} 不应开放13人`);
    assert.throws(() => newRoom("123456", "p1", "房主", b.id, 13));
  }
});

test("/api/boards 提供13人入口、三忠臣及本人数示例，其余规则与12人一致", async () => {
  const a = await launch();
  try {
    const { data } = await a.boards();
    const base = data.boards.find(b => b.id === "knights");
    const board = data.boards.find(b => b.id === "knights-13");
    assert.equal(board.available, true);
    assert.deepEqual(board.counts, [13]);
    assert.ok(board.roleConfigurations[13].find(c => c.faction === "good").roles.includes("忠臣×3"));
    assert.deepEqual(base.counts, [12]);
    assert.ok(base.roleConfigurations[12].find(c => c.faction === "good").roles.includes("忠臣×2"));
    for (let i = 0; i < base.detail.sections.length; i++) {
      const section = board.detail.sections[i];
      if (section.title === "AB 牌堆与身份构成") {
        assert.ok(section.items[0].startsWith("A 牌 13 张"));
        assert.ok(section.items[0].includes("忠臣×3"));
        assert.ok(base.detail.sections[i].items[0].startsWith("A 牌 12 张"));
        assert.deepEqual(section.items.slice(1), base.detail.sections[i].items.slice(1));
      } else if (section.kind === "roles") {
        const expected = structuredClone(base.detail.sections[i]);
        for (const role of expected.items) {
          if (!/^(蓝|红)猎人$/.test(role.name)) continue;
          role.text = role.text.replace("12 号邻座为 1 号与 11 号", "13 号邻座为 1 号与 12 号");
          for (const fact of role.facts)
            fact.text = fact.text.replace("12 号邻座为 1 号与 11 号", "13 号邻座为 1 号与 12 号");
        }
        assert.deepEqual(section, expected);
      } else if (section.title === "湖中仙女") {
        assert.match(section.items[0], /^13 人局默认开启/);
        assert.match(base.detail.sections[i].items[0], /^12 人局默认开启/);
        assert.deepEqual(section.items.slice(1), base.detail.sections[i].items.slice(1));
      } else assert.deepEqual(section, base.detail.sections[i]);
    }
  } finally {
    await a.close();
  }
});
