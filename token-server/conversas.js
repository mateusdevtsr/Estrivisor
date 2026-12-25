'use strict';
// ============================================================
// Mensagens de texto (canais dos servidores e conversas privadas).
//
// Cada conversa tem uma "chave" (ex.: "c:s1a2b3c4d5:geral-texto" ou "d:discord:1|discord:2")
// e uma lista de mensagens numeradas (seq 1, 2, 3...). O app guarda o último número que
// viu e pergunta "o que veio depois do N?". Ficam no disco (gravação segura: arquivo
// temporário + cópia .bak + troca de nome) e cada conversa guarda só as últimas
// MAX_MENSAGENS, pra o arquivo não crescer pra sempre.
// ============================================================
const fs = require('fs');
const path = require('path');
const { lerComCopia } = require('./lerdados');

const MAX_MENSAGENS = 1000;   // por conversa
const MAX_TEXTO = 2000;
const GRAVAR_APOS_MS = 1500;
// Reações: só estes emojis (uma lista fixa evita texto estranho escondido numa "reação").
const { emoteDoCodigo } = require('./conquistas');
const EMOJIS_REACAO = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '🎉', '👀', '💀', '😡', '✅'];
const MAX_REACOES_DIFERENTES = 10; // por mensagem
const MAX_IMAGENS_CONVERSA = 100;  // por conversa: passando disso, as mais antigas ficam só na versão compacta

// Tira caracteres de controle e os invisíveis que invertem/escondem texto (mantém as quebras de linha).
const PERIGOSOS_MSG = /[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
function limparMensagem(texto) {
  if (typeof texto !== 'string') return '';
  return texto.replace(/\r\n?/g, '\n').replace(PERIGOSOS_MSG, '').replace(/\n{4,}/g, '\n\n\n').slice(0, MAX_TEXTO);
}

class ErroConversa extends Error {
  constructor(status, mensagem) { super(mensagem); this.status = status; }
}

function criarConversas({ arquivo = null, agora = () => Date.now(), log = console, gravarApos = GRAVAR_APOS_MS, aoRemoverImagem = () => {}, aoCompactarImagem = () => false } = {}) {
  let dados = { versao: 1, conversas: {} };
  let sujo = false;
  let relogio = null;

  function tentarLer(caminho) {
    try {
      const lido = JSON.parse(fs.readFileSync(caminho, 'utf8'));
      if (lido && typeof lido === 'object' && lido.conversas && typeof lido.conversas === 'object') return lido;
    } catch (e) { /* cai no return abaixo */ }
    return null;
  }
  dados = lerComCopia(arquivo, tentarLer, log) || dados;

  function gravarAgora() {
    if (relogio) { clearTimeout(relogio); relogio = null; }
    if (!sujo || !arquivo) { sujo = false; return; }
    try {
      fs.mkdirSync(path.dirname(arquivo), { recursive: true });
      const temporario = arquivo + '.tmp';
      fs.writeFileSync(temporario, JSON.stringify(dados));
      if (fs.existsSync(arquivo)) fs.copyFileSync(arquivo, arquivo + '.bak');
      fs.renameSync(temporario, arquivo);
      sujo = false;
    } catch (e) {
      log.error('[conversas] não consegui gravar (tento de novo em 30 s):', e.message);
      if (!relogio) { relogio = setTimeout(gravarAgora, 30000); if (relogio.unref) relogio.unref(); }
    }
  }
  function marcarSujo() {
    sujo = true;
    if (!relogio && arquivo) { relogio = setTimeout(gravarAgora, gravarApos); if (relogio.unref) relogio.unref(); }
  }

  const conversa = (chave) => dados.conversas[chave] || null;

  // Apaga do disco a imagem de cada mensagem da lista (se tiver).
  function soltarImagens(chave, msgs) {
    for (const m of msgs) if (m.imagem) { try { aoRemoverImagem(chave, m.imagem); } catch (e) { log.error('[conversas] imagem:', e.message); } }
  }

  // "imagem" = { id, tipo, bytes } já guardada pelo imagensservidor; com imagem, o texto pode ficar vazio (legenda).
  // "medalha" = { id, nivel, usuario }: aviso do Estrivisor de que alguém ganhou uma medalha.
  function enviar(chave, { usuario, nome, avatar, texto, imagem = null, medalha = null }) {
    const t = limparMensagem(texto);
    if (!t.trim() && !imagem) throw new ErroConversa(400, 'Escreva alguma coisa.');
    const c = dados.conversas[chave] || (dados.conversas[chave] = { seq: 0, msgs: [] });
    c.seq++;
    const msg = { seq: c.seq, usuario, nome: String(nome || '').slice(0, 40), avatar: avatar || '', texto: t, ts: agora() };
    if (medalha) msg.medalha = { id: medalha.id, nivel: medalha.nivel, usuario: medalha.usuario };
    if (imagem) {
      msg.imagem = { id: imagem.id, tipo: imagem.tipo, bytes: imagem.bytes };
      if (imagem.w && imagem.h) { msg.imagem.w = imagem.w; msg.imagem.h = imagem.h; } // tamanho em pixels (o app usa pra reservar o espaço)
    }
    c.msgs.push(msg);
    if (c.msgs.length > MAX_MENSAGENS) soltarImagens(chave, c.msgs.splice(0, c.msgs.length - MAX_MENSAGENS));
    if (imagem) {
      const comImagem = c.msgs.filter((m) => m.imagem);
      // Passou de 100 imagens na conversa: as mais antigas ficam só na versão compacta (nada é apagado).
      for (const velha of comImagem.slice(0, Math.max(0, comImagem.length - MAX_IMAGENS_CONVERSA))) {
        if (velha.imagem.compacta) continue;
        try { if (aoCompactarImagem(chave, velha.imagem)) velha.imagem.compacta = true; } catch (e) { log.error('[conversas] imagem:', e.message); }
      }
    }
    marcarSujo();
    return { ...msg };
  }

  // depois: só as mais novas que esse número. antes: as anteriores a esse número (rolar pra cima).
  // Sem nenhum dos dois: as últimas "limite".
  function listar(chave, { depois, antes, limite = 50 } = {}) {
    const c = conversa(chave);
    if (!c) return { mensagens: [], ultimaSeq: 0, temMais: false };
    const lim = Math.max(1, Math.min(100, Number(limite) || 50));
    let lista;
    let temMais = false;
    if (Number.isFinite(depois)) {
      lista = c.msgs.filter((m) => m.seq > depois).slice(0, 200);
    } else if (Number.isFinite(antes)) {
      const anteriores = c.msgs.filter((m) => m.seq < antes);
      temMais = anteriores.length > lim;
      lista = anteriores.slice(-lim);
    } else {
      temMais = c.msgs.length > lim;
      lista = c.msgs.slice(-lim);
    }
    return { mensagens: lista.map((m) => ({ ...m })), ultimaSeq: c.seq, temMais };
  }

  function editar(chave, seq, usuario, texto) {
    const c = conversa(chave);
    const msg = c && c.msgs.find((m) => m.seq === seq);
    if (!msg) throw new ErroConversa(404, 'Mensagem não encontrada.');
    if (msg.usuario !== usuario) throw new ErroConversa(403, 'Você só pode editar as suas mensagens.');
    const t = limparMensagem(texto);
    if (!t.trim() && !msg.imagem) throw new ErroConversa(400, 'Escreva alguma coisa.');
    msg.texto = t;
    msg.editadoEm = agora();
    marcarSujo();
    return { ...msg };
  }

  // Quem escreveu apaga a sua; "podeApagarQualquer" é o dono do servidor (moderação).
  function apagar(chave, seq, usuario, podeApagarQualquer = false) {
    const c = conversa(chave);
    const i = c ? c.msgs.findIndex((m) => m.seq === seq) : -1;
    if (i < 0) throw new ErroConversa(404, 'Mensagem não encontrada.');
    if (c.msgs[i].usuario !== usuario && !podeApagarQualquer) throw new ErroConversa(403, 'Você não pode apagar esta mensagem.');
    soltarImagens(chave, c.msgs.splice(i, 1));
    marcarSujo();
    return { ok: true };
  }

  // Liga/desliga a reação da pessoa. Devolve a mensagem atualizada.
  function reagir(chave, seq, usuario, emoji) {
    if (!EMOJIS_REACAO.includes(emoji) && !(typeof emoji === 'string' && emoji === emoji.trim() && emoteDoCodigo(emoji))) throw new ErroConversa(400, 'Reação inválida.');
    const c = conversa(chave);
    const msg = c && c.msgs.find((m) => m.seq === seq);
    if (!msg) throw new ErroConversa(404, 'Mensagem não encontrada.');
    const r = msg.reacoes || (msg.reacoes = {});
    const lista = r[emoji] || [];
    const i = lista.indexOf(usuario);
    if (i >= 0) {
      lista.splice(i, 1);
      if (lista.length) r[emoji] = lista; else delete r[emoji];
    } else {
      if (!r[emoji] && Object.keys(r).length >= MAX_REACOES_DIFERENTES) throw new ErroConversa(400, 'Essa mensagem já tem reações demais.');
      lista.push(usuario);
      r[emoji] = lista;
    }
    if (!Object.keys(r).length) delete msg.reacoes;
    marcarSujo();
    return { ...msg };
  }

  // A mensagem "seq" e até "n" de cada lado (usado pelas denúncias).
  function contexto(chave, seq, n = 5) {
    const c = conversa(chave);
    const i = c ? c.msgs.findIndex((m) => m.seq === seq) : -1;
    if (i < 0) return null;
    return c.msgs.slice(Math.max(0, i - n), i + n + 1).map((m) => ({ ...m }));
  }

  // A mensagem inteira (com a referência da imagem), ou null.
  function mensagem(chave, seq) {
    const c = conversa(chave);
    const m = c && c.msgs.find((x) => x.seq === seq);
    return m ? { ...m } : null;
  }

  const ultimaSeq = (chave) => (conversa(chave) ? conversa(chave).seq : 0);

  function apagarConversa(chave) {
    if (dados.conversas[chave]) { soltarImagens(chave, dados.conversas[chave].msgs); delete dados.conversas[chave]; marcarSujo(); }
  }
  function apagarPrefixo(prefixo) {
    let mudou = false;
    for (const chave of Object.keys(dados.conversas)) {
      if (chave.startsWith(prefixo)) { soltarImagens(chave, dados.conversas[chave].msgs); delete dados.conversas[chave]; mudou = true; }
    }
    if (mudou) marcarSujo();
  }

  // Tudo que a pessoa escreveu, por conversa (pra exportar os dados dela).
  function exportarDe(usuario) {
    const saida = [];
    for (const [chave, c] of Object.entries(dados.conversas)) {
      const minhas = c.msgs.filter((m) => m.usuario === usuario).map((m) => ({ ts: m.ts, texto: m.texto, editadoEm: m.editadoEm || null, comImagem: !!m.imagem }));
      if (minhas.length) saida.push({ chave, mensagens: minhas });
    }
    return saida;
  }
  function tirarReacoesDe(m, usuario) {
    if (!m.reacoes) return false;
    let tirou = false;
    for (const e of Object.keys(m.reacoes)) {
      const antes = m.reacoes[e].length;
      m.reacoes[e] = m.reacoes[e].filter((u) => u !== usuario);
      if (m.reacoes[e].length !== antes) tirou = true;
      if (!m.reacoes[e].length) delete m.reacoes[e];
    }
    if (!Object.keys(m.reacoes).length) delete m.reacoes;
    return tirou;
  }
  // Apaga as mensagens da pessoa em todas as conversas (as dos outros ficam). Devolve quantas.
  function apagarDe(usuario) {
    let n = 0; let tirouReacao = false;
    for (const [chave, c] of Object.entries(dados.conversas)) {
      const antes = c.msgs.length;
      soltarImagens(chave, c.msgs.filter((m) => m.usuario === usuario));
      c.msgs = c.msgs.filter((m) => m.usuario !== usuario && !(m.medalha && m.medalha.usuario === usuario));
      n += antes - c.msgs.length;
      for (const m of c.msgs) if (tirarReacoesDe(m, usuario)) tirouReacao = true;
    }
    if (n || tirouReacao) marcarSujo(); // quem só reagiu (nunca escreveu) também precisa sumir do disco
    return n;
  }

  // ---- Estatísticas (painel do administrador): só números, o texto das mensagens não sai daqui ----
  // Chama fn(chave, ts) pra cada mensagem guardada.
  // Chaves das conversas que começam com um prefixo, com a contagem de mensagens (pro painel de espaço).
  function resumoPorPrefixo(prefixo) {
    const saida = [];
    for (const [chave, c] of Object.entries(dados.conversas)) if (chave.startsWith(prefixo)) saida.push({ chave, mensagens: c.msgs.length, imagens: c.msgs.filter((m) => m.imagem).length });
    return saida;
  }
  function percorrer(fn) {
    for (const [chave, c] of Object.entries(dados.conversas)) for (const m of c.msgs) fn(chave, m.ts);
  }
  // As últimas mensagens de PESSOAS (sem os avisos de medalha), da mais nova para a mais antiga. Só quem e quando.
  function ultimasDePessoas(chave, n) {
    const c = conversa(chave); const saida = [];
    for (let i = c ? c.msgs.length - 1 : -1; i >= 0 && saida.length < n; i--) if (!c.msgs[i].medalha) saida.push({ usuario: c.msgs[i].usuario, ts: c.msgs[i].ts });
    return saida;
  }
  // enviadas = soma dos números de sequência (conta também as que já saíram do limite por conversa).
  function totais() {
    let enviadas = 0; let guardadas = 0; let conversasCanal = 0; let conversasDm = 0;
    for (const [chave, c] of Object.entries(dados.conversas)) {
      enviadas += c.seq || 0;
      guardadas += c.msgs.length;
      if (chave.startsWith('d:')) conversasDm++; else conversasCanal++;
    }
    return { enviadas, guardadas, conversasCanal, conversasDm };
  }

  return { resumoPorPrefixo, enviar, mensagem, listar, editar, apagar, reagir, contexto, ultimaSeq, apagarConversa, apagarPrefixo, exportarDe, apagarDe, gravarAgora, percorrer, totais, ultimasDePessoas };
}

module.exports = { criarConversas, limparMensagem, ErroConversa, MAX_MENSAGENS, MAX_TEXTO, MAX_IMAGENS_CONVERSA, EMOJIS_REACAO };
