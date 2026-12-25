'use strict';
// ============================================================
// Prévia de links: o SERVIDOR abre a página, lê só o título/descrição e devolve um resumo.
// (O app de quem lê nunca encosta no site: o IP dela não vaza pro dono do link.)
//
// Como este servidor roda numa rede de casa, o maior risco é alguém mandar um link que
// aponte pra dentro dela (roteador, outros aparelhos, o próprio servidor). Por isso:
//  - só http/https, portas 80 e 443, sem usuário/senha no endereço;
//  - o endereço é conferido na hora de conectar (a conexão usa o IP já conferido, sem brecha
//    pra "troca de DNS") e qualquer IP privado/local é recusado;
//  - cada redirecionamento passa pela mesma conferência (no máximo 3);
//  - só lê HTML, até 300 KB, com limite de 4 segundos;
//  - nada de imagem: só texto (título, descrição, nome do site).
// ============================================================
const dns = require('dns');
const net = require('net');
const http = require('http');
const https = require('https');

const LIMITE_BYTES = 300 * 1024;
const TEMPO_MS = 4000;
const MAX_REDIRECIONAMENTOS = 3;
const CACHE_OK_MS = 60 * 60 * 1000;
const CACHE_FALHA_MS = 10 * 60 * 1000;
const CACHE_MAX = 300;

function ipv4Privado(ip) {
  const p = ip.split('.').map(Number);
  const [a, b, c] = p;
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19));
}
function ipPrivado(ip) {
  if (net.isIPv4(ip)) return ipv4Privado(ip);
  if (net.isIPv6(ip)) {
    const x = ip.toLowerCase();
    const mapeado = /^(?:::ffff:|::)(\d+\.\d+\.\d+\.\d+)$/.exec(x);
    if (mapeado) return ipv4Privado(mapeado[1]);
    if (/^::ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(x)) return true; // IPv4 escondido em hexa: não vale o risco
    if (x === '::' || x === '::1') return true;
    return /^(fc|fd|fe[89ab]|ff)/.test(x) || x.startsWith('64:ff9b:') || x.startsWith('2001:db8');
  }
  return true; // não é um IP que a gente entende: recusa
}

function urlPermitida(texto) {
  let u;
  try { u = new URL(texto); } catch (e) { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.username || u.password) return null;
  if (u.port && u.port !== '80' && u.port !== '443') return null;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (!host || (net.isIP(host) && ipPrivado(host))) return null;
  if (!host.includes('.') && !net.isIP(host)) return null; // "roteador", "servidor" etc.
  return u;
}

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decodificar(t) {
  return String(t || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
    }
    return Object.prototype.hasOwnProperty.call(ENTIDADES, e.toLowerCase()) ? ENTIDADES[e.toLowerCase()] : m;
  });
}
const PERIGOSOS = /[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
function limpar(t, max) {
  return decodificar(t).replace(PERIGOSOS, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

// O que está dentro de cada <meta ...>. Anda letra por letra (um ">" entre aspas não fecha a etiqueta) e com limite de
// tamanho e de quantidade: uma página feita de propósito (milhares de "<meta" sem fechar) prendia o servidor por segundos.
const MAX_METAS = 200;
const MAX_META = 4000;
function etiquetasMeta(texto) {
  const saida = [];
  const abre = /<meta\s/gi;
  for (let n = 0; n < MAX_METAS && abre.exec(texto); n++) {
    const inicio = abre.lastIndex; const limite = Math.min(texto.length, inicio + MAX_META);
    let aspas = '';
    for (let i = inicio; i < limite; i++) {
      const c = texto[i];
      if (aspas) { if (c === aspas) aspas = ''; }
      else if (c === '"' || c === "'") aspas = c;
      else if (c === '>') { saida.push(texto.slice(inicio, i)); abre.lastIndex = i; break; }
      else if (c === '<') break; // começou outra etiqueta: esta estava quebrada
    }
  }
  return saida;
}

// Lê os <meta> e o <title> do começo do HTML.
function extrairMeta(html) {
  const cabeca = String(html || '').slice(0, LIMITE_BYTES);
  const metas = {};
  for (const dentro of etiquetasMeta(cabeca)) {
    const attrs = {};
    for (const a of dentro.matchAll(/([a-z:\-]{1,40})\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) attrs[a[1].toLowerCase()] = a[2] !== undefined ? a[2] : a[3];
    const chave = (attrs.property || attrs.name || '').toLowerCase();
    if (chave && attrs.content !== undefined && metas[chave] === undefined) metas[chave] = attrs.content;
  }
  const t = /<title(?:\s[^<>]{0,300})?>([^<]{0,1000})/i.exec(cabeca);
  return {
    titulo: limpar(metas['og:title'] || metas['twitter:title'] || (t && t[1]) || '', 120),
    descricao: limpar(metas['og:description'] || metas['twitter:description'] || metas.description || '', 220),
    site: limpar(metas['og:site_name'] || '', 60),
  };
}

// Páginas que não são UTF-8 (sites antigos em ISO-8859-1): sem isso, os acentos viram "�".
function textoDaPagina(buffer, tipo) {
  const c = /charset=["']?([\w-]+)/i.exec(tipo) || /<meta[^>]+charset=["']?([\w-]+)/i.exec(buffer.slice(0, 2048).toString('latin1'));
  try { return new TextDecoder(c ? c[1] : 'utf-8').decode(buffer); } catch (e) { return buffer.toString('utf8'); }
}
// Sites que escondem o título lá no fim da página (ou só mostram com JavaScript) têm um endereço oficial de resumo (oEmbed).
const OEMBED = [
  { site: 'YouTube', re: /^https?:\/\/(?:(?:www|m|music)\.)?(?:youtube\.com\/(?:watch\?|shorts\/|live\/|playlist\?)|youtu\.be\/)/i, em: 'https://www.youtube.com/oembed?format=json&url=' },
  { site: 'TikTok', re: /^https?:\/\/(?:www\.|vm\.)?tiktok\.com\//i, em: 'https://www.tiktok.com/oembed?url=' },
  { site: 'Spotify', re: /^https?:\/\/open\.spotify\.com\//i, em: 'https://open.spotify.com/oembed?url=' },
];
function resumoOficial(url) { const o = OEMBED.find((x) => x.re.test(url)); return o ? { site: o.site, url: o.em + encodeURIComponent(url) } : null; }
function lerOembed(texto, site) {
  let d; try { d = JSON.parse(texto) || {}; } catch (e) { return null; }
  const titulo = typeof d.title === 'string' ? limpar(d.title, 120) : ''; const autor = typeof d.author_name === 'string' ? limpar(d.author_name, 80) : '';
  return titulo ? { titulo, descricao: autor, site } : null;
}
function baixarHtml(url, { permitirPrivado, lookup, json = false }, restantes) {
  return new Promise((resolve, reject) => {
    const cliente = url.protocol === 'https:' ? https : http;
    const lookupSeguro = (host, opcoes, cb) => {
      lookup(host, { all: true }, (err, enderecos) => {
        if (err) return cb(err);
        const lista = Array.isArray(enderecos) ? enderecos : [{ address: enderecos, family: 4 }];
        if (!lista.length) return cb(new Error('sem endereço'));
        if (!permitirPrivado && lista.some((e) => ipPrivado(e.address))) return cb(new Error('endereço não permitido'));
        if (opcoes && opcoes.all) return cb(null, lista);
        return cb(null, lista[0].address, lista[0].family);
      });
    };
    const req = cliente.request(url, {
      method: 'GET', lookup: lookupSeguro, timeout: TEMPO_MS,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; EstrivisorPrevia/1.0)', Accept: json ? 'application/json' : 'text/html,application/xhtml+xml', 'Accept-Encoding': 'identity', 'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.5' },
    }, (res) => {
      const prazo = setTimeout(() => { req.destroy(new Error('demorou')); }, TEMPO_MS + 1000);
      const fim = (fn, v) => { clearTimeout(prazo); fn(v); };
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (restantes <= 0) return fim(reject, new Error('redirecionamentos demais'));
        let prox;
        try { prox = new URL(res.headers.location, url); } catch (e) { return fim(reject, new Error('redirecionamento inválido')); }
        if (!permitirPrivado && !urlPermitida(prox.href)) return fim(reject, new Error('redirecionamento não permitido'));
        clearTimeout(prazo);
        return resolve(baixarHtml(prox, { permitirPrivado, lookup, json }, restantes - 1));
      }
      if (res.statusCode < 200 || res.statusCode >= 300) { res.resume(); return fim(reject, new Error('status ' + res.statusCode)); }
      const tipo = String(res.headers['content-type'] || '').toLowerCase();
      if (!(json ? /^(application|text)\/(json|javascript)/ : /^(text\/html|application\/xhtml)/).test(tipo)) { res.resume(); return fim(reject, new Error('não é uma página')); }
      const pedacos = []; let total = 0;
      res.on('data', (c) => {
        total += c.length; pedacos.push(c);
        if (total >= LIMITE_BYTES) { res.destroy(); fim(resolve, textoDaPagina(Buffer.concat(pedacos).slice(0, LIMITE_BYTES), tipo)); }
      });
      res.on('end', () => fim(resolve, textoDaPagina(Buffer.concat(pedacos), tipo)));
      res.on('error', (e) => { if (total >= LIMITE_BYTES) return; fim(reject, e); });
      res.on('close', () => { if (total >= LIMITE_BYTES) return; fim(resolve, textoDaPagina(Buffer.concat(pedacos), tipo)); });
    });
    req.on('timeout', () => req.destroy(new Error('demorou')));
    req.on('error', reject);
    req.end();
  });
}

function criarPrevia({ agora = () => Date.now(), permitirPrivado = false, lookup = dns.lookup } = {}) {
  const cache = new Map(); // url -> { ate, valor }
  const emAndamento = new Map();

  async function obter(texto) {
    const u = urlPermitida(texto);
    if (!u && !(permitirPrivado && /^https?:/i.test(texto))) return null;
    const url = u || new URL(texto);
    url.hash = '';
    const chave = url.href;
    const c = cache.get(chave);
    if (c && c.ate > agora()) return c.valor;
    if (emAndamento.has(chave)) return emAndamento.get(chave);
    const tarefa = (async () => {
      let valor = null;
      try {
        const oficial = resumoOficial(chave);
        let m = null;
        if (oficial) m = await baixarHtml(new URL(oficial.url), { permitirPrivado, lookup, json: true }, MAX_REDIRECIONAMENTOS).then((t) => lerOembed(t, oficial.site)).catch(() => null);
        if (!m) m = extrairMeta(await baixarHtml(url, { permitirPrivado, lookup }, MAX_REDIRECIONAMENTOS));
        if (m.titulo || m.descricao) valor = { url: chave, dominio: url.hostname.replace(/^www\./, ''), titulo: m.titulo, descricao: m.descricao, site: m.site };
      } catch (e) { valor = null; }
      if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
      cache.set(chave, { ate: agora() + (valor ? CACHE_OK_MS : CACHE_FALHA_MS), valor });
      return valor;
    })().finally(() => emAndamento.delete(chave));
    emAndamento.set(chave, tarefa);
    return tarefa;
  }
  return { obter };
}

module.exports = { criarPrevia, urlPermitida, ipPrivado, extrairMeta, resumoOficial, lerOembed, textoDaPagina };
