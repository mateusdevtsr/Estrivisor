'use strict';
const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const path = require('path');
const E = require('../app/tela/modulos/emojis');
test('lista: sem repetidos, todos com palavras para a busca', () => {
  assert.strictEqual(new Set(E.TODOS.map((x) => x.e)).size, E.TODOS.length, E.TODOS.map((x) => x.e).filter((e, i, l) => l.indexOf(e) !== i).join(' '));
  for (const x of E.TODOS) { assert.ok(x.n.length > 1, x.e); assert.ok(E.soEmojis(x.e), x.e); }
});
test('busca em português, com ou sem acento', () => {
  assert.ok(E.buscar('coracao').length >= 8); assert.strictEqual(E.buscar('natal')[0].e, '🎄'); assert.deepStrictEqual(E.buscar('coração azul').map((x) => x.e), ['💙']);
  assert.deepStrictEqual(E.buscar('  '), []); assert.deepStrictEqual(E.buscar('xyzxyz'), []);
});
test('recentes: o último vem primeiro, sem repetir e sem lixo', () => {
  assert.deepStrictEqual(E.recentes(['😀', '<img>', '🔥'], '🔥'), ['🔥', '😀']); assert.deepStrictEqual(E.recentes('x', 'nada'), []);
});
test('só emoji aparece grande; com texto ou número, não', () => {
  for (const t of ['😂', '😂😂😂', ' 🇧🇷 ', '❤️‍🔥', '👍🏽']) assert.ok(E.soEmojis(t), t);
  for (const t of ['😂😂😂😂', 'oi 😂', '123', '', '#', null]) assert.ok(!E.soEmojis(t), String(t));
});
test('o módulo vai para o app e para o celular', () => {
  const ler = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const h = ler('app/tela/index.html'); assert.ok(h.indexOf('modulos/emojis.js') > 0 && h.indexOf('modulos/emojis.js') < h.indexOf('estrivisor-app.js')); assert.ok(ler('celular/montar-www.js').includes("'emojis'"));
});
