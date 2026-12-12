const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const vm = require("node:vm");
const { wxmlToJs } = require("../scripts/miniprogram-compiler");
const { playerActionCard } = require("../miniprogram/room-sheet-presentation");

const factory = vm.runInNewContext(
  "(function(global){" + wxmlToJs(path.resolve(__dirname, "../miniprogram")) + "})(global)",
  { window: {}, global: {}, console },
);
const render = factory("pages/table/table.wxml");
function nodes(node) {
  return typeof node === "string" ? [] : [node, ...(node.children || []).flatMap(nodes)];
}
function draw(canUseTools, seat = 3, submitted = false, extra = {}) {
  const team = [1, 3, 4];
  const seats = [1, 2, 3, 4].map(n => ({ seat: n, avatarUrl: n + ".jpg", avatarFailed: n === 3, avatarInitial: "友" }));
  const players = seats.map(({ seat: n }) => ({ seat: n, name: "进度" + n, required: team.includes(n), completed: n === 4 || (n === seat && submitted) }));
  const completed = players.filter(p => p.completed).length;
  const room = {
    phase: "quest", flexible: true, canUseTools, team, me: { seat, submitted }, needsSubmission: team.includes(seat),
    history: [{ kind: "toolVote" }, { kind: "toolQuest" }], operationProgress: { completed, total: team.length, players },
  };
  return nodes(render({ room, playerActionCard: playerActionCard(room), seats, seatsExpanded: false, network: true,
    questSummary: { total: 1 }, operationProgressSegments: team.map((_, index) => ({ index, completed: index < completed })), ...extra }));
}
const actions = tree => tree.filter(n => n.attr?.bindtap === "openAction");
const progressRows = tree => tree.filter(n => n.attr?.role === "listitem");

test("自由任务中房主和普通队员均按座位显示队伍，只有本人待出牌时提供提醒", () => {
  for (const host of [true, false]) {
    const active = draw(host);
    assert.match(JSON.stringify(active[0]), /第 2 次任务.*个人出牌保密.*1 号.*我 · 3.*4 号.*轮到你出牌.*提交任务牌.*1 \/ 3 已提交/);
    assert.deepEqual(active.filter(n => n.attr?.binderror === "seatAvatarError").map(n => n.attr.src), ["1.jpg", "4.jpg"]);
    assert.equal(actions(active).length, 1);
    assert.match(actions(active)[0].attr.class, /action-entry-reminder/);
    assert.doesNotMatch(actions(draw(host, 3, false, { actionDialog: true }))[0].attr.class, /action-entry-reminder/);
    assert.equal(actions(draw(host, 3, false, { network: false }))[0].attr.disabled, true);
    const done = draw(host, 3, true);
    assert.equal(actions(done).length, 0);
    assert.match(JSON.stringify(done[0]), /你已出牌.*2 \/ 3 已提交/);
    const idle = draw(host, 2);
    assert.equal(actions(idle).length, 0);
    assert.match(JSON.stringify(idle[0]), /本轮你未上车/);
  }
});

test("提交明细仅房主可展开，普通玩家只能看到总数", () => {
  assert.equal(progressRows(draw(true)).length, 0);
  const host = draw(true, 3, false, { operationProgressExpanded: true });
  assert.equal(progressRows(host).length, 3);
  assert.ok(host.some(n => n.attr?.bindtap === "toggleOperationProgress"));
  const player = draw(false, 3, false, { operationProgressExpanded: true });
  assert.equal(progressRows(player).length, 0);
  assert.ok(!player.some(n => n.attr?.bindtap === "toggleOperationProgress"));
  assert.equal(player.find(n => n.attr?.role === "progressbar").attr.ariaValuenow, 1);
});
