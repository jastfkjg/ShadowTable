const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Store } = require("../server/store");
const { newRoom, enter, privateView, publicView } = require("../server/engine");
const { init } = require("../server/camlann");
const replay = require("../server/replay");
const { presentReplay } = require("../miniprogram/pages/replay/presentation");
const { run, submit, metadata } = require("./helpers/replay-fixtures");

const roles = ["arthur", "informant", "merlin", "servant", "servant", "mordred", "wayfarer", "assassin", "servant"];
const secret = (room, seat) => privateView(room, "p" + seat);
const play = (room, seat, value, extra) => run(room, "submit", { value, ...extra }, "p" + seat);
const plan = (room, target, value, seat = 7) => run(room, "planWayfarer", { target, value }, "p" + seat);

function setup(opened = true) {
  const room = newRoom("123456", "p1", "玩家1", "camlann", 9);
  for (let i = 2; i <= 9; i++) enter(room, "p" + i, "玩家" + i);
  enter(room, "observer", "围观");
  room.players.forEach(p => p.ready = true);
  run(room, "start");
  assert.deepEqual(Object.values(room.roles).sort(), [...roles].sort());
  room.players.forEach(p => { room.roles[p.uid] = roles[p.seat - 1]; });
  room.fun.initialRoles = { ...room.roles };
  init(room);
  replay.init(room, metadata);
  if (opened) {
    play(room, 1, "majesty");
    play(room, 6, "none");
  }
  return room;
}
function quest(room, team, failed = [], threshold = 1) {
  run(room, "beginActivity", { kind: "quest", team, threshold });
  for (const s of team) play(room, s, failed.includes(s) ? "fail" : "success");
  return room.quests.at(-1);
}

test("剑栏之战仅双王同步行动，视野、随机线索与开局卡按本人隔离", () => {
  const room = setup(false);
  assert.equal(room.phase, "crown");
  assert.equal(publicView(room, "p1").canUseTools, false);
  assert.equal(publicView(room, "observer").operationProgress, null);
  assert.throws(() => privateView(room, "observer"));
  assert.throws(() => run(room, "beginActivity", { kind: "quest", team: [1] }));
  assert.throws(() => run(room, "finishTools", { winner: "good" }));
  assert.deepEqual(secret(room, 1).action.choices, ["majesty", "mercy"]);
  assert.deepEqual(secret(room, 6).action.choices, ["none"]);
  assert.throws(() => play(room, 6, "majesty"));
  assert.throws(() => play(room, 1, "none"));
  assert.throws(() => play(room, 7, "none"));
  for (const s of [2, 3, 4, 5, 7, 8, 9]) assert.equal(secret(room, s).action, null);
  for (const s of [1, 2, 7]) assert.match(secret(room, s).cardArt, new RegExp("/" + roles[s - 1] + "-[ab]\\.jpg$"));
  for (const s of [3, 4, 5, 7, 9]) assert.match(secret(room, s).information, /两位王位于：1、6号（不区分身份）/);
  assert.match(secret(room, 3).information, /^你看见的举手座位：6、7、8号/);
  for (const s of [2, 6, 8]) assert.match(secret(room, s).information, /^亚瑟在1号，莫德雷德在6号/);
  assert.match(secret(room, 6).information, /刺客在8号，细作在2号/);
  assert.match(secret(room, 2).information, /随机蓝方：[3459]号/);
  assert.deepEqual(secret(JSON.parse(JSON.stringify(room)), 2), secret(room, 2));
  play(room, 1, "majesty");
  assert.equal(room.phase, "crown");
  assert.throws(() => play(room, 1, "majesty"));
  assert.match(secret(room, 1).skillStatus.detail, /距离你 2 个座位/);
  assert.doesNotMatch(JSON.stringify(publicView(room, "p6")), /距离你 2|majesty|随机蓝方：[0-9]/);
  play(room, 6, "none");
  assert.equal(room.phase, "tools");
  assert.equal(publicView(room, "p1").canUseTools, true);
  assert.throws(() => run(room, "beginActivity", { kind: "assassination" }));
});

test("仁慈必须点三个有效且不同的座位，只统计莫德雷德与刺客", () => {
  const room = setup(false);
  play(room, 6, "none");
  for (const seats of [undefined, [2, 4], [1, 2, 3, 4], [2, 2, 8], [2, 3, 10], ["2", 7, 8]])
    assert.throws(() => play(room, 1, "mercy", { seats }), /三个不同/);
  play(room, 1, "mercy", { seats: [8, 2, 7] });
  assert.equal(secret(room, 1).skillStatus.detail, "仁慈 · 2、7、8号中有 1 名红方。");
  assert.doesNotMatch(JSON.stringify(secret(room, 2)), /有 1 名红方/);
  assert.equal(room.phase, "tools");
});

test("行者和刺客同车强制失败，任务成功仍标记同车人，排除双王和自己", () => {
  const room = setup();
  run(room, "beginActivity", { kind: "quest", team: [1, 3, 6, 7, 8], threshold: 2 });
  for (const seat of [1, 3, 6, 8]) assert.deepEqual(secret(room, seat).action.choices, ["success", "fail"]);
  assert.deepEqual(secret(room, 7).action.choices, ["fail"]);
  assert.throws(() => play(room, 7, "success"));
  submit(room);
  assert.equal(room.quests[0].success, true);
  assert.deepEqual(secret(room, 7).wayfarer, { marks: [3, 8], plan: null });
  for (const seat of [1, 2, 6, 7]) assert.throws(() => plan(room, seat, "fail"));
  assert.throws(() => plan(room, 3, "approve"));
  assert.throws(() => plan(room, 3, "fail", 8));
  assert.equal(secret(room, 8).wayfarer, undefined);
});

test("代投可改可撤，作废、目标缺席或自己上车均保留，真正结算时才替换", () => {
  const room = setup();
  quest(room, [7, 3, 4], [7]);
  const before = publicView(room, "p1");
  plan(room, 3, "success");
  assert.deepEqual(publicView(room, "p1"), before);
  plan(room, null);
  assert.equal(secret(room, 7).wayfarer.plan, null);
  run(room, "beginActivity", { kind: "vote", team: [1, 3, 5] });
  plan(room, 4, "fail");
  submit(room);
  run(room, "beginActivity", { kind: "quest", team: [4, 5, 9], threshold: 1 });
  play(room, 4, "success");
  run(room, "cancelActivity");
  assert.equal(quest(room, [1, 3, 5]).success, true);
  run(room, "beginActivity", { kind: "quest", team: [4, 5, 7], threshold: 1 });
  assert.throws(() => plan(room, 4, "success"));
  submit(room);
  assert.deepEqual(secret(room, 7).wayfarer.plan, { target: 4, value: "fail" });
  run(room, "beginActivity", { kind: "quest", team: [1, 3, 4, 5, 6], threshold: 2 });
  play(room, 3, "success");
  plan(room, 3, "fail");
  assert.equal(room.camlann.used, false);
  for (const seat of [1, 4, 5, 6]) play(room, seat, seat === 4 ? "fail" : "success");
  assert.equal(room.quests[3].fails, 2);
  assert.equal(room.quests[3].success, false);
  assert.equal(room.camlann.used, true);
  assert.throws(() => plan(room, 4, "fail"));
  assert.doesNotMatch(JSON.stringify(publicView(room, "observer")), /"marks"|"plan"|代投预选/);
});

test("车下代投可将失败改成成功，刺客上车时拦截并消耗，复盘不披露原票或目标", () => {
  for (const blocked of [false, true]) {
    const room = setup();
    quest(room, [7, 3, 4], [7]);
    plan(room, 3, "success");
    const result = quest(room, [1, 3, 4, blocked ? 8 : 5], [3]);
    assert.equal(result.fails, Number(blocked));
    assert.equal(result.success, !blocked);
    assert.equal(room.camlann.used, true);
    assert.throws(() => plan(room, 4, "fail"));
    quest(room, [1, 3, 4], [1]);
    if (!blocked) quest(room, [1, 3, 4], [1]);
    assert.equal(room.result.winner, "evil");
    const store = new Store(":memory:");
    try {
      store.save(room);
      const raw = store.replayFor("p3", room.matchRecord.id);
      for (const event of raw.events.filter(e => e.kind === "quest")) assert.deepEqual(event.cards, []);
      assert.doesNotMatch(JSON.stringify(raw), /"plan"|"marks"|playedSuccess|playedFailure/);
      assert.match(JSON.stringify(presentReplay(raw)), /个人出牌保密/);
    } finally { store.close(); }
  }
});

test("第四车在车上且红蓝红蓝，行者直接独赢，战绩和复盘按第三方记录，返场清空私密状态", () => {
  const room = setup();
  quest(room, [7, 3, 4], [7]);
  quest(room, [1, 2, 3, 4]);
  quest(room, [2, 3, 4, 5], [2]);
  quest(room, [1, 2, 3, 7, 8], [7], 2);
  assert.equal(room.result.winner, "third");
  assert.equal(publicView(room, "p7").winnerLabel, "行者获胜");
  const store = new Store(":memory:");
  try {
    store.save(room);
    const raw = store.replayFor("p7", room.matchRecord.id);
    assert.equal(raw.self.outcome, "win");
    assert.equal(store.replayFor("p2", room.matchRecord.id).self.outcome, "loss");
    assert.equal(presentReplay(raw).replay.winnerLabel, "行者获胜");
    assert.equal(store.statsFor("p7").byFaction[0].label, "第三方阵营");
    const records = require("../miniprogram/profile").presentMatches(store.matchesFor("p7").records);
    assert.equal(records[0].winnerLabel, "行者");
    assert.equal(records[0].factionLabel, "第三方");
    const shares = require("../server/record-shares");
    shares.initialize(store);
    const { present } = require("../miniprogram/shared-record-view");
    const snapshot = shares.create(store, "p3", { kind: "match", match: room.matchRecord.id });
    assert.equal(present(snapshot).result, "行者获胜");
    const stats = shares.create(store, "p7", { kind: "stats" });
    assert.equal(present(stats).factions[0].label, "第三方阵营");
  } finally { store.close(); }
  run(room, "rematch");
  assert.equal(room.phase, "lobby");
  assert.equal(room.camlann, undefined);
});

test("第五车禁止预选，行者在车上优先于三红或三蓝独赢，车下不触发独赢", () => {
  for (const finalTeam of [[1, 2, 3, 7, 9], [1, 2, 3, 4, 5]]) {
    for (const failed of [[], [1]]) {
      const room = setup();
      quest(room, [7, 3, 4], [7]);
      plan(room, 3, "fail");
      quest(room, [1, 2, 4, 5]);
      quest(room, [1, 2, 4, 5], [2]);
      quest(room, [1, 2, 4, 5, 9], [], 2);
      assert.equal(room.phase, "tools");
      assert.equal(room.camlann.plan, null);
      assert.equal(secret(room, 7).wayfarer, undefined);
      assert.throws(() => plan(room, 3, "fail"));
      quest(room, finalTeam, failed);
      if (finalTeam.includes(7)) assert.equal(room.result.winner, "third");
      else if (failed.length) assert.equal(room.result.winner, "evil");
      else assert.equal(room.phase, "assassination");
    }
  }
});

test("三蓝车自动进入刺杀，房主不能跳过，最后一人确认后按梅林命中结算", () => {
  for (const target of [3, 4]) {
    const room = setup();
    for (let i = 0; i < 3; i++) quest(room, [1, 3, 5]);
    assert.equal(room.phase, "assassination");
    const table = publicView(room, "p1");
    const reveal = require("../miniprogram/pages/table/quest-reveal");
    assert.equal(reveal.forResult(table, { questResult: "success", key: 2 }).round, 3);
    assert.equal(table.canUseTools, false);
    assert.throws(() => run(room, "cancelActivity"));
    assert.throws(() => run(room, "closeWaiting", { confirm: true }));
    play(room, 8, target);
    assert.equal(room.phase, "assassination");
    for (const p of room.players) if (p.seat !== 8) play(room, p.seat, "confirm");
    assert.equal(room.result.winner, target === 3 ? "evil" : "good");
    assert.equal(room.history.at(-1).hit, target === 3);
  }
});

test("补票不标记，已预选的代投照常执行，日志不保存原始任务票与预选目标", () => {
  const room = setup();
  const { actionDetails } = require("../server/audit");
  run(room, "beginActivity", { kind: "quest", team: [7, 2, 3], threshold: 1 });
  play(room, 2, "success");
  run(room, "closeWaiting", { confirm: true });
  assert.deepEqual(room.camlann.marks, []);
  quest(room, [7, 4, 5], [7]);
  const details = actionDetails(room, "p7", "planWayfarer", { target: 4, value: "success" });
  assert.deepEqual(details.parameters, {});
  plan(room, 4, "success");
  run(room, "beginActivity", { kind: "quest", team: [4, 5, 9], threshold: 1 });
  const original = actionDetails(room, "p4", "submit", { value: "fail" });
  assert.equal(original.value, undefined);
  assert.equal(original.choice, "已秘密出牌");
  play(room, 4, "fail");
  run(room, "closeWaiting", { confirm: true });
  assert.equal(room.quests.at(-1).fails, 0);
  assert.equal(room.camlann.used, true);
});

test("开启湖中仙女后，细作查验为好人，行者查验为第三方", () => {
  const room = setup();
  room.fairy.fairy = 1;
  run(room, "beginActivity", { kind: "fairy" });
  play(room, 1, "target:2");
  assert.match(secret(room, 1).fairyResult.summary, /好人/);
  run(room, "beginActivity", { kind: "fairy" });
  play(room, 2, "target:7");
  assert.match(secret(room, 2).fairyResult.summary, /第三方/);
});
