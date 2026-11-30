"use strict";
window.shadowtableBadgeRankView = function (s, esc, renderDetail) {
  if (!s) return '<div class="br-status" role="status">正在读取徽章榜…</div>';
  const { board, detail, kind, label } = s;
  const chevron = '<i class="br-chevron" aria-hidden="true"></i>';
  const avatar = (p) =>
    p.avatarUrl
      ? '<img class="br-avatar" alt="" src="' + esc(p.avatarUrl) + '">'
      : '<span class="br-avatar' + (p.initialTone != null ? ' br-tone-' + esc(p.initialTone) : '') + '" aria-hidden="true">' +
        esc(p.initial) +
        "</span>";
  const back = s.lookup ? (s.badgeId && !s.fromLeaderboard ? 'badge-ranks/lookup' : 'leaderboard') : s.player ? 'badge-ranks/' + kind : 'badges';
  const parent = s.lookup ? (s.badgeId ? '徽章查询' : '排行榜') : s.player ? '徽章榜' : '徽章收藏';
  const title = s.lookup ? '查徽章' : s.player ? label : '徽章榜';
  let html = `<section class="br-page br-${kind}${s.lookup && s.badgeId ? ' br-result' : ''}"${s.selectedBadge ? ' inert' : ''}>
    <header class="badge-web-header">
      <button class="badge-web-back" data-action="brBack" data-page="${back}" aria-label="返回${parent}">‹</button>
      <h1 tabindex="-1" data-page-heading>${title}</h1><span></span>
    </header>`;
  if (s.lookup && !s.badgeId) {
    html += `<label class="br-search"><span>徽章名称</span>
      <input class="input" type="search" data-input="badgeLookup" placeholder="搜索徽章名称或月份" value="${esc(s.query)}"></label>`;
    for (const b of s.matches) {
      html += `<button class="br-lookup-item" data-action="navigate" data-page="badge-ranks/lookup/${esc(b.id)}">
        <img class="br-lookup-art" src="${esc(b.imageUrl)}" alt="" loading="lazy">
        <span class="br-name">${esc(b.title)}</span><span class="br-muted">${esc(b.scope)}</span>${chevron}
      </button>`;
    }
    if (!s.loading && !s.error && !s.matches.length) html += '<p class="br-status">没有找到徽章，试试更短的名称。</p>';
  } else if (s.lookup) {
    const b = s.badge;
    if (b) {
      html += `<div class="br-result-hero"><div class="br-result-intro">
        <div class="br-result-category">${esc(b.categoryLabel)}</div><h2 class="br-result-title">${esc(b.title)}</h2>
        <div class="br-result-condition">${esc(b.condition)}</div></div>
        <div class="br-result-seal" aria-hidden="true"><img src="${esc(b.imageUrl)}" alt=""></div></div>`;
      if (b.entryRule) html += `<div class="br-result-rules"><span class="br-result-rule-label">入榜条件</span><span>${esc(b.entryRule)}</span>
        ${b.sampleRule ? `<span class="br-result-role-rule">${esc(b.sampleRule)}</span>` : ''}
        ${b.note ? `<span>${esc(b.note)}</span>` : ''}</div>`;
    }
    if (board) {
      html += `<div class="br-result-heading"><h3 class="br-result-heading-title">${board.holdersOnly ? '公开获得者' : '公开排名'}</h3><span class="br-muted">${board.total} 位玩家</span></div>`;
      if (board.total) html += `<div class="br-result-list ${board.holdersOnly ? 'br-result-holders' : ''} ${board.showRank ? 'br-result-ranked' : ''} ${b?.sampleLabel ? 'br-result-rates' : ''} ${board.countBars ? 'br-result-counts' : ''}">
        <div class="br-result-grid br-result-columns">${board.showRank ? '<span class="br-result-place">名次</span>' : ''}<span>玩家</span>
        ${b?.sampleLabel ? `<span class="br-result-stat">${esc(b.sampleLabel)}</span>` : ''}
        ${board.holdersOnly ? '' : `<span class="br-result-stat">${esc(board.valueLabel)}</span>`}</div>`;
      for (const row of board.rows) {
        const place = board.showRank ? `<span class="br-result-place ${row.earned ? 'br-ribbon-' + esc(row.rank) : ''}">${esc(row.rank || '—')}</span>` : '';
        const winner = row.earned && !board.holdersOnly;
        const earned = winner ? '<img class="br-result-earned" src="/assets/record-medal.svg" alt="已获章">' : '';
        const bar = row.barPercent == null ? '' : `<progress class="br-result-track" value="${esc(row.barPercent)}" max="100" aria-hidden="true"></progress>`;
        const sample = row.sampleGames == null ? '—' : `${esc(row.sampleGames)}<small class="br-result-unit">场</small>`;
        html += `<div class="br-result-grid br-result-row ${winner ? 'br-result-winner' : ''}">${place}<div class="br-player">${avatar(row)}
          <span class="br-name">${esc(row.nickname)}</span>${earned}</div>
          ${b?.sampleLabel ? `<span class="br-result-stat br-result-sample">${sample}</span>` : ''}
          ${board.holdersOnly ? '' : `<div class="br-result-metric">${bar}<span class="br-result-value">${esc(row.value)}<small class="br-result-unit">${esc(row.unit)}</small></span></div>`}</div>`;
      }
      if (board.total) html += '</div>';
      if (!board.total) html += `<p class="br-status">${board.holdersOnly ? '暂无公开获得者' : '暂无符合条件的公开玩家'}</p>`;
      if (board.nextOffset !== null && !s.error) html += `<button class="br-more" data-action="brMore"${s.loading ? ' disabled' : ''}>${s.loading ? '加载中…' : '查看更多玩家'}</button>`;
    }
  } else if (!s.player) {
    const choices = s.choices.map(choice => {
      const selected = choice.kind === kind;
      return `<button type="button" class="br-choice${selected ? ' selected' : ''}" data-action="brSelect" data-kind="${esc(choice.kind)}" aria-pressed="${selected}">
        <img class="br-choice-icon" src="${esc(choice.icon)}" alt="">${esc(choice.title)}</button>`;
    });
    html += `<div class="br-choices" role="group" aria-label="切换徽章榜">${choices.join('')}</div>`;
    if (board) {
      const [leader] = board.rows;
      if (leader) {
        const hero = `<span class="br-hero-art" aria-hidden="true">
          <img class="br-dial" src="/pages/badges/assets/rank-dial.svg" alt=""><img class="br-crest" src="${esc(s.leaderArt)}" alt=""></span>
          <span class="br-hero-copy"><span class="br-kicker"><img src="/assets/monthly-crown.svg" alt="">${esc(s.leaderTitle)}</span>
          ${board.soloLeader ? `<span class="br-hero-player">${avatar(leader)}<span class="br-hero-name">${esc(leader.nickname)}</span>${chevron}</span>`
            : '<span class="br-hero-name">并列第一</span>'}
          <span class="br-hero-count">${esc(leader.count)}<small class="br-hero-unit">枚徽章</small></span></span>`;
        html += board.soloLeader
          ? `<button class="br-hero" data-action="brPlayer" data-id="${esc(leader.publicId)}">${hero}</button>`
          : `<div class="br-hero">${hero}</div>`;
        html += `<div class="br-list-heading">${board.total > 1 ? '<h2 class="br-list-title">玩家排名</h2>' : ''}<span class="br-list-total">${esc(board.total)} 位玩家上榜</span></div>`;
        for (const p of board.rows) {
          if (board.soloLeader && p === leader) continue;
          html += `<button class="br-row" data-action="brPlayer" data-id="${esc(p.publicId)}">
            <span class="br-place">${esc(String(p.rank).padStart(2, '0'))}</span>
            <span class="br-player">${avatar(p)}<span class="br-name">${esc(p.nickname)}</span></span>
            <span class="br-number">${esc(p.count)} <small>枚</small></span>${chevron}</button>`;
        }
      } else {
        html += `<div class="br-status">暂无玩家持有${esc(label)}</div>`;
      }
      if (board.nextOffset !== null && !s.error)
        html += `<button class="br-more" data-action="brMore"${s.loading ? ' disabled' : ''}>${s.loading ? '加载中…' : '查看更多玩家'}</button>`;
      if (board.me) {
        const me = board.me;
        const result = me.rank ? `第 <b class="br-me-rank">${esc(me.rank)}</b> 名 · ${esc(me.count)} 枚` : '暂未上榜';
        html += `<div class="br-mine-dock"><button class="br-mine" data-action="brPlayer" data-id="self">${avatar(me)}
          <span class="br-me-name">我的排名<span class="br-muted">${esc(me.nickname)}</span></span>
          <span class="br-me-result">${result}</span>${chevron}</button></div>`;
      }
    }
  } else if (detail) {
    const p = detail.player;
    html +=
      '<div class="br-person">' +
      avatar(p) +
      '<div><h2 class="br-person-name">' +
      esc(p.nickname) +
      '</h2><div class="br-muted">' +
      (p.rank ? "第 " + p.rank + " 名 · " : "") +
      s.countLabel + " " +
      p.count +
      " 枚" +
      label +
      "</div></div></div>";
    if (detail.isSelf)
      html +=
        '<button class="br-privacy" role="switch" aria-checked="' +
        detail.visible +
        '" data-action="brToggle"' +
        (s.saving ? " disabled" : "") +
        "><span>公开我的" +
        label +
        '明细<br><span class="br-muted">关闭后，他人仍可看到名次和数量</span></span><i class="br-switch" aria-hidden="true"></i></button>';
    if (!detail.isSelf && !detail.visible)
      html += '<div class="br-status">该玩家已隐藏徽章明细</div>';
    else if (!p.count)
      html += '<div class="br-status">当前未持有' + label + "</div>";
    else
      html +=
        '<div class="br-grid">' +
        detail.badges
          .map(
            (b) =>
              '<button type="button" class="br-tile" aria-haspopup="dialog" data-action="brOpenBadge" data-id="' + esc(b.id) + '"><img style="' + esc(b.artStyle) + '" src="' +
              esc(b.imageUrl) +
              '" alt=""><div>' +
              esc(b.title) +
              '</div><div class="br-muted">' +
              esc(b.periodLabel || (b.permanent ? "永久徽章" : "月度徽章")) +
              "</div></button>",
          )
          .join("") +
        "</div>";
  }
  if (s.loading && !board)
    html += '<div class="br-status" role="status">正在读取…</div>';
  if (s.error)
    html +=
      '<div class="br-status" role="alert">' +
      esc(s.error) +
      '<button class="br-more" data-action="brReload">重新加载</button></div>';
  return html + "</section>" + (s.selectedBadge ? renderDetail(s.selectedBadge) : "");
};
