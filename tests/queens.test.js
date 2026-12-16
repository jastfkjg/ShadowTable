const { test } = require("node:test");
const assert = require("node:assert/strict");
const { BOARDS, newRoom, enter, command, privateView, publicView, expireQueenNight } = require("../server/engine");
const { receipt } = require("../server/queens");
const { presentIdentity } = require("../miniprogram/identity-vision");

function run(room, type, extra = {}, uid = room.host) {
  command(room, uid, { type, stage: room.stage, ...extra });
}
function setup() {
  // A lobby saved before the twelve-seat board was retired.
  const room = { ...newRoom("123456", "p1", "房主", "classic-court", 12), board: "queens" };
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
function confirm(room, role, value) {
  run(room, "confirmQueenNight", { value }, player(room, role).uid);
}
function finish(room) {
  const deadline = room.queenNight.endsAt;
  assert.equal(expireQueenNight(room, deadline - 1), false);
  assert.equal(expireQueenNight(room, deadline), true);
  assert.equal(expireQueenNight(room, deadline + 1), false);
  assert.equal(room.history.at(-1).text, "夜晚行动结束");
}
function convert(room) { run(room, "beginActivity", { kind: "conversion" }); }
function quest(room, participants, threshold) {
  run(room, "beginActivity", { kind: "quest", team: participants.map(([p]) => p.seat), threshold });
  for (const [p,value] of participants) run(room, "submit", { value }, p.uid);
}

test("旧版12人王后房保留7蓝5红，指定角色的开局视野在转换后仍然准确", () => {
  assert.deepEqual(BOARDS.find(b => b.id === "queens").counts, [10, 11, 12]);
  const room = setup();
  assert.deepEqual(Object.values(room.roles).sort(), ["merlin","percival","blueLancelot","blueQueen","servant","servant","servant","redQueen","morgana","assassin","oberon","redLancelot"].sort());
  const view = publicView(room, room.host);
  assert.deepEqual(view.roleConfiguration.map(g => g.count), [7,5]);
  assert.equal(view.boardName, "阿瓦隆 · 红蓝王后");
  assert.equal(view.archivedBoardRules, true);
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

test("新建与切换到十二人局均使用投票规则，旧房详情仍展示王后夜晚", () => {
  const board = { ...BOARDS.find(b => b.id === "queens"), detail: require("../server/board-info").queens };
  const { presentBoard } = require("../miniprogram/board-detail");
  const legacy = setup();
  const archived = presentBoard(board, 12, publicView(legacy, legacy.host).archivedBoardRules);
  assert.equal(archived.title, "红蓝王后");
  assert.ok(archived.roles.some(r => r.type.includes("查验")));
  const room = newRoom("123456", "p1", "房主", "queens", 10);
  run(room, "configure", { board: "queens", capacity: 12 });
  for (let seat = 2; seat <= 12; seat++) enter(room, "p" + seat, "玩家" + seat);
  start(room);
  assert.equal(room.phase, "openingStrike");
  const current = presentBoard(board, 12, publicView(room, room.host).archivedBoardRules);
  assert.equal(current.title, "兰斯与王后");
  assert.ok(current.roles.some(r => r.type === "邻座反转"));
});

test("仅真实转换与成功任务触发全员夜晚，提前收齐、王后跳过和次数用完均不改变公开流程", () => {
  const room = setup(), blue = player(room, "blueQueen"), other = player(room, "servant");
  room.lancelot.conversions = [false, true, true, true];
  convert(room);
  assert.equal(room.phase, "tools");
  assert.throws(() => confirm(room, "blueQueen", "redLancelot"));
  assert.throws(() => run(room, "queenInspect", { value: "blueLancelot" }, blue.uid));
  convert(room);
  assert.equal(room.phase, "queenNight");
  const {chooseUntil, endsAt} = room.queenNight;
  assert.equal(endsAt - chooseUntil, 10000);
  assert.match(receipt(room, player(room, "blueLancelot").uid, room.stage, chooseUntil).detail, /红方/);
  assert.match(receipt(room, player(room, "redLancelot").uid, room.stage, chooseUntil).detail, /蓝方/);
  assert.equal(publicView(room, player(room, "redLancelot").uid).me.identityChanged, false);
  enter(room, "visitor", "旁观者");
  assert.throws(() => run(room, "confirmQueenNight", {value:"pass"}, "visitor"), /入座/);
  assert.throws(() => receipt(room, "visitor", room.stage, chooseUntil), /入座/);
  assert.throws(() => confirm(room, "blueQueen", "1"), /目标/);
  const before = publicView(room, other.uid);
  assert.equal(before.operationProgress, null);
  assert.equal(before.queenNight.kind, "conversion");
  confirm(room, "blueQueen", "pass");
  const after = publicView(room, other.uid);
  before.queenNight.serverTime = after.queenNight.serverTime;
  assert.deepEqual(before, after);
  for (const p of room.players.filter(p => p !== blue))
    run(room, "confirmQueenNight", {value:"redLancelot"}, p.uid);
  assert.equal(room.phase, "queenNight");
  for (const type of ["settleTool","cancelActivity","closeWaiting","beginActivity","finishTools"])
    assert.throws(() => run(room, type, { replace: true }), /统一收屏/);
  finish(room);
  assert.equal(card(room, "blueQueen").queenSkill.status, "尚未使用");
  convert(room);
  for (const value of ["redLancelot","blueLancelot"]) {
    const copy = structuredClone(room);
    confirm(copy,"blueQueen",value);
    assert.throws(() => confirm(copy, "blueQueen", value), /已确认/);
    const { chooseUntil, endsAt } = copy.queenNight;
    const detail = receipt(copy, blue.uid, copy.stage, chooseUntil).detail;
    assert.ok(detail.includes(" " + player(copy, value).seat + " 号"));
    assert.equal(receipt(copy, blue.uid, copy.stage, chooseUntil-1).detail,null);
    assert.throws(() => receipt(copy, blue.uid, copy.stage, endsAt), /结束/);
    assert.throws(() => receipt(copy, blue.uid, "old", chooseUntil), /结束/);
    assert.ok(!JSON.stringify(publicView(copy, blue.uid)).includes(detail));
    assert.ok(!JSON.stringify(privateView(copy, blue.uid)).includes(detail));
    assert.ok(!receipt(copy, other.uid, copy.stage, chooseUntil).detail.includes(detail));
    finish(copy);
    assert.equal(card(copy,"blueQueen").queenSkill.detail, detail);
    assert.ok(!JSON.stringify(privateView(copy, other.uid)).includes(detail));
    convert(copy);
    confirm(copy,"blueQueen",value);
    assert.equal(receipt(copy, blue.uid, copy.stage, copy.queenNight.chooseUntil).detail,"本轮没有新的查验信息。");
    finish(copy);
    assert.equal(card(JSON.parse(JSON.stringify(copy)),"blueQueen").queenSkill.detail, detail);
    run(copy,"finishTools",{winner:"good"});
    run(copy,"rematch");
    start(copy);
    assert.equal(card(copy,"blueQueen").queenSkill.status,"尚未使用");
  }
});

test("只有结算为绿车进入选座，保留默认补牌、当前颜色和单次查验规则", () => {
  const room = setup(), red = player(room,"redLancelot"), blue = player(room,"blueLancelot");
  room.lancelot.conversions = [true];
  function checkCards(currentRed) {
    run(room,"beginActivity",{kind:"quest",team:room.players.map(p=>p.seat),threshold:1});
    for (const p of room.players) {
      const secret = privateView(room,p.uid);
      const choices = p.uid === currentRed.uid ? ["fail"] : secret.faction === "好人阵营" ? ["success"] : ["success","fail"];
      assert.deepEqual(secret.action.choices, choices);
    }
    assert.throws(()=>run(room,"submit",{value:"success"},currentRed.uid), /不合法/);
    run(room,"cancelActivity");
    assert.equal(room.phase,"tools");
  }
  checkCards(red);
  quest(room,[[red,"fail"]],1);
  assert.equal(room.phase,"tools");
  run(room,"beginActivity",{kind:"vote",team:[red.seat]});
  for (const p of room.players) run(room,"submit",{value:"approve"},p.uid);
  assert.equal(room.phase,"tools");
  function checkInspections() {
    assert.equal(room.queenNight.kind, "quest");
    assert.throws(()=>confirm(room,"redQueen","blueLancelot"), /目标/);
    for (const p of room.players) {
      const copy = structuredClone(room);
      confirm(copy,"redQueen",String(p.seat));
      finish(copy);
      const readsGood = ["morgana","servant","blueQueen","merlin","percival"].includes(copy.roles[p.uid]);
      const detail = card(copy,"redQueen").queenSkill.detail;
      assert.equal(detail,p.seat + " 号的查验结果为" + (readsGood ? "好人" : "坏人") + "。");
      assert.ok(!JSON.stringify(publicView(copy,p.uid)).includes(detail));
      assert.ok(!JSON.stringify(card(copy,"blueQueen")).includes(detail));
    }
    room.queenNight.chooseUntil = Date.now()-1;
    assert.throws(() => confirm(room,"redQueen","1"), /截止/);
    finish(room);
    assert.equal(card(room,"redQueen").queenSkill.status,"尚未使用");
  }
  quest(room,[[red,"fail"],[blue,"success"]],2);
  checkInspections();
  convert(room);
  finish(room);
  checkCards(blue);
  run(room,"beginActivity",{kind:"quest",team:[blue.seat,red.seat],threshold:2});
  run(room,"closeWaiting",{confirm:true});
  checkInspections();
  run(room,"finishTools",{winner:"good"});
  assert.equal(card(room,"redLancelot").outcome,"本局你获胜");
  assert.equal(card(room,"blueLancelot").outcome,"本局你失败");
});

test("房间重载后保留自己的确认并按原定时间结算，查验结果只归技能持有者", () => {
  const { Store } = require("../server/store");
  let now = Date.now();
  const store = new Store(":memory:", { clock: () => now });
  try {
    const room = setup(), blue = player(room, "blueQueen");
    room.lancelot.conversions = [true];
    convert(room);
    confirm(room, "blueQueen", "blueLancelot");
    store.save(room);
    const loaded = store.accessibleRoom(room.code);
    const saved = store.personalRooms(blue.uid)[0];
    assert.equal(publicView(loaded, blue.uid).queenNight.confirmed, true);
    assert.equal(publicView(loaded, player(room, "servant").uid).queenNight.confirmed, false);
    loaded.queenNight.endsAt = Date.now() - 1;
    store.save(loaded);
    now += 86400000;
    const [settled] = store.personalRooms(blue.uid);
    assert.equal(settled.phase, "tools");
    assert.equal(settled.lastGameActivityAt, saved.lastGameActivityAt);
    assert.equal(settled.lastActivityAt, saved.lastActivityAt);
    const finished = store.accessibleRoom(room.code);
    assert.equal(finished.queenNight, undefined);
    assert.match(privateView(finished, blue.uid).queenSkill.detail, /初始蓝兰斯/);
    assert.equal(finished.history.filter(record => record.resultType === "queenNight").length, 1);
  } finally {
    store.close();
  }
});
