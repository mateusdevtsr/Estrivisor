'use strict';
// 🎵 Transmitir som: tocador (folga, silêncio, atraso), canais conferidos e arquivos no instalador.
const test = require('node:test');
const assert = require('node:assert');
const { vaiNoInstalador } = require('./apoio');
const fs = require('fs');
const path = require('path');
const { AnelPcm, TAXA, FOLGA_ALVO, FOLGA_MAXIMA } = require('../app/tela/tocador-som.js');

const raiz = path.join(__dirname, '..');
const ler = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');

// PCM 16 bits estéreo: "quadros" quadros com o valor v (esquerda) e -v (direita).
function pcm(quadros, v = 16384) {
  const b = Buffer.alloc(quadros * 4);
  for (let i = 0; i < quadros; i++) { b.writeInt16LE(v, i * 4); b.writeInt16LE(-v, i * 4 + 2); }
  return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
}
const bloco = () => [new Float32Array(128), new Float32Array(128)];

test('tocador: converte 16 bits pra -1..1, esquerda e direita separadas', () => {
  const a = new AnelPcm();
  a.empurrar(pcm(FOLGA_ALVO, 16384));
  const [e, d] = bloco();
  assert.strictEqual(a.tirar(e, d), 128);
  assert.strictEqual(e[0], 0.5);
  assert.strictEqual(d[0], -0.5);
});

test('tocador: só começa com a folga cheia e toca silêncio enquanto não chega som', () => {
  const a = new AnelPcm();
  const [e, d] = bloco();
  a.empurrar(pcm(FOLGA_ALVO - 1));
  assert.strictEqual(a.tirar(e, d), 0);
  assert.ok(e.every((x) => x === 0));
  a.empurrar(pcm(1));
  assert.strictEqual(a.tirar(e, d), 128);
});

test('tocador: faltou som no meio = completa com silêncio e junta a folga de novo', () => {
  const a = new AnelPcm();
  a.empurrar(pcm(FOLGA_ALVO));
  const [e, d] = bloco();
  let total = 0;
  while (a.tirar(e, d) === 128) total += 128;
  assert.ok(total >= FOLGA_ALVO - 128);
  assert.strictEqual(a.tocando, false);
  assert.ok(e[127] === 0 && d[127] === 0);
  a.empurrar(pcm(100)); // pouco: ainda não volta
  assert.strictEqual(a.tirar(e, d), 0);
});

test('tocador: atraso acumulado é cortado (não cresce além do máximo)', () => {
  const a = new AnelPcm();
  for (let i = 0; i < 100; i++) a.empurrar(pcm(480)); // 1 s sem ninguém ler
  assert.ok(a.qtd <= FOLGA_MAXIMA);
  assert.ok(a.cortes > 0);
});

test('tocador: pedaços estranhos não quebram (vazio, ímpar, gigante)', () => {
  const a = new AnelPcm();
  a.empurrar(new Uint8Array(0));
  a.empurrar(new Uint8Array(3));
  a.empurrar(pcm(TAXA * 3)); // 3 s de uma vez
  assert.ok(a.qtd <= a.cap);
  const [e, d] = bloco();
  a.tirar(e, d);
  assert.ok(e.every((x) => Number.isFinite(x)));
});

test('main.js: captura só da lista própria, sem PID vindo de fora, e para com a janela', () => {
  const m = ler('app/principal/main.js');
  assert.match(m, /responder\('som-iniciar'/);
  assert.match(m, /programasListados\.get\(String\(p\.id/);
  assert.doesNotMatch(m, /cap\.start\(p\.pid|cap\.start\(pedido/);
  assert.match(m, /startSystemAudio\(enviar, process\.pid\)/); // PC inteiro sem o Estrivisor
  assert.match(m, /pararTodoSom\(\)/);
  assert.match(m, /app\.asar\.unpacked/);
});

test('preload: canais do som e a porta repassada com nome fixo', () => {
  const p = ler('app/principal/preload.js');
  for (const c of ['som-disponivel', 'som-programas', 'som-iniciar', 'som-parar']) assert.ok(p.includes(`'${c}'`), c);
  assert.match(p, /tipo: 'estrivisor-som-porta'/);
});

test('instalador leva o tocador e o módulo (fora do .asar), e o app usa os nomes certos', () => {
  const pkg = JSON.parse(ler('package.json'));
  assert.ok(vaiNoInstalador('app/tela/tocador-som.js'));
  assert.ok(vaiNoInstalador('nativo/captura-som/captura_som.node', { podeFaltar: true }));
  assert.ok(vaiNoInstalador('nativo/captura-som/LICENSE'));
  assert.deepStrictEqual(pkg.build.asarUnpack, ['nativo/captura-som/captura_som.node']);
  const app = ler('app/tela/estrivisor-app.js');
  assert.match(app, /addModule\('tocador-som\.js'\)/);
  assert.match(app, /forceStereo: true/);
  assert.match(app, /dtx: false/);
  const html = ler('app/tela/index.html');
  assert.match(html, /id="btn-som-rodape"/);
  assert.match(html, /id="select-som-tela"/);
  assert.ok(fs.existsSync(path.join(raiz, 'nativo/captura-som/LICENSE')));
});
