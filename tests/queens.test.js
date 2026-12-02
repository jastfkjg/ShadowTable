const { test } = require("node:test");
const assert = require("node:assert/strict");
const { BOARDS, newRoom, enter, command, privateView, publicView } = require("../server/engine");
const { presentIdentity } = require("../miniprogram/identity-vision");

function run(room, type, extra = {}, uid = room.host) {
  command(room, uid, { type, stage: room.stage, ...extra });
}
function setup() {
  const room = newRoom("123456", "p1", "房主", "queens", 12);
  for (let seat = 2; seat <= 12; seat++) enter(room, "p" + seat, "玩家" + seat);
  start(room);
  return room;
}
function start(room) {
  for (const p of room.players) run(room, "ready", { ready: true }, p.uid);
  run(room, "start");
}
function player(room, role) {
  return room.players.find(p => room.roles[p.uid] === role);
}
function card(room, role) { return privateView(room, player(room, role).uid); }
function inspect(room, role, value) {
  run(room, "queenInspect", { value }, player(room, role).uid);
}
function convert(room) { run(room, "beginActivity", { kind: "conversion" }); }
function quest(room, participants, threshold) {
  run(room, "beginActivity", { kind: "quest", team: participants.map(([p]) => p.seat), threshold });
  for (const [p,value] of participants) run(room, "submit", { value }, p.uid);
}

test("红蓝王后仅开放12人，发牌为7蓝5红，指定角色的开局视野在转换后仍然准确", () => {
  assert.deepEqual(BOARDS.find(b => b.id === "queens").counts, [12]);
  assert.throws(() => newRoom("123456", "p", "甲", "queens", 11), /人数/);
  const room = setup();
  assert.deepEqual(Object.values(room.roles).sort(), ["merlin","percival","blueLancelot","blueQueen","servant","servant","servant","redQueen","morgana","assassin","oberon","redLancelot"].sort());
  const view = publicView(room, room.host);
  assert.deepEqual(view.roleConfiguration.map(g => g.count), [7,5]);
  assert.ok(view.supportsConversion && view.flexible);
  assert.equal(room.lancelot.conversions.filter(Boolean).length, 2);
  assert.equal(room.lancelot.conversions.length, 7);
  room.lancelot.conversions = [true];
  const vision = (role) => presentIdentity(card(room, role)).vision;
  function expected(roles, named) {
    return room.players.filter(p => roles.includes(room.roles[p.uid])).map(p => ({seat:p.seat, role:named ? privateView(room,p.uid).role : ""}));
  }
  function check() {
    assert.deepEqual(vision("merlin").players, expected(["morgana","assassin","oberon","redLancelot"], false));
    assert.deepEqual(vision("percival").players, expected(["merlin","morgana"], false));
    assert.deepEqual(vision("morgana").players, expected(["assassin","oberon","redLancelot"], true));
    assert.deepEqual(vision("assassin").players, expected(["morgana"], true));
    for (const role of ["redQueen","blueQueen","redLancelot","blueLancelot","oberon","servant"]) assert.ok(vision(role).empty,role);
  }
  check();
  convert(room);
  check();
});

test("蓝王后只在真实转换后可选初始身份，第二次转换不补次数，私密结果随同局保存", () => {
  const room = setup(), blue = player(room,"blueQueen"), red = player(room,"redQueen");
  room.lancelot.conversions = [false,true,true];
  convert(room);
  assert.deepEqual(card(room,"blueQueen").queenSkill.options, []);
  assert.throws(() => inspect(room,"blueQueen","redLancelot"), /查验/);
  convert(room);
  assert.deepEqual(card(room,"blueQueen").queenSkill.options.map(o=>o.value), ["redLancelot","blueLancelot"]);
  assert.throws(() => inspect(room,"blueQueen",String(red.seat)), /目标/);
  assert.throws(() => inspect(room,"assassin","redLancelot"), /本人/);
  enter(room,"visitor","围观");
  assert.throws(() => run(room,"queenInspect",{value:"redLancelot"},"visitor"), /不能/);
  for (const role of ["redLancelot","blueLancelot"]) {
    const copy = structuredClone(room);
    const publicHistory = structuredClone(copy.history), stage = copy.stage;
    inspect(copy,"blueQueen",role);
    assert.equal(copy.stage,stage);
    assert.deepEqual(copy.history, publicHistory);
    const detail = card(copy,"blueQueen").queenSkill.detail;
    assert.ok(detail.includes(" " + player(copy,role).seat + " 号"));
    assert.ok(!JSON.stringify(privateView(copy,red.uid)).includes(detail));
    assert.ok(!JSON.stringify(publicView(copy,blue.uid)).includes(detail));
    assert.throws(() => inspect(copy,"blueQueen",role), /次数/);
    convert(copy);
    assert.equal(card(JSON.parse(JSON.stringify(copy)),"blueQueen").queenSkill.detail,detail);
    run(copy,"finishTools",{winner:"good"});
    assert.throws(() => inspect(copy,"blueQueen",role), /不能/);
    run(copy,"rematch");
    start(copy);
    assert.equal(card(copy,"blueQueen").queenSkill.status,"尚未解锁");
  }
});

test("任务按当前阵营出牌，只有已结算绿车解锁红王后，查验按当时颜色且只消耗一次", () => {
  const room = setup(), red = player(room,"redLancelot"), blue = player(room,"blueLancelot");
  room.lancelot.conversions=[true,true];
  const all = room.players.map(p=>p.seat);
  function checkCards(currentRed) {
    run(room,"beginActivity",{kind:"quest",team:all,threshold:1});
    for (const p of room.players) {
      const secret = privateView(room,p.uid);
      const choices = p.uid===currentRed.uid ? ["fail"] : secret.faction==="好人阵营" ? ["success"] : ["success","fail"];
      assert.deepEqual(secret.action.choices,choices);
    }
    assert.throws(()=>run(room,"submit",{value:"success"},currentRed.uid), /不合法/);
    run(room,"cancelActivity");
  }
  checkCards(red);
  quest(room,[[red,"fail"]],1);
  assert.throws(()=>inspect(room,"redQueen",String(blue.seat)), /查验/);
  run(room,"beginActivity",{kind:"vote",team:[red.seat]});
  for (const p of room.players) run(room,"submit",{value:"approve"},p.uid);
  assert.equal(card(room,"redQueen").queenSkill.status,"尚未解锁");
  quest(room,[[red,"fail"],[blue,"success"]],2);
  assert.equal(card(room,"redQueen").queenSkill.options.length,12);
  assert.throws(()=>inspect(room,"redQueen","blueLancelot"), /目标/);
  function checkInspections() {
    for(const p of room.players){
      const copy = structuredClone(room), role = copy.roles[p.uid];
      inspect(copy,"redQueen",String(p.seat));
      const readsGood = ["morgana","servant","blueQueen","merlin","percival"].includes(role);
      const detail = card(copy,"redQueen").queenSkill.detail;
      assert.equal(detail, p.seat+" 号的查验结果为"+(readsGood?"好人":"坏人")+"。");
      assert.throws(()=>inspect(copy,"redQueen",String(p.seat)), /次数/);
      assert.ok(!JSON.stringify(publicView(copy,p.uid)).includes(detail));
      assert.ok(!JSON.stringify(card(copy,"blueQueen")).includes(detail));
    }
  }
  checkInspections();
  convert(room);
  checkCards(blue);
  checkInspections();
  inspect(room,"redQueen",String(red.seat));
  run(room,"finishTools",{winner:"good"});
  assert.equal(card(room,"redLancelot").outcome,"本局你获胜");
  assert.equal(card(room,"blueLancelot").outcome,"本局你失败");
  run(room,"rematch");
  start(room);
  assert.equal(card(room,"redQueen").queenSkill.status,"尚未解锁");
});
