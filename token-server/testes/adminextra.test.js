'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarAdminExtra } = require('../adminextra');

const mudo = { error() {} };
const arq = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'adm-')), 'admin.json');

test('moderadores: só Discord, sem repetir, e some ao tirar', () => {
  const a = criarAdminExtra({ log: mudo });
  a.tornarModerador('discord:12345', 'discord:1');
  assert.ok(a.ehModerador('discord:12345'));
  assert.throws(() => a.tornarModerador('discord:12345'), /já é/);
  assert.throws(() => a.tornarModerador('local:abc'), /Discord/);
  assert.throws(() => a.tornarModerador('__proto__'), /inválida/);
  assert.strictEqual(a.ehModerador('__proto__'), false);
  assert.strictEqual(a.tirarModerador('discord:12345'), true);
  assert.strictEqual(a.ehModerador('discord:12345'), false);
});

test('notas internas: guarda, limita a 20 e apaga pela id', () => {
  const a = criarAdminExtra({ log: mudo });
  assert.throws(() => a.anotar('discord:12345', '   ', 'x'), /Escreva/);
  for (let i = 0; i < 25; i++) a.anotar('discord:12345', 'nota ' + i, 'discord:1', 'Admin');
  const l = a.notasDe('discord:12345');
  assert.strictEqual(l.length, 20);
  assert.strictEqual(l[0].texto, 'nota 5');
  assert.strictEqual(a.apagarNota('discord:12345', l[0].id), true);
  assert.strictEqual(a.apagarNota('discord:12345', 'naoexiste'), false);
  assert.strictEqual(a.notasDe('discord:12345').length, 19);
  assert.deepStrictEqual(a.notasDe('discord:999'), []);
});

test('advertência fica pendente até a pessoa marcar como lida', () => {
  const a = criarAdminExtra({ log: mudo });
  const adv = a.advertir('discord:12345', 'Pare de enviar spam.‮', 'discord:1');
  assert.strictEqual(adv.texto, 'Pare de enviar spam.');
  assert.strictEqual(a.advertenciasPendentes('discord:12345').length, 1);
  assert.throws(() => a.marcarLida('discord:999', adv.id), /não encontrada/);
  a.marcarLida('discord:12345', adv.id);
  assert.strictEqual(a.advertenciasPendentes('discord:12345').length, 0);
  assert.ok(a.advertenciasDe('discord:12345')[0].lidaEm);
});

test('aviso geral tem validade e some sozinho', () => {
  let t = 1000;
  const a = criarAdminExtra({ log: mudo, agora: () => t });
  assert.strictEqual(a.avisoAtual(), null);
  assert.throws(() => a.definirAviso('oi', 0), /1 hora/);
  a.definirAviso('Manutenção hoje às 22h', 2, 'discord:1');
  assert.strictEqual(a.avisoAtual().texto, 'Manutenção hoje às 22h');
  t += 2 * 3600 * 1000 + 1;
  assert.strictEqual(a.avisoAtual(), null);
  a.definirAviso('outro', 1); assert.strictEqual(a.tirarAviso(), true); assert.strictEqual(a.avisoAtual(), null);
});

test('configurações ao vivo são conferidas; em branco volta a usar o server.env', () => {
  const a = criarAdminExtra({ log: mudo });
  assert.deepStrictEqual(a.config(), { versaoMinima: null, maxPorSala: null, manutencao: false, manutencaoTexto: '' });
  assert.throws(() => a.definirConfig({ versaoMinima: 'abc' }), /inválida/);
  assert.throws(() => a.definirConfig({ maxPorSala: 500 }), /inválido/);
  const c = a.definirConfig({ versaoMinima: '3.15.0', maxPorSala: 12, manutencao: true, manutencaoTexto: 'Volto já' });
  assert.deepStrictEqual(c, { versaoMinima: '3.15.0', maxPorSala: 12, manutencao: true, manutencaoTexto: 'Volto já' });
  assert.strictEqual(a.definirConfig({ versaoMinima: '', maxPorSala: null }).versaoMinima, null);
  assert.strictEqual(a.config().manutencao, true); // o que não foi mandado não muda
});

test('interruptores: ligados por padrão; desligar e religar', () => {
  const a = criarAdminExtra({ log: mudo });
  assert.deepStrictEqual(a.recursos(), { imagens: true, previas: true, sons: true });
  a.definirRecurso('imagens', false);
  assert.strictEqual(a.recursoLigado('imagens'), false);
  assert.throws(() => a.definirRecurso('tudo', false), /inválido/);
  a.definirRecurso('imagens', true);
  assert.strictEqual(a.recursoLigado('imagens'), true);
});

test('tudo sobrevive a reiniciar; arquivo estragado usa a cópia', () => {
  const f = arq();
  const a = criarAdminExtra({ arquivo: f, log: mudo });
  a.tornarModerador('discord:12345'); a.definirAviso('oi', 5); a.definirRecurso('sons', false); a.anotar('discord:777', 'cuidado', 'x');
  a.definirConfig({ maxPorSala: 8 });
  const b = criarAdminExtra({ arquivo: f, log: mudo });
  assert.ok(b.ehModerador('discord:12345') && b.avisoAtual() && !b.recursoLigado('sons') && b.notasDe('discord:777').length === 1 && b.config().maxPorSala === 8);
  fs.writeFileSync(f, '{quebrado');
  const c = criarAdminExtra({ arquivo: f, log: mudo });
  assert.ok(c.ehModerador('discord:12345'));
});

test('conta apagada perde cargo e advertências; as notas ficam', () => {
  const a = criarAdminExtra({ log: mudo });
  a.tornarModerador('discord:12345'); a.advertir('discord:12345', 'x'); a.anotar('discord:12345', 'nota', 'y');
  a.apagarDe('discord:12345');
  assert.ok(!a.ehModerador('discord:12345') && a.advertenciasDe('discord:12345').length === 0 && a.notasDe('discord:12345').length === 1);
});

test('aviso de cargo: ao virar e ao deixar de ser moderador; some depois de visto; perder o acesso não avisa', () => {
  const a = criarAdminExtra({ log: { error() {} } });
  const u = 'discord:22222';
  assert.strictEqual(a.cargoPendente(u), null);
  a.tornarModerador(u, 'discord:1');
  const c1 = a.cargoPendente(u);
  assert.strictEqual(c1.tipo, 'entrou');
  assert.strictEqual(a.marcarCargoVisto(u, 'outro-id'), false);
  assert.strictEqual(a.marcarCargoVisto(u, c1.id), true);
  assert.strictEqual(a.cargoPendente(u), null);
  a.tirarModerador(u);
  assert.strictEqual(a.cargoPendente(u).tipo, 'saiu');
  a.tornarModerador(u, 'discord:1');
  assert.strictEqual(a.cargoPendente(u).tipo, 'entrou'); // só o mais recente vale
  a.tirarModerador(u, { avisar: false });
  assert.strictEqual(a.cargoPendente(u), null);
  assert.strictEqual(a.ehModerador(u), false);
});
