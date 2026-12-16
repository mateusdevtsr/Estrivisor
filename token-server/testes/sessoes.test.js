'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { criarSessoes } = require('../sessoes');

test('sessão ativa pelo resumo: vale enquanto existe, some ao sair, vencer ou encerrar', () => {
  let agora = 1000;
  const s = criarSessoes({ agora: () => agora });
  const { chave, sessao } = s.criar({ usuario: 'discord:1', tipo: 'discord', perfil: { nome: 'A' } });
  assert.strictEqual(sessao.hash, crypto.createHash('sha256').update(chave).digest('hex'));
  assert.ok(s.ativaPorResumo(sessao.hash));
  assert.ok(!s.ativaPorResumo(chave), 'a chave em si não serve');
  assert.ok(!s.ativaPorResumo(undefined));
  s.revogar(chave);
  assert.ok(!s.ativaPorResumo(sessao.hash), 'saiu da conta');
  const outra = s.criar({ usuario: 'discord:1', tipo: 'discord', perfil: { nome: 'A' } }).sessao.hash;
  s.revogarDe('discord:1');
  assert.ok(!s.ativaPorResumo(outra), 'administrador encerrou as sessões');
  const terceira = s.criar({ usuario: 'discord:2', tipo: 'discord', perfil: { nome: 'B' } }).sessao.hash;
  agora += 400 * 24 * 3600 * 1000;
  assert.ok(!s.ativaPorResumo(terceira), 'venceu');
});

test('foto nova do Discord vale em todas as sessões da pessoa (e só dela)', () => {
  const s = criarSessoes();
  const a1 = s.criar({ usuario: 'discord:11111', tipo: 'discord', perfil: { nome: 'Ana', avatar: 'velha' } }).chave;
  const a2 = s.criar({ usuario: 'discord:11111', tipo: 'discord', perfil: { nome: 'Ana', avatar: 'velha' } }).chave;
  const b = s.criar({ usuario: 'discord:22222', tipo: 'discord', perfil: { nome: 'Bia', avatar: 'dela' } }).chave;
  assert.strictEqual(s.atualizarAvatar('discord:11111', 'nova'), true);
  assert.strictEqual(s.validar(a1).perfil.avatar, 'nova');
  assert.strictEqual(s.validar(a2).perfil.avatar, 'nova');
  assert.strictEqual(s.validar(b).perfil.avatar, 'dela');
  assert.strictEqual(s.atualizarAvatar('discord:11111', 'nova'), false); // nada mudou
});
