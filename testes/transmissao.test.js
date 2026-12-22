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
