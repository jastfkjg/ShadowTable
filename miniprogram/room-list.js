/* Shared personal-room presentation. History never changes room membership. */
(function (root, factory) {
  const value = factory();
  if (typeof module === "object" && module.exports) module.exports = value;
  else root.shadowtableRoomList = value;
})(typeof window === "undefined" ? this : window, function () {
  // A gathering day begins at 06:00 in Shanghai (22:00 UTC).
  const partyDay = time => Math.floor((time + 2 * 3600000) / 86400000);
  function activity(room) {
    return room.lastActivityAt || room.updatedAt || room.createdAt || 0;
  }
  function tableTime(room) {
    // Old servers do not yet provide the personal clock. Prefer the saved
    // room state over the timestamp renewed by simply opening a table.
    return room.tableActivityAt ?? (room.updatedAt || room.createdAt || activity(room));
  }
  function byTableTime(a, b) {
    return tableTime(b) - tableTime(a) || a.code.localeCompare(b.code);
  }
  function playedAt(room) {
    if (room.seat == null || room.isMember === false) return 0;
    return room.lastPlayedAt ?? (room.status === "playing" ? tableTime(room) : 0);
  }
  function availableRooms(rooms) {
    return rooms.filter(r => r.available !== false && r.status !== "unavailable");
  }
  function present(rooms, filter = "all", now = Date.now()) {
    const available = availableRooms(rooms);
    const current = [], historyRooms = [];
    const today = partyDay(now);
    let preferred = null;
    for (const room of available) {
      const time = tableTime(room);
      const playing = room.status === "playing" && room.seat !== null;
      if (playing || (!time && room.status !== "ended") || partyDay(time) >= today) {
        current.push(room);
        // Pick one table before filtering. Visits must not break ties either.
        const played = playedAt(room);
        if (played && (!preferred || played > playedAt(preferred) ||
            (played === playedAt(preferred) && room.code < preferred.code))) preferred = room;
      } else if (filter === "all" || room.status === filter) {
        // Keep the existing three-day report window when a table folds at 06:00.
        historyRooms.push(room.partyReport && activity(room) <= now - 3 * 86400000
          ? { ...room, partyReport: null } : room);
      }
    }
    current.sort((a, b) => Number(b === preferred) - Number(a === preferred) || byTableTime(a, b));
    const visibleMemberRooms = current.filter(r => filter === "all" || r.status === filter).map(room => {
      const isPreferred = room === preferred;
      return {
        ...room, isPreferred,
        boardLabel: (room.boardName || "").replace(/（\d+人）$/, ""),
        entryLabel: isPreferred ? "返回牌桌" : room.status === "ended" ? room.entryLabel || "查看结果" : "进入房间",
      };
    });
    return {
      visibleMemberRooms,
      availableRoomCount: available.length,
      currentRoomCount: current.length,
      historyRooms: historyRooms.sort(byTableTime),
      showHistorySection: historyRooms.length > 0,
    };
  }
  function cleanupNotice(removed) {
    return removed ? "已移除 " + removed + " 个失效房间" : "牌桌状态已更新，暂无需要清理的失效房间";
  }
  function currentRoom(rooms) {
    const active = rooms.filter(row => /^\d{6}$/.test(row.code || "") && row.available !== false && row.isMember !== false && ["playing", "lobby"].includes(row.status));
    active.sort((a, b) => Number(b.status === "playing") - Number(a.status === "playing") ||
      Number(b.seat != null) - Number(a.seat != null) || playedAt(b) - playedAt(a) || byTableTime(a, b));
    const room = active[0];
    return room ? { ...room, statusLabel: room.status === "playing" ? "进行中" : "待开局",
      boardLabel: (room.boardName || "阿瓦隆").replace(/^阿瓦隆\s*·\s*/, "").replace(/（\d+人）$/, ""),
      relationLabel: room.seat != null ? "我在 " + room.seat + " 号" : room.isHost ? "我是房主" : "旁观中" } : null;
  }
  return { activity, availableRooms, present, cleanupNotice, currentRoom };
});
