"use strict";
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const builtinAvatars = require("../../miniprogram/builtin-avatars");
const { avatarStyles } = require("../../miniprogram/avatar-library");
const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
const webTags = { view: "div", text: "span", image: "img", navigator: "button", "scroll-view": "div" };
function webStyles(content) {
  return content.toString()
    // Web loads the shared dependencies through its own asset links.
    .replace(/^@import[^\n]*\n/gm, "")
    .replace(/(^|[\s>+~,])(view|text|image|navigator|scroll-view)(?=[\s.:#\[>+~,{])/gm,
      (_, before, tag) => before + webTags[tag])
    .replace(/(-?\d*\.?\d+)rpx\b/g, (_, value) => Number(value) / 2 + "px");
}
const assets = {
  "/about.js": ["../../miniprogram/about.js", "text/javascript; charset=utf-8"],
  "/about.css": ["../../miniprogram/about.wxss", "text/css; charset=utf-8"],
  "/assets/about-merlin.svg": ["../../miniprogram/assets/about-merlin.svg", "image/svg+xml"],
  "/fun-info.css": ["../../miniprogram/components/app-dialog/fun.wxss", "text/css; charset=utf-8"],
  "/fun-records.css": ["../../miniprogram/fun-records.wxss", "text/css; charset=utf-8"],
  "/record-clearing.js": ["../../miniprogram/pages/data-management/presentation.js", "text/javascript; charset=utf-8"],
  "/record-clearing-layout.css": ["../../miniprogram/pages/data-management/layout.wxss", "text/css; charset=utf-8"],
  "/record-clearing.css": ["record-clearing.css", "text/css; charset=utf-8"],
  "/rank-picker.js": ["../../miniprogram/pages/leaderboard/picker.js", "text/javascript; charset=utf-8"],
  "/rank-picker.css": ["../../miniprogram/pages/leaderboard/picker.wxss", "text/css; charset=utf-8"],
  "/badge-ranks.js": ["../../miniprogram/pages/badges/rank-controller.js", "text/javascript; charset=utf-8"],
  "/badge-rank-view.js": ["badge-rank-view.js", "text/javascript; charset=utf-8"],
  "/pages/badges/assets/rank-dial.svg": ["../../miniprogram/pages/badges/assets/rank-dial.svg", "image/svg+xml"],
  "/player-badges.css": ["../../miniprogram/pages/badges/player.wxss", "text/css; charset=utf-8"],
  "/badge-ranks.css": ["../../miniprogram/pages/badges/ranks.wxss", "text/css; charset=utf-8"],
  "/badges.js": ["../../miniprogram/badges.js", "text/javascript; charset=utf-8"],
  "/badge-award-markup.js": ["badge-award-markup.js", "text/javascript; charset=utf-8"],
  "/badge-awards.js": ["../../miniprogram/badge-awards.js", "text/javascript; charset=utf-8"],
  "/badge-awards.css": ["../../miniprogram/badge-awards.wxss", "text/css; charset=utf-8"],
  "/badges.css": ["../../miniprogram/pages/badges/badges.wxss", "text/css; charset=utf-8"],
  "/match-story.css": ["../../miniprogram/match-story.wxss", "text/css; charset=utf-8"],
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/queen-night.js": ["../../miniprogram/queen-night.js", "text/javascript; charset=utf-8"],
  "/identity-vision.js": ["../../miniprogram/identity-vision.js", "text/javascript; charset=utf-8"],
  "/role-portraits.js": ["../../miniprogram/role-portraits.js", "text/javascript; charset=utf-8"],
  "/room-sheets.js": ["../../miniprogram/room-sheet-presentation.js", "text/javascript; charset=utf-8"],
  "/home.css": ["../../miniprogram/pages/home/home.wxss", "text/css; charset=utf-8"],
  "/room-sheets.css": ["../../miniprogram/pages/home/room-sheets.wxss", "text/css; charset=utf-8"],
  "/me.css": ["../../miniprogram/pages/me/me.wxss", "text/css; charset=utf-8"],
  "/app-shell.css": ["app-shell.css", "text/css; charset=utf-8"],
  "/identity-vision.css": ["../../miniprogram/identity-vision.wxss", "text/css; charset=utf-8"],
  "/avoidance.js": ["../../miniprogram/avoidance.js", "text/javascript; charset=utf-8"],
  "/avoidance.css": ["../../miniprogram/avoidance.wxss", "text/css; charset=utf-8"],
  "/assets/chevron-left.svg": ["../../miniprogram/assets/chevron-left.svg", "image/svg+xml"],
  "/assets/table-cards.svg": ["../../miniprogram/assets/table-cards.svg", "image/svg+xml"],
  "/board-detail.js": ["../../miniprogram/board-detail.js", "text/javascript; charset=utf-8"],
  "/board-detail.css": ["board-detail.css", "text/css; charset=utf-8"],
  "/assets/board-search.svg": ["../../miniprogram/assets/board-search.svg", "image/svg+xml"],
  "/assets/board-directory.svg": ["../../miniprogram/assets/board-directory.svg", "image/svg+xml"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
  "/icon.svg": ["icon.svg", "image/svg+xml"],
  "/builtin-avatars.js": [null, "text/javascript; charset=utf-8"],
  "/public-history.js": ["../../miniprogram/public-history.js", "text/javascript; charset=utf-8"],
  "/quest-team-sizes.js": ["../../miniprogram/quest-team-sizes.js", "text/javascript; charset=utf-8"],
  "/player-action.css": ["../../miniprogram/pages/table/player-action.wxss", "text/css; charset=utf-8"],
  "/quest-track.css": ["../../miniprogram/pages/table/quest-track.wxss", "text/css; charset=utf-8"],
  "/vote-result.css": ["../../miniprogram/pages/table/vote-result.wxss", "text/css; charset=utf-8"],
  "/room-swipe.js": ["../../miniprogram/room-swipe.js", "text/javascript; charset=utf-8"],
  "/room-list.js": ["../../miniprogram/room-list.js", "text/javascript; charset=utf-8"],
  "/room-confirmation.js": ["../../miniprogram/room-confirmation.js", "text/javascript; charset=utf-8"],
  "/room-confirmation.css": ["../../miniprogram/room-confirmation.wxss", "text/css; charset=utf-8"],
  "/room-list.css": ["../../miniprogram/room-list.wxss", "text/css; charset=utf-8"],
  "/room-menu.css": ["../../miniprogram/room-menu.wxss", "text/css; charset=utf-8"],
  "/honors.js": ["../../miniprogram/honors.js", "text/javascript; charset=utf-8"],
  "/honors.css": ["../../miniprogram/honors.wxss", "text/css; charset=utf-8"],
  "/fun-copy.js": ["../../miniprogram/fun-copy.js", "text/javascript; charset=utf-8"],
  "/result-registration.js": ["../../miniprogram/result-registration.js", "text/javascript; charset=utf-8"],
  "/leaderboard-presentation.js": ["../../miniprogram/leaderboard-presentation.js", "text/javascript; charset=utf-8"],
  "/leaderboard.css": ["leaderboard.css", "text/css; charset=utf-8"],
  "/monthly-report.js": ["../../miniprogram/monthly-report.js", "text/javascript; charset=utf-8"],
  "/monthly-report-card.js": ["../../miniprogram/monthly-report-card.js", "text/javascript; charset=utf-8"],
  "/poster-canvas.js": ["../../miniprogram/poster-canvas.js", "text/javascript; charset=utf-8"],
  "/monthly-roster.css": ["../../miniprogram/pages/monthly/roster.wxss", "text/css; charset=utf-8"],
  "/monthly.css": ["monthly.css", "text/css; charset=utf-8"],
  "/personality": ["personality.html", "text/html; charset=utf-8"],
  "/personality/web.js": ["personality.js", "text/javascript; charset=utf-8"],
  "/personality/web.css": ["personality.css", "text/css; charset=utf-8"],
  "/assets/identity-card-back.jpg": ["../../miniprogram/assets/identity-card-back.jpg", "image/jpeg"],
  "/assets/identity-card-back.webp": ["../../miniprogram/assets/identity-card-back.jpg", "image/jpeg"],
  "/personality/layout.css": ["../../miniprogram/pages/personality/personality.wxss", "text/css; charset=utf-8"],
  "/personality/quiz.js": ["../../miniprogram/pages/personality/quiz.json", "text/javascript; charset=utf-8"],
  "/personality/scoring.js": ["../../miniprogram/pages/personality/scoring.js", "text/javascript; charset=utf-8"],
  "/personality/presentation.js": ["../../miniprogram/pages/personality/presentation.js", "text/javascript; charset=utf-8"],
  "/personality/flow.js": ["../../miniprogram/pages/personality/flow.js", "text/javascript; charset=utf-8"],
  "/personality/storage.js": ["../../miniprogram/personality-storage.js", "text/javascript; charset=utf-8"],
  "/personality/poster.js": ["../../miniprogram/pages/personality/poster.js", "text/javascript; charset=utf-8"],
  "/pages/personality/assets/miniprogram-qrcode.jpg": ["../../miniprogram/pages/personality/assets/miniprogram-qrcode.jpg", "image/jpeg"],
  "/assets/room-share-background.jpg": ["../../miniprogram/assets/room-share-background.jpg", "image/jpeg"],
  "/assets/monthly-report-background.jpg": ["../../miniprogram/pages/share/assets/monthly-report-background.jpg", "image/jpeg"],
};
for (const name of ["crown", "sword", "moon", "shield", "star", "laurel-1", "laurel-2", "laurel-3"])
  assets["/assets/monthly-" + name + ".svg"] = ["../../miniprogram/assets/monthly-" + name + ".svg", "image/svg+xml"];
for (const name of ["faction-mask-evil", "home-table-blue", "home-refresh", "home-clock", "table-lock", "identity-hide-muted", "record-more", "share-dark", "share", "share-save-dark", "room-menu-remove", "room-menu-leave", "room-menu-delete"])
  assets["/assets/" + name + ".svg"] = ["../../miniprogram/assets/" + name + ".svg", "image/svg+xml"];
for (const name of ["home-create-outline", "home-join-outline", "home-create-blue", "home-join-gold", "home-help", "room-invite", "room-config", "room-settings", "sheet-book", "sheet-user", "sheet-shield", "sheet-flask", "sheet-copy", "edit", "process-vote", "process-eye", "lake-fairy", "assassination-dagger"])
  assets["/assets/" + name + ".svg"] = ["../../miniprogram/assets/" + name + ".svg", "image/svg+xml"];
for (const name of ["home-wordmark", "home-subtitle", "tab-table", "tab-table-active", "tab-me", "tab-me-active"])
  assets["/assets/" + name + ".png"] = ["../../miniprogram/assets/" + name + ".png", "image/png"];
for (const avatar of builtinAvatars)
  assets[avatar.path] = ["../../miniprogram" + avatar.path, "image/jpeg"];
for (const role of require("../../miniprogram/role-portraits").assetNames)
  assets["/assets/roles/" + role + ".png"] = ["../../miniprogram/assets/roles/" + role + ".png", "image/png"];
for (const name of ['grid', 'mask'])
  assets['/assets/badge-category-' + name + '.svg'] = ['../../miniprogram/assets/badge-category-' + name + '.svg', 'image/svg+xml'];
const { catalogue, usesServerArt, rankedBadge, versionedArtPath } = require('../../miniprogram/badges');
const serverBadgeArt = new Set();
for (const badge of catalogue) {
  if (usesServerArt(badge)) serverBadgeArt.add(badge.imageUrl);
  else assets[badge.imageUrl] = ['../../miniprogram' + badge.imageUrl, 'image/png'];
  if (badge.metric === 'podium') for (const rank of [2, 3]) serverBadgeArt.add(rankedBadge(badge, rank).imageUrl);
  if (badge.largeImageUrl) serverBadgeArt.add(badge.largeImageUrl);
}
for (const url of serverBadgeArt)
  assets[url] = ['assets/' + url.split('/').pop(), 'image/png'];
const cardArt = new Set();
for (const role of require("../engine").roleIds) {
  for (const variant of ["a", "b"]) {
    const filename = role + "-" + variant + ".jpg";
    const url = "/assets/role-cards/" + filename;
    cardArt.add(url);
    assets[url] = ["assets/role-cards/" + filename, "image/jpeg"];
  }
}
for (const name of ['cup','info','heart','sword','swords','shield','shield-good','spark','medal','users','calendar','list','coin'])
  assets['/assets/record-' + name + '.svg'] = ['../../miniprogram/assets/record-' + name + '.svg', 'image/svg+xml'];
// Public, self-contained player web app. Same-origin with /api/ so no CORS.
function serve(req, res, path) {
  const asset = Object.hasOwn(assets, path) ? assets[path] : null;
  if (!asset || req.method !== "GET") return false;
  // Read before committing headers so a missing asset can return a normal 500.
  let content = asset[0] === null
    ? "window.shadowtableBuiltinAvatars = " + JSON.stringify(builtinAvatars) + ";window.shadowtableAvatarStyles = " + JSON.stringify(avatarStyles) + ";"
    : readFileSync(join(__dirname, asset[0]));
  if (["/home.css", "/room-sheets.css", "/me.css", "/personality/layout.css", "/player-badges.css", "/badge-ranks.css"].includes(path)) content = webStyles(content);
  if (path === "/personality/quiz.js") content = "window.shadowtablePersonalityQuiz = " + content.toString() + ";";
  if (path === "/avoidance.css") content = content.toString().replace(/(^|[\s>+~,])(view|text|image)(?=[\s.:#\[>+~,{])/gm, (_, before, tag) => before + webTags[tag]);
  res.setHeader("Content-Type", asset[1]);
  res.setHeader("Content-Security-Policy", CSP);
  res.setHeader("X-Frame-Options", "DENY");
  const versionedBadge = serverBadgeArt.has(path) && req.url === versionedArtPath(path);
  const cacheControl = versionedBadge ? "public, max-age=31536000, immutable"
    : cardArt.has(path) ? "public, max-age=86400" : "no-store";
  res.setHeader("Cache-Control", cacheControl);
  res.writeHead(200);
  res.end(content);
  return true;
}
// Mini-program-only deployments also need catalogue artwork hosted by the server.
const serveGameArt = (req, res, path) => (serverBadgeArt.has(path) || cardArt.has(path)) && serve(req, res, path);
module.exports = { serve, serveGameArt };
