'use strict';
// Todo painel que abre tem um X visível para fechar.
const test = require('node:test'); const assert = require('node:assert'); const { ler } = require('./apoio');
const html = ler('app/tela/index.html'); const app = ler('app/tela/estrivisor-app.js');
test('cada janela com botão de fechar ou cancelar tem um X', () => {
  const comX = new Set([...app.matchAll(/\['([\w-]+)', '([\w-]+-(?:fechar|cancelar))'\]/g)].map((m) => m[1]));
  // Estas têm o X (ou um Fechar grande) sempre à vista no topo, ou são telas inteiras.
  const outras = { 'tela-medalhas': 1, 'tela-semana': 1, 'tela-amigos': 1, 'modal-config': 1, 'tela-inicio': 1, 'tela-fimdeano': 1, 'tela-login': 1, 'tela-termos': 1 };
  for (const [, id] of html.matchAll(/<div id="([\w-]+)" class="tela-login[^"]*"[^>]*role="dialog"/g)) assert.ok(comX.has(id) || outras[id], id + ' não tem X');
  for (const [, , botao] of app.matchAll(/\['([\w-]+)', '([\w-]+-(?:fechar|cancelar))'\]/g)) assert.ok(html.includes(`id="${botao}"`), botao);
});
test('os painéis pequenos também', () => { for (const id of ['pop-fechar', 'soundboard-fechar', 'medalhas-fechar', 'semana-fechar']) assert.match(html, new RegExp(`id="${id}" class="x-fechar"`)); assert.strictEqual(app.split('botaoX(fecharSeletorReacao)').length, 3); });
