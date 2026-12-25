'use strict';
// ============================================================
// Saúde das máquinas (o notebook e a VPS), só para o painel do administrador.
//
// Quem mede é o monitor.sh, que roda no notebook a cada 2 minutos: ele escreve dois arquivos de texto simples em
// backups/monitor/ (notebook.txt e vps.txt), e o servidor só lê. Assim o servidor, que fica aberto para a internet,
// não precisa da chave SSH da VPS nem de acesso ao Docker.
//
// Aqui os números crus viram o que o painel mostra: uso do processador, memória, disco e o tráfego do mês na VPS.
// O histórico fica em /data/maquinas.json (24 h a cada 2 min e 30 dias por hora).
// ============================================================
const fs = require('fs');
const path = require('path');
const { lerComCopia } = require('./lerdados');

const HORA_MS = 60 * 60 * 1000;
const FUSO_MS = -3 * HORA_MS;
const MAX_FINAS = 760;             // 24 h, uma a cada 2 minutos
const MAX_HORAS = 24 * 30;
const GRAVAR_APOS_MS = 5 * 60 * 1000;
const VELHO_MS = 10 * 60 * 1000;   // sem medição nova há mais do que isso: o painel avisa
const MAQUINAS = Object.freeze(['notebook', 'vps']);

const mesDe = (ts) => new Date(ts + FUSO_MS).toISOString().slice(0, 7);
const inicioDoMes = (ts) => Date.parse(mesDe(ts) + '-01T00:00:00Z') - FUSO_MS;
function fimDoMes(ts) { const [a, m] = mesDe(ts).split('-').map(Number); return Date.UTC(a, m, 1) - FUSO_MS; }
const inteiros = (texto, n) => { const l = String(texto).trim().split(/\s+/).map(Number); return l.length >= n && l.slice(0, n).every((x) => Number.isFinite(x) && x >= 0) ? l : null; };
const uma = (x) => Math.round(x * 10) / 10;
const paraGB = (kb) => (kb * 1024) / 1e9;

// Lê o texto do monitor.sh. Linha que não está no formato esperado é ignorada (o arquivo vem de fora do servidor).
function lerColeta(texto) {
  const c = { containers: [], quedas: [] };
  for (const linha of String(texto || '').slice(0, 20000).split('\n')) {
    const i = linha.indexOf('='); if (i <= 0) continue;
    const k = linha.slice(0, i).trim(); const v = linha.slice(i + 1).trim(); let l;
    if (k === 'quando' && /^\d{9,11}$/.test(v)) c.quando = Number(v) * 1000;
    else if (k === 'ligado' && (l = inteiros(v, 1))) c.ligadoSeg = l[0];
    else if (k === 'cpu' && (l = inteiros(v, 5))) c.cpu = l.slice(0, 8);
    else if (k === 'nucleos' && (l = inteiros(v, 1)) && l[0] > 0) c.nucleos = l[0];
    else if (k === 'mem' && (l = inteiros(v, 2)) && l[0] > 0) c.mem = { totalKB: l[0], livreKB: Math.min(l[1], l[0]) };
    else if (k === 'disco' && (l = inteiros(v, 2)) && l[0] > 0) c.disco = { totalKB: l[0], livreKB: Math.min(l[1], l[0]) };
    else if (k === 'rede' && (l = inteiros(v, 2))) c.rede = { entrou: l[0], saiu: l[1] };
    else if (k === 'kernel' && /^[\w.+-]{1,60}$/.test(v)) c.kernel = v;
    else if (k === 'reinicio' && /^[01]$/.test(v)) c.reinicio = v === '1';
    else if (k === 'atualizacoes' && (l = inteiros(v, 2))) c.atualizacoes = { total: l[0], seguranca: l[1] };
    else if (k === 'bateria' && (l = /^(\d{1,3}) ([01])$/.exec(v))) c.bateria = { pct: Math.min(100, Number(l[1])), naTomada: l[2] === '1' };
    else if (k === 'vigia' && /^\d{9,11}$/.test(v)) c.vigia = Number(v) * 1000;
    else if (k === 'container' && c.containers.length < 20 && (l = /^([\w.-]{1,60})\|([a-z]{1,20})\|([\w ().:%-]{0,60})$/i.exec(v))) c.containers.push({ nome: l[1], estado: l[2], detalhe: l[3] });
    else if (k === 'queda' && c.quedas.length < 100 && (l = /^(\d{9,11}) (\d{9,11}|-)$/.exec(v))) c.quedas.push({ inicio: Number(l[1]) * 1000, fim: l[2] === '-' ? null : Number(l[2]) * 1000 });
    else if (k === 'erro' && /^[\w .:-]{1,80}$/.test(v)) c.erro = v;
  }
  return c.quando ? c : null;
}

function criarMaquinas({ arquivo = null, pasta = null, agora = () => Date.now(), log = console, limiteTrafegoGB = 4000 } = {}) {
  let dados = { versao: 1, maquinas: {} };
  let relogio = null; let sujo = false;
  const visto = {}; // máquina -> data do arquivo já lido
  const nova = () => ({ atual: null, cpu: null, finas: [], horas: [], trafego: null });

  function tentarLer(caminho) {
    try { const l = JSON.parse(fs.readFileSync(caminho, 'utf8')); if (l && l.maquinas && typeof l.maquinas === 'object') return l; } catch (e) { /* tenta a cópia */ }
    return null;
  }
  const lido = lerComCopia(arquivo, tentarLer, log);
  const linhas = (l, n) => (Array.isArray(l) ? l.filter((x) => Array.isArray(x) && x.length >= n && x.every((y) => y === null || Number.isFinite(y)) && x[0] > 0) : []);
  for (const nome of MAQUINAS) {
    const m = lido && lido.maquinas[nome]; const x = nova();
    if (m && typeof m === 'object') {
      if (m.atual && Number.isFinite(m.atual.quando)) x.atual = m.atual;
      if (Number.isFinite(m.cpu)) x.cpu = m.cpu;
      x.finas = linhas(m.finas, 3).slice(-MAX_FINAS); x.horas = linhas(m.horas, 4).slice(-MAX_HORAS);
      if (m.trafego && /^\d{4}-\d{2}$/.test(m.trafego.mes) && ['entrou', 'saiu', 'desde'].every((k) => Number.isFinite(m.trafego[k]))) x.trafego = { mes: m.trafego.mes, entrou: m.trafego.entrou, saiu: m.trafego.saiu, desde: m.trafego.desde };
    }
    dados.maquinas[nome] = x;
  }

  function gravarAgora() {
    if (relogio) { clearTimeout(relogio); relogio = null; }
    if (!sujo || !arquivo) { sujo = false; return; }
    try {
      fs.mkdirSync(path.dirname(arquivo), { recursive: true });
      const tmp = arquivo + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(dados));
      if (fs.existsSync(arquivo)) fs.copyFileSync(arquivo, arquivo + '.bak');
      fs.renameSync(tmp, arquivo); sujo = false;
    } catch (e) {
      log.error('[maquinas] não consegui gravar (tento de novo em 30 s):', e.message);
      relogio = setTimeout(gravarAgora, 30000); if (relogio.unref) relogio.unref();
    }
  }

  // Uso do processador entre duas medições. idle + iowait = parado; steal (o provedor segurando a VPS) conta como ocupado.
  function usoDaCpu(antes, depois) {
    if (!antes || !depois || antes.length < 5 || depois.length < 5) return null;
    const soma = (l) => l.reduce((a, b) => a + b, 0); const total = soma(depois) - soma(antes); const parado = depois[3] + depois[4] - antes[3] - antes[4];
    return total > 0 && parado >= 0 && parado <= total ? uma(100 * (1 - parado / total)) : null;
  }
  // Bytes que passaram desde a última medição. Os contadores zeram quando a máquina reinicia.
  const passou = (antes, depois) => (depois >= antes ? depois - antes : depois);

  function receber(nome, c) {
    const m = dados.maquinas[nome]; const antes = m.atual;
    if (antes && c.quando <= antes.quando) return false;
    const reiniciou = Boolean(antes && Number.isFinite(antes.ligadoSeg) && Number.isFinite(c.ligadoSeg) && c.ligadoSeg < antes.ligadoSeg);
    m.cpu = antes && !reiniciou ? usoDaCpu(antes.cpu, c.cpu) : null;
    const mem = c.mem ? uma(100 * (1 - c.mem.livreKB / c.mem.totalKB)) : null;
    if (m.cpu !== null || mem !== null) {
      m.finas.push([c.quando, m.cpu, mem]);
      const limite = c.quando - 24 * HORA_MS; while (m.finas.length > MAX_FINAS || (m.finas.length && m.finas[0][0] < limite)) m.finas.shift();
      const h = Math.floor(c.quando / HORA_MS) * HORA_MS; let r = m.horas[m.horas.length - 1];
      if (!r || r[0] !== h) { r = [h, 0, 0, 0, 0]; m.horas.push(r); if (m.horas.length > MAX_HORAS) m.horas.shift(); } // hora, soma cpu, máx. cpu, soma mem, medições
      r[1] += m.cpu || 0; r[2] = Math.max(r[2], m.cpu || 0); r[3] += mem || 0; r[4] = (r[4] || 0) + 1;
    }
    if (c.rede) {
      const mes = mesDe(c.quando);
      if (!m.trafego) {
        // Primeira medição: se a máquina ligou neste mês, o contador inteiro é deste mês.
        const ligou = Number.isFinite(c.ligadoSeg) ? c.quando - c.ligadoSeg * 1000 : c.quando; const tudo = ligou >= inicioDoMes(c.quando);
        m.trafego = { mes, entrou: tudo ? c.rede.entrou : 0, saiu: tudo ? c.rede.saiu : 0, desde: tudo ? ligou : c.quando };
      } else {
        const zera = reiniciou || !antes || !antes.rede;
        const entrou = antes && antes.rede ? (zera ? c.rede.entrou : passou(antes.rede.entrou, c.rede.entrou)) : 0; const saiu = antes && antes.rede ? (zera ? c.rede.saiu : passou(antes.rede.saiu, c.rede.saiu)) : 0;
        if (m.trafego.mes !== mes) m.trafego = { mes, entrou: 0, saiu: 0, desde: inicioDoMes(c.quando) };
        m.trafego.entrou += entrou; m.trafego.saiu += saiu;
      }
    }
    m.atual = { ...c, quedas: undefined };
    sujo = true; if (!relogio && arquivo) { relogio = setTimeout(gravarAgora, GRAVAR_APOS_MS); if (relogio.unref) relogio.unref(); }
    return true;
  }

  let quedasDeFora = [];
  // Uma vez por minuto: lê o que o monitor.sh escreveu, se mudou.
  function ler() {
    if (!pasta) return;
    for (const nome of MAQUINAS) {
      try {
        const f = path.join(pasta, nome + '.txt'); const st = fs.statSync(f);
        if (visto[nome] === st.mtimeMs || st.size > 100000) continue;
        const c = lerColeta(fs.readFileSync(f, 'utf8')); visto[nome] = st.mtimeMs;
        if (!c || c.quando > agora() + 10 * 60000) continue;
        if (nome === 'vps') quedasDeFora = c.quedas;
        receber(nome, c);
      } catch (e) { /* o monitor ainda não foi instalado, ou está escrevendo: a próxima leitura pega */ }
    }
  }

  function daMaquina(nome) {
    const m = dados.maquinas[nome]; const c = m.atual; const t = agora();
    if (!c) return { instalado: false };
    const s = {
      instalado: true, em: c.quando, velho: t - c.quando > VELHO_MS, ligadoSeg: c.ligadoSeg === undefined ? null : c.ligadoSeg, nucleos: c.nucleos || null, kernel: c.kernel || null,
      cpuPct: m.cpu, memoria: c.mem ? { totalGB: paraGB(c.mem.totalKB), usadaGB: paraGB(c.mem.totalKB - c.mem.livreKB), pct: uma(100 * (1 - c.mem.livreKB / c.mem.totalKB)) } : null,
      disco: c.disco ? { totalGB: paraGB(c.disco.totalKB), livreGB: paraGB(c.disco.livreKB), pct: uma(100 * (1 - c.disco.livreKB / c.disco.totalKB)) } : null,
      reinicioPendente: c.reinicio === true, atualizacoes: c.atualizacoes || null, bateria: c.bateria || null, containers: c.containers || [],
      vigia: c.vigia || null,
      // [segundos, processador, memória]
      finas: m.finas.map((x) => [Math.round(x[0] / 1000), x[1], x[2]]), horas: m.horas.map((h) => [Math.round(h[0] / 1000), h[4] ? uma(h[1] / h[4]) : null, h[4] ? uma(h[3] / h[4]) : null]),
    };
    if (nome === 'vps' && m.trafego && m.trafego.mes === mesDe(t)) {
      const gb = (m.trafego.entrou + m.trafego.saiu) / 1e9; const medido = Math.max(1, t - m.trafego.desde);
      // Ritmo: só depois de um dia medido (antes disso o número dança demais).
      const projecao = medido >= 24 * HORA_MS ? gb + (gb / medido) * Math.max(0, fimDoMes(t) - t) : null;
      s.trafego = { entrouGB: m.trafego.entrou / 1e9, saiuGB: m.trafego.saiu / 1e9, totalGB: gb, limiteGB: limiteTrafegoGB, pct: uma(100 * gb / limiteTrafegoGB), desde: m.trafego.desde, projecaoGB: projecao };
    }
    return s;
  }
  // Média do processador e da memória nos últimos minutos (para não avisar por causa de um pico de segundos).
  function mediaRecente(nome, minutos) {
    const de = agora() - minutos * 60000; const l = dados.maquinas[nome].finas.filter((x) => x[0] >= de);
    const media = (i) => { const v = l.map((x) => x[i]).filter((x) => x !== null); return v.length >= 3 ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    return { cpu: media(1), mem: media(2) };
  }

  return { ler, gravarAgora, resumo: () => ({ notebook: daMaquina('notebook'), vps: daMaquina('vps') }), mediaRecente,
    // O que a vigia da VPS anotou. Sem notícia nova da VPS, uma queda ainda aberta para de contar na última notícia.
    quedasDeFora: () => { const c = dados.maquinas.vps.atual; return c && agora() - c.quando > VELHO_MS ? quedasDeFora.map((q) => (q.fim === null ? { ...q, fim: Math.max(q.inicio, c.quando) } : q)) : quedasDeFora; } };
}

module.exports = { criarMaquinas, lerColeta, mesDe };
