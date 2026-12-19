const { portrait, factionNames: factions } = require("../../role-portraits");
const actions = { knife: "出刀", duel: "决斗", detonate: "主动自爆并开枪", passiveGun: "预选被动枪",
  gun: "开枪", guard: "守护", substitute: "指定替死", swap: "换号", inspect: "查验", reflect: "反伤" };
const effects = { eliminated: "目标出局", disarmed: "目标失去刀", guarded: "被守护挡下", reflected: "被反伤",
  duel_failed: "决斗失败", already_out: "目标已出局", already_used: "目标已失去刀", invalid_role: "目标不受此刀影响" };
const seats = list => list?.length ? list.map(n => n + "号").join("、") : "无";
const person = p => p ? p.seat + "号 " + (p.role || "身份未记录") : "未记录";
const side = (faction, role) => faction === "third" && role === "行者" ? "第三方" : factions[faction] || "未知";
const player = (p, selfSeat) => ({ ...p, isSelf: p.seat === selfSeat,
  rolePortrait: p.role ? portrait(p.role, p.faction).portrait : "",
  roleLabel: p.role || "未记录", factionLabel: side(p.faction, p.role) });
const actorFields = p => ({ actorSeat: p?.seat || null, actorLabel: p?.role || "身份未记录" });
const statistic = (id, value, label, tone = "neutral", unit = "张") => ({ id, value, label, tone, unit });
const questCards = {
  success: { label: "成功", tone: "good" }, fail: { label: "失败", tone: "evil" },
  thiefFail: { label: "盗贼失败", tone: "third" }, magic: { label: "魔法", tone: "accent" },
};
function actionRow(action, id) {
  const selected = action.targets || [], resolved = action.resolvedTargets || selected;
  const mapped = selected.map(p => p.seat).join(",") !== resolved.map(p => p.seat).join(",");
  let detail = action.kind === "swap" ? seats(selected.map(p => p.seat)).replace("、", " ↔ ")
    : selected.length ? "选择 " + selected.map(person).join("、") : "目标未记录";
  const targetLabel = detail.replace(/^选择 /, "");
  const extra = [];
  if (mapped) extra.push("换号后目标 " + resolved.map(person).join("、"));
  if (action.recipient && !resolved.some(p => p.seat === action.recipient.seat))
    extra.push("实际承受者 " + person(action.recipient));
  if (extra.length) detail += "；" + extra.join("；");
  let result = effects[action.effect] || "";
  if (action.inspection) result = action.inspection.canKill ? "拥有主动击杀能力" : "没有主动击杀能力";
  else if (action.status === "notTriggered") result = "未触发，技能未消耗";
  else if (action.status === "triggered") result = result || "已触发，技能已消耗";
  else if (action.kind === "reflect") result = "攻击者反伤出局";
  const relatedSeats = [action.actor?.seat, ...selected.map(p => p.seat), ...resolved.map(p => p.seat), action.recipient?.seat].filter(Boolean);
  return { id, headline: person(action.actor), ...actorFields(action.actor),
    action: action.kind === "passiveGun" && action.status === "triggered" ? "被动开枪" : actions[action.kind] || "技能",
    detail, targetLabel, extraDetail: extra.join("；"), result, resultTone: "accent",
    tone: action.actor?.faction || "unknown", relatedSeats };
}
function event(raw, initialPlayers, board) {
  let title = "", badge = "", tone = "neutral", summary = "", footer = "";
  let rows = [], drawRows = [], relatedSeats = [], stats = [], settlements = [], teamLabel = "";
  if (raw.kind === "vote") {
    title = "组队与投票"; badge = raw.approved ? "组队通过" : "组队否决"; tone = raw.approved ? "good" : "evil";
    summary = (raw.leader ? raw.leader + "号带队 · " : "") + "队伍 " + seats(raw.team);
    const votes = raw.votes || [];
    stats = [statistic("approve", votes.filter(v => v.approve === true).length, "赞成", "good", "票"),
      statistic("reject", votes.filter(v => v.approve === false).length, "反对", "evil", "票"),
      statistic("abstain", votes.filter(v => v.approve === null).length, "弃权", "neutral", "票")];
    teamLabel = seats(raw.team);
    rows = votes.map((v, i) => ({ id: i, headline: v.seat + "号 " + (initialPlayers.find(p => p.seat === v.seat)?.name || ""),
      detail: v.approve === null ? "弃权" : v.approve ? "赞成" : "反对", tone: v.approve === null ? "neutral" : v.approve ? "good" : "evil", relatedSeats: [v.seat] }));
    if (raw.earlyClosed) footer = "提前截止，未提交者记为弃权";
  } else if (raw.kind === "quest") {
    title = "任务结果"; badge = raw.success ? "任务成功" : "任务失败"; tone = raw.success ? "good" : "evil";
    teamLabel = seats(raw.team);
    if (raw.counts) {
      stats = Object.entries(questCards).filter(([kind]) => Number.isInteger(raw.counts[kind])).map(([kind, card]) =>
        statistic(kind, raw.counts[kind], kind === "fail" ? "普通失败票" : card.label + "票", card.tone));
    } else if (Number.isInteger(raw.fails)) {
      if (board !== "chaos" && raw.team?.length >= raw.fails) stats.push(statistic("success", raw.team.length - raw.fails, "成功票", "good"));
      stats.push(statistic("fail", raw.fails, board === "chaos" ? "失败票合计" : "失败票", "evil"));
    }
    if (Number.isInteger(raw.threshold)) stats.push(statistic("threshold", raw.threshold, "失败门槛"));
    summary = stats.length ? stats.map(s => s.value + s.unit + s.label).join(" · ") : "任务队伍 " + teamLabel;
    rows = (raw.cards || []).map((card, i) => {
      const face = card.value === "anyFailure" ? { label: "失败（种类未记录）", tone: "evil" } : questCards[card.value];
      return { id: i, headline: card.actor ? card.actor.seat + "号 " + (card.actor.name || card.actor.role || "") : "玩家未记录",
        detail: (face?.label || "未记录") + (card.defaulted ? "（系统补票）" : ""),
        tone: face?.tone || "neutral", relatedSeats: [card.actor?.seat].filter(Boolean) };
    });
    if (board === "camlann") footer = "剑栏之战仅公开任务总票数，个人出牌保密。";
    relatedSeats = raw.team || [];
  } else if (raw.kind === "conversion") {
    title = "阵营转换"; badge = raw.converted ? "转换" : "不转换"; tone = raw.converted ? "accent" : "neutral";
    rows = (raw.changes || []).map((c, i) => ({ id: i, headline: person(c.before), ...actorFields(c.before),
      detail: side(c.before.faction) + " → " + side(c.after.faction),
      beforeLabel: side(c.before.faction) + "阵营", beforeTone: c.before.faction,
      afterLabel: side(c.after.faction) + "阵营", tone: c.after.faction, relatedSeats: [c.seat] }));
    summary = raw.converted ? "抽到转换牌" : "抽到不转换牌，阵营保持原状";
    if (raw.converted && !rows.length) footer = "本次没有发生身份或阵营变化";
  } else if (raw.kind === "skills") {
    title = "技能结算";
    rows = (raw.actions || []).map(actionRow);
    badge = rows.length ? rows.length + " 次行动" : "";
    drawRows = (raw.draws || []).map((draw, i) => ({ id: i, headline: draw.after.seat + "号 · 第" + draw.order + "张",
      detail: draw.armor ? "复活甲：保留 " + draw.after.role + "，消耗1张B牌" : (draw.before.role || "未记录") + " → " + (draw.after.role || "未记录"),
      result: side(draw.after.faction) + " · 抽牌复活" + (draw.inspection ? "；随机查验" + draw.inspection.seat + "号：" + (draw.inspection.canKill ? "拥有" : "没有") + "主动击杀能力" : ""),
      tone: draw.after.faction, relatedSeats: [draw.after.seat] }));
    if (raw.summary) {
      settlements = [["eliminated", "本轮出局"], ["redrawn", "抽牌复活"], ["restored", "原牌复活"], ["out", "仍然出局"]]
        .filter(([key]) => raw.summary[key]?.length)
        .map(([key, label]) => ({ id: key, label, text: seats(raw.summary[key]), tone: key === "out" ? "evil" : "neutral" }));
      if (!settlements.length) footer = "本轮无人出局";
    }
    if (raw.earlyClosed) footer += (footer ? " · " : "") + "提前截止，未提交者按不使用技能处理";
    if (!rows.length) summary = raw.summary ? "本轮无人使用技能" : "本轮没有技能行动记录";
  } else if (raw.kind === "fairy") {
    title = "湖仙查验";
    const inspected = board === "camlann" && raw.target?.role === "细作" ? "查验结果：好人（细作）"
      : "当时阵营：" + side(raw.target?.faction, raw.target?.role);
    rows = [{ id: 0, headline: person(raw.actor), ...actorFields(raw.actor), action: "查验",
      tone: raw.actor?.faction || "unknown",
      detail: "查验 " + person(raw.target), targetLabel: person(raw.target),
      result: inspected + (raw.target ? "；湖仙传递给" + raw.target.seat + "号" : ""),
      resultLabel: inspected, resultTone: raw.target?.faction || "unknown",
      relatedSeats: [raw.actor?.seat, raw.target?.seat].filter(Boolean) }];
    if (raw.target) footer = "湖仙传递给 " + raw.target.seat + "号";
  } else if (raw.kind === "vision") {
    title = "月下先知视野";
    rows = [{ id: 0, headline: person(raw.actor), ...actorFields(raw.actor), tone: raw.actor?.faction || "unknown",
      detail: raw.information, relatedSeats: [raw.actor?.seat].filter(Boolean) }];
  } else if (raw.kind === "knife") {
    title = "盘刀行动"; badge = raw.decision === false ? "未形成决定" : raw.targetSeat === 0 ? "空刀" : raw.hit === true ? "命中" : raw.hit === false ? "未命中" : "结果未记录";
    tone = raw.hit === true ? "evil" : raw.hit === false ? "good" : "neutral";
    if (raw.targetSeat === 0 && raw.hit !== null && raw.hit !== undefined) footer = raw.hit ? "场上没有梅林" : "场上仍有梅林";
    rows = [{ id: 0, headline: raw.actor ? person(raw.actor) : "带刀人未记录", ...actorFields(raw.actor),
      actorLabel: raw.actor?.role || "带刀人未记录", tone: raw.actor?.faction || "unknown", action: "盘刀",
      detail: raw.targetSeat === 0 ? "选择0号空刀" : "选择 " + person(raw.target),
      targetLabel: raw.targetSeat === 0 ? "0号空刀" : person(raw.target),
      relatedSeats: [raw.actor?.seat, raw.target?.seat].filter(Boolean) }];
    if (raw.decision === false) {
      summary = raw.text || "本次未形成有效盘刀决定";
      rows[0].detail = "本次没有提交有效目标"; rows[0].targetLabel = "";
    }
  } else if (raw.kind === "canceled") {
    title = "作废操作"; badge = "已作废"; summary = raw.text; footer = raw.detail || "本次未完成的操作不计入有效结果";
  } else { title = raw.kind === "offline" ? "线下操作" : "其他操作"; summary = raw.text || "具体过程未记录"; }
  relatedSeats = [...new Set([...relatedSeats, ...rows.flatMap(r => r.relatedSeats || []), ...drawRows.flatMap(r => r.relatedSeats || [])])];
  return { ...raw, title, badge, tone, summary, rows, drawRows, stats, settlements, teamLabel, footer, relatedSeats,
    confirmationsLabel: raw.confirmations?.length ? seats(raw.confirmations) + "：不使用技能 / 确认" : "" };
}
// Older archives store each attack separately. Merge adjacent fragments only;
// complete skill cycles and operations between them keep their chronology.
function displayEvents(events) {
  const result = [];
  for (const e of events) {
    const previous = result[result.length - 1];
    if (e.kind === "skills" && !e.summary && previous?.kind === "skills" && !previous.summary &&
        Number.isInteger(e.round) && e.round > 0 && previous.round === e.round)
      result[result.length - 1] = { ...previous, actions: [...(previous.actions || []), ...(e.actions || [])],
        draws: [...(previous.draws || []), ...(e.draws || [])],
        confirmations: [...new Set([...(previous.confirmations || []), ...(e.confirmations || [])])],
        earlyClosed: !!previous.earlyClosed || !!e.earlyClosed };
    else result.push(e);
  }
  return result;
}
function trajectory(raw, seat) {
  const initial = raw.initialPlayers.find(p => p.seat === seat), final = raw.finalPlayers.find(p => p.seat === seat);
  if (!initial && !final) return null;
  const roleArt = p => p?.role ? portrait(p.role, p.faction).portrait : "";
  const stage = round => Number.isInteger(round) && round > 0 ? "第" + round + "轮" : "过程";
  const initialDetail = initial?.role ? side(initial.faction, initial.role) + "阵营" : "初始身份未记录";
  const steps = [{ id: "initial", label: "开局 · 初始身份", stageLabel: "开局", actionLabel: "初始身份",
    text: person(initial), detail: initialDetail, contextLabel: initialDetail,
    rolePortrait: roleArt(initial), tone: initial?.faction || "unknown" }];
  for (const e of raw.events) {
    if (e.kind === "conversion") for (const c of e.changes || []) if (c.seat === seat)
      steps.push({ id: e.id, label: stage(e.round) + " · 阵营转换", stageLabel: stage(e.round), actionLabel: "阵营转换",
        text: person(c.after), detail: side(c.before.faction) + " → " + side(c.after.faction),
        contextLabel: side(c.before.faction) + " → " + side(c.after.faction), rolePortrait: roleArt(c.after), tone: c.after.faction });
    if (e.kind === "skills") {
      for (const a of e.actions || []) if (a.actor?.seat === seat) {
        const row = actionRow(a, steps.length);
        const target = a.targets?.length === 1 ? a.targets[0] : null;
        steps.push({ id: e.id + ":" + steps.length, label: (e.round ? "第" + e.round + "轮 · " : "") + row.action,
          stageLabel: stage(e.round), actionLabel: row.action, isAction: true,
          text: row.detail, detail: row.result, contextLabel: row.result, tone: row.tone,
          textTone: target?.faction || "neutral", rolePortrait: roleArt(target) });
      }
      for (const draw of e.draws || []) if (draw.after.seat === seat)
        steps.push({ id: e.id + ":draw:" + steps.length, label: stage(e.round) + " · 抽牌复活", stageLabel: stage(e.round), actionLabel: "抽牌复活",
          text: person(draw.after), rolePortrait: roleArt(draw.after),
          detail: (draw.armor ? "复活甲保留原身份 · " : "新身份 · ") + side(draw.after.faction) + "阵营",
          contextLabel: (draw.armor ? "复活甲保留原身份 · " : "新身份 · ") + side(draw.after.faction) + "阵营", tone: draw.after.faction });
    }
  }
  const statusLabel = final ? final.alive ? "在场" : "已出局" : "";
  steps.push({ id: "final", label: "对局结束 · 最终身份", stageLabel: "终局", actionLabel: "最终身份", text: person(final),
    detail: final ? side(final.faction, final.role) + "阵营 · " + statusLabel : "最终身份未记录",
    contextLabel: final ? side(final.faction, final.role) + "阵营" : "最终身份未记录", rolePortrait: roleArt(final),
    statusLabel, alive: !!final?.alive, tone: final?.faction || "unknown" });
  return { seat, name: initial?.name || final?.name || "", isSelf: seat === raw.self.seat,
    finalPlayer: final ? player(final, raw.self.seat) : null, steps };
}
const roundId = number => Number.isInteger(number) && number > 0 ? "round-" + number : "round-unknown";
function questHighlight(quest, board) {
  const cards = quest.cards || [], team = quest.team || [];
  const special = ["thiefFail", "magic"].filter(kind => quest.counts?.[kind] > 0);
  if (special.length) return special.map(kind => quest.counts[kind] + "张" + questCards[kind].label + "票").join("、");
  const failures = cards.filter(card => card.value === "fail");
  if (board !== "chaos" && quest.fails === 1 && failures.length === 1 && failures[0].actor?.seat && !failures[0].defaulted)
    return failures[0].actor.seat + "号打出本次任务唯一一张失败牌";
  if (quest.fails > 0) return "本次任务有" + quest.fails + "张失败票";
  const played = new Set(cards.filter(card => card.value === "success" && !card.defaulted).map(card => card.actor?.seat));
  if (team.length && team.every(seat => played.has(seat))) return team.length + "人任务队全员打出成功牌";
  return team.length ? team.length + "人上车执行任务" : "任务队伍未记录";
}
function skillHighlight(skill, selfSeat) {
  const row = skill.rows.find(r => r.actorSeat === selfSeat) || skill.rows[0];
  if (!row) return skill.drawRows.length ? seats(skill.drawRows.map(r => r.relatedSeats[0])) + "抽牌复活" : skill.summary;
  const action = skill.actions[row.id], actor = action.actor;
  const who = actor ? (actor.seat === selfSeat ? "我" : actor.seat + "号" + (actor.name || "")) : "行动者";
  const targets = (action.targets || []).map(p => p.seat), targetText = targets.length ? seats(targets) : "";
  if (action.status === "notTriggered") return who + "预选" + row.action.replace(/^预选/, "") + (targetText ? "，目标" + targetText : "") + "，未触发";
  const result = who + (targetText ? "对" + targetText : "") + row.action;
  const target = targets.length === 1 ? targets[0] : null;
  const revived = target && skill.drawRows.find(r => r.relatedSeats.includes(target));
  const recipient = action.recipient || action.resolvedTargets?.[0];
  return revived && action.effect === "eliminated" && recipient?.seat === target
    ? result + "，" + target + "号抽牌复活" : result;
}
function roundHighlight(round, selfSeat, board, terminalQuest) {
  const events = round.events, quests = events.filter(e => e.kind === "quest");
  if (!events.length) return "本轮没有我的行动记录";
  if (quests.length > 1) {
    const wins = quests.filter(q => q.success).length;
    return (selfSeat ? "我参与的" : "") + quests.length + "次任务，" + wins + "次成功、" + (quests.length - wins) + "次失败";
  }
  const skill = events.find(e => e.kind === "skills" && (e.rows.length || e.drawRows.length));
  if (selfSeat) {
    if (skill) return skillHighlight(skill, selfSeat);
    const quest = quests[0], card = quest?.rows[0];
    if (quest) return card && card.detail !== "未记录" ? "我的任务牌：" + card.detail : "我随队执行任务";
    const vote = events.find(e => e.kind === "vote" && e.rows.length);
    if (vote) return "我的组队票：" + vote.rows[0].detail;
  } else if (quests.length) {
    const quest = quests[0];
    if (quest === terminalQuest) return "累计三次任务成功，进入最终盘刀";
    if (quest.success && skill?.rows.length === 1 && skill.actions?.[skill.rows[0].id]?.kind === "knife") return skillHighlight(skill);
    return questHighlight(quest, board);
  }
  const conversion = events.find(e => e.kind === "conversion" && e.rows.length);
  if (conversion) return selfSeat ? "我的阵营：" + conversion.rows[0].detail : seats(conversion.rows.map(r => r.actorSeat)) + "转换阵营";
  if (skill) return skillHighlight(skill, selfSeat);
  const first = events[0];
  if (first.kind === "vote") return first.badge + (first.team?.length ? "，提名" + first.team.length + "人" : "");
  if (first.kind === "fairy") return (first.actor?.seat ? first.actor.seat + "号" : "湖仙") + "查验" + (first.target?.seat ? first.target.seat + "号" : "，目标未记录");
  return first.summary || [first.title, first.badge].filter(Boolean).join(" · ");
}
function heroReason(final) {
  if (!final.hasKnife) return final.label || "终局过程未记录";
  const actor = final.actor;
  const who = actor ? actor.seat + "号" + (actor.role || "") : "";
  const prefix = final.reason === "assassination" ? "三次任务成功后，" : final.reason === "early_assassination" ? "提前盘刀，" : "";
  if (final.targetSeat === 0) return prefix + who + (who ? "选择" : "") + final.resultLabel.replace(/^最终空刀$/, "空刀");
  const target = final.targetSeat + "号" + (final.target?.role || "");
  if (final.hit === true) return prefix + (who ? who + "刺中" + target : target + "被刺中");
  return prefix + (who ? who + "选择" : "盘刀目标为") + target + (final.hit === false ? "，未刺中梅林" : "");
}
function presentReplay(raw, view = "global", expanded = []) {
  const selfSeat = raw.self.seat, initialPlayers = raw.initialPlayers.map(p => player(p, selfSeat));
  const allEvents = displayEvents(raw.events).map(e => event(e, initialPlayers, raw.board));
  const quests = allEvents.filter(e => e.kind === "quest"), successes = quests.filter(e => e.success).length;
  const lastQuest = quests[quests.length - 1];
  const terminalQuest = raw.status === "complete" && raw.final.reason === "assassination" && successes === 3 && lastQuest?.success ? lastQuest : null;
  const rounds = [];
  for (const e of allEvents) {
    const id = roundId(e.round), number = id === "round-unknown" ? null : e.round;
    let round = rounds.find(r => r.id === id);
    if (!round) { round = { id, number, title: number ? "第 " + number + " 轮" : "未记录轮次", events: [], expanded: expanded.includes(id) }; rounds.push(round); }
    if (view === "global" || e.relatedSeats.includes(selfSeat) || e.kind === "canceled") {
      round.events.push(view === "global" ? e : { ...e,
        rows: e.rows.filter(r => r.relatedSeats?.includes(selfSeat)),
        drawRows: e.drawRows.filter(r => r.relatedSeats?.includes(selfSeat)), confirmationsLabel: "" });
    }
  }
  for (const r of rounds) {
    const all = allEvents.filter(e => roundId(e.round) === r.id), tasks = all.filter(e => e.kind === "quest");
    r.badge = tasks.length === 1 ? tasks[0].success ? "任务成功" : "任务失败" : tasks.length ? tasks.length + "次任务"
      : all.length === 1 ? all[0].badge || "已记录" : all.length + "项操作";
    r.tone = tasks.length === 1 ? tasks[0].success ? "good" : "evil" : all.length === 1 ? all[0].tone : "neutral";
    r.summary = roundHighlight(r, view === "mine" ? selfSeat : null, raw.board, terminalQuest);
    for (const e of r.events) {
      e.hideBadge = e.badge === r.badge && (all.length === 1 || e.kind === "quest" && tasks.length === 1);
      if (e.kind === "skills") e.badge = e.rows.length ? e.rows.length + " 次行动" : "";
    }
  }
  const score = raw.self.score;
  const breakdown = (score.breakdown || []).map(a => ({ ...a, pointsLabel: (a.points >= 0 ? "+" : "") + a.points }));
  const final = { ...raw.final, actor: raw.final.actor ? player(raw.final.actor, selfSeat) : null,
    target: raw.final.target ? player(raw.final.target, selfSeat) : null,
    hasKnife: Number.isInteger(raw.final.targetSeat) && raw.final.targetSeat >= 0 && !["quest_fail", "five_rejections"].includes(raw.final.reason),
    summaryLabel: raw.final.reason === "assassination" ? "三次任务成功" : raw.final.label,
    actorLabel: raw.final.actor ? person(raw.final.actor) : "带刀人未记录",
    targetLabel: raw.final.targetSeat === 0 ? "0号空刀" : raw.final.target ? person(raw.final.target) : "目标未记录" };
  final.resultLabel = raw.final.targetSeat === 0 ? raw.final.emptyWin === true ? "空刀，场上没有梅林" : raw.final.emptyWin === false ? "空刀，场上仍有梅林" : "最终空刀"
    : raw.final.hit === true ? "刺中梅林" : raw.final.hit === false ? "未刺中梅林" : "";
  const heroActor = final.hasKnife ? final.actor : raw.board === "camlann" && raw.winner === "third"
    ? initialPlayers.find(p => p.role === "行者") : null;
  const visiblePlayers = view === "mine" ? initialPlayers.filter(p => p.isSelf) : initialPlayers;
  const featuredSeats = [final.target?.seat, selfSeat, heroActor?.seat];
  const candidates = [...featuredSeats.map(seat => visiblePlayers.find(p => p.seat === seat)), ...visiblePlayers];
  const rosterPreviewPlayers = [...new Set(candidates)].filter(p => p?.rolePortrait).slice(0, 3);
  const date = new Date(raw.endedAt), pad = n => String(n).padStart(2, "0");
  return { replay: { ...raw, final, dateLabel: Number.isNaN(date.getTime()) ? "结束时间未记录" : `${date.getMonth()+1}月${date.getDate()}日 ${pad(date.getHours())}:${pad(date.getMinutes())}`,
    winnerLabel: raw.winner === "third" && raw.board === "camlann" ? "行者获胜" : raw.winner ? side(raw.winner) + "获胜" : "胜方未登记", winnerTone: raw.winner || "neutral",
    heroPortrait: heroActor?.rolePortrait || "", heroReason: heroReason(final),
    outcomeLabel: raw.self.outcome === "win" ? "胜利" : raw.self.outcome === "loss" ? "失利" : "不计战绩",
    selfFactionLabel: side(raw.self.faction, raw.self.role), initialSelf: initialPlayers.find(p => p.isSelf),
    scoreLabel: score.status === "scored" ? (score.total >= 0 ? "+" : "") + score.total : "未计分",
    scoreSourceLabel: score.status === "scored" && breakdown.length ? (breakdown.length === 1 ? breakdown[0].label || "" : breakdown.length + "项计分明细") : "",
    score: { ...score, breakdown },
    goodCount: initialPlayers.filter(p => p.faction === "good").length, evilCount: initialPlayers.filter(p => p.faction === "evil").length,
    thirdCount: initialPlayers.filter(p => p.faction === "third").length,
    unknownCount: initialPlayers.filter(p => p.faction === "unknown").length },
    initialPlayers: visiblePlayers, rosterPreviewPlayers,
    finalPlayers: raw.finalPlayers.map(p => player(p, selfSeat)), rounds,
    questLabel: quests.length ? successes + " 成功 / " + (quests.length - successes) + " 失败" : "任务结果未记录",
    taskPips: quests.map((q, i) => ({ id: q.id, number: i + 1, success: q.success, roundId: roundId(q.round) })),
    selfTrajectory: trajectory(raw, selfSeat), view };
}
module.exports = { presentReplay, trajectory };
