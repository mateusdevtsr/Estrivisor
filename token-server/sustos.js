'use strict';
// ============================================================
// Mensagem de susto: a equipe do Estrivisor (administradores e moderadores) manda uma imagem, com som
// opcional, que aparece em tela cheia por alguns segundos pra outra pessoa.
// - Cada pessoa pode desligar ("Receber mensagens de susto" em Configurações > Privacidade).
// - O susto espera no máximo 1 minuto pela pessoa; depois disso é jogado fora.
// - Imagem e som são conferidos pelo conteúdo (não pelo nome): PNG, JPEG, GIF ou WebP; MP3, OGG ou WAV.
// - Só fica na memória (nada é gravado em disco); a lista de quem desligou é gravada.
// ============================================================
const fs = require('fs');
const path = require('path');
const { lerComCopia } = require('./lerdados');
const crypto = require('crypto');

class ErroSusto extends Error {
  constructor(status, mensagem) { super(mensagem); this.status = status; }
}

const MAX_IMAGEM = 10 * 1024 * 1024; // GIF grande cabe
const MAX_SOM = 10 * 1024 * 1024;
// Os sustos esperando ficam na memória (no máximo 1 min). Teto pra memória do servidor não estourar
// se a equipe mandar muitos sustos grandes de uma vez.
const MAX_MEMORIA_PENDENTES = 200 * 1024 * 1024;
const VALIDADE_MS = 60 * 1000;
const ID_PESSOA = /^(discord|local):[A-Za-z0-9-]{1,40}$/;

function tipoDaImagem(b) {
  if (b.length > 8 && b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG') return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 6 && (b.toString('latin1', 0, 6) === 'GIF87a' || b.toString('latin1', 0, 6) === 'GIF89a')) return 'image/gif';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}
function tipoDoSom(b) {
  if (b.length > 3 && b.toString('latin1', 0, 3) === 'ID3') return 'audio/mpeg';
  if (b.length > 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'audio/mpeg';
  if (b.length > 4 && b.toString('latin1', 0, 4) === 'OggS') return 'audio/ogg';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WAVE') return 'audio/wav';
  return null;
}
// Aceita só base64 puro (sem "data:...;base64," na frente) e devolve o arquivo.
function deBase64(texto, max, nome) {
  if (typeof texto !== 'string' || !texto || !/^[A-Za-z0-9+/]+={0,2}$/.test(texto)) throw new ErroSusto(400, `${nome} inválida.`);
  if (texto.length > Math.ceil(max / 3) * 4 + 4) throw new ErroSusto(413, `${nome} grande demais.`);
  const b = Buffer.from(texto, 'base64');
  if (b.length > max) throw new ErroSusto(413, `${nome} grande demais.`);
  return b;
}

function criarSustos({ arquivo = null, agora = () => Date.now(), log = console } = {}) {
  let desligados = new Set();
  function tentarLer(caminho) {
    try { const d = JSON.parse(fs.readFileSync(caminho, 'utf8')); if (d && Array.isArray(d.desligados)) return d; } catch (e) { /* tenta a cópia */ }
    return null;
  }
  const lido = lerComCopia(arquivo, tentarLer, log);
  if (lido) desligados = new Set(lido.desligados.filter((u) => typeof u === 'string' && ID_PESSOA.test(u)));
  function gravar() {
    if (!arquivo) return;
    try {
      fs.mkdirSync(path.dirname(arquivo), { recursive: true });
      const tmp = arquivo + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ desligados: [...desligados] }));
      if (fs.existsSync(arquivo)) fs.copyFileSync(arquivo, arquivo + '.bak');
      fs.renameSync(tmp, arquivo);
    } catch (e) { log.error('[sustos] não consegui gravar:', e.message); }
  }

  const pendentes = new Map(); // para -> { id, de, deNome, imagem, tipoImagem, som, tipoSom, criadoEm }
  function limpar() {
    const t = agora();
    for (const [u, s] of pendentes) if (t - s.criadoEm > VALIDADE_MS) pendentes.delete(u);
  }

  const recebe = (usuario) => !desligados.has(usuario);
  function definirReceber(usuario, sim) {
    if (typeof usuario !== 'string' || !ID_PESSOA.test(usuario)) return;
    if (sim) desligados.delete(usuario); else { desligados.add(usuario); pendentes.delete(usuario); }
    gravar();
  }

  function enviar(de, para, { imagem, som = null, deNome = '' } = {}) {
    limpar();
    if (typeof para !== 'string' || !ID_PESSOA.test(para)) throw new ErroSusto(400, 'Pessoa inválida.');
    if (para === de) throw new ErroSusto(400, 'Use "Testar em mim" pra ver como fica.');
    if (!recebe(para)) throw new ErroSusto(409, 'Essa pessoa desligou as mensagens de susto.');
    const bImg = deBase64(imagem, MAX_IMAGEM, 'Imagem');
    const tipoImagem = tipoDaImagem(bImg);
    if (!tipoImagem) throw new ErroSusto(415, 'A imagem precisa ser PNG, JPG, GIF ou WebP.');
    let bSom = null, tipoSom = null;
    if (som !== null && som !== undefined && som !== '') {
      bSom = deBase64(som, MAX_SOM, 'O som');
      tipoSom = tipoDoSom(bSom);
      if (!tipoSom) throw new ErroSusto(415, 'O som precisa ser MP3, OGG ou WAV.');
    }
    const s = { id: crypto.randomBytes(12).toString('hex'), de, deNome: String(deNome).slice(0, 40), imagem: bImg, tipoImagem, som: bSom, tipoSom, criadoEm: agora() };
    let ocupado = bImg.length + (bSom ? bSom.length : 0);
    for (const [u, x] of pendentes) if (u !== para) ocupado += x.imagem.length + (x.som ? x.som.length : 0);
    if (ocupado > MAX_MEMORIA_PENDENTES) throw new ErroSusto(503, 'Tem sustos demais esperando agora. Tente de novo em 1 minuto.');
    pendentes.set(para, s); // um por pessoa: o mais novo substitui
    return { id: s.id };
  }

  // Tem susto esperando? (só o id: o conteúdo vem em "pegar")
  function pendenteDe(usuario) {
    limpar();
    const s = pendentes.get(usuario);
    return s && recebe(usuario) ? s.id : null;
  }
  // Entrega e apaga (cada susto aparece uma vez só).
  function pegar(id, usuario) {
    limpar();
    const s = pendentes.get(usuario);
    if (!s || s.id !== id || !recebe(usuario)) throw new ErroSusto(404, 'Susto não encontrado.');
    pendentes.delete(usuario);
    return {
      imagem: `data:${s.tipoImagem};base64,${s.imagem.toString('base64')}`,
      som: s.som ? `data:${s.tipoSom};base64,${s.som.toString('base64')}` : null,
      deNome: s.deNome,
    };
  }

  // Conta apagada: some da lista de quem desligou e perde o susto que estava esperando.
  function apagarDe(usuario) {
    pendentes.delete(usuario);
    if (desligados.delete(usuario)) gravar();
  }

  return { enviar, pendenteDe, pegar, recebe, definirReceber, apagarDe, _pendentes: () => pendentes };
}

module.exports = { criarSustos, ErroSusto, tipoDaImagem, tipoDoSom, MAX_IMAGEM, MAX_SOM };
