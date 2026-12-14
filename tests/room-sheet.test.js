const { test } = require('node:test');
const assert = require('node:assert/strict');
const { BOARDS } = require('../server/engine');
const { shortBoardName, presentBoardOption, presentRoleGroups, fitBody, presentPrivateIdentity, presentFairyResult, voteSkillPanel } = require('../miniprogram/room-sheet-presentation');

test('板子简称保留玩法差异和未知名称，人数后缀不重复占用导航空间', () => {
  for (const [name,expected] of [['阿瓦隆 · 经典基础','经典基础'],['阿瓦隆 · 十二骑士（10人）','十二骑士'],['阿瓦隆 · 11人逆仆','11人逆仆'],['其他游戏 · 特别玩法','其他游戏 · 特别玩法'],['旧版10人配置（请更换板子）','旧版10人配置（请更换板子）'],['','']])
    assert.equal(shortBoardName(name),expected);
  assert.equal(presentBoardOption({name:'阿瓦隆 · 十二骑士（10人）'},10).shortName,'十二骑士');
});

test('公开角色配置添加插画，所有板子人数、原始文本和阵营保持一致', () => {
  for (const board of BOARDS.filter(b => b.available)) for (const [capacity, groups] of Object.entries(board.roleConfigurations)) {
    const before = JSON.stringify(groups), rows = presentRoleGroups(groups);
    assert.equal(JSON.stringify(groups), before);
    assert.equal(rows.reduce((sum, row) => sum + row.count, 0), Number(capacity));
    rows.forEach((row, index) => {
      assert.equal(row.faction, groups[index].faction);
      assert.equal(row.roles, groups[index].roles);
      assert.equal(row.entries.map(role => role.name + role.countLabel).join('，'), row.roles);
      assert.ok(row.entries.every(role => role.portrait.startsWith('/assets/roles/')));
    });
  }
  const future = presentRoleGroups([{ faction:'third', count:2, label:'未来阵营', roles:'未来角色×2' }])[0];
  assert.equal(future.label, '未来阵营');
  assert.equal(future.entries[0].name, '未来角色');
  assert.equal(future.entries[0].countLabel, '×2');
  assert.equal(future.entries[0].factionLabel, '盗贼阵营');
});

test('原生滚动区按内容收紧，键盘和变高的底栏占用可用空间，横屏保留顶部空隙', () => {
  const rects = [{width:390,height:844},{height:86},{height:800},{height:100}];
  assert.equal(fitBody(rects), 570);
  assert.equal(fitBody(rects,320), 250);
  assert.equal(fitBody([{...rects[0]},{height:86},{height:220},{height:100}]),220);
  assert.equal(fitBody([{...rects[0]},{height:86},{height:800},{height:150}],320),200);
  assert.equal(fitBody([{width:844,height:390},{height:56},{height:800},{height:80}]),234);
  assert.equal(fitBody([null,...rects.slice(1)]),null);
});
test('新身份展示仅拆分明确的无视野前缀，其余服务端说明及技能状态完整保留', () => {
  const input={role:'红猎人',information:'没有视野。 主动与被动共用一次技能。替女巫出局不触发被动开枪。',skillStatus:{title:'尚未启用',detail:'下次技能环节可用。'}};
  const before=JSON.stringify(input),result=presentPrivateIdentity(input,'evil');
  assert.equal(JSON.stringify(input),before);
  assert.equal(result.visionText,'没有视野。');
  assert.equal(result.abilityText,'主动与被动共用一次技能。替女巫出局不触发被动开枪。');
  assert.deepEqual(result.skillStatus,input.skillStatus);
  for(const information of ['你能看到3号与7号。','没有视野。','未来角色的完整说明。']) {
    const row=presentPrivateIdentity({role:'未来角色',information},'unknown');
    assert.equal(row.visionText,information);assert.equal(row.abilityText,'');
  }
});
test('查验结果只装饰确定的座位与阵营，未知格式保留原文，不推断角色', () => {
  for(const [label,tone] of [['好人','good'],['坏人','evil'],['盗贼阵营','third']]) {
    const input={revision:2,summary:'7号 · '+label,information:'7号查验结果：'+label+'（第2轮）'};
    const row=presentFairyResult(input);assert.equal(row.displaySeat,7);assert.equal(row.displayFaction,label);assert.equal(row.factionTone,tone);
    assert.equal(row.information,input.information);assert.equal(row.revision,2);
  }
  const future=presentFairyResult({information:'未知扩展结果，7号拥有特殊状态。'});
  assert.equal(future.displaySeat,null);assert.equal(future.displayFaction,'');assert.equal(future.information,'未知扩展结果，7号拥有特殊状态。');
});

test('红兰斯在首尾座位仍可按正确方向点选邻座，提交保留服务端目标值', () => {
  for (const [seat, left, right] of [[1, 10, 2], [10, 9, 1]]) {
    const voteSkills = [left, right].map(n => ({ value: 'flip:' + n, label: '反转 ' + n + ' 号的票' }));
    const panel = voteSkillPanel({ voteSkills }, { capacity: 10, me: { seat } });
    assert.deepEqual(panel.voteSkills.slice(1).map(o => o.shortLabel), [left + ' 号 · 左邻', right + ' 号 · 右邻']);
    assert.deepEqual(panel.voteSkills.map(o => o.value), ['', 'flip:' + left, 'flip:' + right]);
  }
});

test('对局查验仅合并完整匹配的技能序列，重复目标和旧记录不会错配轮次', () => {
  const { presentIdentityReview } = require('../miniprogram/room-sheet-presentation');
  const secret = {
    role: '石像鬼',
    information: '没有视野。\n\n查验记录\n第1次查验（抽牌随机）：7号拥有主动击杀能力。\n第2次查验：7号拥有主动击杀能力。\n第3次查验：7号没有主动击杀能力。',
    skillHistory: [{ id: 0, round: 2, text: '查验7号' }, { id: 1, round: 5, text: '查验7号' }],
  };
  const original = structuredClone(secret);
  const { review } = presentIdentityReview(secret);
  assert.deepEqual(review.inspections.map(row => [row.label, row.text, row.result]), [
    ['第 5 轮', '7 号', '无主动击杀能力'], ['第 2 轮', '7 号', '有主动击杀能力'], ['抽牌随机', '7 号', '有主动击杀能力'],
  ]);
  assert.deepEqual(review.skills, []);
  assert.deepEqual(secret, original);
  for (const skills of [[secret.skillHistory[1]], [secret.skillHistory[0], { round: 3, text: '查验6号' }]]) {
    const partial = presentIdentityReview({ ...secret, skillHistory: skills }).review;
    assert.equal(partial.skills.length, skills.length);
    assert.equal(partial.inspections[0].label, '第3次查验');
  }
  const legacy = presentIdentityReview({ information: '没有视野。\n\n查验记录\n历史查验（旧版仅保留最近一次）：8号没有主动击杀能力。' });
  assert.match(legacy.review.inspections[0].label, /旧版仅保留最近一次/);
});

test('阵营转换只显示相邻的上一次阵营，守护和投票保留各自记录', () => {
  const { presentIdentityReview } = require('../miniprogram/room-sheet-presentation');
  const current = { faction: '好人阵营', reason: 'conversion' };
  const old = { faction: '坏人阵营' };
  const secret = { ...current, identityHistory: [current, old] };
  assert.equal(presentIdentityReview(secret).review.previousFaction, old.faction);
  current.reason = 'redraw';
  assert.equal(presentIdentityReview(secret).review.previousFaction, undefined);
  const guard = presentIdentityReview({ skillHistory: [{ round: 5, text: '守护11号 · 已触发，技能已消耗' }] });
  assert.equal(guard.review.skillHeading, '守护记录');
  assert.equal(guard.review.skills[0].result, '已触发 · 已消耗');
  const vote = presentIdentityReview({ skillHistory: [{ roundLabel: '第 2 次投票', text: '变更情况' }] });
  assert.equal(vote.review.skills[0].label, '第 2 次投票');
});
