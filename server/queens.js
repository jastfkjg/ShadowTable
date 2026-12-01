"use strict";
const RuleError = require("./rule-error");

const abilities = {
  blueQueen: "兰斯洛特发生转换后，每局可选择初始红兰斯或初始蓝兰斯，秘密查看其座位一次。",
  redQueen: "任务成功后，每局可秘密查看一名玩家的当前阵营一次。查验当时的蓝兰斯显示为坏人，莫甘娜显示为好人。",
};
const lancelots = ["redLancelot", "blueLancelot"];
const initialNames = { redLancelot: "初始红兰斯洛特", blueLancelot: "初始蓝兰斯洛特" };

function privateSkill(room, role) {
  if (!Object.hasOwn(abilities, role)) return null;
  const result = room.lancelot.queenResults?.[role];
  if (result) return { status: "已查验", detail: result, options: [] };
  if (["ended", "terminated"].includes(room.phase))
    return { status: "本局未使用", options: [] };
  const blue = role === "blueQueen";
  const unlocked = blue
    ? Object.values(room.lancelot.players).some(player => player.identityRevision > 0)
    : room.history.some(event => event.kind === "toolQuest" && event.success);
  if (!unlocked) return { status: "尚未解锁", detail: blue ? "等待兰斯洛特发生转换。" : "等待一次任务成功。", options: [] };
  const options = blue
    ? lancelots.map(value => ({ value, label: initialNames[value] }))
    : room.players.map(player => ({ value: String(player.seat), label: `${player.seat}号 · ${player.name}` }));
  return { status: "可查验一次", options };
}

function inspect(room, uid, value, faction) {
  const role = room.roles[uid];
  const skill = privateSkill(room, role);
  if (!skill) throw new RuleError("仅王后本人可以查验", 403);
  if (!skill.options.length) throw new RuleError("当前没有可用的查验次数", 409);
  if (!skill.options.some(option => option.value === value)) throw new RuleError("请选择有效的查验目标");
  let result;
  if (role === "blueQueen") {
    const target = room.players.find(player => room.roles[player.uid] === value);
    result = `${initialNames[value]}位于 ${target.seat} 号。`;
  } else {
    const target = room.players.find(player => String(player.seat) === value);
    const targetRole = room.roles[target.uid];
    const side = faction(room, target.uid);
    const readsGood = targetRole === "morgana" || (side === "good" && !lancelots.includes(targetRole));
    result = `${target.seat} 号的查验结果为${readsGood ? "好人" : "坏人"}。`;
  }
  (room.lancelot.queenResults ||= {})[role] = result;
}

module.exports = { abilities, privateSkill, inspect };
