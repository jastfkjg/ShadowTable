const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const { BOARDS } = require("../server/engine");
function page(api, wxOverrides = {}) {
  let definition;
  vm.runInNewContext(
    fs.readFileSync(
      require.resolve("../miniprogram/pages/settings/settings.js"),
      "utf8",
    ),
    {
      require: name => name === '../../dialog'
        ? { show: options => new Promise(resolve => (wxOverrides.showModal || (o => o.success({ confirm: true, password: "test-password" })))({ ...options, success: answer => { options.success?.(answer); resolve(answer); } })) }
        : api,
      Page: (p) => (definition = p),
      wx: {
        showToast: () => {},
        navigateBack: () => {},
        redirectTo: () => {},
        showModal: (o) => o.success({ confirm: true }),
        ...wxOverrides,
      },
    },
  );
  return {
    ...definition,
    data: structuredClone(definition.data),
    alive: true,
    foreground: true,
    code: "123456",
    setData(d) {
      Object.assign(this.data, d);
    },
  };
}
const room = () => ({
  code: "123456",
  board: "knights",
  boardName: "十二骑士",
  capacity: 12,
  phase: "tools",
  stage: "s1",
  players: [{ seat: 1 }],
  me: { isHost: true },
  showSkillDetails: false,
});
test('计分开关自动保存且按服务端板子与人数应用默认值，同人数换板重设，发牌后锁定',async()=>{
  let r={...room(),phase:'lobby',board:'classic',capacity:6,scoreSettings:{enabled:false,editable:true,defaultEnabledBoards:structuredClone(require('../server/scoring-rules.json').defaultEnabledBoards),unavailableReason:null}};
  const writes=[];
  const p=page({login:async()=>{},requestId:()=> 'score-setting',request:async(url,method,data)=>{
    if(method==='POST'){writes.push(data);r={...r,board:data.board,capacity:data.capacity,scoreSettings:{...r.scoreSettings,enabled:data.scoreEnabled}};return {ok:true};}
    return url==='/api/boards'?{boards:BOARDS}:structuredClone(r);
  }});
  await p.load();assert.equal(p.data.scoreEnabled,false);
  await p.toggleScoring({detail:{value:true}});assert.equal(writes[0].scoreEnabled,true);assert.equal(p.data.dirty,false);
  await p.pickCapacity({detail:{value:p.data.capacities.indexOf(12)}});assert.equal(p.data.scoreEnabled,false);assert.equal(writes.at(-1).scoreEnabled,false);
  await p.pickBoard({detail:{value:p.data.choices.findIndex(board=>board.id==='knights')}});assert.equal(p.data.scoreEnabled,false);
  await p.toggleScoring({detail:{value:false}});assert.equal(p.data.scoreEnabled,false);
  await p.load();assert.equal(p.data.scoreEnabled,false);
  await p.pickBoard({detail:{value:p.data.choices.findIndex(board=>board.id==='classic-court')}});assert.equal(p.data.scoreEnabled,false);
  await p.toggleScoring({detail:{value:true}});assert.equal(p.data.scoreEnabled,true);
  await p.pickBoard({detail:{value:p.data.choices.findIndex(board=>board.id==='chaos')}});assert.equal(p.data.scoreEnabled,false);
  await p.pickBoard({detail:{value:p.data.choices.findIndex(board=>board.id==='knights')}});assert.equal(p.data.scoreEnabled,false);
  await p.pickCapacity({detail:{value:p.data.capacities.indexOf(10)}});assert.equal(p.data.scoreEnabled,false);
  await p.pickBoard({detail:{value:p.data.choices.findIndex(board=>board.id==='knights-10')}});assert.equal(p.data.scoreEnabled,false);
  await p.pickCapacity({detail:{value:p.data.capacities.indexOf(11)}});assert.equal(p.data.scoreEnabled,false);
  await p.pickBoard({detail:{value:p.data.choices.findIndex(board=>board.id==='knights-11')}});assert.equal(p.data.scoreEnabled,false);
  await p.pickCapacity({detail:{value:p.data.capacities.indexOf(13)}});assert.equal(p.data.scoreEnabled,false);
  await p.pickCapacity({detail:{value:p.data.capacities.indexOf(6)}});assert.equal(p.data.scoreEnabled,false);
  r.phase='tools';r.scoreSettings.editable=false;await p.load();const count=writes.length;
  await p.toggleScoring({detail:{value:true}});assert.equal(writes.length,count);
  delete r.scoreSettings;await p.load();await p.toggleFairy({detail:{value:false}});
  assert.equal(p.data.dirty,false);
});
test('计分保存结果未确认时锁定开关并保留同一请求重试',async()=>{
  let fail=true,r={...room(),phase:'lobby',scoreSettings:{enabled:true,editable:true,defaultEnabledMinPlayers:10}};
  const writes=[];
  const p=page({login:async()=>{},requestId:()=> 'same-score-id',request:async(url,method,data,id)=>{
    if(method==='POST'){writes.push({id,data:JSON.stringify(data)});if(fail)throw Error('网络未确认');r.scoreSettings.enabled=data.scoreEnabled;return {ok:true};}
    return url==='/api/boards'?{boards:BOARDS}:structuredClone(r);
  }});
  await p.load();await p.toggleScoring({detail:{value:false}});assert.equal(p.data.pendingSave,true);
  await p.toggleScoring({detail:{value:true}});assert.equal(writes.length,1);assert.equal(p.data.scoreEnabled,false);
  fail=false;await p.save();assert.deepEqual(writes[0],writes[1]);assert.equal(p.data.scoreEnabled,false);assert.equal(p.data.pendingSave,false);
});
test("设置页仅管理员可进入，不读取他人的设置表单", async () => {
  const p = page({
    login: async () => {},
    request: async () => ({ ...room(), me: { isHost: false } }),
  });
  await p.load();
  assert.equal(p.data.authorized, false);
  assert.ok(p.data.error.includes("仅房主管理员"));
  assert.equal(p.data.room, null);
});

test("设置后台刷新保留内容并锁定操作，断网保留快照，权限失效关闭管理入口", async () => {
  let finish, failure, delayed = false;
  const p = page({ login: async () => {}, request: async url => {
    if (url === '/api/boards') return { boards: BOARDS };
    if (delayed) return new Promise((resolve, reject) => { finish = resolve; failure = reject; });
    return kickRoom();
  } });
  await p.load();
  const previous = p.data.room;
  delayed = true;
  const refreshing = p.load();
  await new Promise(setImmediate);
  assert.equal(p.data.room, previous);
  assert.equal(p.data.authorized, true);
  assert.equal(p.data.loading, false);
  assert.equal(p.settingsLocked(), true);
  p.openTransfer(); p.openKick();
  assert.equal(p.data.showTransferPicker, false);
  assert.equal(p.data.showKickPicker, false);
  p.toggleFairy({ detail: { value: true } });
  assert.equal(p.data.dirty, false);
  finish({ ...kickRoom(), stage: 's2' }); await refreshing;
  assert.equal(p.original.stage, 's2');
  assert.equal(p.data.refreshing, false);
  const offline = p.load(); await new Promise(setImmediate);
  failure(new Error('网络异常')); await offline;
  assert.equal(p.data.authorized, true);
  assert.equal(p.data.room.stage, 's2');
  const revoked = p.load(); await new Promise(setImmediate);
  finish({ ...kickRoom(), me: { isHost: false } }); await revoked;
  assert.equal(p.data.authorized, false);
  assert.equal(p.settingsLocked(), true);
});
test("开关调整后自动提交并显示服务端状态，无需手动保存", async () => {
  let r = room();
  const writes = [];
  const p = page({
    login: async () => {},
    requestId: () => "id1",
    request: async (path, method, data) => {
      if (method === "POST") {
        writes.push(data);
        r = { ...r, showSkillDetails: data.visible };
        return { ok: true };
      }
      return path === "/api/boards" ? { boards: BOARDS } : r;
    },
  });
  await p.load();
  assert.equal(p.data.dirty, false);
  await p.toggleVisibility({ detail: { value: true } });
  assert.equal(writes.length, 1);
  assert.equal(writes[0].type, "updateSettings");
  assert.equal(writes[0].visible, true);
  assert.equal(p.data.dirty, false);
});
test("设置保存网络未确认时重试保持原请求，阶段变化后刷新而不反复失败", async () => {
  let failed = true;
  const ids = [];
  const p = page({
    login: async () => {},
    requestId: () => "same-id",
    request: async (path, method, data, id) => {
      if (method === "POST") {
        ids.push(id);
        if (failed) throw new Error("网络未确认");
        return { ok: true };
      }
      return path === "/api/boards" ? { boards: BOARDS } : room();
    },
  });
  await p.load();
  await p.toggleVisibility({ detail: { value: true } });
  assert.equal(p.data.pendingSave, true);
  failed = false;
  await p.save();
  assert.deepEqual(ids, ["same-id", "same-id"]);
  assert.equal(p.pending, null);
});

test("保存时阶段已变化会刷新设置，不重复提交旧阶段", async () => {
  let changed = false;
  const p = page({
    login: async () => {},
    requestId: () => "id",
    request: async (path, method) => {
      if (method === "POST") {
        changed = true;
        throw Object.assign(new Error("阶段已变化"), { status: 409 });
      }
      return path === "/api/boards"
        ? { boards: BOARDS }
        : { ...room(), stage: changed ? "s2" : "s1" };
    },
  });
  await p.load();
  await p.toggleVisibility({ detail: { value: true } });
  assert.equal(p.original.stage, "s2");
  assert.equal(p.data.dirty, false);
  assert.equal(p.pending, null);
  assert.ok(p.data.error.includes("重新修改"));
});

test("设置保存401后重新登录并沿用原请求编号与内容恢复", async () => {
  let authenticated = true,
    expired = false,
    logins = 0;
  const writes = [];
  const p = page({
    login: async () => {
      logins++;
      authenticated = true;
    },
    requestId: () => "original-save",
    request: async (path, method, data, id) => {
      if (method === "POST") {
        writes.push({ id, data: JSON.stringify(data), authenticated });
        if (!expired) {
          expired = true;
          authenticated = false;
          throw Object.assign(new Error("登录已过期"), { status: 401 });
        }
        if (!authenticated)
          throw Object.assign(new Error("登录已过期"), { status: 401 });
        return { ok: true };
      }
      return path === "/api/boards" ? { boards: BOARDS } : room();
    },
  });
  await p.load();
  await p.toggleVisibility({ detail: { value: true } });
  assert.equal(p.data.pendingSave, true);
  const beforeRetry = logins;
  await p.save();
  assert.ok(logins > beforeRetry);
  assert.equal(writes.length, 2);
  assert.equal(writes[1].authenticated, true);
  assert.equal(writes[1].id, writes[0].id);
  assert.equal(writes[1].data, writes[0].data);
  assert.equal(p.pending, null);
  assert.equal(p.data.pendingSave, false);
});

const transferRoom = () => ({
  ...room(),
  players: [
    { seat: 1, name: "甲" },
    { seat: 2, name: "乙" },
  ],
  me: { isHost: true, seat: 1 },
});
test("设置页在各阶段可移交，成功后退出管理页面", async () => {
  for (const phase of ["lobby", "tools", "ended", "terminated"]) {
    const writes = [];
    let returned = false;
    const p = page(
      {
        login: async () => {},
        requestId: () => "transfer-id",
        request: async (path, method, data) => {
          if (method === "POST") {
            writes.push(data);
            return { ok: true };
          }
          return path === "/api/boards"
            ? { boards: BOARDS }
            : { ...transferRoom(), phase };
        },
      },
      {
        navigateBack: () => {
          returned = true;
        },
      },
    );
    await p.load();
    assert.equal(p.data.transferPlayers.length, 1);
    await p.transfer({ currentTarget: { dataset: { seat: 1 } } });
    assert.equal(writes.length, 0);
    await p.transfer({ currentTarget: { dataset: { seat: 2 } } });
    assert.equal(writes[0].type, "transfer");
    assert.equal(writes[0].seat, 2);
    assert.equal(p.data.authorized, false);
    assert.equal(returned, true);
  }
});
test("移交取消不提交，网络未确认时沿用原请求重试", async () => {
  const writes = [];
  let confirmed = false;
  const p = page(
    {
      login: async () => {},
      requestId: () => "transfer-id",
      request: async (path, method, data, id) => {
        if (method === "POST") {
          writes.push({ id, data: JSON.stringify(data) });
          if (writes.length === 1) throw new Error("网络未确认");
          return { ok: true };
        }
        return path === "/api/boards" ? { boards: BOARDS } : transferRoom();
      },
    },
    { showModal: (o) => o.success({ confirm: confirmed }) },
  );
  await p.load();
  const event = { currentTarget: { dataset: { seat: 2 } } };
  await p.transfer(event);
  assert.equal(writes.length, 0);
  confirmed = true;
  await p.transfer(event);
  assert.equal(p.data.pendingTransfer, true);
  await p.save();
  assert.equal(writes.length, 1);
  await p.sendTransfer();
  assert.deepEqual(writes[1], writes[0]);
  assert.equal(p.data.pendingTransfer, false);
});
test("移交阶段冲突刷新，权限撤销后禁止继续移交", async () => {
  for (const status of [409, 403]) {
    let changed = false;
    const p = page({
      login: async () => {},
      requestId: () => "transfer-id",
      request: async (path, method) => {
        if (method === "POST") {
          changed = true;
          throw Object.assign(new Error("请求失效"), { status });
        }
        return path === "/api/boards"
          ? { boards: BOARDS }
          : { ...transferRoom(), stage: changed ? "s2" : "s1" };
      },
    });
    await p.load();
    await p.transfer({ currentTarget: { dataset: { seat: 2 } } });
    assert.equal(p.transferPending, null);
    assert.equal(p.data.busy, false);
    if (status === 409) assert.equal(p.original.stage, "s2");
    else assert.equal(p.data.authorized, false);
  }
});

test("移交选择弹窗按需打开，取消不提交，空房或保存中不可打开", () => {
  const p = page({});
  p.data.authorized = true;
  p.data.loading = false;
  p.openTransfer();
  assert.equal(p.data.showTransferPicker, false);
  p.data.transferPlayers = [{ seat: 2, name: "乙" }];
  p.openTransfer();
  assert.equal(p.data.showTransferPicker, true);
  p.closeTransfer();
  assert.equal(p.data.showTransferPicker, false);
  assert.equal(p.transferPending, undefined);
  p.pending = { id: "saving" };
  p.openTransfer();
  assert.equal(p.data.showTransferPicker, false);
});

function kickRoom() {
  return { ...room(), phase: "lobby", canKick: true, me: { isHost: true, seat: 1 }, players: [{ seat: 1, name: "房主", managementId: "m1" }, { seat: 2, name: "同名玩家", managementId: "m2" }, { seat: 3, name: "同名玩家", managementId: "m3" }] };
}
const chooseKick = p => p.kick({ currentTarget: { dataset: { seat: 2 } } });
test("设置页移出需确认，取消无请求，进行中不打开选择列表", async () => {
  const writes = [];
  let prompt;
  const p = page({ login: async () => {}, request: async (path, method, data) => {
    if (method === "POST") writes.push(data);
    return path === "/api/boards" ? { boards: BOARDS } : kickRoom();
  } }, { showModal: options => { prompt = options; options.success({ confirm: false }); } });
  await p.load();
  p.openKick();
  assert.equal(p.data.showKickPicker, true);
  await chooseKick(p);
  assert.match(prompt.content, /2号 · 同名玩家/);
  assert.equal(prompt.confirmText, "移出");
  assert.equal(writes.length, 0);
  p.closeKick();
  p.data.room.canKick = false;
  p.openKick();
  await chooseKick(p);
  assert.equal(p.data.showKickPicker, false);
  assert.equal(writes.length, 0);
});
test("移出请求丢失响应时重试原编号和成员，成功保留未保存设置", async () => {
  let r = kickRoom(), dropped = true;
  const writes = [];
  const p = page({ login: async () => {}, requestId: () => "kick-request", request: async (path, method, data, id) => {
    if (method === "POST") {
      writes.push({ id, data });
      r = { ...r, stage: "s2", players: r.players.filter(p => p.seat !== 2) };
      if (dropped) { dropped = false; throw new Error("响应丢失"); }
      return { accepted: true };
    }
    return path === "/api/boards" ? { boards: BOARDS } : r;
  } });
  await p.load();
  p.setData({ visible: true });
  p.updateDirty();
  await chooseKick(p);
  assert.equal(p.data.pendingKick, true);
  p.openTransfer();
  assert.equal(p.data.showTransferPicker, false);
  await p.save();
  assert.equal(writes.length, 1);
  await p.sendKick();
  assert.equal(p.data.pendingKick, false);
  assert.equal(p.data.visible, true);
  assert.equal(p.data.dirty, true);
  assert.equal(p.data.transferPlayers.length, 1);
  assert.deepEqual(writes[0], writes[1]);
  assert.equal(writes[0].data.targetId, "m2");
  assert.equal(writes[0].data.stage, "s1");
});
test("移出确认后房间变化时刷新列表，不自动重试新成员", async () => {
  let r = kickRoom(), count = 0;
  const p = page({ login: async () => {}, requestId: () => "kick-request", request: async (path, method) => {
    if (method === "POST") { count++; r = { ...r, stage: "s2", phase: "tools", canKick: false }; throw Object.assign(new Error("状态变化"), { status: 409 }); }
    return path === "/api/boards" ? { boards: BOARDS } : r;
  } });
  await p.load();
  await chooseKick(p);
  assert.equal(count, 1);
  assert.equal(p.data.pendingKick, false);
  assert.equal(p.data.room.canKick, false);
  assert.match(p.data.error, /房间或座位已变化/);
});

test("湖仙随人数应用默认，切板保留选择，开关自动保存", async () => {
  let r = { ...room(), board: "classic", capacity: 7, phase: "lobby", fairyEnabled: false };
  const writes = [];
  const p = page({
    login: async () => {}, requestId: () => "fairy-settings",
    request: async (path, method, data) => {
      if (method === "POST") {
        writes.push(data);
        r = { ...r, board: data.board, capacity: data.capacity, fairyEnabled: data.fairyEnabled };
        return { ok: true };
      }
      return path === "/api/boards" ? { boards: BOARDS } : r;
    },
  });
  await p.load();
  assert.equal(p.data.fairyEnabled, false);
  await p.toggleFairy({ detail: { value: true } });
  assert.equal(writes[0].fairyEnabled, true);
  assert.equal(p.data.dirty, false);
  p.updateChoices(6, "classic");
  assert.equal(p.data.fairyEnabled, false);
  p.toggleFairy({ detail: { value: true } });
  assert.equal(p.data.fairyEnabled, false);
  p.updateChoices(8, "classic");
  assert.equal(p.data.fairyEnabled, true);
  p.updateChoices(10, "classic-court");
  await p.toggleFairy({ detail: { value: false } });
  p.updateChoices(10, "knights-10");
  assert.equal(p.data.fairyEnabled, false);
});

test("人数和板子自动保存，保存中阻止重复修改且不隐藏设置表单", async () => {
  let r = { ...room(), board: "classic", capacity: 7, phase: "lobby" };
  let finish;
  const writes = [];
  const p = page({ login: async () => {}, requestId: () => "id",
    request: async (path, method, data) => {
      if (method === "POST") {
        writes.push(data);
        await new Promise(resolve => { finish = resolve; });
        r = { ...r, board: data.board, capacity: data.capacity, fairyEnabled: data.fairyEnabled };
        return {};
      }
      return path === "/api/boards" ? { boards: BOARDS } : r;
    },
  });
  await p.load();
  const saving = p.pickCapacity({ detail: { value: p.data.capacities.indexOf(10) } });
  await new Promise(setImmediate);
  assert.equal(p.data.busy, true);
  assert.equal(p.data.loading, false);
  assert.equal(p.data.authorized, true);
  p.toggleFairy({ detail: { value: false } });
  assert.equal(p.data.fairyEnabled, true);
  finish();
  await saving;
  assert.equal(p.original.capacity, 10);
  const boardSave = p.pickBoard({ detail: { value: p.data.choices.findIndex(b => b.id === "knights-10") } });
  await new Promise(setImmediate);
  finish();
  await boardSave;
  assert.equal(writes.length, 2);
  assert.equal(p.original.board, "knights-10");
  assert.equal(p.data.dirty, false);
  assert.equal(p.data.busy, false);
});

test("自动保存后核对发现房主已变更，撤销设置权限", async () => {
  let host = true;
  const p = page({ login: async () => {}, requestId: () => "id", request: async (path, method) => {
    if (method === "POST") { host = false; return {}; }
    return path === "/api/boards" ? { boards: BOARDS } : { ...room(), me: { isHost: host } };
  } });
  await p.load();
  await p.toggleVisibility({ detail: { value: true } });
  assert.equal(p.data.authorized, false);
  assert.equal(p.data.busy, false);
});

test('徽章开关取消和验密失败时恢复关闭，重新输入可开启，关闭无需密码', async () => {
  const r = { ...room(), phase: 'lobby', badgeSettings: { enabled: false, editable: true } };
  let errors = 0;
  const writes = [], answers = [{ confirm: false }, { confirm: true, password: 'bad' }, { confirm: true, password: 'right' }];
  const p = page({
    login: async () => {}, requestId: () => 'save-badge',
    request: async (url, method, data) => {
      if (method !== 'POST') return url === '/api/boards' ? { boards: BOARDS } : structuredClone(r);
      writes.push(data);
      if (data.badgeEnabled && data.settingsPassword !== 'right') throw Object.assign(Error('房间设置密码错误'), { status: 400 });
      r.badgeSettings.enabled = data.badgeEnabled;
    },
  }, { showModal: options => {
    if (options.variant === 'room-password') return options.success(answers.shift());
    assert.equal(options.title, '开启失败');
    assert.equal(options.variant, 'room-password-error');
    assert.equal(options.content, '房间设置密码错误');
    assert.equal(options.showCancel, false);
    errors++;
    options.success({ confirm: true });
  } });
  await p.load();
  const toggle = value => p.toggleBadges({ detail: { value } });
  await toggle(true);
  assert.equal(writes.length, 0);
  await toggle(true);
  assert.equal(errors, 1);
  assert.equal(p.data.error, '');
  assert.equal(p.data.badgeEnabled, false);
  assert.equal(p.data.pendingSave, false);
  await toggle(true);
  assert.equal(p.data.badgeEnabled, true);
  await toggle(false);
  assert.equal(p.data.badgeEnabled, false);
  assert.equal('settingsPassword' in writes.at(-1), false);
});

test("板子暂不计分时不弹密码框或提交计分更改，仍可复制房间号", async () => {
  const r = {
    ...room(), board: "queens", capacity: 10, phase: "lobby",
    scoreSettings: { enabled: false, editable: true, unavailableReason: "本板子暂未参与计分" },
  };
  const copies = [];
  const p = page({
    login: async () => {},
    request: async (url, method) => {
      assert.notEqual(method, "POST");
      return url === "/api/boards" ? { boards: BOARDS } : r;
    },
  }, {
    showModal: () => assert.fail("不可用的计分项不应要求密码"),
    setClipboardData: ({ data, success }) => { copies.push(data); success(); },
  });
  await p.load();
  await p.toggleScoring({ detail: { value: true } });
  assert.equal(p.data.scoreEnabled, false);
  assert.equal(p.data.dirty, false);
  p.copyRoomCode();
  p.setData({ authorized: false });
  p.copyRoomCode();
  assert.deepEqual(copies, [r.code]);
});

test("人数变化时板子标题与选择器同步显示该人数的名称", async () => {
  const r = { ...room(), phase: "lobby", board: "classic", capacity: 9 };
  const p = page({
    login: async () => {},
    request: async url => url === "/api/boards" ? { boards: BOARDS } : r,
  });
  await p.load();
  assert.equal(p.data.choices[p.data.boardIndex].name, "阿瓦隆 · 9人逆仆");
  p.updateChoices(8, "classic");
  assert.equal(p.data.choices[p.data.boardIndex].name, "阿瓦隆 · 经典基础");
});
