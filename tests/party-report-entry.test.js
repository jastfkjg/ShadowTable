const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { wxmlToJs } = require("../scripts/miniprogram-compiler");
const createHome = require("../miniprogram/home");

const root = path.resolve(__dirname, "../miniprogram");
const factory = vm.runInNewContext("(function(global){" + wxmlToJs(root) + "})(global)", {
  window: {},
  global: {},
  console,
});
const nodes = (node) => (typeof node !== "object" || !node ? [] : [node, ...(node.children || []).flatMap(nodes)]);
const text = (node) => (typeof node === "string" ? node : (node.children || []).map(text).join(""));
const reportButtons = (data) => {
  const tree = factory("pages/lobby/lobby.wxml")({ activeTab: 0, lobby: data, personal: {} });
  return nodes(tree).filter((node) => node.attr?.catchtap === "openPartyReport");
};
const now = Date.parse("2026-12-13T02:18:00+08:00");
const room = {
  code: "520816",
  boardName: "阿瓦隆 · 十二骑士",
  available: true,
  status: "ended",
  capacity: 12,
  createdAt: now - 8 * 3600000,
  updatedAt: now - 120000,
  seat: 3,
  isHost: false,
  hostName: "小鹿",
  partyReport: { day: "2026-12-12", games: 9 },
};
const tap = (patch = {}) => ({
  currentTarget: {
    dataset: {
      code: room.code,
      day: room.partyReport.day,
      instance: room.createdAt,
      ...patch,
    },
  },
});

async function setup(rooms) {
  const filename = require.resolve("../miniprogram/pages/table/controller");
  const navigations = [],
    messages = [],
    module = { exports: {} };
  const api = {
    request: async (url) => {
      assert.equal(url, "/api/me/rooms");
      return { rooms, serverTime: now };
    },
  };
  vm.runInNewContext(
    fs.readFileSync(filename, "utf8"),
    {
      module,
      require: (name) => (name === "../../api" ? api : require(path.resolve(path.dirname(filename), name))),
      wx: { navigateTo: (opts) => navigations.push(opts), showToast: (opts) => messages.push(opts.title) },
    },
    { filename },
  );
  const home = createHome();
  const lobby = (home.lobbyController = module.exports({ lobby: true }));
  Object.assign(lobby, {
    alive: true,
    foreground: true,
    setData(patch) {
      Object.assign(this.data, patch);
    },
  });
  lobby.data.loading = false;
  await lobby.loadRooms();
  return { home, lobby, navigations, messages };
}

test("首页已结束的牌桌给房主和参局玩家展示独立战报入口，点击只打开对应房间实例和聚会日", async () => {
  for (const isHost of [false, true]) {
    const { home, lobby, navigations } = await setup([{ ...room, isHost }]);
    const buttons = reportButtons(lobby.data);
    assert.equal(buttons.length, 1);
    const [button] = buttons;
    assert.equal(button.attr.disabled, false);
    assert.equal(button.attr["data-code"], room.code);
    assert.equal(button.attr["data-day"], room.partyReport.day);
    assert.equal(button.attr["data-instance"], room.createdAt);
    assert.match(text(button), /聚会战报9 局/);
    assert.equal(lobby.data.visibleMemberRooms[0].entryLabel, "查看牌桌");
    home.openPartyReport(tap());
    home.openPartyReport(tap());
    await home.openRoom(tap());
    assert.deepEqual(
      navigations.map((item) => item.url),
      ["/pages/party/party?code=520816&day=2026-12-12&instance=" + room.createdAt],
    );
  }
});

test("跨聚会日折叠后，展开历史仍可打开近期战报，收起时拒绝旧点击", async () => {
  const { home, lobby, navigations } = await setup([{ ...room, tableActivityAt: now - 86400000, updatedAt: now - 86400000 }]);
  assert.equal(lobby.data.visibleMemberRooms.length, 0);
  assert.equal(reportButtons(lobby.data).length, 0);
  home.openPartyReport(tap());
  assert.equal(navigations.length, 0);
  lobby.toggleRoomHistory();
  assert.equal(reportButtons(lobby.data).length, 1);
  home.openPartyReport(tap());
  assert.equal(navigations.length, 1);
});

test("未结算、单局、失效、超过三天的历史、没有战报权限及旧服务响应均不出现入口", async () => {
  for (const patch of [
    { status: "playing" },
    { status: "lobby" },
    { available: false },
    { partyReport: undefined },
    { partyReport: { ...room.partyReport, games: 1 } },
    { partyReport: { games: 9 } },
    { createdAt: undefined },
    { updatedAt: now - 4 * 86400000, createdAt: now - 5 * 86400000 },
  ]) {
    const { home, lobby, navigations } = await setup([{ ...room, ...patch }]);
    assert.equal(reportButtons({ ...lobby.data, historyExpanded: true }).length, 0);
    home.openPartyReport(tap());
    assert.equal(navigations.length, 0);
  }
});

test("断线、刷新、待确认操作和滑动不会误开战报，过期点击失效，跳转失败后可重试", async () => {
  const { home, lobby, navigations, messages } = await setup([room]);
  for (const patch of [
    { network: false },
    { reconnecting: true },
    { needsLogin: true },
    { loading: true },
    { roomsRefreshing: true },
    { hasPendingRequest: true },
    { busy: true },
    { enteringCode: room.code },
    { roomSwipeDragging: true },
  ]) {
    const original = lobby.data;
    lobby.data = { ...original, ...patch };
    assert.equal(reportButtons(lobby.data)[0].attr.disabled, true);
    home.openPartyReport(tap());
    lobby.data = original;
  }
  lobby.roomSwipeTapUntil = Date.now() + 400;
  home.openPartyReport(tap());
  lobby.roomSwipeTapUntil = 0;
  lobby.setData({ roomSwipeCode: room.code, roomSwipeOffset: -124 });
  home.openPartyReport(tap());
  assert.equal(lobby.data.roomSwipeCode, "");
  home.openPartyReport(tap({ instance: room.createdAt - 1 }));
  home.openPartyReport(tap({ day: "2026-12-11" }));
  assert.equal(navigations.length, 0);
  home.openPartyReport(tap());
  navigations[0].fail();
  navigations[0].complete();
  assert.match(messages[0], /重试/);
  home.openPartyReport(tap());
  assert.equal(navigations.length, 2);
});
