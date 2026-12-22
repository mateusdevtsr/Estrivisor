'use strict';
// Ajustes de interface: lista de membros que se adapta à largura, foco sem borda dupla, caixas na cor do app.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const raiz = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(raiz, 'app/tela/estrivisor-app.js'), 'utf8');
const html = fs.readFileSync(path.join(raiz, 'app/tela/index.html'), 'utf8');

test('membros: botão no topo, escolha salva e some sozinha com a janela estreita (fora do celular)', () => {
  assert.match(html, /id="btn-membros-topo"/);
  assert.match(html, /body\.membros-escondidos \.coluna-membros \{ display: none !important; \}/);
  assert.match(app, /const LARGURA_MINIMA_MEMBROS = 1100;/);
  assert.match(app, /escolha === 'esconder' \|\| \(escolha !== 'mostrar' && window\.innerWidth < LARGURA_MINIMA_MEMBROS\)/);
  assert.match(app, /if \(ehCelular\(\)\) \{ document\.body\.classList\.remove\('membros-escondidos'\); return; \}/);
  assert.match(app, /window\.addEventListener\('resize', \(\) => \{ if \(!escolhaMembros\(\)\) aplicarVisibilidadeMembros\(\); \}\)/);
});

test('foco: campos de texto sem anel azul por cima da borda; caixas de marcar na cor do app', () => {
  assert.match(html, /textarea:focus-visible, select:focus-visible \{ outline: none; \}/);
  assert.match(html, /input\[type=checkbox\], input\[type=radio\] \{ accent-color: var\(--sinal\); \}/);
  // botões continuam com o anel de foco do teclado
  assert.match(html, /button:focus-visible, summary:focus-visible, \[tabindex\]:focus-visible \{ outline: 2px solid #8ab4ff/);
});

test('barra da chamada: soundboard, cinema e arquivo dentro do "➕ Mais" (botões antigos continuam, escondidos)', () => {
  assert.match(html, /id="btn-mais-rodape"/);
  for (const id of ['btn-soundboard-rodape', 'btn-cinema-rodape', 'btn-arquivo-rodape']) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.match(html, /\.fileira-icones-voz #btn-soundboard-rodape, \.fileira-icones-voz #btn-cinema-rodape, \.fileira-icones-voz #btn-arquivo-rodape \{ display: none !important; \}/);
  assert.match(app, /document\.getElementById\('btn-soundboard-rodape'\)\.click\(\)/);
  assert.match(app, /document\.getElementById\('btn-cinema-rodape'\)\.click\(\)/);
  assert.match(app, /document\.getElementById\('btn-arquivo-rodape'\)\.click\(\)/);
  assert.match(app, /\.\.\.\(ehCelular\(\) \? \[\] : \[\{ id: 'cinema'/); // no celular não tem cinema
});
