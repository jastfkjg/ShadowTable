const api = require('../../api');
const { catalogue, presentCollection, MAX_EQUIPPED, PLACEMENT_NOTICE_MS } = require('../../badges');
const initialBadgeManager = { badgeCollection: null, badgeTotalCount: catalogue.length, badgeManagerLoading: false, badgeManagerSaving: false, badgeManagerError: '', badgePickerChoice: null, badgePlaced: null };
// One in-memory response survives closing the page. Its period is supplied by the server.
let snapshot = null;
let pendingSave = null;
function cachedCollection(session) {
  if (!snapshot) return null;
  const now = Date.now();
  if (snapshot.session !== session || !(snapshot.value.periodStart <= now && now < snapshot.value.periodEnd)) snapshot = null;
  return snapshot?.value || null;
}
function collectionPatch(page, value) {
  if (page.badgeValue === value) return {};
  page.badgeValue = value;
  const badgeCollection = value ? presentCollection(value, page.data.badgeFilter, api.assetUrl, page.data.badgeCategory) : null;
  const selected = page.data.selectedBadge;
  const patch = { badgeCollection };
  if (selected) patch.selectedBadge = badgeCollection?.items.find(item => item.id === selected.id) || null;
  if (page.data.badgePicker) Object.assign(patch, { badgePicker: '', badgePickerChoice: null });
  return patch;
}
function badgeManagerMethods(sessionKey = () => wx.getStorageSync('session')) {
  return {
    async loadBadgeManager() {
      if (this.data.badgeManagerSaving) return;
      const sequence = this.badgeManagerSequence = (this.badgeManagerSequence || 0) + 1;
      const active = () => this.alive && sequence === this.badgeManagerSequence;
      let session = sessionKey();
      const cached = cachedCollection(session);
      this.badgeSession = session;
      clearTimeout(this.badgePlacedTimer);
      this.setData({ ...collectionPatch(this, cached), badgeManagerLoading: true, badgeManagerError: '', badgePlaced: null });
      try {
        if (!session) {
          await api.login();
          if (!active()) return;
          session = sessionKey();
        }
        // A save can still be in flight when the user leaves and reopens the page.
        if (pendingSave && pendingSave.session === session) {
          await pendingSave.request.catch(() => {});
          if (!active()) return;
          if (session !== sessionKey()) return this.loadBadgeManager();
        }
        const requestedAt = Date.now();
        const value = await api.request('/api/me/badges');
        if (!active()) return;
        if (session !== sessionKey()) return this.loadBadgeManager();
        if (requestedAt < value.periodEnd && Date.now() >= value.periodEnd) return this.loadBadgeManager();
        // Rank changes can affect ownership without changing the equipment version.
        const current = cached && JSON.stringify(cached) === JSON.stringify(value) ? cached : value;
        this.badgeSession = session;
        snapshot = session ? { session, value: current } : null;
        if (this.badgeValue !== current) this.setData(collectionPatch(this, current));
      } catch (e) {
        if (active()) {
          if (e.status === 401 || e.status === 403) snapshot = null;
          this.setData({ ...collectionPatch(this, cachedCollection(sessionKey())), badgeManagerError: e.message });
        }
      } finally {
        if (active()) this.setData({ badgeManagerLoading: false });
      }
    },
    async toggleOwnedBadge(e) {
      if (this.data.badgeManagerSaving || this.data.badgeManagerLoading) return;
      const collection = this.data.badgeCollection, badge = collection?.badges.find(b => b.id === e.currentTarget.dataset.id);
      if (!badge) return;
      const session = sessionKey();
      if (this.badgeSession !== session) return this.loadBadgeManager();
      const { replaceId, slotIndex } = e.currentTarget.dataset;
      if (!badge.equipped && collection.badges.filter(b => b.equipped).length >= MAX_EQUIPPED && !replaceId) {
        this.setData({ badgeManagerError: '最多佩戴3枚徽章，请先摘下一枚' });
        return;
      }
      const sequence = this.badgeManagerSequence;
      snapshot = null;
      clearTimeout(this.badgePlacedTimer);
      this.setData({ badgeManagerSaving: true, badgeManagerError: '', badgePlaced: null });
      let save;
      try {
        const body = { id: badge.id, equipped: !badge.equipped, version: collection.version, periodStart: collection.periodStart,
          ...(replaceId ? { replaceId } : {}), ...(Number.isInteger(slotIndex) ? { slotIndex } : {}) };
        save = { session, request: api.request('/api/me/badges', 'POST', body, api.requestId()) };
        pendingSave = save;
        const value = await save.request;
        if (session !== sessionKey()) {
          if (this.alive && sequence === this.badgeManagerSequence) {
            this.setData({ badgeManagerSaving: false });
            return this.loadBadgeManager();
          }
          return;
        }
        if (session) snapshot = { session, value };
        if (this.alive && sequence === this.badgeManagerSequence) {
          const patch = collectionPatch(this, value);
          const badgePlaced = !badge.equipped ? (patch.badgeCollection || collection).slots.find(slot => slot.id === badge.id) || null : null;
          this.setData({ ...patch, badgePlaced, selectedBadge: null, badgePicker: '', badgePickerChoice: null });
          if (badgePlaced) this.badgePlacedTimer = setTimeout(() => this.setData({ badgePlaced: null }), PLACEMENT_NOTICE_MS);
        }
      } catch (e) {
        if (this.alive && sequence === this.badgeManagerSequence) {
          // Reconcile an ambiguous network result before permitting another toggle.
          this.setData({ ...collectionPatch(this, null), selectedBadge: null, badgePicker: '', badgePickerChoice: null, badgeManagerError: e.message + '，请刷新徽章后重试。' });
        }
      } finally {
        if (pendingSave === save) pendingSave = null;
        if (this.alive && sequence === this.badgeManagerSequence) this.setData({ badgeManagerSaving: false });
      }
    },
  };
}
module.exports = { initialBadgeManager, badgeManagerMethods };
