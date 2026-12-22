'use strict';
// Medalhas no app: desenhos, dados do servidor e o que precisa bater entre os dois lados.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ler } = require('./apoio');
const M = require('../app/tela/modulos/medalhas');
const P = require('../app/tela/modulos/perfil');
const S = require('../app/tela/modulos/social');
const C = require('../token-server/conquistas');

test('todo id do servidor tem desenho no app, em todos os níveis', () => {
  for (const c of C.LISTA) for (let n = 0; n <= 3; n++) { const s = M.medalha(c.id, n); assert.ok(s.startsWith('<svg') && s.endsWith('</svg>'), c.id); assert.doesNotMatch(s, /undefined|NaN|METAL|NUMERO/); }
  for (const c of C.SECRETAS) assert.ok(M.medalha(c.id, 0), c.id);
  for (const c of C.TEMPORADA) { assert.ok(M.medalha(c.id, 0), c.id); assert.match(M.medalha(c.id, -1), /md-falta/); assert.doesNotMatch(M.medalha(c.id, 0), /md-falta/); }
  for (const m of C.MOLDURAS) assert.ok(M.moldura(m.id), m.id);
  for (const e of C.EMOTES) { assert.ok(M.emote(e.id), e.id); assert.equal(M.emoteDoCodigo(C.codigoEmote(e.id)), e.id); assert.equal(C.emoteDoCodigo(M.codigoEmote(e.id)), e.id); }
  const todos = [M.defs, ...C.LISTA.map((c) => M.medalha(c.id, 3)), ...C.MOLDURAS.map((m) => M.moldura(m.id)), M.medalha('fundador', 0, 100), M.medalha('pioneiro', 0, 100, { numero: 2 }), M.emote('chefe')].join('');
  const definidos = new Set([...M.defs.matchAll(/ id="([^"]+)"/g)].map((x) => x[1]));
  for (const [, id] of todos.matchAll(/url\(#([^)]+)\)/g)) assert.ok(definidos.has(id), 'cor sem definição: ' + id);
});

test('id estranho nunca vira HTML', () => {
  for (const ruim of ['__proto__', 'constructor', '<img src=x>', '', null, undefined, 7, 's_<b>', 's_']) {
    assert.equal(M.medalha(ruim, 1), ''); assert.equal(M.moldura(ruim), ''); assert.equal(M.emote(ruim), '');
  }
  assert.doesNotMatch(M.medalha('pioneiro', 0, 100, { numero: '<b>' }), /<b>/);
  for (const t of ['oi :est-fogo:', ':est-nada:', ':est-__proto__:', '']) assert.equal(M.emoteDoCodigo(t), null);
});

test('quase lá: as mais perto do próximo nível, sem as completas nem as zeradas', () => {
  const c = (id, valor, meta, proxima = 'x') => ({ id, valor, meta, proxima });
  assert.deepEqual(M.quaseLa([c('a', 9, 10), c('b', 0, 10), c('d', 10, 10, ''), c('e', 95, 100), c('f', 1, 10)]).map((x) => x.id), ['e', 'a']);
  assert.deepEqual(M.quaseLa(null), []);
});

test('reações: emotes aparecem depois dos emojis e lixo continua de fora', () => {
  const r = S.resumoReacoes({ ':est-fogo:': ['a', 'b'], '😂': ['a'], '<b>': ['a'], ':est-<b>:': ['a'] }, 'b');
  assert.deepEqual(r, [{ emoji: '😂', qtd: 1, minha: false, quem: ['a'] }, { emoji: ':est-fogo:', qtd: 2, minha: true, quem: ['a', 'b'] }]);
});

test('perfil: servidor antigo cai no perfil de antes; o novo traz níveis, secretas e vitrine', () => {
  const base = { perfil: { usuario: 'a', nome: 'A' }, numeros: {}, conquistas: [{ id: 'fogo', titulo: 'Fogo', icone: '🔥', meta: 7, valor: 7, ganha: true }] };
  assert.equal(P.validarPerfil(base).novo, false);
  const n = P.validarPerfil({ ...base, secretas: [{ id: 's_eco', titulo: 'Falando sozinho' }, null], totalSecretas: 16, pioneiro: 2, fundador: 'sim', moldura: 'brasa', vitrine: ['fogo', 1, 'a', 'b', 'c', 'd', 'e'] });
  assert.equal(n.novo, true); assert.equal(n.secretas.length, 1); assert.equal(n.fundador, false); assert.equal(n.pioneiro, 2); assert.equal(n.vitrine.length <= 5, true);
});

test('como ganhar uma secreta não fica escrito no app nem nas novidades', () => {
  const app = ler('app/tela/estrivisor-app.js') + ler('app/tela/modulos/medalhas.js') + ler('app/tela/modulos/novidades.js') + ler('app/tela/index.html');
  for (const s of C.SECRETAS) assert.ok(!app.includes(s.desc) && !app.includes(s.titulo), s.titulo);
});

test('app do celular leva todos os módulos que a tela carrega', () => {
  const lista = ler('celular/montar-www.js');
  const modulos = [...ler('app/tela/index.html').matchAll(/src="\.\/modulos\/([a-z]+)\.js"/g)].map((m) => m[1]);
  assert.ok(modulos.includes('medalhas'));
  for (const m of modulos) assert.match(lista, new RegExp(`'${m}'`), 'falta no celular: ' + m);
});

test('semana: confere os dados e escreve as vezes da temporada', () => {
  assert.equal(P.validarSemana({}), null);
  const s = P.validarSemana({ esta: { de: '2026-12-21', ate: '2026-12-27', destaques: [{ tipo: 'voz', usuario: 'a', nome: 'A', valor: 90 }, { tipo: 'x' }, null] }, meta: { mes: '2026-12', feito: 5, alvo: 0 } });
  assert.equal(s.esta.destaques.length, 1); assert.deepEqual(s.passada.destaques, []); assert.equal(s.meta.nomeMes, 'dezembro'); assert.equal(s.meta.alvo, 1);
  assert.equal(P.vezesPorExtenso(['2026', '2027']), '2026, 2027'); assert.equal(P.vezesPorExtenso(['2026-12']), 'dez/2026'); assert.equal(P.vezesPorExtenso(['2026-12', '2027-01']), '2 vezes'); assert.equal(P.vezesPorExtenso([]), '');
});
