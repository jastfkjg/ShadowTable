(function (root, factory) {
  if (typeof module === "object" && module.exports)
    module.exports = factory(require("./role-portraits"), require("./identity-vision"));
  else root.shadowtableRoomSheets = factory(root.shadowtableRolePortraits, root.shadowtableIdentityVision);
})(typeof window === "undefined" ? this : window, function ({ portrait }, identityVision) {

function shortBoardName(name) {
  return String(name || "").trim().replace(/^阿瓦隆\s*·\s*/, "").replace(/\s*[（(]\s*\d+\s*人\s*[）)]\s*$/, "").trim();
}

const phaseIcons = {
  identity: "table-lock",
  proposal: "record-users",
  teamVote: "process-vote",
  teamResult: "process-vote",
  quest: "table-cards",
  questResult: "table-cards",
  skillPrepare: "record-spark",
  skillTurn: "record-spark",
  paladinTurn: "record-shield",
  hunterTurn: "record-swords",
  fairy: "lake-fairy",
  crown: "record-spark",
  openingStrike: "assassination-dagger",
  assassination: "assassination-dagger",
  reverseStrike: "record-swords",
  offlineFinal: "record-sword",
  tools: "home-clock",
};
function phaseIcon(phase) {
  return "/assets/" + (phaseIcons[phase] || "table-cards") + ".svg";
}

function actionCopy(room, mode) {
  const { phase, me } = room;
  switch (phase) {
    case "identity":
      return { label: "身份确认", act: "请查看并确认身份", done: "你已确认身份", idle: "等待玩家确认身份", button: "查看身份",
        context: mode === "done" ? "身份已确认，可随时再次查看。" : "记住你的身份与视野后确认。" };
    case "teamVote":
    case "quest": {
      const team = room.team || [];
      const showsTeam = team.length > 0;
      const round = room.flexible || !room.round
        ? (room.history || []).filter(h => h.kind === "quest" || h.kind === "toolQuest").length + 1 : room.round;
      const label = `第 ${round} 次任务`;
      const seats = team.join("、") + " 号";
      if (phase === "teamVote") {
        return { label: showsTeam ? label + " · 组队投票" : "全员投票", showsTeam,
          act: "轮到你投票", done: "你已投票", idle: "等待玩家投票", button: showsTeam ? "投组队票" : "参与投票",
          context: showsTeam ? "提名队伍　" + seats : "结算后公开票型。" };
      }
      const onTeam = team.includes(me.seat);
      return { label, showsTeam, act: onTeam ? "轮到你出牌" : "本轮你未上车", done: onTeam ? "你已出牌" : "你已确认",
        idle: onTeam ? "等待任务队员出牌" : "本轮你未上车", button: onTeam ? "提交任务牌" : "确认等待结算",
        context: showsTeam ? "任务队伍　" + seats : "个人出牌保密。" };
    }
    case "skillPrepare":
    case "skillTurn":
    case "hunterTurn":
    case "paladinTurn": {
      const first = phase === "skillPrepare";
      let context = first ? "全员秘密提交，可使用技能或确认跳过。" : "请按提示使用技能或确认本轮行动。";
      if (mode === "done") context = "本轮选择已收好，等待结算。";
      return { label: first ? "同时使用技能" : room.phaseName, act: "轮到你提交", done: "你已提交", idle: "等待玩家提交",
        button: "选择本轮行动", context };
    }
    case "fairy":
      return { label: "湖中仙女", act: "轮到你查验", done: "你已提交查验", idle: "等待仙女查验", button: "选择查验对象",
        context: mode === "act" ? "选一位玩家查验，并将仙女传给对方。" : "本次由仙女持有者操作。" };
    case "crown":
      return { label: "双王行动", act: "请与另一位王同时操作", done: "你已提交", idle: "等待双王行动",
        button: "选择开局行动", context: "亚瑟与莫德雷德都要确认。结果仅本人可在「我的身份」查看。" };
    case "openingStrike":
      return { label: "开局刺杀", act: "选择刺杀目标", idle: "等待开局刺杀完成", button: "选择目标",
        context: "刺杀完成后，可在「我的身份」查看当前视野。" };
    case "assassination":
    case "reverseStrike":
      return { label: room.phaseName, act: "轮到你确认", done: "你已提交", idle: "等待玩家确认", button: "进入本轮行动",
        context: room.board === "camlann" ? "三次任务成功。刺客选择梅林，其他玩家确认，全部提交后揭晓胜负。" : "请按私密提示完成本轮行动。" };
    case "tools":
      return { label: "现场讨论", idle: "等待房主发起操作", context: "可以继续发言，下一步由房主发起。" };
    default:
      return null;
  }
}

function playerActionCard(room) {
  if (room.result || room.canUseTools || room.me?.seat == null) return null;
  let mode = "idle";
  if (room.phase !== "tools") {
    if (room.me.submitted) mode = "done";
    else if (room.needsSubmission) mode = "act";
  }
  const copy = actionCopy(room, mode);
  if (!copy) return null;
  let progress = null;
  if (room.operationProgress?.total > 0 && room.phase !== "fairy") {
    const { completed, total } = room.operationProgress;
    let label = room.phase === "quest" && room.flexible ? "任务队员提交进度" : "全桌提交进度";
    if (mode !== "act") {
      const remaining = total - completed;
      label = remaining ? `等待${mode === "done" ? "其余 " : " "}${remaining} 人提交` : "提交已收齐";
    }
    progress = { completed, total, label };
  }
  return { mode, label: copy.label, icon: phaseIcon(room.phase), title: copy[mode], context: copy.context,
    button: mode === "act" ? copy.button : "", progress, showsTeam: !!copy.showsTeam };
}

function wayfarerCommand(secret, target, value) {
  const skill = secret?.wayfarer;
  if (!skill) return null;
  if (value === "clear" && skill.plan) return { title: "撤回代投预选？", detail: "本局代投机会保留。", data: { target: null } };
  if (!skill.marks.includes(target) || !["success", "fail"].includes(value)) return null;
  return { title: "预选 " + target + " 号 · " + (value === "success" ? "成功" : "失败") + "？",
    detail: "第五车前，若你在车下且目标上车，结算时自动发动。刺客在车上会使代投失效并消耗次数。", data: { target, value } };
}
function presentBoardOption(board, capacity) {
  const hints = {
    classic: capacity === 9 ? "逆仆指认" : capacity === 8 ? "线下刺梅林" : capacity === 7 ? "单奥伯伦" : "梅派入门",
    "classic-court": capacity === 9 ? "经典阵容" : capacity === 12 ? "双奥伯伦" : "单奥伯伦",
    "classic-11": "逆仆指认",
    lancelot: "红蓝转换",
    camlann: "双王与行者",
    queens: "兰斯改票",
    "shadow-assist": "红蓝内奸",
    chaos: "术士与盗贼",
  };
  const entryHint = board.id?.startsWith("knights") ? "技能与B牌" : hints[board.id];
  return { ...board,
    shortName: shortBoardName(board.namesByCapacity?.[capacity] || board.name) || "游戏板子",
    entryHint: entryHint || board.description?.trim() || "查看完整角色与玩法",
  };
}

// Only decorate the public composition supplied by the server. Counts and
// factions remain authoritative, including future roles and third factions.
function presentRoleGroups(groups) {
  return (groups || []).map(group => ({ ...group,
    entries: typeof group.roles === "string" ? group.roles.split("，").filter(Boolean).map((label, index) => {
      const match = label.trim().match(/^(.*?)(?:×([1-9]\d*))?$/);
      const name = match[1];
      return { ...portrait(name, group.faction), key: group.faction + ":" + index,
        name, countLabel: match[2] ? "×" + match[2] : "" };
    }) : [],
  }));
}

// Native scroll-view needs an explicit height. Measure the rendered chrome and
// content so short sheets fit their content while long/keyboard sheets scroll.
function fitBody(rects, keyboardHeight = 0) {
  if (!Array.isArray(rects) || rects.length !== 4 || rects.some(rect => !rect || !Number.isFinite(rect.height))) return null;
  const [backdrop, top, fields, footer] = rects;
  const clearance = backdrop.width > backdrop.height && backdrop.height <= 500 ? 20 : 88;
  return Math.max(1, Math.floor(Math.min(fields.height, backdrop.height - keyboardHeight - clearance - top.height - footer.height)));
}

function presentPrivateIdentity(secret, factionTone, players) {
  const information = String(secret.information || "");
  // Split only the existing explicit no-vision prefix; never infer hidden roles
  // or skill rules. Other server descriptions stay intact in the vision block.
  const split = information.match(/^(没有视野。)\s*([\s\S]+)$/);
  return { ...secret, factionTone, portrait: portrait(secret.role, factionTone).portrait,
    visionText: split ? split[1] : information, abilityText: split ? split[2] : "",
    info: identityVision.presentIdentity(secret, players) };
}
// In-game review only. Old identities have no current seat profiles.
function presentIdentityReview(secret, players) {
  const info = identityVision.presentIdentity(secret, players);
  const { review, vision, passive, inspections } = info;
  for (const player of vision.players) {
    if (player.role) player.roleArt = portrait(player.role).portrait;
  }
  review.fullRows = vision.players.length === 1 || vision.players.some(p => p.role || Array.from(p.name || "").length > 4);
  if (secret.role === "梅林" && vision.label === "你看见的举手座位" && vision.note === "（莫德雷德不在视野中）")
    vision.note = "不区分具体身份，莫德雷德不在视野中。";
  if (passive?.result.endsWith("号")) review.seats = passive.result.slice(0, -1).split("、");

  const [current, previous] = secret.identityHistory || [];
  if (current?.reason === "conversion" && previous?.faction && previous.faction !== secret.faction)
    review.previousFaction = previous.faction;

  // The two private lists are chronological. Only join complete, ordered matches
  // so repeated targets and partial legacy histories cannot shift the rounds.
  const skills = secret.skillHistory || [];
  const active = inspections.filter(row => !row.source || row.source === "更新后");
  const merge = active.length > 0 && active.length === skills.length &&
    active.every((row, i) => skills[i].round && skills[i].text === "查验" + row.seat + "号");
  review.mergedInspections = merge;
  const rounds = new Map();
  if (merge) active.forEach((row, i) => rounds.set(row.id, skills[i].round));
  review.inspections = inspections.map(row => ({
    id: row.id, text: row.seat + " 号", result: row.result,
    label: rounds.has(row.id) ? "第 " + rounds.get(row.id) + " 轮"
      : row.source === "抽牌随机" ? row.source : row.label + (row.source ? "（" + row.source + "）" : ""),
  })).reverse();
  review.skills = merge ? [] : skills.map(skill => {
    const guard = /^(守护.+?) · (已触发，技能已消耗|未触发，技能未消耗)$/.exec(skill.text);
    return { id: skill.id, label: skill.roundLabel || "第 " + skill.round + " 轮",
      text: guard ? guard[1] : skill.text, result: guard ? guard[2].replace("，技能", " · ") : "" };
  }).reverse();
  review.skillHeading = review.skills.length && review.skills.every(row => row.result) ? "守护记录" : "技能记录";
  return info;
}
function reusableQuestTeam(room) {
  if (!room?.canUseTools || room.phase !== "tools" || room.hasActiveOperation || room.result) return [];
  const vote = room.history?.[room.history.length - 1];
  if (vote?.kind !== "toolVote" || vote.approved !== true || !Array.isArray(vote.team) || !vote.team.length) return [];
  const seated = room.players.filter(p => p.alive !== false).map(p => p.seat);
  if (new Set(vote.team).size !== vote.team.length || !vote.team.every(seat => seated.includes(seat))) return [];
  return [...vote.team];
}

function dealConfirmation(room) {
  if (room?.phase !== "lobby" || !room.me?.isHost || room.players.length !== room.capacity ||
      !room.players.every(p => p.ready)) return null;
  return {
    title: `给 ${room.capacity} 位玩家发牌？`,
    subtitle: `${shortBoardName(room.boardName)} · ${room.players.length} 人已准备`,
    facts: [
      { label: "湖中仙女", icon: "lake-fairy", enabled: !!room.fairyEnabled },
      { label: "本局计分", icon: "record-coin", enabled: !!room.scoreSettings?.enabled },
      { label: "徽章进度", icon: "record-medal", enabled: !!room.badgeSettings?.enabled },
    ],
    hint: "发牌后，本局的计分和徽章设置将固定。",
  };
}

function voteSkillChoices(action) {
  return action?.voteSkills?.length ? [{ value: "", label: "保留技能" }, ...action.voteSkills] : [];
}

function voteSkillPanel(action, room) {
  const choices = voteSkillChoices(action);
  const skill = choices[1]?.value || "";
  let voteSkillHint = "";
  if (skill === "block") voteSkillHint = "两名兰斯本轮的改票技能均失效。";
  if (skill === "flipRed") voteSkillHint = "将红兰斯本轮的赞成票与反对票互换。";
  if (skill.startsWith("flip:")) voteSkillHint = `你在 ${room.me.seat} 号，可反转一名邻座的选票。`;
  const voteSkills = choices.map(option => {
    if (!option.value.startsWith("flip:")) return option;
    const seat = Number(option.value.slice(5));
    const left = room.me.seat === 1 ? room.capacity : room.me.seat - 1;
    return { ...option, shortLabel: `${seat} 号 · ${seat === left ? "左邻" : "右邻"}` };
  });
  return { voteSkills, voteSkillHint };
}

function presentFairyResult(result) {
  const summary = result.summary || result.information || "";
  const match = summary.match(/^(\d+)号(?: · |查验结果：)(好人|坏人|盗贼阵营|第三方)(?:（第\d+轮）)?$/);
  return { ...result, displaySeat: match ? Number(match[1]) : null,
    displayFaction: match ? match[2] : "", factionTone: match ? ({好人:"good",坏人:"evil",盗贼阵营:"third",第三方:"third"})[match[2]] : "unknown" };
}
return { wayfarerCommand, voteSkillChoices, voteSkillPanel, shortBoardName, phaseIcon, playerActionCard, reusableQuestTeam, dealConfirmation, presentBoardOption, presentRoleGroups, fitBody, presentPrivateIdentity, presentIdentityReview, presentFairyResult, presentVision: identityVision.present, presentIdentityInformation: identityVision.presentIdentity };
});
