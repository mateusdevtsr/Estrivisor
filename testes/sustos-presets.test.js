'use strict';
// Presets de susto: guardados neste computador (IndexedDB), conferidos ao ler, com limite e apagar em 2 cliques.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const app = fs.readFileSync(path.join(__dirname, '..', 'app/tela/estrivisor-app.js'), 'utf8');

test('presets de susto: banco local, só volta o que é válido, limite e nome curto', () => {
  assert.match(app, /indexedDB\.open\('estrivisor-sustos', 1\)/);
  assert.match(app, /const LIMITE_PRESETS_SUSTO = 30;/);
  assert.match(app, /typeof p\.imagem === 'string' && SUSTO_IMAGEM\.test\(p\.imagem\)/);
  assert.match(app, /p\.som === null \|\| \(typeof p\.som === 'string' && SUSTO_SOM\.test\(p\.som\)\)/);
  assert.match(app, /\.slice\(0, 30\);\s*\n\s*if \(!nome\) \{ erro\.textContent = 'Dê um nome pro preset\.'/);
});

test('presets de susto: nome do preset entra como texto (nunca HTML) e apagar pede confirmação', () => {
  assert.match(app, /nome\.textContent = \(p\.som \? '🔊 ' : ''\) \+ p\.nome;/);
  assert.match(app, /if \(apagar\.dataset\.confirmar !== '1'\) \{/);
  assert.doesNotMatch(app, /innerHTML[^;\n]*p\.nome/);
});

test('susto: imagem e som até 10 MB no app, na janela do susto e com tempo maior pra mandar/baixar', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'app/principal/main.js'), 'utf8');
  assert.match(app, /const max = 10 \* 1024 \* 1024;/);
  assert.match(app, /até 10 MB\)<input type="file" accept="image/);
  assert.match(main, /d\.imagem\.length > 14 \* 1024 \* 1024/);
  assert.match(main, /d\.som\.length <= 14 \* 1024 \* 1024/);
  assert.match(main, /\/\\\/admin\\\/sustos\$\/\.test\(caminho\) \? 180000/);
});
