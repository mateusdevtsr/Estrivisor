'use strict';
// ============================================================
// Imagens, GIFs e prints enviados no chat. Os arquivos ficam em disco (uma pasta por conversa, nomeada por um
// hash da chave da conversa); a mensagem só guarda { id, tipo, bytes }. O formato é conferido pelo CONTEÚDO
// (PNG, JPEG, GIF, WEBP) — SVG e qualquer outra coisa é recusado. O servidor nunca decodifica nem executa nada.
// Quem pode ver é decidido pela rota (membro do canal / participante da DM); aqui só se guarda e entrega.
// ============================================================
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_BYTES = 6 * 1024 * 1024;
const MAX_BASE64 = Math.ceil(MAX_BYTES * 4 / 3) + 8;
const MAX_MINI = 300 * 1024;              // versão compacta que o app manda junto
const ID_IMAGEM = /^[0-9a-f]{16}$/;

class ErroImagens extends Error {
  constructor(status, mensagem) { super(mensagem); this.status = status; }
}

// Descobre o formato pelos primeiros bytes. Devolve o tipo MIME ou null.
function tipoDaImagem(b) {
  if (!Buffer.isBuffer(b) || b.length < 16) return null;
  const txt = (i, n) => b.toString('latin1', i, i + n);
  if (b[0] === 0x89 && txt(1, 3) === 'PNG' && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (txt(0, 6) === 'GIF87a' || txt(0, 6) === 'GIF89a') return 'image/gif';
  if (txt(0, 4) === 'RIFF' && txt(8, 4) === 'WEBP') return 'image/webp';
  return null;
}

// teto = espaço máximo (bytes) para todas as imagens. Ao passar dele, NADA é apagado: as originais mais antigas
// são trocadas pela versão compacta (alguns KB) que o app mandou junto no envio. A imagem continua abrindo.
// Só quando não há mais o que compactar é que novos envios são recusados.
function criarImagens({ pasta = null, log = console, teto = 10 * 1024 * 1024 * 1024, agora = () => Date.now() } = {}) {
  const hashDe = (chave) => crypto.createHash('sha1').update(String(chave)).digest('hex').slice(0, 20);
  const pastaDe = (chave) => path.join(pasta, hashDe(chave));
  const arquivoDe = (chave, id) => path.join(pastaDe(chave), id + '.bin');
  const miniDe = (chave, id) => path.join(pastaDe(chave), id + '.min');

  // Índice em memória: "pasta/id" -> { bin, min (bytes; 0 = não tem), ts }. Montado lendo o disco ao iniciar.
  const indice = new Map();
  let uso = 0;
  const entrada = (ref) => { let e = indice.get(ref); if (!e) { e = { bin: 0, min: 0, ts: agora() }; indice.set(ref, e); } return e; };
  if (pasta) {
    try {
      for (const sub of fs.readdirSync(pasta, { withFileTypes: true })) {
        if (!sub.isDirectory() || !/^[0-9a-f]{20}$/.test(sub.name)) continue;
        for (const nome of fs.readdirSync(path.join(pasta, sub.name))) {
          const m = /^([0-9a-f]{16})\.(bin|min)$/.exec(nome);
          if (!m) continue;
          const st = fs.statSync(path.join(pasta, sub.name, nome));
          const e = entrada(sub.name + '/' + m[1]);
          e[m[2]] = st.size; uso += st.size;
          if (m[2] === 'bin' || !e.bin) e.ts = st.mtimeMs;
        }
      }
    } catch (e) { /* pasta ainda não existe */ }
  }

  function decodificar(base64, max) {
    if (typeof base64 !== 'string' || !base64.length || base64.length > Math.ceil(max * 4 / 3) + 8 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null;
    const bytes = Buffer.from(base64, 'base64');
    return bytes.length && bytes.length <= max ? bytes : null;
  }

  // Troca a original pela compacta (se houver). Devolve true se liberou espaço.
  function compactarRef(ref) {
    const e = indice.get(ref);
    if (!e || !e.bin || !e.min) return false;
    try { fs.unlinkSync(path.join(pasta, ref + '.bin')); } catch (err) { return false; }
    uso -= e.bin; e.bin = 0;
    return true;
  }
  function compactar(chave, imagem) {
    if (!pasta || !imagem || !ID_IMAGEM.test(imagem.id)) return false;
    return compactarRef(hashDe(chave) + '/' + imagem.id);
  }
  // Libera espaço até caber "extra" bytes abaixo do teto, compactando das mais antigas pras mais novas.
  function abrirEspaco(extra) {
    if (uso + extra <= teto) return true;
    const alvo = teto * 0.9 - extra;
    const candidatas = [...indice.entries()].filter(([, e]) => e.bin && e.min && e.bin > e.min).sort((a, b) => a[1].ts - b[1].ts);
    let feitas = 0;
    for (const [ref] of candidatas) {
      if (uso <= alvo) break;
      if (compactarRef(ref)) feitas++;
    }
    if (feitas && typeof log.log === 'function') log.log(`[imagens] espaço no limite: ${feitas} imagem(ns) antiga(s) passaram para a versão compacta.`);
    return uso + extra <= teto;
  }

  // base64Mini (opcional) = versão compacta feita pelo app (até 300 KB). Se vier ruim, é só ignorada.
  function guardar(chave, base64, base64Mini) {
    if (!pasta) throw new ErroImagens(500, 'Imagens indisponíveis.');
    const bytes = decodificar(base64, MAX_BYTES);
    if (!bytes) throw new ErroImagens(400, 'Imagem inválida ou grande demais (máximo 6 MB).');
    const tipo = tipoDaImagem(bytes);
    if (!tipo) throw new ErroImagens(400, 'Formato não aceito. Use PNG, JPG, GIF ou WEBP.');
    let mini = decodificar(base64Mini, MAX_MINI);
    if (mini && (!tipoDaImagem(mini) || mini.length >= bytes.length)) mini = null;
    if (!abrirEspaco(bytes.length + (mini ? mini.length : 0))) {
      throw new ErroImagens(507, 'O servidor está sem espaço para imagens. Avise o dono do Estrivisor.');
    }
    const id = crypto.randomBytes(8).toString('hex');
    try {
      fs.mkdirSync(pastaDe(chave), { recursive: true });
      fs.writeFileSync(arquivoDe(chave, id), bytes);
      if (mini) fs.writeFileSync(miniDe(chave, id), mini);
    } catch (e) { log.error('[imagens] não consegui gravar:', e.message); throw new ErroImagens(500, 'Não consegui guardar a imagem.'); }
    const e = entrada(hashDe(chave) + '/' + id);
    e.bin = bytes.length; e.min = mini ? mini.length : 0; e.ts = agora();
    uso += e.bin + e.min;
    return { id, tipo, bytes: bytes.length };
  }

  // Entrega a original; se ela já foi compactada, entrega a versão compacta (com "compactada: true").
  function obter(chave, imagem) {
    if (!pasta || !imagem || !ID_IMAGEM.test(imagem.id)) throw new ErroImagens(404, 'Imagem não encontrada.');
    try { return { tipo: imagem.tipo, bytes: imagem.bytes, dados: fs.readFileSync(arquivoDe(chave, imagem.id)).toString('base64') }; }
    catch (e) { /* tenta a compacta */ }
    try {
      const mini = fs.readFileSync(miniDe(chave, imagem.id));
      const tipo = tipoDaImagem(mini);
      if (!tipo) throw new Error('compacta inválida');
      return { tipo, bytes: mini.length, dados: mini.toString('base64'), compactada: true };
    } catch (e) { throw new ErroImagens(404, 'Imagem não encontrada.'); }
  }

  function remover(chave, imagem) {
    if (!pasta || !imagem || !ID_IMAGEM.test(imagem.id)) return;
    const ref = hashDe(chave) + '/' + imagem.id;
    const e = indice.get(ref);
    if (e) { uso -= e.bin + e.min; indice.delete(ref); }
    try { fs.unlinkSync(arquivoDe(chave, imagem.id)); } catch (err) { /* já não existia */ }
    try { fs.unlinkSync(miniDe(chave, imagem.id)); } catch (err) { /* não tinha */ }
    try { fs.rmdirSync(pastaDe(chave)); } catch (err) { /* ainda tem outras (ou já foi) */ }
  }

  // Pro painel: quanto espaço as imagens ocupam.
  function situacao() {
    let originais = 0, compactadas = 0;
    for (const e of indice.values()) { if (e.bin) originais++; else if (e.min) compactadas++; }
    return { bytes: Math.max(0, uso), teto, originais, compactadas };
  }

  // Espaço de UMA conversa (pro painel) e compactação de todas as originais dela que têm versão compacta.
  function usoDe(chave) {
    const prefixo = hashDe(chave) + '/';
    let bytes = 0, originais = 0, compactadas = 0;
    for (const [ref, e] of indice) {
      if (!ref.startsWith(prefixo)) continue;
      bytes += e.bin + e.min;
      if (e.bin) originais++; else if (e.min) compactadas++;
    }
    return { bytes, originais, compactadas };
  }
  function compactarConversa(chave) {
    const prefixo = hashDe(chave) + '/';
    let feitas = 0, liberado = 0;
    for (const [ref, e] of [...indice.entries()]) {
      if (!ref.startsWith(prefixo) || !e.bin || !e.min) continue;
      const antes = e.bin;
      if (compactarRef(ref)) { feitas++; liberado += antes; }
    }
    return { feitas, liberado };
  }

  return { guardar, obter, remover, compactar, situacao, usoDe, compactarConversa };
}

module.exports = { criarImagens, ErroImagens, tipoDaImagem, MAX_BYTES, MAX_BASE64, MAX_MINI };
