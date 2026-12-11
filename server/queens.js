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
  const detail = room.lancelot.queenResults?.[role];
  if (detail) return { status: "已查验", detail, options: [] };
  if (["ended", "terminated"].includes(room.phase)) return { status: "本局未使用", options: [] };
  return { status: "尚未使用", options: [], detail: role === "blueQueen" ? "实际转换后的全员夜晚可寻人。" : "任务成功后的全员夜晚可查验。" };
}

function startNight(room, kind) {
  const chooseUntil = Date.now() + 30000;
  room.queenNight = { kind, chooseUntil, endsAt: chooseUntil + 10000, confirmed: {} };
}

function nightRole(night) {
  return night.kind === "conversion" ? "blueQueen" : "redQueen";
}

function confirm(room, uid, value, faction) {
  const night = room.queenNight;
  if (room.phase !== "queenNight" || !night || Date.now() >= night.chooseUntil)
    throw new RuleError("本次选择已截止", 409);
  if (!room.players.some(player => player.uid === uid)) throw new RuleError("仅入座玩家参与夜晚行动", 403);
  if (Object.hasOwn(night.confirmed, uid)) throw new RuleError("本轮已确认", 409);
  const blue = night.kind === "conversion";
  const target = room.players.find(player => String(player.seat) === value);
  if (value !== "pass" && !(blue ? lancelots.includes(value) : target))
    throw new RuleError("请选择本轮有效目标");
  night.confirmed[uid] = true;
  const role = nightRole(night);
  if (value === "pass" || room.roles[uid] !== role || room.lancelot.queenResults?.[role]) return;
  if (blue) {
    const lance = room.players.find(player => room.roles[player.uid] === value);
    night.result = `${initialNames[value]}位于 ${lance.seat} 号。`;
  } else {
    const targetRole = room.roles[target.uid];
    const good = targetRole === "morgana" || (faction(room, target.uid) === "good" && !lancelots.includes(targetRole));
    night.result = `${target.seat} 号的查验结果为${good ? "好人" : "坏人"}。`;
  }
}

function receipt(room, uid, stage, now = Date.now()) {
  if (!room.players.some(player => player.uid === uid)) throw new RuleError("仅入座玩家可查看自己的回执", 403);
  const night = room.queenNight;
  if (room.phase !== "queenNight" || stage !== room.stage || now >= night.endsAt) throw new RuleError("本次夜晚已结束", 409);
  if (now < night.chooseUntil) return { detail: null };
  if (night.kind === "conversion" && lancelots.includes(room.roles[uid])) {
    const side = room.lancelot.players[uid].faction === "good" ? "蓝方" : "红方";
    return { detail: "本轮转换后，你属于" + side + "。" };
  }
  const detail = room.roles[uid] === nightRole(night) && night.result;
  return { detail: detail || "本轮没有新的查验信息。" };
}

function finishNight(room) {
  const night = room.queenNight;
  if (night.result) (room.lancelot.queenResults ||= {})[nightRole(night)] = night.result;
  delete room.queenNight;
}

module.exports = { abilities, privateSkill, startNight, confirm, receipt, finishNight };
