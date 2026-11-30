const { measureBadgeDetail } = require("./detail-layout");
const dialog = require("../../dialog");
const api = require('../../api');
const { categories, presentCollection, badgePickerDetails, rules } = require('../../badges');
const { initialBadgeManager, badgeManagerMethods } = require('./badge-manager');
const { backToMe } = require('../../profile');
Page({
  data: { ...initialBadgeManager, badgeFilter: 'all', badgeCategory: categories[0], selectedBadge: null, badgeDetailHeight: 0, badgePicker: '', badgePickerSlot: null, badgePickerHeight: 0 },
  ...badgeManagerMethods(),
  onLoad() { this.alive = true; },
  onShow() {
    this.alive = true;
    return this.loadBadgeManager();
  },
  onHide() {
    this.alive = false;
    this.badgeManagerSequence++;
    clearTimeout(this.badgePlacedTimer);
    this.setData({ selectedBadge: null, badgeDetailHeight: 0, badgePicker: '', badgePickerChoice: null, badgePlaced: null, badgeManagerSaving: false });
  },
  onUnload() { this.alive = false; this.badgeManagerSequence++; clearTimeout(this.badgePlacedTimer); },
  onResize() { if (this.data.badgePicker) this.measureBadgePicker(); else this.measureBadgeDetail(); },
  async onPullDownRefresh() {
    try {
      if (!this.data.badgeManagerSaving) {
        this.closeBadgeDetail();
        await this.loadBadgeManager();
      }
    } finally { wx.stopPullDownRefresh(); }
  },
  chooseBadgeFilter(e) {
    const { id, category } = e.currentTarget.dataset;
    if (!categories.includes(category) && !['all', 'owned', 'unowned'].includes(id)) return;
    const badgeFilter = id || this.data.badgeFilter;
    const badgeCategory = category || this.data.badgeCategory;
    const collection = this.data.badgeCollection;
    this.setData({ badgeFilter, badgeCategory, ...(collection ? {
      badgeCollection: presentCollection(collection, badgeFilter, api.assetUrl, badgeCategory),
    } : {}) });
  },
  showBadgeDetail(e) {
    const selectedBadge = this.data.badgeCollection?.items.find(b => b.id === e.currentTarget.dataset.id);
    if (selectedBadge) this.setData({ selectedBadge, badgeDetailHeight: 0 }, () => this.measureBadgeDetail());
  },
  measureBadgeDetail,
  closeBadgeDetail() {
    if (!this.data.badgeManagerSaving) this.setData({ selectedBadge: null, badgeDetailHeight: 0, badgePicker: '', badgePickerChoice: null });
  },
  openBadgePicker(e) {
    const { badgeCollection, badgeManagerSaving, badgeManagerLoading } = this.data;
    const badgePickerSlot = Number(e.currentTarget.dataset.slot);
    if (badgeManagerSaving || badgeManagerLoading || !badgeCollection?.slots[badgePickerSlot]?.empty) return;
    this.startBadgePicker('add', badgePickerSlot);
  },
  openBadgeReplacement() {
    const { selectedBadge, badgeCollection, badgeManagerSaving, badgeManagerLoading } = this.data;
    if (badgeManagerSaving || badgeManagerLoading || !selectedBadge?.owned || !badgeCollection?.availableBadges.length) return;
    if (!selectedBadge.equipped && badgeCollection.equippedCount < badgeCollection.maxEquipped) return;
    this.startBadgePicker(selectedBadge.equipped ? 'replace-equipped' : 'replace');
  },
  startBadgePicker(badgePicker, badgePickerSlot = null) {
    const pickerDetails = badgePickerDetails(badgePicker, this.data.selectedBadge, null);
    this.setData({ badgePicker, badgePickerSlot, pickerDetails, badgePickerChoice: null, badgePickerHeight: 0 }, () => this.measureBadgePicker());
  },
  measureBadgePicker() {
    const { badgePicker, badgePickerChoice } = this.data;
    if (!badgePicker || typeof this.createSelectorQuery !== 'function') return;
    this.createSelectorQuery().select('.badge-picker-content').boundingClientRect()
      .select('.badge-picker-header').boundingClientRect().select('.badge-picker-footer').boundingClientRect()
      .exec(([content, header, footer]) => {
        if (!this.alive || badgePicker !== this.data.badgePicker || badgePickerChoice?.id !== this.data.badgePickerChoice?.id ||
            !content?.height || !header?.height || !footer?.height) return;
        const windowInfo = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
        const availableHeight = Math.floor(windowInfo.windowHeight * .9) - Math.ceil(header.height + footer.height) - 2;
        this.setData({ badgePickerHeight: Math.max(1, Math.min(Math.ceil(content.height), availableHeight)) });
      });
  },
  chooseBadgePickerItem(e) {
    const { badgePicker, badgeCollection, badgeManagerSaving, badgeManagerLoading } = this.data;
    if (!badgePicker || !badgeCollection || badgeManagerSaving || badgeManagerLoading) return;
    const choices = badgePicker === 'replace' ? badgeCollection.equippedBadges : badgeCollection.availableBadges;
    const badgePickerChoice = choices.find(badge => badge.id === e.currentTarget.dataset.id);
    if (badgePickerChoice) this.setData({ badgePickerChoice, pickerDetails: badgePickerDetails(badgePicker, this.data.selectedBadge, badgePickerChoice) }, () => this.measureBadgePicker());
  },
  confirmBadgePicker() {
    const { badgePicker, badgePickerChoice, badgePickerSlot, pickerDetails } = this.data;
    if (!badgePicker || !badgePickerChoice) return;
    const dataset = badgePicker === 'add'
      ? { id: badgePickerChoice.id, slotIndex: badgePickerSlot }
      : { id: pickerDetails.incoming.id, replaceId: pickerDetails.outgoing.id };
    return this.toggleOwnedBadge({ currentTarget: { dataset } });
  },
  closeBadgePicker() {
    if (!this.data.badgeManagerSaving) this.setData({ badgePicker: '', badgePickerChoice: null, badgeDetailHeight: 0 }, () => this.measureBadgeDetail());
  },
  showBadgeRules() { dialog.show({ title: '徽章规则', content: rules + '\n最多佩戴3枚，展示在玩家名片中；佩戴已满时可替换已佩戴的徽章。', showCancel: false }); },
  blockScroll() {},
  back: backToMe,
});
