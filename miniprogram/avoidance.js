(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.shadowtableAvoidance = factory();
})(typeof window !== "undefined" ? window : this, function () {
  const factionNames = { good: "好人阵营", evil: "坏人阵营", third: "第三方阵营" };
  const factionIcons = { good: "/assets/record-shield-good.svg", evil: "/assets/faction-mask-evil.svg" };
  function needsCardTotal(room) {
    const card = room.me?.avoidance;
    return room.phase === "lobby" && room.me?.seat != null && card && card.totalBalance == null;
  }
  async function roomWithCardTotal(room, request) {
    // Older room summaries only count avoidance cards. The private card sheet
    // includes factionBalance on every server that supports faction cards.
    try {
      const detail = await request("/api/rooms/" + room.code + "/avoidance");
      if (detail.code === room.code && detail.stage === room.stage && detail.phase === "lobby" && Number.isSafeInteger(detail.balance)) {
        const totalBalance = detail.balance + (detail.factionBalance ?? 0);
        return { ...room, me: { ...room.me, avoidance: { ...room.me.avoidance, balance: detail.balance, totalBalance } } };
      }
    } catch (_) { /* The table stays usable and the next poll retries the count. */ }
    return room;
  }
  function groups(options) {
    return ["good", "evil", "third"].map(faction => ({ faction,
      label: factionNames[faction],
      entries: options.filter(o => o.faction === faction),
    })).filter(g => g.entries.length);
  }
  function panel(value, tab, draft, amounts, focusId) {
    const saved = value.selectedAllocations || (value.selected ? { [value.selected]: 1 } : {});
    const savedIds = Object.keys(saved);
    const options = value.options;
    if (!tab) {
      const preferFaction = value.factionBalance !== undefined && (value.factionBalance > 0 || !value.balance);
      tab = value.selectedFaction || (!savedIds.length && preferFaction) ? "faction" : "avoidance";
    }
    amounts = amounts || value.amounts || { ...saved };
    const factionDraft = draft ?? value.factionDraft ?? value.selectedFaction ?? "";
    const order = ["servant", "merlin", "percival", "oberon", "mordred", "morgana", "assassin"];
    const priority = id => order.includes(id) ? order.indexOf(id) : order.length;
    const tiles = options.map(o => ({ ...o, label: o.id === "servant" ? "忠臣" : o.name, used: amounts[o.id] || 0 }))
      .sort((a, b) => priority(a.id) - priority(b.id));
    const focus = tiles.find(o => o.id === (focusId || value.focusId || savedIds[0])) || tiles[0];
    const total = Object.values(amounts).reduce((sum, n) => sum + n, 0);
    const selectedRoles = Object.keys(amounts).length;
    const unchanged = savedIds.length === selectedRoles && savedIds.every(id => amounts[id] === saved[id]);
    const clearSaved = !!savedIds.length && (unchanged || !total);
    let detail = null;
    if (focus) {
      const { count, used, perCard = focus.id === "servant" ? 2 : count } = focus;
      const maxCards = focus.maxCards ?? Math.ceil(count / perCard);
      const covered = Math.min(count, used * perCard);
      detail = { ...focus, maxCards, covered, remaining: count - covered, factionLabel: factionNames[focus.faction],
        rule: "每张回避卡可回避 " + perCard + " 张" + focus.label + (covered > 0 && covered < count ? "，抽到其余" + focus.label + "仍扣卡" : ""),
        levels: Array.from({ length: maxCards + 1 }, (_, n) => ({ n, active: n === used,
          disabled: n > used && total - used + n > value.balance })),
        slots: Array.from({ length: count }, (_, i) => ({ index: i, covered: i < covered })),
      };
    }
    const roles = groups(options);
    const factions = roles.map(g => ({ id: g.faction, name: factionNames[g.faction].replace("阵营", ""), icon: factionIcons[g.faction] || "" }));
    const group = roles.find(g => g.faction === factionDraft);
    const examples = tab === "faction" && group ? group.entries.slice(0, 2) : [];
    const priorNames = tiles.filter(o => saved[o.id]).map(o => o.label);
    const replaces = tab === "faction" && priorNames.length ? "回避" + priorNames.join("、") : tab === "avoidance" && value.selectedFaction ? factionNames[value.selectedFaction] : "";
    const boardLabel = value.capacity === 12 && options.some(o => o.id === "oberon" && o.count === 2) ? "12 人双奥伯伦局"
      : value.capacity ? value.capacity + " 人 · " + (value.boardName || "本局").replace(/^阿瓦隆\s*·\s*/, "") : "";
    return { avoidance: { ...value, tab, boardLabel, tiles, focusId: focus?.id || "", detail, amounts, total, selectedRoles,
      clearSaved, canSave: value.editable && total > 0 && total <= value.balance, factionDraft, factions, examples, replaces,
      exampleText: examples.length ? group.label + "包含" + examples.map(o => o.name).join("、") + (group.entries.length > examples.length ? "等角色" : "") : "" },
      avoidanceDraft: tab === "faction" ? factionDraft : focus?.id || "",
      avoidanceDraftName: tab === "faction" ? factionNames[factionDraft] || "" : focus?.label || "",
    };
  }
  function choose(value, id) {
    if (!value?.editable || !value.options) return null;
    if (value.tab === "faction")
      return value.factionBalance && value.options.some(o => o.faction === id) ? panel(value, value.tab, id) : null;
    return value.options.some(o => o.id === id) ? panel(value, value.tab, undefined, value.amounts, id) : null;
  }
  function setAmount(value, n) {
    if (!value?.editable || value.tab !== "avoidance" || !value.detail?.levels.some(level => level.n === n && !level.disabled)) return null;
    const amounts = { ...value.amounts };
    if (n) amounts[value.focusId] = n;
    else delete amounts[value.focusId];
    return panel(value, value.tab, undefined, amounts);
  }
  function saveChoice(value) {
    if (!value?.editable) return null;
    if (value.tab === "faction") return value.factionDraft && value.factionBalance ? { faction: value.factionDraft } : null;
    return value.canSave ? { allocations: value.amounts } : null;
  }
  function result(value) {
    if (!value) return null;
    if (value.items) {
      const title = value.refunded ? "已返还 " + value.spent + " 张回避卡"
        : value.status === "unavailable" ? "发牌时回避卡不足，本次未扣卡" : "本局实际扣卡 " + value.spent + " 张";
      const lines = value.items.map(item => (item.role === "servant" ? "忠臣" : item.roleName || item.role) + " · " +
        (item.drawnUncovered ? "抽到未覆盖的身份牌，" : "") +
        (item.status === "effective" ? (value.refunded ? "已退 " : "扣 ") + item.count + " 张" : item.status === "unavailable" ? "未扣卡" : "回避未生效，未扣卡"));
      return { ...value, title, lines, effective: value.spent > 0 };
    }
    const effective = value.status === "effective";
    const spent = (value.refunded ? "本局不计战绩，已退还 1 张" : "已消耗 1 张") + (value.faction ? "阵营卡" : "回避卡");
    if (value.faction) return { ...value, effective,
      title: effective ? "已分到" + factionNames[value.faction] : "本局阵营卡未生效",
      detail: effective ? spent : value.status === "unavailable" ? "发牌时阵营卡不足，本次未扣卡" : "未分到所选阵营，本次未扣卡",
    };
    return { ...value, effective,
      title: value.drawnUncovered ? "回避生效，抽到未覆盖的身份牌" : effective ? "已回避「" + value.roleName + "」" : "本局回避未生效",
      detail: effective ? spent : value.status === "unavailable" ? "发牌时回避卡不足，本次未扣卡" : "需保留完整角色配置，本次未扣卡",
    };
  }
  function grantCopy(value) {
    const kind = value.notice?.kind;
    const reasons = Array.isArray(value.notice?.reasons) ? value.notice.reasons.filter(reason => typeof reason === "string").map(reason => reason.trim()).filter(Boolean) : [];
    const factionAmount = value.notice?.factionAmount || 0;
    if (factionAmount) {
      const avoidanceAmount = value.notice.amount - factionAmount;
      const summary = "阵营卡 ×" + factionAmount + (avoidanceAmount ? "、回避卡 ×" + avoidanceAmount : "");
      return { title: avoidanceAmount ? "收到本局用卡" : "收到阵营卡", lead: [summary, ...new Set(reasons)].join("\n\n"),
        content: "入座后点「用卡」选择初始阵营或分配回避卡。发牌生效时扣卡。" };
    }
    // Keep combined/migrated grants neutral; the win message describes one card.
    const lead = kind === "loss" ? "加油，下局试试避开不想玩的角色！"
      : kind === "win" && value.notice.amount === 1 ? "累计四场胜利达成，送你一张回避卡！" : [...new Set(reasons)].join("\n\n");
    return { lead, content: "入座后可在发牌前选择想避开的角色，生效才扣卡。" };
  }
  function grantMessage(value) {
    const copy = grantCopy(value);
    return [copy.lead, copy.content].filter(Boolean).join("\n\n");
  }
  function createGrantNotifier(options) {
    let active = false, running = false, timer, epoch = 0, pending = null;
    const later = options.setTimeout || setTimeout, cancel = options.clearTimeout || clearTimeout;
    function schedule() { cancel(timer); if (active) timer = later(check, 10000); }
    async function check() {
      if (!active || running) { schedule(); return; }
      const account = options.account(), turn = epoch;
      const valid = () => active && turn === epoch && account === options.account();
      if (!account || !options.canShow()) { schedule(); return; }
      running = true;
      try {
        if (pending && pending.account !== account) pending = null;
        if (pending) { await options.ack(pending.through); if (valid()) pending = null; }
        if (!valid()) return;
        const value = await options.read();
        if (!valid()) return;
        options.update?.(value);
        if (!value.notice || !options.canShow()) return;
        const confirmed = await options.show(options.present ? options.present(value.notice) : { title: "收到回避卡", ...grantCopy(value), amount: value.notice.amount });
        if (!confirmed || !valid()) return;
        pending = { account, through: value.notice.through };
        await options.ack(pending.through);
        if (valid()) pending = null;
      } catch (_) { /* Keep unread grants and retry quietly when connectivity returns. */ }
      finally { running = false; schedule(); }
    }
    return {
      start() { if (active) return; active = true; epoch++; return check(); },
      stop() { active = false; epoch++; cancel(timer); },
      check,
    };
  }
  return { needsCardTotal, roomWithCardTotal, groups, panel, choose, setAmount, saveChoice, result, grantCopy, grantMessage, createGrantNotifier };
});
