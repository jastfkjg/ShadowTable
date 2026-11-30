const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '../miniprogram');
const { present } = require('../miniprogram/dialog');

function component() {
  let spec;
  const tabBar = { data: {}, setData(patch) { Object.assign(this.data, patch); } };
  vm.runInNewContext(fs.readFileSync(path.join(root,'components/app-dialog/app-dialog.js'),'utf8'), {
    require: () => ({ present }), Component: value => spec = value,
    getCurrentPages: () => [{ getTabBar: () => tabBar }],
  });
  const host = { ...spec.methods, data: structuredClone(spec.data), setData(patch,callback) { Object.assign(this.data,patch); callback?.(); } };
  spec.lifetimes.attached.call(host);
  return { host, spec, tabBar, tap: () => ({ currentTarget: { dataset: { id:host.data.dialog.id } } }) };
}

test('弹窗排队，旧按钮事件不会误确认下一项，每项只回调一次', async () => {
  const {host,tabBar,tap}=component(), results=[];
  const first=host.show({title:'移除记录？',success:r=>results.push(r.confirm)});
  const oldTap=tap();
  const second=host.show({title:'解散房间？',danger:true,success:r=>results.push(r.confirm)});
  assert.equal(host.data.dialog.title,'移除记录？');
  assert.equal(tabBar.data.dialogVisible,true);
  host.confirm(oldTap);
  assert.equal((await first).confirm,true);
  assert.equal(host.data.dialog.title,'解散房间？');
  assert.equal(host.data.dialog.danger,true);
  host.confirm(oldTap);
  assert.equal(host.data.dialog.title,'解散房间？');
  host.cancel(tap());
  assert.equal((await second).cancel,true);
  assert.deepEqual(results,[true,false]);
  assert.equal(host.data.dialog,null);
  assert.equal(tabBar.data.dialogVisible,false);
});

test('切到后台或卸载时取消当前和排队弹窗，恢复底部导航', async () => {
  for(const lifecycle of ['hide','detached']) {
    const {host,spec,tabBar}=component();
    const promises=[host.show({title:'尚未确认'}),host.show({title:'排队中'})];
    (lifecycle==='hide'?spec.pageLifetimes.hide:spec.lifetimes.detached).call(host);
    assert.ok((await Promise.all(promises)).every(r=>r.cancel&&!r.confirm));
    assert.equal(host.data.dialog,null);
    assert.equal(tabBar.data.dialogVisible,false);
    assert.equal((await host.show({title:'晚到的弹窗'})).cancel,true);
    assert.equal(host.data.dialog,null);
  }
});

test('查看活动徽章后的迟到按钮不会修改下一项弹窗动作', async () => {
  const {host,tap}=component();
  const first=host.show({title:'活动徽章',variant:'badge-awards',awards:{badges:[]}}),old=tap();
  host.confirm(old);await first;
  const second=host.show({title:'普通提示'});
  host.viewAwardCollection(old);host.confirm(tap());
  assert.equal((await second).action,undefined);
  const next=host.show({title:'活动徽章',variant:'badge-awards',awards:{badges:[]}});
  host.viewAwardCollection(tap());assert.equal((await next).action,'badges');
});

test('开启说明单独显示，关闭后保留密码，查看说明不会提交或取消', async () => {
  const { host, tap } = component();
  const first = host.show({ variant: 'room-password', title: '开启徽章获取' });
  assert.equal(host.data.passwordHelpOpen, false);
  host.passwordInput({ detail: { value: 'test-password' } });
  host.openPasswordHelp();
  host.confirm(tap());
  host.cancel(tap());
  assert.equal(host.data.dialog.variant, 'room-password');
  assert.equal(host.data.passwordHelpOpen, true);
  host.closePasswordHelp();
  assert.equal(host.data.passwordHelpOpen, false);
  host.confirm(tap());
  assert.equal((await first).password, 'test-password');
  const next = host.show({ variant: 'room-password', title: '开启本局计分' });
  assert.equal(host.data.passwordHelpOpen, false);
  host.cancel(tap());
  assert.equal((await next).cancel, true);
});

test('验密失败后可查看开启说明，关闭说明返回原错误提示', async () => {
  const { host, tap } = component();
  const message = '房间设置密码错误，请重新输入';
  const result = host.show({ variant: 'room-password-error', title: '开启失败', content: message, showCancel: false });
  host.openPasswordHelp();
  assert.equal(host.data.passwordHelpOpen, true);
  host.confirm(tap());
  host.closePasswordHelp();
  assert.equal(host.data.passwordHelpOpen, false);
  assert.equal(host.data.dialog.content, message);
  assert.equal(host.data.dialog.confirmText, '知道了');
  host.confirm(tap());
  assert.equal((await result).confirm, true);
});

test('长内容按可用空间滚动，过期的测量不覆盖新弹窗', async () => {
  const {host,tap}=component(),callbacks=[];
  host.createSelectorQuery=()=>{const q={select(){return q},boundingClientRect(){return q},exec(cb){callbacks.push(cb)}};return q;};
  const first=host.show({title:'很长的说明',content:'内容'});
  callbacks.shift()([{height:600},{height:30},null,{height:48},{height:1200}]);
  assert.equal(host.data.bodyHeight,362);
  host.measureBody();
  const stale=callbacks.shift();
  host.confirm(tap());await first;
  const next=host.show({title:'下一项',content:'短说明'});
  stale([{height:600},{height:30},null,{height:48},{height:1000}]);
  assert.equal(host.data.bodyHeight,0);
  callbacks.shift()([{height:600},{height:30},null,{height:48},{height:26}]);
  assert.equal(host.data.bodyHeight,26);
  host.cancel(tap());await next;
});

test('共享入口只寻找当前页，缺少宿主时安全取消，不调用原生白色弹窗', async () => {
  let pages=[],nativeCalls=0,received;
  const module={exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(root,'dialog.js'),'utf8'),{module,getCurrentPages:()=>pages,wx:{showModal(){nativeCalls++}}});
  const options={title:'确认',success:r=>received=r};
  await module.exports.show(options);
  assert.equal(received.cancel,true);
  pages=[{selectComponent(){throw Error('不应访问上一页')}},{selectComponent:id=>{assert.equal(id,'#app-dialog');return {show:o=>{received=o;return Promise.resolve({confirm:true})}}}}];
  assert.equal((await module.exports.show(options)).confirm,true);
  assert.equal(received,options);
  assert.equal(nativeCalls,0);
});

test('收卡弹窗正文与提示分离，无正文不提升提示；长原因按完整图标标题行测量', async () => {
  assert.equal(present({ content: '普通说明' }).variant, undefined);
  const plain = present({ variant: 'avoidance-grant', content: '使用提示' });
  assert.equal(plain.lead, ''); assert.equal(plain.content, '使用提示');
  const { host, tap } = component(), selectors = [];
  host.createSelectorQuery = () => {
    const q = { select(s) { selectors.push(s); return q; }, boundingClientRect() { return q; }, exec(cb) { cb([{height:600},{height:42},{height:49},{height:50},{height:1200}]); } };
    return q;
  };
  const job = host.show({ variant: 'avoidance-grant', title: '收到回避卡', lead: '很长的发放原因'.repeat(20), content: '使用提示' });
  assert.equal(selectors[1], '.app-dialog-grant-header');
  assert.equal(host.data.bodyHeight, 277);
  assert.equal(host.data.dialog.lead, '很长的发放原因'.repeat(20));
  host.confirm(tap()); await job;
});

test('所有小程序路由都包含共享宿主，业务代码不再使用原生弹窗', () => {
  const app=JSON.parse(fs.readFileSync(path.join(root,'app.json'),'utf8'));
  assert.equal(app.usingComponents['app-dialog'],'/components/app-dialog/app-dialog');
  const routes=[...app.pages,...app.subPackages.flatMap(g=>g.pages.map(p=>g.root+'/'+p))];
  const template = file => fs.readFileSync(file, 'utf8').replace(/<include src="([^"]+)"\s*\/>/g,
    (_, name) => template(path.resolve(path.dirname(file), name)));
  for(const route of routes) assert.match(template(path.join(root,route+'.wxml')),/<app-dialog id="app-dialog"\s*\/>/,route);
  for(const file of fs.readdirSync(root,{recursive:true}).filter(f=>f.endsWith('.js'))) assert.doesNotMatch(fs.readFileSync(path.join(root,file),'utf8'),/wx\.(showModal|showActionSheet)\s*\(/,file);
  assert.equal(present({showCancel:false}).confirmText,'知道了');
  assert.equal(present({danger:true}).danger,true);
});

test('趣味称号卡按主题区测量正文，右上角关闭后释放宿主', async () => {
  const {host,tap}=component(),selectors=[];
  host.createSelectorQuery=()=>{const q={select(s){selectors.push(s);return q},boundingClientRect(){return q},exec(cb){cb([{height:600},{height:218},{height:1000}])}};return q};
  const tile=require('../miniprogram/fun-copy').records({cards:[{id:'knights:survival',metrics:[{id:'survival_knifed',mode:'knights',value:4,count:4,byRole:[]}]}]}).tiles[0];
  const job=host.show(require('../miniprogram/fun-copy').recordInfo(tile));
  assert.equal(host.data.dialog.variant,'fun-record'); assert.equal(host.data.dialog.contextValue,'4 次');
  assert.equal(selectors[1],'.fun-info-hero'); assert.equal(host.data.bodyHeight,334);
  host.cancel(tap()); assert.equal((await job).cancel,true); assert.equal(host.data.dialog,null);
});

test('玩家徽章页仅为可见徽章打开只读详情，关闭后保留原收藏', () => {
  const badges = require('../miniprogram/badges');
  let page;
  vm.runInNewContext(fs.readFileSync(path.join(root, 'pages/badges/player.js'), 'utf8'), {
    require: name => name === '../../badges' ? badges : name === './detail-layout' ? require('../miniprogram/pages/badges/detail-layout') : {},
    Page: definition => { page = definition; },
  });
  page.setData = (patch, callback) => { Object.assign(page.data, patch); callback?.(); };
  const ids = ['assassin_hit', 'october_2026_book'];
  const collection = badges.presentPlayerCollection({ player: { name: '大V' }, badges: ids.map(id => ({ id })) });
  page.data.collection = collection;
  for (const id of ids) {
    page.showBadgeDetail({ currentTarget: { dataset: { id } } });
    const expected = badges.catalogue.find(b => b.id === id);
    assert.equal(page.data.selectedBadge.title, expected.title);
    assert.equal(page.data.selectedBadge.detailCondition, badges.badgeCriteria(expected).detailCondition);
    page.closeBadgeDetail();
    assert.equal(page.data.selectedBadge, null);
    assert.equal(page.data.collection, collection);
  }
  page.showBadgeDetail({ currentTarget: { dataset: { id: 'points' } } });
  assert.equal(page.data.selectedBadge, null);
});
