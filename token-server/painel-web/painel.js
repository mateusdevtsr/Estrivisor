'use strict';
// Painel do Estrivisor: busca /painel/api/resumo e desenha as páginas.
// Sem bibliotecas: os gráficos são SVG desenhados aqui. Todo texto vindo do servidor entra
// com textContent (nunca como HTML).
(function () {
  const $ = (id) => document.getElementById(id);
  const NS = 'http://www.w3.org/2000/svg';
  const estado = { dias: 30, dados: null, ultimaCarga: 0, pedido: 0, relogio: null, pagina: 'visao', filtroPessoas: 'todas', janelaMaquina: '24h', ordem: {}, teste: '' };
  const tabelasAbertas = new Set();
  const redesenhar = []; // o que precisa ser refeito quando a largura muda

  // ---------- preferências do navegador (só conveniência; funciona sem) ----------
  function lerPref(chave) { try { return localStorage.getItem('painel-' + chave); } catch (e) { return null; } }
  function gravarPref(chave, valor) { try { localStorage.setItem('painel-' + chave, valor); } catch (e) { /* sem armazenamento */ } }

  // ---------- formatação (pt-BR, horário de Brasília) ----------
  const nf = new Intl.NumberFormat('pt-BR');
  const nf1 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
  const nf2 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
  const vazio = (v) => v === null || v === undefined || Number.isNaN(v);
  const num = (v) => (vazio(v) ? '–' : nf.format(v));
  function compacto(v) {
    if (vazio(v)) return '–';
    const a = Math.abs(v);
    if (a >= 1e6) return nf1.format(v / 1e6) + ' mi';
    if (a >= 1e4) return nf1.format(v / 1e3) + ' mil';
    return a < 10 && !Number.isInteger(v) ? nf2.format(v) : nf.format(Math.round(v));
  }
  function horas(min) {
    if (vazio(min)) return '–';
    if (min < 60) return `${Math.round(min)} min`;
    const h = min / 60;
    return (h >= 100 ? nf.format(Math.round(h)) : nf1.format(h)) + ' h';
  }
  const pct = (v) => (vazio(v) ? '–' : nf.format(Math.round(v)) + '%');
  const pl = (n, um, varios) => `${num(n)} ${n === 1 ? um : varios}`;
  const FUSO = { timeZone: 'America/Sao_Paulo' };
  const fmtDiaCurto = (dia) => { const p = dia.split('-'); return `${p[2]}/${p[1]}`; };
  const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const SEMANA_LONGA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  const semanaDoDia = (dia) => SEMANA[new Date(dia + 'T12:00:00Z').getUTCDay()];
  const fmtHora = (ts) => new Date(ts).toLocaleTimeString('pt-BR', { ...FUSO, hour: '2-digit', minute: '2-digit' });
  const fmtData = (ts) => new Date(ts).toLocaleDateString('pt-BR', FUSO);
  const fmtDataHora = (ts) => new Date(ts).toLocaleString('pt-BR', { ...FUSO, dateStyle: 'short', timeStyle: 'short' });
  const fmtDiaHora = (ts) => `${fmtData(ts).slice(0, 5)} às ${fmtHora(ts)}`;
  function haQuanto(ts) {
    const s = Math.max(0, (Date.now() - ts) / 1000);
    if (s < 90) return 'agora há pouco';
    if (s < 3600) return `há ${Math.round(s / 60)} min`;
    if (s < 36 * 3600) return `há ${Math.round(s / 3600)} h`;
    return `há ${Math.round(s / 86400)} dias`;
  }
  function duracao(seg) {
    const d = Math.floor(seg / 86400); const h = Math.floor((seg % 86400) / 3600); const m = Math.floor((seg % 3600) / 60);
    if (d) return `${d} d ${h} h`;
    if (h) return `${h} h ${m} min`;
    return `${m} min`;
  }
  function compararVersoes(a, b) {
    const x = String(a).split('.').map(Number); const y = String(b).split('.').map(Number);
    for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
    return 0;
  }

  // ---------- criar elementos ----------
  function el(tag, props, ...filhos) {
    const e = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === 'classe') e.className = v;
        else if (k === 'texto') e.textContent = v;
        else e.setAttribute(k, v === true ? '' : String(v));
      }
    }
    for (const f of filhos.flat()) {
      if (f === null || f === undefined || f === false) continue;
      e.append(f instanceof Node ? f : document.createTextNode(String(f)));
    }
    return e;
  }
  function s(tag, attrs, texto) {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined) e.setAttribute(k, String(v));
    if (texto !== undefined) e.textContent = texto;
    return e;
  }

  // ---------- dica flutuante (tooltip) ----------
  const dica = $('dica');
  function preencherDica(titulo, linhas, nota) {
    dica.textContent = '';
    dica.append(el('div', { classe: 'dica-titulo', texto: titulo }));
    const comChave = linhas.some((l) => !vazio(l.cor));
    for (const l of linhas) {
      dica.append(el('div', { classe: 'dica-linha' },
        !vazio(l.cor) ? el('i', { classe: 'chave b' + l.cor }) : (comChave ? el('i', { classe: 'chave' }) : null),
        el('strong', { texto: l.valor }),
        el('span', { texto: l.nome })));
    }
    if (nota) dica.append(el('div', { classe: 'dica-nota', texto: nota }));
  }
  function posicionarDica(x, y) {
    dica.hidden = false;
    const r = dica.getBoundingClientRect();
    let esq = x + 14; let topo = y + 14;
    if (esq + r.width > window.innerWidth - 8) esq = x - r.width - 14;
    if (topo + r.height > window.innerHeight - 8) topo = y - r.height - 14;
    dica.style.left = Math.max(8, esq) + 'px';
    dica.style.top = Math.max(8, topo) + 'px';
  }
  const esconderDica = () => { dica.hidden = true; };
  // Só um gráfico fica com a dica aberta por vez. No celular a dica fica aberta depois do toque
  // e fecha ao tocar fora do gráfico ou ao rolar a página.
  let graficoAtivo = null;
  const fecharDica = () => { if (graficoAtivo) graficoAtivo.sair(); else esconderDica(); };
  window.addEventListener('scroll', fecharDica, { passive: true });
  document.addEventListener('pointerdown', (e) => {
    if (graficoAtivo && !(e.target instanceof Element && e.target.closest('.grafico svg'))) graficoAtivo.sair();
  });

  // ---------- escala dos eixos ----------
  function escalaY(max, inteiro) {
    if (!(max > 0)) return { max: inteiro ? 4 : 1, passos: inteiro ? [0, 1, 2, 3, 4] : [0, 0.25, 0.5, 0.75, 1] };
    const bruto = max / 4;
    const mag = Math.pow(10, Math.floor(Math.log10(bruto)));
    const n = bruto / mag;
    let passo = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
    if (inteiro) passo = Math.max(1, Math.ceil(passo));
    const topo = Math.ceil(max / passo - 1e-9) * passo;
    const passos = [];
    for (let i = 0; i * passo <= topo + 1e-9; i++) passos.push(Math.round(i * passo * 1000) / 1000);
    return { max: topo, passos };
  }
  const larguraTexto = (t) => String(t).length * 6.7;

  // Retângulo com a ponta (topo, ou direita) arredondada e a base reta.
  function barraVertical(x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h));
    return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
  }
  function barraHorizontal(x, y, w, h, r) {
    r = Math.max(0, Math.min(r, h / 2, w));
    return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`;
  }

  // Liga o mouse e o teclado a um gráfico: indice(evt) diz qual item está sob o ponteiro.
  function interativo(svg, area, total, { indice, mostrar, esconder, posicao, inicial, passoVertical = 0 }) {
    let atual = null;
    const controle = { sair };
    function ir(i, x, y) {
      if (i === null || i < 0 || i >= total) return;
      if (graficoAtivo && graficoAtivo !== controle) graficoAtivo.sair();
      graficoAtivo = controle;
      atual = i;
      area.classList.add('com-foco');
      mostrar(i);
      posicionarDica(x, y);
    }
    function sair() {
      atual = null; area.classList.remove('com-foco'); esconder(); esconderDica();
      if (graficoAtivo === controle) graficoAtivo = null;
    }
    svg.addEventListener('pointermove', (e) => ir(indice(e), e.clientX, e.clientY));
    svg.addEventListener('pointerdown', (e) => ir(indice(e), e.clientX, e.clientY));
    svg.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') sair(); });
    svg.addEventListener('blur', sair);
    svg.addEventListener('focus', () => { const i = atual === null ? inicial : atual; const p = posicao(i); ir(i, p.x, p.y); });
    svg.addEventListener('keydown', (e) => {
      const passo = e.shiftKey ? 10 : 1;
      let i = atual === null ? inicial : atual;
      if (e.key === 'ArrowLeft') i = Math.max(0, i - passo);
      else if (e.key === 'ArrowRight') i = Math.min(total - 1, i + passo);
      else if (passoVertical && e.key === 'ArrowUp') i = i - passoVertical < 0 ? i : i - passoVertical;
      else if (passoVertical && e.key === 'ArrowDown') i = i + passoVertical >= total ? i : i + passoVertical;
      else if (e.key === 'Home') i = 0;
      else if (e.key === 'End') i = total - 1;
      else if (e.key === 'Escape') { sair(); return; } else return;
      e.preventDefault();
      const p = posicao(i);
      ir(i, p.x, p.y);
    });
  }
  function larguraDe(area) {
    return Math.max(260, Math.floor(area.clientWidth || (area.parentElement && area.parentElement.clientWidth) || 600));
  }

  // ---------- gráfico de colunas (por dia, por hora...), simples ou empilhado ----------
  function desenharColunas(area, cfg) {
    const { categorias, series, rotulos, formatar = num, inteiro = true, altura = 220 } = cfg;
    const eixo = cfg.eixo || compacto;
    area.textContent = '';
    const n = categorias.length;
    const tem = (i) => series.some((se) => !vazio(se.valores[i]));
    if (!n || !categorias.some((_, i) => tem(i))) { area.append(el('div', { classe: 'vazio', texto: cfg.vazio || 'Ainda sem dados neste período.' })); return; }
    const somas = categorias.map((_, i) => series.reduce((t, se) => t + (se.valores[i] || 0), 0));
    const anterior = cfg.anterior || null; // valores do período de antes, na mesma ordem (linha cinza)
    const esc = escalaY(Math.max(...somas, ...(anterior || []).map((v) => v || 0)), inteiro);
    const W = larguraDe(area); const H = altura;
    const M = { t: cfg.anotacao !== undefined && cfg.anotacao !== null ? 24 : 10, r: 6, b: 26, l: Math.max(26, Math.max(...esc.passos.map((v) => larguraTexto(eixo(v)))) + 10) };
    const pw = W - M.l - M.r; const ph = H - M.t - M.b;
    const banda = pw / n;
    const largura = Math.max(1, Math.min(24, banda >= 5 ? Math.min(banda * 0.72, banda - 2) : banda - 1));
    const y = (v) => M.t + ph - (v / esc.max) * ph;
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', tabindex: 0, 'aria-label': cfg.descricao || '' });

    for (const v of esc.passos) {
      const yy = Math.round(y(v)) + 0.5;
      svg.append(s('line', { x1: M.l, x2: W - M.r, y1: yy, y2: yy, class: v === 0 ? 'linha-base' : 'linha-grade' }));
      svg.append(s('text', { x: M.l - 6, y: yy + 3.5, 'text-anchor': 'end', class: 'eixo-texto' }, eixo(v)));
    }
    const maxRotulos = Math.max(1, Math.floor(pw / (cfg.larguraRotulo || 44)));
    const passoRotulo = Math.ceil(n / maxRotulos);
    for (let i = n - 1; i >= 0; i -= passoRotulo) {
      svg.append(s('text', { x: M.l + banda * (i + 0.5), y: H - 8, 'text-anchor': 'middle', class: 'eixo-texto' }, rotulos[i]));
    }
    if (cfg.anotacao !== undefined && cfg.anotacao !== null && cfg.anotacao > 0 && cfg.anotacao < n) {
      const xa = Math.round(M.l + banda * cfg.anotacao) + 0.5;
      svg.append(s('line', { x1: xa, x2: xa, y1: M.t - 6, y2: M.t + ph, class: 'linha-anotacao' }));
      const perto = xa > W - 120;
      svg.append(s('text', { x: perto ? xa - 5 : xa + 5, y: M.t - 10, 'text-anchor': perto ? 'end' : 'start', class: 'rotulo-anotacao' }, cfg.textoAnotacao || ''));
    }

    const grupos = [];
    for (let i = 0; i < n; i++) {
      const g = s('g', { class: 'marca-dado' + (cfg.estimado && cfg.estimado[i] ? ' estimado' : '') });
      const xi = M.l + banda * i + (banda - largura) / 2;
      let topo = -1;
      series.forEach((se, k) => { if ((se.valores[i] || 0) > 0) topo = k; });
      let acumulado = 0; let temAbaixo = false;
      series.forEach((se, k) => {
        const v = se.valores[i] || 0;
        if (v <= 0) return;
        const yBase = y(acumulado); const yTopo = y(acumulado + v);
        acumulado += v;
        let h = yBase - yTopo - (temAbaixo ? 2 : 0); // 2px de folga entre partes empilhadas
        if (h < 1) h = 1;
        const r = k === topo && largura >= 6 ? 4 : (k === topo ? largura / 2 : 0);
        g.append(s('path', { d: barraVertical(xi, yTopo, largura, h, r), class: 'f' + se.cor }));
        temAbaixo = true;
      });
      svg.append(g);
      grupos.push(g);
    }
    if (anterior && anterior.some((v) => !vazio(v))) {
      const d = anterior.map((v, i) => (vazio(v) || i >= n ? '' : `${i && !vazio(anterior[i - 1]) ? 'L' : 'M'}${(M.l + banda * (i + 0.5)).toFixed(1)},${y(v).toFixed(1)}`)).join('');
      svg.append(s('path', { d, class: 'linha t0' }));
    }
    const alvos = s('rect', { x: M.l, y: M.t, width: pw, height: ph, class: 'alvo' });
    svg.append(alvos);
    area.append(svg);

    const ultimo = (() => { for (let i = n - 1; i >= 0; i--) if (tem(i)) return i; return n - 1; })();
    interativo(svg, area, n, {
      inicial: ultimo,
      indice: (e) => {
        const r = svg.getBoundingClientRect(); const esc2 = W / r.width;
        const x = (e.clientX - r.left) * esc2;
        if (x < M.l || x > W - M.r) return null;
        return Math.min(n - 1, Math.max(0, Math.floor((x - M.l) / banda)));
      },
      posicao: (i) => { const r = svg.getBoundingClientRect(); const k = r.width / W; return { x: r.left + (M.l + banda * (i + 0.5)) * k, y: r.top + y(somas[i]) * k }; },
      mostrar: (i) => {
        grupos.forEach((g, k) => g.classList.toggle('ativa', k === i));
        const linhas = series.map((se) => ({ valor: vazio(se.valores[i]) ? 'sem dados' : formatar(se.valores[i]), nome: se.nome, cor: series.length > 1 || anterior ? se.cor : null }));
        if (series.length > 1 && series.every((se) => !vazio(se.valores[i]))) linhas.push({ valor: formatar(somas[i]), nome: 'no total' });
        if (anterior && !vazio(anterior[i])) linhas.push({ valor: formatar(anterior[i]), nome: cfg.nomeAnterior || 'no período anterior', cor: 0 });
        const extra = cfg.extra ? cfg.extra(i) : [];
        preencherDica(cfg.tituloDica ? cfg.tituloDica(i) : rotulos[i], linhas.concat(extra), cfg.notaDica ? cfg.notaDica(i) : null);
      },
      esconder: () => grupos.forEach((g) => g.classList.remove('ativa')),
    });
  }

  // ---------- gráfico de linhas no tempo (últimas 24 h) ----------
  // Junta as fotos por minuto em blocos (1, 2, 5, 10, 15, 30 ou 60 min), conforme a largura:
  // por bloco, "max" pega o maior valor (picos), "media" a média por minuto e "soma" soma tudo.
  function agruparAmostras(amostras, minutos, campos) {
    const tam = minutos * 60e3;
    const blocos = new Map();
    for (const a of amostras) {
      const k = Math.floor(a.ts / tam) * tam;
      let b = blocos.get(k);
      if (!b) { b = { ts: k, n: 0, soma: {}, max: {}, livekitOk: true, latSoma: 0, latN: 0 }; blocos.set(k, b); }
      b.n++;
      for (const c of campos) { const v = a[c] || 0; b.soma[c] = (b.soma[c] || 0) + v; b.max[c] = Math.max(b.max[c] || 0, v); }
      if (!a.livekitOk) b.livekitOk = false;
      if (!vazio(a.latencia)) { b.latSoma += a.latencia; b.latN++; }
    }
    return [...blocos.values()].sort((p, q) => p.ts - q.ts);
  }
  function valorDoBloco(b, campo, modo) {
    if (modo === 'soma') return b.soma[campo] || 0;
    if (modo === 'media') return Math.round(((b.soma[campo] || 0) / b.n) * 10) / 10;
    return b.max[campo] || 0;
  }
  function desenharLinhas(area, cfg) {
    const { amostras, series, inicio, fim, formatar = num, altura = 230 } = cfg;
    const eixo = cfg.eixo || compacto;
    area.textContent = '';
    if (!amostras.length) { area.append(el('div', { classe: 'vazio', texto: cfg.vazio || 'As medições começam alguns minutos depois de o servidor ligar.' })); return; }
    const W = larguraDe(area); const H = altura;
    const pwAprox = W - 50;
    const minutosNaJanela = (fim - inicio) / 60e3;
    const minutos = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360].find((m) => m >= (cfg.cadaMin || 1) && minutosNaJanela / m <= Math.max(48, pwAprox / 3)) || 360;
    const blocos = agruparAmostras(amostras, minutos, series.map((se) => se.campo).concat(cfg.camposExtras || []));
    const tempos = blocos.map((b) => b.ts + (minutos * 60e3) / 2);
    const valores = series.map((se) => blocos.map((b) => valorDoBloco(b, se.campo, se.modo || 'max')));
    const maxV = Math.max(0, ...valores.flat());
    const esc = cfg.teto ? { max: cfg.teto, passos: [0, 0.25, 0.5, 0.75, 1].map((x) => x * cfg.teto) } : escalaY(maxV, cfg.inteiro !== false);
    const M = { t: 10, r: 10, b: 26, l: Math.max(26, Math.max(...esc.passos.map((v) => larguraTexto(eixo(v)))) + 10) };
    const pw = W - M.l - M.r; const ph = H - M.t - M.b;
    const x = (t) => M.l + ((t - inicio) / (fim - inicio)) * pw;
    const y = (v) => M.t + ph - (v / esc.max) * ph;
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', tabindex: 0, 'aria-label': cfg.descricao || '' });
    for (const v of esc.passos) {
      const yy = Math.round(y(v)) + 0.5;
      svg.append(s('line', { x1: M.l, x2: W - M.r, y1: yy, y2: yy, class: v === 0 ? 'linha-base' : 'linha-grade' }));
      svg.append(s('text', { x: M.l - 6, y: yy + 3.5, 'text-anchor': 'end', class: 'eixo-texto' }, eixo(v)));
    }
    // marcas a cada 3 h (ou 6 h em tela estreita), no horário de Brasília
    const emDias = fim - inicio > 48 * 3600e3;
    const passoH = emDias ? 24 * Math.ceil((fim - inicio) / 86400e3 / Math.max(2, Math.floor(pw / 70))) : pw < 420 ? 6 : 3; const passoMs = passoH * 3600e3; const fusoMs = 3 * 3600e3;
    for (let t = Math.ceil((inicio - fusoMs) / passoMs) * passoMs + fusoMs; t <= fim; t += passoMs) {
      if (t < inicio) continue;
      svg.append(s('text', { x: x(t), y: H - 8, 'text-anchor': 'middle', class: 'eixo-texto' }, emDias ? fmtData(t).slice(0, 5) : fmtHora(t)));
    }
    // linhas (com buraco onde faltou medição: servidor desligado)
    const buraco = Math.max(minutos, cfg.cadaMin || 1) * 60e3 * 1.5 + 2 * 60e3;
    series.forEach((se, k) => {
      let d = ''; let anterior = null; const trechos = []; let trecho = [];
      tempos.forEach((t, i) => {
        const quebra = anterior === null || t - anterior > buraco;
        if (quebra && trecho.length) { trechos.push(trecho); trecho = []; }
        d += `${quebra ? 'M' : 'L'}${x(t).toFixed(1)},${y(valores[k][i]).toFixed(1)}`;
        trecho.push([t, valores[k][i]]);
        anterior = t;
      });
      if (trecho.length) trechos.push(trecho);
      if (cfg.preencher && series.length === 1) {
        for (const tr of trechos) {
          if (tr.length < 2) continue;
          const z = `M${x(tr[0][0]).toFixed(1)},${y(0)}` + tr.map((p) => `L${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join('') + `L${x(tr[tr.length - 1][0]).toFixed(1)},${y(0)}Z`;
          svg.append(s('path', { d: z, class: 'lavagem f' + se.cor }));
        }
      }
      svg.append(s('path', { d, class: 'linha t' + se.cor }));
    });
    const mira = s('line', { x1: 0, x2: 0, y1: M.t, y2: M.t + ph, class: 'mira', visibility: 'hidden' });
    svg.append(mira);
    const pontos = series.map((se) => { const c = s('circle', { r: 4, cx: 0, cy: 0, class: 'ponto f' + se.cor, visibility: 'hidden' }); svg.append(c); return c; });
    svg.append(s('rect', { x: M.l, y: M.t, width: pw, height: ph, class: 'alvo' }));
    area.append(svg);

    function maisPerto(t) {
      let lo = 0; let hi = tempos.length - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (tempos[m] < t) lo = m; else hi = m; }
      return Math.abs(tempos[lo] - t) <= Math.abs(tempos[hi] - t) ? lo : hi;
    }
    interativo(svg, area, tempos.length, {
      inicial: tempos.length - 1,
      indice: (e) => {
        const r = svg.getBoundingClientRect(); const px = (e.clientX - r.left) * (W / r.width);
        if (px < M.l - 4 || px > W - M.r + 4) return null;
        return maisPerto(inicio + ((px - M.l) / pw) * (fim - inicio));
      },
      posicao: (i) => { const r = svg.getBoundingClientRect(); const k = r.width / W; return { x: r.left + x(tempos[i]) * k, y: r.top + (M.t + 20) * k }; },
      mostrar: (i) => {
        const xx = Math.round(x(tempos[i])) + 0.5;
        mira.setAttribute('x1', xx); mira.setAttribute('x2', xx); mira.setAttribute('visibility', 'visible');
        series.forEach((se, k) => {
          pontos[k].setAttribute('cx', x(tempos[i])); pontos[k].setAttribute('cy', y(valores[k][i])); pontos[k].setAttribute('visibility', 'visible');
        });
        const b = blocos[i];
        const titulo = minutos === 1 ? fmtDataHora(b.ts) : `${emDias ? fmtData(b.ts).slice(0, 5) + ', ' : ''}das ${fmtHora(b.ts)} às ${fmtHora(b.ts + minutos * 60e3)}`;
        const linhas = series.map((se, k) => ({ valor: formatar(valores[k][i]), nome: se.nome, cor: se.cor }));
        preencherDica(titulo, linhas.concat(cfg.extra ? cfg.extra(b) : []), minutos > 1 ? (cfg.notaAgrupado ? cfg.notaAgrupado(minutos) : `Maior valor em cada ${minutos} min.`) : null);
      },
      esconder: () => { mira.setAttribute('visibility', 'hidden'); pontos.forEach((p) => p.setAttribute('visibility', 'hidden')); },
    });
  }

  // ---------- barras deitadas (versões, downloads por versão) ----------
  function desenharDeitadas(area, cfg) {
    const { itens, formatar = num } = cfg;
    area.textContent = '';
    if (!itens.length) { area.append(el('div', { classe: 'vazio', texto: cfg.vazio || 'Ainda sem dados.' })); return; }
    const W = larguraDe(area);
    const linhaH = 30; const espessura = 14;
    const H = itens.length * linhaH + 6;
    const larguraRotulo = Math.min(W * 0.42, Math.max(...itens.map((it) => larguraTexto(it.rotulo))) + 12);
    const larguraValor = Math.max(...itens.map((it) => larguraTexto(formatar(it.valor)))) + 10;
    const pw = Math.max(20, W - larguraRotulo - larguraValor - 4);
    const max = Math.max(1, ...itens.map((it) => it.valor || 0));
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', tabindex: 0, 'aria-label': cfg.descricao || '' });
    svg.append(s('line', { x1: larguraRotulo + 0.5, x2: larguraRotulo + 0.5, y1: 2, y2: H - 2, class: 'linha-base' }));
    const grupos = [];
    itens.forEach((it, i) => {
      const yc = 3 + i * linhaH + linhaH / 2;
      svg.append(s('text', { x: larguraRotulo - 8, y: yc + 4, 'text-anchor': 'end', class: 'rotulo-dado' }, it.rotulo));
      const w = Math.max(it.valor > 0 ? 2 : 0, ((it.valor || 0) / max) * pw);
      const g = s('g', { class: 'marca-dado' });
      if (w > 0) g.append(s('path', { d: barraHorizontal(larguraRotulo + 1, yc - espessura / 2, w, espessura, 4), class: 'f' + (it.cor || cfg.cor || 1) }));
      svg.append(g); grupos.push(g);
      svg.append(s('text', { x: larguraRotulo + 1 + w + 6, y: yc + 4, class: 'rotulo-dado' }, formatar(it.valor)));
    });
    svg.append(s('rect', { x: 0, y: 0, width: W, height: H, class: 'alvo' }));
    area.append(svg);
    interativo(svg, area, itens.length, {
      inicial: 0,
      indice: (e) => { const r = svg.getBoundingClientRect(); const py = (e.clientY - r.top) * (H / r.height); const i = Math.floor((py - 3) / linhaH); return i >= 0 && i < itens.length ? i : null; },
      posicao: (i) => { const r = svg.getBoundingClientRect(); const k = r.width / W; return { x: r.left + (larguraRotulo + 40) * k, y: r.top + (3 + i * linhaH + linhaH) * k }; },
      mostrar: (i) => {
        grupos.forEach((g, k) => g.classList.toggle('ativa', k === i));
        preencherDica(itens[i].rotulo, [{ valor: formatar(itens[i].valor), nome: cfg.nomeValor || '' }].concat(itens[i].extra || []), itens[i].nota || null);
      },
      esconder: () => grupos.forEach((g) => g.classList.remove('ativa')),
    });
  }

  // ---------- mapa de calor (dia da semana x hora) ----------
  function desenharCalor(area, { matriz, formatar, descricao }) {
    area.textContent = '';
    const W = larguraDe(area); const esq = W < 480 ? 30 : 40; const folga = 2; const cw = (W - esq) / 24; const ch = Math.max(20, Math.min(30, cw * 0.8)); const H = 7 * ch + 22;
    const ordem = [1, 2, 3, 4, 5, 6, 0]; // a semana começa na segunda
    const max = Math.max(0, ...matriz.filter(Boolean).flat());
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', tabindex: 0, 'aria-label': descricao });
    const celulas = [];
    ordem.forEach((w, l) => {
      svg.append(s('text', { x: 0, y: l * ch + ch / 2 + 4, class: 'eixo-texto' }, SEMANA[w]));
      for (let h = 0; h < 24; h++) {
        const v = matriz[w] ? matriz[w][h] : null;
        const c = s('rect', { x: esq + h * cw, y: l * ch, width: cw - folga, height: ch - folga, rx: 3, class: 'celula' + (vazio(v) ? ' sem' : v === 0 ? ' zero' : '') });
        if (v > 0) c.style.fillOpacity = String(0.14 + 0.86 * Math.sqrt(v / max)); // a raiz deixa as horas fracas visíveis
        svg.append(c); celulas.push({ c, w, h, v });
      }
    });
    for (let h = 0; h < 24; h += W < 480 ? 6 : 3) svg.append(s('text', { x: esq + h * cw + (cw - folga) / 2, y: H - 4, 'text-anchor': 'middle', class: 'eixo-texto' }, `${h}h`));
    svg.append(s('rect', { x: esq, y: 0, width: W - esq, height: 7 * ch, class: 'alvo' }));
    area.append(svg);
    const maior = celulas.reduce((m, x, i) => ((x.v || 0) > (celulas[m].v || 0) ? i : m), 0);
    interativo(svg, area, celulas.length, {
      inicial: maior, passoVertical: 24,
      indice: (e) => { const r = svg.getBoundingClientRect(); const k = W / r.width; const x = (e.clientX - r.left) * k - esq; const y = (e.clientY - r.top) * k; const h = Math.floor(x / cw); const l = Math.floor(y / ch); return x < 0 || h > 23 || l < 0 || l > 6 ? null : l * 24 + h; },
      posicao: (i) => { const r = celulas[i].c.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height }; },
      mostrar: (i) => { celulas.forEach((x, k) => x.c.classList.toggle('ativa', k === i)); const x = celulas[i]; preencherDica(`${SEMANA_LONGA[x.w]}, das ${x.h}h às ${(x.h + 1) % 24}h`, [vazio(x.v) ? { valor: 'sem medição', nome: '' } : { valor: formatar(x.v).valor, nome: formatar(x.v).nome }]); },
      esconder: () => celulas.forEach((x) => x.c.classList.remove('ativa')),
    });
  }
  const escalaCalor = () => { const e = el('div', { classe: 'escala', 'aria-hidden': 'true' }, 'menos'); for (const v of [0.14, 0.4, 0.6, 0.8, 1]) { const i = el('i'); i.style.opacity = String(v); e.append(i); } e.append('mais'); return e; };

  // ---------- faixa de 90 dias (quedas) ----------
  function desenharDias(area, { dias, campo, nome }) {
    area.textContent = '';
    const W = larguraDe(area); const H = 34; const n = W < 480 ? 45 : dias.length; const l = dias.slice(-n); const banda = W / n; const larg = Math.max(2, banda - 2);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', tabindex: 0, 'aria-label': `${nome}: tempo fora do ar por dia` }); const barras = [];
    l.forEach((d, i) => {
      const seg = d[campo]; const nivel = vazio(seg) ? 'sem' : seg === 0 ? 'bom' : seg < 600 ? 'atencao' : 'critico'; const alt = nivel === 'bom' || nivel === 'sem' ? 20 : H; // dia com queda é mais alto: não depende só da cor
      const r = s('rect', { x: i * banda, y: H - alt, width: larg, height: alt, rx: Math.min(2, larg / 3), class: 'dia-' + nivel }); svg.append(r); barras.push(r);
    });
    svg.append(s('rect', { x: 0, y: 0, width: W, height: H, class: 'alvo' })); area.append(svg);
    interativo(svg, area, n, {
      inicial: n - 1, indice: (e) => { const r = svg.getBoundingClientRect(); return Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * n))); },
      posicao: (i) => { const r = barras[i].getBoundingClientRect(); return { x: r.left, y: r.bottom }; },
      mostrar: (i) => { barras.forEach((b, k) => b.classList.toggle('dia-ativo', k === i)); const seg = l[i][campo]; preencherDica(`${SEMANA_LONGA[new Date(l[i].dia + 'T12:00:00Z').getUTCDay()]}, ${fmtDiaCurto(l[i].dia)}`, [vazio(seg) ? { valor: 'sem registro', nome: '' } : seg ? { valor: tempo(seg), nome: 'fora do ar' } : { valor: 'Nenhuma queda', nome: '' }]); },
      esconder: () => barras.forEach((b) => b.classList.remove('dia-ativo')),
    });
  }

  // ---------- peças ----------
  const DESENHOS = {
    bom: 'M4 12.5l5 5L20 6.5', atencao: 'M12 3.5L22 20.500H2zM12 10v4.500M12 17.400v.1', critico: 'M12 3a9 9 0 100 18 9 9 0 000-18zM8.700 8.700l6.600 6.600M15.300 8.700l-6.600 6.600', info: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v5M12 7.700v.1',
    visao: 'M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z', pessoas: 'M9 11a3.500 3.500 0 100-7 3.500 3.500 0 000 7zM2.500 20c0-3.600 2.900-6 6.500-6s6.500 2.400 6.500 6M16 4.500a3.200 3.200 0 010 6M18 14.500c2.200.8 3.500 2.800 3.500 5.500',
    chamadas: 'M4 14v-2a8 8 0 0116 0v2M4 14h3v6H5.500A1.500 1.500 0 014 18.500zM20 14h-3v6h1.500a1.500 1.500 0 001.500-1.500z', mensagens: 'M4 5h16v11H10l-5 4v-4H4z', servidores: 'M12 3l9 4.500-9 4.500-9-4.500zM3 12l9 4.500 9-4.500M3 16.500L12 21l9-4.500',
    versoes: 'M12 3v11M7.500 10l4.500 4.500 4.500-4.500M4 20h16', maquinas: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4', quedas: 'M2.500 12h4.500l2.500-7 4.500 14 2.500-7h5', moderacao: 'M12 3l8 3v6c0 4.500-3.300 7.700-8 9-4.700-1.300-8-4.500-8-9V6z',
  };
  function icone(nome) { const g = s('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }); g.append(s('path', { d: DESENHOS[nome] })); return g; }
  const TEXTO_NIVEL = { bom: 'Funcionando', atencao: 'Atenção', critico: 'Problema' };
  const sinal = (nivel, texto) => el('span', { classe: 'estado cor-' + nivel }, icone(nivel === 'nada' ? 'info' : nivel), texto || TEXTO_NIVEL[nivel]);
  // Texto de tempo a partir de segundos.
  function tempo(seg) { if (seg < 90) return `${Math.max(1, Math.round(seg))} s`; const m = Math.round(seg / 60); if (m < 60) return `${m} min`; const h = Math.floor(m / 60); if (h < 48) return `${h} h${m % 60 ? ` ${m % 60} min` : ''}`; return `${Math.floor(h / 24)} dias`; }
  function quando(ts) { const hoje = fmtData(Date.now()); const d = fmtData(ts); if (d === hoje) return `hoje, ${fmtHora(ts)}`; if (d === fmtData(Date.now() - 86400e3)) return `ontem, ${fmtHora(ts)}`; return `${d.slice(0, 5)}, ${fmtHora(ts)}`; }
  const gb = (x) => (x >= 1000 ? `${nf2.format(x / 1000)} TB` : `${x < 10 ? nf1.format(x) : nf.format(Math.round(x))} GB`);
  const nivelDe = (pct, atencao, critico) => (vazio(pct) ? '' : pct >= critico ? 'critico' : pct >= atencao ? 'atencao' : '');

  function quadro(titulo, sub, ...filhos) { return el('section', { classe: 'quadro' }, el('div', { classe: 'quadro-topo' }, el('div', null, el('h2', { texto: titulo }), sub ? el('p', { classe: 'quadro-sub', texto: sub }) : null)), filhos); }
  // Gráfico com título, legenda e a mesma informação em tabela.
  function quadroGrafico(id, cfg) {
    const botao = cfg.tabela ? el('button', { classe: 'botao-tabela', type: 'button' }) : null; const area = el('div', { classe: 'grafico' }); const areaTabela = el('div', { classe: 'rolagem alta' });
    const raiz = el('section', { classe: 'quadro' }, el('div', { classe: 'quadro-topo' }, el('div', null, el('h2', { texto: cfg.titulo }), cfg.sub ? el('p', { classe: 'quadro-sub', texto: cfg.sub }) : null), cfg.controle || null, botao));
    if (cfg.legenda) raiz.append(el('ul', { classe: 'legenda', 'aria-label': 'Legenda' }, cfg.legenda.map((it) => el('li', null, el('i', { classe: (it.linha ? 'chave-linha' : 'chave-barra') + ' b' + it.cor }), it.nome))));
    raiz.append(area); if (cfg.escala) raiz.append(cfg.escala); raiz.append(areaTabela); if (cfg.nota) raiz.append(el('p', { classe: 'nota', texto: cfg.nota }));
    const aberta = () => Boolean(botao) && tabelasAbertas.has(id);
    function aplicar() {
      area.hidden = aberta(); areaTabela.hidden = !aberta(); if (cfg.escala) cfg.escala.hidden = aberta();
      if (botao) { botao.textContent = aberta() ? 'Ver gráfico' : 'Ver tabela'; botao.setAttribute('aria-label', `${botao.textContent}: ${cfg.titulo}`); }
      if (aberta() && !areaTabela.firstChild) areaTabela.append(cfg.tabela());
    }
    const desenhar = () => { if (!aberta() && area.isConnected) cfg.desenhar(area); };
    if (botao) botao.addEventListener('click', () => { if (aberta()) tabelasAbertas.delete(id); else tabelasAbertas.add(id); aplicar(); desenhar(); });
    aplicar(); redesenhar.push(desenhar);
    return raiz;
  }
  function tabela(colunas, linhas) {
    const t = el('table'); t.append(el('thead', null, el('tr', null, colunas.map((c) => el('th', { classe: c.num ? 'num' : null, scope: 'col', texto: c.nome }))))); const corpo = el('tbody');
    for (const l of linhas) corpo.append(el('tr', null, l.map((v, i) => el('td', { classe: colunas[i].num ? 'num' : colunas[i].quebra ? 'quebra' : null }, v instanceof Node ? v : String(v)))));
    t.append(corpo); return t;
  }
  // Tabela que ordena ao clicar no nome da coluna. Cada coluna: { nome, num, valor(linha) para ordenar, celula(linha) para mostrar }.
  function tabelaOrdenavel(id, colunas, linhas, padrao) {
    const caixa = el('div', { classe: 'rolagem' });
    function montar() {
      const o = estado.ordem[id] || padrao; const c = colunas[o.coluna]; const ordenadas = linhas.slice().sort((a, b) => { const x = c.valor(a); const y = c.valor(b); const vx = vazio(x); const vy = vazio(y); if (vx || vy) return vx - vy; return (typeof x === 'string' ? x.localeCompare(y, 'pt-BR', { sensitivity: 'base' }) : x - y) * (o.desce ? -1 : 1); });
      const t = tabela(colunas, ordenadas.map((l) => colunas.map((k) => k.celula(l)))); [...t.querySelectorAll('th')].forEach((th, i) => {
        const b = el('button', { type: 'button', texto: colunas[i].nome }); th.textContent = ''; th.append(b); if (i === o.coluna) th.setAttribute('aria-sort', o.desce ? 'descending' : 'ascending');
        b.addEventListener('click', () => { estado.ordem[id] = { coluna: i, desce: i === o.coluna ? !o.desce : Boolean(colunas[i].num) }; montar(); caixa.querySelectorAll('th button')[i].focus(); });
      });
      caixa.textContent = ''; caixa.append(t);
    }
    montar(); return caixa;
  }

  // ---------- números com comparação ----------
  // bom = 'sobe' | 'desce' | null (quando mais não é melhor nem pior)
  function delta(c, { bom = 'sobe', formatar = num } = {}) {
    if (!c) return null;
    const caixa = el('p', { classe: 'delta', title: `${estado.dias} dias completos: ${formatar(c.agora)}. Nos ${estado.dias} dias antes: ${formatar(c.antes)}.` });
    if (!c.antes) { caixa.append(c.agora ? 'antes não tinha' : 'igual ao período anterior'); return caixa; }
    if (Math.max(c.agora, c.antes) < 10) { caixa.append(c.agora === c.antes ? 'igual ao período anterior' : `${formatar(c.antes)} nos ${estado.dias} dias antes`); return caixa; } // com tão pouco, a porcentagem engana
    const p = Math.round((c.agora / c.antes - 1) * 100); if (Math.abs(p) < 2) { caixa.append('igual ao período anterior'); return caixa; }
    caixa.append(el('b', { classe: bom ? ((p > 0) === (bom === 'sobe') ? 'sobe' : 'desce') : null, texto: `${p > 0 ? '▲' : '▼'} ${nf.format(Math.abs(p))}%` }), ` que nos ${estado.dias} dias antes`); return caixa;
  }
  function faisca(valores) {
    const v = valores.map((x) => (vazio(x) ? null : x)); if (v.filter((x) => x !== null).length < 3) return null;
    const passo = Math.max(1, Math.ceil(v.length / 30)); const g = []; for (let i = 0; i < v.length; i += passo) { const p = v.slice(i, i + passo).filter((x) => x !== null); g.push(p.length ? p.reduce((a, b) => a + b, 0) / p.length : null); }
    const max = Math.max(...g.filter((x) => x !== null)) || 1; const svg = s('svg', { viewBox: '0 0 100 30', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    svg.append(s('path', { class: 'faisca', d: g.map((x, i) => (x === null ? '' : `${i && g[i - 1] !== null ? 'L' : 'M'}${(i / (g.length - 1) * 100).toFixed(1)},${(28 - (x / max) * 26).toFixed(1)}`)).join('') }));
    return el('div', { classe: 'numero-faisca' }, svg);
  }
  function faixa(itens) {
    return el('div', { classe: 'faixa' }, itens.filter(Boolean).map((n) => el('div', { classe: 'numero' },
      el('p', { classe: 'numero-rotulo', texto: n.rotulo }), n.estado ? el('p', { classe: 'numero-valor texto' }, sinal(...n.estado)) : el('p', { classe: 'numero-valor' + (n.texto ? ' texto' : ''), texto: n.valor }),
      n.delta || null, n.detalhe ? el('p', { classe: 'numero-detalhe', texto: n.detalhe }) : null, n.faisca || null)));
  }
  function medidor(nome, pct, valor, extra, nivel) {
    const barra = el('span'); barra.style.width = `${Math.max(0, Math.min(100, pct || 0))}%`;
    return el('div', { classe: 'medidor' + (nivel ? ' ' + nivel : '') }, el('span', { classe: 'medidor-nome', texto: nome }),
      el('div', { classe: 'medidor-trilho', role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(pct || 0), 'aria-label': nome }, barra), el('span', { classe: 'medidor-valor' }, valor, extra ? el('small', { texto: ' ' + extra }) : null));
  }
  const fatos = (pares) => el('dl', { classe: 'fatos' }, pares.filter(Boolean).flatMap(([k, v]) => [el('dt', { texto: k }), el('dd', null, v instanceof Node ? v : String(v))]));

  // ---------- séries por dia ----------
  const rotulosDias = (serie) => serie.map((r) => fmtDiaCurto(r.dia));
  const tituloDia = (serie) => (i) => `${semanaDoDia(serie[i].dia)}, ${fmtDiaCurto(serie[i].dia)}`;
  function indiceInicio(serie) { if (!serie.length || serie[0].coletado) return null; const i = serie.findIndex((r) => r.coletado); return i > 0 ? i : null; }
  const notaSemColeta = (serie) => (i) => (serie[i].coletado ? null : 'Antes do início das estatísticas.');
  const diaNaTabela = (r) => `${semanaDoDia(r.dia)} ${fmtDiaCurto(r.dia)}`;
  // Valores do período de antes, para a linha cinza (só se ele foi medido inteiro).
  const deAntes = (d, f) => (d.serieAnterior.length && d.serieAnterior.every((r) => r.coletado) ? d.serieAnterior.map(f) : null);
  const legendaAntes = (nome, antes) => (antes ? [{ nome, cor: 1 }, { nome: 'Período anterior', cor: 0, linha: true }] : null);

  // ---------- Visão geral ----------
  function textoDaSituacao(d) {
    const partes = []; const mais = d.situacao.mais; const q = d.quedas; const b = d.saude.backup;
    if (d.situacao.nivel !== 'bom') { const p = d.problemas.find((x) => x.titulo === d.situacao.titulo); if (p) partes.push(p.detalhe); if (mais) partes.push(`Mais ${pl(mais, 'item pede', 'itens pedem')} atenção.`); return partes.join(' '); }
    if (q.ultima) { const seg = (d.geradoEm - q.ultima) / 1000; partes.push(seg < 86400 ? `Última queda há ${tempo(seg)}.` : `${pl(Math.floor(seg / 86400), 'dia', 'dias')} sem queda.`); } else if (q.desde) partes.push(`Nenhuma queda desde ${fmtData(q.desde)}.`);
    if (b && b.ultimo) partes.push(`Último backup ${quando(b.ultimo.ts).replace(',', ' às')}${b.status && b.status.vps === 'ok' ? ', com cópia na VPS' : ''}.`);
    return partes.join(' ');
  }
  const DA_MAQUINA = {
    notebook: ['internet', 'tunel', 'disco-notebook', 'cpu-notebook', 'memoria-notebook', 'temperatura', 'bateria', 'dados', 'erros', 'monitor'],
    vps: ['calls', 'disco-vps', 'cpu-vps', 'memoria-vps', 'trafego', 'certificado', 'vps-muda', 'vigia'],
  };
  function nivelMaquina(d, nome) { const l = d.problemas.filter((p) => p.nivel !== 'info' && DA_MAQUINA[nome].includes(p.id)).map((p) => p.nivel); return l.includes('critico') ? 'critico' : l.length ? 'atencao' : 'bom'; }
  function mapa(d) {
    const nb = d.maquinas.notebook; const vps = d.maquinas.vps; const lk = d.agora.livekit; const tem = (id) => d.problemas.some((p) => p.id === id); const semCasa = tem('internet') || tem('tunel'); const semCall = tem('calls');
    const nNb = nivelMaquina(d, 'notebook'); const nVps = nivelMaquina(d, 'vps');
    const classe = (n) => (n === 'bom' ? '' : ' ' + n); const linhas = (l) => el('dl', { classe: 'no-linhas' }, l.filter(Boolean).map(([k, v]) => el('div', null, el('dt', { texto: k }), el('dd', { texto: v }))));
    const h = d.saude; const memNb = nb.memoria ? nb.memoria.pct : h.memoriaNotebook ? (1 - h.memoriaNotebook.livreGB / h.memoriaNotebook.totalGB) * 100 : null;
    const gente = el('a', { classe: 'no no-gente', href: '#/pessoas' }, el('div', { classe: 'no-topo' }, el('span', { classe: 'no-nome', texto: 'Quem está usando' })), el('p', { classe: 'no-grande', texto: num(d.agora.online) }), el('p', { classe: 'no-texto', texto: d.agora.online === 1 ? 'pessoa online agora' : 'pessoas online agora' }),
      linhas([['Em call', semCall || vazio(d.agora.emChamada) ? '–' : num(d.agora.emChamada)], ['Transmitindo', semCall || vazio(d.agora.transmitindo) ? '–' : num(d.agora.transmitindo)], ['Usaram hoje', num(d.pessoas.ativasHoje)]]));
    const casa = el('a', { classe: 'no no-notebook' + classe(nNb), href: '#/maquinas' }, el('div', { classe: 'no-topo' }, el('span', null, el('span', { classe: 'no-nome', texto: 'Notebook' }), el('span', { classe: 'no-onde', texto: ' em casa' })), sinal(nNb)),
      linhas([nb.instalado && !vazio(nb.cpuPct) ? ['Processador', pct(nb.cpuPct)] : null, ['Memória', pct(memNb)], h.disco ? ['Disco livre', gb(h.disco.livreGB)] : null, !vazio(h.temperaturaC) ? ['Temperatura', `${Math.round(h.temperaturaC)} °C`] : null]));
    const nuvem = el('a', { classe: 'no no-vps' + classe(nVps), href: '#/maquinas' }, el('div', { classe: 'no-topo' }, el('span', null, el('span', { classe: 'no-nome', texto: 'VPS' }), el('span', { classe: 'no-onde', texto: ' calls' })), sinal(nVps)),
      linhas([['Resposta', lk && lk.ok && !vazio(lk.latenciaMs) ? `${num(lk.latenciaMs)} ms` : '–'], vps.instalado && !vazio(vps.cpuPct) ? ['Processador', pct(vps.cpuPct)] : null, vps.instalado && vps.memoria ? ['Memória', pct(vps.memoria.pct)] : null, vps.trafego ? ['Tráfego', pct(vps.trafego.pct)] : null]));
    const svg = s('svg', { class: 'ligacoes', 'aria-hidden': 'true' });
    const placa1 = el('span', { classe: 'placa' + (semCasa ? ' critico' : ''), texto: semCasa ? 'Túnel fora do ar' : 'Túnel da Cloudflare' }); const placa2 = el('span', { classe: 'placa' + (semCall ? ' critico' : ''), texto: semCall ? 'Calls fora do ar' : 'Voz e transmissão' });
    const raiz = el('section', { classe: 'quadro mapa', 'aria-label': 'Como as peças estão ligadas agora' }, svg, gente, casa, nuvem, placa1, placa2);
    // As linhas saem da posição real das caixas, então valem para qualquer largura (no celular elas descem).
    redesenhar.push(() => {
      if (!raiz.isConnected) return; const o = raiz.getBoundingClientRect(); const c = (e) => { const r = e.getBoundingClientRect(); return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height }; }; const g = c(gente); const a = c(casa); const b = c(nuvem); svg.textContent = '';
      const deLado = a.x > g.x + g.w; const caminho = (alvo, parte) => {
        if (deLado) { const x1 = g.x + g.w; const y1 = g.y + g.h * parte; const y2 = alvo.y + alvo.h / 2; const m = (x1 + alvo.x) / 2; return { d: `M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${alvo.x} ${y2}`, mx: m, my: (y1 + y2) / 2 }; }
        // No celular as caixas ficam uma embaixo da outra: a linha das calls passa por trás do notebook e desce até a VPS.
        const x = g.x + g.w * (alvo === a ? 0.28 : 0.72); return { d: `M${x} ${g.y + g.h}V${alvo.y}`, mx: x, my: ((alvo === a ? g.y + g.h : a.y + a.h) + alvo.y) / 2 };
      };
      for (const [alvo, parte, quebrada, placa, movimento, voz] of [[a, 0.33, semCasa, placa1, d.agora.online > 0, false], [b, 0.67, semCall, placa2, (d.agora.emChamada || 0) > 0, true]]) {
        const k = caminho(alvo, parte); svg.append(s('path', { d: k.d, class: 'ligacao' + (quebrada ? ' critico' : '') })); if (!quebrada && movimento) svg.append(s('path', { d: k.d, class: 'fluxo' + (voz ? ' voz' : '') })); placa.style.left = `${k.mx}px`; placa.style.top = `${k.my}px`;
      }
    });
    return raiz;
  }
  const MOTIVOS = { reiniciado: 'O notebook foi reiniciado', parado: 'O servidor foi parado e ligado de novo', luz: 'O notebook desligou de repente (faltou luz ou travou)', travou: 'O servidor parou sozinho e voltou', antigo: 'Motivo não anotado (antes deste painel)', internet: 'A internet de casa caiu', calls: 'O servidor de voz não respondeu', acesso: 'De fora, ninguém conseguia chegar no servidor' };
  const O_QUE = { servidor: 'App fora do ar', internet: 'App fora do ar', acesso: 'App fora do ar', calls: 'Calls fora do ar' };
  function acontecimentos(d) {
    const l = [];
    for (const q of d.quedas.lista) l.push(q.fim === null ? { ts: q.inicio, nivel: 'critico', titulo: O_QUE[q.tipo], texto: `${MOTIVOS[q.motivo] || ''}. Ainda não voltou.` } : { ts: q.fim, nivel: 'atencao', titulo: `${O_QUE[q.tipo]} por ${tempo((q.fim - q.inicio) / 1000)}`, texto: `${MOTIVOS[q.motivo] || ''}.` });
    for (const r of d.quedas.reinicios) l.push({ ts: r.ts, nivel: 'info', titulo: 'Servidor reiniciado', texto: `Voltou em ${tempo(r.seg)}.` });
    for (const v of d.downloads.versoes) if (v.publicadaEm) l.push({ ts: v.publicadaEm, nivel: 'info', titulo: `Versão ${v.versao} lançada`, texto: `${pl(v.instalador, 'download', 'downloads')} até agora.` });
    for (const b of (d.saude.backup && d.saude.backup.lista) || []) l.push({ ts: b.ts, nivel: 'bom', titulo: 'Backup feito', texto: `${b.kb >= 1024 ? `${nf1.format(b.kb / 1024)} MB` : `${num(b.kb)} KB`} de dados.` });
    for (const x of d.servidores.lista) if (x.criadoEm) l.push({ ts: x.criadoEm, nivel: 'info', titulo: `Servidor "${x.nome}" criado`, texto: `Por ${x.dono}.` });
    return l.sort((a, b) => b.ts - a.ts);
  }
  const PAGINA_DO = { maquinas: 'Máquinas', quedas: 'Quedas', versoes: 'Versões', moderacao: 'Moderação' };
  function itemProblema(p) {
    const t = el('p', { classe: 'item-texto' }, p.detalhe); if (p.fazer) { const i = p.fazer.indexOf(': '); if (/^(No notebook|Na VPS|Entre na VPS e rode)$/.test(p.fazer.slice(0, i))) t.append(' ', p.fazer.slice(0, i + 1), ' ', el('code', { texto: p.fazer.slice(i + 2) })); else t.append(' ', p.fazer); }
    return el('li', null, el('span', { classe: 'item-icone cor-' + p.nivel }, icone(p.nivel)), el('p', { classe: 'item-titulo' }, PAGINA_DO[p.pagina] ? el('a', { href: '#/' + p.pagina, texto: p.titulo }) : p.titulo), t);
  }
  const itemAconteceu = (x) => el('li', null, el('span', { classe: 'item-icone cor-' + x.nivel }, icone(x.nivel)), el('p', { classe: 'item-titulo', texto: x.titulo }), el('span', { classe: 'item-quando', texto: quando(x.ts) }), el('p', { classe: 'item-texto', texto: x.texto }));
  const mensagensDe = (r) => (vazio(r.msgCanal) && vazio(r.msgDm) ? null : (r.msgCanal || 0) + (r.msgDm || 0));

  function quadro24h(d) {
    const a = d.ultimas24h; const furo = a.some((x, i) => i > 0 && x.ts - a[i - 1].ts > 4 * 60e3);
    return quadroGrafico('g-24h', {
      titulo: 'Últimas 24 horas', sub: 'Quantas pessoas ao mesmo tempo, medido a cada minuto.', legenda: [{ nome: 'Online', cor: 1, linha: true }, { nome: 'Em call', cor: 2, linha: true }, { nome: 'Transmitindo', cor: 3, linha: true }], nota: furo ? 'Buraco na linha é quando o servidor estava desligado.' : null,
      desenhar: (area) => desenharLinhas(area, { amostras: a, inicio: d.geradoEm - 24 * 3600e3, fim: d.geradoEm, series: [{ nome: 'online', cor: 1, campo: 'online' }, { nome: 'em call', cor: 2, campo: 'voz' }, { nome: 'transmitindo', cor: 3, campo: 'telas' }], descricao: 'Pessoas online, em call e transmitindo nas últimas 24 horas' }),
      tabela: () => tabela([{ nome: 'Meia hora a partir de' }, { nome: 'Online (máx.)', num: true }, { nome: 'Em call (máx.)', num: true }, { nome: 'Transmitindo (máx.)', num: true }], agruparAmostras(a, 30, ['online', 'voz', 'telas']).reverse().map((b) => [fmtDataHora(b.ts), num(b.max.online), num(b.max.voz), num(b.max.telas)])),
    });
  }
  function paginaVisao(d) {
    const c = d.comparacao; const para = d.problemas; const media = d.serie.reduce((n, r) => n + (r.ativos || 0), 0) / Math.max(1, d.serie.filter((r) => !vazio(r.ativos)).length);
    return [mapa(d),
      para.length ? quadro('Para você resolver', null, el('ul', { classe: 'itens lista-larga' }, para.map(itemProblema))) : null,
      faixa([
        { rotulo: 'Pessoas por dia, em média', valor: nf1.format(media || 0), delta: delta(c.ativosPorDia, { formatar: (x) => nf1.format(x) }), faisca: faisca(d.serie.map((r) => r.ativos)) },
        { rotulo: 'Mensagens', valor: num(d.mensagens.noPeriodo), delta: delta(c.mensagens), faisca: faisca(d.serie.map(mensagensDe)) },
        { rotulo: 'Tempo em call, somando todos', valor: horas(d.chamadas.minutosNoPeriodo), delta: delta(c.minutosVoz, { formatar: horas }), faisca: faisca(d.serie.map((r) => r.minutosVoz)) },
        { rotulo: 'Pessoas novas', valor: num(d.pessoas.novasNoPeriodo), delta: delta(c.novos), faisca: faisca(d.serie.map((r) => r.novos)) },
      ]),
      el('div', { classe: 'par-largo' }, quadro24h(d),
        quadro('O que aconteceu', null, (() => { const l = acontecimentos(d).slice(0, 5); return l.length ? el('ul', { classe: 'itens' }, l.map(itemAconteceu)) : el('p', { classe: 'vazio', texto: 'Ainda sem registros.' }); })()))];
  }

  // ---------- Pessoas ----------
  const SUMIU_MS = 14 * 86400e3;
  function paginaPessoas(d) {
    const p = d.pessoas; const serie = d.serie; const antes = deAntes(d, (r) => r.ativos); const r7 = p.retencao;
    const sumiu = (x) => !x.online && (!x.ultimaVez || d.geradoEm - x.ultimaVez > SUMIU_MS); const nova = (x) => x.desde && d.geradoEm - x.desde < 30 * 86400e3;
    const filtros = { todas: ['Todas', () => true], sumidas: ['Sumidas há 14 dias ou mais', sumiu], novas: ['Novas em 30 dias', nova] };
    const lista = p.lista.filter(filtros[estado.filtroPessoas][1]);
    const chips = el('div', { classe: 'segmentado pequeno' }, Object.entries(filtros).map(([k, [nome, f]]) => { const b = el('button', { type: 'button', 'aria-pressed': String(k === estado.filtroPessoas), texto: `${nome} (${num(p.lista.filter(f).length)})` }); b.addEventListener('click', () => { estado.filtroPessoas = k; desenharPagina(); }); return b; }));
    const q = el('section', { classe: 'quadro' }, el('div', { classe: 'quadro-topo' }, el('div', null, el('h2', { texto: 'Quem usa' }), el('p', { classe: 'quadro-sub', texto: 'Quem tem acesso ao app. Os dias de uso são dos últimos 30 dias.' })), chips));
    q.append(lista.length ? tabelaOrdenavel('pessoas', [
      { nome: 'Pessoa', valor: (x) => x.nome, celula: (x) => el('span', { classe: x.online ? 'ligado-agora' : null, texto: x.nome }) },
      { nome: 'Última vez', num: true, valor: (x) => x.ultimaVez, celula: (x) => (x.online ? 'online agora' : x.ultimaVez ? haQuanto(x.ultimaVez) : el('span', { classe: 'apagado', texto: 'nunca entrou' })) },
      { nome: 'Dias de uso', num: true, valor: (x) => x.diasDeUso, celula: (x) => num(x.diasDeUso) },
      { nome: 'Versão do app', num: true, valor: (x) => x.versao, celula: (x) => (x.versao ? (d.versaoPublicada && compararVersoes(x.versao, d.versaoPublicada) < 0 ? `${x.versao} (antiga)` : x.versao) : '–') },
      { nome: 'Com acesso desde', num: true, valor: (x) => x.desde, celula: (x) => (x.desde ? fmtData(x.desde) : '–') },
    ], lista, { coluna: 1, desce: true }) : el('p', { classe: 'vazio', texto: estado.filtroPessoas === 'sumidas' ? 'Ninguém sumiu. Todo mundo apareceu nos últimos 14 dias.' : 'Ninguém aqui.' }));
    return [faixa([
      { rotulo: 'Usaram hoje', valor: num(p.ativasHoje), detalhe: `${num(d.agora.online)} online agora` }, { rotulo: 'Usaram em 7 dias', valor: num(p.ativas7) }, { rotulo: 'Usaram em 30 dias', valor: num(p.ativas30), detalhe: `de ${num(p.lista.length)} com acesso` },
      r7 && r7.antes ? { rotulo: 'Voltaram nesta semana', valor: pct((r7.voltaram / r7.antes) * 100), detalhe: `${num(r7.voltaram)} de ${num(r7.antes)} que usaram na semana passada` } : null,
      { rotulo: `Novas em ${d.periodoDias} dias`, valor: num(p.novasNoPeriodo), delta: delta(d.comparacao.novos) },
    ]),
    quadroGrafico('g-ativos', {
      titulo: 'Pessoas por dia', sub: 'Quantas pessoas diferentes abriram o app em cada dia.', legenda: legendaAntes('Neste período', antes),
      desenhar: (area) => desenharColunas(area, { categorias: serie, rotulos: rotulosDias(serie), series: [{ nome: 'pessoas', cor: 1, valores: serie.map((r) => r.ativos) }], anterior: antes, anotacao: indiceInicio(serie), textoAnotacao: 'início das estatísticas', tituloDica: tituloDia(serie), notaDica: notaSemColeta(serie), extra: (i) => (serie[i].coletado ? [{ valor: num(serie[i].picoOnline), nome: 'no pico, ao mesmo tempo' }] : []), descricao: 'Pessoas por dia' }),
      tabela: () => tabela([{ nome: 'Dia' }, { nome: 'Pessoas', num: true }, { nome: 'Novas', num: true }, { nome: 'Pico online', num: true }, { nome: 'Logins', num: true }], serie.slice().reverse().map((r) => [diaNaTabela(r), num(r.ativos), num(r.novos), num(r.picoOnline), num(r.logins)])),
    }), q];
  }

  // ---------- Chamadas ----------
  function paginaChamadas(d) {
    const c = d.chamadas; const serie = d.serie; const antes = deAntes(d, (r) => (vazio(r.minutosVoz) ? null : r.minutosVoz / 60)); const calor = c.calor; const temCalor = calor.dias > 0;
    const melhor = temCalor ? calor.media.flatMap((l, w) => (l || []).map((v, h) => ({ v, w, h }))).sort((x, y) => y.v - x.v)[0] : null;
    return [faixa([
      { rotulo: 'Tempo em call, somando todos', valor: horas(c.minutosNoPeriodo), delta: delta(d.comparacao.minutosVoz, { formatar: horas }) }, { rotulo: 'Tempo transmitindo a tela', valor: horas(c.minutosTelaNoPeriodo), delta: delta(d.comparacao.minutosTela, { formatar: horas }) },
      { rotulo: 'Entradas em canais de voz', valor: num(c.entradasNoPeriodo), delta: delta(d.comparacao.entradasVoz) }, { rotulo: 'Mais gente ao mesmo tempo', valor: num(c.picoNoPeriodo) }, { rotulo: 'Barrados em canal cheio', valor: num(c.salasCheiasNoPeriodo), detalhe: `o limite é ${num(d.config.maxPorSala)} por canal` },
    ]),
    quadro('Acontecendo agora', 'Só a quantidade de pessoas, sem os nomes.', d.agora.salas.length ? el('div', { classe: 'rolagem' }, tabela([{ nome: 'Onde' }, { nome: 'Pessoas', num: true }, { nome: 'Transmitindo', num: true }, { nome: 'Começou', num: true }], d.agora.salas.map((x) => [x.servidor ? `${x.servidor}, ${x.canal || 'canal apagado'}` : 'Ligação entre amigos', num(x.pessoas), num(x.telas), quando(x.desde)]))) : el('p', { classe: 'vazio', texto: 'Ninguém em call agora.' })),
    quadroGrafico('g-voz', {
      titulo: 'Horas em call por dia', sub: 'Somando todas as pessoas.', legenda: legendaAntes('Neste período', antes),
      desenhar: (area) => desenharColunas(area, { categorias: serie, rotulos: rotulosDias(serie), inteiro: false, eixo: (v) => `${compacto(v)} h`, formatar: (h) => horas(h * 60), series: [{ nome: 'em call', cor: 1, valores: serie.map((r) => (vazio(r.minutosVoz) ? null : r.minutosVoz / 60)) }], anterior: antes, anotacao: indiceInicio(serie), textoAnotacao: 'início das estatísticas', tituloDica: tituloDia(serie), notaDica: notaSemColeta(serie), extra: (i) => (serie[i].coletado ? [{ valor: horas(serie[i].minutosTela), nome: 'transmitindo' }, { valor: num(serie[i].picoVoz), nome: 'pessoas no pico' }] : []), descricao: 'Horas em call por dia' }),
      tabela: () => tabela([{ nome: 'Dia' }, { nome: 'Em call', num: true }, { nome: 'Transmitindo', num: true }, { nome: 'Entradas', num: true }, { nome: 'Pico', num: true }, { nome: 'Canal cheio', num: true }], serie.slice().reverse().map((r) => [diaNaTabela(r), horas(r.minutosVoz), horas(r.minutosTela), num(r.entradasVoz), num(r.picoVoz), num(r.salasCheias)])),
    }),
    temCalor ? quadroGrafico('g-calor-voz', {
      titulo: 'Quando a galera entra em call', sub: melhor && melhor.v ? `O horário mais cheio é ${SEMANA_LONGA[melhor.w]} às ${melhor.h}h, com ${nf1.format(melhor.v)} ${melhor.v >= 2 ? 'pessoas' : 'pessoa'} em média.` : 'Média de pessoas em call em cada hora.', escala: escalaCalor(),
      desenhar: (area) => desenharCalor(area, { matriz: calor.media, formatar: (v) => ({ valor: nf1.format(v), nome: 'em call, em média' }), descricao: 'Média de pessoas em call por dia da semana e hora' }),
      nota: calor.dias < 14 ? `${pl(calor.dias, 'dia medido', 'dias medidos')} até agora. Fica mais certo com umas duas semanas.` : null,
      tabela: () => tabela([{ nome: 'Hora' }, ...SEMANA.map((x) => ({ nome: x, num: true }))], Array.from({ length: 24 }, (_, h) => [`${h}h`, ...calor.media.map((l) => (l ? nf1.format(l[h]) : '–'))])),
    }) : quadro('Quando a galera entra em call', null, el('p', { classe: 'vazio', texto: 'Começa a aparecer amanhã, depois do primeiro dia inteiro de medição.' })),
    quadroGrafico('g-latencia', {
      titulo: 'Tempo de resposta do servidor de voz', sub: 'Quanto a VPS demora para responder ao notebook, nas últimas 24 horas.',
      desenhar: (area) => desenharLinhas(area, { amostras: d.ultimas24h.filter((a) => !vazio(a.latencia)), inicio: d.geradoEm - 24 * 3600e3, fim: d.geradoEm, preencher: true, series: [{ nome: 'resposta', cor: 1, campo: 'latencia', modo: 'media' }], formatar: (v) => `${num(Math.round(v))} ms`, eixo: (v) => `${v} ms`, notaAgrupado: (m) => `Média de ${m} min.`, descricao: 'Tempo de resposta do servidor de voz' }),
      tabela: () => tabela([{ nome: 'Meia hora a partir de' }, { nome: 'Resposta média', num: true }, { nome: 'Pior', num: true }], agruparAmostras(d.ultimas24h.filter((a) => !vazio(a.latencia)), 30, ['latencia']).reverse().map((b) => [fmtDataHora(b.ts), `${num(Math.round(b.soma.latencia / b.n))} ms`, `${num(b.max.latencia)} ms`])),
    })];
  }

  // ---------- Mensagens ----------
  function paginaMensagens(d) {
    const m = d.mensagens; const serie = d.serie; const antes = deAntes(d, mensagensDe); const temEstimado = serie.some((r) => r.msgEstimado && mensagensDe(r)); const melhor = m.calor.flatMap((l, w) => l.map((v, h) => ({ v, w, h }))).sort((x, y) => y.v - x.v)[0];
    return [faixa([
      { rotulo: 'Hoje', valor: num(m.hoje) }, { rotulo: `Em ${d.periodoDias} dias`, valor: num(m.noPeriodo), delta: delta(d.comparacao.mensagens) }, { rotulo: 'Em canais', valor: num(m.canaisNoPeriodo) }, { rotulo: 'Diretas', valor: num(m.dmNoPeriodo), detalhe: `${num(m.conversasDm)} conversas entre amigos` }, { rotulo: 'Desde o começo', valor: num(m.desdeSempre), detalhe: 'nas conversas que ainda existem' },
    ]),
    quadroGrafico('g-mensagens', {
      titulo: 'Mensagens por dia', sub: 'Só a quantidade. O painel nunca mostra o que foi escrito.', legenda: [{ nome: 'Em canais', cor: 1 }, { nome: 'Diretas', cor: 2 }, ...(antes ? [{ nome: 'Total no período anterior', cor: 0, linha: true }] : [])],
      nota: temEstimado ? 'Barras mais fracas: dias antes do início das estatísticas, contados pelas mensagens guardadas. As apagadas não entram.' : null,
      desenhar: (area) => desenharColunas(area, { categorias: serie, rotulos: rotulosDias(serie), series: [{ nome: 'em canais', cor: 1, valores: serie.map((r) => r.msgCanal) }, { nome: 'diretas', cor: 2, valores: serie.map((r) => r.msgDm) }], anterior: antes, estimado: serie.map((r) => r.msgEstimado), anotacao: temEstimado ? indiceInicio(serie) : null, textoAnotacao: 'início das estatísticas', tituloDica: tituloDia(serie), notaDica: (i) => (serie[i].msgEstimado ? 'Estimado pelas mensagens guardadas.' : null), extra: (i) => (serie[i].coletado ? [{ valor: num(serie[i].msgEditadas), nome: 'editadas' }, { valor: num(serie[i].msgApagadas), nome: 'apagadas' }] : []), descricao: 'Mensagens por dia' }),
      tabela: () => tabela([{ nome: 'Dia' }, { nome: 'Em canais', num: true }, { nome: 'Diretas', num: true }, { nome: 'Total', num: true }, { nome: 'Editadas', num: true }, { nome: 'Apagadas', num: true }], serie.slice().reverse().map((r) => [diaNaTabela(r) + (r.msgEstimado ? ' (estimado)' : ''), num(r.msgCanal), num(r.msgDm), num(mensagensDe(r)), num(r.msgEditadas), num(r.msgApagadas)])),
    }),
    quadroGrafico('g-calor-msg', {
      titulo: 'Quando a galera conversa', sub: melhor && melhor.v ? `O horário mais movimentado é ${SEMANA_LONGA[melhor.w]} às ${melhor.h}h. Média das últimas 4 semanas.` : 'Média das últimas 4 semanas.', escala: escalaCalor(),
      desenhar: (area) => desenharCalor(area, { matriz: m.calor, formatar: (v) => ({ valor: nf1.format(v), nome: 'mensagens, em média' }), descricao: 'Média de mensagens por dia da semana e hora' }),
      tabela: () => tabela([{ nome: 'Hora' }, ...SEMANA.map((x) => ({ nome: x, num: true }))], Array.from({ length: 24 }, (_, h) => [`${h}h`, ...m.calor.map((l) => nf1.format(l[h]))])),
    })];
  }

  // ---------- Servidores ----------
  function paginaServidores(d) {
    const v = d.servidores;
    return [faixa([{ rotulo: 'Servidores', valor: num(v.total) }, { rotulo: `Criados em ${d.periodoDias} dias`, valor: num(v.criadosNoPeriodo) }, { rotulo: 'Membros, somando todos', valor: num(v.membros) }, { rotulo: 'Canais de texto', valor: num(v.canaisTexto) }, { rotulo: 'Canais de voz', valor: num(v.canaisVoz) }]),
      quadro('Todos os servidores', `Mensagens dos últimos ${d.periodoDias} dias, contadas pelas guardadas (até 1.000 por canal).`, v.lista.length ? tabelaOrdenavel('servidores', [
        { nome: 'Servidor', valor: (x) => x.nome, celula: (x) => x.nome }, { nome: 'Dono', valor: (x) => x.dono, celula: (x) => x.dono }, { nome: 'Membros', num: true, valor: (x) => x.membros, celula: (x) => num(x.membros) }, { nome: 'Online', num: true, valor: (x) => x.onlineAgora, celula: (x) => num(x.onlineAgora) },
        { nome: 'Mensagens', num: true, valor: (x) => x.mensagensPeriodo, celula: (x) => num(x.mensagensPeriodo) }, { nome: 'Última mensagem', num: true, valor: (x) => x.ultimaMensagem, celula: (x) => (x.ultimaMensagem ? haQuanto(x.ultimaMensagem) : '–') }, { nome: 'Texto', num: true, valor: (x) => x.canaisTexto, celula: (x) => num(x.canaisTexto) }, { nome: 'Voz', num: true, valor: (x) => x.canaisVoz, celula: (x) => num(x.canaisVoz) }, { nome: 'Criado em', num: true, valor: (x) => x.criadoEm, celula: (x) => (x.criadoEm ? fmtData(x.criadoEm) : '–') },
      ], v.lista, { coluna: 4, desce: true }) : el('p', { classe: 'vazio', texto: 'Nenhum servidor criado ainda.' }))];
  }

  // ---------- Versões ----------
  function paginaVersoes(d) {
    const nova = d.versaoPublicada; const usam = d.pessoas.lista.filter((x) => x.versao && x.ultimaVez && d.geradoEm - x.ultimaVez < 30 * 86400e3); const emDia = nova ? usam.filter((x) => compararVersoes(x.versao, nova) >= 0) : []; const atras = nova ? usam.filter((x) => compararVersoes(x.versao, nova) < 0) : []; const dl = d.downloads; const t = dl.total || {}; const serie = d.serie; const atual = dl.versoes.find((v) => v.versao === nova);
    const q = quadro(nova ? `Quem já está na ${nova}` : 'Quem já atualizou', atual && atual.publicadaEm ? `Lançada ${quando(atual.publicadaEm).replace(',', ' às')}. O app atualiza quando a pessoa abre. Conta quem usou nos últimos 30 dias.` : null);
    if (!nova) q.append(el('p', { classe: 'vazio', texto: dl.erro ? `Não consegui consultar o GitHub: ${dl.erro}` : 'Consultando o GitHub. Aparece em até 1 minuto.' }));
    else {
      const m = medidor('Atualizados', usam.length ? (emDia.length / usam.length) * 100 : 0, `${num(emDia.length)} de ${num(usam.length)}`, usam.length ? pct((emDia.length / usam.length) * 100) : ''); m.classList.add('medidor-grande'); q.append(el('div', { classe: 'medidores' }, m));
      if (atras.length) q.append(el('h3', { texto: 'Ainda na versão antiga' }), tabelaOrdenavel('atrasados', [{ nome: 'Pessoa', valor: (x) => x.nome, celula: (x) => x.nome }, { nome: 'Versão', num: true, valor: (x) => x.versao, celula: (x) => x.versao }, { nome: 'Última vez', num: true, valor: (x) => x.ultimaVez, celula: (x) => (x.ultimaVez ? haQuanto(x.ultimaVez) : '–') }], atras, { coluna: 2, desce: true }));
      else if (usam.length) q.append(el('p', { classe: 'nota', texto: 'Todo mundo já atualizou.' }));
    }
    const minima = d.config.versaoMinima;
    return [q, el('div', { classe: 'par' },
      quadroGrafico('g-versoes', {
        titulo: 'Pessoas por versão', sub: `Última versão que cada pessoa usou, em 30 dias.${minima ? ` A mínima aceita é a ${minima}.` : ''}`,
        desenhar: (area) => desenharDeitadas(area, { itens: d.versoes.slice(0, 10).map((v) => ({ rotulo: v.versao, valor: v.pessoas, nota: minima && compararVersoes(v.versao, minima) < 0 ? 'Abaixo da mínima: o servidor pede para atualizar.' : null })), nomeValor: 'pessoas', vazio: 'Ninguém usou o app ainda.', descricao: 'Pessoas por versão' }),
        tabela: () => tabela([{ nome: 'Versão' }, { nome: 'Pessoas', num: true }], d.versoes.map((v) => [v.versao, num(v.pessoas)])),
      }),
      quadroGrafico('g-downloads-versao', {
        titulo: 'Downloads por versão', sub: 'Do instalador, no GitHub. Junta instalações novas e atualizações.',
        desenhar: (area) => desenharDeitadas(area, { itens: dl.versoes.slice(0, 10).map((v) => ({ rotulo: v.versao, valor: v.instalador, nota: v.publicadaEm ? `Lançada em ${fmtData(v.publicadaEm)}` : null })), nomeValor: 'downloads', vazio: dl.erro ? `Não consegui consultar o GitHub: ${dl.erro}` : 'Consultando o GitHub.', descricao: 'Downloads por versão' }),
        tabela: () => tabela([{ nome: 'Versão' }, { nome: 'Lançada' }, { nome: 'Instalador', num: true }, { nome: 'Parciais', num: true }, { nome: 'Verificações', num: true }], dl.versoes.map((v) => [v.versao, v.publicadaEm ? fmtData(v.publicadaEm) : '–', num(v.instalador), num(v.blockmap), num(v.verificacoes)])),
      })),
    faixa([{ rotulo: 'Downloads do instalador', valor: num(t.instalador), detalhe: 'desde a primeira versão' }, { rotulo: `Downloads em ${d.periodoDias} dias`, valor: num(dl.noPeriodo) }, { rotulo: 'Versões lançadas', valor: num(dl.versoes.length) }, { rotulo: 'Consultado no GitHub', texto: true, valor: dl.atualizadoEm ? haQuanto(dl.atualizadoEm) : '–', detalhe: dl.erro || null }]),
    quadroGrafico('g-downloads-dia', {
      titulo: 'Downloads por dia', sub: 'Quanto o total do GitHub subiu de um dia para o outro.', desenhar: (area) => desenharColunas(area, { categorias: serie, rotulos: rotulosDias(serie), series: [{ nome: 'downloads', cor: 1, valores: serie.map((r) => r.downloads) }], tituloDica: tituloDia(serie), vazio: 'Aparece depois do primeiro dia inteiro.', descricao: 'Downloads por dia' }),
      tabela: () => tabela([{ nome: 'Dia' }, { nome: 'Downloads', num: true }], serie.slice().reverse().map((r) => [diaNaTabela(r), num(r.downloads)])),
    })];
  }

  // ---------- Máquinas ----------
  function graficoMaquina(id, d, m, titulo, coluna, rotulo) {
    const longo = estado.janelaMaquina === '30d'; const l = (longo ? m.horas : m.finas).filter((x) => !vazio(x[coluna])).map((x) => ({ ts: x[0] * 1000, v: x[coluna], livekitOk: true }));
    return quadroGrafico(id, {
      titulo, sub: longo ? 'Últimos 30 dias, média por hora.' : 'Últimas 24 horas, a cada 2 minutos.',
      desenhar: (area) => desenharLinhas(area, { amostras: l, inicio: d.geradoEm - (longo ? 30 : 1) * 86400e3, fim: d.geradoEm, cadaMin: longo ? 60 : 2, teto: 100, eixo: (v) => `${v}%`, altura: 170, preencher: true, series: [{ nome: rotulo, cor: 1, campo: 'v', modo: 'media' }], formatar: (v) => pct(v), notaAgrupado: (n) => (n >= 60 ? `Média de ${n / 60} h.` : `Média de ${n} min.`), vazio: 'As medições começam em alguns minutos.', descricao: titulo }),
      tabela: () => tabela([{ nome: longo ? 'Dia' : 'Meia hora a partir de' }, { nome: 'Média', num: true }, { nome: 'Máximo', num: true }], agruparAmostras(l, longo ? 1440 : 30, ['v']).reverse().map((b) => [longo ? fmtData(b.ts + 12 * 3600e3) : fmtDataHora(b.ts), pct(b.soma.v / b.n), pct(b.max.v)])),
    });
  }
  function quadroMaquina(d, nome) {
    const m = d.maquinas[nome]; const h = d.saude; const vps = nome === 'vps'; let nivel = nivelMaquina(d, nome); if (nivel === 'bom' && vps && !m.instalado) nivel = 'nada';
    const q = el('section', { classe: 'quadro' }, el('div', { classe: 'quadro-topo' }, el('div', null, el('h2', { texto: vps ? 'VPS' : 'Notebook' }), el('p', { classe: 'quadro-sub', texto: vps ? 'Onde rodam as calls.' : 'Em casa, com o servidor e os dados.' })), sinal(nivel, nivel === 'nada' ? 'Sem medição' : null)));
    const med = el('div', { classe: 'medidores' });
    if (m.instalado) {
      if (!vazio(m.cpuPct)) med.append(medidor('Processador', m.cpuPct, pct(m.cpuPct), m.nucleos ? `de ${pl(m.nucleos, 'núcleo', 'núcleos')}` : '', nivelDe(m.cpuPct, 85, 95)));
      if (m.memoria) med.append(medidor('Memória', m.memoria.pct, pct(m.memoria.pct), `de ${gb(m.memoria.totalGB)}`, nivelDe(m.memoria.pct, 85, 95))); if (m.disco) med.append(medidor('Disco', m.disco.pct, pct(m.disco.pct), `de ${gb(m.disco.totalGB)}`, nivelDe(m.disco.pct, 88, 95)));
    } else if (!vps) {
      const mem = h.memoriaNotebook; if (mem) { const x = (1 - mem.livreGB / mem.totalGB) * 100; med.append(medidor('Memória', x, pct(x), `de ${gb(mem.totalGB)}`, nivelDe(x, 90, 97))); } if (h.disco) { const x = (1 - h.disco.livreGB / h.disco.totalGB) * 100; med.append(medidor('Disco', x, pct(x), `de ${gb(h.disco.totalGB)}`, nivelDe(x, 88, 95))); }
    }
    if (vps && m.trafego) med.append(medidor('Tráfego do mês', m.trafego.pct, gb(m.trafego.totalGB), `de ${gb(m.trafego.limiteGB)}`, nivelDe(m.trafego.pct, 80, 95)));
    if (!vps && !vazio(h.temperaturaC)) med.append(medidor('Temperatura', h.temperaturaC, `${Math.round(h.temperaturaC)} °C`, '', nivelDe(h.temperaturaC, 80, 90)));
    if (med.childElementCount) q.append(med);
    if (!m.instalado) { q.append(el('ul', { classe: 'itens' }, itemProblema({ nivel: 'info', titulo: vps ? 'A VPS ainda não está sendo medida' : 'Falta ligar o monitor', detalhe: vps ? 'Ela aparece aqui junto com o monitor do notebook.' : 'Com ele aparecem o processador, a VPS e as atualizações do Ubuntu.', fazer: 'No notebook: sudo bash ~/estrivisor/monitor.sh instalar' }))); return q; }
    const at = m.atualizacoes; const tr = m.trafego;
    q.append(fatos([
      ['Ligado há', vazio(m.ligadoSeg) ? '–' : tempo(m.ligadoSeg)], at ? ['Atualizações do Ubuntu', at.total ? `${num(at.total)}${at.seguranca ? `, ${pl(at.seguranca, 'de segurança', 'de segurança')}` : ', nenhuma de segurança'}` : 'em dia'] : null, ['Precisa reiniciar', m.reinicioPendente ? 'sim, quando der' : 'não'], m.bateria ? ['Energia', `${m.bateria.naTomada ? 'na tomada' : 'na bateria'}, carga em ${pct(m.bateria.pct)}`] : null,
      ...m.containers.map((c) => [({ 'estrivisor-token-server': 'Servidor do app', 'estrivisor-tunel': 'Túnel da Cloudflare' })[c.nome] || c.nome, c.estado === 'running' ? 'ligado' : el('span', { classe: 'cor-critico', texto: 'parado' })]),
      tr ? ['Tráfego', `${gb(tr.entrouGB)} de entrada, ${gb(tr.saiuGB)} de saída`] : null, tr && tr.projecaoGB ? ['Neste ritmo, até o fim do mês', gb(tr.projecaoGB)] : null, vps && d.certificado ? ['Certificado das calls', `vale até ${fmtData(d.certificado.ate)}`] : null, ['Kernel', m.kernel || '–'], ['Medido', haQuanto(m.em)],
    ]));
    if (tr) q.append(el('p', { classe: 'nota', texto: `Tráfego contado desde ${fmtData(tr.desde)}, pelo mês do calendário. O site da VPS pode fechar o mês em outro dia.` }));
    return q;
  }
  function paginaMaquinas(d) {
    const h = d.saude; const hoje = d.serie[d.serie.length - 1] || {}; const b = h.backup || {}; const nb = d.maquinas.notebook; const vps = d.maquinas.vps;
    const troca = el('div', { classe: 'segmentado pequeno' }, [['24h', '24 horas'], ['30d', '30 dias']].map(([k, nome]) => { const x = el('button', { type: 'button', 'aria-pressed': String(k === estado.janelaMaquina), texto: nome }); x.addEventListener('click', () => { estado.janelaMaquina = k; desenharPagina(); }); return x; }));
    const falhou = b.status && ['local', 'vps', 'imagens'].some((k) => b.status[k] === 'erro'); const atrasado = b.ultimo && d.geradoEm - b.ultimo.ts > 8 * 86400e3; const situacao = !b.configurado || b.erro ? 'atencao' : !b.ultimo ? 'critico' : falhou || atrasado ? 'atencao' : 'bom'; const copia = { ok: 'chegou', erro: 'falhou', pendente: 'em andamento' };
    const qb = el('section', { classe: 'quadro' }, el('div', { classe: 'quadro-topo' }, el('div', null, el('h2', { texto: 'Backup' }), el('p', { classe: 'quadro-sub', texto: 'Todo domingo às 4h, no notebook e na VPS.' })), sinal(situacao, situacao === 'bom' ? 'Em dia' : !b.configurado ? 'Não configurado' : falhou ? 'Falhou' : atrasado ? 'Atrasado' : 'Atenção')));
    if (b.ultimo) qb.append(fatos([['Último', quando(b.ultimo.ts)], ['Dados na VPS', b.status ? copia[b.status.vps] || '–' : '–'], ['Imagens na VPS', b.status && b.status.imagens ? copia[b.status.imagens] || '–' : '–'], ['Cópias no notebook', num(b.quantidade)]]), el('h3', { texto: 'Cópias guardadas' }), el('div', { classe: 'rolagem' }, tabela([{ nome: 'Quando' }, { nome: 'Tamanho', num: true }], b.lista.map((x) => [fmtDataHora(x.ts), x.kb >= 1024 ? `${nf1.format(x.kb / 1024)} MB` : `${num(x.kb)} KB`]))));
    else qb.append(el('p', { classe: 'vazio', texto: b.erro || 'A pasta de backups está vazia.' }));
    return [el('div', { classe: 'par' }, quadroMaquina(d, 'notebook'), quadroMaquina(d, 'vps')),
      nb.instalado || vps.instalado ? troca : null,
      nb.instalado ? el('div', { classe: 'par' }, graficoMaquina('g-cpu-notebook', d, nb, 'Processador do notebook', 1, 'processador'), graficoMaquina('g-mem-notebook', d, nb, 'Memória do notebook', 2, 'memória')) : null,
      vps.instalado ? el('div', { classe: 'par' }, graficoMaquina('g-cpu-vps', d, vps, 'Processador da VPS', 1, 'processador'), graficoMaquina('g-mem-vps', d, vps, 'Memória da VPS', 2, 'memória')) : null,
      faixa([{ rotulo: 'Servidor do app ligado há', texto: true, valor: tempo((Date.now() - h.inicioProcesso) / 1000) }, { rotulo: 'Memória que ele usa', texto: true, valor: `${num(h.memoriaProcessoMB)} MB` }, hoje.erros ? { rotulo: 'Erros hoje', estado: [hoje.erros < 20 ? 'atencao' : 'critico', num(hoje.erros)], detalhe: 'pedidos que falharam' } : { rotulo: 'Erros hoje', estado: ['bom', 'Nenhum'] }, { rotulo: 'Pedidos hoje', texto: true, valor: num(hoje.requisicoes) }]),
      quadroGrafico('g-pedidos', {
        titulo: 'Pedidos ao servidor por minuto', sub: 'Últimas 24 horas.', desenhar: (area) => desenharLinhas(area, { amostras: d.ultimas24h, inicio: d.geradoEm - 24 * 3600e3, fim: d.geradoEm, preencher: true, series: [{ nome: 'pedidos por minuto', cor: 1, campo: 'requisicoes', modo: 'media' }], camposExtras: ['erros'], extra: (x) => [{ valor: num(x.soma.erros || 0), nome: 'com erro' }], notaAgrupado: (m) => `Média de ${m} min.`, descricao: 'Pedidos ao servidor por minuto' }),
        tabela: () => tabela([{ nome: 'Meia hora a partir de' }, { nome: 'Pedidos por minuto', num: true }, { nome: 'Erros', num: true }], agruparAmostras(d.ultimas24h, 30, ['requisicoes', 'erros']).reverse().map((x) => [fmtDataHora(x.ts), num(Math.round(x.soma.requisicoes / x.n)), num(x.soma.erros)])),
      }),
      el('div', { classe: 'par' }, qb, quadro('Arquivos de dados', 'Quanto cada um ocupa no notebook.', el('div', { classe: 'rolagem' }, tabela([{ nome: 'Arquivo', quebra: true }, { nome: 'Tamanho', num: true }], h.arquivos.map((f) => [f.nome, vazio(f.kb) ? '–' : f.kb >= 1024 ? `${nf1.format(f.kb / 1024)} MB` : `${num(f.kb)} KB`]))), fatos([['Node.js', h.node], ['Estatísticas desde', fmtData(d.inicioColeta)]])))].filter(Boolean);
  }

  // ---------- Quedas ----------
  const pct3 = (x) => `${(x === 100 ? '100' : x > 99.99 ? '99,99' : nf2.format(x))}%`;
  function paginaQuedas(d) {
    const q = d.quedas; const a = d.avisos; const v = d.maquinas.vps; const linha = (nome, campo, disp) => {
      const area = el('div', { classe: 'grafico' }); redesenhar.push(() => { if (area.isConnected) desenharDias(area, { dias: q.dias, campo, nome }); }); const medidos = q.dias.filter((x) => x.medido).length;
      return el('div', { classe: 'linha-dias' }, el('div', { classe: 'linha-dias-topo' }, el('b', { texto: nome }), el('span', { texto: disp ? `${pct3(disp.pct)} no ar em ${disp.completo ? '90 dias' : pl(medidos, 'dia', 'dias')}` : 'começando a medir' })), area);
    };
    const cel = (x) => (x ? { valor: pct3(x.pct), detalhe: x.foraSeg ? `${tempo(x.foraSeg)} fora do ar` : 'nenhuma queda' } : { valor: '–', detalhe: 'ainda sem medição' });
    const botao = el('button', { classe: 'botao', type: 'button', texto: 'Mandar um teste' }); const resposta = el('p', { classe: 'nota', role: 'status', texto: estado.teste });
    botao.addEventListener('click', async () => { botao.disabled = true; resposta.textContent = 'Mandando…'; try { await api('/painel/api/testar-aviso', { method: 'POST' }); estado.teste = 'Chegou no Discord. Confira o canal.'; } catch (e) { estado.teste = e.login ? 'Sua sessão acabou. Entre de novo.' : `Não chegou: ${e.message}`; } resposta.textContent = estado.teste; botao.disabled = false; });
    const vigiaOk = v.instalado && v.vigia && d.geradoEm - v.vigia < 10 * 60e3;
    return [faixa([{ rotulo: 'App no ar em 7 dias', ...cel(q.disponibilidade.app.d7) }, { rotulo: 'App no ar em 30 dias', ...cel(q.disponibilidade.app.d30) }, { rotulo: 'Calls no ar em 7 dias', ...cel(q.disponibilidade.calls.d7) }, { rotulo: 'Calls no ar em 30 dias', ...cel(q.disponibilidade.calls.d30) }]),
      (() => { const s2 = quadro('Dia a dia', 'Cada barra é um dia. Amarela: até 10 minutos fora do ar. Vermelha: mais do que isso.', linha('App', 'app', q.disponibilidade.app.d90), linha('Calls', 'calls', q.disponibilidade.calls.d90)); s2.append(el('div', { classe: 'linha-dias-pe' }, el('span', { texto: window.innerWidth < 560 ? 'há 45 dias' : 'há 90 dias' }), el('span', { texto: 'hoje' }))); return s2; })(),
      quadro('Todas as quedas', q.desde ? `Anotadas desde ${fmtData(q.desde)}.` : null, q.lista.length ? el('div', { classe: 'rolagem' }, tabela([{ nome: 'Quando' }, { nome: 'O que parou', quebra: true }, { nome: 'Duração', num: true }], q.lista.map((x) => [quando(x.inicio), el('span', null, x.fim === null ? sinal('critico', O_QUE[x.tipo]) : O_QUE[x.tipo], el('small', { classe: 'linha-extra', texto: MOTIVOS[x.motivo] || 'Motivo não anotado' })), x.fim === null ? 'ainda não voltou' : tempo((x.fim - x.inicio) / 1000)]))) : el('p', { classe: 'vazio', texto: 'Nenhuma queda anotada.' })),
      el('section', { classe: 'quadro' }, el('div', { classe: 'quadro-topo' }, el('div', null, el('h2', { texto: 'Avisos no Discord' }), el('p', { classe: 'quadro-sub', texto: 'Uma mensagem quando algo para, outra quando volta, e um resumo toda segunda.' })), sinal(a.ligado ? (a.ultimo && !a.ultimo.ok ? 'atencao' : 'bom') : 'nada', a.ligado ? (a.ultimo && !a.ultimo.ok ? 'O último não chegou' : 'Ligados') : 'Desligados')),
        fatos([['Último aviso', a.ultimo ? `${a.ultimo.titulo}, ${quando(a.ultimo.ts)}` : 'nenhum ainda'], a.ultimo && a.ultimo.erro ? ['Por que não chegou', a.ultimo.erro] : null, a.naFila ? ['Esperando para sair', num(a.naFila)] : null, ['Quem avisa se o notebook cair', vigiaOk ? 'a VPS, conferindo a cada minuto' : v.instalado && v.vigia ? 'a vigia da VPS parou' : 'ninguém (falta ligar a vigia na VPS)']]),
        a.ligado ? el('p', { classe: 'nota' }, botao) : el('p', { classe: 'nota' }, 'Para ligar, crie um webhook num canal só seu do Discord e rode no notebook: ', el('code', { texto: '~/estrivisor/monitor.sh avisos' })), a.ligado ? resposta : null)];
  }

  // ---------- Moderação ----------
  function paginaModeracao(d) {
    const p = d.pessoas; const mo = d.moderacao; const q = d.qualidade; const am = d.amizades; const ap = d.aparelhos;
    return [faixa([
      d.config.acessoRestrito ? { rotulo: 'Pedidos de acesso', estado: p.pedidosPendentes ? ['info', `${num(p.pedidosPendentes)} esperando`] : ['bom', 'Nenhum'], detalhe: pl(p.liberadas, 'pessoa liberada', 'pessoas liberadas') } : { rotulo: 'Acesso', texto: true, valor: 'Livre', detalhe: 'qualquer pessoa com o app entra' },
      { rotulo: 'Denúncias abertas', estado: mo.denunciasAbertas ? ['info', num(mo.denunciasAbertas)] : ['bom', 'Nenhuma'], detalhe: `${pl(mo.denunciasNoPeriodo, 'recebida', 'recebidas')} em ${d.periodoDias} dias` }, { rotulo: 'Punições valendo', valor: num(p.punidas), detalhe: 'suspensões e banimentos' },
      { rotulo: 'Tentaram entrar no painel', estado: mo.tentativasNoPainel ? ['atencao', num(mo.tentativasNoPainel)] : ['bom', 'Ninguém'], detalhe: `contas sem permissão, em ${d.periodoDias} dias` },
    ]),
    el('div', { classe: 'par' },
      quadro('Contas', null, fatos([['Já entraram com o Discord', num(p.cadastradas)], ['Aceitaram os termos atuais', `${num(p.aceitaramTermos)} de ${num(p.cadastradas)}`], ['Amizades', num(am.total)], ['Pedidos de amizade parados', num(am.pedidosPendentes)], [`Suas ações em ${d.periodoDias} dias`, num(mo.acoesAdminNoPeriodo)], ['Contas com qualidade liberada', num(q.contasComNivel)], ['Chaves de qualidade usadas', `${num(q.chavesUsadas)} de ${num(q.chavesGeradas)}`]])),
      quadro('Aparelhos com login', 'O login vale 6 meses em cada aparelho.', fatos([['Com login salvo', num(ap.validas)], ['Pessoas com login salvo', num(ap.pessoas)], ['Usados em 7 dias', num(ap.usadas7d)], ['Usados em 30 dias', num(ap.usadas30d)], ['Logins novos em 30 dias', num(ap.criadas30d)]]))),
    quadro('Regras de agora', 'Para liberar, punir ou resolver denúncias, use Configurações > Administração no app.', fatos([['Acesso', d.config.acessoRestrito ? 'só quem você libera' : 'livre'], ['Termos de uso', d.config.exigirAceite ? `obrigatórios, versão ${d.config.versaoTermos}` : 'não exigidos'], ['Versão mínima do app', d.config.versaoMinima || 'nenhuma'], ['Pessoas por canal de voz', num(d.config.maxPorSala)]]))];
  }

  // ---------- páginas ----------
  const PAGINAS = {
    visao: { nome: 'Visão geral', desenhar: paginaVisao, periodo: true }, pessoas: { nome: 'Pessoas', sub: 'Quem usa, quem é novo e quem sumiu.', desenhar: paginaPessoas, periodo: true, grupo: true }, chamadas: { nome: 'Calls', icone: 'chamadas', sub: 'Quanto tempo a galera passa em call, e em que horário.', desenhar: paginaChamadas, periodo: true }, mensagens: { nome: 'Mensagens', sub: 'Quanto se conversa. Nunca o que foi escrito.', desenhar: paginaMensagens, periodo: true }, servidores: { nome: 'Servidores', sub: 'Os servidores criados dentro do app.', desenhar: paginaServidores, periodo: true },
    maquinas: { nome: 'Máquinas', sub: 'O notebook, a VPS e o backup.', desenhar: paginaMaquinas, grupo: true }, quedas: { nome: 'Quedas', sub: 'Quando algo ficou fora do ar, por quanto tempo e por quê.', desenhar: paginaQuedas }, versoes: { nome: 'Versões', sub: 'Quem já atualizou e quantos baixaram.', desenhar: paginaVersoes, periodo: true }, moderacao: { nome: 'Moderação', sub: 'Pedidos, denúncias e contas.', desenhar: paginaModeracao, periodo: true },
  };
  function montarMenu() {
    const m = $('menu'); m.textContent = ''; const d = estado.dados;
    for (const [id, p] of Object.entries(PAGINAS)) {
      const a = el('a', { href: '#/' + id, classe: p.grupo ? 'novo-grupo' : null, 'aria-current': id === estado.pagina ? 'page' : null }, icone(p.icone || id), p.nome);
      if (d) { const l = d.problemas.filter((x) => x.pagina === id && (x.nivel !== 'info' || id === 'moderacao')); if (l.length) { const pior = l.some((x) => x.nivel === 'critico') ? 'critico' : l.some((x) => x.nivel === 'atencao') ? 'atencao' : ''; a.append(el('span', { classe: 'selo ' + pior, texto: num(l.length), title: l.map((x) => x.titulo).join('; ') })); } }
      m.append(a);
    }
  }
  function desenharPagina() {
    const d = estado.dados; const p = PAGINAS[estado.pagina]; const raiz = $('conteudo'); const h1 = $('titulo');
    if (!d) { h1.textContent = p.nome; $('subtitulo').textContent = 'Carregando os números…'; montarMenu(); return; }
    // Mesma página, números novos: guarda onde a pessoa estava (rolagem da página, das tabelas e o botão em foco).
    const mesma = raiz.dataset.pagina === estado.pagina; const y = window.scrollY; const rolagens = mesma ? [...raiz.querySelectorAll('.rolagem')].map((r) => [r.scrollLeft, r.scrollTop]) : [];
    const botoes = () => [...raiz.querySelectorAll('a, button')]; const foco = mesma ? botoes().indexOf(document.activeElement) : -1;
    fecharDica(); redesenhar.length = 0; montarMenu(); h1.textContent = '';
    const visao = estado.pagina === 'visao'; h1.className = visao ? 'situacao' : '';
    if (visao) { const i = icone(d.situacao.nivel); i.setAttribute('class', 'cor-' + d.situacao.nivel); h1.append(i, el('span', { texto: d.situacao.titulo })); $('subtitulo').textContent = textoDaSituacao(d); } else { h1.textContent = p.nome; $('subtitulo').textContent = p.sub; }
    document.title = `${visao ? d.situacao.titulo : p.nome} · Painel do Estrivisor`; $('periodo').hidden = !p.periodo; $('btn-csv').hidden = !p.periodo;
    let partes; try { partes = p.desenhar(d); } catch (e) { console.error('[painel] erro ao desenhar ' + p.nome + ':', e); partes = [el('p', { classe: 'erro-carga', texto: 'Esta página não pôde ser mostrada. As outras continuam funcionando.' })]; }
    raiz.replaceChildren(...partes.filter(Boolean)); raiz.dataset.pagina = estado.pagina; redesenhar.forEach((f) => { try { f(); } catch (e) { console.error('[painel] gráfico:', e); } });
    if (mesma) {
      [...raiz.querySelectorAll('.rolagem')].forEach((r, i) => { if (rolagens[i]) { r.scrollLeft = rolagens[i][0]; r.scrollTop = rolagens[i][1]; } });
      if (foco >= 0 && botoes()[foco]) botoes()[foco].focus({ preventScroll: true });
      window.scrollTo(0, y);
    }
    const sc = $('sinal-celular'); sc.textContent = ''; sc.className = 'estado cor-' + d.situacao.nivel; sc.append(icone(d.situacao.nivel)); sc.setAttribute('aria-label', d.situacao.titulo);
    $('rodape').textContent = `Atualizado às ${fmtHora(d.geradoEm)}. Horários de Brasília. Estatísticas desde ${fmtData(d.inicioColeta)}. O painel nunca mostra o conteúdo das conversas.`;
  }
  function irPara(rolar) {
    const id = (/^#\/([a-z]+)$/.exec(location.hash) || [])[1]; const nova = Object.hasOwn(PAGINAS, id) ? id : 'visao'; const mudou = nova !== estado.pagina; estado.pagina = nova; fecharMenu();
    desenharPagina(); if (rolar && mudou) { window.scrollTo(0, 0); $('titulo').focus({ preventScroll: true }); }
  }
  function abrirMenu() { $('app').classList.add('menu-aberto'); $('cortina').hidden = false; $('btn-menu').setAttribute('aria-expanded', 'true'); const a = $('menu').querySelector('a[aria-current]') || $('menu').querySelector('a'); if (a) a.focus(); }
  function fecharMenu() { $('app').classList.remove('menu-aberto'); $('cortina').hidden = true; $('btn-menu').setAttribute('aria-expanded', 'false'); }

  // ---------- dados ----------
  async function api(caminho, opcoes) {
    const r = await fetch(caminho, { credentials: 'same-origin', headers: { Accept: 'application/json' }, ...(opcoes || {}) }); const j = await r.json().catch(() => ({}));
    if (r.status === 401) { const e = new Error(j.erro || 'login'); e.login = true; e.configurado = j.login !== false; throw e; }
    if (!r.ok) throw new Error(j.erro || `erro ${r.status}`);
    return j;
  }
  async function carregar() {
    const meu = ++estado.pedido; const main = $('conteudo'); main.classList.add('carregando'); // se trocar o período no meio, só a resposta mais nova é desenhada
    try {
      const dados = await api(`/painel/api/resumo?dias=${estado.dias}`); if (meu !== estado.pedido) return;
      const c = dados.ultimas24h.campos; dados.ultimas24h = dados.ultimas24h.linhas.map((l) => { const o = {}; c.forEach((k, i) => { o[k] = l[i]; }); o.ts *= 1000; o.livekitOk = o.livekitOk === 1; return o; });
      estado.dados = dados; estado.ultimaCarga = Date.now(); $('erro-carga').hidden = true; desenharPagina();
    } catch (e) {
      if (meu !== estado.pedido) return;
      if (e.login) { pararAtualizacao(); mostrarEntrar(e.configurado); return; }
      if (!estado.dados) $('subtitulo').textContent = '';
      const caixa = $('erro-carga'); caixa.hidden = false; const motivo = e instanceof TypeError ? 'sem conexão com o servidor' : e.message; caixa.textContent = `Não consegui atualizar: ${motivo}.${estado.dados ? ` Estes são os números das ${fmtHora(estado.dados.geradoEm)}.` : ''}`;
    } finally { if (meu === estado.pedido) main.classList.remove('carregando'); }
  }
  function pararAtualizacao() { if (estado.relogio) { clearInterval(estado.relogio); estado.relogio = null; } }
  function mostrarEntrar(configurado) {
    $('app').hidden = true; $('tela-entrar').hidden = false;
    $('entrar-dica').textContent = configurado === false ? 'O login do painel ainda não foi configurado no servidor (falta PAINEL_REDIRECT_URI no server.env).' : 'Você vai para o Discord e volta para cá. A sessão do painel dura 12 horas.';
  }
  function baixarCsv() {
    const d = estado.dados; if (!d) return;
    const cols = [['dia', 'dia'], ['ativos', 'pessoas_ativas'], ['novos', 'pessoas_novas'], ['logins', 'logins'], ['pedidosAcesso', 'pedidos_acesso'], ['msgCanal', 'mensagens_canais'], ['msgDm', 'mensagens_diretas'], ['msgEstimado', 'mensagens_estimadas'], ['entradasVoz', 'entradas_voz'], ['minutosVoz', 'minutos_chamada'], ['minutosTela', 'minutos_tela'], ['picoOnline', 'pico_online'], ['picoVoz', 'pico_chamada'], ['salasCheias', 'barrados_canal_cheio'], ['servidoresCriados', 'servidores_criados'], ['downloads', 'downloads'], ['requisicoes', 'pedidos_servidor'], ['erros', 'erros']];
    const linhas = [cols.map((c) => c[1]).join(';')]; for (const r of d.serie) linhas.push(cols.map(([k]) => (k === 'msgEstimado' ? (r[k] ? 'sim' : 'não') : vazio(r[k]) ? '' : String(r[k]))).join(';'));
    const a = el('a', { href: URL.createObjectURL(new Blob(['\uFEFF' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8' })), download: `estrivisor-${d.hoje}-${d.periodoDias}dias.csv` }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ---------- tema ----------
  const TEMAS = ['escuro', 'claro', 'auto']; const NOMES_TEMA = { escuro: 'Tema escuro', claro: 'Tema claro', auto: 'Tema do sistema' };
  const temaSalvo = () => (TEMAS.includes(lerPref('tema')) ? lerPref('tema') : 'escuro');
  function aplicarTema(t) { document.documentElement.dataset.tema = t; $('btn-tema').textContent = NOMES_TEMA[t]; }

  // ---------- início ----------
  function marcarPeriodo() { document.querySelectorAll('#periodo button').forEach((b) => { const sim = Number(b.dataset.dias) === estado.dias; b.setAttribute('aria-checked', String(sim)); b.tabIndex = sim ? 0 : -1; }); }
  async function iniciar() {
    $('sem-script').hidden = true; aplicarTema(temaSalvo()); const diasSalvo = Number(lerPref('dias')); if ([7, 30, 90].includes(diasSalvo)) estado.dias = diasSalvo; marcarPeriodo();
    let eu;
    try { eu = await api('/painel/api/eu'); } catch (e) {
      mostrarEntrar(e.login ? e.configurado : true); if (!e.login) $('entrar-dica').textContent = `Não consegui falar com o servidor: ${e instanceof TypeError ? 'sem conexão' : e.message}. Tente de novo daqui a pouco.`;
      return;
    }
    $('tela-entrar').hidden = true; $('app').hidden = false; $('eu-nome').textContent = eu.nome || ''; $('eu-avatar').addEventListener('error', () => { $('eu-avatar').hidden = true; });
    if (typeof eu.avatar === 'string' && /^https:\/\/cdn\.discordapp\.com\//.test(eu.avatar)) $('eu-avatar').src = eu.avatar; else $('eu-avatar').hidden = true;
    montarMenu();
    $('btn-atualizar').addEventListener('click', carregar); $('btn-csv').addEventListener('click', baixarCsv); $('pular').addEventListener('click', (e) => { e.preventDefault(); $('conteudo').focus(); });
    $('btn-tema').addEventListener('click', () => { const t = TEMAS[(TEMAS.indexOf(temaSalvo()) + 1) % TEMAS.length]; gravarPref('tema', t); aplicarTema(t); });
    $('btn-sair').addEventListener('click', async () => { pararAtualizacao(); try { await api('/painel/api/sair', { method: 'POST' }); } catch (e) { /* já estava fora */ } mostrarEntrar(true); });
    $('btn-menu').addEventListener('click', () => { if ($('app').classList.contains('menu-aberto')) fecharMenu(); else abrirMenu(); }); $('cortina').addEventListener('click', fecharMenu);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('app').classList.contains('menu-aberto')) { fecharMenu(); $('btn-menu').focus(); } });
    window.addEventListener('hashchange', () => irPara(true));
    $('periodo').addEventListener('click', (e) => { const b = e.target.closest('button[data-dias]'); if (!b) return; estado.dias = Number(b.dataset.dias); gravarPref('dias', String(estado.dias)); marcarPeriodo(); carregar(); });
    $('periodo').addEventListener('keydown', (e) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; const bs = [...document.querySelectorAll('#periodo button')]; const i = bs.findIndex((x) => x.getAttribute('aria-checked') === 'true'); const j = Math.max(0, Math.min(bs.length - 1, i + (e.key === 'ArrowRight' ? 1 : -1))); bs[j].focus(); bs[j].click(); });
    // Redesenha quando a LARGURA muda (no celular a barra de endereço some e volta ao rolar, mudando só a altura).
    let espera = null; let larguraAntes = window.innerWidth; window.addEventListener('resize', () => { if (window.innerWidth === larguraAntes) return; larguraAntes = window.innerWidth; clearTimeout(espera); espera = setTimeout(() => { fecharDica(); redesenhar.forEach((f) => f()); }, 120); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => redesenhar.forEach((f) => f())); // as linhas do mapa dependem do tamanho das letras
    // A cada minuto, sem atrapalhar quem está com um gráfico aberto na mão ou lendo uma tabela rolada.
    estado.relogio = setInterval(() => { if (document.visibilityState === 'visible' && !graficoAtivo) carregar(); }, 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (estado.relogio && document.visibilityState === 'visible' && Date.now() - estado.ultimaCarga > 60 * 1000) carregar(); });
    irPara(false); await carregar();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
}());
