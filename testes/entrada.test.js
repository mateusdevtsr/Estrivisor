'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const E = require('../app/tela/modulos/entrada');
const ler = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('a sala enche de 2 em 2 letras do código, com ou sem traço', () => {
  assert.deepStrictEqual(['', 'A', 'AB', 'ABCD-', 'ABCD-EF', 'abcd-efgh', 'ABCDEFGHIJ', null].map(E.chegaram), [0, 0, 1, 2, 3, 4, 4, 0]);
  assert.match(E.telaDaLeitura(0.5).join('\n'), /50%/); assert.match(E.telaDaLeitura(1).join('\n'), /100%[^]*conquista/);
  assert.strictEqual(E.telaDaSala(3).filter((l) => /conectado/.test(l)).length, 3);
});

test('todo texto cabe no monitor', () => {
  const linhas = [...E.DICAS.flatMap((d) => E.quebrar(d)), ...E.BOOT, ...[0, 0.3, 0.7, 1].flatMap(E.telaDaLeitura), ...[0, 2, 4].flatMap(E.telaDaSala)];
  assert.deepStrictEqual(linhas.filter((l) => l.length > 38), []);
});

// A tela promete que só nome, foto e ID são recebidos: se alguém pedir mais ao Discord, este teste avisa.
test('login do Discord só pede "identify", como a tela diz', () => {
  for (const f of ['app/principal/main.js', 'token-server/server.js', 'token-server/painel.js']) {
    const pedidos = [...ler(f).matchAll(/scope: '([^']*)'/g)].map((m) => m[1]);
    assert.ok(pedidos.length && pedidos.every((s) => s === 'identify'), f + ': ' + pedidos);
  }
  assert.match(ler('app/tela/index.html'), /Sua senha fica no Discord/);
});
