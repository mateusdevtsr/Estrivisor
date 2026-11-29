'use strict';
// App do celular: tela cheia feita pelo próprio app (o WebView do Android não tem a do navegador).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..');
const ler = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');

test('celular: tela cheia troca requestFullscreen/exitFullscreen/fullscreenElement e avisa o Android', () => {
  const t = ler('celular/ponte/tela.js');
  assert.match(t, /Element\.prototype\.requestFullscreen = entrar/);
  assert.match(t, /document\.exitFullscreen = sair/);
  assert.match(t, /defineProperty\(document, 'fullscreenElement'/);
  assert.match(t, /new Event\('fullscreenchange'/);
  assert.match(t, /VozCelular\.telaCheia\(\{ ligar \}\)/);
  assert.match(t, /telaCheia\.ativa\(\) && !document\.querySelector\('\.menu-contexto'\)\) \{ telaCheia\.sair\(\)/); // Voltar sai da tela cheia
  assert.match(ler('celular/ponte/ponte.js'), /iniciarTelaCelular\(\{ App, VozCelular \}\)/);
});

test('celular: CSS da tela cheia e plugin nativo (barras, deitar, tela acesa) e rotação sem reabrir o app', () => {
  const css = ler('celular/celular.css');
  assert.match(css, /body\.celular \.tela-cheia-celular \{[^}]*position: fixed !important/);
  assert.match(css, /celular-em-tela-cheia #celular-voz/);
  const java = ler('celular/nativo/VozPlugin.java');
  assert.match(java, /public void telaCheia\(PluginCall call\)/);
  assert.match(java, /SCREEN_ORIENTATION_SENSOR_LANDSCAPE/);
  assert.match(java, /SCREEN_ORIENTATION_UNSPECIFIED/);
  assert.match(java, /FLAG_KEEP_SCREEN_ON/);
  assert.match(ler('celular/ajustar-android.js'), /'orientation', 'screenSize'/);
});
