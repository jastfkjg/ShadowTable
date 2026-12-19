const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { BOARDS, newRoom, publicView, invitationView, enter, command } = require('../server/engine');
const { wxmlToJs } = require('../scripts/miniprogram-compiler');
const root = path.resolve(__dirname,'../miniprogram');
function page(route, api, { storage = new Map(), appState = {}, pages = [{},{}], wx: overrides = {}, home = false, timers } = {}) {
  let definition;
  const navigations = [];
  const wx = {
    getStorageSync: key => storage.get(key), setStorageSync: (key,value) => storage.set(key,value), removeStorageSync: key => storage.delete(key),
    navigateTo: o => { navigations.push(o.url); o.success?.(); o.complete?.(); }, switchTab: o => navigations.push(o.url),
    navigateBack: () => navigations.push('back'), showToast() {},
    onNetworkStatusChange() {}, offNetworkStatusChange() {},
    enableAlertBeforeUnload() {}, disableAlertBeforeUnload() {},
    showModal: o => o.success({ confirm: true }), ...overrides,
  };
  function load(file) {
    if (file === path.join(root,'api.js')) return api;
    if (file === path.join(root,'dialog.js')) return { show: options => wx.showModal(options) };
    const mod = { exports: {} };
    vm.runInNewContext(fs.readFileSync(file,'utf8'), {
      module: mod, require: name => load(path.resolve(path.dirname(file), name + '.js')),
      Page: value => definition = value, wx, getApp: () => appState, getCurrentPages: () => pages,
      Date: timers?.Date || Date,
      setTimeout: timers?.setTimeout || setTimeout, clearTimeout: timers?.clearTimeout || clearTimeout,
    }, { filename: file });
    return mod.exports;
  }
  if (!home && route === 'lobby') definition = load(path.join(root,'pages/table/controller.js'))({ lobby: true });
  else if (!home && route === 'me') definition = load(path.join(root,'pages/me/controller.js'))();
  else if (!home && ['stats', 'matches'].includes(route)) definition = load(path.join(root,'pages',route,'controller.js'))();
  else load(path.join(root,'pages',route,route+'.js'));
  const p = { ...definition, data: structuredClone(definition.data), alive: true, foreground: true,
    setData(patch,callback) {
      for (const [key, value] of Object.entries(patch)) {
        const parts = key.split('.'); let target = this.data;
        for (const part of parts.slice(0, -1)) target = target[part];
        target[parts[parts.length - 1]] = value;
      }
      callback?.();
    } };
  if (p.schedule) p.schedule = () => {};
  return { p, wx, navigations, storage, appState };
}

const renderStatsShell = factory => data => factory('pages/stats/stats.wxml')({tab:data.tab || 'records', statistics:data, history:{}, historyStarted:false, scrollTops:{}});
const renderHistoryShell = factory => data => factory('pages/matches/matches.wxml')({tab:'matches', statistics:{}, history:data, historyStarted:true, scrollTops:{}});
const emptyStats = { total:0,wins:0,losses:0,excluded:0,winRate:null,byFaction:[],byBoard:[],recent:[] };
const profile = { nickname:'林间',avatarUrl:null,version:1,identityType:'wx' };
const apiBase = { login: async () => {}, requestId: () => 'same-request-id-123', assetUrl: p => 'https://test.invalid'+p };
const swipeEvent = (code, x = 250, y = 400) => ({ currentTarget: { dataset: { code } }, touches: [{ clientX: x, clientY: y }] });
function feedbackClock() {
  let id=0;
  const jobs=new Map();
  return {jobs,setTimeout(callback,delay){const key=++id;jobs.set(key,{callback,delay});return key;},clearTimeout(key){jobs.delete(key);}};
}
test('移除成功后显示 1.5 秒轻提示，顶部无成功文案且可立即继续操作', async () => {
  const timers=feedbackClock(),room={code:'123456',status:'ended',available:true};
  let finish,started,hidden=false;
  const posted=new Promise(resolve=>started=resolve);
  const {p}=page('lobby',{...apiBase,request:async(url,method)=>{
    if(method==='POST'){started();await new Promise(resolve=>finish=resolve);hidden=true;return {accepted:true};}
    return {rooms:hidden?[]:[room]};
  }},{timers});
  p.setData({loading:false,memberRooms:[room]});
  const removing=p.removeRoomRecord(room.code);
  await posted;
  assert.equal(p.data.roomFeedback,'');
  assert.equal(p.data.memberRooms.length,1);
  finish();await removing;
  assert.equal(p.data.memberRooms.length,0);
  assert.equal(p.data.notice,'');
  assert.equal(p.data.roomFeedback,'已移除');
  assert.equal(p.data.busy,false);
  p.toggleRoomHistory();assert.equal(p.data.historyExpanded,true);
  const job=[...timers.jobs.values()].find(job=>job.delay===1500);
  assert.ok(job);job.callback();
  assert.equal(p.data.roomFeedback,'');
  p.onUnload();
});
test('解散成功后在底部显示 1.5 秒轻提示，不在顶部保留成功文案', async () => {
  const timers=feedbackClock(),room={code:'123456',status:'lobby',isHost:true,available:true,stage:1};
  let finish,started;
  const posted=new Promise(resolve=>started=resolve);
  const {p}=page('lobby',{...apiBase,request:async(url,method)=>{
    if(url.endsWith('/management'))return room;
    if(method==='POST'){started();await new Promise(resolve=>finish=resolve);return {accepted:true};}
    return {rooms:[]};
  }},{timers});
  try {
    p.setData({loading:false,memberRooms:[room]});
    const dissolving=p.deleteRoom({currentTarget:{dataset:{code:room.code}}});
    await posted;assert.equal(p.data.roomFeedback,'');
    finish();await dissolving;
    assert.equal(p.data.notice,'');assert.equal(p.data.roomFeedback,'房间已解散');
    assert.equal(p.data.memberRooms.length,0);assert.equal(p.data.busy,false);
    const job=[...timers.jobs.values()].find(job=>job.delay===1500);
    assert.ok(job);job.callback();assert.equal(p.data.roomFeedback,'');
  } finally {p.onUnload();}
});
test('解散失败或确认响应晚于后台切换时不显示成功轻提示', async () => {
  for(const mode of ['failure','background']){
    const timers=feedbackClock(),room={code:'123456',status:'lobby',isHost:true,available:true,stage:1};
    let finish,started;
    const posted=new Promise(resolve=>started=resolve);
    const {p}=page('lobby',{...apiBase,request:async(url,method)=>{
      if(url.endsWith('/management'))return room;
      if(method==='POST'){started();await new Promise(resolve=>finish=resolve);if(mode==='failure')throw Object.assign(Error('解散失败'),{status:400});return {accepted:true};}
      return {rooms:[]};
    }},{timers});
    try {
      p.setData({loading:false,memberRooms:[room]});
      const dissolving=p.deleteRoom({currentTarget:{dataset:{code:room.code}}});
      await posted;if(mode==='background')p.onHide();finish();await dissolving;
      assert.equal(p.data.roomFeedback,'');assert.equal(p.data.notice,'');assert.equal(timers.jobs.size,0);
      if(mode==='failure'){assert.equal(p.data.error,'解散失败');assert.equal(p.data.memberRooms.length,1);}
    } finally {p.onUnload();}
  }
});
test('移除失败或确认响应晚于后台切换时不显示成功轻提示', async () => {
  for(const mode of ['failure','background']){
    const timers=feedbackClock(),room={code:'123456',status:'ended',available:true};
    let finish,started;
    const posted=new Promise(resolve=>started=resolve);
    const {p}=page('lobby',{...apiBase,request:async(url,method)=>{
      if(method==='POST'){started();await new Promise(resolve=>finish=resolve);if(mode==='failure')throw Object.assign(Error('移除失败'),{status:400});return {accepted:true};}
      return {rooms:[]};
    }},{timers});
    p.setData({loading:false,memberRooms:[room]});
    const removing=p.removeRoomRecord(room.code);await posted;
    if(mode==='background')p.onHide();
    finish();await removing;
    assert.equal(p.data.roomFeedback,'');assert.equal(p.data.notice,'');
    assert.equal(timers.jobs.size,0);
    if(mode==='failure'){assert.equal(p.data.memberRooms.length,1);assert.equal(p.data.error,'移除失败');}
    p.onUnload();
  }
});
test('轻提示更新后旧回调不会提前关闭新提示，切后台和卸载会清理计时器', () => {
  for(const lifecycle of ['onHide','onUnload']){
    const timers=feedbackClock(),{p}=page('lobby',apiBase,{timers});
    p.showRoomFeedback('已移除');
    const old=[...timers.jobs.values()][0].callback;
    p.showRoomFeedback('已移除');
    old();assert.equal(p.data.roomFeedback,'已移除');
    assert.equal(timers.jobs.size,1);
    p[lifecycle]();
    assert.equal(p.data.roomFeedback,'');assert.equal(timers.jobs.size,0);
    if(lifecycle==='onHide')p.onUnload();
  }
});
test('后台的延迟操作不会在当前页面弹出确认框', async () => {
  let dialogs=0;
  const {p}=page('lobby',apiBase,{wx:{showModal(){dialogs++;}}});
  p.foreground=false;
  assert.equal(await p.confirm('解散房间？','无法恢复'),false);
  assert.equal(dialogs,0);
  p.onUnload();
});
test('小程序房间到期410清除当前牌桌，刷新列表并明确提示失效', async () => {
  const {p}=page('table',{...apiBase,request:async url=>{
    if(url==='/api/me/rooms')return {rooms:[{code:'123456',status:'unavailable',available:false}]};
    throw Object.assign(Error('房间已失效'),{status:410});
  }});
  p.roomCode='123456';p.setData({room:{code:'123456'},loading:false});await p.refresh();
  assert.equal(p.data.room,null);assert.match(p.data.notice,/房间已失效/);
  assert.equal(p.data.memberRooms.length,0);assert.doesNotMatch(p.data.notice,/请清理/);p.onUnload();
});
test('小程序自动隐藏失效记录，保留有效历史的展开和状态筛选', async () => {
  const now=Date.parse('2026-12-13T16:00:00+08:00'), rooms=[{code:'111111',status:'playing',available:true,lastGameActivityAt:now-1},
    ...Array.from({length:5},(_,i)=>({code:String(222220+i),status:'ended',available:true,lastActivityAt:now-i*1000})),
    {code:'333333',status:'ended',available:true,lastActivityAt:now-3*86400000},
    {code:'444444',status:'unavailable',available:false,lastActivityAt:now}];
  const {p}=page('lobby',{...apiBase,request:async()=>({rooms,serverTime:now})});
  try {
    p.setData({loading:false});await p.loadRooms();
    assert.equal(p.data.memberRooms.length,7);
    assert.equal(p.data.visibleMemberRooms.length,6);assert.equal(p.data.historyRooms.length,1);
    assert.equal(p.data.historyExpanded,false);assert.ok(p.data.memberRooms.every(r=>r.available!==false));
    assert.equal(p.data.roomFilters.some(f=>f.id==='unavailable'),false);
    p.toggleRoomHistory();assert.equal(p.data.historyExpanded,true);
    p.filterRooms({currentTarget:{dataset:{filter:'playing'}}});
    assert.equal(p.data.visibleMemberRooms.length,1);assert.equal(p.data.showHistorySection,false);
    assert.equal(p.data.historyRooms.length,0);assert.equal(p.data.historyExpanded,false);
    p.filterRooms({currentTarget:{dataset:{filter:'unavailable'}}});
    assert.equal(p.data.roomListFilter,'playing');
    p.filterRooms({currentTarget:{dataset:{filter:'ended'}}});
    assert.equal(p.data.historyRooms.length,1);
  } finally {p.onUnload();}
});
test('小程序从旧服务读取到失效房间时自动隐藏，重新加入后恢复有效入口，无需清理请求', async () => {
  const expired={code:'123456',status:'unavailable',available:false};
  let rooms=[expired],writes=0,dialogs=0;
  const {p}=page('lobby',{...apiBase,request:async(path,method)=>{
    if(method==='POST')writes++;
    return {rooms};
  }},{wx:{showModal:()=>dialogs++}});
  try {
    p.setData({loading:false});await p.loadRooms();
    assert.equal(p.data.availableRoomCount,0);assert.equal(p.data.memberRooms.length,0);
    assert.equal(p.data.historyRooms.length,0);assert.equal(p.cleanupUnavailableRooms,undefined);
    rooms=[{...expired,status:'lobby',available:true}];await p.loadRooms();
    assert.equal(p.data.availableRoomCount,1);assert.equal(p.data.visibleMemberRooms[0].code,'123456');
    assert.equal(writes,0);assert.equal(dialogs,0);
  } finally {p.onUnload();}
});
test('小程序左滑不触发进入或删除，一次展开一条，点击卡片仅收起并保留菜单入口', async () => {
  const { p } = page('lobby', apiBase);
  const rooms = [{ code: '123456', status: 'lobby', isHost: true }, { code: '234567', status: 'playing', isHost: true }];
  p.setData({ loading: false, memberRooms: rooms, visibleMemberRooms: rooms });
  let writes = 0;
  p.mutate = async () => { writes++; };
  const drag = (code, x) => { p.startRoomSwipe(swipeEvent(code)); p.moveRoomSwipe(swipeEvent(code, x)); p.endRoomSwipe(); };
  drag('123456', 50);
  assert.equal(p.data.roomSwipeCode, '123456'); assert.equal(p.data.roomSwipeOffset, -124);
  await p.openRoom(swipeEvent('123456'));
  assert.equal(writes, 0);
  drag('234567', 120);
  assert.equal(p.data.roomSwipeCode, '234567'); assert.equal(p.data.roomSwipeOffset, -124);
  p.startRoomSwipe(swipeEvent('234567')); p.endRoomSwipe();
  await p.openRoom(swipeEvent('234567'));
  assert.equal(p.data.roomSwipeCode, ''); assert.equal(writes, 0);
  drag('123456', 60);
  p.startRoomSwipe(swipeEvent('123456')); p.endRoomSwipe();
  p.openRoomMenu(swipeEvent('123456'));
  assert.equal(p.data.roomMenu.code, '123456'); assert.equal(p.data.roomSwipeCode, '');
  p.closeRoomMenu();
  drag('123456', 60); p.filterRooms({ currentTarget: { dataset: { filter: 'lobby' } } });
  assert.equal(p.data.roomSwipeCode, '');
  drag('123456', 60); p.onHide();
  assert.equal(p.data.roomSwipeCode, '');
  p.onUnload();
});
test('小程序纵滑、取消和多指操作均不展开，滑动状态不会随首页切换保留', () => {
  const { p } = page('lobby', apiBase);
  p.setData({ loading: false, memberRooms: [{ code: '123456', status: 'lobby', isHost: true }] });
  p.startRoomSwipe(swipeEvent('123456')); p.moveRoomSwipe(swipeEvent('123456', 240, 500)); p.endRoomSwipe();
  assert.equal(p.data.roomSwipeCode, '');
  p.startRoomSwipe(swipeEvent('123456')); p.moveRoomSwipe(swipeEvent('123456', 50)); p.cancelRoomSwipe();
  assert.equal(p.data.roomSwipeCode, '');
  p.startRoomSwipe(swipeEvent('123456')); p.moveRoomSwipe({ touches: [{}, {}] }); p.endRoomSwipe();
  assert.equal(p.data.roomSwipeCode, '');
  p.startRoomSwipe(swipeEvent('123456')); p.moveRoomSwipe(swipeEvent('123456', 50)); p.dismissRoomSwipe();
  assert.equal(p.consumeRoomSwipeTap(), true);
});
test('横滑松手后的滚动回调不收起操作区，首页容器和独立牌桌使用相同规则', () => {
  for (const home of [false, true]) {
    const { p } = page('lobby', apiBase, { home });
    if (home) p.onLoad();
    const controller = home ? p.lobbyController : p;
    if (home) p.startedPanels[0] = true;
    controller.setData({ loading: false, memberRooms: [{ code: '123456', status: 'lobby', isHost: true }] });
    p.startRoomSwipe(swipeEvent('123456'));
    p.moveRoomSwipe(swipeEvent('123456', 50, 404));
    p.onPageScroll({ scrollTop: 1 });
    p.endRoomSwipe();
    p.onPageScroll({ scrollTop: 2 });
    assert.equal(controller.data.roomSwipeCode, '123456');
    assert.equal(controller.data.roomSwipeOffset, -124);
    assert.equal(controller.data.roomSwipeDragging, false);
    // A late native scroll notification must remain harmless after tap suppression expires.
    controller.roomSwipeTapUntil = 0;
    p.onPageScroll({ scrollTop: 3 });
    assert.equal(controller.data.roomSwipeCode, '123456');
  }
});
test('横滑尾随点击被忽略，新一次触摸仍能立即收起或使用快捷操作', async () => {
  const { p } = page('lobby', apiBase);
  const room = { code: '123456', status: 'lobby', isHost: true };
  p.setData({ loading: false, memberRooms: [room] });
  let writes = 0;
  p.mutate = async () => { writes++; };
  const drag = () => {
    p.startRoomSwipe(swipeEvent(room.code));
    p.moveRoomSwipe(swipeEvent(room.code, 50, 404));
    p.endRoomSwipe();
  };
  drag();
  await p.openRoom(swipeEvent(room.code));
  p.tapRoomSwipePage();
  assert.equal(p.data.roomSwipeCode, room.code);
  assert.equal(writes, 0);
  p.startRoomSwipePageTouch(swipeEvent());
  assert.equal(p.data.roomSwipeCode, '');
  assert.equal(p.consumeRoomSwipeTap(), false);
  drag();
  p.startRoomSwipe(swipeEvent(room.code));
  p.startRoomSwipePageTouch(swipeEvent(room.code));
  p.endRoomSwipe();
  await p.openRoom(swipeEvent(room.code));
  assert.equal(p.data.roomSwipeCode, '');
  assert.equal(writes, 0);
  drag();
  p.startRoomSwipeAction();
  p.startRoomSwipe(swipeEvent(room.code));
  p.startRoomSwipePageTouch(swipeEvent(room.code));
  p.endRoomSwipe();
  await p.swipeRoomAction({ currentTarget: { dataset: { code: room.code, kind: 'hide' } } });
  assert.equal(writes, 1);
});
test('展开后的纵滑和多指取消仍能收起，冒泡的多指触摸不解除误触保护', async () => {
  const { p } = page('lobby', apiBase);
  const room = { code: '123456', status: 'lobby', isHost: true };
  p.setData({ loading: false, memberRooms: [room] });
  let writes = 0;
  p.mutate = async () => { writes++; };
  const drag = () => {
    p.startRoomSwipe(swipeEvent(room.code));
    p.moveRoomSwipe(swipeEvent(room.code, 50));
    p.endRoomSwipe();
  };
  drag();
  p.startRoomSwipe(swipeEvent(room.code));
  p.startRoomSwipePageTouch(swipeEvent(room.code));
  assert.equal(p.data.roomSwipeCode, room.code);
  p.moveRoomSwipe(swipeEvent(room.code, 246, 440));
  p.endRoomSwipe();
  assert.equal(p.data.roomSwipeCode, '');
  drag();
  p.startRoomSwipe(swipeEvent(room.code));
  const multiTouch = { ...swipeEvent(room.code), touches: [{}, {}] };
  p.startRoomSwipe(multiTouch);
  p.startRoomSwipePageTouch(multiTouch);
  p.endRoomSwipe();
  assert.equal(p.data.roomSwipeCode, '');
  assert.equal(p.consumeRoomSwipeTap(), true);
  await p.openRoom(swipeEvent(room.code));
  assert.equal(writes, 0);
});
test('小程序左滑和菜单移除均须确认，取消或切入后台不提交，阻止重复弹窗', async () => {
  for (const source of ['swipe', 'menu']) for (const result of ['cancel', 'confirm', 'background']) {
    const dialogs = [], writes = [];
    const room = {code:'123456',status:'lobby',isHost:true,available:true};
    const { p } = page('lobby', apiBase, {wx:{showModal(o) {dialogs.push(o);}}});
    p.setData({loading:false,memberRooms:[room]});
    p.mutate = async (path, data, after) => {writes.push({path,data,after});};
    if (source === 'swipe') {
      p.startRoomSwipe(swipeEvent(room.code)); p.moveRoomSwipe(swipeEvent(room.code,50)); p.endRoomSwipe();
      p.startRoomSwipeAction();
    } else p.openRoomMenu(swipeEvent(room.code));
    const action = () => source === 'swipe'
      ? p.swipeRoomAction({currentTarget:{dataset:{code:room.code,kind:'hide'}}})
      : p.roomMenuAction({currentTarget:{dataset:{kind:'hide'}}});
    const removing = action();
    assert.equal(p.data.busy,true); assert.equal(writes.length,0);
    await action(); assert.equal(dialogs.length,1);
    assert.equal(dialogs[0].title,'移除房间记录？');
    assert.equal(dialogs[0].contextValue,'123456');
    assert.match(dialogs[0].content,/房间、座位和战绩都会保留/);
    assert.doesNotMatch(dialogs[0].content,/重新进入|恢复显示/);
    assert.equal(dialogs[0].confirmText,'移除记录');
    if (result === 'background') p.onHide();
    dialogs[0].success({confirm:result !== 'cancel'}); await removing;
    assert.equal(writes.length,result === 'confirm' ? 1 : 0);
    assert.equal(p.data.busy,false);
    if (writes.length) {
      assert.equal(writes[0].path,'/api/me/rooms/123456');
      assert.equal(writes[0].data.action,'hide'); assert.equal(writes[0].after,'entryHide');
    }
  }
});
test('小程序左滑解散保留二次确认，状态已变为进行中时不发解散请求', async () => {
  let status = 'lobby', confirmed = false;
  const calls = [], dialogs = [];
  const room = { code: '123456', status: 'lobby', isHost: true, available: true, stage: 'stage' };
  const { p } = page('lobby', { ...apiBase, request: async (url, method) => {
    calls.push({ url, method });
    if (url.endsWith('/management')) return { ...room, status };
    return { rooms: [{ ...room, status }] };
  } }, { wx: { showModal(o) { dialogs.push(o); o.success({ confirm: confirmed }); } } });
  p.setData({ loading: false, memberRooms: [room] });
  const act = async () => {
    p.startRoomSwipe(swipeEvent(room.code)); p.moveRoomSwipe(swipeEvent(room.code, 50)); p.endRoomSwipe();
    p.startRoomSwipeAction();
    await p.swipeRoomAction({ currentTarget: { dataset: { code: room.code, kind: 'delete' } } });
  };
  await act();
  assert.equal(dialogs.length, 1); assert.equal(dialogs[0].title, '解散房间？');
  assert.equal(dialogs[0].contextValue, '123456');
  assert.equal(dialogs[0].content, '所有玩家将退出，进行中的对局不判胜负，房间将被删除且无法恢复。');
  assert.equal(dialogs[0].confirmText, '解散房间');
  assert.equal(dialogs[0].danger, true);
  assert.equal(calls.some(c => c.url.endsWith('/delete')), false);
  status = 'playing'; confirmed = true; await act();
  assert.equal(dialogs.length, 1); assert.equal(calls.some(c => c.url.endsWith('/delete')), false);
  assert.match(p.data.notice, /状态已更新/);
});
test('旧接口的趣味统计、历史摘要和详情统一文案，保留计数和原始响应', async () => {
  const legacy = require('./helpers/fun-copy-fixtures');
  const before = JSON.stringify(legacy);
  const api = { ...apiBase, request: async url => url.includes('/stats') ? legacy.stats
    : { records: [legacy.match], total: 1, hasMore: false } };
  const { p: stats } = page('stats', api);
  await stats.onLoad({ tab: 'fun' });
  const knives = stats.data.stats.fun.tiles.filter(tile => tile.key.startsWith('knights:knife_'));
  assert.equal(knives[0].label, '刀中敌方');
  assert.equal(knives[1].label, '刀中友方');
  assert.equal(knives[1].count, 1);
  const { p: matches } = page('matches', api);
  await matches.onLoad({});
  assert.equal(matches.data.records[0].funLabel, '成功挡刀 · 刀中友方');
  assert.equal(matches.data.records[0].fun.events[1].label, '刀中友方');
  assert.equal(matches.data.records[0].fun.events[0].detail, '最终刀落到本人（1号） · 房主登记');
  assert.equal(JSON.stringify(legacy), before);
});
test('对局筛选重置分页、保留趣味回查条件，失败可重试并清空筛选', async () => {
  const urls = [];
  let fail = false;
  const record = { id: 'one', endedAt: 1, members: [], role: '魔术师', outcome: 'win' };
  const filterOptions = { boards: [{ id: 'knights', label: '十二骑士' }], roles: [{ id: '魔术师', label: '魔术师' }] };
  const { p } = page('matches', { ...apiBase, request: async url => {
    urls.push(url);
    if (fail) { fail = false; throw Error('网络中断'); }
    const more = url.includes('offset=1');
    return { records: [{ ...record, id: more ? 'two' : 'one' }], total: 2, hasMore: !more, ...(!more ? { filterOptions } : {}) };
  } });
  await p.onLoad({ scored: '1', fun: 'knife_enemy', mode: 'knights', role: 'gaheris' });
  p.toggleFilters(); assert.equal(p.data.filtersExpanded, true);
  const choose = (key, value) => p.chooseFilter({ currentTarget: { dataset: { key } }, detail: { value } });
  await choose('period', 1); await choose('board', 1); await choose('matchRole', 1); await choose('outcome', 1);
  assert.equal(urls.length, 1); assert.equal(p.data.filterCount, 0);
  await p.confirmFilters(); assert.equal(urls.length, 2); assert.equal(p.data.filtersExpanded, false);
  assert.equal(p.data.outcomeSummary, '');
  assert.equal(p.data.outcomeCounts, null);
  assert.equal(p.data.filterCount, 4); assert.match(p.data.filterSummary, /本月.*十二骑士.*魔术师.*胜利/);
  const query = new URL('http://test' + urls.at(-1)).searchParams;
  for (const [key, value] of Object.entries({ scored: '1', fun: 'knife_enemy', role: 'gaheris', matchRole: '魔术师', board: 'knights', outcome: 'win', period: 'month', offset: '0' }))
    assert.equal(query.get(key), value);
  await p.loadMore(); assert.equal(p.data.records.length, 2); assert.equal(new URL('http://test' + urls.at(-1)).searchParams.get('offset'), '1');
  assert.equal(p.data.outcomeSummary, '2 胜 · 0 负');
  assert.deepEqual({ ...p.data.outcomeCounts }, { wins: 2, losses: 0, excluded: 0 });
  fail = true; p.toggleFilters(); await choose('outcome', 2); await p.confirmFilters();
  assert.equal(p.data.records.length, 0); assert.equal(p.data.error, '网络中断'); assert.equal(p.data.filters.outcome, 'loss');
  const failedUrl = urls.at(-1); await p.retry(); assert.equal(urls.at(-1), failedUrl); assert.equal(p.data.error, '');
  filterOptions.boards = []; filterOptions.roles = [];
  await p.load(); assert.match(p.data.filterSummary, /十二骑士.*魔术师.*失利/);
  assert.equal(p.data.filterGroups.find(group => group.key === 'board').valueLabel, '十二骑士');
  await p.clearFilters(); assert.equal(p.data.filterCount, 0); assert.equal(p.data.records.length, 1);
  assert.equal(urls.at(-1), '/api/me/matches?offset=0&scored=1&fun=knife_enemy&mode=knights&role=gaheris');
  const old = page('matches', { ...apiBase, request: async () => ({ records: [], total: 0 }) }).p;
  await old.onLoad({}); assert.equal(old.data.filtersAvailable, false);
});
test('筛选弹层的关闭放弃草稿，重置只改草稿，重复确认不请求且不丢失已展开记录', async () => {
  const urls = [];
  const { p } = page('matches', { ...apiBase, request: async url => {
    urls.push(url);
    return { records: [{ id: 'one', endedAt: 1, members: [] }], total: 1, hasMore: false, filterOptions: { boards: [], roles: [] } };
  } });
  await p.onLoad();
  const choose = index => p.chooseFilter({ currentTarget: { dataset: { key: 'outcome', index } }, detail: {} });
  choose(1); assert.equal(p.data.draftFilters.outcome, '');
  p.toggleFilters(); choose(1); p.closeFilters();
  assert.equal(p.data.filters.outcome, ''); assert.equal(urls.length, 1);
  p.toggleFilters(); assert.equal(p.data.draftFilters.outcome, '');
  choose(2); await p.confirmFilters(); assert.equal(p.data.filters.outcome, 'loss');
  p.toggleRecord({ currentTarget: { dataset: { id: 'one' } } });
  p.toggleFilters(); await p.confirmFilters();
  assert.equal(urls.length, 2); assert.equal(p.data.records[0].expanded, true);
  p.toggleFilters(); p.resetDraftFilters();
  assert.equal(p.data.draftFilters.outcome, ''); assert.equal(p.data.filters.outcome, 'loss');
  p.closeFilters(); p.toggleFilters(); assert.equal(p.data.draftFilters.outcome, 'loss');
  p.resetDraftFilters(); await p.confirmFilters();
  assert.equal(p.data.filterCount, 0); assert.equal(urls.length, 3);
  p.fetching = true; p.toggleFilters(); assert.equal(p.data.filtersExpanded, false);
});
test('时间快捷选项与原生选择器共用草稿，确认前不请求，重置后恢复全部时间', async () => {
  const urls = [];
  const { p } = page('matches', { ...apiBase, request: async url => {
    urls.push(url);
    return { records: [], total: 0, hasMore: false, filterOptions: { boards: [{id:'knights',label:'十二骑士'}], roles: [] } };
  } });
  await p.onLoad(); p.toggleFilters();
  p.chooseFilter({ currentTarget: { dataset: { key: 'period', index: 2 } }, detail: {} });
  p.chooseFilter({ currentTarget: { dataset: { key: 'board' } }, detail: { value: '1' } });
  assert.equal(p.data.draftFilters.period, '7d'); assert.equal(p.data.draftFilters.board, 'knights');
  assert.equal(p.data.filters.period, 'all'); assert.equal(urls.length, 1);
  p.chooseFilter({ currentTarget: { dataset: { key: 'period', index: 99 } } });
  assert.equal(p.data.draftFilters.period, '7d');
  await p.confirmFilters();
  assert.match(urls.at(-1), /period=7d&board=knights/);
  p.toggleFilters(); p.resetDraftFilters();
  assert.equal(p.data.draftFilters.period, 'all');
  assert.equal(p.data.draftFilterGroups.find(group => group.key === 'period').index, 0);
  assert.equal(p.data.filters.period, '7d');
});
function renderMainPanel(factory, index, data) {
  const tree = factory('pages/lobby/lobby.wxml')({ activeTab: index, lobby: index === 0 ? data : { isLobby: true }, personal: index === 1 ? data : {} });
  const find = node => typeof node === 'object' &&
    (node.attr?.class === 'main-panel' && !node.attr.ariaHidden ? node : (node.children || []).map(find).find(Boolean));
  return find(tree);
}

test('首页与我的朋友圈分享使用品牌封面，返回前台恢复两个系统菜单，切标签更新分享参数', async () => {
  for(const route of ['lobby','me']) {
    const menus=[];
    const api={...apiBase,request:async url=>url==='/api/boards'?{boards:BOARDS}:url.endsWith('/profile')?profile:url.endsWith('/stats')?emptyStats:{rooms:[],records:[],total:0}};
    const {p}=page(route,api,{home:true,wx:{showShareMenu:options=>menus.push(options)}});
    try {
      p.onLoad();assert.equal(menus.length,1);
      const initial=route==='lobby'?0:1;
      assert.equal(p.onShareTimeline().query,'main='+initial);
      assert.equal(p.onShareTimeline().title,'桌边助手 · 阿瓦隆线下助手');
      assert.equal(p.onShareTimeline().imageUrl,'/assets/share-cover.jpg');
      assert.equal(p.onShareAppMessage().path,'/pages/lobby/lobby');
      assert.equal(p.onShareAppMessage().title,'桌边助手 · 阿瓦隆线下助手');
      await p.onShow();assert.equal(menus.length,2);
      await p.switchMainTab(1-initial);
      assert.equal(p.onShareTimeline().query,'main='+(1-initial));
      assert.deepEqual(Array.from(menus[0].menus),['shareAppMessage','shareTimeline']);
      assert.doesNotMatch(JSON.stringify(p.onShareTimeline()),/nickname|roomCode|profile|stats/);
    } finally {p.onUnload();}
  }
});
test('首页朋友圈单页模式仅显示品牌介绍，不登录、不读取个人数据或本地登录存储', async () => {
  const context={window:{},global:{},console};vm.createContext(context);
  const factory=vm.runInContext('(function(global){'+wxmlToJs(root)+'})(global)',context);
  for(const route of ['lobby','me']) for(const main of ['0','1']){
    const {p}=page(route,{login(){throw Error('不得登录');},request(){throw Error('不得读取个人数据');}},{home:true,wx:{
      getEnterOptionsSync:()=>({scene:1154}),getStorageSync(){throw Error('不得读取登录存储');},showShareMenu(){throw Error('不得调用受限菜单');},
    }});
    p.onLoad({main});p.onReady();await p.onShow();
    assert.equal(p.data.singlePage,true);assert.equal(p.data.activeTab,Number(main));
    assert.equal(p.lobbyController,undefined);assert.equal(p.personalController,undefined);
    const content=JSON.stringify(factory('pages/'+route+'/'+route+'.wxml')(p.data));
    assert.match(content,/和朋友，一起入座/);assert.doesNotMatch(content,/main-panel|wx-app-nav|编辑资料|创建房间/);
    await p.switchMainTab(1-Number(main));assert.equal(p.data.activeTab,Number(main));
    assert.equal(p.getPersonalPreview('stats'),null);
    p.onHide();p.onUnload();
  }
});
test('朋友圈进入完整首页恢复分享时的标签，无效标签参数使用入口默认值',()=>{
  for(const route of ['lobby','me']) for(const main of ['0','1','bad']){
    const {p}=page(route,apiBase,{home:true});
    p.onLoad({main});
    assert.equal(p.data.singlePage,false);
    assert.equal(p.data.activeTab,main==='bad'?(route==='lobby'?0:1):Number(main));
    p.onUnload();
  }
});
test('首页切换保留表单和资料，不导航也不滚动共享页面', async () => {
  const pages = [];
  const api = { ...apiBase, request: async url => url === '/api/boards' ? { boards: BOARDS }
    : url.endsWith('/profile') ? profile : url.endsWith('/stats') ? emptyStats : { rooms: [], records: [], total: 0 } };
  const { p, navigations } = page('lobby', api, { home: true, pages, wx: { pageScrollTo: () => assert.fail('切换时不应重定位页面') } });
  p.route = 'pages/lobby/lobby'; pages.push(p);
  p.onLoad(); await p.onShow();
  p.inputName({ detail: { value: '本桌草稿' } });
  p.setData({ 'lobby.code': '654321' }); p.lobbyController.data.code = '654321';
  await p.switchMainTab(1);
  const shownProfile = p.data.personal.profile;
  assert.equal(p.data.activeTab, 1);
  assert.equal(shownProfile.displayName, '林间');
  await p.switchMainTab(0);
  assert.equal(p.data.activeTab, 0);
  assert.equal(p.data.lobby.name, '本桌草稿');
  assert.equal(p.data.lobby.code, '654321');
  assert.equal(p.data.personal.profile, shownProfile);
  await p.switchMainTab(1);
  assert.equal(p.data.personal.profile, shownProfile);
  assert.equal(navigations.length, 0);
  assert.equal(p.route, 'pages/lobby/lobby');
  p.onUnload();
});

test('从大厅首次切到我的复用当前牌桌，临时读取失败保留入口，确认已离桌后移除', async () => {
  const room = { code: '123456', status: 'playing', seat: 2, capacity: 12, boardName: '十二骑士' };
  const refresh = deferred();
  let roomReads = 0;
  const { p } = page('lobby', { ...apiBase, request: async url => {
    if (url === '/api/me/rooms') {
      if (++roomReads === 1) return { rooms: [room] };
      if (roomReads === 2) return refresh.promise;
      return { rooms: [] };
    }
    if (url === '/api/boards') return { boards: BOARDS };
    return url.endsWith('/profile') ? profile : url.endsWith('/stats') ? emptyStats : { records: [] };
  } }, { home: true });
  try {
    p.onLoad(); await p.onShow();
    const showing = p.switchMainTab(1);
    assert.equal(p.data.personal.currentRoom.code, room.code);
    await showing;
    refresh.reject(new Error('网络中断')); await new Promise(setImmediate);
    assert.equal(p.data.personal.currentRoom.code, room.code);
    await p.load();
    assert.equal(p.data.personal.currentRoom, null);
  } finally { p.onUnload(); }
});

test('我的入口只读个人数据与牌桌摘要，资料与记录预览仍从当前首页传给下一页', async () => {
  const reads = [], pages = [];
  const api = { ...apiBase, request: async url => { reads.push(url); return url.endsWith('/profile') ? profile
    : url.endsWith('/stats') ? emptyStats : { records: [], total: 0, hasMore: false }; } };
  const { p } = page('me', api, { home: true, pages });
  p.route = 'pages/me/me'; pages.push(p); p.onLoad(); await p.onShow();
  assert.equal(p.data.activeTab, 1);
  assert.ok(!reads.includes('/api/boards'));
  assert.equal(reads.filter(url => url === '/api/me/rooms').length, 1);
  const { p: editor } = page('profile', api, { pages: [p, {}] });
  const loading = editor.onLoad();
  assert.equal(editor.data.nickname, '林间');
  assert.equal(editor.data.profile.displayName, '林间');
  await loading;
  const { p: records } = page('matches', api, { pages: [p, {}] });
  const recordsLoading = records.onLoad();
  assert.equal(records.data.loaded, true); await recordsLoading;
  p.onUnload();
});

test('从我的入口进入的牌桌返回原首页对局区域，隐藏页不提前刷新', async () => {
  const reads = [], pages = [];
  const api = { ...apiBase, request: async url => { reads.push(url); return url === '/api/boards' ? { boards: BOARDS }
    : url.endsWith('/profile') ? profile : url.endsWith('/stats') ? emptyStats : { rooms: [], records: [] }; } };
  const { p: home } = page('me', api, { home: true, pages });
  home.route = 'pages/me/me'; pages.push(home); home.onLoad(); await home.onShow(); home.onHide();
  const back = [];
  const { p: table } = page('table', api, { pages, wx: { navigateBack: options => back.push(options) } });
  table.route = 'pages/table/table'; table.data.room = { code: '123456' }; table.roomCode = '123456'; pages.push(table);
  reads.length = 0; await table.returnHome();
  assert.equal(back[0].delta, 1);
  assert.equal(home.data.activeTab, 0);
  assert.equal(table.data.room.code, '123456');
  assert.equal(reads.length, 0);
  pages.pop(); await home.onShow();
  assert.ok(reads.includes('/api/me/rooms')); home.onUnload();
});

test('两个首页入口各自保留两个面板，非当前面板不可见，顶部导航只渲染一次', () => {
  const context = { window: {}, global: {} }; vm.createContext(context);
  const factory = vm.runInContext('(function(global){' + wxmlToJs(root) + '})(global)', context);
  const nodes = n => typeof n === 'object' ? [n, ...(n.children || []).flatMap(nodes)] : [];
  for (const route of ['lobby','me']) for (const activeTab of [0, 1]) {
    const tree = factory('pages/'+route+'/'+route+'.wxml')({ activeTab, lobby: { isLobby: true, name: '草稿' }, personal: { profile: { displayName: '林间' } } });
    const panels = nodes(tree).find(node => node.attr?.class === 'home-panels').children;
    assert.equal(panels.length, 2);
    assert.equal(panels[activeTab].attr.class, 'main-panel');
    assert.equal(panels[activeTab].attr.ariaHidden, false);
    assert.equal(panels[1 - activeTab].attr.class, 'main-panel is-inactive');
    assert.equal(panels[1 - activeTab].attr.ariaHidden, true);
    assert.ok(panels.every(panel => panel.children.length > 0));
    assert.equal(nodes(tree).filter(node => node.tag === 'wx-app-nav').length, 1);
  }
});

test('独立页面通过原入口返回时指定目标区域，旧首页的选中状态不会覆盖返回目标', async () => {
  const appState = { homeTabRequest: { selected: 1 } }, reads = [];
  const api = { ...apiBase, request: async url => { reads.push(url); return url === '/api/boards' ? { boards: BOARDS }
    : url.endsWith('/profile') ? profile : url.endsWith('/stats') ? emptyStats : { rooms: [], records: [] }; } };
  const { p: home } = page('lobby', api, { home: true, appState });
  home.onLoad(); await home.onShow();
  assert.equal(home.data.activeTab, 1);
  assert.equal(appState.homeTabRequest, undefined);
  assert.ok(!reads.includes('/api/boards'));
  await home.switchMainTab(0); home.onHide();
  const { p: detail, navigations } = page('stats', api, { pages: [{}], appState });
  detail.back();
  assert.equal(navigations[0], '/pages/me/me');
  assert.equal(appState.homeTabRequest.selected, 1);
  await home.onShow();
  assert.equal(home.data.activeTab, 1);
  assert.equal(appState.homeTabRequest, undefined);
  home.onUnload();
});
test('规则建桌入口在冷启动和保留首页中预选板子人数，仅打开表单且只消费一次', async () => {
  const requests = [], appState = { homeTabRequest: { selected: 0, entry: { mode: 'create', board: 'knights-13', capacity: 13 } } };
  const api = { ...apiBase, request: async (url, method) => { requests.push({ url, method }); return url === '/api/boards' ? { boards: BOARDS }
    : url.endsWith('/profile') ? profile : { rooms: [] }; } };
  const { p: home } = page('lobby', api, { home: true, appState });
  try {
    home.onLoad(); await home.onShow();
    assert.equal(home.data.lobby.boardId, 'knights-13');
    assert.equal(home.data.lobby.capacity, 13);
    assert.equal(home.data.lobby.entrySheet, true);
    assert.equal(home.data.lobby.entryMode, 'create');
    assert.equal(home.lobbyController.publicEntry, undefined);
    assert.ok(requests.every(request => !request.method || request.method === 'GET'));
    home.lobbyController.closeEntry(); home.onHide(); await home.onShow();
    assert.equal(home.data.lobby.entrySheet, false);
    home.onHide();
    appState.homeTabRequest = { selected: 0, entry: { mode: 'create', board: 'classic-court', capacity: 9 } };
    await home.onShow();
    assert.equal(home.data.lobby.boardId, 'classic-court');
    assert.equal(home.data.lobby.capacity, 9);
    assert.equal(home.data.lobby.entryMode, 'create');
    assert.equal(home.data.lobby.name, '林间');
  } finally { home.onUnload(); }
});

test('帮助建桌入口可从我的区域切到大厅；未确认操作和非法配置不被覆盖', async () => {
  const appState = {}, notices = [];
  const api = { ...apiBase, request: async url => url === '/api/boards' ? { boards: BOARDS }
    : url.endsWith('/profile') ? profile : url.endsWith('/stats') ? emptyStats : { rooms: [], records: [] } };
  const { p: home } = page('me', api, { home: true, appState, wx: { showToast: options => notices.push(options.title) } });
  try {
    home.onLoad(); await home.onShow(); home.onHide();
    appState.homeTabRequest = { selected: 0, entry: { mode: 'join' } };
    await home.onShow();
    assert.equal(home.data.activeTab, 0);
    assert.equal(home.data.lobby.entryMode, 'join');
    assert.equal(home.data.lobby.entrySheet, true);
    const controller = home.lobbyController;
    controller.closeEntry();
    const original = { board: controller.data.boardId, capacity: controller.data.capacity };
    controller.publicEntry = { mode: 'create', board: 'classic', capacity: 13 };
    controller.openPublicEntry();
    assert.equal(controller.data.entrySheet, false);
    assert.equal(controller.data.boardId, original.board);
    assert.match(notices.at(-1), /配置暂不可用/);
    appState.pendingTableRequest = { code: '123456' };
    controller.publicEntry = { mode: 'create', board: 'knights', capacity: 12 };
    controller.openPublicEntry();
    assert.equal(controller.publicEntry, undefined);
    assert.equal(controller.data.entrySheet, false);
    assert.equal(controller.data.capacity, original.capacity);
    assert.equal(appState.pendingTableRequest.code, '123456');
    assert.match(notices.at(-1), /未确认/);
  } finally { home.onUnload(); }
});

test('规则建桌预选在公开入口冷启动失败后保留，重试成功再打开', async () => {
  let offline = true;
  const appState = { homeTabRequest: { selected: 0, entry: { mode: 'create', board: 'lancelot', capacity: 11 } } };
  const api = { ...apiBase, login: async () => { if (offline) throw Error('offline'); }, request: async url => url === '/api/boards' ? { boards: BOARDS }
    : url.endsWith('/profile') ? profile : { rooms: [] } };
  const { p: home } = page('lobby', api, { home: true, appState });
  try {
    home.onLoad(); await home.onShow();
    assert.equal(home.data.lobby.entrySheet, false);
    assert.equal(home.lobbyController.publicEntry.board, 'lancelot');
    offline = false; await home.lobbyController.bootstrap();
    assert.equal(home.data.lobby.entrySheet, true);
    assert.equal(home.data.lobby.boardId, 'lancelot');
    assert.equal(home.data.lobby.capacity, 11);
  } finally { home.onUnload(); }
});

test('榜单分享入口只传内容选择，拦截读取失败，不传个人成绩或内部标识', () => {
  const ranking=page('leaderboard',apiBase);
  ranking.p.setData({loading:false,board:{rows:[],me:{status:'not_enough',knownGames:4,opportunities:4,rate:50},metric:'fun_kill_enemy',period:'month',fun:true,mode:'knights',sort:'rate',role:'gareth',nextOffset:20,version:'private'}});
  ranking.p.shareLeaderboard();
  assert.equal(ranking.navigations[0],'/pages/share/share?kind=leaderboard&metric=fun_kill_enemy&period=month&mode=knights&sort=rate&role=gareth');
  ranking.p.setData({visibilitySaving:true});ranking.p.shareLeaderboard();assert.equal(ranking.navigations.length,1);
  ranking.p.setData({visibilitySaving:false,board:{rows:[{rank:1}],metric:'points',me:{total:0,points:0}}});
  ranking.p.shareLeaderboard();assert.equal(ranking.navigations.length,1);
});
test('榜单未上榜仍可分享本人真实成绩，暂无记录与无机会点击后说明原因', () => {
  const notices = [];
  const {p,navigations} = page('leaderboard', apiBase, {wx:{showToast: options => notices.push(options)}});
  p.setData({loading:false,board:{rows:[],metric:'overall',period:'all',me:{status:'not_enough',rank:null,total:2,wins:1,winRate:50,remaining:8}}});
  p.shareLeaderboard();
  assert.equal(navigations[0],'/pages/share/share?kind=leaderboard&metric=overall&period=all');
  assert.equal(p.data.shareOpening,false);
  assert.equal(notices.length,0);
  p.setData({board:{rows:[{rank:1,nickname:'其他玩家'}],metric:'overall',me:{status:'no_games',total:0}}});
  p.shareLeaderboard();
  assert.match(p.data.shareNotice,/暂无本人成绩.*完成相关对局/);
  assert.equal(notices[0].title,p.data.shareNotice);
  assert.equal(notices[0].icon,'none');
  assert.equal(navigations.length,1);
  const fun={rows:[],metric:'fun_defense_ally',period:'all',fun:true,sort:'rate',mode:'all',me:{status:'not_enough',knownGames:2,count:0,opportunities:0,rate:null}};
  p.setData({board:fun});p.shareLeaderboard();
  assert.match(notices.at(-1).title,/暂无有效机会.*切换次数榜/);
  assert.equal(navigations.length,1);
  p.setData({board:{...fun,sort:'count'}});p.shareLeaderboard();
  assert.equal(navigations[1],'/pages/share/share?kind=leaderboard&metric=fun_defense_ally&period=all&mode=all&sort=count');
  assert.equal(p.data.shareNotice,'');
  p.setData({error:'网络错误'});p.shareLeaderboard();
  assert.match(notices.at(-1).title,/重试读取榜单/);
  assert.equal(navigations.length,2);
});
test('榜单分享打开期间不重复跳转，打开失败可重试，卸载后不更新旧页面', () => {
  const requests = [];
  const {p} = page('leaderboard',apiBase,{wx:{navigateTo:options=>requests.push(options)}});
  const board={metric:'games',period:'all',rows:[],me:{status:'ranked',total:2,rank:1}};
  p.setData({loading:false,board});
  for (const key of ['loading','loadingMore','visibilitySaving']) {
    p.setData({[key]:true});p.shareLeaderboard();assert.equal(requests.length,0);p.setData({[key]:false});
  }
  p.shareLeaderboard();p.shareLeaderboard();
  assert.equal(requests.length,1);assert.equal(p.data.shareOpening,true);
  requests[0].fail();requests[0].complete();
  assert.match(p.data.shareNotice,/分享页暂时无法打开/);
  assert.equal(p.data.shareOpening,false);
  p.shareLeaderboard();assert.equal(requests.length,2);assert.equal(p.data.shareNotice,'');
  p.onUnload();requests[1].fail();requests[1].complete();
  assert.equal(p.data.shareNotice,'');assert.equal(p.data.shareOpening,true);
});
test('头像按风格筛选，浏览分类保留选择和昵称；新风格可保存并恢复选中', async () => {
  const presets = require('../miniprogram/builtin-avatars');
  const pixel = presets.find(item => item.id === 'pixel-32'), crayon = presets.find(item => item.id === 'crayon-32');
  const saved = { ...profile, avatarUrl: '/api/avatars/' + pixel.hash };
  const writes = [];
  const { p } = page('profile', { ...apiBase, request: async (url, method, body) => {
    if (method === 'POST') { writes.push(body); return { ...saved, version: 2 }; }
    return saved;
  } });
  await p.load();
  assert.equal(p.data.avatarStyle, 'pixel');
  assert.equal(p.data.selectedAvatar, pixel.id);
  assert.equal(p.data.visibleAvatars.length, 32);
  p.chooseAvatarStyle({ currentTarget: { dataset: { style: 'crayon' } } });
  assert.equal(p.data.avatarStyle, 'crayon');
  assert.equal(p.data.selectedAvatar, pixel.id);
  assert.equal(p.data.dirty, false);
  p.inputName({ detail: { value: '晚风' } });
  p.chooseBuiltinAvatar({ currentTarget: { dataset: { id: crayon.id } } });
  p.chooseAvatarStyle({ currentTarget: { dataset: { style: 'sketch' } } });
  assert.equal(p.data.nickname, '晚风');
  assert.equal(p.data.avatarPreview, crayon.path);
  p.chooseAvatarStyle({ currentTarget: { dataset: { style: 'invalid' } } });
  assert.equal(p.data.avatarStyle, 'sketch');
  const context = { window: {}, global: {} }; vm.createContext(context);
  const factory = vm.runInContext('(function(global){' + wxmlToJs(root) + '})(global)', context);
  const rendered = JSON.stringify(factory('pages/profile/profile.wxml')(p.data));
  assert.match(rendered, /sketch-01.jpg/);
  assert.doesNotMatch(rendered, /pixel-01.jpg/);
  // The currently selected crayon remains in the preview while browsing another style.
  assert.match(rendered, /crayon-32.jpg/);
  await p.save();
  assert.equal(writes[0].avatar, 'builtin:' + crayon.id);
  assert.equal(writes[0].nickname, '晚风');
});
test('从个人页预览定位头像风格，延迟资料响应不打断分类浏览', async () => {
  const presets = require('../miniprogram/builtin-avatars');
  const geometric = presets.find(item => item.style === 'geometric');
  const saved = { ...profile, avatarUrl: '/api/avatars/' + geometric.hash };
  let resolveProfile;
  const { p } = page('profile', { ...apiBase, request: () => new Promise(resolve => { resolveProfile = resolve; }) }, {
    pages: [{ route: 'pages/me/me', data: { profile: { ...saved, initial: '林' } } }, {}],
  });
  const loading = p.onLoad();
  assert.equal(p.data.avatarStyle, 'geometric');
  p.chooseAvatarStyle({ currentTarget: { dataset: { style: 'sketch' } } });
  await new Promise(resolve => setImmediate(resolve));
  resolveProfile(saved); await loading;
  assert.equal(p.data.avatarStyle, 'sketch');
  assert.equal(p.data.selectedAvatar, geometric.id);
  assert.equal(p.data.dirty, false);
});
test('内置头像无需图片接口即可预览和保存，待确认时锁定选择并保留重试内容', async () => {
  const presets = require('../miniprogram/builtin-avatars');
  const writes=[]; let fail=true;
  const {p} = page('profile',{...apiBase,request:async(url,method,body,id)=>{
    if(method!=='POST') return profile;
    writes.push({body:structuredClone(body),id});
    if(fail) throw new Error('network lost');
    return {...profile,avatarUrl:'/api/avatars/'+presets[0].hash,version:2};
  }});
  await p.load();
  const pick = preset => p.chooseBuiltinAvatar({currentTarget:{dataset:{id:preset.id}}});
  pick(presets[0]);
  assert.equal(p.data.avatarPreview,presets[0].path); assert.equal(p.data.selectedAvatar,presets[0].id);
  assert.equal(p.data.dirty,true);
  await p.save(); assert.equal(p.data.pendingSave,true);
  p.chooseAvatarStyle({currentTarget:{dataset:{style:'pixel'}}}); assert.equal(p.data.avatarStyle,'classic');
  pick(presets[1]); assert.equal(p.data.selectedAvatar,presets[0].id);
  p.removeAvatar(); assert.equal(p.data.selectedAvatar,presets[0].id);
  fail=false; await p.save();
  assert.equal(writes[0].body.avatar,'builtin:'+presets[0].id);
  assert.deepEqual(writes[1],writes[0]);
});
test('已保存内置头像载入后显示选中，切换后选回原头像不产生改动', async () => {
  const presets = require('../miniprogram/builtin-avatars');
  const saved = {...profile,avatarUrl:'/api/avatars/'+presets[0].hash};
  const {p} = page('profile',{...apiBase,request:async()=>saved});
  await p.load(); assert.equal(p.data.selectedAvatar,presets[0].id);
  p.chooseBuiltinAvatar({currentTarget:{dataset:{id:presets[1].id}}}); assert.equal(p.data.dirty,true);
  p.chooseBuiltinAvatar({currentTarget:{dataset:{id:presets[0].id}}}); assert.equal(p.data.dirty,false);
  p.removeAvatar(); assert.equal(p.data.selectedAvatar,''); assert.equal(p.avatar,null); assert.equal(p.data.dirty,true);
  p.chooseBuiltinAvatar({currentTarget:{dataset:{id:presets[0].id}}}); assert.equal(p.data.dirty,false);
});
test('小程序一级导航为对局与我的，独立牌桌仍支持原邀请地址', async () => {
  const config = JSON.parse(fs.readFileSync(path.join(root,'app.json')));
  assert.equal(config.pages[0],'pages/lobby/lobby');
  assert.deepEqual(config.tabBar.list.map(i=>i.text),['对局','我的']);
  assert.ok(!config.tabBar.list.some(i=>i.pagePath === 'pages/table/table'));
  for (const tab of config.tabBar.list) assert.ok(fs.statSync(path.join(root,tab.iconPath)).size > 0);
  const reads = [], storage = new Map([['roomCode','123456']]);
  const api = { ...apiBase, request: async url => { reads.push(url); if(url==='/api/boards')return {boards:BOARDS}; if(url==='/api/me/rooms')return {rooms:[{code:'123456',status:'playing',available:true}]}; if(url==='/api/me/profile')return profile; throw new Error('意外请求 '+url); } };
  const { p } = page('lobby',api,{storage});
  await p.bootstrap();
  assert.equal(p.data.isLobby,true); assert.equal(p.data.room,null);
  assert.equal(p.data.activeRooms[0].code,'123456'); assert.equal(p.data.name,'林间');
  assert.ok(!reads.includes('/api/rooms/123456'));
  const board = page('table',api).p; assert.equal(board.data.isLobby,false);
});
test('小程序保存新个人昵称后刷新大厅替换旧昵称草稿，新建及加入使用新默认值', async () => {
  let current = { ...profile, nickname: '新朋友', version: 0 };
  const writes = [];
  const api = { ...apiBase, request: async (url, method, body) => {
    if (url === '/api/me/profile' && method === 'POST') {
      current = { ...current, nickname: body.nickname, avatarUrl: '/api/avatars/new', version: current.version + 1 };
      return structuredClone(current);
    }
    if (method === 'POST') { writes.push({ url, body: structuredClone(body) }); return { code: '234567' }; }
    if (url === '/api/me/profile') return structuredClone(current);
    if (url === '/api/me/rooms') return { rooms: [] };
    throw new Error('意外请求 ' + url);
  } };
  const lobby = page('lobby', api).p;
  await lobby.refreshLobby();
  lobby.inputName({ detail: { value: '新朋友' } });
  const editor = page('profile', api).p;
  await editor.load();
  editor.inputName({ detail: { value: 'zz' } });
  editor.chooseBuiltinAvatar({ currentTarget: { dataset: { id: 'avatar-02' } } });
  await editor.save();
  await lobby.refreshLobby();
  assert.equal(lobby.data.name, 'zz');
  assert.equal(lobby.nameEdited, false);
  lobby.create();
  while (lobby.data.busy) await new Promise(resolve => setImmediate(resolve));
  await lobby.refreshLobby();
  lobby.setData({ code: '123456' });
  lobby.join();
  while (lobby.data.busy) await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(writes.map(w => w.body.name), ['zz', 'zz']);
});
test('大厅普通刷新及仅改头像保留手动桌名，延迟资料响应不覆盖刚输入的桌名', async () => {
  let current = { ...profile, nickname: '原名', version: 1 };
  let pendingProfile;
  const api = { ...apiBase, request: async url => url === '/api/me/rooms' ? { rooms: [] }
    : pendingProfile ? pendingProfile.promise : structuredClone(current) };
  const lobby = page('lobby', api).p;
  await lobby.refreshLobby();
  lobby.inputName({ detail: { value: '本桌专用昵称' } });
  current = { ...current, avatarUrl: '/api/avatars/new', version: 2 };
  await lobby.refreshLobby();
  assert.equal(lobby.data.name, '本桌专用昵称');
  pendingProfile = deferred();
  const refresh = lobby.refreshLobby();
  await new Promise(resolve => setImmediate(resolve));
  lobby.inputName({ detail: { value: '刚输入的桌名' } });
  pendingProfile.resolve({ ...current, nickname: '新个人昵称', version: 3 });
  await refresh;
  assert.equal(lobby.data.name, '刚输入的桌名');
});
test('大厅重叠刷新只应用最新资料响应', async () => {
  const old = deferred(); let reads = 0;
  const api = { ...apiBase, request: async url => url === '/api/me/rooms' ? { rooms: [] }
    : ++reads === 1 ? old.promise : { ...profile, nickname: '最新昵称' } };
  const lobby = page('lobby', api).p;
  const first = lobby.refreshLobby();
  await new Promise(resolve => setImmediate(resolve));
  await lobby.refreshLobby();
  old.resolve({ ...profile, nickname: '过期昵称' });
  await first;
  assert.equal(lobby.data.name, '最新昵称');
});
test('大厅未修改昵称的失焦事件不阻止初次回填和个人昵称更新', async () => {
  for (const initial of ['', '旧个人昵称']) {
    const pendingProfile = deferred();
    const api = { ...apiBase, request: async url => url === '/api/me/rooms' ? { rooms: [] } : pendingProfile.promise };
    const lobby = page('lobby', api).p;
    lobby.setData({ name: initial });
    if (initial) lobby.lobbyProfileNickname = initial;
    const refresh = lobby.refreshLobby();
    await new Promise(resolve => setImmediate(resolve));
    lobby.inputName({ type: 'blur', detail: { value: initial } });
    pendingProfile.resolve({ ...profile, nickname: '最新个人昵称' });
    await refresh;
    assert.equal(lobby.data.name, '最新个人昵称');
    assert.ok(!lobby.nameEdited);
  }
});
test('大厅昵称读取失败后自动重连补齐默认值，创建和加入无需再次输入', async () => {
  let reads = 0;
  const writes = [];
  const api = { ...apiBase, request: async (url, method, body) => {
    if (method === 'POST') { writes.push({ url, body: structuredClone(body) }); return { code: '234567' }; }
    if (url === '/api/boards') return { boards: BOARDS };
    if (url === '/api/me/rooms') return { rooms: [] };
    if (++reads === 1) throw new Error('暂时无法读取昵称');
    return profile;
  } };
  const lobby = page('lobby', api).p;
  await lobby.bootstrap();
  assert.equal(lobby.data.reconnecting, true);
  await lobby.recoverConnection();
  assert.equal(lobby.data.reconnecting, false);
  assert.equal(lobby.data.name, profile.nickname);
  for (const mode of ['create', 'join']) {
    lobby.switchEntry({ currentTarget: { dataset: { mode } } });
    assert.equal(lobby.data.name, profile.nickname);
    lobby.submitEntry({ detail: { value: { nickname: lobby.data.name, code: '123456' } } });
    while (lobby.data.busy) await new Promise(resolve => setImmediate(resolve));
    await lobby.refreshLobby();
  }
  assert.deepEqual(writes.map(w => [w.url, w.body.name]), [['/api/rooms', '林间'], ['/api/rooms/123456/join', '林间']]);
});
test('大厅刷新按钮同步个人昵称，房间列表失败仍能回填昵称', async () => {
  let current = profile, failRooms = false;
  const api = { ...apiBase, request: async url => {
    if (url === '/api/me/profile') return current;
    if (failRooms) throw new Error('房间列表暂不可用');
    return { rooms: [] };
  } };
  const lobby = page('lobby', api).p;
  lobby.setData({ loading: false });
  await lobby.refreshRooms();
  assert.equal(lobby.data.name, profile.nickname);
  current = { ...profile, nickname: '改后昵称' };
  failRooms = true;
  await lobby.refreshRooms();
  assert.equal(lobby.data.name, '改后昵称');
  assert.equal(lobby.data.reconnecting, true);
});
test('实际清空本桌昵称后刷新仍保留空值，提交不得偷偷复用个人昵称', async () => {
  const writes = [];
  const api = { ...apiBase, request: async (url, method, body) => {
    if (method === 'POST') writes.push(body);
    return url === '/api/me/rooms' ? { rooms: [] } : profile;
  } };
  const lobby = page('lobby', api).p;
  lobby.setData({ loading: false });
  await lobby.refreshLobby();
  lobby.inputName({ detail: { value: '' } });
  await lobby.refreshLobby();
  assert.equal(lobby.data.name, '');
  assert.equal(lobby.nameEdited, true);
  for (const mode of ['create', 'join']) {
    lobby.switchEntry({ currentTarget: { dataset: { mode } } });
    lobby.submitEntry({ detail: { value: { nickname: '', code: '123456' } } });
    assert.match(lobby.data.entryNameError, /请填写昵称/);
  }
  assert.equal(writes.length, 0);
});
test('首页进入独立牌桌，切后台时建房成功不强行跳转；邀请留在目标房间填写昵称', async () => {
  const api = { ...apiBase, request: async (url,method) => method==='POST' ? {code:'234567'} : url==='/api/boards' ? {boards:BOARDS} : url==='/api/me/rooms' ? {rooms:[]} : url==='/api/me/profile' ? {nickname:'新朋友',nicknameConfirmed:false,version:0} : {code:'654321',createdAt:123,phase:'lobby',isMember:false} };
  const first = page('lobby',api); first.p.data.name='林间';
  await first.p.mutate('/api/rooms',{name:'林间'},'enter');
  assert.deepEqual(first.navigations,['/pages/table/table?code=234567&resume=1']); assert.equal(first.p.data.room,null);
  first.navigations.length=0; first.p.foreground=false;
  await first.p.mutate('/api/rooms',{name:'林间'},'enter'); assert.equal(first.navigations.length,0);
  const invited = page('table',api); invited.p.inviteCode='654321'; await invited.p.bootstrap();
  assert.equal(invited.p.data.invitation.code,'654321'); assert.equal(invited.p.data.invitationNeedsName,true); assert.deepEqual(invited.navigations,[]);
});
test('大厅建房只给本次房主入桌传递设置面板，首次提示跨房间保留，加入及重新进入不弹', async () => {
  const storage = new Map(), appState = {}, timers = feedbackClock(), shared = { storage, appState, timers };
  let room;
  const api = { ...apiBase, request: async (url, method) => {
    if (method === 'POST') return { code: room.code };
    if (url === '/api/boards') return { boards: BOARDS };
    if (url === '/api/me/rooms') return { rooms: [] };
    if (url === '/api/rooms/' + room.code) return publicView(room, 'host');
    throw Error(url);
  } };
  const enterFromHome = async path => {
    const lobby = page('lobby', api, shared);
    await lobby.p.mutate(path, {name:'房主'}, 'enter');
    const table = page('table', api, shared).p;
    const query = Object.fromEntries(new URL('https://test.invalid' + lobby.navigations[0]).searchParams);
    await table.onLoad(query);
    assert.equal(table.data.error, '');
    return table;
  };
  room = newRoom('123456', 'host', '房主', 'classic', 7);
  const joined = await enterFromHome('/api/rooms/123456/join');
  assert.equal(joined.data.showRoomSettings, false);
  assert.equal(joined.data.inviteHighlight, false);
  const first = await enterFromHome('/api/rooms');
  assert.equal(first.data.showRoomSettings, true);
  assert.equal(first.data.roomSetupHint, true);
  assert.equal(first.data.roomSetupRows[0].enabled, false);
  assert.equal(first.data.roomSetupRows[0].disabled, false);
  assert.equal(first.data.inviteHighlight, false);
  await first.confirmRoomSetup();
  assert.equal(first.data.roomSetupHint, false);
  assert.equal(first.data.inviteHighlight, true);
  const highlight = timers.jobs.get(first.inviteHighlightTimer);
  assert.equal(highlight.delay, 2000);
  await first.refresh();
  assert.equal(timers.jobs.get(first.inviteHighlightTimer), highlight);
  highlight.callback();
  assert.equal(first.data.inviteHighlight, false);
  const resume = page('table', api, shared).p;
  await resume.onLoad({code:room.code,resume:'1'});
  assert.equal(resume.data.showRoomSettings, false);
  assert.equal(resume.data.inviteHighlight, false);
  room = newRoom('234567', 'host', '房主', 'classic', 8);
  const second = await enterFromHome('/api/rooms');
  assert.equal(second.data.showRoomSettings, true);
  assert.equal(second.data.roomSetupHint, false);
  assert.equal(second.data.roomSetupRows[0].enabled, true);
  second.closeRoomSetup();
  assert.equal(second.data.inviteHighlight, true);
  second.onHide();
  assert.equal(second.data.inviteHighlight, false);
  const third = await enterFromHome('/api/rooms');
  room.host = 'new-host';
  await third.refresh();
  assert.equal(third.data.showRoomSettings, false);
  assert.equal(third.data.inviteHighlight, false);
  room.host = 'host';
  await third.refresh();
  assert.equal(third.data.showRoomSettings, false);
});

test('建房保存设置后高亮邀请，满员立即结束，重新空座不重播', async () => {
  const room = newRoom('234567', 'host', '房主', 'classic', 7);
  const timers = feedbackClock();
  const {p} = page('table', {...apiBase, request: async (url, method, body) => {
    if (method !== 'POST') return publicView(room, 'host');
    command(room, 'host', body);
    return {code:room.code};
  }}, {timers});
  p.roomCode = p.createdRoomCode = room.code;
  p.setData({loading:false, boards:BOARDS});
  await p.refresh();
  await p.changeRoomSetup({currentTarget:{dataset:{key:'fairyEnabled'}},detail:{value:true}});
  await p.confirmRoomSetup();
  assert.equal(p.data.room.fairyEnabled, true);
  assert.equal(p.data.inviteHighlight, true);
  const timer = p.inviteHighlightTimer;
  for (let i=1; i<room.capacity; i++) enter(room, 'p'+i, '玩家'+i);
  await p.refresh();
  assert.equal(p.data.seatOccupiedCount, room.capacity);
  assert.equal(p.data.inviteHighlight, false);
  assert.equal(timers.jobs.has(timer), false);
  room.players.pop();
  await p.refresh();
  assert.equal(p.data.seatOccupiedCount, room.capacity-1);
  assert.equal(p.data.inviteHighlight, false);
});

test('从建房面板进入更多设置仅在返回时高亮一次，满员时跳过', async () => {
  for (const full of [false, true]) {
    const room = newRoom('234567', 'host', '房主', 'classic', 6);
    const timers = feedbackClock();
    const {p} = page('table', {...apiBase, request:async () => publicView(room,'host')}, {timers});
    p.roomCode = p.createdRoomCode = room.code;
    await p.refresh();
    await p.toggleRoomSettings();
    assert.equal(p.data.inviteHighlight, false);
    p.onHide();
    if (full) for (let i=1; i<room.capacity; i++) enter(room, 'p'+i, '玩家'+i);
    p.onShow();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(p.data.inviteHighlight, !full);
    await p.toggleRoomSettings();
    p.onHide();
    p.onShow();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(p.data.inviteHighlight, false);
    p.onUnload();
  }
});

test('建房时逐项点击就验证，取消或错误保留草稿，更多设置和重试都不再弹密码', async () => {
  const room = newRoom('234567','host','房主','classic',8);
  const writes = [], dialogs = [], checks = [];
  const correct = {confirm:true,password:'test-password'};
  const answers = [{confirm:false}, {confirm:true,password:'bad-password'}, correct, correct, correct];
  let failOnce = true;
  const api = { ...apiBase, request: async (url, method, body, id) => {
    if (method !== 'POST') return publicView(room, 'host');
    if (url === '/api/rooms/234567/verify-setting') {
      checks.push(body.key);
      assert.equal(body.stage, room.stage);
      if (body.settingsPassword !== correct.password) throw Object.assign(Error('内部玩家密码错误'), {status:400});
      return {proof: 'proof-' + body.key};
    }
    writes.push({body,id});
    if (failOnce) { failOnce = false; throw Error('未确认'); }
    command(room, 'host', body);
    return {code:room.code};
  } };
  const {p,navigations,storage} = page('table', api, { wx: { showModal: async options => {
    dialogs.push(options.title);
    return options.variant === 'room-password' ? answers.shift() : {confirm:true};
  } } });
  p.roomCode = p.createdRoomCode = room.code;
  p.setData({loading:false,boards:BOARDS});
  await p.refresh();
  const change = (key, value = true) => p.changeRoomSetup({currentTarget:{dataset:{key}},detail:{value}});
  const row = key => p.data.roomSetupRows.find(o => o.key === key);
  await change('fairyEnabled', false);
  const canceled = change('badgeEnabled');
  assert.deepEqual(dialogs, ['开启徽章进度']);
  assert.equal(row('badgeEnabled').enabled, false);
  await canceled;
  assert.equal(row('badgeEnabled').enabled, false);
  assert.equal(checks.length, 0);
  await change('badgeEnabled');
  assert.equal(row('badgeEnabled').enabled, false);
  assert.equal(row('fairyEnabled').enabled, false);
  assert.deepEqual(dialogs, ['开启徽章进度','开启徽章进度','开启失败']);
  await change('badgeEnabled');
  assert.equal(row('badgeEnabled').enabled, true);
  assert.equal(row('badgeEnabled').detail, '累计徽章进度');
  await change('badgeEnabled', false);
  assert.equal(row('badgeEnabled').detail, '需输入内部玩家密码');
  assert.equal(p.setupProofs.badgeEnabled, undefined);
  assert.equal(dialogs.length, 4);
  await change('badgeEnabled');
  await change('scoreEnabled');
  assert.equal(row('scoreEnabled').detail, '结算时计算积分');
  await change('recordPurpose', false);
  assert.equal(row('scoreEnabled').detail, '不计战绩，本局不结算积分');
  await change('recordPurpose', true);
  assert.equal(row('scoreEnabled').detail, '结算时计算积分');
  assert.equal(dialogs.at(-1), '开启本局计分');
  assert.deepEqual(checks, ['badgeEnabled','badgeEnabled','badgeEnabled','scoreEnabled']);
  assert.equal(writes.length, 0);
  await p.toggleRoomSettings();
  assert.equal(p.data.hasPendingRequest,true);
  assert.equal(navigations.length,0);
  assert.doesNotMatch(JSON.stringify([p.data,...storage]),/test-password|bad-password|proof-/);
  assert.equal('settingsPassword' in writes[0].body,false);
  assert.equal(writes[0].body.settingsProofs.badgeEnabled,'proof-badgeEnabled');
  assert.equal(writes[0].body.settingsProofs.scoreEnabled,'proof-scoreEnabled');
  await p.retry();
  assert.equal(writes.length,2);
  assert.deepEqual(writes[0],writes[1]);
  assert.equal(dialogs.length,6);
  assert.equal(room.scoreEnabled,true);
  assert.equal(room.badgeEnabled,true);
  assert.equal(p.data.showRoomSettings,false);
  assert.equal(p.setupProofs,null);
  assert.deepEqual(navigations,['/pages/settings/settings?code=234567']);
});
test('建房开关等待验证时保持关闭，不重复提交，后台或换阶段后丢弃迟到结果', async () => {
  for (const event of ['verified', 'hide', 'stage']) {
    const room = newRoom('234567','host','房主','classic',6);
    let resolveCheck, started, prompts = 0;
    const checking = new Promise(resolve => { started = resolve; });
    const {p} = page('table', {...apiBase,request:async (url, method) => {
      if (method !== 'POST') return publicView(room,'host');
      started();
      return new Promise(resolve => { resolveCheck = resolve; });
    }}, {wx:{showModal: async () => { prompts++; return {confirm:true,password:'secret'}; }}});
    p.roomCode = p.createdRoomCode = room.code;
    await p.refresh();
    const change = () => p.changeRoomSetup({currentTarget:{dataset:{key:'scoreEnabled'}},detail:{value:true}});
    const pending = change();
    await checking;
    await change();
    await p.confirmRoomSetup();
    assert.equal(prompts,1);
    assert.equal(p.data.roomSetupRows.at(-1).enabled,false);
    if (event === 'hide') { p.onHide(); p.foreground = true; }
    if (event === 'stage') { room.stage = 'next'; await p.refresh(); }
    resolveCheck({proof:'verified'});
    await pending;
    assert.equal(p.data.busy,false);
    assert.equal(p.data.showRoomSettings,event !== 'stage');
    assert.equal(!!p.data.roomSetupRows.at(-1)?.enabled,event === 'verified');
    p.closeRoomSetup();
    assert.equal(p.setupProofs,null);
    p.onUnload();
  }
});
test('进入牌桌时保留面板直到返回首页，跳转失败时保留表单和提示', async () => {
  for (const success of [true, false]) {
    let navigation;
    const { p } = page('lobby', { ...apiBase, request: async url => url === '/api/me/profile' ? profile : { rooms: [] } },
      { wx: { navigateTo(options) { navigation = options; } } });
    p.setData({ loading: false, name: '子龙', nicknameSetup: false });
    p.switchEntry({ currentTarget: { dataset: { mode: 'join' } } });
    const opening = p.enterTable('123456');
    assert.equal(p.data.entrySheet, true);
    if (success) {
      p.onHide();
      assert.equal(p.data.entrySheet, true);
      navigation.success(); navigation.complete();
      await opening;
      assert.equal(p.data.entrySheet, true);
      p.onShow();
      assert.equal(p.data.entrySheet, false);
    } else {
      navigation.fail(); navigation.complete();
      await opening;
      assert.equal(p.data.entrySheet, true);
      assert.match(p.data.entryError, /未能打开牌桌/);
      assert.equal(p.data.error, '');
    }
    p.onUnload();
  }
});
test('返回已有牌桌沿用成员接口，服务端尚未部署邀请接口时仍可进入', async () => {
  const room = newRoom('654321', 'host', '子龙');
  const calls = [];
  const api = { ...apiBase, request: async url => {
    calls.push(url);
    if (url === '/api/boards') return { boards: BOARDS };
    if (url === '/api/me/rooms') return { rooms: [] };
    if (url === '/api/rooms/654321') return publicView(room, 'host');
    throw Object.assign(Error('接口不存在'), { status: 404 });
  } };
  const home = page('lobby', api);
  await home.p.enterTable(room.code);
  const query = Object.fromEntries(new URL('https://test.invalid' + home.navigations[0]).searchParams);
  const table = page('table', api);
  await table.p.onLoad(query);
  assert.equal(table.p.data.room.code, room.code);
  assert.equal(table.p.data.invitation, null);
  assert.equal(table.p.data.error, '');
  assert.equal(calls.some(url => url.includes('/invitation')), false);
  table.p.onUnload();
});
function invitationClient(room, { nicknameConfirmed = true, uid = 'friend', storage = new Map(), appState = {}, failJoin = false } = {}) {
  const calls = [], writes = [];
  const api = { ...apiBase, request: async (url, method, body, id) => {
    calls.push(url);
    const pathname = url.split('?')[0];
    if (pathname === '/api/boards') return { boards: BOARDS };
    if (pathname.endsWith('/invitation')) return invitationView(room, uid);
    if (pathname === '/api/me/profile') return { nickname: nicknameConfirmed ? '晚风' : '新朋友', nicknameConfirmed, version: 0 };
    if (method === 'POST') {
      writes.push({ url, body, id });
      enter(room, uid, body.name);
      if (failJoin && writes.length === 1) throw Error('response lost');
      return { code: room.code };
    }
    return publicView(room, uid);
  } };
  return { ...page('table', api, { storage, appState }), calls, writes };
}
test('分享自动加入指定房间，优先于旧房间；有昵称无需确认，不自动准备', async () => {
  const room = newRoom('654321', 'host', '子龙', 'knights', 12);
  const c = invitationClient(room, { storage: new Map([['roomCode', '123456']]) });
  await c.p.onLoad({ code: room.code, instance: String(room.createdAt) });
  assert.equal(c.p.data.room.code, room.code);
  assert.equal(c.p.data.room.me.name, '晚风');
  assert.equal(c.p.data.room.me.ready, false);
  assert.equal(c.p.data.room.me.seat, 2);
  assert.equal(c.storage.get('roomCode'), room.code);
  assert.equal(c.writes.length, 1);
  assert.equal(c.writes[0].body.createdAt, room.createdAt);
  assert.equal(c.calls.some(url => url.includes('123456')), false);
  assert.deepEqual(c.navigations, []);
});
test('首次邀请只填写昵称，读取原生表单最终值，确认后仍进入原目标房间', async () => {
  const room = newRoom('654321', 'host', '子龙');
  const c = invitationClient(room, { nicknameConfirmed: false });
  await c.p.onLoad({ code: room.code, instance: String(room.createdAt) });
  assert.equal(c.writes.length, 0);
  assert.equal(c.p.data.invitationNeedsName, true);
  await c.p.submitInvitation({ detail: { value: { nickname: '  ' } } });
  assert.equal(c.p.data.entryNameError, '请填写昵称');
  assert.equal(c.writes.length, 0);
  await c.p.submitInvitation({ detail: { value: { nickname: ' 微信最终昵称 ', code: '123456' } } });
  assert.equal(c.writes[0].body.name, '微信最终昵称');
  assert.equal(c.writes[0].body.confirmNickname, true);
  assert.equal(c.writes[0].url, '/api/rooms/654321/join');
  assert.equal(c.p.data.room.code, room.code);
  assert.equal(c.p.data.invitation, null);
  assert.equal(c.p.data.entryNameError, '');
});
test('满座、进行中及终局邀请均可加入旁观，原成员恢复自己的座位', async () => {
  const full = newRoom('654321', 'host', '子龙');
  for (let i = 1; i < full.capacity; i++) enter(full, 'p' + i, '玩家' + i);
  const spectator = invitationClient(full);
  await spectator.p.onLoad({ code: full.code });
  assert.equal(spectator.p.data.room.me.seat, null);
  assert.match(spectator.p.data.notice, /座位已满.*旁观者/);
  const playing = newRoom('234567', 'host', '子龙');
  for (const phase of ['identity', 'ended', 'terminated']) {
    playing.phase = phase;
    const uid = 'friend-' + phase;
    const newcomer = invitationClient(playing, { uid });
    try {
      await newcomer.p.onLoad({ code: playing.code });
      assert.equal(newcomer.writes.length, 1);
      assert.equal(newcomer.p.data.room.me.seat, null);
      assert.equal(newcomer.p.data.room.me.ready, false);
      assert.equal(newcomer.p.data.invitationError, '');
      assert.equal(newcomer.p.data.notice, '');
      assert.equal(playing.players.length, 1);
      assert.deepEqual(newcomer.navigations, []);
    } finally { newcomer.p.onUnload(); }
  }
  const member = invitationClient(playing, { uid: 'host' });
  await member.p.onLoad({ code: playing.code });
  assert.equal(member.p.data.room.me.seat, 1);
  assert.equal(member.writes.length, 0);
  member.p.onUnload(); spectator.p.onUnload();
});
test('进行中和终局首次邀请可确认昵称，旁观提示说明下一局手动入座且无身份入口', async () => {
  const context = { window: {}, global: {} }; vm.createContext(context);
  const factory = vm.runInContext('(function(global){' + wxmlToJs(root) + '})(global)', context);
  const render = data => JSON.stringify(factory('pages/table/table.wxml')(data));
  for (const phase of ['identity', 'ended', 'terminated']) {
    const room = newRoom('654321', 'host', '房主'); room.phase = phase;
    const c = invitationClient(room, { nicknameConfirmed: false });
    try {
      await c.p.onLoad({ code: room.code });
      assert.equal(c.p.data.invitationNeedsName, true);
      assert.match(render(c.p.data), phase === 'identity' ? /本局进行中，将进入旁观/ : /本局已结束，将进入旁观/);
      await c.p.submitInvitation({ detail: { value: { nickname: '迟到的朋友' } } });
      assert.equal(c.writes.length, 1);
      assert.equal(c.p.data.room.me.seat, null);
      const table = render(c.p.data);
      assert.match(table, phase === 'identity' ? /本局进行中，你正在旁观/ : /本局已结束，你正在旁观/);
      assert.match(table, /手动入座/);
      assert.doesNotMatch(table, /查看身份|座位已满/);
    } finally { c.p.onUnload(); }
  }
});
test('加入请求断线期间房主开局，原请求重试成功进入旁观且不改变参赛者', async () => {
  const room = newRoom('654321', 'host', '房主');
  for (let i = 1; i < room.capacity; i++) enter(room, 'p' + i, '玩家' + i);
  room.players.forEach(p => p.ready = true);
  const writes = [];
  const c = page('table', { ...apiBase, request: async (url, method, body, id) => {
    if (url === '/api/boards') return { boards: BOARDS };
    if (url.includes('/invitation')) return invitationView(room, 'late');
    if (url === '/api/me/profile') return { nickname: '晚风', nicknameConfirmed: true, version: 0 };
    if (method === 'POST') {
      writes.push({ id, body });
      if (writes.length === 1) {
        command(room, 'host', { type: 'start', stage: room.stage });
        throw Error('offline');
      }
      enter(room, 'late', body.name);
      return { code: room.code };
    }
    return publicView(room, 'late');
  } });
  try {
    await c.p.onLoad({ code: room.code, instance: String(room.createdAt) });
    const participants = structuredClone(room.players);
    assert.equal(c.p.data.hasPendingRequest, true);
    await c.p.retry();
    assert.equal(writes.length, 2);
    assert.equal(writes[0].id, writes[1].id);
    assert.equal(c.p.pending, null);
    assert.equal(c.p.data.hasPendingRequest, false);
    assert.equal(c.p.data.reconnecting, false);
    assert.equal(c.storage.has('pendingEntry'), false);
    assert.equal(c.p.data.room.me.seat, null);
    assert.deepEqual(room.players, participants);
  } finally { c.p.onUnload(); }
});
test('加入响应丢失后保留目标、创建信息与编号，重试只恢复同一成员', async () => {
  const room = newRoom('654321', 'host', '子龙');
  const c = invitationClient(room, { failJoin: true });
  await c.p.onLoad({ code: room.code, instance: String(room.createdAt) });
  assert.equal(c.p.data.reconnecting, true);
  assert.ok(c.storage.has('pendingEntry'));
  await c.p.retry();
  assert.equal(c.writes.length, 2);
  assert.equal(c.writes[0].id, c.writes[1].id);
  assert.equal(c.writes[1].body.createdAt, room.createdAt);
  assert.equal(room.players.filter(p => p.uid === 'friend').length, 1);
  assert.equal(c.p.data.room.code, room.code);
  assert.equal(c.storage.has('pendingEntry'), false);
});
test('旧服务拒绝中途旁观时停止重连，清除待确认状态并允许返回', async () => {
  let joins = 0;
  const c = page('table', { ...apiBase, request: async (url, method) => {
    if (url === '/api/boards') return { boards: BOARDS };
    if (url.includes('/invitation')) return { code: '654321', createdAt: 100, isMember: false, phase: 'lobby' };
    if (url === '/api/me/profile') return { nickname: '晚风', nicknameConfirmed: true, version: 0 };
    if (method === 'POST') {
      if (++joins === 1) throw Error('offline');
      throw Object.assign(Error('游戏已开始，无法加入'), { status: 400 });
    }
    throw Error('不应恢复旧房间');
  } });
  await c.p.onLoad({ code: '654321', instance: '100' });
  assert.equal(c.p.data.hasPendingRequest, true);
  await c.p.retry();
  assert.equal(c.p.pending, null);
  assert.equal(c.p.data.hasPendingRequest, false);
  assert.equal(c.p.data.reconnecting, false);
  assert.equal(c.storage.has('pendingEntry'), false);
  assert.match(c.p.data.invitationError, /本局已开始/);
  await c.p.returnHome();
  assert.deepEqual(c.navigations, ['/pages/lobby/lobby']);
});
test('无效、解散及过期邀请原地显示原因，不恢复本地旧房间', async () => {
  for (const [status, text] of [[404, /已解散/], [410, /已失效/]]) {
    const calls = [];
    const c = page('table', { ...apiBase, request: async url => {
      calls.push(url);
      if (url === '/api/boards') return { boards: BOARDS };
      throw Object.assign(Error('invitation unavailable'), { status });
    } }, { storage: new Map([['roomCode', '123456']]) });
    await c.p.onLoad({ code: '654321', instance: '123' });
    assert.match(c.p.data.invitationError, text);
    assert.equal(c.p.data.room, null);
    assert.equal(calls.some(url => url.includes('123456')), false);
    assert.deepEqual(c.navigations, []);
  }
  const c = page('table', { ...apiBase, request: async () => { throw Error('不得读取'); } });
  await c.p.onLoad({ code: 'bad-code', instance: '123' });
  assert.match(c.p.data.invitationError, /邀请无效/);
});
test('其他房间的待确认加入保持原请求，邀请不会恢复或覆盖它', async () => {
  const pending = { path: '/api/rooms/123456/join', data: { name: '旧昵称' }, after: 'enter', id: 'original-request-key' };
  const storage = new Map([['pendingEntry', pending], ['roomCode', '123456']]);
  const c = invitationClient(newRoom('654321', 'host', '子龙'), { storage });
  await c.p.onLoad({ code: '654321' });
  assert.equal(c.writes.length, 0);
  assert.equal(storage.get('pendingEntry'), pending);
  assert.match(c.p.data.invitationError, /尚未确认/);
  assert.equal(c.p.data.invitation.code, '654321');
  assert.deepEqual(c.navigations, []);
});
test('战绩两入口进入即开放系统菜单，三页自动分享概览且无需选择卡片', async () => {
  for (const route of ['stats','matches']) {
    const menus=[],selections=[],fixtures=require('./helpers/record-share-fixtures');
    const rawStats={...emptyStats,...require('./helpers/share-fixtures').stats,byBoard:[],recent:[]};
    const {p}=page(route,{...apiBase,request:async(url,method,selection)=>{
      if(url==='/api/me/shares'){selections.push(selection);return fixtures[selection.kind];}
      return url.includes('/matches')?{records:[{id:'private-match',boardName:'阿瓦隆 · 经典基础',role:'梅林',faction:'good',outcome:'win',endedAt:1,members:[]}],total:1,hasMore:false}:rawStats;
    }},{home:true,wx:{showShareMenu:o=>menus.push(o),hideShareMenu(){throw Error('正常页面不得关闭分享');}}});
    try {
      const loading=p.onLoad({tab:'fun'});
      assert.equal(menus.length,1);
      assert.equal(p.onShareAppMessage().path,'/pages/shared/shared?intro=fun');
      await loading;
      for(const [tab,kind] of [['fun','funSummary'],['records','stats'],['matches','matches']]) {
        await p.switchPanel(tab);await new Promise(resolve=>setImmediate(resolve));await p.sharePromise;
        assert.equal(p.preparedShare.kind,kind);
        assert.equal(p.onShareAppMessage().path,'/pages/shared/shared?share='+p.preparedShare.id);
        assert.equal(p.onShareTimeline().query,'tab='+tab+'&share='+p.preparedShare.id);
        assert.doesNotMatch(JSON.stringify(p.onShareAppMessage()),/private-match|scored|merlin_evade/);
      }
      assert.deepEqual(selections.map(row=>row.kind),['funSummary','stats','matches']);
    } finally {p.onUnload();}
  }
});
test('快照准备期间切换页面，旧结果不能覆盖当前概览，菜单始终保留有效兜底', async () => {
  const pending=[],menus=[],fixtures=require('./helpers/record-share-fixtures');
  const rawStats={...emptyStats,total:1,wins:1,losses:0,winRate:100};
  const {p}=page('stats',{...apiBase,request:async(url,method,selection)=>{
    if(url==='/api/me/shares')return new Promise(resolve=>pending.push({selection,resolve}));
    return url.includes('/matches')?{records:[{id:'selected',role:'梅林',boardName:'经典',outcome:'win',endedAt:1,members:[]}],total:1,hasMore:false}:rawStats;
  }},{home:true,wx:{showShareMenu:options=>menus.push(options),hideShareMenu(){throw Error('不得关闭菜单');}}});
  try {
    await p.onLoad();await new Promise(resolve=>setImmediate(resolve));
    assert.equal(pending.length,1);assert.equal(menus.length,1);
    await p.switchPanel('matches');
    assert.equal(p.onShareAppMessage().path,'/pages/shared/shared?intro=matches');
    await new Promise(resolve=>setImmediate(resolve));assert.equal(pending.length,2);
    pending[0].resolve(fixtures.stats);await new Promise(resolve=>setImmediate(resolve));
    assert.equal(p.preparedShare,null);assert.equal(menus.length,1);
    pending[1].resolve(fixtures.matches);await p.sharePromise;
    assert.equal(p.preparedShare.id,fixtures.matches.id);
  } finally {p.onUnload();}
});
test('空记录、个人数据失败及快照接口失败时三页菜单仍能转发品牌介绍', async()=>{
  for(const mode of ['empty','data-error','share-error']) for(const tab of ['records','matches','fun']){
    let shown=0;
    const rawStats=mode==='empty'?emptyStats:{...emptyStats,...require('./helpers/share-fixtures').stats,byBoard:[],recent:[]};
    const {p}=page('stats',{...apiBase,request:async(url)=>{
      if(mode==='data-error'||url==='/api/me/shares')throw Error('offline');
      return url.includes('/matches')?{records:[],total:0,hasMore:false}:rawStats;
    }},{home:true,wx:{showShareMenu(){shown++;},hideShareMenu(){throw Error('不得关闭菜单');}}});
    try{
      await p.onLoad({tab});await new Promise(resolve=>setImmediate(resolve));await p.sharePromise;
      assert.equal(shown,1);assert.equal(p.preparedShare||null,null);
      assert.equal(p.onShareAppMessage().path,'/pages/shared/shared?intro='+tab);
      assert.equal(p.onShareTimeline().query,'tab='+tab+'&intro='+tab);
    }finally{p.onUnload();}
  }
});
test('朋友圈单页模式两个入口只读取公开快照，不登录、不读取本人数据或展示个人操作', async () => {
  const context={window:{},global:{},console};vm.createContext(context);
  const factory=vm.runInContext('(function(global){'+wxmlToJs(root)+'})(global)',context);
  for(const route of ['stats','matches']) for(const tab of ['records','matches','fun']) {
    const snapshot=require('./helpers/record-share-fixtures').stats;
    const {p}=page(route,{...apiBase,login(){throw Error('不得登录');},request(){throw Error('不得读取本人数据');}},{home:true,wx:{request:o=>o.success({statusCode:200,data:snapshot}),getEnterOptionsSync:()=>({scene:1154}),showShareMenu(){throw Error('不得调用受限菜单');}}});
    await p.onLoad({tab,share:snapshot.id});
    assert.equal(p.data.singlePage,true);assert.equal(p.data.publicShare.sharedRecord.name,'子龙');
    assert.equal(p.statisticsController,undefined);assert.equal(p.historyController,undefined);
    const tree=factory('pages/stats/stats.wxml')(p.data);
    const content=JSON.stringify(tree);
    assert.match(content,/52.6/);assert.doesNotMatch(content,/overview-card|records-tabs|正在读取|打开桌边助手|sharedPoster/);
    assert.equal(p.onShareTimeline().query,'share='+snapshot.id);
    await p.switchPanel(tab==='fun'?'records':'fun');assert.equal(p.data.tab,tab);
    p.onUnload();
  }
});
test('战绩分享入口防重复打开，跳转失败可重试，离页后不更新提示', () => {
  const opens=[],{p}=page('stats',apiBase,{wx:{navigateTo:o=>opens.push(o)}});
  p.setData({loading:false,stats:{total:2}});
  p.shareStats();p.shareStats();assert.equal(opens.length,1);
  assert.equal(opens[0].url,'/pages/shared/shared?kind=stats');
  opens[0].fail();opens[0].complete();assert.match(p.data.shareNotice,/暂时无法打开/);
  p.shareStats();assert.equal(opens.length,2);assert.equal(p.data.shareNotice,'');
  p.onUnload();opens[1].fail();opens[1].complete();assert.equal(p.data.shareNotice,'');
});
test('按钮与菜单分享同一房间实例，只用专用封面，不包含身份或实时人数', async () => {
  const room = publicView(newRoom('654321', 'host', '子龙', 'knights', 12), 'host');
  const c = page('table', apiBase);
  c.p.data.room = room;
  c.p.data.secret = { role: '梅林', information: '私密同伴' };
  c.p.shareCover = { path: null, promise: Promise.resolve('temp-room-cover.png') };
  const content = c.p.onShareAppMessage({ from: 'button' });
  assert.equal(content.path, `/pages/table/table?code=654321&instance=${room.createdAt}`);
  assert.equal(content.title, '子龙邀你加入阿瓦隆 · 房间 654321');
  assert.equal(content.imageUrl, '/assets/share-cover.jpg');
  assert.equal((await content.promise).imageUrl, 'temp-room-cover.png');
  assert.equal(c.p.onShareAppMessage({ from: 'menu' }).path, content.path);
  assert.doesNotMatch(JSON.stringify(content), /梅林|私密同伴|players|ready|occupied/);
  c.p.clearRoom();
  assert.equal(c.p.onShareAppMessage().path, '/pages/lobby/lobby');
});
test('公开记录从三个路由转发时均使用宿主页画布，好友与朋友圈共享动态封面', async () => {
  const snapshot = require('./helpers/record-share-fixtures').funSummary;
  for (const route of ['stats', 'matches', 'shared']) {
    const owners = [], selectors = [];
    const ctx = new Proxy({ measureText: text => ({ width: Array.from(text).length * 28 }) }, { get: (target, key) => key in target ? target[key] : () => {} });
    const canvas = { getContext: () => ctx, createImage: () => ({ width: 800, height: 640, set src(value) { queueMicrotask(() => this.onload()); } }) };
    const c = page(route, apiBase, { home: true, wx: {
      showShareMenu() {}, hideShareMenu() {}, request: o => o.success({ statusCode: 200, data: snapshot }),
      createSelectorQuery: () => ({ in(owner) { owners.push(owner);return this; }, select(id) { selectors.push(id);return this; }, fields() { return this; }, exec(callback) { callback([{ node: canvas }]); } }),
      canvasToTempFilePath(options, owner) { owners.push(owner);options.success({ tempFilePath: 'fun-cover.png' }); },
    } });
    try {
      await c.p.onLoad({ share: snapshot.id });
      assert.equal(c.p.onShareAppMessage().imageUrl, '/assets/share-cover.jpg');
      c.p.onReady();
      const share = c.p.onShareAppMessage();
      assert.equal((await share.promise).imageUrl, 'fun-cover.png');
      assert.equal(c.p.onShareTimeline().imageUrl, 'fun-cover.png');
      assert.equal(c.p.onShareTimeline().query, 'share=' + snapshot.id);
      assert.ok(owners.every(owner => owner === c.p));
      assert.deepEqual(selectors, ['#record-share-canvas']);
    } finally { c.p.onUnload(); }
  }
});
test('本人记录三标签在快照生成后更新封面，玩法筛选与快照链接保持一致', async () => {
  const fixtures = require('./helpers/record-share-fixtures'), drawn = [];
  const rawStats = { ...emptyStats, ...require('./helpers/share-fixtures').stats, byBoard: [], recent: [] };
  const ctx = new Proxy({ measureText: text => ({ width: Array.from(text).length * 28 }), fillText: text => drawn.push(text) }, { get: (target, key) => key in target ? target[key] : () => {} });
  const canvas = { getContext: () => ctx, createImage: () => ({ width: 800, height: 640, set src(value) { queueMicrotask(() => this.onload()); } }) };
  let exports = 0;
  const c = page('stats', { ...apiBase, request: async (url, method, selection) => url === '/api/me/shares' ? fixtures[selection.kind]
    : url.includes('/matches') ? { records: [{ id: 'private-match', boardName: '阿瓦隆 · 经典基础', role: '梅林', faction: 'good', outcome: 'win', endedAt: 1, members: [] }], total: 1, hasMore: false } : rawStats },
  { home: true, wx: { showShareMenu() {}, createSelectorQuery: () => ({ in() { return this; }, select() { return this; }, fields() { return this; }, exec(callback) { callback([{ node: canvas }]); } }),
    canvasToTempFilePath(options) { options.success({ tempFilePath: 'cover-' + (++exports) + '.png' }); } } });
  try {
    await c.p.onLoad();c.p.onReady();
    for (const [tab, title, hero] of [['records', '战绩统计', '52.6%'], ['matches', '对局记录', '19 局'], ['fun', '趣味记录', '1 项']]) {
      await c.p.switchPanel(tab);await new Promise(resolve => setImmediate(resolve));await c.p.sharePromise;
      const content = await c.p.onShareAppMessage().promise;
      assert.equal(content.path, '/pages/shared/shared?share=' + c.p.preparedShare.id);
      assert.equal(c.p.onShareTimeline().imageUrl, content.imageUrl);
      assert.ok(drawn.includes(title));assert.ok(drawn.includes(hero));
    }
  } finally { c.p.onUnload(); }
});
test('离开牌桌遮盖身份；未确认操作在内存中恢复并复用请求编号', async () => {
  let calls = 0; const ids = [];
  const room = newRoom('123456','p1','林间');
  const api = { ...apiBase, request: async (url,method,body,id) => {
    if(method==='POST'){ ids.push(id); if(++calls===1)throw new Error('response lost'); return {code:'123456'}; }
    if(url==='/api/boards')return {boards:BOARDS}; if(url==='/api/me/rooms')return {rooms:[]}; return publicView(room,'p1');
  } };
  const appState = {}, first = page('table',api,{appState}); first.p.roomCode='123456';
  first.p.data.secret={role:'梅林'}; first.p.data.revealed=true;
  await first.p.mutate('/api/rooms/123456/commands',{type:'ready',stage:room.stage,ready:true});
  first.p.onHide(); assert.equal(first.p.data.secret,null); assert.equal(first.p.data.revealed,false);
  assert.ok(appState.pendingTableRequest); assert.equal(first.storage.has('pendingEntry'),false);
  const lobby = page('lobby',api,{appState}); await lobby.p.mutate('/api/rooms',{name:'林间'},'enter');
  assert.equal(ids.length,1); assert.match(lobby.p.data.error,/未确认/);
  const resumed = page('table',api,{appState}); resumed.p.inviteCode='123456'; await resumed.p.bootstrap();
  assert.equal(ids.length,2); assert.equal(ids[0],ids[1]); assert.equal(appState.pendingTableRequest,null);
});
test('返回已存在的对局页直接回退，过渡保留牌桌及座位，只遮盖秘密且不读取旧页列表', async () => {
  const room = publicView(newRoom('123456', 'p1', '林间'), 'p1');
  const storage = new Map([['roomCode', room.code]]), requests = [], frames = [];
  const { p } = page('table', { ...apiBase, request: async url => { throw Error('旧页面不应读取 ' + url); } }, {
    storage, pages: [{ route: 'pages/lobby/lobby' }, { route: 'pages/table/table' }],
    wx: { offNetworkStatusChange() {}, navigateBack: options => { requests.push(options); frames.push({ room: p.data.room, secret: p.data.secret, revealed: p.data.revealed }); } },
  });
  p.roomCode = room.code;
  p.setData({ room, loading: false, secret: { role: '梅林' }, revealed: true });
  await p.returnHome(); await p.returnHome();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].delta, 1);
  assert.equal(frames[0].room, room);
  assert.equal(frames[0].secret, null);
  assert.equal(frames[0].revealed, false);
  assert.equal(storage.get('roomCode'), room.code);
  p.onHide(); p.onUnload();
  assert.equal(p.data.room, room);
  assert.equal(storage.get('roomCode'), room.code);
});
test('直接邀请返回对局及回退失败均可切换到大厅，跳转失败保留牌桌并允许重试', async () => {
  for (const cachedLobby of [false, true]) {
    const requests = [];
    const pages = [...(cachedLobby ? [{ route: 'pages/lobby/lobby' }] : []), { route: 'pages/table/table' }];
    const { p } = page('table', { ...apiBase, request: async () => { throw Error('不应读取旧页'); } }, {
      pages, wx: { navigateBack: options => options.fail(), switchTab: options => requests.push(options) },
    });
    const room = { code: '123456' }; p.roomCode = room.code; p.data.room = room;
    await p.returnHome(); await p.returnHome();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, '/pages/lobby/lobby');
    requests[0].fail(); requests[0].complete();
    assert.equal(p.data.room, room);
    assert.equal(p.roomCode, room.code);
    assert.match(p.data.error, /未能返回对局/);
    await p.returnHome();
    assert.equal(requests.length, 2);
  }
});
test('牌桌仍有未确认操作时返回被阻止，原房间和请求保持可重试', async () => {
  const { p, navigations } = page('table', apiBase);
  const pending = { id: 'pending-request', data: { type: 'ready' } }, room = { code: '123456' };
  p.pending = pending; p.data.room = room;
  await p.returnHome();
  assert.equal(navigations.length, 0);
  assert.equal(p.pending, pending);
  assert.equal(p.data.room, room);
  assert.match(p.data.error, /未确认请求/);
});
test('个人资料失败保留草稿，重试复用编号；冲突不覆盖其他设备资料', async () => {
  let writes=0; const ids=[];
  const api = {...apiBase,request:async(url,method,body,id)=>{
    if(method!=='POST') return profile;
    ids.push(id); if(++writes===1)throw new Error('network lost'); return {...profile,nickname:body.nickname,version:2};
  }};
  const {p,navigations}=page('profile',api); await p.load(); p.inputName({detail:{value:'晚风'}});
  await p.save(); assert.equal(p.data.nickname,'晚风'); assert.equal(p.data.pendingSave,true); assert.equal(navigations.length,0);
  p.inputName({detail:{value:'不应修改待确认内容'}}); assert.equal(p.data.nickname,'晚风');
  await p.save(); assert.equal(ids[0],ids[1]); assert.equal(p.data.dirty,false); assert.deepEqual(navigations,['back']);
  const conflict=page('profile',{...apiBase,request:async(url,method)=>{if(method==='POST')throw Object.assign(new Error('资料已更新'),{status:409});return profile;}}).p;
  await conflict.load(); conflict.inputName({detail:{value:'改名'}}); await conflict.save();
  assert.equal(conflict.data.conflict,true); assert.equal(conflict.data.nickname,'改名'); assert.equal(conflict.data.pendingSave,false);
});
test('编辑资料取消离开仍保留输入；我的和战绩页可独立刷新和重试', async () => {
  const api={...apiBase,request:async url=>url.endsWith('/stats')?emptyStats:profile};
  const edit=page('profile',api,{wx:{showModal:o=>o.success({confirm:false})}});
  await edit.p.load(); edit.p.inputName({detail:{value:'未保存'}}); await edit.p.back();
  assert.equal(edit.navigations.length,0); assert.equal(edit.p.data.nickname,'未保存');
  const me=page('me',api); await me.p.load(); assert.equal(me.p.data.profile.displayName,'林间'); assert.equal(me.p.data.stats.rateLabel,'—');
  let reads=0; const stats=page('stats',{...apiBase,request:async()=>{if(++reads===1)throw new Error('断线');return emptyStats;}}).p;
  await stats.load(); assert.equal(stats.data.error,'断线'); await stats.load(); assert.equal(stats.data.stats.total,0); assert.equal(stats.data.error,'');
});
test('昵称原位编辑保留空值提示，完成只更新草稿，头像与昵称统一保存且失败重试锁定编辑', async () => {
  const writes=[]; let fail=true;
  const {p}=page('profile',{...apiBase,request:async(url,method,body,id)=>{
    if(method!=='POST') return profile;
    writes.push({body:structuredClone(body),id});
    if(fail) throw new Error('network lost');
    return {...profile,...body,version:2};
  }});
  await p.load(); p.editNickname();
  assert.equal(p.data.editingNickname,true);
  p.keyboardHeightChange({detail:{height:300}}); assert.equal(p.data.keyboardHeight,300);
  p.finishNicknameEdit({detail:{value:'   '}});
  assert.equal(p.data.editingNickname,true); assert.match(p.data.nicknameError,/1–16/);
  await p.save(); assert.equal(writes.length,0);
  p.inputName({detail:{value:'  晚风  '}}); assert.equal(p.data.nicknameError,'');
  p.finishNicknameEdit({detail:{value:'  晚风  '}});
  assert.equal(p.data.nickname,'晚风'); assert.equal(p.data.editingNickname,false);
  assert.equal(p.data.keyboardHeight,0); assert.equal(p.data.dirty,true); assert.equal(writes.length,0);
  const preset=require('../miniprogram/builtin-avatars')[1];
  p.chooseBuiltinAvatar({currentTarget:{dataset:{id:preset.id}}});
  // The input no longer exists in the submitted form after inline editing finishes.
  await p.save({detail:{value:{}}});
  assert.equal(writes[0].body.nickname,'晚风'); assert.equal(writes[0].body.avatar,'builtin:'+preset.id);
  p.editNickname(); assert.equal(p.data.editingNickname,false);
  p.finishNicknameEdit({detail:{value:'不能替换待确认内容'}}); assert.equal(p.data.nickname,'晚风');
  fail=false; await p.save(); assert.deepEqual(writes[1],writes[0]);
});
test('后台资料刷新不打断已进入但尚未输入的昵称编辑，迟到的键盘事件不隐藏保存按钮', async () => {
  const request=deferred();
  const {p}=page('profile',{...apiBase,request:()=>request.promise},{pages:priorMe()});
  const loading=p.onLoad(); p.editNickname();
  request.resolve({...profile,nickname:'远端昵称',version:2}); await loading;
  assert.equal(p.data.editingNickname,true); assert.equal(p.data.nickname,'林间');
  p.finishNicknameEdit({detail:{value:'林间'}});
  assert.equal(p.data.dirty,false);
  p.keyboardHeightChange({detail:{height:300}}); assert.equal(p.data.keyboardHeight,0);
});
test('战绩按阵营展开角色，对局详情与成员独立展开并在分页后保留', async () => {
  const detailedStats = { ...emptyStats, total: 2, wins: 1, losses: 1, winRate: 50,
    byFaction: [{ faction: 'good', label: '好人阵营', total: 2, wins: 1, losses: 1, excluded: 0, winRate: 50 }],
    byRole: [{ faction: 'good', role: '梅林', total: 2, wins: 1, losses: 1, excluded: 0, winRate: 50 }] };
  const stats = page('stats',{...apiBase,request:async()=>detailedStats}).p;
  await stats.load();
  assert.equal(stats.data.stats.byFaction[0].expanded,true);
  stats.toggleFaction({currentTarget:{dataset:{faction:'good'}}});
  assert.equal(stats.data.stats.byFaction[0].expanded,false);
  assert.equal(stats.data.stats.byFaction[0].roles[0].rateLabel,'50%');
  stats.toggleFaction({currentTarget:{dataset:{faction:'good'}}});
  assert.equal(stats.data.stats.byFaction[0].expanded,true);
  assert.equal(stats.data.stats.total,2);

  const record = (id, endedAt) => ({ id, boardName: '经典', capacity: 6, endedAt, winner: 'good', source: 'manual', excludedReason: null,
    name: '林间', seat: 1, role: '梅林', faction: 'good', outcome: 'win', members: [{seat:1,name:'林间'},{seat:2,name:'晚风'}] });
  const reads=[];
  const matches = page('matches',{...apiBase,request:async url => {
    reads.push(url);
    return url.endsWith('offset=0') ? {records:[record('one',1000)],total:2,hasMore:true} : {records:[record('two',500)],total:2,hasMore:false};
  }}).p;
  await matches.load();
  assert.equal(matches.data.records[0].expanded,false);
  assert.equal(matches.data.records[0].membersExpanded,false);
  matches.toggleRecord({currentTarget:{dataset:{id:'one'}}});
  assert.equal(matches.data.records[0].expanded,true);
  assert.equal(matches.data.records[0].membersExpanded,false);
  assert.equal(matches.data.records[0].members[0].isSelf,true);
  matches.toggleMembers({currentTarget:{dataset:{id:'one'}}});
  assert.equal(matches.data.records[0].membersExpanded,true);
  matches.toggleRecord({currentTarget:{dataset:{id:'one'}}});
  assert.equal(matches.data.records[0].expanded,false);
  assert.equal(matches.data.records.length,1);
  assert.equal(reads.length,1);
  await matches.loadMore();
  assert.deepEqual(reads,['/api/me/matches?offset=0','/api/me/matches?offset=1']);
  assert.equal(matches.data.records.length,2);
  assert.equal(matches.data.hasMore,false);
  assert.equal(matches.data.records[0].membersExpanded,true);
  assert.equal(matches.data.records[1].membersExpanded,false);
  matches.toggleRecord({currentTarget:{dataset:{id:'one'}}});
  assert.equal(matches.data.records[0].membersExpanded,true);
  matches.toggleMembers({currentTarget:{dataset:{id:'one'}}});
  assert.equal(matches.data.records[0].membersExpanded,false);
});
test('深色界面的按钮显式控制按压态，展开按钮禁用原生浅色背景与整行淡出', () => {
  const templates=fs.readdirSync(root,{recursive:true}).filter(file=>file.endsWith('.wxml'));
  let disclosures=0;
  for(const file of templates) {
    const source=fs.readFileSync(path.join(root,file),'utf8');
    for(const [tag] of source.matchAll(/<button\b(?:[^>"']|"[^"]*"|'[^']*')*>/g)) {
      assert.match(tag,/hover-class="(?:none|me-pressed|stats-pressed|stats-role-pressed|rank-pressed|rank-row-pressed|badge-pressed|transfer-option-hover|ledger-pressed|room-invite-pressed|room-swipe-pressed|entry-option-pressed|app-dialog-pressed|fb-pressed|host-tool-pressed|party-pressed|qt-pressed)"/,file+': '+tag);
      if(tag.includes('aria-expanded=')) {
        disclosures++;
        assert.match(tag,/hover-class="none"/);
        assert.match(tag,/(?<![\w-])class="disclosure-button /);
      }
    }
  }
  assert.ok(disclosures>=10);
  assert.match(fs.readFileSync(path.join(root,'pages/quick-tour/tour.wxss'),'utf8'),/\.qt-pressed\s*\{\s*opacity:\s*\.75;/);
  const tableStyles=fs.readFileSync(path.join(root,'pages/table/presentation.wxss'),'utf8');
  assert.match(tableStyles,/button\.host-tool-pressed:not\(\[disabled\]\)[^{]*\{\s*background:\s*#3f473f/);
  const feedbackStyles=fs.readFileSync(path.join(root,'pages/feedback/layout.wxss'),'utf8');
  assert.match(feedbackStyles,/\.fb-pressed\s*\{\s*opacity:\s*\.78;/);
  const styles=fs.readFileSync(path.join(root,'app.wxss'),'utf8');
  assert.match(styles,/button\.disclosure-button:not\(\[disabled\]\):active\s*\{\s*opacity:\s*1;/);
  const homeStyles=fs.readFileSync(path.join(root,'pages/home/home.wxss'),'utf8')+fs.readFileSync(path.join(root,'pages/home/room-sheets.wxss'),'utf8');
  assert.match(homeStyles,/\.entry-option-pressed\s*\{\s*opacity:\s*\.78;/);
});
test('新页面模板编译，资料与战绩只出现在个人页面，牌桌无底部导航内容', () => {
  const context = {window:{},global:{},console}; vm.createContext(context);
  const factory=vm.runInContext('(function(global){'+wxmlToJs(root)+'})(global)',context);
  const lobby=JSON.stringify(renderMainPanel(factory,0,{isLobby:true,room:null,memberRooms:[],visibleMemberRooms:[]}));
  assert.doesNotMatch(lobby,/今晚，开一桌|和朋友面对面|总胜率|编辑资料/);
  const me=JSON.stringify(renderMainPanel(factory,1,{profile:{displayName:'林间',initial:'林'},stats:{total:0,wins:0,rateLabel:'—'}}));
  assert.match(me,/编辑资料/); assert.match(me,/对局记录/);
  assert.doesNotMatch(me,/去开一局|还没有有效战绩|逐场查看/);
  const editor=JSON.stringify(factory('pages/profile/profile.wxml')({profile:{},nickname:'林间',avatarPreview:'',initial:'林'}));
  assert.doesNotMatch(editor,/"openType":"chooseAvatar"|bindchooseavatar|avatar-canvas|上传头像/); assert.match(editor,/formType/);
  assert.match(editor,/选择头像/);
  const expandedStats=JSON.stringify(renderStatsShell(factory)({tab:'records',stats:{total:2,wins:1,rateLabel:'50%',excluded:0,byRole:[{role:'梅林',roleKey:'good:梅林',faction:'good',total:2,wins:1,rateLabel:'50%'}],byFaction:[{faction:'good',label:'好人阵营',total:2,wins:1,rateLabel:'50%'}]}}));
  assert.match(expandedStats,/梅林/); assert.match(expandedStats,/角色战绩/);
  const matches=JSON.stringify(renderHistoryShell(factory)({records:[{id:'one',dateLabel:'今天',boardName:'经典',capacity:6,role:'梅林',factionLabel:'好人',outcomeLabel:'胜利',outcome:'win',expanded:true,membersExpanded:true,winner:'good',winnerLabel:'好人',sourceLabel:'房主登记',members:[{seat:1,name:'林间',isSelf:true}]}],total:1,hasMore:false}));
  assert.match(matches,/同桌成员/); assert.match(matches,/林间/);
  const emptyMatches=JSON.stringify(renderHistoryShell(factory)({loading:false,error:'',records:[],total:0}));
  assert.match(emptyMatches,/暂无对局记录/); assert.doesNotMatch(emptyMatches,/去开一局|逐场查看/);
});
test('窗口与顶部导航保持深色，底栏随页面绘制，所有页面都有顶部导航', () => {
  const config = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
  const color = '#101c24';
  assert.equal(config.window.backgroundColor, color);
  assert.equal(config.window.backgroundColorTop, color);
  assert.equal(config.window.backgroundColorBottom, color);
  assert.equal(config.window.navigationBarBackgroundColor, color);
  assert.equal(config.tabBar.backgroundColor, color);
  assert.equal(config.window.navigationStyle, 'custom');
  assert.equal(config.tabBar.custom, true);
  const routes = [...config.pages, ...(config.subPackages || []).flatMap(pkg => pkg.pages.map(route => pkg.root + '/' + route))];
  for (const route of routes) {
    const pageConfig = JSON.parse(fs.readFileSync(path.join(root, route + '.json'), 'utf8'));
    const template = fs.readFileSync(path.join(root, route + '.wxml'), 'utf8');
    if (route === 'pages/shared/shared') { assert.equal(pageConfig.navigationStyle,'default');assert.equal(pageConfig.singlePage.navigationBarFit,'squeezed');continue; }
    assert.equal(pageConfig.usingComponents['app-nav'], '/components/app-nav/app-nav', route);
    if (route.endsWith('/lobby/lobby') || route.endsWith('/me/me')) {
      assert.ok(template.includes('../home/shell.wxml'));
      assert.match(fs.readFileSync(path.join(root, 'pages/home/shell.wxml'), 'utf8'), /<app-nav/);
    } else if (route.endsWith('/table/table')) {
      assert.match(fs.readFileSync(path.join(root, 'pages/table/shared.wxml'), 'utf8'), /<app-nav/);
    } else if (['pages/stats/stats','pages/matches/matches'].includes(route)) {
      assert.match(template, /records\/shell.wxml/);
      assert.match(fs.readFileSync(path.join(root,'pages/records/shell.wxml'),'utf8'), /<app-nav/);
    } else assert.match(template, /<app-nav/);
  }
});

test('一级页面在慢网读取前同步底栏选中态，重复显示不重绘；牌桌不操作底栏', async () => {
  const selections = [];
  const bar = { data: { selected: 0 }, setData(patch) { selections.push(patch.selected); Object.assign(this.data, patch); } };
  const login = deferred();
  const { p: me } = page('me', { ...apiBase, login: () => login.promise, request: async url =>
    url.endsWith('/profile') ? profile : url.endsWith('/stats') ? emptyStats : { records: [] } });
  me.getTabBar = () => bar;
  const refresh = me.onShow();
  assert.deepEqual(selections, [1]);
  assert.equal(me.data.profile, null);
  login.resolve(); await refresh;
  await me.onShow();
  assert.deepEqual(selections, [1]);
  const { p: lobby } = page('lobby', apiBase);
  lobby.getTabBar = () => bar;
  lobby.alive = false;
  lobby.onShow();
  const { p: table } = page('table', apiBase);
  table.getTabBar = () => { throw new Error('牌桌不应访问底栏'); };
  table.alive = false;
  table.onShow();
  assert.deepEqual(selections, [1, 0]);
});

test('个人入口使用原生导航与即时轻按态，不触发默认白色按钮背景', () => {
  const context = {window:{},global:{},console}; vm.createContext(context);
  const factory = vm.runInContext('(function(global){'+wxmlToJs(root)+'})(global)',context);
  const tree = renderMainPanel(factory,1,{profile:{displayName:'林间'},error:'断线'});
  const nodes = n => typeof n === 'object' ? [n,...(n.children || []).flatMap(nodes)] : [];
  const links = nodes(tree).filter(n => n.tag === 'wx-navigator');
  assert.deepEqual(links.map(n => n.attr.url), [
    '/pages/profile/profile', '/pages/personality/personality',
    '/pages/stats/stats', '/pages/stats/stats', '/pages/scores/scores', '/pages/scores/scores',
    '/pages/matches/matches', '/pages/stats/stats?tab=fun',
    ...['badges','leaderboard','monthly','data-management','help','feedback'].map(name => `/pages/${name}/${name}`),
  ]);
  assert.equal(nodes(tree).find(n => n.attr?.class === 'me-results-detail').attr.url, '/pages/stats/stats');
  assert.equal(nodes(tree).find(n => n.attr?.class === 'me-score-detail').attr.url, '/pages/scores/scores');
  const points = nodes(tree).find(n => n.attr?.class === 'me-points');
  assert.deepEqual(Array.from(points.children).filter(n => n.tag === 'wx-navigator').map(n => n.attr.url), ['/pages/scores/scores']);
  assert.ok(links.every(n => !nodes(n).slice(1).some(child => child.tag === 'wx-navigator')));
  for (const node of nodes(tree).filter(n => ['wx-navigator','wx-button'].includes(n.tag))) {
    assert.equal(node.attr.hoverClass,String(node.attr.class || '').includes('disclosure-button') ? 'none' : 'me-pressed');
    assert.equal(node.attr.hoverStartTime,0);
    assert.equal(node.attr.hoverStayTime,70);
  }
  assert.ok(links.every(n => n.attr.openType === 'navigate' && !n.attr.bindtap));
});

const previewProfile = { ...profile, displayName:'林间',initial:'林',avatarUrl:'' };
const previewStats = { ...emptyStats, rateLabel:'—' };
const priorMe = (extra = {}) => [{route:'pages/me/me',data:{profile:previewProfile,stats:previewStats},...extra},{}];
function deferred() { let resolve, reject; const promise=new Promise((yes,no)=>{resolve=yes;reject=no;}); return {promise,resolve,reject}; }

function rankResult(metric='games', extra={}) {
  return {metric,period:'all',threshold:1,eligibleCount:1,maxRows:100,updatedAt:1,version:'one',hasMore:false,nextOffset:null,
    rows:[{publicId:'player',nickname:'甲',avatarUrl:null,rank:1,total:20,wins:12,losses:8,winRate:60,isSelf:true}],
    me:{rank:1,status:'ranked',total:20,wins:12,losses:8,winRate:60,remaining:0},...extra};
}
test('小程序排行榜头像复用战绩卡，显示最新公开资料，失败可重试且支持头像占位', async () => {
  let fail=true;const urls=[];
  const {p}=page('leaderboard',{...apiBase,request:async url=>{
    urls.push(url);
    if(!url.endsWith('/stats'))return rankResult();
    if(fail)throw Error('读取失败');
    return {player:{id:'player',name:'新昵称',avatarUrl:'/assets/avatar.svg'},status:'available',stats:{total:40,wins:25,winRate:62.5,scoreTotal:80,byFaction:[]}};
  }});
  await p.onShow();p.data.mineExpanded=true;
  await p.openRankPlayerCard({currentTarget:{dataset:{id:'player'}}});
  assert.equal(p.data.mineExpanded,false);assert.equal(p.data.playerCardError,'读取失败');
  fail=false;await p.retryPlayerCard();
  assert.equal(urls.at(-1),'/api/leaderboard/players/player/stats');
  assert.equal(p.data.playerCard.scope,'leaderboard');assert.equal(p.data.playerCard.name,'新昵称');
  assert.equal(p.data.playerCard.avatarUrl,'https://test.invalid/assets/avatar.svg');
  assert.equal(p.data.playerCardStats.rateLabel,'62.5%');assert.equal(p.data.playerCardStats.total,40);
  p.data.board.rows[0].avatarUrl='/old.svg';
  p.rankAvatarError({currentTarget:{dataset:{id:'player',url:'/old.svg'}}});
  assert.equal(p.data.board.rows[0].avatarFailed,true);
  await p.openRankPlayerCard({currentTarget:{dataset:{id:'player'}}});
  assert.equal(p.data.playerCardStats.total,40);
});
test('小程序排行榜关闭、隐藏、卸载或切换筛选后忽略旧卡片响应，快速换人不串数据', async () => {
  for(const leave of ['closePlayerCard','onHide','onUnload','filter']) {
    const pending=deferred();
    const {p}=page('leaderboard',{...apiBase,request:url=>url.endsWith('/stats')?pending.promise:Promise.resolve(rankResult())});
    await p.onShow();const opening=p.openRankPlayerCard({currentTarget:{dataset:{id:'player'}}});
    if(leave==='filter')await p.load(false,{period:'month'});else p[leave]();
    pending.resolve({player:{id:'player',name:'旧昵称'},status:'available',stats:{total:0,wins:0,winRate:null,scoreTotal:0,byFaction:[]}});
    await opening;assert.equal(p.data.playerCard,null,leave);assert.equal(p.data.playerCardStats,null,leave);
  }
  const calls=[];
  const {p}=page('leaderboard',{...apiBase,request:()=>{const pending=deferred();calls.push(pending);return pending.promise;}});
  p.data.loading=false;p.data.board={rows:[{publicId:'a',nickname:'甲'},{publicId:'b',nickname:'乙'}]};
  const first=p.openRankPlayerCard({currentTarget:{dataset:{id:'a'}}});
  const second=p.openRankPlayerCard({currentTarget:{dataset:{id:'b'}}});
  calls[1].resolve({player:{id:'b',name:'乙'},status:'available',stats:{total:0,wins:0,winRate:null,scoreTotal:0,byFaction:[]}});await second;
  calls[0].reject(Error('旧请求失败'));await first;
  assert.equal(p.data.playerCard.id,'b');assert.equal(p.data.playerCardError,'');assert.equal(p.data.playerCardStats.rateLabel,'—');
});
test('新小程序连接旧服务时自动显示局数榜，周期和胜率可用，升级后恢复积分入口', async () => {
  const urls=[];let upgraded=false;
  const {p}=page('leaderboard',{...apiBase,request:async url=>{
    urls.push(url);
    const params=new URL('https://test.invalid'+url).searchParams,metric=params.get('metric');
    if(metric==='points' && !upgraded)throw Object.assign(new Error('排行榜参数无效，请刷新后重试'),{status:400});
    return rankResult(metric,{period:params.get('period'),...(upgraded?{availableMetrics:['points','games','overall','good','evil']}:{})});
  }});
  await p.onShow();
  assert.deepEqual(urls,['/api/leaderboard?metric=points&period=month','/api/leaderboard?metric=games&period=month']);
  assert.equal(p.data.metric,'games');assert.equal(p.data.board.metric,'games');assert.equal(p.data.error,'');
  assert.equal(p.data.pointsAvailable,false);assert.match(p.data.notice,/尚未开放积分榜/);
  await p.chooseMetric({currentTarget:{dataset:{id:'points'}}});assert.equal(urls.length,2);
  await p.choosePeriod({currentTarget:{dataset:{id:'month'}}});
  assert.equal(urls.at(-1),'/api/leaderboard?metric=games&period=month');
  await p.chooseGroup({currentTarget:{dataset:{id:'overall'}}});assert.equal(p.data.board.metric,'overall');
  upgraded=true;await p.onShow();assert.equal(p.data.pointsAvailable,true);assert.equal(p.data.notice,'');
  await p.chooseMetric({currentTarget:{dataset:{id:'points'}}});assert.equal(p.data.board.metric,'points');
  assert.equal(urls.at(-1),'/api/leaderboard?metric=points&period=month');
});
test('过期积分请求的参数错误不会覆盖新选择，权限和普通请求错误不降级',async()=>{
  const pending=deferred(),urls=[];
  const {p}=page('leaderboard',{...apiBase,request:url=>{
    urls.push(url);return urls.length===1?pending.promise:Promise.resolve(rankResult('good'));
  }});
  const initial=p.onShow();await new Promise(resolve=>setImmediate(resolve));
  await p.chooseMetric({currentTarget:{dataset:{id:'good'}}});
  pending.reject(Object.assign(new Error('排行榜参数无效，请刷新后重试'),{status:400}));await initial;
  assert.equal(urls.length,2);assert.equal(p.data.board.metric,'good');assert.equal(p.data.pointsAvailable,true);
  for(const [status,message] of [[401,'请重新登录'],[403,'禁止访问'],[500,'暂时无法处理'],[400,'其他输入错误']]) {
    let reads=0;
    const failed=page('leaderboard',{...apiBase,request:async()=>{reads++;throw Object.assign(new Error(message),{status});}}).p;
    await failed.onShow();assert.equal(reads,1);assert.equal(failed.data.error,message);assert.equal(failed.data.pointsAvailable,true);
  }
});
test('积分榜分页遇到旧服务后从局数榜第一页重新加载，不混合两种榜单记录',async()=>{
  const urls=[];
  const {p}=page('leaderboard',{...apiBase,request:async url=>{
    urls.push(url);
    if(url.includes('offset='))throw Object.assign(new Error('排行榜参数无效，请刷新后重试'),{status:400});
    return rankResult(url.includes('metric=points')?'points':'games',{hasMore:urls.length===1,nextOffset:20,version:'old'});
  }});
  await p.onShow();await p.loadMore();
  assert.equal(urls.at(-1),'/api/leaderboard?metric=games&period=month');
  assert.equal(p.data.board.metric,'games');assert.equal(p.data.board.rows.length,1);assert.equal(p.data.error,'');
});
test('小程序切换周期保留榜单和底栏，完成后一次更新，失败可重试目标周期', async () => {
  const requests=[];
  const {p}=page('leaderboard',{...apiBase,request:url=>{
    const pending=deferred();requests.push({url,...pending});return pending.promise;
  }});
  const context={window:{},global:{},console};vm.createContext(context);
  const factory=vm.runInContext('(function(global){'+wxmlToJs(root)+'})(global)',context);
  const render=()=>JSON.stringify(factory('pages/leaderboard/leaderboard.wxml')(p.data));
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  const first=p.onShow();await tick();
  assert.match(render(),/loading-placeholder/);
  requests[0].resolve(rankResult());await first;
  const board=p.data.board,frames=[];
  const setData=p.setData;
  p.setData=function(patch){setData.call(this,patch);frames.push({...this.data});};
  const change=p.choosePeriod({currentTarget:{dataset:{id:'month'}}});await tick();
  assert.equal(p.data.period,'month');assert.equal(p.data.board,board);
  assert.match(render(),/rank-list/);assert.match(render(),/rank-mine/);assert.doesNotMatch(render(),/"class":"status"/);
  assert.match(render(),/rank-share-status.*正在读取榜单/);
  await p.choosePeriod({currentTarget:{dataset:{id:'month'}}});assert.equal(requests.length,2);
  requests[1].resolve(rankResult('games',{period:'month',rows:[]}));await change;
  assert.equal(frames.length,2);assert.ok(frames.every(frame=>frame.board));
  assert.equal(p.data.board.period,'month');assert.equal(p.data.loading,false);assert.match(render(),/暂无公开排名/);
  const failed=p.choosePeriod({currentTarget:{dataset:{id:'all'}}});await tick();
  requests[2].reject(new Error('网络中断'));await failed;
  assert.equal(p.data.period,'month');assert.equal(p.data.board.period,'month');
  const retry=p.retry();await tick();assert.match(requests[3].url,/period=all/);
  requests[3].resolve(rankResult());await retry;
  assert.equal(p.data.period,'all');assert.equal(p.data.error,'');
});
test('小程序排行榜快速切换忽略旧响应，分页过期自动刷新，普通错误保留已加载数据', async () => {
  const old=deferred();let reads=0;
  const {p}=page('leaderboard',{...apiBase,request:async url=>{
    reads++;if(reads===1)return old.promise;
    return rankResult('good');
  }});
  const first=p.onShow();await Promise.resolve();
  await p.chooseMetric({currentTarget:{dataset:{id:'good'}}});
  old.resolve(rankResult());await first;
  assert.equal(p.data.board.metric,'good');assert.equal(p.data.board.rows[0].value,'60.0');
  let step=0;const urls=[];
  const paged=page('leaderboard',{...apiBase,request:async url=>{
    urls.push(url);step++;
    if(step===2)throw Object.assign(new Error('榜单已更新'),{status:409});
    if(step===4)throw new Error('网络中断');
    return rankResult('games',{hasMore:step===1,nextOffset:20,version:step===1?'old':'new'});
  }}).p;
  await paged.onShow();await paged.loadMore();
  assert.equal(urls[1],'/api/leaderboard?metric=games&period=all&offset=20&version=old');
  assert.equal(paged.data.board.rows.length,1);assert.equal(paged.data.board.version,'new');assert.match(paged.data.notice,/重新加载/);
  await paged.load();assert.equal(paged.data.error,'网络中断');assert.equal(paged.data.board.rows.length,1);
  await paged.retry();assert.equal(paged.data.error,'');
  p.onUnload();assert.equal(p.alive,false);
});
test('排行榜底栏可开关公开展示，失败重试同一请求，游客不提交', async () => {
  let visible=false;const writes=[];
  const {p}=page('leaderboard',{...apiBase,request:async(url,method,body,id)=>{
    if(method==='POST') {
      writes.push({url,body,id});if(writes.length===1)throw Error('断线');
      visible=body.leaderboardVisible;return {leaderboardVisible:visible};
    }
    return rankResult('games',{me:{...rankResult().me,status:visible?'ranked':'hidden',rank:visible?1:null}});
  }});
  await p.load();assert.equal(p.data.visible,false);
  await p.changeVisibility({detail:{value:true}});assert.equal(p.data.visible,false);assert.equal(p.data.visibilityError,'断线');
  await p.retryVisibility();assert.deepEqual(writes[0],writes[1]);assert.equal(p.data.visible,true);
  await p.changeVisibility({detail:{value:false}});assert.equal(p.data.visible,false);assert.equal(p.data.board.me.status,'hidden');
  assert.equal(writes[2].url,'/api/me/leaderboard-visibility');
  p.data.board.me.status='unsupported';await p.changeVisibility({detail:{value:true}});assert.equal(writes.length,3);
});
test('小程序排行榜保留空榜、错误、样本量与参与入口，规则按需展示', () => {
  const context={window:{},global:{},console};vm.createContext(context);
  const factory=vm.runInContext('(function(global){'+wxmlToJs(root)+'})(global)',context);
  const rank=page('leaderboard',apiBase).p;
  const render=data=>JSON.stringify(factory('pages/leaderboard/leaderboard.wxml')({...rank.data,loading:false,...data}));
  const board={...rankResult(),metricLabel:'局数',me:{...rankResult().me,status:'hidden',rank:null,statusLabel:''},rows:[]};
  const tree=render({board,error:'请求失败',mineExpanded:true});
  assert.match(tree,/在排行榜公开展示/);assert.match(tree,/暂无公开排名/);assert.match(tree,/请求失败/);assert.doesNotMatch(tree,/同桌相聚|仅展示|仅微信|满10局|满20局|尚未开启|更新于/);
  const template=fs.readFileSync(path.join(root,'pages/leaderboard/leaderboard.wxml'),'utf8');
  assert.match(template,/aria-pressed/);assert.match(template,/item.secondaryLabel/);
  const footer=template.slice(template.indexOf('<view class="rank-mine"'));
  assert.match(footer,/我的排名/);assert.match(footer,/board.valueHeading/);assert.match(footer,/board.me.rank/);
  assert.doesNotMatch(footer,/board.me.wins|board.me.total/);
  assert.match(tree,/未上榜/);
});

test('资料页在网络返回前展示已有资料，后台刷新不覆盖刚输入的草稿', async () => {
  const request = deferred();
  const {p}=page('profile',{...apiBase,request:()=>request.promise},{pages:priorMe()});
  const loading=p.onLoad();
  assert.equal(p.data.nickname,'林间'); assert.equal(p.data.profile.displayName,'林间');
  p.inputName({detail:{value:'正在编辑'}});
  request.resolve({...profile,nickname:'远端更新',version:2}); await loading;
  assert.equal(p.data.nickname,'正在编辑'); assert.equal(p.data.dirty,true);
  assert.equal(p.original.version,1); // Save keeps its optimistic-concurrency version.
  assert.equal(p.data.loading,false);
  await p.reload();
  assert.equal(p.data.nickname,'远端更新'); assert.equal(p.data.dirty,false);
  assert.equal(p.original.version,2);
});

test('预览只来自直接上级的我的页，直接进入仍正常请求最新资料', async () => {
  const request=deferred();
  const {p}=page('profile',{...apiBase,request:()=>request.promise},{pages:[{route:'pages/table/table',data:{profile:previewProfile}},{}]});
  const loading=p.onLoad(); assert.equal(p.data.profile,null);
  request.resolve({...profile,nickname:'最新'}); await loading;
  assert.equal(p.data.nickname,'最新');
});

test('战绩即时显示预览，单阵营默认展开，刷新保留用户收起且不修改上级数据', async () => {
  const request=deferred();
  const stats={...previewStats,total:1,byFaction:[{faction:'good',total:1,expanded:false,roles:[]}]};
  const pages=priorMe();pages[0].data.stats=stats;
  const {p}=page('stats',{...apiBase,request:()=>request.promise},{pages});
  const loading=p.onLoad(); assert.equal(p.data.stats.total,1);
  p.toggleFaction({currentTarget:{dataset:{faction:'good'}}});
  assert.equal(stats.byFaction[0].expanded,false);
  request.resolve({...emptyStats,total:2,byFaction:[{faction:'good',total:2,winRate:50}]}); await loading;
  assert.equal(p.data.stats.total,2);assert.equal(p.data.stats.byFaction[0].expanded,false);
});

test('预取对局记录不阻塞我的页面，过期预取结果和失败均不覆盖当前状态', async () => {
  const first=deferred(),second=deferred();let reads=0;
  const {p}=page('me',{...apiBase,request:async url=>url.includes('/matches')?(++reads===1?first.promise:second.promise):url.endsWith('/stats')?emptyStats:profile});
  await p.load(); assert.equal(p.data.loading,false); assert.equal(p.matchesPreview,null);
  await p.load();
  first.resolve({records:[],total:9,hasMore:false}); await new Promise(resolve=>setImmediate(resolve));
  assert.equal(p.matchesPreview,null);
  second.reject(new Error('预取断线')); await new Promise(resolve=>setImmediate(resolve));
  assert.equal(p.data.error,''); assert.equal(p.data.profile.displayName,'林间');
});

test('切回我的页即时保留内容，相同资料刷新不重新绑定头像和战绩', async () => {
  let delayed = false;
  const profileRead = deferred(), statsRead = deferred();
  const {p} = page('me', { ...apiBase, request: async url => {
    if (url.includes('/matches')) return { records: [], total: 0, hasMore: false };
    if (url.endsWith('/profile')) return delayed ? profileRead.promise : structuredClone(profile);
    return delayed ? statsRead.promise : structuredClone(emptyStats);
  } });
  await p.onShow();
  const previousProfile = p.data.profile, previousStats = p.data.stats;
  const patches = [], setData = p.setData;
  p.setData = function(patch) { patches.push(patch); setData.call(this, patch); };
  delayed = true;
  const refresh = p.onShow();
  assert.equal(p.data.profile, previousProfile);
  assert.equal(p.data.stats, previousStats);
  const context = { window: {}, global: {} }; vm.createContext(context);
  const factory = vm.runInContext('(function(global){' + wxmlToJs(root) + '})(global)', context);
  const rendered = JSON.stringify(renderMainPanel(factory,1,p.data));
  assert.match(rendered, /林间/);
  assert.doesNotMatch(rendered, /正在读取个人资料/);
  profileRead.resolve(structuredClone(profile)); statsRead.resolve(structuredClone(emptyStats));
  await refresh;
  assert.equal(p.data.loading, false);
  assert.equal(p.data.profile, previousProfile);
  assert.equal(p.data.stats, previousStats);
  assert.ok(patches.every(patch => !('profile' in patch) && !('stats' in patch)));
});

test('我的页后台刷新仍应用新资料，快速切换时迟到响应不覆盖新结果', async () => {
  const oldProfile = deferred(), oldStats = deferred();
  let profileReads = 0, statsReads = 0;
  const latest = { ...profile, nickname: '晚风', avatarUrl: '/api/avatars/new', version: 2 };
  const {p} = page('me', { ...apiBase, request: async url => {
    if (url.includes('/matches')) return { records: [], total: 0, hasMore: false };
    if (url.endsWith('/profile')) return ++profileReads === 1 ? oldProfile.promise : latest;
    return ++statsReads === 1 ? oldStats.promise : { ...emptyStats, total: 2, wins: 1, losses: 1, winRate: 50 };
  } });
  const first = p.onShow();
  await new Promise(resolve => setImmediate(resolve));
  await p.onShow();
  assert.equal(p.data.profile.displayName, '晚风');
  assert.equal(p.data.profile.avatarUrl, 'https://test.invalid/api/avatars/new');
  assert.equal(p.data.stats.rateLabel, '50%');
  oldProfile.resolve(profile); oldStats.resolve(emptyStats); await first;
  assert.equal(p.data.profile.displayName, '晚风');
  assert.equal(p.data.stats.total, 2);
  assert.equal(p.data.loading, false);
});

test('我的页资料先返回即可使用，战绩占位保留入口布局且失败不清空资料', async () => {
  const statsRead = deferred();
  const { p } = page('me', { ...apiBase, request: async url => {
    if (url.includes('/matches')) return { records: [], total: 0, hasMore: false };
    return url.endsWith('/profile') ? profile : statsRead.promise;
  } });
  const loading = p.load();
  await new Promise(setImmediate);
  assert.equal(p.data.profile.displayName, '林间');
  assert.equal(p.data.stats, null);
  const context = { window: {}, global: {} }; vm.createContext(context);
  const factory = vm.runInContext('(function(global){' + wxmlToJs(root) + '})(global)', context);
  const rendered = JSON.stringify(renderMainPanel(factory,1,p.data));
  assert.match(rendered, /me-stats-panel/);
  assert.match(rendered, /对局记录/);
  assert.doesNotMatch(rendered, /正在读取个人资料/);
  statsRead.reject(new Error('战绩暂不可用'));
  await loading;
  assert.equal(p.data.profile.displayName, '林间');
  assert.equal(p.data.error, '战绩暂不可用');
  assert.equal(p.data.loading, false);
});

test('大厅刷新保留空状态与表单，不插入页面加载文字，重复刷新只发送一次', async () => {
  const roomsRead = deferred(); let reads = 0;
  const { p } = page('lobby', { ...apiBase, request: async url => {
    if (url.endsWith('/profile')) return profile;
    reads++; return roomsRead.promise;
  } });
  p.data.loading = false;
  const refreshing = p.refreshRooms();
  await new Promise(setImmediate);
  await p.refreshRooms();
  assert.equal(reads, 1);
  assert.equal(p.data.loading, false);
  const context = { window: {}, global: {} }; vm.createContext(context);
  const factory = vm.runInContext('(function(global){' + wxmlToJs(root) + '})(global)', context);
  const rendered = JSON.stringify(renderMainPanel(factory,0,p.data));
  assert.match(rendered, /还没有牌桌/);
  assert.match(rendered, /正在刷新牌桌/);
  assert.doesNotMatch(rendered, /正在连接牌桌/);
  roomsRead.resolve({ rooms: [] }); await refreshing;
  assert.equal(p.data.roomsRefreshing, false);
});
test('切回对局时相同列表与表单不提交视图更新，实际变化仍正常显示', async () => {
  let currentProfile = profile, rooms = [];
  const { p } = page('lobby', { ...apiBase, request: async url => url.endsWith('/profile') ? currentProfile : { rooms, hasRooms: true } });
  await p.refreshLobby(); p.data.loading = false;
  assert.equal(p.data.tourAvailable, true);
  const patches = [], previousRooms = p.data.memberRooms, setData = p.setData;
  p.setData = function(patch) { patches.push(patch); setData.call(this, patch); };
  p.onShow(); await new Promise(setImmediate);
  assert.equal(patches.length, 0);
  assert.equal(p.data.memberRooms, previousRooms);
  currentProfile = { ...profile, nickname: '晚风', version: 2 };
  rooms = [{ code: '123456', status: 'lobby', seat: 2, capacity: 6, players: 2 }];
  p.onShow(); await new Promise(setImmediate);
  assert.equal(p.data.name, '晚风');
  assert.equal(p.data.tourAvailable, false);
  assert.equal(p.data.memberRooms[0].code, '123456');
  assert.equal(p.data.memberRooms[0].seat, 2);
  assert.ok(patches.some(patch => 'memberRooms' in patch));
});
test('快速切回大厅时旧房间列表响应不覆盖新的列表', async () => {
  const oldRooms = deferred(); let reads = 0;
  const { p } = page('lobby', { ...apiBase, request: async () => ++reads === 1 ? oldRooms.promise : { rooms: [{ code: '234567', status: 'lobby', capacity: 6, players: 2 }] } });
  const old = p.loadRooms(); await p.loadRooms();
  oldRooms.resolve({ rooms: [{ code: '123456', status: 'lobby', capacity: 6, players: 1 }] });
  await old;
  assert.equal(p.data.memberRooms[0].code, '234567');
});

test('预取记录立即可见，首屏刷新失败后重试首屏，不误用加载更多', async () => {
  const record={id:'one',endedAt:1000,seat:1,role:'梅林',faction:'good',outcome:'win',members:[{seat:1,name:'林间'}]};
  const result={records:[record],total:1,hasMore:false};
  const reads=[],request=deferred();
  const {p}=page('matches',{...apiBase,request:url=>{reads.push(url);return reads.length===1?request.promise:Promise.resolve(result);}},{pages:priorMe({matchesPreview:result})});
  const loading=p.onLoad();assert.equal(p.data.loaded,true);assert.equal(p.data.records[0].id,'one');
  p.toggleRecord({currentTarget:{dataset:{id:'one'}}});
  p.toggleMembers({currentTarget:{dataset:{id:'one'}}});
  request.reject(new Error('刷新失败'));await loading;
  assert.equal(p.data.records[0].expanded,true);
  await p.retry();
  assert.deepEqual(reads,['/api/me/matches?offset=0','/api/me/matches?offset=0']);
  assert.equal(p.data.error,'');assert.equal(p.data.records[0].expanded,true);
  assert.equal(p.data.records[0].membersExpanded,true);
});

test('计分表单接受服务端结束原因，提交实际目标；分值与加分标签由服务端明细展示', async () => {
  const {p}=page('table',apiBase);
  p.data.room={canUseTools:true,stage:'score-stage',players:[{seat:1,name:'甲'},{seat:2,name:'乙'}],winnerOptions:[{value:'good',label:'好人胜'}],scoreSettlement:[{id:'remote-reason',label:'服务端新结算选项',requiresTarget:true}]};
  let submission;
  p.cmd=(type,body)=>submission={type,body};
  p.finishTools();p.pickScoreReason({currentTarget:{dataset:{id:'remote-reason'}}});
  await p.saveResult();assert.equal(submission,undefined);
  p.nextResult();p.pickScoreTarget({currentTarget:{dataset:{seat:2}}});p.nextResult();await p.saveResult();
  assert.equal(submission.type,'finishTools');assert.equal(submission.body.scoreReason,'remote-reason');assert.equal(submission.body.scoreTarget,2);assert.ok(!Object.hasOwn(submission.body,'winner'));
  const presented=require('../miniprogram/profile').presentMatches([{id:'x',endedAt:1,members:[],score:{status:'scored',total:9,breakdown:[{id:'future-award',label:'服务端新增奖励',points:9}]}}]);
  const context={window:{},global:{}};vm.createContext(context);
  const factory=vm.runInContext('(function(global){'+wxmlToJs(root)+'})(global)',context);
  const rendered=JSON.stringify(renderHistoryShell(factory)({records:presented.map(row=>({...row,expanded:true})),total:1}));
  assert.match(rendered,/服务端新增奖励/);assert.match(rendered,/9 分/);
});
test('不计积分的骑士登记要求实际带刀人和目标，自选目标会清空，提交独立趣味事实',async()=>{
  const {p}=page('table',apiBase);let submission;
  p.data.room={canUseTools:true,stage:'fun-stage',knights:{},players:[{seat:1,name:'甲'},{seat:2,name:'乙'}],winnerOptions:[],scoreSettlement:[],funSettlement:[{id:'early_assassination',requiresTarget:true},{id:'quest_fail',winner:'evil'}]};
  p.cmd=(type,body)=>submission={type,body};
  const choose=(handler,dataset)=>p[handler]({currentTarget:{dataset}});
  p.finishTools();choose('pickScoreReason',{id:'early_assassination'});choose('pickScoreTarget',{seat:2});await p.saveResult();assert.equal(submission,undefined);
  choose('pickFunActor',{seat:2});assert.equal(p.data.resultTarget,null);await p.saveResult();assert.equal(submission,undefined);
  choose('pickScoreTarget',{seat:1});p.nextResult();p.nextResult();p.nextResult();await p.saveResult();assert.equal(submission.body.funReason,'early_assassination');assert.equal(submission.body.funTarget,1);assert.equal(submission.body.funActor,2);assert.ok(!Object.hasOwn(submission.body,'scoreReason'));
});
test('小程序趣味战绩保留未知而非零，指标回查与分页持续保留玩法和出刀角色',async()=>{
  const aggregate=require('../server/fun').aggregate;
  const fun=aggregate([{match_id:'old',mode:'knights',metric:'knife_enemy',role:'gareth',role_label:'加雷斯',status:'unknown',count:0,opportunities:0}]);
  const stats=page('stats',{...apiBase,request:async()=>({...emptyStats,fun})}).p;await stats.onLoad({tab:'fun'});
  const knife = stats.data.stats.fun.tiles.find(tile => tile.id === 'knife_enemy');
  assert.equal(stats.data.tab,'fun');assert.equal(knife.valueLabel,'—');assert.equal(knife.roles[0].countLabel,'—');
  const urls=[];const {p}=page('matches',{...apiBase,request:async url=>{urls.push(url);return {records:[{id:String(urls.length),endedAt:1,members:[]}],total:2,hasMore:urls.length===1};}},{pages:[{route:'pages/me/me',matchesPreview:{records:[{id:'unfiltered',members:[]}],total:1}},{}]});
  await p.onLoad({fun:'knife_enemy',mode:'knights',role:'gareth'});await p.loadMore();
  assert.deepEqual(urls,['/api/me/matches?offset=0&fun=knife_enemy&mode=knights&role=gareth','/api/me/matches?offset=1&fun=knife_enemy&mode=knights&role=gareth']);
  await p.clearFunFilter();assert.equal(urls.at(-1),'/api/me/matches?offset=0');
});
test('小程序趣味榜汇总全部身份，保留比例与样本门槛，迟到响应隔离，旧服务回退独立于积分',async()=>{
  const defs=require('../server/fun').publicMetrics();let resolveOld;const urls=[];
  const result=(metric='fun_kill_enemy')=>rankResult(metric,{fun:true,mode:'all',sort:'rate',role:null,unit:'%',metricLabel:'刀中敌方率',threshold:10,availableMetrics:['points','games','overall','good','evil'],availableFunMetrics:defs,roleOptions:[{id:'gareth',label:'加雷斯'}],rows:[],me:{count:3,opportunities:4,knownGames:4,rate:75,status:'not_enough',rank:null,remaining:6}});
  const {p}=page('leaderboard',{...apiBase,request:async url=>{urls.push(url);if(urls.length===1)return new Promise(resolve=>resolveOld=resolve);const metric=new URL('http://test'+url).searchParams.get('metric');return {...result(metric),...(metric==='fun_defense_ally'?{role:null,roleOptions:[]}: {})};}});
  const old=p.load(false,{metric:'fun_merlin_evade'});await new Promise(resolve=>setImmediate(resolve));
  p.data.funRole='gareth'; // A stale selection must not narrow the new all-role leaderboard.
  await p.load(false,{metric:'fun_kill_enemy',funSort:'rate'});resolveOld(result('fun_merlin_evade'));await old;
  assert.match(urls[1],/mode=all&sort=rate$/);assert.doesNotMatch(urls[1],/[?&]role=/);assert.equal(p.data.board.metric,'fun_kill_enemy');assert.match(p.data.board.me.statusLabel,/还差 6 次机会/);
  assert.equal(p.data.funOptions.length,defs.filter(m=>m.key!=='fun_final_hit').length);assert.ok(p.data.funOptions.some(m=>m.key==='fun_defense_ally'));assert.ok(!p.data.funOptions.some(m=>m.key==='fun_final_hit'));
  p.toggleMetrics();assert.equal(p.data.metricsExpanded,true);
  await p.chooseFunMetric({currentTarget:{dataset:{id:'fun_defense_ally'}}});assert.match(urls.at(-1),/metric=fun_defense_ally.*mode=all&sort=rate$/);
  assert.equal(p.data.metric,'fun_defense_ally');assert.equal(p.data.board.role,null);assert.equal(p.data.metricsExpanded,false);
  p.toggleMetrics();const reads=urls.length;
  await p.chooseFunMetric({currentTarget:{dataset:{id:'fun_defense_ally'}}});assert.equal(p.data.metricsExpanded,false);assert.equal(urls.length,reads);
  for (const key of ['fun_percival_bust','fun_merlin_hit','fun_assassin_miss','fun_kill_ally','fun_defense_enemy']) {
    await p.chooseFunMetric({currentTarget:{dataset:{id:key}}});
    assert.match(urls.at(-1),new RegExp('metric='+key+'.*mode=all&sort=rate$'));
    assert.equal(p.data.board.metric,key);assert.equal(p.data.board.rateLabel,'发生率');
    assert.equal(p.data.metricsExpanded,false);
  }
  const fallback=page('leaderboard',{...apiBase,request:async url=>{if(url.includes('metric=fun_'))throw Object.assign(Error('排行榜参数无效'),{status:400});return rankResult('games',{availableMetrics:['points','games']});}}).p;
  await fallback.load(false,{metric:'fun_merlin_evade'});assert.equal(fallback.data.metric,'games');assert.equal(fallback.data.pointsAvailable,true);assert.equal(fallback.data.funAvailable,false);assert.match(fallback.data.notice,/趣味榜/);
});
test('旧计分对局入口不复用全部对局预取，过滤与后续分页持续使用计分局口径',async()=>{
  const urls=[];
  const {p}=page('matches',{...apiBase,request:async url=>{urls.push(url);return {records:[{id:String(urls.length),endedAt:1,members:[],score:{status:'scored',total:0,breakdown:[]}}],total:2,hasMore:urls.length===1};}},{pages:[{route:'pages/me/me',matchesPreview:{records:[{id:'unscored',endedAt:1,members:[]}],total:1}},{}]});
  await p.onLoad({scored:'1'});assert.equal(p.data.records[0].scoreLabel,'+0 分');
  await p.loadMore();assert.deepEqual(urls,['/api/me/matches?offset=0&scored=1','/api/me/matches?offset=1&scored=1']);
});

test('小程序分步结算取消终确认保留摘要，改原因清除旧目标，阶段变化阻止提交', async () => {
  const {p}=page('table',apiBase); const writes=[];
  p.cmd=(type,body)=>writes.push({type,body});
  p.data.room={code:'123456',stage:'flow',canUseTools:true,knights:{},scoreSettlement:[{id:'knife',label:'提前盘刀',requiresTarget:true},{id:'fail',label:'三次任务失败'}],funSettlement:[],players:[{seat:1,name:'甲'},{seat:2,name:'乙'},{seat:3,name:'出局',alive:false}],winnerOptions:[{value:'good',label:'好人胜'}]};
  const choose=(handler,dataset)=>p[handler]({currentTarget:{dataset}});
  p.finishTools();p.nextResult();assert.equal(p.data.resultStep,'reason');
  choose('pickScoreReason',{id:'knife'});p.nextResult();assert.equal(p.data.resultStep,'actor');
  choose('pickFunActor',{seat:3});p.nextResult();assert.equal(p.data.resultActor,null);assert.equal(p.data.resultStep,'actor');
  choose('pickFunActor',{seat:1});p.nextResult();choose('pickScoreTarget',{seat:1});assert.equal(p.data.resultTarget,null);
  choose('pickScoreTarget',{seat:2});p.nextResult();assert.equal(p.data.resultStep,'review');
  p.confirm=async()=>false;await p.saveResult();assert.equal(writes.length,0);assert.equal(p.data.resultDialog,true);assert.match(p.data.resultSummary[1].value,/1号/);
  p.backResult();p.backResult();p.backResult();choose('pickScoreReason',{id:'fail'});assert.equal(p.data.resultTarget,null);assert.equal(p.data.resultActor,null);
  p.nextResult();assert.equal(p.data.resultStep,'review');p.data.room.stage='later';p.confirm=async()=>true;await p.saveResult();assert.equal(writes.length,0);assert.match(p.data.error,/阶段已变化/);
  p.data.error='';p.finishTools();choose('pickResult',{value:'none'});p.nextResult();
  assert.match(p.data.resultNotice,/不计战绩及积分/);
  await p.saveResult();assert.equal(writes.length,1);assert.equal(writes[0].body.winner,null);
});

test('小程序其他登记方式保留独立草稿，隐藏原因不进入下一步，返回恢复目标', () => {
  const { p } = page('table', apiBase);
  p.data.room = { code: '123456', stage: 'flow', canUseTools: true, settlementRequiresActor: false,
    funSettlement: [{ id: 'assassination', label: '三绿，已完成最终刺杀', requiresTarget: true },
      { id: 'five_rejections', label: '连续五次组队被否决' }],
    players: [{ seat: 1, name: '甲' }], winnerOptions: [{ value: 'good', label: '好人胜' }] };
  const choose = (handler, dataset) => p[handler]({ currentTarget: { dataset } });
  p.finishTools();
  assert.deepEqual(p.data.resultReasonOptions.map(item => item.id), ['assassination']);
  choose('pickScoreReason', { id: 'five_rejections' }); assert.equal(p.data.resultNextEnabled, false);
  choose('pickScoreReason', { id: 'assassination' }); p.nextResult();
  choose('pickScoreTarget', { seat: 1 }); p.backResult();
  p.toggleResultOther(); assert.equal(p.data.resultNextEnabled, false); assert.equal(p.data.resultReason, '');
  choose('pickResult', { value: 'good' });
  assert.equal(p.data.resultSteps.length, 2); assert.equal(p.data.resultNextHint, '');
  p.toggleResultOther(); assert.equal(p.data.resultReason, 'assassination'); assert.equal(p.data.resultTarget, 1);
  p.toggleResultOther(); assert.equal(p.data.resultChoice, 'good'); assert.equal(p.data.resultReason, '');
  p.toggleResultOther(); choose('pickResult', { value: 'none' });
  assert.equal(p.data.resultOther, false); assert.equal(p.data.resultTarget, null); assert.equal(p.data.resultActor, null);
  p.toggleResultOther(); assert.equal(p.data.resultChoice, 'good');
  p.toggleResultOther(); assert.equal(p.data.resultChoice, 'none'); assert.equal(p.data.resultReason, '');
  p.nextResult(); assert.equal(p.data.resultStep, 'review');
  assert.deepEqual(Array.from(p.data.resultSummary, item => item.value), ['不计战绩']);
  assert.match(p.data.resultNotice, /不计战绩及积分/);
  p.closeResult(); p.finishTools(); assert.equal(p.data.resultChoiceDraft, ''); assert.equal(p.data.resultReasonDraft, null);
});

test('小程序按刺客状态跳过带刀步骤，无刺客板子仍要求选人且禁止自刀',async()=>{
  for(const scoring of [false,true]){
    const {p}=page('table',apiBase);const writes=[];p.cmd=(type,body)=>writes.push(body);p.confirm=async()=>true;
    const reason={id:'assassination',label:'三绿，已完成最终刺杀',requiresTarget:true};
    p.data.room={code:'123456',stage:'flow',canUseTools:true,knights:{},settlementRequiresActor:false,scoreSettlement:scoring?[reason]:[],funSettlement:[reason],players:[{seat:1,name:'甲'},{seat:2,name:'乙'}]};
    const choose=(handler,dataset)=>p[handler]({currentTarget:{dataset}});
    p.finishTools();choose('pickScoreReason',{id:'assassination'});p.nextResult();assert.equal(p.data.resultStep,'target');assert.equal(p.data.resultSteps.length,3);
    choose('pickScoreTarget',{seat:1});p.nextResult();assert.equal(p.data.resultStep,'review');await p.saveResult();
    assert.equal(writes.length,1);assert.equal(writes[0][scoring?'scoreTarget':'funTarget'],1);assert.ok(!Object.hasOwn(writes[0],'funActor'));
    p.data.room.settlementRequiresActor=true;delete p.data.room.knights;
    p.finishTools();choose('pickScoreReason',{id:'assassination'});p.nextResult();assert.equal(p.data.resultStep,'actor');
    choose('pickFunActor',{seat:1});p.nextResult();choose('pickScoreTarget',{seat:1});assert.equal(p.data.resultTarget,null);assert.equal(p.data.resultNeedsActor,true);
  }
});

test('战绩三个页签在同页保留筛选、详情、滚动位置和折叠状态，只首次进入读取数据', async () => {
  const reads = [], legacy = require('./helpers/fun-copy-fixtures');
  const api = { ...apiBase, request: async url => {
    reads.push(url);
    return url.includes('/stats') ? legacy.stats : { records: [legacy.match], total: 1, hasMore: false,
      filterOptions: { boards: [], roles: [{ id: '魔术师', label: '魔术师' }] } };
  } };
  const { p, navigations } = page('stats', api, { home: true });
  await p.onLoad(); assert.equal(p.data.tab, 'records'); assert.equal(reads.length, 1);
  p.rememberScroll({ currentTarget: { dataset: { tab: 'records' } }, detail: { scrollTop: 180 } });
  await p.switchPanel('matches');
  p.historyToggleFilters();
  await p.historyChooseFilter({ currentTarget: { dataset: { key: 'matchRole' } }, detail: { value: 1 } });
  await p.historyConfirmFilters();
  p.historyToggleRecord({ currentTarget: { dataset: { id: legacy.match.id } } });
  p.rememberScroll({ currentTarget: { dataset: { tab: 'matches' } }, detail: { scrollTop: 350 } });
  await p.switchPanel('fun');
  p.rememberScroll({ currentTarget: { dataset: { tab: 'fun' } }, detail: { scrollTop: 90 } });
  await p.switchPanel('matches');
  assert.equal(p.data.history.filters.matchRole, '魔术师'); assert.equal(p.data.history.records[0].expanded, true);
  assert.equal(p.data.scrollTops.matches, 350);
  await p.switchPanel('records'); assert.equal(p.data.scrollTops.records, 180);
  await p.switchPanel('fun'); assert.equal(p.data.scrollTops.fun, 90);
  assert.equal(reads.filter(url => url.includes('/stats')).length, 1); assert.equal(reads.length, 3);
  assert.equal(navigations.length, 0);
  await p.switchPanel('matches'); p.historyToggleFilters(); p.back();
  assert.equal(p.data.tab, 'matches'); assert.equal(p.data.history.filtersExpanded, false);
  p.historyToggleFilters(); await p.switchPanel('records');
  assert.equal(p.data.history.filtersExpanded, false);
});

test('旧对局入口直接选中记录页签；统计失败不阻塞记录，返回统计仍可重试', async () => {
  let statsReads = 0;
  const { p } = page('matches', { ...apiBase, request: async url => {
    if (!url.includes('/stats')) return { records: [], total: 0 };
    if (++statsReads === 1) throw Error('统计暂不可用');
    return emptyStats;
  } }, { home: true });
  await p.onLoad({ scored: '1' });
  assert.equal(p.data.tab, 'matches'); assert.equal(p.data.history.scoredOnly, true); assert.equal(statsReads, 0);
  await p.switchPanel('records'); assert.equal(p.data.statistics.error, '统计暂不可用');
  await p.switchPanel('matches'); assert.equal(p.data.history.error, '');
  await p.switchPanel('records'); await p.load();
  assert.equal(p.data.statistics.error, ''); assert.equal(statsReads, 2);
});

test('趣味回查切到记录并可返回原位置，新回查和离开页面不被旧请求覆盖', async () => {
  const first = deferred(), second = deferred(), reads = [];
  const { p, navigations } = page('stats', { ...apiBase, request: url => {
    if (url.includes('/stats')) return Promise.resolve(require('./helpers/fun-copy-fixtures').stats);
    reads.push(url); return reads.length === 1 ? first.promise : second.promise;
  } }, { home: true });
  await p.onLoad({ tab: 'fun' });
  p.rememberScroll({ currentTarget: { dataset: { tab: 'fun' } }, detail: { scrollTop: 420 } });
  const open = url => p.openFunMatches({ currentTarget: { dataset: { url } } });
  const old = open('/pages/matches/matches?fun=knife_enemy&mode=knights&role=gaheris');
  await new Promise(resolve => setImmediate(resolve));
  const latest = open('/pages/matches/matches?fun=good_shield&mode=classic');
  await new Promise(resolve => setImmediate(resolve));
  second.resolve({ records: [{ id: 'new', endedAt: 1, members: [] }], total: 1 }); await latest;
  first.resolve({ records: [{ id: 'old', endedAt: 1, members: [] }], total: 1 }); await old;
  assert.equal(p.data.history.records[0].id, 'new'); assert.equal(p.data.history.funFilter.metric, 'good_shield');
  assert.match(reads[0], /role=gaheris/); assert.equal(p.data.tab, 'matches');
  await p.back(); assert.equal(p.data.tab, 'fun'); assert.equal(p.data.scrollTops.fun, 420); assert.equal(navigations.length, 0);
  await p.switchPanel('matches'); await p.historyClearFunFilter();
  assert.equal(p.data.historyFromFun, false); p.back(); assert.equal(navigations[0], 'back');
  const slow = deferred(); p.historyController.onUnload();
  // A fresh host tests actual disposal while its first request is outstanding.
  const leaving = page('stats', { ...apiBase, request: () => slow.promise }, { home: true }).p;
  const pending = leaving.onLoad(); leaving.onUnload();
  slow.resolve(emptyStats); await pending; assert.equal(leaving.data.statistics.stats, null);
});

test('牌桌最终结果的积分入口打开积分明细页面', () => {
  const { p, navigations } = page('table', apiBase);
  p.viewScoreRecord();
  assert.deepEqual(navigations, ['/pages/scores/scores']);
});

test('积分入口打开独立页面且保留统计位置；角色展开与刷新状态保持', async () => {
  const detail = { ...emptyStats, total: 12, score: { total: 2, games: 0, average: null },
    byFaction: [{ faction: 'good', label: '好人阵营', total: 12, wins: 6, winRate: 50 }],
    byRole: Array.from({ length: 7 }, (_, i) => ({ role: '角色' + i, faction: 'good', total: 1, wins: 0, winRate: 0 })) };
  const { p, navigations } = page('stats', { ...apiBase, request: async url => url.includes('/stats') ? detail
    : { records: [], total: 0, adjustments: { records: [{ id: 'adjustment', created: 1, delta: 2 }], total: 1 } } }, { home: true });
  await p.onLoad(); assert.equal(p.data.statistics.stats.byFaction[0].expanded, true);
  p.toggleFactionRoles({ currentTarget: { dataset: { faction: 'good' } } }); await p.load();
  assert.equal(p.data.statistics.stats.byFaction[0].rolesExpanded, true);
  p.toggleFaction({ currentTarget: { dataset: { faction: 'good' } } }); await p.load();
  assert.equal(p.data.statistics.stats.byFaction[0].expanded, false);
  p.rememberScroll({ currentTarget: { dataset: { tab: 'records' } }, detail: { scrollTop: 300 } });
  await p.openScoreHistory(); assert.equal(p.data.tab, 'records');
  assert.equal(navigations[0], '/pages/scores/scores'); assert.equal(p.data.historyStarted, false);
  assert.equal(p.scrollPositions.records, 300);
});

test('积分明细统一分页，失败保留记录可重试，重复触底和卸载不重复追加', async () => {
  const first = { id: 'adjustment:a', type: 'adjustment', occurredAt: 1, points: -3, beforePoints: 5, afterPoints: 2, reason: '现场修正' };
  const result = { records: [first], total: 2, hasMore: true, revision: 7, summary: { total: 2, matchPoints: 5, adjustmentPoints: -3, games: 1, adjustments: 1 } };
  const later = deferred(); let reads = 0;
  const { p } = page('scores', { ...apiBase, request: async url => {
    if (!url.includes('offset=1')) return result;
    reads++; assert.equal(url, '/api/me/score-ledger?offset=1&revision=7');
    if (reads === 1) throw Error('网络中断');
    return later.promise;
  } });
  await p.onLoad(); assert.equal(p.data.records[0].pointsLabel, '-3');
  await p.onReachBottom(); assert.equal(p.data.moreError, '网络中断'); assert.equal(p.data.records.length, 1);
  await p.onReachBottom(); assert.equal(reads, 1);
  const pending = p.retryMore(); await p.onReachBottom(); assert.equal(reads, 2);
  p.onUnload(); later.resolve({ ...result, records: [{ ...first, id: 'b' }], hasMore: false }); await pending;
  assert.equal(p.data.records.length, 1);
});

test('积分分页期间分数变化会重新读取，零分与只有调整均保留，点对局跳到对应记录', async () => {
  const match = { id: 'match:m', type: 'match', matchId: 'm', occurredAt: 1, points: 0, boardName: '经典', role: '梅林', outcome: 'loss' };
  let reads = 0, fail = true, scrolling = 0, stopped = 0;
  const result = { records: [match], total: 2, hasMore: true, revision: 1, summary: { total: 2, matchPoints: 0, adjustmentPoints: 2, games: 1, adjustments: 1 } };
  const { p, navigations } = page('scores', { ...apiBase, request: async url => {
    if (fail) { fail = false; throw Error('暂时离线'); }
    if (url.includes('offset=1')) throw Object.assign(Error('更新'), { status: 409 });
    reads++; return reads === 1 ? result : { ...result, revision: 2, total: 1, hasMore: false, records: [{ id: 'adjustment:a', type: 'adjustment', occurredAt: 1, points: 2 }], summary: { ...result.summary, games: 0 } };
  } }, { wx: { pageScrollTo: () => scrolling++, stopPullDownRefresh: () => stopped++ } });
  await p.onLoad(); assert.equal(p.data.loaded, false); assert.equal(p.data.error, '暂时离线');
  await p.load(); assert.equal(p.data.records[0].pointsLabel, '0');
  p.openMatch({ currentTarget: { dataset: { id: 'match:m' } } });
  assert.equal(navigations[0], '/pages/matches/matches?match=m');
  await p.onReachBottom(); assert.equal(scrolling, 1); assert.equal(p.data.records.length, 1);
  assert.equal(p.data.records[0].type, 'adjustment'); assert.match(p.data.notice, /有更新/);
  p.openMatch({ currentTarget: { dataset: { id: 'adjustment:a' } } }); assert.equal(navigations.length, 1);
  await p.onPullDownRefresh(); assert.equal(stopped, 1); p.back(); assert.equal(navigations.at(-1), 'back');
});

test('积分跳转直接定位旧分页并展开，继续分页无遗漏，返回保留积分列表和位置', async () => {
  const match = require('./helpers/fun-copy-fixtures').match;
  const ledgerReads = [], historyReads = [];
  const scores = page('scores', { ...apiBase, request: async url => {
    ledgerReads.push(url);
    return { records: [{ id: 'match:old/id', type: 'match', matchId: 'old/id', occurredAt: 1, points: 1 }],
      total: 1, hasMore: false, revision: 8, summary: { total: 1 } };
  } });
  await scores.p.onLoad();
  const ledgerBefore = JSON.stringify(scores.p.data);
  // Native navigateTo keeps this exact page instance, including its scroll position.
  const stack = [{ route: 'pages/me/me' }, { route: 'pages/scores/scores', ...scores.p, scrollTop: 480 }, {}];
  scores.p.openMatch({ currentTarget: { dataset: { id: 'match:old/id' } } });
  assert.equal(scores.navigations[0], '/pages/matches/matches?match=old%2Fid');
  const history = page('matches', { ...apiBase, request: async url => {
    historyReads.push(url);
    return url.includes('focus=')
      ? { records: [{ ...match, id: 'old/id' }, { ...match, id: 'older' }], offset: 40, total: 43, hasMore: true }
      : { records: [{ ...match, id: 'last' }], offset: 42, total: 43, hasMore: false };
  } }, { home: true, pages: stack });
  await history.p.onLoad({ match: 'old/id' });
  assert.equal(history.p.data.tab, 'matches');
  assert.equal(history.p.data.history.startOffset, 40);
  assert.equal(history.p.data.history.records[0].expanded, true);
  assert.equal(history.p.data.history.records[1].expanded, false);
  assert.equal(history.p.data.history.scrollTarget, 'match-record-0');
  assert.equal(history.p.data.history.highlightedId, 'old/id');
  assert.equal(history.p.statisticsStarted, false);
  history.p.rememberScroll({ currentTarget: { dataset: { tab: 'matches' } }, detail: { scrollTop: 230 } });
  assert.equal(history.p.data.history.scrollTarget, '');
  await history.p.historyLoadMore();
  assert.deepEqual(historyReads, ['/api/me/matches?offset=0&focus=old%2Fid', '/api/me/matches?offset=42']);
  assert.deepEqual(Array.from(history.p.data.history.records, row => row.id), ['old/id', 'older', 'last']);
  assert.equal(history.p.data.history.outcomeSummary, '');
  history.p.back(); assert.equal(history.navigations.at(-1), 'back');
  assert.equal(stack[1].scrollTop, 480);
  assert.equal(JSON.stringify(scores.p.data), ledgerBefore);
  assert.equal(ledgerReads.length, 1);
  history.p.onUnload();
});

test('定位失败可重试或返回全部，改变筛选不再携带旧对局，卸载后的定位响应失效', async () => {
  const match = require('./helpers/fun-copy-fixtures').match;
  const reads = [];
  let fail = true;
  const { p } = page('matches', { ...apiBase, request: async url => {
    reads.push(url);
    if (fail) throw Error('对局记录不存在或已移除');
    return { records: [{ ...match, id: 'target' }], offset: url.includes('focus=') ? 20 : 0, total: 21, hasMore: false };
  } });
  await p.onLoad({ match: 'target' });
  assert.match(p.data.error, /已移除/); assert.equal(p.data.records.length, 0);
  fail = false; await p.retry();
  assert.equal(p.data.records[0].expanded, true);
  assert.equal(reads[1], reads[0]);
  await p.filterScores({ currentTarget: { dataset: { scored: '1' } } });
  assert.equal(reads.at(-1), '/api/me/matches?offset=0&scored=1');
  assert.equal(p.data.focusId, ''); assert.equal(p.data.highlightedId, ''); assert.equal(p.data.startOffset, 0);
  assert.equal(p.data.records[0].expanded, false);
  await p.onLoad({ match: 'target' }); await p.clearFocus();
  assert.equal(reads.at(-1), '/api/me/matches?offset=0'); assert.equal(p.data.focusId, '');
  p.onUnload();
  const late = deferred();
  const gone = page('matches', { ...apiBase, request: () => late.promise }, { home: true }).p;
  const loading = gone.onLoad({ match: 'target' }); await Promise.resolve();
  gone.onUnload(); late.resolve({ records: [{ ...match, id: 'target' }], offset: 20, total: 21, hasMore: false });
  await loading;
  assert.equal(gone.data.history.records.length, 0); assert.equal(gone.data.history.scrollTarget, '');
});

test('旧详情链接替换当前页到同一对局记录，跳转失败可重试且不重复叠加详情页', () => {
  const redirects = [];
  const { p, navigations } = page('match-detail', apiBase, { wx: { redirectTo: options => redirects.push(options) } });
  p.onLoad({ id: 'old/id' }); p.openRecords();
  assert.equal(redirects.length, 1); assert.equal(redirects[0].url, '/pages/matches/matches?match=old%2Fid');
  redirects[0].fail(); redirects[0].complete(); assert.match(p.data.error, /重试/);
  p.openRecords(); assert.equal(redirects.length, 2);
  p.onUnload(); redirects[1].fail(); assert.equal(p.data.error, '');
  p.back(); assert.equal(navigations[0], 'back');
  const missing = page('match-detail', apiBase).p;
  missing.onLoad(); assert.match(missing.data.error, /不存在/);
});

test('加入面板挂载后自动聚焦待填项，在键盘高度对应的测量完成后首次显示', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const home of [false, true]) for (const nicknameSetup of [false, true]) {
    const measurements = [], renders = [];
    const { p } = page('lobby', apiBase, { home, wx: { createSelectorQuery() {
      const query = { select() { return query; }, boundingClientRect() { return query; }, exec(callback) { measurements.push(callback); } };
      return query;
    } } });
    if (home) p.onLoad();
    const controller = home ? p.lobbyController : p;
    controller.alive = controller.foreground = true;
    controller.setData({ loading: false, name: nicknameSetup ? '' : '子龙', nicknameSetup });
    const setData = p.setData;
    p.setData = function(patch, callback) { setData.call(this, patch); if (callback) renders.push(callback); };
    p.switchEntry({ currentTarget: { dataset: { mode: 'join' } } });
    assert.equal(controller.data.entryMeasuring, true);
    assert.equal(controller.data.entryFocusedField, '');
    t.mock.timers.tick(1000);
    assert.equal(controller.data.entryFocusedField, '');
    renders.shift()();
    const field = nicknameSetup ? 'nickname' : 'code';
    assert.equal(controller.data.entryFocusedField, field);
    controller.onResize();
    assert.equal(measurements.length, 0);
    p.entryInputFocus({ currentTarget: { dataset: { field } }, detail: { height: 0 } });
    p.entryKeyboardChange({ detail: { height: 280 } });
    while (renders.length) renders.shift()();
    t.mock.timers.tick(100);
    assert.equal(controller.data.entryMeasuring, true);
    measurements.shift()([{ width: 375, height: 740 }, { height: 86 }, { height: 240 }, { height: 100 }]);
    assert.equal(controller.data.entryMeasuring, false);
    assert.equal(controller.data.entryBodyHeight, 186);
    assert.equal(controller.data.entryKeyboardHeight, 280);
    t.mock.timers.tick(1000);
    assert.equal(measurements.length, 0);
    controller.onUnload();
  }
});

test('加入时聚焦和键盘连续上报不同高度，只按稳定后的高度显示面板', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const measurements = [];
  const { p } = page('lobby', apiBase, { wx: { createSelectorQuery() {
    const query = { select() { return query; }, boundingClientRect() { return query; }, exec(callback) { measurements.push(callback); } };
    return query;
  } } });
  const rects = [{ width: 375, height: 740 }, { height: 86 }, { height: 240 }, { height: 100 }];
  p.setData({ loading: false, name: '子龙', nicknameSetup: false });
  p.switchEntry({ currentTarget: { dataset: { mode: 'join' } } });
  p.entryInputFocus({ currentTarget: { dataset: { field: 'code' } }, detail: { height: 216 } });
  for (const height of [0, 260, 280]) {
    t.mock.timers.tick(30);
    p.entryKeyboardChange({ detail: { height } });
    p.onResize();
    assert.equal(measurements.length, 0);
    assert.equal(p.data.entryScrollTarget, '');
  }
  t.mock.timers.tick(100);
  assert.equal(measurements.length, 1);
  const stale = measurements.shift();
  p.entryKeyboardChange({ detail: { height: 300 } });
  stale(rects);
  assert.equal(p.data.entryMeasuring, true);
  t.mock.timers.tick(100);
  measurements.shift()(rects);
  assert.equal(p.data.entryMeasuring, false);
  assert.equal(p.data.entryBodyHeight, 166);
  assert.equal(p.data.entryScrollTarget, 'entry-code-block');
  t.mock.timers.tick(500);
  assert.equal(measurements.length, 0);
  p.onUnload();
});

test('外接键盘或缺失高度事件时仍显示表单，关闭或切换时旧回调不会抢焦点', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { p } = page('lobby', apiBase);
  p.setData({ loading: false, name: '子龙', nicknameSetup: false });
  const open = mode => p.switchEntry({ currentTarget: { dataset: { mode } } });
  open('join');
  assert.equal(p.data.entryFocusedField, 'code');
  t.mock.timers.tick(500);
  assert.equal(p.data.entryMeasuring, false);
  assert.equal(p.data.entryKeyboardHeight, 0);
  assert.equal(p.data.entryFocusedField, 'code');
  p.closeEntry();
  open('join');
  t.mock.timers.tick(100);
  p.closeEntry();
  open('create');
  t.mock.timers.tick(500);
  assert.equal(p.data.entryFocusedField, '');
  assert.equal(p.data.entryMeasuring, false);
  p.onUnload();
});

test('相同原生焦点和键盘高度不重复测量或滚动，主动收起键盘后恢复面板高度', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let measurements = 0;
  const patches = [];
  const { p } = page('lobby', apiBase, { wx: { createSelectorQuery() {
    const query = { select() { return query; }, boundingClientRect() { return query; }, exec(callback) {
      measurements++;
      callback([{ width: 375, height: 740 }, { height: 86 }, { height: 240 }, { height: p.data.entryKeyboardHeight ? 100 : 134 }]);
    } };
    return query;
  } } });
  p.setData({ loading: false, name: '子龙', nicknameSetup: false });
  p.switchEntry({ currentTarget: { dataset: { mode: 'join' } } });
  t.mock.timers.tick(200);
  const focus = { currentTarget: { dataset: { field: 'code' } }, detail: { height: 280 } };
  p.entryInputFocus(focus);
  t.mock.timers.tick(100);
  assert.equal(p.data.entryBodyHeight, 186);
  const setData = p.setData;
  p.setData = function(patch, callback) { patches.push(patch); setData.call(this, patch, callback); };
  const previousMeasurements = measurements;
  p.entryInputFocus(focus);
  p.entryKeyboardChange({ detail: { height: 280, duration: 250 } });
  assert.equal(measurements, previousMeasurements);
  assert.equal(patches.length, 0);
  p.resetEntryFocus();
  assert.equal(p.data.entryBodyHeight, 240);
  patches.length = 0;
  const afterReset = measurements;
  p.entryKeyboardChange({ detail: { height: 0 } });
  assert.equal(measurements, afterReset);
  assert.equal(patches.length, 0);
  p.onUnload();
});

test('关闭重开后的旧渲染和键盘回调不会提前显示或聚焦新面板', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const renders = [];
  const { p } = page('lobby', apiBase);
  p.setData({ loading: false, name: '子龙', nicknameSetup: false });
  p.switchEntry({ currentTarget: { dataset: { mode: 'join' } } });
  t.mock.timers.tick(200);
  const setData = p.setData;
  p.setData = function(patch, callback) { setData.call(this, patch); if (callback) renders.push(callback); };
  p.entryKeyboardChange({ detail: { height: 280 } });
  p.closeEntry();
  const previous = renders.splice(0);
  p.switchEntry({ currentTarget: { dataset: { mode: 'join' } } });
  previous.forEach(callback => callback());
  assert.equal(p.data.entryMeasuring, true);
  assert.equal(p.data.entryScrollTarget, '');
  t.mock.timers.tick(500);
  assert.equal(p.data.entryFocusedField, '');
  while (renders.length) renders.shift()();
  t.mock.timers.tick(500);
  assert.equal(p.data.entryMeasuring, false);
  assert.equal(p.data.entryFocusedField, 'code');
  p.onUnload();
});

test('首页入口按需展开，关闭保留草稿且清理键盘；原生键盘晚到的事件不会复活面板', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let hidden = 0;
  const { p } = page('lobby', apiBase, { wx: { hideKeyboard() { hidden++; } } });
  p.setData({ loading: false, name: '子龙', nicknameSetup: false });
  assert.equal(p.data.entrySheet, false);
  p.switchEntry({ currentTarget: { dataset: { mode: 'join' } } });
  assert.equal(p.data.entrySheet, true);
  assert.equal(p.data.entryFocusedField, 'code');
  p.entryKeyboardChange({ detail: { height: 280 } });
  assert.equal(p.data.entryKeyboardHeight, 280);
  p.inputCode({ detail: { value: '062819' } });
  p.closeEntry();
  assert.equal(p.data.code, '062819');
  assert.equal(p.data.entryKeyboardHeight, 0);
  assert.equal(hidden, 1);
  p.entryKeyboardChange({ detail: { height: 280 } });
  assert.equal(p.data.entryKeyboardHeight, 0);
  p.switchEntry({ currentTarget: { dataset: { mode: 'create' } } });
  assert.equal(p.data.entryFocusedField, '');
  p.entryInputFocus({ currentTarget: { dataset: { field: 'nickname' } }, detail: { height: 280 } });
  assert.equal(p.data.entryFocusedField, 'nickname');
  p.onHide();
  assert.equal(p.data.entryFocusedField, '');
});

test('创建和加入面板的昵称编辑按钮聚焦原生输入框，保留草稿并遵守请求和页面状态', () => {
  const { p } = page('lobby', apiBase);
  p.setData({ loading: false, name: '子龙', nicknameSetup: false, code: '062819' });
  for (const mode of ['create', 'join']) {
    p.switchEntry({ currentTarget: { dataset: { mode } } });
    p.editEntryName();
    assert.equal(p.data.entryFocusedField, 'nickname');
    assert.equal(p.data.entryScrollTarget, 'entry-name-block');
    assert.equal(p.data.name, '子龙');
    assert.equal(p.data.code, '062819');
    p.entryInputBlur({ currentTarget: { dataset: { field: 'nickname' } }, detail: { value: '子龙' } });
    p.editEntryName();
    assert.equal(p.data.entryFocusedField, 'nickname');
    p.closeEntry();
  }
  for (const blocked of [{ entrySheet: false }, { busy: true }, { hasPendingRequest: true }]) {
    p.setData({ entrySheet: true, busy: false, hasPendingRequest: false, entryFocusedField: '', ...blocked });
    p.editEntryName();
    assert.equal(p.data.entryFocusedField, '');
  }
  p.setData({ entrySheet: true, hasPendingRequest: false });
  p.pending = {};
  p.editEntryName();
  assert.equal(p.data.entryFocusedField, '');
  p.pending = null;
  p.foreground = false;
  p.editEntryName();
  assert.equal(p.data.entryFocusedField, '');
});

test('房间码分格点击恢复末尾输入，输入和删除同步草稿，受页面与请求状态保护', () => {
  const { p } = page('lobby', apiBase);
  p.setData({ name: '子龙', nicknameSetup: false });
  p.switchEntry({ currentTarget: { dataset: { mode: 'join' } } });
  for (const value of ['1', '14', '142', '1420', '14205', '142059', '14205', '1420', '142', '14', '1', '', '062819']) {
    assert.equal(p.inputCode({ detail: { value } }), value);
    assert.equal(p.data.code, value);
  }
  assert.equal(p.inputCode({ detail: { value: '06a28197' } }), '062819');
  p.entryInputBlur({ currentTarget: { dataset: { field: 'code' } }, detail: { value: p.data.code } });
  assert.equal(p.data.entryFocusedField, '');
  p.editEntryCode();
  assert.equal(p.data.entryFocusedField, 'code');
  assert.equal(p.data.entryScrollTarget, 'entry-code-block');
  assert.equal(p.data.code, '062819');
  for (const blocked of [{ entrySheet: false }, { entryMode: 'create' }, { busy: true }, { hasPendingRequest: true }]) {
    p.setData({ entrySheet: true, entryMode: 'join', busy: false, hasPendingRequest: false, entryFocusedField: '', ...blocked });
    p.editEntryCode();
    assert.equal(p.data.entryFocusedField, '');
  }
  p.setData({ hasPendingRequest: false });
  p.pending = {};
  p.editEntryCode();
  assert.equal(p.data.entryFocusedField, '');
  p.pending = null;
  p.foreground = false;
  p.editEntryCode();
  assert.equal(p.data.entryFocusedField, '');
});

test('粘贴只接受完整六码、保留前导零，关闭或切换面板后忽略剪贴板回调', () => {
  const callbacks = [];
  const { p } = page('lobby', apiBase, { wx: { getClipboardData(options) { callbacks.push(options); } } });
  p.setData({ loading: false, name: '子龙', nicknameSetup: false });
  const open = mode => p.switchEntry({ currentTarget: { dataset: { mode } } });
  open('join');
  p.entryInputBlur({ currentTarget: { dataset: { field: 'code' } }, detail: { value: '' } });
  p.pasteRoomCode(); callbacks.pop().success({ data: ' 062819 ' });
  assert.equal(p.data.code, '062819');
  assert.equal(p.data.entryFocusedField, '');
  p.pasteRoomCode(); callbacks.pop().success({ data: '1234567' });
  assert.match(p.data.entryCodeError, /完整/);
  assert.equal(p.data.code, '062819');
  p.pasteRoomCode(); p.closeEntry(); open('join');
  callbacks.pop().success({ data: '999999' });
  assert.equal(p.data.code, '062819');
  p.pasteRoomCode(); open('create');
  callbacks.pop().fail();
  assert.equal(p.data.entryCodeError, '');
});

test('加入面板提交收起的昵称；显式清空和不完整房间码就近校验，不发请求', async () => {
  const writes = [];
  const { p } = page('lobby', apiBase);
  p.mutate = async (...args) => writes.push(args);
  p.setData({ loading: false, name: '子龙', nicknameSetup: false });
  p.switchEntry({ currentTarget: { dataset: { mode: 'join' } } });
  p.submitEntry({ detail: { value: { code: '062819' } } });
  assert.equal(writes[0][0], '/api/rooms/062819/join');
  assert.equal(writes[0][1].name, '子龙');
  p.submitEntry({ detail: { value: { nickname: '', code: '062819' } } });
  assert.match(p.data.entryNameError, /昵称/);
  assert.equal(p.data.entryFocusedField, 'nickname');
  assert.equal(p.data.error, '');
  p.submitEntry({ detail: { value: { nickname: '新名字', code: '123' } } });
  assert.match(p.data.entryCodeError, /6 位/);
  assert.equal(p.data.entryFocusedField, 'code');
  assert.equal(writes.length, 1);
});

test('原生表单在键盘展开或收起时单次点击即可提交最新值、显示加载并进入房间', async () => {
  const context = { window: {}, global: {}, console }; vm.createContext(context);
  const factory = vm.runInContext('(function(global){' + wxmlToJs(root) + '})(global)', context);
  const nodes = node => !node || typeof node !== 'object' ? [] : [node, ...(node.children || []).flatMap(nodes)];
  for (const home of [false, true]) for (const focused of ['code', 'nickname', '']) {
    for (const collectFirst of [false, true]) {
      const response = deferred(), writes = [], waiting = [];
      const values = { nickname: '微信昵称', code: '062819' };
      let keyboardOpen = !!focused;
      const { p, navigations } = page('lobby', { ...apiBase, request: async (url, method, body) => {
        if (method !== 'POST') return { rooms: [] };
        writes.push({ url, body });
        return response.promise;
      } }, { home, wx: { hideKeyboard() {
        keyboardOpen = false;
        // Native form collection can already be waiting for the input's blur callback.
        setImmediate(() => waiting.splice(0).forEach(resolve => resolve()));
      } } });
      if (home) p.onLoad();
      const controller = home ? p.lobbyController : p;
      controller.alive = controller.foreground = true;
      controller.schedule = () => {};
      controller.setData({ loading: false, name: '旧昵称', nicknameSetup: false });
      p.switchEntry({ currentTarget: { dataset: { mode: 'join' } } });
      controller.setData({ entryFocusedField: focused, entryKeyboardHeight: keyboardOpen ? 280 : 0 });
      const tree = factory('pages/lobby/lobby.wxml')({ activeTab: 0, lobby: controller.data, personal: {} });
      const form = nodes(tree).find(node => node.tag === 'wx-form');
      const button = nodes(form).find(node => node.attr?.formType === 'submit');
      const collect = () => Promise.all(Object.entries(values).map(async ([key, value]) => {
        // WeChat defers an active input's form value until the keyboard is dismissed.
        if (keyboardOpen && key === focused) await new Promise(resolve => waiting.push(resolve));
        return [key, value];
      })).then(entries => p[form.attr.bindsubmit]({ detail: { value: Object.fromEntries(entries) } }));
      let submitting;
      try {
        if (collectFirst) submitting = collect();
        if (button.attr.bindtap) p[button.attr.bindtap]();
        if (!collectFirst) submitting = collect();
        await new Promise(setImmediate);
        assert.equal(writes.length, 1, JSON.stringify({ home, focused, collectFirst }));
        assert.equal(writes[0].url, '/api/rooms/062819/join');
        assert.equal(writes[0].body.name, values.nickname);
        assert.equal(controller.data.busy, true);
        assert.equal(controller.data.busyAction, 'enter');
        const busyTree = factory('pages/lobby/lobby.wxml')({ activeTab: 0, lobby: controller.data, personal: {} });
        const busyButton = nodes(busyTree).find(node => node.attr?.formType === 'submit');
        assert.equal(busyButton.attr.loading, true);
        assert.equal(busyButton.attr.disabled, true);
        assert.equal(controller.data.entryFocusedField, '');
        assert.equal(controller.data.entryKeyboardHeight, 0);
        p[form.attr.bindsubmit]({ detail: { value: values } });
        assert.equal(writes.length, 1, '重复提交不应重复加入');
        response.resolve({ code: values.code });
        await submitting;
        assert.equal(navigations[0], '/pages/table/table?code=062819&resume=1');
        assert.equal(controller.data.entrySheet, true);
        controller.onHide();
        controller.onShow();
        assert.equal(controller.data.entrySheet, false);
        assert.equal(controller.data.busy, false);
      } finally {
        response.resolve({ code: values.code });
        waiting.splice(0).forEach(resolve => resolve());
        if (submitting) await submitting;
        controller.onUnload();
      }
    }
  }
});

test('加入面板中的业务错误保留表单，未确认的网络请求锁住面板且复用幂等键', async () => {
  const writes = []; let failure = 'business';
  const { p } = page('lobby', { ...apiBase, request: async (url, method, body, id) => {
    if (method !== 'POST') return { rooms: [] };
    writes.push({ url, body, id });
    if (failure === 'business') throw Object.assign(Error('房间不存在'), { status: 404 });
    if (failure === 'network') throw Error('offline');
    return { code: '123456' };
  } });
  p.setData({ loading: false, name: '子龙', nicknameSetup: false });
  p.switchEntry({ currentTarget: { dataset: { mode: 'join' } } });
  const form = { detail: { value: { code: '123456' } } };
  const errorFrames = [];
  const setData = p.setData;
  p.setData = function(patch, callback) { setData.call(this, patch, callback); errorFrames.push(this.data.error); };
  p.submitEntry(form); while (p.data.busy) await new Promise(setImmediate);
  assert.equal(p.data.entrySheet, true);
  assert.equal(p.data.entryCodeError, '未找到该房间');
  assert.equal(p.data.entryError, '');
  assert.equal(p.data.code, '123456');
  assert.equal(p.data.error, '');
  assert.ok(errorFrames.every(error => !error), '表单内业务错误不应短暂显示通用弹窗');
  p.inputName({ detail: { value: '新昵称' } });
  assert.equal(p.data.entryCodeError, '未找到该房间');
  p.inputCode({ detail: { value: '12345' } });
  assert.equal(p.data.entryCodeError, '');
  failure = 'network';
  p.submitEntry(form); while (p.data.busy) await new Promise(setImmediate);
  assert.equal(p.data.hasPendingRequest, true);
  p.closeEntry();
  assert.equal(p.data.entrySheet, true);
  const original = p.pending;
  p.submitEntry(form);
  assert.equal(p.pending, original);
  failure = '';
  await p.retry();
  assert.equal(writes[1].id, writes[2].id);
  assert.deepEqual(writes[1].body, writes[2].body);
  assert.equal(p.data.entrySheet, true);
  p.onHide(); p.onShow();
  assert.equal(p.data.entrySheet, false);
});

test('加入面板其他业务错误仍显示通用提示，重新粘贴房间码清除字段错误', async () => {
  const callbacks = [];
  let message = '房间不存在', status = 404;
  const { p } = page('lobby', { ...apiBase, request: async (url, method) => {
    if (method !== 'POST') return { rooms: [] };
    throw Object.assign(Error(message), { status });
  } }, { wx: { getClipboardData(options) { callbacks.push(options); } } });
  p.setData({ loading: false, name: '子龙', nicknameSetup: false });
  p.switchEntry({ currentTarget: { dataset: { mode: 'join' } } });
  const form = { detail: { value: { code: '123456' } } };
  p.submitEntry(form); while (p.data.busy) await new Promise(setImmediate);
  assert.equal(p.data.entryCodeError, '未找到该房间');
  p.pasteRoomCode(); callbacks.pop().success({ data: ' 062819 ' });
  assert.equal(p.data.code, '062819');
  assert.equal(p.data.entryCodeError, '');
  message = '房间状态已变化'; status = 409;
  p.submitEntry({ detail: { value: { code: '062819' } } });
  while (p.data.busy) await new Promise(setImmediate);
  assert.equal(p.data.entryCodeError, '');
  assert.equal(p.data.entryError, '房间状态已变化');
});

test('分享邀请自动打开加入面板，首页列表合并房主信息且复制不触发访问', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const copies = [], writes = [];
  const { p } = page('lobby', { ...apiBase, request: async (url, method) => {
    if (method === 'POST') writes.push(url);
    if (url.endsWith('/boards')) return { boards: BOARDS };
    if (url.endsWith('/profile')) return profile;
    return { rooms: [{ code: '123456', boardName: '阿瓦隆 · 十二骑士', capacity: 12, occupied: 1, isHost: true, hostName: '林间', seat: 1, status: 'lobby' }] };
  } }, { wx: { setClipboardData(options) { copies.push(options.data); } } });
  await p.onLoad({ code: '062819' });
  assert.equal(p.data.entrySheet, true);
  assert.equal(p.data.code, '062819');
  assert.equal(p.data.entryFocusedField, '');
  t.mock.timers.tick(1000);
  assert.equal(p.data.entryFocusedField, '');
  assert.equal(p.data.memberRooms[0].compactRelation, '我是房主 · 1号');
  p.copyListedRoom({ currentTarget: { dataset: { code: '123456' } } });
  assert.deepEqual(copies, ['123456']);
  assert.equal(writes.length, 0);
  p.onUnload();
});

test('首页表单打开立即收起底栏，关闭、成功进入房间和切换区域时正确恢复', async () => {
  const bar = { data: { selected: 0, entrySheetVisible: false }, setData(patch) { Object.assign(this.data, patch); } };
  const api = { ...apiBase, request: async url => url === '/api/boards' ? { boards: BOARDS }
    : url.endsWith('/profile') ? profile : url.endsWith('/stats') ? emptyStats : { rooms: [], records: [], total: 0 } };
  const { p } = page('lobby', api, { home: true });
  p.getTabBar = () => bar;
  p.onLoad(); await p.onShow();
  const open = mode => p.switchEntry({ currentTarget: { dataset: { mode } } });
  for (const mode of ['join', 'create']) {
    open(mode);
    assert.equal(bar.data.entrySheetVisible, true);
    p.entryKeyboardChange({ detail: { height: 280 } });
    p.entryKeyboardChange({ detail: { height: 0 } });
    assert.equal(bar.data.entrySheetVisible, true);
    p.closeEntry();
    assert.equal(bar.data.entrySheetVisible, false);
  }
  open('join');
  p.onHide(); await p.onShow();
  assert.equal(bar.data.entrySheetVisible, true);
  await p.enterTable('123456');
  assert.equal(bar.data.entrySheetVisible, true);
  p.onHide(); await p.onShow();
  assert.equal(bar.data.entrySheetVisible, false);
  open('create');
  await p.switchMainTab(1);
  assert.equal(bar.data.entrySheetVisible, false);
  await p.switchMainTab(0);
  assert.equal(bar.data.entrySheetVisible, true);
  p.onUnload();
});

test('房间管理打开立即隐藏独立底栏，取消、关闭与前后台切换保持同步', async () => {
  const bar = { data: { selected: 0 }, setData(patch) { Object.assign(this.data, patch); } };
  const api = { ...apiBase, request: async url => url === '/api/boards' ? { boards: BOARDS }
    : url.endsWith('/profile') ? profile : url.endsWith('/stats') ? emptyStats : { rooms: [], records: [], total: 0 } };
  const { p } = page('lobby', api, { home: true }); p.getTabBar = () => bar;
  p.onLoad(); await p.onShow();
  try {
    for (const available of [true, false]) {
      p.lobbyController.setData({ memberRooms: [{ code: '273843', available }] });
      p.openRoomMenu({ currentTarget: { dataset: { code: '273843' } } });
      assert.equal(bar.data.roomMenuVisible, true);
      p.onHide(); await p.onShow(); assert.equal(bar.data.roomMenuVisible, true);
      await p.switchMainTab(1); assert.equal(bar.data.roomMenuVisible, false);
      await p.switchMainTab(0); assert.equal(bar.data.roomMenuVisible, true);
      p.closeRoomMenu(); assert.equal(bar.data.roomMenuVisible, false);
    }
    p.lobbyController.setData({ noteRoom: { code: '273843' } });
    assert.equal(bar.data.roomMenuVisible, true);
    p.closeRoomMenu(); assert.equal(bar.data.roomMenuVisible, false);
  } finally { p.onUnload(); }
});

test('趣味指标弹层取消不换榜，确认才请求，切分类保留草稿并关闭其他弹层',async()=>{
  const defs=require('../server/fun').publicMetrics(),urls=[];
  const {p}=page('leaderboard',{...apiBase,request:async url=>{urls.push(url);return rankResult(new URL('http://test'+url).searchParams.get('metric'),{fun:true,sort:'count',unit:'次',availableFunMetrics:defs,rows:[],me:{rank:null,status:'no_records',knownGames:0}});}});
  await p.load(false,{metric:'fun_defense_ally'});
  const pick=(fn,id)=>p[fn]({currentTarget:{dataset:{id}}});
  p.toggleMine();p.toggleMetrics();assert.equal(p.data.mineExpanded,false);
  assert.equal(p.data.funCategory,'all');assert.equal(p.data.filteredFunOptions.length,p.data.funOptions.length);
  p.funOptionsHeight=170;p.funOptionsOffset=0;p.updateFunOptionsHint(680);assert.equal(p.data.funOptionsCanScroll,true);
  p.onFunOptionsScroll({detail:{scrollTop:510,scrollHeight:680}});assert.equal(p.data.funOptionsCanScroll,false);
  p.onFunOptionsScroll({detail:{scrollTop:100,scrollHeight:680}});assert.equal(p.data.funOptionsCanScroll,true);
  pick('chooseFunCategory','evil');pick('previewFunMetric','fun_assassin_miss');
  assert.equal(p.data.metric,'fun_defense_ally');assert.equal(urls.length,1);
  p.toggleMetrics();assert.equal(urls.length,1);
  p.toggleMetrics();assert.equal(p.data.pendingFunMetric,'fun_defense_ally');
  assert.equal(p.data.funCategory,'all');
  pick('chooseFunCategory','evil');pick('previewFunMetric','fun_assassin_miss');pick('chooseFunCategory','good');
  assert.equal(p.data.pendingFunMetric,'fun_assassin_miss');
  await p.confirmFunMetric();assert.match(urls.at(-1),/metric=fun_assassin_miss/);assert.equal(p.data.metricsExpanded,false);
  p.toggleRules();p.toggleMine();assert.equal(p.data.rulesExpanded,false);
});

test('小程序弹层隔离迟到目录、支持重试和徽章直达，返回保留搜索', async () => {
  let finish, attempts = 0;
  const { p, navigations } = page('leaderboard', { ...apiBase, request: async () => {
    attempts++;
    if (attempts === 1) return new Promise(resolve => { finish = resolve; });
    if (attempts === 2) throw Error('暂时离线');
    return { ids: ['games', 'win_streak', 'five_wins'] };
  } });
  const options = require('../miniprogram/leaderboard-presentation').funOptions(require('../server/fun').publicMetrics());
  p.setData({ funOptions: options, metric: options[0].key, loading: false });
  const pick = (name, id) => p[name]({ currentTarget: { dataset: { id } } });
  p.toggleMetrics();
  const old = pick('choosePickerMode', 'badges');
  p.toggleMetrics(); p.toggleMetrics();
  finish({ ids: ['five_wins'] }); await old;
  assert.equal(p.data.pickerMode, 'metrics');
  await pick('choosePickerMode', 'badges');
  assert.equal(p.data.pickerError, '暂时离线');
  await p.retryPickerBadges();
  p.searchPicker({ detail: { value: '长胜' } });
  assert.equal(p.data.pickerAction, '查看榜单');
  p.searchPicker({ detail: { value: '五连' } });
  assert.equal(p.data.pickerAction, '查看获得者');
  p.confirmFunMetric(); p.onHide(); await p.onShow();
  assert.equal(navigations.at(-1), '/pages/badges/ranks?kind=lookup&badge=five_wins');
  assert.equal(p.data.metricsExpanded, true);
  assert.equal(p.data.pickerQuery, '五连');
  assert.equal(attempts, 3);
});

test('荣誉徽章独立页展示全部目录，筛选、详情和佩戴操作使用本月资格', async () => {
  const { catalogue } = require('../miniprogram/badges');
  let current = { badges: catalogue.filter(b => ['games','assassin_miss'].includes(b.id)).map(b => ({ ...b, equipped: true })), version: 0, periodStart: Date.UTC(2026,8,30,16) };
  const writes = [];
  const { p, navigations } = page('badges', { ...apiBase, request: async (url, method, body) => {
    if (method === 'POST') { writes.push(body); current = { ...current, version: current.version + 1, badges: current.badges.map(b => b.id === body.id ? { ...b, equipped: body.equipped } : b) }; }
    return current;
  } });
  p.onLoad(); await p.onShow();
  assert.equal(p.data.badgeCollection.monthLabel,'2026年10月');
  assert.equal(p.data.badgeCollection.items.length,catalogue.length);
  assert.equal(p.data.badgeTotalCount,catalogue.length);
  assert.equal(p.data.badgeCollection.items.find(b=>b.id==='good_shield').title,'金牌替身');
  assert.equal(p.data.badgeCollection.ownedCount,2);
  assert.equal(p.data.badgeCollection.slots.filter(b => b.empty).length,1);
  const event = id => ({currentTarget:{dataset:{id}}});
  p.chooseBadgeFilter(event('unowned')); assert.equal(p.data.badgeCollection.visibleBadges.length,catalogue.length - 2);
  p.showBadgeDetail(event('percival_assassinated'));
  assert.equal(p.data.selectedBadge.imageUrl,'https://test.invalid/assets/badges/percival_assassinated.png');
  p.showBadgeDetail(event('points')); assert.equal(p.data.selectedBadge.owned,false);
  await p.toggleOwnedBadge(event('points')); assert.equal(writes.length,0);
  p.chooseBadgeFilter(event('owned'));
  p.chooseBadgeFilter({currentTarget:{dataset:{category:'荣誉徽章'}}});
  assert.equal(p.data.badgeCollection.visibleBadges.length, 0);
  p.chooseBadgeFilter({currentTarget:{dataset:{category:'趣味徽章'}}});
  assert.equal(p.data.badgeCollection.visibleBadges.length, 2);
  p.showBadgeDetail(event('games'));
  await p.toggleOwnedBadge(event('games')); assert.equal(p.data.badgeCollection.equippedCount,1);
  assert.equal(p.data.badgeCollection.category, '趣味徽章');
  assert.equal(p.data.selectedBadge,null); assert.equal(writes[0].periodStart,current.periodStart);
  await p.toggleOwnedBadge(event('games')); assert.equal(p.data.badgeCollection.equippedCount,2);
  p.back(); assert.deepEqual(navigations,['back']);
});

test('徽章页忽略离开后的响应，保存失败清空旧资格并可刷新恢复', async () => {
  const { catalogue } = require('../miniprogram/badges');
  let release, mode = 'pending';
  const collection = {badges:[{...catalogue[0],equipped:true}],version:1,periodStart:1};
  const {p} = page('badges',{...apiBase,request:async (url,method) => {
    if (method === 'POST') throw new Error('状态已更新');
    if (mode === 'pending') return new Promise(resolve => release=resolve);
    return collection;
  }});
  p.onLoad(); const pending = p.onShow(); await new Promise(resolve => setImmediate(resolve));
  p.onHide(); release(collection); await pending; assert.equal(p.data.badgeCollection,null);
  mode='ready'; await p.onShow(); assert.equal(p.data.badgeCollection.ownedCount,1);
  await p.toggleOwnedBadge({currentTarget:{dataset:{id:'points'}}});
  assert.equal(p.data.badgeCollection,null); assert.match(p.data.badgeManagerError,/刷新/);
  await p.loadBadgeManager(); assert.equal(p.data.badgeCollection.ownedCount,1);
});

test('徽章缓存立即回显，后台刷新同步排名和详情，按会话及月界失效', async () => {
  const periodStart = Date.parse('2026-11-01T00:00:00+08:00');
  const periodEnd = Date.parse('2026-12-01T00:00:00+08:00');
  let now = periodEnd - 1;
  const timers = { Date: class extends Date { static now() { return now; } } };
  const storage = new Map([['session', 'first']]);
  const original = { periodStart, periodEnd, version: 1, badges: [{ id: 'games', equipped: true }] };
  let response = original;
  const { p } = page('badges', { ...apiBase, request: async () => response }, { storage, timers });
  const reopened = { ...p, data: structuredClone(p.data) };
  await p.onShow();
  p.onHide();
  const firstRender = p.data.badgeCollection;
  response = structuredClone(original);
  await p.onShow();
  assert.equal(p.data.badgeCollection, firstRender);
  p.onUnload();

  const refresh = deferred();
  response = refresh.promise;
  const returning = reopened.onShow();
  assert.equal(reopened.data.badgeCollection.slots[0].id, 'games');
  assert.equal(reopened.data.badgeManagerLoading, true);
  reopened.showBadgeDetail({ currentTarget: { dataset: { id: 'games' } } });
  refresh.resolve({ ...original, badges: [] });
  await returning;
  assert.equal(reopened.data.badgeCollection.ownedCount, 0);
  assert.equal(reopened.data.selectedBadge.owned, false);

  reopened.onHide();
  storage.set('session', 'second');
  response = original;
  const switched = reopened.onShow();
  assert.equal(reopened.data.badgeCollection, null);
  await switched;
  reopened.onHide();
  const lastMonth = deferred(), nextMonth = deferred();
  response = lastMonth.promise;
  const crossingMidnight = reopened.onShow();
  now = periodEnd;
  response = nextMonth.promise;
  lastMonth.resolve(original);
  await new Promise(setImmediate);
  assert.equal(reopened.data.badgeCollection, null);
  nextMonth.resolve({ ...original, periodStart: periodEnd, periodEnd: Date.parse('2027-01-01T00:00:00+08:00'), badges: [] });
  await crossingMidnight;
  assert.equal(reopened.data.badgeCollection.monthLabel, '2026年12月');
});

test('佩戴途中返回先等写入完成再刷新，短暂断网保留结果，登录失效清空', async () => {
  const now = Date.now(), storage = new Map([['session', 'first']]);
  const initial = { periodStart: now - 60000, periodEnd: now + 60000, version: 1, badges: [{ id: 'games', equipped: false }] };
  const saved = { ...initial, version: 2, badges: [{ id: 'games', equipped: true, slotIndex: 0 }] };
  const save = deferred(), reads = [];
  let response = initial, error;
  const { p } = page('badges', { ...apiBase, request: async (_, method) => {
    if (method === 'POST') return save.promise;
    reads.push(storage.get('session'));
    if (error) throw error;
    return response;
  } }, { storage });
  await p.onShow();
  const saving = p.toggleOwnedBadge({ currentTarget: { dataset: { id: 'games', slotIndex: 0 } } });
  p.onHide();
  const returning = p.onShow();
  await new Promise(setImmediate);
  assert.equal(reads.length, 1);
  response = saved;
  save.resolve(saved);
  await Promise.all([saving, returning]);
  assert.equal(reads.length, 2);
  assert.equal(p.data.badgeCollection.slots[0].id, 'games');
  p.onHide();
  error = Error('断网');
  const offline = p.onShow();
  assert.equal(p.data.badgeCollection.version, 2);
  await offline;
  assert.equal(p.data.badgeCollection.slots[0].id, 'games');
  error = Object.assign(Error('请重新登录'), { status: 401 });
  await p.loadBadgeManager();
  assert.equal(p.data.badgeCollection, null);
});

test('小程序满额替换等待确认，提交后按服务端返回的位置更新名片', async () => {
  const { catalogue } = require('../miniprogram/badges');
  const [points, games, overall, incoming] = catalogue;
  const periodStart = Date.UTC(2026, 10, 1), writes = [];
  const collection = { periodStart, version: 1, badges: [
    { id: points.id, equipped: true, slotIndex: 0 },
    { id: overall.id, equipped: true, slotIndex: 2 },
    { id: games.id, equipped: true, slotIndex: 1 },
    { id: incoming.id, equipped: false },
  ] };
  const { p } = page('badges', { ...apiBase, request: async (url, method, body) => {
    if (method !== 'POST') return collection;
    writes.push({ ...body });
    return { ...collection, version: 2, badges: [
      collection.badges[0], collection.badges[1], { id: games.id, equipped: false },
      { id: incoming.id, equipped: true, slotIndex: 1 },
    ] };
  } });
  const event = id => ({ currentTarget: { dataset: { id } } });
  p.onLoad();
  await p.onShow();
  p.showBadgeDetail(event(incoming.id));
  p.openBadgeReplacement();
  await p.confirmBadgePicker();
  p.chooseBadgePickerItem(event(games.id));
  assert.equal(p.data.badgePickerChoice.slotIndex, 1);
  p.closeBadgePicker();
  assert.equal(p.data.selectedBadge.id, incoming.id);
  assert.equal(p.data.badgePickerChoice, null);
  assert.equal(writes.length, 0);
  p.openBadgeReplacement();
  p.chooseBadgePickerItem(event(games.id));
  await p.confirmBadgePicker();
  assert.deepEqual(writes, [{ id: incoming.id, equipped: true, version: 1, periodStart, replaceId: games.id }]);
  assert.equal(p.data.badgeCollection.slots[1].id, incoming.id);
  assert.equal(p.data.badgePlaced.slotIndex, 1);
  assert.equal(p.data.badgePicker, '');
  assert.equal(p.data.selectedBadge, null);
});

test('从名片徽章快速替换会保留原位，连续替换只保留最新反馈', async () => {
  const timers = feedbackClock(), writes = [];
  const periodStart = 1;
  let badges = [{ id: 'games', equipped: true, slotIndex: 2 }, { id: 'points', equipped: false }];
  const { p } = page('badges', { ...apiBase, request: async (_, method, body) => {
    if (method === 'POST') {
      writes.push({ ...body });
      badges = [{ id: body.id, equipped: true, slotIndex: 2 }, { id: body.replaceId, equipped: false }];
    }
    return { periodStart, version: writes.length, badges };
  } }, { timers });
  const event = id => ({ currentTarget: { dataset: { id } } });
  await p.onShow();
  try {
    for (const [from, to] of [['games', 'points'], ['points', 'games']]) {
      p.showBadgeDetail(event(from));
      p.openBadgeReplacement();
      p.chooseBadgePickerItem(event(from));
      assert.equal(p.data.badgePickerChoice, null);
      p.chooseBadgePickerItem(event(to));
      p.closeBadgePicker();
      assert.equal(p.data.selectedBadge.id, from);
      p.openBadgeReplacement();
      await p.confirmBadgePicker();
      p.chooseBadgePickerItem(event(to));
      assert.equal(p.data.pickerDetails.outgoing.id, from);
      assert.equal(p.data.pickerDetails.incoming.id, to);
      assert.equal(p.data.pickerDetails.confirmLabel, '确认替换 · 位置 3');
      await Promise.all([p.confirmBadgePicker(), p.confirmBadgePicker()]);
      assert.equal(p.data.badgePlaced.id, to);
      assert.equal(p.data.badgeCollection.slots[2].id, to);
      assert.equal(timers.jobs.size, 1);
    }
    assert.deepEqual(writes, [
      { id: 'points', equipped: true, replaceId: 'games', periodStart, version: 0 },
      { id: 'games', equipped: true, replaceId: 'points', periodStart, version: 1 },
    ]);
    const [notice] = timers.jobs.values();
    assert.equal(notice.delay, 2500);
    notice.callback();
    assert.equal(p.data.badgePlaced, null);
  } finally {
    p.onUnload();
    assert.equal(timers.jobs.size, 0);
  }
});

test('小程序选择徽章先选中再佩戴，取消后清除选择，确认时写入指定空位', async () => {
  const collection = { periodStart: 1, version: 1, badges: [
    { id: 'games', equipped: true, slotIndex: 1 },
    { id: 'merlin_evade', equipped: false },
  ] };
  const writes = [];
  const { p } = page('badges', { ...apiBase, request: async (url, method, body) => {
    if (method !== 'POST') return collection;
    writes.push({ ...body });
    return { ...collection, version: 2, badges: [collection.badges[0], { id: body.id, equipped: true, slotIndex: body.slotIndex }] };
  } });
  const event = dataset => ({ currentTarget: { dataset } });
  p.onLoad();
  await p.onShow();
  p.openBadgePicker(event({ slot: 1 }));
  assert.equal(p.data.badgePicker, '');
  p.openBadgePicker(event({ slot: 2 }));
  p.chooseBadgePickerItem(event({ id: 'games' }));
  assert.equal(p.data.badgePickerChoice, null);
  p.chooseBadgePickerItem(event({ id: 'merlin_evade' }));
  assert.equal(p.data.badgePickerChoice.id, 'merlin_evade');
  p.closeBadgePicker();
  assert.equal(writes.length, 0);
  p.openBadgePicker(event({ slot: 2 }));
  await p.confirmBadgePicker();
  assert.equal(writes.length, 0);
  p.chooseBadgePickerItem(event({ id: 'merlin_evade' }));
  await Promise.all([p.confirmBadgePicker(), p.confirmBadgePicker()]);
  assert.deepEqual(writes, [{ id: 'merlin_evade', equipped: true, version: 1, periodStart: 1, slotIndex: 2 }]);
  assert.equal(p.data.badgePlaced.slotIndex, 2);
  assert.equal(p.data.badgePicker, '');
});

test('我的牌桌摘要不阻塞资料，优先已入座的进行中牌桌，忽略过期返回和失效房间', async () => {
  const oldRooms=deferred(); let roomReads=0;
  const room=(code,status,extra={})=>({code,status,available:true,isMember:true,capacity:12,boardName:'阿瓦隆 · 十二骑士',seat:null,lastEnteredAt:1,...extra});
  const {p}=page('me',{...apiBase,request:async url=>{
    if(url==='/api/me/rooms') return ++roomReads===1?oldRooms.promise:{rooms:[room('111111','playing'),room('222222','playing',{seat:4,lastEnteredAt:9}),room('333333','lobby',{seat:2,lastEnteredAt:99}),room('444444','playing',{seat:1,available:false,lastEnteredAt:999}),room('555555','playing',{seat:1,isMember:false,lastEnteredAt:999})]};
    return url.endsWith('/profile')?profile:url.endsWith('/stats')?emptyStats:{records:[],total:0};
  }});
  await p.load(); assert.equal(p.data.loading,false); assert.equal(p.data.profile.displayName,'林间'); assert.equal(p.data.currentRoom,null);
  await p.load(); await new Promise(setImmediate);
  assert.equal(p.data.currentRoom.code,'222222'); assert.equal(p.data.currentRoom.relationLabel,'我在 4 号');
  oldRooms.resolve({rooms:[room('666666','playing',{seat:1,lastEnteredAt:9999})]}); await new Promise(setImmediate);
  assert.equal(p.data.currentRoom.code,'222222');
  p.onUnload();
});

test('统计角色按最终阵营筛选，详情保留零分、负分与完整角色名称，刷新重读详情', async () => {
  let version=0;
  const data=()=>({...emptyStats,total:3,wins:1,winRate:33.3,
    byFaction:[{faction:'good',label:'好人阵营',total:2,wins:1,losses:1,winRate:50},{faction:'evil',label:'坏人阵营',total:1,wins:0,losses:1,winRate:0}],
    byRole:[{role:'蓝刀客·加赫雷斯',faction:'good',total:2,wins:1,winRate:50,score:{total:version?-2:0,games:1,average:version?-2:0}},
      {role:'蓝刀客·加赫雷斯',faction:'evil',total:1,wins:0,winRate:0}]});
  const {p}=page('stats',{...apiBase,request:async()=>data()});
  await p.load(); assert.equal(p.data.roleRows.length,2);
  assert.notEqual(p.data.roleRows[0].roleKey,p.data.roleRows[1].roleKey);
  p.filterRoles({currentTarget:{dataset:{faction:'evil'}}}); assert.equal(p.data.roleRows.length,1); assert.equal(p.data.roleRows[0].faction,'evil');
  p.filterRoles({currentTarget:{dataset:{faction:'invalid'}}}); assert.equal(p.data.roleFilter,'evil');
  p.filterRoles({currentTarget:{dataset:{faction:'good'}}});
  p.openRoleDetails({currentTarget:{dataset:{key:p.data.roleRows[0].roleKey}}});
  assert.equal(p.data.statsDetail.title,'蓝刀客·加赫雷斯'); assert.equal(p.data.statsDetail.score.total,0); assert.equal(p.data.statsDetail.scoreAverageLabel,'0.00');
  version++; await p.load(); assert.equal(p.data.roleFilter,'good'); assert.equal(p.data.statsDetail.score.total,-2);
  p.closeStatsDetails(); assert.equal(p.data.statsDetail,null);
  p.openFactionDetails({currentTarget:{dataset:{faction:'good'}}}); assert.equal(p.data.statsDetail.rateLabel,'50%'); assert.equal(p.data.statsDetail.losses,1);
});

test('统计详情返回只关闭面板，切页保持筛选和浏览位置，角色被更正移除后关闭旧详情', async () => {
  let empty=false;
  const stats={...emptyStats,total:1,wins:1,winRate:100,byFaction:[{faction:'third',label:'盗贼阵营',total:1,wins:1,losses:0,winRate:100}],byRole:[{role:'蓝盗贼',faction:'third',total:1,wins:1,winRate:100}]};
  const {p,navigations}=page('stats',{...apiBase,request:async url=>url.includes('/stats')?(empty?emptyStats:stats):{records:[],total:0,hasMore:false}},{home:true});
  await p.onLoad();p.filterRoles({currentTarget:{dataset:{faction:'third'}}});
  p.rememberScroll({currentTarget:{dataset:{tab:'records'}},detail:{scrollTop:260}});
  const open=()=>p.openRoleDetails({currentTarget:{dataset:{key:p.data.statistics.roleRows[0].roleKey}}});
  open();p.back();assert.equal(p.data.statistics.statsDetail,null);assert.equal(navigations.length,0);assert.equal(p.scrollPositions.records,260);
  open();await p.switchPanel('matches');assert.equal(p.data.statistics.statsDetail,null);
  await p.switchPanel('records');assert.equal(p.data.statistics.roleFilter,'third');assert.equal(p.data.scrollTops.records,260);
  open();empty=true;await p.load();assert.equal(p.data.statistics.statsDetail,null);assert.equal(p.data.statistics.roleFilter,'all');assert.equal(p.data.statistics.roleRows.length,0);
});

test('原生弹层测量使用最新键盘高度，关闭后或切换模式后忽略过期回调', () => {
  const callbacks=[];
  const {p}=page('lobby',apiBase,{wx:{createSelectorQuery(){
    const query={select(){return query;},boundingClientRect(){return query;},exec(callback){callbacks.push(callback);}};
    return query;
  }}});
  p.setData({loading:false,name:'子龙',nicknameSetup:false});
  const open=mode=>p.switchEntry({currentTarget:{dataset:{mode}}});
  const rects=[{width:390,height:844},{height:86},{height:800},{height:100}];
  p.setData({code:'062819'});
  open('join');
  const old=callbacks.pop();
  p.editEntryCode();
  p.entryKeyboardChange({detail:{height:320}});
  callbacks.pop()(rects);
  assert.equal(p.data.entryBodyHeight,250);
  old([{...rects[0]},{height:86},{height:100},{height:100}]);
  assert.equal(p.data.entryBodyHeight,250);
  p.entryKeyboardChange({detail:{height:0}});
  const closed=callbacks.pop();p.closeEntry();open('create');
  closed(rects);
  assert.equal(p.data.entryBodyHeight,0);
  callbacks.pop()(rects);
  assert.equal(p.data.entryBodyHeight,570);
  p.onHide();
  assert.equal(p.data.entryKeyboardHeight,0);
});

test('我的页展示上月战绩，确认失败可重试，已确认和退后台时忽略过期提醒响应', async () => {
  const notice = { month: '2026-10', previousMonth: '2026-09', previous: { total: 24, wins: 15, losses: 9, winRate: 62.5, points: 54, scoredGames: 20 } };
  let fail = true, pendingStats = null, writes = 0;
  const { p } = page('me', { ...apiBase, request: async (url, method, body) => {
    if (method === 'POST') { writes++; assert.equal(url, '/api/me/monthly-reset'); assert.equal(body.month, notice.month); if (fail) throw Error('连接失败'); return { month: notice.month }; }
    if (url === '/api/me/profile') return profile;
    if (url === '/api/me/stats') return pendingStats ? pendingStats.promise : { ...emptyStats, monthlyReset: notice };
    return { records: [], rooms: [] };
  } });
  await p.onShow(); assert.equal(p.data.monthlyReset.previous.rateLabel, '62.5%');
  await p.dismissMonthlyReset(); assert.equal(p.data.resetError, '连接失败'); assert.ok(p.data.monthlyReset);
  pendingStats = deferred(); const refresh = p.load(); await new Promise(resolve => setImmediate(resolve));
  fail = false; await p.dismissMonthlyReset(); assert.equal(p.data.monthlyReset, null);
  pendingStats.resolve({ ...emptyStats, monthlyReset: notice }); await refresh;
  assert.equal(p.data.monthlyReset, null); assert.equal(writes, 2);
  pendingStats = deferred(); const hiddenRead = p.load(); await new Promise(resolve => setImmediate(resolve)); p.onHide();
  pendingStats.resolve({ ...emptyStats, monthlyReset: notice }); await hiddenRead; assert.equal(p.data.monthlyReset, null);
});

test('积分榜默认本月并可切最近，刷新保留最近，其他榜仅支持全部和本月', async () => {
  const urls = [];
  const { p } = page('leaderboard', { ...apiBase, request: async url => {
    urls.push(url); const q = new URL('https://test.invalid' + url).searchParams;
    return rankResult(q.get('metric'), { period: q.get('period'), periodStart: Date.parse('2026-11-09T16:00:00Z'), availableMetrics: ['points','games','overall','good','evil'] });
  } });
  await p.onShow(); assert.match(urls[0], /metric=points&period=month/);
  await p.choosePeriod({ currentTarget: { dataset: { id: 'all' } } }); assert.equal(urls.length, 1);
  await p.choosePeriod({ currentTarget: { dataset: { id: 'recent' } } }); assert.match(urls.at(-1), /metric=points&period=recent/);
  assert.equal(p.data.board.dateLabel, '2026 年 11 月 10 日');
  await p.onShow(); assert.match(urls.at(-1), /metric=points&period=recent/);
  await p.chooseMetric({ currentTarget: { dataset: { id: 'games' } } }); assert.match(urls.at(-1), /period=month/);
  const reads = urls.length;
  await p.choosePeriod({ currentTarget: { dataset: { id: 'recent' } } }); assert.equal(urls.length, reads);
  await p.choosePeriod({ currentTarget: { dataset: { id: 'all' } } }); assert.match(urls.at(-1), /period=all/);
  await p.chooseMetric({ currentTarget: { dataset: { id: 'points' } } }); assert.match(urls.at(-1), /metric=points&period=month/);
});

test('小程序积分榜按年展开月份，列表、底栏与分享同步切换，重试和翻页保留月份', async () => {
  const urls = [], currentMonth = '2028-01', pending = deferred();
  let failDecember = true;
  const { p, navigations } = page('leaderboard', { ...apiBase, request: async url => {
    urls.push(url);
    const params = new URL('https://test.invalid' + url).searchParams;
    const month = params.get('month') || currentMonth;
    if (month === '2027-11') return pending.promise;
    if (month === '2027-12' && failDecember) throw Error('网络中断');
    const rank = month === currentMonth ? 1 : 2, points = rank === 1 ? 9 : 5;
    const row = { publicId: 'player-' + urls.length, nickname: '我', rank, points, total: 1 };
    return rankResult('points', { currentMonth, month, period: 'month', rows: [row], me: { ...row, status: 'ranked' },
      hasMore: true, nextOffset: 20, version: 'page-version' });
  } });
  const tap = id => ({ currentTarget: { dataset: { id } } });
  const open = () => p.choosePeriod(tap('month'));
  const snapshot = () => [p.data.monthLabel, p.data.board.rows[0].value, p.data.board.me.value, p.data.board.me.placeLabel];
  await p.onShow();
  assert.deepEqual(snapshot(), ['1月', '9', '9', '第 1 名']);
  open();
  assert.equal(p.data.monthGroups[0].months.length, 1);
  assert.equal(p.data.monthGroups[1].months[0].id, '2027-12');
  p.loadEarlierMonths();
  assert.deepEqual(Array.from(p.data.monthGroups[2].months, item => item.id), ['2026-12', '2026-11', '2026-10']);
  p.loadEarlierMonths();
  assert.deepEqual(Array.from(p.data.monthGroups, group => group.year), [2028, 2027, 2026]);
  const late = p.chooseMonth(tap('2027-11'));
  assert.equal(p.data.monthMenuOpen, false);
  assert.deepEqual(snapshot(), ['1月', '9', '9', '第 1 名']);
  open(); await p.chooseMonth(tap('2027-12'));
  assert.equal(p.data.error, '网络中断'); assert.equal(p.data.monthLabel, '1月');
  failDecember = false; await p.retry();
  pending.resolve(rankResult('points')); await late;
  assert.deepEqual(snapshot(), ['2027年12月', '5', '5', '第 2 名']);
  assert.equal(p.data.error, '');
  p.shareLeaderboard(); assert.match(navigations.at(-1), /period=month&month=2027-12/);
  await p.loadMore(); assert.match(urls.at(-1), /month=2027-12&offset=20&version=page-version/);
  open(); assert.equal(p.data.monthScrollTarget, 'month-2027-12');
  await p.chooseMonth(tap(currentMonth)); assert.doesNotMatch(urls.at(-1), /[?&]month=/);
  assert.deepEqual(snapshot(), ['1月', '9', '9', '第 1 名']);
});

test('看过历史月后，从最近点月份直接回到当月，再点才展开月份列表', async () => {
  const urls = [], currentMonth = '2026-12';
  const { p } = page('leaderboard', { ...apiBase, request: async url => {
    urls.push(url);
    const params = new URL('https://test.invalid' + url).searchParams;
    return rankResult('points', { period: params.get('period'), month: params.get('month') || currentMonth, currentMonth });
  } });
  const tap = id => ({ currentTarget: { dataset: { id } } });
  await p.onShow();
  p.choosePeriod(tap('month'));
  await p.chooseMonth(tap('2026-11'));
  assert.equal(p.data.monthLabel, '11月');
  await p.choosePeriod(tap('recent'));
  assert.equal(p.data.monthLabel, '12月');
  await p.choosePeriod(tap('month'));
  assert.equal(urls.at(-1), '/api/leaderboard?metric=points&period=month');
  assert.equal(p.data.board.period, 'month');
  assert.equal(p.data.monthMenuOpen, false);
  const reads = urls.length;
  p.choosePeriod(tap('month'));
  assert.equal(p.data.monthMenuOpen, true);
  assert.equal(p.data.monthGroups.length, 1);
  assert.deepEqual(Array.from(p.data.monthGroups[0].months, item => item.id), ['2026-12', '2026-11', '2026-10']);
  await p.chooseMonth(tap('2026-09'));
  assert.equal(urls.length, reads);
  await p.chooseMonth(tap('2026-10'));
  assert.equal(p.data.monthLabel, '10月');
});

test('最近积分切换失败可重试，翻页和旧服务回退使用有效周期', async () => {
  const urls = []; let failRecent = true, unavailable = false;
  const { p } = page('leaderboard', { ...apiBase, request: async url => {
    urls.push(url); const q = new URL('https://test.invalid' + url).searchParams;
    if (q.get('period') === 'recent' && failRecent) throw Error('断线');
    if (q.get('metric') === 'points' && unavailable) throw Object.assign(Error('排行榜参数无效'), { status: 400 });
    return rankResult(q.get('metric'), { period: q.get('period'), hasMore: true, nextOffset: 20, version: 'recent-version' });
  } });
  await p.onShow();
  await p.choosePeriod({ currentTarget: { dataset: { id: 'recent' } } });
  assert.equal(p.data.period, 'month'); assert.equal(p.data.board.period, 'month');
  failRecent = false; await p.retry(); assert.equal(p.data.period, 'recent');
  await p.loadMore(); assert.match(urls.at(-1), /period=recent&offset=20&version=recent-version/);
  unavailable = true; await p.load();
  assert.match(urls.at(-1), /metric=games&period=month/); assert.equal(p.data.metric, 'games');
});

test('徽章详情按内容测量高度并适配窗口，忽略关闭后的测量结果', async () => {
  const {catalogue}=require('../miniprogram/badges');
  const {p}=page('badges',{...apiBase,request:async()=>({badges:[{...catalogue[1],equipped:true}],periodStart:1})},{wx:{getWindowInfo:()=>({windowHeight:600})}});
  p.onLoad();await p.onShow();
  let measure;
  p.createSelectorQuery=()=>({select:()=>({boundingClientRect:callback=>{measure=callback;return {exec(){}};}})});
  const open=()=>p.showBadgeDetail({currentTarget:{dataset:{id:catalogue[1].id}}});
  open();measure({height:420});assert.equal(p.data.badgeDetailHeight,420);
  p.onResize();measure({height:900});assert.equal(p.data.badgeDetailHeight,540);
  open();const stale=measure;p.closeBadgeDetail();stale({height:420});assert.equal(p.data.badgeDetailHeight,0);
  open();p.onHide();assert.equal(p.data.selectedBadge,null);
});

test('小程序 A 概览与 C 确认面板分开，取消不提交，网络未确认重用原请求', async () => {
  const raw = { month: '2026-10', version: 'a'.repeat(64), summary: { records: 2, validGames: 1, funGames: 1, scoredGames: 1, adjustments: 1, points: -4 } };
  const posts = [];
  let first = true, cleared = false;
  const personal = { matchesPreview: {}, sequence: 0, updateChangedData(patch) { this.patch = patch; } };
  const { p } = page('data-management', { ...apiBase, request: async (url, method, body, id) => {
    if (method === 'POST') {
      posts.push([body, id]); cleared = true;
      if (first) { first = false; throw Error('网络未确认'); }
      return { month: '2026-10' };
    }
    return url.includes('?') ? raw : { months: cleared ? [] : ['2026-10', '2026-09'], currentMonth: '2026-10' };
  } }, { storage: new Map([['session', 'same-account']]), pages: [{ personalController: personal }] });
  p.onLoad(); await p.onShow();
  assert.equal(p.data.preview.label, '2026 年 10 月');
  assert.equal(p.data.preview.metrics[2].negative, true); assert.equal(p.data.preview.metrics[2].label, '本月积分');
  await p.confirmClearRecords(); assert.equal(posts.length, 0);
  p.clearRecords(); assert.equal(p.data.confirming, true); assert.equal(posts.length, 0);
  await p.chooseMonth({ detail: { value: 1 } }); assert.equal(p.data.month, '2026-10');
  p.closeConfirmation(); assert.equal(p.data.confirmation, null); assert.equal(posts.length, 0);
  p.clearRecords(); await p.confirmClearRecords(); assert.equal(p.data.pending, true); assert.equal(p.data.confirming, true);
  p.closeConfirmation(); p.clearRecords();
  assert.equal(p.data.confirmation.version, raw.version);
  await p.confirmClearRecords(); assert.deepEqual(posts[0], posts[1]);
  assert.equal(p.data.pending, false); assert.equal(p.data.confirming, false); assert.match(p.data.notice, /已清除/);
  assert.equal(personal.matchesPreview, null); assert.equal(personal.patch.stats, null);
});
test('小程序切后台取消未提交确认，迟到预览隔离，数据冲突后必须重新核对', async () => {
  let release;
  const { p: slow } = page('data-management', { ...apiBase, request: () => new Promise(resolve => { release = resolve; }) });
  slow.onLoad(); const loading = slow.onShow(); await new Promise(resolve => setImmediate(resolve));
  slow.onHide(); release({ months: ['2026-10'], currentMonth: '2026-10' }); await loading;
  assert.equal(slow.data.preview, null);
  let version = 'a'.repeat(64), posts = 0;
  const { p } = page('data-management', { ...apiBase, request: async (url, method) => {
    if (method === 'POST') { posts++; version = 'b'.repeat(64); throw Object.assign(Error('该月数据已变化'), { status: 409 }); }
    return url.includes('?') ? { month: '2026-10', version, summary: { records: 1, validGames: 1, funGames: 0, scoredGames: 1, adjustments: 0, points: 1 } } : { months: ['2026-10'], currentMonth: '2026-10' };
  } });
  p.onLoad(); await p.onShow(); p.clearRecords(); p.onHide();
  assert.equal(p.data.confirmation, null); assert.equal(p.data.confirming, false);
  await p.confirmClearRecords(); assert.equal(posts, 0);
  await p.onShow(); p.clearRecords(); await p.confirmClearRecords();
  assert.equal(p.data.preview.version, version); assert.equal(p.data.pending, false); assert.equal(p.data.confirming, false);
  await p.confirmClearRecords(); assert.equal(posts, 1);
  p.clearRecords(); await p.confirmClearRecords(); assert.equal(posts, 2);
});
test('小程序确认面板防止重复提交，测量适配小屏且关闭后忽略迟到测量', async () => {
  let resolvePost, measure;
  const raw = { month: '2026-09', version: 'a'.repeat(64), summary: { records: 1, validGames: 1, funGames: 0, scoredGames: 1, adjustments: 0, points: 10 } };
  const { p } = page('data-management', { ...apiBase, request: async (url, method) => {
    if (method === 'POST') return new Promise(resolve => { resolvePost = resolve; });
    return url.includes('?') ? raw : { months: ['2026-09'], currentMonth: '2026-10' };
  } }, { wx: { getWindowInfo: () => ({ windowHeight: 400 }) } });
  p.onLoad(); await p.onShow(); assert.equal(p.data.preview.metrics[2].label, '该月积分'); assert.equal(p.data.preview.isCurrent, false);
  p.createSelectorQuery = () => { const q = { select() { return q; }, boundingClientRect() { return q; }, exec(fn) { measure = fn; } }; return q; };
  p.clearRecords(); measure([{ height: 500 }, { height: 100 }, { height: 110 }]); assert.equal(p.data.confirmationBodyHeight, 148);
  const late = measure; p.closeConfirmation(); late([{ height: 300 }, { height: 100 }, { height: 110 }]); assert.equal(p.data.confirmationBodyHeight, 0);
  p.clearRecords(); const saving = p.confirmClearRecords();
  assert.equal(p.data.saving, true); const original = p.pending;
  await p.confirmClearRecords(); assert.equal(p.pending, original);
  p.closeConfirmation(); assert.equal(p.data.confirming, true);
  resolvePost({}); await saving; assert.equal(p.data.confirming, false);
});

test('趣味次数筛选覆盖反向称号，切换标签和刷新后保留筛选，清空可回到全部', async () => {
  const { p } = page('stats', { ...apiBase, request: async () => require('./helpers/fun-copy-fixtures').stats }, { home: true });
  await p.onLoad({ tab: 'fun' });
  const select = filter => p.filterFun({ currentTarget: { dataset: { filter } } });
  select('counted');
  assert.equal(p.data.statistics.funFilter, 'counted');
  assert.equal(p.data.statistics.stats.fun.recordedCount, 1);
  assert.equal(p.data.statistics.stats.fun.recordedTiles[0].id, 'knife_ally');
  await p.switchPanel('records'); await p.switchPanel('fun'); await p.load();
  assert.equal(p.data.statistics.funFilter, 'counted');
  select('invalid'); assert.equal(p.data.statistics.funFilter, 'counted');
  select('all'); assert.equal(p.data.statistics.stats.fun.tiles.length, 49);
  assert.equal(p.data.statistics.stats.fun.tiles.find(tile => tile.id === 'reverse_guard').stateLabel, '暂无该身份记录');
  assert.equal(p.data.statistics.stats.fun.tiles.find(tile => tile.id === 'merlin_evade').stateLabel, '暂无相关记录');
  assert.equal(p.data.statistics.funFilter, 'all');
  p.onUnload();
});

test('趣味卡片打开说明不切换标签或请求对局，防止重复弹窗；只有箭头进入对局', async () => {
  const rows=[{metric:'survival_knifed',mode:'knights',role:'all',role_label:'玩家',match_id:'m',status:'known',count:4,opportunities:0}];
  const requests=[],dialogs=[]; let dismiss;
  const {p}=page('stats',{...apiBase,request:async url=>{requests.push(url);return url.includes('/stats')?{...emptyStats,fun:require('../server/fun').aggregate(rows)}:{records:[],total:0};}}, {home:true,wx:{showModal:options=>{dialogs.push(options);return new Promise(resolve=>dismiss=resolve)}}});
  await p.onLoad({tab:'fun'});
  const tile=p.data.statistics.stats.fun.tiles.find(tile => tile.id === 'survival_knifed');
  const pending=p.openFunDetails({currentTarget:{dataset:{key:tile.key}}});
  await p.openFunDetails({currentTarget:{dataset:{key:tile.key}}});
  assert.equal(dialogs.length,1); assert.equal(dialogs[0].title,'全民公敌'); assert.match(dialogs[0].content,/不含枪和决斗/);
  assert.equal(p.data.tab,'fun'); assert.equal(p.data.historyStarted,false); assert.equal(requests.length,1);
  dismiss({confirm:true}); await pending;
  assert.equal(p.statisticsController.funInfoOpen,false);
  await p.openFunMatches({currentTarget:{dataset:{url:tile.url}}});
  assert.equal(p.data.tab,'matches'); assert.equal(dialogs.length,1);
  assert.match(requests.at(-1),/fun=survival_knifed&mode=knights/);
  p.onUnload();
});

test('从名片打开全部徽章，返回同一位玩家时重新读取数量', async () => {
  const id = '12345678-1234-1234-1234-123456789abc';
  const { p, navigations } = page('leaderboard', { ...apiBase, request: async () => ({
    player: { id, name: '大V', badges: [], ownedBadgeCount: 5 }, status: 'available',
    stats: { byFaction: [], winRate: null },
  }) });
  p.setData({ loading: false, board: { rows: [{ publicId: id, nickname: '大V' }] } });
  await p.openRankPlayerCard({ currentTarget: { dataset: { id } } });
  p.openPlayerCollection();
  assert.deepEqual(navigations, ['/pages/badges/player?scope=leaderboard&id=' + id]);
  p.onHide();
  await p.onShow();
  assert.equal(p.data.playerCard.id, id);
  assert.equal(p.data.playerCard.ownedBadgeCount, 5);
  assert.equal(p.data.playerCard.badges.length, 0);
});
