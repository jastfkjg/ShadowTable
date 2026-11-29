'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const { mkdtempSync, rmSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const vm = require('node:vm');
const { Store } = require('../server/store');
const awards = require('../server/badge-awards');
const { readBadges, saveBadge } = require('../server/badges');
const { readProfile, saveProfile } = require('../server/profile');
const presentation = require('../miniprogram/badge-awards');
const NOW = Date.parse('2026-10-25T08:00:00Z');
const DECEMBER = Date.parse('2026-12-01T00:00:00+08:00');
const ids = (s, uid) => readBadges(s, uid).badges.filter(b=>b.permanent).map(b=>b.id);
function game(s, uid, { points = 0, scored = true, endedAt = s.clock(), testGame = false, winner = 'good', capacity = 9 } = {}) {
  const id = randomUUID();
  s.archiveMatch({ id, board:'classic', boardName:'经典', capacity, endedAt, winner, source:'manual',
    ...(testGame ? {recordPurpose:'test'} : {}), players:[{ uid,name:uid,seat:1,role:'梅林',faction:'good',outcome:winner?'win':'excluded',
      ...(scored ? {score:{status:'scored',total:points,breakdown:[]}} : {}) }] });
  return id;
}
function hidden(s, uid) { const p=readProfile(s,uid);saveProfile(s,uid,{nickname:'隐藏玩家',version:p.version,leaderboardVisible:false}); }
test('反馈采纳使用 A 款羽笔和永久荣誉文案，混合通知也能呈现全部徽章', () => {
  const { awardDefinition } = require('../miniprogram/badges');
  const quill = awardDefinition('feedback_contributor');
  const single = presentation.present({ badges: [quill] });
  assert.equal(single.title, '你的反馈被采纳了');
  assert.equal(single.hero.id, quill.id);
  assert.match(require('../server/web/badge-award-markup')(single, v => v), /枚永久徽章/);
  const book = awardDefinition('october_2026_book');
  const both = presentation.present({ badges: [book, quill] });
  assert.equal(both.count, 2);
  assert.equal(both.hero.id, quill.id);
  assert.deepEqual(both.secondary.map(b => b.id), [book.id]);
});
test('升级前已回复的反馈仍可采纳，重启和跨月保留徽章与已读状态', async t => {
  const feedback = require('../server/feedback');
  const directory = mkdtempSync(join(tmpdir(), 'feedback-upgrade-'));
  const database = join(directory, 'test.sqlite'), uid = 'wx:contributor';
  let store;
  t.after(() => { store?.close(); rmSync(directory, { recursive: true, force: true }); });
  store = new Store(database, { clock: () => NOW });
  const { id } = await feedback.submit(store, uid, randomUUID(), { category: '其他', content: '来自旧版的反馈' });
  feedback.reply(store, id, '已收到。');
  store.db.exec('ALTER TABLE feedback DROP COLUMN acceptedAt');
  store.close();
  store = new Store(database, { clock: () => NOW });
  const old = feedback.list(store, uid, new URLSearchParams()).items[0];
  assert.deepEqual([old.acceptedAt, old.reply], [null, '已收到。']);
  assert.equal(feedback.accept(store, id).awarded, true);
  awards.acknowledge(store, uid, { through: awards.notice(store, uid).notice.through });
  store.close();
  store = new Store(database, { clock: () => DECEMBER });
  assert.deepEqual(ids(store, uid), ['feedback_contributor']);
  assert.equal(feedback.accept(store, id).awarded, false);
  assert.equal(awards.notice(store, uid).notice, null);
});
test('北京时间月初冻结上月公开积分名次，含并列，每月单独获得并可佩戴', () => {
  let now = DECEMBER - 1;
  const store = new Store(':memory:', { clock: () => now });
  try {
    const players = ['wx:gold', 'wx:silver', 'wx:bronze', 'wx:tied', 'wx:fourth', 'wx:hidden'];
    players.forEach((uid, index) => game(store, uid, { points: [12, 9, 6, 6, 3, 99][index] }));
    game(store, 'wx:small-only', { points: 100, capacity: 8 });
    game(store, 'wx:fourth', { points: 100, capacity: 8 });
    hidden(store, 'wx:hidden');
    assert.equal(awards.notice(store, 'wx:gold').notice, null);
    now++;
    assert.throws(() => store.transaction(() => {
      awards.settleMonthly(store);
      throw Error('rollback');
    }), /rollback/);
    assert.equal(store.db.prepare('SELECT count(*) AS count FROM badge_awards').get().count, 0);

    const notice = awards.notice(store, 'wx:gold').notice;
    const badge = notice.badges[0];
    assert.deepEqual(ids(store, 'wx:small-only'), []);
    assert.deepEqual([badge.id, badge.rank, badge.title, badge.grantedAt],
      ['monthly_points_2026-11_1', 1, '交剑王冠', DECEMBER]);
    assert.deepEqual(awards.notice(store, 'wx:gold').notice, notice);
    assert.equal(presentation.present(notice).eyebrow, '2026年11月 · 积分月榜');
    assert.equal(presentation.present(notice).title, '月榜荣誉已送达');
    assert.deepEqual(players.slice(1).map(uid => ids(store, uid)),
      [['monthly_points_2026-11_2'], ['monthly_points_2026-11_3'], ['monthly_points_2026-11_3'], ['monthly_points_2026-11_4-12'], []]);
    awards.acknowledge(store, 'wx:gold', { through: notice.through });
    assert.equal(awards.notice(store, 'wx:gold').notice, null);
    game(store, 'wx:fourth', { points: 100, endedAt: DECEMBER - 1 });
    game(store, 'wx:gold', { points: 99 });
    hidden(store, 'wx:silver');
    assert.deepEqual(ids(store, 'wx:silver'), ['monthly_points_2026-11_2']);
    assert.equal(awards.notice(store, 'wx:fourth').notice.badges[0].rank, 5);
    assert.deepEqual(ids(store, 'wx:fourth'), ['monthly_points_2026-11_4-12']);

    now = Date.parse('2027-02-02T12:00:00+08:00');
    assert.equal(awards.notice(store, 'wx:gold').notice.badges[0].id, 'monthly_points_2026-12_1');
    assert.equal(store.db.prepare('SELECT ranking_snapshot FROM badge_campaigns WHERE id=?')
      .get('monthly-points-2027-01').ranking_snapshot, '[]');
    const state = readBadges(store, 'wx:gold');
    const collection = require('../miniprogram/badges').presentCollection(state, 'owned');
    assert.deepEqual(collection.visibleBadges.map(b => b.periodLabel), ['2026年12月', '2026年11月']);
    const old = state.badges.find(b => b.id === badge.id);
    const saved = store.transaction(() => saveBadge(store, 'wx:gold', {
      id: badge.id, equipped: !old.equipped, version: state.version, periodStart: state.periodStart,
    }));
    assert.equal(saved.badges.find(b => b.id === badge.id).equipped, !old.equipped);
  } finally { store.close(); }
});

test('第4至12名每月共获同一枚趣味徽章，并列第12名全部计入，跨年按榜单月份独立收藏', t => {
  let now = DECEMBER - 1;
  const store = new Store(':memory:', { clock: () => now });
  t.after(() => store.close());
  const uid = i => 'wx:seat-' + i;
  function playMonth() {
    for (let i = 1; i <= 14; i++) game(store, uid(i), { points: 30 - (i === 13 ? 12 : i) });
  }
  const november = 'monthly_points_2026-11_4-12';
  playMonth();
  assert.equal(awards.notice(store, uid(4)).notice, null);
  now = DECEMBER;
  awards.settleMonthly(store);
  const lookup = require('../server/badge-lookup').read;
  assert.ok(lookup(store, null, new URLSearchParams(), now).ids.includes(november));
  assert.deepEqual(lookup(store, november, new URLSearchParams(), now).rows.map(b => b.rank), [4,5,6,7,8,9,10,11,12,12]);
  for (const [player, rank] of [[4,4],[12,12],[13,12]]) {
    const notice = awards.notice(store, uid(player)).notice;
    assert.equal(notice.badges.length, 1);
    const badge = notice.badges[0];
    assert.deepEqual([badge.id, badge.title, badge.category, badge.rank, badge.grantedAt],
      [november, '圆桌有席', '趣味徽章', rank, DECEMBER]);
    assert.equal(presentation.present(notice).hero.displayReason, '2026年11月积分月榜第' + rank + '名');
    assert.equal(store.badgeRanks.list(uid(player), 'fun', new URLSearchParams()).me.count, 1);
  }
  assert.deepEqual(ids(store, uid(14)), []);
  playMonth();
  now = Date.parse('2027-01-01T00:00:00+08:00');
  awards.settleMonthly(store);
  awards.settleMonthly(store);
  const state = readBadges(store, uid(4));
  const fun = require('../miniprogram/badges').presentCollection(state, 'owned', undefined, '趣味徽章');
  assert.deepEqual(fun.visibleBadges.map(b => [b.id,b.rank,b.permanent]),
    [['monthly_points_2026-12_4-12',4,true],[november,4,true]]);
  const saved = store.transaction(() => saveBadge(store, uid(4), {
    id: november, equipped: false, version: state.version, periodStart: state.periodStart,
  }));
  assert.equal(saved.badges.find(b => b.id === november).equipped, false);
  assert.equal(saved.badges.find(b => b.id === 'monthly_points_2026-12_4-12').equipped, true);
});

test('定时结算在北京时间月初发奖，无需先有人登录', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: DECEMBER - 1 });
  const store = new Store(':memory:');
  game(store, 'wx:scheduled', { points: 9 });
  const stop = awards.startMonthlyAwards(store);
  try {
    const read = store.db.prepare('SELECT badge_id,granted_at FROM badge_awards WHERE uid=?');
    assert.equal(read.get('wx:scheduled'), undefined);
    t.mock.timers.tick(1);
    const award = read.get('wx:scheduled');
    assert.equal(award.badge_id, 'monthly_points_2026-11_1');
    assert.equal(award.granted_at, DECEMBER);
  } finally { stop(); store.close(); }
});

test('首月徽章使用同源 PNG，调整年月只改变飘带内的日期', async t => {
  const { createApp } = require('../server/app');
  let now = DECEMBER - 1;
  const app = createApp({ database: ':memory:', clock: () => now });
  game(app.store, 'wx:monthly', { points: 9 });
  const token = 'b'.repeat(64);
  app.store.addSession(createHash('sha256').update(token).digest('hex'), 'wx:monthly');
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => app.server.close(resolve)); app.store.close(); });
  const request = (path, body) => fetch('http://127.0.0.1:' + app.server.address().port + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const url = '/assets/badges/monthly-points/2026-11/1.png';
  const cupUrl = url.replace('/1.png', '/4-12.png');
  assert.notEqual((await request(url)).status, 200);
  assert.notEqual((await request(cupUrl)).status, 200);
  const noticePath = '/api/me/badges/notice';
  assert.equal((await (await request(noticePath)).json()).notice, null);
  now++;
  const { notice } = await (await request(noticePath)).json();
  assert.equal(notice.badges[0].imageUrl, url);
  const res = await request(url);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  const november = Buffer.from(await res.arrayBuffer());
  const cup = await request(require('../miniprogram/badges').versionedArtPath(cupUrl));
  assert.equal(cup.headers.get('content-type'), 'image/png');
  assert.equal(cup.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  const cupNovember = Buffer.from(await cup.arrayBuffer());
  assert.equal((await request(noticePath, { through: notice.through })).status, 200);
  assert.equal((await (await request(noticePath)).json()).notice, null);
  now = Date.parse('2027-01-01T00:00:00+08:00');
  const december = Buffer.from(await (await request(url.replace('2026-11', '2026-12'))).arrayBuffer());
  const sharp = require('sharp');
  const region = { left: 0, top: 0, width: 512, height: 420 };
  assert.notDeepEqual(november, december);
  assert.deepEqual(await sharp(november).extract(region).raw().toBuffer(),
    await sharp(december).extract(region).raw().toBuffer());
  const cupDecember = Buffer.from(await (await request(cupUrl.replace('2026-11', '2026-12'))).arrayBuffer());
  const pixels = buf => sharp(buf).ensureAlpha().raw().toBuffer();
  const first = await pixels(cupNovember), second = await pixels(cupDecember);
  let changed = 0;
  for (let pos = 0; pos < first.length; pos += 4) {
    if (first.readUInt32BE(pos) === second.readUInt32BE(pos)) continue;
    const x = (pos / 4) % 512, y = Math.floor(pos / 4 / 512);
    assert.ok(x >= 188 && x <= 324 && y >= 420 && y < 462);
    changed++;
  }
  assert.ok(changed > 0);
});

test('发布冻结公开积分前三，含并列；后续得分、隐藏及重启不会重新评奖', () => {
  const dir=mkdtempSync(join(tmpdir(),'october-awards-'));let now=NOW;let s=new Store(join(dir,'db'),{clock:()=>now});
  try {
    game(s,'wx:first',{points:9});game(s,'wx:second',{points:6});game(s,'wx:second-tie',{points:6});
    game(s,'wx:fourth',{points:1});game(s,'wx:fourth',{points:100,capacity:8});game(s,'wx:hidden',{points:99});hidden(s,'wx:hidden');
    assert.deepEqual(ids(s,'wx:first'),[]);
    awards.activate(s);
    assert.ok(ids(s,'wx:first').includes('october_2026_crown'));
    for(const u of ['wx:second','wx:second-tie'])assert.ok(ids(s,u).includes('october_2026_silver'));
    assert.equal(s.db.prepare("SELECT count(*) n FROM badge_awards WHERE badge_id='october_2026_stag'").get().n,0);
    assert.ok(!ids(s,'wx:hidden').some(id=>id.endsWith('crown')));
    const frozen=s.db.prepare('SELECT ranking_snapshot FROM badge_campaigns').get().ranking_snapshot;
    game(s,'wx:fourth',{points:500});hidden(s,'wx:first');
    awards.activate(s);s.close();now=awards.END+86400000;s=new Store(join(dir,'db'),{clock:()=>now});awards.activate(s);
    assert.equal(s.db.prepare('SELECT ranking_snapshot FROM badge_campaigns').get().ranking_snapshot,frozen);
    assert.ok(ids(s,'wx:first').includes('october_2026_crown'));
    assert.ok(!ids(s,'wx:fourth').includes('october_2026_crown'));
  } finally {s.close();rmSync(dir,{recursive:true,force:true});}
});
test('三种名次对应正确；不计分、零分、隐藏玩家及游客的参与纪念各按资格授予', () => {
  const s=new Store(':memory:',{clock:()=>NOW});
  try {
    for(const [i,p]of[9,6,3].entries())game(s,'wx:rank'+i,{points:p});
    game(s,'wx:unscored',{scored:false});game(s,'wx:zero');game(s,'guest:one',{scored:false});
    game(s,'wx:hidden',{scored:false});hidden(s,'wx:hidden');
    awards.activate(s);
    for(const[i,name]of['crown','silver','stag'].entries())assert.ok(ids(s,'wx:rank'+i).includes('october_2026_'+name));
    for(const u of ['wx:unscored','guest:one','wx:hidden'])assert.deepEqual(ids(s,u),['october_2026_table']);
    assert.deepEqual(ids(s,'wx:zero'),['october_2026_table','october_2026_book']);
    assert.deepEqual(ids(s,'wx:none'),[]);
  } finally {s.close();}
});
test('按北京时间10月归属，不纳入九月、十一月、测试及被管理员排除/删除的对局', () => {
  const s=new Store(':memory:',{clock:()=>awards.END+1000});
  try {
    game(s,'wx:sep',{endedAt:awards.START-1});game(s,'wx:start',{endedAt:awards.START});
    game(s,'wx:end',{endedAt:awards.END-1});game(s,'wx:nov',{endedAt:awards.END});
    game(s,'wx:test',{endedAt:NOW,testGame:true});game(s,'test:companion',{endedAt:NOW});
    const excluded=game(s,'wx:excluded',{endedAt:NOW}),deleted=game(s,'wx:deleted',{endedAt:NOW});
    for(const[id,state]of[[excluded,'excluded'],[deleted,'deleted']])s.db.prepare('INSERT INTO match_controls(match_id,state,updated) VALUES(?,?,?)').run(id,state,NOW);
    awards.activate(s);
    for(const u of ['wx:start','wx:end'])assert.ok(ids(s,u).includes('october_2026_book'));
    for(const u of ['wx:sep','wx:nov','wx:test','test:companion','wx:excluded','wx:deleted','wx:spectator'])assert.deepEqual(ids(s,u),[]);
  } finally {s.close();}
});
test('新参与者自动补发；已确认的通知不会吞掉并发新增徽章；通知和确认严格隔离账号', () => {
  const s=new Store(':memory:',{clock:()=>NOW});
  try {
    awards.activate(s);game(s,'wx:late',{scored:false});
    const first=awards.notice(s,'wx:late').notice;assert.equal(first.badges.length,1);
    game(s,'wx:late',{scored:true});
    awards.acknowledge(s,'wx:late',{through:first.through});
    assert.deepEqual(awards.notice(s,'wx:late').notice.badges.map(b=>b.id),['october_2026_book']);
    assert.throws(()=>awards.acknowledge(s,'wx:other',{through:first.through}),e=>e.status===400);
    const next=awards.notice(s,'wx:late').notice;awards.acknowledge(s,'wx:late',{through:next.through});
    awards.acknowledge(s,'wx:late',{through:next.through});assert.equal(awards.notice(s,'wx:late').notice,null);
    const n=s.db.prepare('SELECT count(*) n FROM badge_awards').get().n;awards.activate(s);assert.equal(s.db.prepare('SELECT count(*) n FROM badge_awards').get().n,n);
    assert.throws(()=>awards.acknowledge(s,'wx:late',{through:999999}),e=>e.status===400);
    assert.doesNotMatch(JSON.stringify(next),/wx:late|ranking_snapshot|points_at_grant/);
  } finally {s.close();}
});
test('永久徽章佩戴偏好跨月保留，仍执行三枚上限，授予事务失败全部回滚', () => {
  let now=NOW;const s=new Store(':memory:',{clock:()=>now});
  try {
    game(s,'wx:a');assert.throws(()=>s.transaction(()=>{awards.activate(s);throw Error('rollback')}),/rollback/);
    assert.equal(s.db.prepare('SELECT count(*) n FROM badge_campaigns').get().n,0);assert.deepEqual(ids(s,'wx:a'),[]);
    awards.activate(s);
    const set=(id,equipped)=>{const c=readBadges(s,'wx:a');return s.transaction(()=>saveBadge(s,'wx:a',{id,equipped,version:c.version,periodStart:c.periodStart}));};
    for(const b of readBadges(s,'wx:a').badges.filter(b=>b.equipped))set(b.id,false);
    set('october_2026_book',true);now=awards.END+1;
    assert.deepEqual(readBadges(s,'wx:a').badges.filter(b=>b.equipped).map(b=>b.id),['october_2026_book']);
    set('october_2026_table',true);set('october_2026_crown',true);
    assert.equal(readBadges(s,'wx:a').equippedCount,3);
  } finally {s.close();}
});
test('徽章通知 HTTP 鉴权、幂等确认与禁止伪造佩戴，静态资源两端共用', async () => {
  const app=require('../server/app').createApp({database:':memory:',clock:()=>NOW,webOrigin:'http://127.0.0.1'});
  await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
  const token='a'.repeat(64),base='http://127.0.0.1:'+app.server.address().port;
  app.store.addSession(createHash('sha256').update(token).digest('hex'),'wx:a');game(app.store,'wx:a');awards.activate(app.store);
  const req=(path,body,auth=true)=>fetch(base+path,{method:body?'POST':'GET',headers:{...(auth?{Authorization:'Bearer '+token}:{}),'Content-Type':'application/json',Host:'127.0.0.1'},...(body?{body:JSON.stringify(body)}:{})});
  try {
    assert.equal((await req('/api/me/badges/notice',null,false)).status,401);
    const res=await req('/api/me/badges/notice'),value=await res.json();assert.equal(res.headers.get('cache-control'),'no-store');assert.equal(value.notice.badges.length,3);
    assert.equal((await req('/api/me/badges/notice',{through:value.notice.through})).status,200);
    assert.equal((await req('/api/me/badges/notice',{through:value.notice.through})).status,200);
    assert.equal((await(await req('/api/me/badges/notice')).json()).notice,null);
    assert.equal((await req('/api/me/badges/notice',{through:value.notice.through,uid:'wx:other'})).status,400);
    for(const p of ['/badge-awards.js','/badge-award-markup.js','/badge-awards.css','/assets/badges/october_2026_crown.png','/assets/badges/october_2026_book-large.png'])assert.equal((await req(p)).status,200,p);
  } finally {await new Promise(r=>app.server.close(r));app.store.close();}
});
test('前台通知合并为3/2/1枚；确认断网只重试确认，后台与换号不误确认', async () => {
  const defs=require('../miniprogram/badges').catalogue.filter(b=>b.permanent),rank=defs.find(b=>b.rank===1),table=defs.find(b=>b.id.endsWith('table')),book=defs.find(b=>b.id.endsWith('book'));
  for(const badges of [[rank,table,book],[table,book],[table]]) {
    const p=presentation.present({badges});assert.equal(p.count,badges.length);
    assert.equal(p.ranked,badges.length===3);assert.equal(p.secondary.length,badges.length===1?0:2);
  }
  let account='one',shown=0,acked=0,fail=true,unread=true;
  const n=presentation.createNotifier({account:()=>account,canShow:()=>true,read:async()=>({notice:unread?{badges:[table],through:1}:null}),show:async value=>{shown++;assert.equal(value.hero.title,'共建圆桌');return true},ack:async()=>{if(fail){fail=false;throw Error('offline')}acked++;unread=false},setTimeout:()=>1,clearTimeout(){}});
  await n.start();assert.equal(shown,1);assert.equal(acked,0);await n.check();assert.equal(acked,1);n.stop();
  let finish;const next=presentation.createNotifier({account:()=>account,canShow:()=>true,read:async()=>({notice:{badges:[book],through:2}}),show:()=>new Promise(r=>finish=r),ack:async()=>acked++,setTimeout:()=>1,clearTimeout(){}});
  const pending=next.start();await Promise.resolve();account='two';finish(true);await pending;assert.equal(acked,1);next.stop();
});

test('小程序只在首页/我的安全时提醒；临时离开不会读掉通知，服务端图片使用同源地址', async () => {
  let options, shown, resolveDialog;
  const data={loading:false},controller={alive:true,foreground:true,data};
  const shared={currentDialog:null,dialogQueue:[],data:{dialog:{id:1}},finish(confirm){resolveDialog({confirm});}};
  const host={route:'pages/lobby/lobby',foreground:true,selectComponent:()=>shared};
  const module={exports:{}};
  vm.runInNewContext(readFileSync(require.resolve('../miniprogram/badge-notices'),'utf8'),{
    module,wx:{getStorageSync:()=> 'one',navigateTo(){}},require:name=>name==='./api'?{assetUrl:p=>'https://test.invalid'+p,request(){}}
      :name==='./dialog'?{show:value=>{shown=value;shared.currentDialog={options:value};return new Promise(r=>resolveDialog=r);}}
      :name==='./avoidance-notices'?{surface:()=>({host,controller,data})}
      :{createNotifier:value=>{options=value;return {start(){},check(){},stop(){}};}},
  });
  const notifier=module.exports.create();assert.equal(options.canShow(),true);
  for(const route of ['pages/table/table','pages/profile/profile','pages/stats/stats']){host.route=route;assert.equal(options.canShow(),false);}
  host.route='pages/me/me';assert.equal(options.canShow(),true);
  for(const key of ['loading','monthlyReset','playerCard','entrySheet']){data[key]={};assert.equal(options.canShow(),false);delete data[key];}
  const b=require('../miniprogram/badges').catalogue.find(b=>b.id==='october_2026_book');
  const pending=options.show(presentation.present({badges:[b]}));
  assert.equal(shown.awards.hero.imageUrl,'https://test.invalid'+b.imageUrl);
  assert.equal(shown.awards.badges[0].largeImageUrl,'https://test.invalid'+b.largeImageUrl);
  notifier.stop();assert.equal(await pending,false);notifier.stop();
});
