const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const vm = require("node:vm");
const { wxmlToJs } = require("../scripts/compile-miniprogram");
const root = path.resolve(__dirname, "../miniprogram");
const factory = vm.runInNewContext("(function(global){" + wxmlToJs(root) + "})(global)", { window: {}, global: {}, console });
const render = factory("pages/quick-tour/tour.wxml");
const nodes = node => typeof node !== "object" ? [] : [node, ...(node.children || []).flatMap(nodes)];
const tap = dataset => ({ currentTarget: { dataset } });

function setup() {
  const app = {}, calls = [];
  const wx = {
    hideShareMenu() {},
    getStorageSync() {},
    navigateBack: options => calls.push(options),
    switchTab: options => calls.push(options),
    navigateTo: options => calls.push(options),
  };
  const load = (file, mocks = {}) => {
    const filename = require.resolve(path.join(root, file));
    const mod = { exports: {} };
    vm.runInNewContext(fs.readFileSync(filename, "utf8"), {
      module: mod, require: id => mocks[id] || require(path.resolve(path.dirname(filename), id)),
      wx, Page(page) { mod.exports = page; }, getApp: () => app, clearTimeout, setTimeout,
    }, { filename });
    return mod.exports;
  };
  const nav = load("tab-navigation");
  const page = load("pages/quick-tour/tour", { "../../tab-navigation": nav });
  const api = { request: async () => ({ rooms: [], hasRooms: false }) };
  const lobby = load("pages/table/controller", { "../../api": api })({ lobby: true });
  for (const p of [page, lobby]) {
    p.setData = (values, callback) => { Object.assign(p.data, values); callback?.(); };
  }
  Object.assign(lobby, { alive: true, foreground: true });
  lobby.data.loading = false;
  page.onLoad();
  const screen = () => nodes(render(page.data));
  const click = (handler, attr, value) => {
    const button = screen().find(n => n.attr?.bindtap === handler && (!attr || n.attr["data-" + attr] === value));
    assert.ok(button, handler + " on " + page.data.scene);
    assert.ok(!button.attr.disabled);
    const dataset = Object.fromEntries(Object.entries(button.attr).filter(([name]) => name.startsWith("data-"))
      .map(([name, data]) => [name.slice(5), data]));
    page[handler](tap(dataset));
  };
  return { app, calls, api, lobby, page, screen, click };
}

test("大厅没有可见牌桌时可以快速体验，隐藏的成员关系和失效记录不影响入口", async () => {
  for (const result of [
    { rooms: [], hasRooms: true },
    { rooms: [], hasRooms: false },
    { rooms: [] },
    { rooms: [{ code: "148698", status: "unavailable" }], hasRooms: true },
  ]) {
    const { lobby, calls, api } = setup();
    api.request = async () => result;
    await lobby.loadRooms();
    assert.equal(lobby.data.tourAvailable, true);
    lobby.openQuickTour();
    assert.deepEqual(calls.map(call => call.url), ["/pages/quick-tour/tour"]);
  }
});

test("快速体验只看最新的牌桌列表，历史牌桌、刷新和过期点击不能绕过入口限制", async () => {
  const { lobby, calls, api } = setup();
  lobby.openQuickTour();
  assert.equal(calls.length, 0);
  let resolve;
  api.request = () => new Promise(done => { resolve = done; });
  const previous = lobby.loadRooms();
  api.request = async () => ({
    rooms: [{ code: "148698", status: "ended", lastActivityAt: 1 }], hasRooms: false,
  });
  await lobby.loadRooms();
  resolve({ rooms: [], hasRooms: false });
  await previous;
  assert.equal(lobby.data.tourAvailable, false);
  lobby.openQuickTour();
  assert.equal(calls.length, 0);
  api.request = async () => ({ rooms: [], hasRooms: true });
  await lobby.loadRooms();
  assert.equal(lobby.data.tourAvailable, true);
  lobby.data.roomsRefreshing = true;
  lobby.openQuickTour();
  assert.equal(calls.length, 0);
  lobby.data.roomsRefreshing = false;
  lobby.openQuickTour();
  lobby.openQuickTour();
  assert.deepEqual(calls.map(call => call.url), ["/pages/quick-tour/tour"]);
  calls[0].complete();
  lobby.data.memberRooms = [{ code: "123456" }];
  lobby.openQuickTour();
  assert.equal(calls.length, 1);
});

for (const choice of ["yes", "no"]) {
  test("快速体验从翻牌走到复盘并重新开始，第一票为" + (choice === "yes" ? "赞成" : "反对"), () => {
    const { page, click, screen, calls } = setup();
    const html = () => JSON.stringify(screen());
    const yes = choice === "yes";
    assert.match(html(), /5 位模拟玩家/);
    assert.doesNotMatch(html(), /阿哲.*坏人|merlin.jpg/);
    click("advance");
    assert.match(html(), /梅林.*好人阵营.*阿哲.*北辰/);
    page.advance(tap({ scene: "deal" }));
    assert.equal(page.data.scene, "identity");
    page.onHide();
    assert.equal(page.data.scene, "deal");
    click("advance");
    click("advance");
    assert.doesNotMatch(html(), /merlin.jpg/);
    assert.equal(screen().find(n => n.attr?.bindtap === "advance").attr.disabled, true);
    page.advance(tap({ scene: "vote" }));
    assert.equal(page.data.scene, "vote");
    click("choose", "choice", yes ? "no" : "yes");
    click("peek");
    assert.match(html(), /merlin.jpg/);
    page.advance(tap({ scene: "vote" }));
    page.onHide();
    assert.equal(page.data.overlay, "");
    assert.equal(page.data.choice, yes ? "no" : "yes");
    click("choose", "choice", choice);
    click("advance");
    assert.match(html(), yes ? /提名通过/ : /平票，提名未通过/);
    const seats = list => Array.from(list, p => p.seat);
    const round = page.data.round;
    assert.deepEqual(seats(round.supporters), yes ? [1, 2, 3, 5] : [1, 2, 5]);
    assert.deepEqual(seats(round.opponents), yes ? [4, 6] : [3, 4, 6]);
    click("advance");
    assert.deepEqual(seats(round.team), yes ? [3, 5] : [1, 3]);
    assert.match(html(), /只能出成功牌/);
    assert.doesNotMatch(html(), /fail.jpg/);
    click("peek");
    click("closeOverlay");
    click("advance");
    assert.match(html(), yes ? /第一次任务失败/ : /第一次任务成功/);
    const tickets = screen().map(n => n.attr?.src).filter(src => src?.includes("quest-tickets"));
    assert.equal(tickets.length, 2);
    assert.equal(tickets.filter(src => src.endsWith("fail.jpg")).length, yes ? 1 : 0);
    click("advance");
    assert.match(html(), /好人胜利.*不计入个人战绩/);
    assert.equal(round.results[0], !yes);
    assert.equal(round.results.filter(Boolean).length, 3);
    click("review");
    assert.match(html(), yes ? /你的第一票 · 赞成.*失败 → 成功 → 成功 → 失败 → 成功/ : /你的第一票 · 反对.*成功 → 失败 → 成功 → 失败 → 成功/);
    page.createTable();
    click("closeOverlay");
    click("restart");
    assert.equal(page.data.scene, "deal");
    assert.equal(page.data.choice, "");
    assert.equal(page.data.round, null);
    assert.equal(calls.length, 0);
    page.exit();
    assert.equal(calls[0].delta, 1);
  });
}

test("完成体验后转到大厅的经典六人建房面板，既不静默建房也不重复跳转", () => {
  const { app, page, calls, click, lobby } = setup();
  page.createTable();
  assert.equal(calls.length, 0);
  click("advance");
  click("advance");
  click("choose", "choice", "no");
  for (let i = 0; i < 4; i++) click("advance");
  click("createTable");
  page.createTable();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/pages/lobby/lobby");
  assert.deepEqual(JSON.parse(JSON.stringify(app.homeTabRequest)), {
    selected: 0, entry: { mode: "create", board: "classic", capacity: 6 },
  });
  Object.assign(lobby.data, {
    boards: [{ id: "classic", name: "经典基础", counts: [5, 6], available: true }],
    capacities: [5, 6], capacity: 5,
  });
  lobby.publicEntry = app.homeTabRequest.entry;
  lobby.openPublicEntry();
  assert.equal(lobby.data.entrySheet, true);
  assert.equal(lobby.data.entryMode, "create");
  assert.equal(lobby.data.capacity, 6);
  assert.equal(lobby.data.boardId, "classic");
  assert.equal(lobby.publicEntry, undefined);
});
