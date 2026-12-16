"use strict";
const { randomInt } = require("node:crypto");

const abilities = {
  oberon: "红方队友中只有莫甘娜能认出你。你看不到任何队友，上车时可出成功或失败。",
  assassin: "发牌后秘密选择一人刺杀。命中派西维尔会延迟其视野，命中蓝王后会暂时封锁其技能，均在首个任务结算后恢复。",
  redLancelot: "开局认出莫甘娜，上车执行任务时必须出失败。每局一次，组队投票时可反转自己左邻或右邻一人的赞成票或反对票。",
  blueLancelot: "每局一次，组队投票时可反转红兰斯的赞成票或反对票。",
  blueQueen: "红、蓝兰斯每局各能改票一次。每次组队投票结束后，你可以在「我的身份」查看两人的技能使用记录。每局一次，你可以在投票时封锁两人的改票技能。",
  redQueen: "认识莫甘娜，并在开局得知一名随机蓝方玩家的座号。梅林看不见你。",
};

function init(room, roles) {
  const blue = room.players.filter(p => roles[room.roles[p.uid]][1] === "good");
  room.queens = { blueSeat: blue[randomInt(blue.length)].seat, openingTarget: null, used: {}, voteCount: 0, reports: [] };
}

function silenced(room, role) {
  const target = room.players.find(p => p.seat === room.queens.openingTarget);
  return target && room.roles[target.uid] === role && !room.history.some(entry => entry.kind === "toolQuest");
}

function vision(room, role, seats, namedAllies) {
  switch (role) {
    case "merlin":
      return `你看见的举手座位：${seats(r => ["morgana", "assassin", "redLancelot", "reverse", "oberon"].includes(r))}号（不区分身份）。`;
    case "percival":
      if (room.queens.openingTarget === null) return "等待开局刺杀完成，再打开「我的身份」查看视野。";
      if (silenced(room, role)) return "你在开局被刺中，首个任务结算后才能看到梅林与莫甘娜的座位。";
      return `梅林与莫甘娜位于：${seats(r => ["merlin", "morgana"].includes(r))}号。你无法区分谁是梅林。`;
    case "morgana": {
      const allies = ["assassin", "redLancelot", "redQueen"];
      if (room.capacity === 12) allies.push("oberon");
      return `你的坏人同伴：${namedAllies(allies)}。`;
    }
    case "redQueen":
      return `你的坏人同伴：${namedAllies(["morgana"])}。你看到的蓝方玩家是 ${room.queens.blueSeat} 号。`;
    case "redLancelot":
    case "assassin":
      return `你的坏人同伴：${namedAllies(["morgana"])}。`;
    default:
      return "没有视野。";
  }
}

function skillStatus(room, role) {
  if (role === "percival") return silenced(room, role) ? { title: "视野被封锁" } : null;
  if (!["blueQueen", "redLancelot", "blueLancelot"].includes(role)) return null;
  if (role === "blueQueen" && silenced(room, role)) return { title: "技能被封锁", detail: "首个任务结算后恢复。" };
  return { title: room.queens.used[role] ? "投票技能已使用" : "投票技能尚未使用" };
}

function voteOptions(room, player) {
  const role = room.roles[player.uid];
  if (room.queens.used[role]) return [];
  if (role === "blueQueen" && !silenced(room, role)) return [{ value: "block", label: "封锁双兰斯" }];
  if (role === "blueLancelot") return [{ value: "flipRed", label: "反转红兰斯的票" }];
  if (role !== "redLancelot") return [];
  const left = (player.seat + room.capacity - 2) % room.capacity + 1;
  const right = player.seat % room.capacity + 1;
  return [left, right].map(seat => ({ value: `flip:${seat}`, label: `反转 ${seat} 号的票` }));
}

function skillHistory(room) {
  const { reports } = room.queens;
  // Only count uses the queen saw. The opening strike can hide earlier votes.
  const missedVotes = reports[0]?.id > 1;
  const seen = new Set();
  function status(name, used) {
    if (used) {
      seen.add(name);
      return name + "本次使用";
    }
    if (seen.has(name)) return name + "技能已用完";
    return name + (missedVotes ? "本次未使用" : "尚未使用");
  }
  return reports.map(report => {
    // Older rooms stored the visible report as text only.
    const red = status("红兰斯", report.redLancelot ?? report.text?.includes("红兰斯已使用改票技能"));
    const blue = status("蓝兰斯", report.blueLancelot ?? report.text?.includes("蓝兰斯已使用改票技能"));
    return { id: report.id, roundLabel: `第 ${report.id} 次投票`, text: `${red}，${blue}。` };
  });
}

function settleVote(room, votes) {
  const skills = room.activity.voteSkills || {};
  for (const role of Object.keys(skills)) room.queens.used[role] = true;
  const { redLancelot, blueLancelot, blueQueen } = skills;
  const number = ++room.queens.voteCount;
  if (!silenced(room, "blueQueen")) {
    room.queens.reports.push({ id: number, redLancelot: !!redLancelot, blueLancelot: !!blueLancelot });
  }
  if (blueQueen) return;
  const targets = [];
  if (redLancelot) targets.push(Number(redLancelot.slice(5)));
  if (blueLancelot) targets.push(room.players.find(p => room.roles[p.uid] === "redLancelot").seat);
  for (const vote of votes) {
    if (vote.approve !== null && targets.includes(vote.seat)) vote.approve = !vote.approve;
  }
}

module.exports = { abilities, init, vision, skillStatus, skillHistory, voteOptions, settleVote };
