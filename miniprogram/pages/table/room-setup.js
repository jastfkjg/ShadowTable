const dialog = require("../../dialog");

const HINT_KEY = "roomSettingsEntryHintSeen";
const recordDetail = enabled => enabled ? "计入个人胜率和趣味统计" : "仅保留记录，不计战绩和积分";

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
    detail: recordDetail(recordSettings.purpose === "normal"),
  });
  for (const [settings, key, title, icon] of [
    [badgeSettings, "badgeEnabled", "徽章进度", "record-medal"],
    [scoreSettings, "scoreEnabled", "本局计分", "record-coin"],
  ]) {
    if (!settings) continue;
    const disabled = !settings.editable || !!settings.unavailableReason;
    options.push({
      key, title, icon, disabled, enabled: settings.enabled, protected: !disabled && !settings.enabled,
      detail: settings.unavailableReason || (disabled ? "本局不可修改" : !settings.enabled ? "开启需房间设置密码"
        : key === "badgeEnabled" ? "累计徽章进度" : "结算时计算积分"),
    });
  }
  return options.map(option => ({ ...option, original: option.enabled }));
}

const methods = {
  openRoomSetup() {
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
  resetRoomSetup() {
    this.setData({ showRoomSettings: false, roomSetupHint: false, roomSetupRows: [] });
  },
  closeRoomSetup() {
    if (!this.data.busy && !this.pending && !this.promptingSetup) this.resetRoomSetup();
  },
  changeRoomSetup(e) {
    if (this.data.busy || this.pending || this.promptingSetup) return;
    const index = this.data.roomSetupRows.findIndex(option => option.key === e.currentTarget.dataset.key);
    if (index < 0 || this.data.roomSetupRows[index].disabled) return;
    const roomSetupRows = this.data.roomSetupRows.slice();
    roomSetupRows[index] = { ...roomSetupRows[index], enabled: e.detail.value };
    if (roomSetupRows[index].key === "recordPurpose")
      roomSetupRows[index].detail = recordDetail(e.detail.value);
    this.setData({ roomSetupRows });
  },
  confirmRoomSetup() {
    return this.saveRoomSetup(false);
  },
  async saveRoomSetup(more) {
    const { room, showRoomSettings, roomSetupRows, busy, network } = this.data;
    if (!showRoomSettings || !room?.me.isHost || room.phase !== "lobby" || !this.foreground ||
        busy || this.pending || this.promptingSetup || !network) return;
    const changed = roomSetupRows.filter(o => !o.disabled && o.enabled !== o.original);
    if (!changed.length) {
      this.resetRoomSetup();
      if (more) this.openFullSettings();
      return;
    }
    const settings = { board: room.board, capacity: room.capacity, visible: room.showSkillDetails === true };
    for (const option of changed)
      settings[option.key] = option.key === "recordPurpose" ? (option.enabled ? "normal" : "test") : option.enabled;

    // Both protected options use the same room password, verified in one atomic command.
    const protectedRows = changed.filter(o => o.protected && o.enabled);
    if (protectedRows.length) {
      this.promptingSetup = true;
      try {
        const answer = await dialog.show({
          variant: "room-password", title: "开启" + protectedRows.map(o => o.title).join("和"), confirmText: "开启",
        });
        if (!answer.confirm || !this.alive || !this.foreground || !this.data.showRoomSettings ||
            this.data.room?.stage !== room.stage || !this.data.network) return;
        settings.settingsPassword = answer.password;
      } finally { this.promptingSetup = false; }
    }
    return this.cmd("updateSettings", settings, more ? "setupMore" : "setup");
  },
};

module.exports = { rows, methods };
