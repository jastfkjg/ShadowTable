const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const vm = require("node:vm");
const { wxmlToJs } = require("../scripts/miniprogram-compiler");
const { forResult } = require("../miniprogram/pages/table/quest-reveal");
const { questThresholdLabel } = require("../miniprogram/public-history");

test("翻牌进度只显示翻开张数，结算后按任务序号显示票数、实际成员和保护条件", () => {
  const context = vm.createContext({ window: {}, global: {}, console });
  const factory = vm.runInContext("(function(global){" + wxmlToJs(path.resolve(__dirname, "../miniprogram")) + "})(global)", context);
  const render = factory("pages/table/table.wxml");
  const event = { kind: "toolQuest", number: 9, team: [1, 5, 7, 11], fails: 1, threshold: 2, success: true };
  const room = { phase: "tools", team: [], me: { seat: 1 }, flexible: true, history: [
    { kind: "toolVote" }, { kind: "toolQuest" }, { kind: "toolCanceled" }, event, { kind: "variant" },
  ] };
  const latestResult = { key: 3, questResult: "success", thresholdLabel: questThresholdLabel(room, event) };
  const questTickets = forResult(room, latestResult);
  function nodes(node) {
    return typeof node === "string" ? [] : [node, ...(node.children || []).flatMap(nodes)];
  }
  const panel = questReveal => nodes(render({ room, latestResult, questTickets, questReveal }))
    .find(n => n.attr?.class === "latest-result");
  for (const revealed of [0, 2, 4]) {
    const active = panel({ revealed, turnMs: 520 });
    assert.equal(nodes(active).filter(n => n.attr?.class === "quest-flip-segment is-lit").length, revealed);
    assert.match(JSON.stringify(active), /翻牌中.*第 2 次任务.*跳过/);
    assert.doesNotMatch(JSON.stringify(active), /quest-counts|保护轮|任务成员|任务成功|查看记录/);
  }
  const done = panel(null);
  assert.match(JSON.stringify(done), /最近结果.*第 2 次任务.*查看记录.*任务成功.*成功票.*失败票.*任务成员.*保护轮，至少 2 张失败票才失败/);
  assert.deepEqual(nodes(done).filter(n => n.attr?.class === "quest-squad-seat").map(n => n.children.join("")),
    ["1", "5", "7", "11"]);
  assert.deepEqual(questTickets.summary.map(c => c.count), [3, 1]);
});

test("任务票汇总保留零票，混沌票种分开计数且不关联座位", () => {
  const event = { kind: "quest", round: 4, team: [1, 2, 3, 4], fails: 0 };
  const room = { phase: "questResult", history: [event] };
  const entry = { key: 0, questResult: "success" };
  const ordinary = forResult(room, entry);
  assert.equal(ordinary.round, 4);
  assert.deepEqual(ordinary.summary.map(c => c.count), [4, 0]);
  event.counts = { success: 1, fail: 0, thiefFail: 1, magic: 2 };
  event.fails = 1;
  const chaos = forResult(room, entry);
  assert.deepEqual(chaos.summary.map(c => [c.label, c.count]),
    [["成功票", 1], ["失败票", 0], ["盗贼失败票", 1], ["魔法票", 2]]);
  assert.ok(chaos.cards.every(card => !("seat" in card)));
});
