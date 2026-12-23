'use strict';
// Transmissões que congelavam ao mudar a janela de monitor.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(raiz, 'app/tela/estrivisor-app.js'), 'utf8');
const main = fs.readFileSync(path.join(raiz, 'app/principal/main.js'), 'utf8');

test('transmissão: não pausa quando o Windows diz que a janela "sumiu"', () => {
  assert.match(app, /adaptiveStream: \{ pixelDensity: 'screen', pauseVideoInBackground: false \}/);
  assert.match(main, /app\.commandLine\.appendSwitch\('disable-features', 'CalculateNativeWinOcclusion'\)/);
});

test('transmissão: vigia só mexe quando chega imagem e a tela não mostra (tela parada de verdade fica em paz)', () => {
  assert.match(app, /if \(mostrou \|\| !chegou\) \{ q\.parado = 0; continue; \}/);
  assert.match(app, /if \(q\.parado < 6000 \|\| agora - q\.ultimaAjuda < 15000\) continue;/);
  assert.match(app, /if \(decodificou\) \{[^\n]*religarVideoNaTela\(el\); \}/);
  assert.match(app, /else \{[^\n]*pedirTransmissaoDeNovo\(pub\); \}/);
  assert.match(app, /if \(document\.hidden \|\| vigiaRodando\) return;/);
});

test('transmissão: vigia ignora transmissão escondida ou fora da tela', () => {
  assert.match(app, /el\.isConnected && el\.getClientRects\(\)\.length && getComputedStyle\(el\)\.visibility !== 'hidden'/);
});

test('barra enquanto transmite: uma linha só, e nenhum botão antigo ficou sem função', () => {
  const fsT = require('fs'); const pT = require('path'); const lerT = (f) => fsT.readFileSync(pT.join(__dirname, '..', 'app', 'tela', f), 'utf8');
  const html = lerT('index.html'); const js = lerT('estrivisor-app.js');
  for (const id of ['no-ar-fonte', 'no-ar-som', 'btn-trocar-fonte', 'btn-previa-minha', 'btn-parar-voz', 'chip-espectadores']) assert.ok(html.includes(`id="${id}"`), id);
  for (const x of ['alternarDesenho', 'requestPictureInPicture', 'alternarModoCinema()', 'minhaTelaEscondida']) assert.ok(js.includes(x), x);
});

test('tela cheia: quem entra é a área (o redesenho não derruba) e o modo da área não apaga a tela cheia do celular', () => {
  const js = require('fs').readFileSync(require('path').join(__dirname, '..', 'app', 'tela', 'estrivisor-app.js'), 'utf8');
  assert.ok(!/\btile\.requestFullscreen/.test(js)); // o quadro é refeito a cada mudança: nunca ele em tela cheia
  const corpo = js.slice(js.indexOf('function renderizarVideo()'), js.indexOf('function adicionarTile('));
  assert.ok(!corpo.includes('grade.className =') && corpo.includes('classeDaGrade(grade'));
});
