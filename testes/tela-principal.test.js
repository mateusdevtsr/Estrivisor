'use strict';
// Tela principal: canal que abre sozinho, chat escondido atrás da voz e lista de membros.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ler } = require('./apoio');

const app = ler('app/tela/estrivisor-app.js').replace(/\r\n/g, '\n');
const html = ler('app/tela/index.html');
function funcao(nome) {
  const i = app.indexOf(`function ${nome}(`);
  assert.ok(i >= 0, nome);
  return app.slice(i, app.indexOf('\n}\n', i) + 2);
}

test('canal inicial: o último usado; se sumiu, o primeiro de texto; nunca um de voz', () => {
  const canalInicial = new Function(funcao('canalInicial') + '\nreturn canalInicial;')();
  const canais = [{ id: 'v', tipo: 'voz' }, { id: 'a', tipo: 'texto' }, { id: 'b', tipo: 'texto' }];
  assert.equal(canalInicial(canais, 'b').id, 'b');
  assert.equal(canalInicial(canais, 'apagado').id, 'a');
  assert.equal(canalInicial(canais, 'v').id, 'a');
  assert.equal(canalInicial([{ id: 'v', tipo: 'voz' }], 'v'), null);
  assert.equal(canalInicial(undefined, undefined), null);
});

test('último canal: guarda por servidor, com limite, e aguenta dado estragado', () => {
  const caixa = {};
  const localStorage = { getItem: (k) => caixa[k] ?? null, setItem: (k, v) => { caixa[k] = v; } };
  const f = new Function('localStorage', `const CHAVE_ULTIMO_TEXTO='x';${funcao('lerUltimosTextos')}${funcao('guardarUltimoTexto')}return { lerUltimosTextos, guardarUltimoTexto };`)(localStorage);
  for (let i = 0; i < 60; i++) f.guardarUltimoTexto('s' + i, 'c' + i);
  assert.equal(Object.keys(f.lerUltimosTextos()).length, 50);
  assert.equal(f.lerUltimosTextos().s59, 'c59');
  assert.equal(f.lerUltimosTextos().s0, undefined);
  for (const ruim of ['{', 'null', '[]', '3']) { caixa.x = ruim; assert.deepEqual(f.lerUltimosTextos(), {}); }
});

test('sair da voz devolve o chat aberto e o chat escondido conta não lidas', () => {
  assert.match(funcao('mostrarAreaVazia'), /if \(canalTextoAtual\)/);
  assert.match(funcao('renderizarListaCanais'), /lendoAgora \? 0 :/);
  assert.match(funcao('definirServidorAtual'), /antigo !== servidor\.id\) sairDoTextoAtual\(\)/);
});

test('lista de membros: só Online e Offline', () => {
  assert.ok(!html.includes('titulo-em-chamada'));
  for (const id of ['titulo-online', 'lista-online', 'titulo-offline', 'lista-offline']) assert.ok(html.includes(`id="${id}"`), id);
});

test('lista de membros: sala não se repete na direita, mas o Ao vivo continua com a prévia', () => {
  const f = funcao('atualizarListaOnline');
  assert.doesNotMatch(f, /legenda-canal-voz/);
  assert.match(f, /selo-ao-vivo" data-previa-de=/);
});

test('aviso do Discord: novidade sem "onde fica" não deixa linha solta', () => {
  const { mensagemDaVersao } = require('../scripts/anunciar-discord.js');
  const m = mensagemDaVersao({ versao: '1.0.0', titulo: 'T', itens: [{ i: 'x', t: 'a', d: 'b' }, { i: 'y', t: 'c', d: 'd', c: 'Menu' }] });
  assert.doesNotMatch(m.embeds[0].description, /undefined/);
  assert.equal(m.embeds[0].description.split('📍').length, 2);
});
