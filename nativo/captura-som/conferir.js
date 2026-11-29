'use strict';
// Roda sozinho antes do "npm run dist" (script "predist"): confere se o módulo de captura de som está
// na pasta, mostra o código de conferência (SHA-256) e avisa se ele não bate com o que o GitHub Actions gerou.
// Sem o arquivo, a versão sai mesmo assim, mas sem o "🎵 Transmitir som" (o app esconde o botão).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const pasta = __dirname;
const arquivo = path.join(pasta, 'captura_som.node');
const conferencia = path.join(pasta, 'captura_som.node.sha256');

if (!fs.existsSync(arquivo)) {
  console.warn('\n⚠️  captura_som.node NÃO está em nativo/captura-som/.');
  console.warn('    Esta versão vai sair SEM o "🎵 Transmitir som" e sem o som por programa na transmissão.');
  console.warn('    Para incluir: GitHub > Actions > "Captura de som (compilar)" > baixe o artefato e copie o captura_som.node pra essa pasta.\n');
  process.exit(0);
}
const hash = crypto.createHash('sha256').update(fs.readFileSync(arquivo)).digest('hex').toUpperCase();
console.log(`🎵 captura_som.node encontrado (${Math.round(fs.statSync(arquivo).size / 1024)} KB) — SHA-256 ${hash}`);
if (fs.existsSync(conferencia)) {
  const esperado = fs.readFileSync(conferencia, 'utf8').trim().toUpperCase();
  if (esperado && esperado !== hash) {
    console.error('\n❌ O captura_som.node NÃO bate com o captura_som.node.sha256 do GitHub Actions. Baixe de novo o artefato.\n');
    process.exit(1);
  }
  console.log('   confere com o captura_som.node.sha256 do GitHub Actions ✔');
}
