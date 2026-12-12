'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { criarRepositorio } = require('../servidores');

function cenario() {
  const repo = criarRepositorio({ log: { error() {}, warn() {} } });
  const dono = 'discord:111', ana = 'discord:222', beto = 'discord:333';
  const s = repo.criarServidor({ usuario: dono, nomeUsuario: 'Dono', nome: 'Sala' });
  const convite = repo.criarConvite(s.id, dono).codigo;
  repo.usarConvite({ usuario: ana, nomeUsuario: 'Ana', codigo: convite });
  repo.usarConvite({ usuario: beto, nomeUsuario: 'Beto', codigo: convite });
  return { repo, s, dono, ana, beto, convite };
}

test('expulsar impede a volta: nem com convite válido, nem com o convite que a própria pessoa criou', () => {
  const { repo, s, dono, ana, convite } = cenario();
  const conviteDaAna = repo.criarConvite(s.id, ana).codigo;
  repo.expulsar(s.id, dono, ana);
  assert.throws(() => repo.usarConvite({ usuario: ana, nomeUsuario: 'Ana', codigo: convite }), /expulso/);
  assert.throws(() => repo.usarConvite({ usuario: ana, nomeUsuario: 'Ana', codigo: conviteDaAna }), /inválido|expulso/);
  // o convite que ela criou foi cancelado pra todo mundo
  assert.throws(() => repo.usarConvite({ usuario: 'discord:444', nomeUsuario: 'X', codigo: conviteDaAna }), /inválido/);
  assert.deepStrictEqual(repo.listarBanidos(s.id, dono).map((b) => [b.usuario, b.nome]), [[ana, 'Ana']]);
});

test('só o dono vê e desfaz; depois de liberada a pessoa volta com convite', () => {
  const { repo, s, dono, ana, beto, convite } = cenario();
  repo.expulsar(s.id, dono, ana);
  assert.throws(() => repo.listarBanidos(s.id, beto), /dono/);
  assert.throws(() => repo.desbanir(s.id, beto, ana), /dono/);
  assert.throws(() => repo.desbanir(s.id, dono, 'discord:999'), /não está na lista/);
  repo.desbanir(s.id, dono, ana);
  assert.deepStrictEqual(repo.listarBanidos(s.id, dono), []);
  assert.ok(repo.usarConvite({ usuario: ana, nomeUsuario: 'Ana', codigo: convite }).membros.some((m) => m.usuario === ana));
});

test('sair por conta própria não bane; expulsar duas vezes não duplica', () => {
  const { repo, s, dono, ana, beto, convite } = cenario();
  repo.sair(s.id, beto);
  assert.ok(repo.usarConvite({ usuario: beto, nomeUsuario: 'Beto', codigo: convite }));
  repo.expulsar(s.id, dono, ana);
  repo.desbanir(s.id, dono, ana);
  repo.usarConvite({ usuario: ana, nomeUsuario: 'Ana', codigo: convite });
  repo.expulsar(s.id, dono, ana);
  assert.strictEqual(repo.listarBanidos(s.id, dono).length, 1);
});

test('ordem dos canais: só o dono, com todos os canais uma vez, e fica salva', () => {
  const { repo, s, dono, ana } = cenario();
  repo.criarCanal(s.id, dono, { tipo: 'voz', nome: 'Jogos' });
  repo.criarCanal(s.id, dono, { tipo: 'texto', nome: 'Avisos' });
  const ids = repo.obter(s.id, dono).canais.map((c) => c.id);
  const nova = ids.slice().reverse();
  const antes = repo.obter(s.id, dono).versao;
  const v = repo.ordenarCanais(s.id, dono, nova);
  assert.deepStrictEqual(v.canais.map((c) => c.id), nova);
  assert.ok(v.versao > antes); // os outros apps percebem e recarregam
  assert.deepStrictEqual(repo.obter(s.id, ana).canais.map((c) => c.id), nova);
  assert.throws(() => repo.ordenarCanais(s.id, ana, ids), /dono/);
  assert.throws(() => repo.ordenarCanais(s.id, dono, ids.slice(1)), /mudou/);           // faltando um
  assert.throws(() => repo.ordenarCanais(s.id, dono, [...ids.slice(1), ids[1]]), /mudou/); // repetido
  assert.throws(() => repo.ordenarCanais(s.id, dono, [...ids.slice(1), 'inventado-voz']), /mudou/);
  assert.throws(() => repo.ordenarCanais(s.id, dono, 'x'), /inválida/);
  assert.throws(() => repo.ordenarCanais(s.id, dono, [1, 2]), /inválida/);
  assert.deepStrictEqual(repo.obter(s.id, dono).canais.map((c) => c.id), nova); // erro não mexe em nada
});
