'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarEstatisticas, diaDe } = require('../estatisticas');
const { avaliar, LISTA } = require('../conquistas');

// 2026-11-07 15:00 em Brasília
const T0 = Date.parse('2026-11-07T18:00:00Z');
function nova(extra = {}) {
  let t = T0;
  const e = criarEstatisticas({ agora: () => t, log: { error() {} }, ...extra });
  return { e, passa: (s) => { t += s * 1000; }, hora: (iso) => { t = Date.parse(iso); } };
}
const voz = { voz: true };

test('soma o tempo medido pelo servidor, só entre dois avisos "em chamada"', () => {
  const { e, passa } = nova();
  e.aviso('a', 's1', voz);          // primeiro aviso: não soma nada
  passa(10); e.aviso('a', 's1', voz);
  passa(10); e.aviso('a', 's1', voz);
  assert.strictEqual(e.resumoCompleto('a').voz, 20);
  passa(10); e.aviso('a', 's1', { voz: false }); // saiu da chamada
  passa(10); e.aviso('a', 's1', voz);            // voltou: este aviso não soma o intervalo
  assert.strictEqual(e.resumoCompleto('a').voz, 20);
});

test('buraco grande entre avisos não vira tempo de chamada e quebra a sequência', () => {
  const { e, passa } = nova();
  e.aviso('a', 's1', voz); passa(10); e.aviso('a', 's1', voz);
  passa(3600); e.aviso('a', 's1', voz);
  assert.strictEqual(e.resumoCompleto('a').voz, 10);
  passa(30); e.aviso('a', 's1', voz);
  assert.strictEqual(e.resumoCompleto('a').maiorSessao, 30, 'a sessão recomeçou depois do buraco');
});

test('avisos de outros servidores não atrapalham a conta', () => {
  const { e, passa } = nova();
  e.aviso('a', 's1', voz);
  for (let i = 0; i < 3; i++) { passa(10); e.aviso('a', 's2', { voz: false }); e.aviso('a', 's1', voz); }
  assert.strictEqual(e.resumoCompleto('a').voz, 30);
});

test('tela, jogo (nome limpo) e parceiros', () => {
  const { e, passa } = nova();
  const av = () => e.aviso('a', 's1', { voz: true, tela: true, jogo: ' Wardogs‮  \n 2 ', parceiros: ['b', 'c', 'a'] });
  av(); passa(10); av(); passa(10); av();
  const r = e.resumoCompleto('a');
  assert.strictEqual(r.tela, 20);
  assert.deepStrictEqual(r.topJogos, [{ nome: 'Wardogs 2', s: 20 }]);
  assert.deepStrictEqual(r.topParceiros.map((x) => x.usuario).sort(), ['b', 'c'], 'não conta a si mesmo');
  // sem opt-in (jogo vazio) a tela conta mas nenhum jogo é guardado
  const { e: e2, passa: p2 } = nova();
  e2.aviso('z', 's', { voz: true, tela: true }); p2(10); e2.aviso('z', 's', { voz: true, tela: true });
  assert.deepStrictEqual(e2.resumoCompleto('z').topJogos, []);
});

test('madrugada conta como noite', () => {
  const { e, passa, hora } = nova();
  hora('2026-11-07T04:00:00Z'); // 01:00 em Brasília
  e.aviso('a', 's', voz); passa(10); e.aviso('a', 's', voz);
  assert.strictEqual(e.resumoCompleto('a').noite, 10);
  hora('2026-11-07T18:00:00Z');
  e.aviso('a', 's', voz); passa(10); e.aviso('a', 's', voz);
  assert.strictEqual(e.resumoCompleto('a').noite, 10);
});

test('mensagens, reações e sequência de dias', () => {
  const { e, passa } = nova();
  for (let d = 0; d < 3; d++) { e.contarMensagem('a'); passa(86400); }
  e.contarReacao('a');
  const r = e.resumoCompleto('a');
  assert.strictEqual(r.msgs, 3); assert.strictEqual(r.reacoes, 1);
  assert.strictEqual(r.maiorSequencia, 4); assert.strictEqual(r.sequenciaAtual, 4); assert.strictEqual(r.diasAtivos, 4);
  passa(86400 * 3);
  assert.strictEqual(e.resumoCompleto('a').sequenciaAtual, 0, 'passou dias sem usar');
  assert.strictEqual(e.resumoCompleto('a').maiorSequencia, 4);
});

test('resumo do mês e do ano', () => {
  const { e, passa, hora } = nova();
  hora('2026-10-20T15:00:00Z');
  const av = () => e.aviso('a', 's', { voz: true, tela: true, jogo: 'Jogo A' });
  av(); passa(30); av();
  hora('2026-11-05T15:00:00Z'); av(); passa(30); av(); e.contarMensagem('a');
  hora('2026-11-06T15:00:00Z'); av(); passa(30); av(); passa(30); av();
  const nov = e.resumoPeriodo('a', '2026-11');
  assert.strictEqual(nov.voz, 90); assert.strictEqual(nov.msgs, 1); assert.strictEqual(nov.diasAtivos, 2);
  assert.deepStrictEqual(nov.melhorDia, { dia: '2026-11-06', voz: 60 });
  assert.deepStrictEqual(nov.topJogos, [{ nome: 'Jogo A', s: 90 }]);
  assert.strictEqual(e.resumoPeriodo('a', '2026').voz, 120);
  assert.strictEqual(e.resumoPeriodo('a', '2026-09').voz, 0);
  assert.strictEqual(e.resumoPeriodo('a', '2026-13'), null);
  assert.strictEqual(e.resumoPeriodo('a', '../x'), null);
  assert.strictEqual(e.resumoPeriodo('ninguem', '2026-11').voz, 0);
});

test('perfil privado, exportar e apagar (inclusive da lista de parceiros dos outros)', () => {
  const { e, passa } = nova();
  e.aviso('a', 's', { voz: true, parceiros: ['b'], privado: true });
  assert.strictEqual(e.ehPrivado('a'), true);
  e.definirPrivado('a', false); assert.strictEqual(e.ehPrivado('a'), false);
  e.aviso('b', 's', { voz: true, parceiros: ['a'] });
  e.aviso('a', 's', { voz: true, parceiros: ['b'] }); passa(10); e.aviso('a', 's', { voz: true, parceiros: ['b'] }); e.aviso('b', 's', { voz: true, parceiros: ['a'] });
  assert.ok(e.exportarDe('a').voz > 0);
  e.apagarDe('b');
  assert.strictEqual(e.exportarDe('b'), null);
  assert.deepStrictEqual(e.resumoCompleto('a').topParceiros, []);
  assert.strictEqual(e.exportarDe('nunca'), null);
});

test('nomes de jogo esquisitos não quebram nada e a lista tem limite', () => {
  const { e, passa } = nova();
  const nomes = ['__proto__', 'constructor', 'toString', ...Array.from({ length: 50 }, (_, i) => 'J' + i)];
  for (const n of nomes) { e.aviso('a', 's', { voz: true, tela: true, jogo: n }); passa(10); e.aviso('a', 's', { voz: true, tela: true, jogo: n }); }
  assert.doesNotThrow(() => e.resumoCompleto('a'));
  assert.ok(Object.keys(e.exportarDe('a').jogos).length <= 30);
});

test('grava e relê do disco', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'est-'));
  const arquivo = path.join(pasta, 'estatisticas.json');
  const a = nova({ arquivo, gravarApos: 1 });
  a.e.contarMensagem('x'); a.e.gravarAgora(); a.e.contarMensagem('x'); a.e.gravarAgora();
  const b = criarEstatisticas({ arquivo, log: { error() {} } });
  assert.strictEqual(b.resumoCompleto('x').msgs, 2);
  fs.writeFileSync(arquivo, '{lixo');
  const c = criarEstatisticas({ arquivo, log: { error() {} } });
  assert.strictEqual(c.resumoCompleto('x').msgs, 1, 'volta pela cópia .bak');
});

test('conquistas: ganha ao bater a meta e mostra o progresso', () => {
  const base = { voz: 0, tela: 0, noite: 0, msgs: 0, reacoes: 0, maiorSessao: 0, topJogos: [], topParceiros: [], parceirosFortes: 0, maiorSequencia: 0 };
  const zero = avaliar(base);
  assert.strictEqual(zero.length, LISTA.length);
  assert.ok(zero.every((c) => !c.ganha && c.valor === 0));
  const r = avaliar({ ...base, voz: 61, msgs: 150, topParceiros: [{ usuario: 'b', s: 20 * 3600 }] });
  const por = Object.fromEntries(r.map((c) => [c.id, c]));
  assert.strictEqual(por.novato.ganha, true);
  assert.strictEqual(por.tagarela.ganha, false); assert.strictEqual(por.tagarela.valor, 150);
  assert.strictEqual(por.inseparaveis.ganha, true);
  assert.strictEqual(avaliar({ ...base, msgs: 99999 }).find((c) => c.id === 'tagarela').valor, 5000, 'progresso nunca passa da meta');
  assert.strictEqual(new Set(LISTA.map((c) => c.id)).size, LISTA.length);
});

test('virada do ano: conta só quem estava em chamada antes E depois da meia-noite de Brasília, uma vez, e fica gravado', () => {
  const arquivo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'virada-')), 'e.json');
  const { e, passa, hora } = nova({ arquivo });
  const viradas = (u) => (e.exportarDe(u) || {}).viradas;
  hora('2027-01-01T02:59:50Z'); // 23:59:50 em Brasília
  e.aviso('ficou', 's1', voz); e.aviso('saiu', 's1', voz); e.aviso('fora', 's1', { voz: false });
  passa(20);
  e.aviso('ficou', 's1', voz); e.aviso('saiu', 's1', { voz: false }); e.aviso('fora', 's1', voz); e.aviso('chegou', 's1', voz);
  passa(10);
  for (const u of ['ficou', 'fora', 'chegou']) e.aviso(u, 's1', voz);
  assert.deepStrictEqual(viradas('ficou'), [2027]);
  for (const u of ['saiu', 'fora', 'chegou']) assert.strictEqual(viradas(u), undefined, u);
  // meia-noite em UTC (21h em Brasília) não é virada
  hora('2028-12-31T23:59:50Z'); e.aviso('chegou', 's1', voz); passa(20); e.aviso('chegou', 's1', voz);
  assert.strictEqual(viradas('chegou'), undefined);
  e.gravarAgora();
  assert.deepStrictEqual(nova({ arquivo }).e.exportarDe('ficou').viradas, [2027]);
});
