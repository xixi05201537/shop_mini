/**
 * 自定义 tabBar 的状态同步。
 * 每个 tab 页 onShow 都要调一次，否则切换后高亮不会更新。
 */

const TAB_INDEX = {
  '/pages/home/index': 0,
  '/pages/orders/index': 1,
  '/pages/selection/index': 2,
  '/pages/more/index': 3,
};

function sync(route, badges) {
  const pages = getCurrentPages();
  const current = pages[pages.length - 1];
  if (!current) return;
  const tabBar = typeof current.getTabBar === 'function' && current.getTabBar();
  if (!tabBar) return;
  const index = TAB_INDEX['/' + route] !== undefined ? TAB_INDEX['/' + route] : 0;
  tabBar.setState(index, badges);
}

/** 全局待办角标，登录后或下拉刷新时更新 */
let globalBadges = { orders: 0, selection: 0 };

function setBadges(badges) {
  if (badges && typeof badges.orders === 'number') globalBadges.orders = badges.orders;
  if (badges && typeof badges.selection === 'number') globalBadges.selection = badges.selection;
}

function getBadges() {
  return Object.assign({}, globalBadges);
}

module.exports = { sync, setBadges, getBadges, TAB_INDEX };
