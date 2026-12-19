const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const vm = require("node:vm");
const { wxmlToJs } = require("../scripts/miniprogram-compiler");
const root = path.resolve(__dirname, "../miniprogram");
const factory = vm.runInNewContext("(function(global){" + wxmlToJs(root) + "})(global)", { window: {}, global: {}, console });
const render = factory("pages/quick-tour/tour.wxml");
const nodes = node => typeof node !== "object" ? [] : [node, ...(node.children || []).flatMap(nodes)];
const tap = dataset => ({ currentTarget: { dataset } });

function setup() {
  const app = {}, calls = [];
  const timers = new Map();
  let sequence = 0;
  const tick = () => {
    assert.equal(timers.size, 1);
    const [key, { fn, delay }] = timers.entries().next().value;
    timers.delete(key);
    fn();
    return delay;
  };
  const wx = {
    hideShareMenu() {},
    getStorageSync() {},
    showToast: options => calls.push(options),
    navigateBack: options => calls.push(options),
    switchTab: options => calls.push(options),
    navigateTo: options => calls.push(options),
  };
  const load = (file, mocks = {}) => {
    const filename = require.resolve(path.join(root, file));
    const mod = { exports: {} };
    vm.runInNewContext(fs.readFileSync(filename, "utf8"), {
      module: mod, require: id => mocks[id] || require(path.resolve(path.dirname(filename), id)),
      wx, Page(page) { mod.exports = page; }, getApp: () => app,
      clearTimeout: key => timers.delete(key),
      setTimeout(fn, delay) { timers.set(++sequence, { fn, delay }); return sequence; },
    }, { filename });
    return mod.exports;
  };
  const navModule = load("tab-navigation");
  const page = load("pages/quick-tour/tour", { "../../tab-navigation": navModule });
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
    const button = screen().find(n => (n.attr?.bindtap === handler || n.attr?.catchtap === handler) && (!attr || n.attr["data-" + attr] === value));
    assert.ok(button, handler + " on " + page.data.scene);
    assert.ok(!button.attr.disabled);
    const dataset = Object.fromEntries(Object.entries(button.attr).filter(([name]) => name.startsWith("data-"))
      .map(([name, data]) => [name.slice(5), data]));
    page[handler](tap(dataset));
  };
  function openPracticeReplay() {
    click("review");
    const nav = calls.shift();
    assert.equal(nav.url, "/pages/replay/replay?practice=1");
    page.onHide();
    const replay = load("pages/replay/replay", { "../../api": {}, "../../tab-navigation": navModule });
    let receive;
    replay.setData = (patch, done) => { Object.assign(replay.data, patch); done?.(); };
    replay.getOpenerEventChannel = () => ({
      once(name, cb) { assert.equal(name, "practiceReplay"); receive = cb; },
      emit(name, value) { nav.events[name](value); },
    });
    replay.onLoad({ practice: "1" });
    nav.success({ eventChannel: { emit(name, data) { assert.equal(name, "practiceReplay"); receive(data); } } });
    nav.complete();
    return replay;
  }
  return { app, calls, api, lobby, page, screen, click, timers, tick, load, openPracticeReplay };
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

function toVote({ click, tick }) {
  click("ready");
  click("revealDealtIdentity");
  click("closeDealtIdentity");
  tick();
}
function toMission(ctx, value = "approve") {
  toVote(ctx);
  ctx.click("submitChoice", "value", value);
  ctx.click("confirmChoice");
  ctx.tick();
  ctx.click("advance");
}
function finish(ctx) {
  toMission(ctx);
  ctx.click("submitChoice", "value", "success");
  ctx.click("confirmChoice");
  ctx.click("finishQuestReveal");
  ctx.click("advance");
}

test("投票和任务结果的主按钮独占提示下方一行，关闭提示后仍能推进", () => {
  const ctx = setup();
  const { click, screen, tick, page } = ctx;
  function checkAction(label) {
    for (const dismissed of [false, true]) {
      if (dismissed) click("dismissCoach");
      const views = screen();
      const guide = views.find(n => n.attr?.class?.includes("practice-guide"));
      const buttons = views.filter(n => n.attr?.bindtap === "advance");
      assert.equal(buttons.length, 1);
      const [button] = buttons;
      assert.match(button.attr.class, /\bprimary\b/);
      assert.ok(nodes(button).some(n => n.children?.includes(label)));
      assert.doesNotMatch(JSON.stringify(views), /等待房主/);
      if (dismissed) assert.equal(guide, undefined);
      else assert.ok(guide.children.includes(button), "主按钮应与提示文案并列，避免被文案列限制宽度");
    }
    click("advance");
  }
  toVote(ctx);
  click("submitChoice", "value", "approve");
  click("confirmChoice");
  tick();
  checkAction("选择任务牌");
  assert.equal(page.data.scene, "mission");
  click("submitChoice", "value", "success");
  click("confirmChoice");
  click("finishQuestReveal");
  checkAction("快进到结局");
  assert.equal(page.data.scene, "ending");
});

for (const choice of ["approve", "reject"]) {
  test("陪练从准备到复盘和重开，第一票为" + (choice === "approve" ? "赞成" : "反对"), () => {
    const { page, click, screen, calls, tick, timers, openPracticeReplay } = setup();
    const html = () => JSON.stringify(screen());
    const yes = choice === "approve";
    const has = (node, cls) => node.attr?.class?.split(" ").includes(cls);
    const framed = cls => screen().some(n => has(n, cls) && has(n, "practice-focus"));
    assert.match(html(), /5 位模拟玩家/);
    click("ready");
    assert.doesNotMatch(html(), /merlin.jpg/);
    click("revealDealtIdentity");
    assert.match(html(), /梅林.*好人阵营.*阿哲.*北辰/);
    page.onHide();
    assert.equal(page.data.scene, "deal");
    page.onShow();
    click("revealDealtIdentity");
    click("closeDealtIdentity");
    click("peek");
    assert.match(html(), /仅你可见.*梅林/);
    assert.equal(timers.size, 0);
    page.onHide();
    assert.equal(page.data.revealed, false);
    page.onShow();
    tick();
    assert.equal(page.data.scene, "vote");
    assert.doesNotMatch(html(), /merlin.jpg/);
    assert.equal(screen().find(n => n.attr?.bindtap === "confirmChoice").attr.disabled, true);
    page.confirmChoice();
    assert.equal(page.data.scene, "vote");
    click("submitChoice", "value", yes ? "reject" : "approve");
    click("submitChoice", "value", choice);
    click("closeAction");
    page.confirmChoice();
    assert.equal(page.data.scene, "vote");
    assert.match(html(), /投组队票/);
    click("openAction");
    assert.equal(page.data.draftChoice, choice);
    click("confirmChoice");
    assert.equal(page.data.scene, "waiting");
    assert.doesNotMatch(html(), /投票通过|投票未通过/);
    tick();
    assert.match(html(), yes ? /投票通过/ : /投票未通过/);
    assert.ok(framed("vote-result-panel"));
    assert.ok(!framed("latest-result"));
    const [supporters, opponents] = page.data.latestResult.voteGroups;
    assert.deepEqual(supporters.seatNumbers, yes ? [1, 2, 3, 5] : [1, 2, 5]);
    assert.deepEqual(opponents.seatNumbers, yes ? [4, 6] : [3, 4, 6]);
    click("showLatestRecord");
    assert.equal(page.data.visibleHistory[0].expanded, true);
    click("closeHistory");
    click("dismissCoach");
    assert.ok(!framed("vote-result-panel"));
    click("advance");
    assert.deepEqual(page.data.room.team, yes ? [3, 5] : [1, 3]);
    assert.match(html(), /只能出成功牌/);
    assert.doesNotMatch(html(), /fail.jpg/);
    page.submitChoice(tap({ value: "fail" }));
    page.confirmChoice();
    assert.equal(page.data.scene, "mission");
    click("closeAction");
    click("peek");
    click("peek");
    click("openAction");
    click("submitChoice", "value", "success");
    assert.equal(page.data.scene, "mission");
    click("confirmChoice");
    assert.equal(page.data.scene, "flip");
    assert.doesNotMatch(html(), /任务失败|任务成功|quest-tickets\//);
    const lead = tick();
    assert.equal(page.data.questReveal.revealed, 1);
    const stagger = tick();
    assert.equal(page.data.questReveal.revealed, 2);
    assert.ok(lead + stagger + tick() <= 500);
    assert.equal(page.data.scene, "result");
    assert.equal(timers.size, 0);
    assert.ok(framed("table-dynamics"));
    assert.match(html(), yes ? /任务失败/ : /任务成功/);
    const tickets = screen().map(n => n.attr?.src).filter(src => src?.includes("quest-tickets"));
    assert.equal(tickets.length, 2);
    assert.equal(tickets.filter(src => src.endsWith("fail.jpg")).length, yes ? 1 : 0);
    click("advance");
    assert.match(html(), /好人获胜/);
    assert.doesNotMatch(html(), /不计入个人战绩|不记录个人战绩/);
    assert.ok(framed("final-result"));
    assert.ok(!framed("final-result-heading"));
    assert.equal(page.data.questRounds.filter(r => r.result === "success").length, 3);
    assert.equal(calls.length, 0);

    const replay = openPracticeReplay();
    const replayScreen = nodes(factory("pages/replay/replay.wxml")(replay.data));
    assert.ok(replayScreen.some(n => has(n, "replay-quest-summary") && has(n, "practice-focus")));
    assert.deepEqual(replay.data.taskPips.map(p => p.success), [!yes, yes, true, false, true]);
    assert.equal(replay.rawReplay.events[0].approved, yes);
    assert.equal(replay.data.rounds[0].events.length, yes ? 2 : 3);
    assert.equal(replay.data.replay.final.hit, false);
    const tasks = replayScreen.filter(n => has(n, "replay-pip"));
    assert.equal(tasks.length, 5);
    if (!yes) {
      replay.dismissCoach();
      assert.equal(replay.data.practiceCoach, null);
    }
    const jumps = [];
    replay.scrollTo = id => jumps.push(id);
    for (const [index, task] of tasks.entries()) {
      assert.equal(task.attr.bindtap, "jumpTo");
      replay.jumpTo(tap({ id: task.attr["data-id"] }));
      assert.equal(replay.data.rounds[index].expanded, true);
    }
    assert.deepEqual(jumps, ["round-1", "round-2", "round-3", "round-4", "round-5"]);
    assert.equal(replay.data.practiceCoach, null);
    replay.onUnload();
    page.onShow();
    assert.equal(page.data.scene, "ending");
    assert.doesNotMatch(html(), /回看你的第一票/);

    click("restart");
    assert.equal(page.data.scene, "ready");
    assert.equal(page.data.vote, "");
    assert.equal(page.data.card, "");
    assert.equal(page.data.history.length, 0);
    assert.equal(calls.length, 0);
    page.exit();
    assert.equal(calls[0].delta, 1);
  });
}

test("复盘可随时完成体验，关闭弹窗仍保留原视角和展开轮次", () => {
  const ctx = setup();
  finish(ctx);
  const p = ctx.openPracticeReplay();
  const view = () => nodes(factory("pages/replay/replay.wxml")(p.data));
  const button = () => view().find(n => n.attr?.bindtap === "openCompletion");
  assert.ok(button());
  p.chooseView(tap({ view: "mine" }));
  p.toggleRound(tap({ id: "round-1" }));
  p.openPlayer(tap({ seat: 3 }));
  assert.equal(button(), undefined);
  p.openCompletion();
  assert.equal(p.data.completionOpen, false);
  p.closePlayer();
  p.openCompletion();
  assert.equal(button(), undefined);
  const modal = view().find(n => n.attr?.role === "dialog");
  assert.match(JSON.stringify(modal), /恭喜，体验完成！.*查看身份.*组队投票.*执行任务.*查看复盘/);
  assert.deepEqual(nodes(modal).filter(n => n.attr?.bindtap === "chooseCompletion")
    .map(n => n.attr["data-action"]), ["create", "lobby", "restart"]);
  p.back();
  assert.ok(button());
  assert.equal(p.data.view, "mine");
  assert.equal(p.data.rounds[0].expanded, true);
  assert.equal(ctx.calls.length, 0);
});

test("完成体验后建房或返回大厅，跳转失败可重试且不会重复发起", () => {
  for (const action of ["create", "lobby"]) {
    const ctx = setup();
    finish(ctx);
    const p = ctx.openPracticeReplay();
    const choose = () => p.chooseCompletion(tap({ action }));
    choose();
    assert.equal(ctx.calls.length, 0);
    p.openCompletion();
    choose();
    ctx.calls.shift().fail();
    assert.equal(ctx.app.homeTabRequest, undefined);
    assert.match(ctx.calls.shift().title, /重试/);
    choose();
    choose();
    assert.deepEqual(ctx.calls.map(c => c.url), ["/pages/lobby/lobby"]);
    assert.equal(ctx.app.homeTabRequest.selected, 0);
    if (action === "create") assert.deepEqual({ ...ctx.app.homeTabRequest.entry }, { mode: "create", board: "classic", capacity: 6 });
    else assert.equal(ctx.app.homeTabRequest.entry, undefined);
  }
});

test("再体验一次只退回原页并重置一局，返回失败不影响普通返回", () => {
  for (const failed of [false, true]) {
    const ctx = setup();
    finish(ctx);
    const p = ctx.openPracticeReplay();
    p.openCompletion();
    p.chooseCompletion(tap({ action: "restart" }));
    const nav = ctx.calls.shift();
    assert.equal(nav.delta, 1);
    if (failed) {
      nav.fail();
      assert.match(ctx.calls.shift().title, /重试/);
      p.closeCompletion();
    }
    p.onUnload();
    ctx.page.onShow();
    ctx.page.onShow();
    assert.equal(ctx.page.data.scene, failed ? "ending" : "ready");
    assert.equal(ctx.page.data.game, failed ? 1 : 2);
    if (!failed) assert.equal(ctx.page.data.history.length, 0);
    assert.equal(ctx.calls.length, 0);
  }
});

test("出牌后可以立即跳过翻牌，切后台与退出会取消定时器", () => {
  const ctx = setup();
  const { click, page, timers, tick } = ctx;
  toMission(ctx);
  click("submitChoice", "value", "success");
  click("confirmChoice");
  tick();
  page.onHide();
  assert.equal(page.data.scene, "result");
  assert.equal(timers.size, 0);
  page.onShow();
  click("dismissCoach");
  click("advance");
  click("restart");
  click("ready");
  click("revealDealtIdentity");
  click("closeDealtIdentity");
  page.onHide();
  assert.equal(timers.size, 0);
  page.onShow();
  assert.equal(timers.size, 1);
  page.onUnload();
  assert.equal(timers.size, 0);
});

test("莫甘娜加练可以改选两种任务牌，结果和公开票数一致且不覆盖原局", () => {
  const ctx = setup();
  finish(ctx);
  const { click, page, timers } = ctx;
  for (const value of ["success", "fail"]) {
    click("practiceEvil");
    assert.equal(page.data.history.length, 0);
    click("submitChoice", "value", "fail");
    click("submitChoice", "value", value);
    click("confirmChoice");
    click("finishQuestReveal");
    assert.equal(timers.size, 0);
    assert.equal(page.data.questTickets.cards.filter(c => c.kind === "fail").length, Number(value === "fail"));
    click("advance");
    assert.equal(page.data.scene, "ending");
    assert.equal(page.data.practice, false);
    assert.equal(page.data.vote, "approve");
    assert.equal(page.data.questRounds[0].result, "failure");
  }
});

test("完成体验后转到大厅的经典六人建房面板，既不静默建房也不重复跳转", () => {
  const ctx = setup();
  const { app, page, calls, click, lobby } = ctx;
  page.createTable();
  assert.equal(calls.length, 0);
  finish(ctx);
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
