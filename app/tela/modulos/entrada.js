// ============================================================
// O cenário da tela de entrada: um setup de PC no escuro. O monitor mostra o que está acontecendo (boot, fila,
// leitura dos termos, sala enchendo), o teclado acende com o que a pessoa digita e o gabinete liga e desliga.
// É só enfeite: nada aqui participa do login, e nada do que é digitado sai desta tela.
// ============================================================
(function (raiz) {
  const BOOT = ['processador .... aguenta', 'memória ........ o navegador comeu', 'ventilador ..... audível na call', 'cadeira ........ range', 'senha .......... não é da nossa conta'];
  const DICAS = ['a última partida nunca é a última.', 'ping alto não explica aquela jogada.', 'quase sempre é o cabo.', 'todo mundo ouviu o seu teclado.', 'o mic estava ligado, sim.', 'reiniciar resolve. ninguém sabe por quê.', 'atualizar o driver às 2h é um risco.'];
  // Quantas vagas da sala já encheram: uma a cada 2 letras do código (sem o traço).
  const chegaram = (codigo) => Math.min(4, Math.floor(String(codigo || '').replace(/[^a-z0-9]/gi, '').length / 2));
  const barra = (p, n = 22) => { const c = Math.round(Math.max(0, Math.min(1, p)) * n); return '█'.repeat(c) + '░'.repeat(n - c); };
  function telaDaLeitura(p) {
    const cem = Math.round(Math.max(0, Math.min(1, p)) * 100);
    if (cem >= 99) return ['LENDO OS TERMOS', '', barra(1) + ' 100%', '', '! conquista rara:', '! leu os termos até o fim'];
    return ['LENDO OS TERMOS', '', `${barra(p)} ${cem}%`, '', cem < 5 ? 'role o texto para carregar.' : cem < 60 ? 'você está mesmo lendo. ok.' : 'quase. não vale pular.'];
  }
  function telaDaSala(n) {
    const vagas = [0, 1, 2, 3].map((i) => (i < n ? `! vaga ${i + 1} ....... conectado` : `vaga ${i + 1} ....... livre`));
    return n === 4 ? ['CÓDIGO COMPLETO', '', ...vagas, '', '> agora é só entrar'] : ['PROCURANDO A SALA', '', ...vagas, '', '> digite o código do convite'];
  }

  // Quebra a frase em linhas que cabem no monitor.
  const quebrar = (t, max = 34) => t.split(' ').reduce((l, p) => { const u = l[l.length - 1]; if (u && (u + ' ' + p).length <= max) l[l.length - 1] = u + ' ' + p; else l.push(p); return l; }, []);
  const TECLAS = ['1234567890', 'QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
  // Ponto da mesa em perspectiva: u de -1 a 1 (largura), v de 0 (fundo) a 1 (frente).
  function ponto(u, v) { const f = v * v * 0.25 + v * 0.75; return [300 - 39 + u * (162 + 30 * f), 588 + 84 * f]; }
  const quad = (u0, u1, v0, v1) => [ponto(u0, v0), ponto(u1, v0), ponto(u1, v1), ponto(u0, v1)].map((p) => p.map((n) => n.toFixed(1)).join(' ')).join(' ');
  function teclado() {
    let s = `<polygon points="${quad(-1.05, 1.05, -0.06, 1.12)}" fill="#0a0b0d"/><polygon points="${quad(-1.05, 1.05, 1.02, 1.12)}" fill="#1d2025"/>`;
    TECLAS.forEach((linha, l) => {
      const v0 = l * 0.2 + 0.02; const desloca = [0, 0.05, 0.09, 0.16][l]; const passo = 0.168;
      s += `<polygon points="${quad(-1, -0.86 + desloca, v0, v0 + 0.165)}" class="tecla"/>`;
      [...linha].forEach((t, i) => { const u = -0.84 + desloca + i * passo; s += `<polygon points="${quad(u, u + 0.148, v0, v0 + 0.165)}" class="tecla" data-t="${t}"/>`; });
      const fim = -0.84 + desloca + linha.length * passo; s += `<polygon points="${quad(fim, 1, v0, v0 + 0.165)}" class="tecla${l === 2 ? ' enter' : ''}"/>`;
    });
    s += [[-1, -0.78], [-0.76, -0.56], [-0.54, 0.42], [0.44, 0.7], [0.72, 1]].map(([a, b], i) => `<polygon points="${quad(a, b, 0.82, 0.985)}" class="tecla${i === 2 ? ' espaco' : ''}"/>`).join('');
    return s;
  }
  const ventoinha = (y) => `<g transform="translate(535 ${y})"><circle r="27" fill="#08090b" stroke="#26292e" stroke-width="2"/><circle r="24" fill="none" class="led" stroke-width="3"/><g class="helice">${[0, 1, 2, 3, 4, 5, 6].map((i) => `<path transform="rotate(${i * 360 / 7})" d="M0-5C7-8 11-15 7-21-1-21-4-13 0-5z" fill="#2b2f35"/>`).join('')}</g><circle r="6" fill="#15171a"/></g>`;
  // "x" troca partes do cenário (é como o recado de Natal e Ano Novo enfeita o mesmo setup; veja fimdeano.js):
  // parede, gabinete (em cima dele), tela (atrás do texto do monitor) e quadro (pedaço do desenho que aparece).
  function cenario(k, x = {}) {
    return `<svg class="setup" viewBox="${x.quadro || '0 0 600 800'}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs><radialGradient id="ent-luz-${k}"><stop offset="0" stop-color="#ff4d4d" stop-opacity=".5"/><stop offset=".45" stop-color="#ff4d4d" stop-opacity=".15"/><stop offset="1" stop-color="#ff4d4d" stop-opacity="0"/></radialGradient>
      <linearGradient id="ent-mesa-${k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b1315"/><stop offset=".35" stop-color="#110d0f"/><stop offset="1" stop-color="#0a090a"/></linearGradient>
      <linearGradient id="ent-reflexo-${k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff4d4d" stop-opacity=".3"/><stop offset="1" stop-color="#ff4d4d" stop-opacity="0"/></linearGradient>
      <linearGradient id="ent-vidro-${k}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".07"/><stop offset=".4" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
      <rect width="600" height="800" fill="#0c0a0c"/>
      <g class="fundo">${x.parede || `<circle class="luzes" cx="261" cy="330" r="400" fill="url(#ent-luz-${k})"/><g class="luzes aneis-led" fill="none"><circle cx="261" cy="330" r="236" stroke="#ff4d4d" stroke-opacity=".16" stroke-width="30"/><circle cx="261" cy="330" r="236" stroke="#ff5c5c" stroke-width="3.5"/><circle cx="261" cy="330" r="184" stroke="#ff4d4d" stroke-opacity=".5" stroke-width="2"/></g>`}</g>
      <rect y="560" width="600" height="240" fill="url(#ent-mesa-${k})"/><rect y="560" width="600" height="1.5" fill="#3a2226"/><ellipse class="luzes" cx="261" cy="562" rx="270" ry="60" fill="url(#ent-reflexo-${k})" opacity=".5"/>
      <g class="gabinete"><g transform="translate(-20 0)">${x.gabinete || ''}<rect x="490" y="318" width="92" height="250" rx="7" fill="#0f1114" stroke="#2b2f35" stroke-width="1.5"/><rect x="497" y="326" width="76" height="220" rx="4" fill="#090a0c"/>${ventoinha(364)}${ventoinha(434)}${ventoinha(504)}<rect x="497" y="326" width="76" height="220" rx="4" fill="url(#ent-vidro-${k})"/><circle class="botao-pc" cx="535" cy="557" r="5.5"/><rect x="497" y="567" width="16" height="6" fill="#08090a"/><rect x="558" y="567" width="16" height="6" fill="#08090a"/></g></g>
      <g class="monitor"><path d="M239 500h44l8 62h-60z" fill="#15171b"/><path d="M185 562h152l8 9H177z" fill="#1c1f24"/><rect x="62" y="196" width="398" height="312" rx="9" fill="#08090b" stroke="#2b2f35" stroke-width="1.5"/><rect x="71" y="205" width="380" height="286" rx="3" class="vidro"/>
        ${x.tela || ''}<g class="texto-tela"></g><path d="M71 205h190l-120 286H71z" fill="#fff" opacity=".018"/><text x="261" y="503.5" text-anchor="middle" class="marca-monitor">ESTRIVISOR</text></g>

      <g class="teclado">${teclado()}</g><path d="M488 604c13 0 21 9 23 26l3 24c2 15-8 24-23 24s-25-9-25-24l1-24c1-17 8-26 21-26z" fill="#101215" stroke="#2b2f35" stroke-width="1.5"/><path d="M489 612v17" class="led" stroke-width="4" stroke-linecap="round"/>
      </svg>`.replace(/(\d\.\d)00\b/g, '$1');
  }

  function montar(caixa, x = {}) {
    caixa.className = 'cenario'; caixa.setAttribute('aria-hidden', 'true'); caixa.innerHTML = cenario(caixa.id, x);
    const lado = caixa.parentElement; const texto = caixa.querySelector('.texto-tela'); const parado = () => raiz.matchMedia && raiz.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let vez = 0; let dica = Math.floor(Math.random() * DICAS.length); const aoClicar = x.aoClicar || null;
    // "!" no começo = em destaque; ">" = linha com cursor; a primeira linha é o título.
    function linha(t, i) {
      const el = document.createElementNS('http://www.w3.org/2000/svg', 'text'); el.setAttribute('x', 92); el.setAttribute('y', 242 + i * 28);
      el.setAttribute('class', i === 0 ? 'titulo' : t[0] === '!' ? 'forte' : /^[>█░]/.test(t) ? 'pronto' : ''); el.textContent = t[0] === '!' ? t.slice(2) : t; return el;
    }
    function mostrar(linhas, aos = false) {
      const minha = ++vez; texto.replaceChildren();
      if (!aos || parado()) { linhas.forEach((t, i) => texto.appendChild(linha(t, i))); return; }
      linhas.forEach((t, i) => setTimeout(() => { if (minha === vez) texto.appendChild(linha(t, i)); }, 260 * i));
    }
    caixa.querySelector('.monitor').addEventListener('click', () => { if (aoClicar) return aoClicar(); dica = (dica + 1) % DICAS.length; mostrar(['ENQUANTO ISSO', '', 'dica:', ...quebrar(DICAS[dica]).map((l) => '! ' + l), '', '> clique para outra']); });
    caixa.querySelector('.gabinete').addEventListener('click', () => lado.classList.toggle('sem-luz'));
    function tecla(t) { const k = t === ' ' ? caixa.querySelector('.espaco') : t === 'Enter' ? caixa.querySelector('.enter') : caixa.querySelector(`[data-t="${String(t).toUpperCase().replace(/[^A-Z0-9]/g, '_')}"]`); if (!k) return; k.classList.add('acesa'); setTimeout(() => k.classList.remove('acesa'), 170); }
    return { mostrar, tecla, forte: (sim) => lado.classList.toggle('acelerado', sim) };
  }

  function iniciar() {
    const $ = (id) => document.getElementById(id);
    const login = montar($('cena-login')); const termos = montar($('cena-termos')); const sala = montar($('cena-inicio'));
    const boot = () => login.mostrar(['ESTRIVISOR', '', ...BOOT, '', '> pronto para entrar'], true);
    const cenas = [['tela-login', login], ['tela-termos', termos], ['tela-inicio', sala]];
    const aberta = () => cenas.find(([id]) => $(id).classList.contains('entrada') && $(id).style.display === 'flex');
    // A luz do quarto acompanha o mouse
    document.addEventListener('mousemove', (e) => { const c = aberta(); if (!c) return; const s = $(c[0]).style; s.setProperty('--mx', (e.clientX / innerWidth - 0.5).toFixed(3)); s.setProperty('--my', (e.clientY / innerHeight - 0.5).toFixed(3)); }, { passive: true });
    document.addEventListener('keydown', (e) => { const c = aberta(); if (c && (e.key.length === 1 || e.key === 'Enter')) c[1].tecla(e.key); });

    const botao = $('btn-login-discord'); let noBotao = false; let esperando = false;
    const sobre = (sim) => { if (sim === noBotao || $('tela-login').classList.contains('esperando')) return; noBotao = sim; login.forte(sim); if (sim) login.mostrar(['ABRINDO DISCORD.COM', '', 'senha .......... fica lá', 'e-mail ......... nem pedimos', 'nome e foto .... só isso', '', '> confirme no navegador']); else if (!esperando) boot(); };
    ['mouseenter', 'focus'].forEach((ev) => botao.addEventListener(ev, () => sobre(true))); ['mouseleave', 'blur'].forEach((ev) => botao.addEventListener(ev, () => sobre(false)));

    const t = $('termos-texto'); const ler = () => termos.mostrar(telaDaLeitura(t.scrollTop / Math.max(1, t.scrollHeight - t.clientHeight)));
    t.addEventListener('scroll', ler); ler();

    const campo = $('inicio-codigo'); const nome = $('inicio-nome');
    const arrumar = () => {
      const criando = $('inicio-criar').style.display !== 'none'; const n = chegaram(campo.value);
      $('inicio-frase').textContent = criando ? 'Você é o host.' : n === 4 ? 'Aperta enter.' : 'Qual é a sala?'; sala.forte(!criando && n === 4);
      if (criando) { const x = nome.value.replace(/\s+/g, ' ').trim().slice(0, 24); sala.mostrar(['NOVO SERVIDOR', '', 'nome ....... ' + (x || '(sem nome)'), 'host ....... você', 'jogadores .. 1', '', x ? '> bom nome. pode criar.' : '> escolha um nome']); } else sala.mostrar(telaDaSala(n));
    };
    campo.addEventListener('input', arrumar); nome.addEventListener('input', arrumar);
    new MutationObserver(arrumar).observe($('inicio-criar'), { attributes: true, attributeFilter: ['style'] });
    new MutationObserver(() => { if ($('inicio-erro').textContent && $('inicio-criar').style.display === 'none') { $('inicio-frase').textContent = 'Não abriu.'; sala.forte(false); sala.mostrar(['FALHA AO ENTRAR', '', '! esse código não abre nada.', '', 'confira as letras ou', 'peça outro para quem te chamou.', '', '> tente de novo']); } }).observe($('inicio-erro'), { childList: true, characterData: true, subtree: true });
    arrumar(); boot();
    return { espera: (sim) => { esperando = sim; noBotao = false; login.forte(false); if (sim) login.mostrar(['NA FILA', '', 'você ........... pronto', 'host ........... ainda não viu', 'tempo .......... depende se ele', '                 está em ranqueada', '', '> aguardando liberação'], true); else boot(); } };
  }
  const Entrada = { iniciar, montar, cenario, chegaram, telaDaLeitura, telaDaSala, quebrar, DICAS, BOOT };
  if (typeof module !== 'undefined' && module.exports) module.exports = Entrada;
  else raiz.Entrada = Entrada;
})(typeof window !== 'undefined' ? window : globalThis);
