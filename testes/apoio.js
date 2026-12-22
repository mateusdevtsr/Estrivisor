'use strict';
// Apoio dos testes: onde fica cada pasta do app e o que vai no instalador.
const fs = require('fs');
const path = require('path');

const RAIZ = path.join(__dirname, '..');
const TELA = path.join(RAIZ, 'app', 'tela');
const ler = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');

// Verdadeiro se o arquivo existe e a lista "build.files" do package.json leva ele pro instalador.
// podeFaltar: não exige o arquivo na pasta (o captura_som.node não fica no GitHub; quem confere é o "npm run dist").
// (A última regra que combina é a que vale; "!" na frente tira do instalador.)
function vaiNoInstalador(arquivo, { podeFaltar = false } = {}) {
  if (!podeFaltar && !fs.existsSync(path.join(RAIZ, arquivo))) return false;
  let vai = false;
  for (const regra of JSON.parse(ler('package.json')).build.files) {
    const tira = regra.startsWith('!');
    if (path.posix.matchesGlob(arquivo, tira ? regra.slice(1) : regra)) vai = !tira;
  }
  return vai;
}

module.exports = { RAIZ, TELA, ler, vaiNoInstalador };
