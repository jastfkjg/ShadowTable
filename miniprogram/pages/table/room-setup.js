const api = require("../../api");
const dialog = require("../../dialog");

const HINT_KEY = "roomSettingsEntryHintSeen";

function withDetails(options) {
  const unrecorded = options.some(o => o.key === "recordPurpose" && !o.enabled);
  return options.map(o => {
    if (o.key === "recordPurpose")
      return { ...o, detail: o.enabled ? "计入个人胜率和趣味统计" : "仅保留记录，不计战绩和积分" };
    if (!o.protected) return o;
    if (!o.enabled) return { ...o, detail: "需输入内部玩家密码" };
    if (o.key === "badgeEnabled") return { ...o, detail: "累计徽章进度" };
    return { ...o, detail: unrecorded ? "不计战绩，本局不结算积分" : "结算时计算积分" };
  });
}

function rows(room) {
  const { recordSettings, badgeSettings, scoreSettings } = room;
  const options = [{
    key: "fairyEnabled", title: "湖中仙女", icon: "lake-fairy",
    enabled: room.fairyEnabled === true, disabled: room.capacity < 7,
    detail: room.capacity < 7 ? "5、6 人局不支持" : "持有者可查验一名玩家的阵营",
  }];
  if (recordSettings) options.push({
    key: "recordPurpose", title: "战绩统计", icon: "record-cup",
    enabled: recordSettings.purpose === "normal", disabled: !recordSettings.editable,
  });
  for (const [settings, key, title, icon] of [
    [badgeSettings, "badgeEnabled", "徽章进度", "record-medal"],
    [scoreSettings, "scoreEnabled", "本局计分", "record-coin"],
  ]) {
    if (!settings) continue;
    const disabled = !settings.editable || !!settings.unavailableReason;
    options.push({
      key, title, icon, disabled, enabled: settings.enabled, protected: !disabled,
      detail: settings.unavailableReason || "本局不可修改",
    });
  }
  return withDetails(options.map(option => ({ ...option, original: option.enabled })));
}

function canEdit(page) {
  const { room, showRoomSettings, busy, network } = page.data;
  return showRoomSettings && room?.me.isHost && room.phase === "lobby" && page.foreground &&
    !busy && !page.pending && network;
}

async function verifyOption(page, option) {
  const { room } = page.data, { key, title } = option;
  const generation = page.generation, proofs = page.setupProofs;
  const active = () => page.alive && page.foreground && page.generation === generation &&
    page.setupProofs === proofs && page.data.showRoomSettings && page.data.network &&
    page.data.room?.stage === room.stage && page.data.room.me.isHost;
  page.setData({ busy: true });
  try {
    const answer = await dialog.show({ variant: "room-password", title: "开启" + title, confirmText: "开启" });
    if (!answer.confirm || !active()) return false;
    page.setData({ busyAction: key });
    await api.login();
    if (!active()) return false;
    const result = await api.request("/api/rooms/" + room.code + "/verify-setting", "POST",
      { stage: room.stage, key, settingsPassword: answer.password });
    if (!active()) return false;
    if (!result?.proof) throw new Error("验证未完成，请重试");
    proofs[key] = result.proof;
    return true;
  } catch (error) {
    if (!active()) return false;
    if (error.status === 400) {
      page.setData({ busyAction: "" });
      await dialog.show({ variant: "room-password-error", title: "开启失败", content: error.message, showCancel: false });
    } else {
      if ([403, 409, 410].includes(error.status)) {
        page.resetRoomSetup();
        try { await page.refresh(); } catch (e) { page.handleError(e); return false; }
      }
      page.handleError(error);
    }
    return false;
  } finally {
    if (page.alive) page.setData({ busy: false, busyAction: "" });
  }
}

const methods = {
  openRoomSetup() {
    this.setupProofs = {};
    let seen = false;
    try { seen = wx.getStorageSync(HINT_KEY); } catch (_) {}
    this.setData({
      showRoomSettings: true, roomSetupHint: !seen, roomSetupRows: rows(this.data.room),
      roomRulesBodyHeight: 0, roomRulesMeasuring: true,
    }, () => {
      this.syncRoomSheetLayout("rules");
      if (this.foreground && this.data.roomSetupHint) {
        try { wx.setStorageSync(HINT_KEY, true); } catch (_) {}
      }
    });
  },
  resetRoomSetup(highlightInvite = false) {
    this.setupProofs = null;
    if (highlightInvite && this.data.showRoomSettings) this.highlightInvite();
    this.setData({ showRoomSettings: false, roomSetupHint: false, roomSetupRows: [] });
  },
  closeRoomSetup() {
    if (!this.data.busy && !this.pending) this.resetRoomSetup(true);
  },
  resetSetupVerification() {
    if (!this.data.showRoomSettings) return;
    this.setupProofs = {};
    const options = this.data.roomSetupRows.map(o => o.protected ? { ...o, enabled: o.original } : o);
    this.setData({ roomSetupRows: withDetails(options) });
  },
  async changeRoomSetup(e) {
    if (!canEdit(this)) return;
    const key = e.currentTarget.dataset.key, enabled = e.detail.value;
    const roomSetupRows = this.data.roomSetupRows.slice();
    const index = roomSetupRows.findIndex(o => o.key === key);
    const option = roomSetupRows[index];
    if (!option || option.disabled || enabled === option.enabled) return;
    if (option.protected) {
      if (enabled && !(await verifyOption(this, option))) return;
      if (!enabled) delete this.setupProofs[key];
    }
    roomSetupRows[index] = { ...option, enabled };
    this.setData({ roomSetupRows: withDetails(roomSetupRows) });
  },
  confirmRoomSetup() {
    return this.saveRoomSetup(false);
  },
  saveRoomSetup(more) {
    if (!canEdit(this)) return;
    const { room, roomSetupRows } = this.data;
    const changed = roomSetupRows.filter(o => !o.disabled && o.enabled !== o.original);
    if (!changed.length) {
      this.resetRoomSetup(!more);
      if (more) this.openFullSettings(true);
      return;
    }
    const settings = { board: room.board, capacity: room.capacity, visible: room.showSkillDetails === true };
    for (const option of changed)
      settings[option.key] = option.key === "recordPurpose" ? (option.enabled ? "normal" : "test") : option.enabled;

    if (changed.some(o => o.protected && o.enabled)) settings.settingsProofs = { ...this.setupProofs };
    return this.cmd("updateSettings", settings, more ? "setupMore" : "setup");
  },
};

module.exports = { rows, methods };
