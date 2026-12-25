'use strict';
// ============================================================
// Leitura dos arquivos de dados (JSON) quando o servidor liga.
//
// Cada arquivo tem ao lado a cópia da gravação anterior (.bak). Se o principal estiver estragado, vale a cópia;
// se os dois estiverem, aquela parte começa vazia. Nos dois casos o arquivo ruim fica GUARDADO ao lado
// (antes a próxima gravação passava por cima dele e não dava mais para salvar nada):
//   conversas.json.corrompido-<data>          o principal estava ruim e a cópia salvou
//   conversas.json.corrompido-<data>-vazio    a cópia também estava ruim: começou vazio
// O Resumo do painel do administrador avisa por 30 dias (veja listarEstragados).
// ============================================================
const fs = require('fs');
const path = require('path');

const AVISAR_POR_MS = 30 * 24 * 60 * 60 * 1000;
const NOME = /^([\w.-]+\.json)(\.bak)?\.corrompido-\d+(-vazio)?$/;

// A data no nome é a do próprio arquivo ruim: ligar o servidor várias vezes não cria várias cópias dele.
function guardar(caminho, sufixo, log) {
  let quando = Date.now();
  try { quando = Math.round(fs.statSync(caminho).mtimeMs); } catch (e) { /* usa a hora de agora */ }
  const destino = `${caminho}.corrompido-${quando}${sufixo}`;
  if (fs.existsSync(destino)) return path.basename(destino);
  try { fs.copyFileSync(caminho, destino); } catch (e) {
    // Disco cheio ou arquivo sem permissão de leitura: troca o nome dele (não precisa de espaço nem de ler).
    try { fs.renameSync(caminho, destino); } catch (x) { log.error(`[dados] não consegui guardar o arquivo estragado ${path.basename(caminho)}:`, x.message); return ''; }
  }
  return path.basename(destino);
}

// tentarLer(caminho) devolve os dados, ou null se o arquivo não servir (nunca dá erro).
// Devolve os dados do principal ou da cópia; null = não existe nada, ou os dois estão estragados.
function lerComCopia(arquivo, tentarLer, log = console) {
  if (!arquivo) return null;
  const copia = arquivo + '.bak';
  const temPrincipal = fs.existsSync(arquivo);
  if (!temPrincipal && !fs.existsSync(copia)) return null; // primeira vez
  const lido = temPrincipal ? tentarLer(arquivo) : null;
  if (lido) return lido;

  const nome = path.basename(arquivo);
  const daCopia = fs.existsSync(copia) ? tentarLer(copia) : null;
  const guardado = temPrincipal ? guardar(arquivo, daCopia ? '' : '-vazio', log) : '';
  if (daCopia) {
    // A cópia boa vira o principal já: senão a próxima gravação copiava o arquivo ruim por cima da cópia boa.
    try { fs.copyFileSync(copia, arquivo + '.tmp'); fs.renameSync(arquivo + '.tmp', arquivo); } catch (e) { log.error(`[dados] ${nome}:`, e.message); }
    log.error(`[dados] ${nome} ${temPrincipal ? 'estava estragado' : 'tinha sumido'}: voltou pela cópia anterior.${guardado ? ' O original está em ' + guardado : ''}`);
    return daCopia;
  }
  if (fs.existsSync(copia)) guardar(copia, '-vazio', log);
  log.error(`[dados] ${nome} está ilegível, e a cópia também: esta parte começa VAZIA. ${guardado ? 'O original está em ' + guardado + '. ' : ''}Para recuperar, use o backup.`);
  return null;
}

// Arquivos estragados guardados nas pastas: [{ arquivo, vazio, ts }], do mais novo para o mais antigo.
function listarEstragados(pastas, agora = Date.now()) {
  const saida = [];
  for (const pasta of pastas) {
    let nomes = [];
    try { nomes = fs.readdirSync(pasta); } catch (e) { continue; }
    for (const n of nomes) {
      const m = NOME.exec(n);
      if (!m || m[2]) continue; // a cópia (.bak) ruim acompanha o principal: conta uma vez só
      let ts = 0;
      try { ts = Math.round(fs.statSync(path.join(pasta, n)).mtimeMs); } catch (e) { continue; }
      if (agora - ts < AVISAR_POR_MS) saida.push({ arquivo: m[1], vazio: Boolean(m[3]), ts });
    }
  }
  return saida.sort((a, b) => b.ts - a.ts).slice(0, 10);
}

module.exports = { lerComCopia, listarEstragados };
