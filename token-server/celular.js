'use strict';
// ============================================================
// Login com Discord no app de celular (Android).
//
// No PC, o próprio app abre um mini servidor em 127.0.0.1 para receber o retorno do Discord.
// No celular isso não existe, então o retorno vem para cá (CELULAR_REDIRECT_URI) e daqui a
// pessoa volta para o app pelo link estrivisor://login?ticket=...
//
// Proteção (no estilo PKCE): o app cria um segredo (verificador) que nunca sai do celular e manda
// só o resumo dele (desafio = sha256). O ticket do link só vale junto com o verificador. Se outro
// app do celular "pegar" o link estrivisor://, o ticket sozinho não serve para nada.
//
// Aqui só se guarda estado em memória: o estado do OAuth (10 min) e o ticket (3 min, uso único).
// ============================================================
const crypto = require('crypto');

const VALIDADE_ESTADO_MS = 10 * 60 * 1000;
const VALIDADE_TICKET_MS = 3 * 60 * 1000;
const MAX_PENDENTES = 500;
const DESAFIO = /^[0-9a-f]{64}$/;
const VERIFICADOR = /^[A-Za-z0-9_-]{43,128}$/;
const TICKET = /^[A-Za-z0-9_-]{32,64}$/;

const resumo = (texto) => crypto.createHash('sha256').update(String(texto)).digest('hex');
const iguais = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

function criarLoginCelular({ agora = () => Date.now() } = {}) {
  const estados = new Map(); // state -> { desafio, vence }
  const tickets = new Map(); // ticket -> { desafio, resultado, vence }

  function limpar() {
    const t = agora();
    for (const [k, v] of estados) if (v.vence <= t) estados.delete(k);
    for (const [k, v] of tickets) if (v.vence <= t) tickets.delete(k);
    while (estados.size > MAX_PENDENTES) estados.delete(estados.keys().next().value);
    while (tickets.size > MAX_PENDENTES) tickets.delete(tickets.keys().next().value);
  }

  // Começo do login: guarda o desafio e devolve o "state" que vai para o Discord.
  function iniciar(desafio) {
    if (typeof desafio !== 'string' || !DESAFIO.test(desafio)) return null;
    const estado = crypto.randomBytes(24).toString('base64url');
    estados.set(estado, { desafio, vence: agora() + VALIDADE_ESTADO_MS });
    limpar();
    return estado;
  }

  // Retorno do Discord: o state só vale uma vez. Devolve o desafio guardado (ou null).
  function usarEstado(estado) {
    if (typeof estado !== 'string' || estado.length > 100) return null;
    const e = estados.get(estado);
    estados.delete(estado);
    if (!e || e.vence <= agora()) return null;
    return e.desafio;
  }

  // Guarda o resultado (perfil do Discord ou erro) e devolve o ticket que vai no link para o app.
  function criarTicket(desafio, resultado) {
    const ticket = crypto.randomBytes(32).toString('base64url');
    tickets.set(ticket, { desafio, resultado, vence: agora() + VALIDADE_TICKET_MS });
    limpar();
    return ticket;
  }

  // O app troca o ticket + verificador pelo resultado. Uso único: errou o verificador, o ticket morre.
  function trocar(ticket, verificador) {
    if (typeof ticket !== 'string' || !TICKET.test(ticket)) return null;
    const t = tickets.get(ticket);
    tickets.delete(ticket);
    if (!t || t.vence <= agora()) return null;
    if (typeof verificador !== 'string' || !VERIFICADOR.test(verificador) || !iguais(resumo(verificador), t.desafio)) return null;
    return t.resultado;
  }

  return { iniciar, usarEstado, criarTicket, trocar, _tamanho: () => ({ estados: estados.size, tickets: tickets.size }) };
}

// Página simples que leva de volta para o app. Sem script: o botão funciona sempre;
// o "refresh" tenta abrir sozinho.
function paginaVoltarAoApp(titulo, texto, link) {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const botao = link ? `<a class="b" href="${esc(link)}">Voltar para o Estrivisor</a>` : '';
  const refresh = link ? `<meta http-equiv="refresh" content="0;url=${esc(link)}">` : '';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${refresh}<title>Estrivisor</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b0d10;color:#e8eaed;font-family:system-ui,sans-serif;padding:16px;box-sizing:border-box}
.c{background:#14171b;border:1px solid #23272c;border-radius:14px;padding:28px 24px;max-width:420px;width:100%;text-align:center}
h1{font-size:20px;margin:0 0 10px}p{color:#8a919a;margin:0 0 20px;line-height:1.5}
.b{display:block;background:#5865f2;color:#fff;text-decoration:none;font-weight:700;padding:14px;border-radius:10px}</style></head>
<body><div class="c"><h1>${esc(titulo)}</h1><p>${esc(texto)}</p>${botao}</div></body></html>`;
}

module.exports = { criarLoginCelular, paginaVoltarAoApp, resumo, VALIDADE_TICKET_MS, VALIDADE_ESTADO_MS };
