const { test } = require("node:test");
const assert = require("node:assert/strict");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { randomUUID, createHash } = require("node:crypto");
const { createApp } = require("../server/app");
const { newRoom, enter, command, publicView, BOARDS } = require("../server/engine");
const { Store } = require("../server/store");
const { Leaderboard, periodRange } = require("../server/leaderboard");
const { saveProfile } = require("../server/profile");
const { publicRules, validateRules, policy } = require("../server/scoring");
const configured = require("../server/scoring-rules.json");
function run(room,type,extra={},uid=room.host) { command(room,uid,{type,stage:room.stage,...extra}); }
function deal({prefix="wx:",board="classic",capacity=6,scoreEnabled=true}={}) {
  const room=newRoom("123456",prefix+"1","房主",board,capacity);
  for(let i=2;i<=capacity;i++) enter(room,prefix+i,"玩家"+i);
  run(room,"updateSettings",{board,capacity,visible:false,scoreEnabled});
  room.players.forEach(p=>p.ready=true);run(room,"start",{flexible:true});
  if(capacity===6) room.roles=Object.fromEntries(room.players.map((p,i)=>[p.uid,["merlin","percival","servant","servant","morgana","assassin"][i]]));
  return room;
}
function finish(room,extra={scoreReason:"assassination",scoreTarget:3}) {run(room,"finishTools",{replace:true,...extra});return room.matchRecord.players.map(p=>p.score.total);}
function knightDeal(options={}) {
  const room=deal({board:'knights',capacity:12,...options});
  const roles=['merlin','percival','servant','blueLancelot','redLancelot','gareth','servant','mordred','morgana','redSwordsman','assassin','gaheris','servant'];
  room.roles=Object.fromEntries(room.players.map((player,index)=>[player.uid,roles[index]]));
  return room;
}
function beforeLossPoints(options) {
  const room = deal(options);
  room.scorePolicy.version = 'avalon-2026-11-v16';
  room.scorePolicy.awards = room.scorePolicy.awards.filter(award => !['good_loss', 'evil_loss'].includes(award.id));
  return room;
}
function legacyDeal(version) {
  const room = beforeLossPoints();
  room.scorePolicy.version = 'avalon-2026-10-' + version;
  const points = { good_win: 3, good_stage: 2, good_stage_role: 1, evil_win: 3, role: 1, shield: 2 };
  for (const award of room.scorePolicy.awards) if (Object.hasOwn(points, award.id)) award.points = points[award.id];
  return room;
}
test('十二骑士10到13人开启计分后，三绿和提前盘刀按新分值计分且派西挡刀不额外加分，经典板不提供提前盘刀',()=>{
  for(const [board,capacity] of [['knights-10',10],['knights-11',11],['knights',12],['knights-13',13]]) {
    const room=newRoom('123456','wx:host','房主',board,capacity);
    assert.equal(room.scoreEnabled,false);assert.equal(publicView(room,room.host).scoreSettings.unavailableReason,null);
    for(const reason of ['assassination','early_assassination']) {
      const good=deal({board,capacity}),target=good.players.find(player=>good.roles[player.uid]==='percival').seat;
      assert.deepEqual(publicView(good,good.host).scoreSettlement.map(option=>option.id),['assassination','quest_fail']);
      finish(good,{scoreReason:reason,scoreTarget:target});
      for(const player of good.matchRecord.players) assert.equal(player.score.total,player.faction==='evil'?1:['merlin','percival'].includes(player.roleId)?12:9);
      assert.ok(!good.matchRecord.players.find(player=>player.seat===target).score.breakdown.some(award=>award.id==='shield'));
    }
    for(const reason of ['assassination','quest_fail','five_rejections','early_assassination']) {
      const bad=deal({board,capacity}),merlin=bad.players.find(player=>bad.roles[player.uid]==='merlin').seat;
      finish(bad,{scoreReason:reason,scoreTarget:merlin});
      assert.equal(bad.result.winner,'evil');
      for(const player of bad.matchRecord.players) assert.equal(player.score.total,player.faction==='evil'?9:!['assassination','early_assassination'].includes(reason)?1:['merlin','percival'].includes(player.roleId)?2:3);
    }
  }
  const classic=deal();assert.ok(!publicView(classic,classic.host).scoreSettlement.some(option=>option.id==='early_assassination'));
  assert.throws(()=>finish(classic,{scoreReason:'early_assassination',scoreTarget:1}),/结束原因无效/);
});
test('十二骑士按换牌后角色与转换后阵营得分，出局保留最后阵营，提前挡刀可得奖励',()=>{
  const room=knightDeal();
  room.knights.players['wx:4'].faction='evil';room.knights.players['wx:5'].faction='good';
  room.roles['wx:6']='redHunter';room.knights.players['wx:6'].alive=false;
  room.roles['wx:7']='blueHunter';
  finish(room,{scoreReason:'early_assassination',scoreTarget:5});
  assert.deepEqual(room.matchRecord.players.slice(0,7).map(player=>player.score.total),[12,12,9,1,15,1,9]);
  assert.equal(room.matchRecord.players[3].faction,'evil');assert.equal(room.matchRecord.players[4].faction,'good');
  assert.equal(room.matchRecord.players[5].alive,false);assert.equal(room.matchRecord.players[5].roleId,'redHunter');
  const lostRole=knightDeal();lostRole.roles['wx:1']='redKnight';lostRole.roles['wx:2']='blueGuard';
  finish(lostRole,{scoreReason:'quest_fail'});
  assert.equal(lostRole.matchRecord.players[0].score.total,9);assert.equal(lostRole.matchRecord.players[1].score.total,1);
});
test('十二骑士空刀依据存活梅林判胜，出局目标无效；管理员更正用同一快照判定',()=>{
  const living=knightDeal();finish(living,{scoreReason:'assassination',scoreTarget:0});assert.equal(living.result.winner,'good');
  const absent=knightDeal();absent.knights.players['wx:1'].alive=false;
  const snapshot=structuredClone(absent);
  assert.throws(()=>finish(absent,{scoreReason:'assassination',scoreTarget:1}),/在场/);assert.deepEqual(absent,snapshot);
  finish(absent,{scoreReason:'assassination',scoreTarget:0});assert.equal(absent.result.winner,'evil');assert.equal(absent.matchRecord.players[0].score.total,2);
  const store=new Store(':memory:');try {
    store.transaction(()=>store.save(absent));
    store.transaction(()=>store.correctMatch(absent.matchId,{revision:0,scoreReason:'early_assassination',scoreTarget:0}));
    assert.equal(store.matchesFor('wx:1').records[0].winner,'evil');assert.equal(store.statsFor('wx:1').score.total,2);
    assert.throws(()=>store.transaction(()=>store.correctMatch(absent.matchId,{revision:1,scoreReason:'assassination',scoreTarget:1})),/在场/);
    store.transaction(()=>store.correctMatch(absent.matchId,{revision:1,scoreReason:'assassination',scoreTarget:2}));
    assert.equal(store.statsFor('wx:2').score.total,12);
    const classic=deal();finish(classic);store.transaction(()=>store.save(classic));
    assert.throws(()=>store.transaction(()=>store.correctMatch(classic.matchId,{revision:0,scoreReason:'early_assassination',scoreTarget:1})),/结束原因无效/);
  }finally {store.close();}
});
test('结束十二骑士并作废未完成技能时还原身份与阵营，再计分；无效请求不改变技能',()=>{
  const room=knightDeal();run(room,'beginActivity',{kind:'skills'});
  room.knights.players['wx:1'].alive=false;room.roles['wx:4']='redKnight';
  const snapshot=structuredClone(room);
  assert.throws(()=>run(room,'finishTools',{scoreReason:'assassination',scoreTarget:0}),e=>e.status===409);assert.deepEqual(room,snapshot);
  assert.throws(()=>finish(room,{scoreReason:'assassination',scoreTarget:-1}),/目标/);assert.deepEqual(room,snapshot);
  finish(room,{scoreReason:'assassination',scoreTarget:0});
  assert.equal(room.result.winner,'good');assert.equal(room.matchRecord.players[0].alive,true);
  assert.equal(room.matchRecord.players[3].roleId,'blueLancelot');assert.equal(room.matchRecord.players[3].score.total,9);
  assert.equal(room.knights.snapshot,undefined);
});
test('十二骑士积分进入明细榜单和跨板汇总，关闭仍排除，旧规则局不补算',()=>{
  const store=new Store(':memory:');try {
    const first=knightDeal();finish(first);store.transaction(()=>store.save(first));
    const second=deal();finish(second);store.transaction(()=>store.save(second));
    assert.equal(store.statsFor('wx:3').score.total,30);
    assert.equal(store.matchesFor('wx:3',0,20,true).total,2);
    const ranking=new Leaderboard(store).read('wx:3',new URLSearchParams('metric=points'));
    assert.equal(ranking.me.points,15);assert.equal(ranking.me.total,1);assert.equal(ranking.me.status,'ranked');
    const loss=knightDeal();finish(loss,{scoreReason:'early_assassination',scoreTarget:1});store.transaction(()=>store.save(loss));
    assert.equal(store.statsFor('wx:3').score.games,3);assert.equal(store.statsFor('wx:3').score.total,33);
    const off=knightDeal({scoreEnabled:false});run(off,'finishTools',{winner:'good'});
    assert.ok(off.matchRecord.players.every(player=>player.score.status==='excluded'));
    const old=knightDeal();delete old.scorePolicy.boards.knights;run(old,'finishTools',{winner:'good'});
    store.transaction(()=>store.save(old));assert.equal(old.matchRecord.players[0].score.status,'excluded');
    assert.throws(()=>store.transaction(()=>store.correctMatch(old.matchId,{revision:0,scoreReason:'assassination',scoreTarget:1})),/不在计分范围/);
    assert.match(publicRules().scopeLabel,/十二骑士/);assert.match(publicRules().notes.join(''),/结束时的角色与阵营/);
  }finally {store.close();}
});
test('所有板子和人数的计分及徽章默认关闭',()=>{
  for(const board of BOARDS.filter(board=>board.available)) for(const capacity of board.counts) {
    const room=newRoom('123456','wx:host','房主',board.id,capacity);
    assert.equal(room.scoreEnabled,false);
    assert.equal(publicView(room,room.host).badgeSettings.enabled,false);
    delete room.scoreEnabled;
    assert.equal(publicView(room,room.host).scoreSettings.enabled,false);
  }
  assert.match(publicRules().notes.join(''),/新建房间默认关闭计分/);
});
test('房主可手动修改计分；切换板子或人数重设默认并让全员重新准备，相同配置保留选择',()=>{
  const room=newRoom('123456','wx:1','房主');enter(room,'wx:2','朋友');room.players.forEach(p=>p.ready=true);
  const initial=structuredClone(room);
  assert.throws(()=>run(room,'updateSettings',{board:room.board,capacity:room.capacity,visible:false,scoreEnabled:true},'wx:2'),e=>e.status===403);
  assert.deepEqual(room,initial);
  assert.throws(()=>run(room,'updateSettings',{board:'classic-court',capacity:10,visible:false,scoreEnabled:'true'}),/计分设置/);
  assert.deepEqual(room,initial);
  run(room,'updateSettings',{board:room.board,capacity:room.capacity,visible:false,scoreEnabled:true});
  assert.equal(room.scoreEnabled,true);assert.ok(room.players.every(p=>!p.ready));assert.notEqual(room.stage,initial.stage);
  run(room,'configure',{board:'classic-court',capacity:10});assert.equal(room.scoreEnabled,false);
  run(room,'updateSettings',{board:room.board,capacity:room.capacity,visible:false,scoreEnabled:true});
  run(room,'configure',{board:room.board,capacity:room.capacity});assert.equal(room.scoreEnabled,true);
  run(room,'configure',{board:'classic',capacity:6});assert.equal(room.scoreEnabled,false);
  for(const [board,capacity,other] of [['knights-10',10,'classic-court'],['knights-11',11,'classic-11'],['knights',12,'classic-court']]) {
    run(room,'configure',{board,capacity});assert.equal(room.scoreEnabled,false);
    run(room,'updateSettings',{board,capacity,visible:false,scoreEnabled:false});
    run(room,'configure',{board,capacity});assert.equal(room.scoreEnabled,false);
    room.players.forEach(p=>p.ready=true);
    run(room,'configure',{board:other,capacity});assert.equal(room.scoreEnabled,false);assert.ok(room.players.every(p=>!p.ready));
    run(room,'configure',{board,capacity});assert.equal(room.scoreEnabled,false);
  }
  run(room,'configure',{board:'knights-13',capacity:13});assert.equal(room.scoreEnabled,false);
  run(room,'configure',{board:'chaos',capacity:12});assert.equal(room.scoreEnabled,false);
});
test('发牌后房主不能改计分，同房重开沿用开关并兼容旧牌局',()=>{
  const room=deal();const snapshot=structuredClone(room);
  assert.equal(publicView(room,room.host).scoreSettings.editable,false);
  assert.throws(()=>run(room,'updateSettings',{board:room.board,capacity:room.capacity,visible:false,scoreEnabled:false}),e=>e.status===409);
  assert.deepEqual(room,snapshot);
  delete room.scoreEnabled;delete room.scorePolicy.defaultEnabledBoards;room.scorePolicy.defaultEnabledMinPlayers=10;
  assert.equal(publicView(room,room.host).scoreSettings.enabled,true);assert.equal(finish(room)[2],15);
  run(room,'rematch');assert.equal(room.scorePolicy,undefined);assert.equal(room.scoringFacts,undefined);
  assert.equal(publicView(room,room.host).scoreSettings.enabled,true);
  const enabledRoom = deal();
  const firstMatch = enabledRoom.matchId;
  finish(enabledRoom);
  run(enabledRoom, 'rematch');
  assert.equal(enabledRoom.scoreEnabled, true);
  for (const player of enabledRoom.players) run(enabledRoom, 'ready', { ready: true }, player.uid);
  run(enabledRoom, 'start', { flexible: true });
  assert.notEqual(enabledRoom.matchId, firstMatch);
  finish(enabledRoom, { scoreReason: 'quest_fail' });
  assert.ok(enabledRoom.matchRecord.players.every(player => player.score.status === 'scored'));
  const disabledKnights=knightDeal({scoreEnabled:false});run(disabledKnights,'terminate');run(disabledKnights,'rematch');assert.equal(disabledKnights.scoreEnabled,false);
});
test('房主关闭只排除积分，胜负仍归档，不改变已有积分；开启不能绕过板子范围',()=>{
  const store=new Store(':memory:');
  try {
    const first=deal();finish(first);store.transaction(()=>store.save(first));
    const off=deal({scoreEnabled:false});
    assert.equal(publicView(off,off.host).scoreSettlement.length,0);
    assert.throws(()=>finish(off),/计分结束原因无效/);
    run(off,'finishTools',{winner:'evil'});store.transaction(()=>store.save(off));
    assert.equal(off.matchRecord.players[2].score.status,'excluded');assert.equal(off.matchRecord.players[2].score.reason,'本局未开启计分');
    assert.equal(store.statsFor('wx:3').losses,1);assert.equal(store.statsFor('wx:3').score.games,1);

    assert.throws(()=>store.transaction(()=>store.correctMatch(off.matchId,{revision:0,scoreReason:'quest_fail'})),/不在计分范围/);
    const reverse=deal({capacity:9});run(reverse,'finishTools',{winner:'good'});
    assert.ok(reverse.matchRecord.players.every(p=>p.score.status==='excluded'));
  } finally {store.close();}
});
test("三蓝车刺中、未中、派西被刺、普通好人挡刀、刺到坏人和空刀正确分解积分",()=>{
  const hit=deal();
  assert.deepEqual(finish(hit,{scoreReason:"assassination",scoreTarget:1}),[2,2,3,3,9,9]);
  for(const player of hit.matchRecord.players.slice(0,2)) assert.deepEqual(player.score.breakdown,[{id:'good_stage_role',label:'梅林／派西三绿阶段奖励',points:2}]);
  for(const player of hit.matchRecord.players.slice(4)) assert.deepEqual(player.score.breakdown,[{id:'evil_win',label:'坏人获胜',points:9}]);
  assert.deepEqual(finish(deal()),[12,12,15,9,1,1]);
  assert.deepEqual(finish(deal(),{scoreReason:"assassination",scoreTarget:2}),[12,12,9,9,1,1]);
  for(const target of [0,5]) assert.deepEqual(finish(deal(),{scoreReason:"assassination",scoreTarget:target}),[12,12,9,9,1,1]);
  for(const reason of ["quest_fail","five_rejections"]) assert.deepEqual(finish(deal(),{scoreReason:reason}),[1,1,1,1,9,9]);
});
test('测试房间和开发账号可归档及更正积分，纯陪测对局不归档',()=>{
  for(const prefix of ['wx:','dev:','test:']) {
    const lobby=newRoom('123456',prefix+'1','房主','knights',12);lobby.testRoom=true;
    assert.equal(publicView(lobby,lobby.host).scoreSettings.unavailableReason,null);
    assert.equal(publicView(lobby,lobby.host).scoreNotice,"本局未开启计分");
    run(lobby,'updateSettings',{board:lobby.board,capacity:lobby.capacity,visible:false,scoreEnabled:false});
    assert.equal(publicView(lobby,lobby.host).scoreNotice,'本局未开启计分');
    run(lobby,'updateSettings',{board:lobby.board,capacity:lobby.capacity,visible:false,scoreEnabled:true});
    assert.equal(publicView(lobby,lobby.host).scoreNotice,null);
    for(const testRoom of [false,true]) {
      const store=new Store(':memory:');try {
        const room=deal({prefix});room.testRoom=testRoom;
        // Persisted policies from before this change must not block an active test game.
        room.scorePolicy.excludedIdentityPrefixes=['dev:','test:'];
        assert.equal(publicView(room,room.host).scoreNotice,null);
        assert.ok(publicView(room,room.host).scoreSettlement.length>0);
        assert.deepEqual(finish(room),[12,12,15,9,1,1]);
        store.transaction(()=>store.save(room));store.transaction(()=>store.save(room));
        const uid=prefix+'3';
        if(prefix==='test:') {
          assert.equal(store.statsFor(uid).score.games,0);
          assert.equal(store.matchesFor(uid).total,0);
          assert.equal(store.db.prepare('SELECT count(*) AS n FROM matches').get().n,0);
          assert.equal(publicView(room,uid).myScore,null);
          continue;
        }
        assert.equal(store.statsFor(uid).score.total,15);
        assert.equal(store.statsFor(uid).score.games,1);

        assert.equal(store.matchesFor(uid,0,20,true).total,1);
        assert.equal(publicView(room,uid).myScore.total,15);
        assert.ok(store.matchScoreData(room.matchId).players.every(player=>player.editable));
        store.transaction(()=>store.correctMatch(room.matchId,{revision:0,scoreReason:'quest_fail'}));
        assert.equal(store.statsFor(uid).score.total,1);

        assert.equal(store.statsFor(prefix+'5').score.total,9);
      } finally {store.close();}
    }
  }
  assert.match(publicRules().notes.join(''),/陪测账号不保存个人战绩、积分及趣味记录/);
});
test('正式玩家与陪测账号同桌的十二骑士正常结算并计入积分榜',()=>{
  const store=new Store(':memory:');try {
    const room=knightDeal();room.testRoom=true;
    const player=room.players[11],previousUid=player.uid;player.uid='test:companion';
    room.roles[player.uid]=room.roles[previousUid];delete room.roles[previousUid];
    room.knights.players[player.uid]=room.knights.players[previousUid];delete room.knights.players[previousUid];
    assert.deepEqual(publicView(room,room.host).scoreSettlement.map(option=>option.id),['assassination','quest_fail']);
    finish(room,{scoreReason:'early_assassination',scoreTarget:1});
    store.transaction(()=>store.save(room));
    assert.ok(room.matchRecord.players.filter(player=>!player.uid.startsWith('test:')).every(player=>player.score.status==='scored'));
    assert.equal(store.statsFor(player.uid).score.games,0);
    assert.equal(store.statsFor(player.uid).score.total,0);
    assert.equal(publicView(room,player.uid).myScore,null);
    saveProfile(store,'wx:1',{nickname:'房主',version:0,leaderboardVisible:true});
    const ranking=new Leaderboard(store).read('wx:1',new URLSearchParams('metric=points'));
    assert.equal(ranking.me.points,2);assert.equal(ranking.me.total,1);assert.equal(ranking.me.status,'ranked');
  }finally{store.close();}
});
test("规则与表单在开局固定，修改服务端规则只影响新局，说明随配置生成",()=>{
  const old=deal(), original=configured.awards[0].points;
  try {
    configured.awards[0].points=7;
    const fresh=deal();
    assert.equal(finish(old)[2],15);assert.equal(finish(fresh)[2],13);
    assert.notEqual(old.scorePolicy.fingerprint,fresh.scorePolicy.fingerprint);
    assert.match(publicRules().items[0].text,/7 分/);
  } finally {configured.awards[0].points=original;}
  const bad=policy();bad.awards[0].when.secret="anything";assert.throws(()=>validateRules(bad));
  const alternatives=policy();alternatives.awards[0].when={faction:['good','evil'],outcome:['win','loss'],reason:['quest_fail','five_rejections'],isTarget:false};
  assert.match(publicRules(alternatives).items[0].text,/好人／坏人 · 获胜／失利 · 三次任务失败／连续五次组队被否决 · 最终刺杀目标不是本人/);
});
test('角色排除条件由服务端下发说明，拒绝无效配置',()=>{
  assert.match(publicRules().items.find(item=>item.id==='good_stage').text,/梅林／派西维尔除外/);
  assert.match(publicRules().items.find(item=>item.id==='shield').text,/梅林／派西维尔除外/);
  for(const invalid of [[],null,123,['merlin',null],'']) {
    const rules=policy();rules.awards[0].when.roleIdNot=invalid;
    assert.throws(()=>validateRules(rules),/排除角色/);
  }
});
test('规则对照表展示每人基础总分，额外奖励独立下发且随配置变化',()=>{
  const rules=publicRules();
  assert.deepEqual(rules.table.rows.map(row=>row.scores),[[12,2,1],[12,2,1],[9,3,1],[1,9,9]]);
  assert.deepEqual(rules.bonuses.map(({id,points})=>({id,points})),[
    {id:'shield',points:6},{id:'honor_mvp',points:1},{id:'honor_svp',points:1},
  ]);
  assert.match(rules.table.note,/3蓝车.*提前起刀/);
  assert.match(rules.bonuses[0].text,/梅林、派西除外/);
  const custom=policy();
  custom.awards.find(award=>award.id==='good_win').points=10;
  custom.awards.find(award=>award.id==='shield').points=8;
  const changed=publicRules(custom);
  assert.deepEqual(changed.table.rows.map(row=>row.scores),[[13,2,1],[13,2,1],[10,3,1],[1,9,9]]);
  assert.equal(changed.bonuses[0].points,8);
  assert.match(changed.items.find(item=>item.id==='shield').text,/：\+8 分$/);
});
test('v13 新分值不改写 v11/v12 开局与历史快照，管理员更正仍沿用原分值',()=>{
  const store=new Store(':memory:');
  try {
    for (const [version, shield] of [['v11',3],['v12',2]]) {
      const old=legacyDeal(version);old.scorePolicy.awards.find(item=>item.id==='shield').points=shield;
      assert.deepEqual(finish(old),[4,4,3+shield,3,0,0]);
      store.transaction(()=>store.save(old));
      store.transaction(()=>store.correctMatch(old.matchId,{revision:0,scoreReason:'assassination',scoreTarget:4}));
      assert.equal(store.matchFor('wx:3',old.matchId).score.total,3);
      assert.equal(store.matchFor('wx:4',old.matchId).score.total,3+shield);
      assert.equal(store.matchFor('wx:4',old.matchId).score.ruleVersion,'avalon-2026-10-'+version);
    }
    const fresh=deal();assert.equal(fresh.scorePolicy.version,'avalon-2026-11-v18');
    assert.deepEqual(finish(fresh),[12,12,15,9,1,1]);
    assert.deepEqual(fresh.matchRecord.players[2].score.breakdown,[
      {id:'good_win',label:'好人获胜',points:9},
      {id:'shield',label:'挡刀奖励',points:6},
    ]);
    store.transaction(()=>store.save(fresh));
    store.transaction(()=>store.correctMatch(fresh.matchId,{revision:0,scoreReason:'assassination',scoreTarget:4}));
    assert.equal(store.matchFor('wx:3',fresh.matchId).score.total,9);
    assert.equal(store.matchFor('wx:4',fresh.matchId).score.total,15);
    assert.match(publicRules().items.find(item=>item.id==='shield').text,/：\+6 分$/);
  } finally {store.close();}
});
test('v10 已开局三绿刺中坏人仍为零分，新局坏人每人九分，归档更正沿用各局快照',()=>{
  const store=new Store(':memory:');
  try {
    const old=legacyDeal('v10');
    const award=old.scorePolicy.awards.find(item=>item.id==='evil_win');
    award.label='坏人任务获胜';award.when.reason=['quest_fail','five_rejections'];
    assert.deepEqual(finish(old,{scoreReason:'assassination',scoreTarget:1}),[1,1,2,2,0,0]);
    store.transaction(()=>store.save(old));
    store.transaction(()=>store.correctMatch(old.matchId,{revision:0,scoreReason:'quest_fail'}));
    assert.equal(store.matchFor('wx:5',old.matchId).score.total,3);
    store.transaction(()=>store.correctMatch(old.matchId,{revision:1,scoreReason:'assassination',scoreTarget:1}));
    assert.equal(store.matchFor('wx:5',old.matchId).score.total,0);
    assert.equal(store.matchFor('wx:5',old.matchId).score.ruleVersion,'avalon-2026-10-v10');
    const fresh=deal();assert.deepEqual(finish(fresh,{scoreReason:'assassination',scoreTarget:1}),[2,2,3,3,9,9]);
    store.transaction(()=>store.save(fresh));
    for(const uid of ['wx:5','wx:6']) assert.equal(store.statsFor(uid).score.total,9);
    store.transaction(()=>store.correctMatch(fresh.matchId,{revision:0,scoreReason:'assassination',scoreTarget:2}));
    for(const uid of ['wx:5','wx:6']) assert.equal(store.statsFor(uid).score.total,1);
    store.transaction(()=>store.correctMatch(fresh.matchId,{revision:1,scoreReason:'assassination',scoreTarget:1}));
    for(const uid of ['wx:5','wx:6']) assert.equal(store.statsFor(uid).score.total,9);
  } finally {store.close();}
});
test('调整前开局的规则仍发梅派阶段分和派西挡刀分，归档及管理员更正保留旧分值',()=>{
  const store=new Store(':memory:');
  try {
    const old=deal();old.scorePolicy.version='avalon-2026-10-v6';
    old.scorePolicy.awards = [
      {id:'good_win',label:'好人获胜',points:2,when:{faction:'good',outcome:'win'}},
      {id:'good_stage',label:'三绿阶段奖励',points:1,when:{faction:'good',outcome:'loss',reason:['assassination','early_assassination']}},
      {id:'evil_win',label:'坏人获胜',points:3,when:{faction:'evil',outcome:'win'}},
      {id:'role',label:'梅林／派西角色奖励',points:1,when:{faction:'good',outcome:'win',roleId:['merlin','percival']}},
      {id:'shield',label:'挡刀奖励',points:2,when:{faction:'good',outcome:'win',reason:['assassination','early_assassination'],isTarget:true}},
    ];
    assert.deepEqual(finish(old,{scoreReason:'assassination',scoreTarget:1}),[1,1,1,1,3,3]);
    store.transaction(()=>store.save(old));
    store.transaction(()=>store.correctMatch(old.matchId,{revision:0,scoreReason:'assassination',scoreTarget:2}));
    const score=store.matchesFor('wx:2').records[0].score;
    assert.equal(score.total,5);assert.equal(score.ruleVersion,'avalon-2026-10-v6');
    assert.ok(score.breakdown.some(award=>award.id==='shield'));
    assert.deepEqual(finish(deal(),{scoreReason:'assassination',scoreTarget:2}),[12,12,9,9,1,1]);
  } finally {store.close();}
});
test("结算无身份预览，非法目标不泄露身份，只有房主能提交，结束后只返回本人积分",()=>{
  const room=deal();room.spectators=[{uid:"wx:observer",name:"围观",seat:null}];
  assert.equal(publicView(room,"wx:1").myScore,null);
  assert.doesNotMatch(JSON.stringify(publicView(room,"wx:1").scoreSettlement),/merlin|percival|wx:/);
  assert.throws(()=>run(room,"finishTools",{scoreReason:"assassination",scoreTarget:3},"wx:2"));
  for(const target of [-1,7,"3",null]) assert.throws(()=>finish(room,{scoreReason:"assassination",scoreTarget:target}),/目标|空刀/);
  assert.equal(room.phase,"tools");finish(room);
  assert.equal(publicView(room,"wx:3").myScore.total,15);
  assert.equal(publicView(room,"wx:observer").myScore,null);
  assert.doesNotMatch(JSON.stringify(publicView(room,"wx:3")),/wx:1|wx:2|scorePolicy|scoringFacts|"uid"/);
});
test("9人经典基础和逆仆均支持计分且默认关闭", () => {
  const lobby = newRoom("123456", "wx:1", "房主", "classic-court", 9);
  assert.equal(lobby.scoreEnabled, false);
  assert.equal(publicView(lobby, lobby.host).scoreSettings.unavailableReason, null);
  const room = deal({ board: "classic-court", capacity: 9 });
  const target = room.players.find(player => room.roles[player.uid] === "servant").seat;
  finish(room, { scoreReason: "assassination", scoreTarget: target });
  assert.equal(room.result.winner, "good");
  for (const player of room.matchRecord.players) {
    assert.equal(player.score.status, "scored");
    assert.equal(player.score.total, player.faction === "evil" ? 1 : player.seat === target ? 15 : ["merlin", "percival"].includes(player.roleId) ? 12 : 9);
  }
  const reverse = newRoom("654321", "wx:1", "房主", "classic", 9);
  assert.equal(publicView(reverse, reverse.host).scoreSettings.unavailableReason, null);
  assert.equal(reverse.scoreEnabled, false);
});

test("积分资格独立于战绩；旧开局及缺少依据不会计分",()=>{
  for(const variant of ["legacy","unknown","reverse","terminated"]) {
    const room=variant==="reverse"?deal({capacity:9}):deal();
    if(variant==="legacy") delete room.scorePolicy;
    if(variant==="terminated") run(room,"terminate");
    else run(room,"finishTools",{winner:"good",replace:true});
    assert.ok(room.matchRecord.players.every(p=>p.score.status==="excluded"));
    if(variant!=="terminated") assert.ok(room.matchRecord.players.every(p=>["win","loss"].includes(p.outcome)));
  }
});
test("记账幂等、事务回滚、零分分母和计分局筛选正确，删除房间不删除积分",()=>{
  const store=new Store(":memory:");try{
    const room=beforeLossPoints();finish(room);store.transaction(()=>store.save(room));
    const score=store.statsFor("wx:5").score;assert.equal(score.games,1);assert.equal(score.average,0);
    store.transaction(()=>store.save(room));assert.equal(store.statsFor("wx:3").score.total,15);
    const second=deal();finish(second,{scoreReason:"quest_fail"});
    assert.throws(()=>store.transaction(()=>{store.save(second);throw Error("rollback");}));
    assert.equal(store.statsFor("wx:3").score.games,1);
    const unknown=deal();run(unknown,"finishTools",{winner:"good"});store.transaction(()=>store.save(unknown));
    assert.equal(store.matchesFor("wx:3").total,2);assert.equal(store.matchesFor("wx:3",0,20,true).total,1);
    store.remove(room.code);assert.equal(store.statsFor("wx:3").score.total,15);
  }finally{store.close();}
});
test("连续获胜不追加积分；旧快照的连胜配置被忽略且不再返回连胜统计",()=>{
  assert.equal(policy().streakBonus,undefined);
  assert.doesNotMatch(JSON.stringify(publicRules()),/连胜/);
  assert.doesNotThrow(()=>validateRules(policy()));
  const store=new Store(":memory:");try{
    for(let i=0;i<4;i++) {
      const room=deal();
      room.scorePolicy.streakBonus={enabled:true,threshold:3,points:99,label:"旧连胜奖励"};
      finish(room);store.transaction(()=>store.save(room));
      assert.equal(publicView(room,"wx:3").myScore.total,15);
      assert.equal(publicView(room,"wx:3").myScore.streak,undefined);
    }
    const stats=store.statsFor("wx:3");
    assert.equal(stats.score.total,60);assert.equal(stats.score.games,4);
    assert.equal(stats.score.current,undefined);assert.equal(stats.score.best,undefined);
    assert.ok(store.matchesFor("wx:3").records.every(row=>row.score.total===15 && !row.score.breakdown.some(item=>item.id==="streak")));
    const loss=deal();finish(loss,{scoreReason:"assassination",scoreTarget:1});store.transaction(()=>store.save(loss));
    assert.equal(store.statsFor("wx:3").score.total,63);
  }finally{store.close();}
});
test("移除连胜后历史得分保留，更正和删除其他对局不改写已结算积分",()=>{
  const store=new Store(":memory:");try{
    const old=deal();finish(old);
    const score=old.matchRecord.players.find(player=>player.uid==="wx:3").score;
    score.total+=1;score.breakdown.push({id:"streak",label:"历史奖励",points:1});
    store.transaction(()=>store.save(old));
    const later=deal();finish(later);store.transaction(()=>store.save(later));
    store.transaction(()=>store.correctMatch(later.matchId,{revision:0,scoreReason:"quest_fail"}));
    const historical=()=>store.matchesFor("wx:3").records.find(row=>row.id===old.matchId).score;
    assert.equal(historical().total,16);assert.ok(historical().breakdown.some(item=>item.id==="streak"));
    for(const action of ["delete","restore"]) {
      store.transaction(()=>store.manageMatches({action,matches:[{id:later.matchId,revision:store.matchScoreData(later.matchId).revision}]}));
      assert.equal(historical().total,16);
    }
  }finally{store.close();}
});
test("积分榜同分并列，零分可上榜，公开设置与北京时间月界沿用现有行为",()=>{
  const store=new Store(":memory:");try{
    for(let i=1;i<=6;i++) store.transaction(()=>saveProfile(store,"wx:"+i,{nickname:"玩家"+i,version:0}));
    const room=beforeLossPoints({board:"classic-court",capacity:10});
    const roles=["merlin","percival","servant","servant","morgana","assassin","servant","servant","mordred","oberon"];
    room.roles=Object.fromEntries(room.players.map((p,i)=>[p.uid,roles[i]]));
    finish(room);const now=Date.now(),range=periodRange("month",now);room.matchRecord.endedAt=range.start;
    store.transaction(()=>store.save(room));const board=new Leaderboard(store);
    const result=board.read("wx:5",new URLSearchParams("metric=points&period=month"),now);
    assert.deepEqual(result.rows.map(row=>row.rank),[1,2,2,4,4,4,7,7,7,7]);assert.equal(result.me.points,0);assert.equal(result.me.rank,7);
    assert.doesNotMatch(JSON.stringify(result),/wx:|"uid"|breakdown|roleId/);
    const previous=board.read("wx:5",new URLSearchParams("metric=points"),range.start-1);
    assert.equal(previous.me.total,0); // Points never include another month, even without a period parameter.
    store.transaction(()=>saveProfile(store,"wx:3",{nickname:"玩家3",version:1,leaderboardVisible:false}));
    assert.equal(board.read("wx:3",new URLSearchParams("metric=points"),now).me.status,"hidden");
    const nextMonth=board.read("wx:5",new URLSearchParams("metric=points&period=month"),range.end);
    assert.equal(nextMonth.me.total,0);assert.equal(nextMonth.me.points,0);
  }finally{store.close();}
});
test("积分明细与规则快照跨重启保留，旧归档不补算",()=>{
  const dir=mkdtempSync(join(tmpdir(),"shadow-score-")),path=join(dir,"db.sqlite");let store=new Store(path);
  try{
    const room=deal();finish(room);store.transaction(()=>store.save(room));
    const record=store.matchesFor("wx:3").records[0];store.close();store=new Store(path);
    assert.deepEqual(store.matchesFor("wx:3").records[0],record);
    store.transaction(()=>store.archiveMatch({id:"old",board:"classic",endedAt:Date.now(),winner:"good",players:[{uid:"wx:3",role:"忠臣",faction:"good",outcome:"win"}]}));
    assert.equal(store.statsFor("wx:3").score.games,1);
    assert.equal(store.matchesFor("wx:3").records.find(r=>r.id==="old").score.status,"legacy");
  }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});
test("更正整局同步本局积分与胜负，其他对局积分不变；版本冲突和事务失败不会部分更正",()=>{
  const store=new Store(":memory:");try{
    const rooms=[];
    for(let i=0;i<3;i++){const room=deal();finish(room);store.transaction(()=>store.save(room));rooms.push(room);}
    assert.equal(store.statsFor("wx:3").score.total,45);
    const input={revision:0,scoreReason:"quest_fail"};
    assert.throws(()=>store.transaction(()=>{store.correctMatch(rooms[0].matchId,input);throw Error("rollback");}));
    assert.equal(store.statsFor("wx:3").score.total,45);
    store.transaction(()=>store.correctMatch(rooms[0].matchId,input));
    assert.equal(store.statsFor("wx:3").score.total,31);assert.equal(store.statsFor("wx:3").wins,2);

    assert.equal(publicView(store.get("123456"),"wx:3").myScore.total,15);
    assert.throws(()=>store.transaction(()=>store.correctMatch(rooms[0].matchId,input)),error=>error.status===409);
    store.transaction(()=>store.correctMatch(rooms[0].matchId,{revision:1,scoreReason:"assassination",scoreTarget:3}));
    assert.equal(store.statsFor("wx:3").score.total,45);
  }finally{store.close();}
});
test("HTTP积分结算同事务、幂等、本人可见，公开积分表与结算一致",async()=>{
  const app=createApp({database:":memory:",exchangeCode:async code=>code});
  await new Promise(resolve=>app.server.listen(0,"127.0.0.1",resolve));
  const base="http://127.0.0.1:"+app.server.address().port;
  async function req(path,token,data,id=randomUUID()) {
    const response=await fetch(base+path,{method:data?"POST":"GET",headers:{"Content-Type":"application/json",Authorization:"Bearer "+(token || ""),"Idempotency-Key":id},body:data?JSON.stringify(data):undefined});
    return {status:response.status,data:await response.json()};
  }
  try {
    const tokens=[];for(let i=0;i<6;i++) tokens.push((await req("/api/login",null,{code:"score-api-"+i})).data.token);
    const uids=tokens.map(token=>app.store.session(createHash("sha256").update(token).digest("hex")).uid);
    const room=newRoom("123456",uids[0],"房主","classic",6);uids.slice(1).forEach((uid,i)=>enter(room,uid,"玩家"+(i+2)));
    run(room,"updateSettings",{board:room.board,capacity:room.capacity,visible:false,scoreEnabled:true});
    room.players.forEach(p=>p.ready=true);run(room,"start",{flexible:true});
    room.roles=Object.fromEntries(uids.map((uid,i)=>[uid,["merlin","percival","servant","servant","morgana","assassin"][i]]));
    app.store.transaction(()=>app.store.save(room));
    const rules=await req("/api/scoring/rules");
    assert.equal(rules.status,200);
    assert.deepEqual(rules.data.table.rows.map(row=>row.scores),[[12,2,1],[12,2,1],[9,3,1],[1,9,9]]);
    const body={type:"finishTools",stage:room.stage,replace:true,scoreReason:"assassination",scoreTarget:3},id=randomUUID(),path="/api/rooms/123456";
    assert.equal((await req(path+"/commands",tokens[1],body)).status,403);
    const original=app.store.addReceipt;app.store.addReceipt=()=>{throw Error("storage failure");};
    assert.equal((await req(path+"/commands",tokens[0],body,id)).status,500);app.store.addReceipt=original;
    assert.equal(app.store.db.prepare("SELECT count(*) AS n FROM match_scores").get().n,0);
    assert.equal((await req(path,tokens[0])).data.phase,"tools");
    assert.equal((await req(path+"/commands",tokens[0],body,id)).status,200);
    assert.equal((await req(path+"/commands",tokens[0],body,id)).status,200);
    assert.equal((await req(path,tokens[2])).data.myScore.total,15);
    assert.equal((await req("/api/me/matches?scored=1",tokens[4])).data.total,1);
    assert.equal((await req("/api/me/stats",tokens[4])).data.score.average,1);
    assert.equal((await req("/api/me/matches?scored=bad",tokens[4])).status,400);
    assert.equal((await req("/api/me/stats",tokens[2])).data.score.total,15);
    assert.doesNotMatch(JSON.stringify((await req(path,tokens[2])).data),/"uid"|scorePolicy|scoringFacts/);
  }finally{await new Promise(resolve=>app.server.close(resolve));app.store.close();}
});

test('服务端配置支持负分，记录与规则说明使用正确符号且客户端无需新的加分项目',()=>{
  const original=configured.awards[0].points;
  try{
    configured.awards[0].points=-4;
    const room=deal();finish(room,{scoreReason:'assassination',scoreTarget:0});
    assert.equal(room.matchRecord.players[2].score.total,-4);
    assert.match(publicRules().items[0].text,/：-4 分/);
    const {presentMatches}=require('../miniprogram/profile');
    const shown=presentMatches([{endedAt:1,members:[],score:room.matchRecord.players[2].score}]);
    assert.equal(shown[0].scoreLabel,'-4 分');
  }finally{configured.awards[0].points=original;}
});

test('徽章单独开启后随对局归档，发牌后房主不能修改，同房重开沿用最终开关', () => {
  const room = newRoom('123456', 'wx:1', '房主');
  for (let i = 2; i <= room.capacity; i++) enter(room, 'wx:' + i, '玩家' + i);
  const settings = { board: room.board, capacity: room.capacity, visible: false };
  assert.throws(() => run(room, 'updateSettings', { ...settings, badgeEnabled: true }, 'wx:2'), { status: 403 });
  room.players.forEach(p => (p.ready = true));
  run(room, 'updateSettings', { ...settings, badgeEnabled: true });
  assert.ok(room.players.every(p => !p.ready));
  room.players.forEach(p => (p.ready = true));
  run(room, 'start', { flexible: true });
  assert.throws(() => run(room, 'updateSettings', { ...settings, badgeEnabled: false }), { status: 409 });
  run(room, 'finishTools', { winner: 'good' });
  assert.equal(room.matchRecord.badgeEnabled, true);
  assert.ok(room.matchRecord.players.every(p => p.score.status === 'excluded'));
  run(room, 'rematch');
  assert.equal(publicView(room, room.host).badgeSettings.enabled, true);
  assert.equal(room.scoreEnabled, false);
  room.players.forEach(p => (p.ready = true));
  run(room, 'start', { flexible: true });
  run(room, 'finishTools', { winner: 'good' });
  assert.equal(room.matchRecord.badgeEnabled, true);
  run(room, 'rematch');
  run(room, 'updateSettings', { ...settings, badgeEnabled: false });
  room.players.forEach(p => (p.ready = true));
  run(room, 'start', { flexible: true });
  run(room, 'terminate');
  run(room, 'rematch');
  assert.equal(publicView(room, room.host).badgeSettings.enabled, false);
});

test('升级旧准备房间清空默认授权，已发牌房间保留资格，改密与新局设置能跨重启保存', t => {
  const dir = mkdtempSync(join(tmpdir(), 'shadowtable-room-switches-'));
  const file = join(dir, 'room.sqlite'), password = require('../server/room-password');
  let store = new Store(file);
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const waiting = newRoom('654321', 'wx:1', '房主', 'knights', 12);
  waiting.scoreEnabled = true; waiting.players[0].ready = true;
  const dealt = deal();
  delete waiting.badgeEnabled; delete dealt.badgeEnabled;
  store.save(waiting); store.save(dealt);
  password.set(store, 'before'); password.set(store, 'after');
  const reopen = () => { store.close(); store = new Store(file); };
  reopen();
  const lobby = store.get(waiting.code);
  assert.equal(lobby.scoreEnabled, false);
  assert.equal(lobby.badgeEnabled, false);
  assert.ok(!lobby.players[0].ready && lobby.stage !== waiting.stage);
  assert.equal(store.get(dealt.code).badgeEnabled, true);
  assert.equal(store.get(dealt.code).scoreEnabled, true);
  assert.throws(() => password.verify(store, 'before'), /密码错误/);
  password.verify(store, 'after');
  run(lobby, 'updateSettings', { board: lobby.board, capacity: lobby.capacity, visible: false, scoreEnabled: true, badgeEnabled: true });
  store.save(lobby); reopen();
  assert.equal(store.get(lobby.code).scoreEnabled, true);
  assert.equal(store.get(lobby.code).badgeEnabled, true);
  assert.equal(store.get(lobby.code).stage, lobby.stage);
});
