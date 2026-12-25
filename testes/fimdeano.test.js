'use strict';
// Recado de Natal e de Ano Novo.
const test = require('node:test');
const assert = require('node:assert');
const { ler, vaiNoInstalador } = require('./apoio');
const F = require('../app/tela/modulos/fimdeano');
const E = require('../app/tela/modulos/entrada');

const em = (a, m, d, h = 12) => F.dataDe(new Date(a, m - 1, d, h));

test('só aparece em 24, 25 e 31/12 e em 1º/1, do primeiro ao último minuto do dia', () => {
  assert.deepStrictEqual([em(2026, 12, 24, 0), em(2026, 12, 25, 23)].map((f) => f.id), ['natal-2026', 'natal-2026']); // uma vez só no Natal
  assert.strictEqual(em(2026, 12, 31, 0).id, 'vespera-2027'); assert.strictEqual(em(2027, 1, 1, 23).id, 'anonovo-2027');
  for (const [m, d] of [[12, 23], [12, 26], [12, 30], [1, 2], [1, 31], [2, 1], [11, 24], [6, 25]]) assert.strictEqual(em(2026, m, d), null, `${d}/${m}`);
  assert.notStrictEqual(em(2027, 12, 25).id, em(2026, 12, 25).id); // ano que vem aparece de novo
});

test('os textos acompanham o dia e o ano', () => {
  assert.match(F.textos(em(2026, 12, 24)).texto, /a ceia/); assert.match(F.textos(em(2026, 12, 25)).texto, /o dia/);
  const t31 = F.textos(em(2028, 12, 31)); const t1 = F.textos(em(2029, 1, 1));
  assert.strictEqual(t31.saudacao, 'Feliz Ano Novo'); assert.match(t31.tela.join('\n'), /2029 CHEGANDO[^]*99%[^]*2028/);
  assert.strictEqual(t1.saudacao, 'Feliz 2029'); assert.match(t1.tela.join('\n'), /2029 CHEGOU[^]*100%/);
});

test('tudo cabe no monitor e nada entrega como se ganha uma medalha secreta', () => {
  for (const f of [em(2026, 12, 24), em(2026, 12, 25), em(2026, 12, 31), em(2027, 1, 1)]) {
    const t = F.textos(f);
    for (const tela of [t.tela, t.verso]) { assert.ok(tela.length <= 9, f.id); assert.deepStrictEqual(tela.filter((l) => l.replace(/^! /, '').length > 38), []); }
    if (f.tipo === 'anonovo') assert.doesNotMatch([t.saudacao, t.texto, ...t.tela, ...t.verso].join(' '), /medalha|virada/i);
  }
});

test('o desenho sai inteiro, sempre igual, e não mexe na tela de entrada', () => {
  for (const tipo of ['natal', 'anonovo']) {
    const svg = E.cenario('cena-fimdeano', F.decoracao(tipo));
    assert.doesNotMatch(svg, /NaN|undefined|Infinity/); assert.strictEqual(svg, E.cenario('cena-fimdeano', F.decoracao(tipo)));
    for (const [, id] of svg.matchAll(/url\(#([^)]+)\)/g)) assert.ok(svg.includes(`id="${id}"`), id); // toda cor usada existe no desenho
    assert.ok(!svg.includes('aneis-led'));
  }
  assert.ok(E.cenario('cena-login').includes('aneis-led')); assert.match(E.cenario('cena-login'), /viewBox="0 0 600 800"/);
});

test('vai no instalador e no celular, e o nome da pessoa entra só como texto', () => {
  assert.ok(vaiNoInstalador('app/tela/modulos/fimdeano.js')); assert.match(ler('celular/montar-www.js'), /'entrada', 'fimdeano'/);
  const html = ler('app/tela/index.html'); const pos = ['entrada.js', 'fimdeano.js', 'estrivisor-app.js'].map((x) => html.indexOf(x + '"></script>'));
  assert.ok(pos[0] > 0 && pos[0] < pos[1] && pos[1] < pos[2]);
  assert.doesNotMatch(ler('app/tela/modulos/fimdeano.js'), /innerHTML/);
});

test('versão marcada com semDiscord não é anunciada no lançamento, mas dá para mandar na mão', () => {
  const D = require('../scripts/anunciar-discord'); const marcada = { versao: '9.9.9', semDiscord: true };
  assert.strictEqual(D.ficaDeFora(marcada, { TAG: 'v9.9.9' }), true); assert.strictEqual(D.ficaDeFora({ versao: '9.9.9' }, { TAG: 'v9.9.9' }), false);
  assert.strictEqual(D.ficaDeFora(marcada, { VERSAO_ESCOLHIDA: '9.9.9' }), false);
  assert.ok(!D.escolher(['--todas'], '3.17.2').some(({ n }) => n.semDiscord));
});
