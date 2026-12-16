'use strict';
// ============================================================
// Sons do servidor (soundboard compartilhado): cada servidor tem uma lista de sons curtos que qualquer membro
// pode tocar na chamada. Os arquivos ficam em disco (uma pasta por servidor); a lista fica num JSON pequeno.
// Limites: 20 sons por servidor, 140 KB por som, só mp3/ogg/wav/webm/m4a (conferido pelo CONTEÚDO do arquivo,
// não pelo nome nem pelo tipo que o app diz). O servidor nunca executa nem decodifica nada: só guarda e entrega.
// ============================================================
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_SONS = 20;
const MAX_BYTES = 140 * 1024;
const MAX_SEGUNDOS = 6;
const MAX_NOME = 24;
const ID_SERVIDOR = /^s[0-9a-f]{10}$/;
const ID_SOM = /^[0-9a-f]{12}$/;
const PERIGOSOS = /[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩﻿]/g;

class ErroSons extends Error {
  constructor(status, mensagem) { super(mensagem); this.status = status; }
}

// Descobre o formato pelos primeiros bytes. Devolve o tipo MIME ou null.
function tipoDoArquivo(b) {
  if (b.length < 12) return null;
  const txt = (i, n) => b.toString('latin1', i, i + n);
  if (txt(0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
  if (txt(0, 4) === 'OggS') return 'audio/ogg';
  if (txt(0, 4) === 'RIFF' && txt(8, 4) === 'WAVE') return 'audio/wav';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'audio/webm';
  if (txt(4, 4) === 'ftyp') return 'audio/mp4';
  return null;
}

function criarSons({ pasta = null, agora = () => Date.now(), log = console } = {}) {
  let dados = { versao: 1, servidores: {} };
  const indice = pasta ? path.join(pasta, 'indice.json') : null;

  function tentarLer(caminho) {
    try {
      const lido = JSON.parse(fs.readFileSync(caminho, 'utf8'));
      if (lido && typeof lido === 'object' && lido.servidores && typeof lido.servidores === 'object') return lido;
    } catch (e) { /* tenta a cópia */ }
    return null;
  }
  if (indice && fs.existsSync(indice)) {
    const lido = tentarLer(indice) || (fs.existsSync(indice + '.bak') ? tentarLer(indice + '.bak') : null);
    if (lido) dados = lido; else log.error('[sons] índice ilegível; a lista de sons começa vazia.');
  }
  function gravarIndice() {
    if (!indice) return;
    try {
      fs.mkdirSync(pasta, { recursive: true });
      const tmp = indice + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(dados));
      if (fs.existsSync(indice)) fs.copyFileSync(indice, indice + '.bak');
      fs.renameSync(tmp, indice);
    } catch (e) { log.error('[sons] não consegui gravar o índice:', e.message); throw new ErroSons(500, 'Não consegui guardar o som.'); }
  }

  const lista = (sid) => (Object.prototype.hasOwnProperty.call(dados.servidores, sid) ? dados.servidores[sid] : []);
  const arquivoDe = (sid, id) => path.join(pasta, sid, id + '.bin');
  const publico = (s) => ({ id: s.id, nome: s.nome, por: s.por, porNome: s.porNome, ts: s.ts, tipo: s.tipo, bytes: s.bytes, segundos: s.segundos });

  function listar(sid) {
    if (!ID_SERVIDOR.test(sid)) return [];
    return lista(sid).map(publico);
  }

  function adicionar(sid, { usuario, usuarioNome, nome, dados: base64, segundos }) {
    if (!pasta) throw new ErroSons(500, 'Sons indisponíveis.');
    if (!ID_SERVIDOR.test(sid)) throw new ErroSons(400, 'Servidor inválido.');
    const nomeLimpo = String(nome || '').replace(PERIGOSOS, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NOME);
    if (!nomeLimpo) throw new ErroSons(400, 'Dê um nome ao som.');
    const seg = Number(segundos);
    if (!Number.isFinite(seg) || seg <= 0 || seg > MAX_SEGUNDOS + 0.2) throw new ErroSons(400, `O som pode ter no máximo ${MAX_SEGUNDOS} segundos.`);
    if (typeof base64 !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length > Math.ceil(MAX_BYTES * 4 / 3) + 8) throw new ErroSons(400, 'Arquivo de som inválido ou grande demais (máximo 140 KB).');
    const bytes = Buffer.from(base64, 'base64');
    if (!bytes.length || bytes.length > MAX_BYTES) throw new ErroSons(400, 'O som pode ter no máximo 140 KB.');
    const tipo = tipoDoArquivo(bytes);
    if (!tipo) throw new ErroSons(400, 'Formato não aceito. Use mp3, ogg, webm ou m4a.');
    const atuais = lista(sid);
    if (atuais.length >= MAX_SONS) throw new ErroSons(409, `Este servidor já tem ${MAX_SONS} sons. Apague algum antes.`);
    const id = crypto.randomBytes(6).toString('hex');
    fs.mkdirSync(path.join(pasta, sid), { recursive: true });
    fs.writeFileSync(arquivoDe(sid, id), bytes);
    const som = { id, nome: nomeLimpo, por: usuario, porNome: String(usuarioNome || '').slice(0, 40), ts: agora(), tipo, bytes: bytes.length, segundos: Math.round(Math.min(seg, MAX_SEGUNDOS) * 10) / 10 };
    const antes = dados.servidores[sid];
    dados.servidores[sid] = atuais.concat([som]);
    try { gravarIndice(); } catch (e) { dados.servidores[sid] = antes; try { fs.unlinkSync(arquivoDe(sid, id)); } catch (x) { /* ok */ } if (!antes) delete dados.servidores[sid]; throw e; }
    return publico(som);
  }

  function obter(sid, id) {
    if (!ID_SERVIDOR.test(sid) || !ID_SOM.test(id)) throw new ErroSons(404, 'Som não encontrado.');
    const som = lista(sid).find((s) => s.id === id);
    if (!som) throw new ErroSons(404, 'Som não encontrado.');
    try { return { som: publico(som), dados: fs.readFileSync(arquivoDe(sid, id)).toString('base64') }; }
    catch (e) { throw new ErroSons(404, 'Som não encontrado.'); }
  }

  function remover(sid, id) {
    try { fs.unlinkSync(arquivoDe(sid, id)); } catch (e) { /* já não existia */ }
  }
  function apagar(sid, id, usuario, podeApagarQualquer = false) {
    if (!ID_SERVIDOR.test(sid) || !ID_SOM.test(id)) throw new ErroSons(404, 'Som não encontrado.');
    const atuais = lista(sid);
    const som = atuais.find((s) => s.id === id);
    if (!som) throw new ErroSons(404, 'Som não encontrado.');
    if (som.por !== usuario && !podeApagarQualquer) throw new ErroSons(403, 'Só quem enviou o som (ou o dono do servidor) pode apagar.');
    dados.servidores[sid] = atuais.filter((s) => s.id !== id);
    gravarIndice();
    remover(sid, id);
    return { ok: true };
  }

  function apagarServidor(sid) {
    if (!ID_SERVIDOR.test(sid)) return;
    if (Object.prototype.hasOwnProperty.call(dados.servidores, sid)) { delete dados.servidores[sid]; gravarIndice(); }
    if (pasta) { try { fs.rmSync(path.join(pasta, sid), { recursive: true, force: true }); } catch (e) { /* ok */ } }
  }
  // Conta apagada: tira os sons que a pessoa enviou, em todos os servidores. Devolve quantos.
  function apagarDe(usuario) {
    let n = 0;
    for (const [sid, sons] of Object.entries(dados.servidores)) {
      const meus = sons.filter((s) => s.por === usuario);
      if (!meus.length) continue;
      dados.servidores[sid] = sons.filter((s) => s.por !== usuario);
      meus.forEach((s) => remover(sid, s.id));
      n += meus.length;
    }
    if (n) gravarIndice();
    return n;
  }
  const exportarDe = (usuario) => Object.values(dados.servidores).flat().filter((s) => s.por === usuario).map((s) => ({ nome: s.nome, ts: s.ts, bytes: s.bytes }));

  return { listar, adicionar, obter, apagar, apagarServidor, apagarDe, exportarDe };
}

module.exports = { criarSons, ErroSons, tipoDoArquivo, MAX_SONS, MAX_BYTES, MAX_SEGUNDOS };
