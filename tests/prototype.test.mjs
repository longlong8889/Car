import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const source = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];

// Run the original inline script against a minimal controlled DOM double.
// No real account, payment, network or device APIs are accessed.
function loadPrototype() {
  const elements = new Map();
  const handlers = new Map();
  const createElement = () => ({
    innerHTML: '', textContent: '', style: {}, dataset: {},
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener() {}, querySelector: () => createElement(), querySelectorAll: () => []
  });
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, createElement());
      return elements.get(id);
    },
    querySelectorAll: () => [],
    addEventListener(type, handler) { handlers.set(type, handler); }
  };
  const context = vm.createContext({ document, window: {}, setTimeout: () => 0, clearTimeout() {} });
  new vm.Script(source, { filename: 'index.html:inline' }).runInContext(context);
  return {
    read: expression => vm.runInContext(expression, context),
    markup: id => document.getElementById(id).innerHTML,
    click(action, data = {}) {
      handlers.get('click')({ target: { closest: () => ({ dataset: { action, ...data } }) } });
    }
  };
}

test('三端角色切换与主导航可以渲染', () => {
  const app = loadPrototype();
  assert.match(app.markup('bottomNav'), /首页.*账户.*我的/s);
  app.click('switch-role', { role: 'staff' });
  assert.match(app.markup('bottomNav'), /工作台.*会员.*开单.*我的/s);
  app.click('switch-role', { role: 'admin' });
  assert.match(app.markup('bottomNav'), /概览.*账务.*收费.*权限/s);
});

test('选择不同车辆不改共享余额', () => {
  const app = loadPrototype();
  const balance = app.read('state.member.balance');
  app.click('select-vehicle', { index: '1' });
  assert.equal(app.read('state.member.activeVehicle'), 1);
  assert.equal(app.read('state.member.balance'), balance);
  assert.match(app.markup('viewport'), /DEMO-A02/);
});

test('演示购买次数套餐，余额不变并增加次数', () => {
  const app = loadPrototype();
  const before = app.read('state.member.washTimes');
  const balance = app.read('state.member.balance');
  app.click('open-recharge');
  app.click('select-plan', { id: 'wash10' });
  app.click('complete-recharge');
  assert.equal(app.read('state.member.washTimes'), before + 10);
  assert.equal(app.read('state.member.balance'), balance);
  assert.equal(app.read('state.transactions[0].type'), '充值');
});

test('演示储值充值包含赠送金额', () => {
  const app = loadPrototype();
  const before = app.read('state.member.balance');
  app.click('open-recharge');
  app.click('recharge-type', { type: 'balance' });
  app.click('select-plan', { id: 'save1000' });
  app.click('complete-recharge');
  assert.equal(app.read('state.member.balance'), before + 1100);
});

test('店员开单仅新增待确认工单，未扣余额', () => {
  const app = loadPrototype();
  const before = app.read('state.member.balance');
  const orders = app.read('state.orders.length');
  app.click('switch-role', { role: 'staff' });
  app.click('go-billing');
  app.click('send-order');
  assert.equal(app.read('state.orders.length'), orders + 1);
  assert.equal(app.read('state.orders[0].status'), '待确认');
  assert.equal(app.read('state.member.balance'), before);
});

test('原始合成待确认工单正常余额确认后同步流水', () => {
  const app = loadPrototype();
  const before = app.read('state.member.balance');
  const amount = app.read('state.orders[0].amount');
  const id = app.read('state.orders[0].id');
  app.click('confirm-payment', { id, method: 'balance' });
  assert.equal(app.read('state.orders[0].status'), '已完成');
  assert.equal(app.read('state.member.balance'), before - amount);
  assert.equal(app.read('state.transactions[0].amount'), -amount);
});
