const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const { createApp } = require("../server/app");
test('小程序9、11人逆仆由房主在结束流程填写两刀，计分和不计分统一且无其他玩家提交', async () => {
  const { newRoom, enter, command, publicView } = require('../server/engine');
  for (const [board, capacity] of [['classic', 9], ['classic-11', 11]]) for (const enabled of [false, true]) {
    const room = newRoom('123456', 'wx:1', '房主', board, capacity);
    const run = (type, extra = {}) => command(room, room.host, { type, stage: room.stage, ...extra });
    for (let i = 2; i <= capacity; i++) enter(room, `wx:${i}`, `玩家${i}`);
    run('updateSettings', { board, capacity, visible: false, scoreEnabled: enabled });
    room.players.forEach(player => player.ready = true);run('start', { flexible: true });
    const p = page({});p.data.room = publicView(room, room.host);
    const submissions = [];
    p.cmd = async (type, input) => { submissions.push({ type, ...input });run(type, input);p.data.room = publicView(room, room.host); };
    const merlin = room.players.find(player => room.roles[player.uid] === 'merlin');
    const reverse = room.players.find(player => room.roles[player.uid] === 'reverse');
    const choose = (method, dataset) => p[method]({ currentTarget: { dataset } });
    p.finishTools();choose('pickScoreReason', { id: 'assassination' });p.nextResult();
    assert.equal(p.data.resultStep, 'reverse');p.nextResult();assert.equal(p.data.resultStep, 'reverse');
    choose('pickReverseTarget', { seat: 0 });assert.equal(p.data.resultReverseTarget, null);
    choose('pickReverseTarget', { seat: reverse.seat });p.nextResult();
    assert.equal(p.data.resultStep, 'target');
    choose('pickScoreTarget', { seat: merlin.seat });p.nextResult();
    assert.equal(p.data.resultStep, 'review');assert.equal(submissions.length, 0);assert.equal(room.convertedReverse, null);
    p.backResult();p.backResult();assert.equal(p.data.resultReverseTarget, reverse.seat);p.nextResult();p.nextResult();
    p.confirm = async () => false;await p.saveResult();assert.equal(submissions.length, 0);
    p.confirm = async () => true;await p.saveResult();
    assert.deepEqual(submissions[0], { type: 'finishTools', replace: true, reverseTarget: reverse.seat,
      [enabled ? 'scoreReason' : 'funReason']: 'assassination', [enabled ? 'scoreTarget' : 'funTarget']: merlin.seat });
    assert.equal(p.data.room.phase, 'ended');assert.equal(submissions.length, 1);
    const player = room.matchRecord.players.find(player => player.uid === reverse.uid);
    assert.equal(player.faction, 'evil');assert.equal(player.outcome, 'win');
    assert.equal(player.score.status, enabled ? 'scored' : 'excluded');assert.equal(player.score.total, enabled ? 9 : 0);
  }
});

test('小程序通用结束表单直接支持11／12人红蓝兰斯计分，按转换后的阵营结算', async () => {
  const { newRoom, enter, command, publicView } = require('../server/engine');
  for (const capacity of [11, 12]) {
    const room = newRoom('123456', 'wx:1', '房主', 'lancelot', capacity);
    const run = (type, extra = {}) => command(room, room.host, { type, stage: room.stage, ...extra });
    for (let i = 2; i <= capacity; i++) enter(room, `wx:${i}`, `玩家${i}`);
    run('updateSettings', { board: room.board, capacity, visible: false, scoreEnabled: true });
    room.players.forEach(player => player.ready = true);run('start', { flexible: true });
    room.lancelot.conversions = [true];run('beginActivity', { kind: 'conversion' });
    const red = room.players.find(player => room.roles[player.uid] === 'redLancelot');
    const p = page({});p.data.room = publicView(room, room.host);
    const submissions = [];
    p.cmd = async (type, input) => { submissions.push({ type, ...input });run(type, input);p.data.room = publicView(room, room.host); };
    p.finishTools();p.pickScoreReason({ currentTarget: { dataset: { id: 'assassination' } } });p.nextResult();
    assert.equal(p.data.resultStep, 'target');
    p.pickScoreTarget({ currentTarget: { dataset: { seat: red.seat } } });p.nextResult();
    assert.equal(p.data.resultStep, 'review');
    await p.saveResult();
    assert.deepEqual(submissions, [{ type: 'finishTools', replace: true, scoreReason: 'assassination', scoreTarget: red.seat }]);
    assert.equal(p.data.room.phase, 'ended');
    const player = room.matchRecord.players.find(player => player.uid === red.uid);
    assert.equal(player.faction, 'good');assert.equal(player.score.total, 15);
  }
});

function page(api, storage = new Map(), layout, lobby = false, showModal) {
  api = { assetUrl: path => path, ...api };
  let definition;
  const scrolls = [];
  const wx = {
    pageScrollTo: options => scrolls.push(options),
    getStorageSync: (k) => storage.get(k),
    setStorageSync: (k, v) => storage.set(k, v),
    removeStorageSync: (k) => storage.delete(k),
    switchTab() {},
    navigateTo(options) { options.complete?.(); },
    showModal: showModal || ((o) => o.success({ confirm: true })),
  };
  if (layout) wx.createSelectorQuery = () => {
    const query = {
      in() { return query; }, select() { return query; }, selectViewport() { return query; },
      boundingClientRect() { return query; },
      exec(callback) {
        if (layout.callbacks) layout.callbacks.push(callback);
        else callback(layout.rects || [layout.anchor, { height: layout.height }]);
      },
    };
    return query;
  };
  vm.runInNewContext(
    fs.readFileSync(
      require.resolve("../miniprogram/pages/table/controller.js"),
      "utf8",
    ) + "\nPage(module.exports({ lobby: " + lobby + " }));",
    {
      module: { exports: {} },
      require: name => {
        if (name === '../../dialog') return { show: options => wx.showModal(options) };
        if (name === '../../player-card') return require('../miniprogram/player-card');
        if (name === '../../honors') return require('../miniprogram/honors');
        if (name === '../../fun-copy') return require('../miniprogram/fun-copy');
        if (name === '../../room-share') return require('../miniprogram/room-share');
        if (name === '../../public-history') return require('../miniprogram/public-history');
        if (name === './quest-reveal') return require('../miniprogram/pages/table/quest-reveal');
        if (name === './room-setup') {
          const module = { exports: {} };
          vm.runInNewContext(fs.readFileSync(require.resolve('../miniprogram/pages/table/room-setup'), 'utf8'),
            { module, wx, require: name => name === '../../api' ? api : { show: options => wx.showModal(options) } });
          return module.exports;
        }
        if (name === '../../room-swipe') return require('../miniprogram/room-swipe');
        if (name === '../../room-list') return require('../miniprogram/room-list');
        if (name === '../../connection-feedback') return require('../miniprogram/connection-feedback');
        if (name === '../../room-confirmation') return require('../miniprogram/room-confirmation');
        if (name === '../../room-sheet-presentation') return require('../miniprogram/room-sheet-presentation');
        if (name === '../../role-portraits') return require('../miniprogram/role-portraits');
        if (name === '../../avoidance') return require('../miniprogram/avoidance');
        if (name === '../../result-registration') return require('../miniprogram/result-registration');
        if (name !== '../../tab-navigation') return api;
        const module = { exports: {} };
        vm.runInNewContext(fs.readFileSync(require.resolve('../miniprogram/tab-navigation.js'), 'utf8'), { module, wx });
        return module.exports;
      },
      Page: (p) => (definition = p),
      wx,
      setTimeout,
      clearTimeout,
    },
  );
  const p = {
    ...definition,
    scrolls,
    data: structuredClone(definition.data),
    alive: true,
    foreground: true,
    generation: 0,
    setData(data, callback) {
      Object.assign(this.data, data);
      if (callback) callback();
    },
  };
  p.schedule = () => {};
  p.freshPage = (isLobby = false) => page(api, storage, layout, isLobby);
  return p;
}
async function server() {
  const a = createApp({ database: ":memory:", devAuth: true });
  await new Promise((r) => a.server.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + a.server.address().port;
  return {
    setPassword(password) { require("../server/room-password").set(a.store, password); },
    async actor(storage, showModal) {
      let token;
      const api = {
        login: async () => {},
        requestId: randomUUID,
        async request(path, method = "GET", body, id) {
          const r = await fetch(base + path, {
            method,
            headers: {
              Authorization: "Bearer " + token,
              "Content-Type": "application/json",
              ...(id ? { "Idempotency-Key": id } : {}),
            },
            body: body ? JSON.stringify(body) : undefined,
          });
          const data = await r.json();
          if (!r.ok) {
            const e = new Error(data.error);
            e.status = r.status;
            throw e;
          }
          return data;
        },
      };
      token = (await api.request("/api/dev-login", "POST", {})).token;
      return page(api, storage, undefined, false, showModal);
    },
    async close() {
      await new Promise((r) => a.server.close(r));
      a.store.close();
    },
  };
}
test('房间刷新同步板子简称，切换板子和清空房间不残留旧标题', async () => {
  const {newRoom,publicView}=require('../server/engine');
  const source=newRoom('514047','host','子龙','classic',6);
  let boardName='阿瓦隆 · 经典基础';
  const p=page({request:async()=>({...publicView(source,'host'),boardName})});
  p.roomCode='514047';
  await p.refresh();
  assert.equal(p.data.roomNavTitle,'经典基础');
  assert.equal(p.data.room.boardName,boardName);
  boardName='阿瓦隆 · 十二骑士（10人）';
  await p.refresh();
  assert.equal(p.data.roomNavTitle,'十二骑士');
  assert.equal(p.data.room.boardName,boardName);
  boardName='';
  await p.refresh();
  assert.equal(p.data.roomNavTitle,'牌桌');
  p.clearRoom();
  assert.equal(p.data.roomNavTitle,'');
});
test('房间配置测量完成后才显示，重新打开丢弃旧测量并允许测量失败时关闭', () => {
  const layout = { callbacks: [] }, p = page({}, new Map(), layout);
  const rects = [{ width: 390, height: 844 }, { height: 86 }, { height: 300 }, { height: 100 }];
  p.openRoomRules();
  assert.equal(p.data.roomRulesMeasuring, true);
  p.closeRoomRules();
  p.openRoomRules();
  layout.callbacks[0](rects);
  assert.equal(p.data.roomRulesMeasuring, true);
  assert.equal(p.data.roomRulesBodyHeight, 0);
  layout.callbacks[1](rects);
  assert.equal(p.data.roomRulesBodyHeight, 300);
  assert.equal(p.data.roomRulesMeasuring, false);
  p.closeRoomRules();
  p.openRoomRules();
  layout.callbacks[2]([null, null, null, null]);
  assert.equal(p.data.roomRulesMeasuring, false);
  p.closeRoomRules();
  assert.equal(p.data.showRoomRules, false);

  const fallback = page({});
  fallback.openRoomRules();
  assert.equal(fallback.data.roomRulesMeasuring, false);
});
test('重新打开配置后，前一次延迟的渲染回调不能触发测量或提前显示弹层', () => {
  const layout = { callbacks: [] }, p = page({}, new Map(), layout), renders = [];
  p.setData = function(patch, callback) {
    Object.assign(this.data, patch);
    if (callback) renders.push(callback);
  };
  p.openRoomRules();
  p.closeRoomRules();
  p.openRoomRules();
  renders.shift()();
  assert.equal(layout.callbacks.length, 0);
  assert.equal(p.data.roomRulesMeasuring, true);
  renders.shift()();
  assert.equal(layout.callbacks.length, 1);
  layout.callbacks[0]([{ width: 390, height: 844 }, { height: 86 }, { height: 300 }, { height: 100 }]);
  assert.equal(p.data.roomRulesMeasuring, false);
});
test('游戏弹层原生测量随展开状态更新，关闭、换阶段和后台后的旧回调不再写入高度', () => {
  const layout={callbacks:[]},p=page({},new Map(),layout);
  const rects=[{width:390,height:844},{height:76},{height:900},{height:100}];
  p.data.room={code:'123456',stage:'stage1',me:{seat:1}};
  p.data.fairyResult={revision:1};
  p.syncProcessSheetLayout();
  p.setProcessData({fairyResultRevealed:true});
  assert.equal(layout.callbacks.length,2);
  layout.callbacks[0](rects);assert.equal(p.data.processBodyHeight,0);
  layout.callbacks[1](rects);assert.equal(p.data.processBodyHeight,580);
  p.syncProcessSheetLayout();p.data.fairyResult=null;
  layout.callbacks[2]([{...rects[0]},rects[1],{height:100},rects[3]]);assert.equal(p.data.processBodyHeight,580);
  p.data.fairyResult={revision:2};p.syncProcessSheetLayout();p.data.room.stage='stage2';
  layout.callbacks[3](rects);assert.equal(p.data.processBodyHeight,580);
  p.syncProcessSheetLayout();p.foreground=false;
  layout.callbacks[4]([{...rects[0]},rects[1],{height:100},rects[3]]);assert.equal(p.data.processBodyHeight,580);
});
test('收牌先清空秘密，再按入口实际位置飞回；切后台或过期测量不会重绘', () => {
  const layout = { callbacks: [] };
  const p = page({}, new Map([["identityEntryHintSeen", true]]), layout);
  p.data.room = dealtRoom();
  const open = () => Object.assign(p.data, { dealtIdentityDialog: true, dealtIdentitySecret: { role: "梅林" } });
  const rects = [
    { left: 50, top: 150, width: 250, height: 380 },
    { left: 290, top: 88, width: 80, height: 44, bottom: 132 },
    { height: 800 },
  ];
  open();
  p.closeDealtIdentity();
  assert.equal(p.data.dealtIdentitySecret, null);
  assert.equal(p.data.dealClosing, true);
  p.closeDealtIdentity();
  assert.equal(layout.callbacks.length, 1);
  layout.callbacks[0](rects);
  assert.equal(p.data.dealFlightStyle, "--deal-x:155px;--deal-y:-230px;");
  p.finishDealFlight({ detail: { animationName: "deal-land" } });
  assert.equal(p.data.dealtIdentityDialog, true);
  p.finishDealFlight({ detail: { animationName: "deal-stow" } });
  assert.equal(p.data.dealtIdentityDialog, false);
  open();
  p.closeDealtIdentity();
  p.onHide();
  layout.callbacks[1](rects);
  assert.equal(p.data.dealFlightStyle, "");
  assert.equal(p.data.dealtIdentityDialog, false);
});
test('换牌收起只确认已读的版本，旧动画回调不能确认下一张牌', () => {
  const layout = { callbacks: [] }, p = page({}, new Map(), layout);
  p.data.room = dealtRoom();
  const sent = [];
  p.cmd = (type, {revision}) => sent.push([type, revision]);
  const open = revision => Object.assign(p.data, {
    identityChange: {identityRevision:revision}, dealtIdentitySecret: {role:"红猎人"},
  });
  open(1);
  p.closeDealtIdentity();
  assert.equal(p.data.dealtIdentitySecret,null);
  assert.equal(sent.length,0);
  p.onHide();
  p.foreground=true;
  open(2);
  layout.callbacks[0]([null,null,null]);
  assert.equal(sent.length,0);
  p.closeDealtIdentity();
  layout.callbacks[1]([null,null,null]);
  p.finishDealFlight({detail:{animationName:"deal-stow"}});
  assert.deepEqual(sent,[["ackIdentity",2]]);
});
async function settle(p) {
  while (p.data.busy) await new Promise((r) => setTimeout(r, 1));
  assert.equal(p.data.error, "");
}
async function cmd(p, type, extra = {}) {
  p.cmd(type, extra);
  await settle(p);
}
function dealtRoom(overrides = {}) {
  return { code: "123456", game: 1, phase: "tools", stage: "deal-1", flexible: true,
    capacity: 6, players: [{ seat: 1, name: "甲" }], me: { seat: 1, identityRevision: 0 },
    team: [], history: [], ...overrides };
}
test('初始身份视野补充当前公开资料，头像失败与资料刷新同步，遮盖后清空私密关联', async () => {
  const room = dealtRoom({ players: [{ seat: 1, name: '自己' }, { seat: 3, name: '林间', avatarUrl: '/api/avatars/fox', role: '不能推断的角色' }, { seat: 5, name: '不可见玩家' }] });
  const storage = new Map();
  const p = page({ assetUrl: url => 'https://table.example' + url, request: async path => structuredClone(path.endsWith('/private')
    ? { stage: room.stage, role: '梅林', faction: '好人阵营', information: '你看见的举手座位：3（莫德雷德不在视野中）' } : room) }, storage);
  p.roomCode = room.code;
  await p.refresh();
  assert.equal(p.data.dealtIdentitySecret, null);
  await p.revealDealtIdentity();
  let visible = p.data.dealtIdentitySecret.vision.players;
  assert.equal(visible.length, 1);
  assert.equal(visible[0].name, '林间');
  assert.equal(visible[0].role, '');
  const oldUrl = visible[0].avatarUrl;
  assert.equal(oldUrl, 'https://table.example/api/avatars/fox');
  p.seatAvatarError({ currentTarget: { dataset: { seat: 3, url: oldUrl } } });
  assert.equal(p.data.dealtIdentitySecret.vision.players[0].avatarFailed, true);
  await p.refresh();
  assert.equal(p.data.dealtIdentitySecret.vision.players[0].avatarFailed, true);
  room.players[1].name = '新的完整昵称'; room.players[1].avatarUrl = '/api/avatars/new';
  await p.refresh();
  visible = p.data.dealtIdentitySecret.vision.players;
  assert.equal(visible[0].name, '新的完整昵称');
  assert.equal(visible[0].avatarInitial, '新');
  assert.equal(visible[0].avatarFailed, false);
  p.seatAvatarError({ currentTarget: { dataset: { seat: 3, url: oldUrl } } });
  assert.equal(p.data.dealtIdentitySecret.vision.players[0].avatarFailed, false);
  p.closeDealtIdentity();
  assert.equal(p.data.dealtIdentitySecret, null);
  assert.doesNotMatch(JSON.stringify([...storage]), /林间|新的完整昵称|举手座位/);
});
test("身份历程默认展开最近旧身份，关闭保留当前卡，遮盖和后台清空历程", async () => {
  const room = dealtRoom({ me: { seat: 1, identityRevision: 1 } });
  const history = [{ id: 1, current: true, role: "觉醒红刀客", faction: "坏人阵营" },
    { id: 0, current: false, initial: true, role: "红兰斯洛特", faction: "坏人阵营", information: "旧视野" }];
  const storage = new Map();
  const p = page({ request: async path => structuredClone(path.endsWith('/private') ? { stage: room.stage, faction: "坏人阵营", identityHistory: history } : room) }, storage);
  p.roomCode = room.code; p.data.room = structuredClone(room);
  await p.reveal(); p.openIdentityHistory();
  assert.equal(p.data.identityHistoryOpen, true);
  assert.equal(p.data.identityHistoryExpandedId, 0);
  assert.equal(p.data.secret.identityHistory[1].factionTone, "evil");
  p.toggleIdentityHistory({ currentTarget: { dataset: { id: "0" } } });
  assert.equal(p.data.identityHistoryExpandedId, null);
  p.closeIdentityHistory();
  assert.equal(p.data.revealed, true);
  p.openIdentityHistory(); p.data.busy = true; p.data.network = false;
  p.hideIdentityHistory();
  assert.equal(p.data.identityHistoryOpen, false);
  assert.equal(p.data.secret, null);
  p.data.busy = false; p.data.network = true;
  await p.reveal(); p.openIdentityHistory(); p.onHide();
  assert.equal(p.data.identityHistoryOpen, false);
  assert.equal(p.data.secret, null);
  assert.doesNotMatch(JSON.stringify([...storage]), /红兰斯洛特|旧视野/);
  p.foreground = true; await p.reveal(); p.openIdentityHistory();
  room.stage = "new-stage"; await p.refresh();
  assert.equal(p.data.identityHistoryOpen, false);
  assert.equal(p.data.secret, null);
});
test("座位头像失败回退跨刷新和换座保留，新头像可加载，选人及展开状态保持", async () => {
  let room = dealtRoom({ phase: "proposal", flexible: false, leader: 1,
    players: [{ seat: 1, name: "甲", isHost: true, avatarUrl: "/api/avatars/a" }, { seat: 2, name: "乙" }] });
  const p = page({ request: async () => structuredClone(room), assetUrl: path => "https://table.example" + path });
  p.roomCode = room.code;
  await p.refresh();
  const url = p.data.seats[0].avatarUrl;
  assert.equal(url, "https://table.example/api/avatars/a");
  assert.equal(p.data.seats[1].avatarInitial, "乙");
  assert.equal(p.data.seats[2].avatarInitial, "+");
  p.toggleProposalSeat({ currentTarget: { dataset: { seat: 2 } } });
  p.setData({ seatsExpanded: false });
  p.seatAvatarError({ currentTarget: { dataset: { seat: 1, url } } });
  await p.refresh();
  assert.equal(p.data.seats[0].avatarFailed, true);
  assert.deepEqual(Array.from(p.data.selected), [2]);
  assert.equal(p.data.seats[1].selected, true);
  assert.equal(p.data.seatsExpanded, false);
  room.players[0].seat = 4;
  await p.refresh();
  assert.equal(p.data.seats[0].avatarUrl, "");
  assert.equal(p.data.seats[3].avatarUrl, url);
  assert.equal(p.data.seats[3].avatarFailed, true);
  room.players[0].avatarUrl = "/api/avatars/b";
  await p.refresh();
  assert.equal(p.data.seats[3].avatarFailed, false);
  p.seatAvatarError({ currentTarget: { dataset: { seat: 4, url } } });
  assert.equal(p.data.seats[3].avatarFailed, false);
  room.players[0].avatarUrl = "/api/avatars/a";
  await p.refresh();
  assert.equal(p.data.seats[3].avatarFailed, false);
  room.players[0].avatarUrl = null;
  await p.refresh();
  assert.equal(p.data.seats[3].avatarUrl, "");
  assert.equal(p.data.seats[3].avatarInitial, "甲");
});
test("首次发牌自动遮盖提醒且不读取身份，稍后查看后刷新不重弹、下一局再提醒", async () => {
  let room = dealtRoom(), reads = 0;
  const storage = new Map();
  const api = { request: async path => {
    if (path.endsWith("/private")) { reads++; return { stage: room.stage, role: "梅林", information: "秘密视野" }; }
    return structuredClone(room);
  } };
  const p = page(api, storage);
  p.roomCode = room.code;
  await p.refresh();
  assert.equal(p.data.dealtIdentityDialog, true);
  assert.equal(p.data.dealtIdentitySecret, null);
  assert.equal(reads, 0);
  p.closeDealtIdentity();
  await p.refresh();
  assert.equal(p.data.dealtIdentityDialog, false);
  const resumed = page(api, storage);
  resumed.roomCode = room.code;
  await resumed.refresh();
  assert.equal(resumed.data.dealtIdentityDialog, false);
  await resumed.reveal();
  assert.equal(resumed.data.secret.role, "梅林");
  assert.equal(JSON.stringify([...storage]).includes("梅林"), false);
  room = dealtRoom({ game: 2, stage: "deal-2" });
  await resumed.refresh();
  assert.equal(resumed.data.dealtIdentityDialog, true);
  assert.equal(resumed.data.secret, null);
});
test("身份入口教学等按钮可见才显示，关闭或后续对局不重复教学", async () => {
  const storage = new Map(), room = dealtRoom();
  const layout = { height: 667, anchor: { top: -50, bottom: -6, height: 44 } };
  const p = page({ request: async () => structuredClone(room) }, storage, layout);
  p.roomCode = room.code;
  await p.refresh();
  p.closeDealtIdentity();
  assert.equal(p.data.identityHintVisible, false);
  assert.equal(storage.has("identityEntryHintSeen"), false);
  Object.assign(layout.anchor, { top: 100, bottom: 144 });
  p.data.showRoomRules = true;
  p.onPageScroll();
  assert.equal(p.data.identityHintVisible, false);
  p.data.showRoomRules = false;
  p.onPageScroll();
  assert.equal(p.data.identityHintVisible, true);
  assert.equal(storage.get("identityEntryHintSeen"), true);
  p.dismissIdentityHint();
  room.game++; room.stage = "deal-2";
  await p.refresh();
  p.closeDealtIdentity();
  assert.equal(p.data.identityHintVisible, false);
});
test("身份揭示请求在关闭、后台或换局后返回都不能泄露旧身份", async () => {
  for (const reason of ["close", "background", "rematch"]) {
    let finish;
    const room = dealtRoom();
    const p = page({ request: path => path.endsWith("/private")
      ? new Promise(resolve => { finish = resolve; }) : Promise.resolve(structuredClone(room)) });
    p.roomCode = room.code;
    await p.refresh();
    const read = p.revealDealtIdentity();
    if (reason === "close") p.closeDealtIdentity();
    if (reason === "background") p.onHide();
    if (reason === "rematch") { room.game++; room.stage = "deal-2"; await p.refresh(); }
    finish({ stage: "deal-1", role: "梅林", information: "秘密视野" });
    await read;
    assert.equal(p.data.dealtIdentitySecret, null, reason);
    assert.equal(p.data.secret, null, reason);
  }
});
test("身份揭示后关闭立即清空秘密，后台恢复不重弹；旁观、结束、换牌和旧顺序模式不弹首次提醒", async () => {
  let room = dealtRoom();
  const p = page({ request: async path => path.endsWith("/private")
    ? { stage: room.stage, role: "梅林", faction: "好人阵营", information: "秘密视野" } : structuredClone(room) });
  p.roomCode = room.code;
  await p.refresh(); await p.revealDealtIdentity();
  assert.equal(p.data.dealtIdentitySecret.role, "梅林");
  p.closeDealtIdentity();
  assert.equal(p.data.dealtIdentitySecret, null);
  p.onHide(); p.foreground = true; await p.refresh();
  assert.equal(p.data.dealtIdentityDialog, false);
  for (const override of [{ me: { seat: null } }, { phase: "ended" }, { phase: "terminated" }, { flexible: false }, { me: { seat: 1, identityRevision: 1 } }]) {
    room = dealtRoom({ game: 3, stage: "deal-3", ...override });
    await p.refresh();
    assert.equal(p.data.dealtIdentityDialog, false);
  }
});
test("新建房间的设置草稿只在确认后经 HTTP 更新，关闭后保留服务端配置", async () => {
  const a = await server();
  try {
    const p = await a.actor();
    p.setData({ name: "房主", capacity: 8, boardId: "classic", loading: false });
    p.create();
    await settle(p);
    assert.equal(p.data.showRoomSettings, true);
    assert.equal(p.data.roomSetupHint, true);
    const change = (key, value) => p.changeRoomSetup({ currentTarget: { dataset: { key } }, detail: { value } });
    change("fairyEnabled", false);
    change("recordPurpose", false);
    await p.refresh();
    assert.equal(p.data.room.fairyEnabled, true);
    assert.equal(p.data.roomSetupRows[0].enabled, false);
    await p.confirmRoomSetup();
    assert.equal(p.data.showRoomSettings, false);
    assert.equal(p.data.roomSetupHint, false);
    assert.equal(p.data.room.fairyEnabled, false);
    assert.equal(p.data.room.recordSettings.purpose, "test");
    await p.refresh();
    assert.equal(p.data.showRoomSettings, false);
    p.create();
    await settle(p);
    assert.equal(p.data.showRoomSettings, true);
    assert.equal(p.data.roomSetupHint, false);
    change("fairyEnabled", false);
    p.closeRoomSetup();
    await p.refresh();
    assert.equal(p.data.room.fairyEnabled, true);
    assert.equal(p.data.showRoomSettings, false);
  } finally { await a.close(); }
});
test("建房开关经真实 HTTP 验证后才点亮，丢弃草稿不写入，密码变更后须重新验证", async () => {
  const a = await server();
  try {
    const dialogs = [], storage = new Map();
    let password = "wrong";
    a.setPassword("first-secret");
    const p = await a.actor(storage, async options => {
      dialogs.push(options);
      return { confirm: true, password };
    });
    p.setData({ name: "房主", capacity: 6, boardId: "classic", loading: false });
    p.create();
    await settle(p);
    const toggle = (key, value = true) => p.changeRoomSetup({ currentTarget: { dataset: { key } }, detail: { value } });
    const enabled = key => p.data.roomSetupRows.find(row => row.key === key).enabled;
    await toggle("scoreEnabled");
    assert.equal(dialogs.at(-1).content, "内部玩家密码错误，请重新输入");
    assert.equal(enabled("scoreEnabled"), false);
    password = "first-secret";
    await toggle("scoreEnabled");
    assert.equal(enabled("scoreEnabled"), true);
    p.closeRoomSetup();
    await p.refresh();
    assert.equal(p.data.room.scoreSettings.enabled, false);
    p.openRoomSetup();
    await toggle("recordPurpose", false);
    await toggle("badgeEnabled");
    await p.refresh();
    assert.equal(enabled("badgeEnabled"), true);
    assert.equal(p.data.room.badgeSettings.enabled, false);
    a.setPassword("second-secret");
    await p.confirmRoomSetup();
    assert.match(dialogs.at(-1).content, /验证已失效/);
    assert.equal(enabled("badgeEnabled"), false);
    assert.equal(enabled("recordPurpose"), false);
    password = "second-secret";
    await toggle("recordPurpose", true);
    await toggle("badgeEnabled");
    await toggle("scoreEnabled");
    const before = dialogs.length;
    await p.confirmRoomSetup();
    assert.equal(dialogs.length, before);
    assert.equal(p.data.showRoomSettings, false);
    assert.equal(p.data.room.badgeSettings.enabled, true);
    assert.equal(p.data.room.scoreSettings.enabled, true);
    assert.doesNotMatch(JSON.stringify([p.data, ...storage]), /first-secret|second-secret|settingsProofs/);
  } finally { await a.close(); }
});
test("六个小程序页面控制器经真实HTTP完成一局并同房重开", async () => {
  const a = await server();
  try {
    const ps = [];
    for (let i = 0; i < 6; i++) ps.push(await a.actor());
    ps[0].setData({ name: "房主", loading: false });
    ps[0].create();
    await settle(ps[0]);
    const code = ps[0].roomCode;
    for (let i = 1; i < 6; i++) {
      ps[i].setData({ name: "玩家" + i, code, loading: false });
      ps[i].join();
      await settle(ps[i]);
    }
    const refresh = () => Promise.all(ps.map((p) => p.refresh()));
    await refresh();
    await Promise.all(ps.map((p) => cmd(p, "ready", { ready: true })));
    await cmd(ps[0], "start");
    await refresh();
    for (const p of ps) {
      assert.equal(p.data.revealed, false);
      await p.reveal();
      assert.ok(p.data.secret.role);
      await cmd(p, "submit", { value: "confirm" });
      assert.equal(p.data.secret, null);
    }
    await cmd(ps[0], "advance");
    await refresh();
    for (let q = 0; q < 3; q++) {
      const r = ps[0].data.room,
        leader = ps.find((p) => p.data.room.me.seat === r.leader);
      await cmd(leader, "propose", {
        team: Array.from({ length: r.teamSize }, (_, i) => i + 1),
      });
      await cmd(ps[0], "advance");
      await refresh();
      await Promise.all(ps.map((p) => cmd(p, "submit", { value: "approve" })));
      await cmd(ps[0], "advance");
      await cmd(ps[0], "advance");
      await refresh();
      for (const p of ps) {
        await p.reveal();
        const value = p.data.choiceButtons.some((b) => b.value === "success")
          ? "success"
          : "confirm";
        await cmd(p, "submit", { value });
      }
      await cmd(ps[0], "advance");
      await cmd(ps[0], "advance");
      await refresh();
    }
    assert.equal(ps[0].data.room.phase, "assassination");
    const roles = [];
    for (const p of ps) {
      await p.reveal();
      roles.push({ p, role: p.data.secret.role });
    }
    const target = roles.find((r) => r.role === "亚瑟的忠臣").p.data.room.me
      .seat;
    for (const { p, role } of roles)
      await cmd(p, "submit", { value: role === "刺客" ? target : "confirm" });
    await cmd(ps[0], "advance");
    await refresh();
    for (const p of ps) assert.equal(p.data.room.result.winner, "good");
    await cmd(ps[0], "rematch");
    await refresh();
    assert.ok(
      ps.every((p) => p.data.room.phase === "lobby" && !p.data.revealed),
    );
  } finally {
    await a.close();
  }
});
test("身份请求延迟到切后台之后，不能重新揭牌", async () => {
  let resolve;
  const p = page({ request: () => new Promise((r) => (resolve = r)) });
  p.roomCode = "123456";
  p.setData({ room: { stage: "s" }, network: true });
  const request = p.reveal();
  p.onHide();
  resolve({ stage: "s", role: "梅林", action: { choices: ["confirm"] } });
  await request;
  assert.equal(p.data.secret, null);
  assert.equal(p.data.revealed, false);
});
test("服务器已落库但确认丢失：保留编号并重试，不提前报成功", async () => {
  let attempts = 0;
  const ids = [];
  const p = page({
    login: async () => {},
    requestId: () => "fixed-request-12345",
    request: async (path, method, data, id) => {
      ids.push(id);
      if (++attempts === 1) throw new Error("连接中断");
      return { code: "123456" };
    },
  });
  p.refresh = async () => {};
  await p.mutate("/api/rooms", { name: "甲" }, "enter");
  assert.equal(p.data.notice, "");
  assert.ok(p.pending);
  await p.retry();
  assert.equal(p.pending, null);
  assert.equal(ids[0], ids[1]);
  assert.equal(p.data.notice, "");
  assert.equal(p.data.serverConnected, true);
});
test("后台旧公共响应不能覆盖较新阶段", async () => {
  const resolves = [];
  const p = page({ request: () => new Promise((r) => resolves.push(r)) });
  p.roomCode = "123456";
  const old = p.refresh(),
    fresh = p.refresh();
  const view = (stage) => ({
    stage,
    capacity: 6,
    players: [],
    team: [],
    history: [],
    me: { seat: 1 },
  });
  resolves[1](view("new"));
  await fresh;
  resolves[0](view("old"));
  await old;
  assert.equal(p.data.room.stage, "new");
});

test("确认弹窗期间阶段变化，不把旧确认提交到新阶段", async () => {
  const p = page({});
  let resolve;
  let called = false;
  p.setData({ room: { stage: "old" } });
  p.confirm = () => new Promise((r) => (resolve = r));
  p.cmd = () => (called = true);
  const pending = p.terminate();
  p.setData({ room: { stage: "new" } });
  resolve(true);
  await pending;
  assert.equal(called, false);
  assert.ok(p.data.error.includes("阶段已变化"));
});

test("应用重启可恢复未确认的建房请求，且不持久化秘密动作", async () => {
  const storage = new Map();
  const ids = [];
  let first = true;
  const api = {
    login: async () => {},
    requestId: () => "restart-safe-request",
    request: async (path, method, data, id) => {
      if (path === "/api/boards") return { boards: [] };
      ids.push(id);
      if (first) {
        first = false;
        throw new Error("响应丢失");
      }
      return { code: "123456" };
    },
  };
  const p = page(api, storage);
  p.refresh = async () => {};
  await p.mutate("/api/rooms", { name: "甲" }, "enter");
  assert.ok(storage.has("pendingEntry"));
  const resumed = page(api, storage);
  resumed.refresh = async () => {};
  await resumed.bootstrap();
  assert.equal(ids[0], ids[1]);
  assert.equal(resumed.roomCode, "123456");
  assert.equal(storage.has("pendingEntry"), false);
  const secret = page(
    {
      ...api,
      request: async () => {
        throw new Error("响应丢失");
      },
    },
    storage,
  );
  await secret.mutate("/api/rooms/123456/commands", {
    type: "submit",
    value: "fail",
  });
  assert.equal(storage.has("pendingEntry"), false);
});

for (const [board, count] of [
  ["classic-11", 11],
  ["shadow-assist", 12],
]) {
  test(`${count}个页面经HTTP贯通${board}至结算和重开`, async () => {
    const a = await server();
    try {
      const ps = [];
      for (let i = 0; i < count; i++) ps.push(await a.actor());
      ps[0].setData({
        name: "房主",
        loading: false,
        boardId: board,
        capacity: count,
      });
      ps[0].create();
      await settle(ps[0]);
      for (let i = 1; i < count; i++) {
        ps[i].setData({
          name: "玩家" + i,
          code: ps[0].roomCode,
          loading: false,
        });
        ps[i].join();
        await settle(ps[i]);
      }
      const refresh = () => Promise.all(ps.map((p) => p.refresh()));
      await refresh();
      await Promise.all(ps.map((p) => cmd(p, "ready", { ready: true })));
      await cmd(ps[0], "start");
      await refresh();
      const cards = [];
      for (const p of ps) {
        await p.reveal();
        cards.push({
          p,
          role: p.data.secret.role,
          side: p.data.secret.faction,
        });
        await cmd(p, "submit", { value: "confirm" });
      }
      await cmd(ps[0], "advance");
      await refresh();
      const good = cards
        .filter((c) => c.side === "好人阵营")
        .map((c) => c.p.data.room.me.seat);
      for (let q = 0; q < 3; q++) {
        const r = ps[0].data.room,
          leader = ps.find((p) => p.data.room.me.seat === r.leader);
        await cmd(leader, "propose", { team: good.slice(0, r.teamSize) });
        await cmd(ps[0], "advance");
        await refresh();
        await Promise.all(
          ps.map((p) => cmd(p, "submit", { value: "approve" })),
        );
        await cmd(ps[0], "advance");
        await cmd(ps[0], "advance");
        await refresh();
        for (const p of ps) {
          await p.reveal();
          const value = p.data.choiceButtons.some((b) => b.value === "success")
            ? "success"
            : "confirm";
          await cmd(p, "submit", { value });
        }
        await cmd(ps[0], "advance");
        await cmd(ps[0], "advance");
        await refresh();
      }
      if (board === "classic-11") {
        assert.equal(ps[0].data.room.phase, "reverseStrike");
        const reverse = cards.find((c) => c.role === "逆仆");
        const assassin = cards.find((c) => c.role === "刺客");
        for (const p of ps)
          await cmd(p, "submit", {
            value: p === assassin.p ? reverse.p.data.room.me.seat : "confirm",
          });
        await cmd(ps[0], "advance");
        await refresh();
        await reverse.p.reveal();
        assert.equal(reverse.p.data.secret.faction, "坏人阵营");
        const merlin = cards.find((c) => c.role === "梅林");
        for (const p of ps)
          await cmd(p, "submit", {
            value: p === assassin.p ? merlin.p.data.room.me.seat : "confirm",
          });
        await cmd(ps[0], "advance");
        assert.equal(ps[0].data.room.result.winner, "evil");
      } else {
        assert.equal(ps[0].data.room.phase, "offlineFinal");
        await cmd(ps[0], "closeOffline");
        assert.equal(ps[0].data.room.result.winner, null);
      }
      await cmd(ps[0], "rematch");
      await refresh();
      assert.ok(
        ps.every((p) => p.data.room.phase === "lobby" && !p.data.revealed),
      );
    } finally {
      await a.close();
    }
  });
}

test("新邀请不会被本地旧房间覆盖，首次昵称直接在目标房间填写", async () => {
  const storage = new Map([["roomCode", "111111"]]);
  const paths = [];
  const p = page(
    {
      login: async () => {},
      request: async (path) => {
        paths.push(path);
        if (path === "/api/boards") return { boards: [] };
        if (path === "/api/rooms/222222/invitation") return { code: "222222", createdAt: 123, phase: "lobby", isMember: false, boardName: "阿瓦隆", capacity: 6, occupied: 1 };
        if (path === "/api/me/profile") return { nickname: "新朋友", nicknameConfirmed: false, version: 0 };
        throw new Error("不应自动进入旧房间");
      },
    },
    storage,
  );
  p.inviteCode = "222222";
  await p.bootstrap();
  assert.equal(p.data.room, null);
  assert.equal(storage.get("invitedRoom"), undefined);
  assert.equal(p.data.invitation.code, "222222");
  assert.equal(p.data.invitationNeedsName, true);
  assert.equal(p.data.code, "222222");
  assert.ok(!paths.includes("/api/rooms/111111"));
});

test("真实 HTTP 邀请完成首次昵称确认，后续点击另一房间邀请自动加入并保留原座位", async () => {
  const a = await server();
  try {
    const host = await a.actor();
    await host.mutate('/api/rooms', { name: '子龙', confirmNickname: true, profileVersion: 0 }, 'enter');
    const firstRoom = host.data.room;
    const friend = await a.actor(new Map([['roomCode', '111111']]));
    friend.inviteCode = firstRoom.code;
    friend.inviteInstance = String(firstRoom.createdAt);
    friend.inviteBound = true;
    await friend.bootstrap();
    assert.equal(friend.data.invitationNeedsName, true);
    assert.equal(friend.data.room, null);
    await friend.submitInvitation({ detail: { value: { nickname: '晚风' } } });
    assert.equal(friend.data.room.code, firstRoom.code);
    assert.equal(friend.data.room.me.name, '晚风');
    assert.equal(friend.data.room.me.seat, 2);
    assert.equal(friend.data.room.me.ready, false);
    assert.equal(friend.data.nicknameSetup, false);
    await host.mutate('/api/rooms', { name: '子龙', board: 'knights', capacity: 12 }, 'enter');
    const secondRoom = host.data.room;
    const invitedAgain = friend.freshPage();
    invitedAgain.inviteCode = secondRoom.code;
    invitedAgain.inviteInstance = String(secondRoom.createdAt);
    invitedAgain.inviteBound = true;
    await invitedAgain.bootstrap();
    assert.equal(invitedAgain.data.room.code, secondRoom.code);
    assert.equal(invitedAgain.data.room.me.name, '晚风');
    assert.equal(invitedAgain.data.invitationNeedsName, false);
    const returning = friend.freshPage();
    returning.inviteCode = firstRoom.code;
    await returning.bootstrap();
    assert.equal(returning.data.room.me.seat, 2);
    assert.equal(returning.data.room.players.length, 2);
  } finally { await a.close(); }
});
test("先选人数：自动匹配可用板子，切板不改变人数", async () => {
  const a = await server();
  try {
    const p = await a.actor();
    await p.bootstrap();
    assert.deepEqual(Array.from(p.data.capacities), [5, 6, 7, 8, 9, 10, 11, 12, 13]);
    assert.equal(p.data.availableBoards.length, 1);
    p.pickCapacity({ currentTarget: { dataset: { capacity: 5 } } });
    assert.equal(p.data.boardId, "classic");
    assert.equal(p.data.capacity, 5);
    assert.equal(p.data.boardRoleConfiguration[0].roles, "梅林，派西维尔，忠臣");
    assert.equal(p.data.boardRoleConfiguration[1].roles, "莫甘娜，刺客");
    p.pickCapacity({ currentTarget: { dataset: { capacity: 12 } } });
    assert.deepEqual(
      Array.from(p.data.availableBoards, (b) => b.id),
      ["classic-court", "shadow-assist", "chaos", "knights", "lancelot", "queens"],
    );
    p.pickBoard({ currentTarget: { dataset: { index: 1 } } });
    assert.equal(p.data.capacity, 12);
    assert.equal(p.data.boardAssisted, true);
    p.pickCapacity({ currentTarget: { dataset: { capacity: 6 } } });
    assert.equal(p.data.boardId, "classic");
    assert.equal(p.data.boardAssisted, false);
    p.pickCapacity({ currentTarget: { dataset: { capacity: 11 } } });
    assert.equal(p.data.boardId, "classic-11");
    p.pickCapacity({ currentTarget: { dataset: { capacity: 13 } } });
    assert.equal(p.data.boardId, "knights-13");
    assert.deepEqual(Array.from(p.data.availableBoards, b => b.id), ["knights-13"]);
    assert.ok(p.data.boardRoleConfiguration[0].roles.includes("忠臣×3"));
  } finally {
    await a.close();
  }
});

test("9人可选逆仆、经典基础或剑栏之战，经典入口按四忠臣配置创建房间", async () => {
  const a = await server();
  try {
    const p = await a.actor();
    await p.bootstrap();
    p.selectCapacity(9);
    assert.deepEqual(Array.from(p.data.availableBoards, board => board.id), ["classic", "classic-court", "camlann"]);
    assert.equal(p.data.boardName, "阿瓦隆 · 9人逆仆");
    p.pickBoard({ currentTarget: { dataset: { index: 1 } } });
    assert.equal(p.data.capacity, 9);
    assert.equal(p.data.boardName, "阿瓦隆 · 经典基础");
    assert.equal(p.data.boardRoleConfiguration[0].roles, "梅林，派西维尔，忠臣×4");
    assert.equal(p.data.boardRoleConfiguration[1].roles, "莫德雷德，莫甘娜，刺客");
    p.setData({ entryMode: "create" });
    p.submitEntry({ detail: { value: { nickname: "九人房主" } } });
    await settle(p);
    assert.equal(p.data.room.board, "classic-court");
    assert.equal(p.data.room.capacity, 9);
    assert.equal(p.data.room.roleConfiguration[0].roles, "梅林，派西维尔，忠臣×4");
  } finally {
    await a.close();
  }
});

test("11/12人可选红蓝兰斯并按人数创建房间，切换人数保留板子", async () => {
  const a = await server();
  try {
    for (const capacity of [11, 12]) {
      const p = await a.actor();
      await p.bootstrap();
      p.selectCapacity(11);
      p.pickBoard({ currentTarget: { dataset: { index: p.data.availableBoards.findIndex(board => board.id === "lancelot") } } });
      p.selectCapacity(capacity);
      assert.equal(p.data.boardId, "lancelot");
      assert.equal(p.data.boardName, "阿瓦隆 · 红蓝兰斯");
      assert.equal(p.data.boardRoleConfiguration[0].roles, "梅林，派西维尔，忠臣×4，蓝兰斯洛特");
      assert.equal(p.data.boardRoleConfiguration[1].roles, `莫德雷德，莫甘娜，刺客，${capacity === 12 ? "奥伯伦，" : ""}红兰斯洛特`);
      p.setData({ entryMode: "create" });
      p.submitEntry({ detail: { value: { nickname: "兰斯房主" } } });
      await settle(p);
      assert.equal(p.data.room.board, "lancelot");
      assert.equal(p.data.room.capacity, capacity);
      assert.equal(p.data.room.players.length, 1);
    }
  } finally {
    await a.close();
  }
});

test("11人红蓝兰斯经HTTP发牌和转换，只有两名兰斯收到私密阵营变化并可确认", async () => {
  const a = await server();
  try {
    const players = [];
    for (let i = 0; i < 11; i++) players.push(await a.actor());
    const host = players[0];
    await host.mutate("/api/rooms", { name: "兰斯房主", board: "lancelot", capacity: 11 }, "enter");
    for (const [index, player] of players.slice(1).entries()) {
      player.setData({ name: "玩家" + index, code: host.roomCode, loading: false });
      player.join();
      await settle(player);
    }
    const refresh = () => Promise.all(players.map(player => player.refresh()));
    await refresh();
    for (const player of players) await cmd(player, "ready", { ready: true });
    await host.refresh();
    assert.equal(host.data.canStart, true);
    await host.start(); await settle(host); await refresh();
    const cards = [];
    for (const player of players) {
      await player.reveal();
      cards.push({ player, role: player.data.secret.role });
      player.mask();
    }
    const blue = cards.find(card => card.role === "蓝兰斯洛特").player;
    const red = cards.find(card => card.role === "红兰斯洛特").player;
    for (let i = 0; i < 7; i++) {
      await cmd(host, "beginActivity", { kind: "conversion" });
      await refresh();
      if (blue.data.room.me.identityChanged) break;
    }
    assert.equal(blue.data.room.me.identityChanged, true);
    assert.equal(red.data.room.me.identityChanged, true);
    assert.ok(players.filter(player => ![blue, red].includes(player)).every(player => !player.data.room.me.identityChanged));
    for (const [player, faction] of [[blue, "坏人阵营"], [red, "好人阵营"]]) {
      await player.showIdentityChange();
      assert.equal(player.data.dealtIdentitySecret, null);
      await player.revealDealtIdentity();
      assert.equal(player.data.dealtIdentitySecret.faction, faction);
      assert.equal(player.data.dealtIdentitySecret.information, "没有视野。");
      player.closeDealtIdentity(); await settle(player);
      assert.equal(player.data.room.me.identityChanged, false);
    }
  } finally {
    await a.close();
  }
});

test("微信昵称以表单最终值建房并记住，清空后不复用旧昵称", async () => {
  const a = await server();
  try {
    const storage = new Map();
    const p = await a.actor(storage);
    await p.bootstrap();
    p.setData({ name: "旧昵称", entryMode: "create" });
    p.submitEntry({ detail: { value: { nickname: "" } } });
    assert.equal(p.data.error, "请填写昵称");
    assert.equal(p.roomCode, undefined);
    p.submitEntry({ detail: { value: { nickname: "微信昵称" } } });
    await settle(p);
    assert.equal(p.data.room.players[0].name, "微信昵称");
    assert.equal(storage.get("nickname"), "微信昵称");
    // Changing capacity in a lobby must choose a compatible board in the same command.
    p.configureCapacity({
      detail: { value: p.data.roomCapacities.indexOf(12) },
    });
    await settle(p);
    assert.equal(p.data.room.capacity, 12);
    assert.equal(p.data.room.board, "classic-court");
    p.configureBoard({ detail: { value: 1 } });
    await settle(p);
    assert.equal(p.data.room.board, "shadow-assist");
    assert.equal(p.data.room.capacity, 12);
  } finally {
    await a.close();
  }
});

test("离开后刷新列表，空桌保留并可重新入座", async () => {
  const a = await server();
  try {
    const storage = new Map();
    const p = await a.actor(storage);
    await p.bootstrap();
    assert.equal(p.data.entryMode, "join");
    p.setData({ name: "房主" });
    p.create();
    await settle(p);
    const code = p.roomCode;
    await p.loadRooms();
    assert.equal(p.data.memberRooms.length, 1);
    await p.leave();
    await settle(p);
    assert.equal(p.roomCode, null);
    assert.equal(storage.has("roomCode"), false);
    assert.equal(p.data.memberRooms.length, 1);
    assert.equal(p.data.memberRooms[0].seat, null);
    await p.openRoom({ currentTarget: { dataset: { code } } });
    await settle(p);
    assert.equal(p.roomCode, code);
    assert.equal(p.data.room.me.isHost, true);
    assert.equal(p.data.room.me.ready, false);
  } finally {
    await a.close();
  }
});

test("失效房间403/404停止请求；退出后旧错误不污染新界面", async () => {
  for (const status of [403, 404]) {
    let calls = 0;
    const p = page({
      request: async (path) => {
        calls++;
        if (path === "/api/me/rooms") return { rooms: [] };
        throw Object.assign(new Error("旧错误"), { status });
      },
    });
    p.roomCode = "123456";
    await p.refresh();
    await p.refresh();
    assert.equal(calls, 2); // one room request and one list refresh
    assert.equal(p.roomCode, null);
    assert.equal(p.data.error, "");
  }
  let reject;
  const p = page({
    request: () =>
      new Promise((_, r) => {
        reject = r;
      }),
  });
  p.roomCode = "123456";
  const pending = p.refresh();
  p.clearRoom();
  reject(Object.assign(new Error("延迟失败"), { status: 404 }));
  await pending;
  assert.equal(p.data.error, "");
});

test("房主删除后双方回到入口，成员不再轮询已删牌桌", async () => {
  const a = await server();
  try {
    const host = await a.actor(),
      guest = await a.actor();
    await host.bootstrap();
    await guest.bootstrap();
    host.setData({ name: "房主" });
    host.create();
    await settle(host);
    const code = host.roomCode;
    guest.setData({ name: "成员", code });
    guest.join();
    await settle(guest);
    await host.returnHome();
    const lobby = host.freshPage(true);
    await lobby.bootstrap();
    await lobby.deleteRoom({ currentTarget: { dataset: { code } } });
    assert.equal(lobby.data.notice, "");
    assert.equal(lobby.data.roomFeedback, "房间已解散");
    assert.equal(lobby.data.memberRooms.length, 0);
    await guest.refresh();
    assert.equal(guest.roomCode, null);
    assert.equal(guest.data.room, null);
    assert.equal(guest.data.error, "");
    assert.equal(guest.data.memberRooms.length, 0);
  } finally {
    await a.close();
  }
});

test("10人自动选经典基础；关闭业务提示不离开当前房间", async () => {
  const a = await server();
  try {
    const p = await a.actor();
    await p.bootstrap();
    p.selectCapacity(10);
    assert.deepEqual(
      Array.from(p.data.availableBoards, (b) => b.id),
      ["classic-court", "knights-10", "queens"],
    );
    assert.equal(p.data.boardId, "classic-court");
    assert.equal(p.data.boardName, "阿瓦隆 · 经典基础");
    p.roomCode = "123456";
    p.handleError(Object.assign(new Error("阶段尚未完成"), { status: 400 }));
    assert.equal(p.data.recoverableError, false);
    p.dismissError();
    assert.equal(p.data.error, "");
    assert.equal(p.roomCode, "123456");
  } finally {
    await a.close();
  }
});

test("离开须确认，取消或确认期间切房不退出座位", async () => {
  const p = page({});
  p.data.room = {
    code: "123456",
    stage: 1,
    me: { isHost: false },
    players: [{}, {}],
  };
  let commands = 0;
  p.cmd = () => commands++;
  p.confirm = async () => false;
  await p.leave();
  assert.equal(commands, 0);
  p.confirm = async () => {
    p.data.room = { ...p.data.room, code: "234567" };
    return true;
  };
  await p.leave();
  assert.equal(commands, 0);
  p.confirm = async () => true;
  await p.leave();
  assert.equal(commands, 1);
});

test("业务拒绝仍表示连接正常，网络失败不能显示绿色确认", () => {
  const p = page({});
  p.handleError(Object.assign(new Error("阶段未完成"), { status: 400 }));
  assert.equal(p.data.serverConnected, true);
  p.handleError(new Error("网络失败"));
  assert.equal(p.data.serverConnected, false);
});

test("玩法说明随人数和板子更新，房间配置弹窗可关闭且退出时重置", () => {
  const { BOARDS } = require("../server/engine");
  const p = page({});
  p.setData({ boards: BOARDS });
  p.selectCapacity(6);
  assert.equal(
    p.data.boardRoleConfiguration[0].roles,
    "梅林，派西维尔，忠臣×2",
  );
  p.selectCapacity(12);
  assert.equal(
    p.data.boardRoleConfiguration[1].roles.includes("奥伯伦×2"),
    true,
  );
  const index = p.data.availableBoards.findIndex(
    (b) => b.id === "shadow-assist",
  );
  p.pickBoard({ detail: { value: index } });
  assert.equal(p.data.boardRoleConfiguration[0].roles.includes("蓝内奸"), true);
  p.openRoomRules();
  assert.equal(p.data.showRoomRules, true);
  p.closeRoomRules();
  assert.equal(p.data.showRoomRules, false);
  p.openRoomRules();
  p.clearRoom();
  assert.equal(p.data.showRoomRules, false);
});

test("无变化轮询不重复渲染，进入表决一次更新阶段且清除旧身份", async () => {
  let room = {
    code: "123456",
    phase: "proposal",
    stage: "proposal-stage",
    capacity: 6,
    players: [{ seat: 1, name: "甲" }],
    me: { seat: 1 },
    team: [1, 2],
    history: [],
  };
  const p = page({ request: async () => structuredClone(room) });
  p.roomCode = room.code;
  p.setData({ loading: false });
  await p.refresh();
  const patches = [];
  const originalSetData = p.setData;
  p.setData = (patch) => {
    patches.push(patch);
    originalSetData.call(p, patch);
  };
  await p.refresh();
  assert.equal(patches.length, 0);
  p.setData({
    revealed: true,
    secret: { role: "刺客" },
    selected: [1, 2],
    choiceButtons: [{ value: "confirm" }],
  });
  patches.length = 0;
  room = { ...room, stage: "vote-stage", phase: "teamVote" };
  await p.refresh();
  assert.equal(patches.length, 1);
  assert.equal(patches[0].room.phase, "teamVote");
  assert.equal(patches[0].revealed, false);
  assert.equal(patches[0].secret, null);
  assert.equal(p.data.selected.length, 0);
  assert.equal(p.data.room.code, "123456");
  assert.equal(p.data.loading, false);
  assert.equal(patches[0].history, undefined);
  patches.length = 0;
  await p.refresh();
  assert.equal(patches.length, 0);
});

test("小程序经HTTP发身份后自由发起任务、投票、刀梅林，并由房主结束", async () => {
  const a = await server();
  try {
    const ps = [];
    for (let i = 0; i < 6; i++) ps.push(await a.actor());
    const host = ps[0];
    host.setData({ name: "房主", loading: false });
    host.create();
    await settle(host);
    for (let i = 1; i < 6; i++) {
      ps[i].setData({ name: "玩家" + i, code: host.roomCode, loading: false });
      ps[i].join();
      await settle(ps[i]);
    }
    const refresh = () => Promise.all(ps.map((p) => p.refresh()));
    await refresh();
    for (const p of ps) await cmd(p, "ready", { ready: true });
    await host.refresh();
    assert.equal(host.data.canStart, true);
    await host.start();
    await settle(host);
    await refresh();
    assert.ok(ps.every((p) => p.data.room.phase === "tools"));
    host.openTool({ currentTarget: { dataset: { kind: "quest" } } });
    for (const seat of [1, 2])
      host.toggleToolSeat({ currentTarget: { dataset: { seat } } });
    await host.launchTool();
    await settle(host);
    await refresh();
    assert.equal(host.data.room.phase, "quest");
    host.openTool({ currentTarget: { dataset: { kind: "vote" } } });
    assert.equal(host.data.toolType, "");
    for (const p of ps.slice(0, 2)) {
      await p.openAction();
      await p.submitChoice({ currentTarget: { dataset: { value: "success" } } });
      assert.equal(p.data.room.me.submitted, false);
      p.confirmChoice();
      await settle(p);
      assert.equal(p.data.room.me.submitted || p.data.room.phase === "tools", true);
      assert.equal(p.data.actionDialog, false);
      assert.equal(p.data.draftChoice, "");
    }
    assert.equal(ps[2].data.room.needsSubmission, false);
    await host.refresh();
    assert.equal(host.data.room.phase, "tools");
    assert.equal(host.data.questTickets.cards.length, 2);
    host.finishQuestReveal();
    assert.ok(host.data.history.at(-1).text.includes("任务成功"));
    assert.equal(host.data.latestResult.text, "任务成功");
    host.openTool({ currentTarget: { dataset: { kind: "vote" } } });
    await host.launchTool();
    await settle(host);
    await refresh();
    assert.equal(host.data.latestResult.text, "任务成功");
    for (const p of ps) await cmd(p, "submit", { value: "approve" });
    await host.refresh();
    assert.ok(host.data.history.at(-1).text.includes("投票通过"));
    host.openTool({ currentTarget: { dataset: { kind: "assassination" } } });
    await host.launchTool();
    await settle(host);
    await refresh();
    for (const p of ps) await p.reveal();
    const assassin = ps.find((p) => p.data.secret.role === "刺客");
    const merlin = ps.find((p) => p.data.secret.role === "梅林");
    await cmd(assassin, "submit", { value: merlin.data.room.me.seat });
    for (const p of ps.filter((p) => p !== assassin))
      await cmd(p, "submit", { value: "confirm" });
    await host.refresh();
    assert.equal(host.data.room.result, null);
    assert.ok(host.data.history.at(-1).detail.includes("命中梅林"));
    await host.finishTools();
    assert.equal(host.data.resultDialog, true);
    host.pickResult({ currentTarget: { dataset: { value: "evil" } } });
    host.nextResult();
    await host.saveResult();
    await settle(host);
    assert.equal(host.data.room.phase, "ended");
  } finally {
    await a.close();
  }
});

test("操作配置过期不发起请求，替换当前操作取消确认时保留提交", async () => {
  const p = page({});
  p.setData({
    room: {
      stage: "a",
      canUseTools: true,
      hasActiveOperation: true,
      team: [],
      players: [],
    },
    busy: false,
  });
  p.openTool({ currentTarget: { dataset: { kind: "vote" } } });
  let called = false;
  p.cmd = () => {
    called = true;
  };
  p.confirm = async () => false;
  await p.launchTool();
  assert.equal(called, false);
  assert.equal(p.data.toolType, "vote");
  p.data.room.stage = "b";
  await p.launchTool();
  assert.equal(called, false);
  assert.ok(p.data.error.includes("阶段已变化"));
});

test("新操作自动弹窗但不展示身份，同阶段关闭后不反复弹出，可手动重开", async () => {
  let room = {
    code: "123456",
    phase: "quest",
    stage: "q1",
    capacity: 6,
    players: [],
    team: [1],
    history: [],
    me: { seat: 1, submitted: false },
    needsSubmission: true,
  };
  let privateReads = 0;
  const p = page({
    request: async (path) => {
      if (path.endsWith("/private")) {
        privateReads++;
        return {
          stage: room.stage,
          role: "莫甘娜",
          information: "同伴5号",
          action: { label: "选择任务牌", choices: ["success", "fail"] },
        };
      }
      return structuredClone(room);
    },
  });
  p.roomCode = room.code;
  await p.refresh();
  assert.equal(p.data.actionDialog, true);
  assert.equal(p.data.revealed, false);
  assert.equal(p.data.secret, null);
  assert.equal(p.data.actionChoices.length, 2);
  p.closeAction();
  await p.refresh();
  assert.equal(privateReads, 1);
  assert.equal(p.data.actionDialog, false);
  await p.openAction();
  assert.equal(p.data.actionDialog, true);
  assert.equal(privateReads, 2);
  room = { ...room, me: { ...room.me, submitted: true } };
  await p.refresh();
  assert.equal(p.data.actionDialog, false);
  assert.equal(privateReads, 2);
});

test("操作请求晚于切后台或阶段切换返回时，不弹出旧操作", async () => {
  let resolve;
  const p = page({ request: () => new Promise((r) => (resolve = r)) });
  p.roomCode = "123456";
  p.setData({
    room: { stage: "old", needsSubmission: true, me: { submitted: false } },
    network: true,
  });
  const pending = p.openAction();
  p.onHide();
  resolve({ stage: "old", action: { label: "任务", choices: ["fail"] } });
  await pending;
  assert.equal(p.data.actionDialog, false);
  assert.equal(p.data.actionChoices.length, 0);
  p.foreground = true;
  const second = p.openAction();
  p.data.room.stage = "new";
  resolve({ stage: "old", action: { label: "任务", choices: ["fail"] } });
  await second;
  assert.equal(p.data.actionDialog, false);
});

test("发身份弹窗点击才显示身份视角，遮盖及重开不泄露到页面身份卡", async () => {
  const secret = {
    stage: "i1",
    role: "梅林",
    faction: "好人阵营",
    information: "坏人2号",
    action: { label: "确认身份", choices: ["confirm"] },
  };
  const p = page({ request: async () => secret });
  p.roomCode = "123456";
  p.setData({
    room: {
      stage: "i1",
      phase: "identity",
      needsSubmission: true,
      me: { submitted: false },
    },
  });
  await p.openAction();
  assert.equal(p.data.actionSecret, null);
  await p.revealActionIdentity();
  assert.equal(p.data.actionSecret.role, "梅林");
  assert.equal(p.data.actionSecret.information, "坏人2号");
  assert.equal(p.data.secret, null);
  assert.equal(p.data.revealed, false);
  assert.equal(p.data.actionDialog, true);
  await p.revealActionIdentity();
  assert.equal(p.data.actionSecret, null);
  await p.revealActionIdentity();
  p.closeAction();
  assert.equal(p.data.actionSecret, null);
  await p.openAction();
  assert.equal(p.data.actionSecret, null);
  await p.revealActionIdentity();
  p.onHide();
  assert.equal(p.data.actionSecret, null);
});

for (const cancel of ["close", "background", "stage", "submitted"]) {
  test(`弹窗身份延迟响应在${cancel}后不能显示`, async () => {
    let resolve;
    const p = page({
      request: () =>
        new Promise((r) => {
          resolve = r;
        }),
    });
    p.roomCode = "123456";
    p.setData({
      actionDialog: true,
      room: { stage: "i1", phase: "identity", me: { submitted: false } },
    });
    const pending = p.revealActionIdentity();
    if (cancel === "close") p.closeAction();
    if (cancel === "background") p.onHide();
    if (cancel === "stage") p.data.room.stage = "i2";
    if (cancel === "submitted") p.data.room.me.submitted = true;
    resolve({ stage: "i1", role: "梅林", information: "坏人2号" });
    await pending;
    assert.equal(p.data.actionSecret, null);
    assert.equal(p.data.busy, false);
  });
}

test("十二骑士手机端经HTTP同时提交技能、结算复活并进入下一轮", async () => {
  const a = await server();
  try {
    const ps = [];
    for (let i = 0; i < 12; i++) ps.push(await a.actor());
    const host = ps[0];
    host.setData({
      name: "房主",
      loading: false,
      boardId: "knights",
      capacity: 12,
    });
    host.create();
    await settle(host);
    for (let i = 1; i < 12; i++) {
      ps[i].setData({ name: "玩家" + i, code: host.roomCode, loading: false });
      ps[i].join();
      await settle(ps[i]);
    }
    const refresh = () => Promise.all(ps.map((p) => p.refresh()));
    await refresh();
    for (const p of ps) await cmd(p, "ready", { ready: true });
    await host.refresh();
    assert.equal(host.data.canStart, true);
    await host.start();
    await settle(host);
    await refresh();
    assert.ok(host.data.room.knights);
    host.openTool({ currentTarget: { dataset: { kind: "skills" } } });
    assert.equal(host.data.toolTitle, "使用技能");
    await host.launchTool();
    await settle(host);
    await refresh();
    for (const p of ps) {
      await p.openAction();
      assert.equal(p.data.actionChoices[0].label, "不使用技能 / 确认");
      assert.ok(
        p.data.actionChoices.every(
          (c) => c.label && !c.label.startsWith("target:"),
        ),
      );
      await p.submitChoice({ currentTarget: { dataset: { value: "pass" } } });
      assert.equal(p.data.room.me.submitted, false);
      p.confirmChoice();
      await settle(p);
    }
    await host.refresh();
    await refresh();
    assert.equal(host.data.room.phase, "tools");
    assert.ok(host.data.history.at(-1).text.includes("技能最终结果"));
    host.openTool({ currentTarget: { dataset: { kind: "quest" } } });
    host.toggleToolSeat({ currentTarget: { dataset: { seat: 1 } } });
    await host.launchTool();
    await settle(host);
    await refresh();
    assert.equal(host.data.room.knights.round, 2);
  } finally {
    await a.close();
  }
});

test("技能二次确认：取消和过期不提交，确认才提交", async () => {
  const p = page({});
  p.data.room = { stage: "s1", phase: "skillPrepare" };
  p.data.actionChoices = [{ value: "target:2", label: "对2号开刀" }];
  const calls = [];
  p.cmd = (...v) => calls.push(v);
  p.confirm = async () => false;
  await p.submitChoice({ currentTarget: { dataset: { value: "target:2" } } });
  assert.equal(calls.length, 0);
  p.confirm = async () => {
    p.data.room.stage = "s2";
    return true;
  };
  await p.submitChoice({ currentTarget: { dataset: { value: "target:2" } } });
  assert.equal(calls.length, 0);
  p.confirm = async () => true;
  await p.submitChoice({ currentTarget: { dataset: { value: "target:2" } } });
  assert.equal(calls[0][0], "submit");
  assert.equal(calls[0][1].value, "target:2");
});
test("新身份弹窗使用当前私密牌，后台不显示，确认使用看到的版本", async () => {
  const secret = {
    stage: "s1",
    role: "石像鬼",
    identityRevision: 2,
    information: "没有视野。",
  };
  let resolve;
  const p = page({ request: () => new Promise(done => { resolve = done; }) });
  p.data.room = { code: "123456", stage: "s1", me: { identityChanged: true, identityRevision: 2 } };
  p.showIdentityChange();
  assert.equal(resolve, undefined);
  assert.equal(p.data.identityChange.role, undefined);
  p.closeDealtIdentity();
  assert.ok(p.data.identityChange);
  const request = p.revealDealtIdentity();
  p.onHide();
  resolve(secret);
  await request;
  assert.equal(p.data.identityChange, null);
  assert.equal(p.data.dealtIdentitySecret, null);
  p.foreground = true;
  p.showIdentityChange();
  const mismatch = p.revealDealtIdentity();
  resolve({ ...secret, identityRevision: 3 });
  await mismatch;
  assert.equal(p.data.dealtIdentitySecret, null);
  const reveal = p.revealDealtIdentity();
  resolve(secret);
  await reveal;
  assert.equal(p.data.dealtIdentitySecret.role, "石像鬼");
  const sent = [];
  p.cmd = (...v) => sent.push(v);
  p.closeDealtIdentity();
  p.closeDealtIdentity();
  assert.equal(sent.length, 1);
  assert.equal(sent[0][1].revision, 2);
  assert.equal(p.data.identityChange, null);
  assert.equal(p.data.dealtIdentitySecret, null);
  p.foreground = false;
  p.showIdentityChange();
  assert.equal(p.data.identityChange, null);
});

test("仙女结果返回前切后台不显示，返回后默认遮盖，确认对应结果版本", async () => {
  let resolve;
  const secret = {
    stage: "s1",
    fairyResult: { revision: 2, information: "4号查验结果：坏人" },
  };
  const p = page({
    request: () =>
      new Promise((r) => {
        resolve = r;
      }),
  });
  p.data.room = {
    code: "123456",
    stage: "s1",
    me: { fairyResultPending: true },
  };
  const pending = p.showFairyResult();
  p.onHide();
  resolve(secret);
  await pending;
  assert.equal(p.data.fairyResult, null);
  p.foreground = true;
  const retry = p.showFairyResult();
  resolve(secret);
  await retry;
  assert.equal(p.data.fairyResultRevealed, false);
  const sent = [];
  p.cmd = (...args) => sent.push(args);
  await p.acknowledgeFairyResult();
  assert.equal(sent.length, 0);
  p.revealFairyResult();
  assert.equal(p.data.fairyResultRevealed, true);
  await p.acknowledgeFairyResult();
  assert.equal(sent[0][0], "ackFairyResult");
  assert.equal(sent[0][1].revision, 2);
  assert.equal(p.data.fairyResult, null);
  assert.equal(p.data.fairyResultRevealed, false);
});

test("双王行动支持仁慈重新选人，行者只有展开身份时能操作标记", async () => {
  const action = { choices: ["majesty", "mercy"] };
  const p = page({ request: async () => ({ stage: "s1", action }) });
  const players = Array.from({ length: 9 }, (_, i) => ({ seat: i + 1, name: "玩家" + (i + 1) }));
  p.data.room = { stage: "s1", board: "camlann", phase: "crown", needsSubmission: true, players, me: { seat: 1, submitted: false } };
  p.roomCode = "123456";
  const writes = [], confirmations = [];
  p.cmd = (...args) => writes.push(args);
  p.confirmCommand = (...args) => confirmations.push(args);
  await p.openAction();
  assert.equal(p.data.swapPlayers.length, 9);
  await p.submitChoice({ currentTarget: { dataset: { value: "mercy" } } });
  const choose = seat => p.toggleSwapSeat({ currentTarget: { dataset: { seat } } });
  [2, 7].forEach(choose);
  p.confirmChoice();
  assert.equal(writes.length, 0);
  [9, 5, 2, 3].forEach(choose);
  p.confirmChoice();
  assert.deepEqual(structuredClone(writes), [["submit", { value: "mercy", seats: [7, 9, 3] }]]);
  p.closeAction();
  Object.assign(p.data.room, { phase: "tools", stage: "s2", needsSubmission: false });
  p.data.secret = { stage: "s2", wayfarer: { marks: [4, 9], plan: null } };
  const plan = (seat, value) => p.planWayfarer({ currentTarget: { dataset: { seat, value } } });
  plan(4, "fail");
  p.data.revealed = true;
  plan(1, "success");
  plan(9, "fail");
  assert.equal(confirmations.length, 1);
  assert.deepEqual(structuredClone(confirmations[0].slice(2)), ["planWayfarer", { target: 9, value: "fail" }]);
  p.data.secret.wayfarer.plan = { target: 9, value: "fail" };
  plan(null, "clear");
  assert.deepEqual(structuredClone(confirmations[1].slice(2)), ["planWayfarer", { target: null }]);
  p.data.room.stage = "s3";
  plan(4, "success");
  assert.equal(confirmations.length, 2);
  p.onHide();
});

test("投票与任务先选择再提交，草稿可修改且关闭或切后台清除", async () => {
  for (const phase of ["teamVote", "quest"]) {
    const choices = phase === "quest" ? ["success", "fail", "magic", "thiefFail"] : ["approve", "reject"];
    const p = page({ request: async () => ({ stage: "s1", action: { choices } }) });
    p.data.room = { stage: "s1", phase, needsSubmission: true, me: { submitted: false } };
    p.roomCode = "123456";
    const writes = [];
    p.cmd = (...args) => writes.push(args);
    await p.openAction();
    p.confirmChoice();
    assert.equal(writes.length, 0);
    for (const value of choices) await p.submitChoice({ currentTarget: { dataset: { value } } });
    assert.equal(writes.length, 0);
    assert.equal(p.data.draftChoice, choices.at(-1));
    p.confirmChoice();
    assert.equal(writes[0][1].value, choices.at(-1));
    p.closeAction();
    assert.equal(p.data.draftChoice, "");
    await p.openAction();
    await p.submitChoice({ currentTarget: { dataset: { value: choices[0] } } });
    p.data.room.stage = "s2";
    p.confirmChoice();
    assert.equal(writes.length, 1);
    p.onHide();
    assert.equal(p.data.draftChoice, "");
    assert.equal(p.data.actionDialog, false);
  }
});

test("换号以座位选择，合法组合才提交，取消确认或过期不会提交", async () => {
  const players = Array.from({ length: 12 }, (_, i) => ({ seat: i + 1, name: `玩家${i + 1}` }));
  const choices = ["pass"];
  for (let a = 1; a <= 12; a++) for (let b = a + 1; b <= 12; b++) choices.push(`swap:${a}:${b}`);
  const p = page({ request: async () => ({ stage: "s1", action: { choices } }) });
  p.data.room = { stage: "s1", phase: "skillPrepare", players, needsSubmission: true, me: { submitted: false } };
  const writes = [];
  p.cmd = (...args) => writes.push(args);
  await p.openAction();
  assert.equal(p.data.actionChoices.length, 1);
  assert.equal(p.data.swapPlayers.length, 12);
  const tap = (seat) => p.toggleSwapSeat({ currentTarget: { dataset: { seat } } });
  tap(12);
  await p.confirmSwap();
  assert.equal(writes.length, 0);
  tap(1); tap(2);
  assert.equal(p.data.swapSeats.length, 2);
  p.confirm = async () => false;
  await p.confirmSwap();
  assert.equal(writes.length, 0);
  tap(1); tap(2);
  p.confirm = async () => true;
  await p.confirmSwap();
  assert.equal(writes[0][1].value, "swap:2:12");
  p.confirm = async () => { p.data.room.stage = "s2"; return true; };
  await p.confirmSwap();
  assert.equal(writes.length, 1);
  p.mask();
  assert.equal(p.data.swapOptions.length, 0);
  assert.equal(p.data.swapSeats.length, 0);
});

test("座位轮询跟随公开昵称并保留选人，阶段变化重置选人，离房清理统计", async () => {
  const room = { code: "123456", stage: "s1", phase: "proposal", flexible: false, capacity: 13, leader: 1,
    players: [{ seat: 1, name: "甲", ready: true }, { seat: 2, name: "完整的玩家昵称", ready: false }],
    me: { seat: 1 }, history: [], team: [] };
  let writes = 0;
  const p = page({ request: async (path,method) => { if (method === "POST") writes++; return structuredClone(room); } });
  p.roomCode = room.code;
  await p.refresh();
  p.toggleProposalSeat({ currentTarget: { dataset: { seat: 2 } } });
  assert.deepEqual(Array.from(p.data.selected), [2]);
  room.players[1].name = "更新后的完整昵称";
  room.players[1].seat = 4;
  await p.refresh();
  assert.equal(p.data.seats[3].name, "更新后的完整昵称");
  assert.deepEqual(Array.from(p.data.selected), [2]);
  assert.equal(writes, 0);
  room.stage = "s2";
  await p.refresh();
  assert.deepEqual(Array.from(p.data.selected), []);
  p.clearRoom();
  assert.equal(p.data.seatOccupiedCount, 0);
  assert.equal(p.data.seatReadyCount, 0);
});
test("湖仙转移只播放一次，相同轮询不重置，快速转移以新持有者为准", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const room = { code: "123456", createdAt: 100, game: 1, stage: "f", phase: "fairy", capacity: 8,
    players: [], team: [], me: { seat: null }, history: [], fairyHolder: 2 };
  const p = page({ request: async () => structuredClone(room) });
  p.roomCode = room.code;
  await p.refresh();
  assert.equal(p.data.fairyTransfer, null);
  room.phase = "tools"; room.stage = "t"; room.fairyHolder = 6;
  await p.refresh();
  assert.deepEqual(structuredClone(p.data.fairyTransfer), { from: 2, to: 6 });
  t.mock.timers.tick(800);
  await p.refresh();
  assert.equal(p.data.fairyTransfer.to, 6);
  t.mock.timers.tick(500);
  assert.equal(p.data.fairyTransfer, null);
  await p.refresh();
  assert.equal(p.data.fairyTransfer, null);
  room.fairyHolder = 1;
  await p.refresh();
  t.mock.timers.tick(600);
  room.fairyHolder = 4;
  await p.refresh();
  t.mock.timers.tick(800);
  assert.deepEqual(structuredClone(p.data.fairyTransfer), { from: 1, to: 4 });
  p.clearRoom();
  assert.equal(p.data.fairyTransfer, null);
});
test("收起座位、切后台、断线重连、开关湖仙和新对局均不补播涟漪", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const room = { code: "123456", createdAt: 100, game: 1, phase: "tools", capacity: 8,
    players: [], team: [], me: { seat: null }, history: [], fairyHolder: 1 };
  const p = page({ request: async () => structuredClone(room) });
  p.roomCode = room.code;
  const sync = async seat => {
    room.fairyHolder = seat;
    await p.refresh();
    assert.equal(p.data.fairyTransfer, null);
  };
  await sync(1);
  room.fairyHolder = 2;
  await p.refresh();
  p.toggleSeats();
  assert.equal(p.data.fairyTransfer, null);
  await sync(3);
  p.toggleSeats();
  await sync(3);
  p.onHide();
  p.foreground = true;
  await sync(4);
  p.handleError(new Error("连接已断开"));
  await sync(5);
  await sync(null);
  await sync(6);
  room.game++;
  await sync(7);
  room.createdAt++;
  await sync(8);
  p.clearRoom();
});
test("房主提示随入座准备与提交进度刷新，非房主不推算秘密进度", async () => {
  let room = { stage: "s1", phase: "lobby", capacity: 6, players: [{ seat: 1, ready: true }], me: { seat: 1 }, history: [], team: [] };
  const p = page({ request: async () => structuredClone(room) });
  p.roomCode = "123456";
  await p.refresh();
  assert.equal(p.data.canStart, false);
  assert.ok(p.data.startHint.includes("还差 5 人入座"));
  assert.equal(p.data.seatOccupiedCount, 1);
  assert.equal(p.data.seatReadyCount, 1);
  room.players = Array.from({ length: 6 }, (_, i) => ({ seat: i + 1, ready: i !== 5 }));
  await p.refresh();
  assert.equal(p.data.startHint, "还差 1 人准备");
  assert.equal(p.data.seatOccupiedCount, 6);
  assert.equal(p.data.seatReadyCount, 5);
  room.players[5].ready = true;
  await p.refresh();
  assert.equal(p.data.canStart, true);
  assert.equal(p.data.seatReadyCount, 6);
  room.phase = "quest";
  room.operationProgress = { total: 2, completed: 1 };
  await p.refresh();
  assert.equal(p.data.canSettle, false);
  assert.equal(p.data.settleHint, "还差 1 人提交");
  room.operationProgress.completed = 2;
  await p.refresh();
  assert.equal(p.data.canSettle, true);
  room.operationProgress = null;
  await p.refresh();
  assert.equal(p.data.canSettle, false);
});

test("结束等待需确认且绑定原阶段，追加行动出现时不误截止", async () => {
  const p = page({});
  const calls = [];
  p.cmd = (...args) => calls.push(args);
  p.data.room = { stage: "s1", closeWaiting: { title: "提前截止投票？", description: "未提交记弃权" } };
  p.confirm = async () => false;
  await p.closeWaiting();
  assert.equal(calls.length, 0);
  p.confirm = async () => { p.data.room.stage = "s2"; return true; };
  await p.closeWaiting();
  assert.equal(calls.length, 0);
  assert.match(p.data.error, /阶段已变化/);
  p.confirm = async () => true;
  await p.closeWaiting();
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [["closeWaiting", { confirm: true }]]);
});

test("小程序收到移出通知后清除私密展示并返回首页，显示明确原因", async () => {
  const p = page({ request: async path => {
    if (path === "/api/me/rooms") return { rooms: [] };
    throw Object.assign(new Error("你已被房主移出房间"), { status: 403 });
  } });
  p.roomCode = "123456";
  p.data.room = { code: "123456" };
  p.data.secret = { role: "梅林" };
  p.data.revealed = true;
  await p.refresh();
  assert.equal(p.data.room, null);
  assert.equal(p.data.secret, null);
  assert.equal(p.data.revealed, false);
  assert.equal(p.data.notice, "你已被房主移出房间");
});

test("查验与猎人开枪先暂选，单独确认提交，过期草稿不能提交", async () => {
  for (const value of ["inspect:4", "detonate:4", "passive:4"]) {
    const p = page({ request: async () => ({ stage: "s1", action: { choices: ["pass", value], options: [{ value, label: "选择4号" }] } }) });
    p.data.room = { code: "123456", stage: "s1", phase: "skillPrepare", needsSubmission: true, me: { submitted: false } };
    const writes = [];
    p.cmd = (...args) => writes.push(args);
    p.confirm = () => { throw new Error("技能确认不应再弹第二层对话框"); };
    await p.openAction();
    await p.submitChoice({ currentTarget: { dataset: { value } } });
    assert.equal(writes.length, 0);
    assert.equal(p.data.draftChoice, value);
    p.data.room.stage = "s2";
    p.confirmChoice();
    assert.equal(writes.length, 0);
    p.data.room.stage = "s1";
    p.confirmChoice();
    assert.equal(writes[0][1].value, value);
  }
});

test("小程序点自己的座位确认站起，点空位坐下，点他人不换座", async () => {
  const p = page({});
  p.data.room = { code: "123456", phase: "lobby", stage: "s", me: { seat: 1 }, players: [{seat:1,name:"甲"},{seat:3,name:"乙"}] };
  p.data.seats = [{ seat: 1, occupied: true }, { seat: 2, occupied: false }, { seat: 3, occupied: true }];
  const calls = [];
  p.cmd = (type, extra) => calls.push({ type, extra });
  p.confirm = async () => false;
  await p.seat({ currentTarget: { dataset: { seat: 1 } } });
  assert.equal(calls.length, 0);
  p.confirm = async () => true;
  await p.seat({ currentTarget: { dataset: { seat: 1 } } });
  assert.equal(calls[0].type, "stand");
  p.data.room.me.seat = null;
  await p.seat({ currentTarget: { dataset: { seat: 2 } } });
  assert.equal(calls[1].type, "seat");
  assert.equal(calls[1].extra.seat, 2);
  await p.seat({ currentTarget: { dataset: { seat: 3 } } });
  assert.equal(calls.length, 2);
});

test("任务票按公开票数逐张翻，结尾停留后同步公布结果、任务进度和公开记录", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const room = { code: "123456", createdAt: 100, game: 1, stage: "q", phase: "quest", capacity: 12,
    players: [], team: [1, 3, 6, 7, 11], me: { seat: 3 }, history: [] };
  const p = page({ request: async () => structuredClone(room) });
  p.roomCode = room.code;
  await p.refresh();
  room.history.push({ kind: "toolQuest", number: 3, team: room.team, fails: 1, threshold: 2, success: true });
  room.phase = "tools"; room.stage = "q-done"; room.team = [];
  await p.refresh();
  assert.equal(p.data.questReveal.revealed, 0);
  const tickets = structuredClone(p.data.questTickets);
  assert.equal(p.data.questTickets.cards.filter(c => c.kind === "fail").length, 1);
  assert.equal(p.data.historyLatest, null);
  assert.equal(p.data.questTimeline.length, 0);
  assert.ok(p.data.questRounds.every(round => round.result === "pending"));
  assert.equal(p.data.questRounds[0].teamSize, 5);
  assert.equal(p.data.questRounds[0].protectedRound, true);
  p.showLatestRecord();
  assert.equal(p.data.visibleHistory.length, 0);
  p.closeHistory();
  t.mock.timers.tick(999);
  assert.equal(p.data.questReveal.revealed, 0);
  t.mock.timers.tick(1);
  await p.refresh();
  assert.equal(p.data.questReveal.revealed, 1);
  assert.equal(p.data.questReveal.turnMs, 520);
  for (let i = 2; i <= 5; i++) {
    t.mock.timers.tick(1319);
    assert.equal(p.data.questReveal.revealed, i - 1);
    t.mock.timers.tick(1);
    assert.equal(p.data.questReveal.revealed, i);
    assert.equal(p.data.history.length, 0);
  }
  t.mock.timers.tick(1319);
  assert.ok(p.data.questReveal);
  t.mock.timers.tick(1);
  assert.equal(p.data.questReveal, null);
  assert.equal(p.data.historyLatest.questResult, "success");
  assert.equal(p.data.questTimeline.length, 1);
  assert.equal(p.data.questRounds[0].result, "success");
  assert.deepEqual(p.data.questRounds.map(r => r.teamSize), [5, 4, 5, 6, 6]);
  assert.equal(p.data.questRounds[0].protectedRound, true);
  assert.equal(p.data.historyUnreadCount, 1);
  assert.deepEqual(p.data.questTickets, tickets);
  assert.equal(p.data.latestResult.teamLabel, "1、3、6、7、11 号");
  await p.refresh();
  assert.equal(p.data.questReveal, null);
  assert.deepEqual(p.data.questTickets, tickets);
});

test("任务翻票只呈现新结算；跳过、切后台和下一次操作均能打断，混沌票不关联座位", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const room = { code: "654321", game: 1, phase: "tools", stage: "t0", capacity: 6,
    team: [], players: [], me: { seat: 1 }, history: [] };
  const p = page({ request: async () => structuredClone(room) });
  p.roomCode = room.code;
  const addResult = number => {
    room.stage = "t" + number;
    room.history.push({ kind: "toolQuest", number, team: [1, 2, 3, 4], fails: 2, success: false,
      counts: { success: 1, fail: 1, magic: 1, thiefFail: 1 } });
  };
  addResult(1);
  await p.refresh();
  assert.equal(p.data.questReveal, null);
  assert.equal(p.data.questTickets.cards.length, 4);
  const other = page({ request: async () => structuredClone(room) });
  other.roomCode = room.code;
  await other.refresh();
  addResult(2);
  await p.refresh();
  room.me.seat = 2; room.history[1].team.reverse();
  await other.refresh();
  assert.deepEqual(p.data.questTickets.cards, other.data.questTickets.cards);
  assert.deepEqual(p.data.questTickets.cards.map(c => c.kind).sort(), ["fail", "magic", "success", "thiefFail"]);
  assert.ok(p.data.questTickets.cards.every(c => !("seat" in c)));
  p.finishQuestReveal();
  assert.equal(p.data.questReveal, null);
  assert.deepEqual(p.data.questTickets.cards, other.data.questTickets.cards);
  assert.equal(p.data.history.length, 2);
  other.onHide();
  addResult(3);
  other.foreground = true;
  await other.refresh();
  assert.equal(other.data.questReveal, null);
  assert.equal(other.data.questTimeline.length, 3);
  await p.refresh();
  assert.ok(p.data.questReveal);
  room.stage = "v"; room.phase = "teamVote";
  await p.refresh();
  t.mock.timers.tick(3000);
  assert.equal(p.data.questReveal, null);
  assert.equal(p.data.questTickets, null);
  assert.equal(p.data.questTimeline.length, 3);
});

test("公开记录抽屉默认收起，分类保留完整记录且刷新后保持筛选", async () => {
  const room = { code: "123456", stage: "t1", phase: "tools", capacity: 6, players: [], team: [], me: { seat: 1 }, history: [
    { kind: "toolVote", approved: true, team: [1], votes: [{ seat: 1, approve: true }] },
    { kind: "toolQuest", success: false, team: [1, 2], fails: 2, threshold: 2 },
    { kind: "skillResult", text: "技能最终结果", detail: "无出局" },
    { kind: "toolCanceled", text: "已作废" },
  ] };
  const p = page({ request: async () => structuredClone(room) });
  p.roomCode = room.code;
  await p.refresh();
  assert.equal(p.data.history.length, 4);
  assert.equal(p.data.visibleHistory.length, 0);
  assert.equal(p.data.historyLatest.text, "已作废");
  assert.equal(p.data.questTimeline[0].thresholdLabel, "至少 2 张失败票才失败");
  p.openHistory();
  assert.equal(p.data.visibleHistory.length, 4);
  p.filterHistory({ currentTarget: { dataset: { filter: "quest" } } });
  await p.refresh();
  assert.equal(p.data.visibleHistory.length, 1);
  assert.equal(p.data.visibleHistory[0].questResult, "failure");
  p.closeHistory();
  assert.equal(p.data.historyOpen, false);
  assert.equal(p.data.visibleHistory.length, 0);
  room.phase = "lobby";
  room.history = [];
  await p.refresh();
  assert.equal(p.data.questTimeline.length, 0);
});

test("行动入口按公开阶段命名，特殊技能不暴露角色", async () => {
  const room = { code: "123456", stage: "s", phase: "identity", capacity: 6, players: [], team: [], history: [], me: { seat: 1 } };
  const p = page({ request: async () => structuredClone(room) });
  p.roomCode = room.code;
  for (const [phase, label] of [["identity", "查看身份"], ["teamVote", "参与表决"], ["quest", "提交任务牌"], ["hunterTurn", "完成本轮操作"]]) {
    room.phase = phase;
    await p.refresh();
    assert.equal(p.data.actionEntryLabel, label);
  }
});

test("板子详情导航同时支持创建页与牌桌并携带返回来源", () => {
  let definition, url;
  vm.runInNewContext(fs.readFileSync(require.resolve("../miniprogram/pages/table/controller.js"), "utf8") + "\nPage(module.exports());", {
    module: { exports: {} }, require: name => name === '../../player-card' ? require('../miniprogram/player-card') : name === '../../public-history' ? require('../miniprogram/public-history') : name === '../../room-sheet-presentation' ? require('../miniprogram/room-sheet-presentation') : name === '../../role-portraits' ? require('../miniprogram/role-portraits') : {}, Page: p => definition = p,
    wx: { navigateTo: o => url = o.url },
  });
  const p = { ...definition, data: { room: null, boardId: "knights-11", capacity: 11 }, setData: values => Object.assign(p.data, values) };
  p.openBoardDetails();
  assert.equal(url, "/pages/board-details/board-details?board=knights-11&capacity=11&from=create");
  p.data.room = { board: "classic", capacity: 6 };
  p.openBoardDetails();
  assert.equal(url, "/pages/board-details/board-details?board=classic&capacity=6&from=room");
});

test("网络错误非阻塞，恢复成功清除提示但不重新揭示身份", async () => {
  const room = { code: "123456", stage: "s", phase: "tools", capacity: 6, players: [], team: [], history: [], me: { seat: 1 } };
  const p = page({ request: async () => structuredClone(room) });
  p.roomCode = room.code;
  p.data.loading = false;
  p.data.boards = [{}];
  p.data.revealed = true;
  p.data.secret = { role: "梅林" };
  p.handleError(new Error("timeout"));
  assert.equal(p.data.error, "");
  assert.equal(p.data.reconnecting, true);
  assert.equal(p.data.secret, null);
  await p.recoverConnection();
  assert.equal(p.data.reconnecting, false);
  assert.equal(p.data.serverConnected, true);
  assert.equal(p.data.revealed, false);
});

test("自动确认不确定提交沿用请求编号和内容，不允许重复写入", async () => {
  const calls = [];
  const room = { code: "123456", stage: "s", phase: "tools", capacity: 6, players: [], team: [], history: [], me: { seat: 1 } };
  const p = page({ login: async () => {}, requestId: () => "original", request: async (path, method, data, id) => {
    if (method === "POST") { calls.push({ data, id }); if (calls.length === 1) throw new Error("response lost"); }
    return structuredClone(room);
  } });
  p.roomCode = room.code;
  p.data.loading = false;
  await p.mutate("/submit", { value: "success" });
  assert.equal(p.data.reconnecting, true);
  await p.mutate("/submit", { value: "fail" });
  assert.equal(calls.length, 1);
  await p.recoverConnection();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].id, "original");
  assert.equal(calls[1].data.value, "success");
  assert.equal(p.pending, null);
  assert.equal(p.data.reconnecting, false);
});

test("后台、冷却期及登录失效不自动重试，配置错误保留人工提示", async () => {
  const p = page({});
  p.data.loading = false;
  let retries = 0;
  p.retry = async () => { retries++; };
  p.handleError(new Error("offline"));
  p.foreground = false;
  await p.recoverConnection();
  p.foreground = true;
  p.handleError(Object.assign(new Error("rate"), { status: 429, retryAfterMs: 60000 }));
  await p.recoverConnection();
  assert.equal(retries, 0);
  p.rateLimitUntil = 0;
  p.handleError(Object.assign(new Error("login"), { status: 401 }));
  await p.recoverConnection();
  assert.equal(retries, 0);
  assert.equal(p.data.reconnecting, false);
  assert.equal(p.data.needsLogin, true);
  p.handleError(Object.assign(new Error("invalid domain"), { retryable: false }));
  assert.equal(p.data.reconnecting, false);
  assert.equal(p.data.error, "invalid domain");
});

test("身份遮盖不依赖网络或忙碌状态，未确认提交不开放新操作", async () => {
  const p = page({ request: async () => { throw new Error("不应请求网络"); } });
  p.data.busy = true;
  p.data.network = false;
  p.data.revealed = true;
  p.data.secret = { role: "梅林" };
  await p.reveal();
  assert.equal(p.data.secret, null);
  p.data.actionSecret = { role: "梅林" };
  await p.revealActionIdentity();
  assert.equal(p.data.actionSecret, null);
  p.data.fairyResultRevealed = true;
  p.hidePrivatePreview();
  assert.equal(p.data.fairyResultRevealed, false);
  p.data.busy = false;
  p.data.network = true;
  p.pending = { id: "unconfirmed" };
  p.data.room = { canUseTools: true, needsSubmission: true, me: {} };
  p.openTool({ currentTarget: { dataset: { kind: "quest" } } });
  await p.openAction();
  assert.equal(p.data.toolType, "");
  assert.equal(p.data.actionDialog, false);
});

test("房主进度默认收起，同一操作刷新保留展开，新操作重置", async () => {
  const room = { code: "123456", stage: "s1", phase: "skillPrepare", capacity: 12, players: [], team: [], me: { seat: 1 }, history: [], canUseTools: true, operationProgress: { total: 12, completed: 1, players: [] } };
  const p = page({ request: async () => structuredClone(room) });
  p.roomCode = room.code;
  await p.refresh();
  assert.equal(p.data.operationProgressExpanded, false);
  assert.equal(p.data.operationProgressSegments.length, 12);
  assert.equal(p.data.operationProgressSegments.filter(segment => segment.completed).length, 1);
  p.toggleOperationProgress();
  room.operationProgress.completed = 2;
  await p.refresh();
  assert.equal(p.data.operationProgressExpanded, true);
  assert.equal(p.data.operationProgressSegments.filter(segment => segment.completed).length, 2);
  p.toggleOperationProgress();
  assert.equal(p.data.operationProgressExpanded, false);
  p.toggleOperationProgress();
  room.stage = "s2";
  await p.refresh();
  assert.equal(p.data.operationProgressExpanded, false);
  room.operationProgress = null;
  await p.refresh();
  assert.equal(p.data.operationProgressSegments.length, 0);
});

test("小程序最近结果包含转换，时间到分钟，收起座位和点击展开记录保持到下一次刷新", async () => {
  const { newRoom, publicView } = require("../server/engine");
  const r = newRoom("123456", "host", "房主", "classic", 8);
  r.phase = "tools";
  r.history = Array.from({ length: 4 }, (_, i) => ({ kind: "variant", text: i === 3 ? "本轮阵营转换" : "已完成", ...(i === 3 ? { resultType: "conversion", startedAt: new Date(2026, 8, 21, 23, 40).getTime() } : {}) }));
  const p = page({ request: async () => publicView(r, "host") });
  p.roomCode = r.code;
  await p.refresh();
  assert.equal(p.data.latestResult.text, "本轮阵营转换");
  assert.equal(p.data.latestResult.timeLabel, "23:40");
  assert.equal(p.data.history[0].timeLabel, "");
  assert.equal(p.data.visibleHistory.length, 0);
  p.toggleSeats();
  p.onReachBottom?.();
  assert.equal(p.data.visibleHistory.length, 0);
  p.openHistory();
  assert.equal(p.data.visibleHistory.length, 4);
  assert.equal(p.data.visibleHistory[0].key, 3);
  await p.refresh();
  assert.equal(p.data.seatsExpanded, false);
  assert.equal(p.data.historyOpen, true);
  p.closeHistory();
  p.onReachBottom?.();
  assert.equal(p.data.visibleHistory.length, 0);
  p.onPageScroll?.({ scrollTop: 100 });
  p.onReachBottom?.();
  assert.equal(p.data.visibleHistory.length, 0);
});

test("仙女结果记住后直接确认对应版本，遮盖、后台和提交期间不误确认", async () => {
  const p = page({});
  const result = { revision: 3, summary: "6号 · 坏人" };
  const sent = [];
  p.cmd = (...args) => sent.push(args);
  p.data.fairyResult = result;
  p.data.fairyResultRevealed = true;
  p.confirm = async () => { throw new Error("不应再弹确认框"); };
  p.data.fairyResultRevealed = false;
  await p.acknowledgeFairyResult();
  assert.equal(p.data.fairyResult, result);
  assert.equal(sent.length, 0);
  p.data.fairyResultRevealed = true;
  p.foreground = false;
  await p.acknowledgeFairyResult();
  assert.equal(sent.length, 0);
  p.foreground = true;
  p.data.hasPendingRequest = true;
  await p.acknowledgeFairyResult();
  assert.equal(sent.length, 0);
  p.data.hasPendingRequest = false;
  await p.acknowledgeFairyResult();
  assert.equal(sent[0][1].revision, 3);
  assert.equal(p.data.fairyResult, null);
  await p.acknowledgeFairyResult();
  assert.equal(sent.length, 1);
});

test("查看最近结果清除记录筛选并在渲染后定位目标记录", () => {
  const p = page({});
  p.data.room = { code: "123456", game: 1 };
  p.data.history = Array.from({ length: 6 }, (_, key) => ({ key, category: "skill", text: "阵营转换" }));
  p.data.latestResult = p.data.history[0];
  p.data.historyFilter = "quest";
  p.showLatestRecord();
  assert.equal(p.data.historyOpen, true);
  assert.equal(p.data.historyFilter, "all");
  assert.equal(p.data.visibleHistory.length, 6);
  assert.equal(p.data.focusedHistoryKey, 0);
  assert.equal(p.data.historyScrollTarget, "history-record-0");
  assert.equal(p.data.visibleHistory.find(h => h.key === 0).expanded, true);
  p.data.historyOpen = false;
  p.data.latestResult = p.data.history[5];
  p.showLatestRecord();
  assert.equal(p.data.historyOpen, true);
  assert.equal(p.data.visibleHistory.length, 6);
  assert.equal(p.data.historyScrollTarget, "history-record-5");
  assert.equal(p.scrolls.length, 0);
});

test("首页个人牌桌备注、确认移除和重新进入保持座位，重新进入恢复列表记录", async () => {
  const a = await server();
  let guest, lobby;
  try {
    const host = await a.actor(); guest = await a.actor();
    await host.bootstrap(); await guest.bootstrap();
    host.setData({ name: '房主' }); host.create(); await settle(host);
    const code = host.roomCode;
    guest.setData({ name: '玩家', code }); guest.join(); await settle(guest);
    await guest.returnHome();
    guest.onHide();
    lobby = guest.freshPage(true); await lobby.bootstrap();
    assert.equal(lobby.data.memberRooms[0].seat, 2);
    lobby.openRoomMenu({currentTarget:{dataset:{code}}});
    await lobby.roomMenuAction({currentTarget:{dataset:{kind:'note'}}});
    lobby.inputRoomNote({detail:{value:'周五朋友局'}});
    await lobby.saveRoomNote();
    assert.equal(lobby.data.memberRooms[0].note, '周五朋友局');
    lobby.startRoomSwipe({currentTarget:{dataset:{code}}, touches:[{clientX:200,clientY:100}]});
    lobby.moveRoomSwipe({touches:[{clientX:80,clientY:100}]});
    lobby.endRoomSwipe();
    lobby.startRoomSwipeAction();
    await lobby.swipeRoomAction({currentTarget:{dataset:{code,kind:'hide'}}});
    assert.equal(lobby.data.memberRooms.length, 0);
    assert.equal(lobby.data.notice, '');
    assert.equal(lobby.data.roomFeedback, '已移除');
    await lobby.openRoom({currentTarget:{dataset:{code}}});
    assert.equal(lobby.data.memberRooms[0].note, '周五朋友局');
    const resumed = guest.freshPage(); await resumed.bootstrap();
    assert.equal(resumed.data.room.me.seat, 2);
    assert.equal(resumed.roomCode, code);
  } finally { await a.close(); }
});

test("个人记录写入响应丢失时保留原幂等键，重试确认后再刷新列表", async () => {
  const calls = [];
  let fail = true;
  const p = page({
    login: async () => {}, requestId: () => 'personal-entry-request-0001',
    request: async (path, method, data, id) => {
      if (method === 'POST') {
        calls.push({path, data, id});
        if (fail) { fail = false; throw new Error('连接中断'); }
        return { code: '123456', accepted: true };
      }
      return {rooms:[]};
    },
  });
  p.setData({ loading: false, roomMenu: {code:'123456',available:true} });
  await p.roomMenuAction({currentTarget:{dataset:{kind:'hide'}}});
  assert.ok(p.pending);
  assert.equal(p.data.notice, '');
  await p.executePending();
  assert.equal(p.pending, null);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(p.data.notice, '');
  assert.equal(p.data.roomFeedback, '已移除');
});

test("列表进入期间仅标记目标房间，阻止重复进入且失败后清除状态", async () => {
  for (const fail of [false, true]) {
    const p = page({});
    p.data.loading = false;
    p.data.memberRooms = [{ code: "123456", isMember: true }];
    let finish, calls = 0;
    p.mutate = () => { calls++; return new Promise((resolve, reject) => { finish = () => fail ? reject(new Error("失败")) : resolve(); }); };
    const event = { currentTarget: { dataset: { code: "123456" } } };
    const request = p.openRoom(event);
    assert.equal(p.data.enteringCode, "123456");
    await p.openRoom(event);
    assert.equal(calls, 1);
    finish();
    if (fail) await assert.rejects(request, /失败/);
    else await request;
    assert.equal(p.data.enteringCode, "");
  }
});

test("技能记录分行且仅在有人仍出局时展示最终结果", async () => {
  const event = { kind: "skillResult", text: "技能最终结果 · 含提前截止", eliminated: [3, 5], redrawn: [3, 5], restored: [], out: [], detail: "原始公开摘要" };
  const room = { code: "123456", stage: "t1", phase: "tools", capacity: 6, players: [], team: [], me: { seat: 1 }, history: [event] };
  const p = page({ request: async () => structuredClone(room) });
  p.roomCode = room.code;
  await p.refresh();
  let result = p.data.history[0];
  assert.equal(result.historyText, "技能结算");
  assert.equal(result.historyNote, "提前截止");
  assert.equal(result.resultRows.length, 2);
  assert.equal(result.resultRows[0].value, "3、5 号");
  assert.ok(!result.resultRows.some(row => row.final));
  assert.equal(p.data.latestResult.latestDetail, "本轮出局：3、5 号；抽牌复活：3、5 号");
  event.out = [5];
  await p.refresh();
  result = p.data.history[0];
  assert.equal(result.resultRows[0].label, "最终仍出局");
  assert.equal(result.resultRows[0].value, "5 号");
  assert.equal(result.resultRows[0].final, true);
  assert.match(p.data.latestResult.latestDetail, /最终仍出局：5 号/);
  event.restored = [4];
  await p.refresh();
  assert.match(p.data.latestResult.latestDetail, /原牌复活：4 号/);
  assert.equal(p.data.history[0].resultRows.at(-1).value, "4 号");
});

test("小程序仅在本人没有技能且只能跳过时预选，仍须手动确认", async () => {
  for (const unavailableHint of ["你没有技能", "技能已使用", "新技能尚未启用，下次技能环节可用"]) {
    const p = page({ request: async () => ({ stage: "s1", action: { choices: ["pass"], unavailableHint } }) });
    const submitted = [];
    p.cmd = (type, { value }) => submitted.push([type, value]);
    p.data.room = { code: "123456", stage: "s1", phase: "skillPrepare", needsSubmission: true, me: { submitted: false } };
    await p.openAction();
    const noSkill = unavailableHint === "你没有技能";
    assert.equal(p.data.draftChoice, noSkill ? "pass" : "");
    assert.equal(p.data.skillHint, unavailableHint);
    assert.equal(p.data.actionSecret, null);
    p.closeAction();
    assert.equal(p.data.draftChoice, "");
    assert.equal(p.data.noSkillPass, false);
    assert.deepEqual(submitted, []);
    await p.openAction();
    assert.deepEqual(submitted, []);
    p.confirmChoice();
    assert.deepEqual(submitted, noSkill ? [["submit", "pass"]] : []);
  }
});

test("猎人先三选一，再显示对应号码；切换模式不提交，关闭后清除私密草稿", async () => {
  const options = [
    {value: "pass", label: "不使用技能"},
    {value: "detonate:1", label: "主动自爆并向 1号开枪"},
    {value: "detonate:11", label: "主动自爆并向 11号开枪"},
    {value: "passive:5", label: "出局时向 5号开枪"},
  ];
  const p = page({request: async () => ({stage: "s1", action: {hunterModes: true, choices: options.map(o => o.value), options}})});
  p.data.room = {code: "123456", stage: "s1", phase: "skillPrepare", needsSubmission: true, me: {submitted: false}};
  const writes = [];
  p.cmd = (...args) => writes.push(args);
  const choose = value => p.submitChoice({currentTarget: {dataset: {value}}});
  await p.openAction();
  assert.deepEqual(Array.from(p.data.actionChoices, o => o.label), ["主动技能", "被动技能", "本轮不开枪"]);
  assert.equal(p.data.skillOtherChoices[2].label, "本轮不开枪");
  await choose("pass");
  assert.equal(p.data.draftLabel, "本轮不开枪");
  assert.equal(writes.length, 0);
  await choose("mode:detonate");
  assert.deepEqual(Array.from(p.data.actionChoices, o => o.value), ["detonate:1", "detonate:11", "mode:"]);
  await choose("mode:");
  await choose("mode:passive");
  assert.deepEqual(Array.from(p.data.actionChoices, o => o.value), ["passive:5", "mode:"]);
  assert.equal(writes.length, 0);
  p.confirm = async () => true;
  await choose("passive:5");
  assert.equal(writes.length, 0);
  p.confirmChoice();
  assert.equal(writes[0][1].value, "passive:5");
  p.closeAction();
  assert.equal(p.data.hunterChoices.length, 0);
  assert.equal(p.data.hunterMode, "");
});

test("技能目标与放弃互斥，断网或未确认请求阻止提交，关闭清除草稿", async () => {
  const options = [{ value: "pass", label: "不使用技能 / 确认" }, { value: "target:2", label: "对 2号开刀" }];
  const p = page({ request: async () => ({ stage: "s1", action: { choices: options.map(c => c.value), options, swordHint: "开刀规则" } }) });
  p.data.room = { stage: "s1", phase: "skillPrepare", needsSubmission: true, me: { submitted: false }, players: [{ seat: 2, name: "玩家乙" }] };
  const writes = [];
  p.cmd = (...args) => writes.push(args);
  const choose = value => p.submitChoice({ currentTarget: { dataset: { value } } });
  await p.openAction();
  assert.equal(p.data.skillTitle, "选择本轮行动");
  assert.equal(p.data.skillHelpExpanded, false);
  p.toggleSkillHelp();
  assert.equal(p.data.skillHelpExpanded, true);
  p.closeAction();
  await p.openAction();
  assert.equal(p.data.skillHelpExpanded, false);
  p.confirmChoice();
  await choose("target:2");
  assert.equal(p.data.skillConfirmLabel, "确认对 2 号开刀");
  await choose("pass");
  assert.equal(p.data.draftChoice, "pass");
  assert.equal(p.data.draftLabel, "本轮不开刀");
  assert.equal(p.data.skillConfirmLabel, "确认本轮不开刀");
  await choose("pick-skill-target");
  assert.equal(p.data.draftChoice, "");
  p.confirmChoice();
  await choose("target:2");
  p.toggleSkillHelp();
  p.toggleSkillHelp();
  assert.equal(p.data.draftChoice, "target:2");
  await choose("pass");
  for (const patch of [{ network: false }, { hasPendingRequest: true }, { busy: true }]) {
    Object.assign(p.data, patch);
    p.confirmChoice();
    Object.assign(p.data, { network: true, hasPendingRequest: false, busy: false });
  }
  assert.equal(writes.length, 0);
  p.confirmChoice();
  assert.equal(writes[0][1].value, "pass");
  p.onHide();
  assert.equal(p.data.draftChoice, "");
  assert.equal(p.data.skillTargets.length, 0);
});

test("十二骑士各类选人技能复用确认弹窗，保留合法目标和提交值", async () => {
  const { cases, fixture } = require("./helpers/skill-target-fixtures");
  for (const [role, mode, value, selfAllowed] of cases) {
    const { room, secret } = fixture(role, mode);
    const p = page({ request: async () => secret });
    p.data.room = room;
    const writes = [];
    p.cmd = (...args) => writes.push(args);
    const choose = value => p.submitChoice({ currentTarget: { dataset: { value } } });
    await p.openAction();
    if (secret.action.hunterModes) await choose("mode:" + mode);
    assert.equal(p.data.skillTargetMode, mode, role);
    assert.equal(p.data.draftChoice, "", role);
    p.confirmChoice();
    assert.equal(writes.length, 0);
    const grid = mode === "swap" ? p.data.swapPlayers : p.data.skillTargets;
    assert.equal(grid.length, 12, role);
    assert.equal(grid.find(t => t.seat === 5).disabledReason, "已出局", role);
    assert.equal(!grid.find(t => t.seat === 2).disabledReason, selfAllowed, role);
    await choose(mode === "inspect" ? "inspect:5" : "target:5");
    assert.equal(p.data.draftChoice, "");
    if (mode === "swap") {
      const toggle = seat => p.toggleSwapSeat({ currentTarget: { dataset: { seat } } });
      toggle(5);
      assert.equal(p.data.swapSeats.length, 0);
      toggle(2);
      assert.equal(p.data.skillConfirmLabel, "请再选择一个座位");
      p.confirmChoice();
      assert.equal(writes.length, 0);
      toggle(7);
      toggle(8);
      assert.equal(p.data.swapSeats.length, 2);
      assert.match(p.data.skillConfirmLabel, /确认交换 2 号与 7 号/);
      await choose("pass");
      assert.equal(p.data.swapSeats.length, 0);
      assert.ok(p.data.swapPlayers.every(t => !t.selected));
      await choose("pick-skill-target");
      assert.equal(p.data.skillConfirmLabel, "请选择两个座位");
      toggle(2); toggle(7);
    } else {
      await choose(value);
      if (mode === "duel") assert.match(p.data.skillConsequence, /决斗失败时，你将出局/);
      if (mode === "detonate") assert.match(p.data.skillConsequence, /你将自爆出局/);
      if (mode === "passive") assert.match(p.data.skillConsequence, /替女巫出局时不触发/);
      if (mode === "inspect") assert.match(p.data.skillHint, /主动击杀能力/);
    }
    assert.equal(writes.length, 0);
    p.data.network = false; p.confirmChoice(); p.data.network = true;
    room.stage += "expired"; p.confirmChoice(); room.stage = secret.stage;
    assert.equal(writes.length, 0);
    p.confirmChoice();
    assert.equal(writes.length, 1, role);
    assert.equal(writes[0][1].value, mode === "final" ? 0 : value, role);
    p.closeAction();
    assert.equal(p.data.skillTargetMode, "");
    assert.equal(p.data.skillConsequence, "");
  }
});

test("仙女目标先选择再确认，不可选座位不生成草稿，过期或后台不提交", async () => {
  const options = [1, 3, 4].map(seat => ({ value: `target:${seat}`, label: `查验 ${seat}号并传递仙女` }));
  const p = page({ request: async () => ({ stage: "f1", action: { choices: options.map(c => c.value), options } }) });
  p.data.room = { stage: "f1", phase: "fairy", round: 2, knights: { round: 2 }, fairyHolder: 2,
    needsSubmission: true, me: { seat: 2, submitted: false },
    players: [1, 2, 3, 4, 5, 6].map(seat => ({ seat, name: `玩家${seat}`, alive: seat !== 6 })) };
  const writes = [];
  p.cmd = (...args) => writes.push(args);
  p.confirm = () => { throw new Error("仙女选择不应再弹第二层确认框"); };
  await p.openAction();
  assert.equal(p.data.stagedChoice, true);
  assert.equal(p.data.skillTargetMode, "fairy");
  assert.equal(p.data.draftChoice, "");
  assert.equal(p.data.skillConfirmLabel, "请先选择目标");
  assert.equal(p.data.skillConsequence, "查验后，仙女将传给所选玩家。");
  assert.equal(p.data.skillTargets.find(t => t.seat === 2).disabledReason, "你 · 当前持有者");
  assert.equal(p.data.skillTargets.find(t => t.seat === 5).disabledReason, "曾持有仙女");
  assert.equal(p.data.skillTargets.find(t => t.seat === 6).disabledReason, "已出局");
  const choose = value => p.submitChoice({ currentTarget: { dataset: { value } } });
  await choose("target:5");
  await choose("pass");
  assert.equal(p.data.draftChoice, "");
  p.confirmChoice();
  await choose("target:1");
  await choose("target:3");
  assert.equal(writes.length, 0);
  assert.equal(p.data.skillConfirmLabel, "确认查验 3 号");
  assert.equal(p.data.skillConsequence, "查验后，仙女将传给 3 号。");
  assert.equal(p.data.skillTargetMeta, "");
  for (const patch of [{ network: false }, { hasPendingRequest: true }, { busy: true }, { room: { ...p.data.room, stage: "f2" } }]) {
    const original = { ...p.data };
    Object.assign(p.data, patch);
    p.confirmChoice();
    Object.assign(p.data, original);
  }
  assert.equal(writes.length, 0);
  p.confirmChoice();
  assert.equal(writes[0][1].value, "target:3");
  p.onHide();
  p.confirmChoice();
  assert.equal(writes.length, 1);
  assert.equal(p.data.skillTargetMode, "");
  assert.equal(p.data.skillConsequence, "");
});

test("技能换号与不使用互斥，仅完整合法的双人选择可以提交", async () => {
  const p = page({ request: async () => ({ stage: "s1", action: { choices: ["pass", "swap:1:2", "swap:1:3", "swap:2:3"] } }) });
  p.data.room = { stage: "s1", phase: "skillPrepare", needsSubmission: true, me: { submitted: false }, players: [1, 2, 3].map(seat => ({ seat, name: "玩家" + seat })) };
  const writes = [];
  p.cmd = (...args) => writes.push(args);
  const seat = seat => p.toggleSwapSeat({ currentTarget: { dataset: { seat } } });
  await p.openAction();
  seat(2);
  p.confirmChoice();
  assert.equal(writes.length, 0);
  seat(1);
  assert.equal(p.data.draftChoice, "swap:1:2");
  await p.submitChoice({ currentTarget: { dataset: { value: "pass" } } });
  assert.equal(p.data.swapSeats.length, 0);
  assert.ok(p.data.swapPlayers.every(p => !p.selected));
  seat(3);
  assert.equal(p.data.draftChoice, "");
  seat(1);
  p.confirmChoice();
  assert.equal(writes[0][1].value, "swap:1:3");
});

test("公开记录隐藏轮次推进，保留转换与最新结果的原记录定位", async () => {
  const history = [
    { kind: "variant", text: "进入第2轮" },
    { kind: "variant", text: "本轮不转换", resultType: "conversion" },
    { kind: "skillResult", text: "技能最终结果", detail: "无人出局", startedAt: 1234567890000 },
    { kind: "variant", text: "进入第3轮" },
  ];
  const room = { code: "123456", stage: "t1", phase: "tools", capacity: 6, players: [], team: [], me: { seat: 1 }, history };
  const p = page({ request: async () => structuredClone(room) });
  p.roomCode = room.code;
  await p.refresh();
  assert.deepEqual(Array.from(p.data.history, h => h.key), [1, 2]);
  p.openHistory();
  assert.equal(p.data.visibleHistory.length, 2);
  assert.deepEqual(Array.from(p.data.visibleHistory, h => h.recordNumber), [2, 1]);
  assert.equal(p.data.latestResult.key, 2);
  assert.ok(p.data.latestResult.timeLabel);
});

test("小程序转换和查验归其他，最近查验显示座位并兼容旧记录", async () => {
  const room = dealtRoom({ board: "knights", capacity: 12, knights: { round: 1 }, history: [
    { kind: "variant", text: "本轮不转换", resultType: "conversion" },
    { kind: "skillResult", text: "技能最终结果", detail: "无人出局" },
    { kind: "variant", text: "仙女查验已完成", number: 2 },
    { kind: "variant", text: "仙女查验已完成", resultType: "fairy", number: 3, actor: 10, target: 12 },
  ] });
  const p = page({ request: async () => structuredClone(room) });
  p.roomCode = room.code;
  await p.refresh();
  assert.equal(p.data.latestResult.latestDetail, "10号查验了12号");
  assert.equal(p.data.history[2].inspectionLabel, "");
  p.openHistory();
  p.filterHistory({ currentTarget: { dataset: { filter: "skill" } } });
  assert.deepEqual(Array.from(p.data.visibleHistory, h => h.key), [1]);
  p.filterHistory({ currentTarget: { dataset: { filter: "other" } } });
  assert.deepEqual(Array.from(p.data.visibleHistory, h => h.key), [3, 2, 0]);
  assert.equal(p.data.visibleHistory[0].inspectionLabel, "10号查验了12号");
  assert.equal(p.data.visibleHistory[0].hasDetails, false);
  room.history.pop();
  await p.refresh();
  assert.equal(p.data.latestResult.text, "仙女查验已完成");
  assert.equal(p.data.latestResult.latestDetail, "");
});

test("小程序胜负登记取消及阶段过期不提交", async () => {
  let reads = 0;
  const p = page({ request: async () => {
    reads++;
    if (reads === 1) throw new Error("服务暂不可用");
    return { total: 0, wins: 0, losses: 0, excluded: 0, winRate: null, byFaction: [], byBoard: [], recent: [] };
  } });
  p.data.room = { stage: "s1", canUseTools: true, winnerOptions: [{value: "good", label: "好人胜"}] };
  let writes = 0;
  p.cmd = () => { writes++; };
  p.finishTools();
  await p.saveResult();
  assert.equal(writes, 0);
  p.pickResult({ currentTarget: { dataset: { value: "good" } } });
  p.nextResult();
  p.confirm = async () => false;
  await p.saveResult();
  assert.equal(writes, 0);
  p.finishTools();
  p.pickResult({ currentTarget: { dataset: { value: "good" } } });
  p.nextResult();
  p.data.room.stage = "s2";
  p.confirm = async () => true;
  await p.saveResult();
  assert.equal(writes, 0);
  assert.match(p.data.error, /阶段已变化/);

});

test('战绩卡：准备点自己站起，点别人只读，游戏点自己和别人均可查看', async () => {
  const players = [{seat:1,name:'甲',statsId:'a'.repeat(64)},{seat:2,name:'乙',statsId:'b'.repeat(64)}];
  let room=dealtRoom({phase:'lobby',players}); const reads=[],writes=[];
  const p=page({request:async path=>{reads.push(path);return {player:{id:players[1].statsId,seat:2},status:'available',stats:{total:0,wins:0,winRate:null,scoreTotal:0,byFaction:[]}};}});
  p.data.room=room; p.data.seats=players.map(x=>({...x,occupied:true}));
  p.confirmCommand=(...args)=>writes.push(args);p.cmd=(...args)=>writes.push(args);
  await p.seat({currentTarget:{dataset:{seat:1}}}); assert.equal(writes[0][2],'stand');assert.equal(reads.length,0);
  await p.seat({currentTarget:{dataset:{seat:2}}});assert.equal(reads.length,1);assert.equal(writes.length,1);
  assert.equal(p.data.playerCard.name,'乙');assert.equal(p.data.playerCardStats.rateLabel,'—');assert.equal(p.data.playerCardLoading,false);
  const opened=[];p.openPlayerCard=seat=>opened.push(seat);p.data.room.phase='tools';
  await p.seat({currentTarget:{dataset:{seat:1}}});await p.seat({currentTarget:{dataset:{seat:2}}});
  assert.deepEqual(opened,[1,2]);assert.equal(writes.length,1);
});
test('战绩卡：旧版未开放或异常响应显示错误，更新服务后重试显示真实汇总', async () => {
  const player={seat:1,name:'甲',statsId:'a'.repeat(64)}, info={id:player.statsId,seat:1};
  for (const old of [{player:info,status:'hidden'},{player:info,status:'unknown'},{player:info,status:'available'},null]) {
    let payload=old;
    const p=page({request:async()=>payload});p.data.room=dealtRoom({players:[player]});
    await p.openPlayerCard(1);
    assert.equal(p.data.playerCard.name,'甲');assert.equal(p.data.playerCardStats,null);
    assert.equal(p.data.playerCardLoading,false);assert.match(p.data.playerCardError,/战绩暂时无法读取/);
    payload={player:info,status:'available',stats:{total:3,wins:2,winRate:200/3,scoreTotal:2,byFaction:[]}};
    await p.retryPlayerCard();
    assert.equal(p.data.playerCardError,'');assert.equal(p.data.playerCardStats.total,3);assert.equal(p.data.playerCardStats.rateLabel,'66.7%');
  }
});
test('战绩卡：关闭、切后台及阶段变化丢弃迟到响应，重试与换座不会串人', async () => {
  let resolveStats, fail=false, room=dealtRoom({players:[{seat:1,name:'甲',statsId:'a'.repeat(64)}]});
  const p=page({request:async path=>{
    if (!path.endsWith('/stats')) return structuredClone(room);
    if (fail) throw new Error('网络暂不可用');
    return new Promise(resolve=>resolveStats=resolve);
  }});p.roomCode=room.code;await p.refresh();p.closeDealtIdentity();
  const result={player:{id:room.players[0].statsId,seat:1},status:'hidden'};
  let opening=p.openPlayerCard(1);p.closePlayerCard();resolveStats(result);await opening;assert.equal(p.data.playerCard,null);
  opening=p.openPlayerCard(1);p.onHide();resolveStats(result);await opening;assert.equal(p.data.playerCard,null);
  p.foreground=true;opening=p.openPlayerCard(1);room.stage='new-stage';await p.refresh();resolveStats(result);await opening;assert.equal(p.data.playerCard,null);
  fail=true;await p.openPlayerCard(1);assert.equal(p.data.playerCardError,'网络暂不可用');assert.equal(p.data.error,'');
  fail=false;opening=p.retryPlayerCard();resolveStats(result);await opening;assert.equal(p.data.playerCardStatus,'');assert.match(p.data.playerCardError,/战绩暂时无法读取/);assert.equal(p.data.playerCardLoading,false);
  room.players[0]={seat:1,name:'甲',statsId:'b'.repeat(64)};await p.refresh();assert.equal(p.data.playerCard,null);
});
test('最佳玩家弹窗只自动提示一次，可修改本人选票，刷新保留草稿，结算关闭弹窗', async()=>{
  const {newRoom,enter,command,publicView}=require('../server/engine');
  const r=newRoom('123456','u1','我','classic',6);for(let i=2;i<=6;i++)enter(r,'u'+i,'玩家'+i);
  const room=publicView(r,'u1');room.phase='ended';room.result={winner:'good'};
  room.honors={matchId:'match-1',status:'open',canVote:true,canClose:true,total:6,completed:0,required:3,pendingPlayers:[{seat:2,name:'林间'},{seat:5,name:'晚风'}],ballot:null,
    groups:[{key:'mvp',title:'最强 MVP',side:'胜方',skip:false,players:[{seat:1,name:'我',disabled:true},{seat:2,name:'林间'}]},
      {key:'svp',title:'最强 SVP',side:'败方',skip:false,players:[{seat:5,name:'晚风'},{seat:6,name:'小树'}]}]};
  const p=page({request:async()=>structuredClone(room),assetUrl:url=>url});p.roomCode=r.code;
  await p.refresh();assert.equal(p.data.honorDialog,true);
  assert.equal(p.data.honors.pendingLabel,'2号 林间、5号 晚风');assert.equal(p.data.honors.timeLabel,undefined);
  p.chooseHonor({currentTarget:{dataset:{key:'mvp',seat:1}}});assert.equal(p.data.honorReady,false);
  p.chooseHonor({currentTarget:{dataset:{key:'mvp',seat:2}}});p.chooseHonor({currentTarget:{dataset:{key:'svp',seat:5}}});
  await p.refresh();assert.equal(p.data.honorReady,true);assert.equal(p.data.honorDraft.mvp,2);
  p.dismissHonors();await p.refresh();assert.equal(p.data.honorDialog,false);
  assert.equal(p.data.honorPendingExpanded,false);
  p.toggleHonorPending();
  room.honors.pendingPlayers=[{seat:5,name:'晚风'}];
  await p.refresh();assert.equal(p.data.honorPendingExpanded,true);assert.equal(p.data.honors.pendingLabel,'5号 晚风');
  p.toggleHonorPending();assert.equal(p.data.honorPendingExpanded,false);
  p.toggleHonorPending();
  room.honors.ballot={mvp:2,svp:5};await p.refresh();p.openHonors();assert.equal(p.data.honorReady,true);
  let sent;p.cmd=(type,data)=>sent={type,data};p.submitHonors();assert.equal(sent.type,'honorVote');assert.equal(sent.data.matchId,'match-1');assert.equal(sent.data.mvp,2);
  room.honors={matchId:'match-1',status:'settled',mvp:[{seat:2,name:'林间',votes:3}],svp:[{seat:5,name:'晚风',votes:3}]};
  await p.refresh();assert.equal(p.data.honorDialog,false);assert.equal(p.data.honors.awards[0].players[0].votes,3);
  assert.equal(p.data.honorPendingExpanded,false);
});

test('回避角色先本地选择再确认，关闭和切后台清空私密草稿并丢弃迟到响应', async () => {
  const value = { code: '123456', stage: 1, game: 0, phase: 'lobby', balance: 1, selected: null, editable: true,
    options: [{ id: 'merlin', name: '梅林', faction: 'good', count: 1, portrait: '/assets/roles/merlin.png' }] };
  let resolve;
  const p = page({ request: async () => value }); p.roomCode = '123456';
  p.data.room = { code: '123456', phase: 'lobby', stage: 1, me: { seat: 1, ready: true, avoidance: { balance: 1 } } };
  const commands = []; p.cmd = (...args) => commands.push(args);
  await p.openAvoidance(); assert.equal(p.data.avoidanceOpen, true);
  p.chooseAvoidance({ currentTarget: { dataset: { id: 'merlin' } } });
  assert.equal(p.data.avoidanceDraft, 'merlin'); assert.equal(commands.length, 0);
  assert.equal(p.data.room.me.ready, true);
  p.saveAvoidance(); assert.equal(commands.length, 0);
  p.setAvoidanceAmount({ currentTarget: { dataset: { count: '1' } } });
  p.saveAvoidance(); assert.deepEqual(JSON.parse(JSON.stringify(commands)), [['avoidance', { allocations: { merlin: 1 } }, 'avoidance']]);
  p.mask(); assert.equal(p.data.avoidance, null); assert.equal(p.data.avoidanceDraft, '');
  const delayed = page({ request: () => new Promise(r => resolve = r) }); delayed.roomCode = '123456'; delayed.data.room = p.data.room;
  const loading = delayed.openAvoidance(); delayed.onHide(); resolve(value); await loading;
  assert.equal(delayed.data.avoidanceOpen, false); assert.equal(delayed.data.avoidance, null);
});

test('对局角色说明仅在已揭示时打开，关闭保留身份卡，遮盖或身份变更清空弹层', async () => {
  const room=dealtRoom({me:{seat:1,identityRevision:1}});
  const p=page({request:async()=>structuredClone(room)});
  p.roomCode=room.code;p.data.room=structuredClone(room);
  const secret={role:'红刀客·奥伯伦',info:{ability:{brief:'角色规则'},showRoleHelp:true,roleOverview:{hasDetails:true}},identityHistory:[{id:1,current:true},{id:0}]};
  const toggle={currentTarget:{dataset:{surface:'role'}}};
  p.data.secret=secret;
  p.openIdentityRoleHelp();assert.equal(p.data.identityRoleHelpOpen,false);
  p.data.revealed=true;
  p.openIdentityRoleHelp();assert.equal(p.data.identityRoleHelpOpen,true);
  assert.equal(p.data.identityHelpExpanded,false);
  p.toggleIdentityHelp(toggle);assert.equal(p.data.identityHelpExpanded,true);
  p.openIdentityHistory();assert.equal(p.data.identityHistoryOpen,false);
  p.closeIdentityRoleHelp();assert.equal(p.data.identityRoleHelpOpen,false);
  assert.equal(p.data.identityHelpExpanded,false);
  assert.equal(p.data.revealed,true);assert.equal(p.data.secret,secret);
  p.openIdentityRoleHelp();p.toggleIdentityHelp(toggle);await p.reveal();
  assert.equal(p.data.identityRoleHelpOpen,false);assert.equal(p.data.secret,null);
  assert.equal(p.data.identityHelpExpanded,false);
  p.data.secret=secret;p.data.revealed=true;
  p.openIdentityRoleHelp();p.onHide();
  assert.equal(p.data.identityRoleHelpOpen,false);assert.equal(p.data.secret,null);
  p.foreground=true;p.data.secret=secret;p.data.revealed=true;
  p.openIdentityRoleHelp();room.me.identityRevision=2;await p.refresh();
  assert.equal(p.data.identityRoleHelpOpen,false);assert.equal(p.data.secret,null);
});

test('换牌遇到断网、忙碌或待确认请求时仍可收起，恢复后可重新翻开未确认的牌', async () => {
  const secret={role:'红猎人',stage:'s',identityRevision:2,information:'没有视野。 私密能力。'};
  for (const unavailable of [{network:false}, {busy:true}, {hasPendingRequest:true}]) {
    const p=page({request:async()=>secret});
    p.cmd=()=>assert.fail('此时不能提交身份确认');
    p.data.room={stage:'s',me:{identityChanged:true,identityRevision:2}};
    p.showIdentityChange();
    await p.revealDealtIdentity();
    p.toggleIdentityHelp({currentTarget:{dataset:{surface:'dealt'}}});
    assert.equal(p.data.identityHelpExpanded,true);
    Object.assign(p.data,unavailable);
    p.closeDealtIdentity();
    assert.equal(p.data.dealtIdentitySecret,null);
    assert.equal(p.data.identityChange,null);
    assert.equal(p.data.identityHelpExpanded,false);
    Object.assign(p.data,{network:true,busy:false,hasPendingRequest:false});
    p.showIdentityChange();
    assert.equal(p.data.dealtIdentitySecret,null);
    await p.revealDealtIdentity();
    assert.equal(p.data.dealtIdentitySecret.role,'红猎人');
  }
});

test('小程序进桌兼容旧接口的用卡张数，当前接口直接使用总数', async () => {
  const { newRoom, publicView } = require('../server/engine');
  const room = publicView(newRoom('123456', 'host', '房主', 'classic', 6), 'host');
  const path = '/api/rooms/' + room.code;
  for (const [card, detail, expected] of [
    [{ balance: 3 }, { balance: 3 }, 3],
    [{ balance: 0 }, { balance: 0 }, 0],
    [{ balance: 0 }, { balance: 0, factionBalance: 2 }, 2],
    [{ balance: 3 }, { balance: 3, factionBalance: 1 }, 4],
    [{ balance: 3, totalBalance: 4 }, null, 4],
  ]) {
    const calls = [];
    const p = page({ request: async url => {
      calls.push(url);
      if (url === path) return { ...room, me: { ...room.me, avoidance: { ...card, selected: true } } };
      return { code: room.code, stage: room.stage, phase: 'lobby', ...detail };
    } });
    p.roomCode = room.code;
    await p.refresh();
    assert.equal(p.data.room.me.avoidance.totalBalance, expected);
    assert.equal(p.data.room.me.avoidance.selected, true);
    assert.deepEqual(calls, detail ? [path, path + '/avoidance'] : [path]);
  }
});

test('本局用卡只在确认时替换，选项来自当前板子，关闭重开回到已保存的卡', async () => {
  const value = { code: '123456', stage: 1, phase: 'lobby', balance: 2, factionBalance: 1,
    selected: 'merlin', selectedFaction: null, editable: true, options: [
      { id: 'merlin', name: '梅林', faction: 'good', count: 1 }, { id: 'assassin', name: '刺客', faction: 'evil', count: 1 },
      { id: 'blueThief', name: '蓝盗贼', faction: 'third', count: 1 }, { id: 'redThief', name: '红盗贼', faction: 'third', count: 1 },
    ] };
  const p = page({ request: async () => value }); p.roomCode = value.code;
  p.data.room = { code: value.code, phase: 'lobby', stage: 1, me: { seat: 1, ready: true } };
  const commands = []; p.cmd = (...args) => commands.push(args);
  const event = dataset => ({ currentTarget: { dataset } });
  await p.openAvoidance(); assert.equal(p.data.avoidance.tab, 'avoidance');
  p.switchCardTab(event({ tab: 'faction' })); p.chooseAvoidance(event({ id: 'third' }));
  assert.deepEqual(p.data.avoidance.factions.map(o => o.id), ['good', 'evil', 'third']);
  assert.match(p.data.avoidance.exampleText, /蓝盗贼、红盗贼/);
  assert.equal(p.data.avoidance.replaces, '回避梅林');
  p.closeAvoidance(); await p.openAvoidance();
  assert.equal(p.data.avoidanceDraft, 'merlin'); assert.equal(commands.length, 0);
  p.switchCardTab(event({ tab: 'faction' })); p.chooseAvoidance(event({ id: 'third' })); p.saveAvoidance();
  assert.deepEqual(JSON.parse(JSON.stringify(commands)), [['avoidance', { faction: 'third' }, 'avoidance']]);
  value.selected = null; value.selectedFaction = 'third'; p.closeAvoidance(); await p.openAvoidance();
  assert.equal(p.data.avoidance.tab, 'faction'); assert.equal(p.data.avoidanceDraft, 'third');
  p.cancelAvoidance(); assert.equal(commands[1][1].role, null);
});

test('小程序内奸计分表单提交带刀方与房主确认的独赢条件', async () => {
  const scoring = require('../server/scoring'), p = page({});
  p.data.room = { code:'123456', stage:'shadow-finish', canUseTools:true, players:[{seat:1,name:'甲'}],
    scoreSettlement:scoring.optionsFor('shadow-assist',scoring.policy()), settlementRequiresActor:false };
  let sent;
  p.cmd = async (type, input) => { sent = input; };
  const choose = (method, dataset) => p[method]({currentTarget:{dataset}});
  p.finishTools();
  choose('pickScoreReason',{id:'assassination'}); p.nextResult();
  choose('pickScoreTarget',{seat:1}); p.nextResult();
  assert.equal(p.data.resultStep,'board');
  choose('pickBoardChoice',{field:'knife',value:'traitor'}); p.nextResult();
  assert.equal(p.data.resultStep,'board');
  choose('pickBoardChoice',{field:'blueSolo',value:'yes'}); p.nextResult();
  assert.equal(p.data.resultStep,'review');
  p.confirm = async () => true;
  await p.saveResult();
  assert.deepEqual({...sent.boardChoices},{knife:'traitor',blueSolo:'yes'});
  assert.equal(sent.scoreTarget,1);
});

test("沿用刚通过的队伍只预选座号，任务按房主最后的选择发起", async () => {
  const p = page({});
  const picks = [1, 3, 5, 7];
  const vote = { kind: "toolVote", approved: true, team: picks };
  const room = dealtRoom({ stage: "vote-end", canUseTools: true, history: [vote],
    players: Array.from({ length: 8 }, (_, i) => ({ seat: i + 1, alive: true })) });
  p.data.room = room;
  const sent = [];
  p.cmd = (kind, body) => sent.push({ kind, body });
  const tap = dataset => ({ currentTarget: { dataset } });
  const reuse = () => p.openTool(tap({ kind: "quest", voteStage: "vote-end" }));
  reuse();
  assert.deepEqual(Array.from(p.data.toolSeats), picks);
  assert.equal(sent.length, 0);
  p.toggleToolSeat(tap({ seat: 3 }));
  p.toggleToolSeat(tap({ seat: 2 }));
  p.pickToolThreshold(tap({ value: 2 }));
  await p.launchTool();
  assert.deepEqual(Array.from(sent[0].body.team), [1, 5, 7, 2]);
  assert.equal(sent[0].body.threshold, 2);
  assert.deepEqual(vote.team, picks);
  p.openTool(tap({ kind: "quest" }));
  assert.equal(p.data.toolSeats.length, 0);
  p.closeTool();
  reuse();
  room.stage = "skill-round";
  await p.launchTool();
  assert.equal(sent.length, 1);
  assert.equal(p.data.toolType, "");
  reuse();
  assert.equal(p.data.toolType, "");
  const { reusableQuestTeam } = require("../miniprogram/room-sheet-presentation");
  for (const patch of [
    { history: [{ ...vote, approved: false }] }, { history: [{ ...vote, team: [] }] },
    { history: [vote, { kind: "skillResult" }] }, { history: [vote, { kind: "toolCanceled" }] },
    { hasActiveOperation: true }, { canUseTools: false }, { result: {} },
    { players: room.players.filter(p => p.seat !== 3) },
    { players: room.players.map(p => ({ ...p, alive: p.seat !== 5 })) },
  ]) assert.deepEqual(reusableQuestTeam({ ...room, ...patch }), []);
});

test("发牌前核对实际设置，返回调整、离开和设置变化均不发牌", async () => {
  const p = page({});
  const room = { code: "123456", stage: "ready", phase: "lobby", boardName: "十二骑士", capacity: 12,
    players: Array.from({ length: 12 }, () => ({ ready: true })), me: { isHost: true },
    fairyEnabled: true, scoreSettings: { enabled: true }, badgeSettings: { enabled: false } };
  p.data.room = room;
  const commands = [], prompts = [];
  let choice = false, adjust = 0;
  p.cmd = (...args) => commands.push(args);
  p.toggleRoomSettings = () => adjust++;
  p.confirm = async (...args) => { prompts.push(args); return choice; };
  await p.start();
  const [title, , primary, options] = prompts[0];
  assert.equal(title, "给 12 位玩家发牌？");
  assert.equal(primary, "确认发牌");
  assert.deepEqual(options.deal.facts.map(f => f.enabled), [true, true, false]);
  assert.equal(adjust, 0);
  choice = "adjustDeal";
  await p.start();
  assert.equal(adjust, 1);
  p.confirm = async () => { room.badgeSettings.enabled = true; return true; };
  await p.start();
  assert.match(p.data.error, /重新核对/);
  assert.equal(commands.length, 0);
  p.confirm = async () => true;
  await p.start();
  assert.equal(commands.length, 1);
  assert.equal(commands[0][0], "start");
  assert.equal(commands[0][1].flexible, true);
  room.players[1].ready = false;
  await p.start();
  assert.equal(commands.length, 1);
});

test("小程序投票技能与选票一起确认，收屏清空本人选项", async () => {
  const action = { kind: "vote", choices: ["approve","reject"], voteSkills: [{ value: "block", label: "封锁双兰斯" }] };
  const p = page({ request: async () => ({ stage: "vote1", action }) });
  p.data.room = { stage: "vote1", phase: "teamVote", needsSubmission: true, me: { submitted: false } };
  const writes = [];
  p.cmd = (type, input) => writes.push({ type, ...input });
  await p.openAction();
  assert.deepEqual(Array.from(p.data.voteSkills, option => option.label), ["保留技能","封锁双兰斯"]);
  p.selectVoteSkill({ currentTarget: { dataset: { index: 1 } } });
  p.confirmChoice();
  assert.deepEqual(writes, []);
  await p.submitChoice({ currentTarget: { dataset: { value: "approve" } } });
  p.confirmChoice();
  assert.deepEqual(writes, [{ type: "submit", value: "approve", voteSkill: "block" }]);
  p.onHide();
  assert.equal(p.data.voteSkills.length, 0);
  assert.equal(p.data.voteSkillIndex, 0);
});
