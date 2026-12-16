'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { criarLoginCelular, paginaVoltarAoApp, resumo } = require('../celular');

const novoVerificador = () => crypto.randomBytes(32).toString('base64url');

test('login do celular: caminho feliz (estado uma vez, ticket uma vez, verificador certo)', () => {
  const lc = criarLoginCelular();
  const v = novoVerificador();
  const estado = lc.iniciar(resumo(v));
  assert.ok(estado);
  const desafio = lc.usarEstado(estado);
  assert.strictEqual(desafio, resumo(v));
  assert.strictEqual(lc.usarEstado(estado), null, 'state só vale uma vez');
  const ticket = lc.criarTicket(desafio, { perfil: { id: '123456', nome: 'a' } });
  assert.deepStrictEqual(lc.trocar(ticket, v), { perfil: { id: '123456', nome: 'a' } });
  assert.strictEqual(lc.trocar(ticket, v), null, 'ticket só vale uma vez');
});

test('login do celular: ticket roubado sem o verificador não serve (e morre na tentativa)', () => {
  const lc = criarLoginCelular();
  const v = novoVerificador();
  const ticket = lc.criarTicket(lc.usarEstado(lc.iniciar(resumo(v))), { perfil: { id: '1' } });
  assert.strictEqual(lc.trocar(ticket, novoVerificador()), null);
  assert.strictEqual(lc.trocar(ticket, v), null, 'depois de uma tentativa errada o ticket não vale mais');
});

test('login do celular: entradas ruins e prazos', () => {
  let t = 1000;
  const lc = criarLoginCelular({ agora: () => t });
  assert.strictEqual(lc.iniciar('abc'), null);
  assert.strictEqual(lc.iniciar(undefined), null);
  assert.strictEqual(lc.iniciar('G'.repeat(64)), null);
  assert.strictEqual(lc.usarEstado({}), null);
  assert.strictEqual(lc.trocar('curto', 'x'), null);
  const v = novoVerificador();
  const e = lc.iniciar(resumo(v));
  t += 11 * 60 * 1000;
  assert.strictEqual(lc.usarEstado(e), null, 'estado vence em 10 min');
  const e2 = lc.iniciar(resumo(v));
  const ticket = lc.criarTicket(lc.usarEstado(e2), { perfil: {} });
  t += 4 * 60 * 1000;
  assert.strictEqual(lc.trocar(ticket, v), null, 'ticket vence em 3 min');
  for (let i = 0; i < 700; i++) lc.iniciar(resumo('x' + i));
  assert.ok(lc._tamanho().estados <= 500, 'memória tem teto');
});

test('página de volta ao app escapa o texto e só mostra o botão com link', () => {
  const html = paginaVoltarAoApp('<b>oi</b>', 'a & b', 'estrivisor://login?ticket=abc');
  assert.ok(html.includes('&lt;b&gt;oi&lt;/b&gt;'));
  assert.ok(html.includes('a &amp; b'));
  assert.ok(html.includes('href="estrivisor://login?ticket=abc"'));
  assert.ok(!paginaVoltarAoApp('t', 'x').includes('<a '));
  assert.ok(!/<script/i.test(html));
});
