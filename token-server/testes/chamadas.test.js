'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { criarChamadas } = require('../chamadas');

const A = 'discord:1', B = 'discord:2', C = 'discord:3';

test('ligação: toca, atende e as duas pessoas entram na mesma sala particular', () => {
  const ch = criarChamadas();
  const c = ch.ligar(A, B, { deNome: 'Ana', paraNome: 'Bia' });
  assert.strictEqual(c.estado, 'tocando');
  assert.strictEqual(c.sala, undefined, 'o nome da sala não vaza antes de atender');
  assert.deepStrictEqual(ch.situacaoDe(B).recebendo.map((x) => x.id), [c.id]);
  assert.deepStrictEqual(ch.situacaoDe(A).recebendo, []);
  assert.throws(() => ch.salaPara(c.id, A), /ainda não foi atendida/);
  assert.throws(() => ch.aceitar(c.id, A), /Só quem recebe/);
  const aceita = ch.aceitar(c.id, B);
  assert.match(aceita.sala, /^chamada_[0-9a-f]{24}$/);
  assert.strictEqual(ch.salaPara(c.id, A), aceita.sala);
  assert.strictEqual(ch.salaPara(c.id, B), aceita.sala);
  assert.deepStrictEqual(ch.situacaoDe(B).recebendo, []);
  ch.encerrar(c.id, A);
  assert.throws(() => ch.salaPara(c.id, B), /já acabou/);
});

test('ligação: quem não é da ligação não vê, não atende e não entra', () => {
  const ch = criarChamadas();
  const c = ch.ligar(A, B);
  for (const f of ['aceitar', 'recusar', 'encerrar', 'salaPara']) assert.throws(() => ch[f](c.id, C), /não encontrada/, f);
  assert.deepStrictEqual(ch.situacaoDe(C), { recebendo: [], minhas: [] });
  assert.throws(() => ch.aceitar('id-que-nao-existe', B), /não encontrada/);
  assert.throws(() => ch.ligar(A, A), /você mesmo/);
});

test('ligação: ninguém atende em 40 s vira chamada perdida (e avisa); desistir também', () => {
  let t = 1000;
  const perdidas = [];
  const ch = criarChamadas({ agora: () => t, aoTerminarSemAtender: (c) => perdidas.push(c.estado) });
  const c = ch.ligar(A, B);
  t += 39000; ch.varrer();
  assert.strictEqual(ch.situacaoDe(B).recebendo.length, 1);
  t += 2000; ch.varrer();
  assert.strictEqual(ch.situacaoDe(B).recebendo.length, 0);
  assert.strictEqual(ch.situacaoDe(A).minhas.find((x) => x.id === c.id).estado, 'perdida');
  assert.throws(() => ch.aceitar(c.id, B), /já acabou/);
  const d = ch.ligar(A, B);
  ch.encerrar(d.id, A); // quem ligou desistiu
  assert.deepStrictEqual(perdidas, ['perdida', 'cancelada']);
  const e = ch.ligar(A, B);
  ch.recusar(e.id, B); // recusou: não é "perdida"
  assert.deepStrictEqual(perdidas, ['perdida', 'cancelada']);
  assert.strictEqual(ch.situacaoDe(A).minhas.find((x) => x.id === e.id).estado, 'recusada');
});

test('ligação: pessoa ocupada recebe "já está em outra ligação"; quem liga larga a anterior', () => {
  const ch = criarChamadas();
  const c = ch.ligar(A, B, { paraNome: 'Bia' });
  ch.aceitar(c.id, B);
  assert.throws(() => ch.ligar(C, B, { paraNome: 'Bia' }), /Bia já está em outra ligação/);
  const d = ch.ligar(A, C); // A liga pra outra pessoa: a ligação com B acaba
  assert.throws(() => ch.salaPara(c.id, B), /já acabou/);
  assert.strictEqual(ch.situacaoDe(C).recebendo[0].id, d.id);
});

test('ligação: terminadas somem da memória e ligações esquecidas acabam sozinhas', () => {
  let t = 0;
  const ch = criarChamadas({ agora: () => t });
  const c = ch.ligar(A, B);
  ch.aceitar(c.id, B);
  t += 12 * 3600 * 1000; ch.varrer();
  assert.throws(() => ch.salaPara(c.id, A), /já acabou/);
  t += 11 * 60 * 1000; ch.varrer();
  assert.strictEqual(ch._todas().size, 0);
});

test('ligação: encerrar as de uma pessoa (ou só entre duas) devolve as salas em andamento', () => {
  const ch = criarChamadas();
  const c = ch.ligar(A, B);
  ch.aceitar(c.id, B);
  const sala = ch.salaPara(c.id, A);
  assert.ok(ch.ehSalaDeLigacao(sala));
  assert.ok(!ch.ehSalaDeLigacao('s1234567890__geral-voz'));
  assert.deepStrictEqual(ch.encerrarDe(A, C), []); // A e C não têm ligação: nada muda
  assert.strictEqual(ch.salaPara(c.id, B), sala);
  assert.deepStrictEqual(ch.encerrarDe(B, A), [sala]);
  assert.throws(() => ch.salaPara(c.id, A), /já acabou/);
  const d = ch.ligar(C, A); // ainda tocando: acaba, mas não tem sala pra esvaziar
  assert.deepStrictEqual(ch.encerrarDe(A), []);
  assert.throws(() => ch.aceitar(d.id, A), /já acabou/);
});

test('ligação: quemLigou não muda nada e não revela ligação dos outros', () => {
  const ch = criarChamadas();
  const c = ch.ligar(A, B);
  assert.strictEqual(ch.quemLigou(c.id, B), A);
  assert.strictEqual(ch.situacaoDe(B).recebendo.length, 1); // continua tocando
  assert.throws(() => ch.quemLigou(c.id, C), /não encontrada/);
});
