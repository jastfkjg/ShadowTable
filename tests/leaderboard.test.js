const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { Store } = require('../server/store');
const { readProfile, saveProfile } = require('../server/profile');
const { Leaderboard, periodRange } = require('../server/leaderboard');
const { readBadges } = require('../server/badges');
const { createApp } = require('../server/app');
const NOW = Date.parse('2026-09-28T08:00:00Z');
function profile(store, uid, visible = true, nickname = uid.split(':')[1]) {
  return store.transaction(() => saveProfile(store, uid, {nickname, version:readProfile(store,uid).version, leaderboardVisible:visible}));
}
function games(store, uid, total, wins, { faction = 'good', endedAt = NOW - 1000, excluded = false } = {}) {
  store.transaction(() => {
    for (let i = 0; i < total; i++) store.archiveMatch({id:randomUUID(),board:'classic',boardName:'经典',capacity:9,endedAt,
      source:i % 2 ? 'manual' : 'system',winner:excluded ? null : 'good',excludedReason:excluded ? '未登记胜负' : null,
      players:[{uid,name:'历史昵称',role:'本人角色',faction,outcome:excluded ? 'excluded' : i < wins ? 'win' : 'loss'}]});
  });
}
const query = (board, uid, text = '') => board.read(uid, new URLSearchParams(text), NOW);
test('8 人及以下历史对局不计入榜单或徽章，9 人局计入并保留个人记录', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shadow-rank-min-players-')), path = join(dir, 'db.sqlite');
  const uid = 'wx:me', smallOnly = 'wx:small-only';
  let store = new Store(path, { clock: () => NOW });
  const earlier = NOW - 86400000;
  const archive = (uid, capacity, endedAt, points, hit) => store.archiveMatch({
    id: randomUUID(), board: capacity === 9 ? 'classic-court' : 'classic', capacity, endedAt, winner: hit ? 'evil' : 'good',
    honorResult: { status: 'settled', mvp: hit ? [] : [{ seat: 1, votes: 3 }], svp: hit ? [{ seat: 1, votes: 3 }] : [] },
    funFacts: { terminal: { reason: 'assassination', target: hit ? 1 : 2, hit, merlins: [uid] }, events: [] },
    players: [{ uid, seat: 1, roleId: 'merlin', role: '梅林', faction: 'good', outcome: hit ? 'loss' : 'win',
      score: { status: 'scored', total: points, breakdown: [] } },
    ...Array.from({ length: capacity - 1 }, (_, index) => ({ uid: 'test:' + index, seat: index + 2 }))],
  });
  try {
    archive(uid, 9, earlier, 4, false);
    archive(uid, 8, NOW - 1000, 100, true);
    archive(smallOnly, 5, NOW - 1000, 150, false);
    store.close();
    store = new Store(path, { clock: () => NOW });
    const board = new Leaderboard(store);
    for (const period of ['month', 'all']) for (const metric of ['games', 'overall', 'good']) {
      const result = query(board, uid, `metric=${metric}&period=${period}&nearby=1`);
      assert.equal(result.minPlayers, 9);
      assert.deepEqual(result.rows.map(row => [row.isSelf, row.total, row.wins]), metric === 'games' ? [[true, 1, 1]] : []);
      assert.equal(result.me.total, 1);
      assert.deepEqual(result.nearby, result.rows);
    }
    const points = query(board, uid, 'metric=points');
    assert.deepEqual(points.rows.map(row => [row.isSelf, row.points]), [[true, 4]]);
    assert.equal(query(board, smallOnly, 'metric=points').me.status, 'no_games');
    const recent = query(board, uid, 'metric=points&period=recent');
    assert.equal(recent.periodStart, Date.parse('2026-09-27T06:00:00+08:00'));
    assert.equal(recent.me.points, 4);
    for (const sort of ['count', 'rate']) {
      const result = query(board, uid, 'metric=fun_merlin_evade&mode=classic&sort=' + sort);
      assert.deepEqual(result.rows.map(row => [row.isSelf, row.count, row.opportunities, row.rate]), [[true, 1, 1, 100]]);
    }
    assert.equal(query(board, uid, 'metric=fun_honor_mvp').me.count, 1);
    assert.equal(query(board, uid, 'metric=fun_honor_svp').me.count, 0);
    const badges = readBadges(store, uid).badges.map(badge => badge.id);
    for (const badge of ['points', 'games', 'overall', 'merlin_evade']) assert.ok(badges.includes(badge));
    assert.ok(!badges.includes('merlin_hit'));
    assert.deepEqual(readBadges(store, smallOnly).badges, []);
    assert.equal(store.playerScore(uid).points, 104);
    assert.equal(store.matchesFor(uid).total, 2);
    const personal = store.funFor(uid).metrics;
    assert.equal(personal.find(row => row.id === 'honor_svp').count, 1);
    assert.equal(personal.find(row => row.id === 'merlin_evade').opportunities, 2);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test('排行榜战绩卡鉴权、汇总全部历史，关闭榜单展示仍可查看战绩', async () => {
  const app=createApp({database:':memory:',clock:()=>NOW});
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+app.server.address().port;
  const owner='wx:rank-card-owner', viewer='guest:rank-card-viewer';
  const tokens=new Map([[owner,'c'.repeat(64)],[viewer,'d'.repeat(64)]]);
  const get=async(path,uid)=>{
    const res=await fetch(base+path,{headers:uid?{Authorization:'Bearer '+tokens.get(uid)}:{}});
    return {status:res.status,cache:res.headers.get('cache-control'),data:await res.json()};
  };
  try {
    for(const [uid,token] of tokens)app.store.addSession(createHash('sha256').update(token).digest('hex'),uid);
    profile(app.store,owner,true,'公开昵称');
    games(app.store,owner,2,1);
    games(app.store,owner,3,2,{faction:'evil',endedAt:Date.parse('2026-08-01T00:00:00Z')});
    games(app.store,owner,1,0,{excluded:true});
    assert.equal(readProfile(app.store,owner).roomStatsVisible,false);
    const month=(await get('/api/leaderboard?metric=games&period=month',viewer)).data;
    assert.equal(month.rows[0].total,2);
    const id=month.rows[0].publicId, path='/api/leaderboard/players/'+id+'/stats';
    assert.equal((await get(path)).status,401);
    const card=await get(path,viewer);
    assert.equal(card.status,200);assert.equal(card.cache,'no-store');
    const collectionPath = path.replace('/stats','/badges');
    const collection = await get(collectionPath,viewer);
    assert.equal(collection.status,200); assert.equal(collection.cache,'no-store');
    assert.equal((await get(collectionPath)).status,401);
    assert.deepEqual(card.data.player,{id,name:'公开昵称',avatarUrl:null,badges:card.data.player.badges,ownedBadgeCount:collection.data.badges.length,badgesLimited:false});
    assert.deepEqual(collection.data.badges.filter(b=>b.equipped).map(b=>b.id),card.data.player.badges.map(b=>b.id));
    app.store.badgeRanks.setVisibility(owner,'fun',{visible:false});
    const limited=(await get(collectionPath,viewer)).data;
    assert.equal(limited.limited,true); assert.ok(!limited.badges.some(b=>b.id==='games'));
    const limitedCard=(await get(path,viewer)).data.player;
    assert.equal(limitedCard.ownedBadgeCount,limited.badges.length); assert.equal(limitedCard.badgesLimited,true);
    assert.deepEqual((await get(collectionPath,owner)).data.badges,collection.data.badges);
    app.store.badgeRanks.setVisibility(owner,'fun',{visible:true});
    assert.deepEqual(card.data.player.badges.map(b=>b.id),['games','alternating_streak']);
    assert.equal(card.data.stats.total,5);assert.equal(card.data.stats.wins,3);assert.equal(card.data.stats.winRate,60);
    assert.equal(card.data.stats.byFaction.length,2);
    assert.deepEqual(Object.keys(card.data.stats).sort(),['byFaction','scoreTotal','total','winRate','wins']);
    assert.doesNotMatch(JSON.stringify(card.data),/wx:|guest:|本人角色|历史昵称|records|recent|excluded|membership/);
    app.store.transaction(()=>saveProfile(app.store,owner,{nickname:'公开昵称',version:readProfile(app.store,owner).version,leaderboardVisible:false,roomStatsVisible:true}));
    const hidden=await get(path,viewer);
    assert.equal(hidden.status,200);assert.equal(hidden.cache,'no-store');
    assert.deepEqual(hidden.data,{...card.data,player:{...card.data.player,badges:[],ownedBadgeCount:0}});
    assert.equal((await get('/api/leaderboard?metric=games',viewer)).data.rows.length,0);
    assert.equal((await get(path,owner)).status,200);
    const missing=await get('/api/leaderboard/players/'+randomUUID()+'/stats',viewer);
    assert.equal(missing.status,404);assert.equal(missing.data.player,undefined);
    for(const uid of ['guest:hidden-target','test:hidden-target']) {
      profile(app.store,uid,false);
      const publicId=app.store.db.prepare('SELECT public_id FROM profiles WHERE uid=?').get(uid).public_id;
      const value=await get('/api/leaderboard/players/'+publicId+'/stats',viewer);
      assert.equal(value.status,200);assert.equal(value.data.status,uid.startsWith('test:')?'untracked':'available');
    }
  } finally {await new Promise(resolve=>app.server.close(resolve));app.store.close();}
});
test('微信、开发账号满足门槛后自动上榜，陪测和游客不参与五榜且不公开牌桌昵称', () => {
  const store=new Store(':memory:');
  try {
    const board=new Leaderboard(store), uids=['wx:new','dev:new','guest:new','test:new'];
    const original=readProfile(store,'wx:new');
    const empty=query(board,'guest:viewer');
    assert.equal(empty.rows.length,0);
    for(let i=0;i<10;i++) for(const faction of ['good','evil']) store.transaction(()=>store.archiveMatch({
      id:randomUUID(),board:'classic',capacity:9,endedAt:NOW-1000,players:uids.map(uid=>({
        uid,name:'不应公开的牌桌昵称',faction,outcome:'win',score:{status:'scored',total:3,breakdown:[]},
      })),
    }));
    assert.deepEqual(readProfile(store,'wx:new'),original);
    const ids=new Map();
    for(const metric of ['points','games','overall','good','evil']) for(const uid of uids.filter(uid=>/^(wx|dev):/.test(uid))) {
      const result=query(board,uid,'metric='+metric);
      assert.equal(result.eligibleCount,2);
      assert.equal(result.me.status,'ranked');assert.equal(result.me.rank,1);
      const own=result.rows.find(row=>row.isSelf);
      assert.ok(own);assert.equal(own.nickname,'新朋友');assert.match(own.publicId,/^[\da-f-]{36}$/);
      if(ids.has(uid)) assert.equal(own.publicId,ids.get(uid));
      else ids.set(uid,own.publicId);
      assert.doesNotMatch(JSON.stringify(result),/wx:|dev:|guest:|test:|牌桌昵称/);
    }
    assert.notEqual(query(board,'wx:new').version,empty.version);
    for (const metric of ['points','games','overall','good','evil']) for (const period of ['all','month']) {
      const companion=query(board,'test:new','metric='+metric+'&period='+period+'&nearby=1');
      assert.equal(companion.me.status,'unsupported');
      assert.equal(companion.me.rank,null);
      assert.equal(companion.me.total,0);
      assert.deepEqual(companion.nearby,[]);
      assert.ok(companion.rows.every(row=>!row.isSelf));
    }
    profile(store,'test:new',true,'陪测玩家');
    assert.equal(query(board,'wx:new').rows.some(row=>row.nickname==='陪测玩家'),false);
    assert.equal(query(board,'guest:new').me.status,'unsupported');
    assert.equal(store.db.prepare('SELECT count(*) AS n FROM profiles').get().n,3);
    profile(store,'wx:new',false);
    games(store,'wx:new',1,1);
    assert.equal(query(board,'wx:new').me.status,'hidden');
    assert.equal(query(board,'dev:new').eligibleCount,1);
  } finally {store.close();}
});
test('默认公开资料与战绩同事务回滚，重复归档不改变公开ID或榜单缓存', () => {
  const store=new Store(':memory:');
  try {
    const board=new Leaderboard(store), first=query(board,'wx:new');
    const record={id:randomUUID(),board:'classic',capacity:9,endedAt:NOW,players:[{uid:'wx:new',faction:'good',outcome:'win'}]};
    assert.throws(()=>store.transaction(()=>{store.archiveMatch(record);throw Error('rollback');}));
    assert.equal(store.db.prepare('SELECT count(*) AS n FROM profiles').get().n,0);
    assert.deepEqual(query(board,'wx:new'),first);
    store.transaction(()=>store.archiveMatch(record));
    const ranked=query(board,'wx:new');
    assert.equal(ranked.me.rank,1);
    store.transaction(()=>store.archiveMatch(record));
    assert.deepEqual(query(board,'wx:new'),ranked);
    store.transaction(()=>saveProfile(store,'wx:new',{nickname:'新昵称',version:0}));
    const renamed=query(board,'wx:new');
    assert.equal(renamed.rows[0].publicId,ranked.rows[0].publicId);
    assert.equal(renamed.rows[0].nickname,'新昵称');
  } finally {store.close();}
});
test('重启补齐已有战绩但无资料的账号，保留主动隐藏设置且公开ID跨重启稳定', () => {
  const dir=mkdtempSync(join(tmpdir(),'shadow-rank-missing-')),path=join(dir,'db.sqlite');
  let store=new Store(path);
  try {
    profile(store,'wx:hidden',false);
    for(const uid of ['wx:missing','dev:missing','guest:missing','test:missing','wx:hidden']) games(store,uid,1,1);
    // Reproduce databases written before archives initialized public profiles.
    store.db.prepare("DELETE FROM profiles WHERE uid IN ('wx:missing','dev:missing','test:missing')").run();
    const hidden=store.db.prepare("SELECT * FROM profiles WHERE uid='wx:hidden'").get();
    store.close();store=new Store(path);
    const first=query(new Leaderboard(store),'wx:missing');
    assert.equal(first.me.rank,1);assert.equal(first.rows.length,2);
    assert.equal(first.rows[0].nickname,'新朋友');
    assert.equal(readProfile(store,'wx:missing').version,0);
    assert.equal(readProfile(store,'wx:hidden').leaderboardVisible,false);
    assert.deepEqual(store.db.prepare("SELECT * FROM profiles WHERE uid='wx:hidden'").get(),hidden);
    const ids=first.rows.map(row=>row.publicId);
    store.close();store=new Store(path);
    assert.deepEqual(query(new Leaderboard(store),'wx:missing').rows.map(row=>row.publicId),ids);
    assert.equal(store.db.prepare('SELECT count(*) AS n FROM profiles').get().n,3);
  } finally {store?.close();rmSync(dir,{recursive:true,force:true});}
});
test('开发账号默认公开并参与四榜，关闭后隐藏；游客仍不能公开', () => {
  const store=new Store(':memory:');
  try {
    const board=new Leaderboard(store);
    assert.equal(query(board,'dev:me').me.status,'no_games');
    assert.equal(readProfile(store,'dev:me').leaderboardVisible,true);
    store.transaction(()=>saveProfile(store,'dev:me',{nickname:'开发玩家',version:0}));
    games(store,'dev:me',10,10);games(store,'dev:me',10,0,{faction:'evil'});
    for(const metric of ['games','overall','good','evil']) {
      const result=query(board,'dev:me','metric='+metric);
      assert.equal(result.me.status,'ranked');assert.equal(result.me.rank,1);
      assert.equal(result.rows[0].nickname,'开发玩家');assert.equal(result.rows[0].isSelf,true);
    }
    profile(store,'dev:me',false);
    assert.equal(query(board,'dev:me').rows.length,0);
    assert.equal(query(board,'dev:me').me.total,20);
    assert.equal(readProfile(store,'guest:me').leaderboardVisible,false);
    assert.throws(()=>profile(store,'guest:me',true),/微信、开发或陪测账号/);
  } finally {store.close();}
});
test('四榜复用有效归档：最终阵营、第三阵营、手动/系统来源和门槛一致；隐藏及游客不公开', () => {
  const store = new Store(':memory:');
  try {
    const board = new Leaderboard(store);
    profile(store,'wx:me'); profile(store,'wx:hidden',false); profile(store,'guest:guest',false);
    games(store,'wx:me',12,8); games(store,'wx:me',9,6,{faction:'evil'}); games(store,'wx:me',3,1,{faction:'third'});
    games(store,'wx:me',10,10,{excluded:true}); games(store,'wx:hidden',30,30); games(store,'guest:guest',30,30);
    const all = query(board,'wx:me','metric=overall');
    assert.equal(all.rows.length,1); assert.equal(all.rows[0].nickname,'me'); assert.equal(all.me.total,24); assert.equal(all.me.wins,15); assert.equal(all.me.winRate,62.5);
    assert.equal(all.me.status,'ranked'); assert.equal(all.me.rank,1);
    assert.equal(all.rows[0].isSelf,true); assert.equal(query(board,'guest:guest','metric=overall').rows[0].isSelf,false);
    assert.equal(store.statsFor('wx:me').total,all.me.total);
    const good = query(board,'wx:me','metric=good');
    assert.equal(good.me.total,12); assert.equal(good.me.winRate,66.7); assert.equal(good.rows.length,1);
    const evil = query(board,'wx:me','metric=evil');
    assert.equal(evil.me.total,9); assert.equal(evil.me.status,'not_enough'); assert.equal(evil.me.remaining,1); assert.equal(evil.me.rank,null);
    assert.equal(query(board,'wx:hidden').me.status,'hidden');
    assert.equal(query(board,'guest:guest').me.status,'unsupported');
    profile(store,'wx:new'); assert.equal(query(board,'wx:new').me.status,'no_games');
    assert.equal(query(board,'wx:new','metric=overall').me.winRate,null);
    const publicJson=JSON.stringify(all);
    assert.doesNotMatch(publicJson,/wx:|guest:|"uid"|openid|历史昵称|本人角色|"source"|"match_id"/);
    assert.match(all.rows[0].publicId,/^[\da-f-]{36}$/);
  } finally { store.close(); }
});
test('总胜率和阵营胜率第十局上榜，零胜也参与，局数榜首局可见', () => {
  const store = new Store(':memory:');
  try {
    const board = new Leaderboard(store);
    for (const [uid,faction,wins] of [['wx:good','good',0],['wx:evil','evil',9]]) {
      games(store,uid,9,wins,{faction});
      assert.equal(query(board,uid,'metric=games').me.status,'ranked');
      for (const metric of ['overall',faction]) {
        const result=query(board,uid,'metric='+metric+'&nearby=1');
        assert.equal(result.threshold,10); assert.equal(result.me.status,'not_enough');
        assert.equal(result.me.remaining,1); assert.equal(result.me.rank,null);
        assert.ok(!result.rows.some(row => row.isSelf)); assert.deepEqual(result.nearby,[]);
      }
      games(store,uid,1,wins ? 1 : 0,{faction});
      for (const metric of ['overall',faction]) {
        const result=query(board,uid,'metric='+metric);
        assert.equal(result.me.status,'ranked'); assert.equal(result.me.total,10);
        assert.ok(result.rows.some(row => row.isSelf)); assert.equal(result.me.winRate,wins ? 100 : 0);
      }
      const other=query(board,uid,'metric='+(faction==='good'?'evil':'good'));
      assert.equal(other.me.status,'no_games'); assert.equal(other.me.winRate,null);
    }
  } finally {store.close();}
});
test('胜率门槛、零胜率、原始比例排序、样本量优先与并列跳号', () => {
  const store = new Store(':memory:');
  try {
    const board = new Leaderboard(store);
    for (const name of ['a','b','c','d','zero','short']) profile(store,'wx:'+name);
    games(store,'wx:a',30,20); games(store,'wx:b',60,40); games(store,'wx:c',60,40);
    games(store,'wx:d',1000,667); games(store,'wx:zero',20,0); games(store,'wx:short',1,1);
    const ranked = query(board,'wx:a','metric=overall');
    assert.deepEqual(ranked.rows.map(r=>r.rank),[1,2,2,4,5]);
    assert.equal(ranked.rows[0].nickname,'d'); assert.equal(ranked.rows[3].nickname,'a');
    assert.equal(ranked.rows[0].winRate,ranked.rows[3].winRate);
    assert.equal(ranked.rows[4].winRate,0); assert.equal(query(board,'wx:short','metric=overall').me.remaining,9);
    const count = query(board,'wx:me','metric=games');
    assert.deepEqual(count.rows.map(r=>r.rank),[1,2,2,4,5,6]);
    games(store,'wx:short',9,9); assert.equal(query(board,'wx:short','metric=overall').me.rank,1);
  } finally { store.close(); }
});
test('本月按上海时区结束时间取半开区间，月初缓存切换，胜率门槛在周期内计算', () => {
  const store = new Store(':memory:');
  try {
    const board = new Leaderboard(store), {start,end} = periodRange('month',NOW);
    assert.equal(new Date(start).toISOString(),'2026-08-31T16:00:00.000Z');
    assert.equal(new Date(end).toISOString(),'2026-09-30T16:00:00.000Z');
    profile(store,'wx:me');
    games(store,'wx:me',20,20,{endedAt:start-1}); games(store,'wx:me',1,1,{endedAt:start});
    games(store,'wx:me',1,0,{endedAt:end-1}); games(store,'wx:me',1,1,{endedAt:end});
    const month=query(board,'wx:me','metric=overall&period=month');
    assert.equal(month.me.total,2); assert.equal(month.me.status,'not_enough'); assert.equal(month.me.remaining,8);
    assert.equal(query(board,'wx:me','metric=overall&period=all').me.status,'ranked');
    assert.equal(query(board,'wx:me','metric=overall&period=all').me.total,23);
    const last = board.read('wx:me',new URLSearchParams('period=month'),end-1);
    const next = board.read('wx:me',new URLSearchParams('period=month'),end);
    assert.notEqual(last.version,next.version); assert.equal(next.me.total,1);
  } finally { store.close(); }
});
test('今日积分按北京时间半开日区间累计计分局和调整，零分并列，跨日更新快照', () => {
  let now = NOW;
  const store = new Store(':memory:', { clock: () => now });
  try {
    const board = new Leaderboard(store), { start, end } = periodRange('day', NOW);
    assert.equal(new Date(start).toISOString(), '2026-09-27T16:00:00.000Z');
    assert.equal(new Date(end).toISOString(), '2026-09-28T16:00:00.000Z');
    const score = (uid, endedAt, points, outcome = 'win') => store.transaction(() => store.archiveMatch({
      id: randomUUID(), board: 'classic', capacity: 9, endedAt,
      players: [{ uid, name: '私密昵称', faction: 'good', outcome, score: { status: 'scored', total: points, breakdown: [] } }],
    }));
    for (const [time, points, delta] of [[start - 1, 100, 30], [start, 5, 2], [end - 1, -5, -2], [end, 9, 7]]) {
      now = time;
      score('wx:me', time, points, points < 0 ? 'loss' : 'win');
      store.transaction(() => store.adjustPlayerScore({ uid: 'wx:me', mode: 'delta', points: delta, revision: store.scoreRevision('wx:me') }));
    }
    score('wx:tie', start, 0);
    score('wx:hidden', start, 1000); profile(store, 'wx:hidden', false);
    score('guest:viewer', start, 2000);
    score('wx:yesterday', start - 1, 100);
    games(store, 'wx:unscored', 1, 1, { endedAt: start });
    const day = query(board, 'wx:me', 'metric=points&period=day&nearby=1');
    assert.equal(day.period, 'day'); assert.equal(day.timezone, 'Asia/Shanghai');
    assert.equal(day.periodStart, start); assert.equal(day.periodEnd, end);
    assert.equal(day.me.points, 0); assert.equal(day.me.total, 2); assert.equal(day.me.wins, 1);
    assert.equal(day.me.rank, 1); assert.equal(day.me.status, 'ranked');
    assert.deepEqual(day.rows.map(row => [row.rank, row.points, row.tied]), [[1, 0, true], [1, 0, true]]);
    assert.equal(day.nearby.length, 2);
    assert.equal(query(board, 'wx:yesterday', 'metric=points&period=day').me.status, 'no_games');
    assert.equal(query(board, 'wx:unscored', 'metric=points&period=day').me.total, 0);
    const month = query(board, 'wx:me', 'metric=points');
    assert.equal(month.period, 'month'); assert.equal(month.me.points, 146);
    assert.equal(query(board, 'wx:me', 'metric=points&period=all').version, month.version);
    const last = board.read('wx:me', new URLSearchParams('metric=points&period=day'), end - 1);
    assert.equal(last.version, day.version);
    const next = board.read('wx:me', new URLSearchParams('metric=points&period=day'), end);
    assert.notEqual(next.version, last.version); assert.equal(next.me.points, 16); assert.equal(next.me.total, 1);
    assert.throws(() => board.read('wx:me', new URLSearchParams('metric=points&period=day&version=' + last.version), end), e => e.status === 409);
    for (const metric of ['games', 'overall', 'good', 'evil', 'fun_good_shield'])
      assert.throws(() => query(board, 'wx:me', 'metric=' + metric + '&period=day'), e => e.status === 400);
  } finally { store.close(); }
});
test('历史月积分按北京时间归档，公开榜、我的排名和分页版本属于同一个月份', () => {
  const boundary = Date.parse('2025-12-31T16:00:00Z');
  let now = boundary - 1;
  const store = new Store(':memory:', { clock: () => now });
  try {
    const board = new Leaderboard(store);
    const read = (params = '') => board.read('wx:me', new URLSearchParams('metric=points' + params), now);
    function score(own, other) {
      store.archiveMatch({ id: randomUUID(), board: 'classic', capacity: 9, endedAt: now,
        players: [['wx:me', own], ['wx:other', other]].map(([uid, total]) => ({
          uid, faction: 'good', outcome: 'win', score: { status: 'scored', total, breakdown: [] },
        })) });
    }
    score(2, 7);
    store.transaction(() => store.adjustPlayerScore({ uid: 'wx:me', mode: 'delta', points: 3, revision: store.scoreRevision('wx:me') }));
    now = boundary;
    score(9, 1);
    const jan = read(), dec = read('&period=month&month=2025-12&nearby=1');
    assert.deepEqual([jan.currentMonth, jan.month, jan.me.rank, jan.me.points], ['2026-01', '2026-01', 1, 9]);
    assert.deepEqual([dec.currentMonth, dec.month, dec.periodEnd, dec.me.rank, dec.me.points], ['2026-01', '2025-12', boundary, 2, 5]);
    assert.deepEqual(dec.rows.map(r => [r.rank, r.points, r.isSelf]), [[1, 7, false], [2, 5, true]]);
    assert.deepEqual(dec.nearby, dec.rows);
    assert.equal(read('&month=2025-12&version=' + dec.version).version, dec.version);
    assert.equal(read('&month=2026-01').version, jan.version);
    assert.throws(() => read('&month=2025-12&version=' + jan.version), e => e.status === 409);
    const nov = read('&month=2025-11');
    assert.deepEqual([nov.rows, nov.me.rank, nov.me.points], [[], null, 0]);
    for (const suffix of ['&month=', '&month=2026-02', '&month=2025-13', '&month=2025-1', '&month=2025-12&month=2025-11', '&period=recent&month=2025-12'])
      assert.throws(() => read(suffix), e => e.status === 400);
    assert.throws(() => board.read('wx:me', new URLSearchParams('metric=games&month=2025-12'), now), e => e.status === 400);
  } finally { store.close(); }
});
test('最近积分合并跨午夜对局，早上 6 点起由首场有效计分局切换日期和分页版本', () => {
  const monthStart = Date.parse('2026-10-01T00:00:00+08:00'), day = 86400000;
  const cutoff = Date.parse('2026-10-01T06:00:00+08:00');
  let now = monthStart - 1;
  const store = new Store(':memory:', { clock: () => now });
  try {
    const board = new Leaderboard(store);
    const read = (uid = 'wx:me', extra = '') => board.read(uid, new URLSearchParams('metric=points&period=recent' + extra), now);
    const score = (uid, endedAt, total, recordPurpose) => store.archiveMatch({
      id: randomUUID(), board: 'classic', capacity: 9, endedAt, recordPurpose,
      players: [{ uid, name: '玩家', faction: 'good', outcome: 'win', score: { status: 'scored', total, breakdown: [] } }],
    });
    const adjust = points => store.transaction(() => store.adjustPlayerScore({ uid: 'wx:me', mode: 'delta', points, revision: store.scoreRevision('wx:me') }));
    profile(store, 'wx:me');
    adjust(2);
    const empty = read();
    assert.deepEqual([empty.periodStart, empty.periodEnd, empty.rows, empty.me.points], [null, null, [], 0]);
    score('wx:me', cutoff - day, 5);
    score('wx:me', monthStart - 1, 7);
    score('wx:me', cutoff - day - 1, 100);
    const last = read();
    assert.deepEqual([last.periodStart, last.periodEnd, last.me.total, last.me.points], [cutoff - day, cutoff, 2, 14]);
    now = monthStart;
    assert.equal(read().version, last.version);
    now = cutoff - 1;
    score('wx:me', now, 4);
    adjust(1);
    const overnight = read();
    assert.deepEqual([overnight.periodStart, overnight.me.total, overnight.me.points], [last.periodStart, 3, 19]);
    assert.equal(board.read('wx:me', new URLSearchParams('metric=points&period=month'), now).me.points, 5);
    now = cutoff;
    assert.equal(read().version, overnight.version);
    games(store, 'wx:me', 1, 1, { endedAt: now });
    score('wx:me', now, 100, 'test');
    adjust(3);
    assert.deepEqual([read().periodStart, read().me.points], [last.periodStart, 19]);
    const beforeSwitch = read().version;
    profile(store, 'wx:hidden', false);
    score('wx:hidden', now, 0);
    const next = read('wx:hidden');
    assert.deepEqual([next.periodStart, next.periodEnd, next.rows, next.me.total, next.me.points], [now, now + day, [], 1, 0]);
    assert.equal(read().periodStart, next.periodStart);
    assert.throws(() => read('wx:me', '&offset=20&version=' + beforeSwitch), e => e.status === 409);
    for (const metric of ['games', 'overall', 'good', 'evil', 'fun_good_shield'])
      assert.throws(() => query(board, 'wx:me', 'metric=' + metric + '&period=recent'), e => e.status === 400);
  } finally { store.close(); }
});
test('排名先覆盖所有合格玩家，前100位分页稳定，榜外本人有真实名次', () => {
  const store = new Store(':memory:');
  try {
    const board = new Leaderboard(store);
    for (let i=0;i<105;i++) { profile(store,'wx:'+i); games(store,'wx:'+i,2,1); }
    profile(store,'wx:last'); games(store,'wx:last',1,0);
    const first=query(board,'wx:last');
    assert.equal(first.eligibleCount,106); assert.equal(first.rows.length,20); assert.equal(first.me.rank,106);
    const ids = [...first.rows.map(row=>row.publicId)];
    for(let offset=20;offset<100;offset+=20){
      const page=query(board,'wx:last','offset='+offset+'&version='+first.version);
      assert.equal(page.version,first.version); ids.push(...page.rows.map(row=>row.publicId));
      assert.equal(page.hasMore,offset<80);
    }
    assert.equal(new Set(ids).size,100);
    assert.equal(board.read('wx:last',new URLSearchParams('offset=20&version='+first.version),NOW+31000).version,first.version);
    assert.equal(query(board,'wx:0').rows.filter(row=>row.isSelf).length,first.rows.some(r=>r.nickname==='0')?1:0);
    profile(store,'wx:0',false);
    assert.throws(()=>query(board,'wx:last','offset=20&version='+first.version),e=>e.status===409);
    assert.equal(query(board,'wx:last').eligibleCount,105);
  } finally { store.close(); }
});
test('附近排名基于完整同周期快照，覆盖百名之后、首尾、并列、隐藏和过期版本', () => {
  const store = new Store(':memory:');
  try {
    const board = new Leaderboard(store);
    store.transaction(() => store.archiveMatch({id:randomUUID(),board:'classic',capacity:9,endedAt:NOW-1000,
      players:Array.from({length:121},(_,i)=>({uid:'wx:near-'+i,name:'私人牌桌昵称',role:'私人角色',faction:'good',outcome:'win',
        score:{status:'scored',total:i===51?950:1000-i,breakdown:[]}}))}));
    profile(store,'wx:near-105',true,'附近本人');
    const selection='metric=points&period=month&nearby=1';
    const middle=query(board,'wx:near-105',selection);
    assert.equal(middle.rows.some(row=>row.isSelf),false);
    assert.equal(middle.me.rank,106);
    assert.deepEqual(middle.nearby.map(row=>row.rank),[104,105,106,107,108]);
    assert.equal(middle.nearby[2].isSelf,true);assert.equal(middle.nearby[2].nickname,'附近本人');
    assert.deepEqual(query(board,'wx:near-0',selection).nearby.map(row=>row.rank),[1,2,3,4,5]);
    assert.deepEqual(query(board,'wx:near-120',selection).nearby.map(row=>row.rank),[117,118,119,120,121]);
    const tied=query(board,'wx:near-51',selection);
    assert.equal(tied.nearby.filter(row=>row.rank===51).length,2);
    assert.equal(tied.nearby.find(row=>row.isSelf).rank,51);
    assert.deepEqual(query(board,'wx:near-51',selection).nearby,tied.nearby);
    assert.equal(query(board,'wx:near-105','metric=points').nearby,undefined);
    assert.doesNotMatch(JSON.stringify(middle),/私人|wx:|"uid"|role|breakdown|match_id/);
    assert.deepEqual(Object.keys(middle.nearby[0]).sort(),['avatarUrl','isSelf','losses','nickname','points','publicId','rank','tied','total','winRate','wins'].sort());
    const hiddenId=query(board,'wx:near-104',selection).nearby.find(row=>row.isSelf).publicId;
    profile(store,'wx:near-104',false);
    assert.ok(query(board,'wx:near-105',selection).nearby.every(row=>row.publicId!==hiddenId));
    assert.throws(()=>query(board,'wx:near-105',selection+'&version='+middle.version),e=>e.status===409);
    profile(store,'wx:near-105',false);
    assert.deepEqual(query(board,'wx:near-105',selection).nearby,[]);
    assert.deepEqual(query(board,'guest:viewer',selection).nearby,[]);
    assert.deepEqual(query(board,'wx:no-games',selection).nearby,[]);
    const nextMonth=periodRange('month',NOW).end;
    assert.deepEqual(board.read('wx:near-0',new URLSearchParams(selection),nextMonth).nearby,[]);
  } finally {store.close();}
});
test('附近排名人数不足五人时只返回实际公开参榜者，阵营筛选继续生效', () => {
  const store=new Store(':memory:');
  try {
    const board=new Leaderboard(store);
    games(store,'wx:good',10,5);games(store,'wx:evil',1,1,{faction:'evil'});
    const all=query(board,'wx:good','metric=games&nearby=1');
    assert.equal(all.nearby.length,2);assert.equal(all.nearby[0].isSelf,true);
    const good=query(board,'wx:good','metric=good&nearby=1');
    assert.equal(good.nearby.length,1);assert.equal(good.nearby[0].winRate,50);
    assert.deepEqual(query(board,'wx:good','metric=evil&nearby=1').nearby,[]);
    for(const q of ['nearby=0','nearby=true','nearby=1&nearby=1','nearby=1&uid=wx:evil','nearby=1&offset=20&version='+all.version])
      assert.throws(()=>query(board,'wx:good',q),e=>e.status===400);
  } finally {store.close();}
});
test('缓存仅在提交后失效：回滚、重复归档、昵称头像及公开设置更新', () => {
  const store = new Store(':memory:');
  try {
    const board = new Leaderboard(store); profile(store,'wx:me'); games(store,'wx:me',20,10);
    const first=query(board,'wx:me');
    assert.equal(query(board,'wx:me').version,first.version);
    assert.throws(()=>store.transaction(()=>{saveProfile(store,'wx:me',{nickname:'不应发布',version:1,leaderboardVisible:false});throw Error('rollback');}));
    assert.equal(query(board,'wx:me').version,first.version); assert.equal(readProfile(store,'wx:me').leaderboardVisible,true);
    const record={id:randomUUID(),board:'classic',capacity:9,endedAt:NOW,players:[{uid:'wx:me',faction:'evil',outcome:'win'}]};
    store.transaction(()=>store.archiveMatch(record)); const second=query(board,'wx:me'); assert.notEqual(second.version,first.version);
    store.transaction(()=>store.archiveMatch(record)); assert.equal(query(board,'wx:me').version,second.version);
    profile(store,'wx:me',true,'新昵称'); const renamed=query(board,'wx:me');
    assert.equal(renamed.rows[0].nickname,'新昵称'); assert.equal(renamed.rows[0].publicId,first.rows[0].publicId);
    profile(store,'wx:me',false); assert.equal(query(board,'wx:me').rows.length,0); assert.equal(query(board,'wx:me').me.total,21);
    const hiddenVersion=query(board,'wx:me').version;
    const refreshed=board.read('wx:me',new URLSearchParams(),NOW+30000);
    assert.equal(refreshed.version,hiddenVersion);assert.equal(refreshed.updatedAt,NOW+30000);
  } finally { store.close(); }
});
test('旧资料迁移默认公开，公开ID跨重启稳定，关闭后改名与重启保留设置', () => {
  const dir=mkdtempSync(join(tmpdir(),'shadow-rank-')),path=join(dir,'db.sqlite'); let store;
  try {
    const old=new DatabaseSync(path);
    old.exec("CREATE TABLE profiles(uid TEXT PRIMARY KEY,nickname TEXT NOT NULL,avatar_hash TEXT,version INTEGER NOT NULL,updated INTEGER NOT NULL); INSERT INTO profiles VALUES('wx:me','旧昵称',NULL,1,1)");old.close();
    store=new Store(path);assert.equal(readProfile(store,'wx:me').leaderboardVisible,true);
    games(store,'wx:me',1,1); const id=query(new Leaderboard(store),'wx:me').rows[0].publicId;
    store.transaction(()=>saveProfile(store,'wx:me',{nickname:'旧客户端改名',version:1}));
    assert.equal(readProfile(store,'wx:me').leaderboardVisible,true);
    store.close();store=new Store(path);assert.equal(query(new Leaderboard(store),'wx:me').rows[0].publicId,id);
    profile(store,'wx:me',false);
    store.transaction(()=>saveProfile(store,'wx:me',{nickname:'关闭后改名',version:3}));
    store.close();store=new Store(path);
    assert.equal(readProfile(store,'wx:me').leaderboardVisible,false);
    assert.equal(query(new Leaderboard(store),'wx:me').me.status,'hidden');
    assert.equal(store.db.prepare('SELECT public_id FROM profiles WHERE uid=?').get('wx:me').public_id,id);
  } finally {store?.close();rmSync(dir,{recursive:true,force:true});}
});
test('HTTP鉴权、参数白名单、公开设置类型/身份校验，以及保存失败/幂等与缓存一致', async () => {
  const app=createApp({database:':memory:',exchangeCode:async code=>code,clock:()=>NOW});
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+app.server.address().port;
  async function request(path,token,data,id=randomUUID()){
    const res=await fetch(base+path,{method:data?'POST':'GET',headers:{Authorization:'Bearer '+(token||''),'Idempotency-Key':id,'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined});
    return {status:res.status,data:await res.json()};
  }
  try {
    assert.equal((await request('/api/leaderboard')).status,401);
    const token=(await request('/api/login',null,{code:'owner'})).data.token;
    const uid='wx:'+createHash('sha256').update('owner').digest('hex');games(app.store,uid,20,10);
    const initial=(await request('/api/leaderboard',token)).data;
    assert.equal(initial.me.status,'ranked');assert.equal(initial.me.rank,1);
    assert.equal(initial.rows[0].nickname,'新朋友');assert.equal(initial.rows[0].isSelf,true);
    assert.equal((await request('/api/leaderboard?nearby=1',token)).data.nearby[0].isSelf,true);
    assert.equal((await request('/api/leaderboard?nearby=1')).status,401);
    for (const q of ['metric=unknown','metric=__proto__','period=week','offset=-1','offset=20','offset=100','metric=good&metric=evil','uid=other','version=bad','limit=100000'])
      assert.equal((await request('/api/leaderboard?'+q,token)).status,400,q);
    assert.equal((await request('/api/me/profile',token,{nickname:'我',version:0,leaderboardVisible:'true'})).status,400);
    const body={nickname:'我',version:0,leaderboardVisible:true},id=randomUUID();
    const add=app.store.addReceipt; app.store.addReceipt=()=>{throw Error('write failed');};
    assert.equal((await request('/api/me/profile',token,body,id)).status,500);
    assert.deepEqual((await request('/api/leaderboard',token)).data,initial);
    app.store.addReceipt=add;
    const saved=await request('/api/me/profile',token,body,id);assert.equal(saved.status,200);
    const before=(await request('/api/leaderboard',token)).data;
    assert.equal(before.rows[0].nickname,'我');assert.equal(before.rows[0].publicId,initial.rows[0].publicId);
    assert.deepEqual(before.availableMetrics,['points','games','overall','good','evil']);
    assert.deepEqual((await request('/api/me/profile',token,body,id)).data,saved.data);
    assert.equal((await request('/api/leaderboard',token)).data.version,before.version);
    const guestToken='a'.repeat(64);app.store.addSession(createHash('sha256').update(guestToken).digest('hex'),'guest:guest');
    assert.equal((await request('/api/me/profile',guestToken,{nickname:'游客',version:0,leaderboardVisible:true})).status,400);
    const guest=(await request('/api/leaderboard',guestToken)).data;
    assert.equal(guest.me.status,'unsupported');assert.equal(guest.rows[0].isSelf,false);assert.equal(before.rows[0].isSelf,true);
    const setting='/api/me/leaderboard-visibility',offId=randomUUID();
    assert.equal((await request(setting,token,{leaderboardVisible:'false'})).status,400);
    assert.equal((await request(setting,guestToken,{leaderboardVisible:true})).status,400);
    const off=await request(setting,token,{leaderboardVisible:false},offId);
    assert.equal(off.status,200);assert.equal(off.data.nickname,'我');assert.equal(off.data.leaderboardVisible,false);
    assert.deepEqual((await request(setting,token,{leaderboardVisible:false},offId)).data,off.data);
    const hidden=(await request('/api/leaderboard',token)).data;
    assert.equal(hidden.rows.length,0);assert.equal(hidden.me.total,20);
    assert.equal((await request(setting,token,{leaderboardVisible:true})).status,200);
    assert.equal((await request('/api/leaderboard',token)).data.rows.length,1);
  } finally {await new Promise(resolve=>app.server.close(resolve));app.store.close();}
});

test('并列标记来自完整榜单，分页边界的单条记录也能正确显示并列', () => {
  const store=new Store(':memory:');
  try {
    const board=new Leaderboard(store);
    for(let i=0;i<21;i++){profile(store,'wx:tie-'+i);games(store,'wx:tie-'+i,10,10);}
    profile(store,'wx:first');games(store,'wx:first',11,11);
    for(const metric of ['games','overall','good']) {
      const first=query(board,'wx:first','metric='+metric);
      assert.equal(first.rows[0].rank,1);assert.equal(first.rows[0].tied,false);
      assert.ok(first.rows.slice(1).every(row=>row.rank===2&&row.tied));
      const last=query(board,'wx:first','metric='+metric+'&offset=20&version='+first.version);
      assert.equal(last.rows.length,2);assert.ok(last.rows.every(row=>row.rank===2&&row.tied));
    }
  } finally {store.close();}
});
