FROM node:24-bookworm-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 DB_PATH=/data/shadowtable.sqlite
WORKDIR /app
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --chown=node:node server ./server
COPY --chown=node:node miniprogram/builtin-avatars.js ./miniprogram/builtin-avatars.js
COPY --chown=node:node miniprogram/avatar-library.js ./miniprogram/avatar-library.js
COPY --chown=node:node miniprogram/fun-copy.js ./miniprogram/fun-copy.js
COPY --chown=node:node miniprogram/fun-records.wxss ./miniprogram/fun-records.wxss
COPY --chown=node:node miniprogram/components/app-dialog/fun.wxss ./miniprogram/components/app-dialog/fun.wxss
COPY --chown=node:node miniprogram/badges.js ./miniprogram/badges.js
COPY --chown=node:node miniprogram/badge-awards.js miniprogram/badge-awards.wxss ./miniprogram/
COPY --chown=node:node miniprogram/board-detail.js ./miniprogram/board-detail.js
COPY --chown=node:node miniprogram/avoidance.js miniprogram/avoidance.wxss miniprogram/role-portraits.js ./miniprogram/
COPY --chown=node:node miniprogram/pages/badges/badges.wxss ./miniprogram/pages/badges/badges.wxss
COPY --chown=node:node miniprogram/pages/leaderboard/picker.js miniprogram/pages/leaderboard/picker.wxss ./miniprogram/pages/leaderboard/
COPY --chown=node:node miniprogram/pages/monthly/roster.wxss ./miniprogram/pages/monthly/
COPY --chown=node:node miniprogram/pages/badges/rank-controller.js miniprogram/pages/badges/ranks.wxss miniprogram/pages/badges/player.wxss ./miniprogram/pages/badges/
COPY --chown=node:node miniprogram/pages/badges/assets/rank-dial.svg ./miniprogram/pages/badges/assets/
COPY --chown=node:node miniprogram/pages/data-management/presentation.js miniprogram/pages/data-management/layout.wxss ./miniprogram/pages/data-management/
COPY --chown=node:node miniprogram/honors.js miniprogram/honors.wxss ./miniprogram/
COPY --chown=node:node miniprogram/match-story.wxss ./miniprogram/
COPY --chown=node:node miniprogram/result-registration.js miniprogram/leaderboard-presentation.js miniprogram/public-history.js ./miniprogram/
COPY --chown=node:node miniprogram/quest-team-sizes.js miniprogram/queen-night.js ./miniprogram/
COPY --chown=node:node miniprogram/pages/table/quest-track.wxss miniprogram/pages/table/player-action.wxss miniprogram/pages/table/vote-result.wxss ./miniprogram/pages/table/
COPY --chown=node:node miniprogram/room-swipe.js miniprogram/monthly-report.js miniprogram/monthly-report-card.js miniprogram/poster-canvas.js ./miniprogram/
COPY --chown=node:node miniprogram/room-list.js miniprogram/room-list.wxss miniprogram/room-menu.wxss ./miniprogram/
COPY --chown=node:node miniprogram/room-sheet-presentation.js ./miniprogram/
COPY --chown=node:node miniprogram/pages/home/home.wxss miniprogram/pages/home/room-sheets.wxss ./miniprogram/pages/home/
COPY --chown=node:node miniprogram/pages/me/me.wxss ./miniprogram/pages/me/
COPY --chown=node:node miniprogram/personality-storage.js ./miniprogram/
COPY --chown=node:node miniprogram/pages/personality/quiz.json miniprogram/pages/personality/quiz-data.js miniprogram/pages/personality/scoring.js miniprogram/pages/personality/presentation.js miniprogram/pages/personality/flow.js miniprogram/pages/personality/poster.js miniprogram/pages/personality/personality.wxss ./miniprogram/pages/personality/
COPY --chown=node:node miniprogram/pages/personality/assets/miniprogram-qrcode.jpg ./miniprogram/pages/personality/assets/
COPY --chown=node:node miniprogram/room-confirmation.js miniprogram/room-confirmation.wxss ./miniprogram/
COPY --chown=node:node miniprogram/about.js miniprogram/about.wxss ./miniprogram/
COPY --chown=node:node miniprogram/assets/about-merlin.svg ./miniprogram/assets/
COPY --chown=node:node miniprogram/assets/faction-mask-evil.svg ./miniprogram/assets/
COPY --chown=node:node miniprogram/assets/badge-category-*.svg ./miniprogram/assets/
COPY --chown=node:node miniprogram/identity-vision.js miniprogram/identity-vision.wxss ./miniprogram/
COPY --chown=node:node miniprogram/assets/roles/*.png ./miniprogram/assets/roles/
COPY --chown=node:node miniprogram/assets/table-cards.svg ./miniprogram/assets/
COPY --chown=node:node miniprogram/assets/chevron-left.svg miniprogram/assets/record-calendar.svg miniprogram/assets/record-list.svg miniprogram/assets/record-coin.svg miniprogram/assets/record-cup.svg ./miniprogram/assets/
COPY --chown=node:node miniprogram/pages/share/assets/monthly-report-background.jpg ./miniprogram/pages/share/assets/
COPY --chown=node:node miniprogram/assets/identity-card-back.jpg miniprogram/assets/room-share-background.jpg ./miniprogram/assets/
COPY --chown=node:node miniprogram/assets/monthly-*.svg miniprogram/assets/board-search.svg miniprogram/assets/board-directory.svg ./miniprogram/assets/
COPY --chown=node:node miniprogram/assets/record-info.svg miniprogram/assets/record-heart.svg miniprogram/assets/record-sword.svg miniprogram/assets/assassination-dagger.svg miniprogram/assets/record-swords.svg miniprogram/assets/record-shield.svg miniprogram/assets/record-shield-good.svg miniprogram/assets/record-spark.svg miniprogram/assets/record-medal.svg miniprogram/assets/record-users.svg ./miniprogram/assets/
COPY --chown=node:node miniprogram/assets/home-table-blue.svg miniprogram/assets/home-refresh.svg miniprogram/assets/home-clock.svg miniprogram/assets/record-more.svg miniprogram/assets/room-menu-remove.svg miniprogram/assets/room-menu-leave.svg miniprogram/assets/room-menu-delete.svg ./miniprogram/assets/
COPY --chown=node:node miniprogram/assets/table-lock.svg miniprogram/assets/identity-hide-muted.svg miniprogram/assets/share-dark.svg miniprogram/assets/share.svg miniprogram/assets/share-save-dark.svg ./miniprogram/assets/
COPY --chown=node:node miniprogram/assets/home-*-outline.svg miniprogram/assets/home-create-blue.svg miniprogram/assets/home-join-gold.svg miniprogram/assets/home-help.svg miniprogram/assets/home-wordmark.png miniprogram/assets/home-subtitle.png miniprogram/assets/tab-*.png ./miniprogram/assets/
COPY --chown=node:node miniprogram/assets/room-invite.svg miniprogram/assets/room-config.svg miniprogram/assets/room-settings.svg miniprogram/assets/sheet-*.svg miniprogram/assets/edit.svg miniprogram/assets/process-eye.svg miniprogram/assets/process-vote.svg miniprogram/assets/lake-fairy.svg ./miniprogram/assets/
COPY --chown=node:node miniprogram/assets/badges ./miniprogram/assets/badges
COPY --chown=node:node miniprogram/pages/profile/assets/avatars ./miniprogram/pages/profile/assets/avatars
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 8787
CMD ["node", "server/index.js"]
