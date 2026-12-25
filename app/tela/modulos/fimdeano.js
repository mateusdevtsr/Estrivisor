// ============================================================
// Recado de Natal e de Ano Novo: um cartão com o mesmo setup da tela de entrada, enfeitado para a data.
// Aparece para quem abrir o app nesses dias, uma vez em cada data e em cada aparelho (pelo relógio da pessoa).
// Aqui ficam as datas, os textos e o desenho. Quem decide a hora de mostrar é o estrivisor-app.js.
// ============================================================
(function (raiz) {
  const Entrada = typeof module !== 'undefined' && module.exports ? require('./entrada') : raiz.Entrada;

  // Natal: 24 e 25/12, uma vez. Ano Novo: uma vez no dia 31/12 e outra em 1º/1, porque o texto muda.
  function dataDe(data) {
    const dia = data.getDate(); const mes = data.getMonth() + 1; const ano = data.getFullYear();
    if (mes === 12 && (dia === 24 || dia === 25)) return { id: `natal-${ano}`, tipo: 'natal', vespera: dia === 24, ano };
    if (mes === 12 && dia === 31) return { id: `vespera-${ano + 1}`, tipo: 'anonovo', vespera: true, ano: ano + 1 };
    if (mes === 1 && dia === 1) return { id: `anonovo-${ano}`, tipo: 'anonovo', vespera: false, ano };
    return null;
  }

  // saudacao e texto = o recado. tela = o que o monitor mostra ("!" em destaque, ">" com o cursor; no máximo 38 letras por linha).
  // verso = o que aparece ao clicar no monitor.
  function textos(f) {
    if (f.tipo === 'natal') {
      return {
        saudacao: 'Feliz Natal',
        texto: `Valeu por estar com a gente esse ano. Aproveita ${f.vespera ? 'a ceia' : 'o dia'} sem pressa, que a sala continua aqui.`,
        tela: ['FELIZ NATAL', '',
          'árvore ......... acesa',
          `ceia ........... ${f.vespera ? 'na mesa' : 'ainda tem'}`,
          `presentes ...... ${f.vespera ? 'à meia-noite' : 'abertos'}`,
          'família ........ reunida',
          '', `> ${f.vespera ? 'uma ótima noite de Natal' : 'um ótimo Natal pra você'}`],
        verso: ['AMIGO SECRETO', '', 'você tirou ..... o do mic estourado', 'presente ....... um mic novo', '', '> não conta pra ele'],
      };
    }
    const verso = [`PROMESSAS DE ${f.ano}`, '', 'dormir cedo .... até dia 3', 'beber água ..... até dia 5', 'última partida . nunca é', '', `> em ${f.ano + 1} vai`];
    if (f.vespera) {
      return {
        saudacao: 'Feliz Ano Novo',
        texto: 'Valeu por esse ano de call. A gente se vê no ano que vem, que é amanhã.',
        tela: [`${f.ano} CHEGANDO`, '', `${'█'.repeat(21)}░ 99%`, '',
          'roupa branca ... separada', 'champanhe ...... gelando', 'fogos .......... à meia-noite', '', `> adeus, ${f.ano - 1}`], verso,
      };
    }
    return {
      saudacao: `Feliz ${f.ano}`,
      texto: `Ano novo, mesma call. Que ${f.ano} venha com mais vitória e menos lag pra todo mundo.`,
      tela: [`${f.ano} CHEGOU`, '', `${'█'.repeat(22)} 100%`, '',
        'fogos .......... estouraram', 'champanhe ...... aberto', 'ano novo ....... começou', '', '> que seja um ano bom'], verso,
    };
  }

  // ---------- Desenho ----------
  // Sorteio com semente: o desenho sai sempre igual.
  const sorteio = (s) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const p1 = (v) => v.toFixed(1);
  const VOLTA = Math.PI * 2;
  const LUZES = ['#ff5c5c', '#ffc65c', '#fff0d8'];
  const lampada = (x, y, cor, grupo, r = 3.6) => `<g class="pisca ${grupo}" fill="${cor}"><circle cx="${p1(x)}" cy="${p1(y)}" r="${p1(r * 3.4)}" opacity=".16"/><circle cx="${p1(x)}" cy="${p1(y)}" r="${p1(r * 1.9)}" opacity=".3"/><circle cx="${p1(x)}" cy="${p1(y)}" r="${r}"/></g>`;

  // A luz de anel da parede vira guirlanda.
  function guirlanda(cx, cy, r) {
    const n = sorteio(7); const ramos = ['', '', '']; const TOTAL = 780;
    for (let i = 0; i < TOTAL; i++) {
      const a = (i / TOTAL) * VOLTA; const lado = n() < 0.5 ? -1 : 1; const aqui = r + lado * n() * 11; const giro = a + Math.PI / 2 - lado * (0.35 + n() * 0.75); const c = 11 + n() * 14;
      ramos[Math.floor(n() * 3)] += `M${p1(cx + Math.cos(a) * aqui)} ${p1(cy + Math.sin(a) * aqui)}l${p1(Math.cos(giro) * c)} ${p1(Math.sin(giro) * c)}`;
    }
    const luzes = Array.from({ length: 26 }, (_, i) => { const a = ((i + 0.5) / 26) * VOLTA; const d = r + (i % 2 ? 9 : -9); return lampada(cx + Math.cos(a) * d, cy + Math.sin(a) * d, LUZES[i % 3], i % 2 ? 'a' : 'b'); }).join('');
    return `<g fill="none" stroke-linecap="round"><circle cx="${cx}" cy="${cy}" r="${r}" stroke="#0d2216" stroke-width="26"/><g stroke-width="2.4"><path stroke="#143823" d="${ramos[0]}"/><path stroke="#1d5034" d="${ramos[1]}"/><path stroke="#2d7a50" d="${ramos[2]}"/></g></g>${luzes}`;
  }
  // Arvorezinha em cima do gabinete.
  function arvore(x, base) {
    const andar = (y, l, h, cor) => `<path d="M${x} ${y - h}L${x + l} ${y}H${x - l}z" fill="${cor}"/><path d="M${x} ${y - h}L${x + l} ${y}H${x + l * 0.25}z" fill="#000" opacity=".22"/>`;
    const pontos = [[-17, 18], [6, 22], [20, 16], [-8, 40], [11, 45], [-2, 63], [6, 80]];
    return `<rect x="${x - 5}" y="${base - 12}" width="10" height="13" fill="#3a2a20"/>${andar(base - 10, 36, 46, '#17402a')}${andar(base - 34, 28, 42, '#1d5235')}${andar(base - 58, 19, 38, '#256642')}
      ${pontos.map(([dx, dy], i) => lampada(x + dx, base - dy, LUZES[i % 3], i % 2 ? 'a' : 'b', 2.1)).join('')}
      <path d="M${x} ${base - 110}l3.4 8.6 9 .6-7 5.8 2.300 8.900-7.700-4.900-7.700 4.900 2.300-8.900-7-5.800 9-.6z" fill="#ffc65c"/>`;
  }
  // Neve só dentro do monitor.
  function neve() {
    const n = sorteio(23);
    const camada = (quantos, r, classe) => { let s = ''; for (let i = 0; i < quantos; i++) { const x = 71 + n() * 380; const y = 205 + n() * 286; const t = r * (0.7 + n() * 0.6); s += `<circle cx="${p1(x)}" cy="${p1(y)}" r="${p1(t)}"/><circle cx="${p1(x)}" cy="${p1(y - 286)}" r="${p1(t)}"/>`; } return `<g class="neve ${classe}">${s}</g>`; };
    return `<clipPath id="fimdeano-vidro"><rect x="71" y="205" width="380" height="286" rx="3"/></clipPath><g clip-path="url(#fimdeano-vidro)" fill="#e8eef6">${camada(34, 1.1, 'longe')}${camada(20, 1.9, 'perto')}<path d="M71 492v-13c30-7 62 5 98 1s60-9 104-3 74 1 100-4 52 2 78 7v12z" fill="#e3e9f1"/></g>`;
  }
  // Prédios lá fora, com algumas janelas acesas.
  function cidade() {
    const n = sorteio(41); let s = '';
    [['#211c29', 170, 150], ['#100e15', 60, 130]].forEach(([cor, menor, mais]) => {
      for (let x = -14; x < 612;) {
        const l = 30 + n() * 42; const h = menor + n() * mais; const y = 562 - h; s += `<rect x="${p1(x)}" y="${p1(y)}" width="${p1(l)}" height="${p1(h)}" fill="${cor}"/>`;
        for (let i = 0; i < 9; i++) { const jx = x + 5 + Math.floor(n() * ((l - 10) / 7)) * 7; const jy = y + 9 + Math.floor(n() * ((h - 16) / 10)) * 10; if (n() < 0.7 && (jx < 60 || jx > 460 || jy < 190)) s += `<rect x="${p1(jx)}" y="${p1(jy)}" width="3" height="4.200" fill="#ffcf87" opacity="${(0.3 + n() * 0.45).toFixed(2)}"/>`; }
        x += l + (n() < 0.35 ? 7 : 0);
      }
    });
    return s;
  }
  // Um fogo de artifício: riscos que saem do centro, abrem e caem um pouco.
  const CORES_FOGO = ['#ff5c5c', '#ffc65c', '#fff0d8'];
  function fogo(x, y, r, qual, atraso, riscos = 18) {
    // Dois traços só (os riscos compridos e os curtos): um traço por risco gastava 4 vezes mais processador.
    const d = ['', ''];
    for (let i = 0; i < riscos; i++) { const a = (i / riscos) * VOLTA + 0.12; const c = i % 2 ? r * 0.66 : r; const fx = Math.cos(a) * c; const fy = Math.sin(a) * c; d[i % 2] += `M${p1(fx * 0.08)} ${p1(fy * 0.08)}Q${p1(fx * 0.66)} ${p1(fy * 0.66)} ${p1(fx)} ${p1(fy + r * 0.17)}`; }
    const s = d.map((x) => `<path pathLength="${riscos * 50}" d="${x}"/>`).join('');
    return `<g class="fogo" transform="translate(${x} ${y})" stroke="${CORES_FOGO[qual]}" style="--atraso:-${atraso}s"><circle r="${p1(r * 1.7)}" fill="url(#fimdeano-clarao-${qual})" stroke="none" class="clarao"/>${s}</g>`;
  }
  function decoracao(tipo) {
    if (tipo === 'natal') {
      return {
        quadro: '0 -10 600 710',
        parede: `<circle class="luzes" cx="261" cy="330" r="400" fill="url(#ent-luz-cena-fimdeano)"/>${guirlanda(261, 330, 232)}`,
        gabinete: arvore(536, 319), tela: neve(),
      };
    }
    return {
      quadro: '0 -12 600 712',
      parede: `<defs><linearGradient id="fimdeano-ceu" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#09090f"/><stop offset=".6" stop-color="#15101a"/><stop offset="1" stop-color="#2a1620"/></linearGradient>${CORES_FOGO.map((c, i) => `<radialGradient id="fimdeano-clarao-${i}"><stop offset="0" stop-color="${c}" stop-opacity=".55"/><stop offset=".5" stop-color="${c}" stop-opacity=".16"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`).join('')}</defs><rect x="-60" y="-120" width="720" height="690" fill="url(#fimdeano-ceu)"/>
        ${fogo(150, 82, 104, 0, 0.4, 20)}${fogo(352, 56, 122, 1, 1.9, 24)}${fogo(516, 140, 92, 2, 3.3)}${fogo(30, 262, 64, 1, 2.7, 14)}${fogo(566, 262, 58, 0, 4.2, 14)}
        ${cidade()}<path d="M86 -120V570M514 -120V570" stroke="#1c1a20" stroke-width="7"/>`,
    };
  }

  // Monta o recado dentro do cartão. Devolve uma função que tira o desenho (e para as animações).
  function montar({ cartao, cena, titulo, texto }, f, nome) {
    const t = textos(f); const d = decoracao(f.tipo); const quem = String(nome || '').replace(/\s+/g, ' ').trim();
    // A saudação não quebra no meio: se não couber tudo numa linha, o nome vai para a de baixo.
    const partes = quem ? [t.saudacao + ',', quem + '!'] : [t.saudacao + '!'];
    titulo.replaceChildren(...partes.flatMap((p, i) => { const s = document.createElement('span'); if (!i) s.className = 'saudacao'; s.textContent = p; return i ? [' ', s] : [s]; }));
    titulo.style.setProperty('--letras', Math.max(...[partes[0], ...(partes[1] || '').split(' ')].map((p) => p.length))); // a letra diminui até a palavra mais comprida caber
    texto.textContent = t.texto; cartao.dataset.fimdeano = f.tipo;
    let noVerso = false;
    const monitor = Entrada.montar(cena, { ...d, aoClicar: () => { noVerso = !noVerso; monitor.mostrar(noVerso ? t.verso : t.tela); } });
    monitor.mostrar(t.tela, true);
    // O quarto acompanha o mouse, como na entrada.
    const mover = (e) => { cena.style.setProperty('--mx', (e.clientX / raiz.innerWidth - 0.5).toFixed(3)); cena.style.setProperty('--my', (e.clientY / raiz.innerHeight - 0.5).toFixed(3)); };
    // Se a pessoa foi para outro programa (um jogo) sem fechar, as animações param para não gastar o PC.
    const conferir = () => cena.parentElement.classList.toggle('parada', !raiz.document.hasFocus()); conferir();
    const eventos = [['mousemove', mover], ['blur', conferir], ['focus', conferir]]; eventos.forEach(([ev, fn]) => raiz.addEventListener(ev, fn, { passive: true }));
    return () => { eventos.forEach(([ev, fn]) => raiz.removeEventListener(ev, fn)); monitor.mostrar([]); cena.replaceChildren(); };
  }

  const FimDeAno = { dataDe, textos, decoracao, montar };
  if (typeof module !== 'undefined' && module.exports) module.exports = FimDeAno;
  else raiz.FimDeAno = FimDeAno;
})(typeof window !== 'undefined' ? window : globalThis);
