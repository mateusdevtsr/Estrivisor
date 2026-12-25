'use strict';
// ============================================================
// Avisos no Discord do administrador: algo parou, algo voltou, e o resumo da semana.
//
// AVISOS_DISCORD_WEBHOOK (no server.env) é o endereço do webhook de um canal SÓ SEU. Quem tem esse endereço posta no
// canal, então ele nunca aparece no log, no painel nem numa resposta. Sem ele, os avisos ficam desligados.
//
// Um problema avisa uma vez quando começa, uma quando acaba e, se continuar, uma vez por dia. Se faltar internet na
// hora, o aviso espera na fila e sai quando ela voltar.
// ============================================================
const fs = require('fs');
const path = require('path');
const { lerComCopia } = require('./lerdados');

const ENDERECO_OK = /^https:\/\/(?:discord\.com|discordapp\.com|canary\.discord\.com|ptb\.discord\.com)\/api\/webhooks\/\d{5,25}\/[\w-]{20,200}$/;
const FUSO_MS = -3 * 60 * 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;
const MAX_FILA = 20;
const VOLTOU_LOGO_MS = 30 * 60 * 1000; // o mesmo problema de novo em meia hora: espera mais para avisar outra vez
const CORES = Object.freeze({ critico: 0xff4d4d, atencao: 0xfbb315, bom: 0x2fbf5f, info: 0x338ced });
const SINAIS = Object.freeze({ critico: '🔴', atencao: '🟡', bom: '🟢', info: '🔵' });

const brasilia = (ts) => new Date(ts + FUSO_MS);
const doisDigitos = (n) => String(n).padStart(2, '0');
const hora = (ts) => `${doisDigitos(brasilia(ts).getUTCHours())}:${doisDigitos(brasilia(ts).getUTCMinutes())}`;
const diaMes = (ts) => `${doisDigitos(brasilia(ts).getUTCDate())}/${doisDigitos(brasilia(ts).getUTCMonth() + 1)}`;
function duracao(ms) {
  const min = Math.max(1, Math.round(ms / 60000)); if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60); if (h < 24) return `${h} h${min % 60 ? ` ${min % 60} min` : ''}`;
  const d = Math.floor(h / 24); return `${d} ${d === 1 ? 'dia' : 'dias'}${h % 24 ? ` ${h % 24} h` : ''}`;
}
// A semana começa na segunda. O nome dela é a data da segunda-feira.
function semanaDe(ts) { const d = brasilia(ts); const atras = (d.getUTCDay() + 6) % 7; return new Date(ts + FUSO_MS - atras * DIA_MS).toISOString().slice(0, 10); }

function criarAvisos({ arquivo = null, endereco = '', mencionar = '', buscar = (...a) => fetch(...a), agora = () => Date.now(), log = console } = {}) {
  const webhook = String(endereco || '').trim();
  const ligado = ENDERECO_OK.test(webhook);
  if (webhook && !ligado) log.error('[avisos] AVISOS_DISCORD_WEBHOOK não parece o endereço de um webhook do Discord; os avisos ficam desligados.');
  const quem = /^\d{5,25}$/.test(String(mencionar || '')) ? String(mencionar) : '';
  let dados = { versao: 1, abertos: {}, resolvidos: {}, fila: [], ultimo: null, semana: null };

  function tentarLer(caminho) {
    try { const l = JSON.parse(fs.readFileSync(caminho, 'utf8')); if (l && l.abertos && typeof l.abertos === 'object') return l; } catch (e) { /* tenta a cópia */ }
    return null;
  }
  const lido = lerComCopia(arquivo, tentarLer, log);
  if (lido) dados = { ...dados, abertos: lido.abertos, resolvidos: lido.resolvidos && typeof lido.resolvidos === 'object' ? lido.resolvidos : {}, fila: Array.isArray(lido.fila) ? lido.fila.filter((x) => x && x.corpo).slice(-MAX_FILA) : [], ultimo: lido.ultimo || null, semana: typeof lido.semana === 'string' ? lido.semana : null };
  function gravar() {
    if (!arquivo) return;
    try {
      fs.mkdirSync(path.dirname(arquivo), { recursive: true });
      const tmp = arquivo + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(dados));
      if (fs.existsSync(arquivo)) fs.copyFileSync(arquivo, arquivo + '.bak');
      fs.renameSync(tmp, arquivo);
    } catch (e) { log.error('[avisos] não consegui gravar:', e.message); }
  }

  function montar(nivel, titulo, texto, { chamar = false } = {}) {
    return {
      username: 'Estrivisor', ...(chamar && quem ? { content: `<@${quem}>` } : {}),
      allowed_mentions: chamar && quem ? { users: [quem] } : { parse: [] },
      embeds: [{ title: `${SINAIS[nivel]} ${titulo}`.slice(0, 250), description: String(texto || '').slice(0, 1800), color: CORES[nivel], footer: { text: `${diaMes(agora())} às ${hora(agora())}` } }],
    };
  }
  // Manda agora. Devolve null se deu certo, ou o motivo (sem nunca citar o endereço).
  async function mandar(corpo) {
    if (!ligado) return 'Os avisos não estão ligados no servidor.';
    try {
      const r = await buscar(webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(8000) });
      if (r.ok) return null;
      if (r.status === 401 || r.status === 404) return 'O Discord não reconhece esse webhook. Ele foi apagado? Crie outro e troque no server.env.';
      return r.status === 429 ? 'O Discord pediu para esperar.' : `O Discord respondeu ${r.status}.`;
    } catch (e) { return 'Sem resposta do Discord (internet do notebook?).'; }
  }

  let mandando = false;
  async function esvaziarFila() {
    if (mandando || !ligado || !dados.fila.length) return;
    mandando = true;
    try {
      while (dados.fila.length) {
        const x = dados.fila[0];
        if (agora() - x.ts > DIA_MS) { dados.fila.shift(); continue; } // velho demais para ajudar
        const erro = await mandar(x.corpo);
        dados.ultimo = { ts: agora(), titulo: x.titulo, ok: !erro, erro: erro || null };
        if (erro) { log.error('[avisos]', erro); break; }
        dados.fila.shift();
      }
    } finally { mandando = false; gravar(); }
  }
  function enfileirar(nivel, titulo, texto, opcoes) {
    if (!ligado) return;
    dados.fila.push({ ts: agora(), titulo, corpo: montar(nivel, titulo, texto, opcoes) });
    if (dados.fila.length > MAX_FILA) dados.fila.shift();
  }

  // Uma vez por minuto, com a lista de problemas de agora (vigia.js): [{ id, nivel, titulo, detalhe, fazer, desde, esperaMin, voltou }].
  async function passar(problemas) {
    if (!ligado) return; // sem webhook não anota nada: quando ele for ligado, o que ainda estiver errado é avisado
    const t = agora(); const agoraIds = new Set(); let mudou = false;
    for (const p of problemas) {
      agoraIds.add(p.id);
      let a = dados.abertos[p.id];
      if (!a) { a = dados.abertos[p.id] = { desde: Math.min(p.desde || t, t), avisadoEm: null, nivel: p.nivel, repetiu: t - (dados.resolvidos[p.id] || 0) < VOLTOU_LOGO_MS }; mudou = true; }
      a.titulo = p.titulo; a.voltou = p.voltou || '';
      const texto = [p.detalhe, p.fazer ? `**O que fazer:** ${p.fazer}` : ''].filter(Boolean).join('\n\n');
      const espera = (p.esperaMin || 0) * 60000 * (a.repetiu ? 3 : 1);
      if (!a.avisadoEm ? t - a.desde >= espera : (p.nivel === 'critico' && a.nivel !== 'critico')) {
        enfileirar(p.nivel, p.titulo, texto, { chamar: p.nivel === 'critico' }); a.avisadoEm = t; a.nivel = p.nivel; mudou = true;
      } else if (a.avisadoEm && t - a.avisadoEm >= DIA_MS) {
        enfileirar(p.nivel, `Continua: ${p.titulo}`, `Já são ${duracao(t - a.desde)}.\n\n${texto}`); a.avisadoEm = t; mudou = true;
      }
    }
    for (const [id, a] of Object.entries(dados.abertos)) {
      if (agoraIds.has(id)) continue;
      if (a.avisadoEm) { enfileirar('bom', a.voltou || `Resolvido: ${a.titulo}`, `Durou ${duracao(t - a.desde)}: das ${hora(a.desde)}${diaMes(a.desde) === diaMes(t) ? '' : ` de ${diaMes(a.desde)}`} às ${hora(t)}.`); dados.resolvidos[id] = t; }
      delete dados.abertos[id]; mudou = true;
    }
    for (const [id, ts] of Object.entries(dados.resolvidos)) if (t - ts > DIA_MS) delete dados.resolvidos[id];
    if (mudou) gravar();
    await esvaziarFila();
  }

  // Segunda-feira, a partir das 9h: os totais da semana que passou. Se ele não chegar, tem algo errado com os avisos.
  async function resumoDaSemana(montarTexto) {
    if (!ligado) return false;
    const t = agora(); const semana = semanaDe(t);
    if (dados.semana === null) { dados.semana = semana; gravar(); return false; } // acabou de ligar: começa na próxima
    if (dados.semana === semana || (brasilia(t).getUTCDay() === 1 && brasilia(t).getUTCHours() < 9)) return false;
    dados.semana = semana;
    enfileirar('info', 'A semana no Estrivisor', montarTexto()); gravar();
    await esvaziarFila();
    return true;
  }

  // Botão "Mandar um teste" do painel. Devolve null se chegou, ou o motivo.
  async function testar() {
    const erro = await mandar(montar('bom', 'Teste dos avisos', 'Se você está lendo isto, os avisos do Estrivisor chegam aqui.'));
    dados.ultimo = { ts: agora(), titulo: 'Teste dos avisos', ok: !erro, erro: erro || null }; gravar();
    return erro;
  }

  return {
    ligado, passar, testar, resumoDaSemana,
    avulso: async (nivel, titulo, texto) => { enfileirar(nivel, titulo, texto); gravar(); await esvaziarFila(); },
    situacao: () => ({ ligado, ultimo: dados.ultimo, naFila: dados.fila.length, abertos: Object.values(dados.abertos).filter((a) => a.avisadoEm).length }),
  };
}

module.exports = { criarAvisos, duracao, hora, diaMes, semanaDe, ENDERECO_OK };
