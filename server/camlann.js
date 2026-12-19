"use strict";
const { randomInt } = require("node:crypto");
const RuleError = require("./rule-error");

const abilities = {
  arthur: "开局二选一。威严得知最近非蓝方的环形距离，仁慈查三人中的红方人数。细作均视作蓝方。",
  mordred: "以亚瑟王身份出现。开局与亚瑟同时操作，选择无技能。你知道刺客和细作的身份。",
  merlin: "看见莫德雷德、刺客和行者的座位，不区分具体身份。看不到细作。",
  servant: "只看见两位王的座位，不区分身份。上车可以投成功或失败。",
  informant: "知道两王身份，另获一名亚瑟以外的随机蓝方座号。查验时视作蓝方，随红方结算。",
  assassin: "同车的行者只能投失败。你在车上时，行者在车下发动的代投失效。三蓝车后刺杀梅林。",
  wayfarer: "上车投失败标记同车人（两王除外）。车下可在「我的身份」预设一次代投，第五车禁用。第四车在车上且红蓝红蓝，或第五车在车上，直接独赢。",
};
const kings = ["arthur", "mordred"];
function roleAt(room, seat) {
  const player = room.players.find(p => p.seat === seat);
  return player && room.roles[player.uid];
}
const seatOf = (room, role) => room.players.find(p => room.roles[p.uid] === role)?.seat;
const seatsOf = (room, roles) => room.players.filter(p => roles.includes(room.roles[p.uid])).map(p => p.seat).sort((a,b) => a-b);

function init(room) {
  const blue = seatsOf(room, ["merlin", "servant"]);
  room.camlann = { clue: blue[randomInt(blue.length)], insight: "", marks: [], plan: null, used: false };
}

function vision(room, role) {
  const pair = seatsOf(room, kings).join("、");
  if (["mordred", "informant", "assassin"].includes(role)) {
    const named = `亚瑟在${seatOf(room, "arthur")}号，莫德雷德在${seatOf(room, "mordred")}号。`;
    if (role === "mordred") return named + `刺客在${seatOf(room, "assassin")}号，细作在${seatOf(room, "informant")}号。`;
    if (role === "informant") return named + `随机蓝方：${room.camlann.clue}号（非亚瑟）。`;
    return named;
  }
  if (role === "arthur") return `你是亚瑟，莫德雷德在${seatOf(room, "mordred")}号。`;
  const two = `两位王位于：${pair}号（不区分身份）。`;
  return role === "merlin"
    ? `你看见的举手座位：${seatsOf(room, ["mordred","assassin","wayfarer"]).join("、")}号（不区分身份）。` + two
    : two;
}

function openingAction(role) {
  if (!kings.includes(role)) return null;
  const options = role === "arthur"
    ? [{ value: "majesty", label: "威严 · 查最近非蓝方距离" }, { value: "mercy", label: "仁慈 · 选三人查红方人数" }]
    : [{ value: "none", label: "无技能" }];
  return { kind: "choice", label: "双王同时行动", choices: options.map(o => o.value), options };
}

// Only the two completed actions advance the phase. Neither choice goes in public history.
function submitOpening(room, uid, { value, seats }) {
  if (value === "mercy") {
    if (!Array.isArray(seats) || seats.length !== 3 || new Set(seats).size !== 3 ||
        ![...seats].every(s => Number.isInteger(s) && roleAt(room, s))) throw new RuleError("仁慈须选择三个不同的座号");
    const red = seats.filter(s => ["mordred", "assassin"].includes(roleAt(room, s))).length;
    room.camlann.insight = `仁慈 · ${[...seats].sort((a,b) => a-b).join("、")}号中有 ${red} 名红方。`;
  } else if (value === "majesty") {
    const king = seatOf(room, "arthur");
    const distance = Math.min(...seatsOf(room, ["mordred", "assassin", "wayfarer"]).map(s => {
      const d = Math.abs(s - king);
      return Math.min(d, room.capacity - d);
    }));
    room.camlann.insight = `威严 · 最近的非蓝方距离你 ${distance} 个座位。`;
  }
  room.submissions[uid] = value;
  return Object.keys(room.submissions).length === 2;
}

function questChoices(room, uid) {
  return room.roles[uid] === "wayfarer" && room.team.includes(seatOf(room, "assassin"))
    ? ["fail"] : ["success", "fail"];
}

function canPlan(room) {
  return ["tools", "teamVote", "quest", "fairy"].includes(room.phase) && room.quests.length < 4 &&
    !room.camlann.used && !(room.phase === "quest" && room.team.includes(seatOf(room, "wayfarer")));
}

function privateSkill(room, role) {
  const { insight, marks, plan, used } = room.camlann;
  if (role === "arthur") return { skillStatus: { title: insight ? "已查验" : "开局行动",
    detail: insight || "请在双王行动中选择威严或仁慈，结果仅自己可见。" } };
  if (role !== "wayfarer") return {};
  const expired = room.quests.length >= 4 || ["ended", "terminated", "assassination"].includes(room.phase);
  const ready = canPlan(room) && marks.length > 0;
  const detail = used ? "本局代投机会已消耗。" : expired ? "本局代投窗口已结束。"
    : !marks.length ? "上车投失败后，除两王外的同车玩家会被标记。"
    : `已标记 ${marks.join("、")} 号。` + (plan ? `已预选 ${plan.target} 号 · ${plan.value === "fail" ? "失败" : "成功"}。` : "")
      + (ready ? "目标上车且你在车下时自动发动，刺客在车上则失效并消耗。" : "本车你已上车，不发动代投。");
  return { skillStatus: { title: used ? "已使用" : expired ? "不可用" : "代投剩余 1 次", detail },
    ...(ready ? { wayfarer: { marks: [...marks], plan: plan && { ...plan } } } : {}) };
}

function planVote(room, uid, { target, value }) {
  if (!room.camlann || room.roles[uid] !== "wayfarer" || !canPlan(room))
    throw new RuleError("当前无法预设代投", 403);
  if (target === null && room.camlann.plan) {
    room.camlann.plan = null;
    return;
  }
  if (!room.camlann.marks.includes(target) || !["success", "fail"].includes(value))
    throw new RuleError("请选择已标记玩家和有效任务牌");
  room.camlann.plan = { target, value };
}

// Resolve only when a real quest is committed. Keep both the original submission
// and the replacement out of public results, including when the two cards match.
function settleQuest(room, result, defaulted) {
  const state = room.camlann;
  const walker = room.players.find(p => room.roles[p.uid] === "wayfarer");
  const aboard = result.team.includes(walker.seat);
  const round = room.quests.length + 1;
  if (aboard && !defaulted.includes(walker.uid) && room.submissions[walker.uid] === "fail") {
    const additions = result.team.filter(s => s !== walker.seat && !kings.includes(roleAt(room, s)));
    state.marks = [...new Set([...state.marks, ...additions])].sort((a,b) => a-b);
  }
  const plan = state.plan;
  if (!aboard && round < 5 && !state.used && plan && result.team.includes(plan.target)) {
    state.used = true;
    state.plan = null;
    if (!result.team.includes(seatOf(room, "assassin"))) {
      const original = room.submissions[room.players.find(p => p.seat === plan.target).uid];
      result.fails += Number(plan.value === "fail") - Number(original === "fail");
      result.success = result.fails < result.threshold;
    }
  }
  if (round >= 4) state.plan = null;
  result.round = round;
  room.quests.push({ round, team: [...result.team], fails: result.fails, success: result.success, threshold: result.threshold });
  const alternating = round === 4 && room.quests.every((q,i) => q.success === (i % 2 === 1));
  if (aboard && (round === 5 || alternating)) return round === 5 ? "fifth" : "alternating";
  const blues = room.quests.filter(q => q.success).length;
  if (round - blues === 3) return "red";
  if (blues === 3) return "knife";
  return null;
}

module.exports = { abilities, init, vision, openingAction, submitOpening, questChoices, privateSkill, planVote, settleQuest };
