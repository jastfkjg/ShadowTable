const { test } = require("node:test");
const assert = require("node:assert/strict");
const { newRoom, enter, command, publicView, privateView } = require("../server/engine");
const { presentIdentity } = require("../miniprogram/identity-vision");

function run(room, type, input = {}, uid = room.host) {
  command(room, uid, { type, stage: room.stage, ...input });
}
function deal(room) {
  for (const p of room.players) run(room, "ready", { ready: true }, p.uid);
  run(room, "start");
}
function setup() {
  const room = newRoom("123456", "p1", "房主", "queens", 10);
  for (let seat = 2; seat <= 10; seat++) enter(room, "p" + seat, "玩家" + seat);
  deal(room);
  return room;
}
const player = (room, role) => room.players.find(p => room.roles[p.uid] === role);
const card = (room, role) => privateView(room, player(room, role).uid);
const vision = (room, role) => presentIdentity(card(room, role)).vision;
function strike(room, role) {
  run(room, "submit", { value: player(room, role).seat }, player(room, "assassin").uid);
}
function startVote(room) {
  run(room, "beginActivity", { kind: "vote", team: [1, 2, 3] });
}
function vote(room, p, value = "approve", voteSkill) {
  run(room, "submit", { value, voteSkill }, p.uid);
}
function finishQuest(room, value) {
  const actor = player(room, "redLancelot");
  run(room, "beginActivity", { kind: "quest", team: [actor.seat], threshold: 1 });
  run(room, "submit", { value }, actor.uid);
}

test("十人六蓝四红，开局刺杀私密，红王后的随机座位固定且只透露阵营", () => {
  assert.throws(() => newRoom("123456", "p1", "房主", "queens", 12), /人数/);
  const room = setup();
  assert.deepEqual(Object.values(room.roles).sort(), ["merlin","percival","servant","servant","blueLancelot","blueQueen","morgana","assassin","redQueen","redLancelot"].sort());
  assert.equal(room.phase, "openingStrike");
  assert.equal(publicView(room, room.host).supportsConversion, false);
  assert.equal(publicView(room, room.host).operationProgress, null);
  assert.equal(publicView(room, room.host).canUseTools, false);
  assert.equal(card(room, "assassin").action.targets.length, 9);
  assert.throws(() => strike(room, "assassin"), /不合法/);
  assert.throws(() => run(room, "submit", { value: 1 }, player(room, "redQueen").uid), /没有秘密操作/);
  for (const type of ["beginActivity","closeWaiting","cancelActivity","settleTool","advance","finishTools"])
    assert.throws(() => run(room, type, { kind: "quest", replace: true }), /等待刺客/);
  enter(room, "viewer", "围观");
  assert.throws(() => privateView(room, "viewer"), /围观/);
  assert.equal(publicView(room, "viewer").needsSubmission, false);
  function expected(roles, named) {
    return room.players.filter(p => roles.includes(room.roles[p.uid])).map(p => ({ seat: p.seat, role: named ? privateView(room, p.uid).role : "" }));
  }
  assert.deepEqual(vision(room, "merlin").players, expected(["morgana","assassin","redLancelot"], false));
  assert.deepEqual(vision(room, "morgana").players, expected(["assassin","redLancelot","redQueen"], true));
  for (const role of ["assassin","redQueen"]) assert.deepEqual(vision(room, role).players, expected(["morgana"], true));
  for (const role of ["blueLancelot","redLancelot","servant","blueQueen"]) assert.ok(vision(room, role).empty, role);
  assert.deepEqual(vision(room, "percival").players, []);
  const blueSeat = room.queens.blueSeat;
  assert.ok(["merlin","percival","servant","blueQueen","blueLancelot"].includes(room.roles[room.players.find(p => p.seat === blueSeat).uid]));
  assert.match(vision(room, "redQueen").note, new RegExp("蓝方玩家是 " + blueSeat + " 号"));
  assert.deepEqual(vision(JSON.parse(JSON.stringify(room)), "redQueen"), vision(room, "redQueen"));
  const before = room.stage;
  strike(room, "merlin");
  assert.throws(() => command(room, player(room, "assassin").uid, { stage: before, type: "submit", value: 1 }), /阶段已变化/);
  assert.equal(room.phase, "tools");
  assert.deepEqual(vision(room, "percival").players, expected(["merlin","morgana"], false));
  assert.equal(room.history.length, 0);
  for (const p of [...room.players, ...room.spectators])
    assert.doesNotMatch(JSON.stringify(publicView(room, p.uid)), /openingTarget|blueSeat|你看到的蓝方玩家/);
  assert.throws(() => run(room, "beginActivity", { kind: "conversion" }), /不支持/);
});

test("被刺中的派西或蓝王后只在首个实际结算的任务后恢复", () => {
  for (const role of ["percival", "blueQueen"]) {
    for (const questCard of ["success","fail"]) {
      const room = setup();
      strike(room, role);
      startVote(room);
      if (role === "blueQueen") {
        assert.deepEqual(card(room, role).action.voteSkills, []);
        assert.throws(() => vote(room, player(room, role), "approve", "block"), /技能/);
      }
      for (const p of room.players) vote(room, p, "reject", room.roles[p.uid] === "blueLancelot" ? "flipRed" : undefined);
      run(room, "beginActivity", { kind: "quest", team: [1], threshold: 1 });
      run(room, "cancelActivity");
      if (role === "percival") assert.deepEqual(vision(room, role).players, []);
      else assert.deepEqual(card(room, role).skillHistory, []);
      finishQuest(room, questCard);
      assert.equal(room.phase, "tools");
      startVote(room);
      if (role === "percival") assert.equal(vision(room, role).players.length, 2);
      else {
        assert.deepEqual(card(room, role).action.voteSkills.map(o => o.value), ["block"]);
        run(room, "closeWaiting", { confirm: true });
        assert.deepEqual(card(room, role).skillHistory.map(e => e.id), [2]);
        assert.equal(card(room, role).skillHistory[0].text, "红兰斯未用技，蓝兰斯未用技。");
      }
    }
  }
});

test("红兰斯只能反转环形邻座，蓝兰斯可独立反转红兰斯，按最终票型判定过半", () => {
  const room = setup();
  const red = player(room, "redLancelot"), blue = player(room, "blueLancelot");
  // Exercise both ends of the circle, independently of the shuffled deal.
  const first = room.players[0];
  [red.seat, first.seat] = [first.seat, red.seat];
  strike(room, "servant");
  startVote(room);
  assert.deepEqual(card(room, "redLancelot").action.voteSkills.map(o => o.value), ["flip:10","flip:2"]);
  assert.deepEqual(card(room, "blueLancelot").action.voteSkills, [{ value: "flipRed", label: "反转红兰斯的票" }]);
  assert.throws(() => vote(room, first, "approve", "flip:9"), /技能/);
  assert.throws(() => vote(room, red, "approve", "flip:1"), /技能/);
  assert.throws(() => vote(room, blue, "approve", "flip:10"), /技能/);
  assert.throws(() => vote(room, player(room, "servant"), "approve", "block"), /技能/);
  for (const block of [false,true]) {
    const copy = structuredClone(room);
    for (const p of [...copy.players].reverse()) {
      const role = copy.roles[p.uid];
      const skill = role === "redLancelot" ? "flip:10" : role === "blueLancelot" ? "flipRed" : role === "blueQueen" && block ? "block" : undefined;
      // Five original yes votes. Flipping seats 1 and 10 takes it to seven.
      vote(copy, p, p.seat >= 2 && p.seat <= 6 ? "approve" : "reject", skill);
    }
    const result = copy.history.at(-1);
    assert.equal(result.approved, !block);
    assert.equal(result.votes.filter(v => v.approve).length, block ? 5 : 7);
    const queen = card(copy, "blueQueen");
    assert.equal(queen.skillHistory[0].text, "红兰斯已用技，蓝兰斯已用技。");
    for (const p of copy.players) {
      assert.doesNotMatch(JSON.stringify(publicView(copy, p.uid)), /flip:|flipRed|voteSkills|已用技|openingTarget/);
      if (copy.roles[p.uid] !== "blueQueen") assert.deepEqual(privateView(copy, p.uid).skillHistory, []);
    }
    startVote(copy);
    assert.deepEqual(card(copy, "redLancelot").action.voteSkills, []);
    assert.deepEqual(card(copy, "blueLancelot").action.voteSkills, []);
    assert.equal(card(copy, "blueQueen").action.voteSkills.length, block ? 0 : 1);
  }
});

test("作废投票保留次数，提前截止保留弃权，最后一票使用技能即刻生效，重开清空技能", () => {
  const room = setup();
  strike(room, "servant");
  startVote(room);
  const red = player(room, "redLancelot"), blue = player(room, "blueLancelot");
  const target = card(room, "redLancelot").action.voteSkills[0].value;
  vote(room, red, "approve", target);
  assert.throws(() => vote(room, red, "reject"), /已提交/);
  run(room, "cancelActivity");
  assert.deepEqual(room.queens.used, {});
  assert.deepEqual(card(room, "blueQueen").skillHistory, []);
  startVote(room);
  vote(room, red, "approve", target);
  const loaded = JSON.parse(JSON.stringify(room));
  run(loaded, "closeWaiting", { confirm: true });
  assert.equal(loaded.history.at(-1).votes.find(v => v.seat === Number(target.slice(5))).approve, null);
  assert.equal(card(loaded, "blueQueen").skillHistory[0].text, "红兰斯已用技，蓝兰斯未用技。");
  startVote(loaded);
  for (const p of loaded.players.filter(p => p.uid !== blue.uid)) vote(loaded, p);
  vote(loaded, blue, "approve", "flipRed");
  assert.equal(loaded.history.at(-1).votes.find(v => v.seat === red.seat).approve, false);
  run(loaded, "beginActivity", { kind: "assassination" });
  const merlin = player(loaded, "merlin");
  for (const p of loaded.players) run(loaded, "submit", { value: loaded.roles[p.uid] === "assassin" ? merlin.seat : "confirm" }, p.uid);
  assert.ok(loaded.history.at(-1).hit);
  run(loaded, "finishTools", { winner: "evil" });
  run(loaded, "rematch");
  deal(loaded);
  assert.equal(loaded.phase, "openingStrike");
  assert.deepEqual(loaded.queens.used, {});
  assert.deepEqual(loaded.queens.reports, []);
});
