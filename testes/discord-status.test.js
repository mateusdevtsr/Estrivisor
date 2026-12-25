const { test } = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const path = require('path');
const { montarCartao, BOTAO } = require('../app/principal/discord-status');
const app = fs.readFileSync(path.join(__dirname, '../app/tela/estrivisor-app.js'), 'utf8');
test('o cartão leva a arte, os textos e o botão do site', () => {
  const c = montarCartao({ details: 'Na call com a galera', state: 'Geral, 4 pessoas', inicio: 1000 });
  assert.strictEqual(c.largeImageKey, 'estrivisor'); assert.strictEqual(c.state, 'Geral, 4 pessoas'); assert.strictEqual(c.startTimestamp.getTime(), 1000);
  assert.strictEqual(c.buttons.length, 1); assert.ok(BOTAO.label.length <= 32); assert.match(BOTAO.url, /^https:\/\/estrivisor\.com\.br$/);
});
test('linha curta demais fica de fora, senão o Discord recusa o cartão', () => { const c = montarCartao({ details: 'Online agora', state: 'X', inicio: 1 }); assert.strictEqual(c.state, undefined); assert.strictEqual(montarCartao({ details: 'a'.repeat(300), state: '', inicio: 1 }).details.length, 120); });
test('quantas pessoas estão na call', () => {
  const f = new Function(app.match(/function linhaDaCall[^\n]*/)[0] + ';return linhaDaCall')();
  assert.strictEqual(f('Geral', 4), 'Geral, 4 pessoas'); assert.strictEqual(f('Geral', 1), 'Geral');
  assert.strictEqual(app.split('mudouGenteNaCall()').length, 4); // a função, quem entra e quem sai
});
