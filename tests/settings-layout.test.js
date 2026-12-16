const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const vm = require("node:vm");
const { wxmlToJs } = require("../scripts/miniprogram-compiler");

const root = path.resolve(__dirname, "../miniprogram");
const context = vm.createContext({ window: {}, global: {}, console });
const factory = vm.runInContext("(function(global){" + wxmlToJs(root) + "})(global)", context);
const render = factory("pages/settings/settings.wxml");
const nodes = node => !node || typeof node !== "object" ? [] : [node, ...(node.children || []).flatMap(nodes)];
const handler = (tree, name) => nodes(tree).find(node => node.attr?.bindchange === name);

test("房间信息区保留准备阶段的原生选择器与进行中的只读状态", () => {
  const data = {
    loading: false, authorized: true, busy: false, refreshing: false, pendingSave: false,
    pendingTransfer: false, pendingKick: false, capacity: 6, capacityIndex: 0, boardIndex: 0,
    choices: [{ name: "阿瓦隆 · 经典基础" }], transferPlayers: [],
    room: { code: "514047", phase: "lobby", capacity: 6, boardName: "阿瓦隆 · 经典基础" },
  };
  const lobby = render(data);
  const header = nodes(lobby).find(node => node.attr?.class === "settings-header");
  assert.ok(handler(header, "pickCapacity"));
  assert.ok(handler(header, "pickBoard"));
  assert.ok(nodes(header).some(node => node.attr?.bindtap === "copyRoomCode"));
  assert.equal(handler(lobby, "pickCapacity").attr.disabled, false);
  assert.equal(handler(lobby, "pickBoard").attr.disabled, false);
  const saving = render({ ...data, pendingSave: true });
  assert.equal(handler(saving, "pickCapacity").attr.disabled, true);
  assert.equal(handler(saving, "pickBoard").attr.disabled, true);
  const playing = render({ ...data, room: { ...data.room, phase: "tools" } });
  assert.equal(handler(playing, "pickCapacity"), undefined);
  assert.equal(handler(playing, "pickBoard"), undefined);
  assert.match(JSON.stringify(playing), /对局进行中/);
  assert.match(JSON.stringify(playing), /阿瓦隆 · 经典基础/);
  assert.doesNotMatch(JSON.stringify(playing), /房间配置/);
});

test("自动保存状态始终位于房间信息内，不在配置区前插入或移除占位行", () => {
  const data = {
    loading: false, authorized: true, busy: false, refreshing: false, pendingSave: false,
    pendingTransfer: false, pendingKick: false, dirty: false, capacity: 6,
    choices: [{ name: "经典基础" }], boardIndex: 0, transferPlayers: [],
    room: { code: "514047", phase: "lobby", capacity: 6, boardName: "经典基础" },
  };
  const states = [
    [data, ""],
    [{ ...data, dirty: true }, "尚未保存"],
    [{ ...data, dirty: true, pendingSave: true, busy: true }, "正在保存…"],
    [{ ...data, dirty: true, pendingSave: true }, "保存未确认"],
  ];
  for (const [state, expected] of states) {
    const tree = render(state);
    const header = nodes(tree).find(node => node.attr?.class === "settings-header");
    const status = nodes(header).find(node => node.attr?.class === "settings-save-status");
    assert.ok(status);
    assert.equal(status.attr.role, "status");
    assert.equal(status.children.join(""), expected);
    const page = nodes(tree).find(node => node.attr?.class === "page settings-page");
    const pageChildren = nodes(page).find(node => node.children?.includes(header));
    const contents = pageChildren.children.filter(node => node && typeof node === "object");
    const headerIndex = contents.indexOf(header);
    assert.equal(contents[headerIndex + 1].attr.class, "settings-section-title");
  }
});

test("设置页每行只有一个原生开关，战绩统计正向显示，发牌后保留开关和锁定标记", () => {
  const data = {
    authorized: true, boardId: "classic-court", capacity: 10, fairyEnabled: true,
    recordPurpose: "normal", badgeEnabled: false, scoreEnabled: true,
    room: {
      phase: "lobby", capacity: 10, code: "123456", boardName: "阿瓦隆 · 经典基础",
      recordSettings: { editable: true }, badgeSettings: { editable: true }, scoreSettings: { editable: true },
    },
    choices: [{ name: "阿瓦隆 · 经典基础" }], boardIndex: 0, transferPlayers: [],
  };
  function controls(state) {
    const tree = render(state);
    const rows = nodes(tree).filter(node => node.tag === "wx-label");
    assert.equal(rows.length, 4);
    return rows.map(row => {
      const switches = nodes(row).filter(n => n.tag === "wx-switch");
      assert.equal(switches.length, 1);
      assert.equal(row.attr.bindtap, undefined);
      const { ariaLabel, checked, disabled } = switches[0].attr;
      const track = nodes(row).find(n => n.attr?.class?.includes("settings-track"));
      assert.equal(track.attr.class.includes("is-on"), checked);
      return [ariaLabel, checked, disabled, track.attr.class.includes("is-locked")];
    });
  }
  assert.deepEqual(controls(data), [
    ["湖中仙女", true, false, false],
    ["战绩统计", true, false, false],
    ["徽章进度", false, false, false],
    ["本局计分", true, false, false],
  ]);
  assert.deepEqual(controls({ ...data, recordPurpose: "test" })[1], ["战绩统计", false, false, false]);
  for (const flag of ["busy", "refreshing", "pendingSave", "pendingTransfer", "pendingKick"]) {
    assert.ok(controls({ ...data, [flag]: true }).every(([, , disabled]) => disabled));
  }
  const playing = {
    ...data.room, phase: "tools",
    recordSettings: { editable: false }, badgeSettings: { editable: false }, scoreSettings: { editable: false },
  };
  assert.deepEqual(controls({ ...data, room: playing }), [
    ["湖中仙女", true, false, false],
    ["战绩统计", true, true, true],
    ["徽章进度", false, true, true],
    ["本局计分", true, true, true],
  ]);
  const unsupported = { ...data.room, scoreSettings: { editable: true, unavailableReason: "本板子暂未参与计分" } };
  assert.deepEqual(controls({ ...data, scoreEnabled: false, room: unsupported })[3], ["本局计分", false, true, true]);
});
