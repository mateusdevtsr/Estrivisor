// ============================================================
// Estrivisor — servidor com canais de texto e voz (v2)
// ============================================================

// ---------- Notificações flutuantes ----------
function mostrarNotificacao(mensagem, tipo) {
    const container = document.getElementById('container-notificacoes');
    const nota = document.createElement('div');
    const ehInfo = tipo === 'info';
    nota.className = 'notificacao' + (ehInfo ? ' info' : '');
    if (!ehInfo) nota.setAttribute('role', 'alert');
    const texto = document.createElement('div');
    texto.className = 'nota-texto';
    texto.textContent = mensagem;
    const fechar = document.createElement('button');
    fechar.type = 'button'; fechar.className = 'nota-fechar'; fechar.textContent = '✕';
    fechar.title = 'Fechar'; fechar.setAttribute('aria-label', 'Fechar aviso');
    fechar.addEventListener('click', () => nota.remove());
    nota.append(texto, fechar);
    container.appendChild(nota);
    // Erro fica mais tempo (dá pra ler com calma); passar o mouse por cima segura o aviso na tela.
    const duracao = ehInfo ? 4500 : Math.min(12000, 7000 + String(mensagem || '').length * 30);
    let timer = setTimeout(() => nota.remove(), duracao);
    nota.addEventListener('mouseenter', () => clearTimeout(timer));
    nota.addEventListener('mouseleave', () => { clearTimeout(timer); timer = setTimeout(() => nota.remove(), 2500); });
}

// ---------- Cor de avatar consistente ----------
function corDoAvatar(texto) {
    let hash = 0;
    for (let i = 0; i < texto.length; i++) hash = texto.charCodeAt(i) + ((hash << 5) - hash);
    return `hsl(${Math.abs(hash) % 360}, 48%, 38%)`;
}

// ---------- Segurança: textos e imagens vindos de OUTRAS pessoas ----------
// Nomes e avatares chegam de outros participantes. Nome nunca pode virar
// HTML (senão um nome malicioso rodaria código no app dos outros).
function escaparHtml(texto) {
    return String(texto).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Só aceitamos avatares hospedados no CDN do Discord.
const REGEX_AVATAR_DISCORD = /^https:\/\/cdn\.discordapp\.com\/[A-Za-z0-9_\-\/\.]+(\?[A-Za-z0-9_=&\-]*)?$/;
function urlAvatarSegura(url) {
    if (typeof url !== 'string' || url.length > 250) return null;
    return REGEX_AVATAR_DISCORD.test(url) ? url : null;
}

// Mostra o avatar (foto do Discord, ou a inicial do nome sobre uma cor).
// Fotos que não abriram (a pessoa trocou a foto no Discord e o link antigo morreu): mostra a inicial.
const avataresQuebrados = new Set();
const avataresBons = new Set(); // já abriram uma vez: não precisa testar de novo (a lista redesenha a cada fala)
function aplicarAvatar(el, identidade, nome, avatarUrl) {
    if (!el) return;
    let url = urlAvatarSegura(avatarUrl);
    if (url && avataresQuebrados.has(url)) url = null;
    el.style.backgroundColor = corDoAvatar(identidade || nome || '?');
    if (url) {
        el.textContent = '';
        el.style.backgroundImage = `url("${url}")`;
        el.style.backgroundSize = 'cover';
        el.style.backgroundPosition = 'center';
        if (avataresBons.has(url)) return;
        const teste = new Image();
        teste.onload = () => { if (avataresBons.size > 2000) avataresBons.clear(); avataresBons.add(url); };
        teste.onerror = () => {
            avataresQuebrados.add(url);
            if (el.style.backgroundImage.includes(url)) { el.style.backgroundImage = 'none'; el.textContent = (nome || '?').charAt(0).toUpperCase(); }
        };
        teste.src = url;
    } else {
        el.textContent = (nome || '?').charAt(0).toUpperCase();
        el.style.backgroundImage = 'none';
    }
}

// Lê o avatar que o servidor colocou no "metadata" do participante.
// O apelido é livre; o nome da CONTA vem do servidor. Quando são diferentes, a tela mostra os dois:
// "Apelido (Nome da conta)", pra ninguém se passar por outra pessoa só trocando o apelido.
function contaDoParticipante(p) {
    try { const d = JSON.parse((p && p.metadata) || '{}'); return typeof d.conta === 'string' ? d.conta.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40) : ''; }
    catch (e) { return ''; }
}
function contaDiferente(nome, conta) {
    const c = typeof conta === 'string' ? conta.trim().slice(0, 40) : '';
    return c && c.toLowerCase() !== String(nome || '').trim().toLowerCase() ? c : '';
}
function htmlNomeComConta(nome, conta) {
    const c = contaDiferente(nome, conta);
    return escaparHtml(nome) + (c ? ` <span class="nome-conta" title="Nome da conta desta pessoa">(${escaparHtml(c)})</span>` : '');
}
function avatarDoParticipante(p, alternativo) {
    try {
        const dados = JSON.parse((p && p.metadata) || '{}');
        return urlAvatarSegura(dados.avatar) || alternativo || null;
    } catch (e) {
        return alternativo || null;
    }
}

function slug(texto) {
    return texto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'canal';
}

// Migração da época em que o app se chamava "Concord": copia o nome e o
// servidor salvos pras chaves novas (só se as novas ainda não existirem).
// Pode apagar este bloco quando todo mundo já tiver aberto o app novo.
[['concord_nome', 'estrivisor_nome'], ['concord_servidor', 'estrivisor_servidor']].forEach(([velha, nova]) => {
    const valor = localStorage.getItem(velha);
    if (valor !== null && localStorage.getItem(nova) === null) localStorage.setItem(nova, valor);
});

// ---------- Perfil do usuário ----------
// A conta vem do LOGIN e é confirmada pelo servidor:
//   - com Discord: "discord:<id>" (o servidor confere com o próprio Discord)
//   - sem Discord: "local:<código>" (o servidor cria o código)
// "Nome" é o que aparece pros outros: o nome da conta ou um apelido escolhido aqui.
let nomeUsuarioAtual = '';
let identidadeUsuarioAtual = '';
let avatarUsuarioAtual = null;
let origemPerfil = null; // 'discord' | 'manual' | null (ainda sem conta)
let contaAtual = null;   // { usuario, tipo, nome, avatar } como o servidor informou

function obterNomeUsuario() {
    return nomeUsuarioAtual;
}
function obterIdentidadeUsuario() {
    return identidadeUsuarioAtual;
}

// Pede o token de uma sala (a conta vai junto pelo processo principal; aqui só o nome exibido).
function pedirToken(sala) {
    return window.electronAPI.gerarToken({ sala, nome: obterNomeUsuario() });
}

function aplicarPerfil({ identidade, nome, avatar, origem }) {
    identidadeUsuarioAtual = identidade;
    nomeUsuarioAtual = nome;
    avatarUsuarioAtual = urlAvatarSegura(avatar);
    origemPerfil = origem;
    document.getElementById('nome-usuario-exibido').textContent = nome;
    aplicarAvatar(document.getElementById('avatar-usuario-exibido'), identidade, nome, avatarUsuarioAtual);
    conectarPresenca();
    atualizarPresencaDiscord(); // app aberto + conta definida = "Online no Estrivisor"
}

// A foto do Discord fica guardada desde o login. Se a pessoa trocou a foto no Discord depois,
// o Discord aberto neste PC conta qual é a atual e o servidor confere e atualiza.
let fotoDiscordConferida = '';
async function atualizarFotoDoDiscord() {
    if (!contaAtual || contaAtual.tipo !== 'discord' || !window.electronAPI || typeof window.electronAPI.usuarioDiscord !== 'function') return;
    let u = null;
    try { u = await window.electronAPI.usuarioDiscord(); } catch (e) { return; }
    if (!u || `discord:${u.id}` !== contaAtual.usuario) return; // outra conta no Discord deste PC: não mexe
    const chave = `${u.id}:${u.avatar}`;
    if (chave === fotoDiscordConferida) return;
    fotoDiscordConferida = chave;
    try {
        const d = await api('POST', '/conta/avatar', { avatar: u.avatar });
        if (d && d.avatar && d.avatar !== contaAtual.avatar) {
            contaAtual = { ...contaAtual, avatar: d.avatar };
            adotarConta(contaAtual);
        }
    } catch (e) { if (e.status !== 404) fotoDiscordConferida = ''; } // servidor antigo: deixa quieto
}
if (window.electronAPI && typeof window.electronAPI.aoMudarUsuarioDiscord === 'function') window.electronAPI.aoMudarUsuarioDiscord(() => atualizarFotoDoDiscord());

function adotarConta(conta) {
    const primeiraVez = !contaAtual || contaAtual.usuario !== conta.usuario;
    contaAtual = conta;
    if (primeiraVez) setTimeout(atualizarFotoDoDiscord, 3000);
    const apelido = (localStorage.getItem('estrivisor_nome_manual') || '').trim();
    aplicarPerfil({
        identidade: conta.usuario,
        nome: apelido || conta.nome,
        avatar: conta.avatar,
        origem: conta.tipo === 'discord' ? 'discord' : 'manual'
    });
}

// ---------- Tela de login / perfil ----------
// modo "entrar": sem conta (Discord ou só um nome) | modo "perfil": apelido e sair da conta
function erroLogin(texto) {
    document.getElementById('login-erro').textContent = texto || '';
}

function mostrarTelaLogin(modo) {
    const entrar = modo !== 'perfil';
    document.getElementById('login-entrar').style.display = entrar ? 'flex' : 'none';
    document.getElementById('login-perfil').style.display = entrar ? 'none' : 'flex';
    document.getElementById('login-espera').style.display = 'none';
    document.getElementById('tela-login').classList.toggle('entrada', entrar); // a tela cheia é só para quem está chegando
    document.getElementById('tela-login').classList.remove('esperando');
    document.getElementById('login-titulo').textContent = entrar ? 'Entrar' : 'Estrivisor';
    document.getElementById('login-frase').textContent = 'Chama a galera pra call.';
    cenaEntrada.espera(false);
    document.getElementById('login-aguardando').style.display = 'none';
    definirBotoesLogin(true);
    erroLogin('');
    let campo;
    if (entrar) {
        campo = document.getElementById('input-login-local');
        campo.value = (localStorage.getItem('estrivisor_nome') || '').trim();
    } else {
        campo = document.getElementById('input-login-nome');
        campo.value = (localStorage.getItem('estrivisor_nome_manual') || '').trim();
        campo.placeholder = contaAtual ? contaAtual.nome : '';
        document.getElementById('dica-login').textContent = contaAtual && contaAtual.tipo === 'discord'
            ? `Você entrou com o Discord (${contaAtual.nome}). Se quiser um apelido só aqui, digite abaixo; em branco usa o nome do Discord.`
            : 'Você entrou sem Discord. Pode trocar o nome que aparece pros outros quando quiser.';
    }
    document.getElementById('tela-login').style.display = 'flex';
    fecharAbertura();
    if (!entrar) setTimeout(() => campo.focus(), 50); // na tela de entrar, o destaque é o botão do Discord
}
const cenaEntrada = window.Entrada.iniciar(); // o setup desenhado na tela de entrada (modulos/entrada.js)
// Pedido de acesso enviado: não é um erro, é só esperar alguém liberar.
function mostrarEsperaDeAcesso() {
    document.getElementById('login-entrar').style.display = 'none';
    document.getElementById('login-espera').style.display = 'flex';
    document.getElementById('login-titulo').textContent = 'Pedido enviado';
    document.getElementById('login-frase').textContent = 'Na fila.';
    cenaEntrada.espera(true);
}
function esconderTelaLogin() {
    document.getElementById('tela-login').style.display = 'none';
}
function definirBotoesLogin(ativos) {
    ['btn-login-discord', 'btn-login-local', 'input-login-local'].forEach((id) => {
        document.getElementById(id).disabled = !ativos;
    });
}

document.getElementById('btn-login-discord').addEventListener('click', async () => {
    erroLogin('');
    definirBotoesLogin(false);
    document.getElementById('login-aguardando').style.display = 'flex';
    document.getElementById('tela-login').classList.add('esperando');
    let r;
    try { r = await window.electronAPI.loginDiscord(); }
    catch (e) { r = { ok: false, erro: 'Não consegui abrir o login.' }; }
    document.getElementById('login-aguardando').style.display = 'none';
    document.getElementById('tela-login').classList.remove('esperando');
    definirBotoesLogin(true);
    if (r && r.ok && r.conta) {
        esconderTelaLogin();
        adotarConta(r.conta);
        mostrarNotificacao(`Bem-vindo, ${r.conta.nome}!`, 'info');
    } else if (r && /O pedido foi enviado/.test(r.erro || '')) {
        mostrarEsperaDeAcesso();
    } else {
        cenaEntrada.espera(false); // cancelou ou deu erro: o monitor volta ao começo
        if (!(r && r.cancelado)) erroLogin((r && r.erro) || 'O login não deu certo. Tente de novo.');
    }
});
document.getElementById('btn-espera-entrar').addEventListener('click', () => { mostrarTelaLogin('entrar'); document.getElementById('btn-login-discord').click(); });
document.getElementById('btn-espera-voltar').addEventListener('click', () => mostrarTelaLogin('entrar'));
document.getElementById('btn-login-cancelar').addEventListener('click', () => {
    window.electronAPI.cancelarLogin().catch(() => {});
});

async function entrarSemDiscord() {
    const nome = document.getElementById('input-login-local').value.replace(/\s+/g, ' ').trim();
    if (!nome) return erroLogin('Digite um nome pra continuar.');
    erroLogin('');
    definirBotoesLogin(false);
    let r;
    try { r = await window.electronAPI.loginLocal(nome); }
    catch (e) { r = { ok: false, erro: 'Não consegui falar com o servidor.' }; }
    definirBotoesLogin(true);
    if (!r || !r.ok) return erroLogin((r && r.erro) || 'Não deu certo. Tente de novo.');
    localStorage.setItem('estrivisor_nome', nome);
    esconderTelaLogin();
    adotarConta(r.conta);
}
document.getElementById('btn-login-local').addEventListener('click', entrarSemDiscord);
document.getElementById('input-login-local').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') entrarSemDiscord();
});

// Modo "perfil": salvar o apelido.
document.getElementById('btn-login-entrar').addEventListener('click', () => {
    if (!contaAtual) return;
    const apelido = document.getElementById('input-login-nome').value.replace(/\s+/g, ' ').trim();
    localStorage.setItem('estrivisor_nome_manual', apelido);
    adotarConta(contaAtual);
    esconderTelaLogin();
});
document.getElementById('input-login-nome').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') document.getElementById('btn-login-entrar').click();
    if (e.key === 'Escape') esconderTelaLogin();
});
document.getElementById('btn-login-fechar').addEventListener('click', esconderTelaLogin);

// Volta o app ao estado "sem conta" (saiu da conta ou a sessão venceu).
async function encerrarContaNoApp() {
    await sairCanalVoz();
    sairDoTextoAtual();
    pararPing();
    fecharAmigos();
    pararAmigos();
    fecharAjustes();
    fecharTelaInicio();
    servidorAtual = SERVIDOR_VAZIO;
    meusServidores = [];
    presencaParticipantes.clear();
    sessaoIniciadaPara = null;
    contaAtual = null;
    // A marcação era da conta que saiu: não pode passar para a próxima que entrar neste aparelho.
    vezesPrivacidade++; if (privacidadeNaConta) { privacidadeNaConta = false; mostrarPerfilPrivado(false); }
    identidadeUsuarioAtual = '';
    nomeUsuarioAtual = '';
    avatarUsuarioAtual = null;
    origemPerfil = null;
    document.getElementById('nome-usuario-exibido').textContent = '—';
    aplicarAvatar(document.getElementById('avatar-usuario-exibido'), '', '?', null);
    aplicarNomeServidor();
    renderizarListaCanais();
    renderizarBarraServidores();
    atualizarControlesDoServidor();
    atualizarListaOnline();
    mostrarAreaVazia();
    atualizarPresencaDiscord();
}

document.getElementById('btn-login-sair-conta').addEventListener('click', async () => {
    const r = await pedirTexto({
        titulo: 'Sair da conta?',
        dica: 'Você sai das chamadas e volta pra tela de login. Seus servidores continuam lá quando você entrar de novo.',
        semCampo: true,
        rotuloOk: 'Sair'
    });
    if (!r) return;
    try { await window.electronAPI.sairDaConta(); } catch (e) { /* sai mesmo assim */ }
    await encerrarContaNoApp();
    mostrarTelaLogin('entrar');
});

// O servidor avisou que a sessão venceu (ou foi encerrada em outro lugar).
window.electronAPI.aoExpirarSessao(async (mensagem) => {
    await encerrarContaNoApp();
    mostrarTelaLogin('entrar');
    erroLogin(mensagem || '');
    mostrarNotificacao(mensagem || 'Sua sessão expirou. Entre de novo.');
});

// ---------- Tela de abertura ----------
// Cobre o app vazio até os servidores chegarem (ou até aparecer o login ou os termos). Sem conexão, é aqui que a
// pessoa fica sabendo, em vez de ver o app sem nada. Depois que some, não volta mais.
let aberturaNaTela = true; let falhasAoAbrir = 0;
const relogioAbertura = setTimeout(() => { if (aberturaNaTela && !falhasAoAbrir) document.getElementById('abertura-titulo').textContent = 'Conectando'; }, 1800);
function fecharAbertura() {
    if (!aberturaNaTela) return;
    aberturaNaTela = false; clearTimeout(relogioAbertura);
    const t = document.getElementById('tela-abertura'); t.classList.add('saindo'); setTimeout(() => { t.hidden = true; }, 240);
}
function aberturaSemConexao(err) {
    falhasAoAbrir++;
    const manutencao = err && err.codigo === 'manutencao';
    document.getElementById('tela-abertura').classList.add('sem-rede');
    document.getElementById('abertura-titulo').textContent = manutencao ? 'Em manutenção' : navigator.onLine === false ? 'Você está sem internet' : 'Sem conexão com o Estrivisor';
    document.getElementById('abertura-dica').textContent = manutencao ? err.message
        : falhasAoAbrir >= 4 ? 'Continuo tentando. Se os outros sites abrem, o problema é do nosso lado. Se não abrem, é aquele momento de reiniciar o roteador.'
            : 'Tentando de novo a cada 10 segundos. Seus servidores e conversas continuam lá.';
    const b = document.getElementById('abertura-tentar'); b.hidden = false; b.disabled = false; b.textContent = 'Tentar agora';
}
document.getElementById('abertura-tentar').addEventListener('click', (e) => { e.currentTarget.disabled = true; e.currentTarget.textContent = 'Tentando...'; carregarMeusServidores(); });
window.addEventListener('online', () => { if (aberturaNaTela && falhasAoAbrir) carregarMeusServidores(); });
// A tela travou e voltou sozinha: explica por que a pessoa saiu da call.
if (typeof window.electronAPI.telaRecuperada === 'function') window.electronAPI.telaRecuperada().then((foi) => { if (foi) mostrarNotificacao('O Estrivisor travou e foi recarregado. Se você estava numa call, entre de novo.', 'info'); }).catch(() => {});

// Decide quem a pessoa é ao abrir o app: conta salva ou tela de login.
async function iniciarPerfil() {
    let estado = null;
    try { estado = await window.electronAPI.contaAtual(); } catch (e) { /* segue pro login */ }
    if (estado && estado.conta) return adotarConta(estado.conta);
    mostrarTelaLogin('entrar');
}

// ============================================================
// Servidores: ficam guardados no servidor do Estrivisor (aqui só o que está na tela)
// ============================================================
// Cada servidor tem um id fixo (ex.: "s1a2b3c4d5"); a sala de cada canal é "idDoServidor__idDoCanal".
const SERVIDOR_VAZIO = { id: '', chave: '', nome: 'Estrivisor', icone: null, cor: null, souDono: false, versao: 0, canais: [], membros: [] };
const CHAVE_SERVIDOR_ATUAL = 'estrivisor_servidor_atual';
const REGEX_ICONE_SERVIDOR = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+\/]+={0,2}$/;
let servidorAtual = SERVIDOR_VAZIO;
let meusServidores = [];

function nomeSalaCanal(canal) {
    return `${servidorAtual.id}__${canal.id}`;
}

// Fala com o servidor do Estrivisor (a chave de convite fica só no processo principal).
async function api(metodo, caminho, corpo) {
    const r = await window.electronAPI.apiServidor({ metodo, caminho, corpo });
    if (!r.ok) {
        const erro = new Error(r.erro || 'Erro ao falar com o servidor.');
        erro.status = r.status;
        erro.codigo = r.codigo;
        if (r.codigo === 'aceite') exigirTermosAgora();
        throw erro;
    }
    return r.dados;
}

// O nome do servidor que a pessoa tinha na versão antiga (só pra sugerir ao criar o novo).
function nomeServidorAntigo() {
    try {
        const velho = JSON.parse(localStorage.getItem('estrivisor_servidor') || 'null');
        const nome = velho && typeof velho.nome === 'string' ? velho.nome.trim() : '';
        return nome && nome !== 'Meu Servidor' ? nome.slice(0, 30) : '';
    } catch (e) { return ''; }
}


// ============================================================
// Estado de conexão: um Room pro canal de TEXTO aberto, outro
// pro canal de VOZ em que a pessoa entrou — são independentes.
// ============================================================

let roomVoz = null;
let canalVozAtual = null;
let souAnfitriaoVoz = false;

let microfoneAtivo = false;
let reaplicandoAudio = 0; // >0 enquanto o app mesmo mexe na trilha do microfone (não é o dono do servidor mutando)
let microfoneTesteAtivo = false;
let streamTesteMic = null;
let audioTesteMic = null;

let idTileLocal = null;
let intervaloDiagnostico = null;
let identidadesFalando = new Set();
const qualidadePorIdentidade = new Map();
const volumesPorIdentidade = new Map();
const elementosAudioPorIdentidade = new Map();
const tiles = new Map(); // trackSid -> { videoEl, nome, ehVoce }
let trackEmFoco = null;
let fonteEscolhidaDropdown = null;

const PERFIS_QUALIDADE = {
    // Simulcast desligado: com ele o espectador pode receber uma camada reduzida (menos FPS) e o
    // computador de quem transmite gasta mais processamento codificando várias versões.
    automatico:  { resolution: { width: 1920, height: 1080 }, maxFramerate: 30, maxBitrate: 4_000_000, simulcast: false },
    alta:        { resolution: { width: 1920, height: 1080 }, maxFramerate: 60, maxBitrate: 8_000_000, simulcast: false },
    balanceado:  { resolution: { width: 1280, height: 720 },  maxFramerate: 30, maxBitrate: 2_000_000, simulcast: false },
    economia:    { resolution: { width: 854,  height: 480 },  maxFramerate: 15, maxBitrate: 700_000,   simulcast: false },
};

// Volumes que a pessoa escolheu (0–200%) ficam guardados por identidade, pra voltarem no próximo uso.
// Acima de 100% o som passa por um reforço (Web Audio), porque o volume de um elemento de áudio para em 100%.
const VOLUME_MAXIMO = 200;
const CHAVE_VOLUMES = 'estrivisor_volumes';
let volumesSalvos = null;
function lerVolumesSalvos() {
    if (volumesSalvos) return volumesSalvos;
    volumesSalvos = {};
    try {
        const bruto = JSON.parse(localStorage.getItem(CHAVE_VOLUMES) || '{}');
        Object.entries(bruto || {}).slice(-200).forEach(([id, v]) => {
            const ok = (n) => Number.isFinite(n) && n >= 0 && n <= VOLUME_MAXIMO;
            if (v && typeof v === 'object') volumesSalvos[id] = { microfone: ok(v.microfone) ? v.microfone : 100, compartilhamento: ok(v.compartilhamento) ? v.compartilhamento : 100, musica: ok(v.musica) ? v.musica : 100 };
        });
    } catch (e) { /* dado corrompido: começa do zero */ }
    return volumesSalvos;
}
function salvarVolumes() {
    // Parte do que já estava guardado: aqui na memória só tem quem apareceu desde que o app abriu (e o resto se perdia).
    const saida = { ...lerVolumesSalvos() };
    volumesPorIdentidade.forEach((v, id) => {
        delete saida[id]; // volta para o fim da fila: no limite de 200, quem sai é quem você não mexe há mais tempo
        if (v.microfone !== 100 || v.compartilhamento !== 100 || v.musica !== 100) saida[id] = { microfone: v.microfone, compartilhamento: v.compartilhamento, musica: v.musica };
    });
    volumesSalvos = saida;
    try { localStorage.setItem(CHAVE_VOLUMES, JSON.stringify(saida)); } catch (e) {}
}

function garantirEntradaAudio(identity) {
    if (!volumesPorIdentidade.has(identity)) {
        const salvo = lerVolumesSalvos()[identity];
        volumesPorIdentidade.set(identity, salvo ? { musica: 100, ...salvo } : { microfone: 100, compartilhamento: 100, musica: 100 });
    }
    if (!elementosAudioPorIdentidade.has(identity)) elementosAudioPorIdentidade.set(identity, { microfone: new Set(), compartilhamento: new Set(), musica: new Set() });
}

function mapearQualidade(q) {
    switch (q) {
        case LivekitClient.ConnectionQuality.Excellent: return 'excelente';
        case LivekitClient.ConnectionQuality.Good: return 'boa';
        case LivekitClient.ConnectionQuality.Poor: return 'ruim';
        default: return 'desconhecida';
    }
}

// ============================================================
// Renderização da lista de canais (sidebar)
// ============================================================
// ---------- Excluir canais (só o dono; some pra todo mundo do servidor) ----------
// Saiu da voz com um chat aberto por trás: volta pra ele (sem recarregar, então o que você estava escrevendo fica).
function mostrarAreaVazia() {
    if (canalTextoAtual) {
        document.getElementById('cabecalho-canal').innerHTML = `<span class="icone-canal">#</span> <span>${escaparHtml(canalTextoAtual.nome)}</span>`;
        document.getElementById('area-vazia').style.display = 'none';
        document.getElementById('area-voz').style.display = 'none';
        document.getElementById('area-texto').style.display = 'flex';
        atualizarCinemaDuplo();
        chatCanal.marcarVisto();
        renderizarListaCanais();
        return;
    }
    document.getElementById('cabecalho-canal').innerHTML = '<span>Selecione um canal na lateral</span>';
    document.getElementById('area-texto').style.display = 'none';
    document.getElementById('area-voz').style.display = 'none';
    document.getElementById('area-vazia').style.display = 'flex';
    atualizarCinemaDuplo();
}

// Layout Cinema: o chat do canal de texto aberto fica ao lado da transmissão (lado a lado).
// Nos outros layouts, voz e texto continuam alternando como sempre.
const layoutCinemaAtivo = () => document.body.classList.contains('layout-cinema');
function atualizarCinemaDuplo() {
    const texto = document.getElementById('area-texto').style.display === 'flex';
    const voz = document.getElementById('area-voz').style.display === 'flex';
    document.body.classList.toggle('cinema-duplo', layoutCinemaAtivo() && texto && voz);
}

async function excluirCanal(canal) {
    if (!servidorAtual.souDono) return;
    const ehVoz = canal.tipo === 'voz';
    const r = await pedirTexto({
        titulo: `Excluir "${canal.nome}"?`,
        dica: 'O canal some pra todo mundo do servidor (quem estiver dentro dele é desconectado).',
        semCampo: true,
        rotuloOk: 'Excluir'
    });
    if (!r) return;

    try {
        await api('DELETE', `/servidores/${servidorAtual.id}/canais/${encodeURIComponent(canal.id)}`);
    } catch (err) {
        return mostrarNotificacao('Não foi possível excluir o canal: ' + err.message);
    }

    // Se você está dentro desse canal, sai (o servidor também desconecta).
    if (ehVoz && canalVozAtual && canalVozAtual.id === canal.id) {
        const olhandoEle = document.getElementById('area-voz').style.display === 'flex';
        await sairCanalVoz();
        if (olhandoEle) mostrarAreaVazia();
    }
    if (!ehVoz && canalTextoAtual && canalTextoAtual.id === canal.id) {
        sairDoTextoAtual();
        if (document.getElementById('area-texto').style.display === 'flex') mostrarAreaVazia();
    }

    await recarregarServidorAtual();
    mostrarNotificacao(`Canal "${canal.nome}" excluído.`, 'info');
}

async function renomearCanal(canal) {
    const r = await pedirTexto({ titulo: 'Renomear canal', valor: canal.nome, max: 30 });
    if (!r || r.texto === canal.nome) return;
    try {
        await api('PATCH', `/servidores/${servidorAtual.id}/canais/${encodeURIComponent(canal.id)}`, { nome: r.texto });
        await recarregarServidorAtual();
    } catch (err) { mostrarNotificacao('Não foi possível renomear: ' + err.message); }
}

async function alternarAprovacaoCanal(canal) {
    try {
        await api('PATCH', `/servidores/${servidorAtual.id}/canais/${encodeURIComponent(canal.id)}`, { aprovacao: !canal.aprovacao });
        await recarregarServidorAtual();
        mostrarNotificacao(canal.aprovacao ? 'Entrada livre nesse canal.' : 'Agora o canal pede sua aprovação pra entrar (vale pra quem entrar daqui pra frente).', 'info');
    } catch (err) { mostrarNotificacao('Não foi possível alterar: ' + err.message); }
}

function adicionarControlesDeCanal(item, canal) {
    if (!servidorAtual.souDono) return; // só o dono mexe nos canais
    const lixo = document.createElement('span');
    lixo.className = 'btn-excluir-canal';
    lixo.title = 'Excluir canal';
    lixo.textContent = '🗑️';
    lixo.addEventListener('click', (e) => { e.stopPropagation(); excluirCanal(canal); });
    item.appendChild(lixo);
    item.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        abrirMenu(e.clientX, e.clientY, () => ({
            cabecalho: canal.nome,
            itens: [
                { id: 'renomear', rotulo: '✏️ Renomear canal', acao: () => renomearCanal(canal) },
                ...(canal.tipo === 'voz' ? [{ id: 'aprovacao', rotulo: canal.aprovacao ? '🔓 Tirar aprovação de entrada' : '🔒 Exigir aprovação pra entrar', acao: () => alternarAprovacaoCanal(canal) }] : []),
                { id: 'excluir', rotulo: '🗑️ Excluir canal', perigo: true, acao: () => excluirCanal(canal) }
            ]
        }));
    });
}

// ---------- Arrastar canais pra mudar a ordem (só o dono, como no Discord) ----------
// Clica e segura num canal, arrasta pra cima ou pra baixo e solta: a linha colorida mostra onde ele vai
// ficar. Canal de texto só muda de lugar entre os de texto, e de voz entre os de voz. A ordem fica salva
// no servidor e aparece pra todo mundo. Só com o mouse (no celular o toque é pra rolar a lista).
let arrastoCanal = null;
let ignorarCliqueCanal = false;
function ativarArrastoDeCanal(item, canal, lista) {
    if (!servidorAtual.souDono) return;
    item.dataset.canalId = canal.id;
    item.classList.add('canal-arrastavel');
    item.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || e.pointerType !== 'mouse' || e.target.closest('.btn-excluir-canal')) return;
        arrastoCanal = { canal, lista, x: e.clientX, y: e.clientY, ativo: false, alvoId: null, depois: false };
    });
}
function limparMarcasDoArrastoDeCanal() {
    document.querySelectorAll('.canal-arrastando, .soltar-acima, .soltar-abaixo').forEach((el) => el.classList.remove('canal-arrastando', 'soltar-acima', 'soltar-abaixo'));
    document.body.classList.remove('arrastando-canal');
}
window.addEventListener('pointermove', (e) => {
    const a = arrastoCanal;
    if (!a) return;
    if ((e.buttons & 1) === 0) { finalizarArrastoDeCanal(false); return; } // soltou o botão fora da janela
    if (!a.ativo) {
        if (Math.abs(e.clientY - a.y) < 6 && Math.abs(e.clientX - a.x) < 6) return; // só um clique, não arrasto
        a.ativo = true;
        document.body.classList.add('arrastando-canal');
    }
    e.preventDefault();
    // A lista pode ter sido redesenhada no meio do arrasto: procura os itens de novo a cada movimento.
    const itens = [...a.lista.querySelectorAll(':scope > .item-canal')];
    if (!itens.length) return;
    limparMarcasDoArrastoDeCanal();
    document.body.classList.add('arrastando-canal');
    const meu = itens.find((it) => it.dataset.canalId === a.canal.id);
    if (meu) meu.classList.add('canal-arrastando');
    let alvo = itens.find((it) => { const r = it.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
    let depois = false;
    if (!alvo) { alvo = itens[itens.length - 1]; depois = true; }
    a.alvoId = alvo.dataset.canalId;
    a.depois = depois;
    if (alvo !== meu) alvo.classList.add(depois ? 'soltar-abaixo' : 'soltar-acima');
});
function finalizarArrastoDeCanal(soltar) {
    const a = arrastoCanal;
    arrastoCanal = null;
    if (!a) return;
    limparMarcasDoArrastoDeCanal();
    if (!a.ativo) return; // foi só um clique: deixa o clique abrir o canal normalmente
    ignorarCliqueCanal = true; // o clique que vem logo depois de soltar não abre o canal
    setTimeout(() => { ignorarCliqueCanal = false; }, 80);
    if (!soltar || !a.alvoId || a.alvoId === a.canal.id) return;
    const mesmos = servidorAtual.canais.filter((c) => c.tipo === a.canal.tipo).map((c) => c.id);
    const sem = mesmos.filter((id) => id !== a.canal.id);
    const posAlvo = sem.indexOf(a.alvoId);
    if (posAlvo < 0) return;
    sem.splice(posAlvo + (a.depois ? 1 : 0), 0, a.canal.id);
    if (sem.join('|') === mesmos.join('|')) return; // soltou no mesmo lugar
    salvarOrdemDosCanais(a.canal.tipo, sem);
}
window.addEventListener('pointerup', () => finalizarArrastoDeCanal(true));
window.addEventListener('pointercancel', () => finalizarArrastoDeCanal(false));
window.addEventListener('blur', () => finalizarArrastoDeCanal(false));
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && arrastoCanal) finalizarArrastoDeCanal(false); }, true);
document.addEventListener('click', (e) => {
    if (ignorarCliqueCanal && e.target.closest && e.target.closest('.item-canal')) { e.stopPropagation(); e.preventDefault(); }
}, true);
async function salvarOrdemDosCanais(tipo, novosDoTipo) {
    const servidorId = servidorAtual.id;
    const antes = servidorAtual.canais.slice();
    const porId = new Map(antes.map((c) => [c.id, c]));
    const textos = tipo === 'texto' ? novosDoTipo : antes.filter((c) => c.tipo === 'texto').map((c) => c.id);
    const vozes = tipo === 'voz' ? novosDoTipo : antes.filter((c) => c.tipo === 'voz').map((c) => c.id);
    const ids = [...textos, ...vozes];
    servidorAtual.canais = ids.map((id) => porId.get(id)); // já mostra na ordem nova
    renderizarListaCanais();
    try {
        await api('PATCH', `/servidores/${servidorId}/ordem-canais`, { ids });
        if (servidorAtual.id === servidorId) await recarregarServidorAtual();
    } catch (err) {
        if (servidorAtual.id === servidorId) { servidorAtual.canais = antes; renderizarListaCanais(); }
        mostrarNotificacao('Não consegui mudar a ordem dos canais: ' + err.message);
    }
}

function renderizarListaCanais() {
    document.getElementById('nome-servidor-cabecalho').textContent = servidorAtual.nome;

    const listaTexto = document.getElementById('lista-canais-texto');
    const listaVoz = document.getElementById('lista-canais-voz');
    listaTexto.innerHTML = '';
    listaVoz.innerHTML = '';

    servidorAtual.canais.filter(c => c.tipo === 'texto').forEach(canal => {
        const item = document.createElement('div');
        const abertoAgora = canalTextoAtual && canalTextoAtual.id === canal.id;
        // Chat aberto, mas escondido atrás da voz: as mensagens novas contam como não lidas.
        const lendoAgora = abertoAgora && chatCanal.ativo() && document.getElementById('area-texto').style.display === 'flex';
        const pendentesLeitura = lendoAgora ? 0 : naoLidas(chaveCanalTexto(servidorAtual.id, canal.id));
        item.className = 'item-canal' + (abertoAgora ? ' ativo' : '') + (pendentesLeitura ? ' nao-lido' : '');
        item.title = canal.nome; // no layout Compacto/Cinema só o ícone aparece
        item.innerHTML = `<span class="icone-canal">#</span><span>${escaparHtml(canal.nome)}</span>${pendentesLeitura ? `<span class="badge-nl">${pendentesLeitura > 99 ? '99+' : pendentesLeitura}</span>` : ''}`;
        item.addEventListener('click', () => entrarCanalTexto(canal));
        adicionarControlesDeCanal(item, canal);
        ativarArrastoDeCanal(item, canal, listaTexto);
        listaTexto.appendChild(item);
    });

    servidorAtual.canais.filter(c => c.tipo === 'voz').forEach(canal => {
        const item = document.createElement('div');
        item.className = 'item-canal' + (canalVozAtual && canalVozAtual.id === canal.id ? ' ativo' : '');
        item.title = canal.nome;
        item.innerHTML = `<span class="icone-canal">🔊</span><span>${escaparHtml(canal.nome)}</span>${canal.aprovacao ? '<span class="cadeado">🔒</span>' : ''}`;
        item.addEventListener('click', () => entrarCanalVoz(canal));
        adicionarControlesDeCanal(item, canal);
        ativarArrastoDeCanal(item, canal, listaVoz);
        listaVoz.appendChild(item);

        // Mostra quem está dentro desse canal de voz, mesmo sem estar
        // olhando pra ele (igual o Discord mostra membros embaixo do canal).
        // Não depende de "roomVoz" já estar conectado — a lista aparece
        // assim que o canal vira o atual, e se preenche quando conectar.
        const sub = document.createElement('div');
        sub.className = 'sub-membros-voz';
        sub.id = 'sub-membros-' + canal.id;
        listaVoz.appendChild(sub);
    });

    // A cada vez que a lista é redesenhada (ela recria os containers do
    // zero), repreenche quem está na voz na hora — sem depender de quem
    // chamou renderizarListaCanais() lembrar de fazer isso depois.
    atualizarSubMembrosVoz();
}

// ---------- Links nas mensagens ----------
// O texto continua sendo inserido como texto puro (nunca como HTML). Só viram link os endereços
// http(s); ao clicar, o app mostra o endereço COMPLETO e pede confirmação antes de abrir o navegador.
const REGEX_LINK = /https?:\/\/[^\s<>"']+/gi;
function preencherTextoComLinks(el, texto) {
    el.textContent = '';
    let ultimo = 0;
    for (const achado of texto.matchAll(REGEX_LINK)) {
        let url = achado[0].replace(/[.,;:!?)\]]+$/, ''); // pontuação do fim da frase não faz parte do link
        let valido = false;
        try { const u = new URL(url); valido = (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password; } catch (e) { /* não é link */ }
        if (!valido) continue;
        if (achado.index > ultimo) el.appendChild(document.createTextNode(texto.slice(ultimo, achado.index)));
        const a = document.createElement('span');
        a.className = 'link-mensagem';
        a.textContent = url;
        a.title = 'Abrir link';
        a.addEventListener('click', () => confirmarAbrirLink(url));
        el.appendChild(a);
        ultimo = achado.index + url.length;
    }
    if (ultimo < texto.length) el.appendChild(document.createTextNode(texto.slice(ultimo)));
}
async function confirmarAbrirLink(url) {
    let destino = url;
    try { destino = new URL(url).href; } catch (e) { return; }
    const r = await pedirTexto({
        titulo: 'Abrir link no navegador?',
        dica: 'Destino: ' + destino + '\n\nSó abra se você confia em quem mandou. O Estrivisor não confere o conteúdo do link.',
        semCampo: true, rotuloOk: 'Abrir',
    });
    if (!r) return;
    try { await window.electronAPI.abrirLink(destino); } catch (e) { mostrarNotificacao('Não consegui abrir o link.'); }
}

// ---------- Caixa de texto própria ----------
// O Electron não tem prompt() (dá erro), então usamos uma janelinha da própria tela.
let resolverModalTexto = null;
let modalSemCampo = false;
let modalMultilinha = false;

// "semCampo" transforma a caixa numa confirmação (sem digitar nada), com o botão "rotuloOk".
function pedirTexto({ titulo, dica = '', valor = '', max = 40, rotuloCheckbox = '', semCampo = false, rotuloOk = 'OK', multilinha = false }) {
    return new Promise((resolve) => {
        if (resolverModalTexto) resolverModalTexto(null); // se já havia uma aberta, cancela
        resolverModalTexto = resolve;
        modalSemCampo = semCampo;
        modalMultilinha = multilinha && !semCampo;
        document.getElementById('modal-texto-ok').textContent = rotuloOk;
        document.getElementById('modal-texto-titulo').textContent = titulo;
        const dicaEl = document.getElementById('modal-texto-dica');
        dicaEl.textContent = dica;
        dicaEl.style.display = dica ? 'block' : 'none';
        const campoUnico = document.getElementById('modal-texto-input');
        const campoArea = document.getElementById('modal-texto-area');
        const input = modalMultilinha ? campoArea : campoUnico;
        campoUnico.style.display = (semCampo || modalMultilinha) ? 'none' : '';
        campoArea.style.display = modalMultilinha ? '' : 'none';
        input.maxLength = max;
        input.value = valor;
        document.getElementById('modal-texto-check-linha').style.display = rotuloCheckbox ? 'flex' : 'none';
        document.getElementById('modal-texto-check-rotulo').textContent = rotuloCheckbox;
        document.getElementById('modal-texto-check').checked = false;
        document.getElementById('modal-texto').style.display = 'flex';
        setTimeout(() => {
            if (semCampo) { document.getElementById('modal-texto-ok').focus(); return; } // Enter confirma
            input.focus(); if (input.select) input.select();
        }, 50);
    });
}

function fecharModalTexto(resultado) {
    document.getElementById('modal-texto').style.display = 'none';
    const resolver = resolverModalTexto;
    resolverModalTexto = null;
    if (resolver) resolver(resultado);
}

function confirmarModalTexto() {
    if (modalSemCampo) return fecharModalTexto({ texto: '', marcado: false });
    let texto;
    if (modalMultilinha) {
        // Mensagem: mantém as quebras de linha, tira só caracteres de controle.
        texto = document.getElementById('modal-texto-area').value
            .replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim();
    } else {
        texto = document.getElementById('modal-texto-input').value
            .replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
    }
    const marcadoVazio = document.getElementById('modal-texto-check-linha').style.display !== 'none' && document.getElementById('modal-texto-check').checked;
    if (!texto && !marcadoVazio) return mostrarNotificacao(modalMultilinha ? 'Escreva alguma coisa.' : 'Digite um nome.');
    fecharModalTexto({ texto, marcado: document.getElementById('modal-texto-check').checked });
}

document.getElementById('modal-texto-ok').addEventListener('click', confirmarModalTexto);
document.getElementById('modal-texto-cancelar').addEventListener('click', () => fecharModalTexto(null));
document.getElementById('modal-texto-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') confirmarModalTexto();
    if (e.key === 'Escape') fecharModalTexto(null);
});
document.getElementById('modal-texto-area').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); confirmarModalTexto(); } // Shift+Enter quebra a linha
    if (e.key === 'Escape') fecharModalTexto(null);
});
document.getElementById('modal-texto').addEventListener('click', (e) => {
    if (e.target === document.getElementById('modal-texto')) fecharModalTexto(null); // clicar fora cancela
});

// ---------- Nome do servidor ----------
function limparNomeServidor(texto) {
    return String(texto || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 32);
}

// Tudo que mostra o nome do servidor é atualizado aqui: cabeçalho, barra "Voz conectada",
// título da janela e o status do Discord ("Online agora" / "Geral, 4 pessoas").
function aplicarNomeServidor() {
    document.title = `${servidorAtual.nome} — Estrivisor`;
    document.getElementById('nome-servidor-cabecalho').textContent = servidorAtual.nome;
    atualizarStatusVozPersistente();
    atualizarPresencaDiscord();
}

// ---------- Criar canais (só o dono) ----------
// O servidor guarda os canais; todo mundo do servidor vê o canal novo na hora (via ping).
async function criarCanal(tipo) {
    if (!servidorAtual.souDono) return;
    const ehVoz = tipo === 'voz';
    const r = await pedirTexto({
        titulo: ehVoz ? 'Novo canal de voz' : 'Novo canal de texto',
        dica: 'O canal aparece pra todo mundo do servidor.',
        max: 30,
        rotuloCheckbox: ehVoz ? 'Exigir minha aprovação pra entrar (você é o anfitrião)' : ''
    });
    if (!r) return;
    try {
        await api('POST', `/servidores/${servidorAtual.id}/canais`, { tipo, nome: r.texto, aprovacao: ehVoz && r.marcado });
        await recarregarServidorAtual();
    } catch (err) {
        mostrarNotificacao(err.message);
    }
}
document.getElementById('btn-add-texto').addEventListener('click', () => criarCanal('texto'));
document.getElementById('btn-add-voz').addEventListener('click', () => criarCanal('voz'));

// ============================================================
// Canal de TEXTO — mensagens salvas no servidor
// ============================================================
// O histórico fica guardado no servidor do Estrivisor (no seu notebook), então aparece ao
// abrir o canal, chega mesmo com outro canal aberto (contador de não lidas) e não usa o LiveKit.
// O app pergunta "o que veio depois da mensagem N?" a cada ~1,5 s enquanto o canal está aberto.
const CHAVE_LIDAS = 'estrivisor_lidas';
let lidasMapa = {};
try { lidasMapa = JSON.parse(localStorage.getItem(CHAVE_LIDAS) || '{}') || {}; } catch (e) { lidasMapa = {}; }
let ultimasConhecidas = {}; // chave da conversa -> número da última mensagem (vem dos pings)
let assinaturaBadges = '';

const chaveCanalTexto = (servidorId, canalId) => `c:${servidorId}:${canalId}`;
const chaveDmLocal = (usuario) => `d:${usuario}`;
function salvarLidas() { try { localStorage.setItem(CHAVE_LIDAS, JSON.stringify(lidasMapa)); } catch (e) {} }
function marcarLida(chave, seq) {
    if (!(seq > (lidasMapa[chave] || 0))) return;
    lidasMapa[chave] = seq;
    salvarLidas();
    atualizarBadges();
}
// Guarda os "últimos números" que o servidor informou. Na primeira vez que vê uma conversa,
// considera tudo como lido (senão o histórico antigo viraria uma enxurrada de não lidas).
const lidaAlta = {}; // conversa -> quantas respostas seguidas com o "lido" acima da última
function registrarUltimas(mapa) {
    let mudouLidas = false;
    Object.keys(mapa || {}).forEach((chave) => {
        const v = Number(mapa[chave]) || 0;
        // Chegou mensagem nova numa conversa que você não está lendo agora: toca o som.
        if (ultimasConhecidas[chave] !== undefined && v > ultimasConhecidas[chave] && v > (lidasMapa[chave] || 0)) somDeMensagem(chave, v);
        ultimasConhecidas[chave] = v;
        // "Lido" maior que a última mensagem não existe (canal apagado e recriado, ou a falha antiga do chat): sem baixar, ele nunca mais avisava.
        // (Três respostas seguidas: uma só pode ser um aviso atrasado, de antes da mensagem que você acabou de mandar.)
        lidaAlta[chave] = lidasMapa[chave] > v ? (lidaAlta[chave] || 0) + 1 : 0;
        if (lidasMapa[chave] === undefined || lidaAlta[chave] >= 3) { lidasMapa[chave] = v; lidaAlta[chave] = 0; mudouLidas = true; }
    });
    if (mudouLidas) salvarLidas();
}
const naoLidas = (chave) => Math.max(0, (ultimasConhecidas[chave] || 0) - (lidasMapa[chave] || 0));
function naoLidasDoServidor(servidor) {
    return (servidor.canais || []).filter((c) => c.tipo === 'texto').reduce((t, c) => t + naoLidas(chaveCanalTexto(servidor.id, c.id)), 0);
}
function totalDmNaoLidas() {
    return (amigosEstado.amigos || []).reduce((t, a) => t + naoLidas(chaveDmLocal(a.usuario)), 0);
}
// Redesenha as listas só quando algum contador mudou (os pings chegam a cada 10 s).
function atualizarBadges() {
    const partes = meusServidores.map((s) => s.id + ':' + naoLidasDoServidor(s) + ':' +
        (s.canais || []).filter((c) => c.tipo === 'texto').map((c) => naoLidas(chaveCanalTexto(s.id, c.id))).join(','));
    const assinatura = partes.join('|') + '#' + totalDmNaoLidas() + '#' + (amigosEstado.recebidos || []).length;
    if (assinatura === assinaturaBadges) return;
    assinaturaBadges = assinatura;
    renderizarListaCanais();
    renderizarBarraServidores();
    if (amigosAbertos()) renderizarAmigos();
}

// ---------- Reações e prévia de links no chat ----------
// O nome de alguém pelo id: membros do servidor aberto, quem está online ou os amigos (nas mensagens diretas).
function nomeConhecido(usuario) {
    const u = String(usuario);
    const m = (servidorAtual.membros || []).find((x) => String(x.usuario) === u) || presencaParticipantes.get(u) || (amigosEstado.amigos || []).find((x) => String(x.usuario) === u);
    return m && m.nome ? m.nome : '';
}
// O X de fechar, igual em todos os painéis.
function botaoX(aoFechar) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'x-fechar'; b.textContent = '✕'; b.title = 'Fechar (Esc)'; b.setAttribute('aria-label', 'Fechar');
    b.addEventListener('click', (e) => { e.stopPropagation(); aoFechar(); }); return b;
}
// Janelas que só tinham o botão de fechar lá embaixo: ganham o X no canto, que faz a mesma coisa que ele.
[['tela-novidades', 'novidades-fechar'], ['tela-perfil', 'perfil-fechar'], ['tela-adm-detalhe', 'adm-detalhe-fechar'], ['tela-resumo', 'resumo-fechar'], ['modal-ajustes', 'ajustes-fechar'],
    ['modal-chave', 'chave-cancelar'], ['modal-denuncia', 'denuncia-cancelar'], ['modal-texto', 'modal-texto-cancelar']].forEach(([janela, botao]) => {
    const cartao = document.querySelector(`#${janela} .cartao-login`); if (!cartao) return;
    const c = getComputedStyle(cartao); const px = (v) => parseFloat(v) || 0;
    const canto = document.createElement('div'); canto.className = 'x-canto'; canto.appendChild(botaoX(() => document.getElementById(botao).click()));
    canto.style.top = `${6 - px(c.paddingTop)}px`; // ao rolar, continua no mesmo lugar (o navegador conta a partir da margem de dentro)
    canto.style.margin = `${6 - px(c.paddingTop)}px ${6 - px(c.paddingRight)}px ${px(c.paddingTop) - 6 - px(c.rowGap)}px 0`; // no canto, sem empurrar o resto
    cartao.prepend(canto);
});
let seletorReacaoAberto = null;
function fecharSeletorReacao() {
    if (seletorReacaoAberto) { seletorReacaoAberto.remove(); seletorReacaoAberto = null; }
}
function abrirSeletorReacao(botao, aoEscolher) {
    fecharSeletorReacao();
    const caixa = document.createElement('div');
    caixa.className = 'seletor-reacao';
    window.Social.EMOJIS_REACAO.forEach((emoji) => {
        const b = document.createElement('button');
        b.textContent = emoji;
        b.addEventListener('click', () => { fecharSeletorReacao(); aoEscolher(emoji); });
        caixa.appendChild(b);
    });
    // Os seus emotes de medalha, embaixo dos emojis de sempre.
    const meus = minhasMedalhas ? minhasMedalhas.emotes.filter((e) => e.nivel > 0) : [];
    meus.forEach((e, i) => {
        const b = document.createElement('button'); b.className = 'com-emote' + (i === 0 ? ' primeiro' : ''); b.title = e.titulo; if (e.nivel >= 2) b.classList.add('vivo'); b.appendChild(elementoEmote(e.id, 24));
        b.addEventListener('click', () => { fecharSeletorReacao(); aoEscolher(window.Medalhas.codigoEmote(e.id)); });
        caixa.appendChild(b);
    });
    { const x = botaoX(fecharSeletorReacao); x.style.gridColumn = '6'; x.style.justifySelf = 'center'; caixa.appendChild(x); }
    document.body.appendChild(caixa);
    const r = botao.getBoundingClientRect();
    const larg = caixa.offsetWidth, alt = caixa.offsetHeight;
    caixa.style.left = Math.max(8, Math.min(window.innerWidth - larg - 8, r.right - larg)) + 'px';
    caixa.style.top = (r.bottom + alt + 8 > window.innerHeight ? Math.max(8, r.top - alt - 4) : r.bottom + 4) + 'px';
    seletorReacaoAberto = caixa;
}
document.addEventListener('click', (e) => { if (seletorReacaoAberto && !seletorReacaoAberto.contains(e.target)) fecharSeletorReacao(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharSeletorReacao(); });
// ---- Emojis do campo de mensagem ----
const CHAVE_EMOJIS = 'estrivisor_emojis_recentes';
const emojisRecentes = (novo) => {
    let l = []; try { l = JSON.parse(localStorage.getItem(CHAVE_EMOJIS) || '[]'); } catch (e) { /* começa vazio */ }
    l = window.Emojis.recentes(l, novo);
    if (novo) { try { localStorage.setItem(CHAVE_EMOJIS, JSON.stringify(l)); } catch (e) { /* só não lembra */ } }
    return l;
};
function abrirEmojis(botao, { aoEscolher, aoMandarEmote }) {
    if (seletorReacaoAberto && seletorReacaoAberto.dataset.emojis) return fecharSeletorReacao(); // clicou de novo: fecha
    fecharSeletorReacao();
    const caixa = elemento('div', 'emojis'); caixa.dataset.emojis = '1'; caixa.setAttribute('role', 'dialog'); caixa.setAttribute('aria-label', 'Emojis');
    const busca = document.createElement('input'); busca.type = 'text'; busca.placeholder = 'Buscar: fogo, risada, natal'; busca.maxLength = 30; busca.setAttribute('aria-label', 'Buscar emoji');
    const lista = elemento('div', 'emojis-lista'); const abas = elemento('div', 'emojis-abas');
    const botaoDe = (x) => { const b = elemento('button', '', x.e); b.type = 'button'; b.title = (x.n || '').split(' ')[0] || ''; b.addEventListener('click', () => { emojisRecentes(x.e); aoEscolher(x.e); }); return b; };
    const grupo = (id, titulo, itens) => { if (!itens.length) return; const t = elemento('div', 'emojis-titulo', titulo); t.dataset.grupo = id; const g = elemento('div', 'emojis-grade'); g.append(...itens); lista.append(t, g); };
    const pintar = () => {
        lista.replaceChildren(); lista.scrollTop = 0;
        const q = busca.value.trim();
        if (q) { const r = window.Emojis.buscar(q); if (r.length) grupo('busca', 'Resultado', r.map(botaoDe)); else lista.appendChild(elemento('div', 'emojis-vazio', 'Nada com esse nome.')); return; }
        grupo('emotes', 'Emotes do Estrivisor', emotesDoChat().map((e) => {
            const b = elemento('button', 'com-emote'); b.type = 'button'; b.title = `${e.titulo} (manda na hora, grande)`; b.appendChild(elementoEmote(e.id, 34));
            b.addEventListener('click', () => { fecharSeletorReacao(); aoMandarEmote(window.Medalhas.codigoEmote(e.id)); }); return b;
        }));
        const nomes = new Map(window.Emojis.TODOS.map((x) => [x.e, x.n]));
        grupo('recentes', 'Usados por último', emojisRecentes().map((e) => botaoDe({ e, n: nomes.get(e) })));
        window.Emojis.GRUPOS.forEach((g) => grupo(g.id, g.titulo, g.lista.map(botaoDe)));
    };
    window.Emojis.GRUPOS.forEach((g) => { const b = elemento('button', '', g.i); b.type = 'button'; b.title = g.titulo; b.addEventListener('click', () => { if (busca.value) { busca.value = ''; pintar(); } const t = lista.querySelector(`[data-grupo="${g.id}"]`); if (t) lista.scrollTop = t.offsetTop - lista.offsetTop; }); abas.appendChild(b); });
    busca.addEventListener('input', pintar);
    busca.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); const b = lista.querySelector('.emojis-grade button'); if (b && busca.value.trim()) { b.click(); busca.value = ''; pintar(); } } });
    const topo = elemento('div', 'emojis-topo'); topo.append(busca, botaoX(fecharSeletorReacao));
    pintar(); caixa.append(topo, lista, abas); document.body.appendChild(caixa);
    const r = botao.getBoundingClientRect();
    caixa.style.left = Math.max(8, Math.min(window.innerWidth - caixa.offsetWidth - 8, r.right - caixa.offsetWidth)) + 'px';
    caixa.style.top = Math.max(8, r.top - caixa.offsetHeight - 8) + 'px';
    seletorReacaoAberto = caixa;
    if (!document.body.classList.contains('celular')) busca.focus(); // no celular, abriria o teclado por cima
}

const CHAVE_PREVIA_LINKS = 'estrivisor_previa_links';
function previaLinksLigada() {
    try { return localStorage.getItem(CHAVE_PREVIA_LINKS) !== '0'; } catch (e) { return true; }
}
const cachePrevias = new Map(); // url -> Promise da prévia (ou null)
function buscarPrevia(url) {
    if (cachePrevias.has(url)) return cachePrevias.get(url);
    if (cachePrevias.size >= 150) cachePrevias.delete(cachePrevias.keys().next().value);
    const p = api('POST', '/previa', { url })
        .then((d) => window.Social.previaValida(d && d.previa))
        .catch(() => { cachePrevias.delete(url); return null; }); // sem internet/erro: tenta de novo da próxima vez
    cachePrevias.set(url, p);
    return p;
}
// A prévia chega depois da mensagem: "aoEntrar" deixa o chat acompanhar o espaço que ela ocupa.
function anexarPreviaDoLink(corpoEl, texto, aoEntrar = (fn) => fn()) {
    if (!previaLinksLigada()) return;
    const url = window.Social.primeiroLink(texto);
    if (!url) return;
    buscarPrevia(url).then((previa) => {
        if (!previa || !corpoEl.isConnected) return;
        const card = document.createElement('div');
        card.className = 'previa-link';
        card.title = 'Abrir link';
        const site = document.createElement('div'); site.className = 'previa-site'; site.textContent = previa.site || previa.dominio;
        card.appendChild(site);
        if (previa.titulo) { const t = document.createElement('div'); t.className = 'previa-titulo'; t.textContent = previa.titulo; card.appendChild(t); }
        if (previa.descricao) { const d = document.createElement('div'); d.className = 'previa-desc'; d.textContent = previa.descricao; card.appendChild(d); }
        card.addEventListener('click', () => confirmarAbrirLink(url));
        const barra = corpoEl.querySelector('.reacoes-mensagem');
        aoEntrar(() => corpoEl.insertBefore(card, barra || null));
    });
}
{
    const caixa = document.getElementById('check-previa-links');
    caixa.checked = previaLinksLigada();
    caixa.addEventListener('change', () => { try { localStorage.setItem(CHAVE_PREVIA_LINKS, caixa.checked ? '1' : '0'); } catch (e) { /* vale só até fechar */ } });
}

// ---------- Imagens, GIFs e prints no chat ----------
// Guardadas no servidor (como os sons). Aqui: preparar o arquivo antes de enviar, baixar/mostrar na mensagem e ampliar.
const cacheImagens = new Map(); // chave -> { p: Promise<entrada>, e: entrada|null }
let bytesNoCacheImagens = 0;
const LIMITE_CACHE_IMAGENS = 80 * 1024 * 1024;
function carregarImagemDoChat(caminho, seq) {
    const chave = caminho + '#' + seq;
    const guardada = cacheImagens.get(chave);
    if (guardada) return guardada.p;
    const reg = { p: null, e: null };
    reg.p = api('GET', `${caminho}/${seq}/imagem`).then((d) => {
        if (!d || typeof d.dados !== 'string' || !window.Imagens.TIPOS.includes(d.tipo)) throw new Error('Imagem inválida.');
        const bin = atob(d.dados);
        const u8 = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        if (window.Imagens.tipoPorBytes(u8) !== d.tipo) throw new Error('Imagem inválida.');
        const blob = new Blob([u8], { type: d.tipo });
        reg.e = { url: URL.createObjectURL(blob), blob, tipo: d.tipo, bytes: u8.length, compactada: d.compactada === true };
        bytesNoCacheImagens += u8.length;
        for (const [k, v] of cacheImagens) { // tira as mais antigas se passar do limite
            if (bytesNoCacheImagens <= LIMITE_CACHE_IMAGENS || k === chave) break;
            if (v.e) { URL.revokeObjectURL(v.e.url); bytesNoCacheImagens -= v.e.bytes; cacheImagens.delete(k); }
        }
        return reg.e;
    }).catch((err) => { cacheImagens.delete(chave); throw err; });
    cacheImagens.set(chave, reg);
    return reg.p;
}
function blobParaBase64(blob) {
    return new Promise((ok, falha) => {
        const l = new FileReader();
        l.onload = () => ok(String(l.result).split(',')[1] || '');
        l.onerror = () => falha(new Error('Não consegui ler a imagem.'));
        l.readAsDataURL(blob);
    });
}
async function blobParaPng(blob) {
    const bmp = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    c.getContext('2d').drawImage(bmp, 0, 0);
    if (bmp.close) bmp.close();
    return new Promise((ok, falha) => c.toBlob((b) => (b ? ok(b) : falha(new Error('Não consegui converter a imagem.'))), 'image/png'));
}
// Confere o arquivo escolhido/colado/arrastado e deixa pronto pra enviar: formato pelos bytes, e reduz se for enorme.
async function prepararImagemParaEnvio(arquivo) {
    const I = window.Imagens;
    if (!arquivo || !arquivo.size) throw new Error('Não consegui ler essa imagem.');
    if (arquivo.size > 40 * 1024 * 1024) throw new Error('Imagem grande demais (máximo 6 MB depois de reduzir).');
    const tipo = I.tipoPorBytes(new Uint8Array(await arquivo.slice(0, 32).arrayBuffer()));
    if (!tipo) throw new Error('Formato não aceito. Use PNG, JPG, GIF ou WEBP.');
    let bmp;
    try { bmp = await createImageBitmap(arquivo); } catch (e) { throw new Error('Não consegui ler essa imagem.'); }
    let blob = arquivo, tipoFinal = tipo, w = bmp.width, h = bmp.height;
    if (I.deveReencodar({ tipo, bytes: arquivo.size, w, h })) {
        for (const [lado, q] of [[I.LADO_MAXIMO, 0.9], [I.LADO_MAXIMO, 0.78], [1280, 0.7]]) {
            const d = I.dimensoesAlvo(w, h, lado);
            const c = document.createElement('canvas');
            c.width = d.w; c.height = d.h;
            c.getContext('2d').drawImage(bmp, 0, 0, d.w, d.h);
            const novo = await new Promise((ok) => c.toBlob(ok, 'image/webp', q));
            if (novo && novo.type === 'image/webp' && novo.size <= I.MAX_BYTES) {
                if (novo.size < arquivo.size || arquivo.size > I.MAX_BYTES) { blob = novo; tipoFinal = 'image/webp'; w = d.w; h = d.h; }
                break;
            }
        }
    }
    // Versão compacta (alguns KB): o servidor guarda junto e, quando o espaço dele acaba, fica só com ela
    // nas imagens mais antigas. Assim nenhuma imagem some. (De GIF vai o primeiro quadro.)
    let mini = null;
    if (blob.size > 150 * 1024) {
        for (const [lado, q] of [[1024, 0.72], [800, 0.6], [640, 0.5]]) {
            const d = I.dimensoesAlvo(bmp.width, bmp.height, lado);
            const c = document.createElement('canvas');
            c.width = d.w; c.height = d.h;
            c.getContext('2d').drawImage(bmp, 0, 0, d.w, d.h);
            const novo = await new Promise((ok) => c.toBlob(ok, 'image/webp', q));
            if (novo && novo.type === 'image/webp' && novo.size <= 300 * 1024 && novo.size < blob.size * 0.8) { mini = novo; break; }
        }
    }
    if (bmp.close) bmp.close();
    if (blob.size > I.MAX_BYTES) throw new Error('Imagem grande demais (máximo 6 MB).');
    return { blob, mini, tipo: tipoFinal, w, h, nome: arquivo.name || '' };
}

let imagemAmpliada = null;
let zoomImagem = { z: 1, x: 0, y: 0 };
function abrirImagemAmpliada(entrada) {
    imagemAmpliada = entrada;
    document.getElementById('lightbox-img').src = entrada.url;
    document.getElementById('lightbox-nota').textContent = entrada.compactada ? 'Versão reduzida: a original é antiga e foi compactada para economizar espaço no servidor.' : '';
    document.getElementById('lightbox-imagem').classList.add('aberto');
    mudarZoom({ z: 1, x: 0, y: 0 });
}
function fecharImagemAmpliada() {
    imagemAmpliada = null;
    document.getElementById('lightbox-imagem').classList.remove('aberto');
    document.getElementById('lightbox-img').removeAttribute('src');
}
// ---- Zoom: roda do mouse, clique, arrastar, botões, teclas + - 0 e pinça no celular ----
const palcoImagem = document.getElementById('lightbox-palco'); const imgAmpliada = document.getElementById('lightbox-img');
const medidasZoom = () => ({ largura: imgAmpliada.offsetWidth, altura: imgAmpliada.offsetHeight, telaL: palcoImagem.clientWidth, telaA: palcoImagem.clientHeight });
function mudarZoom(novo) {
    zoomImagem = window.Imagens.prenderZoom(novo, medidasZoom());
    const { z, x, y } = zoomImagem;
    imgAmpliada.style.transform = z === 1 ? '' : `translate(${x}px, ${y}px) scale(${z})`;
    palcoImagem.classList.toggle('com-zoom', z > 1);
    const real = imgAmpliada.naturalWidth ? Math.round(imgAmpliada.offsetWidth * z / imgAmpliada.naturalWidth * 100) : 100;
    document.getElementById('lightbox-quanto').textContent = real + '%';
    document.getElementById('lightbox-menos').disabled = z <= 1; document.getElementById('lightbox-mais').disabled = z >= window.Imagens.ZOOM_MAX;
}
const doCentro = (cx, cy) => { const r = palcoImagem.getBoundingClientRect(); return [cx - r.left - r.width / 2, cy - r.top - r.height / 2]; };
const aproximar = (fator, px = 0, py = 0) => mudarZoom(window.Imagens.darZoom(zoomImagem, fator, px, py, medidasZoom()));
imgAmpliada.addEventListener('load', () => mudarZoom({ z: 1, x: 0, y: 0 }));
window.addEventListener('resize', () => { if (imagemAmpliada) mudarZoom(zoomImagem); });
palcoImagem.addEventListener('wheel', (e) => { e.preventDefault(); aproximar(Math.exp(-Math.max(-120, Math.min(120, e.deltaY * (e.deltaMode ? 30 : 1))) * 0.002), ...doCentro(e.clientX, e.clientY)); }, { passive: false });
{
    const dedos = new Map(); let andou = false; let pinca = 0;
    palcoImagem.addEventListener('pointerdown', (e) => {
        if (e.button) return;
        if (!dedos.size) andou = false;
        dedos.set(e.pointerId, { x: e.clientX, y: e.clientY, ix: e.clientX, iy: e.clientY, naImagem: e.target === imgAmpliada });
        try { palcoImagem.setPointerCapture(e.pointerId); } catch (err) { /* o ponteiro já soltou */ }
        pinca = 0; if (dedos.size > 1) andou = true;
    });
    palcoImagem.addEventListener('pointermove', (e) => {
        const d = dedos.get(e.pointerId); if (!d) return;
        const dx = e.clientX - d.x; const dy = e.clientY - d.y; d.x = e.clientX; d.y = e.clientY;
        if (Math.hypot(d.x - d.ix, d.y - d.iy) > 5) andou = true;
        if (dedos.size === 1) { if (andou && zoomImagem.z > 1) mudarZoom({ z: zoomImagem.z, x: zoomImagem.x + dx, y: zoomImagem.y + dy }); return; }
        const [a, b] = [...dedos.values()]; const agora = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinca > 0) aproximar(agora / pinca, ...doCentro((a.x + b.x) / 2, (a.y + b.y) / 2));
        pinca = agora;
    });
    const soltar = (e) => {
        const d = dedos.get(e.pointerId); if (!d) return;
        dedos.delete(e.pointerId); pinca = 0;
        if (e.type !== 'pointerup' || andou || dedos.size) return;
        if (!d.naImagem) return fecharImagemAmpliada(); // clicou fora da imagem
        if (zoomImagem.z > 1) mudarZoom({ z: 1, x: 0, y: 0 }); else aproximar(Math.max(2, Math.min(4, imgAmpliada.naturalWidth / (imgAmpliada.offsetWidth || 1))), ...doCentro(e.clientX, e.clientY));
    };
    palcoImagem.addEventListener('pointerup', soltar); palcoImagem.addEventListener('pointercancel', soltar);
}
document.getElementById('lightbox-mais').addEventListener('click', () => aproximar(1.5));
document.getElementById('lightbox-menos').addEventListener('click', () => aproximar(1 / 1.5));
document.getElementById('lightbox-quanto').addEventListener('click', () => mudarZoom({ z: 1, x: 0, y: 0 }));
document.getElementById('lightbox-fechar').addEventListener('click', fecharImagemAmpliada);
document.getElementById('lightbox-imagem').addEventListener('click', (e) => { if (e.target.id === 'lightbox-imagem') fecharImagemAmpliada(); }); // a borda em volta
document.addEventListener('keydown', (e) => {
    if (!imagemAmpliada) return;
    if (e.key === 'Escape') { e.stopPropagation(); fecharImagemAmpliada(); }
    else if (e.ctrlKey || e.altKey || e.metaKey) { /* atalhos do app */ }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); aproximar(1.5); } else if (e.key === '-') { e.preventDefault(); aproximar(1 / 1.5); } else if (e.key === '0') { e.preventDefault(); mudarZoom({ z: 1, x: 0, y: 0 }); }
}, true);
document.getElementById('lightbox-copiar').addEventListener('click', async () => {
    if (!imagemAmpliada) return;
    try {
        const png = await blobParaPng(imagemAmpliada.blob);
        const r = await window.electronAPI.copiarImagem({ tipo: 'image/png', base64: await blobParaBase64(png) });
        mostrarNotificacao(r && r.ok ? 'Imagem copiada!' : 'Não consegui copiar a imagem.', r && r.ok ? 'info' : undefined);
    } catch (err) { mostrarNotificacao('Não consegui copiar a imagem.'); }
});
document.getElementById('lightbox-salvar').addEventListener('click', async () => {
    if (!imagemAmpliada) return;
    try {
        const r = await window.electronAPI.salvarImagem({ tipo: imagemAmpliada.tipo, base64: await blobParaBase64(imagemAmpliada.blob) });
        if (r && r.ok) mostrarNotificacao('Imagem salva!', 'info');
        else if (r && !r.cancelado) mostrarNotificacao(r.erro || 'Não consegui salvar a imagem.');
    } catch (err) { mostrarNotificacao('Não consegui salvar a imagem.'); }
});
// Põe a imagem da mensagem dentro de "corpoEl" (antes das prévias/reações). O espaço é reservado pelo tamanho que o servidor guardou.
function anexarImagemDaMensagem(corpoEl, m, caminho) {
    const ancora = corpoEl.querySelector('.reacoes-mensagem') || null;
    if (m.imagemRemovida && !m.imagem) {
        const aviso = document.createElement('div');
        aviso.className = 'imagem-removida';
        aviso.textContent = '🖼️ Imagem antiga removida do servidor.';
        corpoEl.insertBefore(aviso, ancora);
        return;
    }
    const info = window.Imagens.imagemRecebida(m.imagem);
    if (!info) return;
    const caixa = window.Imagens.caixaDeExibicao(info.w, info.h) || { w: 280, h: 180 };
    const box = document.createElement('div');
    box.className = 'imagem-mensagem';
    box.style.width = caixa.w + 'px';
    box.style.height = caixa.h + 'px';
    const estado = document.createElement('div');
    estado.className = 'imagem-estado';
    estado.textContent = '🖼️ Carregando imagem...';
    box.appendChild(estado);
    corpoEl.insertBefore(box, ancora);
    const mostrar = (entrada) => {
        const img = document.createElement('img');
        img.alt = 'Imagem enviada por ' + String(m.nome || '').slice(0, 40);
        img.draggable = false;
        img.src = entrada.url;
        box.replaceChildren(img);
        box.onclick = () => abrirImagemAmpliada(entrada);
    };
    const pronta = cacheImagens.get(caminho + '#' + m.seq);
    if (pronta && pronta.e) { mostrar(pronta.e); return; } // já baixada: sem piscar ao redesenhar
    const carregar = () => {
        box.classList.remove('erro'); estado.textContent = '🖼️ Carregando imagem...';
        carregarImagemDoChat(caminho, m.seq).then(mostrar).catch(() => { box.classList.add('erro'); estado.textContent = '🖼️ Não consegui carregar a imagem. Clique pra tentar de novo.'; box.onclick = carregar; });
    };
    carregar();
}

// ---------- Controlador de chat (serve pros canais e pras mensagens diretas) ----------
function criarChat({ container, input, aoSemAcesso }) {
    let cfg = null;              // { caminho, chaveLida, podeModerar }
    let msgs = [];
    let temMais = false;
    let ativo = false, carregou = false, enviando = false, carregandoAntigas = false;
    let token = 0, timer = null, ciclos = 0;
    // Último número que o SERVIDOR já usou nessa conversa. Pode ser maior que a última mensagem que aparece
    // (mensagem apagada também gasta um número): sem isso, o "(1)" de não lidas nunca sumia.
    let ultimaServidor = 0;
    const anotarUltima = (r) => { if (r && Number.isInteger(r.ultimaSeq) && r.ultimaSeq > ultimaServidor) ultimaServidor = r.ultimaSeq; };

    const maxSeq = () => (msgs.length ? msgs[msgs.length - 1].seq : 0);
    const noFundo = () => container.scrollHeight - container.scrollTop - container.clientHeight < 90;
    const descerAoFim = () => { container.scrollTop = container.scrollHeight; };
    const aVista = () => ativo && !document.hidden && document.hasFocus() && container.offsetParent !== null;
    const marcarVisto = () => { const seq = Math.max(maxSeq(), ultimaServidor); if (cfg && seq > 0 && aVista()) marcarLida(cfg.chaveLida, seq); };

    const mesmoDia = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
    function rotuloDia(ts) {
        const d = new Date(ts), hoje = new Date(), ontem = new Date(Date.now() - 86400000);
        if (d.toDateString() === hoje.toDateString()) return 'Hoje';
        if (d.toDateString() === ontem.toDateString()) return 'Ontem';
        return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
    }

    // "Fulano ganhou tal medalha": uma linha discreta, com o desenho.
    function linhaDeMedalha(el, m, hora) {
        el.className = 'mensagem-chat linha-medalha';
        el.replaceChildren();
        const s = document.createElement('span'); s.className = 'medalha'; s.innerHTML = window.Medalhas.medalha(String(m.medalha.id || ''), m.medalha.nivel, 34) || '🏅';
        const t = document.createElement('span'); t.className = 'texto-medalha'; t.textContent = String(m.texto || '').replace(/^🏅\s*/, '').slice(0, 200);
        const h = document.createElement('span'); h.className = 'hora-mensagem'; h.textContent = hora;
        el.append(s, t, h);
        if (cfg && cfg.podeModerar()) { const b = document.createElement('button'); b.className = 'tirar-medalha'; b.textContent = '✕'; b.title = 'Apagar este aviso'; b.addEventListener('click', () => apagar(m)); el.appendChild(b); }
        return el;
    }

    function elementoMensagem(m, anterior) {
        const agrupada = anterior && anterior.usuario === m.usuario && mesmoDia(anterior.ts, m.ts) && m.ts - anterior.ts < 5 * 60 * 1000;
        const el = document.createElement('div');
        el.className = 'mensagem-chat' + (agrupada ? ' agrupada' : '');
        el.dataset.seq = String(m.seq);
        const hora = new Date(m.ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        const ehEu = m.usuario === obterIdentidadeUsuario();
        el.innerHTML = `
            <div class="avatar-mensagem"></div>
            <div class="corpo-mensagem">
                <div class="cabecalho-mensagem"><span class="autor-mensagem"></span><span class="hora-mensagem">${hora}</span></div>
                <div class="texto-mensagem"></div>
            </div>`;
        if (m.medalha && typeof m.medalha === 'object') return linhaDeMedalha(el, m, hora);
        el.querySelector('.autor-mensagem').textContent = String(m.nome || '?').slice(0, 40) + (ehEu ? ' (você)' : '');
        const textoEl = el.querySelector('.texto-mensagem');
        const emoteSozinho = window.Medalhas.emoteDoCodigo(m.texto);
        if (emoteSozinho) textoEl.replaceChildren(elementoEmote(emoteSozinho, 96));
        else { preencherTextoComLinks(textoEl, String(m.texto || '').slice(0, 2000)); textoEl.classList.toggle('so-emoji', window.Emojis.soEmojis(m.texto)); }
        el.querySelector('.autor-mensagem').after(selosDoNome(m.usuario, 18));
        pintarNome(el.querySelector('.autor-mensagem'), corDoNome(m.usuario));
        if (m.editadoEm) { const ed = document.createElement('span'); ed.className = 'editada'; ed.textContent = '(editada)'; textoEl.appendChild(ed); }
        aplicarAvatar(el.querySelector('.avatar-mensagem'), m.usuario, m.nome || '?', urlAvatarSegura(m.avatar));
        if (!agrupada) aplicarMoldura(el.querySelector('.avatar-mensagem'), molduraDe(m.usuario));
        const corpoEl = el.querySelector('.corpo-mensagem');
        if (!m.texto) textoEl.style.display = 'none';
        if (m.imagem || m.imagemRemovida) anexarImagemDaMensagem(corpoEl, m, cfg && cfg.caminho);
        anexarPreviaDoLink(corpoEl, m.texto, (colocar) => {
            const fundo = noFundo(); const antes = container.scrollHeight; const acima = el.getBoundingClientRect().bottom < container.getBoundingClientRect().top;
            colocar();
            if (fundo) descerAoFim(); else if (acima) container.scrollTop += container.scrollHeight - antes; // quem está lendo não pula de lugar
        });
        const barraReacoes = document.createElement('div');
        barraReacoes.className = 'reacoes-mensagem';
        window.Social.resumoReacoes(m.reacoes, obterIdentidadeUsuario()).forEach((r) => {
            const chip = document.createElement('button');
            chip.className = 'reacao-chip' + (r.minha ? ' minha' : '');
            const quem = window.Social.quemReagiu(r.quem, obterIdentidadeUsuario(), nomeConhecido);
            chip.title = `${quem}\n${r.minha ? 'Clique para tirar a sua' : 'Clique para reagir também'}`;
            chip.setAttribute('aria-label', `${r.qtd} ${r.qtd === 1 ? 'reação' : 'reações'}: ${quem}`);
            chip.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); mostrarNotificacao('Reagiram: ' + quem, 'info'); }); // no celular, segurar o dedo
            chip.innerHTML = '<span class="emo"></span><span class="qtd"></span>';
            const emoteReacao = window.Medalhas.emoteDoCodigo(r.emoji);
            if (emoteReacao) {
                chip.querySelector('.emo').replaceChildren(elementoEmote(emoteReacao, 20));
                // prêmio da prata: o emote aparece se mexendo
                chip.classList.toggle('vivo', (r.quem || []).some((u) => ((visuaisMembros.get(String(u)) || {}).vivos || []).includes(emoteReacao)));
            } else chip.querySelector('.emo').textContent = r.emoji;
            chip.querySelector('.qtd').textContent = String(r.qtd);
            chip.addEventListener('click', () => reagir(m, r.emoji));
            barraReacoes.appendChild(chip);
        });
        corpoEl.appendChild(barraReacoes);

        const podeApagar = ehEu || (cfg && cfg.podeModerar());
        {
            const acoes = document.createElement('div');
            acoes.className = 'acoes-mensagem';
            const bReagir = document.createElement('button'); bReagir.textContent = '😀'; bReagir.title = 'Reagir';
            bReagir.addEventListener('click', (e) => { e.stopPropagation(); abrirSeletorReacao(bReagir, (emoji) => reagir(m, emoji)); });
            acoes.appendChild(bReagir);
            if (m.texto) {
                const bCopiar = document.createElement('button'); bCopiar.textContent = '📋'; bCopiar.title = 'Copiar o texto da mensagem';
                bCopiar.addEventListener('click', () => copiarTexto(m.texto, 'Mensagem copiada!'));
                acoes.appendChild(bCopiar);
            }
            if (!ehEu) {
                const b = document.createElement('button'); b.textContent = '🚩'; b.title = 'Denunciar';
                b.addEventListener('click', () => denunciarMensagem(m, cfg && cfg.caminho));
                acoes.appendChild(b);
            }
            if (ehEu && m.texto) {
                const b = document.createElement('button'); b.textContent = '✏️'; b.title = 'Editar';
                b.addEventListener('click', () => editar(m));
                acoes.appendChild(b);
            }
            if (podeApagar) {
                const b = document.createElement('button'); b.textContent = '🗑️'; b.title = 'Apagar';
                b.addEventListener('click', () => apagar(m));
                acoes.appendChild(b);
            }
            el.appendChild(acoes);
        }
        return el;
    }
    function separadorDia(ts) {
        const d = document.createElement('div');
        d.className = 'separador-dia';
        d.textContent = rotuloDia(ts);
        return d;
    }
    function desenharTudo() {
        container.innerHTML = '';
        if (temMais) { const r = document.createElement('div'); r.className = 'rotulo-sistema'; r.textContent = 'Role pra cima pra ver mensagens mais antigas.'; container.appendChild(r); }
        else if (!msgs.length) { const r = document.createElement('div'); r.className = 'rotulo-sistema'; r.textContent = 'Nenhuma mensagem ainda. Diga oi! 👋'; container.appendChild(r); }
        let ant = null;
        msgs.forEach((m) => {
            if (!ant || !mesmoDia(ant.ts, m.ts)) container.appendChild(separadorDia(m.ts));
            container.appendChild(elementoMensagem(m, ant && mesmoDia(ant.ts, m.ts) ? ant : null));
            ant = m;
        });
    }
    function anexar(novas, propria) {
        const fundo = noFundo();
        let mudou = false;
        novas.forEach((m) => {
            if (m.seq <= maxSeq()) return; // já tinha
            const ant = msgs.length ? msgs[msgs.length - 1] : null;
            if (!msgs.length) container.innerHTML = '';
            if (!ant || !mesmoDia(ant.ts, m.ts)) container.appendChild(separadorDia(m.ts));
            container.appendChild(elementoMensagem(m, ant && mesmoDia(ant.ts, m.ts) ? ant : null));
            msgs.push(m);
            if (m.usuario !== obterIdentidadeUsuario()) { registrarMensagemFlutuante(m); if (cfg) somDeMensagem(cfg.chaveLida, m.seq); }
            mudou = true;
        });
        if (!mudou) return;
        if (propria || fundo) descerAoFim();
        if (propria && cfg) marcarLida(cfg.chaveLida, Math.max(maxSeq(), ultimaServidor)); else marcarVisto();
    }

    async function carregarInicial(meu) {
        const r = await api('GET', `${cfg.caminho}?limite=50`);
        if (meu !== token) return;
        anotarUltima(r);
        msgs = r.mensagens; temMais = r.temMais; carregou = true;
        desenharTudo(); descerAoFim(); marcarVisto();
    }
    async function sincronizar(meu) {
        // De tempos em tempos confere as últimas 50: pega mensagens editadas ou apagadas por outras pessoas.
        const r = await api('GET', `${cfg.caminho}?limite=50`);
        if (meu !== token) return;
        anotarUltima(r);
        const minimo = r.mensagens.length ? r.mensagens[0].seq : r.ultimaSeq + 1;
        const lista = msgs.filter((m) => m.seq < minimo).concat(r.mensagens);
        const assin = (l) => l.map((m) => m.seq + ':' + (m.editadoEm || 0) + ':' + (m.imagemRemovida ? 1 : 0) + ':' + window.Social.assinaturaReacoes(m.reacoes)).join(',');
        if (assin(lista) === assin(msgs)) { marcarVisto(); return; }
        const fundo = noFundo();
        msgs = lista;
        desenharTudo();
        if (fundo) descerAoFim();
        marcarVisto();
    }
    async function ciclo() {
        const meu = token;
        if (!ativo || !cfg) return;
        try {
            if (!carregou) await carregarInicial(meu);
            else {
                const r = await api('GET', `${cfg.caminho}?depois=${maxSeq()}`);
                if (meu !== token) return;
                anotarUltima(r);
                if (r.mensagens.length) anexar(r.mensagens, false);
                else if (naoLidas(cfg.chaveLida) > 0) marcarVisto(); // apagaram a última: zera o contador mesmo assim
                ciclos++;
                if (ciclos % 6 === 0) await sincronizar(meu);
            }
        } catch (err) {
            if (meu === token && (err.status === 403 || err.status === 404) && aoSemAcesso) { aoSemAcesso(err); return; }
            if (meu === token && !carregou) { container.innerHTML = '<div class="rotulo-sistema">Não consegui carregar as mensagens. Tentando de novo...</div>'; }
        }
        if (meu === token && ativo) timer = setTimeout(ciclo, document.hidden ? 8000 : 1500);
    }

    async function carregarAntigas() {
        if (carregandoAntigas || !temMais || !msgs.length) return;
        carregandoAntigas = true;
        const meu = token;
        try {
            const r = await api('GET', `${cfg.caminho}?antes=${msgs[0].seq}&limite=50`);
            if (meu !== token) return;
            const alturaAntes = container.scrollHeight;
            msgs = r.mensagens.concat(msgs); temMais = r.temMais;
            desenharTudo();
            container.scrollTop = container.scrollHeight - alturaAntes;
        } catch (e) { /* tenta de novo na próxima rolagem */ }
        if (meu === token) carregandoAntigas = false;
    }
    container.addEventListener('scroll', () => { if (ativo && container.scrollTop < 60) carregarAntigas(); });

    // ---- Imagem pendente (colada, escolhida ou arrastada), mostrada acima da caixa de texto até enviar ----
    const campoWrap = input.closest('.campo-mensagem-wrap');
    const barraAnexo = campoWrap.querySelector('.anexo-pendente');
    const botaoAnexar = campoWrap.querySelector('.btn-anexar-imagem');
    const areaChat = container.parentElement;
    let anexo = null; // { blob, tipo, w, h, nome, url }
    function limparAnexo() {
        if (anexo) URL.revokeObjectURL(anexo.url);
        anexo = null;
        barraAnexo.hidden = true; barraAnexo.replaceChildren();
    }
    function mostrarAnexo() {
        barraAnexo.replaceChildren();
        const mini = document.createElement('img'); mini.src = anexo.url; mini.alt = 'Imagem pronta pra enviar';
        const info = document.createElement('div'); info.className = 'anexo-info';
        const nome = document.createElement('b'); nome.textContent = anexo.nome ? anexo.nome.slice(0, 60) : 'Imagem colada';
        const det = document.createElement('span'); det.textContent = `${window.Imagens.formatarTamanho(anexo.blob.size)} · ${anexo.w}×${anexo.h} · Enter envia (a legenda é opcional)`;
        info.append(nome, det);
        const x = document.createElement('button'); x.type = 'button'; x.textContent = '✖'; x.title = 'Tirar a imagem';
        x.addEventListener('click', () => { limparAnexo(); input.focus(); });
        barraAnexo.append(mini, info, x);
        barraAnexo.hidden = false;
    }
    async function receberArquivoDeImagem(arquivo) {
        if (!ativo || !cfg) return;
        try {
            const pronto = await prepararImagemParaEnvio(arquivo);
            limparAnexo();
            anexo = { ...pronto, url: URL.createObjectURL(pronto.blob) };
            mostrarAnexo();
            input.focus();
        } catch (err) { mostrarNotificacao(err && err.message ? err.message : 'Não consegui usar essa imagem.'); }
    }
    const entradaArquivo = document.createElement('input');
    entradaArquivo.type = 'file'; entradaArquivo.accept = 'image/png,image/jpeg,image/gif,image/webp'; entradaArquivo.style.display = 'none';
    document.body.appendChild(entradaArquivo);
    botaoAnexar.addEventListener('click', () => entradaArquivo.click());
    entradaArquivo.addEventListener('change', () => { const f = entradaArquivo.files && entradaArquivo.files[0]; entradaArquivo.value = ''; if (f) receberArquivoDeImagem(f); });
    // Ctrl+V: print ou imagem copiada. Se vier texto junto, vale o texto (colagem normal).
    document.addEventListener('paste', (e) => {
        if (!ativo || container.offsetParent === null) return;
        const alvo = e.target;
        if (alvo && alvo !== input && (alvo.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(alvo.tagName))) return; // é pra outro campo
        const item = window.Imagens.escolherImagemColada(e.clipboardData && e.clipboardData.items);
        const arq = item && item.getAsFile();
        if (!arq) return;
        e.preventDefault();
        receberArquivoDeImagem(arq);
    });
    // Arrastar uma imagem pra cima do chat.
    const arrastoTemArquivo = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
    areaChat.addEventListener('dragover', (e) => {
        if (!ativo || !arrastoTemArquivo(e)) return;
        e.preventDefault(); e.stopPropagation();
        document.body.classList.remove('arrastando-arquivo'); // em cima do chat vale o aviso do chat (anexar), não o da chamada
        if (!arrastoDeDentro && !ehArrastoDeLink(e)) areaChat.classList.add('arrastando-imagem');
    });
    areaChat.addEventListener('dragleave', (e) => { if (!areaChat.contains(e.relatedTarget)) areaChat.classList.remove('arrastando-imagem'); });
    areaChat.addEventListener('drop', (e) => {
        if (!ativo || !arrastoTemArquivo(e)) return;
        e.preventDefault(); e.stopPropagation();
        areaChat.classList.remove('arrastando-imagem');
        if (arrastoDeDentro) { arrastoDeDentro = false; return; } // imagem/link arrastado de dentro do próprio app
        const reais = arquivosReaisDoArrasto(e.dataTransfer);
        if (!reais.length) { // era um link: vai pro campo de texto (não envia sozinho)
            const link = linkDoArrasto(e.dataTransfer);
            if (link) { input.value = (input.value ? input.value.replace(/\s*$/, ' ') : '') + link; input.focus(); input.dispatchEvent(new Event('input')); }
            return;
        }
        const f = reais.find((x) => /^image\//.test(x.type)) || reais[0];
        if (f) receberArquivoDeImagem(f);
    });

    async function enviar() {
        if (!ativo || !cfg || enviando) return;
        const escrito = input.value;
        const texto = escrito.trim().slice(0, 2000);
        if (!texto && !anexo) return;
        // Guarda ONDE a mensagem foi escrita: se você trocar de conversa antes de o servidor responder, a resposta
        // não pode mexer na conversa nova (aparecia no canal errado, apagava o rascunho e o canal parava de avisar).
        const meu = token; const caminho = cfg.caminho; const chaveLida = cfg.chaveLida;
        enviando = true;
        try {
            let r;
            if (anexo) {
                const envio = anexo;
                r = await api('POST', caminho.replace(/\/mensagens$/, '/imagens'), {
                    texto, nome: obterNomeUsuario(), dados: await blobParaBase64(envio.blob), largura: envio.w, altura: envio.h,
                    compacta: envio.mini ? await blobParaBase64(envio.mini) : undefined,
                });
                if (meu === token && anexo === envio) limparAnexo();
            } else r = await api('POST', caminho, { texto, nome: obterNomeUsuario() });
            if (meu !== token) { marcarLida(chaveLida, r.mensagem.seq); return; }
            if (input.value === escrito) { input.value = ''; input.style.height = 'auto'; } // o que você digitou enquanto enviava fica
            await mostrarMinha(r.mensagem, meu);
        } catch (err) {
            mostrarNotificacao('A mensagem não foi enviada: ' + (err && err.message ? err.message : 'erro desconhecido'));
        } finally { if (meu === token) enviando = false; }
    }
    // Mostra a minha mensagem. Se o número dela pulou algum, alguém escreveu logo antes: busca primeiro, senão a
    // mensagem do amigo só aparecia segundos depois e sem som.
    async function mostrarMinha(m, meu) {
        if (carregou && m.seq > maxSeq() + 1) {
            try {
                const r = await api('GET', `${cfg.caminho}?depois=${maxSeq()}`);
                if (meu !== token) return;
                anotarUltima(r);
                anexar(r.mensagens.filter((x) => x.seq < m.seq), false);
            } catch (e) { /* aparece na próxima conferência */ }
        }
        if (meu === token) anexar([m], true);
    }
    // Emojis (e os emotes de medalha) ao lado do campo. Emoji entra no texto, onde está o cursor; o emote vai sozinho, grande.
    const botaoEmote = document.createElement('button');
    botaoEmote.type = 'button'; botaoEmote.className = 'btn-anexar-imagem btn-emote'; botaoEmote.textContent = '😀'; botaoEmote.title = 'Emojis e emotes'; botaoEmote.setAttribute('aria-label', 'Emojis e emotes');
    input.after(botaoEmote);
    botaoEmote.addEventListener('click', (ev) => { ev.stopPropagation(); abrirEmojis(botaoEmote, {
        aoEscolher: (emoji) => {
            const a = input.selectionStart; const b = input.selectionEnd;
            if (input.value.length - (b - a) + emoji.length > 2000) return;
            input.setRangeText(emoji, a, b, 'end'); input.dispatchEvent(new Event('input')); input.focus();
        },
        aoMandarEmote: async (codigo) => {
            if (!ativo || !cfg) return;
            const meu = token;
            try { const d = await api('POST', cfg.caminho, { texto: codigo, nome: obterNomeUsuario() }); if (meu === token) await mostrarMinha(d.mensagem, meu); }
            catch (err) { mostrarNotificacao('O emote não foi enviado: ' + err.message); }
        },
    }); });
    const ajustarAltura = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight + 2, 160) + 'px'; }; // + 2 da borda: sem isso sobra uma barra de rolagem
    input.addEventListener('input', ajustarAltura);
    input.addEventListener('keydown', (e) => {
        // Como no Discord: Enter envia, Shift+Enter quebra a linha.
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); enviar(); }
    });

    async function reagir(m, emoji) {
        const meu = token;
        try {
            const d = await api('POST', `${cfg.caminho}/${m.seq}/reacao`, { emoji });
            if (meu !== token) return;
            const i = msgs.findIndex((x) => x.seq === m.seq);
            if (i >= 0) { msgs[i] = d.mensagem; const fundo = noFundo(); desenharTudo(); if (fundo) descerAoFim(); }
        } catch (err) { mostrarNotificacao('Não consegui reagir: ' + err.message); }
    }
    async function editar(m) {
        const meu = token; const caminho = cfg.caminho; // a conversa pode mudar com a janela aberta
        const r = await pedirTexto({ titulo: 'Editar mensagem', dica: 'Enter confirma; Shift+Enter quebra a linha.', valor: m.texto, max: 2000, multilinha: true });
        if (!r || !r.texto.trim() || r.texto === m.texto) return;
        try {
            const d = await api('PATCH', `${caminho}/${m.seq}`, { texto: r.texto });
            if (meu !== token) return;
            const i = msgs.findIndex((x) => x.seq === m.seq);
            if (i >= 0) { msgs[i] = d.mensagem; const fundo = noFundo(); desenharTudo(); if (fundo) descerAoFim(); }
        } catch (err) { mostrarNotificacao('Não consegui editar: ' + err.message); }
    }
    async function apagar(m) {
        const meu = token; const caminho = cfg.caminho;
        const r = await pedirTexto({ titulo: 'Apagar mensagem?', dica: 'Ela some pra todo mundo.', semCampo: true, rotuloOk: 'Apagar' });
        if (!r) return;
        try {
            await api('DELETE', `${caminho}/${m.seq}`);
            if (meu !== token) return;
            msgs = msgs.filter((x) => x.seq !== m.seq);
            const fundo = noFundo(); desenharTudo(); if (fundo) descerAoFim();
        } catch (err) { mostrarNotificacao('Não consegui apagar: ' + err.message); }
    }

    function abrir(novaCfg) {
        fechar();
        cfg = novaCfg; ativo = true; carregou = false; enviando = false; carregandoAntigas = false; msgs = []; temMais = false; ciclos = 0; ultimaServidor = 0;
        token++;
        input.value = ''; limparAnexo();
        container.innerHTML = '<div class="rotulo-sistema">Carregando mensagens...</div>';
        ciclo();
    }
    function fechar() {
        ativo = false; token++;
        if (timer) { clearTimeout(timer); timer = null; }
        limparAnexo();
        cfg = null; msgs = [];
    }
    // Molduras e cores chegaram (ou mudaram) depois das mensagens: desenha de novo no mesmo lugar.
    function redesenhar() { if (!ativo || !carregou || !msgs.length) return; const fundo = noFundo(); const topo = container.scrollTop; desenharTudo(); if (fundo) descerAoFim(); else container.scrollTop = topo; }
    return { abrir, fechar, marcarVisto, redesenhar, ativo: () => ativo };
}

let canalTextoAtual = null;
const chatCanal = criarChat({
    container: document.getElementById('mensagens-chat'),
    input: document.getElementById('input-mensagem'),
    aoSemAcesso: () => { if (servidorAtual.id) perdeuAcesso(servidorAtual.id); }
});

function estadoConectado() {
    return (LivekitClient.ConnectionState && LivekitClient.ConnectionState.Connected) || 'connected';
}

// Último canal de texto aberto em cada servidor (só neste aparelho): o app abre direto nele.
const CHAVE_ULTIMO_TEXTO = 'estrivisor_ultimo_texto';
function lerUltimosTextos() {
    try { const d = JSON.parse(localStorage.getItem(CHAVE_ULTIMO_TEXTO) || '{}'); return d && typeof d === 'object' && !Array.isArray(d) ? d : {}; }
    catch (e) { return {}; }
}
function guardarUltimoTexto(servidorId, canalId) {
    const antes = lerUltimosTextos();
    delete antes[servidorId]; // volta pro fim da fila: os mais antigos saem primeiro
    const d = Object.fromEntries([...Object.entries(antes).slice(-49), [servidorId, canalId]]);
    try { localStorage.setItem(CHAVE_ULTIMO_TEXTO, JSON.stringify(d)); } catch (e) { /* só nesta sessão */ }
}
function canalInicial(canais, ultimoId) {
    const textos = (canais || []).filter((c) => c && c.tipo === 'texto');
    return textos.find((c) => c.id === ultimoId) || textos[0] || null;
}
function abrirCanalInicial() {
    if (canalTextoAtual || ehCelular() || !servidorAtual.id || !obterNomeUsuario()) return; // no celular a lista de canais vem primeiro
    const canal = canalInicial(servidorAtual.canais, lerUltimosTextos()[servidorAtual.id]);
    if (canal) entrarCanalTexto(canal, { semFoco: true });
}

function entrarCanalTexto(canal, { semFoco = false } = {}) {
    if (!obterNomeUsuario()) return mostrarNotificacao('Aguarde o perfil carregar ou defina seu nome primeiro.');
    const servidorId = servidorAtual.id;
    sairDoTextoAtual();
    canalTextoAtual = canal;
    guardarUltimoTexto(servidorId, canal.id);
    document.getElementById('cabecalho-canal').innerHTML = `<span class="icone-canal">#</span> <span>${escaparHtml(canal.nome)}</span>`;
    document.getElementById('area-vazia').style.display = 'none';
    // No Cinema, se você está numa sala de voz, a transmissão continua na tela ao lado do chat.
    document.getElementById('area-voz').style.display = (layoutCinemaAtivo() && canalVozAtual) ? 'flex' : 'none';
    document.getElementById('area-texto').style.display = 'flex';
    atualizarCinemaDuplo();
    document.getElementById('input-mensagem').placeholder = `Enviar mensagem em #${canal.nome}`;
    chatCanal.abrir({
        caminho: `/servidores/${servidorId}/canais/${canal.id}/mensagens`,
        chaveLida: chaveCanalTexto(servidorId, canal.id),
        podeModerar: () => servidorAtual.id === servidorId && servidorAtual.souDono === true
    });
    renderizarListaCanais();
    if (!semFoco) document.getElementById('input-mensagem').focus();
}

// ============================================================
// Canal de VOZ
// ============================================================
let tentativaVoz = 0;       // muda a cada entrada/saída: respostas atrasadas de uma tentativa antiga são ignoradas
let conectandoVoz = false;  // pedindo token, esperando a aprovação do dono ou conectando
let avisoConexaoVoz = '';   // '' | 'conectando' | 'aguardando' | 'reconectando' (aparece no quadro da voz)

// Só conta como "na chamada" depois de conectar de verdade. Antes disso o app não liga
// microfone, não transmite e não diz pros outros que você está no canal.
function vozConectada() {
    return Boolean(roomVoz) && !conectandoVoz;
}

function mostrarAreaVoz(canal) {
    document.getElementById('cabecalho-canal').innerHTML = canal.chamada
        ? `<span class="icone-canal">📞</span> <span>Ligação com ${escaparHtml(canal.chamada.nome)}</span>`
        : `<span class="icone-canal">🔊</span> <span>${escaparHtml(canal.nome)}</span>`;
    renderizarPalcoLigacao();
    document.getElementById('area-vazia').style.display = 'none';
    document.getElementById('area-texto').style.display = (layoutCinemaAtivo() && canalTextoAtual) ? 'flex' : 'none';
    document.getElementById('area-voz').style.display = 'flex';
    atualizarCinemaDuplo();
}

// Explica por que a chamada caiu (quando não foi você que saiu).
function textoDesconexao(motivo) {
    const M = LivekitClient.DisconnectReason || {};
    if (motivo !== undefined && motivo === M.PARTICIPANT_REMOVED) return 'Você foi removido da chamada.';
    if (motivo !== undefined && motivo === M.ROOM_DELETED) return 'Esse canal de voz foi fechado.';
    if (motivo !== undefined && motivo === M.DUPLICATE_IDENTITY) return 'Você entrou nesse canal em outro lugar (outra janela ou outro PC), então esta conexão foi encerrada.';
    if (motivo !== undefined && motivo === M.SERVER_SHUTDOWN) return 'O servidor de voz reiniciou. Entre no canal de novo.';
    return 'Você foi desconectado da chamada (a conexão caiu). Entre no canal de novo.';
}

// Alguém da equipe (ou o dono do servidor) te mandou pra outro canal de voz do mesmo servidor.
async function serMovido(m) {
    if (typeof m.servidorId !== 'string' || typeof m.canalId !== 'string') return;
    if (!canalVozAtual || canalVozAtual.chamada || servidorAtual.id !== m.servidorId) return; // só se ainda estiver na voz desse servidor
    const canal = (servidorAtual.canais || []).find((c) => c.id === m.canalId && c.tipo === 'voz');
    if (!canal || canal.id === canalVozAtual.id) return;
    const por = typeof m.por === 'string' && m.por ? m.por.slice(0, 40) : 'A equipe';
    mostrarNotificacao(`${por} te moveu para o canal "${canal.nome}".`, 'info');
    await entrarCanalVoz(canal, { movido: true });
}

async function entrarCanalVoz(canal, { movido = false } = {}) {
    const usuario = obterNomeUsuario();
    if (!usuario) return mostrarNotificacao('Aguarde o perfil carregar ou defina seu nome primeiro.');

    // Já está nesse canal (conectado ou ainda entrando): só volta a mostrar a área de voz.
    if (canalVozAtual && canalVozAtual.id === canal.id && (roomVoz || conectandoVoz)) {
        mostrarAreaVoz(canal);
        renderizarListaCanais();
        atualizarListaMembros();
        atualizarStatusVozPersistente();
        return;
    }

    await sairCanalVoz(); // sai do canal anterior (ou cancela uma entrada que ainda estava em andamento)

    const minhaTentativa = ++tentativaVoz;
    const precisaAprovacao = !movido && !canal.chamada && canal.aprovacao === true && servidorAtual.souDono !== true;
    conectandoVoz = true;
    avisoConexaoVoz = precisaAprovacao ? 'aguardando' : 'conectando';
    canalVozAtual = canal;
    microfoneAtivo = false; // começa desligado; se a opção "Entrar com o microfone ligado" estiver marcada, liga assim que conectar
    mostrarAreaVoz(canal);
    document.getElementById('fileira-icones-voz').classList.add('visivel');
    renderizarListaCanais();
    renderizarVideo();
    atualizarStatusVozPersistente();
    if (precisaAprovacao) mostrarNotificacao('Pedido enviado. Aguarde o dono do servidor aceitar (pra desistir, clique no 📞).', 'info');

    const nomeSala = canal.chamada ? null : nomeSalaCanal(canal);
    try {
        let token, url;
        if (canal.chamada) {
            // Ligação entre amigos: o token vem da própria ligação (já veio junto ao atender, ou pede agora).
            const t = canal.chamada.tokenPronto || await api('POST', `/chamadas/${encodeURIComponent(canal.chamada.id)}/entrar`, {});
            canal.chamada.tokenPronto = null;
            token = t.token;
            url = (typeof t.url === 'string' && /^wss:\/\//.test(t.url)) ? t.url : await window.electronAPI.obterUrlServidor();
        } else {
            token = await pedirToken(nomeSala);
            url = await window.electronAPI.obterUrlServidor();
        }
        if (minhaTentativa !== tentativaVoz) return; // desistiu ou trocou de canal enquanto esperava

        avisoConexaoVoz = 'conectando';
        atualizarStatusVozPersistente();
        const sala = new LivekitClient.Room({
            // pixelDensity 'screen': pede a transmissão na resolução real da tela (conta o zoom do Windows),
            // então uma tela que você aumenta chega com mais detalhe, e a pequena não gasta à toa.
            // pauseVideoInBackground: false — não pausa as transmissões quando o Windows diz que a janela "sumiu"
            // (acontece ao arrastar pra outro monitor); era uma das causas da imagem congelada.
            adaptiveStream: { pixelDensity: 'screen', pauseVideoInBackground: false }, dynacast: true,
            audioCaptureDefaults: opcoesCapturaMicrofone(),
            publishDefaults: opcoesPublicacaoAudio(),
            audioOutput: prefsAudio.saidaId ? { deviceId: prefsAudio.saidaId } : undefined
        });
        roomVoz = sala;
        registrarEventosDaVoz(sala);
        registrarArquivosNaSala(sala);
        registrarEspectadoresNaSala(sala);
        registrarDesenhoNaSala(sala);
        registrarCinemaNaSala(sala);

        await sala.connect(url, token);
        if (minhaTentativa !== tentativaVoz) { try { sala.disconnect(); } catch (e) {} return; }
        avisarPlataformaVoz(true);

        conectandoVoz = false;
        avisoConexaoVoz = '';
        entradaNaVozEm = Date.now(); // pra não avisar "entrou" de quem já estava na sala
        tocarSomApp('voceEntrou');
        document.getElementById('status-usuario-rodape').style.display = 'block';
        document.getElementById('select-fontes').disabled = false;

        // Primeiro aparece na sala (pra você e pros outros); o resto vem depois, sem segurar a entrada.
        atualizarListaMembros();
        renderizarListaCanais();
        atualizarStatusVozPersistente();
        atualizarBotaoMicrofone();
        broadcastarStatusPresenca();
        // A lista de janelas é só pra transmitir: carrega em segundo plano (e se falhar, a chamada continua).
        listarJanelasDoSistema().catch((e) => console.warn('Não consegui listar as janelas:', e));
        // Entrar com o microfone ligado (padrão). Não liga se você estiver ensurdecido (como no Discord).
        if (prefsAudio.micAoEntrar && !surdoAtivo && !microfoneAtivo) {
            await alternarMicrofone(null);
            if (minhaTentativa !== tentativaVoz) return;
        }

        // O dono do servidor é sempre o anfitrião (modera e, se o canal pedir, aprova quem entra).
        souAnfitriaoVoz = !canal.chamada && servidorAtual.souDono === true; // numa ligação ninguém modera
        if (!canal.chamada && canal.aprovacao && souAnfitriaoVoz) {
            document.getElementById('painel-pendentes-voz').style.display = 'flex';
            iniciarChecagemPendentes(nomeSala);
        }

        mostrarNotificacao(canal.chamada ? `Ligação com ${canal.chamada.nome} conectada.` : `Você entrou no canal de voz "${canal.nome}".`, 'info');
        if (canal.chamada) { canal.chamada.desde = Date.now(); renderizarPalcoLigacao(); }
        if (canal.chamada) {
            // A outra pessoa não entrou (o app dela fechou, a internet caiu...): não fica esperando sozinho pra sempre.
            setTimeout(() => {
                if (canalVozAtual !== canal || !vozConectada() || roomVoz.remoteParticipants.size > 0) return;
                mostrarNotificacao(`${canal.chamada.nome} não entrou na ligação.`, 'info');
                const olhando = document.getElementById('area-voz').style.display === 'flex';
                sairCanalVoz().then(() => { if (olhando) mostrarAreaVazia(); });
            }, 45000);
        }
        broadcastarStatusPresenca();
        atualizarPresencaDiscord();
    } catch (err) {
        if (minhaTentativa !== tentativaVoz) return; // erro de uma tentativa que já foi abandonada
        console.error(err);
        mostrarNotificacao('Erro ao entrar no canal de voz: ' + err.message);
        await sairCanalVoz();
    }
}

// Todos os eventos da chamada. Cada um confere se ainda é a chamada atual (uma sala antiga
// que está terminando de desconectar não pode mexer na tela).
// ---------- Vigia das transmissões congeladas ----------
// Ao mudar a janela de monitor (outra escala, outra placa de vídeo), uma transmissão às vezes parava de mostrar
// imagens novas e ficava congelada até sair e entrar de novo. A cada 2 s o app compara três contadores de cada
// transmissão: quadros que CHEGARAM pela internet, quadros DECODIFICADOS e quadros que apareceram na TELA.
//   - chegando e decodificando, mas a tela parada  -> a imagem travou no vídeo: reconecta o vídeo na tela;
//   - chegando, mas sem decodificar                -> o decodificador travou: pede a transmissão de novo;
//   - nada chegando                                -> é tela parada (nada mudando) ou internet: não mexe.
// Assim uma tela parada de verdade (um documento aberto, por exemplo) nunca é "destravada" à toa.
const vigiaDoVideo = new WeakMap(); // <video> -> estado
function prepararVigiaDoVideo(v) {
    let q = vigiaDoVideo.get(v);
    if (q) return q;
    q = { tela: 0, telaAntes: 0, chegou: -1, decodificou: -1, parado: 0, ultimaAjuda: 0 };
    vigiaDoVideo.set(v, q);
    if (typeof v.requestVideoFrameCallback === 'function') {
        const proximo = () => { q.tela++; if (v.srcObject) v.requestVideoFrameCallback(proximo); };
        v.requestVideoFrameCallback(proximo);
    }
    return q;
}
function transmissoesAssistidas() {
    if (!roomVoz) return [];
    const lista = [];
    roomVoz.remoteParticipants.forEach((p) => p.videoTrackPublications.forEach((pub) => {
        const t = pub.track;
        if (!t || !pub.isSubscribed || pub.isMuted) return;
        (t.attachedElements || []).forEach((el) => {
            // Transmissão que você escondeu, ou fora da tela, não desenha quadros: não é "travada".
            if (el.tagName === 'VIDEO' && el.isConnected && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden') lista.push({ pub, track: t, el });
        });
    }));
    return lista;
}
async function contadoresDaConexao(track) {
    try {
        const rel = typeof track.getRTCStatsReport === 'function' ? await track.getRTCStatsReport()
            : (track.receiver ? await track.receiver.getStats() : null);
        let r = null;
        if (rel) rel.forEach((x) => { if (x.type === 'inbound-rtp' && (x.kind === 'video' || x.mediaType === 'video')) r = x; });
        return r ? { chegou: r.framesReceived || 0, decodificou: r.framesDecoded || 0 } : null;
    } catch (e) { return null; }
}
function religarVideoNaTela(el) {
    const ms = el.srcObject;
    if (!ms) return;
    el.srcObject = null;
    el.srcObject = ms;
    el.play().catch(() => {});
    const q = vigiaDoVideo.get(el);
    if (q && typeof el.requestVideoFrameCallback === 'function') { const proximo = () => { q.tela++; if (el.srcObject) el.requestVideoFrameCallback(proximo); }; el.requestVideoFrameCallback(proximo); }
}
function pedirTransmissaoDeNovo(pub) {
    try {
        pub.setSubscribed(false);
        setTimeout(() => { try { pub.setSubscribed(true); } catch (e) { /* saiu */ } }, 600);
    } catch (e) { /* saiu */ }
}
let vigiaRodando = false;
setInterval(async () => {
    if (document.hidden || vigiaRodando) return; // minimizada/na bandeja: não há o que mostrar
    vigiaRodando = true;
    try {
        const agora = Date.now();
        for (const { pub, track, el } of transmissoesAssistidas()) {
            const q = prepararVigiaDoVideo(el);
            const c = await contadoresDaConexao(track);
            if (!c) continue;
            const mostrou = q.tela !== q.telaAntes;
            const chegou = q.chegou >= 0 && c.chegou > q.chegou;
            const decodificou = q.decodificou >= 0 && c.decodificou > q.decodificou;
            q.telaAntes = q.tela; q.chegou = c.chegou; q.decodificou = c.decodificou;
            if (mostrou || !chegou) { q.parado = 0; continue; } // tudo bem, ou não chegou nada (tela parada)
            q.parado += 2000;
            if (q.parado < 6000 || agora - q.ultimaAjuda < 15000) continue;
            q.parado = 0; q.ultimaAjuda = agora;
            if (decodificou) { console.info('[transmissão] imagem travada na tela: religando o vídeo'); religarVideoNaTela(el); }
            else { console.info('[transmissão] decodificador travado: pedindo a transmissão de novo'); pedirTransmissaoDeNovo(pub); }
        }
    } finally { vigiaRodando = false; }
}, 2000);
// A janela voltou a aparecer: garante que nenhum vídeo ficou pausado.
document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    transmissoesAssistidas().forEach(({ el }) => { if (el.paused) el.play().catch(() => {}); });
});

function registrarEventosDaVoz(sala) {
    const E = LivekitClient.RoomEvent;
    const atual = () => sala === roomVoz;

    sala.on(E.TrackSubscribed, (track, publication, participante) => {
        if (!atual()) return;
        if (track.kind === 'video' && (track.source === LivekitClient.Track.Source.ScreenShare || track.source === LivekitClient.Track.Source.Camera)) {
            const el = track.attach();
            adicionarTile(track.sid, el, participante.name || participante.identity, false, { identidade: participante.identity, origem: track.source === LivekitClient.Track.Source.ScreenShare ? 'tela' : 'camera' });
            avisarQueEstouVendo('entrou', participante.identity, track.source === LivekitClient.Track.Source.ScreenShare ? 'tela' : 'camera');
        } else if (track.kind === 'audio') {
            // Mesma trilha "chegando" de novo (acontece depois de uma reconexão): reaproveita o elemento que já
            // existe. Antes criava outro, e a pessoa passava a tocar duas vezes até sair e entrar na chamada.
            const tipo = tipoDeAudio(track, publication);
            garantirEntradaAudio(participante.identity);
            const conjunto = elementosAudioPorIdentidade.get(participante.identity)[tipo];
            const jaTem = (track.attachedElements || []).filter((x) => conjunto.has(x));
            const el = jaTem[0] || track.attach();
            (track.attachedElements || []).slice().forEach((x) => { if (x !== el) { track.detach(x); conjunto.delete(x); desfazerReforco(x); } });
            conjunto.add(el);
            aplicarAudioDePessoa(participante.identity);
        }
        atualizarListaMembros();
    });

    sala.on(E.TrackMuted, (publicacao, participante) => {
        if (!atual()) return;
        if (participante === sala.localParticipant && publicacao.source === LivekitClient.Track.Source.Microphone && microfoneAtivo && reaplicandoAudio === 0) {
            const mst = publicacao.track && publicacao.track.mediaStreamTrack;
            if (mst && (mst.muted || mst.readyState === 'ended')) {
                // Quem pausou foi o Windows (aparelho desligou, outro programa pegou o microfone...), não o dono.
                diagMic('LiveKit: microfone mudo pelo sistema (' + (mst.readyState === 'ended' ? 'encerrado' : 'pausado') + ')');
                atualizarListaMembros();
                return;
            }
            // Não foi você que desligou: o dono do servidor mutou o seu microfone.
            diagMic('o dono do servidor mutou o seu microfone');
            microfoneAtivo = false;
            atualizarBotaoMicrofone();
            mostrarNotificacao('O dono do servidor mutou o seu microfone.', 'info');
        }
        atualizarListaMembros();
    });
    sala.on(E.TrackUnmuted, (pub, participante) => {
        if (!atual()) return;
        if (participante && participante !== sala.localParticipant) retomarAudioDe(participante.identity);
        atualizarListaMembros();
    });
    // O Chromium às vezes deixa o áudio "esperando um clique" (ou pausa o elemento): destrava sozinho.
    sala.on(E.AudioPlaybackStatusChanged, () => { if (atual() && !sala.canPlaybackAudio) sala.startAudio().catch(() => {}); });
    sala.on(E.TrackPublished, (pub, participante) => {
        if (!atual()) return;
        const src = LivekitClient.Track && LivekitClient.Track.Source;
        if (pub && src && pub.source === src.ScreenShare && participante && participante !== sala.localParticipant && Date.now() - entradaNaVozEm >= 3000) tocarSomApp('transmissao');
        if (pub && pub.trackName === NOME_FAIXA_MUSICA && participante && participante !== sala.localParticipant) {
            if (Date.now() - entradaNaVozEm >= 3000) mostrarNotificacao(`🎵 ${participante.name || 'Alguém'} começou a transmitir som na chamada.`, 'info');
            atualizarSubMembrosVoz();
        }
        atualizarListaMembros();
    });
    sala.on(E.TrackUnpublished, (pub) => { if (!atual()) return; atualizarListaMembros(); if (pub && pub.trackName === NOME_FAIXA_MUSICA) atualizarSubMembrosVoz(); });

    // Sem conferir "atual()": a limpeza dos elementos de áudio/vídeo tem que acontecer sempre.
    sala.on(E.TrackUnsubscribed, (track, publication, participante) => {
        const removidos = track.detach();
        if (track.kind === 'video') {
            removerTile(track.sid);
            if (track.source === LivekitClient.Track.Source.ScreenShare || track.source === LivekitClient.Track.Source.Camera) {
                avisarQueEstouVendo('saiu', participante.identity, track.source === LivekitClient.Track.Source.ScreenShare ? 'tela' : 'camera');
            }
        }
        if (track.kind === 'audio') {
            const tipo = tipoDeAudio(track, publication);
            const entrada = elementosAudioPorIdentidade.get(participante.identity);
            if (entrada) removidos.forEach(el => entrada[tipo].delete(el));
            removidos.forEach((el) => desfazerReforco(el));
        }
        atualizarListaMembros();
    });

    sala.on(E.ParticipantConnected, (p) => { if (atual()) { if (Date.now() - entradaNaVozEm >= 3000) tocarSomApp('entrou'); avisarFlutuante(`${(p && (p.name || p.identity)) || 'Alguém'} entrou`); aoEntrarParticipanteCinema(p); atualizarListaMembros(); atualizarSubMembrosVoz(); mudouGenteNaCall(); } });
    sala.on(E.ParticipantDisconnected, (p) => { if (atual() && canalVozAtual && canalVozAtual.chamada && sala.remoteParticipants.size === 0) { mostrarNotificacao(`${canalVozAtual.chamada.nome} desligou.`, 'info'); sairCanalVoz(); return; } if (atual()) { if (Date.now() - entradaNaVozEm >= 3000) tocarSomApp('saiu'); mudouGenteNaCall(); avisarFlutuante(`${(p && (p.name || p.identity)) || 'Alguém'} saiu`); aoSairParticipanteArquivos(p && p.identity); aoSairParticipanteCinema(p && p.identity); tirarEspectador(p && p.identity); if (p && p.identity) desenhos.removerAutor(p.identity); atualizarListaMembros(); atualizarSubMembrosVoz(); } });
    sala.on(E.ActiveSpeakersChanged, (falantes) => {
        if (!atual()) return;
        identidadesFalando = new Set(falantes.map(p => p.identity));
        atualizarDestaqueDeFala();
    });
    sala.on(E.ConnectionQualityChanged, (qualidade, participante) => {
        if (!atual()) return;
        qualidadePorIdentidade.set(participante.identity, mapearQualidade(qualidade));
        // Só troca a cor da bolinha dessa pessoa (sem remontar a lista).
        const ponto = [...document.querySelectorAll('#lista-membros .item-membro[data-identidade]')].find((el) => el.dataset.identidade === participante.identity);
        if (ponto && ponto.querySelector('.ponto-qualidade')) ponto.querySelector('.ponto-qualidade').className = 'ponto-qualidade ' + (qualidadePorIdentidade.get(participante.identity) || 'desconhecida');
        else atualizarListaMembros();
    });

    // A janela transmitida foi fechada (ou o Windows encerrou a captura): o LiveKit para a
    // transmissão sozinho, então a tela do app precisa acompanhar.
    sala.on(E.LocalTrackUnpublished, (publicacao) => {
        if (!atual() || parandoTransmissao || !transmitindoAgora) return;
        if (publicacao.source !== LivekitClient.Track.Source.ScreenShare) return;
        limparEstadoTransmissao();
        marcarTransmissao(false);
        mostrarNotificacao('A transmissão parou (a janela transmitida foi fechada?).', 'info');
    });

    sala.on(E.LocalTrackPublished, (pub) => { if (atual() && pub && pub.source === LivekitClient.Track.Source.Microphone) vigiarMicrofone(pub); });
    sala.on(E.Reconnecting, () => {
        diagMic('conexão: reconectando');
        if (!atual()) return;
        avisoConexaoVoz = 'reconectando';
        atualizarStatusVozPersistente();
        mostrarNotificacao('Conexão instável: reconectando à chamada...');
    });
    sala.on(E.Reconnected, () => {
        diagMic('conexão: reconectado');
        if (!atual()) return;
        avisoConexaoVoz = '';
        atualizarStatusVozPersistente();
        mostrarNotificacao('Reconectado à chamada.', 'info');
    });
    // A chamada acabou sem você pedir: a internet caiu de vez, você foi expulso, o canal foi apagado...
    sala.on(E.Disconnected, (motivo) => {
        if (!atual()) return; // foi você que saiu: sairCanalVoz já arrumou a tela
        const olhando = document.getElementById('area-voz').style.display === 'flex';
        mostrarNotificacao(textoDesconexao(motivo));
        sairCanalVoz().then(() => { if (olhando) mostrarAreaVazia(); });
    });
}

// No app de celular, entrar/sair da chamada liga/desliga o aviso "Na chamada" do Android (sem ele o
// sistema corta o microfone quando a tela apaga). No PC essa função não existe e nada acontece.
// ---------- Notificações do celular ----------
// Tocou numa notificação: abre a DM ou o canal. Espera os servidores carregarem (o app pode estar abrindo).
async function abrirConversaDeAviso(d) {
    if (!d || typeof d !== 'object') return;
    const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));
    if (d.tipo === 'dm' && d.amigo) {
        for (let i = 0; i < 30 && !obterIdentidadeUsuario(); i++) await pausa(300);
        abrirAmigos('amigos', d.amigo);
        document.dispatchEvent(new CustomEvent('estrivisor-abriu-conversa'));
        return;
    }
    if (d.tipo !== 'canal' || !d.servidor || !d.canal) return;
    for (let i = 0; i < 30 && !meusServidores.some((x) => x.id === d.servidor); i++) await pausa(300);
    if (!meusServidores.some((x) => x.id === d.servidor)) return;
    if (amigosAbertos()) fecharAmigos();
    if (configAberta()) fecharConfig();
    if (servidorAtual.id !== d.servidor) await selecionarServidor(d.servidor);
    for (let i = 0; i < 20; i++) {
        const canal = (servidorAtual.canais || []).find((c) => c.id === d.canal && c.tipo === 'texto');
        if (canal) {
            if (!canalTextoAtual || canalTextoAtual.id !== canal.id) entrarCanalTexto(canal);
            document.dispatchEvent(new CustomEvent('estrivisor-abriu-conversa'));
            return;
        }
        await pausa(300);
    }
}
window.abrirConversaDeAviso = abrirConversaDeAviso;
// App aberto tocando numa notificação: a ponte do celular guardou qual conversa abrir.
if (window.electronAPI && window.electronAPI.notificacoesCelular) {
    let vezes = 0;
    const olhar = setInterval(() => {
        const p = window.electronAPI.notificacoesCelular.pegarPendente();
        if (p) abrirConversaDeAviso(p);
        if (++vezes > 20) clearInterval(olhar);
    }, 1000);
}

// Configurações > Avisos e sons > Notificações no celular (só aparece no app de celular).
(function montarOpcoesDeNotificacao() {
    const api = window.electronAPI && window.electronAPI.notificacoesCelular;
    const painel = document.getElementById('cfg-painel-som');
    if (!api || !painel) return;
    const grupo = document.createElement('div');
    grupo.className = 'cfg-grupo'; grupo.id = 'cfg-grupo-notificacoes';
    const titulo = document.createElement('div'); titulo.className = 'cfg-grupo-titulo'; titulo.textContent = 'Notificações no celular';
    const estado = document.createElement('div'); estado.className = 'cfg-dica'; estado.id = 'cfg-notif-estado';
    const permitir = document.createElement('button'); permitir.type = 'button'; permitir.textContent = '🔔 Permitir notificações'; permitir.style.display = 'none';
    grupo.append(titulo, estado, permitir);
    const opcoes = [
        ['dm', 'Mensagens diretas', 'Quando um amigo te mandar mensagem.'],
        ['mencoes', 'Quando me marcarem com @', 'Ex.: "@Mateus bora jogar?" num canal de texto.'],
        ['canais', 'Todas as mensagens dos canais de texto', 'Pode avisar bastante em servidor movimentado.']
    ];
    const caixas = {};
    for (const [chave, rotulo, dica] of opcoes) {
        const label = document.createElement('label'); label.className = 'cfg-check';
        const cb = document.createElement('input'); cb.type = 'checkbox'; cb.id = 'cfg-notif-' + chave;
        const textos = document.createElement('span');
        const b = document.createElement('b'); b.textContent = rotulo;
        const d = document.createElement('span'); d.textContent = dica;
        textos.append(b, d);
        label.append(cb, textos);
        cb.addEventListener('change', async () => {
            const r = await api.definir({ [chave]: cb.checked });
            if (r && r.erro) mostrarNotificacao(r.erro);
            atualizar();
        });
        caixas[chave] = cb;
        grupo.appendChild(label);
    }
    painel.appendChild(grupo);
    async function atualizar() {
        const e = await api.ler();
        for (const k of Object.keys(caixas)) caixas[k].checked = Boolean(e[k]);
        permitir.style.display = e.disponivel && e.permissao !== 'granted' ? '' : 'none';
        Object.values(caixas).forEach((c) => { c.disabled = !e.disponivel; });
        estado.textContent = !e.disponivel ? 'Esta versão do app foi montada sem notificações.'
            : e.permissao === 'denied' ? 'O Android está bloqueando as notificações do Estrivisor. Libere em Configurações do celular > Apps > Estrivisor > Notificações.'
            : e.permissao !== 'granted' ? 'Toque em "Permitir notificações" para receber avisos com o app fechado.'
            : e.erro ? e.erro
            : e.registrado ? 'Ligadas: você recebe avisos mesmo com o app fechado.' : 'Ligando...';
    }
    permitir.addEventListener('click', async () => { await api.pedirPermissao(); setTimeout(atualizar, 1500); });
    document.querySelector('.cfg-item[data-cfg="som"]').addEventListener('click', atualizar);
    atualizar();
})();

function avisarPlataformaVoz(conectado) {
    try { const f = window.electronAPI && window.electronAPI.vozMudou; if (typeof f === 'function') f(conectado); } catch (e) {}
}

async function sairCanalVoz() {
    if (!roomVoz && !canalVozAtual) return;
    pararSomCanal('musica'); pararSomCanal('tela');
    if (canalVozAtual && canalVozAtual.chamada) {
        api('POST', `/chamadas/${encodeURIComponent(canalVozAtual.chamada.id)}/encerrar`, {}).catch(() => {});
        if (ligacaoAtiva && ligacaoAtiva.id === canalVozAtual.chamada.id) ligacaoAtiva = null;
    }
    tentativaVoz++; // cancela uma entrada que ainda esteja em andamento (token, aprovação, conexão)
    if (vozConectada()) tocarSomApp('voceSaiu');
    const sala = roomVoz;
    document.body.classList.remove('modo-cinema');
    if (sala && sala.state === estadoConectado()) {
        try { await pararTransmissao(); } catch (e) { limparEstadoTransmissao(); }
    } else {
        limparEstadoTransmissao();
    }
    pararChecagemPendentes();
    roomVoz = null; // antes do disconnect: assim o aviso de "você foi desconectado" não aparece numa saída normal
    if (sala) { try { sala.disconnect(); } catch (e) {} }
    avisarPlataformaVoz(false);
    conectandoVoz = false;
    avisoConexaoVoz = '';
    canalVozAtual = null;
    souAnfitriaoVoz = false;
    microfoneAtivo = false;
    micEsperandoAparelho = false; clearTimeout(refazerDepois);
    if (processadorRuido) { try { processadorRuido.destroy(); } catch (e) { /* já parou */ } processadorRuido = null; }
    identidadesFalando = new Set();
    elementosAudioPorIdentidade.forEach((entrada) => { entrada.microfone.clear(); entrada.compartilhamento.clear(); entrada.musica.clear(); });
    [...reforcos.keys()].forEach((el) => desfazerReforco(el)); // saiu da chamada: desliga o reforço acima de 100%
    atualizarBotaoMicrofone(); // fora da chamada: o botão volta a ficar apagado
    // Ao sair da voz a transmissão também acabou — volta os botões ao normal.
    marcarTransmissao(false);
    tiles.clear();
    telasOcultas.clear(); pesosTiles.clear(); zoomTiles.clear(); tileEscolhido = null; trackEmFoco = null;
    if (document.fullscreenElement && document.fullscreenElement.id === 'grade-video') document.exitFullscreen().catch(() => {});
    limparArquivosDaChamada();
    espectadores.limpar(); atualizarChipEspectadores();
    desenhos.limparTudo();
    encerrarCinemaLocal();
    document.getElementById('fileira-icones-voz').classList.remove('visivel');
    document.getElementById('status-usuario-rodape').style.display = 'none';
    document.getElementById('painel-soundboard').style.display = 'none';
    cameraAtiva = false;
    idTileCamera = null;
    document.getElementById('btn-camera-rodape').classList.remove('ativo');
    document.getElementById('painel-pendentes-voz').style.display = 'none';
    document.getElementById('select-fontes').disabled = true;
    document.getElementById('btn-transmitir-voz').disabled = true;
    renderizarListaCanais();
    renderizarVideo();
    atualizarListaMembros();
    atualizarStatusVozPersistente();
    broadcastarStatusPresenca();
    atualizarPresencaDiscord();
}

document.getElementById('btn-sair-voz').addEventListener('click', async () => {
    // Só volta pra tela vazia se você estava olhando o canal de voz. Se estava lendo um
    // canal de texto, o chat continua na tela. (Também serve pra desistir de uma entrada
    // que está esperando a aprovação do dono.)
    const olhandoAVoz = document.getElementById('area-voz').style.display === 'flex';
    await sairCanalVoz();
    if (olhandoAVoz) mostrarAreaVazia();
});

// ---------- Discord Rich Presence ----------
// Mostra no perfil do Discord da pessoa: "Compartilhando tela" (se estiver
// transmitindo), "Na call com a galera" (se só estiver na chamada) ou "Online agora".
// Título de janela vindo do sistema: tira quebras de linha e limita o tamanho.
function limparTituloJanela(titulo) {
    const limpo = String(titulo || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
    return limpo.length > 60 ? limpo.slice(0, 59).trimEnd() + '…' : limpo;
}

// O que aparece no Discord enquanto a pessoa transmite:
//   janela  -> "Transmitindo: <título da janela>" (ex.: o nome do jogo)
//   tela    -> "Transmitindo a tela inteira"
//   opção desligada -> "Transmitindo tela" (sem revelar nada)
function descreverTransmissao() {
    const mostrar = document.getElementById('check-mostrar-janela').checked;
    if (!mostrar || !fonteTransmitida) return 'Transmitindo tela';
    if (/^screen:/.test(fonteTransmitida.id)) return 'Transmitindo a tela inteira';
    const titulo = limparTituloJanela(fonteTransmitida.nome);
    return titulo ? `Transmitindo: ${titulo}` : 'Transmitindo uma janela';
}

// A caixinha lembra a escolha da pessoa (ligada por padrão).
// Liga/desliga a aparição do Estrivisor no perfil do Discord (ligada por padrão).
function presencaDiscordLigada() { return document.getElementById('check-presenca-discord').checked; }
function sincronizarOpcoesDiscord() {
    const ligada = presencaDiscordLigada();
    document.getElementById('check-mostrar-janela').disabled = !ligada;
    document.getElementById('rotulo-mostrar-janela').style.opacity = ligada ? '' : '0.5';
}
try { document.getElementById('check-presenca-discord').checked = localStorage.getItem('estrivisor_presenca_discord') !== '0'; } catch (e) { /* sem armazenamento: fica ligada */ }
document.getElementById('check-presenca-discord').addEventListener('change', () => {
    try { localStorage.setItem('estrivisor_presenca_discord', presencaDiscordLigada() ? '1' : '0'); } catch (e) { /* ignora */ }
    sincronizarOpcoesDiscord();
    atualizarPresencaDiscord();
});
sincronizarOpcoesDiscord();
document.getElementById('check-mostrar-janela').checked = localStorage.getItem('estrivisor_mostrar_janela_discord') !== '0';
document.getElementById('check-mostrar-janela').addEventListener('change', () => {
    localStorage.setItem('estrivisor_mostrar_janela_discord', document.getElementById('check-mostrar-janela').checked ? '1' : '0');
    atualizarPresencaDiscord();
});

// "Geral, 4 pessoas" (sozinho, só o nome do canal)
function linhaDaCall(canal, pessoas) { return pessoas > 1 ? `${canal}, ${pessoas} pessoas` : canal; }
// Entrou ou saiu gente da call: espera um pouco e manda uma vez só.
let esperaPresencaDiscord = null;
function mudouGenteNaCall() { clearTimeout(esperaPresencaDiscord); esperaPresencaDiscord = setTimeout(atualizarPresencaDiscord, 2000); }

let modoPresencaDiscord = null; // 'online' | 'voz' | 'tela' | null
let inicioPresencaDiscord = 0;

function atualizarPresencaDiscord() {
    // Três estados, do mais simples ao mais específico:
    //   online → app aberto e com nome definido
    //   voz    → dentro de um canal de voz
    //   tela   → transmitindo tela
    let modo = null;
    if (!presencaDiscordLigada()) {
        // Desativado pela pessoa: limpa o que estiver aparecendo e não envia mais nada.
        modoPresencaDiscord = null;
        window.electronAPI.definirAtividadeDiscord(null).catch(() => {});
        return;
    }
    if (nomeUsuarioAtual) modo = 'online';
    if (vozConectada() && canalVozAtual) modo = transmitindoAgora ? 'tela' : 'voz';

    // O cronômetro só reinicia quando o tipo de atividade muda.
    if (modo !== modoPresencaDiscord) {
        modoPresencaDiscord = modo;
        inicioPresencaDiscord = Date.now();
    }

    if (!modo) {
        window.electronAPI.definirAtividadeDiscord(null).catch(() => {});
        return;
    }

    const particular = canalVozAtual && canalVozAtual.chamada;
    const pessoas = roomVoz ? roomVoz.remoteParticipants.size + 1 : 1;
    const lugar = !canalVozAtual ? '' : particular ? 'Ligação particular' : linhaDaCall(canalVozAtual.nome, pessoas);
    const textos = {
        online: { details: 'Online agora', state: servidorAtual.nome },
        voz:    { details: particular ? 'Em uma ligação' : pessoas > 1 ? 'Na call com a galera' : 'Na call', state: lugar },
        tela:   { details: descreverTransmissao(), state: lugar }
    };

    window.electronAPI.definirAtividadeDiscord({
        details: textos[modo].details,
        state: textos[modo].state,
        inicio: inicioPresencaDiscord
    }).catch(() => {});
}

// ---------- Fontes de tela ----------
// Nome (título) de cada fonte da lista, pra mostrar no Discord qual janela
// está sendo transmitida. Ids de tela começam com "screen:", os de janela com "window:".
const nomesDasFontes = new Map();
let fonteTransmitida = null; // { id, nome } da fonte que está no ar agora

async function listarJanelasDoSistema() {
    const select = document.getElementById('select-fontes');
    const anterior = select.value; // pra manter a escolha ao atualizar a lista
    const fontes = await window.electronAPI.listarFontes();

    select.innerHTML = '';
    nomesDasFontes.clear();
    // Primeira opção vazia: o app nunca escolhe sozinho o que transmitir.
    const vazia = document.createElement('option');
    vazia.value = '';
    vazia.text = 'Escolha o que transmitir...';
    select.appendChild(vazia);
    (Array.isArray(fontes) ? fontes : []).forEach(fonte => {
        nomesDasFontes.set(fonte.id, fonte.name);
        const option = document.createElement('option');
        option.value = fonte.id;
        option.text = fonte.name;
        select.appendChild(option);
    });
    select.value = anterior && nomesDasFontes.has(anterior) ? anterior : '';
    document.getElementById('btn-transmitir-voz').disabled = !vozConectada();
}

// A lista só era carregada ao entrar na voz: um jogo aberto depois não aparecia.
document.getElementById('btn-atualizar-fontes').addEventListener('click', async () => {
    if (!vozConectada()) return mostrarNotificacao('Entre num canal de voz primeiro.');
    try {
        await listarJanelasDoSistema();
        mostrarNotificacao('Lista de janelas atualizada.', 'info');
    } catch (err) {
        mostrarNotificacao('Erro ao atualizar a lista: ' + err.message);
    }
});

document.getElementById('select-fontes').addEventListener('change', async () => {
    if (!transmitindoAgora) return;
    try { await pararTransmissao(); await iniciarTransmissao(); atualizarPresencaDiscord(); }
    catch (err) { marcarTransmissao(false); mostrarNotificacao('Erro ao trocar de fonte: ' + err.message); }
});

function atualizarPainelPersonalizado() {
    const personalizado = document.getElementById('select-qualidade').value === 'personalizado';
    document.getElementById('painel-personalizado-voz').style.display = personalizado ? 'flex' : 'none';
    document.getElementById('dica-escolha-outra').style.display = personalizado ? 'none' : '';
    desenharBotoesQualidade();
}
// Botões da qualidade (Configurações > Transmissão). Quem manda continua sendo o seletor escondido:
// o botão só muda o seletor e dispara o mesmo evento, então cadeado, chave e salvar funcionam igual.
const BOTOES_QUALIDADE = [
    ['economia', '480p', '15 fps'], ['balanceado', '720p', '30 fps'], ['automatico', '1080p', '30 fps'],
    ['alta', '1080p', '60 fps'], ['personalizado', 'Outra', 'você escolhe']
];
function desenharBotoesQualidade() {
    const sel = document.getElementById('select-qualidade');
    const caixa = document.getElementById('seg-qualidade');
    if (!caixa.children.length) {
        for (const [valor, nome, detalhe] of BOTOES_QUALIDADE) {
            const b = document.createElement('button');
            b.type = 'button'; b.dataset.valor = valor;
            const forte = document.createElement('b'), fraco = document.createElement('span');
            forte.textContent = nome; fraco.textContent = detalhe;
            b.append(forte, fraco);
            b.addEventListener('click', () => {
                sel.value = valor;
                sel.dispatchEvent(new Event('change'));
                if (valor === 'personalizado') document.getElementById('cfg-video-avancado').open = true;
            });
            caixa.appendChild(b);
        }
    }
    for (const b of caixa.children) {
        const [, nome] = BOTOES_QUALIDADE.find(([v]) => v === b.dataset.valor);
        const trancada = opcaoTrancada(b.dataset.valor);
        b.classList.toggle('ativo', b.dataset.valor === sel.value);
        b.setAttribute('aria-pressed', String(b.dataset.valor === sel.value));
        b.querySelector('b').textContent = (trancada ? '🔒 ' : '') + nome;
        b.title = trancada ? 'Precisa de uma chave do administrador. Clique para ativar.' : '';
    }
}
document.getElementById('select-qualidade').addEventListener('change', () => {
    const sel = document.getElementById('select-qualidade');
    if (opcaoTrancada(sel.value)) {
        // Qualidade com cadeado: volta pra anterior e pede a chave.
        const pretendida = sel.value;
        sel.value = qualidadeValida;
        atualizarPainelPersonalizado();
        abrirModalChave(pretendida);
        return;
    }
    qualidadeValida = sel.value;
    atualizarPainelPersonalizado();
    salvarPreferenciasVideo();
});
document.getElementById('custom-simulcast').addEventListener('change', salvarPreferenciasVideo);
document.getElementById('select-som-tela').addEventListener('change', salvarPreferenciasVideo);

// ---------- Níveis de qualidade: cadeados e chaves ----------
// Padrão: 720p30 pra todo mundo (economiza banda e processamento). Qualidades maiores têm cadeado 🔒
// e são liberadas por uma chave gerada pelo administrador (cada chave vale pra uma conta).
const RANK_OPCAO = { automatico: 1, alta: 2, balanceado: 0, economia: 0, personalizado: 0 };
const TEXTO_OPCAO = {
    automatico: 'Automático — 1080p30', alta: 'Alta — 1080p60', balanceado: 'Balanceado — 720p30',
    economia: 'Economia — 480p15', personalizado: 'Personalizado...'
};
const TEXTO_PRESET = { '854x480': '480p', '1280x720': '720p', '1920x1080': '1080p', '2560x1440': '1440p', '3840x2160': '4K' };
let qualidadeValida = 'balanceado'; // última escolha permitida (pra onde volta quando clicam numa trancada)

const opcaoTrancada = (valor) => qualidadeConta !== null && (RANK_OPCAO[valor] || 0) > qualidadeConta.rank;
const textoDoLimite = (l) => `${l.largura}×${l.altura} · ${l.fps} fps · ${String(l.bitrate).replace('.', ',')} Mbps`;

function aplicarNivelQualidade() {
    const sel = document.getElementById('select-qualidade');
    for (const op of sel.options) {
        const base = TEXTO_OPCAO[op.value];
        if (base) op.textContent = (opcaoTrancada(op.value) ? '🔒 ' : '') + base;
    }
    desenharBotoesQualidade();
    const info = document.getElementById('info-nivel-qualidade');
    const dicaCustom = document.getElementById('dica-personalizado-texto');
    if (qualidadeConta) {
        const l = qualidadeConta.limites;
        let complemento = '';
        if (qualidadeConta.admin) complemento = ' (administrador)';
        else if (qualidadeConta.ate) complemento = ` · vale até ${new Date(qualidadeConta.ate).toLocaleDateString('pt-BR')}`;
        info.textContent = `Sua qualidade: ${qualidadeConta.nome}${complemento}. ` +
            (qualidadeConta.rank < 3 ? 'Para mais, ative uma chave.' : '');
        dicaCustom.textContent = `Seu limite atual: ${textoDoLimite(l)}.` +
            (qualidadeConta.rank < 3 ? ' Com uma chave você libera valores maiores.' : '') + ' Valores acima disso são ajustados sozinhos.';
        // Resoluções prontas acima do limite ficam com cadeado.
        for (const op of document.getElementById('custom-preset').options) {
            if (!op.value) continue;
            const [w, h] = op.value.split('x').map(Number);
            const trancada = w > l.largura || h > l.altura;
            op.disabled = trancada;
            op.textContent = (TEXTO_PRESET[op.value] || op.value) + (trancada ? ' 🔒' : '');
        }
        const lim = limitesEfetivos();
        document.getElementById('custom-largura').max = lim.largura.max;
        document.getElementById('custom-altura').max = lim.altura.max;
        document.getElementById('custom-fps').max = lim.fps.max;
        document.getElementById('custom-bitrate').max = lim.bitrate.max;
        // Se a escolha salva está trancada (ex.: era 1080p antes da chave existir), volta pro 720p30.
        if (opcaoTrancada(sel.value)) {
            sel.value = 'balanceado';
            mostrarNotificacao('A qualidade padrão agora é 720p30. Para qualidades maiores, ative uma chave em Configurações > Transmissão.', 'info');
        }
        qualidadeValida = sel.value;
        atualizarPainelPersonalizado();
        normalizarCamposPersonalizados(); // ajusta os campos aos limites e salva
    } else {
        info.textContent = '';
    }
}

async function atualizarQualidade() {
    try {
        const d = await api('GET', '/qualidade');
        if (d && d.qualidade) qualidadeConta = d.qualidade;
    } catch (err) { /* servidor fora do ar: mantém o que já sabia */ }
    aplicarNivelQualidade();
}

let qualidadePretendida = null; // a opção que a pessoa clicou e estava trancada
function abrirModalChave(pretendida) {
    qualidadePretendida = pretendida || null;
    document.getElementById('chave-texto').value = '';
    document.getElementById('chave-erro').textContent = '';
    document.getElementById('modal-chave').style.display = 'flex';
    document.getElementById('chave-texto').focus();
}
function fecharModalChave() { document.getElementById('modal-chave').style.display = 'none'; }
async function ativarChave() {
    const entrada = document.getElementById('chave-texto');
    const erro = document.getElementById('chave-erro');
    const botao = document.getElementById('chave-ativar');
    if (!entrada.value.trim()) { erro.textContent = 'Digite a chave.'; return; }
    botao.disabled = true;
    erro.textContent = '';
    try {
        const d = await api('POST', '/qualidade/resgatar', { chave: entrada.value });
        qualidadeConta = d.qualidade;
        fecharModalChave();
        aplicarNivelQualidade();
        const sel = document.getElementById('select-qualidade');
        if (qualidadePretendida && !opcaoTrancada(qualidadePretendida)) {
            sel.value = qualidadePretendida;
            qualidadeValida = sel.value;
            atualizarPainelPersonalizado();
            salvarPreferenciasVideo();
        }
        mostrarNotificacao(`Chave ativada! Sua qualidade agora é ${qualidadeConta.nome}.`, 'info');
    } catch (err) {
        erro.textContent = err.message;
    }
    botao.disabled = false;
}
document.getElementById('btn-ativar-chave').addEventListener('click', () => abrirModalChave(null));
document.getElementById('chave-cancelar').addEventListener('click', fecharModalChave);
document.getElementById('chave-ativar').addEventListener('click', ativarChave);
document.getElementById('chave-texto').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') ativarChave();
    else if (e.key === 'Escape') fecharModalChave();
});

// ---------- Transmitir tela ----------
let transmitindoAgora = false;

// ---------- Codec de vídeo ----------
// H264: o Windows pode codificar na PLACA DE VÍDEO, deixando o processador livre pro jogo.
// VP8: codifica no processador. É a opção de volta caso o H264 dê problema.
// (Com "simulcast" ligado o H264 cai pro processador, porque a placa não faz várias
// camadas ao mesmo tempo — por isso os perfis prontos vêm com simulcast desligado.)
function codecEscolhido() {
    return document.getElementById('select-codec').value === 'vp8' ? 'vp8' : 'h264';
}
document.getElementById('select-codec').value = localStorage.getItem('estrivisor_codec') === 'vp8' ? 'vp8' : 'h264';
document.getElementById('select-codec').addEventListener('change', () => {
    localStorage.setItem('estrivisor_codec', codecEscolhido());
});

// ---------- Qualidade personalizada: limites e atalhos ----------
const LIMITES_PERSONALIZADO = {
    largura: { min: 160, max: 3840, padrao: 1920 },
    altura:  { min: 90,  max: 2160, padrao: 1080 },
    fps:     { min: 1,   max: 60,   padrao: 30 },
    bitrate: { min: 0.1, max: 50,   padrao: 3 }   // em Mbps
};
const PRESETS_RESOLUCAO = ['854x480', '1280x720', '1920x1080', '2560x1440', '3840x2160'];

// O que a conta pode enviar (vem do servidor: 720p30 por padrão; chaves liberam mais).
// null = ainda não sei (antes de entrar); aí nada é travado na tela, e a trava de verdade acontece ao transmitir.
let qualidadeConta = null; // { nivel, rank, nome, limites: { largura, altura, fps, bitrate }, ate, admin }
const QUALIDADE_PADRAO = { nivel: 'livre', rank: 0, nome: '720p30 (padrão)', limites: { largura: 1280, altura: 720, fps: 30, bitrate: 4 }, ate: null, admin: false };
function limitesEfetivos() {
    const l = qualidadeConta && qualidadeConta.limites;
    const topo = (base, max) => (max ? { min: base.min, max: Math.min(base.max, max), padrao: Math.min(base.padrao, max) } : base);
    return {
        largura: topo(LIMITES_PERSONALIZADO.largura, l && l.largura),
        altura: topo(LIMITES_PERSONALIZADO.altura, l && l.altura),
        fps: topo(LIMITES_PERSONALIZADO.fps, l && l.fps),
        bitrate: topo(LIMITES_PERSONALIZADO.bitrate, l && l.bitrate)
    };
}

// Campo vazio ou inválido volta ao padrão; fora do intervalo é encaixado nele.
function limitar(valor, { min, max, padrao }) {
    if (valor === '' || valor === null || valor === undefined) return padrao;
    const n = Number(valor);
    if (!Number.isFinite(n)) return padrao;
    return Math.min(max, Math.max(min, n));
}
// Codificadores de vídeo preferem larguras e alturas pares.
function paraPar(n) { return Math.round(n / 2) * 2; }

function lerCamposPersonalizados() {
    const v = (id) => document.getElementById(id).value;
    const lim = limitesEfetivos();
    return {
        largura: paraPar(limitar(v('custom-largura'), lim.largura)),
        altura: paraPar(limitar(v('custom-altura'), lim.altura)),
        fps: Math.round(limitar(v('custom-fps'), lim.fps)),
        bitrate: Math.round(limitar(v('custom-bitrate'), lim.bitrate) * 10) / 10
    };
}

// Deixa o menu de "Prontas" igual ao que está nas caixas (ou em branco se for outra).
function sincronizarPresetResolucao() {
    const c = lerCamposPersonalizados();
    const chave = `${c.largura}x${c.altura}`;
    document.getElementById('custom-preset').value = PRESETS_RESOLUCAO.includes(chave) ? chave : '';
}

// Reescreve os campos já corrigidos, pra pessoa ver o valor que vai valer.
function normalizarCamposPersonalizados() {
    const c = lerCamposPersonalizados();
    document.getElementById('custom-largura').value = c.largura;
    document.getElementById('custom-altura').value = c.altura;
    document.getElementById('custom-fps').value = c.fps;
    document.getElementById('custom-bitrate').value = c.bitrate;
    sincronizarPresetResolucao();
    salvarPreferenciasVideo();
}

['custom-largura', 'custom-altura', 'custom-fps', 'custom-bitrate'].forEach((id) => {
    document.getElementById(id).addEventListener('change', normalizarCamposPersonalizados);
});
['custom-largura', 'custom-altura'].forEach((id) => {
    document.getElementById(id).addEventListener('input', sincronizarPresetResolucao);
});
document.getElementById('custom-preset').addEventListener('change', () => {
    const valor = document.getElementById('custom-preset').value;
    if (!valor) return;
    const [largura, altura] = valor.split('x');
    document.getElementById('custom-largura').value = largura;
    document.getElementById('custom-altura').value = altura;
    normalizarCamposPersonalizados();
});
sincronizarPresetResolucao();

// O perfil que vai de fato pro envio. Passa SEMPRE pelos limites da conta (mesmo que alguém
// tenha mexido nas configurações salvas): sem chave, no máximo 720p30.
function lerPerfilQualidade() {
    const conta = qualidadeConta || QUALIDADE_PADRAO;
    let escolha = document.getElementById('select-qualidade').value;
    if ((RANK_OPCAO[escolha] || 0) > conta.rank) escolha = 'balanceado';
    let base;
    if (escolha === 'personalizado') {
        const c = lerCamposPersonalizados();
        base = { resolution: { width: c.largura, height: c.altura }, maxFramerate: c.fps, maxBitrate: Math.round(c.bitrate * 1_000_000) };
    } else {
        base = PERFIS_QUALIDADE[escolha] || PERFIS_QUALIDADE.balanceado;
    }
    const l = conta.limites;
    return {
        resolution: { width: Math.min(base.resolution.width, l.largura), height: Math.min(base.resolution.height, l.altura) },
        maxFramerate: Math.min(base.maxFramerate, l.fps),
        maxBitrate: Math.min(base.maxBitrate, Math.round(l.bitrate * 1_000_000)),
        simulcast: document.getElementById('custom-simulcast').checked
    };
}

async function iniciarTransmissao() {
    if (!vozConectada()) throw new Error('Entre num canal de voz primeiro.');
    const select = document.getElementById('select-fontes');
    const fonteId = select.value;
    if (!fonteId) throw new Error('Escolha na lista a tela ou a janela que você quer transmitir.');
    // A janela pode ter sido fechada desde que a lista foi montada: confere de novo antes de começar
    // (antes, nesse caso, o app transmitia a tela inteira sem avisar).
    await listarJanelasDoSistema();
    if (select.value !== fonteId) throw new Error('Essa janela não está mais aberta. Escolha de novo na lista.');
    // Som da transmissão: "só o programa da janela" / "PC sem o Estrivisor" (pelo módulo de captura) ou nenhum.
    // Sem o módulo (Windows antigo), volta pro jeito antigo: o som do PC inteiro pelo Chromium.
    const modoSom = document.getElementById('select-som-tela').value;
    const somPeloModulo = modoSom !== 'nenhum' && await temSomNativo();
    const comSom = modoSom !== 'nenhum' && !somPeloModulo;
    await window.electronAPI.definirFonte(fonteId, comSom);
    await atualizarQualidade(); // confere no servidor o que esta conta pode enviar
    const perfil = lerPerfilQualidade();

    // O LiveKit separa DUAS etapas, e cada configuração só vale na sua:
    //  1) CAPTURA (2º parâmetro): o que se pede pro Windows capturar — resolução e FPS.
    //  2) PUBLICAÇÃO (3º parâmetro): o que de fato é enviado pela rede — bitrate e FPS máximo.
    // Antes, "screenShareEncoding" estava na captura, onde é IGNORADO: o LiveKit usava o
    // padrão dele (1080p a 15 FPS) e nenhuma opção de qualidade fazia efeito.
    const publicacao = await roomVoz.localParticipant.setScreenShareEnabled(
        true,
        {
            audio: comSom,
            resolution: {
                width: perfil.resolution.width,
                height: perfil.resolution.height,
                frameRate: perfil.maxFramerate
            },
            contentHint: 'motion' // prioriza fluidez (jogo) sobre nitidez de imagem parada
        },
        {
            simulcast: perfil.simulcast,
            screenShareEncoding: { maxBitrate: perfil.maxBitrate, maxFramerate: perfil.maxFramerate },
            videoCodec: codecEscolhido(),
            // Todo mundo aqui usa o Estrivisor (Chromium), que decodifica H264 — não precisa
            // publicar uma segunda versão "de reserva" (isso dobraria o trabalho de quem transmite).
            backupCodec: false
        }
    );
    document.getElementById('select-codec').disabled = true; // o codec não muda no meio da transmissão
    if (somPeloModulo) {
        try {
            const r = await iniciarSom('tela', { fonte: modoSom === 'programa' && fonteId.startsWith('window:') ? 'janela' : 'pc' });
            if (modoSom === 'programa' && fonteId.startsWith('window:') && !r.programa) mostrarNotificacao('Não achei o programa dessa janela: o som vai do computador inteiro (sem o Estrivisor).', 'info');
        } catch (e) { if (!e.trocado) mostrarNotificacao('A transmissão começou, mas sem som: ' + e.message); }
    }

    fonteTransmitida = { id: fonteId, nome: nomesDasFontes.get(fonteId) || '', som: modoSom === 'nenhum' ? 'Sem som' : modoSom === 'programa' && fonteId.startsWith('window:') ? 'Som do programa' : 'Som do PC' };

    if (publicacao && publicacao.videoTrack) {
        idTileLocal = publicacao.trackSid;
        const trackBruta = publicacao.videoTrack.mediaStreamTrack;
        if (trackBruta) trackBruta.contentHint = 'motion';
        const el = publicacao.videoTrack.attach();
        adicionarTile(idTileLocal, el, roomVoz.localParticipant.name || roomVoz.localParticipant.identity, true, { identidade: roomVoz.localParticipant.identity, origem: 'tela' });
        iniciarDiagnostico(publicacao);
    }
    atualizarListaMembros();
}

let parandoTransmissao = false; // true enquanto o próprio app desliga a transmissão

async function pararTransmissao() {
    if (!roomVoz) return;
    parandoTransmissao = true;
    try {
        await roomVoz.localParticipant.setScreenShareEnabled(false);
    } finally {
        parandoTransmissao = false;
        limparEstadoTransmissao();
    }
}

// Tira o quadro da sua transmissão e o diagnóstico (a parte "técnica" de parar).
function limparEstadoTransmissao() {
    pararSomCanal('tela'); // o som da transmissão acaba junto
    document.getElementById('select-codec').disabled = false;
    fonteTransmitida = null;
    pararDiagnostico();
    if (idTileLocal) { removerTile(idTileLocal); idTileLocal = null; }
    atualizarListaMembros();
}

// Botões e status de "transmitindo" — o único lugar que mexe neles.
// ---------- 🎵 Transmitir som (o som de UM programa, ou do PC sem o Estrivisor) ----------
// A captura é feita pelo módulo nativo (main.js). O som chega aqui por um canal próprio (MessagePort),
// passa pelo "tocador" (tocador-som.js, no AudioWorklet), pelo volume automático e pelo volume,
// e vira uma faixa da chamada: estéreo, 128 kbps, sem os filtros de voz.
const NOME_FAIXA_MUSICA = 'estrivisor-musica';
const NOME_FAIXA_SOM_TELA = 'estrivisor-som-tela';
const CHAVE_SOM = 'estrivisor_som_musica';
let prefsSom = { volume: 100, auto: true };
try { const p = JSON.parse(localStorage.getItem(CHAVE_SOM) || 'null'); if (p && typeof p === 'object') prefsSom = { volume: [50, 75, 100, 125, 150, 200].includes(p.volume) ? p.volume : 100, auto: p.auto !== false }; } catch (e) { /* padrão */ }
function salvarPrefsSom() { try { localStorage.setItem(CHAVE_SOM, JSON.stringify(prefsSom)); } catch (e) {} }

function tipoDeAudio(track, publication) {
    if (track.source === LivekitClient.Track.Source.Microphone) return 'microfone';
    const nome = (publication && publication.trackName) || track.name || '';
    return nome === NOME_FAIXA_MUSICA ? 'musica' : 'compartilhamento';
}
function pessoaTransmiteMusica(identity) {
    if (!vozConectada()) return false;
    const p = identity === obterIdentidadeUsuario() ? roomVoz.localParticipant : roomVoz.remoteParticipants.get(identity);
    return Boolean(p) && [...p.audioTrackPublications.values()].some((pub) => pub.trackName === NOME_FAIXA_MUSICA);
}

let somNativo = null;
async function temSomNativo() {
    if (somNativo === null) {
        try { somNativo = Boolean(window.electronAPI && typeof window.electronAPI.somDisponivel === 'function' && await window.electronAPI.somDisponivel()); }
        catch (e) { somNativo = false; }
    }
    return somNativo;
}
// A porta do som chega pelo preload (window.postMessage com um nome fixo).
const esperandoPortaSom = new Map(); // canal -> função que recebe a porta
window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.tipo !== 'estrivisor-som-porta' || !e.ports || !e.ports[0]) return;
    const canal = e.data.canal === 'tela' ? 'tela' : 'musica';
    const recebe = esperandoPortaSom.get(canal);
    if (recebe) { esperandoPortaSom.delete(canal); recebe(e.ports[0]); }
    else { try { e.ports[0].close(); } catch (x) { /* ninguém esperando */ } }
});

const somAtivo = new Map(); // canal -> { ctx, no, comp, ganho, faixa, nome }
function aplicarPrefsSom() {
    const s = somAtivo.get('musica');
    if (!s) return;
    const t = s.ctx.currentTime;
    // Volume automático: comprime os picos e sobe um pouco o resto (músicas altas e baixas ficam parecidas).
    s.comp.threshold.setValueAtTime(prefsSom.auto ? -24 : 0, t);
    s.comp.ratio.setValueAtTime(prefsSom.auto ? 3 : 1, t);
    s.ganho.gain.setTargetAtTime((prefsSom.volume / 100) * (prefsSom.auto ? 1.4 : 1), t, 0.05);
}
const trocadoSom = () => Object.assign(new Error('Trocado por um pedido mais novo.'), { trocado: true });
const tentativaSom = { musica: 0, tela: 0 }; // pedido mais novo de cada canal (clique duplo, troca rápida de programa)
async function iniciarSom(canal, pedido) {
    if (!vozConectada()) throw new Error('Entre num canal de voz primeiro.');
    if (!(await temSomNativo())) throw new Error('A captura de som por programa não está disponível neste PC.');
    const minha = ++tentativaSom[canal];
    const antigo = () => minha !== tentativaSom[canal];
    await pararSomCanal(canal, false);
    if (antigo()) throw trocadoSom();
    let recebe = null;
    const chegou = new Promise((ok, falha) => {
        recebe = ok;
        esperandoPortaSom.set(canal, ok);
        setTimeout(() => { if (esperandoPortaSom.get(canal) === ok) { esperandoPortaSom.delete(canal); falha(new Error('O som não chegou do Windows.')); } }, 4000);
    });
    chegou.catch(() => {}); // o erro é tratado abaixo
    const r = await window.electronAPI.somIniciar({ canal, ...pedido });
    if (!r || !r.ok) { if (esperandoPortaSom.get(canal) === recebe) esperandoPortaSom.delete(canal); throw new Error((r && r.erro) || 'Não consegui capturar o som.'); }
    let ctx = null;
    try {
        const porta = await chegou;
        if (antigo()) { try { porta.close(); } catch (x) { /* nada */ } throw trocadoSom(); }
        if (!vozConectada()) throw new Error('Você saiu da chamada.');
        ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
        await ctx.audioWorklet.addModule('tocador-som.js');
        const no = new AudioWorkletNode(ctx, 'tocador-som', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
        no.port.postMessage({ tipo: 'porta' }, [porta]);
        const comp = ctx.createDynamicsCompressor();
        comp.knee.value = 12; comp.attack.value = 0.005; comp.release.value = 0.25;
        comp.threshold.value = 0; comp.ratio.value = 1;
        const ganho = ctx.createGain();
        const destino = ctx.createMediaStreamDestination();
        destino.channelCount = 2;
        no.connect(comp); comp.connect(ganho); ganho.connect(destino);
        if (ctx.state === 'suspended') await ctx.resume();
        const faixa = destino.stream.getAudioTracks()[0];
        const fonte = canal === 'tela' ? LivekitClient.Track.Source.ScreenShareAudio : LivekitClient.Track.Source.Unknown;
        await roomVoz.localParticipant.publishTrack(faixa, {
            name: canal === 'tela' ? NOME_FAIXA_SOM_TELA : NOME_FAIXA_MUSICA,
            source: fonte,
            dtx: false, red: false, forceStereo: true,
            audioPreset: { maxBitrate: 128000 }
        });
        if (antigo()) { // outro pedido começou enquanto publicava: este sai sem mexer no novo
            try { await roomVoz.localParticipant.unpublishTrack(faixa, true); } catch (x) { /* já saiu */ }
            throw trocadoSom();
        }
        somAtivo.set(canal, { ctx, no, comp, ganho, faixa, nome: r.nome });
        if (canal === 'musica') aplicarPrefsSom();
    } catch (e) {
        if (ctx) ctx.close().catch(() => {});
        if (!antigo()) window.electronAPI.somParar(canal).catch(() => {}); // só para a captura se ela ainda é deste pedido
        throw e;
    }
    atualizarIndicadorSom();
    atualizarSubMembrosVoz();
    return r;
}
async function pararSomCanal(canal, avisarSistema = true) {
    const s = somAtivo.get(canal);
    somAtivo.delete(canal);
    if (avisarSistema) tentativaSom[canal]++; // parou (clique, saiu da chamada): um início que estava a caminho desiste
    if (avisarSistema && window.electronAPI && typeof window.electronAPI.somParar === 'function') window.electronAPI.somParar(canal).catch(() => {});
    if (!s) return;
    try { s.no.port.postMessage({ tipo: 'parar' }); } catch (e) { /* já parou */ }
    try { if (roomVoz) await roomVoz.localParticipant.unpublishTrack(s.faixa, true); } catch (e) { /* já saiu */ }
    try { s.faixa.stop(); } catch (e) { /* já parou */ }
    try { await s.ctx.close(); } catch (e) { /* já fechou */ }
    atualizarIndicadorSom();
    atualizarSubMembrosVoz();
}
function atualizarIndicadorSom() {
    const b = document.getElementById('btn-som-rodape');
    const s = somAtivo.get('musica');
    b.classList.toggle('ativo', Boolean(s));
    b.title = s ? `Transmitindo o som de ${s.nome} (clique pra parar ou mudar)` : 'Transmitir o som de um programa (música, vídeo) pra chamada';
}
if (window.electronAPI && typeof window.electronAPI.aoSomParou === 'function') {
    window.electronAPI.aoSomParou(({ canal, motivo }) => { pararSomCanal(canal, false); if (motivo) mostrarNotificacao('🎵 ' + motivo, 'info'); });
}
const ICONES_PROGRAMA = { msedge: '🌐', chrome: '🌐', firefox: '🦊', opera: '🌐', brave: '🦁', vivaldi: '🌐', spotify: '🟢', vlc: '🔶' };
async function comecarMusica(pedido) {
    try {
        const r = await iniciarSom('musica', pedido);
        mostrarNotificacao(`🎵 Transmitindo o som de ${r.nome} pra chamada.` + (/^(msedge|chrome|firefox|opera|brave|vivaldi)$/i.test(r.nome) ? ' Tudo que tocar nesse navegador vai junto (todas as abas).' : ''), 'info');
    } catch (e) { if (!e.trocado) mostrarNotificacao('Não consegui transmitir o som: ' + e.message); }
}
async function abrirMenuSom(x, y) {
    if (!vozConectada()) return mostrarNotificacao('Entre num canal de voz pra transmitir som.');
    if (!(await temSomNativo())) return mostrarNotificacao('Transmitir o som de um programa precisa do Windows 10 (versão 2004 ou mais nova, atualizado) ou do Windows 11.');
    let programas = [];
    if (!somAtivo.has('musica')) {
        try { programas = await window.electronAPI.somProgramas(); } catch (e) { programas = []; }
        if (!Array.isArray(programas)) programas = [];
    }
    abrirMenu(x, y, () => {
        const itens = [];
        const a = somAtivo.get('musica');
        if (a) {
            itens.push({ titulo: '🎵 Transmitindo o som de ' + a.nome });
            itens.push({ id: 'parar', rotulo: '⏹ Parar de transmitir o som', perigo: true, acao: () => pararSomCanal('musica') });
        } else {
            itens.push({ titulo: 'Transmitir o som de:' });
            programas.forEach((p) => {
                const nome = String(p.nome || '').slice(0, 40), titulo = String(p.titulo || '').slice(0, 50);
                itens.push({ id: 'p-' + p.id, rotulo: `${ICONES_PROGRAMA[nome.toLowerCase()] || '🪟'} ${nome}${titulo ? ' — ' + titulo : ''}`, acao: () => comecarMusica({ fonte: 'programa', id: String(p.id) }) });
            });
            if (!programas.length) itens.push({ id: 'nada', rotulo: 'Nenhum programa com janela aberta', desabilitado: true, acao: () => {} });
            itens.push({ separador: true });
            itens.push({ id: 'pc', rotulo: '🖥️ Todo o computador (sem o Estrivisor)', acao: () => comecarMusica({ fonte: 'pc' }) });
        }
        itens.push({ separador: true });
        itens.push({ id: 'volume', rotulo: `🔉 Volume da música: ${prefsSom.volume}%`, submenu: () => [50, 75, 100, 125, 150, 200].map((v) => ({ rotulo: `${v}%`, marcado: prefsSom.volume === v, acao: () => { prefsSom.volume = v; salvarPrefsSom(); aplicarPrefsSom(); } })) });
        itens.push({ id: 'auto', rotulo: 'Volume automático (iguala músicas altas e baixas)', chave: prefsSom.auto, mantemAberto: true, acao: () => { prefsSom.auto = !prefsSom.auto; salvarPrefsSom(); aplicarPrefsSom(); } });
        return { cabecalho: '🎵 Transmitir som', itens };
    });
}
document.getElementById('btn-som-rodape').addEventListener('click', (e) => { const r = e.currentTarget.getBoundingClientRect(); abrirMenuSom(r.left, r.top); });
// Sem o módulo (celular, Windows antigo): esconde o botão e deixa só "som do computador" na transmissão.
temSomNativo().then((ok) => {
    document.getElementById('btn-som-rodape').style.display = ok ? '' : 'none';
    const sel = document.getElementById('select-som-tela');
    const opProg = sel.querySelector('option[value="programa"]'), opPc = sel.querySelector('option[value="pc"]');
    if (!ok) {
        if (opProg) opProg.remove();
        if (opPc) opPc.textContent = '🔊 Som do computador';
        if (!sel.value) sel.value = 'pc';
    }
});

// ---------- Prévia da transmissão (uma "foto" pequena pra quem olha o seu nome na lista) ----------
let timerPrevia = null;
let enviandoPrevia = false; // uma de cada vez (rede lenta: não empilha uma a cada 10 s)
async function enviarPreviaDaTela() {
    if (enviandoPrevia) return;
    enviandoPrevia = true;
    try { await fazerPreviaDaTela(); } finally { enviandoPrevia = false; }
}
async function fazerPreviaDaTela() {
    if (!transmitindoAgora || !vozConectada() || !servidorAtual.id || (canalVozAtual && canalVozAtual.chamada)) return;
    const pub = roomVoz.localParticipant.getTrackPublication(LivekitClient.Track.Source.ScreenShare);
    const mst = pub && pub.videoTrack && pub.videoTrack.mediaStreamTrack;
    if (!mst || mst.readyState !== 'live') return;
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.srcObject = new MediaStream([mst]);
    try {
        // Sem imagem em 3 s (janela minimizada, vídeo travado): desiste desta vez em vez de ficar esperando pra sempre.
        const limite = (p) => Promise.race([p, new Promise((_, falha) => setTimeout(() => falha(new Error('sem imagem')), 3000))]);
        await limite(v.play());
        await limite(new Promise((ok) => (v.readyState >= 2 && v.videoWidth ? ok() : v.addEventListener('loadeddata', ok, { once: true }))));
        // 640 de largura (nítida no perfil); se a imagem ficar pesada demais, manda uma menor.
        let base64 = '';
        for (const [largura, qualidade] of [[640, 0.62], [480, 0.5], [320, 0.5]]) {
            const altura = Math.max(1, Math.round(largura * (v.videoHeight || 9) / (v.videoWidth || 16)));
            const c = document.createElement('canvas'); c.width = largura; c.height = Math.min(altura, Math.round(largura * 0.75));
            c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
            base64 = c.toDataURL('image/jpeg', qualidade).split(',')[1] || '';
            if (base64.length < 150000) break;
        }
        if (base64 && base64.length < 150000) await api('POST', `/servidores/${servidorAtual.id}/previa-tela`, { imagem: base64 });
    } catch (e) { /* sem prévia dessa vez: tenta na próxima */ }
    finally { v.pause(); v.srcObject = null; }
}
function controlarPreviaDaTela(ativa) {
    clearInterval(timerPrevia); timerPrevia = null;
    if (ativa) {
        setTimeout(enviarPreviaDaTela, 2500); // a primeira logo que a transmissão começa
        timerPrevia = setInterval(enviarPreviaDaTela, 10000);
    } else if (servidorAtual.id) {
        api('POST', `/servidores/${servidorAtual.id}/previa-tela`, { imagem: null }).catch(() => {});
    }
}

function marcarTransmissao(ativa) {
    const mudou = transmitindoAgora !== ativa;
    transmitindoAgora = ativa;
    if (mudou) { controlarPreviaDaTela(ativa); fazerPing(); } // "AO VIVO" pros outros sem esperar o próximo aviso
    document.getElementById('btn-transmitir-voz').style.display = ativa ? 'none' : 'inline-block';
    document.getElementById('btn-parar-voz').style.display = ativa ? 'inline-block' : 'none';
    if (!ativa) previaPedida = false;
    atualizarBarraNoAr();
    document.getElementById('select-qualidade').disabled = ativa;
    document.getElementById('btn-tela-rodape').classList.toggle('ativo', ativa);
    atualizarPresencaDiscord();
    renderizarPalcoLigacao();
}

// Linha de cima enquanto transmite: o que está no ar, trocar, prévia e parar.
function atualizarBarraNoAr() {
    const noAr = transmitindoAgora && Boolean(fonteTransmitida);
    document.getElementById('barra-controles-voz').classList.toggle('ao-vivo', noAr);
    if (!noAr) return;
    const nome = nomeDaFonteNoAr();
    const el = document.getElementById('no-ar-fonte'); el.textContent = nome; el.parentElement.title = 'Transmitindo ' + (fonteTransmitida.nome || nome);
    const som = document.getElementById('no-ar-som'); som.textContent = fonteTransmitida.som || ''; som.title = 'Para mudar o som, pare a transmissão e escolha antes de começar de novo.';
    const b = document.getElementById('btn-previa-minha'); const escondida = minhaTelaEscondida();
    b.textContent = escondida ? 'Ver prévia' : 'Esconder prévia';
    b.style.display = escondida && [...tiles.values()].every((i) => i.ehVoce && i.origem === 'tela') ? 'none' : ''; // aí o botão está no cartão
    b.title = escondida ? 'Mostrar aqui o que você está transmitindo' : 'Esconde só aqui. Os outros continuam vendo.';
}
function nomeDaFonteNoAr() { return limparTituloJanela(fonteTransmitida && fonteTransmitida.nome) || 'a tela'; }
document.getElementById('btn-previa-minha').addEventListener('click', () => definirEsconderMinhaTela(!minhaTelaEscondida()));
// Trocar: a mesma lista de antes, num menu. Escolher faz o que a lista fazia (troca a transmissão na hora).
document.getElementById('btn-trocar-fonte').addEventListener('click', async (e) => {
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect(); const sel = document.getElementById('select-fontes');
    try { await listarJanelasDoSistema(); } catch (err) { return mostrarNotificacao('Erro ao atualizar a lista: ' + err.message); }
    if (!transmitindoAgora) return;
    const atual = fonteTransmitida && fonteTransmitida.id; const encurtar = (t, n) => (t.length > n ? t.slice(0, n - 1).replace(/…$/, '').trimEnd() + '…' : t);
    const item = ([id, nome]) => ({ id: 'fonte', rotulo: encurtar(limparTituloJanela(nome), 42) || 'Sem nome', dica: nome, marcado: id === atual, acao: () => { if (id === atual) return; sel.value = id; sel.dispatchEvent(new Event('change')); } });
    const todas = [...nomesDasFontes]; const telas = todas.filter(([id]) => /^screen:/.test(id)); const janelas = todas.filter(([id]) => !/^screen:/.test(id));
    abrirMenu(r.left, r.bottom + 4, () => ({ cabecalho: 'Transmitir outra coisa', itens: [...telas.map(item), ...(telas.length && janelas.length ? [{ separador: true }] : []), ...janelas.map(item)] }));
});

async function comecarTransmissao() {
    try {
        await iniciarTransmissao();
        marcarTransmissao(true);
        return true;
    } catch (err) {
        console.error(err);
        mostrarNotificacao('Erro ao transmitir: ' + err.message);
        return false;
    }
}

async function encerrarTransmissao() {
    try { await pararTransmissao(); } catch (err) { mostrarNotificacao('Erro ao parar a transmissão: ' + err.message); }
    marcarTransmissao(false);
}

document.getElementById('btn-transmitir-voz').addEventListener('click', comecarTransmissao);
document.getElementById('btn-parar-voz').addEventListener('click', encerrarTransmissao);

// ---------- Diagnóstico (FPS / limitação) ----------
// Com simulcast há vários relatórios de vídeo (um por camada); fica com o da
// maior resolução, que é o que vale pra quem assiste.
function escolherRelatorioDeVideo(relatorios) {
    let melhor = null;
    relatorios.forEach((r) => {
        if (r.type !== 'outbound-rtp' || r.kind !== 'video') return;
        const pontos = (r.frameWidth || 0) * (r.frameHeight || 0);
        const atual = melhor ? (melhor.frameWidth || 0) * (melhor.frameHeight || 0) : -1;
        if (pontos > atual) melhor = r;
    });
    return melhor;
}

// "H264 (GPU)" = codificando na placa de vídeo; "(CPU)" = no processador.
// Sem a informação do navegador, mostra só o que ele disser (ou nada).
function descreverCodificador(r, mimeType) {
    const codec = mimeType ? String(mimeType).replace(/^video\//i, '').toUpperCase() : '';
    let onde = '';
    if (r.powerEfficientEncoder === true) onde = 'GPU';
    else if (r.powerEfficientEncoder === false) onde = 'CPU';
    else if (r.encoderImplementation) onde = String(r.encoderImplementation).slice(0, 24);
    if (codec && onde) return `${codec} (${onde})`;
    return codec || onde;
}

// O que aparece no quadro: só o que interessa. O texto técnico fica ao passar o mouse.
function resumoDiagnostico(r) {
    const partes = [];
    if (r.frameHeight) partes.push(r.frameHeight + 'p');
    if (r.framesPerSecond !== undefined) partes.push(Math.round(r.framesPerSecond) + ' FPS');
    const aviso = { cpu: '⚠️ PC no limite', bandwidth: '⚠️ Internet no limite' }[r.qualityLimitationReason];
    if (aviso) partes.push(aviso);
    return partes.join(' · ');
}
let ultimoDiagnostico = { resumo: '', completo: '' };
function mostrarDiagnostico(el) { if (el) { el.textContent = ultimoDiagnostico.resumo; el.title = ultimoDiagnostico.completo; } }

function textoDiagnostico(r, mimeType) {
    const fps = r.framesPerSecond !== undefined ? Math.round(r.framesPerSecond) : '—';
    const tamanho = r.frameWidth && r.frameHeight ? `${r.frameWidth}×${r.frameHeight}` : '—';
    const mapa = { none: 'nenhuma ✅', cpu: 'CPU ⚠️', bandwidth: 'banda ⚠️', other: 'outra' };
    const limitacao = mapa[r.qualityLimitationReason] || r.qualityLimitationReason || '—';
    const codificador = descreverCodificador(r, mimeType);
    return `· ${tamanho} · FPS: ${fps}${codificador ? ' · ' + codificador : ''} · Limitação: ${limitacao}`;
}

function iniciarDiagnostico(publicacao) {
    pararDiagnostico();
    intervaloDiagnostico = setInterval(async () => {
        try {
            const sender = publicacao.track && publicacao.track.sender;
            if (!sender) return;
            const relatorios = await sender.getStats();
            const relatorio = escolherRelatorioDeVideo(relatorios);
            if (!relatorio) return;
            // O nome do codec (ex.: video/H264) vem num relatório separado, ligado pelo id.
            const codecs = new Map();
            relatorios.forEach((r) => { if (r.type === 'codec') codecs.set(r.id, r.mimeType); });
            ultimoDiagnostico = { resumo: resumoDiagnostico(relatorio), completo: textoDiagnostico(relatorio, codecs.get(relatorio.codecId)).replace(/^· /, '') };
            mostrarDiagnostico(document.getElementById('diagnostico-' + idTileLocal));
        } catch (err) { /* silencioso */ }
    }, 2000);
}
function pararDiagnostico() {
    if (intervaloDiagnostico) { clearInterval(intervaloDiagnostico); intervaloDiagnostico = null; }
    ultimoDiagnostico = { resumo: '', completo: '' };
}

// ---------- Microfone ----------
// O botão do microfone no rodapé mostra o estado de verdade:
//   fora de um canal de voz -> apagado   |   ligado -> verde   |   desligado -> vermelho com risco
// (Antes ele não voltava ao "desligado" ao sair do canal, então no canal seguinte parecia
//  ligado sem estar — e nunca dava pra ver direito o estado.)
function atualizarBotaoMicrofone() {
    const btn = document.getElementById('btn-microfone-rodape');
    const naVoz = vozConectada();
    btn.disabled = !naVoz;
    btn.classList.toggle('ativo', naVoz && microfoneAtivo);
    btn.classList.toggle('mudo', naVoz && !microfoneAtivo);
    btn.title = !naVoz
        ? 'Entre num canal de voz pra usar o microfone'
        : (microfoneAtivo ? 'Microfone LIGADO — clique pra desligar' : 'Microfone DESLIGADO — clique pra ligar');
}

async function alternarMicrofone(btn) {
    if (!vozConectada()) return;
    try {
        microfoneAtivo = !microfoneAtivo;
        if (!microfoneAtivo) { micEsperandoAparelho = false; clearTimeout(refazerDepois); }
        await naFilaDoMicrofone(async () => {
            if (!vozConectada()) return;
            const lp = roomVoz.localParticipant;
            if (microfoneAtivo && microfoneMorto()) {
                // O microfone tinha caído e ficou "morto" na chamada: em vez de só desmutar o morto, monta um novo.
                // (Só mudo — por você ou pelo dono do servidor — não conta: aí é só desmutar, sem remontar.)
                await tirarMicrofonesDaChamada();
            }
            const opcoes = microfoneAtivo ? opcoesCapturaMicrofone() : undefined;
            if (opcoes && opcoes.deviceId && !(await microfoneConectado(opcoes.deviceId))) delete opcoes.deviceId;
            await lp.setMicrophoneEnabled(microfoneAtivo, opcoes, microfoneAtivo ? opcoesPublicacaoAudio() : undefined);
            if (microfoneAtivo) { await garantirUmMicrofone(); await aplicarFiltroRuidoNaChamada(); }
        });
        if (btn) {
            btn.textContent = microfoneAtivo ? '🎤 Desativar microfone' : '🎤 Ativar microfone';
            btn.classList.toggle('ativo', microfoneAtivo);
        }
    } catch (err) {
        microfoneAtivo = !microfoneAtivo;
        mostrarNotificacao('Erro ao ativar microfone: ' + err.message);
        atualizarBotaoMicrofone();
        atualizarListaMembros();
        return;
    }
    tocarSomApp(microfoneAtivo ? 'micLigado' : 'micDesligado');
    atualizarBotaoMicrofone();
    atualizarListaMembros();
}
document.getElementById('btn-microfone-rodape').addEventListener('click', () => alternarMicrofone(null));

// ---------- Áudio de cada pessoa: volume, silenciar ----------
// Quem VOCÊ silenciou (só você deixa de ouvir; vale até fechar o app).
const silenciadosPorIdentidade = new Set();

// Único lugar que decide o volume e o "mudo" dos elementos de áudio de uma pessoa:
// mudo = você ensurdeceu tudo OU silenciou essa pessoa.
function aplicarAudioDePessoa(identity) {
    const entrada = elementosAudioPorIdentidade.get(identity);
    if (!entrada) return;
    garantirEntradaAudio(identity);
    const volumes = volumesPorIdentidade.get(identity);
    const mudo = surdoAtivo || silenciadosPorIdentidade.has(identity);
    const telaEscondida = telaDePessoaEscondida(identity); // você escondeu a transmissão dela: o som dela também some
    ['microfone', 'compartilhamento', 'musica'].forEach((tipo) => {
        entrada[tipo].forEach((el) => aplicarVolumeNoElemento(el, volumes[tipo], mudo || (tipo === 'compartilhamento' && telaEscondida)));
    });
}

// Garante que o áudio de uma pessoa está tocando (elemento não pausado, volume/mudo no lugar).
function retomarAudioDe(identity) {
    const entrada = elementosAudioPorIdentidade.get(identity);
    if (!entrada) return;
    aplicarAudioDePessoa(identity);
    ['microfone', 'compartilhamento', 'musica'].forEach((tipo) => entrada[tipo].forEach((el) => { if (el.paused) el.play().catch(() => {}); }));
}
// "Não estou ouvindo fulano": cancela e refaz a assinatura do áudio de todo mundo, sem sair da chamada.
async function refazerAudioDosOutros() {
    if (!vozConectada()) return mostrarNotificacao('Entre num canal de voz primeiro.');
    const sala = roomVoz;
    try { await sala.startAudio(); } catch (e) { /* sem problema */ }
    const pubs = [];
    sala.remoteParticipants.forEach((p) => p.audioTrackPublications.forEach((pub) => pubs.push(pub)));
    for (const pub of pubs) { try { pub.setSubscribed(false); } catch (e) { /* segue */ } }
    await new Promise((ok) => setTimeout(ok, 400));
    for (const pub of pubs) { try { pub.setSubscribed(true); } catch (e) { /* segue */ } }
    sala.remoteParticipants.forEach((p) => retomarAudioDe(p.identity));
    mostrarNotificacao('Áudio dos outros refeito.', 'info');
}

// Recarrega só o áudio de UMA pessoa (o mesmo que sair e entrar, mas sem sair).
async function refazerAudioDe(identity, nome) {
    if (!vozConectada()) return;
    const p = roomVoz.remoteParticipants.get(identity);
    if (!p) return;
    const pubs = [...p.audioTrackPublications.values()];
    for (const pub of pubs) { try { pub.setSubscribed(false); } catch (e) { /* segue */ } }
    await new Promise((ok) => setTimeout(ok, 400));
    for (const pub of pubs) { try { pub.setSubscribed(true); } catch (e) { /* segue */ } }
    setTimeout(() => retomarAudioDe(identity), 600);
    mostrarNotificacao(`Som de ${nome || 'quem você escolheu'} refeito.`, 'info');
}

function alternarSilencioDe(identity) {
    if (silenciadosPorIdentidade.has(identity)) silenciadosPorIdentidade.delete(identity);
    else silenciadosPorIdentidade.add(identity);
    garantirEntradaAudio(identity);
    aplicarAudioDePessoa(identity);
    atualizarListaMembros(); // mostra/esconde o 🔇 ao lado do nome
    return silenciadosPorIdentidade.has(identity);
}

// O número mostrado (0–200%) é a posição do controle. Até 100% o volume real segue uma curva (ao quadrado),
// que dá passos mais finos nos volumes baixos, onde o ouvido mais percebe a diferença.
// 100% é o volume original, 0% é mudo e 200% é o dobro (+6 dB, como o "200%" do Discord).
function ganhoDoVolume(porcento) {
    const p = Math.min(VOLUME_MAXIMO, Math.max(0, Number(porcento) || 0)) / 100;
    return p <= 1 ? p * p : p;
}

// ---------- Reforço acima de 100% ----------
// O elemento de áudio continua ligado (mudo) só pra o Chromium entregar o som da chamada ao Web Audio;
// o som sai pelo reforço: fonte -> ganho -> limitador (segura os picos, sem estourar) -> saída escolhida.
let contextoReforco = null, limitadorReforco = null;
const reforcos = new Map(); // elemento -> { fonte, ganho, stream }
function pegarContextoReforco() {
    if (!contextoReforco || contextoReforco.state === 'closed') {
        contextoReforco = new AudioContext({ latencyHint: 'interactive' });
        limitadorReforco = contextoReforco.createDynamicsCompressor();
        limitadorReforco.threshold.value = -3; limitadorReforco.knee.value = 3; limitadorReforco.ratio.value = 20;
        limitadorReforco.attack.value = 0.002; limitadorReforco.release.value = 0.1;
        limitadorReforco.connect(contextoReforco.destination);
        trocarSaidaDoReforco();
    }
    if (contextoReforco.state === 'suspended') contextoReforco.resume().catch(() => {});
    return contextoReforco;
}
function trocarSaidaDoReforco() {
    if (!contextoReforco || typeof contextoReforco.setSinkId !== 'function') return;
    contextoReforco.setSinkId(prefsAudio.saidaId || '').catch(() => {});
}
function desfazerReforco(el) {
    const r = reforcos.get(el);
    if (!r) return;
    reforcos.delete(el);
    try { r.fonte.disconnect(); r.ganho.disconnect(); } catch (e) { /* já saiu */ }
    if (!reforcos.size && contextoReforco) { contextoReforco.close().catch(() => {}); contextoReforco = null; limitadorReforco = null; }
}
// O LiveKit, ao religar o áudio de alguém (reconexão, troca de trilha), DESMUTA o elemento de áudio por conta
// própria. Com o reforço ligado, aí o som saía duas vezes: pelo elemento (100%) e pelo reforço, com um
// atrasinho entre os dois (voz duplicada, com cara de robô). Agora:
//   - se alguém desmutar um elemento reforçado, ele é mutado de novo na hora;
//   - a cada 2 s, os reforçados são conferidos (trilha trocada = refaz o reforço).
let vigiaReforcos = null;
function vigiarElementoReforcado(el) {
    if (!el.__vigiaReforco) {
        el.__vigiaReforco = () => { if (reforcos.has(el) && !el.muted) el.muted = true; };
        el.addEventListener('volumechange', el.__vigiaReforco);
    }
    if (!vigiaReforcos) {
        vigiaReforcos = setInterval(() => {
            if (!reforcos.size) { clearInterval(vigiaReforcos); vigiaReforcos = null; return; }
            [...reforcos.entries()].forEach(([elem, r]) => {
                if (!elem.isConnected && !elem.srcObject) { desfazerReforco(elem); return; }
                aplicarVolumeNoElemento(elem, r.porcento, false);
            });
        }, 2000);
    }
}
function aplicarVolumeNoElemento(el, porcento, mudo) {
    const ganho = ganhoDoVolume(porcento);
    const stream = el.srcObject;
    const temSom = stream && typeof stream.getAudioTracks === 'function' && stream.getAudioTracks().length > 0;
    if (mudo || ganho <= 1 || !temSom) {
        desfazerReforco(el);
        el.volume = Math.min(1, ganho);
        el.muted = mudo;
        return;
    }
    let r = reforcos.get(el);
    const trilha = stream.getAudioTracks()[0];
    try {
        // Refaz o reforço se a trilha mudou: o LiveKit troca a trilha DENTRO do mesmo MediaStream quando
        // reconecta, e o reforço antigo ficava preso na trilha velha.
        if (!r || r.stream !== stream || r.trilha !== trilha || trilha.readyState === 'ended') {
            desfazerReforco(el);
            const ctx = pegarContextoReforco();
            const fonte = ctx.createMediaStreamSource(new MediaStream([trilha]));
            const no = ctx.createGain();
            fonte.connect(no); no.connect(limitadorReforco);
            r = { fonte, ganho: no, stream, trilha };
            reforcos.set(el, r);
        }
        r.porcento = porcento;
        r.ganho.gain.setTargetAtTime(ganho, r.ganho.context.currentTime, 0.03);
        el.volume = 1;
        el.muted = true; // o som sai pelo reforço (sem isso, tocaria duas vezes)
        vigiarElementoReforcado(el);
    } catch (e) {
        // Sem Web Audio: fica no máximo normal (100%).
        desfazerReforco(el);
        el.volume = 1; el.muted = false;
    }
}

// Muda o volume (inteiro de 0 a 200) de "microfone" (voz), "compartilhamento" (som da tela) ou "musica" de
// uma pessoa, aplica na hora, guarda e atualiza todos os controles que mostram esse volume.
function definirVolume(identity, tipo, valor) {
    let n = Math.round(Number(valor));
    if (!Number.isFinite(n)) return null;
    n = Math.min(VOLUME_MAXIMO, Math.max(0, n));
    garantirEntradaAudio(identity);
    volumesPorIdentidade.get(identity)[tipo] = n;
    aplicarAudioDePessoa(identity);
    salvarVolumes();
    sincronizarControlesVolume(identity, tipo, n);
    return n;
}

function sincronizarControlesVolume(identity, tipo, n) {
    document.querySelectorAll('.controle-volume').forEach((c) => {
        if (c.dataset.identidade !== identity || c.dataset.tipo !== tipo) return;
        c.querySelector('input[type=range]').value = String(n);
        const campo = c.querySelector('input[type=number]');
        if (document.activeElement !== campo) campo.value = String(n);
        const mudo = c.querySelector('.btn-mudo-vol');
        if (mudo) mudo.textContent = n === 0 ? '🔇' : '🔊';
    });
}

// Mexe no volume da VOZ da pessoa de 5 em 5.
function ajustarVolumeDaVoz(identity, delta) {
    garantirEntradaAudio(identity);
    return definirVolume(identity, 'microfone', volumesPorIdentidade.get(identity).microfone + delta);
}

// ---------- Ensurdecer (mutar todo áudio recebido, de uma vez) ----------
let surdoAtivo = false;
document.getElementById('btn-surdo-rodape').addEventListener('click', () => {
    surdoAtivo = !surdoAtivo;
    const btn = document.getElementById('btn-surdo-rodape');
    btn.textContent = surdoAtivo ? '🔇' : '🔊';
    btn.classList.toggle('mudo', surdoAtivo);
    btn.title = surdoAtivo ? 'Reativar áudio recebido' : 'Silenciar áudio recebido';
    elementosAudioPorIdentidade.forEach((_, identity) => aplicarAudioDePessoa(identity));
    renderizarPalcoLigacao();
    tocarSomApp(surdoAtivo ? 'surdoLigado' : 'surdoDesligado');
    enviarEstadoFlutuante();
});

// ---------- Câmera ----------
let cameraAtiva = false;
let idTileCamera = null;
document.getElementById('btn-camera-rodape').addEventListener('click', async () => {
    if (!vozConectada()) return;
    const btn = document.getElementById('btn-camera-rodape');
    try {
        cameraAtiva = !cameraAtiva;
        const publicacao = await roomVoz.localParticipant.setCameraEnabled(cameraAtiva, undefined, { videoCodec: codecEscolhido(), backupCodec: false });
        btn.classList.toggle('ativo', cameraAtiva);
        if (cameraAtiva && publicacao && publicacao.videoTrack) {
            idTileCamera = publicacao.trackSid;
            const el = publicacao.videoTrack.attach();
            adicionarTile(idTileCamera, el, roomVoz.localParticipant.name || roomVoz.localParticipant.identity, true, { identidade: roomVoz.localParticipant.identity, origem: 'camera' });
        } else if (!cameraAtiva && idTileCamera) {
            // O evento TrackUnsubscribed só dispara pra faixas dos OUTROS —
            // o tile da própria câmera a gente remove na mão.
            removerTile(idTileCamera);
            idTileCamera = null;
        }
    } catch (err) {
        cameraAtiva = !cameraAtiva;
        mostrarNotificacao('Erro ao ativar câmera: ' + err.message);
    }
});

// ---------- Atalho rápido de tela ----------
document.getElementById('btn-tela-rodape').addEventListener('click', async () => {
    if (!vozConectada()) return mostrarNotificacao('Entre num canal de voz primeiro.');
    if (transmitindoAgora) return encerrarTransmissao();
    // Nunca transmite "no escuro": sem uma tela/janela escolhida, leva a pessoa até a lista.
    if (!document.getElementById('select-fontes').value) {
        document.getElementById('area-voz').classList.add('escolhendo-tela'); // na ligação, a lista fica escondida até pedir
        entrarCanalVoz(canalVozAtual); // mostra a área de voz, onde fica a lista
        document.getElementById('select-fontes').focus();
        return mostrarNotificacao('Escolha na lista a tela ou a janela que você quer transmitir.', 'info');
    }
    await comecarTransmissao();
});

// ---------- Mostrar/esconder coluna de membros ----------
// Botão 👥 no canto de cima (sempre) e na barra da chamada. A escolha fica salva. Sem escolha salva, a lista
// some sozinha com a janela estreita (menos de 1100 px), pra sobrar espaço pro chat e pras transmissões.
// No celular a lista é a gaveta da direita: lá nada disso vale.
const CHAVE_MEMBROS = 'estrivisor_membros';
const LARGURA_MINIMA_MEMBROS = 1100;
function ehCelular() { return document.documentElement.classList.contains('celular') || document.body.classList.contains('celular'); }
function escolhaMembros() { try { return localStorage.getItem(CHAVE_MEMBROS); } catch (e) { return null; } }
function aplicarVisibilidadeMembros() {
    if (ehCelular()) { document.body.classList.remove('membros-escondidos'); return; }
    const escolha = escolhaMembros();
    const esconder = escolha === 'esconder' || (escolha !== 'mostrar' && window.innerWidth < LARGURA_MINIMA_MEMBROS);
    document.body.classList.toggle('membros-escondidos', esconder);
    ['btn-membros-rodape', 'btn-membros-topo'].forEach((id) => { const b = document.getElementById(id); if (b) { b.classList.toggle('ativo', !esconder); b.setAttribute('aria-pressed', String(!esconder)); } });
}
function alternarMembros() {
    const vaiEsconder = !document.body.classList.contains('membros-escondidos');
    try { localStorage.setItem(CHAVE_MEMBROS, vaiEsconder ? 'esconder' : 'mostrar'); } catch (e) { /* só nesta sessão */ }
    aplicarVisibilidadeMembros();
}
document.getElementById('btn-membros-rodape').addEventListener('click', alternarMembros);
{ const b = document.getElementById('btn-membros-topo'); if (b) b.addEventListener('click', alternarMembros); }
window.addEventListener('resize', () => { if (!escolhaMembros()) aplicarVisibilidadeMembros(); });
aplicarVisibilidadeMembros();

// ---------- Soundboard (sons gerados na hora, sem arquivos externos) ----------
document.getElementById('btn-soundboard-rodape').addEventListener('click', () => {
    const painel = document.getElementById('painel-soundboard');
    painel.style.display = painel.style.display === 'flex' ? 'none' : 'flex';
});

document.getElementById('soundboard-fechar').addEventListener('click', () => { document.getElementById('painel-soundboard').style.display = 'none'; });

// Gera o som sinteticamente (Web Audio) e publica como uma faixa de áudio
// temporária na sala — assim todo mundo no canal escuta, sem precisar de
// nenhum arquivo .mp3 embutido no app.
async function tocarSomNaChamada(tipo) {
    if (!vozConectada()) return mostrarNotificacao('Entre num canal de voz primeiro.');
    const sala = roomVoz;

    const ctx = new AudioContext();
    const destino = ctx.createMediaStreamDestination();
    const agora = ctx.currentTime;

    function tom(freq, inicio, duracao, tipoOnda = 'sine', volume = 0.4) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = tipoOnda;
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(volume, agora + inicio);
        gain.gain.exponentialRampToValueAtTime(0.001, agora + inicio + duracao);
        osc.connect(gain).connect(destino);
        osc.start(agora + inicio);
        osc.stop(agora + inicio + duracao);
    }

    let duracaoTotal = 1;
    if (tipo === 'buzina') {
        tom(220, 0, 0.6, 'sawtooth', 0.5);
        tom(220, 0.6, 0.6, 'sawtooth', 0.5);
        duracaoTotal = 1.3;
    } else if (tipo === 'alarme') {
        for (let i = 0; i < 4; i++) tom(880, i * 0.25, 0.2, 'square', 0.35);
        duracaoTotal = 1.2;
    } else { // aplausos: ruído branco curto em rajadas
        for (let i = 0; i < 12; i++) tom(200 + Math.random() * 2000, i * 0.07, 0.08, 'triangle', 0.15);
        duracaoTotal = 1.0;
    }

    const trackBruta = destino.stream.getAudioTracks()[0];
    try {
        await sala.localParticipant.publishTrack(trackBruta, { name: 'soundboard' });
        avisarSomTocado();
    } catch (err) {
        ctx.close();
        return mostrarNotificacao('Não consegui tocar o som: ' + err.message);
    }

    setTimeout(async () => {
        try { await sala.localParticipant.unpublishTrack(trackBruta); } catch (e) {}
        ctx.close();
    }, (duracaoTotal + 0.3) * 1000);
}

document.querySelectorAll('#painel-soundboard button[data-som]').forEach(btn => {
    btn.addEventListener('click', () => tocarSomNaChamada(btn.dataset.som));
});

// ---------- Sons do servidor (soundboard compartilhado) ----------
// Cada servidor tem uma lista de sons curtos que qualquer membro toca na chamada (o servidor guarda os arquivos).
let sonsDoServidor = [];            // lista do servidor aberto
let sonsServidorId = null;
const cacheSons = new Map();        // "servidor/id" -> Promise<Uint8Array dos bytes do arquivo>
let tocandoSomServidor = false;

function desenharSonsDoServidor() {
    const caixa = document.getElementById('sons-servidor');
    caixa.innerHTML = '';
    if (sonsServidorId !== servidorAtual.id) return; // lista de outro servidor: espera carregar a certa
    const eu = obterIdentidadeUsuario();
    const souDono = servidorAtual.souDono === true;
    sonsDoServidor.forEach((som) => {
        const linha = document.createElement('div');
        linha.className = 'som-linha';
        const tocar = document.createElement('button');
        tocar.className = 'tocar'; tocar.type = 'button';
        tocar.textContent = '🔊 ' + som.nome;
        tocar.title = `${som.nome} · enviado por ${som.porNome || '?'} · ${som.segundos.toFixed(1).replace('.', ',')} s`;
        tocar.addEventListener('click', () => tocarSomDoServidor(som));
        linha.appendChild(tocar);
        if (som.por === eu || souDono) {
            const ap = document.createElement('button');
            ap.className = 'apagar'; ap.type = 'button'; ap.textContent = '✕'; ap.title = 'Apagar este som do servidor';
            ap.addEventListener('click', () => apagarSomDoServidor(som));
            linha.appendChild(ap);
        }
        caixa.appendChild(linha);
    });
}
async function carregarSonsDoServidor() {
    const id = servidorAtual.id;
    if (!id) { sonsDoServidor = []; desenharSonsDoServidor(); return; }
    try {
        const d = await api('GET', `/servidores/${id}/sons`);
        if (id !== servidorAtual.id) return;
        sonsDoServidor = window.SomBoard.validarLista(d); sonsServidorId = id;
        desenharSonsDoServidor();
    } catch (e) { /* servidor antigo ou sem internet: fica a lista que já tinha */ }
}
document.getElementById('btn-soundboard-rodape').addEventListener('click', () => {
    if (document.getElementById('painel-soundboard').style.display === 'flex') carregarSonsDoServidor();
});

function bytesDoSom(som) {
    const chave = servidorAtual.id + '/' + som.id;
    if (!cacheSons.has(chave)) {
        if (cacheSons.size >= 40) cacheSons.delete(cacheSons.keys().next().value);
        cacheSons.set(chave, api('GET', `/servidores/${servidorAtual.id}/sons/${som.id}`)
            .then((d) => window.SomBoard.deBase64(String(d.dados || '')))
            .catch((e) => { cacheSons.delete(chave); throw e; }));
    }
    return cacheSons.get(chave);
}

// Decodifica o arquivo e toca de duas formas ao mesmo tempo: numa faixa publicada na sala (todo mundo ouve)
// e no seu próprio alto-falante (a faixa publicada não volta pra você).
// Conta para a medalha "DJ da call" (o som vai direto entre os apps, o servidor não vê).
function avisarSomTocado() { if (temVisuais && servidorAtual.id && !(canalVozAtual && canalVozAtual.chamada)) api('POST', `/servidores/${servidorAtual.id}/tocou-som`, {}).catch(() => {}); }
async function tocarSomDoServidor(som) {
    if (!vozConectada()) return mostrarNotificacao('Entre num canal de voz primeiro.');
    if (tocandoSomServidor) return;
    tocandoSomServidor = true;
    const sala = roomVoz;
    let ctx = null, faixa = null;
    try {
        const bytes = await bytesDoSom(som);
        ctx = new AudioContext();
        const buffer = await ctx.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
        const destino = ctx.createMediaStreamDestination();
        const fonte = ctx.createBufferSource();
        fonte.buffer = buffer;
        const ganho = ctx.createGain(); ganho.gain.value = 0.9;
        fonte.connect(ganho); ganho.connect(destino);
        const local = ctx.createGain(); local.gain.value = 0.5;
        fonte.connect(local); local.connect(ctx.destination);
        faixa = destino.stream.getAudioTracks()[0];
        await sala.localParticipant.publishTrack(faixa, { name: 'soundboard' });
        avisarSomTocado();
        fonte.start();
        await new Promise((r) => setTimeout(r, (Math.min(buffer.duration, window.SomBoard.MAX_SEGUNDOS + 0.5) + 0.3) * 1000));
    } catch (err) {
        mostrarNotificacao('Não consegui tocar o som: ' + (err && err.message ? err.message : 'erro desconhecido'));
    } finally {
        try { if (faixa) await sala.localParticipant.unpublishTrack(faixa); } catch (e) { /* já saiu da sala */ }
        try { if (ctx) await ctx.close(); } catch (e) { /* ok */ }
        tocandoSomServidor = false;
    }
}

async function apagarSomDoServidor(som) {
    const r = await pedirTexto({ titulo: `Apagar "${som.nome}"?`, dica: 'O som some para todo mundo do servidor.', semCampo: true, rotuloOk: 'Apagar' });
    if (!r) return;
    try {
        await api('DELETE', `/servidores/${servidorAtual.id}/sons/${som.id}`);
        cacheSons.delete(servidorAtual.id + '/' + som.id);
        sonsDoServidor = sonsDoServidor.filter((x) => x.id !== som.id);
        desenharSonsDoServidor();
    } catch (err) { mostrarNotificacao('Não consegui apagar: ' + err.message); }
}

document.getElementById('btn-enviar-som').addEventListener('click', () => {
    if (!servidorAtual.id) return mostrarNotificacao('Abra um servidor primeiro.');
    document.getElementById('entrada-som').click();
});
document.getElementById('entrada-som').addEventListener('change', async (e) => {
    const arquivo = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!arquivo) return;
    const SB = window.SomBoard;
    let problema = SB.problemaNoArquivo({ nome: arquivo.name, tamanho: arquivo.size });
    if (problema) return mostrarNotificacao(problema);
    let bytes, duracao;
    try {
        bytes = new Uint8Array(await arquivo.arrayBuffer());
        const ctx = new AudioContext();
        try { duracao = (await ctx.decodeAudioData(bytes.buffer.slice(0))).duration; } finally { ctx.close().catch(() => {}); }
    } catch (err) { return mostrarNotificacao('Não consegui ler o áudio deste arquivo.'); }
    problema = SB.problemaNoArquivo({ nome: arquivo.name, tamanho: arquivo.size }, duracao);
    if (problema) return mostrarNotificacao(problema);
    const r = await pedirTexto({ titulo: 'Nome do som', dica: `Todos do servidor poderão tocar na chamada (${duracao.toFixed(1).replace('.', ',')} s).`, valor: SB.nomeSugerido(arquivo.name), max: SB.MAX_NOME, rotuloOk: 'Enviar' });
    if (!r) return;
    try {
        const d = await api('POST', `/servidores/${servidorAtual.id}/sons`, { nome: r.texto, dados: SB.paraBase64(bytes), segundos: Math.round(duracao * 10) / 10 });
        mostrarNotificacao(`Som "${d.som.nome}" enviado!`, 'info');
        carregarSonsDoServidor();
    } catch (err) { mostrarNotificacao('Não consegui enviar o som: ' + err.message); }
});

document.getElementById('status-voz-persistente').addEventListener('click', () => {
    if (canalVozAtual) entrarCanalVoz(canalVozAtual); // já conectado — só troca a visualização
});

function atualizarStatusVozPersistente() {
    const status = document.getElementById('status-voz-persistente');
    if (!canalVozAtual) {
        status.style.display = 'none';
        return;
    }
    const textos = { conectando: 'Conectando...', aguardando: 'Aguardando o dono aceitar...', reconectando: 'Reconectando...' };
    document.getElementById('rotulo-voz-conectada').textContent = textos[avisoConexaoVoz] || 'Voz conectada';
    status.classList.toggle('instavel', Boolean(avisoConexaoVoz));
    document.getElementById('texto-canal-voz').textContent = canalVozAtual.nome;
    document.getElementById('texto-servidor-voz').textContent = servidorAtual.nome;
    status.style.display = 'flex';
}

// Confere o que o microfone está REALMENTE usando agora (o que o Chromium aceitou), pra não ficar no escuro.
function resumoCaptura(mediaTrack) {
    try {
        const st = mediaTrack.getSettings();
        const q = opcoesCapturaMicrofone();
        const txt = (v) => (v === undefined ? '?' : v ? 'ligado' : 'desligado');
        let r = `Em uso agora: eco ${txt(st.echoCancellation)} · ruído comum ${txt(st.noiseSuppression)} · volume automático ${txt(st.autoGainControl)}`;
        if (ruidoAvancadoAtivo()) r += ' · filtro avançado ligado (o ruído comum fica desligado de propósito)';
        const diferente = ['echoCancellation', 'noiseSuppression', 'autoGainControl'].some((k) => st[k] !== undefined && st[k] !== q[k]);
        if (diferente) r += ' · atenção: o Windows não aceitou uma das opções';
        return r;
    } catch (e) { return ''; }
}
async function alternarTesteMicrofone() {
    if (microfoneTesteAtivo) return pararTesteMicrofone();
    try {
        streamTesteMic = await navigator.mediaDevices.getUserMedia({ audio: opcoesCapturaMicrofone() });
        let streamOuvida = streamTesteMic;
        if (filtroRuidoNecessario(true)) {
            try {
                cadeiaTesteMic = await window.Ruido.criarCadeia(streamTesteMic, opcoesFiltroRuido(true));
                streamOuvida = cadeiaTesteMic.stream;
            } catch (err) {
                console.error('Filtro de ruído avançado:', err);
                falhaFiltroRuido = true; cadeiaTesteMic = null;
                mostrarNotificacao('Não consegui ligar a supressão de ruído avançada (' + err.message + '). Usando a comum.');
                preencherControlesAudio();
                streamTesteMic.getTracks().forEach(t => t.stop());
                streamTesteMic = await navigator.mediaDevices.getUserMedia({ audio: opcoesCapturaMicrofone() });
                streamOuvida = streamTesteMic;
            }
        }
        audioTesteMic = document.createElement('audio');
        audioTesteMic.srcObject = streamOuvida;
        audioTesteMic.autoplay = true;
        if (prefsAudio.saidaId && audioTesteMic.setSinkId) { try { await audioTesteMic.setSinkId(prefsAudio.saidaId); } catch (e) {} }
        document.body.appendChild(audioTesteMic);
        microfoneTesteAtivo = true;
        { const t0 = streamTesteMic.getAudioTracks()[0]; const r = t0 && resumoCaptura(t0); if (r) mostrarNotificacao(r, 'info'); }
        iniciarMedidorMicrofone(streamOuvida); // a barra mostra o que sai do filtro, ou seja, o que os outros vão ouvir
    } catch (err) { mostrarNotificacao('Erro ao testar microfone: ' + err.message); }
    atualizarBotaoTesteConfig();
}
let cadeiaTesteMic = null;
function pararTesteMicrofone() {
    if (cadeiaTesteMic) { cadeiaTesteMic.parar(); cadeiaTesteMic = null; }
    if (streamTesteMic) streamTesteMic.getTracks().forEach(t => t.stop());
    if (audioTesteMic) audioTesteMic.remove();
    streamTesteMic = null; audioTesteMic = null; microfoneTesteAtivo = false;
    pararMedidorMicrofone();
    atualizarBotaoTesteConfig();
}

// ---------- Grade de vídeo (tiles) ----------
// Controle de volume completo: [−] [barra] [+] [número%]. A barra anda de 1 em 1, o número pode ser
// digitado, a rodinha do mouse muda de 5 em 5 (Shift: 1 em 1), clique duplo volta pra 100%.
// "compacto" é a versão pequena que fica em cima da transmissão (com botão de mudo).
const volumeAntesDoMudo = new Map(); // "identidade|tipo" -> volume de antes de mutar
function criarControleVolume(identity, tipo, { rotulo = '', compacto = false } = {}) {
    garantirEntradaAudio(identity);
    const atual = volumesPorIdentidade.get(identity)[tipo];
    const raiz = document.createElement('div');
    raiz.className = 'controle-volume' + (compacto ? ' compacto' : '');
    raiz.dataset.identidade = identity;
    raiz.dataset.tipo = tipo;

    if (rotulo) {
        const r = document.createElement('div');
        r.className = 'rotulo-volume';
        r.textContent = rotulo;
        raiz.appendChild(r);
    }
    const linha = document.createElement('div');
    linha.className = 'linha-volume';

    const botao = (texto, titulo, classe) => {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = texto; b.title = titulo;
        if (classe) b.className = classe;
        return b;
    };
    const slider = document.createElement('input');
    slider.type = 'range'; slider.min = '0'; slider.max = String(VOLUME_MAXIMO); slider.step = '1';
    slider.value = String(atual);
    slider.className = 'slider-volume';
    slider.title = `Arraste, use a rodinha do mouse ou as setas (até ${VOLUME_MAXIMO}%). Clique duplo: 100%`;
    const campo = document.createElement('input');
    campo.type = 'number'; campo.min = '0'; campo.max = String(VOLUME_MAXIMO); campo.step = '1';
    campo.value = String(atual);
    campo.className = 'campo-volume';
    campo.title = `Digite um volume de 0 a ${VOLUME_MAXIMO} (acima de 100 = mais alto que o original)`;
    const pct = document.createElement('span');
    pct.className = 'pct-volume';
    pct.textContent = '%';

    const passo = (e) => (e.shiftKey ? 1 : 5);
    const atualVolume = () => volumesPorIdentidade.get(identity)[tipo];
    const chave = `${identity}|${tipo}`;

    if (compacto) {
        const mudo = botao(atual === 0 ? '🔇' : '🔊', 'Silenciar / reativar o som desta transmissão', 'btn-mudo-vol');
        mudo.addEventListener('click', (e) => {
            e.stopPropagation();
            const v = atualVolume();
            if (v > 0) { volumeAntesDoMudo.set(chave, v); definirVolume(identity, tipo, 0); }
            else definirVolume(identity, tipo, volumeAntesDoMudo.get(chave) || 100);
        });
        linha.appendChild(mudo);
    } else {
        const menos = botao('−', 'Diminuir 5% (Shift: 1%)');
        menos.addEventListener('click', (e) => definirVolume(identity, tipo, atualVolume() - passo(e)));
        linha.appendChild(menos);
    }
    linha.appendChild(slider);
    if (!compacto) {
        const mais = botao('+', 'Aumentar 5% (Shift: 1%)');
        mais.addEventListener('click', (e) => definirVolume(identity, tipo, atualVolume() + passo(e)));
        linha.appendChild(mais);
    }
    linha.appendChild(campo);
    linha.appendChild(pct);
    raiz.appendChild(linha);

    slider.addEventListener('input', () => definirVolume(identity, tipo, slider.value));
    slider.addEventListener('dblclick', () => definirVolume(identity, tipo, 100));
    slider.addEventListener('wheel', (e) => {
        e.preventDefault(); e.stopPropagation();
        definirVolume(identity, tipo, atualVolume() + (e.deltaY < 0 ? 1 : -1) * passo(e));
    }, { passive: false });
    campo.addEventListener('input', () => { if (campo.value !== '') definirVolume(identity, tipo, campo.value); });
    campo.addEventListener('blur', () => { campo.value = String(atualVolume()); });
    campo.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') campo.blur(); });
    // Cliques aqui dentro não podem acionar o clique do vídeo (que troca o destaque) nem fechar painéis.
    raiz.addEventListener('click', (e) => e.stopPropagation());
    raiz.addEventListener('dblclick', (e) => e.stopPropagation());
    return raiz;
}

function criarSliderVolume(identity, nome, tipo, rotulo) {
    return criarControleVolume(identity, tipo, { rotulo });
}

// Moderação (só o dono do servidor; o servidor confere pela conta de quem pediu).
async function pararTransmissaoDe(identity, nome) {
    try {
        const r = await window.electronAPI.forcarPararTransmissao({
            sala: nomeSalaCanal(canalVozAtual),
            identidadeAlvo: identity
        });
        mostrarNotificacao(r && r.faixasPausadas === 0 ? `${nome} não está transmitindo.` : `Transmissão de ${nome} foi encerrada.`, 'info');
    } catch (err) {
        mostrarNotificacao('Erro ao parar transmissão: ' + err.message);
    }
}

async function mutarMicrofoneDe(identity, nome) {
    try {
        const r = await window.electronAPI.forcarMutarMicrofone({
            sala: nomeSalaCanal(canalVozAtual),
            identidadeAlvo: identity
        });
        mostrarNotificacao(r && r.faixasPausadas === 0 ? `${nome} já estava com o microfone desligado.` : `O microfone de ${nome} foi mutado.`, 'info');
    } catch (err) {
        mostrarNotificacao('Erro ao mutar o microfone: ' + err.message);
    }
}

// ---------- Menu do botão direito ----------
// "construir" devolve { cabecalho, itens }; itens com "mantemAberto" deixam o menu aberto e o
// redesenham depois da ação (assim dá pra clicar em "Aumentar volume" várias vezes seguidas).
let menuContextoAberto = null;

function fecharMenuContexto() {
    if (!menuContextoAberto) return;
    menuContextoAberto.remove();
    menuContextoAberto = null;
    document.removeEventListener('mousedown', fecharMenuAoClicarFora, true);
    document.removeEventListener('keydown', fecharMenuComEsc, true);
}
function fecharMenuAoClicarFora(e) {
    if (menuContextoAberto && !menuContextoAberto.contains(e.target)) fecharMenuContexto();
}
function fecharMenuComEsc(e) {
    if (e.key === 'Escape') { e.stopImmediatePropagation(); fecharMenuContexto(); } // o Esc fecha só o menu, não a tela que está atrás
}

function abrirMenu(x, y, construir) {
    fecharMenuContexto();
    fecharPainelAudio();

    const menu = document.createElement('div');
    menu.className = 'menu-contexto';

    // Submenu: itens com "submenu" (função que devolve itens) abrem uma lista ao lado ao passar o mouse.
    let subAberto = null, subDe = null, timerSub = 0;
    function fecharSub() { clearTimeout(timerSub); if (subAberto) subAberto.remove(); subAberto = null; if (subDe) subDe.classList.remove('sub-aberto'); subDe = null; }
    function abrirSub(botao, item) {
        clearTimeout(timerSub);
        if (subDe === botao) return;
        fecharSub();
        const sub = document.createElement('div');
        sub.className = 'menu-contexto submenu';
        sub.setAttribute('role', 'menu');
        item.submenu().forEach((s) => {
            if (s.separador) { const l = document.createElement('div'); l.className = 'separador-menu'; sub.appendChild(l); return; }
            if (s.titulo) { const t = document.createElement('div'); t.className = 'titulo-submenu'; t.textContent = s.titulo; sub.appendChild(t); return; }
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'item-menu' + (s.marcado ? ' marcado' : '');
            b.setAttribute('role', 'menuitemradio');
            b.setAttribute('aria-checked', s.marcado ? 'true' : 'false');
            b.textContent = (s.marcado ? '✓ ' : '') + s.rotulo;
            b.addEventListener('click', async () => {
                if (!s.mantemAberto) fecharMenuContexto();
                await s.acao();
                if (s.mantemAberto && menuContextoAberto === menu) { desenhar(); }
            });
            sub.appendChild(b);
        });
        sub.addEventListener('mouseenter', () => clearTimeout(timerSub));
        sub.addEventListener('mouseleave', () => { timerSub = setTimeout(fecharSub, 250); });
        menu.appendChild(sub);
        subAberto = sub; subDe = botao; botao.classList.add('sub-aberto');
        // ao lado direito do item; se não couber, do lado esquerdo do menu
        const r = botao.getBoundingClientRect(), m = menu.getBoundingClientRect(), c = sub.getBoundingClientRect();
        const larguraTela = window.innerWidth || 1200, alturaTela = window.innerHeight || 800;
        let left = m.right + 4;
        if (left + c.width > larguraTela - 8) left = Math.max(8, m.left - c.width - 4);
        const top = Math.max(8, Math.min(r.top - 6, alturaTela - c.height - 8));
        sub.style.left = left + 'px'; sub.style.top = top + 'px';
    }

    function desenhar() {
        fecharSub();
        menu.innerHTML = '';
        const { cabecalho, itens } = construir();
        if (cabecalho) {
            const topo = document.createElement('div');
            topo.className = 'cabecalho-menu';
            topo.textContent = cabecalho;
            menu.appendChild(topo);
        }
        itens.forEach((item) => {
            if (item.separador) {
                const linha = document.createElement('div');
                linha.className = 'separador-menu';
                menu.appendChild(linha);
                return;
            }
            if (item.titulo) { const t = document.createElement('div'); t.className = 'titulo-submenu'; t.textContent = item.titulo; menu.appendChild(t); return; }
            const botao = document.createElement('button');
            botao.className = 'item-menu' + (item.perigo ? ' perigo' : '') + (item.submenu ? ' tem-submenu' : '') + (item.marcado ? ' marcado' : '') + (item.chave !== undefined ? ' com-chave' : '');
            botao.textContent = item.rotulo;
            if (item.marcado !== undefined) botao.setAttribute('aria-checked', item.marcado ? 'true' : 'false');
            if (item.chave !== undefined) {
                // Liga/desliga: uma chavinha no canto direito do item.
                botao.setAttribute('role', 'menuitemcheckbox');
                botao.setAttribute('aria-checked', item.chave ? 'true' : 'false');
                const ch = document.createElement('span');
                ch.className = 'chave-menu' + (item.chave ? ' ligada' : '');
                ch.setAttribute('aria-hidden', 'true');
                botao.appendChild(ch);
            }
            botao.dataset.acao = item.id || '';
            if (item.dica) botao.title = item.dica;
            botao.disabled = Boolean(item.desabilitado);
            if (item.submenu) {
                botao.setAttribute('aria-haspopup', 'menu');
                botao.addEventListener('mouseenter', () => { clearTimeout(timerSub); timerSub = setTimeout(() => abrirSub(botao, item), 80); });
                botao.addEventListener('mouseleave', () => { clearTimeout(timerSub); timerSub = setTimeout(fecharSub, 250); });
                // clique (ou Enter/seta para a direita no teclado) também abre a lista
                botao.addEventListener('click', () => { abrirSub(botao, item); const p = subAberto && subAberto.querySelector('button'); if (p) p.focus(); });
                botao.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') { e.preventDefault(); botao.click(); } });
                menu.appendChild(botao);
                return;
            }
            // passar o mouse num item comum fecha a lista ao lado
            botao.addEventListener('mouseenter', () => { if (subAberto) { clearTimeout(timerSub); timerSub = setTimeout(fecharSub, 150); } });
            botao.addEventListener('click', async () => {
                if (!item.mantemAberto) fecharMenuContexto();
                await item.acao();
                if (item.mantemAberto && menuContextoAberto === menu) desenhar();
            });
            menu.appendChild(botao);
        });
    }
    desenhar();

    (document.fullscreenElement || document.body).appendChild(menu); // em tela cheia, só o que está dentro dela aparece
    menu.style.left = '0px'; menu.style.top = '0px';
    const caixa = menu.getBoundingClientRect();
    const larguraTela = window.innerWidth || 1200, alturaTela = window.innerHeight || 800;
    menu.style.left = Math.max(Math.min(x, larguraTela - caixa.width - 10), 10) + 'px';
    menu.style.top = Math.max(Math.min(y, alturaTela - caixa.height - 10), 10) + 'px';
    menuContextoAberto = menu;
    setTimeout(() => {
        document.addEventListener('mousedown', fecharMenuAoClicarFora, true);
        document.addEventListener('keydown', fecharMenuComEsc, true);
    }, 0);
}

// Menu de uma pessoa na sala de voz.
// Menu da CHAMADA (botão direito no nome de quem está na chamada): só voz e transmissão.
// (Perfil, amizade, denúncia e administração ficam no menu da lista de membros.)
function tileDaTransmissaoDe(identity) {
    for (const [sid, t] of tiles) if (t.identidade === identity && !t.ehVoce && t.origem !== 'camera') return { sid, ...t };
    return null;
}
// Lista de efeitos para o submenu "Efeito de voz" (os mesmos do seletor em Configurações, inclusive as vozes criadas).
// Escolher aqui é igual a escolher lá: muda o seletor e dispara o mesmo evento, então salva e aplica na hora.
function itensEfeitoDeVoz() {
    const sel = document.getElementById('cfg-efeito-voz');
    popularEfeitosCriados();
    const escolher = (valor) => async () => {
        sel.value = valor;
        if (sel.value !== valor) return;
        sel.dispatchEvent(new Event('change'));
        mostrarNotificacao(valor === 'nenhum' ? 'Efeito de voz desligado.' : 'Efeito de voz: ' + nomeDoEfeito(valor), 'info');
    };
    const itens = [];
    let grupo = null;
    for (const o of sel.querySelectorAll('option')) {
        const g = o.parentElement.tagName === 'OPTGROUP' ? o.parentElement.label : null;
        if (g && g !== grupo) { itens.push({ separador: true }, { titulo: g }); }
        grupo = g;
        itens.push({ rotulo: o.textContent, marcado: prefsAudio.efeito === o.value, acao: escolher(o.value) });
        if (o.value === 'nenhum') itens.push({ separador: true });
    }
    itens.push({ separador: true }, { rotulo: '🎛️ Criar um efeito novo...', acao: () => abrirEditorEfeito(null) });
    if (prefsAudio.efeito.startsWith('voz:')) itens.push({ rotulo: '✏️ Editar este efeito...', acao: () => abrirEditorEfeito(prefsAudio.efeito) });
    return itens;
}
function abrirMenuContexto(identity, nome, ehVoce, x, y, estaTransmitindo) {
    abrirMenu(x, y, () => {
        if (ehVoce) {
            const itens = [
                { id: 'mic', rotulo: microfoneAtivo ? '🎙️ Desligar meu microfone' : '🎙️ Ligar meu microfone', mantemAberto: true, acao: () => alternarMicrofone(null) },
                { id: 'surdo', rotulo: surdoAtivo ? '🔊 Voltar a ouvir todo mundo' : '🔇 Ensurdecer (parar de ouvir todo mundo)', mantemAberto: true, acao: () => document.getElementById('btn-surdo-rodape').click() },
                { id: 'testar-mic', rotulo: microfoneTesteAtivo ? '🎧 Parar o teste do microfone' : '🎧 Testar meu microfone', mantemAberto: true, acao: () => alternarTesteMicrofone() },
                { separador: true },
                transmitindoAgora
                    ? { id: 'parar-minha', rotulo: '⏹ Parar a minha transmissão', perigo: true, acao: () => encerrarTransmissao() }
                    : { id: 'transmitir', rotulo: '🖥️ Transmitir a minha tela', acao: () => document.getElementById('btn-tela-rodape').click() },
                { id: 'efeito', rotulo: `🎭 Efeito de voz: ${prefsAudio.efeito === 'nenhum' ? 'Sem efeito' : nomeDoEfeito(prefsAudio.efeito).replace(/^🎭 /, '')}`, submenu: () => itensEfeitoDeVoz() },
                { separador: true },
                { id: 'sair', rotulo: '🚪 Sair da chamada', perigo: true, acao: () => document.getElementById('btn-sair-voz').click() },
            ];
            return { cabecalho: `${nome} (você)`, itens };
        }

        garantirEntradaAudio(identity);
        const vol = volumesPorIdentidade.get(identity);
        const silenciado = silenciadosPorIdentidade.has(identity);
        const itens = [
            { id: 'silenciar', rotulo: silenciado ? '🔈 Voltar a ouvir esta pessoa' : '🔇 Silenciar (só pra você)', dica: 'Só você deixa de ouvir esta pessoa.', mantemAberto: true, acao: () => alternarSilencioDe(identity) },
            { id: 'aumentar', rotulo: vol.microfone >= VOLUME_MAXIMO ? `🔊 Voz: já está no máximo (${VOLUME_MAXIMO}%)` : `🔊 Aumentar a voz (+5%) · agora ${vol.microfone}%`, desabilitado: vol.microfone >= VOLUME_MAXIMO, mantemAberto: true, acao: () => ajustarVolumeDaVoz(identity, 5) },
            { id: 'reduzir', rotulo: vol.microfone <= 0 ? '🔉 Voz: já está no mínimo' : '🔉 Diminuir a voz (−5%)', desabilitado: vol.microfone <= 0, mantemAberto: true, acao: () => ajustarVolumeDaVoz(identity, -5) },
        ];
        if (vol.microfone !== 100 || vol.compartilhamento !== 100) {
            itens.push({ id: 'normal', rotulo: '↩️ Voltar os volumes ao normal (100%)', mantemAberto: true, acao: () => { definirVolume(identity, 'microfone', 100); definirVolume(identity, 'compartilhamento', 100); } });
        }
        if (pessoaTransmiteMusica(identity)) {
            itens.push({ separador: true });
            itens.push({ id: 'musica-mais', rotulo: vol.musica >= VOLUME_MAXIMO ? '🎵 Música: no máximo' : `🎵 Aumentar a música (+10%) · agora ${vol.musica}%`, desabilitado: vol.musica >= VOLUME_MAXIMO, mantemAberto: true, acao: () => definirVolume(identity, 'musica', vol.musica + 10) });
            itens.push({ id: 'musica-menos', rotulo: vol.musica <= 0 ? '🎵 Música: no mínimo' : '🎵 Diminuir a música (−10%)', desabilitado: vol.musica <= 0, mantemAberto: true, acao: () => definirVolume(identity, 'musica', vol.musica - 10) });
            itens.push({ id: 'musica-mudo', rotulo: vol.musica === 0 ? '🔈 Voltar a ouvir a música' : '🔇 Não ouvir a música dessa pessoa', mantemAberto: true, acao: () => definirVolume(identity, 'musica', vol.musica === 0 ? 100 : 0) });
            itens.push({ separador: true });
        }
        itens.push({ id: 'refazer', rotulo: '🔄 Som dessa pessoa estranho? Refazer', dica: 'Recarrega só o som dessa pessoa (baixo, alto demais, cortando), sem ninguém sair da chamada.', acao: () => refazerAudioDe(identity, nome) });
        // Transmissão dessa pessoa (tela).
        const tela = estaTransmitindo ? tileDaTransmissaoDe(identity) : null;
        if (estaTransmitindo) {
            itens.push({ separador: true });
            itens.push({ id: 'som-tela-mais', rotulo: vol.compartilhamento >= VOLUME_MAXIMO ? '🖥️ Som da transmissão: no máximo' : `🖥️ Aumentar o som da transmissão (+10%) · agora ${vol.compartilhamento}%`, desabilitado: vol.compartilhamento >= VOLUME_MAXIMO, mantemAberto: true, acao: () => definirVolume(identity, 'compartilhamento', vol.compartilhamento + 10) });
            itens.push({ id: 'som-tela-menos', rotulo: vol.compartilhamento <= 0 ? '🖥️ Som da transmissão: no mínimo' : '🖥️ Diminuir o som da transmissão (−10%)', desabilitado: vol.compartilhamento <= 0, mantemAberto: true, acao: () => definirVolume(identity, 'compartilhamento', vol.compartilhamento - 10) });
            itens.push({ id: 'som-tela-mudo', rotulo: vol.compartilhamento === 0 ? '🔈 Voltar o som da transmissão' : '🔇 Tirar o som da transmissão', mantemAberto: true, acao: () => definirVolume(identity, 'compartilhamento', vol.compartilhamento === 0 ? 100 : 0) });
            if (tela) {
                itens.push({ id: 'tela-cheia', rotulo: '⛶ Ver a transmissão em tela cheia', acao: () => {
                    if (telasOcultas.has(tela.sid)) alternarTelaOculta(tela.sid);
                    if (document.getElementById('grade-video').offsetParent) abrirEmTelaCheia(tela.sid);
                    else mostrarNotificacao('Abra a área da chamada para ver a transmissão.');
                } });
                itens.push({ id: 'pip', rotulo: '⧉ Ver numa janelinha (por cima de tudo)', acao: () => { if (tela.videoEl && tela.videoEl.requestPictureInPicture) tela.videoEl.requestPictureInPicture().catch(() => mostrarNotificacao('Não consegui abrir a janelinha.')); } });
            }
        }
        // Dono do servidor: o que vale pra todo mundo na chamada.
        if (souAnfitriaoVoz) {
            itens.push({ separador: true });
            itens.push({ id: 'mutar', rotulo: '🎙️ Mutar o microfone (pra todos)', dica: 'Desliga o microfone dessa pessoa pra todo mundo na chamada.', acao: () => mutarMicrofoneDe(identity, nome) });
            if (estaTransmitindo) itens.push({ id: 'parar', rotulo: '⏹ Parar a transmissão dela', perigo: true, acao: () => pararTransmissaoDe(identity, nome) });
            itens.push({ id: 'tirar', rotulo: '🚪 Tirar da chamada', perigo: true, acao: () => tirarDaChamada(identity, nome) });
        }
        return { cabecalho: `${nome} · voz ${vol.microfone}%${silenciado ? ' (silenciada)' : ''}`, itens };
    });
}

// Dono do servidor tira alguém da chamada (a pessoa pode entrar de novo; pra impedir, expulse do servidor).
async function tirarDaChamada(identity, nome) {
    const r = await pedirTexto({ titulo: `Tirar ${nome} da chamada?`, dica: 'A pessoa é desconectada desta chamada agora. Ela pode entrar de novo; para impedir, expulse do servidor.', semCampo: true, rotuloOk: 'Tirar da chamada' });
    if (!r) return;
    try {
        await window.electronAPI.forcarTirarDaChamada({ sala: nomeSalaCanal(canalVozAtual), identidadeAlvo: identity });
        mostrarNotificacao(`${nome} saiu da chamada.`, 'info');
    } catch (err) { mostrarNotificacao('Não consegui tirar da chamada: ' + err.message); }
}

let painelAudioAberto = null;
function fecharPainelAudio() {
    if (painelAudioAberto) { painelAudioAberto.remove(); painelAudioAberto = null; document.removeEventListener('click', fecharPainelAoClicarFora, true); }
}
function fecharPainelAoClicarFora(e) { if (painelAudioAberto && !painelAudioAberto.contains(e.target)) fecharPainelAudio(); }

function abrirPainelAudio(identity, nome, ehVoce, x, y, estaTransmitindo, ancora) {
    fecharPainelAudio();
    const painel = document.createElement('div');
    painel.className = 'painel-audio-pessoa';
    const titulo = document.createElement('div');
    titulo.className = 'titulo-painel';
    titulo.innerHTML = `<span>${escaparHtml(nome)}${ehVoce ? ' (você)' : ''}</span>`;
    const btnFechar = document.createElement('button');
    btnFechar.textContent = '✕';
    btnFechar.addEventListener('click', fecharPainelAudio);
    titulo.appendChild(btnFechar);
    painel.appendChild(titulo);

    if (ehVoce) {
        const btnMic = document.createElement('button');
        btnMic.className = 'btn-mic-toggle' + (microfoneAtivo ? ' ativo' : '');
        btnMic.textContent = microfoneAtivo ? '🎤 Desativar microfone' : '🎤 Ativar microfone';
        btnMic.addEventListener('click', () => alternarMicrofone(btnMic));
        painel.appendChild(btnMic);

        const btnTestar = document.createElement('button');
        btnTestar.className = 'btn-mic-teste' + (microfoneTesteAtivo ? ' ativo' : '');
        btnTestar.textContent = microfoneTesteAtivo ? '🎧 Parar teste' : '🎧 Testar microfone';
        btnTestar.addEventListener('click', async () => {
            await alternarTesteMicrofone();
            btnTestar.textContent = microfoneTesteAtivo ? '🎧 Parar teste' : '🎧 Testar microfone';
            btnTestar.classList.toggle('ativo', microfoneTesteAtivo);
        });
        painel.appendChild(btnTestar);
    } else {
        garantirEntradaAudio(identity);
        painel.appendChild(criarSliderVolume(identity, nome, 'microfone', '🎤 Voz'));
        painel.appendChild(criarSliderVolume(identity, nome, 'compartilhamento', '🖥️ Som da transmissão'));
        if (pessoaTransmiteMusica(identity)) painel.appendChild(criarSliderVolume(identity, nome, 'musica', '🎵 Música'));

        const btnSilenciar = document.createElement('button');
        const rotuloSilencio = () => silenciadosPorIdentidade.has(identity) ? '🔈 Reativar o som dessa pessoa' : '🔇 Silenciar essa pessoa (só pra você)';
        btnSilenciar.textContent = rotuloSilencio();
        btnSilenciar.addEventListener('click', () => { alternarSilencioDe(identity); btnSilenciar.textContent = rotuloSilencio(); });
        painel.appendChild(btnSilenciar);

        // Ações de dono do servidor (o servidor confere de novo).
        const btnMutar = document.createElement('button');
        btnMutar.textContent = '🎙️ Mutar o microfone (pra todos)';
        btnMutar.disabled = !souAnfitriaoVoz;
        btnMutar.title = souAnfitriaoVoz ? 'Desliga o microfone dessa pessoa pra todo mundo na sala.' : 'Só o dono do servidor pode fazer isso.';
        btnMutar.addEventListener('click', async () => { await mutarMicrofoneDe(identity, nome); fecharPainelAudio(); });
        painel.appendChild(btnMutar);

        if (souAnfitriaoVoz && estaTransmitindo) {
            const btn = document.createElement('button');
            btn.className = 'btn-parar-transmissao-alheia';
            btn.textContent = '⏹ Parar transmissão dela';
            btn.addEventListener('click', async () => {
                await pararTransmissaoDe(identity, nome);
                fecharPainelAudio();
            });
            painel.appendChild(btn);
        }
    }

    (document.fullscreenElement || document.body).appendChild(painel); // em tela cheia, só o que está dentro dela aparece
    painel.style.left = '0px'; painel.style.top = '0px';
    const rect = painel.getBoundingClientRect();
    let left, top;
    if (ancora && ancora.getBoundingClientRect) {
        // Fica logo acima do nome da pessoa (se não couber em cima, vai pra baixo).
        const a = ancora.getBoundingClientRect();
        left = a.left;
        top = a.top - rect.height - 8;
        if (top < 10) top = a.bottom + 8;
    } else {
        left = x;
        top = y;
    }
    left = Math.min(left, window.innerWidth - rect.width - 10);
    top = Math.min(top, window.innerHeight - rect.height - 10);
    painel.style.left = Math.max(left, 10) + 'px';
    painel.style.top = Math.max(top, 10) + 'px';
    painelAudioAberto = painel;
    setTimeout(() => document.addEventListener('click', fecharPainelAoClicarFora, true), 0);
}

function criarElementoTile(trackSid, info, grande) {
    const tile = document.createElement('div');
    tile.className = 'tile-video' + (grande ? ' tile-video--foco' : '');
    tile.id = 'tile-' + trackSid;
    info.videoEl.autoplay = true;
    tile.appendChild(info.videoEl);

    const btnTelaCheia = document.createElement('button');
    btnTelaCheia.className = 'btn-tela-cheia';
    btnTelaCheia.title = 'Tela cheia'; btnTelaCheia.setAttribute('aria-label', 'Tela cheia');
    btnTelaCheia.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
    if (document.fullscreenElement) { btnTelaCheia.title = 'Sair da tela cheia (Esc)'; btnTelaCheia.setAttribute('aria-label', btnTelaCheia.title); btnTelaCheia.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>'; }
    // Quem fica em tela cheia é a ÁREA das transmissões, mostrando só este quadro (telaCheiaDe). Se fosse o quadro,
    // qualquer redesenho (alguém entrar, começar a transmitir...) tirava ele da página e a tela cheia fechava sozinha.
    btnTelaCheia.addEventListener('click', (e) => {
        e.stopPropagation();
        if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; }
        abrirEmTelaCheia(trackSid);
    });
    tile.appendChild(btnTelaCheia);

    // O resto fica no "⋯": desenhar, janela flutuante e ampliar na janela.
    const btnMais = document.createElement('button');
    btnMais.className = 'btn-tela-cheia mais'; btnMais.title = 'Mais opções'; btnMais.setAttribute('aria-label', 'Mais opções'); btnMais.setAttribute('aria-haspopup', 'menu');
    btnMais.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';
    btnMais.addEventListener('click', (e) => {
        e.stopPropagation();
        const r = btnMais.getBoundingClientRect(); const ampliado = document.body.classList.contains('modo-cinema'); const itens = [];
        if (tile.alternarDesenho) itens.push({ id: 'desenhar', rotulo: tile.querySelector('.canvas-desenho.ativo') ? 'Parar de desenhar' : 'Desenhar na tela', dica: 'Todos na chamada veem o desenho', acao: () => tile.alternarDesenho() });
        if (document.pictureInPictureEnabled && !ehCelular()) itens.push({ id: 'flutuante', rotulo: 'Janela flutuante', dica: 'Fica por cima dos outros programas', acao: () => info.videoEl.requestPictureInPicture().catch(() => {}) });
        if (!document.fullscreenElement) itens.push({ id: 'ampliar', rotulo: ampliado ? 'Voltar ao normal (Esc)' : 'Ampliar na janela', dica: 'Esconde as colunas e usa a janela toda', acao: () => alternarModoCinema() });
        abrirMenu(r.right - 240, r.bottom + 4, () => ({ itens }));
    });
    tile.appendChild(btnMais);

    const rotulo = document.createElement('div');
    rotulo.className = 'tile-rotulo';
    rotulo.innerHTML = `<span class="ponto-ao-vivo"></span> <span class="tile-nome">${escaparHtml(info.nome)}${info.ehVoce ? ' (você)' : ''}</span>`;
    // Clicar no nome de quem está transmitindo abre as opções de áudio dessa pessoa, logo acima do nome.
    if (!info.ehVoce && info.identidade && grande) {
        const nomeEl = rotulo.querySelector('.tile-nome');
        nomeEl.classList.add('com-audio');
        nomeEl.title = 'Opções de áudio dessa pessoa';
        nomeEl.textContent += ' ⚙';
        nomeEl.addEventListener('click', (e) => {
            e.stopPropagation();
            abrirPainelAudio(info.identidade, info.nome, false, e.clientX, e.clientY, true, nomeEl);
        });
    }
    if (info.ehVoce) {
        const diag = document.createElement('span');
        diag.className = 'diagnostico-info';
        diag.id = 'diagnostico-' + trackSid;
        mostrarDiagnostico(diag);
        rotulo.appendChild(diag);
    }
    tile.appendChild(rotulo);

    // Volume da transmissão de outra pessoa (o som que vem junto com a tela dela).
    if (!info.ehVoce && info.identidade && info.origem === 'tela' && grande) {
        const caixa = document.createElement('div');
        caixa.className = 'tile-volume';
        caixa.title = 'Volume da transmissão';
        caixa.appendChild(criarControleVolume(info.identidade, 'compartilhamento', { compacto: true }));
        tile.appendChild(caixa);
    }

    if (info.identidade && info.origem && grande) ligarDesenhoNoTile(tile, info);
    if (grande) ligarZoomNoTile(tile, trackSid, info.videoEl);

    if (tilesVisiveis.size > 1) {
        tile.classList.add('clicavel');
        if (!trackEmFoco) {
            // Lado a lado: clique escolhe a tela; dois cliques aumenta (ou volta ao tamanho igual).
            tile.dataset.sid = trackSid;
            if (tileEscolhido === trackSid) tile.classList.add('escolhido');
            tile.addEventListener('click', (e) => { if (e.target.closest('button, input, .tile-volume, .controles-escolhido')) return; escolherTile(trackSid); });
            tile.addEventListener('dblclick', (e) => { if (e.target.closest('button, input, .tile-volume, .controles-escolhido')) return; aumentarTile(trackSid, 'alternar'); });
            tile.appendChild(controlesDoEscolhido(trackSid));
        } else if (!grande) {
            tile.addEventListener('click', () => { trackEmFoco = trackSid; renderizarVideo(); });
        }
    }
    return tile;
}

// ---------- Lupa: aproximar uma parte da transmissão ----------
// Rodinha do mouse em cima da tela aproxima onde o mouse está (até 5x); com ela aproximada, arraste pra
// andar pela imagem. O botão "🔍 2.0x ✕" volta ao normal. Cada tela guarda a sua lupa.
const zoomTiles = new Map(); // trackSid -> { z, x, y } (x/y = deslocamento em fração do tamanho da tela, de 0 a 1-z)
function ligarZoomNoTile(tile, sid, video) {
    const ind = document.createElement('button');
    ind.type = 'button'; ind.className = 'zoom-tile'; ind.title = 'Voltar ao tamanho normal';
    tile.appendChild(ind);
    const desenhando = () => Boolean(tile.querySelector('.canvas-desenho.ativo'));
    // Guardado em fração do tamanho: continua certo se a tela mudar de tamanho (tela cheia, divisória).
    const limitar = (z, x, y) => ({ z, x: Math.min(0, Math.max(1 - z, x)), y: Math.min(0, Math.max(1 - z, y)) });
    const aplicar = () => {
        const st = zoomTiles.get(sid);
        const z = st ? st.z : 1;
        video.style.transformOrigin = '0 0';
        video.style.transform = z > 1 ? `translate(${st.x * 100}%, ${st.y * 100}%) scale(${z})` : '';
        tile.classList.toggle('com-zoom', z > 1);
        ind.textContent = `🔍 ${z.toFixed(1).replace('.', ',')}x ✕`;
    };
    ind.addEventListener('click', (e) => { e.stopPropagation(); zoomTiles.delete(sid); aplicar(); });
    tile.addEventListener('wheel', (e) => {
        if (desenhando() || e.target.closest('.tile-volume, .barra-desenho, .controles-escolhido')) return;
        e.preventDefault();
        const st = zoomTiles.get(sid) || { z: 1, x: 0, y: 0 };
        const r = tile.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
        const z2 = Math.min(5, Math.max(1, st.z * (e.deltaY < 0 ? 1.2 : 1 / 1.2)));
        if (z2 <= 1.001) { zoomTiles.delete(sid); aplicar(); return; }
        zoomTiles.set(sid, limitar(z2, px - (px - st.x) * (z2 / st.z), py - (py - st.y) * (z2 / st.z)));
        aplicar();
    }, { passive: false });
    // Arrastar com a lupa ligada anda pela imagem (e não conta como clique na tela).
    let arraste = null, arrastou = false;
    tile.addEventListener('pointerdown', (e) => {
        const st = zoomTiles.get(sid);
        if (!st || e.button !== 0 || desenhando() || e.target.closest('button, input, .tile-volume, .controles-escolhido')) return;
        arraste = { x0: e.clientX, y0: e.clientY, sx: st.x, sy: st.y, id: e.pointerId, w: tile.clientWidth || 1, h: tile.clientHeight || 1 };
        arrastou = false;
        tile.setPointerCapture(e.pointerId);
        tile.classList.add('arrastando-zoom');
    });
    tile.addEventListener('pointermove', (e) => {
        if (!arraste || e.pointerId !== arraste.id) return;
        const dx = e.clientX - arraste.x0, dy = e.clientY - arraste.y0;
        if (Math.abs(dx) + Math.abs(dy) > 4) arrastou = true;
        const st = zoomTiles.get(sid);
        if (!st) return;
        zoomTiles.set(sid, limitar(st.z, arraste.sx + dx / arraste.w, arraste.sy + dy / arraste.h));
        aplicar();
    });
    const soltar = () => { arraste = null; tile.classList.remove('arrastando-zoom'); };
    tile.addEventListener('pointerup', soltar);
    tile.addEventListener('pointercancel', soltar);
    tile.addEventListener('click', (e) => { if (arrastou) { e.stopPropagation(); e.preventDefault(); arrastou = false; } }, true);
    tile.addEventListener('dblclick', (e) => { if (zoomTiles.has(sid)) { e.stopPropagation(); zoomTiles.delete(sid); aplicar(); } }, true);
    aplicar();
}

// ---------- Tela cheia com todas as transmissões ----------
// Diferente do ⤢ de cada tela: aqui a área inteira (todas as telas que você está vendo) vai pro monitor todo.
var telaCheiaDe = null; // trackSid do quadro que está sozinho em tela cheia (null = todas juntas, ou fora dela)
function abrirEmTelaCheia(sid) {
    telaCheiaDe = sid;
    document.getElementById('grade-video').requestFullscreen().catch(() => { telaCheiaDe = null; mostrarNotificacao('Não consegui abrir em tela cheia. Tente "Ampliar na janela", no botão ⋯.'); });
}
function alternarTelaCheiaTodas() {
    const grade = document.getElementById('grade-video');
    if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; }
    telaCheiaDe = null;
    grade.requestFullscreen().catch(() => mostrarNotificacao('Não consegui abrir em tela cheia.'));
}
{
    const grade = document.getElementById('grade-video');
    let timer = 0;
    // Em tela cheia a barra de cima some sozinha; mexer o mouse mostra de novo por alguns segundos.
    grade.addEventListener('mousemove', () => {
        if (document.fullscreenElement !== grade) return;
        grade.classList.add('mostrar-barra');
        clearTimeout(timer);
        // Com o mouse parado num botão, um menu aberto ou desenhando, os controles (e o ponteiro) ficam.
        const esconder = () => {
            if (document.fullscreenElement === grade && grade.querySelector('.menu-contexto, .painel-audio-pessoa, button:hover, .tile-volume:hover, .barra-transmissoes:hover, .canvas-desenho.ativo')) { timer = setTimeout(esconder, 1000); return; }
            grade.classList.remove('mostrar-barra');
        };
        timer = setTimeout(esconder, 2500);
    });
    document.addEventListener('fullscreenchange', () => {
        fecharMenuContexto(); // o menu mora dentro do que está em tela cheia: ao entrar ou sair, fecha
        if (document.fullscreenElement !== grade) { grade.classList.remove('mostrar-barra'); telaCheiaDe = null; }
        if (tiles.size) renderizarVideo(); // atualiza o botão "Tela cheia"/"Sair da tela cheia"
    });
}

// ---------- Várias transmissões ao mesmo tempo ----------
// "Lado a lado": todas aparecem juntas. Clique numa pra escolher; aí ela ganha botões pra aumentar/diminuir,
// e dá pra arrastar a divisória entre elas. Cada tela pede ao servidor a resolução do tamanho que está
// ocupando, então aumentar uma tela também aumenta a qualidade dela.
// "Uma por vez": uma grande e as outras em miniatura embaixo (clique numa miniatura pra trocar).
let tileEscolhido = null;
const pesosTiles = new Map(); // trackSid -> tamanho relativo (1 = normal)
const PESO_MIN = 0.35, PESO_MAX = 4;
const pesoDe = (sid) => pesosTiles.get(sid) || 1;

function controlesDoEscolhido(sid) {
    const caixa = document.createElement('div');
    caixa.className = 'controles-escolhido';
    const b = (txt, dica, acao) => { const x = document.createElement('button'); x.type = 'button'; x.textContent = txt; x.title = dica; x.setAttribute('aria-label', dica); x.addEventListener('click', (e) => { e.stopPropagation(); acao(); }); caixa.appendChild(x); };
    b('＋ Maior', 'Aumentar esta tela', () => aumentarTile(sid, 1.35));
    b('－ Menor', 'Diminuir esta tela', () => aumentarTile(sid, 1 / 1.35));
    b('▣ Só esta', 'Assistir só esta (as outras ficam em miniatura)', () => { trackEmFoco = sid; renderizarVideo(); });
    return caixa;
}
function escolherTile(sid, manter) {
    tileEscolhido = (!manter && tileEscolhido === sid) ? null : sid;
    document.querySelectorAll('#grade-video .fileira-juntas > .tile-video').forEach((t) => t.classList.toggle('escolhido', t.dataset.sid === tileEscolhido));
}
function aplicarPesosTiles() {
    document.querySelectorAll('#grade-video .fileira-juntas > .tile-video').forEach((t) => { t.style.flexGrow = String(pesoDe(t.dataset.sid)); });
}
function aumentarTile(sid, fator) {
    if (fator === 'alternar') {
        const grande = pesoDe(sid) > 1.2;
        tilesVisiveis.forEach((_, s) => pesosTiles.set(s, 1));
        if (!grande) pesosTiles.set(sid, 2.4);
    } else {
        pesosTiles.set(sid, Math.min(PESO_MAX, Math.max(PESO_MIN, pesoDe(sid) * fator)));
    }
    escolherTile(sid, true);
    aplicarPesosTiles();
}
function igualarTiles() { pesosTiles.clear(); aplicarPesosTiles(); }

// Divisória entre duas telas: arrastar muda o tamanho das duas (a soma fica igual).
function criarDivisoria(sidA, sidB) {
    const d = document.createElement('div');
    d.className = 'divisoria-juntas';
    d.title = 'Arraste para mudar o tamanho das telas';
    d.setAttribute('role', 'separator');
    d.addEventListener('pointerdown', (e) => {
        const a = document.getElementById('tile-' + sidA), b = document.getElementById('tile-' + sidB);
        if (!a || !b) return;
        e.preventDefault();
        d.setPointerCapture(e.pointerId);
        d.classList.add('arrastando');
        const x0 = e.clientX, wa = a.getBoundingClientRect().width, wb = b.getBoundingClientRect().width;
        const soma = pesoDe(sidA) + pesoDe(sidB);
        const mover = (ev) => {
            const total = wa + wb;
            const novaA = Math.min(total * 0.85, Math.max(total * 0.15, wa + (ev.clientX - x0)));
            const pa = soma * novaA / total;
            pesosTiles.set(sidA, pa); pesosTiles.set(sidB, soma - pa);
            a.style.flexGrow = String(pa); b.style.flexGrow = String(soma - pa);
        };
        const soltar = () => { d.classList.remove('arrastando'); d.removeEventListener('pointermove', mover); d.removeEventListener('pointerup', soltar); d.removeEventListener('pointercancel', soltar); };
        d.addEventListener('pointermove', mover);
        d.addEventListener('pointerup', soltar);
        d.addEventListener('pointercancel', soltar);
    });
    d.addEventListener('dblclick', () => { pesosTiles.set(sidA, 1); pesosTiles.set(sidB, 1); aplicarPesosTiles(); });
    return d;
}

function barraTransmissoes() {
    const barra = document.createElement('div');
    barra.className = 'barra-transmissoes';
    const juntas = !trackEmFoco;
    const titulo = document.createElement('span');
    titulo.className = 'bt-titulo';
    titulo.textContent = tilesVisiveis.size === tiles.size
        ? `${tiles.size} ${tiles.size === 1 ? 'transmissão' : 'transmissões'}`
        : `Vendo ${tilesVisiveis.size} de ${tiles.size}`;
    barra.appendChild(titulo);
    // Escolher quais telas ver (e esconder a sua).
    const escolher = document.createElement('button');
    escolher.type = 'button'; escolher.className = 'bt-escolher';
    escolher.textContent = 'Escolher telas ▾';
    escolher.title = 'Escolher quais transmissões você quer ver';
    escolher.addEventListener('click', (e) => { e.stopPropagation(); abrirMenuEscolherTelas(escolher); });
    barra.appendChild(escolher);
    if (tilesVisiveis.size >= 1) {
        const cheia = document.createElement('button');
        const emCheia = document.fullscreenElement === document.getElementById('grade-video');
        cheia.type = 'button'; cheia.className = 'bt-cheia';
        cheia.textContent = emCheia ? 'Sair da tela cheia' : 'Tela cheia';
        cheia.title = emCheia ? 'Voltar ao normal (Esc)' : 'Todas as telas que você está vendo ocupam o monitor inteiro';
        cheia.addEventListener('click', alternarTelaCheiaTodas);
        barra.appendChild(cheia);
    }
    if (tilesVisiveis.size < 2) return barra; // com 0 ou 1 tela visível não tem "lado a lado"
    const seg = document.createElement('div');
    seg.className = 'segmentado bt-modos';
    [['juntas', 'Lado a lado', 'Assistir todas ao mesmo tempo'], ['uma', 'Uma por vez', 'Uma grande e as outras em miniatura']].forEach(([modo, txt, dica]) => {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = txt; b.title = dica;
        if ((modo === 'juntas') === juntas) b.classList.add('ativo');
        b.addEventListener('click', () => {
            if (modo === 'juntas') trackEmFoco = null;
            else if (!trackEmFoco) trackEmFoco = (tileEscolhido && tilesVisiveis.has(tileEscolhido)) ? tileEscolhido : [...tilesVisiveis.keys()][0];
            renderizarVideo();
        });
        seg.appendChild(b);
    });
    barra.appendChild(seg);
    if (juntas) {
        const igual = document.createElement('button');
        igual.type = 'button'; igual.className = 'bt-igualar'; igual.textContent = 'Mesmo tamanho';
        igual.title = 'Deixar todas as telas do mesmo tamanho';
        igual.addEventListener('click', igualarTiles);
        barra.appendChild(igual);
        const dica = document.createElement('span');
        dica.className = 'bt-dica';
        dica.textContent = 'Clique numa tela pra escolher · arraste a divisória pra mudar o tamanho · rodinha do mouse aproxima';
        barra.appendChild(dica);
    }
    return barra;
}

// ---------- Quais telas ver ----------
// Cada pessoa escolhe o que quer assistir: esconder transmissões (inclusive a própria) só muda a SUA tela.
// Uma tela escondida também deixa de ser baixada (o app para de receber o vídeo dela) e o som dela fica mudo.
var CHAVE_ESCONDER_MINHA = 'estrivisor_esconder_minha_tela';
var esconderMinhaTela = (() => { try { return localStorage.getItem(CHAVE_ESCONDER_MINHA) === '1'; } catch (e) { return false; } })();
// Transmitindo a TELA INTEIRA com o app aberto nela, a sua prévia vira um espelho sem fim: começa escondida
// (só aqui; os outros veem normal). "Ver prévia" mostra, e vale até parar de transmitir.
var previaPedida = false;
function minhaTelaEscondida() { return esconderMinhaTela || (!previaPedida && Boolean(fonteTransmitida) && /^screen:/.test(fonteTransmitida.id)); }
var telasOcultas = new Set(); // trackSid das transmissões dos outros que você escondeu
var tilesVisiveis = new Map();

function tileOculto(trackSid, info) {
    if (info.ehVoce) return info.origem === 'tela' && minhaTelaEscondida();
    return telasOcultas.has(trackSid);
}
function definirEsconderMinhaTela(sim) {
    esconderMinhaTela = Boolean(sim); previaPedida = !esconderMinhaTela;
    try { localStorage.setItem(CHAVE_ESCONDER_MINHA, esconderMinhaTela ? '1' : '0'); } catch (e) { /* vale até fechar */ }
    renderizarVideo();
}
function alternarTelaOculta(trackSid) {
    const info = tiles.get(trackSid);
    if (!info) return;
    if (info.ehVoce) { definirEsconderMinhaTela(!minhaTelaEscondida()); return; }
    if (telasOcultas.has(trackSid)) telasOcultas.delete(trackSid); else telasOcultas.add(trackSid);
    if (info.identidade) aplicarAudioDePessoa(info.identidade);
    renderizarVideo();
}
function mostrarTodasAsTelas() {
    const afetados = [...telasOcultas].map((sid) => tiles.get(sid)).filter(Boolean);
    telasOcultas.clear();
    afetados.forEach((i) => i.identidade && aplicarAudioDePessoa(i.identidade));
    if (minhaTelaEscondida()) definirEsconderMinhaTela(false); else renderizarVideo();
}
// Som da transmissão de alguém fica mudo se você escondeu a tela dele.
function telaDePessoaEscondida(identidade) {
    for (const [sid, info] of tiles) if (!info.ehVoce && info.identidade === identidade && info.origem === 'tela' && telasOcultas.has(sid)) return true;
    return false;
}
function abrirMenuEscolherTelas(botao) {
    const r = botao.getBoundingClientRect();
    abrirMenu(r.left, r.bottom + 4, () => {
        const itens = [{ titulo: 'Ver estas transmissões' }];
        tiles.forEach((info, sid) => {
            const tipo = info.origem === 'camera' ? 'câmera' : 'tela';
            const quem = info.ehVoce ? 'Você' : (info.nome || 'Alguém');
            itens.push({
                id: 'tela-' + sid, rotulo: `${info.origem === 'camera' ? '📷' : '🖥️'} ${quem} (${tipo})`,
                dica: info.ehVoce ? 'Só esconde daqui: os outros continuam vendo a sua transmissão.' : 'Escondida, ela para de ser baixada e o som dela fica mudo.',
                chave: !tileOculto(sid, info), mantemAberto: true, acao: () => alternarTelaOculta(sid)
            });
        });
        itens.push({ separador: true });
        itens.push({ id: 'todas', rotulo: '👁 Ver todas', mantemAberto: true, acao: mostrarTodasAsTelas });
        return { cabecalho: '📺 Quais telas ver', itens };
    });
}

function cartaoNoAr() {
    const c = elemento('div', 'cartao-no-ar');
    c.innerHTML = '<svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>';
    c.append(elemento('b', '', 'Você está transmitindo ' + (/^screen:/.test((fonteTransmitida || {}).id) ? 'a ' : '') + nomeDaFonteNoAr()), elemento('p', '', 'Quem está na chamada vê normalmente. A prévia só está escondida aqui para você.'));
    const diag = elemento('span', 'diagnostico-info'); diag.id = 'diagnostico-' + idTileLocal; mostrarDiagnostico(diag);
    const b = elemento('button', '', 'Ver prévia'); b.type = 'button'; b.addEventListener('click', () => definirEsconderMinhaTela(false));
    c.append(diag, b);
    return c;
}

// Troca o modo da área sem perder o estado de tela cheia (no celular ela é uma classe) nem os controles à mostra.
function classeDaGrade(grade, classe) {
    const manter = ['tela-cheia-celular', 'mostrar-barra'].filter((c) => grade.classList.contains(c));
    grade.className = [classe, ...manter].join(' ');
}
function renderizarVideo() {
    const grade = document.getElementById('grade-video');
    grade.innerHTML = '';
    const soUm = Boolean(telaCheiaDe) && tiles.has(telaCheiaDe) && document.fullscreenElement === grade;
    tilesVisiveis = new Map([...tiles].filter(([sid, info]) => (soUm ? sid === telaCheiaDe : !tileOculto(sid, info))));
    // Pausa quem está escondido: o vídeo sai da tela e o app para de baixar (economiza internet).
    tiles.forEach((info, sid) => { if (!tilesVisiveis.has(sid) && info.videoEl && info.videoEl.isConnected) info.videoEl.remove(); });
    atualizarBarraNoAr();
    const comBarra = tiles.size >= 2 && !soUm;
    if (tiles.size === 0) {
        classeDaGrade(grade, 'grade-video');
        grade.innerHTML = '<div class="placeholder-vazio"><div class="icone">▢</div>Nenhuma transmissão ativa neste canal</div>';
        return;
    }
    if (tilesVisiveis.size === 0 && [...tiles.values()].every((i) => i.ehVoce)) { // só a sua, e a prévia está escondida
        classeDaGrade(grade, 'grade-video modo-juntas');
        grade.appendChild(cartaoNoAr());
        return;
    }
    if (tilesVisiveis.size === 0) {
        classeDaGrade(grade, 'grade-video modo-juntas');
        grade.appendChild(barraTransmissoes());
        const vazio = document.createElement('div');
        vazio.className = 'placeholder-vazio';
        vazio.innerHTML = '<div class="icone">🙈</div>';
        vazio.appendChild(document.createTextNode('Você escondeu todas as transmissões. Use "Escolher telas" pra voltar a ver.'));
        grade.appendChild(vazio);
        return;
    }
    if (tilesVisiveis.size === 1) {
        const [trackSid, info] = [...tilesVisiveis.entries()][0];
        if (comBarra) {
            classeDaGrade(grade, 'grade-video modo-juntas');
            grade.appendChild(barraTransmissoes());
            const fileira = document.createElement('div');
            fileira.className = 'fileira-juntas';
            fileira.appendChild(criarElementoTile(trackSid, info, true));
            grade.appendChild(fileira);
        } else {
            classeDaGrade(grade, 'grade-video');
            grade.appendChild(criarElementoTile(trackSid, info, true));
        }
        return;
    }
    if (trackEmFoco && !tilesVisiveis.has(trackEmFoco)) trackEmFoco = null;
    if (tileEscolhido && !tilesVisiveis.has(tileEscolhido)) tileEscolhido = null;
    if (trackEmFoco) {
        classeDaGrade(grade, 'grade-video modo-foco');
        grade.appendChild(barraTransmissoes());
        grade.appendChild(criarElementoTile(trackEmFoco, tilesVisiveis.get(trackEmFoco), true));
        const linha = document.createElement('div');
        linha.className = 'linha-miniaturas';
        tilesVisiveis.forEach((info, trackSid) => { if (trackSid !== trackEmFoco) linha.appendChild(criarElementoTile(trackSid, info, false)); });
        grade.appendChild(linha);
    } else {
        classeDaGrade(grade, 'grade-video modo-juntas');
        grade.appendChild(barraTransmissoes());
        const fileira = document.createElement('div');
        const n = tilesVisiveis.size;
        fileira.className = 'fileira-juntas' + (n >= 4 ? ' em-grade' : '');
        const sids = [...tilesVisiveis.keys()];
        sids.forEach((trackSid, i) => {
            if (i > 0 && n < 4) fileira.appendChild(criarDivisoria(sids[i - 1], trackSid));
            const t = criarElementoTile(trackSid, tilesVisiveis.get(trackSid), true);
            t.style.flexGrow = String(pesoDe(trackSid));
            fileira.appendChild(t);
        });
        grade.appendChild(fileira);
    }
}

function adicionarTile(trackSid, elementoMidia, nome, ehVoce, extra = {}) {
    tiles.set(trackSid, { videoEl: elementoMidia, nome, ehVoce, identidade: extra.identidade || null, origem: extra.origem || null });
    renderizarVideo();
}
function removerTile(trackSid) {
    const saiu = tiles.get(trackSid);
    tiles.delete(trackSid);
    if (telasOcultas.delete(trackSid) && saiu && saiu.identidade) aplicarAudioDePessoa(saiu.identidade);
    pesosTiles.delete(trackSid);
    zoomTiles.delete(trackSid);
    if (tileEscolhido === trackSid) tileEscolhido = null;
    if (trackEmFoco === trackSid) trackEmFoco = null;
    // Acabou a transmissão que estava em tela cheia (ou a última de todas): volta para a janela.
    if ((telaCheiaDe === trackSid || tiles.size === 0) && document.fullscreenElement === document.getElementById('grade-video')) document.exitFullscreen().catch(() => {});
    if (tiles.size === 0 && document.body.classList.contains('modo-cinema')) { alternarModoCinema(false); return; } // acabou a transmissão: volta ao normal
    renderizarVideo();
}

// ---------- Lista de membros (coluna direita) ----------
// Alguém começou ou parou de falar: só liga/desliga o destaque de cada pessoa. Remontar a lista inteira várias
// vezes por segundo fazia ela piscar e fechava o menu de quem estava com o mouse em cima.
function atualizarDestaqueDeFala() {
    if (!vozConectada()) { atualizarListaMembros(); return; }
    const itens = document.querySelectorAll('#lista-membros .item-membro[data-identidade]');
    if (itens.length !== roomVoz.remoteParticipants.size + 1) { atualizarListaMembros(); atualizarSubMembrosVoz(); return; } // lista desatualizada: remonta
    itens.forEach((el) => el.classList.toggle('falando', identidadesFalando.has(el.dataset.identidade)));
    document.querySelectorAll('.sub-membro-voz[data-identidade]').forEach((el) => el.classList.toggle('falando', identidadesFalando.has(el.dataset.identidade)));
    renderizarFesta();
    enviarEstadoFlutuante();
}

function atualizarListaMembros() {
    const lista = document.getElementById('lista-membros');
    const titulo = document.getElementById('titulo-membros');
    lista.innerHTML = '';

    if (!vozConectada()) {
        titulo.style.display = 'none';
        renderizarFesta();
        enviarEstadoFlutuante();
        return;
    }

    titulo.style.display = 'block';
    const participantes = [roomVoz.localParticipant, ...roomVoz.remoteParticipants.values()];
    titulo.textContent = `EM "${canalVozAtual.nome}" — ${participantes.length}`;

    participantes.forEach(p => {
        const ehVoce = p === roomVoz.localParticipant;
        const nome = p.name || p.identity || '?';
        const transmitindo = [...p.videoTrackPublications.values()].some(pub => pub.source === LivekitClient.Track.Source.ScreenShare);
        const falando = identidadesFalando.has(p.identity);

        const item = document.createElement('div');
        item.className = 'item-membro' + (transmitindo ? ' transmitindo' : '') + (falando ? ' falando' : '');
        item.dataset.identidade = p.identity;
        const micLigado = ehVoce ? microfoneAtivo : p.isMicrophoneEnabled === true;
        const silenciado = !ehVoce && silenciadosPorIdentidade.has(p.identity);
        item.innerHTML = `
            <span class="avatar-participante"></span>
            <span>${ehVoce ? escaparHtml(nome) + ' (você)' : htmlNomeComConta(nome, contaDoParticipante(p))}</span>
            <span class="icone-mic ${micLigado ? 'ligado' : 'mudo'}" title="${micLigado ? 'Microfone ligado' : 'Microfone desligado'}">🎙️</span>
            ${silenciado ? '<span class="icone-silenciado" title="Você silenciou esta pessoa">🔇</span>' : ''}
            <span class="ponto-qualidade ${qualidadePorIdentidade.get(p.identity) || 'desconhecida'}"></span>`;
        aplicarAvatar(item.querySelector('.avatar-participante'), p.identity, nome, avatarDoParticipante(p, ehVoce ? avatarUsuarioAtual : null));
        { // cargos (Fundador, Moderador, Dono) também na lista da chamada
            const cargos = cargosDe(p.identity);
            if (cargos.length) { const sv = document.createElement('span'); sv.className = 'selos-voz'; cargos.forEach((c) => sv.appendChild(seloCargo(c))); item.children[1].appendChild(sv); }
        }
        // Clique normal: painel com os controles de volume. Botão direito: menu (silenciar, volume, mutar...).
        item.addEventListener('click', (e) => abrirPainelAudio(p.identity, nome, ehVoce, e.clientX, e.clientY, transmitindo, item));
        item.addEventListener('contextmenu', (e) => { e.preventDefault(); abrirMenuContexto(p.identity, nome, ehVoce, e.clientX, e.clientY, transmitindo); });
        lista.appendChild(item);
    });
    renderizarFesta();
    enviarEstadoFlutuante();
}





// ---------- Sons do app ----------
// Sons gerados na hora (sem arquivos) ou um arquivo escolhido pela pessoa (fica no IndexedDB).
// Só os ajustes ficam no localStorage. Nada disso vai para a chamada: só você ouve.
const CHAVE_SONS = 'estrivisor_sons';
let configSons = window.Sons ? window.Sons.validar(null) : null;
let contextoSons = null;
const buffersSons = new Map();     // id -> AudioBuffer do arquivo escolhido
const ultimoSomEm = new Map();     // id -> quando tocou (evita barulho repetido)
const somMensagemSeq = {};         // conversa -> última mensagem que já tocou som

function salvarConfigSons() {
    try { localStorage.setItem(CHAVE_SONS, JSON.stringify(configSons)); } catch (e) { /* vale só nesta sessão */ }
}
function contextoDeSons() {
    if (!contextoSons) {
        contextoSons = new AudioContext();
        // Sai pelo mesmo alto-falante escolhido em Voz e microfone (se o navegador permitir).
        try { if (typeof prefsAudio !== 'undefined' && prefsAudio.saidaId && contextoSons.setSinkId) contextoSons.setSinkId(prefsAudio.saidaId).catch(() => {}); } catch (e) { /* usa o padrão */ }
    }
    if (contextoSons.state === 'suspended') contextoSons.resume().catch(() => {});
    return contextoSons;
}

async function tocarSomApp(id, { forcar = false } = {}) {
    const S = window.Sons;
    if (!S || !configSons) return;
    const ev = S.evento(id);
    if (!ev) return;
    if (!forcar && (!configSons.ativo || !configSons.eventos[id])) return;
    const agora = Date.now();
    if (!forcar && agora - (ultimoSomEm.get(id) || 0) < 350) return; // não toca o mesmo som várias vezes seguidas
    ultimoSomEm.set(id, agora);
    try {
        const ctx = contextoDeSons();
        const saida = ctx.createGain();
        saida.gain.value = (configSons.volume / 100) * 0.8;
        saida.connect(ctx.destination);
        const buffer = buffersSons.get(id);
        if (buffer) {
            const fonte = ctx.createBufferSource();
            fonte.buffer = buffer;
            fonte.connect(saida);
            fonte.start();
            return;
        }
        const t0 = ctx.currentTime + 0.01;
        ev.notas.forEach((nota) => {
            const osc = ctx.createOscillator();
            const g = ctx.createGain();
            osc.type = nota.o;
            osc.frequency.value = nota.f;
            g.gain.setValueAtTime(0.0001, t0 + nota.t);
            g.gain.exponentialRampToValueAtTime(nota.v, t0 + nota.t + 0.012);
            g.gain.exponentialRampToValueAtTime(0.0001, t0 + nota.t + nota.d);
            osc.connect(g).connect(saida);
            osc.start(t0 + nota.t);
            osc.stop(t0 + nota.t + nota.d + 0.02);
        });
    } catch (e) { console.warn('[sons] não consegui tocar:', e.message); }
}

// Mensagem nova numa conversa: toca uma vez por mensagem (a conversa aberta e o aviso de fundo
// podem avisar a mesma mensagem; o mapa evita o som duplicado).
function somDeMensagem(chaveConversa, seq) {
    if (!(seq > (somMensagemSeq[chaveConversa] || 0))) return;
    somMensagemSeq[chaveConversa] = seq;
    tocarSomApp(String(chaveConversa).startsWith('d:') ? 'dm' : 'mensagem');
    if (String(chaveConversa).startsWith('d:')) avisarDm(String(chaveConversa).slice(2), seq);
}

// ---------- Aviso de mensagem direta (canto da tela) ----------
const CHAVE_AVISO_DM = 'estrivisor_aviso_dm';
let prefsAvisoDm = { ligado: true, texto: true };
try { const p = JSON.parse(localStorage.getItem(CHAVE_AVISO_DM) || 'null'); if (p && typeof p === 'object') prefsAvisoDm = { ligado: p.ligado !== false, texto: p.texto !== false }; } catch (e) { /* usa o padrão */ }
(function ligarOpcoesAvisoDm() {
    const ligado = document.getElementById('cfg-aviso-dm'), texto = document.getElementById('cfg-aviso-dm-texto');
    const mostrar = () => { ligado.checked = prefsAvisoDm.ligado; texto.checked = prefsAvisoDm.texto; texto.disabled = !prefsAvisoDm.ligado; };
    const salvar = () => { prefsAvisoDm = { ligado: ligado.checked, texto: texto.checked }; try { localStorage.setItem(CHAVE_AVISO_DM, JSON.stringify(prefsAvisoDm)); } catch (e) {} mostrar(); };
    ligado.addEventListener('change', salvar); texto.addEventListener('change', salvar);
    mostrar();
})();
if (window.electronAPI && typeof window.electronAPI.aoAbrirDm === 'function') {
    window.electronAPI.aoAbrirDm((usuario) => { if ((amigosEstado.amigos || []).some((a) => a.usuario === usuario)) abrirAmigos('amigos', usuario); });
}
const avisoDmMostrado = {}; // usuario -> última mensagem já avisada
async function avisarDm(usuario, seq) {
    if (!prefsAvisoDm.ligado || !(seq > (avisoDmMostrado[usuario] || 0))) return;
    avisoDmMostrado[usuario] = seq;
    const olhando = document.visibilityState === 'visible' && document.hasFocus();
    if (olhando && dmAtual && dmAtual.usuario === usuario && chatDm.ativo()) return; // já está lendo essa conversa
    const amigo = (amigosEstado.amigos || []).find((a) => a.usuario === usuario);
    let msg = null;
    try {
        const d = await api('GET', `/dm/${encodeURIComponent(usuario)}/mensagens?depois=${Math.max(0, seq - 1)}&limite=5`);
        const lista = d.mensagens || [];
        msg = lista.filter((m) => m.usuario === usuario).pop() || null;
        if (lista.length && !msg) return; // a mensagem nova é sua (mandada de outro aparelho)
    } catch (e) { /* sem o texto, avisa só quem mandou */ }
    const nome = (msg && msg.nome) || (amigo && amigo.nome) || 'Alguém';
    const avatar = (msg && msg.avatar) || (amigo && amigo.avatar) || null;
    const texto = !prefsAvisoDm.texto || !msg ? 'Mandou uma mensagem' : (msg.texto ? textoSemCodigo(String(msg.texto).replace(/\s+/g, ' ').trim()) : (msg.imagem ? '📷 Mandou uma imagem' : 'Mandou uma mensagem'));
    mostrarCartaoDm(usuario, nome, avatar, texto);
    avisarFlutuante('💬 ' + nome + ' mandou mensagem');
    if (window.electronAPI && typeof window.electronAPI.avisarDm === 'function') window.electronAPI.avisarDm({ usuario, nome, texto: texto.slice(0, 140) }).catch(() => {});
}
function mostrarCartaoDm(usuario, nome, avatar, texto) {
    const container = document.getElementById('container-notificacoes');
    [...container.querySelectorAll('.aviso-dm')].filter((c) => c.dataset.usuario === usuario).forEach((c) => c.remove()); // um por pessoa
    const avisos = container.querySelectorAll('.aviso-dm');
    if (avisos.length >= 3) avisos[0].remove();
    const cartao = document.createElement('div');
    cartao.className = 'notificacao aviso-dm';
    cartao.dataset.usuario = usuario;
    cartao.setAttribute('role', 'button');
    cartao.title = 'Abrir a conversa';
    const av = document.createElement('span'); av.className = 'avatar-participante';
    aplicarAvatar(av, usuario, nome, avatar);
    const corpo = document.createElement('div'); corpo.className = 'aviso-dm-corpo';
    const n = document.createElement('div'); n.className = 'aviso-dm-nome'; n.textContent = '💬 ' + nome;
    const t = document.createElement('div'); t.className = 'aviso-dm-texto'; t.textContent = texto.slice(0, 200);
    corpo.append(n, t);
    const fechar = document.createElement('button'); fechar.className = 'nota-fechar'; fechar.textContent = '✕'; fechar.title = 'Fechar';
    fechar.addEventListener('click', (e) => { e.stopPropagation(); cartao.remove(); });
    cartao.addEventListener('click', () => { cartao.remove(); abrirAmigos('amigos', usuario); });
    cartao.append(av, corpo, fechar);
    container.appendChild(cartao);
    let tempo = setTimeout(() => cartao.remove(), 8000);
    cartao.addEventListener('mouseenter', () => clearTimeout(tempo)); // parado em cima: não some
    cartao.addEventListener('mouseleave', () => { tempo = setTimeout(() => cartao.remove(), 4000); });
}

(function ligarSons() {
    const S = window.Sons;
    const lista = document.getElementById('lista-sons');
    if (!S || !lista) return;
    try { configSons = S.validar(JSON.parse(localStorage.getItem(CHAVE_SONS) || 'null')); } catch (e) { configSons = S.validar(null); }

    const atualizarLinha = (id) => {
        const linha = lista.querySelector(`[data-som="${id}"]`);
        if (!linha) return;
        const c = configSons.custom[id];
        linha.querySelector('.info-som').textContent = c ? `Seu arquivo: ${c.nome || 'áudio'}` : 'Som padrão do app';
        linha.querySelector('.btn-restaurar-som').style.display = c ? '' : 'none';
        linha.querySelector('input[type=checkbox]').checked = configSons.eventos[id];
    };

    S.EVENTOS.forEach((ev) => {
        const linha = document.createElement('div');
        linha.className = 'linha-som';
        linha.dataset.som = ev.id;
        const marca = document.createElement('input'); marca.type = 'checkbox'; marca.title = 'Tocar este som';
        marca.style.width = 'auto';
        const texto = document.createElement('div'); texto.className = 'texto-som';
        const nome = document.createElement('div'); nome.className = 'nome-som'; nome.textContent = ev.nome;
        const info = document.createElement('div'); info.className = 'dica-config info-som';
        texto.append(nome, info);
        const botoes = document.createElement('div'); botoes.className = 'botoes-som';
        const testar = document.createElement('button'); testar.type = 'button'; testar.textContent = '▶ Testar';
        const escolher = document.createElement('button'); escolher.type = 'button'; escolher.textContent = 'Trocar';
        const restaurar = document.createElement('button'); restaurar.type = 'button'; restaurar.className = 'btn-restaurar-som'; restaurar.textContent = 'Voltar ao padrão';
        const arquivo = document.createElement('input'); arquivo.type = 'file'; arquivo.accept = 'audio/*'; arquivo.style.display = 'none';
        botoes.append(testar, escolher, restaurar, arquivo);
        linha.append(marca, texto, botoes);
        lista.appendChild(linha);

        marca.addEventListener('change', () => { configSons.eventos[ev.id] = marca.checked; salvarConfigSons(); });
        testar.addEventListener('click', () => tocarSomApp(ev.id, { forcar: true }));
        escolher.addEventListener('click', () => arquivo.click());
        arquivo.addEventListener('change', async () => {
            const f = arquivo.files && arquivo.files[0];
            arquivo.value = '';
            if (!f) return;
            const v = S.validarArquivo(f);
            if (!v.ok) return mostrarNotificacao(v.erro);
            try {
                const buffer = await contextoDeSons().decodeAudioData(await f.arrayBuffer());
                if (buffer.duration > S.MAX_SEGUNDOS) return mostrarNotificacao(`Som longo demais (máximo de ${S.MAX_SEGUNDOS} segundos).`);
                await bancoAreas('readwrite', (loja) => loja.put(f, 'som-' + ev.id));
                buffersSons.set(ev.id, buffer);
                configSons.custom[ev.id] = { tipo: f.type, nome: String(f.name || '').slice(0, 60) };
                salvarConfigSons();
                atualizarLinha(ev.id);
                tocarSomApp(ev.id, { forcar: true });
            } catch (e) {
                mostrarNotificacao('Não consegui abrir esse áudio. Tente um MP3 ou WAV.');
            }
        });
        restaurar.addEventListener('click', async () => {
            try { await bancoAreas('readwrite', (loja) => loja.delete('som-' + ev.id)); } catch (e) { /* já não existia */ }
            buffersSons.delete(ev.id);
            delete configSons.custom[ev.id];
            salvarConfigSons();
            atualizarLinha(ev.id);
        });
        atualizarLinha(ev.id);
    });

    const ativo = document.getElementById('check-sons-ativo');
    const volume = document.getElementById('slider-sons');
    const valor = document.getElementById('valor-sons');
    ativo.checked = configSons.ativo;
    volume.value = configSons.volume; valor.textContent = configSons.volume + '%';
    ativo.addEventListener('change', () => { configSons.ativo = ativo.checked; salvarConfigSons(); });
    volume.addEventListener('input', () => { configSons.volume = Number(volume.value); valor.textContent = volume.value + '%'; });
    volume.addEventListener('change', () => { salvarConfigSons(); tocarSomApp('mensagem', { forcar: true }); });

    // Carrega os arquivos que a pessoa já tinha escolhido.
    (async () => {
        for (const id of Object.keys(configSons.custom)) {
            try {
                const f = await bancoAreas('readonly', (loja) => loja.get('som-' + id));
                if (!f || !S.validarArquivo(f).ok) throw new Error('sumiu');
                buffersSons.set(id, await contextoDeSons().decodeAudioData(await f.arrayBuffer()));
            } catch (e) {
                delete configSons.custom[id]; // o arquivo sumiu: volta ao som padrão
                atualizarLinha(id);
            }
        }
        salvarConfigSons();
    })();
})();

// ---------- Imagens e animações por área ----------
// O arquivo fica guardado (como veio, pra não perder a animação) no IndexedDB deste computador;
// só os ajustes ficam no localStorage. Cada área ganha uma "camada" atrás do conteúdo dela.
const CHAVE_AREAS = 'estrivisor_areas';
let metaAreas = {};               // id -> { escuro, ajuste, tipo, nome }
const urlsAreas = new Map();      // id -> URL do arquivo (blob:)

function abrirBancoAreas() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open('estrivisor-imagens', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('areas');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}
async function bancoAreas(modo, fn) {
    const db = await abrirBancoAreas();
    try {
        return await new Promise((resolve, reject) => {
            const tx = db.transaction('areas', modo);
            const req = fn(tx.objectStore('areas'));
            tx.oncomplete = () => resolve(req ? req.result : undefined);
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
        });
    } finally { db.close(); }
}
function salvarMetaAreas() {
    try { localStorage.setItem(CHAVE_AREAS, JSON.stringify(metaAreas)); } catch (e) { /* vale só nesta sessão */ }
}

function camadaDaArea(area) {
    return area.fixa ? document.getElementById('camada-area-' + area.id) : document.querySelector(area.seletor + ' > .camada-area');
}

function desenharAreaNaTela(area) {
    const A = window.Areas;
    const meta = metaAreas[area.id];
    const url = urlsAreas.get(area.id);
    const alvo = area.fixa ? document.body : document.querySelector(area.seletor);
    if (!alvo) return;
    const antiga = camadaDaArea(area);
    if (antiga) antiga.remove();
    if (!meta || !url) { if (!area.fixa) alvo.classList.remove('alvo-imagem'); atualizarClasseFundoAnim(); return; }

    const camada = document.createElement('div');
    camada.className = 'camada-area' + (area.fixa ? ' fixa' : '');
    if (area.fixa) camada.id = 'camada-area-' + area.id;
    camada.style.setProperty('--escuro', String(meta.escuro / 100));
    camada.style.setProperty('--ajuste-img', meta.ajuste);
    let midia;
    if (A.ehVideo(meta.tipo)) {
        midia = document.createElement('video');
        midia.muted = true; midia.loop = true; midia.autoplay = true; midia.playsInline = true; midia.controls = false;
        midia.disablePictureInPicture = true;
        midia.addEventListener('error', () => { mostrarNotificacao('Não consegui reproduzir esse vídeo. Tente MP4 (H.264) ou WebM.'); removerImagemDaArea(area.id); });
    } else {
        midia = document.createElement('img');
        midia.alt = ''; midia.draggable = false;
        midia.addEventListener('error', () => { mostrarNotificacao('Não consegui abrir essa imagem.'); removerImagemDaArea(area.id); });
    }
    midia.src = url;
    const escura = document.createElement('div');
    escura.className = 'escura';
    camada.appendChild(midia);
    camada.appendChild(escura);
    if (area.fixa) document.body.insertBefore(camada, document.body.firstChild);
    else { alvo.classList.add('alvo-imagem'); alvo.insertBefore(camada, alvo.firstChild); }
    atualizarClasseFundoAnim();
}

function atualizarClasseFundoAnim() {
    document.body.classList.toggle('com-fundo-anim', Boolean(metaAreas.app && urlsAreas.get('app')));
}

function atualizarLinhaArea(area) {
    const linha = document.querySelector(`.linha-area[data-area="${area.id}"]`);
    if (!linha) return;
    const meta = metaAreas[area.id];
    linha.querySelector('.info-area').textContent = meta ? (meta.nome || 'Arquivo escolhido') : 'Nenhuma imagem.';
    linha.querySelector('.btn-remover-area').disabled = !meta;
    linha.querySelector('.opcoes-area').style.display = meta ? 'grid' : 'none';
    if (meta) {
        linha.querySelector('.slider-area').value = meta.escuro;
        linha.querySelector('.valor-escuro').textContent = meta.escuro + '%';
        linha.querySelector('.select-ajuste').value = meta.ajuste;
    }
}

async function escolherImagemDaArea(id, arquivo) {
    const A = window.Areas;
    const area = A.AREAS.find((a) => a.id === id);
    if (!area) return;
    const v = A.validarArquivo(arquivo);
    if (!v.ok) return mostrarNotificacao(v.erro);
    try {
        await bancoAreas('readwrite', (loja) => loja.put(arquivo, id));
    } catch (e) {
        return mostrarNotificacao('Não consegui guardar esse arquivo no app.');
    }
    const antiga = urlsAreas.get(id);
    if (antiga) URL.revokeObjectURL(antiga);
    urlsAreas.set(id, URL.createObjectURL(arquivo));
    const atual = metaAreas[id] ? A.validarAjustes(metaAreas[id]) : A.PADRAO;
    metaAreas[id] = { ...atual, tipo: arquivo.type, nome: String(arquivo.name || '').slice(0, 80) };
    salvarMetaAreas();
    desenharAreaNaTela(area);
    atualizarLinhaArea(area);
}

async function removerImagemDaArea(id) {
    const area = window.Areas.AREAS.find((a) => a.id === id);
    if (!area) return;
    try { await bancoAreas('readwrite', (loja) => loja.delete(id)); } catch (e) { /* já não existia */ }
    const antiga = urlsAreas.get(id);
    if (antiga) URL.revokeObjectURL(antiga);
    urlsAreas.delete(id);
    delete metaAreas[id];
    salvarMetaAreas();
    desenharAreaNaTela(area);
    atualizarLinhaArea(area);
}

// Janela escondida na bandeja: pausa vídeos e esconde as camadas (pra não gastar processador à toa).
document.addEventListener('visibilitychange', () => {
    document.querySelectorAll('.camada-area').forEach((c) => { c.style.display = document.hidden ? 'none' : ''; });
    document.querySelectorAll('.camada-area > video').forEach((v) => { if (document.hidden) v.pause(); else v.play().catch(() => {}); });
});

(async function ligarImagensPorArea() {
    const A = window.Areas;
    const lista = document.getElementById('lista-areas-imagem');
    if (!A || !lista) return;
    A.AREAS.forEach((area) => {
        const linha = document.createElement('div');
        linha.className = 'linha-area';
        linha.dataset.area = area.id;
        const nome = document.createElement('div'); nome.className = 'nome-area'; nome.textContent = area.nome;
        const desc = document.createElement('div'); desc.className = 'dica-config'; desc.textContent = area.desc;
        const botoes = document.createElement('div'); botoes.className = 'botoes-area';
        const escolher = document.createElement('button'); escolher.type = 'button'; escolher.textContent = 'Escolher arquivo';
        const remover = document.createElement('button'); remover.type = 'button'; remover.className = 'btn-remover-area'; remover.textContent = 'Remover'; remover.disabled = true;
        const info = document.createElement('span'); info.className = 'dica-config info-area'; info.textContent = 'Nenhuma imagem.';
        const entrada = document.createElement('input'); entrada.type = 'file'; entrada.style.display = 'none';
        entrada.accept = A.TIPOS.join(',');
        botoes.append(escolher, remover, info, entrada);
        const opcoes = document.createElement('div'); opcoes.className = 'opcoes-area'; opcoes.style.display = 'none';
        const rotEscuro = document.createElement('div'); rotEscuro.className = 'rotulo-config';
        const valor = document.createElement('span'); valor.className = 'valor-escuro'; valor.textContent = '40%';
        rotEscuro.append('Escurecer ', valor);
        const slider = document.createElement('input'); slider.type = 'range'; slider.className = 'slider-area'; slider.min = '0'; slider.max = '90'; slider.step = '5';
        const rotAjuste = document.createElement('div'); rotAjuste.className = 'rotulo-config'; rotAjuste.textContent = 'Encaixe';
        const sel = document.createElement('select'); sel.className = 'select-ajuste';
        [['cover', 'Cobrir a área'], ['contain', 'Mostrar inteira'], ['fill', 'Esticar']].forEach(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); });
        opcoes.append(rotEscuro, slider, rotAjuste, sel);
        linha.append(nome, desc, botoes, opcoes);
        lista.appendChild(linha);

        escolher.addEventListener('click', () => entrada.click());
        entrada.addEventListener('change', () => { const f = entrada.files && entrada.files[0]; entrada.value = ''; if (f) escolherImagemDaArea(area.id, f); });
        remover.addEventListener('click', () => removerImagemDaArea(area.id));
        const mudou = () => {
            if (!metaAreas[area.id]) return;
            metaAreas[area.id] = { ...metaAreas[area.id], ...A.validarAjustes({ escuro: Number(slider.value), ajuste: sel.value }) };
            valor.textContent = metaAreas[area.id].escuro + '%';
            const camada = camadaDaArea(area);
            if (camada) { camada.style.setProperty('--escuro', String(metaAreas[area.id].escuro / 100)); camada.style.setProperty('--ajuste-img', metaAreas[area.id].ajuste); }
        };
        slider.addEventListener('input', mudou);
        slider.addEventListener('change', () => { mudou(); salvarMetaAreas(); });
        sel.addEventListener('change', () => { mudou(); salvarMetaAreas(); });
    });

    // Carrega o que já estava guardado.
    let salvo = {};
    try { salvo = A.validarMeta(JSON.parse(localStorage.getItem(CHAVE_AREAS) || '{}')); } catch (e) { salvo = {}; }
    for (const area of A.AREAS) {
        if (!salvo[area.id]) continue;
        try {
            const arquivo = await bancoAreas('readonly', (loja) => loja.get(area.id));
            if (arquivo && arquivo.size > 0 && arquivo.size <= A.MAX_BYTES && A.TIPOS.includes(arquivo.type)) {
                urlsAreas.set(area.id, URL.createObjectURL(arquivo));
                metaAreas[area.id] = { ...salvo[area.id], tipo: arquivo.type };
            }
        } catch (e) { /* arquivo sumiu: a área fica sem imagem */ }
    }
    salvarMetaAreas();
    A.AREAS.forEach((area) => { desenharAreaNaTela(area); atualizarLinhaArea(area); });
})();

// ---------- Cores e estilo ----------
// Tudo vira variável CSS (valores validados em estilo.js). Fica salvo só neste computador.
const CHAVE_ESTILO = 'estrivisor_estilo';
let estilo = window.Estilo ? window.Estilo.estadoPadrao() : null;

function aplicarEstilo() {
    if (!estilo || !window.Estilo) return;
    const raiz = document.documentElement;
    const vars = window.Estilo.variaveis(estilo);
    Object.keys(vars).forEach((k) => raiz.style.setProperty(k, vars[k]));
    document.body.style.fontFamily = window.Estilo.FONTES[estilo.fonte].css;
    document.body.classList.toggle('raio-custom', estilo.raio !== window.Estilo.LIMITES.raio[2]);
    document.body.classList.toggle('avatar-custom', estilo.avatar !== 'circulo');
    if (window.electronAPI && window.electronAPI.definirZoom) window.electronAPI.definirZoom(estilo.zoom / 100);
    // Controles da tela
    const def = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    const txt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    ['sinal', 'bg', 'painel', 'texto'].forEach((k) => def('cor-' + k, estilo.cores[k]));
    def('select-fonte', estilo.fonte); def('select-avatar', estilo.avatar);
    def('slider-zoom', estilo.zoom); txt('valor-zoom', estilo.zoom + '%');
    def('slider-raio', estilo.raio); txt('valor-raio', estilo.raio + ' px');
    document.querySelectorAll('#lista-temas .chip-tema').forEach((c) => c.classList.toggle('ativo', c.dataset.tema === estilo.tema));
}
function salvarEstilo() {
    try { localStorage.setItem(CHAVE_ESTILO, JSON.stringify(estilo)); } catch (e) { /* vale só nesta sessão */ }
}

(function ligarEstilo() {
    const E = window.Estilo;
    if (!E) return;
    try { estilo = E.validar(JSON.parse(localStorage.getItem(CHAVE_ESTILO) || 'null')); } catch (e) { estilo = E.estadoPadrao(); }

    const lista = document.getElementById('lista-temas');
    if (lista) {
        Object.keys(E.TEMAS).forEach((id) => {
            const t = E.TEMAS[id];
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'chip-tema'; b.dataset.tema = id;
            const amostra = document.createElement('span');
            amostra.className = 'amostra';
            [t.cores.bg, t.cores.painel, t.cores.sinal].forEach((c) => { const i = document.createElement('i'); i.style.backgroundColor = c; amostra.appendChild(i); });
            b.appendChild(amostra);
            b.appendChild(document.createTextNode(t.nome));
            b.addEventListener('click', () => { estilo.tema = id; estilo.cores = { ...t.cores }; aplicarEstilo(); salvarEstilo(); });
            lista.appendChild(b);
        });
        const p = document.createElement('button');
        p.type = 'button'; p.className = 'chip-tema'; p.dataset.tema = 'personalizado'; p.textContent = 'Personalizado'; p.disabled = true;
        lista.appendChild(p);
    }
    const selFonte = document.getElementById('select-fonte');
    if (selFonte) Object.keys(E.FONTES).forEach((id) => {
        const o = document.createElement('option'); o.value = id; o.textContent = E.FONTES[id].nome; selFonte.appendChild(o);
    });

    ['sinal', 'bg', 'painel', 'texto'].forEach((k) => {
        const el = document.getElementById('cor-' + k);
        if (!el) return;
        el.addEventListener('input', () => {
            const base = {};
            E.CHAVES_BASE.forEach((c) => { base[c] = estilo.cores[c]; });
            base[k] = el.value;
            estilo.cores = E.derivar(base);
            estilo.tema = 'personalizado';
            aplicarEstilo();
        });
        el.addEventListener('change', salvarEstilo);
    });
    const ligar = (id, evento, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(evento, fn); };
    ligar('select-fonte', 'change', (e) => { estilo.fonte = e.target.value; aplicarEstilo(); salvarEstilo(); });
    ligar('select-avatar', 'change', (e) => { estilo.avatar = e.target.value; aplicarEstilo(); salvarEstilo(); });
    ligar('slider-raio', 'input', (e) => { estilo.raio = Number(e.target.value); aplicarEstilo(); });
    ligar('slider-raio', 'change', salvarEstilo);
    // O zoom só é aplicado ao soltar o controle (mexer na tela enquanto se arrasta o controle faria ele fugir).
    ligar('slider-zoom', 'input', (e) => { const v = document.getElementById('valor-zoom'); if (v) v.textContent = e.target.value + '%'; });
    ligar('slider-zoom', 'change', (e) => { estilo.zoom = Number(e.target.value); aplicarEstilo(); salvarEstilo(); });
    ligar('btn-restaurar-estilo', 'click', () => { estilo = E.estadoPadrao(); aplicarEstilo(); salvarEstilo(); mostrarNotificacao('Aparência restaurada ao padrão.', 'info'); });
    // Valores vindos do armazenamento passam por validar(), então o raio/zoom já são válidos.
    estilo = E.validar(estilo);
    aplicarEstilo();
})();

// ---------- Layouts ----------
// O layout é só uma classe no <body> (layout-xxx) mais um pouco de CSS: nada muda no que o app
// faz. Fica salvo neste computador; qualquer valor desconhecido volta pro "Clássico".
const LAYOUTS = [
    { id: 'classico', nome: 'Clássico', desc: 'Como sempre foi: servidores, canais, conteúdo e membros.' },
    { id: 'espelhado', nome: 'Espelhado', desc: 'Todas as barras ficam à direita e o conteúdo à esquerda.' },
    { id: 'compacto', nome: 'Compacto', desc: 'Barras só com ícones (nome ao passar o mouse) e chat largo.' },
    { id: 'cinema', nome: 'Cinema', desc: 'Barras mínimas, transmissão grande e o chat ao lado dela.' },
    { id: 'duas', nome: 'Duas telas', desc: 'Assiste duas transmissões lado a lado, metade da tela cada.' },
    { id: 'festa', nome: 'Festa de voz', desc: 'Rostos grandes de quem está na sala; quem fala acende.' },
];
const CHAVE_LAYOUT = 'estrivisor_layout';

// Desenho pequeno de cada layout (só decoração do cartão).
function miniaturaLayout(id) {
    const f = (x, y, w, h, c) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1.5" fill="${c}"/>`;
    const B = '#23272c', C = '#3a4048', V = '#05070a';
    let g = '';
    if (id === 'classico') g = f(2, 2, 6, 56, B) + f(10, 2, 16, 56, B) + f(28, 2, 42, 56, C) + f(72, 2, 22, 56, B);
    else if (id === 'espelhado') g = f(2, 2, 42, 56, C) + f(46, 2, 22, 56, B) + f(70, 2, 16, 56, B) + f(88, 2, 6, 56, B);
    else if (id === 'compacto') g = f(2, 2, 5, 56, B) + f(9, 2, 6, 56, B) + f(17, 2, 53, 56, C) + f(72, 2, 22, 56, B);
    else if (id === 'cinema') g = f(2, 2, 5, 56, B) + f(9, 2, 6, 56, B) + f(17, 2, 56, 40, V) + f(17, 44, 56, 14, B) + f(75, 2, 19, 56, B);
    else if (id === 'duas') g = f(2, 2, 4, 56, B) + f(8, 2, 6, 56, B) + f(16, 2, 36, 40, V) + f(54, 2, 16, 40, V) + f(72, 2, 22, 56, B) + f(16, 44, 54, 14, C);
    else if (id === 'festa') g = f(2, 2, 6, 56, B) + f(10, 2, 16, 56, B) + '<circle cx="38" cy="22" r="7" fill="#2f6fed"/><circle cx="52" cy="22" r="7" fill="#ffb020"/><circle cx="45" cy="38" r="7" fill="#7a4fd0"/>' + f(72, 2, 22, 56, B);
    return `<svg viewBox="0 0 96 60" aria-hidden="true">${g}</svg>`;
}

function aplicarLayout(id) {
    if (!LAYOUTS.some((l) => l.id === id)) id = 'classico';
    LAYOUTS.forEach((l) => document.body.classList.remove('layout-' + l.id));
    document.body.classList.add('layout-' + id);
    // Entrando no Cinema com voz e um chat abertos: mostra os dois. Saindo: volta a mostrar só a voz.
    const areaTexto = document.getElementById('area-texto');
    const areaVoz = document.getElementById('area-voz');
    if (id === 'cinema' && areaVoz.style.display === 'flex' && canalTextoAtual) areaTexto.style.display = 'flex';
    if (id !== 'cinema' && areaVoz.style.display === 'flex' && areaTexto.style.display === 'flex') areaTexto.style.display = 'none';
    atualizarCinemaDuplo();
    document.querySelectorAll('#lista-layouts .cartao-layout[data-layout]').forEach((c) => c.classList.toggle('ativo', c.dataset.layout === id));
    try { localStorage.setItem(CHAVE_LAYOUT, id); } catch (e) { /* sem armazenamento: vale só nesta sessão */ }
    renderizarFesta();
}

// "Festa de voz": rostos grandes de quem está na sala (só desenha quando esse layout está ativo).
// ---------- Palco da ligação entre amigos ----------
function tempoDeLigacao(ms) {
    const t = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    const dois = (n) => String(n).padStart(2, '0');
    return h ? `${h}:${dois(m)}:${dois(s)}` : `${dois(m)}:${dois(s)}`;
}
function atualizarTempoLigacao() {
    const el = document.getElementById('palco-tempo');
    const ch = canalVozAtual && canalVozAtual.chamada;
    if (el) el.textContent = ch && ch.desde && vozConectada() ? tempoDeLigacao(Date.now() - ch.desde) : '';
}
setInterval(() => { if (canalVozAtual && canalVozAtual.chamada) atualizarTempoLigacao(); }, 1000);

function renderizarPalcoLigacao() {
    const area = document.getElementById('area-voz');
    const ch = canalVozAtual && canalVozAtual.chamada;
    area.classList.toggle('em-ligacao', Boolean(ch));
    if (!ch) { area.classList.remove('escolhendo-tela'); return; }
    if (transmitindoAgora) area.classList.add('escolhendo-tela');
    document.getElementById('palco-titulo').textContent = `📞 Ligação com ${ch.nome}`;
    atualizarTempoLigacao();

    const alvo = document.getElementById('palco-pessoas');
    alvo.textContent = '';
    const conectado = vozConectada();
    const pessoa = (identidade, nome, avatar, { falando = false, mudo = false, esperando = false, estado = '' } = {}) => {
        const caixa = document.createElement('div');
        caixa.className = 'palco-pessoa' + (falando ? ' falando' : '') + (esperando ? ' esperando' : '');
        const av = document.createElement('span');
        av.className = 'avatar-participante';
        aplicarAvatar(av, identidade, nome, avatar);
        aplicarMoldura(av, molduraDe(identidade));
        caixa.appendChild(av);
        if (mudo) { const m = document.createElement('span'); m.className = 'palco-mudo'; m.title = 'Microfone desligado'; m.textContent = '🔇'; caixa.appendChild(m); }
        const n = document.createElement('span'); n.className = 'palco-nome'; n.textContent = nome; caixa.appendChild(n);
        if (estado) { const e = document.createElement('span'); e.className = 'palco-estado'; e.textContent = estado; caixa.appendChild(e); }
        alvo.appendChild(caixa);
    };
    const eu = conectado ? roomVoz.localParticipant : null;
    pessoa(obterIdentidadeUsuario() || 'eu', (eu && eu.name) || obterNomeUsuario() || 'Você', eu ? avatarDoParticipante(eu, avatarUsuarioAtual) : avatarUsuarioAtual,
        { falando: Boolean(eu) && identidadesFalando.has(eu.identity), mudo: conectado && !microfoneAtivo, estado: conectado ? '' : 'Conectando…' });
    const outro = conectado ? [...roomVoz.remoteParticipants.values()][0] : null;
    if (outro) {
        pessoa(outro.identity, outro.name || ch.nome, avatarDoParticipante(outro, null), { falando: identidadesFalando.has(outro.identity), mudo: outro.isMicrophoneEnabled !== true });
    } else {
        const amigo = (amigosEstado.amigos || []).find((a) => a.usuario === ch.amigo);
        pessoa(ch.amigo || 'amigo', ch.nome, amigo ? amigo.avatar : null, { esperando: true, estado: `Esperando ${ch.nome} entrar…` });
    }

    const botao = (id, { texto, titulo, desligado = false, ativo = false, desabilitado = false }) => {
        const b = document.getElementById(id);
        b.textContent = texto; b.title = titulo; b.setAttribute('aria-label', titulo);
        b.classList.toggle('desligado', desligado); b.classList.toggle('ativo', ativo); b.disabled = desabilitado;
    };
    botao('palco-mic', microfoneAtivo ? { texto: '🎤', titulo: 'Desligar o microfone', desabilitado: !conectado } : { texto: '🔇', titulo: 'Ligar o microfone', desligado: true, desabilitado: !conectado });
    botao('palco-surdo', surdoAtivo ? { texto: '🔕', titulo: 'Voltar a ouvir', desligado: true } : { texto: '🎧', titulo: 'Parar de ouvir' });
    botao('palco-camera', { texto: '📹', titulo: cameraAtiva ? 'Desligar a câmera' : 'Ligar a câmera', ativo: cameraAtiva, desabilitado: !conectado });
    botao('palco-tela', { texto: '🖥️', titulo: transmitindoAgora ? 'Parar de transmitir' : 'Transmitir a tela', ativo: transmitindoAgora, desabilitado: !conectado });
    document.getElementById('palco-conversa').style.display = (amigosEstado.amigos || []).some((a) => a.usuario === ch.amigo) ? '' : 'none';
}
(function ligarPalcoLigacao() {
    const depois = () => setTimeout(renderizarPalcoLigacao, 250); // espera o botão do rodapé terminar
    document.getElementById('palco-mic').addEventListener('click', () => { document.getElementById('btn-microfone-rodape').click(); depois(); });
    document.getElementById('palco-surdo').addEventListener('click', () => { document.getElementById('btn-surdo-rodape').click(); renderizarPalcoLigacao(); });
    document.getElementById('palco-camera').addEventListener('click', () => { document.getElementById('btn-camera-rodape').click(); depois(); setTimeout(renderizarPalcoLigacao, 1500); });
    document.getElementById('palco-tela').addEventListener('click', () => {
        const area = document.getElementById('area-voz');
        if (transmitindoAgora) { document.getElementById('btn-tela-rodape').click(); return depois(); }
        // Abre a escolha da tela/janela (a mesma barra dos canais de voz), em cima do palco.
        area.classList.toggle('escolhendo-tela');
        if (area.classList.contains('escolhendo-tela')) document.getElementById('select-fontes').focus();
    });
    document.getElementById('palco-conversa').addEventListener('click', () => {
        const ch = canalVozAtual && canalVozAtual.chamada;
        const amigo = ch && (amigosEstado.amigos || []).find((a) => a.usuario === ch.amigo);
        if (amigo) abrirAmigos('amigos', amigo.usuario);
    });
    document.getElementById('palco-desligar').addEventListener('click', () => document.getElementById('btn-sair-voz').click());
})();

function renderizarFesta() {
    renderizarPalcoLigacao();
    const alvo = document.getElementById('festa-voz');
    if (!alvo) return;
    alvo.textContent = '';
    if (!document.body.classList.contains('layout-festa') || !vozConectada()) return;
    const todos = [roomVoz.localParticipant, ...roomVoz.remoteParticipants.values()];
    todos.forEach((p) => {
        const ehVoce = p === roomVoz.localParticipant;
        const nome = (p.name || p.identity || '?') + (ehVoce ? ' (você)' : '');
        const mic = ehVoce ? microfoneAtivo : p.isMicrophoneEnabled === true;
        const caixa = document.createElement('div');
        caixa.className = 'festa-pessoa' + (identidadesFalando.has(p.identity) ? ' falando' : '') + (mic ? '' : ' mudo');
        const av = document.createElement('span');
        av.className = 'avatar-participante';
        aplicarAvatar(av, p.identity, p.name || p.identity, avatarDoParticipante(p, ehVoce ? avatarUsuarioAtual : null));
        aplicarMoldura(av, molduraDe(p.identity));
        const n = document.createElement('span');
        n.className = 'nome-festa';
        n.textContent = nome;
        caixa.appendChild(av);
        caixa.appendChild(n);
        alvo.appendChild(caixa);
    });
}

(function ligarLayouts() {
    const lista = document.getElementById('lista-layouts');
    if (lista) {
        LAYOUTS.forEach((l) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'cartao-layout';
            b.dataset.layout = l.id;
            b.innerHTML = miniaturaLayout(l.id); // desenho fixo do próprio app (sem dados de fora)
            const n = document.createElement('span');
            n.className = 'nome-layout';
            n.textContent = l.nome;
            const d = document.createElement('span');
            d.className = 'desc-layout';
            d.textContent = l.desc;
            b.appendChild(n);
            b.appendChild(d);
            b.addEventListener('click', () => aplicarLayout(l.id));
            lista.appendChild(b);
        });
        // Atalho pra janela flutuante: ela combina com qualquer layout.
        const fl = document.createElement('button');
        fl.type = 'button';
        fl.id = 'cartao-layout-flutuante';
        fl.className = 'cartao-layout largo';
        const n = document.createElement('span');
        n.className = 'nome-layout';
        n.textContent = 'Janela flutuante (sobre o jogo)';
        const d = document.createElement('span');
        d.className = 'desc-layout';
        d.textContent = 'Liga/desliga o cartão da sala de voz por cima do jogo. Combina com qualquer layout; os ajustes estão na aba Janela flutuante.';
        fl.appendChild(n);
        fl.appendChild(d);
        fl.addEventListener('click', () => {
            const caixa = document.getElementById('check-janela-flutuante');
            if (caixa) caixa.click();
        });
        lista.appendChild(fl);
    }
    let salvo = 'classico';
    try { salvo = localStorage.getItem(CHAVE_LAYOUT) || 'classico'; } catch (e) { /* usa o clássico */ }
    aplicarLayout(salvo);
})();

// ---------- Janela flutuante (sala de voz por cima do jogo) ----------
// Manda o estado da sala pro processo principal só quando muda de verdade. Ele limpa
// e confere tudo antes de mostrar na janela flutuante.
let ultimoEstadoFlutuante = '';
let mensagemFlutuante = null; // última mensagem nova do chat (só aparece se a pessoa ligar)
let avisoFlutuante = null;    // { id, texto } de quem entrou/saiu; some sozinho em 5 s
let contadorAviso = 0, timerAvisoFlutuante = null;
function registrarMensagemFlutuante(m) {
    mensagemFlutuante = { autor: String(m.nome || '?').slice(0, 30), texto: textoSemCodigo(String(m.texto || (m.imagem ? '🖼️ imagem' : ''))).slice(0, 90) };
    enviarEstadoFlutuante();
}
let entradaNaVozEm = 0;
function avisarFlutuante(texto) {
    if (Date.now() - entradaNaVozEm < 3000) return; // quem já estava na sala não conta como "entrou"
    avisoFlutuante = { id: ++contadorAviso, texto: String(texto).slice(0, 60) };
    clearTimeout(timerAvisoFlutuante);
    timerAvisoFlutuante = setTimeout(() => { avisoFlutuante = null; enviarEstadoFlutuante(); }, 5000);
    enviarEstadoFlutuante();
}
function enviarEstadoFlutuante() {
    if (!window.electronAPI || !window.electronAPI.flutuanteEstado) return;
    let estado = { naVoz: false };
    if (vozConectada() && canalVozAtual) {
        const todos = [roomVoz.localParticipant, ...roomVoz.remoteParticipants.values()];
        estado = {
            naVoz: true,
            canal: canalVozAtual.nome,
            total: todos.length,
            microfone: microfoneAtivo,
            surdo: surdoAtivo,
            mensagem: mensagemFlutuante,
            aviso: avisoFlutuante,
            participantes: todos.slice(0, 12).map((p) => {
                const ehVoce = p === roomVoz.localParticipant;
                return {
                    id: p.identity,
                    nome: (p.name || p.identity || '?') + (ehVoce ? ' (você)' : ''),
                    avatar: avatarDoParticipante(p, ehVoce ? avatarUsuarioAtual : null) || '',
                    falando: identidadesFalando.has(p.identity),
                    mic: ehVoce ? microfoneAtivo : p.isMicrophoneEnabled === true,
                    voce: ehVoce,
                    transmitindo: [...p.videoTrackPublications.values()].some((pub) => pub.source === LivekitClient.Track.Source.ScreenShare),
                };
            }),
        };
    }
    const chave = JSON.stringify(estado);
    if (chave === ultimoEstadoFlutuante) return;
    ultimoEstadoFlutuante = chave;
    window.electronAPI.flutuanteEstado(estado).catch(() => { ultimoEstadoFlutuante = ''; });
}

(function ligarJanelaFlutuante() {
    const api = window.electronAPI;
    if (!api || !api.flutuanteLer) return;
    const caixa = document.getElementById('check-janela-flutuante');
    const caixaAtalho = document.getElementById('check-flutuante-atalho');
    const aviso = document.getElementById('aviso-flutuante-atalho');
    const caixaClique = document.getElementById('check-flutuante-clique');
    const caixaChat = document.getElementById('check-flutuante-chat');
    const caixaAvisos = document.getElementById('check-flutuante-avisos');
    const slider = document.getElementById('slider-flutuante-opacidade');
    const valor = document.getElementById('valor-flutuante-opacidade');

    function mostrar(o) {
        if (!o) return;
        if (caixa) caixa.checked = Boolean(o.ativa);
        if (caixaAtalho) caixaAtalho.checked = Boolean(o.atalho);
        if (caixaClique) caixaClique.checked = Boolean(o.clique);
        if (caixaChat) caixaChat.checked = Boolean(o.chat);
        if (caixaAvisos) caixaAvisos.checked = Boolean(o.avisos);
        if (slider) slider.value = String(o.opacidade);
        if (valor) valor.textContent = o.opacidade + '%';
        // Só avisa se o atalho está ligado, a janela também, e mesmo assim não foi reservado.
        const cartao = document.getElementById('cartao-layout-flutuante');
        if (cartao) cartao.classList.toggle('ativo', Boolean(o.ativa));
        if (aviso) aviso.style.display = (o.ativa && o.atalho && !o.atalhoFunciona) ? 'block' : 'none';
    }
    function mudar(opcoes) {
        return api.flutuanteDefinir(opcoes).then((o) => {
            mostrar(o);
            ultimoEstadoFlutuante = ''; // garante que a janela receba o estado atual
            enviarEstadoFlutuante();
        }).catch(() => api.flutuanteLer().then(mostrar).catch(() => {}));
    }

    api.flutuanteLer().then(mostrar).catch(() => {});
    if (caixa) caixa.addEventListener('change', () => mudar({ ativa: caixa.checked }));
    if (caixaAtalho) caixaAtalho.addEventListener('change', () => mudar({ atalho: caixaAtalho.checked }));
    if (caixaClique) caixaClique.addEventListener('change', () => mudar({ clique: caixaClique.checked }));
    if (caixaChat) caixaChat.addEventListener('change', () => mudar({ chat: caixaChat.checked }));
    if (caixaAvisos) caixaAvisos.addEventListener('change', () => mudar({ avisos: caixaAvisos.checked }));
    if (slider) {
        slider.addEventListener('input', () => { if (valor) valor.textContent = slider.value + '%'; });
        slider.addEventListener('change', () => mudar({ opacidade: Number(slider.value) }));
    }
    // A pessoa clicou no × da própria janela flutuante.
    api.aoFlutuanteMudou(() => { api.flutuanteLer().then(mostrar).catch(() => {}); });
    // Botões da janela flutuante: fazem o mesmo que os botões do rodapé.
    api.aoComandoFlutuante((comando) => {
        if (comando === 'mic') document.getElementById('btn-microfone-rodape').click();
        else if (comando === 'surdo') document.getElementById('btn-surdo-rodape').click();
        else if (comando === 'sair') document.getElementById('btn-sair-voz').click();
    });
})();

// Todo mundo do servidor na mesma sala: o 🔊 do canal vira a casinha.
function marcarSalaCheia(canal) {
    const icone = document.querySelector(`#sub-membros-${CSS.escape(canal.id)}`)?.previousElementSibling?.querySelector('.icone-canal');
    if (!icone) return;
    const membros = servidorAtual.membros || [];
    const cheia = temVisuais && membros.length >= 3 && membros.every((m) => (presencaParticipantes.get(String(m.usuario)) || {}).canalVoz === canal.id);
    if (icone.classList.contains('sala-cheia') === cheia) return;
    icone.classList.toggle('sala-cheia', cheia);
    if (cheia) { icone.innerHTML = window.Medalhas.medalha('casacheia', 3, 26); icone.title = 'Casa cheia: está todo mundo aqui!'; } else { icone.textContent = '🔊'; icone.title = ''; }
}
function atualizarSubMembrosVoz() {
    servidorAtual.canais.filter((c) => c.tipo === 'voz').forEach((canal) => {
        const sub = document.getElementById('sub-membros-' + canal.id);
        if (!sub) return;
        marcarSalaCheia(canal);
        const aoVivo = vozConectada() && canalVozAtual && canalVozAtual.id === canal.id;
        if (!aoVivo) { // só remonta quando algo mudou (a presença chega a cada 10 s, quase sempre igual)
            const assinatura = JSON.stringify([obterIdentidadeUsuario(), [...presencaParticipantes].filter(([, i]) => i.canalVoz === canal.id)]);
            if (sub.assinatura === assinatura) return;
            sub.assinatura = assinatura;
        } else sub.assinatura = null;
        sub.innerHTML = '';

        // Canal em que você está: lista ao vivo (quem fala, menu de áudio...).
        if (aoVivo) {
            const participantes = [roomVoz.localParticipant, ...roomVoz.remoteParticipants.values()];
            participantes.forEach(p => {
                const nome = p.name || p.identity || '?';
                const falando = identidadesFalando.has(p.identity);
                const div = document.createElement('div');
                div.className = 'sub-membro-voz clicavel' + (falando ? ' falando' : '');
                div.dataset.identidade = p.identity;
                const ehVoce = p === roomVoz.localParticipant;
                const transmitindo = [...p.videoTrackPublications.values()].some(pub => pub.source === LivekitClient.Track.Source.ScreenShare);
                const micLigado = ehVoce ? microfoneAtivo : p.isMicrophoneEnabled === true;
                const comMusica = [...p.audioTrackPublications.values()].some((pub) => pub.trackName === NOME_FAIXA_MUSICA);
                div.innerHTML = `<span class="mini-avatar"></span><span class="sub-nome">${escaparHtml(nome)}</span>${micLigado ? '' : '<span class="sub-mudo" title="Microfone desligado">🔇</span>'}${comMusica ? '<span class="selo-som" title="Transmitindo som (música)">🎵</span>' : ''}${transmitindo ? `<span class="selo-ao-vivo" data-previa-de="${escaparHtml(p.identity)}">Ao vivo</span>` : ''}`;
                aplicarAvatar(div.querySelector('.mini-avatar'), p.identity, nome, avatarDoParticipante(p, ehVoce ? avatarUsuarioAtual : null));
                // Clique: volume da pessoa (o que ficava na lista da direita). Botão direito: o menu completo.
                div.addEventListener('click', (e) => abrirPainelAudio(p.identity, nome, ehVoce, e.clientX, e.clientY, transmitindo, div));
                div.addEventListener('contextmenu', (e) => {
                    e.preventDefault();
                    abrirMenuContexto(p.identity, nome, ehVoce, e.clientX, e.clientY, transmitindo);
                });
                sub.appendChild(div);
            });
            return;
        }

        // Outros canais de voz: quem está lá (vem da presença, atualizada a cada poucos segundos).
        presencaParticipantes.forEach((info, identity) => {
            if (info.canalVoz !== canal.id) return;
            const div = document.createElement('div');
            div.className = 'sub-membro-voz clicavel';
            div.innerHTML = `<span class="mini-avatar"></span><span class="sub-nome">${escaparHtml(info.nome)}</span>${info.transmitindo ? `<span class="selo-ao-vivo" data-previa-de="${escaparHtml(identity)}">Ao vivo</span>` : ''}`;
            aplicarAvatar(div.querySelector('.mini-avatar'), identity, info.nome, info.avatar);
            if (identity !== obterIdentidadeUsuario()) {
                div.addEventListener('click', (e) => abrirMenuPessoa(e.clientX, e.clientY, identity, info.nome));
                div.addEventListener('contextmenu', (e) => { e.preventDefault(); abrirMenuPessoa(e.clientX, e.clientY, identity, info.nome); });
            }
            sub.appendChild(div);
        });
    });
}

// ============================================================
// Perfil, conquistas e resumo. Os números são medidos pelo SERVIDOR (tempo em chamada, mensagens...);
// o app só pede e desenha. Opções (Configurações > Privacidade > Seu perfil): perfil privado e registrar jogos.
// ============================================================
const CHAVE_PERFIL_PRIVADO = 'estrivisor_perfil_privado';
const CHAVE_REGISTRAR_JOGOS = 'estrivisor_registrar_jogos';
const lerFlag = (chave) => { try { return localStorage.getItem(chave) === '1'; } catch (e) { return false; } };
const gravarFlag = (chave, v) => { try { localStorage.setItem(chave, v ? '1' : '0'); } catch (e) { /* vale só até fechar o app */ } };
let perfilPrivado = lerFlag(CHAVE_PERFIL_PRIVADO);
let registrarJogos = lerFlag(CHAVE_REGISTRAR_JOGOS);
document.getElementById('check-registrar-jogos').checked = registrarJogos;
// Perfil privado: a escolha fica na CONTA e vale para todos os aparelhos. Servidor até a 3.17.1 não guarda (404): aí
// continua como era, com a marcação deste aparelho indo em cada aviso de presença.
let privacidadeNaConta = false;
let vezesPrivacidade = 0; // a pessoa mexeu enquanto o servidor respondia: vale o clique, não a resposta
function mostrarPerfilPrivado(sim) {
    perfilPrivado = sim; gravarFlag(CHAVE_PERFIL_PRIVADO, sim);
    document.getElementById('check-perfil-privado').checked = sim;
}
mostrarPerfilPrivado(perfilPrivado);
async function carregarPrivacidade() {
    if (!contaAtual) return;
    const vez = vezesPrivacidade;
    try {
        let d = await api('GET', '/conta/privacidade');
        // Primeira vez: leva para a conta a marcação que estava só neste aparelho.
        if (!d.naConta && perfilPrivado && vez === vezesPrivacidade) d = await api('POST', '/conta/privacidade', { perfilPrivado: true });
        if (vez !== vezesPrivacidade || typeof d.perfilPrivado !== 'boolean') return;
        privacidadeNaConta = true;
        document.getElementById('dica-perfil-privado').textContent = 'Só você vê o seu tempo em chamada, conquistas e resumo. Vale para todos os seus aparelhos.'; // com o servidor antigo ainda é por aparelho
        mostrarPerfilPrivado(d.perfilPrivado);
    } catch (e) { /* servidor antigo ou sem internet: fica a marcação deste aparelho */ }
}
document.getElementById('check-perfil-privado').addEventListener('change', async (e) => {
    const sim = e.target.checked; const vez = ++vezesPrivacidade;
    mostrarPerfilPrivado(sim);
    try { await api('POST', '/conta/privacidade', { perfilPrivado: sim }); privacidadeNaConta = true; carregarConquistasMembros(); }
    catch (err) {
        if (err.status === 404 || !contaAtual) return fazerPing(); // servidor antigo: vai no aviso de presença
        if (vez !== vezesPrivacidade) return;
        mostrarPerfilPrivado(!sim); mostrarNotificacao('Não consegui mudar: ' + err.message);
    }
});
document.getElementById('check-registrar-jogos').addEventListener('change', (e) => { registrarJogos = e.target.checked; gravarFlag(CHAVE_REGISTRAR_JOGOS, registrarJogos); });

// O que vai junto com o aviso de presença (o servidor só confere se faz sentido).
function dadosDePerfilParaPing() {
    const tela = transmitindoAgora && vozConectada();
    let jogo;
    if (tela && registrarJogos && fonteTransmitida && !/^screen:/.test(fonteTransmitida.id)) jogo = limparTituloJanela(fonteTransmitida.nome) || undefined;
    // "mudo" e "cinema" só servem para as medalhas (o servidor não tem como saber sozinho).
    return { transmitindo: tela, jogo, perfilPrivado: privacidadeNaConta ? undefined : perfilPrivado, mudo: vozConectada() ? !microfoneAtivo : undefined, cinema: Boolean(cinema) && vozConectada() ? true : undefined };
}

function elemento(tag, classe, conteudo) {
    const el = document.createElement(tag);
    if (classe) el.className = classe;
    if (conteudo !== undefined) el.textContent = conteudo;
    return el;
}
function desenharPerfil(d) {
    const P = window.Perfil;
    document.getElementById('perfil-nome').textContent = d.perfil.nome;
    document.getElementById('perfil-desde').textContent = 'No Estrivisor desde ' + new Date(d.perfil.desde).toLocaleDateString('pt-BR') + (d.perfil.meu && d.perfil.privado ? ' · perfil privado' : '');
    // Servidor antigo (sem a foto no perfil): usa a foto que o app já conhece de quem está online.
    const fotoConhecida = (presencaParticipantes.get(d.perfil.usuario) || {}).avatar;
    aplicarAvatar(document.getElementById('perfil-avatar'), d.perfil.usuario, d.perfil.nome, urlAvatarSegura(d.perfil.avatar) || urlAvatarSegura(fotoConhecida));
    document.getElementById('perfil-resumo').style.display = d.perfil.meu ? '' : 'none';
    document.getElementById('perfil-status').style.display = d.perfil.meu ? '' : 'none';
    {
        const j = window.Jogos.validar(d.perfil.jogando); const linha = document.getElementById('perfil-jogando');
        colocarArte(document.querySelector('#tela-perfil .perfil-topo'), j); linha.innerHTML = '';
        if (j) linha.append(elemento('b', '', 'Jogando ' + j.nome), elemento('span', '', window.Jogos.haQuanto(j.desde)));
    }
    const corpo = document.getElementById('perfil-corpo');
    corpo.innerHTML = '';
    if (d.novo) desenharPerfilNovo(d, corpo); else desenharNumerosAntigos(d, corpo);
    const lista = (titulo, itens, vazio) => {
        corpo.appendChild(elemento('div', 'perfil-sec', titulo));
        if (!itens.length) { corpo.appendChild(elemento('div', 'perfil-vazio', vazio)); return; }
        itens.forEach((i) => { const l = elemento('div', 'perfil-linha'); l.appendChild(elemento('span', '', i.nome)); l.appendChild(elemento('span', 'perfil-vazio', P.formatarDuracao(i.s))); corpo.appendChild(l); });
    };
    lista('MAIS TEMPO EM CHAMADA COM', d.topParceiros, 'Ainda sem dados.');
    lista('JOGOS MAIS TRANSMITIDOS', d.topJogos, d.perfil.meu ? 'Nada ainda. Para registrar, ligue em Configurações > Privacidade > Seu perfil.' : 'Nada registrado.');
    if (!d.novo) desenharConquistasAntigas(d, corpo);
}
// Perfil como era antes das medalhas com níveis (servidor que ainda não foi atualizado).
function desenharNumerosAntigos(d, corpo) {
    const P = window.Perfil; const n = d.numeros;
    document.querySelector('#tela-perfil .cartao-login').classList.remove('perfil-fundador');
    pintarNome(document.getElementById('perfil-nome'), ''); document.getElementById('perfil-titulo').textContent = ''; document.getElementById('perfil-medalhao').innerHTML = '';
    const grade = elemento('div', 'perfil-grade');
    [['🎙️ Em chamada', P.formatarDuracao(n.voz)], ['📺 Transmitindo', P.formatarDuracao(n.tela)], ['💬 Mensagens', String(n.msgs)],
        ['😂 Reações dadas', String(n.reacoes)], ['🏃 Maior chamada', P.formatarDuracao(n.maiorSessao)], ['🔥 Dias seguidos', `${n.sequenciaAtual} (recorde ${n.maiorSequencia})`]].forEach(([rotulo, valor]) => {
        const c = elemento('div', 'perfil-num'); c.appendChild(elemento('b', '', valor)); c.appendChild(elemento('span', '', rotulo)); grade.appendChild(c);
    });
    corpo.appendChild(grade);
}
function desenharConquistasAntigas(d, corpo) {
    const P = window.Perfil;
    const ganhas = d.conquistas.filter((c) => c.ganha).length;
    corpo.appendChild(elemento('div', 'perfil-sec', `CONQUISTAS — ${ganhas} de ${d.conquistas.length}`));
    const gc = elemento('div', 'conquistas-grade');
    d.conquistas.slice().sort((a, b) => Number(b.ganha) - Number(a.ganha)).forEach((c) => {
        const el = elemento('div', 'conquista' + (c.ganha ? ' ganha' : ''));
        el.appendChild(elemento('span', 'ic', c.icone));
        const txt = elemento('div');
        txt.appendChild(elemento('b', '', c.titulo));
        txt.appendChild(elemento('div', 'ds', c.desc));
        if (!c.ganha) {
            const fmt = (v) => (c.unidade === 'tempo' ? P.formatarDuracao(v) : String(v));
            txt.appendChild(elemento('div', 'ds', `${fmt(c.valor)} de ${fmt(c.meta)}`));
            const barra = elemento('div', 'barra'); const i = document.createElement('i'); i.style.width = Math.min(100, Math.round(c.valor / c.meta * 100)) + '%'; barra.appendChild(i); txt.appendChild(barra);
        }
        el.appendChild(txt); gc.appendChild(el);
    });
    corpo.appendChild(gc);
}
// ============================================================
// Medalhas: desenhos em modulos/medalhas.js, regras no servidor. Aqui: moldura na foto, vitrine, tela com
// todas, aviso ao ganhar e emotes. Com um servidor antigo (sem "id" nas medalhas) tudo continua como era.
// ============================================================
{ // os degradês dos desenhos ficam uma vez só na página (display:none quebraria as cores)
    const d = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    d.setAttribute('width', '0'); d.setAttribute('height', '0'); d.setAttribute('aria-hidden', 'true'); d.style.position = 'absolute';
    d.innerHTML = window.Medalhas.defs;
    document.body.prepend(d);
}
// Coloca (ou tira) a moldura em volta de uma foto já desenhada por aplicarAvatar.
function aplicarMoldura(el, id) {
    if (!el) return;
    const antiga = el.querySelector(':scope > .moldura-foto'); if (antiga) antiga.remove();
    const svg = window.Medalhas.moldura(id);
    el.classList.toggle('com-moldura', Boolean(svg));
    if (svg) el.insertAdjacentHTML('beforeend', svg);
}
// Cor do nome: classe "nome-cor-..." (fundador, cristal, champanhe). Cor desconhecida não faz nada.
const CORES_DE_NOME = ['fundador', 'cristal', 'champanhe'];
function pintarNome(el, cor) { if (el) CORES_DE_NOME.forEach((c) => el.classList.toggle('nome-cor-' + c, c === cor)); }
const corDoNome = (usuario) => (visuaisMembros.get(String(usuario)) || {}).cor || '';
const molduraDe = (usuario) => (visuaisMembros.get(String(usuario)) || {}).moldura || '';
const ehFundadorDoApp = (usuario) => (cargosMembros.get(String(usuario)) || []).includes('fundador');
// Selos ao lado do nome: Fundador, Pioneiro e a medalha escolhida. quais = 'especiais' (só os dois) ou 'escolhida'.
function selosDoNome(usuario, t = 20, quais = '') {
    const v = visuaisMembros.get(String(usuario));
    const saida = document.createDocumentFragment();
    const por = (id, medalha, nivel = 0) => { const s = document.createElement('span'); s.className = 'selo-nome'; dicaDeMedalha(s, { id, nivel, ...medalha }); s.innerHTML = window.Medalhas.medalha(id, nivel, nivel || /^[st]_/.test(id) ? t + 6 : t); saida.appendChild(s); };
    if (quais !== 'escolhida' && temVisuais && ehFundadorDoApp(usuario)) por('fundador', { titulo: 'Fundador', desc: 'Criou e administra o Estrivisor.', unico: true });
    if (quais !== 'escolhida' && v && v.pioneiro) por('pioneiro', { titulo: `Pioneiro nº ${v.pioneiro}`, desc: 'Está aqui desde os primórdios.', unico: true });
    if (quais !== 'especiais' && v && v.destaque) por(v.destaque, (conquistasMembros.get(String(usuario)) || []).find((c) => c.id === v.destaque) || { titulo: '' }, v.destaqueNivel);
    return saida;
}
const nivelPorExtenso = (c) => (c.temporada ? 'temporada' : '') ||  (c.secreta ? 'secreta' : c.unico || c.niveis === 1 ? '' : (window.Medalhas.NIVEIS[c.nivel] || '').toLowerCase());
// Passar o mouse numa medalha da lista: o nome e como se ganha. (Quantas pessoas têm fica só no perfil.)
function dicaDeMedalha(el, c) {
    const nivel = nivelPorExtenso(c);
    el.title = [c.titulo + (nivel ? ' (' + nivel + ')' : ''), c.desc || (c.secreta ? 'Só quem ganhou sabe como.' : '')].filter(Boolean).join('\n');
}
function raridade(id) {
    const n = quantosTem[id]; const total = (servidorAtual.membros || []).length;
    if (!n || !total) return '';
    return n === 1 ? 'Só 1 pessoa do servidor tem' : `${n} de ${total} pessoas do servidor têm`;
}
function elementoMedalha(id, nivel, t, opcoes) {
    const s = document.createElement('span'); s.className = 'medalha'; s.innerHTML = window.Medalhas.medalha(id, nivel, t, opcoes);
    return s;
}

let perfilAberto = null;      // perfil validado que está na tela (para a tela de medalhas)
function desenharPerfilNovo(d, corpo) {
    perfilAberto = d;
    const cartao = document.querySelector('#tela-perfil .cartao-login');
    cartao.classList.toggle('perfil-fundador', d.fundador);
    document.getElementById('perfil-desde').textContent = 'No Estrivisor desde ' + new Date(d.perfil.desde).toLocaleDateString('pt-BR') + (d.perfil.meu && d.perfil.privado ? ' · perfil privado' : '');
    aplicarMoldura(document.getElementById('perfil-avatar'), d.moldura);
    pintarNome(document.getElementById('perfil-nome'), d.cor);
    const titulo = document.getElementById('perfil-titulo');
    titulo.textContent = d.fundador ? 'Fundador do Estrivisor' : d.pioneiro ? `Pioneiro nº ${d.pioneiro}` : '';
    titulo.className = 'perfil-titulo' + (d.fundador ? ' fundador' : d.pioneiro ? ' pioneiro' : '');
    const grande = document.getElementById('perfil-medalhao');
    grande.innerHTML = d.fundador ? window.Medalhas.medalha('fundador', 0, 116) : d.pioneiro ? window.Medalhas.medalha('pioneiro', 0, 84, { numero: d.pioneiro }) : '';

    const todas = medalhasGanhas(d);
    const topo = elemento('div', 'medalhas-cab');
    topo.appendChild(elemento('b', '', 'Vitrine'));
    if (d.perfil.meu && todas.length) { const b = elemento('button', '', 'Escolher'); b.type = 'button'; b.addEventListener('click', escolherVitrine); topo.appendChild(b); }
    corpo.appendChild(topo);
    const vit = elemento('div', 'vitrine');
    // As escolhidas; faltou, completa com as melhores.
    const escolhidas = d.vitrine.map((id) => todas.find((c) => c.id === id)).filter(Boolean);
    const mostrar = [...escolhidas, ...(escolhidas.length ? [] : todas)].slice(0, 5);
    if (!mostrar.length) vit.appendChild(elemento('div', 'perfil-vazio', 'Nenhuma medalha ainda.'));
    mostrar.forEach((c) => vit.appendChild(cartaoMedalha(c, 64)));
    corpo.appendChild(vit);

    const n = d.numeros; const P = window.Perfil;
    const grade = elemento('div', 'perfil-grade');
    [['Em chamada', P.formatarDuracao(n.voz)], ['Transmitindo', P.formatarDuracao(n.tela)], ['Mensagens', n.msgs.toLocaleString('pt-BR')],
        ['Reações dadas', n.reacoes.toLocaleString('pt-BR')], ['Maior chamada', P.formatarDuracao(n.maiorSessao)], ['Dias seguidos', `${n.sequenciaAtual} (recorde ${n.maiorSequencia})`]].forEach(([rotulo, valor]) => {
        const c = elemento('div', 'perfil-num'); c.appendChild(elemento('b', '', valor)); c.appendChild(elemento('span', '', rotulo)); grade.appendChild(c);
    });
    corpo.appendChild(grade);

    if (d.perfil.meu) {
        const perto = window.Medalhas.quaseLa(d.conquistas);
        if (perto.length) {
            const cab = elemento('div', 'medalhas-cab'); cab.appendChild(elemento('b', '', 'Quase lá')); corpo.appendChild(cab);
            perto.forEach((c) => corpo.appendChild(linhaProgresso(c)));
        }
    }
    const b = elemento('button', 'ver-medalhas', `Ver todas as medalhas (${todas.length})`); b.type = 'button';
    b.addEventListener('click', () => abrirMedalhas('todas'));
    corpo.appendChild(b);
}
// Tudo que a pessoa ganhou, das melhores para as mais simples (as mais raras do servidor primeiro no empate).
function medalhasGanhas(d) {
    const peso = (c) => (c.id === 'pioneiro' ? 9 : c.secreta || c.temporada ? 2.5 : c.id === 'novato' ? 0 : c.id === 'amanhecer' ? 2 : c.nivel);
    return [
        ...(d.pioneiro ? [{ id: 'pioneiro', titulo: 'Pioneiro', desc: 'Está aqui desde os primórdios.', numero: d.pioneiro }] : []),
        ...d.conquistas.filter((c) => c.ganha), ...d.secretas.map((s) => ({ ...s, secreta: true })),
        ...d.temporada.filter((t) => t.vezes.length).map((t) => ({ ...t, temporada: true })),
    ].sort((a, b) => peso(b) - peso(a) || (quantosTem[a.id] || 99) - (quantosTem[b.id] || 99));
}
function cartaoMedalha(c, t) {
    const el = elemento('div', 'cartao-medalha' + (c.falta ? ' falta' : ''));
    el.appendChild(elementoMedalha(c.id, c.falta ? (c.temporada ? -1 : 0) : c.nivel, t, { numero: c.numero }));
    el.appendChild(elemento('b', '', c.titulo));
    const nivel = c.id === 'pioneiro' ? 'Nº ' + c.numero : c.temporada ? (c.falta ? c.quando : window.Perfil.vezesPorExtenso(c.vezes)) : c.secreta ? 'Secreta' : c.niveis === 1 || c.falta ? '' : window.Medalhas.NIVEIS[c.nivel];
    if (nivel) { const s = elemento('span', 'nivel n' + (c.nivel || 0), nivel); el.appendChild(s); }
    el.title = [c.titulo, c.falta ? 'Falta: ' + c.desc : c.desc || (c.secreta ? 'Só quem ganhou sabe como.' : ''), !c.falta && c.proxima ? 'Próximo nível: ' + c.proxima : '', c.id === 'pioneiro' ? '' : raridade(c.id)].filter(Boolean).join('\n');
    return el;
}
function linhaProgresso(c) {
    const fmt = (v) => (c.unidade === 'tempo' ? window.Perfil.formatarDuracao(v) : v.toLocaleString('pt-BR'));
    const l = elemento('div', 'quase-la');
    l.appendChild(elementoMedalha(c.id, c.nivel + 1, 44));
    const t = elemento('div', 'quase-la-texto');
    const cab = elemento('div', 'quase-la-cab');
    cab.appendChild(elemento('b', '', c.titulo + (c.niveis > 1 ? ' ' + window.Medalhas.NIVEIS[c.nivel + 1].toLowerCase() : '')));
    cab.appendChild(elemento('span', '', `${fmt(c.valor)} de ${fmt(c.meta)}`));
    const barra = elemento('div', 'barra'); const i = document.createElement('i'); i.style.width = Math.min(100, Math.round(c.valor / c.meta * 100)) + '%'; barra.appendChild(i);
    t.append(cab, barra); l.appendChild(t);
    return l;
}

// ---- Tela "Medalhas": todas, molduras e emotes ----
let abaMedalhas = 'todas';
let minhasMedalhas = null;    // molduras, emotes e escolhas (só as suas)
async function carregarMinhasMedalhas() {
    try {
        const d = await api('GET', '/conta/medalhas');
        const t = (v, m) => String(v || '').slice(0, m);
        const lista = (v) => (Array.isArray(v) ? v : []).slice(0, 30);
        minhasMedalhas = {
            molduras: lista(d.molduras).map((m) => ({ id: t(m.id, 20), titulo: t(m.titulo, 40), como: t(m.como, 80), tem: m.tem === true })),
            emotes: lista(d.emotes).map((e) => ({ id: t(e.id, 12), titulo: t(e.titulo, 40), de: t(e.de, 40), nivel: Math.min(3, Number(e.nivel) || 0) })),
            cores: lista(d.cores).map((c) => ({ id: t(c.id, 12), titulo: t(c.titulo, 40), como: t(c.como, 80), tem: c.tem === true })), cor: t(d.cor, 12), destaque: t(d.destaque, 20),
            moldura: t(d.moldura, 20), vitrine: lista(d.vitrine).map((v) => t(v, 20)),
        };
    } catch (e) { if (e.status === 404) minhasMedalhas = null; /* servidor antigo ou sem internet */ }
    document.dispatchEvent(new Event('estrivisor-medalhas'));
    return minhasMedalhas;
}
const GRUPOS_MEDALHAS = [['voz', 'Voz'], ['tela', 'Tela e jogos'], ['chat', 'Chat'], ['turma', 'Turma e fidelidade']];
function abrirMedalhas(aba) {
    if (!perfilAberto) return;
    abaMedalhas = aba;
    document.getElementById('tela-medalhas').style.display = 'flex';
    desenharTelaMedalhas();
    document.getElementById('medalhas-fechar').focus({ preventScroll: true });
}
function fecharMedalhas() { document.getElementById('tela-medalhas').style.display = 'none'; }
function desenharTelaMedalhas() {
    const d = perfilAberto; const corpo = document.getElementById('medalhas-corpo'); corpo.replaceChildren();
    const ganhas = medalhasGanhas(d);
    document.getElementById('medalhas-titulo').textContent = d.perfil.meu ? 'Suas medalhas' : `Medalhas de ${d.perfil.nome}`;
    const cont = (n) => ganhas.filter((c) => c.niveis > 1 && c.nivel === n).length;
    const partes = [[3, 'ouro'], [2, 'prata'], [1, 'bronze']].filter(([n]) => cont(n)).map(([n, nome]) => `${cont(n)} ${nome}`);
    if (d.secretas.length) partes.push(`${d.secretas.length} secreta${d.secretas.length > 1 ? 's' : ''}`);
    document.getElementById('medalhas-sub').textContent = partes.join(', ') || 'Nenhuma ainda.';
    const abas = document.getElementById('medalhas-abas'); abas.replaceChildren();
    [['todas', 'Todas'], ['tem', 'Só as que tem'], ['faltam', 'Faltam'], ...(d.perfil.meu && minhasMedalhas ? [['molduras', 'Molduras'], ['nome', 'Nome'], ['emotes', 'Emotes']] : [])].forEach(([id, nome]) => {
        const b = elemento('button', id === abaMedalhas ? 'ativa' : '', nome); b.type = 'button'; b.setAttribute('aria-pressed', String(id === abaMedalhas));
        b.addEventListener('click', () => { abaMedalhas = id; desenharTelaMedalhas(); }); abas.appendChild(b);
    });
    if (abaMedalhas === 'molduras') return desenharMolduras(corpo);
    if (abaMedalhas === 'nome') return desenharNome(corpo);
    if (abaMedalhas === 'emotes') return desenharEmotes(corpo);
    const grade = (titulo, quantas, itens) => {
        if (!itens.length) return;
        const cab = elemento('div', 'medalhas-cab'); cab.append(elemento('b', '', titulo), elemento('span', '', quantas)); corpo.appendChild(cab);
        const g = elemento('div', 'medalhas-grade'); itens.forEach((c) => g.appendChild(cartaoMedalha(c, 60))); corpo.appendChild(g);
    };
    const quer = (c) => abaMedalhas === 'todas' || (abaMedalhas === 'tem') === !c.falta;
    GRUPOS_MEDALHAS.forEach(([g, nome]) => {
        const lista = d.conquistas.filter((c) => c.grupo === g).map((c) => (c.ganha ? c : { ...c, falta: true }));
        grade(nome, `${lista.filter((c) => !c.falta).length} de ${lista.length}`, lista.filter(quer));
    });
    if (d.temporada.length) { const t = d.temporada.map((x) => ({ ...x, temporada: true, falta: !x.vezes.length })); grade('Temporada', 'só saem na época certa', t.filter(quer)); }
    const especiais = ganhas.filter((c) => c.secreta || c.id === 'pioneiro');
    const cab = `${d.secretas.length} de ${d.totalSecretas} secretas`;
    if (abaMedalhas !== 'faltam') grade('Especiais e secretas', cab, especiais);
    const faltam = d.totalSecretas - d.secretas.length;
    if (abaMedalhas !== 'tem' && faltam > 0) corpo.appendChild(elemento('div', 'perfil-vazio secretas-dica', d.perfil.meu ? `Ainda há ${faltam} secreta${faltam > 1 ? 's' : ''} para descobrir. Ninguém vai te contar como.` : `Faltam ${faltam} secretas.`));
    if (!corpo.childNodes.length) corpo.appendChild(elemento('div', 'perfil-vazio', 'Nada por aqui.'));
}
function desenharMolduras(corpo) {
    corpo.appendChild(elemento('div', 'perfil-vazio', 'A moldura aparece em volta da sua foto na lista de membros e no perfil.'));
    const g = elemento('div', 'medalhas-grade molduras');
    const foto = document.getElementById('perfil-avatar').style;
    [{ id: 'nenhuma', titulo: 'Nenhuma', como: '', tem: true }, ...minhasMedalhas.molduras].forEach((m) => {
        const usando = (minhasMedalhas.moldura || 'nenhuma') === m.id;
        const b = elemento('button', 'cartao-medalha' + (m.tem ? '' : ' falta') + (usando ? ' usando' : '')); b.type = 'button'; b.setAttribute('aria-pressed', String(usando));
        const av = elemento('span', 'avatar-participante'); aplicarAvatar(av, perfilAberto.perfil.usuario, perfilAberto.perfil.nome, urlAvatarSegura(perfilAberto.perfil.avatar)); aplicarMoldura(av, m.id);
        if (!foto.backgroundImage || foto.backgroundImage === 'none') { /* sem foto: fica a letra */ }
        b.append(av, elemento('b', '', m.titulo), elemento('span', 'nivel', usando ? 'Usando' : m.tem ? '' : m.como));
        b.addEventListener('click', () => { if (!m.tem) return mostrarNotificacao(`Para liberar a moldura ${m.titulo}: ${m.como}`, 'info'); salvarMedalhas({ moldura: m.id }); });
        g.appendChild(b);
    });
    corpo.appendChild(g);
}
// Cor do nome e a medalha que fica ao lado dele.
function desenharNome(corpo) {
    const cab = (t) => { const c = elemento('div', 'medalhas-cab'); c.appendChild(elemento('b', '', t)); corpo.appendChild(c); };
    cab('Cor do nome');
    const cores = elemento('div', 'cores-nome');
    [{ id: 'nenhuma', titulo: 'Normal', como: '', tem: true }, ...minhasMedalhas.cores].forEach((c) => {
        const usando = (minhasMedalhas.cor || 'nenhuma') === c.id;
        const b = elemento('button', 'cartao-medalha' + (c.tem ? '' : ' falta') + (usando ? ' usando' : '')); b.type = 'button'; b.setAttribute('aria-pressed', String(usando));
        const n = elemento('b', 'amostra-nome', perfilAberto.perfil.nome); if (c.tem) pintarNome(n, c.id);
        b.append(n, elemento('span', 'nivel', c.tem ? c.titulo : c.titulo + ': ' + c.como));
        b.addEventListener('click', () => { if (!c.tem) return mostrarNotificacao(`Para liberar: ${c.como}`, 'info'); salvarMedalhas({ cor: c.id }); });
        cores.appendChild(b);
    });
    corpo.appendChild(cores);
    cab('Medalha ao lado do nome');
    const g = elemento('div', 'medalhas-grade');
    const opcao = (id, dentro) => {
        const usando = (minhasMedalhas.destaque || '') === id;
        const b = elemento('button', 'cartao-medalha' + (usando ? ' usando' : '')); b.type = 'button'; b.setAttribute('aria-pressed', String(usando)); b.append(...dentro);
        b.addEventListener('click', () => salvarMedalhas({ destaque: id })); g.appendChild(b);
    };
    opcao('', [elemento('span', 'sem-medalha', '–'), elemento('b', '', 'Nenhuma')]);
    medalhasGanhas(perfilAberto).filter((c) => c.id !== 'pioneiro').forEach((c) => opcao(c.id, [...cartaoMedalha(c, 60).childNodes]));
    corpo.appendChild(g);
}
function desenharEmotes(corpo) {
    corpo.appendChild(elemento('div', 'perfil-vazio', 'Com bronze ou prata você usa o emote para reagir às mensagens. Com ouro, também manda ele grande no chat.'));
    const g = elemento('div', 'medalhas-grade');
    minhasMedalhas.emotes.forEach((e) => {
        const c = elemento('div', 'cartao-medalha' + (e.nivel ? '' : ' falta')); const s = elemento('span', 'medalha'); s.innerHTML = window.Medalhas.emote(e.id, 60);
        c.append(s, elemento('b', '', e.titulo), elemento('span', 'nivel', e.nivel >= 3 ? 'Reação e chat' : e.nivel ? 'Reação' : 'Medalha: ' + e.de));
        g.appendChild(c);
    });
    corpo.appendChild(g);
}
async function salvarMedalhas(mudanca) {
    try {
        await api('POST', '/conta/medalhas', mudanca);
        await carregarMinhasMedalhas();
        const d = window.Perfil.validarPerfil(await api('GET', `/perfil/${encodeURIComponent(obterIdentidadeUsuario())}`));
        if (d && document.getElementById('tela-perfil').style.display === 'flex' && perfilAberto && perfilAberto.perfil.meu) { desenharPerfil(d); }
        if (document.getElementById('tela-medalhas').style.display === 'flex') desenharTelaMedalhas();
        carregarConquistasMembros();
        return true;
    } catch (err) { mostrarNotificacao('Não consegui salvar: ' + err.message); return false; }
}
// Vitrine: clica nas medalhas que quer mostrar, até 5, na ordem do clique.
function escolherVitrine() {
    const d = perfilAberto; if (!d) return;
    const corpo = document.getElementById('medalhas-corpo'); const todas = medalhasGanhas(d);
    let marcadas = d.vitrine.filter((id) => todas.some((c) => c.id === id));
    document.getElementById('tela-medalhas').style.display = 'flex';
    document.getElementById('medalhas-titulo').textContent = 'Escolha até 5 para a vitrine';
    document.getElementById('medalhas-abas').replaceChildren(); corpo.replaceChildren();
    const sub = document.getElementById('medalhas-sub');
    const g = elemento('div', 'medalhas-grade'); corpo.appendChild(g);
    const pintar = () => {
        sub.textContent = marcadas.length ? `${marcadas.length} de 5 escolhidas, na ordem em que você clicou.` : 'Sem escolha, aparecem as suas melhores.';
        g.replaceChildren(...todas.map((c) => {
            const n = marcadas.indexOf(c.id);
            const b = document.createElement('button'); b.type = 'button'; b.className = 'cartao-medalha' + (n >= 0 ? ' usando' : ''); b.setAttribute('aria-pressed', String(n >= 0));
            const dentro = cartaoMedalha(c, 60); b.title = dentro.title; b.append(...dentro.childNodes);
            if (n >= 0) b.appendChild(elemento('span', 'ordem', String(n + 1)));
            b.addEventListener('click', () => {
                if (n >= 0) marcadas = marcadas.filter((x) => x !== c.id);
                else if (marcadas.length >= 5) return mostrarNotificacao('São no máximo 5. Tire uma antes.', 'info');
                else marcadas = [...marcadas, c.id];
                pintar();
            });
            return b;
        }));
    };
    pintar();
    const salvar = elemento('button', 'ver-medalhas', 'Salvar vitrine'); salvar.type = 'button';
    salvar.addEventListener('click', async () => { salvar.disabled = true; if (await salvarMedalhas({ vitrine: marcadas })) fecharMedalhas(); else salvar.disabled = false; });
    corpo.appendChild(salvar);
}
document.getElementById('medalhas-fechar').addEventListener('click', fecharMedalhas);
document.getElementById('tela-medalhas').addEventListener('click', (e) => { if (e.target.id === 'tela-medalhas') fecharMedalhas(); });
document.getElementById('tela-medalhas').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); fecharMedalhas(); } });

// ---- Destaques da semana e meta do grupo ----
let dadosSemana = null; let qualSemana = 'esta';
async function abrirSemana() {
    const id = servidorAtual.id; if (!id) return;
    try {
        const d = window.Perfil.validarSemana(await api('GET', `/servidores/${id}/semana`));
        if (!d) throw new Error('Resposta inesperada do servidor.');
        if (id !== servidorAtual.id) return;
        dadosSemana = d; qualSemana = d.esta.destaques.length ? 'esta' : 'passada'; // segunda cedo ainda não tem nada nesta
        document.getElementById('tela-semana').style.display = 'flex'; desenharSemana();
        document.getElementById('semana-fechar').focus({ preventScroll: true });
    } catch (err) { mostrarNotificacao('Não consegui abrir os destaques: ' + err.message); }
}
function fecharSemana() { document.getElementById('tela-semana').style.display = 'none'; }
function desenharSemana() {
    const corpo = document.getElementById('semana-corpo'); corpo.replaceChildren(); const P = window.Perfil;
    const abas = elemento('div', 'medalhas-abas');
    [['esta', 'Esta semana'], ['passada', 'Semana passada']].forEach(([id, nome]) => { const b = elemento('button', id === qualSemana ? 'ativa' : '', nome); b.type = 'button'; b.setAttribute('aria-pressed', String(id === qualSemana)); b.addEventListener('click', () => { qualSemana = id; desenharSemana(); }); abas.appendChild(b); });
    const s = dadosSemana[qualSemana];
    corpo.append(abas, elemento('div', 'perfil-vazio semana-dias', s.de ? `De ${P.dataCurta(s.de)} a ${P.dataCurta(s.ate)}. Toda segunda começa de novo.` : ''));
    const g = elemento('div', 'semana-grade');
    [['voz', 'Mais tempo em call', 'radialista'], ['tela', 'Mais transmitiu', 'pipoca'], ['reacoes', 'Mais reagiu', 'reator']].forEach(([tipo, titulo, desenho]) => {
        const x = s.destaques.find((k) => k.tipo === tipo); const c = elemento('div', 'semana-cartao');
        const t = elemento('div', 'semana-titulo'); t.append(elementoMedalha(desenho, 1, 28), elemento('span', '', titulo)); c.appendChild(t);
        if (x) {
            const av = elemento('span', 'avatar-participante'); aplicarAvatar(av, x.usuario, x.nome, urlAvatarSegura(x.avatar)); aplicarMoldura(av, molduraDe(x.usuario));
            const nome = elemento('b', '', x.nome); pintarNome(nome, corDoNome(x.usuario));
            c.append(av, nome, elemento('span', 'semana-valor', tipo === 'reacoes' ? x.valor.toLocaleString('pt-BR') : P.formatarDuracao(x.valor)));
        } else c.appendChild(elemento('div', 'perfil-vazio', 'Ninguém ainda'));
        g.appendChild(c);
    });
    corpo.appendChild(g);
    const m = dadosSemana.meta; const h = (v) => Math.floor(v / 3600); const bateu = m.feito >= m.alvo;
    const q = elemento('div', 'quase-la'); q.appendChild(elementoMedalha('t_meta', bateu ? 0 : -1, 64));
    const t = elemento('div', 'quase-la-texto'); const cab = elemento('div', 'quase-la-cab');
    cab.append(elemento('b', '', `Meta do grupo em ${m.nomeMes}`), elemento('span', '', `${h(m.feito)} de ${h(m.alvo)} horas`));
    const barra = elemento('div', 'barra'); const i = document.createElement('i'); i.style.width = Math.min(100, Math.round(m.feito / m.alvo * 100)) + '%'; barra.appendChild(i);
    t.append(cab, barra, elemento('div', 'perfil-vazio semana-dias', bateu ? 'Meta batida! Quem ajudou com pelo menos 1 hora ganhou a medalha.' : `Faltam ${Math.ceil((m.alvo - m.feito) / 3600)} horas, somando a call de todo mundo. Se bater, quem ajudou ganha a medalha do mês.`));
    q.appendChild(t); corpo.appendChild(q);
}
document.getElementById('btn-semana').addEventListener('click', abrirSemana);
document.getElementById('semana-fechar').addEventListener('click', fecharSemana);
document.getElementById('tela-semana').addEventListener('click', (e) => { if (e.target.id === 'tela-semana') fecharSemana(); });
document.getElementById('tela-semana').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); fecharSemana(); } });
// Configurações > Aparência: quem prefere tudo parado desliga as animações das molduras, medalhas e emotes.
const CHAVE_SEM_ANIMACAO = 'estrivisor_medalhas_paradas';
{
    const caixa = document.getElementById('check-animar-medalhas');
    const aplicar = () => document.body.classList.toggle('medalhas-paradas', !caixa.checked);
    caixa.checked = !lerFlag(CHAVE_SEM_ANIMACAO); aplicar();
    caixa.addEventListener('change', () => { gravarFlag(CHAVE_SEM_ANIMACAO, !caixa.checked); aplicar(); });
}

// ---- Ganhou medalha: cartão no canto, um de cada vez ----
const filaMedalhas = []; let mostrandoMedalha = false; let avisosRecebidos = '';
function receberMedalhasNovas(novas) {
    if (!Array.isArray(novas) || !novas.length) return;
    const assinatura = JSON.stringify(novas);
    if (assinatura === avisosRecebidos) return; // o servidor repete até o app confirmar
    avisosRecebidos = assinatura;
    filaMedalhas.push(...novas.slice(0, 20));
    api('POST', '/conta/medalhas/vistas', { quantas: novas.length }).then(() => { avisosRecebidos = ''; }).catch(() => {});
    carregarConquistasMembros(); carregarMinhasMedalhas();
    proximaMedalha();
}
function proximaMedalha() {
    if (mostrandoMedalha || !filaMedalhas.length) return;
    const m = filaMedalhas.shift(); const id = String(m.id || '').slice(0, 20); const nivel = Math.min(3, Number(m.nivel) || 0);
    const desenho = window.Medalhas.medalha(id, nivel, 72);
    if (!desenho) return proximaMedalha();
    mostrandoMedalha = true;
    const c = elemento('button', 'cartao-ganhou n' + (m.secreta ? 's' : m.temporada ? '3' : nivel)); c.type = 'button'; c.title = 'Ver o meu perfil';
    const s = elemento('span', 'medalha'); s.innerHTML = desenho;
    const t = elemento('span', 'cartao-ganhou-texto');
    t.append(elemento('span', 'de', m.secreta ? 'Você descobriu uma medalha secreta' : m.temporada ? 'Você ganhou uma medalha de temporada' : m.unico ? 'Você ganhou uma medalha' : `Você ganhou uma medalha de ${window.Medalhas.NIVEIS[nivel].toLowerCase()}`), elemento('b', '', String(m.titulo || '').slice(0, 40)), elemento('span', '', String(m.desc || '').slice(0, 120)));
    c.append(s, t); document.body.appendChild(c);
    let fim; const fechar = () => { clearTimeout(fim); c.remove(); mostrandoMedalha = false; setTimeout(proximaMedalha, 400); };
    fim = setTimeout(fechar, 8000);
    c.addEventListener('click', () => { fechar(); abrirPerfil(obterIdentidadeUsuario()); });
}

// ---- Emotes ----
const emotesDoChat = () => (minhasMedalhas ? minhasMedalhas.emotes.filter((e) => e.nivel >= 3) : []);
function elementoEmote(id, t) { const s = document.createElement('span'); s.className = 'emote'; s.innerHTML = window.Medalhas.emote(id, t); const e = minhasMedalhas && minhasMedalhas.emotes.find((x) => x.id === id); if (e) s.title = e.titulo; return s; }
const textoSemCodigo = (t) => (window.Medalhas.emoteDoCodigo(t) ? 'Mandou um emote' : t); // avisos e cartões mostram palavras
async function desenharAbaPioneiros(nova) {
    const d = await api('GET', '/admin/pioneiros');
    const nomes = new Map([...d.sugestao, ...d.confirmados].map((x) => [x.usuario, x]));
    let lista = (d.confirmados.length ? d.confirmados : d.sugestao).map((x) => x.usuario);
    const area = document.createElement('div'); nova.appendChild(area);
    const pintar = () => {
        area.replaceChildren(subtituloAdmin(d.confirmados.length ? 'Lista confirmada' : 'Sugestão, por ordem de entrada'));
        lista.forEach((u, i) => {
            const x = nomes.get(u);
            const mover = (passo) => { const l = [...lista]; [l[i], l[i + passo]] = [l[i + passo], l[i]]; lista = l; pintar(); };
            area.appendChild(linhaAdmin({ usuario: u, titulo: `Nº ${i + 1} · ${x.nome}`, sub: x.desde ? 'entrou em ' + new Date(x.desde).toLocaleDateString('pt-BR') : 'confirmado', botoes: [
                ...(i ? [{ texto: '↑', acao: () => mover(-1) }] : []), ...(i < lista.length - 1 ? [{ texto: '↓', acao: () => mover(1) }] : []),
                { texto: 'Tirar', perigo: true, acao: () => { lista = lista.filter((k) => k !== u); pintar(); } }] }));
        });
        const fora = d.sugestao.filter((x) => !lista.includes(x.usuario));
        if (fora.length) { area.appendChild(subtituloAdmin('Fora da lista')); fora.forEach((x) => area.appendChild(linhaAdmin({ usuario: x.usuario, titulo: x.nome, sub: 'entrou em ' + new Date(x.desde).toLocaleDateString('pt-BR'), botoes: [{ texto: 'Colocar', acao: () => { lista = [...lista, x.usuario]; pintar(); } }] }))); }
        const b = document.createElement('button'); b.textContent = `Confirmar ${lista.length} pioneiro${lista.length === 1 ? '' : 's'}`; b.style.marginTop = '12px';
        b.addEventListener('click', async () => {
            const r = await pedirTexto({ titulo: `Confirmar ${lista.length} pioneiro(s)?`, dica: 'A medalha aparece para todo mundo com esses números.', semCampo: true, rotuloOk: 'Confirmar' });
            if (!r) return;
            try { await api('POST', '/admin/pioneiros', { usuarios: lista }); mostrarNotificacao('Pioneiros confirmados.', 'info'); carregarConquistasMembros(); desenharAbaAdmin(); }
            catch (err) { mostrarNotificacao('Não foi possível: ' + err.message); }
        });
        area.appendChild(b);
    };
    pintar();
}

let perfilEmAbertura = 0;
async function abrirPerfil(usuario) {
    const meu = ++perfilEmAbertura;
    try {
        const d = window.Perfil.validarPerfil(await api('GET', `/perfil/${encodeURIComponent(usuario)}`));
        if (meu !== perfilEmAbertura) return;
        if (!d) throw new Error('Resposta inesperada do servidor.');
        if (d.perfil.meu && d.novo) await carregarMinhasMedalhas();
        if (meu !== perfilEmAbertura) return;
        desenharPerfil(d);
        document.getElementById('tela-perfil').style.display = 'flex';
        mostrarPreviaNoPerfil(String(usuario));
        document.getElementById('perfil-fechar').focus({ preventScroll: true }); // abre mostrando o topo (nome e transmissão)
        document.querySelector('#tela-perfil .cartao-login').scrollTop = 0;
    } catch (err) { mostrarNotificacao(err.status === 403 ? 'Esta pessoa deixou o perfil privado.' : 'Não consegui abrir o perfil: ' + err.message); }
}
function fecharPerfil() { perfilEmAbertura++; perfilAberto = null; fecharMedalhas(); pararPreviaNoPerfil(); document.getElementById('tela-perfil').style.display = 'none'; }
document.getElementById('perfil-fechar').addEventListener('click', fecharPerfil);
document.getElementById('tela-perfil').addEventListener('click', (e) => { if (e.target.id === 'tela-perfil') fecharPerfil(); });
document.getElementById('tela-perfil').addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharPerfil(); });
// Clicar em você (foto ou nome, no rodapé): menu com o seu status e o seu perfil.
function abrirMenuMeuPerfil(ancora) {
    const r = ancora.getBoundingClientRect();
    abrirMenu(r.left, r.top, () => {
        const itens = [];
        itens.push({ id: 'status', rotulo: statusPersonalizado ? '✏️ Mudar o status' : '🙂 Definir um status', dica: 'Uma frase curta embaixo do seu nome. Ex.: "🎮 jogando Wardogs"', acao: () => editarStatusPersonalizado() });
        if (statusPersonalizado) itens.push({ id: 'tirar-status', rotulo: '🗑️ Tirar o status', acao: () => definirStatusPersonalizado('') });
        itens.push({ separador: true });
        itens.push({ id: 'perfil', rotulo: '👤 Ver o meu perfil', acao: () => abrirPerfil(obterIdentidadeUsuario()) });
        itens.push({ id: 'config', rotulo: '⚙️ Configurações', acao: () => abrirConfig() });
        return { cabecalho: (nomeUsuarioAtual || 'Você') + (statusPersonalizado ? ' · ' + statusPersonalizado : ' · sem status'), itens };
    });
}
document.getElementById('avatar-usuario-exibido').style.cursor = 'pointer';
document.getElementById('avatar-usuario-exibido').title = 'Seu perfil e seu status';
document.getElementById('avatar-usuario-exibido').addEventListener('click', (e) => { e.stopPropagation(); abrirMenuMeuPerfil(e.currentTarget); });
document.getElementById('info-usuario-rodape').addEventListener('click', (e) => { e.stopPropagation(); abrirMenuMeuPerfil(document.getElementById('avatar-usuario-exibido')); });
document.getElementById('info-usuario-rodape').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrirMenuMeuPerfil(document.getElementById('avatar-usuario-exibido')); } });
document.getElementById('perfil-status').addEventListener('click', () => { fecharPerfil(); editarStatusPersonalizado(); });

let resumoEmAbertura = 0;
async function mostrarResumo(periodo, nome) {
    const meu = ++resumoEmAbertura;
    const corpo = document.getElementById('resumo-corpo');
    corpo.innerHTML = '';
    corpo.appendChild(elemento('div', 'perfil-vazio', 'Carregando...'));
    try {
        const r = window.Perfil.validarResumo(await api('GET', `/perfil/${encodeURIComponent(obterIdentidadeUsuario())}/resumo?periodo=${periodo}`));
        if (meu !== resumoEmAbertura) return;
        if (!r) throw new Error('Resposta inesperada do servidor.');
        corpo.innerHTML = '';
        corpo.appendChild(elemento('div', 'resumo-quando', `Seu resumo de ${nome}`));
        const m = window.Perfil.manchetes(r);
        if (!m.length) corpo.appendChild(elemento('div', 'perfil-vazio', 'Nada por aqui ainda. Entre numa chamada ou mande uma mensagem!'));
        m.forEach((x) => {
            const c = elemento('div', 'manchete');
            c.appendChild(elemento('span', 'ic', x.icone));
            const t = elemento('div'); t.appendChild(elemento('b', '', x.titulo)); t.appendChild(elemento('span', '', x.texto)); c.appendChild(t);
            corpo.appendChild(c);
        });
        if (!r.dadosCompletos && m.length) corpo.appendChild(elemento('div', 'perfil-vazio', 'As estatísticas começaram a ser contadas depois do início deste período, então o resumo pode estar incompleto.'));
    } catch (err) {
        if (meu !== resumoEmAbertura) return;
        corpo.innerHTML = '';
        corpo.appendChild(elemento('div', 'perfil-vazio', 'Não consegui carregar o resumo: ' + err.message));
    }
}
function abrirResumo() {
    const abas = document.getElementById('resumo-abas');
    abas.innerHTML = '';
    const lista = window.Perfil.periodos();
    const escolher = (p, botao) => { abas.querySelectorAll('button').forEach((b) => b.classList.remove('ativa')); botao.classList.add('ativa'); mostrarResumo(p.id, p.nome); };
    lista.forEach((p, i) => {
        const b = elemento('button', '', p.rotulo); b.type = 'button';
        b.addEventListener('click', () => escolher(p, b));
        abas.appendChild(b);
        if (i === 0) escolher(p, b);
    });
    document.getElementById('tela-resumo').style.display = 'flex';
    document.getElementById('resumo-fechar').focus();
}
function fecharResumo() { resumoEmAbertura++; document.getElementById('tela-resumo').style.display = 'none'; }
document.getElementById('perfil-resumo').addEventListener('click', abrirResumo);
document.getElementById('resumo-fechar').addEventListener('click', fecharResumo);
document.getElementById('tela-resumo').addEventListener('click', (e) => { if (e.target.id === 'tela-resumo') fecharResumo(); });
document.getElementById('tela-resumo').addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharResumo(); });

// ============================================================
// Status personalizado: uma frase curta que aparece embaixo do seu nome pra todo mundo do servidor.
// Fica salvo neste computador e vai junto com o aviso de presença (a cada ~10 s).
// ============================================================
const CHAVE_STATUS = 'estrivisor_status_personalizado';
let statusPersonalizado = '';
try { statusPersonalizado = window.Social.limparStatus(localStorage.getItem(CHAVE_STATUS) || ''); } catch (e) { statusPersonalizado = ''; }
function mostrarStatusPersonalizado() {
    const el = document.getElementById('status-personalizado-rodape');
    el.textContent = statusPersonalizado;
    el.title = statusPersonalizado ? statusPersonalizado + ' (clique no seu nome para mudar)' : '';
}
async function editarStatusPersonalizado() {
    const r = await pedirTexto({
        titulo: 'Seu status', dica: 'Aparece embaixo do seu nome pra quem está no servidor. Ex.: "🎮 jogando Wardogs"',
        valor: statusPersonalizado, max: window.Social.MAX_STATUS, rotuloCheckbox: 'Remover o meu status', rotuloOk: 'Salvar'
    });
    if (!r) return;
    definirStatusPersonalizado(r.marcado ? '' : r.texto);
}
function definirStatusPersonalizado(texto) {
    statusPersonalizado = texto ? window.Social.limparStatus(texto) : '';
    try { localStorage.setItem(CHAVE_STATUS, statusPersonalizado); } catch (e) { /* sem armazenamento: vale só até fechar o app */ }
    mostrarStatusPersonalizado();
    fazerPing(); // aparece pros outros na hora, sem esperar o próximo aviso
}
mostrarStatusPersonalizado();

// ---------- Jogando agora ----------
// Desligado até a pessoa ligar. Quem descobre o jogo é o processo principal (só no Windows); daqui sai só o jogo.
const CHAVE_MOSTRAR_JOGO = 'estrivisor_mostrar_jogo'; const CHAVE_JOGO_PERGUNTADO = 'estrivisor_mostrar_jogo_perguntado'; const CHAVE_MEUS_JOGOS = 'estrivisor_meus_jogos';
const detectaJogo = Boolean(window.electronAPI && window.electronAPI.jogoAtual);
let mostrarJogo = detectaJogo && lerFlag(CHAVE_MOSTRAR_JOGO); let jogoAtual = null; let relogioJogo = null;
let meusJogos = []; try { const l = JSON.parse(localStorage.getItem(CHAVE_MEUS_JOGOS) || '[]'); if (Array.isArray(l)) meusJogos = l.filter((x) => x && typeof x.exe === 'string' && typeof x.nome === 'string').slice(0, 50); } catch (e) { /* começa vazio */ }
const jogandoParaPing = () => (detectaJogo ? (mostrarJogo ? jogoAtual : null) : undefined); // o celular não sabe: não apaga o que o PC avisou
async function conferirJogo() {
    if (!mostrarJogo) return;
    let j = null; try { j = await window.electronAPI.jogoAtual(meusJogos); } catch (e) { /* tenta na próxima */ }
    if (!mostrarJogo || JSON.stringify(j) === JSON.stringify(jogoAtual)) return;
    jogoAtual = j; fazerPing();
}
function definirMostrarJogo(sim) {
    mostrarJogo = detectaJogo && sim; gravarFlag(CHAVE_MOSTRAR_JOGO, sim); gravarFlag(CHAVE_JOGO_PERGUNTADO, true);
    document.getElementById('check-mostrar-jogo').checked = mostrarJogo; document.getElementById('meus-jogos').style.display = mostrarJogo ? '' : 'none';
    clearInterval(relogioJogo); relogioJogo = null;
    if (mostrarJogo) { relogioJogo = setInterval(conferirJogo, 15000); conferirJogo(); } else if (jogoAtual) { jogoAtual = null; fazerPing(); }
}
function desenharMeusJogos() {
    const l = document.getElementById('meus-jogos-lista'); l.innerHTML = '';
    meusJogos.forEach((x) => { const linha = elemento('div', 'cfg-linha'); const t = elemento('span', 'cfg-linha-texto'); t.append(elemento('b', '', x.nome), elemento('span', '', x.exe)); const b = elemento('button', '', 'Tirar'); b.type = 'button'; b.setAttribute('aria-label', 'Tirar ' + x.nome); b.addEventListener('click', () => guardarMeusJogos(meusJogos.filter((y) => y !== x))); linha.append(t, b); l.append(linha); });
}
function guardarMeusJogos(l) { meusJogos = l.slice(0, 50); try { localStorage.setItem(CHAVE_MEUS_JOGOS, JSON.stringify(meusJogos)); } catch (e) { /* vale só até fechar o app */ } desenharMeusJogos(); conferirJogo(); }
async function adicionarJogo(e) {
    const r = e.currentTarget.getBoundingClientRect(); const botao = e.currentTarget; botao.disabled = true; let lista = [];
    try { lista = await window.electronAPI.jogoProgramas(); } catch (err) { /* lista vazia */ } botao.disabled = false;
    if (!lista.length) return mostrarNotificacao('Não achei nenhum programa aberto. Abra o jogo e tente de novo.');
    abrirMenu(r.left, r.bottom, () => ({ cabecalho: 'Qual destes é o jogo?', itens: lista.map((p, i) => ({ id: 'jogo-' + i, rotulo: (p.titulo || p.exe).slice(0, 50), dica: p.exe, acao: async () => {
        const n = await pedirTexto({ titulo: 'Nome do jogo', dica: 'É assim que os outros vão ver.', valor: (p.titulo || p.exe.replace(/\.exe$/i, '')).slice(0, 40), max: 40 });
        const nome = n && n.texto; if (nome) guardarMeusJogos([{ exe: p.exe, nome }, ...meusJogos.filter((x) => x.exe.toLowerCase() !== p.exe.toLowerCase())]);
    } })) }));
}
// Pergunta uma vez, sem atrapalhar: nunca em chamada nem por cima de outra janela do app.
function perguntarDoJogo() {
    if (!detectaJogo || lerFlag(CHAVE_JOGO_PERGUNTADO)) return;
    const ocupado = !contaAtual || !servidorAtual.id || vozConectada() || document.hidden || [...document.querySelectorAll('.tela-login, .tela-config')].some((x) => getComputedStyle(x).display !== 'none') || document.getElementById('modal-texto').style.display === 'flex';
    if (ocupado) { setTimeout(perguntarDoJogo, 60000); return; }
    pedirTexto({ titulo: 'Mostrar o que você está jogando?', dica: 'A arte do jogo aparece atrás do seu nome para os seus amigos e para quem está nos mesmos servidores. Só o nome do jogo sai do seu PC. Dá para mudar em Configurações > Privacidade.', semCampo: true, rotuloOk: 'Mostrar' }).then((r) => definirMostrarJogo(Boolean(r)));
}
if (detectaJogo) {
    document.getElementById('cfg-grupo-jogando').style.display = '';
    document.getElementById('check-mostrar-jogo').addEventListener('change', (e) => definirMostrarJogo(e.target.checked));
    document.getElementById('meus-jogos-adicionar').addEventListener('click', adicionarJogo);
    desenharMeusJogos(); if (lerFlag(CHAVE_JOGO_PERGUNTADO)) definirMostrarJogo(mostrarJogo); else setTimeout(perguntarDoJogo, 25000);
}
// Coloca (ou tira) a arte do jogo atrás de tudo. Tenta as imagens em ordem e só mostra a que carregar inteira.
const artesProntas = new Map(); // endereço -> true (carregou) | false (não existe)
function colocarArte(el, jogo) {
    const antiga = el.querySelector(':scope > .arte-jogo'); if (antiga) antiga.remove();
    el.classList.toggle('jogando', Boolean(jogo)); if (!jogo) return;
    const arte = elemento('span', 'arte-jogo'); arte.setAttribute('aria-hidden', 'true'); el.prepend(arte);
    const lista = window.Jogos.imagens(jogo);
    const usar = (url) => { arte.style.backgroundImage = `url("${url}")`; };
    const tentar = (i) => {
        if (i >= lista.length) return; const url = lista[i]; const sei = artesProntas.get(url);
        if (sei === true || url.startsWith('data:')) return usar(url); if (sei === false) return tentar(i + 1);
        const img = new Image(); img.onload = () => { artesProntas.set(url, true); usar(url); }; img.onerror = () => { artesProntas.set(url, false); setTimeout(() => artesProntas.delete(url), 600000); tentar(i + 1); }; img.src = url;
    };
    tentar(0);
}

// ============================================================
// Presença online: a cada ~10s o app avisa o servidor que está aberto (e em qual canal de voz).
// Quem fica 1 minuto sem avisar some da lista. Não usa uma sala do LiveKit (que gastaria
// minutos o dia todo). A resposta também diz se o servidor mudou (canal novo, nome, expulsão...).
// ============================================================
const presencaParticipantes = new Map(); // identity -> { nome, canalVoz, avatar }
let temporizadorPing = null;
let pingEmAndamento = false;
let pingPendente = false;

function aplicarOnline(lista) {
    presencaParticipantes.clear();
    (Array.isArray(lista) ? lista : []).forEach((p) => {
        presencaParticipantes.set(String(p.usuario), {
            nome: String(p.nome || p.usuario).slice(0, 40),
            canalVoz: typeof p.canalVoz === 'string' ? p.canalVoz : null,
            status: window.Social.limparStatus(p.status),
            conta: typeof p.conta === 'string' ? p.conta.slice(0, 40) : '',
            avatar: urlAvatarSegura(p.avatar),
            transmitindo: p.transmitindo === true && typeof p.canalVoz === 'string',
            jogando: window.Jogos.validar(p.jogando)
        });
    });
    atualizarListaOnline();
}

async function fazerPing() {
    if (!servidorAtual.id || !nomeUsuarioAtual) return;
    if (pingEmAndamento) { pingPendente = true; return; }
    pingEmAndamento = true;
    const id = servidorAtual.id;
    try {
        const d = await api('POST', `/servidores/${id}/presenca`, {
            nome: nomeUsuarioAtual,
            avatar: avatarUsuarioAtual || undefined,
            status: statusPersonalizado || undefined,
            ...dadosDePerfilParaPing(), jogando: jogandoParaPing(),
            // Só diz que está no canal depois de conectar de verdade (não durante a espera ou após uma falha).
            canalVoz: vozConectada() && canalVozAtual && !canalVozAtual.chamada ? canalVozAtual.id : null
        });
        registrarUltimasServidor(id, d.ultimas);
        if (id !== servidorAtual.id) return; // trocou de servidor no meio
        aplicarOnline(d.online);
        receberMedalhasNovas(d.medalhasNovas);
        if (d.versao !== servidorAtual.versao) await recarregarServidorAtual();
    } catch (err) {
        if (err.status === 403 || err.status === 404) await perdeuAcesso(id);
        // Outros erros (sem internet, servidor fora do ar): tenta de novo no próximo ping.
    } finally {
        pingEmAndamento = false;
        if (pingPendente) { pingPendente = false; fazerPing(); }
    }
    pingarOutrosServidores();
}

// Mantém você online em TODOS os servidores dos quais participa (não só no que está aberto).
function pingarOutrosServidores() {
    (meusServidores || []).forEach((s) => {
        if (!s || !s.id || s.id === servidorAtual.id) return;
        api('POST', `/servidores/${s.id}/presenca`, {
            nome: nomeUsuarioAtual,
            avatar: avatarUsuarioAtual || undefined,
            status: statusPersonalizado || undefined,
            ...dadosDePerfilParaPing(), jogando: jogandoParaPing(),
            canalVoz: null // a chamada é sempre no servidor aberto
        }).then((d) => registrarUltimasServidor(s.id, d && d.ultimas)).catch(() => {});
    });
}

// Medalhas de cada membro, mostradas embaixo do nome nas listas da direita (o servidor guarda 1 min em cache).
let conquistasMembros = new Map(); // usuario -> [{ icone, titulo }]
let cargosMembros = new Map();     // usuario -> ['fundador' | 'moderador']
let visuaisMembros = new Map();    // usuario -> { moldura, pioneiro }
let visuaisDesenhados = '[]';
let quantosTem = {};               // id da medalha -> quantas pessoas do servidor têm
let temVisuais = false;            // servidor já manda medalhas com nível e molduras
// Selos de cargo, do mais alto pro mais baixo. O dono do servidor vem da lista de membros do próprio servidor.
const CARGOS = {
    fundador: { texto: '🔱 Fundador', dica: 'Fundador do Estrivisor: quem criou e administra o app.', classe: 'fundador' },
    moderador: { texto: '🛡️ Moderador', dica: 'Moderador do Estrivisor: cuida dos pedidos de acesso e das denúncias.', classe: 'moderador' },
    dono: { texto: '👑 Dono', dica: 'Dono deste servidor.', classe: 'dono' },
};
function cargosDe(usuario) {
    const lista = (cargosMembros.get(String(usuario)) || []).filter((c) => CARGOS[c] && c !== 'dono');
    if (servidorAtual && servidorAtual.dono && String(servidorAtual.dono) === String(usuario)) lista.push('dono');
    return lista;
}
let temporizadorConquistas = null;
async function carregarConquistasMembros() {
    const id = servidorAtual.id;
    if (!id) return;
    try {
        const d = await api('GET', `/servidores/${id}/conquistas`);
        if (id !== servidorAtual.id) return;
        const mapa = new Map();
        Object.entries((d && d.pessoas) || {}).slice(0, 60).forEach(([usuario, lista]) => {
            const limpas = (Array.isArray(lista) ? lista : []).slice(0, 40)
                .map((c) => ({ id: String((c && c.id) || '').slice(0, 20), nivel: Math.min(3, Number(c && c.nivel) || 0), secreta: c && c.secreta === true, temporada: c && c.temporada === true, unico: c && c.unico === true, icone: String((c && c.icone) || '').slice(0, 8), titulo: String((c && c.titulo) || '').slice(0, 40), desc: String((c && c.desc) || '').slice(0, 120) })).filter((c) => c.icone);
            if (limpas.length) mapa.set(String(usuario), limpas);
        });
        conquistasMembros = mapa;
        const cargos = new Map();
        Object.entries((d && d.cargos) || {}).slice(0, 60).forEach(([usuario, lista]) => {
            const ok = (Array.isArray(lista) ? lista : []).filter((c) => c === 'fundador' || c === 'moderador');
            if (ok.length) cargos.set(String(usuario), ok.slice(0, 1));
        });
        cargosMembros = cargos;
        temVisuais = Boolean(d && d.visuais);
        visuaisMembros = new Map(Object.entries((d && d.visuais) || {}).slice(0, 60).map(([u, v]) => [String(u), {
            moldura: String((v && v.moldura) || '').slice(0, 20), pioneiro: Number(v && v.pioneiro) || 0, cor: String((v && v.cor) || '').slice(0, 12),
            destaque: String((v && v.destaque) || '').slice(0, 20), destaqueNivel: Math.min(3, Number(v && v.destaqueNivel) || 0), vivos: (Array.isArray(v && v.vivos) ? v.vivos : []).slice(0, 20).map(String),
        }]));
        quantosTem = Object.fromEntries(Object.entries((d && d.quantos) || {}).slice(0, 80).map(([k, n]) => [k, Number(n) || 0]));
        document.getElementById('btn-semana').hidden = !temVisuais;
        const visuaisAgora = JSON.stringify([...visuaisMembros]);
        if (visuaisAgora !== visuaisDesenhados) { visuaisDesenhados = visuaisAgora; chatCanal.redesenhar(); }
        atualizarListaOnline();
        if (vozConectada()) atualizarListaMembros();
    } catch (e) { /* servidor antigo ou sem internet: fica sem as medalhas */ }
}
// Selos de cargo (Fundador, Moderador, Dono) e, depois, as medalhas ganhas.
// Cargo ao lado do nome: o dono é uma coroa; os outros, uma palavra curta.
function seloCargo(c) {
    const s = document.createElement('span');
    s.className = 'selo-cargo ' + CARGOS[c].classe;
    if (c === 'dono') s.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M3 7l4.5 4L12 4l4.5 7L21 7l-2 12H5z"/></svg>';
    else s.textContent = c === 'moderador' ? 'Mod' : 'Fundador';
    s.title = CARGOS[c].dica; s.setAttribute('role', 'img'); s.setAttribute('aria-label', CARGOS[c].dica);
    return s;
}
// Os cargos que ficam ao lado do nome. O Fundador virou medalha (na fila de baixo).
function cargosDoNome(usuario) {
    const f = document.createDocumentFragment();
    cargosDe(usuario).filter((c) => !(temVisuais && c === 'fundador')).forEach((c) => f.appendChild(seloCargo(c)));
    return f;
}
// A fila embaixo do nome: Fundador e Pioneiro, um risquinho e as 3 melhores medalhas. Todas aparecem no perfil.
function linhaConquistas(usuario, { quantas = 3 } = {}) {
    const v = visuaisMembros.get(String(usuario)) || {};
    const lista = (conquistasMembros.get(String(usuario)) || []).filter((c) => c.id !== v.destaque || !c.id); // a destacada já está ao lado do nome
    const linha = document.createElement('span'); linha.className = 'fila-medalhas';
    if (lista.length && !(lista[0].id && window.Medalhas.medalha(lista[0].id, lista[0].nivel))) { // servidor antigo: só os ícones
        linha.className = 'legenda-conquistas';
        linha.textContent = lista.slice(0, quantas).map((c) => c.icone).join('') + (lista.length > quantas ? ` +${lista.length - quantas}` : '');
        linha.title = lista.map((c) => `${c.icone} ${c.titulo}`).join('\n');
        return linha;
    }
    linha.appendChild(selosDoNome(usuario, 24, 'especiais'));
    if (linha.childNodes.length && lista.length) { const r = document.createElement('i'); r.className = 'risco'; linha.appendChild(r); }
    lista.slice(0, quantas).forEach((c) => { const m = elementoMedalha(c.id, c.nivel, 29); dicaDeMedalha(m, c); linha.appendChild(m); });
    return linha.childNodes.length ? linha : null;
}
function iniciarPing() {
    pararPing();
    if (!servidorAtual.id) return;
    fazerPing();
    temporizadorPing = setInterval(fazerPing, 10000);
    carregarConquistasMembros();
    temporizadorConquistas = setInterval(carregarConquistasMembros, 60000);
}
function pararPing() {
    if (temporizadorPing) { clearInterval(temporizadorPing); temporizadorPing = null; }
    if (temporizadorConquistas) { clearInterval(temporizadorConquistas); temporizadorConquistas = null; }
    conquistasMembros = new Map();
    cargosMembros = new Map();
    visuaisMembros = new Map(); visuaisDesenhados = '[]'; quantosTem = {}; temVisuais = false;
}

// Usado quando entra/sai de um canal de voz: avisa na hora em vez de esperar o próximo ping.
function broadcastarStatusPresenca() { fazerPing(); }

// Chamado quando o perfil fica pronto: carrega os servidores da pessoa.
let sessaoIniciadaPara = null;
async function conectarPresenca() {
    const identidade = obterIdentidadeUsuario();
    if (!identidade || sessaoIniciadaPara === identidade) return;
    sessaoIniciadaPara = identidade;
    minhasMedalhas = null; document.dispatchEvent(new Event('estrivisor-medalhas'));
    const aceito = await garantirTermos();
    if (!aceito || sessaoIniciadaPara !== identidade) return; // saiu da conta na tela de termos
    qualidadeConta = null;
    atualizarQualidade();
    carregarMeusServidores();
    iniciarAmigos();
    carregarMinhasMedalhas();
}

// ---------- Escolher / carregar servidores ----------
function sairDoTextoAtual() {
    chatCanal.fechar();
    canalTextoAtual = null;
}

function definirServidorAtual(servidor) {
    const antigo = servidorAtual.id;
    // Trocar de servidor NÃO tira você do online do anterior: o app segue avisando presença em todos.
    if (antigo !== servidor.id) sairDoTextoAtual(); // o chat aberto era do outro servidor
    servidorAtual = { ...servidor, chave: servidor.id };
    try { localStorage.setItem(CHAVE_SERVIDOR_ATUAL, servidor.id); } catch (e) {}
    presencaParticipantes.clear();
    aplicarNomeServidor();
    renderizarListaCanais();
    renderizarBarraServidores();
    atualizarControlesDoServidor();
    atualizarListaOnline();
    mostrarAreaVazia();
    abrirCanalInicial();
    iniciarPing();
}

let tentarServidoresDepois = null; let avisouSemServidor = false;
async function carregarMeusServidores(preferirId) {
    clearTimeout(tentarServidoresDepois);
    let dados;
    try {
        dados = await api('GET', '/servidores');
    } catch (err) {
        // Em manutenção o recado já aparece na faixa do topo: não fica repetindo "não consegui falar".
        if (err.codigo === 'manutencao') { carregarAvisosDaConta(); if (aberturaNaTela) aberturaSemConexao(err); tentarServidoresDepois = setTimeout(() => carregarMeusServidores(preferirId), 30000); return; }
        if (!contaAtual || err.codigo === 'aceite') return; // foi para a tela de login ou de termos, que carrega de novo depois
        if (aberturaNaTela) aberturaSemConexao(err);
        else if (!avisouSemServidor) { avisouSemServidor = true; mostrarNotificacao('Não consegui falar com o servidor do Estrivisor. Tentando de novo...'); }
        tentarServidoresDepois = setTimeout(() => carregarMeusServidores(preferirId), 10000);
        return;
    }
    avisouSemServidor = false; fecharAbertura();
    meusServidores = dados.servidores;

    if (meusServidores.length === 0) {
        pararPing();
        servidorAtual = SERVIDOR_VAZIO;
        presencaParticipantes.clear();
        aplicarNomeServidor();
        renderizarListaCanais();
        renderizarBarraServidores();
        atualizarControlesDoServidor();
        atualizarListaOnline();
        abrirTelaInicio({ cancelavel: false });
        return;
    }

    let guardado = preferirId;
    if (!guardado) { try { guardado = localStorage.getItem(CHAVE_SERVIDOR_ATUAL); } catch (e) {} }
    const alvo = meusServidores.find((s) => s.id === guardado) || meusServidores[0];
    definirServidorAtual(alvo);
}

// Troca para outro servidor (sai da voz e do texto atuais, porque as salas são de cada servidor).
async function selecionarServidor(id) {
    if (amigosAbertos()) fecharAmigos();
    if (id === servidorAtual.id) return;
    const alvo = meusServidores.find((s) => s.id === id);
    if (!alvo) return;
    if ((roomVoz || canalVozAtual) && !(canalVozAtual && canalVozAtual.chamada)) {
        const r = await pedirTexto({ titulo: `Ir para "${alvo.nome}"?`, dica: 'Você vai sair do canal de voz em que está.', semCampo: true, rotuloOk: 'Trocar' });
        if (!r) return;
        await sairCanalVoz();
    }
    sairDoTextoAtual();
    definirServidorAtual(alvo);
}

// Busca de novo o servidor atual (o ping avisou que algo mudou).
async function recarregarServidorAtual() {
    const id = servidorAtual.id;
    if (!id) return;
    let novo;
    try {
        novo = (await api('GET', `/servidores/${id}`)).servidor;
    } catch (err) {
        if (err.status === 403 || err.status === 404) await perdeuAcesso(id);
        return;
    }
    if (id !== servidorAtual.id) return;

    const idx = meusServidores.findIndex((s) => s.id === id);
    if (idx >= 0) meusServidores[idx] = novo;
    servidorAtual = { ...novo, chave: novo.id };

    // Se o canal em que você estava foi apagado, sai dele.
    if (canalVozAtual && !canalVozAtual.chamada && !servidorAtual.canais.some((c) => c.id === canalVozAtual.id)) {
        const olhando = document.getElementById('area-voz').style.display === 'flex';
        await sairCanalVoz();
        if (olhando) mostrarAreaVazia();
        mostrarNotificacao('O canal de voz em que você estava foi apagado.', 'info');
    }
    if (canalTextoAtual && !servidorAtual.canais.some((c) => c.id === canalTextoAtual.id)) {
        sairDoTextoAtual();
        if (document.getElementById('area-texto').style.display === 'flex') mostrarAreaVazia();
    }

    aplicarNomeServidor();
    renderizarListaCanais();
    renderizarBarraServidores();
    atualizarControlesDoServidor();
    atualizarListaOnline();
    if (ajustesAbertos()) renderizarAjustes();
}

// Foi expulso, o servidor foi apagado ou saiu por outro lugar.
async function perdeuAcesso(id) {
    if (id !== servidorAtual.id) return;
    const nome = servidorAtual.nome;
    await sairCanalVoz();
    sairDoTextoAtual();
    fecharAjustes();
    mostrarNotificacao(`Você não está mais no servidor "${nome}" (foi removido ou o servidor foi apagado).`);
    servidorAtual = SERVIDOR_VAZIO;
    await carregarMeusServidores();
}

// ---------- Barra de servidores ----------
function preencherIconeServidor(el, servidor) {
    el.textContent = '';
    el.style.background = '';
    if (servidor.icone && REGEX_ICONE_SERVIDOR.test(servidor.icone)) {
        const img = document.createElement('img');
        img.alt = '';
        img.draggable = false;
        img.src = servidor.icone;
        el.appendChild(img);
        return;
    }
    el.textContent = (Array.from(String(servidor.nome || '?').trim())[0] || '?').toUpperCase();
    el.style.background = /^#[0-9a-fA-F]{6}$/.test(servidor.cor || '') ? servidor.cor : corDoAvatar(String(servidor.nome || '?'));
}

function renderizarBarraServidores() {
    const barra = document.getElementById('barra-servidores');
    // Limpa só os botões (a camada de imagem da barra, se houver, fica).
    barra.querySelectorAll(':scope > :not(.camada-area)').forEach((el) => el.remove());
    const btnAmigos = document.createElement('button');
    btnAmigos.className = 'btn-servidor' + (amigosAbertos() ? ' ativo' : '');
    btnAmigos.title = 'Amigos e mensagens diretas';
    btnAmigos.innerHTML = '<span class="icone-servidor icone-amigos"><svg class="ico-linha" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 5h16v11H9.5L5 20v-4H4z"/></svg></span>';
    const nAmigos = totalDmNaoLidas() + (amigosEstado.recebidos || []).length;
    if (nAmigos) { const b = document.createElement('span'); b.className = 'badge-servidor'; b.textContent = nAmigos > 99 ? '99+' : String(nAmigos); btnAmigos.appendChild(b); }
    btnAmigos.addEventListener('click', () => (amigosAbertos() ? fecharAmigos() : abrirAmigos()));
    barra.appendChild(btnAmigos);
    const sepAmigos = document.createElement('div');
    sepAmigos.className = 'separador-servidores';
    barra.appendChild(sepAmigos);
    meusServidores.forEach((s) => {
        const botao = document.createElement('button');
        botao.className = 'btn-servidor' + (s.id === servidorAtual.id && !amigosAbertos() ? ' ativo' : '');
        botao.title = s.nome;
        const icone = document.createElement('span');
        icone.className = 'icone-servidor';
        preencherIconeServidor(icone, s);
        botao.appendChild(icone);
        const nl = naoLidasDoServidor(s);
        if (nl) { const b = document.createElement('span'); b.className = 'badge-servidor'; b.textContent = nl > 99 ? '99+' : String(nl); botao.appendChild(b); }
        botao.addEventListener('click', () => selecionarServidor(s.id));
        barra.appendChild(botao);
    });
    if (meusServidores.length) {
        const sep = document.createElement('div');
        sep.className = 'separador-servidores';
        barra.appendChild(sep);
    }
    const mais = document.createElement('button');
    mais.className = 'btn-servidor btn-servidor-add';
    mais.title = 'Criar um servidor ou entrar com convite';
    mais.innerHTML = '<span class="icone-servidor">+</span>';
    mais.addEventListener('click', () => abrirTelaInicio({ cancelavel: true }));
    barra.appendChild(mais);
}

// Só o dono cria/apaga canais.
function atualizarControlesDoServidor() {
    const dono = servidorAtual.souDono === true;
    document.getElementById('btn-add-texto').style.display = dono ? '' : 'none';
    document.getElementById('btn-add-voz').style.display = dono ? '' : 'none';
    document.getElementById('btn-renomear-servidor').style.display = servidorAtual.id ? '' : 'none';
}

// ---------- Ícone: reduz qualquer imagem pra 128x128 antes de enviar ----------
async function reduzirIconeServidor(arquivo) {
    if (!arquivo || !/^image\//.test(arquivo.type)) throw new Error('Escolha um arquivo de imagem.');
    if (arquivo.size > 20 * 1024 * 1024) throw new Error('Essa imagem é grande demais (máx. 20 MB).');
    let bitmap;
    try { bitmap = await createImageBitmap(arquivo); } catch (e) { throw new Error('Não consegui ler essa imagem.'); }
    const lado = 128;
    const canvas = document.createElement('canvas');
    canvas.width = lado; canvas.height = lado;
    const ctx = canvas.getContext('2d');
    const corte = Math.min(bitmap.width, bitmap.height); // recorta o quadrado do centro
    ctx.drawImage(bitmap, (bitmap.width - corte) / 2, (bitmap.height - corte) / 2, corte, corte, 0, 0, lado, lado);
    if (bitmap.close) bitmap.close();
    for (const qualidade of [0.85, 0.7, 0.5]) {
        const url = canvas.toDataURL('image/webp', qualidade);
        if (url.startsWith('data:image/webp') && url.length <= 38000) return url;
    }
    const png = canvas.toDataURL('image/png');
    if (png.length <= 38000) return png;
    throw new Error('Não consegui deixar essa imagem pequena o bastante. Tente outra.');
}

// ---------- Tela de criar / entrar ----------
let iconeNovoServidor = null;
let inicioCancelavel = false;

function mostrarAbaInicio(aba) {
    document.getElementById('inicio-criar').style.display = aba === 'criar' ? 'flex' : 'none';
    document.getElementById('inicio-entrar').style.display = aba === 'entrar' ? 'flex' : 'none';
    document.getElementById('inicio-aba-criar').classList.toggle('ativo', aba === 'criar');
    document.getElementById('inicio-aba-entrar').classList.toggle('ativo', aba === 'entrar');
    document.getElementById('inicio-erro').textContent = '';
    setTimeout(() => document.getElementById(aba === 'criar' ? 'inicio-nome' : 'inicio-codigo').focus(), 50);
}

function atualizarPreviaIconeNovo() {
    const nome = document.getElementById('inicio-nome').value.trim() || '?';
    preencherIconeServidor(document.getElementById('inicio-previa'), { nome, icone: iconeNovoServidor });
    document.getElementById('inicio-remover-icone').style.display = iconeNovoServidor ? '' : 'none';
}

function abrirTelaInicio({ cancelavel }) {
    inicioCancelavel = cancelavel;
    iconeNovoServidor = null;
    const podeCriar = origemPerfil === 'discord' && !meusServidores.some((s) => s.souDono);
    document.getElementById('tela-inicio').classList.toggle('entrada', !cancelavel && !meusServidores.length); // primeira vez: tela cheia
    let texto = 'Um amigo te chamou? Cole o código que ele mandou. Se quiser juntar a sua própria turma, crie um servidor.';
    if (origemPerfil !== 'discord') texto = 'Pra criar um servidor, o Estrivisor precisa detectar o seu Discord aberto. Mas você já pode entrar no servidor de um amigo com um código de convite.';
    else if (!podeCriar) texto = 'Você já tem um servidor (o limite é 1 por pessoa). Pra entrar em outro, use um código de convite.';
    document.getElementById('inicio-texto').textContent = texto;
    document.getElementById('inicio-titulo').textContent = meusServidores.length ? 'Servidores' : 'Bem-vindo';
    document.getElementById('inicio-aba-criar').style.display = podeCriar ? '' : 'none';
    document.getElementById('inicio-nome').value = podeCriar ? nomeServidorAntigo() : '';
    document.getElementById('inicio-codigo').value = '';
    document.getElementById('inicio-fechar').style.display = cancelavel ? '' : 'none';
    document.getElementById('tela-inicio').style.display = 'flex';
    atualizarPreviaIconeNovo();
    mostrarAbaInicio('entrar'); // quase todo mundo chega chamado por um amigo
}

function fecharTelaInicio() {
    document.getElementById('tela-inicio').style.display = 'none';
}

function erroInicio(err) {
    document.getElementById('inicio-erro').textContent = err && err.message ? err.message : 'Algo deu errado.';
}

document.getElementById('inicio-aba-criar').addEventListener('click', () => mostrarAbaInicio('criar'));
document.getElementById('inicio-aba-entrar').addEventListener('click', () => mostrarAbaInicio('entrar'));
document.getElementById('inicio-fechar').addEventListener('click', fecharTelaInicio);
document.getElementById('inicio-nome').addEventListener('input', atualizarPreviaIconeNovo);
document.getElementById('inicio-escolher-icone').addEventListener('click', () => document.getElementById('inicio-arquivo').click());
document.getElementById('inicio-remover-icone').addEventListener('click', () => { iconeNovoServidor = null; atualizarPreviaIconeNovo(); });
document.getElementById('inicio-arquivo').addEventListener('change', async (e) => {
    const arquivo = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!arquivo) return;
    try { iconeNovoServidor = await reduzirIconeServidor(arquivo); atualizarPreviaIconeNovo(); document.getElementById('inicio-erro').textContent = ''; }
    catch (err) { erroInicio(err); }
});

async function entrarNoServidorRecebido(servidor) {
    const idx = meusServidores.findIndex((s) => s.id === servidor.id);
    if (idx >= 0) meusServidores[idx] = servidor; else meusServidores.push(servidor);
    await sairCanalVoz();
    sairDoTextoAtual();
    definirServidorAtual(servidor);
    fecharTelaInicio();
}

let ocupadoInicio = false;
async function criarMeuServidor() {
    if (ocupadoInicio) return;
    const nome = document.getElementById('inicio-nome').value.replace(/\s+/g, ' ').trim();
    if (!nome) return erroInicio(new Error('Dê um nome ao servidor.'));
    ocupadoInicio = true;
    try {
        const d = await api('POST', '/servidores', { nome, icone: iconeNovoServidor || undefined, nomeUsuario: nomeUsuarioAtual });
        await entrarNoServidorRecebido(d.servidor);
        mostrarNotificacao(`Servidor "${d.servidor.nome}" criado! Gere um convite nos ajustes do servidor (botão ao lado do nome) pra chamar seus amigos.`, 'info');
    } catch (err) { erroInicio(err); } finally { ocupadoInicio = false; }
}

async function entrarComConvite() {
    if (ocupadoInicio) return;
    const codigo = document.getElementById('inicio-codigo').value.trim();
    if (!codigo) return erroInicio(new Error('Digite o código do convite.'));
    ocupadoInicio = true;
    try {
        const d = await api('POST', '/convites/usar', { codigo, nomeUsuario: nomeUsuarioAtual });
        await entrarNoServidorRecebido(d.servidor);
        mostrarNotificacao(`Você entrou em "${d.servidor.nome}".`, 'info');
    } catch (err) { erroInicio(err); } finally { ocupadoInicio = false; }
}

document.getElementById('inicio-criar-ok').addEventListener('click', criarMeuServidor);
document.getElementById('inicio-entrar-ok').addEventListener('click', entrarComConvite);
document.getElementById('inicio-nome').addEventListener('keydown', (e) => { if (e.key === 'Enter') criarMeuServidor(); });
document.getElementById('inicio-codigo').addEventListener('keydown', (e) => { if (e.key === 'Enter') entrarComConvite(); });
document.getElementById('tela-inicio').addEventListener('keydown', (e) => { if (e.key === 'Escape' && inicioCancelavel) fecharTelaInicio(); });

// ---------- Ajustes do servidor ----------
const modalAjustes = () => document.getElementById('modal-ajustes');
const ajustesAbertos = () => modalAjustes().style.display === 'flex';
function fecharAjustes() { modalAjustes().style.display = 'none'; }
function erroAjustes(err) {
    document.getElementById('ajustes-erro').textContent = err ? (err.message || 'Algo deu errado.') : '';
    // Ação feita pelo menu de uma pessoa (com os ajustes fechados): o erro aparece como aviso.
    if (err && modalAjustes().style.display !== 'flex') mostrarNotificacao(err.message || 'Algo deu errado.');
}

// Faz uma alteração no servidor (só o dono) e atualiza a tela com a resposta.
async function alterarServidor(corpo) {
    erroAjustes(null);
    try {
        const d = await api('PATCH', `/servidores/${servidorAtual.id}`, corpo);
        const idx = meusServidores.findIndex((s) => s.id === d.servidor.id);
        if (idx >= 0) meusServidores[idx] = d.servidor;
        servidorAtual = { ...d.servidor, chave: d.servidor.id };
        aplicarNomeServidor();
        renderizarBarraServidores();
        renderizarAjustes();
        return true;
    } catch (err) { erroAjustes(err); return false; }
}

function linhaDeLista(rotulo, sub, botoes) {
    const linha = document.createElement('div');
    linha.className = 'item-lista-ajustes';
    const r = document.createElement('span');
    r.className = 'rotulo';
    r.textContent = rotulo;
    if (sub) { const s = document.createElement('span'); s.className = 'sub'; s.textContent = ' ' + sub; r.appendChild(s); }
    linha.appendChild(r);
    (botoes || []).forEach(({ texto, perigo, acao }) => {
        const b = document.createElement('button');
        b.textContent = texto;
        b.className = perigo ? 'btn-perigo' : 'btn-secundario';
        b.addEventListener('click', acao);
        linha.appendChild(b);
    });
    return linha;
}

function formatarValidade(ms) {
    const dias = Math.max(0, Math.ceil((ms - Date.now()) / 86400000));
    return dias <= 1 ? 'vence hoje/amanhã' : `vence em ${dias} dias`;
}


async function renderizarConvites() {
    const lista = document.getElementById('ajustes-convites');
    lista.innerHTML = '';
    if (!servidorAtual.souDono) return;
    try {
        const d = await api('GET', `/servidores/${servidorAtual.id}/convites`);
        d.convites.forEach((c) => {
            lista.appendChild(linhaDeLista(c.formatado, `por ${c.criadoPor} · ${formatarValidade(c.expiraEm)}`, [
                { texto: 'Copiar', acao: () => copiarTexto(c.formatado) },
                { texto: 'Cancelar', perigo: true, acao: async () => {
                    try { await api('DELETE', `/servidores/${servidorAtual.id}/convites/${encodeURIComponent(c.codigo)}`); renderizarConvites(); }
                    catch (err) { erroAjustes(err); }
                } }
            ]));
        });
    } catch (err) { /* lista de convites é opcional; erro aparece em outras ações */ }
}

// Quem foi expulso e não pode voltar (só o dono vê). "Deixar voltar" tira da lista: a pessoa entra de novo com um convite.
async function renderizarBanidos() {
    let caixa = document.getElementById('ajustes-banidos');
    if (!caixa) {
        caixa = document.createElement('div');
        caixa.id = 'ajustes-banidos';
        caixa.style.cssText = 'display:flex; flex-direction:column; gap:4px; margin-top:10px;';
        document.getElementById('ajustes-membros').insertAdjacentElement('afterend', caixa);
    }
    caixa.replaceChildren();
    if (!servidorAtual.souDono) return;
    const idServidor = servidorAtual.id;
    try {
        const d = await api('GET', `/servidores/${idServidor}/banidos`);
        if (servidorAtual.id !== idServidor || !Array.isArray(d.banidos) || !d.banidos.length) return;
        caixa.replaceChildren();
        const titulo = document.createElement('div'); titulo.className = 'titulo-ajustes'; titulo.textContent = `Expulsos (não podem voltar) — ${d.banidos.length}`;
        caixa.appendChild(titulo);
        d.banidos.forEach((b) => {
            caixa.appendChild(linhaDeLista(String(b.nome || b.usuario).slice(0, 40), 'expulso em ' + new Date(b.ts).toLocaleDateString('pt-BR'), [
                { texto: 'Deixar voltar', acao: async () => {
                    try { await api('DELETE', `/servidores/${idServidor}/banidos/${encodeURIComponent(b.usuario)}`); renderizarBanidos(); }
                    catch (err) { erroAjustes(err); }
                } }
            ]));
        });
    } catch (err) { /* servidor antigo (sem esta lista): só não mostra */ }
}

function renderizarAjustes() {
    const s = servidorAtual;
    const dono = s.souDono === true;
    preencherIconeServidor(document.getElementById('ajustes-icone'), s);
    document.getElementById('ajustes-titulo').textContent = s.nome;
    document.getElementById('ajustes-aparencia').style.display = dono ? 'flex' : 'none';
    const inputNome = document.getElementById('ajustes-nome');
    if (document.activeElement !== inputNome) inputNome.value = s.nome;
    document.getElementById('ajustes-remover-icone').style.display = s.icone ? '' : 'none';
    if (/^#[0-9a-fA-F]{6}$/.test(s.cor || '')) document.getElementById('ajustes-cor').value = s.cor;

    const membros = document.getElementById('ajustes-membros');
    membros.innerHTML = '';
    document.getElementById('ajustes-titulo-membros').textContent = `Membros — ${s.membros.length}`;
    s.membros.forEach((m) => {
        const ehVoce = m.usuario === obterIdentidadeUsuario();
        const botoes = [];
        if (dono && !ehVoce) {
            botoes.push({ texto: 'Dar o servidor', acao: () => transferirServidor(m) });
            botoes.push({ texto: 'Expulsar', perigo: true, acao: () => expulsarMembro(m) });
        }
        const conta = contaDiferente(m.nome, m.conta);
        membros.appendChild(linhaDeLista(m.nome + (ehVoce ? ' (você)' : ''), [conta ? `conta: ${conta}` : '', m.dono ? '👑 dono' : ''].filter(Boolean).join(' · '), botoes));
    });
    renderizarBanidos();

    const perigo = document.getElementById('ajustes-perigo');
    perigo.textContent = dono ? 'Apagar servidor' : 'Sair do servidor';
    renderizarConvites();
}

function abrirAjustes() {
    if (!servidorAtual.id) return;
    erroAjustes(null);
    document.getElementById('ajustes-convite-novo').innerHTML = '';
    renderizarAjustes();
    modalAjustes().style.display = 'flex';
}

async function transferirServidor(m) {
    const r = await pedirTexto({ titulo: `Dar o servidor pra ${m.nome}?`, dica: 'Ele vira o dono e você passa a ser só membro. Isso só funciona se a pessoa ainda não tiver um servidor próprio.', semCampo: true, rotuloOk: 'Transferir' });
    if (!r) return;
    try {
        const d = await api('POST', `/servidores/${servidorAtual.id}/transferir`, { novoDono: m.usuario });
        const idx = meusServidores.findIndex((s) => s.id === d.servidor.id);
        if (idx >= 0) meusServidores[idx] = d.servidor;
        servidorAtual = { ...d.servidor, chave: d.servidor.id };
        aplicarNomeServidor(); renderizarListaCanais(); atualizarControlesDoServidor(); renderizarAjustes();
    } catch (err) { erroAjustes(err); }
}

async function expulsarMembro(m) {
    const r = await pedirTexto({ titulo: `Expulsar ${m.nome}?`, dica: 'A pessoa sai do servidor na hora e NÃO consegue voltar, nem com convite (os convites que ela criou são cancelados). Para liberar depois: aqui nos ajustes, em "Expulsos" > "Deixar voltar".', semCampo: true, rotuloOk: 'Expulsar' });
    if (!r) return;
    try { await api('POST', `/servidores/${servidorAtual.id}/expulsar`, { alvo: m.usuario }); await recarregarServidorAtual(); }
    catch (err) { erroAjustes(err); }
}

document.getElementById('btn-renomear-servidor').addEventListener('click', abrirAjustes);
document.getElementById('ajustes-fechar').addEventListener('click', fecharAjustes);
modalAjustes().addEventListener('click', (e) => { if (e.target === modalAjustes()) fecharAjustes(); });
modalAjustes().addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharAjustes(); });

document.getElementById('ajustes-salvar-nome').addEventListener('click', async () => {
    const nome = document.getElementById('ajustes-nome').value.replace(/\s+/g, ' ').trim();
    if (!nome) return erroAjustes(new Error('Dê um nome ao servidor.'));
    if (nome !== servidorAtual.nome && await alterarServidor({ nome })) mostrarNotificacao('Nome do servidor atualizado.', 'info');
});
document.getElementById('ajustes-nome').addEventListener('keydown', (e) => { if (e.key === 'Enter') document.getElementById('ajustes-salvar-nome').click(); });
document.getElementById('ajustes-escolher-icone').addEventListener('click', () => document.getElementById('ajustes-arquivo').click());
document.getElementById('ajustes-remover-icone').addEventListener('click', () => alterarServidor({ icone: null }));
document.getElementById('ajustes-arquivo').addEventListener('change', async (e) => {
    const arquivo = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!arquivo) return;
    try { await alterarServidor({ icone: await reduzirIconeServidor(arquivo) }); } catch (err) { erroAjustes(err); }
});
document.getElementById('ajustes-cor').addEventListener('change', (e) => alterarServidor({ cor: e.target.value }));
document.getElementById('ajustes-limpar-cor').addEventListener('click', () => alterarServidor({ cor: null }));

document.getElementById('ajustes-gerar-convite').addEventListener('click', async () => {
    erroAjustes(null);
    const area = document.getElementById('ajustes-convite-novo');
    try {
        const d = await api('POST', `/servidores/${servidorAtual.id}/convites`);
        area.innerHTML = '';
        const linha = linhaDeLista('', formatarValidade(d.convite.expiraEm), [{ texto: 'Copiar', acao: () => copiarTexto(d.convite.formatado) }]);
        const codigo = document.createElement('span');
        codigo.className = 'codigo-convite';
        codigo.textContent = d.convite.formatado;
        linha.querySelector('.rotulo').prepend(codigo);
        area.appendChild(linha);
        copiarTexto(d.convite.formatado);
        renderizarConvites();
    } catch (err) { erroAjustes(err); }
});

document.getElementById('ajustes-perigo').addEventListener('click', async () => {
    const dono = servidorAtual.souDono === true;
    const id = servidorAtual.id;
    const r = await pedirTexto(dono
        ? { titulo: `Apagar "${servidorAtual.nome}"?`, dica: 'O servidor, os canais e os convites somem pra todo mundo e não dá pra desfazer. Depois você pode criar outro.', semCampo: true, rotuloOk: 'Apagar' }
        : { titulo: `Sair de "${servidorAtual.nome}"?`, dica: 'Pra voltar, você vai precisar de um convite novo.', semCampo: true, rotuloOk: 'Sair' });
    if (!r) return;
    try {
        if (dono) await api('DELETE', `/servidores/${id}`); else await api('POST', `/servidores/${id}/sair`);
    } catch (err) { return erroAjustes(err); }
    fecharAjustes();
    await sairCanalVoz();
    sairDoTextoAtual();
    servidorAtual = SERVIDOR_VAZIO;
    await carregarMeusServidores();
});


let assinaturaMembros = '';
const porNome = (a, b) => String(a || '').localeCompare(String(b || ''), 'pt-BR', { sensitivity: 'base' });
function atualizarListaOnline() {
    atualizarSubMembrosVoz(); // quem está em cada canal de voz (embaixo do canal)

    // A presença chega a cada 10 s, quase sempre igual: só remonta a lista quando algo mudou.
    const assinatura = JSON.stringify([servidorAtual.id, servidorAtual.dono, obterIdentidadeUsuario(), servidorAtual.membros,
        (servidorAtual.canais || []).map((c) => [c.id, c.nome]), [...presencaParticipantes], [...conquistasMembros], [...cargosMembros], [...visuaisMembros], temVisuais]);
    if (assinatura === assinaturaMembros) return;
    assinaturaMembros = assinatura;

    const lista = document.getElementById('lista-online');
    lista.innerHTML = '';
    const todos = [...presencaParticipantes.entries()].sort((a, b) => porNome(a[1].nome, b[1].nome));
    document.getElementById('titulo-online').textContent = `ONLINE — ${todos.length}`;

    todos.forEach(([identity, info]) => {
        // A sala em que a pessoa está já aparece na esquerda, embaixo do canal: aqui fica só o "Ao vivo" (com a prévia).
        const aoVivo = info.transmitindo && servidorAtual.canais.some((c) => c.id === info.canalVoz);
        const item = document.createElement('div');
        item.className = 'item-membro';
        item.innerHTML = `
            <span class="avatar-participante"></span>
            <span class="info-membro">
                <span class="linha-nome"><span>${htmlNomeComConta(info.nome, info.conta)}</span>${aoVivo ? `<span class="selo-ao-vivo" data-previa-de="${escaparHtml(identity)}">Ao vivo</span>` : ''}</span>
                ${info.status ? `<span class="legenda-status" title="${escaparHtml(info.status)}">${escaparHtml(info.status)}</span>` : ''}
            </span>`;
        aplicarAvatar(item.querySelector('.avatar-participante'), identity, info.nome, info.avatar);
        aplicarMoldura(item.querySelector('.avatar-participante'), molduraDe(identity));
        { const nome = item.querySelector('.linha-nome'); const antesDe = nome.children[1] || null; nome.insertBefore(cargosDoNome(identity), antesDe); nome.insertBefore(selosDoNome(identity, 20, 'escolhida'), antesDe); pintarNome(nome.children[0], corDoNome(identity)); }
        { const medalhas = linhaConquistas(identity); if (medalhas) item.querySelector('.linha-nome').after(medalhas); }
        if (info.jogando) { colocarArte(item, info.jogando); item.title = 'Jogando ' + info.jogando.nome; }
        if (identity !== obterIdentidadeUsuario()) {
            item.style.cursor = 'pointer';
            item.addEventListener('click', (e) => abrirMenuPessoa(e.clientX, e.clientY, identity, info.nome));
            item.addEventListener('contextmenu', (e) => { e.preventDefault(); abrirMenuPessoa(e.clientX, e.clientY, identity, info.nome); });
        } else {
            item.style.cursor = 'pointer';
            item.title = (info.jogando ? `Jogando ${info.jogando.nome}. ` : '') + 'Ver o meu perfil (botão direito: mais opções)';
            item.addEventListener('click', () => abrirPerfil(identity));
            item.addEventListener('contextmenu', (e) => { e.preventDefault(); abrirMenuPessoa(e.clientX, e.clientY, identity, info.nome); });
        }
        lista.appendChild(item);
    });

    // Quem é do servidor mas não está online agora (o próprio usuário não entra aqui).
    const listaOff = document.getElementById('lista-offline');
    const tituloOff = document.getElementById('titulo-offline');
    listaOff.innerHTML = '';
    const eu = obterIdentidadeUsuario();
    const offline = (servidorAtual.membros || [])
        .filter((m) => m && m.usuario !== eu && !presencaParticipantes.has(String(m.usuario)))
        .sort((a, b) => porNome(a.nome, b.nome));
    tituloOff.style.display = offline.length ? 'block' : 'none';
    tituloOff.textContent = `OFFLINE — ${offline.length}`;
    offline.forEach((m) => {
        const nome = m.nome || m.usuario;
        const item = document.createElement('div');
        item.className = 'item-membro offline';
        item.innerHTML = `<span class="avatar-participante"></span><span class="info-membro"><span class="linha-nome"><span>${htmlNomeComConta(nome, m.conta)}</span></span></span>`;
        aplicarAvatar(item.querySelector('.avatar-participante'), String(m.usuario), nome, m.avatar || null);
        item.querySelector('.linha-nome').appendChild(cargosDoNome(String(m.usuario)));
        item.style.cursor = 'pointer';
        item.addEventListener('click', (e) => abrirMenuPessoa(e.clientX, e.clientY, String(m.usuario), nome));
        item.addEventListener('contextmenu', (e) => { e.preventDefault(); abrirMenuPessoa(e.clientX, e.clientY, String(m.usuario), nome); });
        listaOff.appendChild(item);
    });
}

// ---------- Sala de espera (aprovação) ----------
let intervaloPendentes = null;
function iniciarChecagemPendentes(sala) {
    pararChecagemPendentes();
    intervaloPendentes = setInterval(async () => {
        try {
            const pedidos = await window.electronAPI.listarPendentes({ sala });
            renderizarPendentes(sala, Array.isArray(pedidos) ? pedidos : []);
        } catch (e) { /* servidor fora do ar: tenta de novo daqui a pouco */ }
    }, 2500);
}
function pararChecagemPendentes() {
    if (intervaloPendentes) { clearInterval(intervaloPendentes); intervaloPendentes = null; }
}
function renderizarPendentes(sala, pedidos) {
    const lista = document.getElementById('lista-pendentes-voz');
    lista.innerHTML = '';
    if (pedidos.length === 0) {
        lista.innerHTML = '<div style="color:var(--texto-fraco);font-size:12.5px;">Ninguém esperando.</div>';
        return;
    }
    pedidos.forEach(pedido => {
        const item = document.createElement('div');
        item.className = 'pedido-item';
        item.innerHTML = `<span>${escaparHtml(pedido.nome || pedido.usuario)} quer entrar</span><span class="pedido-botoes"><button class="btn-aceitar">Aceitar</button><button class="btn-recusar">Recusar</button></span>`;
        const decidir = (decisao) => window.electronAPI.decidirPendente({ sala, solicitacaoId: pedido.solicitacaoId, decisao })
            .then(() => item.remove())
            .catch((err) => mostrarNotificacao('Não consegui responder ao pedido: ' + err.message));
        item.querySelector('.btn-aceitar').addEventListener('click', () => decidir('aprovado'));
        item.querySelector('.btn-recusar').addEventListener('click', () => decidir('negado'));
        lista.appendChild(item);
    });
}

// ---------- Modo ampliado (cinema) ----------
// Esconde a barra de servidores e as duas colunas pra transmissão ocupar a janela inteira.
function alternarModoCinema(forcar) {
    const ligar = typeof forcar === 'boolean' ? forcar : !document.body.classList.contains('modo-cinema');
    document.body.classList.toggle('modo-cinema', ligar);
    aplicarTamanhoVideo();
    renderizarVideo(); // refaz os quadros pra o botão trocar de ícone
}
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('modo-cinema') && !document.fullscreenElement) alternarModoCinema(false);
});

// ---------- Tamanho da transmissão na sua tela ----------
// Só muda COMO VOCÊ VÊ a transmissão dos outros (não o que você envia).
// "Grande" ocupa toda a área (o comportamento de sempre).
const TAMANHOS_VIDEO = { pequeno: 40, medio: 70, grande: 100 };
let tamanhoVideo = { modo: 'grande', pct: 100 };

function aplicarTamanhoVideo() {
    const area = document.getElementById('area-voz');
    area.style.setProperty('--tam-video', tamanhoVideo.pct + '%');
    area.dataset.tamanho = (tamanhoVideo.pct >= 100 || document.body.classList.contains('modo-cinema')) ? 'cheio' : 'parcial';
    document.querySelectorAll('#seg-tamanho button').forEach((botao) => {
        botao.classList.toggle('ativo', botao.dataset.tam === tamanhoVideo.modo);
        botao.setAttribute('aria-pressed', String(botao.dataset.tam === tamanhoVideo.modo));
    });
    document.getElementById('linha-slider-tamanho').style.display = tamanhoVideo.modo === 'personalizado' ? 'flex' : 'none';
    document.getElementById('slider-tamanho-video').value = tamanhoVideo.pct;
    document.getElementById('valor-tamanho-video').textContent = tamanhoVideo.pct + '%';
}

function definirTamanhoVideo(modo, pct) {
    if (!['pequeno', 'medio', 'grande', 'personalizado'].includes(modo)) modo = 'grande';
    if (modo === 'personalizado') {
        pct = Math.round(limitar(pct, { min: 25, max: 100, padrao: 100 }) / 5) * 5;
    } else {
        pct = TAMANHOS_VIDEO[modo];
    }
    tamanhoVideo = { modo, pct };
    aplicarTamanhoVideo();
    salvarPreferenciasVideo();
}

document.querySelectorAll('#seg-tamanho button').forEach((botao) => {
    botao.addEventListener('click', () => definirTamanhoVideo(botao.dataset.tam, tamanhoVideo.pct));
});
document.getElementById('slider-tamanho-video').addEventListener('input', () => {
    definirTamanhoVideo('personalizado', Number(document.getElementById('slider-tamanho-video').value));
});

// ---------- Memória das configurações de vídeo ----------
// Qualidade, valores do "Personalizado" e tamanho na tela ficam salvos pra próxima vez.
// (O codec e a opção do Discord já se lembram sozinhos.)
const CHAVE_PREFS_VIDEO = 'estrivisor_video';
const QUALIDADES_VALIDAS = ['automatico', 'alta', 'balanceado', 'economia', 'personalizado'];

function salvarPreferenciasVideo() {
    const c = lerCamposPersonalizados();
    localStorage.setItem(CHAVE_PREFS_VIDEO, JSON.stringify({
        qualidade: document.getElementById('select-qualidade').value,
        largura: c.largura, altura: c.altura, fps: c.fps, bitrate: c.bitrate,
        simulcast: document.getElementById('custom-simulcast').checked,
        somTela: document.getElementById('select-som-tela').value,
        tamanho: tamanhoVideo
    }));
}

function carregarPreferenciasVideo() {
    let p = null;
    try { p = JSON.parse(localStorage.getItem(CHAVE_PREFS_VIDEO) || 'null'); } catch (e) { /* dado corrompido: ignora */ }
    if (p && typeof p === 'object') {
        if (QUALIDADES_VALIDAS.includes(p.qualidade)) document.getElementById('select-qualidade').value = p.qualidade;
        document.getElementById('custom-largura').value = p.largura;
        document.getElementById('custom-altura').value = p.altura;
        document.getElementById('custom-fps').value = p.fps;
        document.getElementById('custom-bitrate').value = p.bitrate;
        document.getElementById('custom-simulcast').checked = p.simulcast === true;
        const somTela = typeof p.somTela === 'string' ? p.somTela : (p.som === false ? 'nenhum' : 'programa');
        document.getElementById('select-som-tela').value = ['programa', 'pc', 'nenhum'].includes(somTela) ? somTela : 'programa';
        if (p.tamanho && typeof p.tamanho === 'object') tamanhoVideo = { modo: p.tamanho.modo, pct: p.tamanho.pct };
    }
    // Passa tudo pelos mesmos limites de sempre (valores ausentes ou estranhos viram o padrão).
    const c = lerCamposPersonalizados();
    document.getElementById('custom-largura').value = c.largura;
    document.getElementById('custom-altura').value = c.altura;
    document.getElementById('custom-fps').value = c.fps;
    document.getElementById('custom-bitrate').value = c.bitrate;
    sincronizarPresetResolucao();
    atualizarPainelPersonalizado();
    qualidadeValida = document.getElementById('select-qualidade').value;
    definirTamanhoVideo(tamanhoVideo.modo, tamanhoVideo.pct);
}

// ---------- Foto de fundo (só no PC de cada pessoa) ----------
// A foto escolhida é reduzida (lado maior de até 1920 px) e recomprimida em WebP
// (cai pra JPEG se o WebP não existir), com meta de ~300 KB. Fica guardada no
// armazenamento do próprio app e nunca vai pro servidor, pro GitHub ou pros outros.
const CHAVE_FUNDO = 'estrivisor_fundo';
const CHAVE_FUNDO_AJUSTES = 'estrivisor_fundo_ajustes';
const FUNDO_META_BYTES = 300 * 1024;
const FUNDO_ARQUIVO_MAX_BYTES = 40 * 1024 * 1024; // recusa arquivos gigantes (a decodificação consome memória)
const REGEX_FUNDO = /^data:image\/(webp|jpeg);base64,[A-Za-z0-9+\/=]+$/;
let ajustesFundo = { escuro: 60, desfoque: 0 };

function lerFundoSalvo() {
    try {
        const dado = localStorage.getItem(CHAVE_FUNDO);
        return typeof dado === 'string' && REGEX_FUNDO.test(dado) ? dado : null;
    } catch (e) {
        return null;
    }
}

function aplicarAjustesFundo() {
    const camada = document.getElementById('fundo-app');
    camada.style.setProperty('--fundo-escuro', String(ajustesFundo.escuro / 100));
    camada.style.setProperty('--fundo-desfoque', ajustesFundo.desfoque + 'px');
    document.getElementById('slider-fundo-escuro').value = ajustesFundo.escuro;
    document.getElementById('valor-fundo-escuro').textContent = ajustesFundo.escuro + '%';
    document.getElementById('slider-fundo-desfoque').value = ajustesFundo.desfoque;
    document.getElementById('valor-fundo-desfoque').textContent = ajustesFundo.desfoque + ' px';
}

function aplicarFundo() {
    const camada = document.getElementById('fundo-app');
    const dado = lerFundoSalvo();
    document.body.classList.toggle('com-fundo', !!dado);
    if (dado) camada.style.setProperty('--fundo-img', `url("${dado}")`);
    else camada.style.removeProperty('--fundo-img');
    document.getElementById('btn-remover-fundo').disabled = !dado;
    document.getElementById('info-fundo').textContent = dado
        ? `Foto atual: ${Math.max(1, Math.round((dado.length * 0.75) / 1024))} KB`
        : 'Nenhuma foto escolhida.';
}

function salvarAjustesFundo() {
    try { localStorage.setItem(CHAVE_FUNDO_AJUSTES, JSON.stringify(ajustesFundo)); } catch (e) { /* sem espaço: ignora */ }
}

function carregarFundo() {
    let p = null;
    try { p = JSON.parse(localStorage.getItem(CHAVE_FUNDO_AJUSTES) || 'null'); } catch (e) { /* dado corrompido: ignora */ }
    if (p && typeof p === 'object') {
        ajustesFundo.escuro = Math.round(limitar(p.escuro, { min: 0, max: 90, padrao: 60 }) / 5) * 5;
        ajustesFundo.desfoque = Math.round(limitar(p.desfoque, { min: 0, max: 20, padrao: 0 }));
    }
    aplicarAjustesFundo();
    aplicarFundo();
}

function blobParaDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const leitor = new FileReader();
        leitor.onload = () => resolve(leitor.result);
        leitor.onerror = () => reject(leitor.error);
        leitor.readAsDataURL(blob);
    });
}

// Devolve um data URL pequeno. Tenta lados maiores/qualidades melhores primeiro e
// vai reduzindo até caber na meta (ou devolve o menor que conseguiu).
async function comprimirImagemDeFundo(arquivo) {
    const bitmap = await createImageBitmap(arquivo); // falha se o arquivo não for uma imagem válida
    const canvas = document.createElement('canvas');
    try {
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        const ladoMaior = Math.max(bitmap.width, bitmap.height);
        let tipo = 'image/webp';
        let menor = null;

        for (const ladoAlvo of [1920, 1440, 1080]) {
            const escala = Math.min(1, ladoAlvo / ladoMaior);
            canvas.width = Math.max(1, Math.round(bitmap.width * escala));
            canvas.height = Math.max(1, Math.round(bitmap.height * escala));
            ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

            for (const qualidade of [0.8, 0.65, 0.5]) {
                let blob = await new Promise((resolve) => canvas.toBlob(resolve, tipo, qualidade));
                if (blob && blob.type !== tipo && tipo === 'image/webp') {
                    // Esse Chromium não gera WebP: usa JPEG daqui pra frente.
                    tipo = 'image/jpeg';
                    blob = await new Promise((resolve) => canvas.toBlob(resolve, tipo, qualidade));
                }
                if (!blob) throw new Error('Não consegui converter essa imagem.');
                if (!menor || blob.size < menor.size) menor = blob;
                if (blob.size <= FUNDO_META_BYTES) return await blobParaDataUrl(blob);
            }
        }
        return await blobParaDataUrl(menor);
    } finally {
        bitmap.close();
        canvas.width = canvas.height = 0; // libera a memória do canvas
    }
}

async function escolherFundo(arquivo) {
    if (!arquivo.type.startsWith('image/')) return mostrarNotificacao('Esse arquivo não é uma imagem.');
    if (arquivo.size > FUNDO_ARQUIVO_MAX_BYTES) return mostrarNotificacao('Imagem grande demais (máximo de 40 MB). Escolha uma menor.');
    let dado;
    try {
        dado = await comprimirImagemDeFundo(arquivo);
    } catch (e) {
        return mostrarNotificacao('Não consegui abrir essa imagem. Tente um JPG, PNG ou WebP.');
    }
    if (!REGEX_FUNDO.test(dado)) return mostrarNotificacao('Não consegui preparar essa imagem.');
    try {
        localStorage.setItem(CHAVE_FUNDO, dado);
    } catch (e) {
        return mostrarNotificacao('Não coube no armazenamento do app. Tente uma imagem mais simples.');
    }
    aplicarFundo();
    mostrarNotificacao('Foto de fundo aplicada.', 'info');
}

document.getElementById('btn-escolher-fundo').addEventListener('click', () => {
    document.getElementById('input-arquivo-fundo').click();
});
document.getElementById('input-arquivo-fundo').addEventListener('change', (evento) => {
    const arquivo = evento.target.files && evento.target.files[0];
    evento.target.value = ''; // deixa escolher o mesmo arquivo de novo depois
    if (arquivo) escolherFundo(arquivo);
});
document.getElementById('btn-remover-fundo').addEventListener('click', () => {
    try { localStorage.removeItem(CHAVE_FUNDO); } catch (e) { /* ignora */ }
    aplicarFundo();
    mostrarNotificacao('Foto de fundo removida.', 'info');
});
document.getElementById('slider-fundo-escuro').addEventListener('input', (evento) => {
    ajustesFundo.escuro = Math.round(limitar(evento.target.value, { min: 0, max: 90, padrao: 60 }) / 5) * 5;
    aplicarAjustesFundo();
    salvarAjustesFundo();
});
document.getElementById('slider-fundo-desfoque').addEventListener('input', (evento) => {
    ajustesFundo.desfoque = Math.round(limitar(evento.target.value, { min: 0, max: 20, padrao: 0 }));
    aplicarAjustesFundo();
    salvarAjustesFundo();
});

// Soltar um arquivo na janela fazia o app "navegar" até o arquivo e sumir. Agora é ignorado
// (o processo principal também bloqueia qualquer navegação).
['dragover', 'drop'].forEach((tipo) => document.addEventListener(tipo, (e) => e.preventDefault()));

// ============================================================
// Configurações do usuário (tela cheia, categorias na lateral)
// ============================================================
// As abas moram direto no index.html (#modal-config). A lista de nomes está em NOMES_SECAO_CONFIG.
// ---------- Anotar na tela transmitida ----------
// Caneta e seta que todo mundo da chamada vê sobre a transmissão e que somem sozinhas em alguns segundos.
// As posições vão de 0 a 1 em relação à imagem, então batem em qualquer tamanho de janela (regras em desenho.js).
const desenhos = window.Desenho.criarRegistro();
let quadroDesenhoAtivo = 0;
function iniciarLoopDesenho() {
    if (quadroDesenhoAtivo) return;
    const dpr = window.devicePixelRatio || 1;
    const quadro = () => {
        quadroDesenhoAtivo = 0;
        const agora = Date.now();
        let algum = false;
        document.querySelectorAll('canvas.canvas-desenho').forEach((cv) => {
            const w = cv.clientWidth, h = cv.clientHeight;
            if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
            const ctx = cv.getContext('2d');
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, w, h);
            const alvo = cv.dataset.alvo, origem = cv.dataset.origem;
            const video = cv.parentElement && cv.parentElement.querySelector('video');
            const ret = window.Desenho.retanguloDaImagem(w, h, video ? video.videoWidth : 0, video ? video.videoHeight : 0);
            const ativos = desenhos.ativos(alvo, origem, agora);
            if (ativos.length) algum = true;
            ctx.lineCap = 'round'; ctx.lineJoin = 'round';
            ativos.forEach((t) => {
                const pts = [];
                for (let i = 0; i + 1 < t.pontos.length; i += 2) pts.push(window.Desenho.paraPixels(t.pontos[i], t.pontos[i + 1], ret));
                if (!pts.length) return;
                ctx.globalAlpha = t.alfa;
                const cor = window.Desenho.corDoAutor(t.autor);
                const tracar = (largura, estilo) => {
                    ctx.lineWidth = largura; ctx.strokeStyle = estilo; ctx.fillStyle = estilo;
                    if (t.modo === 'seta' && pts.length >= 2) {
                        const [a, b] = [pts[0], pts[pts.length - 1]];
                        const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), cab = 16 + largura;
                        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
                        ctx.beginPath(); ctx.moveTo(b[0], b[1]);
                        ctx.lineTo(b[0] - cab * Math.cos(ang - 0.45), b[1] - cab * Math.sin(ang - 0.45));
                        ctx.lineTo(b[0] - cab * Math.cos(ang + 0.45), b[1] - cab * Math.sin(ang + 0.45));
                        ctx.closePath(); ctx.fill();
                    } else {
                        ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
                        if (pts.length === 1) ctx.lineTo(pts[0][0] + 0.1, pts[0][1]);
                        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
                        ctx.stroke();
                    }
                };
                tracar(7, 'rgba(0,0,0,0.55)'); // contorno escuro para aparecer em qualquer fundo
                tracar(4, cor);
            });
            ctx.globalAlpha = 1;
        });
        if (algum || desenhos.temAlgo()) quadroDesenhoAtivo = requestAnimationFrame(quadro);
    };
    quadroDesenhoAtivo = requestAnimationFrame(quadro);
}

function ligarDesenhoNoTile(tile, info) {
    const D = window.Desenho;
    const meuId = () => (roomVoz ? roomVoz.localParticipant.identity : '');
    const cv = document.createElement('canvas');
    cv.className = 'canvas-desenho'; cv.dataset.alvo = info.identidade; cv.dataset.origem = info.origem;
    tile.appendChild(cv);

    const barra = document.createElement('div'); barra.className = 'barra-desenho'; barra.style.display = 'none';
    let modo = 'livre';
    const botao = (rotulo, titulo, acao) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = rotulo; b.title = titulo; b.addEventListener('click', (e) => { e.stopPropagation(); acao(b); }); return b; };
    const bLivre = botao('✏️ Livre', 'Desenhar à mão', () => definirModo('livre'));
    const bSeta = botao('↗ Seta', 'Arrastar para apontar com uma seta', () => definirModo('seta'));
    const bLimpar = botao('🧽 Limpar', 'Apaga os seus desenhos para todo mundo', () => {
        desenhos.limpar(info.identidade, info.origem, meuId());
        enviarDesenho({ modo: 'limpar', id: '', pontos: [] });
    });
    const bFechar = botao('✕', 'Sair do modo desenho', () => ligar(false));
    function definirModo(m) { modo = m; bLivre.classList.toggle('ativo', m === 'livre'); bSeta.classList.toggle('ativo', m === 'seta'); }
    barra.append(bLivre, bSeta, bLimpar, bFechar);
    definirModo('livre');
    tile.appendChild(barra);

    tile.alternarDesenho = () => ligar(barra.style.display === 'none'); // aberto pelo "⋯" do quadro
    function ligar(sim) { barra.style.display = sim ? 'flex' : 'none'; cv.classList.toggle('ativo', sim); }

    function enviarDesenho({ modo: m, id, pontos }) {
        if (!vozConectada()) return;
        roomVoz.localParticipant.sendText(D.criarMensagem({ alvo: info.identidade, origem: info.origem, modo: m, id, pontos }), { topic: D.TOPICO }).catch(() => {});
    }

    // Gesto: arrastar com o mouse desenha; os pontos vão em pedaços a cada ~100 ms.
    let traco = null;
    const posicao = (e) => {
        const r = cv.getBoundingClientRect();
        const video = tile.querySelector('video');
        const ret = D.retanguloDaImagem(r.width, r.height, video ? video.videoWidth : 0, video ? video.videoHeight : 0);
        const [nx, ny] = D.paraNormalizado(e.clientX - r.left, e.clientY - r.top, ret);
        return [Math.min(1, Math.max(0, nx)), Math.min(1, Math.max(0, ny))];
    };
    const soltarPedaco = (final) => {
        if (!traco) return;
        if (traco.modo === 'seta') {
            enviarDesenho({ modo: 'seta', id: traco.id, pontos: [...traco.inicio, ...traco.atual] });
        } else {
            while (traco.pendentes.length) {
                const pedaco = traco.pendentes.splice(0, D.MAX_PONTOS_MSG - 2);
                enviarDesenho({ modo: 'livre', id: traco.id, pontos: [...traco.ultimoEnviado, ...pedaco] });
                traco.ultimoEnviado = pedaco.slice(-2);
            }
        }
        if (final) { clearInterval(traco.timer); traco = null; }
    };
    cv.addEventListener('pointerdown', (e) => {
        if (!cv.classList.contains('ativo') || e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        cv.setPointerCapture(e.pointerId);
        const p = posicao(e);
        const id = Math.random().toString(36).slice(2, 10);
        traco = { id, modo, inicio: p, atual: p, pendentes: [...p], ultimoEnviado: p, timer: setInterval(() => soltarPedaco(false), 100) };
        desenhos.adicionar(info.identidade, info.origem, meuId(), modo, id, modo === 'seta' ? [...p, ...p] : [...p], Date.now());
        iniciarLoopDesenho();
    });
    cv.addEventListener('pointermove', (e) => {
        if (!traco) return;
        const p = posicao(e);
        if (traco.modo === 'seta') {
            traco.atual = p;
            desenhos.adicionar(info.identidade, info.origem, meuId(), 'seta', traco.id, [...traco.inicio, ...p], Date.now());
        } else {
            traco.pendentes.push(...p);
            desenhos.adicionar(info.identidade, info.origem, meuId(), 'livre', traco.id, [...p], Date.now());
        }
        iniciarLoopDesenho();
    });
    const terminar = () => { if (traco) soltarPedaco(true); };
    cv.addEventListener('pointerup', terminar);
    cv.addEventListener('pointercancel', terminar);
    cv.addEventListener('click', (e) => e.stopPropagation());
}

// Mensagens que chegam pela chamada (desenho, cinema, espectadores, ofertas de arquivo) são todas curtas.
// Lê no máximo 8 mil letras: alguém mal-intencionado na sala não consegue mandar um texto gigante
// pra travar o app de todo mundo (antes o app lia tudo antes de conferir o tamanho).
async function lerTextoCurto(reader, max = 8000) {
    let texto = '';
    for await (const pedaco of reader) {
        texto += pedaco;
        if (texto.length > max) throw new Error('mensagem grande demais');
    }
    return texto;
}

function registrarDesenhoNaSala(sala) {
    sala.registerTextStreamHandler(window.Desenho.TOPICO, async (reader, quem) => {
        if (sala !== roomVoz) return;
        let m = null;
        try { m = window.Desenho.lerMensagem(await lerTextoCurto(reader)); } catch (e) { return; }
        if (!m || !roomVoz.remoteParticipants.has(quem.identity)) return; // só gente que está na sala
        if (m.modo === 'limpar') desenhos.limpar(m.alvo, m.origem, quem.identity);
        else desenhos.adicionar(m.alvo, m.origem, quem.identity, m.modo, m.id, m.pontos, Date.now());
        iniciarLoopDesenho();
    });
}

// ---------- Sala de cinema sincronizada ----------
// Cada um abre o MESMO arquivo no próprio PC; só mensagens curtas viajam (regras em cinema.js). Quem iniciou controla.
let cinema = null; // { id, papel:'dono'|'convidado', dono, oferta, url, ultimo:{pos,tocando,em}, prontos:Set, timer }
let conviteCinema = null; // { de, oferta }
const elCinema = (id) => document.getElementById(id);

function enviarCinema(tipo, campos, destino) {
    if (!vozConectada()) return;
    const opcoes = { topic: window.Cinema.TOPICO };
    if (destino) opcoes.destinationIdentities = Array.isArray(destino) ? destino : [destino];
    roomVoz.localParticipant.sendText(window.Cinema.criarMensagem(tipo, campos), opcoes).catch(() => {});
}
function atualizarBotaoCinema() { elCinema('btn-cinema-rodape').classList.toggle('ativo', !!cinema); if (typeof atualizarBotaoMais === 'function') atualizarBotaoMais(); }
function atualizarTempoCinema() {
    const v = elCinema('cinema-video');
    elCinema('cinema-tempo').textContent = `${window.Cinema.formatarTempo(v.currentTime)} / ${window.Cinema.formatarTempo(v.duration)}`;
    if (v.duration > 0 && document.activeElement !== elCinema('cinema-seek')) elCinema('cinema-seek').value = String(Math.round(v.currentTime / v.duration * 1000));
    elCinema('cinema-play').textContent = v.paused ? '▶' : '⏸';
}
function atualizarStatusCinema() {
    if (!cinema) return;
    if (cinema.papel === 'dono') {
        const total = roomVoz && roomVoz.remoteParticipants ? roomVoz.remoteParticipants.size : 0;
        elCinema('cinema-status').textContent = total ? `Prontos: ${cinema.prontos.size} de ${total}` : 'Ninguém mais na chamada';
    } else {
        elCinema('cinema-status').textContent = `Quem controla: ${nomeDeParticipante(cinema.dono)}`;
    }
}
function estadoDoDono() {
    const v = elCinema('cinema-video');
    enviarCinema('estado', { id: cinema.id, pos: v.currentTime, tocando: !v.paused && !v.ended });
}
function abrirSalaCinema() {
    if (!cinema) return;
    const dono = cinema.papel === 'dono';
    const sala = elCinema('cinema-sala');
    sala.classList.toggle('convidado', !dono);
    elCinema('cinema-titulo').textContent = '🎬 ' + cinema.oferta.nome;
    elCinema('cinema-fechar').textContent = dono ? 'Encerrar para todos' : 'Sair da sala';
    sala.style.display = 'flex';
    atualizarStatusCinema(); atualizarTempoCinema();
}
function carregarVideoLocal(arquivo) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(arquivo);
        const v = elCinema('cinema-video');
        const limpar = () => { v.onloadedmetadata = null; v.onerror = null; clearTimeout(t); };
        const t = setTimeout(() => { limpar(); URL.revokeObjectURL(url); reject(new Error('demorou demais para abrir o vídeo')); }, 15000);
        v.onloadedmetadata = () => { limpar(); resolve({ url, duracao: v.duration }); };
        v.onerror = () => { limpar(); URL.revokeObjectURL(url); reject(new Error('o app não consegue tocar este formato de vídeo (use mp4 com H.264, ou webm)')); };
        v.src = url;
    });
}
function ligarVideoCinema() {
    const v = elCinema('cinema-video');
    v.volume = Number(elCinema('cinema-volume').value) / 100;
    ['timeupdate', 'pause', 'play', 'seeked'].forEach((ev) => v.addEventListener(ev, atualizarTempoCinema));
    ['play', 'pause', 'seeked'].forEach((ev) => v.addEventListener(ev, () => { if (cinema && cinema.papel === 'dono') estadoDoDono(); }));
}
ligarVideoCinema();

async function iniciarCinema(arquivo) {
    const C = window.Cinema;
    if (!vozConectada()) return mostrarNotificacao('Entre num canal de voz primeiro.');
    if (cinema) { abrirSalaCinema(); return; }
    if (!C.extensaoOk(arquivo.name)) return mostrarNotificacao('Escolha um vídeo (mp4, webm, mkv, mov...).');
    try {
        const { url, duracao } = await carregarVideoLocal(arquivo);
        if (!vozConectada()) { URL.revokeObjectURL(url); return; }
        const oferta = { nome: arquivo.name, tamanho: arquivo.size, duracao: Math.round(duracao * 10) / 10 };
        cinema = { id: C.novoId(), papel: 'dono', dono: roomVoz.localParticipant.identity, oferta, url, ultimo: null, prontos: new Set(), timer: null };
        enviarCinema('oferta', { id: cinema.id, ...oferta });
        cinema.timer = setInterval(() => { if (cinema) { estadoDoDono(); atualizarStatusCinema(); } }, 2000);
        atualizarBotaoCinema(); abrirSalaCinema();
    } catch (err) { mostrarNotificacao('Não consegui abrir o vídeo: ' + err.message); }
}
async function entrarNoCinema(arquivo) {
    const C = window.Cinema;
    const convite = conviteCinema;
    if (!convite || cinema) return;
    try {
        const { url, duracao } = await carregarVideoLocal(arquivo);
        const r = C.arquivoCombina(convite.oferta, { nome: arquivo.name, tamanho: arquivo.size }, duracao);
        if (!r.ok) { URL.revokeObjectURL(url); elCinema('cinema-video').removeAttribute('src'); return mostrarNotificacao(r.motivo); }
        if (!vozConectada() || !roomVoz.remoteParticipants.has(convite.de)) { URL.revokeObjectURL(url); return mostrarNotificacao('A sessão de cinema já acabou.'); }
        cinema = { id: convite.oferta.id, papel: 'convidado', dono: convite.de, oferta: convite.oferta, url, ultimo: null, prontos: new Set(), timer: null };
        conviteCinema = null; elCinema('cinema-convite').style.display = 'none';
        enviarCinema('pronto', { id: cinema.id }, convite.de);
        atualizarBotaoCinema(); abrirSalaCinema();
        if (r.nomeDiferente) mostrarNotificacao('O nome do arquivo é diferente, mas o tamanho e a duração batem. Tudo certo!', 'info');
    } catch (err) { mostrarNotificacao('Não consegui abrir o vídeo: ' + err.message); }
}
function aplicarEstadoCinema(est) {
    const v = elCinema('cinema-video');
    const desde = Date.now() - est.em;
    const a = window.Cinema.ajuste({ pos: v.currentTime, tocando: !v.paused }, { pos: est.pos, tocando: est.tocando }, desde);
    if (a.seek !== null) v.currentTime = Math.min(Math.max(0, a.seek), v.duration || a.seek);
    if (v.playbackRate !== a.taxa) v.playbackRate = a.taxa;
    if (a.tocando && v.paused) v.play().catch(() => {});
    if (!a.tocando && !v.paused) v.pause();
}
function encerrarCinemaLocal() {
    if (cinema) {
        if (cinema.timer) clearInterval(cinema.timer);
        try { URL.revokeObjectURL(cinema.url); } catch (e) { /* ok */ }
    }
    cinema = null; conviteCinema = null;
    const v = elCinema('cinema-video');
    try { v.pause(); } catch (e) { /* ok */ }
    v.removeAttribute('src'); v.playbackRate = 1; try { v.load(); } catch (e) { /* ok */ }
    elCinema('cinema-sala').style.display = 'none';
    elCinema('cinema-convite').style.display = 'none';
    atualizarBotaoCinema();
}
function registrarCinemaNaSala(sala) {
    sala.registerTextStreamHandler(window.Cinema.TOPICO, async (reader, quem) => {
        if (sala !== roomVoz) return;
        let m = null;
        try { m = window.Cinema.lerMensagem(await lerTextoCurto(reader)); } catch (e) { return; }
        if (!m || !roomVoz.remoteParticipants.has(quem.identity)) return; // só gente que está na sala
        if (m.t === 'oferta') {
            if (cinema || conviteCinema) return; // já está numa sessão ou com um convite aberto
            conviteCinema = { de: quem.identity, oferta: m };
            elCinema('cinema-convite-texto').textContent = `🎬 ${nomeDeParticipante(quem.identity)} quer assistir "${m.nome}" (${formatarTamanhoArquivo(m.tamanho)}, ${window.Cinema.formatarTempo(m.duracao)}) com você. Você precisa ter o mesmo arquivo no seu computador.`;
            elCinema('cinema-convite').style.display = 'block';
            tocarSomApp('mensagem');
        } else if (!cinema || m.id !== cinema.id) {
            return;
        } else if (m.t === 'pronto' && cinema.papel === 'dono') {
            cinema.prontos.add(quem.identity); atualizarStatusCinema();
            estadoDoDono(); // quem acabou de entrar já se alinha
        } else if (m.t === 'estado' && cinema.papel === 'convidado' && quem.identity === cinema.dono) {
            cinema.ultimo = { pos: m.pos, tocando: m.tocando, em: Date.now() };
            aplicarEstadoCinema(cinema.ultimo);
        } else if (m.t === 'fim' && cinema.papel === 'convidado' && quem.identity === cinema.dono) {
            encerrarCinemaLocal();
            mostrarNotificacao('A sessão de cinema foi encerrada.', 'info');
        }
    });
}
function aoEntrarParticipanteCinema(p) {
    // Quem entra na chamada depois do começo também recebe o convite.
    if (cinema && cinema.papel === 'dono' && p && p.identity) enviarCinema('oferta', { id: cinema.id, ...cinema.oferta }, p.identity);
}
function aoSairParticipanteCinema(identidade) {
    if (!identidade) return;
    if (cinema) {
        if (cinema.papel === 'convidado' && cinema.dono === identidade) { encerrarCinemaLocal(); mostrarNotificacao('Quem controlava o cinema saiu da chamada. A sessão acabou.', 'info'); }
        else if (cinema.papel === 'dono') { cinema.prontos.delete(identidade); atualizarStatusCinema(); }
    } else if (conviteCinema && conviteCinema.de === identidade) { conviteCinema = null; elCinema('cinema-convite').style.display = 'none'; }
}
function formatarTamanhoArquivo(bytes) { return window.Arquivos.formatarTamanho(bytes); }

elCinema('btn-cinema-rodape').addEventListener('click', () => {
    if (cinema) return abrirSalaCinema();
    if (!vozConectada()) return mostrarNotificacao('Entre num canal de voz primeiro.');
    elCinema('entrada-cinema').click();
});
elCinema('entrada-cinema').addEventListener('change', (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) iniciarCinema(f); });
elCinema('cinema-convite-ok').addEventListener('click', () => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'video/*,.mkv,.mp4,.webm,.m4v,.mov,.ogv'; i.addEventListener('change', () => { const f = i.files && i.files[0]; if (f) entrarNoCinema(f); }); i.click(); });
elCinema('cinema-convite-nao').addEventListener('click', () => { conviteCinema = null; elCinema('cinema-convite').style.display = 'none'; });
elCinema('cinema-minimizar').addEventListener('click', () => { elCinema('cinema-sala').style.display = 'none'; });
elCinema('cinema-fechar').addEventListener('click', () => {
    if (!cinema) return encerrarCinemaLocal();
    if (cinema.papel === 'dono') enviarCinema('fim', { id: cinema.id });
    encerrarCinemaLocal();
});
elCinema('cinema-play').addEventListener('click', () => {
    if (!cinema || cinema.papel !== 'dono') return;
    const v = elCinema('cinema-video');
    if (v.paused) v.play().catch(() => {}); else v.pause();
});
elCinema('cinema-seek').addEventListener('input', () => {
    if (!cinema || cinema.papel !== 'dono') return;
    const v = elCinema('cinema-video');
    if (v.duration > 0) v.currentTime = Number(elCinema('cinema-seek').value) / 1000 * v.duration;
});
elCinema('cinema-volume').addEventListener('input', () => { elCinema('cinema-video').volume = Number(elCinema('cinema-volume').value) / 100; });
elCinema('cinema-tela-cheia').addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else elCinema('cinema-sala').requestFullscreen().catch(() => {});
});
elCinema('cinema-sala').addEventListener('keydown', (e) => { if (e.key === 'Escape' && !document.fullscreenElement) elCinema('cinema-sala').style.display = 'none'; });

// ---------- Quem está vendo a minha transmissão ----------
// Quem assiste manda uma mensagem curta a quem transmite; o selo verde mostra os nomes (regras em espectadores.js).
const espectadores = window.Espectadores.criarRegistro();
function avisarQueEstouVendo(acao, identidadeDoQueTransmite, origem) {
    if (!vozConectada() || !identidadeDoQueTransmite) return;
    roomVoz.localParticipant.sendText(window.Espectadores.criarMensagem(acao, origem), { topic: window.Espectadores.TOPICO, destinationIdentities: [identidadeDoQueTransmite] }).catch(() => {});
}
function atualizarChipEspectadores() {
    const chip = document.getElementById('chip-espectadores');
    if (!chip) return;
    const nomes = espectadores.nomes();
    chip.style.display = nomes.length ? 'inline-flex' : 'none';
    chip.textContent = nomes.length ? `👁 ${nomes.length} vendo` : '';
    chip.title = nomes.length ? 'Vendo a sua transmissão: ' + nomes.join(', ') : '';
}
function tirarEspectador(identidade) { if (identidade) { espectadores.removerPessoa(identidade); atualizarChipEspectadores(); } }
function registrarEspectadoresNaSala(sala) {
    sala.registerTextStreamHandler(window.Espectadores.TOPICO, async (reader, quem) => {
        if (sala !== roomVoz) return;
        let m = null;
        try { m = window.Espectadores.lerMensagem(await lerTextoCurto(reader)); } catch (e) { return; }
        if (!m || !roomVoz.remoteParticipants.has(quem.identity)) return; // só gente que está na sala
        if (m.acao === 'entrou') espectadores.entrou(quem.identity, nomeDeParticipante(quem.identity), m.origem);
        else espectadores.saiu(quem.identity, m.origem);
        atualizarChipEspectadores();
    });
}

// ---------- Arquivos pela chamada ----------
// Quem envia manda uma OFERTA; cada pessoa aceita ou recusa; só então o arquivo vai, e só pra quem aceitou.
// As regras (limite, nome seguro, formato das mensagens) ficam em arquivos.js.
const enviosArquivos = new Map();      // id -> { arquivo, resolvidos:Set, aceitantes:[], recusaram:[], card }
const ofertasArquivos = new Map();     // id -> { de, oferta, card, timer }
const arquivosEsperados = new Map();   // "identidade|nomeOriginal" -> id (só recebe o que a pessoa aceitou)
const urlsArquivos = new Set();

function nomeDeParticipante(identidade) {
    const p = roomVoz && roomVoz.remoteParticipants && roomVoz.remoteParticipants.get(identidade);
    return (p && p.name) || identidade || 'Alguém';
}
// Cartão na tela. Todo texto entra por textContent (nome de arquivo e de pessoa vêm de fora).
function criarCartaoArquivo(titulo) {
    const raiz = document.createElement('div'); raiz.className = 'cartao-arquivo';
    const t = document.createElement('div'); t.className = 'ca-titulo'; t.textContent = titulo;
    const info = document.createElement('div'); info.className = 'ca-info';
    const aviso = document.createElement('div'); aviso.className = 'ca-aviso'; aviso.style.display = 'none';
    const barra = document.createElement('div'); barra.className = 'ca-barra'; const preench = document.createElement('div'); barra.appendChild(preench);
    const botoes = document.createElement('div'); botoes.className = 'ca-botoes';
    raiz.append(t, info, aviso, barra, botoes);
    document.getElementById('painel-arquivos').appendChild(raiz);
    return {
        raiz,
        info(texto) { info.textContent = texto; },
        aviso(texto) { aviso.textContent = texto; aviso.style.display = texto ? '' : 'none'; },
        progresso(frac) { barra.style.display = frac == null ? 'none' : 'block'; if (frac != null) preench.style.width = Math.round(Math.max(0, Math.min(1, frac)) * 100) + '%'; },
        botoes(lista) { botoes.replaceChildren(...lista.map(([rotulo, acao]) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = rotulo; b.addEventListener('click', acao); return b; })); },
        remover() { raiz.remove(); }
    };
}
function fecharCartaoDepois(card, ms) { setTimeout(() => card.remover(), ms); }

async function oferecerArquivos(lista) {
    if (!vozConectada()) { mostrarNotificacao('Entre num canal de voz para enviar arquivos.'); return; }
    if (!roomVoz.remoteParticipants.size) { mostrarNotificacao('Não tem mais ninguém na chamada para receber.'); return; }
    for (const arquivo of Array.from(lista)) {
        const problema = window.Arquivos.problemaNoEnvio(arquivo);
        if (problema) { mostrarNotificacao(window.Arquivos.nomeSeguro(arquivo && arquivo.name) + ': ' + problema); continue; }
        const id = window.Arquivos.novoId();
        const nome = window.Arquivos.nomeSeguro(arquivo.name);
        const card = criarCartaoArquivo('📤 ' + nome);
        card.info(window.Arquivos.formatarTamanho(arquivo.size) + ' — esperando alguém aceitar…');
        const envio = { arquivo, resolvidos: new Set(), aceitantes: [], recusaram: [], enviados: [], falhas: [], andamento: '', card };
        enviosArquivos.set(id, envio);
        card.botoes([['Cancelar', () => { enviosArquivos.delete(id); card.remover(); }]]);
        try {
            await roomVoz.localParticipant.sendText(window.Arquivos.criarOferta({ id, nome: arquivo.name, tamanho: arquivo.size, tipo: arquivo.type }), { topic: window.Arquivos.TOPICOS.oferta });
        } catch (err) { enviosArquivos.delete(id); card.remover(); mostrarNotificacao('Não consegui enviar a oferta: ' + err.message); continue; }
        setTimeout(() => { // ninguém respondeu em 2 minutos
            const e = enviosArquivos.get(id);
            if (e && !e.aceitantes.length) { enviosArquivos.delete(id); card.info('Ninguém aceitou.'); card.botoes([]); fecharCartaoDepois(card, 4000); }
        }, 120000);
    }
}

// Resumo do envio no cartão: o que está indo, o que já foi, quem recusou e o que falhou.
function atualizarCartaoEnvio(envio) {
    const partes = [];
    if (envio.andamento) partes.push(envio.andamento);
    if (envio.enviados.length) partes.push('Enviado para: ' + envio.enviados.join(', '));
    if (envio.recusaram.length) partes.push('Recusado por: ' + envio.recusaram.join(', '));
    if (envio.falhas.length) partes.push('Falhou para: ' + envio.falhas.join(', '));
    envio.card.info(partes.join(' · '));
}

// Alguém respondeu a uma oferta minha: se aceitou, mando o arquivo só pra essa pessoa.
async function aoReceberRespostaArquivo(reader, quem) {
    let r = null;
    try { r = window.Arquivos.lerResposta(await lerTextoCurto(reader)); } catch (e) { return; }
    const envio = r && enviosArquivos.get(r.id);
    if (!envio || envio.resolvidos.has(quem.identity)) return;
    envio.resolvidos.add(quem.identity);
    const nome = nomeDeParticipante(quem.identity);
    if (!r.aceito) { envio.recusaram.push(nome); atualizarCartaoEnvio(envio); return; }
    envio.aceitantes.push(nome);
    const card = envio.card;
    card.botoes([]);
    card.progresso(0);
    envio.andamento = 'Enviando para ' + nome + '…'; atualizarCartaoEnvio(envio);
    try {
        await roomVoz.localParticipant.sendFile(envio.arquivo, {
            topic: window.Arquivos.TOPICOS.arquivo, mimeType: envio.arquivo.type || 'application/octet-stream',
            destinationIdentities: [quem.identity], onProgress: (p) => { card.progresso(p); envio.andamento = 'Enviando para ' + nome + '… ' + Math.round(p * 100) + '%'; atualizarCartaoEnvio(envio); }
        });
        envio.enviados.push(nome); envio.andamento = '';
        card.progresso(1); atualizarCartaoEnvio(envio);
        fecharCartaoDepois(card, 8000);
    } catch (err) { envio.falhas.push(nome); envio.andamento = ''; card.progresso(null); atualizarCartaoEnvio(envio); mostrarNotificacao('Falhou o envio para ' + nome + ': ' + err.message); }
}

// Alguém me ofereceu um arquivo.
async function aoReceberOfertaArquivo(reader, quem) {
    let oferta = null;
    try { oferta = window.Arquivos.lerOferta(await lerTextoCurto(reader)); } catch (e) { return; }
    if (!oferta || !vozConectada() || quem.identity === roomVoz.localParticipant.identity) return;
    const responder = (aceito) => roomVoz.localParticipant.sendText(window.Arquivos.criarResposta(oferta.id, aceito), { topic: window.Arquivos.TOPICOS.resposta, destinationIdentities: [quem.identity] }).catch(() => {});
    if (ofertasArquivos.has(oferta.id) || ofertasArquivos.size >= window.Arquivos.MAX_OFERTAS_PENDENTES) { responder(false); return; }
    const de = nomeDeParticipante(quem.identity);
    const card = criarCartaoArquivo('📥 ' + oferta.nome);
    card.info(de + ' quer te enviar este arquivo (' + window.Arquivos.formatarTamanho(oferta.tamanho) + ').');
    if (window.Arquivos.extensaoPerigosa(oferta.nome)) card.aviso('⚠️ Este tipo de arquivo roda programas. Só aceite se você confia em ' + de + '.');
    const item = { de: quem.identity, oferta, card, timer: null };
    ofertasArquivos.set(oferta.id, item);
    const encerrar = () => { clearTimeout(item.timer); ofertasArquivos.delete(oferta.id); arquivosEsperados.delete(quem.identity + '|' + oferta.nomeOriginal); };
    const recusar = () => { responder(false); encerrar(); card.remover(); };
    item.timer = setTimeout(() => { if (ofertasArquivos.has(oferta.id) && !item.aceita) recusar(); }, 120000);
    card.botoes([['Aceitar', () => {
        item.aceita = true;
        arquivosEsperados.set(quem.identity + '|' + oferta.nomeOriginal, oferta.id);
        card.botoes([['Cancelar', () => { recusar(); }]]);
        card.info('Esperando o arquivo de ' + de + '…');
        responder(true);
    }], ['Recusar', recusar]]);
    tocarSomApp('mensagem');
    avisarFlutuante(de + ' quer te enviar um arquivo');
}

// Chegou o arquivo em si. Só é aceito se a pessoa tiver clicado em "Aceitar" para esse arquivo.
async function aoReceberArquivo(reader, quem) {
    const chave = quem.identity + '|' + reader.info.name;
    const id = arquivosEsperados.get(chave);
    const item = id && ofertasArquivos.get(id);
    if (!item) { reader.readAll({ signal: AbortSignal.abort() }).catch(() => {}); return; }
    arquivosEsperados.delete(chave);
    clearTimeout(item.timer);
    const { oferta, card } = item;
    const pedacos = []; let total = 0;
    try {
        card.progresso(0);
        for await (const pedaco of reader) {
            total += pedaco.length;
            if (total > oferta.tamanho) throw new Error('o arquivo é maior do que foi combinado');
            pedacos.push(pedaco);
            const p = oferta.tamanho ? total / oferta.tamanho : 1;
            card.progresso(p); card.info('Recebendo… ' + Math.round(p * 100) + '%');
        }
        if (total !== oferta.tamanho) throw new Error('o arquivo chegou incompleto');
    } catch (err) {
        ofertasArquivos.delete(oferta.id);
        card.progresso(null); card.info('Falhou o recebimento: ' + err.message); card.botoes([['Fechar', () => card.remover()]]);
        return;
    }
    const url = URL.createObjectURL(new Blob(pedacos, { type: 'application/octet-stream' }));
    urlsArquivos.add(url);
    card.progresso(1);
    card.info('Pronto: ' + window.Arquivos.formatarTamanho(total) + '. Nada foi aberto — clique em Salvar para escolher onde guardar.');
    const fechar = () => { URL.revokeObjectURL(url); urlsArquivos.delete(url); ofertasArquivos.delete(oferta.id); card.remover(); };
    card.botoes([['💾 Salvar', () => {
        const a = document.createElement('a'); a.href = url; a.download = oferta.nome; document.body.appendChild(a); a.click(); a.remove();
    }], ['Fechar', fechar]]);
}

function registrarArquivosNaSala(sala) {
    const T = window.Arquivos.TOPICOS;
    sala.registerTextStreamHandler(T.oferta, (r, q) => (sala === roomVoz ? aoReceberOfertaArquivo(r, q) : undefined));
    sala.registerTextStreamHandler(T.resposta, (r, q) => (sala === roomVoz ? aoReceberRespostaArquivo(r, q) : undefined));
    sala.registerByteStreamHandler(T.arquivo, (r, q) => (sala === roomVoz ? aoReceberArquivo(r, q) : undefined));
}
function limparArquivosDaChamada() {
    ofertasArquivos.forEach((o) => clearTimeout(o.timer));
    enviosArquivos.clear(); ofertasArquivos.clear(); arquivosEsperados.clear();
    urlsArquivos.forEach((u) => URL.revokeObjectURL(u)); urlsArquivos.clear();
    document.getElementById('painel-arquivos').replaceChildren();
}
// Quem ofereceu saiu da chamada: tira o cartão que não vai mais funcionar.
function aoSairParticipanteArquivos(identidade) {
    ofertasArquivos.forEach((o, id) => { if (o.de === identidade && !o.aceita) { clearTimeout(o.timer); ofertasArquivos.delete(id); o.card.remover(); } });
}

document.getElementById('btn-arquivo-rodape').addEventListener('click', () => document.getElementById('entrada-arquivo').click());

// ---------- "➕ Mais" na barra da chamada ----------
// Soundboard, sala de cinema e enviar arquivo ficam num menu: a barra mostra só o que se usa toda hora
// (câmera, tela, som, membros). Os botões antigos continuam existindo (escondidos): o menu só aperta eles.
function atualizarBotaoMais() {
    const b = document.getElementById('btn-mais-rodape');
    if (!b) return;
    const sbAberto = document.getElementById('painel-soundboard').style.display === 'flex';
    b.classList.toggle('ativo', Boolean(cinema) || sbAberto);
}
// O soundboard pode ser fechado por outros caminhos (✕ dele, sair da chamada): o "➕" acompanha.
new MutationObserver(atualizarBotaoMais).observe(document.getElementById('painel-soundboard'), { attributes: true, attributeFilter: ['style'] });
document.getElementById('btn-mais-rodape').addEventListener('click', (e) => {
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    const sbAberto = document.getElementById('painel-soundboard').style.display === 'flex';
    abrirMenu(r.left, r.top, () => ({
        cabecalho: 'Mais na chamada',
        itens: [
            { id: 'soundboard', rotulo: sbAberto ? '🔈 Fechar o soundboard' : '🔈 Soundboard', dica: 'Tocar sons pra todo mundo da chamada', acao: () => { document.getElementById('btn-soundboard-rodape').click(); atualizarBotaoMais(); } },
            ...(ehCelular() ? [] : [{ id: 'cinema', rotulo: cinema ? '🎬 Sala de cinema (aberta)' : '🎬 Sala de cinema', dica: 'Assistir um vídeo junto, em sincronia', acao: () => { document.getElementById('btn-cinema-rodape').click(); atualizarBotaoMais(); } }]),
            { id: 'arquivo', rotulo: '📎 Enviar arquivo', dica: 'Pra quem está na chamada (ou arraste o arquivo pra janela)', acao: () => document.getElementById('btn-arquivo-rodape').click() },
        ]
    }));
});
document.getElementById('entrada-arquivo').addEventListener('change', (e) => { const l = Array.from(e.target.files || []); e.target.value = ''; if (l.length) oferecerArquivos(l); });
// Arrastar arquivo para a janela: sempre impede o Electron de abrir o arquivo no lugar do app.
// Arrastar um LINK (do navegador, de outro monitor ou do próprio app) não é mandar arquivo: no Windows,
// o Chrome/Edge entregam o link como um "arquivo de atalho" (.url), e uma imagem de página também vem
// como arquivo. Antes isso já saía oferecido pra todo mundo da chamada. Agora:
//   - arrasto que começou dentro do próprio Estrivisor é ignorado;
//   - atalhos de link (.url etc.) e itens vazios não contam como arquivo;
//   - o que sobrar (arquivo de verdade) só vai depois de você confirmar no cartão.
const temArquivoNoArrasto = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
const ehArrastoDeLink = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('text/uri-list');
let arrastoDeDentro = false;
document.addEventListener('dragstart', () => { arrastoDeDentro = true; }, true);
document.addEventListener('dragend', () => { arrastoDeDentro = false; }, true);
function arquivosReaisDoArrasto(dt) {
    if (!dt) return [];
    return Array.from(dt.files || []).filter((f) => f && f.size > 0 && !/\.(url|website|webloc|lnk|desktop|inetloc)$/i.test(f.name || ''));
}
function linkDoArrasto(dt) {
    if (!dt) return '';
    const bruto = (dt.getData('text/uri-list') || dt.getData('text/plain') || '').split(/\r?\n/).find((l) => l && !l.startsWith('#')) || '';
    return /^https?:\/\/\S+$/i.test(bruto.trim()) ? bruto.trim().slice(0, 2000) : '';
}
function confirmarEnvioArrastado(lista) {
    const nomes = lista.map((f) => window.Arquivos.nomeSeguro(f.name));
    const total = lista.reduce((t, f) => t + (f.size || 0), 0);
    const card = criarCartaoArquivo('📤 Enviar ' + (lista.length === 1 ? nomes[0] : lista.length + ' arquivos') + ' pra quem está na chamada?');
    card.info(window.Arquivos.formatarTamanho(total) + ' — ninguém recebe nada até você clicar em Enviar.');
    let respondeu = false;
    card.botoes([
        ['Enviar', () => { respondeu = true; card.remover(); oferecerArquivos(lista); }],
        ['Cancelar', () => { respondeu = true; card.remover(); }]
    ]);
    setTimeout(() => { if (!respondeu) card.remover(); }, 30000); // esqueceu: some sozinho, sem enviar
}
// O aviso "Solte o arquivo…" (e a borda tracejada do chat) não pode ficar preso na tela.
// Antes ele só saía num "drop" que chegasse até aqui ou ao sair da janela: soltar em cima do chat
// (que segura o evento), cancelar com Esc ou soltar fora deixava o aviso cobrindo o app.
// Agora sai em qualquer fim de arrasto e, por garantia, sozinho: enquanto há arrasto em cima da janela,
// o navegador manda "dragover" o tempo todo (mesmo com o mouse parado); parou de mandar = acabou.
let ultimoDragover = 0, vigiaArrasto = null;
function limparMarcasDeArrasto() {
    document.body.classList.remove('arrastando-arquivo');
    document.querySelectorAll('.arrastando-imagem').forEach((el) => el.classList.remove('arrastando-imagem'));
    clearInterval(vigiaArrasto); vigiaArrasto = null;
}
function marcarArrastoAtivo() {
    ultimoDragover = Date.now();
    if (!vigiaArrasto) vigiaArrasto = setInterval(() => { if (Date.now() - ultimoDragover > 500) limparMarcasDeArrasto(); }, 250);
}
window.addEventListener('drop', limparMarcasDeArrasto, true);    // antes de qualquer parte do app segurar o evento
window.addEventListener('dragend', limparMarcasDeArrasto, true);
window.addEventListener('blur', limparMarcasDeArrasto);
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') limparMarcasDeArrasto(); }, true);
window.addEventListener('pointerdown', limparMarcasDeArrasto, true); // durante um arrasto não há clique: clicou = não tem arrasto
window.addEventListener('dragover', (e) => { if (temArquivoNoArrasto(e)) marcarArrastoAtivo(); }, true);
document.addEventListener('dragover', (e) => {
    if (!temArquivoNoArrasto(e)) return;
    e.preventDefault();
    if (vozConectada() && !arrastoDeDentro && !ehArrastoDeLink(e)) document.body.classList.add('arrastando-arquivo');
});
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) limparMarcasDeArrasto(); });
document.addEventListener('drop', (e) => {
    if (!temArquivoNoArrasto(e)) return;
    e.preventDefault(); limparMarcasDeArrasto();
    if (arrastoDeDentro) { arrastoDeDentro = false; return; } // algo arrastado de dentro do próprio app
    const lista = arquivosReaisDoArrasto(e.dataTransfer);
    if (!lista.length) return; // era só um link (atalho) ou nada
    if (!vozConectada()) { mostrarNotificacao('Entre num canal de voz para enviar arquivos.'); return; }
    confirmarEnvioArrastado(lista);
});

// ---------- Natal e Ano Novo ----------
// Um recado (modulos/fimdeano.js) para quem abrir o app nesses dias, uma vez em cada data. Vale também para quem deixa o app
// na bandeja e volta para ele. Espera a pessoa estar com o app na frente, fora de call, sem outra janela aberta e sem nada escrito.
const CHAVE_RECADO_VISTO = 'estrivisor_recado_visto';
let recadoPendente = false; let relogioRecado = null; let tirarRecado = null; let saiuDoAppEm = 0;
function recadoDeHoje() {
    const f = window.FimDeAno.dataDe(new Date());
    let vistos = []; try { vistos = JSON.parse(localStorage.getItem(CHAVE_RECADO_VISTO) || '[]'); } catch (e) {}
    return f && !(Array.isArray(vistos) && vistos.includes(f.id)) ? f : null;
}
function procurarRecado() {
    if (tirarRecado || !recadoDeHoje()) return;
    recadoPendente = true;
    if (!relogioRecado) relogioRecado = setInterval(tentarRecado, 1000);
}
function pararDeProcurarRecado() { recadoPendente = false; clearInterval(relogioRecado); relogioRecado = null; }
function tentarRecado() {
    const f = recadoDeHoje(); // confere de novo: pode ter passado da meia-noite enquanto esperava
    if (!f) return pararDeProcurarRecado();
    if (aberturaNaTela || !identidadeUsuarioAtual || document.hidden || !(ehCelular() || document.hasFocus())) return;
    if (roomVoz || conectandoVoz) return;
    const outra = [...document.querySelectorAll('.tela-login, .tela-config, .janela-ligacao, .lightbox-imagem, .cinema-sala, .susto-no-app')].some((t) => getComputedStyle(t).display !== 'none');
    const campo = document.activeElement;
    if (outra || (campo && /^(INPUT|TEXTAREA)$/.test(campo.tagName) && campo.value)) return;
    pararDeProcurarRecado();
    mostrarRecado(f);
}
function mostrarRecado(f) {
    const $ = (id) => document.getElementById(id);
    tirarRecado = window.FimDeAno.montar({ cartao: $('fimdeano-cartao'), cena: $('cena-fimdeano'), titulo: $('fimdeano-titulo'), texto: $('fimdeano-texto') }, f, obterNomeUsuario());
    $('tela-fimdeano').style.display = 'flex'; $('tela-fimdeano').focus({ preventScroll: true });
    try { localStorage.setItem(CHAVE_RECADO_VISTO, JSON.stringify([f.id])); } catch (e) {}
}
function fecharRecado() {
    if (!tirarRecado) return;
    document.getElementById('tela-fimdeano').style.display = 'none';
    tirarRecado(); tirarRecado = null; // sem o desenho, as animações param
}
document.getElementById('fimdeano-fechar').addEventListener('click', fecharRecado);
document.getElementById('tela-fimdeano').addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); fecharRecado(); }
    else if (e.key === 'Tab') { e.preventDefault(); document.getElementById('fimdeano-fechar').focus(); } // só tem um botão: o foco não sai daqui
});
const saiuDoApp = () => { saiuDoAppEm = Date.now(); };
const voltouAoApp = () => { if (saiuDoAppEm && Date.now() - saiuDoAppEm > 60000) procurarRecado(); saiuDoAppEm = 0; };
window.addEventListener('blur', saiuDoApp); window.addEventListener('focus', voltouAoApp);
document.addEventListener('visibilitychange', () => { if (document.hidden) saiuDoApp(); else voltouAoApp(); });
procurarRecado();

// ---------- O que há de novo ----------
// Aparece uma vez depois de cada atualização. Os textos ficam em novidades.js (só texto, sempre via textContent).
const CHAVE_NOVIDADE_VISTA = 'estrivisor_novidade_vista';
let versaoDoApp = '';
function renderizarNovidades(lista) {
    const corpo = document.getElementById('novidades-corpo');
    corpo.replaceChildren();
    const el = (tag, classe, texto) => { const e = document.createElement(tag); if (classe) e.className = classe; if (texto != null) e.textContent = texto; return e; };
    // Resumido: só as primeiras novidades da versão mais nova aparecem; o resto fica atrás de "Ver tudo".
    const VISIVEIS = 4;
    let escondidas = 0;
    lista.forEach((n, iv) => {
        const extraVersao = iv > 0;
        const cab = [el('div', 'nov-versao', 'VERSÃO ' + n.versao), el('div', 'nov-resumo', n.titulo)];
        cab.forEach((c) => { if (extraVersao) c.classList.add('novidades-extra'); corpo.appendChild(c); });
        n.itens.forEach((it, ii) => {
            const linha = el('div', 'nov-item');
            const txt = el('div');
            txt.append(el('b', '', it.t), el('div', 'nov-desc', it.d));
            if (it.c) txt.append(el('div', 'nov-como', '📍 ' + it.c));
            linha.append(el('div', 'nov-icone', it.i), txt);
            if (extraVersao || ii >= VISIVEIS) { linha.classList.add('novidades-extra'); escondidas++; }
            corpo.appendChild(linha);
        });
    });
    corpo.classList.toggle('resumido', escondidas > 0);
    if (escondidas > 0) {
        const botao = el('button', 'novidades-ver-tudo', `Ver tudo (mais ${escondidas} novidade${escondidas > 1 ? 's' : ''})`);
        botao.type = 'button';
        botao.addEventListener('click', () => { corpo.classList.remove('resumido'); botao.remove(); });
        corpo.appendChild(botao);
    }
}
function abrirNovidades(lista) {
    if (!lista || !lista.length) return;
    renderizarNovidades(lista);
    document.getElementById('tela-novidades').style.display = 'flex';
}
function fecharNovidades() {
    document.getElementById('tela-novidades').style.display = 'none';
    if (versaoDoApp) { try { localStorage.setItem(CHAVE_NOVIDADE_VISTA, versaoDoApp); } catch (e) {} }
}
document.getElementById('novidades-fechar').addEventListener('click', fecharNovidades);
document.getElementById('tela-novidades').addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharNovidades(); });
document.getElementById('cfg-ver-novidades').addEventListener('click', () => {
    window.electronAPI.versaoApp().then((v) => {
        const todas = window.Novidades.NOVIDADES.filter((n) => window.Novidades.compararVersoes(n.versao, v) <= 0).slice(0, 3);
        abrirNovidades(todas.length ? todas : window.Novidades.NOVIDADES.slice(0, 1));
    }).catch(() => abrirNovidades(window.Novidades.NOVIDADES.slice(0, 1)));
});
// Depois de entrar (sem nenhuma tela de login/termos aberta), mostra o que mudou desde a última vez.
(async function mostrarNovidadesAposAtualizar() {
    try { versaoDoApp = await window.electronAPI.versaoApp(); } catch (e) { return; }
    if (!versaoDoApp) return;
    let vista = null;
    try { vista = localStorage.getItem(CHAVE_NOVIDADE_VISTA); } catch (e) {}
    const lista = window.Novidades.novidadesParaMostrar(vista, versaoDoApp);
    if (!lista.length) { if (vista !== versaoDoApp) { try { localStorage.setItem(CHAVE_NOVIDADE_VISTA, versaoDoApp); } catch (e) {} } return; }
    let tentativas = 0;
    const espera = setInterval(() => {
        const telaAberta = Array.from(document.querySelectorAll('.tela-login')).some((t) => t.id !== 'tela-novidades' && getComputedStyle(t).display !== 'none');
        if (aberturaNaTela || recadoPendente) return; // ainda conectando, ou o recado de Natal/Ano Novo vem primeiro
        if (++tentativas > 120) return clearInterval(espera); // desiste depois de ~4 min
        if (telaAberta || (!servidorAtual.id && tentativas < 10)) return; // quem não tem servidor espera ~20 s e vê assim mesmo
        clearInterval(espera);
        abrirNovidades(lista);
    }, 2000);
})();

// ---------- Preferências de áudio (guardadas só neste PC) ----------
// ---------- Efeitos de voz criados pela pessoa ----------
// Guardados só neste PC: { id, nome, perfil }. "perfil" são números (tom, timbre, robô, eco...), conferidos por Ruido.perfilDeVoz.
// Efeitos antigos (criados a partir de uma gravação, só tom + timbre) continuam valendo e podem ser editados.
const CHAVE_VOZES_CRIADAS = 'estrivisor_vozes_criadas';
const MAX_VOZES_CRIADAS = 12;
function vozesCriadas() {
    let lista = [];
    try { lista = JSON.parse(localStorage.getItem(CHAVE_VOZES_CRIADAS) || '[]'); } catch (e) { lista = []; }
    if (!Array.isArray(lista)) return [];
    return lista.filter((v) => v && /^voz:[a-z0-9]{6,12}$/.test(v.id) && typeof v.nome === 'string')
        .map((v) => ({ id: v.id, nome: v.nome.slice(0, 24), perfil: window.Ruido.perfilDeVoz(v.perfil), painel: painelValido(v.painel) })).filter((v) => v.perfil).slice(0, MAX_VOZES_CRIADAS);
}
// Só a posição dos botões do editor (não muda o som): números dentro dos limites e nomes de pedais conhecidos.
function painelValido(p) {
    if (!p || typeof p !== 'object') return null;
    const AJ = window.Ruido.AJUSTES_EFEITO, valores = {};
    if (p.valores && typeof p.valores === 'object') for (const [k, [min, max]] of Object.entries(AJ)) { const n = Number(p.valores[k]); if (Number.isFinite(n)) valores[k] = Math.min(max, Math.max(min, n)); }
    const ids = ['tom', 'eq', 'filtros', 'robo', 'dist', 'vib', 'trem', 'eco', 'amb'];
    const desligados = Array.isArray(p.desligados) ? p.desligados.filter((d) => ids.includes(d)) : [];
    return { valores, desligados };
}
function salvarVozesCriadas(lista) { try { localStorage.setItem(CHAVE_VOZES_CRIADAS, JSON.stringify(lista)); } catch (e) { mostrarNotificacao('Não consegui guardar o efeito neste computador.'); } }
function vozCriadaPorId(id) { return typeof id === 'string' && id.startsWith('voz:') ? (vozesCriadas().find((v) => v.id === id) || null) : null; }
let efeitoEmEdicao = null; // rascunho do editor: só o teste do microfone usa (nunca vai pra chamada)
function nomeDoEfeito(id) {
    if (window.Ruido.EFEITOS[id]) return window.Ruido.EFEITOS[id].nome;
    const v = vozCriadaPorId(id);
    return v ? '🎭 ' + v.nome : 'efeito';
}
// Botões dos efeitos (Configurações > Efeitos de voz): espelham o seletor escondido, que continua mandando.
function desenharChipsEfeito() {
    const sel = document.getElementById('cfg-efeito-voz');
    const caixa = document.getElementById('chips-efeito');
    const opcoes = [...sel.options];
    const iguais = caixa.children.length === opcoes.length
        && opcoes.every((o, i) => caixa.children[i].dataset.valor === o.value && caixa.children[i].textContent === o.textContent);
    if (!iguais) {
        caixa.replaceChildren(...opcoes.map((o) => {
            const b = document.createElement('button');
            b.type = 'button'; b.dataset.valor = o.value; b.textContent = o.textContent;
            b.addEventListener('click', () => { sel.value = o.value; sel.dispatchEvent(new Event('change')); });
            return b;
        }));
    }
    for (const b of caixa.children) {
        b.classList.toggle('ativo', b.dataset.valor === sel.value);
        b.setAttribute('aria-pressed', String(b.dataset.valor === sel.value));
    }
}
// Põe as vozes criadas no seletor de efeitos e a lista (com o botão de apagar) logo abaixo.
function popularEfeitosCriados() {
    const sel = document.getElementById('cfg-efeito-voz');
    sel.querySelectorAll('optgroup').forEach((g) => g.remove());
    const lista = vozesCriadas();
    if (lista.length) {
        const g = document.createElement('optgroup'); g.label = 'Minhas vozes';
        lista.forEach((v) => { const o = document.createElement('option'); o.value = v.id; o.textContent = '🎭 ' + v.nome; g.appendChild(o); });
        sel.appendChild(g);
    }
    const area = document.getElementById('vozes-criadas');
    area.replaceChildren();
    lista.forEach((v) => {
        const linha = document.createElement('div'); linha.className = 'voz-criada';
        const nome = document.createElement('span'); nome.textContent = '🎭 ' + v.nome;
        const editar = document.createElement('button'); editar.type = 'button'; editar.textContent = '✏️'; editar.title = 'Editar este efeito';
        editar.setAttribute('aria-label', 'Editar o efeito ' + v.nome);
        editar.addEventListener('click', () => abrirEditorEfeito(v.id));
        const apagar = document.createElement('button'); apagar.type = 'button'; apagar.textContent = '🗑️'; apagar.title = 'Apagar este efeito';
        apagar.setAttribute('aria-label', 'Apagar o efeito ' + v.nome);
        apagar.addEventListener('click', async () => {
            const r = await pedirTexto({ titulo: 'Apagar o efeito "' + v.nome + '"?', dica: 'Só some deste computador.', semCampo: true, rotuloOk: 'Apagar' });
            if (!r) return;
            salvarVozesCriadas(vozesCriadas().filter((x) => x.id !== v.id));
            if (prefsAudio.efeito === v.id) { prefsAudio.efeito = 'nenhum'; atualizarFiltroRuidoAoVivo(); }
            popularEfeitosCriados();
            sel.value = prefsAudio.efeito;
            desenharChipsEfeito();
        });
        linha.append(nome, editar, apagar);
        area.appendChild(linha);
    });
}

// ---------- Editor de efeito de voz (Configurações > Efeitos de voz > Criar efeito) ----------
// Montado como uma pedaleira: cada pedal é um efeito (liga/desliga) com botões de girar. Enquanto edita, só o
// "Ouvir com meu microfone" usa o rascunho; a chamada continua com o efeito escolhido. Ao salvar, o efeito
// entra na lista e já fica escolhido. O monitor desenha o som que sai do efeito (o que os outros ouviriam).
const FMT = {
    db: (v) => (v > 0 ? '+' : '') + String(v).replace('.', ',') + ' dB',
    pct: (v) => Math.round(v) + '%',
    hz: (v) => v.toFixed(1).replace('.', ',') + ' Hz'
};
// [chave, rótulo no botão, passo, formatar, explicação]
const BOTOES_EFEITO = {
    tom: ['Tom', 0.5, (v) => (v > 0 ? '+' : '') + String(v).replace('.', ','), 'Semitons. Para cima: voz mais fina. Para baixo: mais grossa. Não muda a velocidade da fala. 12 = uma oitava.'],
    graves: ['Graves', 0.5, FMT.db, 'Corpo e peso da voz (abaixo de ~250 Hz).'],
    medios: ['Médios', 0.5, FMT.db, 'Presença: mais = voz "na frente", nasal; menos = oca.'],
    agudos: ['Agudos', 0.5, FMT.db, 'Brilho e chiado (acima de ~3 kHz).'],
    cortaGraves: ['Corta grave', 10, (v) => (v <= 0 ? 'off' : Math.round(v) + ' Hz'), 'Tira o grave abaixo deste ponto. Uns 400 Hz dão cara de rádio/telefone.'],
    cortaAgudos: ['Corta agudo', 100, (v) => (v >= 12000 ? 'off' : (v / 1000).toFixed(1).replace('.', ',') + ' kHz'), 'Abafa a voz acima deste ponto. Perto de 1 kHz parece debaixo d\'água.'],
    roboInt: ['Força', 1, FMT.pct, 'Quanto da voz vira metálica.'],
    roboVel: ['Frequência', 1, (v) => Math.round(v) + ' Hz', 'Baixo: robô antigo. Alto: voz de sino, alienígena.'],
    distorcao: ['Drive', 1, FMT.pct, 'Voz rasgada, de megafone ou demônio. Muito alto fica difícil de entender.'],
    vibInt: ['Força', 1, FMT.pct, 'Quanto o tom treme.'],
    vibVel: ['Velocidade', 0.1, FMT.hz, 'Devagar (1 Hz): arrastado, bêbado. Rápido (9 Hz): tremido, alienígena.'],
    tremInt: ['Força', 1, FMT.pct, 'Quanto o volume sobe e desce.'],
    tremVel: ['Velocidade', 0.1, FMT.hz, 'Quantas vezes por segundo o volume pulsa.'],
    ecoVol: ['Volume', 1, FMT.pct, 'Volume das repetições.'],
    ecoAtraso: ['Tempo', 10, (v) => Math.round(v) + ' ms', 'Curto: sala pequena. Longo: estádio, montanha.'],
    ecoRep: ['Repetições', 1, FMT.pct, 'Quanto o eco continua repetindo antes de sumir.'],
    ambiente: ['Quantidade', 1, FMT.pct, 'Som de lugar grande: igreja, caverna, banheiro.'],
    volume: ['Volume', 1, FMT.pct, 'Compensa se o efeito deixou a voz alta ou baixa demais.']
};
const PEDAIS_EFEITO = [
    { id: 'tom', nome: 'Tom', icone: '🎚️', cor: '#8b7bff', desc: 'Voz mais fina ou mais grossa', ajustes: ['tom'] },
    { id: 'eq', nome: 'Equalizador', icone: '🎛️', cor: '#3fb6ff', desc: 'O timbre da voz', ajustes: ['graves', 'medios', 'agudos'] },
    { id: 'filtros', nome: 'Filtros', icone: '📻', cor: '#2fc59a', desc: 'Rádio, telefone, abafada', ajustes: ['cortaGraves', 'cortaAgudos'] },
    { id: 'robo', nome: 'Robô', icone: '🤖', cor: '#a9b6c8', desc: 'Voz metálica', ajustes: ['roboInt', 'roboVel'] },
    { id: 'dist', nome: 'Distorção', icone: '🔥', cor: '#ff6a3d', desc: 'Voz rasgada', ajustes: ['distorcao'] },
    { id: 'vib', nome: 'Vibrato', icone: '〰️', cor: '#e05ad8', desc: 'O tom treme', ajustes: ['vibInt', 'vibVel'] },
    { id: 'trem', nome: 'Pulsar', icone: '💓', cor: '#ff4d7a', desc: 'O volume pulsa', ajustes: ['tremInt', 'tremVel'] },
    { id: 'eco', nome: 'Eco', icone: '🏔️', cor: '#f2b53a', desc: 'Repete o que você fala', ajustes: ['ecoVol', 'ecoAtraso', 'ecoRep'] },
    { id: 'amb', nome: 'Ambiente', icone: '⛪', cor: '#56c3e0', desc: 'Lugar grande', ajustes: ['ambiente'] },
    { id: 'saida', nome: 'Saída', icone: '🔊', cor: '#c9d1dc', desc: 'Volume final', ajustes: ['volume'], semChave: true }
];
// valores = posição dos botões; desligados = pedais desligados (os botões guardam a posição, mas o efeito usa o padrão)
const editorEfeito = { id: null, bandas: [], mexeu: false, valores: {}, desligados: new Set(), comparando: false };
const padraoAjuste = (k) => window.Ruido.AJUSTES_EFEITO[k][2];
function pedalDoAjuste(k) { return PEDAIS_EFEITO.find((p) => p.ajustes.includes(k)); }
function lerControlesEfeito() {
    const p = { versao: 2, bandas: editorEfeito.bandas };
    for (const [k, v] of Object.entries(editorEfeito.valores)) p[k] = editorEfeito.desligados.has(pedalDoAjuste(k).id) ? padraoAjuste(k) : v;
    return window.Ruido.perfilDeVoz(p);
}
// Ponto do arco do botão (ângulo em graus, 0 = em cima).
function pontoArco(cx, cy, r, ang) { const a = (ang - 90) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; }
function caminhoArco(a0, a1) {
    if (Math.abs(a1 - a0) < 0.5) return '';
    const [x0, y0] = pontoArco(32, 32, 24, Math.min(a0, a1)), [x1, y1] = pontoArco(32, 32, 24, Math.max(a0, a1));
    return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A 24 24 0 ${Math.abs(a1 - a0) > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}
function desenharBotao(botao) {
    const k = botao.dataset.ajuste, [min, max] = window.Ruido.AJUSTES_EFEITO[k];
    const v = editorEfeito.valores[k], fr = (v - min) / (max - min);
    const ang = -135 + fr * 270;
    const centro = min < 0 && max > 0 ? -135 + ((0 - min) / (max - min)) * 270 : -135;
    botao.querySelector('.arco-valor').setAttribute('d', caminhoArco(centro, ang));
    botao.querySelector('.ponteiro').setAttribute('transform', `rotate(${ang} 32 32)`);
    const texto = BOTOES_EFEITO[k][2](v);
    botao.parentElement.querySelector('.botao-valor').textContent = texto;
    botao.setAttribute('aria-valuenow', String(v));
    botao.setAttribute('aria-valuetext', texto);
    botao.parentElement.classList.toggle('mexido', v !== padraoAjuste(k));
}
function mudarAjuste(k, v, porPessoa) {
    const [min, max] = window.Ruido.AJUSTES_EFEITO[k], passo = BOTOES_EFEITO[k][1];
    v = Math.min(max, Math.max(min, Math.round(v / passo) * passo));
    v = Math.round(v * 100) / 100;
    if (v === editorEfeito.valores[k]) return;
    editorEfeito.valores[k] = v;
    const botao = document.querySelector(`#efeito-controles .botao-girar[data-ajuste="${k}"]`);
    if (botao) desenharBotao(botao);
    if (porPessoa) {
        editorEfeito.mexeu = true;
        const pedal = pedalDoAjuste(k);
        if (editorEfeito.desligados.has(pedal.id)) alternarPedal(pedal.id, true); // mexeu num pedal desligado: liga
        marcarModelo(null);
        atualizarRascunhoEfeito();
    }
}
function alternarPedal(id, ligar) {
    const card = document.querySelector(`#efeito-controles .pedal[data-pedal="${id}"]`);
    if (ligar) editorEfeito.desligados.delete(id); else editorEfeito.desligados.add(id);
    if (card) {
        card.classList.toggle('desligado', !ligar);
        const chave = card.querySelector('.pedal-chave');
        if (chave) { chave.setAttribute('aria-pressed', ligar ? 'true' : 'false'); chave.title = ligar ? 'Desligar este pedal' : 'Ligar este pedal'; }
    }
}
function criarBotaoGirar(k, cor) {
    const [min, max] = window.Ruido.AJUSTES_EFEITO[k], [rotulo, passo, , dica] = BOTOES_EFEITO[k];
    const caixa = document.createElement('div'); caixa.className = 'botao-caixa'; caixa.title = dica + '\nArraste para cima/baixo ou use a rodinha. Clique duplo volta ao padrão.';
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 64 64'); svg.classList.add('botao-girar');
    svg.dataset.ajuste = k;
    svg.setAttribute('role', 'slider'); svg.setAttribute('tabindex', '0');
    svg.setAttribute('aria-label', `${rotulo} (${pedalDoAjuste(k).nome})`);
    svg.setAttribute('aria-valuemin', String(min)); svg.setAttribute('aria-valuemax', String(max));
    svg.style.setProperty('--cor', cor);
    const trilho = document.createElementNS(NS, 'path'); trilho.setAttribute('d', caminhoArco(-135, 135)); trilho.setAttribute('class', 'arco-trilho');
    const valor = document.createElementNS(NS, 'path'); valor.setAttribute('class', 'arco-valor');
    const corpo = document.createElementNS(NS, 'circle'); corpo.setAttribute('cx', '32'); corpo.setAttribute('cy', '32'); corpo.setAttribute('r', '17'); corpo.setAttribute('class', 'botao-corpo');
    const ponteiro = document.createElementNS(NS, 'line'); ponteiro.setAttribute('x1', '32'); ponteiro.setAttribute('y1', '19'); ponteiro.setAttribute('x2', '32'); ponteiro.setAttribute('y2', '26'); ponteiro.setAttribute('class', 'ponteiro');
    svg.append(trilho, valor, corpo, ponteiro);
    const nome = document.createElement('div'); nome.className = 'botao-rotulo'; nome.textContent = rotulo;
    const mostra = document.createElement('div'); mostra.className = 'botao-valor';
    caixa.append(svg, mostra, nome);
    // arrastar na vertical (Shift = ajuste fino), rodinha, teclado e clique duplo
    let arrasto = null;
    svg.addEventListener('pointerdown', (e) => { e.preventDefault(); svg.focus(); svg.setPointerCapture(e.pointerId); arrasto = { y: e.clientY, v: editorEfeito.valores[k] }; svg.classList.add('girando'); });
    svg.addEventListener('pointermove', (e) => {
        if (!arrasto) return;
        const faixa = (max - min) * (e.shiftKey ? 0.2 : 1);
        mudarAjuste(k, arrasto.v + ((arrasto.y - e.clientY) / 180) * faixa, true);
    });
    const soltar = () => { arrasto = null; svg.classList.remove('girando'); };
    svg.addEventListener('pointerup', soltar); svg.addEventListener('pointercancel', soltar);
    svg.addEventListener('wheel', (e) => { e.preventDefault(); const n = Math.max(1, Math.round((max - min) / passo / 40)); mudarAjuste(k, editorEfeito.valores[k] + (e.deltaY < 0 ? 1 : -1) * passo * (e.shiftKey ? 1 : n), true); }, { passive: false });
    svg.addEventListener('dblclick', () => mudarAjuste(k, padraoAjuste(k), true));
    svg.addEventListener('keydown', (e) => {
        const n = Math.max(1, Math.round((max - min) / passo / 20));
        const mapa = { ArrowUp: passo, ArrowRight: passo, ArrowDown: -passo, ArrowLeft: -passo, PageUp: passo * n, PageDown: -passo * n };
        if (e.key in mapa) { e.preventDefault(); mudarAjuste(k, editorEfeito.valores[k] + mapa[e.key], true); }
        else if (e.key === 'Home') { e.preventDefault(); mudarAjuste(k, min, true); }
        else if (e.key === 'End') { e.preventDefault(); mudarAjuste(k, max, true); }
        else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); mudarAjuste(k, padraoAjuste(k), true); }
    });
    return caixa;
}
function montarControlesEfeito() {
    const area = document.getElementById('efeito-controles');
    if (area.childElementCount) return;
    for (const k of Object.keys(window.Ruido.AJUSTES_EFEITO)) editorEfeito.valores[k] = padraoAjuste(k);
    PEDAIS_EFEITO.forEach((p) => {
        const card = document.createElement('section'); card.className = 'pedal' + (p.ajustes.length > 2 ? ' largo' : ''); card.dataset.pedal = p.id;
        card.style.setProperty('--cor', p.cor);
        card.setAttribute('aria-label', 'Pedal ' + p.nome);
        const topo = document.createElement('div'); topo.className = 'pedal-topo';
        const ic = document.createElement('span'); ic.className = 'pedal-icone'; ic.textContent = p.icone; ic.setAttribute('aria-hidden', 'true');
        const tx = document.createElement('div'); tx.className = 'pedal-textos';
        const nm = document.createElement('div'); nm.className = 'pedal-nome'; nm.textContent = p.nome;
        const ds = document.createElement('div'); ds.className = 'pedal-desc'; ds.textContent = p.desc;
        tx.append(nm, ds);
        topo.append(ic, tx);
        if (!p.semChave) {
            const chave = document.createElement('button'); chave.type = 'button'; chave.className = 'pedal-chave';
            chave.setAttribute('aria-label', 'Ligar ou desligar o pedal ' + p.nome); chave.setAttribute('aria-pressed', 'true');
            chave.addEventListener('click', () => { alternarPedal(p.id, editorEfeito.desligados.has(p.id)); editorEfeito.mexeu = true; marcarModelo(null); atualizarRascunhoEfeito(); });
            topo.appendChild(chave);
        }
        const botoes = document.createElement('div'); botoes.className = 'pedal-botoes';
        p.ajustes.forEach((k) => botoes.appendChild(criarBotaoGirar(k, p.cor)));
        card.append(topo, botoes);
        area.appendChild(card);
    });
    area.querySelectorAll('.botao-girar').forEach(desenharBotao);
    const chips = document.getElementById('efeito-modelos');
    Object.entries(window.Ruido.MODELOS_EFEITO).forEach(([k, m]) => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'chip-modelo'; b.dataset.modelo = k;
        b.textContent = k === 'zero' ? '✨ Do zero' : m.nome;
        b.addEventListener('click', () => {
            editorEfeito.bandas = [];
            mostrarControlesEfeito(window.Ruido.perfilDoModelo(k), null);
            marcarModelo(k);
            editorEfeito.mexeu = true;
            atualizarRascunhoEfeito();
        });
        chips.appendChild(b);
    });
}
function marcarModelo(k) { document.querySelectorAll('#efeito-modelos .chip-modelo').forEach((b) => b.classList.toggle('ativo', b.dataset.modelo === k)); }
// Põe os valores nos botões. Sem "desligados" salvos, liga só os pedais que mudam alguma coisa.
function mostrarControlesEfeito(perfil, painel) {
    for (const k of Object.keys(window.Ruido.AJUSTES_EFEITO)) {
        const guardado = painel && painel.valores && Number.isFinite(painel.valores[k]) ? painel.valores[k] : perfil[k];
        editorEfeito.valores[k] = guardado;
    }
    document.querySelectorAll('#efeito-controles .botao-girar').forEach(desenharBotao);
    PEDAIS_EFEITO.forEach((p) => {
        if (p.semChave) return;
        const ligado = painel && Array.isArray(painel.desligados) ? !painel.desligados.includes(p.id) : p.ajustes.some((k) => editorEfeito.valores[k] !== padraoAjuste(k));
        alternarPedal(p.id, ligado);
    });
}
let esperaRascunho = 0;
function atualizarRascunhoEfeito() {
    efeitoEmEdicao = editorEfeito.comparando ? window.Ruido.perfilDoModelo('zero') : lerControlesEfeito();
    clearTimeout(esperaRascunho);
    esperaRascunho = setTimeout(async () => {
        if (!microfoneTesteAtivo) return;
        if (cadeiaTesteMic) cadeiaTesteMic.ajustar(opcoesFiltroRuido(true));
        else if (filtroRuidoNecessario(true)) { pararTesteMicrofone(); await alternarTesteMicrofone(); }
    }, 40);
}
// ---------- Monitor: onda e espectro do que sai do efeito ----------
let quadroMonitor = 0;
function desenharMonitorEfeito() {
    cancelAnimationFrame(quadroMonitor);
    const tela = document.getElementById('efeito-monitor');
    const painel = document.getElementById('cfg-painel-efeito');
    if (!tela || !painel.classList.contains('ativo')) return;
    const dpr = window.devicePixelRatio || 1, w = tela.clientWidth, h = tela.clientHeight;
    if (tela.width !== Math.round(w * dpr)) { tela.width = Math.round(w * dpr); tela.height = Math.round(h * dpr); }
    const c = tela.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    c.strokeStyle = 'rgba(255,255,255,0.05)'; c.lineWidth = 1;
    for (let x = 0; x < w; x += 40) { c.beginPath(); c.moveTo(x + 0.5, 0); c.lineTo(x + 0.5, h); c.stroke(); }
    c.beginPath(); c.moveTo(0, h / 2 + 0.5); c.lineTo(w, h / 2 + 0.5); c.stroke();
    const an = analisadorMedidor;
    const legenda = document.getElementById('efeito-monitor-legenda');
    if (!an || !microfoneTesteAtivo) {
        legenda.textContent = 'Clique em "Ouvir com meu microfone" e fale: aqui aparece o som que sai do efeito.';
        legenda.style.display = '';
        quadroMonitor = requestAnimationFrame(desenharMonitorEfeito);
        return;
    }
    legenda.style.display = 'none';
    const freq = new Uint8Array(an.frequencyBinCount); an.getByteFrequencyData(freq);
    const barras = 64, maxBin = Math.floor(freq.length * 0.55);
    const grad = c.createLinearGradient(0, h, 0, 0); grad.addColorStop(0, 'rgba(139,123,255,0.15)'); grad.addColorStop(1, 'rgba(63,182,255,0.55)');
    c.fillStyle = grad;
    for (let i = 0; i < barras; i++) {
        const b0 = Math.floor(Math.pow(i / barras, 1.8) * maxBin), b1 = Math.max(b0 + 1, Math.floor(Math.pow((i + 1) / barras, 1.8) * maxBin));
        let m = 0; for (let b = b0; b < b1; b++) m = Math.max(m, freq[b]);
        const alt = (m / 255) * h * 0.95, bw = w / barras;
        c.fillRect(i * bw + 1, h - alt, bw - 2, alt);
    }
    const onda = new Uint8Array(an.fftSize); an.getByteTimeDomainData(onda);
    c.strokeStyle = '#8ef0b0'; c.lineWidth = 2; c.beginPath();
    for (let i = 0; i < onda.length; i++) { const x = (i / (onda.length - 1)) * w, y = (onda[i] / 255) * h; if (i) c.lineTo(x, y); else c.moveTo(x, y); }
    c.stroke();
    quadroMonitor = requestAnimationFrame(desenharMonitorEfeito);
}
function abrirEditorEfeito(id) {
    montarControlesEfeito();
    const existente = id ? vozCriadaPorId(id) : null;
    if (!existente && vozesCriadas().length >= MAX_VOZES_CRIADAS) return mostrarNotificacao(`Você já tem ${MAX_VOZES_CRIADAS} efeitos criados. Apague algum antes.`);
    editorEfeito.id = existente ? existente.id : null;
    editorEfeito.bandas = existente ? existente.perfil.bandas : [];
    editorEfeito.mexeu = false; editorEfeito.comparando = false;
    document.getElementById('efeito-titulo').textContent = existente ? 'Editar efeito de voz' : 'Criar efeito de voz';
    document.getElementById('efeito-nome').value = existente ? existente.nome : '';
    mostrarControlesEfeito(existente ? existente.perfil : window.Ruido.perfilDoModelo('zero'), existente ? existente.painel : null);
    marcarModelo(existente ? null : 'zero');
    efeitoEmEdicao = lerControlesEfeito();
    if (!configAberta()) abrirConfig('efeitos');
    irParaSecaoConfig('efeito');
    if (cadeiaTesteMic) cadeiaTesteMic.ajustar(opcoesFiltroRuido(true));
    desenharMonitorEfeito();
    document.getElementById('efeito-nome').focus();
}
function sairDoEditorEfeito() {
    efeitoEmEdicao = null;
    clearTimeout(esperaRascunho);
    cancelAnimationFrame(quadroMonitor);
    if (cadeiaTesteMic) cadeiaTesteMic.ajustar(opcoesFiltroRuido(true));
}
async function fecharEditorEfeito() {
    if (editorEfeito.mexeu) {
        const r = await pedirTexto({ titulo: 'Sair sem salvar?', dica: 'As mudanças neste efeito vão ser perdidas.', semCampo: true, rotuloOk: 'Sair sem salvar' });
        if (!r) return;
    }
    sairDoEditorEfeito();
    irParaSecaoConfig('efeitos');
}
document.getElementById('cfg-criar-voz').addEventListener('click', () => abrirEditorEfeito(null));
document.getElementById('efeito-voltar').addEventListener('click', fecharEditorEfeito);
document.getElementById('efeito-cancelar').addEventListener('click', fecharEditorEfeito);
document.getElementById('efeito-ouvir').addEventListener('click', async () => { efeitoEmEdicao = lerControlesEfeito(); await alternarTesteMicrofone(); desenharMonitorEfeito(); });
// Segurar "Sem efeito" toca a sua voz normal (pra comparar); soltar volta pro efeito.
{
    const comparar = document.getElementById('efeito-comparar');
    const ligar = (v) => { if (editorEfeito.comparando === v) return; editorEfeito.comparando = v; comparar.classList.toggle('ativo', v); atualizarRascunhoEfeito(); };
    comparar.addEventListener('pointerdown', () => ligar(true));
    ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach((t) => comparar.addEventListener(t, () => ligar(false)));
    comparar.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); ligar(true); } });
    comparar.addEventListener('keyup', () => ligar(false));
}
document.getElementById('efeito-zerar').addEventListener('click', () => {
    editorEfeito.bandas = [];
    mostrarControlesEfeito(window.Ruido.perfilDoModelo('zero'), null);
    marcarModelo('zero');
    editorEfeito.mexeu = true;
    atualizarRascunhoEfeito();
});
document.getElementById('efeito-nome').addEventListener('input', () => { editorEfeito.mexeu = true; });
document.getElementById('efeito-salvar').addEventListener('click', () => {
    const perfil = lerControlesEfeito();
    if (!perfil) return mostrarNotificacao('Não consegui ler os controles do efeito.');
    const lista = vozesCriadas();
    const nome = document.getElementById('efeito-nome').value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24)
        || (editorEfeito.id ? (vozCriadaPorId(editorEfeito.id) || {}).nome : '') || 'Meu efeito ' + (lista.length + 1);
    const guardar = { ...perfil }; delete guardar.fator; // o fator sai do tom; guarda só os controles
    const painel = { valores: { ...editorEfeito.valores }, desligados: [...editorEfeito.desligados] };
    let id = editorEfeito.id;
    if (id && lista.some((v) => v.id === id)) {
        salvarVozesCriadas(lista.map((v) => (v.id === id ? { id, nome, perfil: guardar, painel } : v)));
    } else {
        if (lista.length >= MAX_VOZES_CRIADAS) return mostrarNotificacao(`Você já tem ${MAX_VOZES_CRIADAS} efeitos criados. Apague algum antes.`);
        do { id = 'voz:' + Math.random().toString(36).slice(2, 10).padEnd(8, 'x'); } while (lista.some((v) => v.id === id));
        salvarVozesCriadas(lista.concat([{ id, nome, perfil: guardar, painel }]));
    }
    editorEfeito.mexeu = false;
    sairDoEditorEfeito();
    irParaSecaoConfig('efeitos');
    popularEfeitosCriados();
    const sel = document.getElementById('cfg-efeito-voz');
    sel.value = id; sel.dispatchEvent(new Event('change'));
    mostrarNotificacao(`Efeito "${nome}" salvo e ligado. Para trocar, use a lista de efeitos (ou o botão direito no seu nome na chamada).`, 'info');
});

const CHAVE_PREFS_AUDIO = 'estrivisor_audio';
const BITRATE_VOZ = { normal: 32000, alta: 64000, muito_alta: 96000 };
const PREFS_AUDIO_PADRAO = { microfoneId: '', micAoEntrar: true, saidaId: '', eco: true, ruido: true, ganho: true, qualidade: 'alta', dtx: true, red: true, ruidoAvancado: true, porta: false, limiarPorta: 12, efeito: 'nenhum' };
let prefsAudio = { ...PREFS_AUDIO_PADRAO };

function carregarPreferenciasAudio() {
    let p = null;
    try { p = JSON.parse(localStorage.getItem(CHAVE_PREFS_AUDIO) || 'null'); } catch (e) { /* corrompido: usa o padrão */ }
    if (!p || typeof p !== 'object') return;
    const bool = (v, padrao) => (typeof v === 'boolean' ? v : padrao);
    prefsAudio = {
        microfoneId: typeof p.microfoneId === 'string' ? p.microfoneId.slice(0, 300) : '',
        saidaId: typeof p.saidaId === 'string' ? p.saidaId.slice(0, 300) : '',
        micAoEntrar: bool(p.micAoEntrar, true),
        eco: bool(p.eco, true), ruido: bool(p.ruido, true), ganho: bool(p.ganho, true),
        qualidade: BITRATE_VOZ[p.qualidade] ? p.qualidade : 'alta',
        dtx: bool(p.dtx, true), red: bool(p.red, true),
        ruidoAvancado: bool(p.ruidoAvancado, true), porta: bool(p.porta, false),
        limiarPorta: window.Ruido.limiarValido(p.limiarPorta, 12),
        efeito: window.Ruido.efeitoValido(p.efeito)
    };
    if (/^voz:/.test(prefsAudio.efeito) && !vozCriadaPorId(prefsAudio.efeito)) prefsAudio.efeito = 'nenhum'; // a voz foi apagada
}
function salvarPreferenciasAudio() {
    try { localStorage.setItem(CHAVE_PREFS_AUDIO, JSON.stringify(prefsAudio)); } catch (e) {}
}
// Como o microfone é captado (valem pra chamada e pro teste).
function opcoesCapturaMicrofone() {
    // Com o filtro avançado ligado, o do Chromium fica desligado (filtrar duas vezes abafa a voz).
    const o = { echoCancellation: prefsAudio.eco, noiseSuppression: prefsAudio.ruido && !ruidoAvancadoAtivo(), autoGainControl: prefsAudio.ganho, channelCount: 1 };
    if (prefsAudio.microfoneId) o.deviceId = prefsAudio.microfoneId;
    return o;
}
// Como a voz é enviada (qualidade e proteções).
function opcoesPublicacaoAudio() {
    return { dtx: prefsAudio.dtx, red: prefsAudio.red, audioPreset: { maxBitrate: BITRATE_VOZ[prefsAudio.qualidade] || BITRATE_VOZ.alta } };
}

// ---------- Supressão de ruído avançada (RNNoise) e porta de ruído ----------
// O filtro roda aqui, no PC de quem fala (ver ruido.js). Se não conseguir iniciar, o app avisa e volta
// para o filtro comum do Chromium, sem derrubar a chamada.
let falhaFiltroRuido = false;
let processadorRuido = null;
function ruidoAvancadoAtivo() { return prefsAudio.ruidoAvancado && !falhaFiltroRuido; }
function filtroRuidoNecessario(paraTeste) { return !falhaFiltroRuido && (prefsAudio.ruidoAvancado || prefsAudio.porta || prefsAudio.efeito !== 'nenhum' || Boolean(paraTeste && efeitoEmEdicao)); }
// paraTeste: o teste do microfone ouve o rascunho do editor de efeitos (se estiver aberto); a chamada nunca.
function opcoesFiltroRuido(paraTeste) {
    const base = { rnnoise: prefsAudio.ruidoAvancado, porta: prefsAudio.porta, limiar: prefsAudio.limiarPorta };
    if (paraTeste && efeitoEmEdicao) return { ...base, efeito: 'voz:rascunho', perfil: efeitoEmEdicao };
    const v = vozCriadaPorId(prefsAudio.efeito);
    return { ...base, efeito: prefsAudio.efeito, perfil: v ? v.perfil : undefined };
}

// Liga, atualiza ou tira o filtro da trilha do microfone que está na chamada.
async function aplicarFiltroRuidoNaChamada() {
    if (!vozConectada()) return;
    const pub = roomVoz.localParticipant.getTrackPublication(LivekitClient.Track.Source.Microphone);
    const trilha = pub && pub.audioTrack;
    if (!trilha) return;
    try {
        if (filtroRuidoNecessario()) {
            if (processadorRuido && trilha.getProcessor() === processadorRuido) processadorRuido.ajustar(opcoesFiltroRuido());
            else {
                processadorRuido = window.Ruido.criarProcessadorLiveKit(opcoesFiltroRuido, aoEventoDoFiltro); await trilha.setProcessor(processadorRuido);
                if (prefsAudio.efeito !== 'nenhum') mostrarNotificacao('Efeito de voz ligado: ' + nomeDoEfeito(prefsAudio.efeito), 'info');
            }
        } else if (trilha.getProcessor()) { await trilha.stopProcessor(); processadorRuido = null; }
    } catch (err) {
        console.error('Filtro de ruído avançado:', err);
        falhaFiltroRuido = true; processadorRuido = null;
        mostrarNotificacao('Não consegui ligar a supressão de ruído avançada (' + err.message + '). Usando a comum.');
        preencherControlesAudio();
        reaplicarAudioNaChamada(false);
    }
}

// Aplica uma mudança de áudio durante a chamada (se estiver numa).
// Mudou microfone, eco, ruído ou volume automático: o microfone é MONTADO DE NOVO do zero, igual a quando você
// entra na chamada. Antes ele só era "reiniciado no lugar", e às vezes o Windows ficava com parte das opções
// antigas: quem escutava passava a ouvir você mais baixo (ou mais alto) até você sair e entrar de novo.
// A sua voz some por menos de 1 segundo enquanto troca. Várias mudanças seguidas viram uma só (fila).
let micPendente = false, saidaPendente = false, rodandoAudio = false;
async function reaplicarAudioNaChamada(saidaMudou) {
    if (saidaMudou) saidaPendente = true; else micPendente = true;
    if (rodandoAudio) return;
    rodandoAudio = true;
    try {
        while (micPendente || saidaPendente) {
            const s = saidaPendente, m = micPendente;
            saidaPendente = micPendente = false;
            if (!vozConectada()) break;
            await aplicarMudancaDeAudio(s, m);
        }
    } finally { rodandoAudio = false; atualizarBotaoMicrofone(); }
}

// O que o Windows entregou bate com o que foi pedido (eco, ruído, volume automático)?
function capturaConfere(mediaTrack) {
    try {
        const st = mediaTrack.getSettings(), q = opcoesCapturaMicrofone();
        return !['echoCancellation', 'noiseSuppression', 'autoGainControl'].some((k) => st[k] !== undefined && st[k] !== q[k]);
    } catch (e) { return true; }
}

// Tira o microfone da chamada (com o filtro) e publica um novo, do zero.
// ---------- Diagnóstico e proteção do microfone ----------
// Guarda os últimos acontecimentos do microfone (com horário) pra descobrir por que ele "parou".
// Configurações > Voz e microfone > "Copiar diagnóstico do microfone".
const registroMic = [];
function diagMic(texto) {
    const h = new Date();
    const dois = (n) => String(n).padStart(2, '0');
    registroMic.push(`${dois(h.getHours())}:${dois(h.getMinutes())}:${dois(h.getSeconds())}  ${texto}`);
    if (registroMic.length > 150) registroMic.splice(0, registroMic.length - 150);
}
// Quando o microfone cai (bateu no cabo, USB piscou, Bluetooth desligou), DUAS coisas tentavam religar ao mesmo
// tempo: o LiveKit (sozinho, com o microfone padrão do Windows) e o app (montando um novo do zero). As duas
// mexiam na mesma trilha e no mesmo filtro: às vezes ficava mudo, às vezes sobrava filtro/trilha a mais
// (voz duplicada, com cara de robô). Agora quem decide é só o app, e em ordem:
//   1) espera o LiveKit terminar a tentativa dele;
//   2) se o microfone já voltou e é o certo, só confere (e tira qualquer microfone a mais);
//   3) se não, monta de novo; se o aparelho ainda não voltou, fica ESPERANDO e religa sozinho quando ele
//      aparecer (antes ficava mudo até sair e entrar na chamada).
let refazendoMicSozinho = false;
let micEsperandoAparelho = false;
let refazerDepois = null;
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
function publicacoesDoMicrofone() {
    if (!roomVoz) return [];
    return [...roomVoz.localParticipant.audioTrackPublications.values()].filter((p) => p.source === LivekitClient.Track.Source.Microphone);
}
// O microfone da chamada está captando de verdade? (trilha viva, não pausada, não muda na chamada)
function microfoneFuncionando() {
    const pubs = publicacoesDoMicrofone();
    if (pubs.length !== 1) return false;
    const pub = pubs[0];
    const mst = pub.track && pub.track.mediaStreamTrack;
    return Boolean(mst && mst.readyState === 'live' && !mst.muted && !pub.isMuted);
}
// O aparelho do microfone da chamada acabou (desconectou e não voltou)? Mudo NÃO é morto.
function microfoneMorto() {
    const pubs = publicacoesDoMicrofone();
    if (pubs.length > 1) return true; // sobrou microfone a mais: refaz
    if (!pubs.length) return false;
    const mst = pubs[0].track && pubs[0].track.mediaStreamTrack;
    return !mst || mst.readyState === 'ended';
}
async function microfoneConectado(id) {
    try { return (await navigator.mediaDevices.enumerateDevices()).some((d) => d.kind === 'audioinput' && d.deviceId === id); }
    catch (e) { return true; }
}
async function temAlgumMicrofone() {
    try { return (await navigator.mediaDevices.enumerateDevices()).some((d) => d.kind === 'audioinput'); }
    catch (e) { return true; }
}
// Está usando o aparelho escolhido (ou o escolhido nem está conectado)?
async function noMicrofoneEscolhido() {
    const escolhido = prefsAudio.microfoneId;
    if (!escolhido || escolhido === 'default') return true;
    const pubs = publicacoesDoMicrofone();
    const mst = pubs[0] && pubs[0].track && pubs[0].track.mediaStreamTrack;
    let atual = '';
    try { atual = (mst && mst.getSettings && mst.getSettings().deviceId) || ''; } catch (e) { /* sem info */ }
    if (atual === escolhido) return true;
    return !(await microfoneConectado(escolhido));
}
async function refazerMicrofoneSozinho(motivo) {
    if (!vozConectada() || !microfoneAtivo) return;
    if (refazendoMicSozinho || reaplicandoAudio > 0) { // já tem alguém mexendo: tenta de novo daqui a pouco
        clearTimeout(refazerDepois);
        refazerDepois = setTimeout(() => refazerMicrofoneSozinho(motivo), 1500);
        return;
    }
    refazendoMicSozinho = true;
    diagMic('religando o microfone: ' + motivo);
    reaplicandoAudio++;
    try {
        await esperar(1200); // o LiveKit tenta sozinho com o microfone padrão; espera ele terminar
        if (!vozConectada() || !microfoneAtivo) return;
        if (microfoneFuncionando() && await noMicrofoneEscolhido()) {
            micEsperandoAparelho = false;
            const pubs = publicacoesDoMicrofone();
            vigiarMicrofone(pubs[0]);
            await aplicarFiltroRuidoNaChamada();
            diagMic('o microfone já tinha voltado sozinho: ' + ((pubs[0].track.mediaStreamTrack && pubs[0].track.mediaStreamTrack.label) || 'ok'));
            return;
        }
        if (!(await temAlgumMicrofone())) {
            micEsperandoAparelho = true;
            diagMic('nenhum microfone conectado: esperando um voltar');
            mostrarNotificacao('O microfone desconectou. Assim que ele voltar, eu religo sozinho.', 'info');
            return;
        }
        const t = await montarMicrofoneDeNovo();
        const ok = Boolean(t && t.mediaStreamTrack && t.mediaStreamTrack.readyState === 'live');
        micEsperandoAparelho = !ok;
        diagMic(ok ? 'microfone religado: ' + (t.mediaStreamTrack.label || 'ok') : 'não consegui religar: esperando o aparelho');
        mostrarNotificacao(ok ? 'O microfone tinha parado (' + motivo + '). Liguei de novo.' : 'O microfone parou (' + motivo + '). Assim que ele voltar, eu religo sozinho.', 'info');
    } catch (e) {
        micEsperandoAparelho = true;
        diagMic('erro ao religar: ' + e.message + ' (esperando o aparelho)');
        mostrarNotificacao('O microfone parou (' + motivo + '). Assim que ele voltar, eu religo sozinho.', 'info');
    } finally {
        refazendoMicSozinho = false;
        setTimeout(() => { reaplicandoAudio = Math.max(0, reaplicandoAudio - 1); }, 500);
    }
}
// Fica de olho no microfone que está indo pra chamada.
function vigiarMicrofone(pub) {
    const mst = pub && pub.track && pub.track.mediaStreamTrack;
    if (!mst || mst.__vigiado) return;
    mst.__vigiado = true;
    const s = mst.getSettings ? mst.getSettings() : {};
    diagMic(`microfone em uso: "${mst.label || '?'}" (eco ${s.echoCancellation ? 'sim' : 'não'}, ruído ${s.noiseSuppression ? 'sim' : 'não'}, volume automático ${s.autoGainControl ? 'sim' : 'não'})`);
    // "ended": o aparelho sumiu (desconectou, fone Bluetooth desligou, driver reiniciou). Sem isso, a chamada fica muda.
    mst.addEventListener('ended', () => {
        diagMic('o Windows ENCERROU o microfone');
        if (roomVoz && pub.track && pub.track.mediaStreamTrack === mst) refazerMicrofoneSozinho('o aparelho desconectou ou foi trocado');
    });
    mst.addEventListener('mute', () => diagMic('o Windows PAUSOU o microfone (outro programa pegou ou o aparelho dormiu)'));
    mst.addEventListener('unmute', () => diagMic('o Windows liberou o microfone de novo'));
}
function aoEventoDoFiltro(texto) {
    diagMic(texto);
    if (/erro|travou|não voltou/.test(texto)) {
        processadorRuido = null;
        refazerMicrofoneSozinho('o filtro de ruído travou');
    }
}
// Troca de aparelhos do Windows durante a chamada (plugou/desplugou fone, Bluetooth...).
// Se o microfone tinha caído (ou está no aparelho errado) e um microfone apareceu, religa sozinho.
navigator.mediaDevices.addEventListener('devicechange', async () => {
    if (!vozConectada()) return;
    try {
        const lista = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
        const escolhido = prefsAudio.microfoneId;
        const sumiu = escolhido && escolhido !== 'default' && !lista.some((d) => d.deviceId === escolhido);
        diagMic(`aparelhos mudaram: ${lista.length} microfone(s)` + (sumiu ? ' — o microfone escolhido NÃO está mais conectado' : ''));
        if (sumiu && !micEsperandoAparelho) mostrarNotificacao('O microfone escolhido nas configurações foi desconectado.', 'info');
        const pubs = publicacoesDoMicrofone();
        if (pubs[0]) vigiarMicrofone(pubs[0]);
        if (!microfoneAtivo || !lista.length) return;
        const precisa = micEsperandoAparelho || !microfoneFuncionando() || !(await noMicrofoneEscolhido());
        if (precisa) refazerMicrofoneSozinho(micEsperandoAparelho ? 'o microfone voltou' : 'troca de aparelho');
    } catch (e) { /* só diagnóstico */ }
});
// Texto pra copiar e mandar (sem nada pessoal além do nome do aparelho).
async function textoDiagnosticoMic() {
    const linhas = [];
    linhas.push('Estrivisor ' + (typeof versaoDoApp === 'string' ? versaoDoApp : '') + ' — diagnóstico do microfone — ' + new Date().toLocaleString('pt-BR'));
    try {
        const lista = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
        linhas.push('Microfones no PC: ' + lista.map((d) => (d.label || '?') + (d.deviceId === prefsAudio.microfoneId ? ' [escolhido]' : '')).join(' | '));
    } catch (e) { linhas.push('Microfones no PC: não consegui listar'); }
    linhas.push(`Opções: eco ${prefsAudio.eco ? 'sim' : 'não'}, ruído ${prefsAudio.ruido ? 'sim' : 'não'}, volume automático ${prefsAudio.ganho ? 'sim' : 'não'}, ruído avançado ${prefsAudio.ruidoAvancado ? 'sim' : 'não'}, porta de ruído ${prefsAudio.porta ? 'sim (limiar ' + prefsAudio.limiarPorta + ')' : 'não'}, efeito ${prefsAudio.efeito}`);
    if (vozConectada()) {
        const pub = roomVoz.localParticipant.getTrackPublication(LivekitClient.Track.Source.Microphone);
        const mst = pub && pub.track && pub.track.mediaStreamTrack;
        linhas.push(`Agora: na chamada, microfone ${microfoneAtivo ? 'ligado' : 'desligado'}${surdoAtivo ? ', surdo' : ''}; na chamada aparece ${pub ? (pub.isMuted ? 'mudo' : 'ligado') : 'sem microfone'}; aparelho ${mst ? `"${mst.label}" (${mst.readyState}${mst.muted ? ', pausado pelo Windows' : ''})` : '-'}; filtro ${processadorRuido && processadorRuido.estado ? processadorRuido.estado() : 'desligado'}; microfones publicados: ${publicacoesDoMicrofone().length}; filtros rodando: ${window.Ruido.cadeiasRodando ? window.Ruido.cadeiasRodando() : '?'}${micEsperandoAparelho ? '; ESPERANDO o microfone voltar' : ''}`);
    } else linhas.push('Agora: fora de chamada');
    linhas.push('', 'Acontecimentos:', ...(registroMic.length ? registroMic : ['(nenhum ainda)']));
    return linhas.join('\n');
}
document.getElementById('cfg-copiar-diag-mic').addEventListener('click', async () => {
    const texto = await textoDiagnosticoMic();
    try { await navigator.clipboard.writeText(texto); mostrarNotificacao('Diagnóstico copiado. Cole numa mensagem pra quem for te ajudar.', 'info'); }
    catch (e) { mostrarNotificacao('Não consegui copiar o diagnóstico.'); }
});

// Tudo o que liga, desliga ou remonta o microfone passa por esta fila (um de cada vez).
let filaMicrofone = Promise.resolve();
function naFilaDoMicrofone(tarefa) { const p = filaMicrofone.then(tarefa, tarefa); filaMicrofone = p.catch(() => {}); return p; }
// Tira TODOS os microfones publicados (com o filtro de cada um). Nunca pode sobrar um velho junto com o novo:
// dois microfones na chamada = quem escuta ouve a sua voz duas vezes, com um atrasinho (som de robô).
async function tirarMicrofonesDaChamada() {
    const lp = roomVoz.localParticipant;
    for (const pub of publicacoesDoMicrofone()) {
        const trilha = pub.audioTrack;
        if (!trilha) continue;
        try { if (trilha.getProcessor && trilha.getProcessor()) await trilha.stopProcessor(); } catch (e) { /* segue */ }
        try { await lp.unpublishTrack(trilha, true); } catch (e) { diagMic('não consegui tirar um microfone: ' + e.message); }
    }
    processadorRuido = null;
}
// Sobrou mais de um microfone publicado? Fica só com o mais novo.
async function garantirUmMicrofone() {
    const pubs = publicacoesDoMicrofone();
    if (pubs.length <= 1) return;
    diagMic(`havia ${pubs.length} microfones na chamada: tirando os ${pubs.length - 1} a mais`);
    const manter = pubs[pubs.length - 1];
    for (const pub of pubs) {
        if (pub === manter || !pub.audioTrack) continue;
        try { if (pub.audioTrack.getProcessor && pub.audioTrack.getProcessor()) await pub.audioTrack.stopProcessor(); } catch (e) { /* segue */ }
        try { await roomVoz.localParticipant.unpublishTrack(pub.audioTrack, true); } catch (e) { /* segue */ }
    }
}
function montarMicrofoneDeNovo() {
    return naFilaDoMicrofone(async () => {
        if (!vozConectada()) return null;
        const lp = roomVoz.localParticipant;
        await tirarMicrofonesDaChamada();
        await esperar(150); // dá tempo do Windows soltar o microfone antes de abrir de novo
        const opcoes = opcoesCapturaMicrofone();
        if (opcoes.deviceId && !(await microfoneConectado(opcoes.deviceId))) {
            delete opcoes.deviceId; // o escolhido não está conectado: usa o padrão do Windows por enquanto
            diagMic('o microfone escolhido não está conectado: usando o padrão do Windows');
        }
        await lp.setMicrophoneEnabled(true, opcoes, opcoesPublicacaoAudio());
        await garantirUmMicrofone();
        await aplicarFiltroRuidoNaChamada();
        const nova = lp.getTrackPublication(LivekitClient.Track.Source.Microphone);
        if (nova) vigiarMicrofone(nova);
        return nova && nova.audioTrack;
    });
}

async function aplicarMudancaDeAudio(saidaMudou, micMudou) {
    reaplicandoAudio++;
    try {
        if (saidaMudou) { await roomVoz.switchActiveDevice('audiooutput', prefsAudio.saidaId || 'default'); trocarSaidaDoReforco(); }
        if (micMudou && microfoneAtivo) {
            let trilha = await montarMicrofoneDeNovo();
            // O Windows não aceitou as opções de primeira: tenta mais uma vez.
            if (trilha && trilha.mediaStreamTrack && !capturaConfere(trilha.mediaStreamTrack)) {
                await new Promise((ok) => setTimeout(ok, 400));
                trilha = await montarMicrofoneDeNovo();
            }
            { const r = trilha && trilha.mediaStreamTrack && resumoCaptura(trilha.mediaStreamTrack); if (r) mostrarNotificacao(r, 'info'); }
            const pub = roomVoz.localParticipant.getTrackPublication(LivekitClient.Track.Source.Microphone);
            if (pub && pub.isMuted && pub.audioTrack) await pub.audioTrack.unmute(); // garante que não ficou mudo por acidente
        }
    } catch (err) { mostrarNotificacao('Não consegui aplicar a mudança de áudio: ' + err.message); }
    finally { setTimeout(() => { reaplicandoAudio = Math.max(0, reaplicandoAudio - 1); }, 500); }
}

// ---------- Medidor de nível do microfone ----------
let ctxMedidor = null, fonteMedidor = null, quadroMedidor = 0, analisadorMedidor = null;
function iniciarMedidorMicrofone(stream) {
    pararMedidorMicrofone();
    const barras = ['cfg-medidor-barra', 'efeitos-medidor-barra', 'efeito-medidor-barra'].map((id) => document.getElementById(id)).filter(Boolean);
    if (!barras.length) return;
    try {
        ctxMedidor = new (window.AudioContext || window.webkitAudioContext)();
        fonteMedidor = ctxMedidor.createMediaStreamSource(stream);
        const analisador = ctxMedidor.createAnalyser();
        analisador.fftSize = 2048;
        analisador.smoothingTimeConstant = 0.7;
        analisadorMedidor = analisador;
        fonteMedidor.connect(analisador);
        const dados = new Uint8Array(analisador.fftSize);
        const quadro = () => {
            analisador.getByteTimeDomainData(dados);
            let pico = 0;
            for (let i = 0; i < dados.length; i++) pico = Math.max(pico, Math.abs(dados[i] - 128));
            const largura = Math.min(100, Math.round((pico / 128) * 140)) + '%';
            barras.forEach((b) => { b.style.width = largura; });
            quadroMedidor = requestAnimationFrame(quadro);
        };
        quadro();
    } catch (e) { /* sem medidor: o teste continua funcionando */ }
}
function pararMedidorMicrofone() {
    if (quadroMedidor) cancelAnimationFrame(quadroMedidor);
    quadroMedidor = 0;
    try { if (fonteMedidor) fonteMedidor.disconnect(); } catch (e) {}
    try { if (ctxMedidor) ctxMedidor.close(); } catch (e) {}
    fonteMedidor = null; ctxMedidor = null; analisadorMedidor = null;
    ['cfg-medidor-barra', 'efeitos-medidor-barra', 'efeito-medidor-barra'].forEach((id) => { const b = document.getElementById(id); if (b) b.style.width = '0'; });
}
function atualizarBotaoTesteConfig() {
    for (const id of ['cfg-testar-mic', 'cfg-testar-efeito']) {
        document.getElementById(id).textContent = microfoneTesteAtivo ? '⏹ Parar teste' : '🎧 Testar microfone';
    }
    const o = document.getElementById('efeito-ouvir');
    if (o) { o.textContent = microfoneTesteAtivo ? '⏹ Parar de ouvir' : '🎧 Ouvir com meu microfone'; o.classList.toggle('ativo', microfoneTesteAtivo); }
}

// ---------- Lista de dispositivos ----------
async function preencherDispositivosAudio() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    let lista = [];
    try {
        lista = await navigator.mediaDevices.enumerateDevices();
        // Sem permissão os nomes vêm vazios: pede uma vez (e solta o microfone logo em seguida).
        if (lista.some((d) => d.kind === 'audioinput' && !d.label)) {
            try {
                const s = await navigator.mediaDevices.getUserMedia({ audio: true });
                s.getTracks().forEach((t) => t.stop());
                lista = await navigator.mediaDevices.enumerateDevices();
            } catch (e) { /* sem permissão: segue com nomes genéricos */ }
        }
    } catch (e) { return; }
    const preencher = (selectId, tipo, atual, rotuloPadrao) => {
        const sel = document.getElementById(selectId);
        sel.textContent = '';
        const padrao = document.createElement('option');
        padrao.value = ''; padrao.textContent = rotuloPadrao;
        sel.appendChild(padrao);
        let n = 0;
        lista.filter((d) => d.kind === tipo && d.deviceId !== 'default' && d.deviceId !== 'communications').forEach((d) => {
            n++;
            const o = document.createElement('option');
            o.value = d.deviceId;
            o.textContent = d.label || `${tipo === 'audioinput' ? 'Microfone' : 'Saída'} ${n}`;
            sel.appendChild(o);
        });
        // Dispositivo salvo que não existe mais (fone desconectado): volta pro padrão.
        sel.value = [...sel.options].some((o) => o.value === atual) ? atual : '';
    };
    preencher('cfg-select-entrada', 'audioinput', prefsAudio.microfoneId, 'Padrão do sistema');
    preencher('cfg-select-saida', 'audiooutput', prefsAudio.saidaId, 'Padrão do sistema');
}
if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
    navigator.mediaDevices.addEventListener('devicechange', () => { if (configAberta()) preencherDispositivosAudio(); });
}

// ---------- Abrir / fechar / navegar ----------
const modalConfig = () => document.getElementById('modal-config');
function configAberta() { return modalConfig().style.display === 'flex'; }

function irParaSecaoConfig(nome) {
    document.querySelectorAll('.cfg-item').forEach((b) => b.classList.toggle('ativo', b.dataset.cfg === nome));
    document.querySelectorAll('.cfg-painel').forEach((p) => p.classList.toggle('ativo', p.id === 'cfg-painel-' + nome));
    if (nome === 'voz') preencherDispositivosAudio();
    if (nome === 'privacidade') { carregarOpcaoSustos(); carregarPrivacidade(); }
    if (nome === 'acesso') { irParaAbaAdmin('resumo'); carregarAcesso(false); }
    if (!['voz', 'efeitos', 'efeito'].includes(nome) && microfoneTesteAtivo) pararTesteMicrofone();
    if (nome !== 'efeito' && efeitoEmEdicao) sairDoEditorEfeito();
    if (nome === 'efeito') document.querySelectorAll('.cfg-item').forEach((b) => b.classList.toggle('ativo', b.dataset.cfg === 'efeitos'));
    else { try { localStorage.setItem('estrivisor_config_secao', nome); } catch (e) {} }
    marcarSecaoVista(nome);
    const marcado = document.querySelector('.cfg-item.ativo');
    if (marcado) marcado.scrollIntoView({ block: 'nearest', inline: 'nearest' }); // no celular o menu é uma faixa que rola de lado
    if (nome !== 'busca') { const b = document.getElementById('cfg-busca'); if (b && b.value) b.value = ''; }
    modalConfig().querySelector('.cfg-conteudo').scrollTop = 0;
}

// Selo "novo" nas seções novas: some depois que a pessoa abre a seção uma vez.
function marcarSecaoVista(nome) {
    const selo = document.querySelector(`.cfg-novo[data-novo="${nome}"]`);
    if (selo) { selo.remove(); try { localStorage.setItem('estrivisor_cfg_visto_' + nome, '1'); } catch (e) {} }
}
document.querySelectorAll('.cfg-novo[data-novo]').forEach((selo) => {
    try { if (localStorage.getItem('estrivisor_cfg_visto_' + selo.dataset.novo)) selo.remove(); } catch (e) {}
});

// ---------- Procurar configuração ----------
// Procura nos títulos e nas opções de todas as seções (menos Administração) e leva direto até a opção.
const normalizarBusca = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const NOMES_SECAO_CONFIG = {
    conta: 'Minha conta', privacidade: 'Privacidade', voz: 'Voz e microfone', efeitos: 'Efeitos de voz', video: 'Transmissão',
    flutuante: 'Janela flutuante', aparencia: 'Aparência', som: 'Avisos e sons', geral: 'Geral', sobre: 'Sobre'
};
// Abas que mudaram de lugar: quem tinha a antiga guardada como "última aberta" cai na certa.
const SECAO_ANTIGA = { discord: 'geral' };
function ultimaSecaoConfig() {
    let u = 'conta';
    try { u = localStorage.getItem('estrivisor_config_secao') || 'conta'; } catch (e) { /* sem armazenamento */ }
    u = SECAO_ANTIGA[u] || u;
    return Object.hasOwn(NOMES_SECAO_CONFIG, u) ? u : 'conta';
}
function textoDoAlvo(el) {
    const b = el.matches('label, summary, .cfg-linha-texto') ? el.querySelector('b') : null;
    return ((b || el).textContent || '').replace(/\s+/g, ' ').trim();
}
function procurarConfig(texto) {
    const q = normalizarBusca(texto).trim();
    let painel = document.getElementById('cfg-painel-busca');
    if (!q) {
        if (painel && painel.classList.contains('ativo')) {
            irParaSecaoConfig(ultimaSecaoConfig());
        }
        return;
    }
    if (!painel) {
        painel = document.createElement('section');
        painel.className = 'cfg-painel'; painel.id = 'cfg-painel-busca';
        modalConfig().querySelector('.cfg-conteudo').appendChild(painel);
    }
    const titulo = document.createElement('h2'); titulo.textContent = `Resultados para "${texto.trim()}"`;
    const lista = document.createElement('div'); lista.className = 'busca-resultados';
    const vistos = new Set();
    document.querySelectorAll('.cfg-painel').forEach((p) => {
        const sec = p.id.replace('cfg-painel-', '');
        if (!NOMES_SECAO_CONFIG[sec]) return;
        p.querySelectorAll('label, .cfg-grupo-titulo, .titulo-config, summary, .cfg-linha-texto, .rotulo-config, .cfg-rotulo, button').forEach((alvo) => {
            const t = textoDoAlvo(alvo);
            if (!t || t.length > 90 || !normalizarBusca(t).includes(q)) return;
            if (alvo.closest('[style*="display:none"], [style*="display: none"]')) return;
            const chave = sec + '|' + t;
            if (vistos.has(chave) || vistos.size >= 40) return;
            vistos.add(chave);
            const b = document.createElement('button'); b.type = 'button'; b.textContent = t;
            const onde = document.createElement('span'); onde.textContent = NOMES_SECAO_CONFIG[sec]; b.appendChild(onde);
            b.addEventListener('click', () => irParaConfigAchada(sec, alvo));
            lista.appendChild(b);
        });
    });
    if (!lista.children.length) {
        const nada = document.createElement('div'); nada.className = 'cfg-dica';
        nada.textContent = 'Nada encontrado. Tente outra palavra (ex.: microfone, ruído, tema, transmissão).';
        lista.appendChild(nada);
    }
    painel.replaceChildren(titulo, lista);
    document.querySelectorAll('.cfg-item').forEach((b) => b.classList.remove('ativo'));
    document.querySelectorAll('.cfg-painel').forEach((p) => p.classList.toggle('ativo', p === painel));
    if (microfoneTesteAtivo) pararTesteMicrofone();
    modalConfig().querySelector('.cfg-conteudo').scrollTop = 0;
}
function irParaConfigAchada(sec, alvo) {
    irParaSecaoConfig(sec);
    // abre as caixas (Avançado, grupos da Aparência) que escondem a opção
    for (let d = alvo.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
    const bloco = alvo.closest('label, .cfg-linha, summary, .cfg-grupo, .secao-config') || alvo;
    requestAnimationFrame(() => {
        bloco.scrollIntoView({ block: 'center', behavior: 'auto' });
        bloco.classList.remove('cfg-achado'); void bloco.offsetWidth; bloco.classList.add('cfg-achado');
        setTimeout(() => bloco.classList.remove('cfg-achado'), 2000);
        const campo = alvo.matches('input, select, button') ? alvo : (bloco.querySelector('input, select, textarea') || null);
        if (campo && typeof campo.focus === 'function') campo.focus({ preventScroll: true });
    });
}
{
    const busca = document.getElementById('cfg-busca');
    let espera = 0;
    busca.addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(() => procurarConfig(busca.value), 120); });
    busca.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && busca.value) { e.stopPropagation(); busca.value = ''; procurarConfig(''); }
        if (e.key === 'Enter') { const primeiro = document.querySelector('#cfg-painel-busca .busca-resultados button'); if (primeiro) primeiro.click(); }
    });
}

function preencherContaConfig() {
    const nome = nomeUsuarioAtual || '—';
    document.getElementById('cfg-nome').textContent = nome;
    aplicarAvatar(document.getElementById('cfg-avatar'), obterIdentidadeUsuario() || '', nome, avatarUsuarioAtual || null);
    document.getElementById('cfg-conta-tipo').textContent = contaAtual ? 'Conta do Estrivisor (entrou com o Discord)' : 'Sem conta — modo local';
    document.getElementById('cfg-grupo-sair').style.display = contaAtual ? '' : 'none';
    document.getElementById('cfg-grupo-dados').style.display = contaAtual ? '' : 'none';
    document.getElementById('cfg-codigo-amigo').textContent = amigosEstado.codigo || '—';
}
function preencherControlesAudio() {
    document.getElementById('cfg-mic-ao-entrar').checked = prefsAudio.micAoEntrar !== false;
    document.getElementById('cfg-eco').checked = prefsAudio.eco;
    document.getElementById('cfg-ruido').checked = prefsAudio.ruido;
    document.getElementById('cfg-ganho').checked = prefsAudio.ganho;
    document.getElementById('cfg-qualidade-voz').value = prefsAudio.qualidade;
    document.getElementById('cfg-dtx').checked = prefsAudio.dtx;
    document.getElementById('cfg-red').checked = prefsAudio.red;
    document.getElementById('cfg-ruido-avancado').checked = ruidoAvancadoAtivo();
    document.getElementById('cfg-ruido-avancado').disabled = falhaFiltroRuido;
    document.getElementById('cfg-porta').checked = prefsAudio.porta;
    document.getElementById('cfg-limiar-porta').value = prefsAudio.limiarPorta;
    document.getElementById('cfg-limiar-valor').textContent = prefsAudio.limiarPorta;
    document.getElementById('cfg-linha-limiar').style.display = prefsAudio.porta ? '' : 'none';
    document.getElementById('cfg-limiar-marca').style.display = prefsAudio.porta ? '' : 'none';
    document.getElementById('cfg-limiar-marca').style.left = prefsAudio.limiarPorta + '%';
    popularEfeitosCriados();
    document.getElementById('cfg-efeito-voz').value = prefsAudio.efeito;
    desenharChipsEfeito();
}

function abrirConfig(secao) {
    preencherContaConfig();
    preencherControlesAudio();
    irParaSecaoConfig(Object.hasOwn(NOMES_SECAO_CONFIG, secao || '') ? secao : ultimaSecaoConfig());
    modalConfig().style.display = 'flex';
    window.electronAPI.versaoApp().then((v) => { document.getElementById('cfg-versao').textContent = 'versão ' + v; }).catch(() => {});
}
function fecharConfig() {
    if (microfoneTesteAtivo) pararTesteMicrofone();
    if (efeitoEmEdicao) sairDoEditorEfeito();
    modalConfig().style.display = 'none';
}

document.getElementById('btn-config-usuario').addEventListener('click', () => abrirConfig());
document.getElementById('cfg-fechar').addEventListener('click', fecharConfig);
document.querySelectorAll('.cfg-item').forEach((b) => b.addEventListener('click', () => irParaSecaoConfig(b.dataset.cfg)));
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && configAberta() && document.getElementById('modal-texto').style.display !== 'flex') fecharConfig();
    if ((e.ctrlKey || e.metaKey) && e.key === ',') { e.preventDefault(); configAberta() ? fecharConfig() : abrirConfig(); }
});

document.getElementById('cfg-sair-conta').addEventListener('click', () => { fecharConfig(); document.getElementById('btn-login-sair-conta').click(); });

document.getElementById('cfg-exportar-dados').addEventListener('click', async () => {
    try {
        const r = await window.electronAPI.exportarMeusDados();
        if (r.ok) mostrarNotificacao('Arquivo salvo em: ' + r.arquivo);
        else if (!r.cancelado) mostrarNotificacao('Não consegui exportar: ' + (r.erro || 'erro desconhecido'));
    } catch (e) { mostrarNotificacao('Não consegui exportar os seus dados.'); }
});

document.getElementById('cfg-apagar-conta').addEventListener('click', async () => {
    const r = await pedirTexto({
        titulo: 'Apagar a minha conta?',
        dica: 'Isso apaga as suas mensagens, tira você dos servidores e remove as suas amizades. Não dá para desfazer. Para entrar de novo, o administrador precisa liberar o seu acesso outra vez. Digite APAGAR para confirmar.',
        max: 10, rotuloOk: 'Apagar tudo',
    });
    if (!r) return;
    if (r.texto.trim().toUpperCase() !== 'APAGAR') { mostrarNotificacao('Não apaguei: você precisa digitar APAGAR.'); return; }
    try {
        const res = await window.electronAPI.apagarMinhaConta();
        if (!res.ok) { mostrarNotificacao('Não consegui apagar a conta: ' + (res.erro || 'erro desconhecido')); return; }
    } catch (e) { mostrarNotificacao('Não consegui apagar a conta.'); return; }
    fecharConfig();
    await encerrarContaNoApp();
    mostrarTelaLogin('entrar');
    mostrarNotificacao('Sua conta foi apagada.');
});

// ---------- Eventos dos controles de voz ----------
document.getElementById('cfg-testar-mic').addEventListener('click', alternarTesteMicrofone);
document.getElementById('cfg-testar-efeito').addEventListener('click', alternarTesteMicrofone);
document.getElementById('cfg-select-entrada').addEventListener('change', async (e) => {
    prefsAudio.microfoneId = e.target.value; salvarPreferenciasAudio();
    if (microfoneTesteAtivo) { pararTesteMicrofone(); await alternarTesteMicrofone(); }
    reaplicarAudioNaChamada(false);
});
document.getElementById('cfg-select-saida').addEventListener('change', (e) => {
    prefsAudio.saidaId = e.target.value; salvarPreferenciasAudio();
    if (audioTesteMic && audioTesteMic.setSinkId) audioTesteMic.setSinkId(prefsAudio.saidaId || '').catch(() => {});
    reaplicarAudioNaChamada(true);
});
document.getElementById('cfg-mic-ao-entrar').addEventListener('change', (e) => { prefsAudio.micAoEntrar = e.target.checked; salvarPreferenciasAudio(); });
[['cfg-eco', 'eco'], ['cfg-ruido', 'ruido'], ['cfg-ganho', 'ganho'], ['cfg-dtx', 'dtx'], ['cfg-red', 'red']].forEach(([id, chave]) => {
    document.getElementById(id).addEventListener('change', async (e) => {
        prefsAudio[chave] = e.target.checked; salvarPreferenciasAudio();
        if (microfoneTesteAtivo) { pararTesteMicrofone(); await alternarTesteMicrofone(); }
        reaplicarAudioNaChamada(false, chave === 'dtx' || chave === 'red');
    });
});
// Filtro avançado e porta de ruído: valem na hora, sem reiniciar o teste nem a chamada
// (só ligar/desligar o filtro avançado muda como o microfone é captado, então reinicia).
function atualizarFiltroRuidoAoVivo() {
    salvarPreferenciasAudio();
    preencherControlesAudio();
    if (cadeiaTesteMic) cadeiaTesteMic.ajustar(opcoesFiltroRuido(true));
    aplicarFiltroRuidoNaChamada();
}
document.getElementById('cfg-ruido-avancado').addEventListener('change', async (e) => {
    prefsAudio.ruidoAvancado = e.target.checked; salvarPreferenciasAudio();
    preencherControlesAudio();
    if (microfoneTesteAtivo) { pararTesteMicrofone(); await alternarTesteMicrofone(); }
    reaplicarAudioNaChamada(false);
});
document.getElementById('cfg-porta').addEventListener('change', async (e) => {
    prefsAudio.porta = e.target.checked;
    atualizarFiltroRuidoAoVivo();
    if (microfoneTesteAtivo && !cadeiaTesteMic && filtroRuidoNecessario()) { pararTesteMicrofone(); await alternarTesteMicrofone(); }
});
document.getElementById('cfg-efeito-voz').addEventListener('change', async (e) => {
    prefsAudio.efeito = window.Ruido.efeitoValido(e.target.value);
    atualizarFiltroRuidoAoVivo();
    // Se o teste ou a chamada estavam sem o filtro, ele precisa ser montado agora.
    if (microfoneTesteAtivo && !cadeiaTesteMic && filtroRuidoNecessario()) { pararTesteMicrofone(); await alternarTesteMicrofone(); }
});
document.getElementById('cfg-limiar-porta').addEventListener('input', (e) => {
    prefsAudio.limiarPorta = window.Ruido.limiarValido(e.target.value, 12);
    atualizarFiltroRuidoAoVivo();
});
document.getElementById('cfg-qualidade-voz').addEventListener('change', (e) => {
    prefsAudio.qualidade = BITRATE_VOZ[e.target.value] ? e.target.value : 'alta'; salvarPreferenciasAudio();
    reaplicarAudioNaChamada(false, true);
});

// ---------- Menus do microfone e do fone (setinhas no cartão do usuário) ----------
async function listarDispositivosAudio(tipo) {
    try {
        const lista = await navigator.mediaDevices.enumerateDevices();
        return lista.filter((d) => d.kind === tipo && d.deviceId !== 'default' && d.deviceId !== 'communications');
    } catch (e) { return []; }
}
function escolherDispositivoAudio(entrada, id) {
    if (entrada) prefsAudio.microfoneId = id; else prefsAudio.saidaId = id;
    salvarPreferenciasAudio();
    reaplicarAudioNaChamada(!entrada);
    if (configAberta()) preencherDispositivosAudio();
}
async function abrirMenuDispositivos(tipo, botao) {
    const entrada = tipo === 'audioinput';
    const r = botao.closest('.grupo-icone') ? botao.closest('.grupo-icone').getBoundingClientRect() : botao.getBoundingClientRect();
    const dispositivos = await listarDispositivosAudio(tipo);
    abrirMenu(r.left, r.top, () => {
        const atualId = entrada ? prefsAudio.microfoneId : prefsAudio.saidaId;
        const itens = [{ titulo: entrada ? 'Usar este microfone' : 'Ouvir por' }];
        itens.push({ id: 'padrao', rotulo: 'Padrão do Windows', marcado: atualId === '', mantemAberto: true, acao: () => escolherDispositivoAudio(entrada, '') });
        dispositivos.forEach((d, i) => {
            const nome = (d.label || `${entrada ? 'Microfone' : 'Saída'} ${i + 1}`).slice(0, 44);
            itens.push({ id: 'disp-' + i, rotulo: nome, marcado: atualId === d.deviceId, dica: d.label || '', mantemAberto: true, acao: () => escolherDispositivoAudio(entrada, d.deviceId) });
        });
        itens.push({ separador: true });
        if (entrada) {
            itens.push({ titulo: 'Ajustes rápidos' });
            const ajustes = [
                ['eco', 'Cancelamento de eco', 'Evita que o som dos seus fones ou caixas volte pela sua voz.'],
                ['ruidoAvancado', 'Filtro de ruído avançado', 'Tira barulho de fundo (teclado, ventilador) antes de enviar a sua voz.'],
                ['ganho', 'Volume automático', 'Deixa a sua voz sempre no mesmo volume, aumentando quando você fala baixo.']
            ];
            if (!prefsAudio.ruidoAvancado) ajustes.splice(2, 0, ['ruido', 'Supressão de ruído comum', 'O filtro de ruído mais simples, do próprio Windows/Chromium.']);
            ajustes.forEach(([chave, nome, dica]) => {
                itens.push({
                    id: 'proc-' + chave, rotulo: nome, dica, chave: Boolean(prefsAudio[chave]), mantemAberto: true,
                    acao: async () => {
                        prefsAudio[chave] = !prefsAudio[chave]; salvarPreferenciasAudio(); preencherControlesAudio();
                        if (microfoneTesteAtivo) { pararTesteMicrofone(); await alternarTesteMicrofone(); }
                        reaplicarAudioNaChamada(false);
                    }
                });
            });
            itens.push({ id: 'efeito', rotulo: '🎭 Efeito de voz: ' + nomeDoEfeito(prefsAudio.efeito), submenu: itensEfeitoDeVoz });
            itens.push({ separador: true });
            itens.push({ id: 'testar', rotulo: microfoneTesteAtivo ? '⏹ Parar o teste do microfone' : '🎧 Testar o microfone (ouvir a sua voz)', mantemAberto: true, acao: () => alternarTesteMicrofone() });
        } else {
            if (vozConectada()) itens.push({ id: 'refazer-audio', rotulo: '🔄 Não ouço alguém: refazer o áudio', dica: 'Recarrega o som de todo mundo da chamada, sem você sair.', acao: () => refazerAudioDosOutros() });
        }
        itens.push({ id: 'cfg-voz', rotulo: '⚙️ Mais ajustes de voz', acao: () => abrirConfig('voz') });
        return { cabecalho: entrada ? '🎤 Microfone' : '🔊 Saída de áudio', itens };
    });
}
document.getElementById('btn-mic-seta').addEventListener('click', (e) => { e.stopPropagation(); abrirMenuDispositivos('audioinput', e.currentTarget); });
document.getElementById('btn-fone-seta').addEventListener('click', (e) => { e.stopPropagation(); abrirMenuDispositivos('audiooutput', e.currentTarget); });

// ---------- Conexão de voz: ícone de wifi + mini menu com a latência ----------
// A latência (ping) vem das estatísticas do próprio WebRTC; o LiveKit expõe isso por dentro.
// Se alguma versão não expuser, os campos ficam com "—" e o resto continua funcionando.
let ultimaAmostraVoz = null; // { perdidos, recebidos } da leitura anterior (pra calcular a perda recente)
let estatVoz = { rtt: null, perda: null, jitter: null };

async function lerEstatisticasVoz() {
    const sala = roomVoz;
    if (!sala || !vozConectada()) return null;
    const pcm = sala.engine && sala.engine.pcManager;
    const transportes = [pcm && pcm.publisher, pcm && pcm.subscriber].filter((t) => t && typeof t.getStats === 'function');
    let rttPar = null, rttRemoto = null, jitter = null, perdidos = 0, recebidos = 0;
    for (const t of transportes) {
        let rel = null;
        try { rel = await t.getStats(); } catch (e) { continue; }
        if (!rel) continue;
        rel.forEach((r) => {
            if (r.type === 'candidate-pair' && (r.nominated || r.state === 'succeeded') && typeof r.currentRoundTripTime === 'number') {
                rttPar = rttPar === null ? r.currentRoundTripTime : Math.min(rttPar, r.currentRoundTripTime);
            }
            if (r.type === 'remote-inbound-rtp' && typeof r.roundTripTime === 'number') rttRemoto = r.roundTripTime;
            if (r.type === 'inbound-rtp' && r.kind === 'audio') {
                perdidos += r.packetsLost || 0; recebidos += r.packetsReceived || 0;
                if (typeof r.jitter === 'number') jitter = Math.max(jitter || 0, r.jitter * 1000);
            }
        });
    }
    const seg = rttPar !== null ? rttPar : rttRemoto;
    let perda = null;
    if (ultimaAmostraVoz) {
        const dp = perdidos - ultimaAmostraVoz.perdidos, dr = recebidos - ultimaAmostraVoz.recebidos;
        if (dp >= 0 && dr >= 0 && dp + dr > 0) perda = (dp / (dp + dr)) * 100;
        else if (dp === 0 && dr === 0) perda = estatVoz.perda;
    }
    ultimaAmostraVoz = { perdidos, recebidos };
    return { rtt: seg === null ? null : Math.round(seg * 1000), perda, jitter: jitter === null ? null : Math.round(jitter) };
}

function nivelDaConexao(e) {
    if (avisoConexaoVoz) return 'desconhecida';
    if (!e || e.rtt === null) return 'desconhecida';
    let n = e.rtt < 80 ? 'otima' : e.rtt < 150 ? 'boa' : e.rtt < 250 ? 'regular' : 'ruim';
    const ordem = ['otima', 'boa', 'regular', 'ruim'];
    const piso = e.perda !== null && e.perda > 10 ? 'ruim' : (e.perda !== null && e.perda > 4 ? 'regular' : 'otima');
    if (ordem.indexOf(piso) > ordem.indexOf(n)) n = piso;
    return n;
}
const ROTULO_NIVEL = { otima: 'Ótima', boa: 'Boa', regular: 'Regular', ruim: 'Ruim', desconhecida: 'Medindo...' };
const DICA_NIVEL = {
    otima: 'Sua conexão está ótima.',
    boa: 'Boa conexão para voz e transmissão.',
    regular: 'A conexão está oscilando. Se a voz picotar, aproxime-se do roteador ou use cabo.',
    ruim: 'Conexão ruim: a voz pode falhar. Tente cabo de rede, feche downloads ou reduza a qualidade da transmissão.',
    desconhecida: ''
};

function desenharConexaoVoz() {
    const nivel = nivelDaConexao(estatVoz);
    document.getElementById('btn-conexao').dataset.nivel = nivel;
    document.getElementById('pop-latencia').textContent = estatVoz.rtt === null ? '—' : estatVoz.rtt + ' ms';
    document.getElementById('pop-qualidade').textContent = ROTULO_NIVEL[nivel];
    document.getElementById('pop-perda').textContent = estatVoz.perda === null ? '—' : estatVoz.perda.toFixed(1).replace('.', ',') + '%';
    document.getElementById('pop-jitter').textContent = estatVoz.jitter === null ? '—' : estatVoz.jitter + ' ms';
    document.getElementById('pop-dica').textContent = DICA_NIVEL[nivel];
}

let medindoVoz = false;
async function atualizarConexaoVoz() {
    if (medindoVoz) return;
    if (!vozConectada()) {
        ultimaAmostraVoz = null;
        estatVoz = { rtt: null, perda: null, jitter: null };
        desenharConexaoVoz();
        return;
    }
    medindoVoz = true;
    try {
        const e = await lerEstatisticasVoz();
        if (e) estatVoz = e;
    } catch (err) { /* sem estatísticas: mantém o último valor */ }
    medindoVoz = false;
    desenharConexaoVoz();
}
setInterval(atualizarConexaoVoz, 2000);

const popoverConexao = () => document.getElementById('popover-conexao');
function fecharPopoverConexao() { popoverConexao().style.display = 'none'; }
document.getElementById('pop-fechar').addEventListener('click', fecharPopoverConexao);
document.getElementById('btn-conexao').addEventListener('click', (e) => {
    e.stopPropagation(); // não deixa o clique "entrar" no canal de voz pelo cartão
    const pop = popoverConexao();
    if (pop.style.display === 'flex') return fecharPopoverConexao();
    const r = e.currentTarget.getBoundingClientRect();
    pop.style.left = Math.max(10, Math.min(r.left, window.innerWidth - 260)) + 'px';
    pop.style.bottom = (window.innerHeight - r.top + 8) + 'px';
    pop.style.top = 'auto';
    pop.style.display = 'flex';
    desenharConexaoVoz();
    atualizarConexaoVoz();
});
document.addEventListener('mousedown', (e) => {
    if (popoverConexao().style.display === 'flex' && !popoverConexao().contains(e.target) && !document.getElementById('btn-conexao').contains(e.target)) fecharPopoverConexao();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharPopoverConexao(); });

// ============================================================
// Amigos e mensagens diretas
// ============================================================
let amigosEstado = { codigo: '', amigos: [], recebidos: [], enviados: [] };
let temporizadorAmigos = null;
let abaAmigos = 'amigos';
let dmAtual = null; // { usuario, nome, avatar }

const amigosAbertos = () => document.getElementById('tela-amigos').style.display === 'flex';

function registrarUltimasServidor(servidorId, ultimas) {
    if (!ultimas || typeof ultimas !== 'object') return;
    const mapa = {};
    Object.keys(ultimas).forEach((canalId) => { mapa[chaveCanalTexto(servidorId, canalId)] = ultimas[canalId]; });
    registrarUltimas(mapa);
    atualizarBadges();
}

async function carregarAmigos() {
    if (!obterIdentidadeUsuario()) return;
    try {
        const d = await api('GET', '/amigos');
        amigosEstado = {
            codigo: String(d.codigo || ''),
            amigos: Array.isArray(d.amigos) ? d.amigos : [],
            recebidos: Array.isArray(d.recebidos) ? d.recebidos : [],
            enviados: Array.isArray(d.enviados) ? d.enviados : []
        };
        const mapa = {};
        amigosEstado.amigos.forEach((a) => { mapa[chaveDmLocal(a.usuario)] = a.ultimaDm || 0; });
        registrarUltimas(mapa);
        document.getElementById('cfg-codigo-amigo').textContent = amigosEstado.codigo || '—';
        if (amigosAbertos()) renderizarAmigos();
        assinaturaBadges = ''; // força o redesenho (mudou a lista de amigos ou os pedidos)
        atualizarBadges();
    } catch (err) { /* sem conta ou servidor fora do ar: tenta de novo no próximo ciclo */ }
}
function iniciarAmigos() {
    pararAmigos();
    carregarAmigos();
    iniciarAcesso();
    iniciarAvisosDaConta();
    carregarPrivacidade();
    temporizadorAmigos = setInterval(carregarAmigos, 10000);
}
function pararAmigos() {
    qualidadeConta = null;
    acessoAdmin = false; pararAcesso();
    pararAvisosDaConta();
    if (temporizadorAmigos) { clearInterval(temporizadorAmigos); temporizadorAmigos = null; }
    amigosEstado = { codigo: '', amigos: [], recebidos: [], enviados: [] };
    dmAtual = null;
}


// ============================================================
// Termos de uso (aceite) e denúncias
// ============================================================
const VERSAO_TERMOS_APP = 2;   // tem que ser igual à VERSAO_TERMOS do servidor
let termosPendentes = null;

function garantirTermos() {
    return api('GET', '/termos').then((d) => (d.aceito ? true : mostrarTelaTermos(d.versao))).catch(() => true);
}

// Chamado quando o servidor responde "aceite os termos" no meio do uso.
function exigirTermosAgora() {
    if (termosPendentes) return;
    mostrarTelaTermos(VERSAO_TERMOS_APP).then((ok) => { if (ok) { carregarMeusServidores(); iniciarAmigos(); } });
}

function mostrarTelaTermos(versaoServidor) {
    if (termosPendentes) return termosPendentes;
    fecharAbertura();
    const tela = document.getElementById('tela-termos');
    const check = document.getElementById('termos-check');
    const aceitar = document.getElementById('termos-aceitar');
    const desatualizado = versaoServidor !== VERSAO_TERMOS_APP;
    const texto = document.getElementById('termos-texto');
    const aviso = document.getElementById('termos-aviso');
    check.checked = false;
    aceitar.disabled = true;
    texto.scrollTop = 0;
    const conferirLeitura = () => {
        const leu = texto.scrollHeight - texto.scrollTop - texto.clientHeight < 8;
        check.disabled = desatualizado || !leu;
        aviso.style.display = leu ? 'none' : '';
    };
    texto.onscroll = conferirLeitura;
    document.getElementById('termos-versao').textContent = desatualizado
        ? 'Os termos foram atualizados. Instale a versão mais nova do Estrivisor para continuar.'
        : `Termos, versão ${VERSAO_TERMOS_APP}.`;
    tela.style.display = 'flex';
    conferirLeitura();
    termosPendentes = new Promise((resolve) => {
        const fechar = (resultado) => {
            tela.style.display = 'none';
            check.onchange = aceitar.onclick = document.getElementById('termos-sair').onclick = texto.onscroll = null;
            termosPendentes = null;
            resolve(resultado);
        };
        check.onchange = () => { aceitar.disabled = !check.checked || desatualizado; };
        aceitar.onclick = async () => {
            aceitar.disabled = true;
            try {
                await api('POST', '/termos/aceitar', { versao: VERSAO_TERMOS_APP, maior18: true });
                fechar(true);
            } catch (err) { aceitar.disabled = false; mostrarNotificacao('Não consegui registrar o aceite: ' + err.message); }
        };
        document.getElementById('termos-sair').onclick = async () => {
            try { await window.electronAPI.sairDaConta(); } catch (e) { /* sai mesmo assim */ }
            fechar(false);
            await encerrarContaNoApp();
            mostrarTelaLogin('entrar');
        };
    });
    return termosPendentes;
}

const MOTIVOS_DENUNCIA = {
    assedio: 'Assédio / ameaça', 'sexual-menores': 'Conteúdo sexual com menores', golpe: 'Golpe / fraude',
    pirataria: 'Pirataria', ilegal: 'Atividade ilegal', outro: 'Outro'
};

function itemDenunciar(usuario, nome) {
    if (usuario === obterIdentidadeUsuario()) return { separador: true };
    return { id: 'denunciar', rotulo: '🚩 Denunciar', perigo: true, acao: () => abrirDenuncia({ titulo: `Denunciar ${nome}`, corpo: { tipo: 'pessoa', alvo: usuario } }) };
}

function denunciarMensagem(m, caminho) {
    let corpo = null;
    const canal = /^\/servidores\/([^/]+)\/canais\/([^/]+)\/mensagens/.exec(caminho || '');
    const dm = /^\/dm\/([^/]+)\/mensagens/.exec(caminho || '');
    if (canal) corpo = { tipo: 'mensagem', origem: 'canal', servidorId: canal[1], canalId: canal[2], seq: m.seq };
    else if (dm) corpo = { tipo: 'mensagem', origem: 'dm', outro: decodeURIComponent(dm[1]), seq: m.seq };
    if (!corpo) return;
    abrirDenuncia({ titulo: `Denunciar mensagem de ${m.nome || 'alguém'}`, dica: 'O administrador vai ler esta mensagem e as que vieram antes e depois dela.', corpo });
}

function abrirDenuncia({ titulo, dica = '', corpo }) {
    const modal = document.getElementById('modal-denuncia');
    document.getElementById('denuncia-titulo').textContent = titulo;
    document.getElementById('denuncia-dica').textContent = dica;
    document.getElementById('denuncia-motivo').value = 'assedio';
    document.getElementById('denuncia-detalhe').value = '';
    modal.style.display = 'flex';
    const enviar = document.getElementById('denuncia-enviar');
    const fechar = () => { modal.style.display = 'none'; enviar.onclick = null; document.getElementById('denuncia-cancelar').onclick = null; };
    document.getElementById('denuncia-cancelar').onclick = fechar;
    enviar.onclick = async () => {
        enviar.disabled = true;
        try {
            await api('POST', '/denuncias', { ...corpo, motivo: document.getElementById('denuncia-motivo').value, detalhe: document.getElementById('denuncia-detalhe').value });
            fechar();
            mostrarNotificacao('Denúncia enviada. Obrigado por avisar.', 'info');
        } catch (err) { mostrarNotificacao('Não consegui enviar a denúncia: ' + err.message); }
        enviar.disabled = false;
    };
}

// ============================================================
// Administração (só administrador): pedidos, pessoas, servidores, denúncias e histórico
// ============================================================
let acessoAdmin = false;
let acessoPedidosVistos = null;
let temporizadorAcesso = null;
let abaAdmin = 'resumo'; let contadoresAdmin = { pedidos: 0, denuncias: 0 };
const ROTULOS_ACAO = {
    liberar: 'liberou', negar: 'negou o pedido de', 'remover-acesso': 'removeu o acesso de', suspender: 'suspendeu', banir: 'baniu',
    'desfazer-punicao': 'desfez a punição de', 'apagar-servidor': 'apagou um servidor de',
    'denuncia-ignorar': 'ignorou uma denúncia contra', 'denuncia-remover-mensagem': 'removeu uma mensagem de',
    'denuncia-suspender': 'suspendeu (denúncia)', 'denuncia-banir': 'baniu (denúncia)',
    'gerar-chaves': 'gerou chaves de qualidade', 'ativar-chave': 'ativou uma chave de qualidade', 'apagar-chave': 'apagou uma chave não usada',
    'revogar-qualidade': 'revogou a qualidade de',
    'liberar-por-id': 'liberou pelo ID', 'encerrar-sessoes': 'encerrou as sessões de', advertir: 'advertiu', 'qualidade-acima': 'notou qualidade acima do permitido de',
    'aviso-geral': 'publicou um aviso geral', 'tirar-aviso-geral': 'tirou o aviso geral', 'tirar-da-chamada': 'tirou da chamada',
    'expulsar-do-servidor': 'expulsou de um servidor', 'liberar-volta-ao-servidor': 'liberou a volta a um servidor de', 'trocar-dono-do-servidor': 'passou um servidor para',
    'compactar-imagens': 'compactou imagens', 'mudar-configuracao': 'mudou uma configuração', 'ligar-recurso': 'ligou um recurso', 'desligar-recurso': 'desligou um recurso',
    'tornar-moderador': 'tornou moderador', 'tirar-moderador': 'tirou de moderador', 'apagou-a-propria-conta': 'apagou a própria conta', pioneiros: 'confirmou a lista de pioneiros'
};
let papelAdmin = 'admin';            // 'admin' ou 'moderador' (o servidor diz)
const filtroAdmin = {};              // texto da busca de cada aba

function textoSeguro(t) { const d = document.createElement('div'); d.textContent = String(t == null ? '' : t); return d.innerHTML; }
const dataHora = (ts) => ts ? new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';

function linhaAdmin({ usuario, avatar, titulo, selos = [], sub = '', botoes = [] }) {
    const li = document.createElement('div');
    li.className = 'acesso-linha';
    const img = document.createElement('span');
    img.className = 'avatar-participante';
    if (usuario) aplicarAvatar(img, usuario, titulo, urlAvatarSegura(avatar));
    else img.style.display = 'none';
    const info = document.createElement('div');
    info.className = 'acesso-info';
    info.innerHTML = `<b>${textoSeguro(titulo)}${selos.map((s) => `<span class="selo ${s.tom || ''}">${textoSeguro(s.texto)}</span>`).join('')}</b><span>${textoSeguro(sub)}</span>`;
    const bt = document.createElement('div');
    bt.className = 'acesso-botoes';
    botoes.forEach((b) => { const el = document.createElement('button'); el.textContent = b.texto; if (b.perigo) el.className = 'cfg-btn-perigo'; if (b.classe) el.className = b.classe; if (b.dica) { el.title = b.dica; el.setAttribute('aria-label', b.dica); } el.onclick = b.acao; bt.appendChild(el); });
    li.append(img, info, bt);
    return li;
}

function vazioAdmin(texto) { const d = document.createElement('div'); d.className = 'acesso-vazio'; d.textContent = texto; return d; }

function atualizarContadoresAdmin(d) {
    const p = d.pedidos.length, n = d.denunciasAbertas || 0;
    const c = document.getElementById('cfg-badge-acesso');
    contadoresAdmin = { pedidos: p, denuncias: n }; desenharAbasAdmin();
    c.textContent = p + n; c.style.display = p + n ? '' : 'none';
}

async function carregarAcesso(avisar) {
    try {
        const d = await api('GET', '/admin/acesso');
        d.pedidos = Array.isArray(d.pedidos) ? d.pedidos : [];
        acessoAdmin = true;
        papelAdmin = d.papel === 'moderador' ? 'moderador' : 'admin';
        abaAdmin = window.Administracao.abaPermitida(abaAdmin, papelAdmin);
        document.getElementById('cfg-item-acesso').style.display = '';
        atualizarContadoresAdmin(d);
        const ids = new Set(d.pedidos.map((p) => p.usuario));
        if (avisar && acessoPedidosVistos) {
            const novos = d.pedidos.filter((p) => !acessoPedidosVistos.has(p.usuario));
            if (novos.length) mostrarNotificacao(`${novos[0].nome || 'Alguém'} pediu acesso ao Estrivisor. Veja em Configurações > Administração.`, 'info');
        }
        acessoPedidosVistos = ids;
        const focado = document.activeElement;
        const conteudo = document.getElementById('adm-conteudo');
        // Não rouba o foco de quem está digitando, nem apaga o que já foi escrito ou arrumado e ainda não foi salvo.
        const digitando = Boolean(focado && /^(INPUT|TEXTAREA|SELECT)$/.test(focado.tagName) && conteudo.contains(focado))
            || [...conteudo.querySelectorAll('input[type=text]:not(.adm-busca), textarea')].some((c) => c.value.trim() !== '')
            || ['aovivo', 'avisos', 'espaco', 'sistema', 'pioneiros'].includes(abaAdmin);
        if (!digitando && modalConfig().style.display === 'flex' && document.getElementById('cfg-painel-acesso').classList.contains('ativo')) desenharAbaAdmin(d);
    } catch (err) {
        if (err.status === 403) { acessoAdmin = false; pararAcesso(); }
    }
}

function irParaAbaAdmin(aba) {
    abaAdmin = window.Administracao.abaPermitida(aba, papelAdmin);
    document.getElementById('adm-dica').textContent = '';
    document.getElementById('adm-conteudo').replaceChildren(vazioAdmin('Carregando...'));
    desenharAbasAdmin();
    desenharAbaAdmin();
}
// As abas de cima (grupos) e, quando o grupo tem mais de uma, a segunda linha.
function desenharAbasAdmin() {
    const grupos = window.Administracao.gruposPara(papelAdmin); const conta = (id) => contadoresAdmin[id] || 0;
    const atual = grupos.find((g) => g.abas.some((a) => a.id === abaAdmin)) || grupos[0];
    const botao = (nome, ativa, n, aba) => {
        const b = elemento('button', ativa ? 'ativa' : '', nome); b.type = 'button'; b.dataset.aba = aba; b.setAttribute('aria-pressed', String(ativa));
        if (n) b.appendChild(elemento('span', 'adm-contador', String(n)));
        b.addEventListener('click', () => irParaAbaAdmin(aba)); return b;
    };
    document.getElementById('adm-abas').replaceChildren(...grupos.map((g) => botao(g.nome, g === atual, g.id === 'resumo' ? conta('pedidos') + conta('denuncias') : 0, g.abas[0].id)));
    document.getElementById('adm-subabas').replaceChildren(...(atual.abas.length > 1 ? atual.abas.map((a) => botao(a.nome, a.id === abaAdmin, conta(a.id), a.id)) : []));
}

async function desenharAbaAdmin(dadosAcesso) {
    const alvo = document.getElementById('adm-conteudo');
    const dica = document.getElementById('adm-dica');
    const minha = abaAdmin;
    try {
        const nova = document.createElement('div');
        nova.className = 'acesso-lista';
        if (minha === 'resumo') {
            dica.textContent = '';
            await desenharAbaResumo(nova, dadosAcesso);
        } else if (minha === 'pedidos') {
            dica.textContent = 'Quem tenta entrar sem estar liberado aparece aqui. Só libere quem você conhece e sabe que é maior de 18 anos.';
            const d = dadosAcesso || await api('GET', '/admin/acesso');
            if (!d.pedidos.length) nova.appendChild(vazioAdmin('Nenhum pedido no momento.'));
            d.pedidos.forEach((p) => nova.appendChild(linhaAdmin({
                usuario: p.usuario, avatar: p.avatar, titulo: p.nome || p.usuario, sub: `${String(p.usuario).replace('discord:', 'ID ')} · pediu em ${dataHora(p.ts)}`,
                botoes: [
                    { texto: 'Liberar', classe: 'bom', acao: () => agirAdmin('POST', '/admin/acesso/autorizar', { usuario: p.usuario }) },
                    { texto: 'Negar', acao: () => agirAdmin('POST', '/admin/acesso/negar', { usuario: p.usuario }) },
                    papelAdmin === 'admin' ? { texto: 'Banir', perigo: true, acao: () => punirPessoa(p, 'ban') } : null
                ].filter(Boolean)
            })));
            if (papelAdmin === 'admin') nova.append(subtituloAdmin('Liberar sem a pessoa pedir'), formLiberarPorId()); // só do administrador
        } else if (minha === 'pessoas') {
            dica.textContent = 'Todas as pessoas com acesso. Suspender tem data de fim; banir vale até você desfazer.';
            const d = await api('GET', '/admin/pessoas');
            if (!d.pessoas.length) nova.appendChild(vazioAdmin('Ninguém ainda.'));
            d.pessoas.forEach((p) => {
                const selos = [];
                if (p.admin) selos.push({ texto: 'admin', tom: 'bom' });
                if (p.online) selos.push({ texto: 'online', tom: 'bom' });
                if (p.estado === 'banido') selos.push({ texto: 'banido', tom: 'ruim' });
                if (p.estado === 'suspenso') selos.push({ texto: 'suspenso até ' + dataHora(p.punicao && p.punicao.ate), tom: 'ruim' });
                if (p.estado === 'removido') selos.push({ texto: 'sem acesso', tom: 'ruim' });
                if (!p.aceite) selos.push({ texto: 'sem aceite dos termos' });
                if (p.moderador) selos.push({ texto: 'moderador', tom: 'bom' });
                // Na linha fica só o que se usa sempre; o resto está no "..." (e punir nunca fica a um clique de distância).
                const botoes = []; const mais = [];
                const punido = p.estado === 'banido' || p.estado === 'suspenso';
                if (!p.admin && papelAdmin === 'admin') {
                    if (punido) botoes.push({ texto: 'Desfazer punição', acao: () => agirAdmin('POST', '/admin/desfazer-punicao', { usuario: p.usuario }) });
                    else if (p.estado === 'removido') botoes.push({ texto: 'Liberar', classe: 'bom', acao: () => agirAdmin('POST', '/admin/acesso/autorizar', { usuario: p.usuario }) });
                }
                botoes.push({ texto: 'Ficha', acao: () => abrirFichaAdmin(p.usuario) });
                if (p.online && p.estado === 'ok' && p.usuario !== obterIdentidadeUsuario()) mais.push({ id: 'susto', rotulo: '😱 Mandar susto', acao: () => abrirEnviarSusto({ usuario: p.usuario, nome: p.nome || p.usuario }) });
                if (!p.admin && p.estado === 'ok' && (papelAdmin === 'admin' || !p.moderador)) mais.push({ id: 'advertir', rotulo: '⚠️ Advertir', acao: () => advertirPessoa(p) });
                if (!p.admin && papelAdmin === 'admin' && !punido && p.estado !== 'removido') {
                    if (mais.length) mais.push({ separador: true });
                    mais.push({ id: 'suspender', rotulo: 'Suspender', perigo: true, acao: () => punirPessoa(p, 'suspensao') }, { id: 'banir', rotulo: 'Banir', perigo: true, acao: () => punirPessoa(p, 'ban') }, { id: 'remover', rotulo: 'Remover acesso', perigo: true, acao: () => removerAcesso(p) });
                }
                if (mais.length) botoes.push({ texto: '⋯', classe: 'mais', dica: 'Mais opções de ' + (p.nome || 'pessoa'), acao: (e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); abrirMenu(r.right, r.bottom + 4, () => ({ cabecalho: p.nome || p.usuario, itens: mais })); } });
                nova.appendChild(linhaAdmin({
                    usuario: p.usuario, avatar: p.avatar, titulo: p.nome, selos,
                    sub: `${String(p.usuario).replace('discord:', 'ID ')} · última vez: ${p.online ? 'agora' : dataHora(p.ultimaVez)} · liberado em ${dataHora(p.desde)} · servidores: ${p.servidores.length ? p.servidores.join(', ') : 'nenhum'}${p.aceite ? ' · termos v' + p.aceite.versao + ' em ' + dataHora(p.aceite.ts) : ''}${p.punicao && p.punicao.motivo ? ' · motivo: ' + p.punicao.motivo : ''}`,
                    botoes
                }));
            });
        } else if (minha === 'servidores') {
            dica.textContent = 'Todos os servidores criados. Em Gerenciar você cuida dos membros e pode apagar o servidor.';
            const d = await api('GET', '/admin/servidores');
            if (!d.servidores.length) nova.appendChild(vazioAdmin('Nenhum servidor criado.'));
            d.servidores.forEach((s) => nova.appendChild(linhaAdmin({
                titulo: s.nome, sub: `Dono: ${s.donoNome || s.dono} · ${window.Administracao.plural(s.membros, 'membro', 'membros')} · ${window.Administracao.plural(s.canais, 'canal', 'canais')} · criado em ${dataHora(s.criadoEm)}`,
                botoes: [{ texto: 'Gerenciar', acao: () => abrirServidorAdmin(s.id) }]
            })));
        } else if (minha === 'denuncias') {
            dica.textContent = 'Você só vê o trecho que a pessoa denunciou, nada além disso.';
            const d = await api('GET', '/admin/denuncias');
            if (!d.denuncias.length) nova.appendChild(vazioAdmin('Nenhuma denúncia.'));
            [...d.denuncias].sort((a, b) => (a.estado === 'aberta' ? 0 : 1) - (b.estado === 'aberta' ? 0 : 1) || b.id - a.id).forEach((x) => nova.appendChild(cartaoDenuncia(x)));
        } else if (minha === 'chaves') {
            dica.textContent = 'Chaves liberam qualidades acima de 720p30. Cada chave vale para uma conta. O texto da chave só aparece uma vez, quando você gera: copie na hora.';
            const d = await api('GET', '/admin/chaves');
            desenharAbaChaves(nova, d);
        } else if (minha === 'aovivo') {
            dica.textContent = 'Quem está em cada chamada neste momento. Tirar alguém só desconecta da chamada: a pessoa pode entrar de novo.';
            await desenharAbaAoVivo(nova);
        } else if (minha === 'avisos') {
            dica.textContent = 'Uma mensagem sua que aparece no topo do app de todo mundo (manutenção, novidade, recado).';
            await desenharAbaAvisos(nova);
        } else if (minha === 'espaco') {
            dica.textContent = 'Quanto cada servidor ocupa em imagens e sons. Compactar troca as imagens originais pela versão reduzida: nada some, só perde qualidade.';
            await desenharAbaEspaco(nova);
        } else if (minha === 'pioneiros') {
            dica.textContent = 'Os primeiros membros ganham a medalha de Pioneiro com um número. Confira a ordem, tire quem não deve estar e confirme. Dá para corrigir depois.';
            await desenharAbaPioneiros(nova);
        } else if (minha === 'sistema') {
            dica.textContent = 'Ajustes que valem na hora, sem mexer no servidor. Em branco = usa o que está no arquivo de configuração.';
            await desenharAbaSistema(nova);
        } else {
            dica.textContent = 'Tudo o que foi feito pelo painel, do mais novo para o mais antigo.';
            const d = await api('GET', '/admin/historico');
            if (!d.historico.length) nova.appendChild(vazioAdmin('Ainda não há registros.'));
            d.historico.forEach((h) => nova.appendChild(linhaAdmin({
                titulo: `${h.porNome || h.por} ${ROTULOS_ACAO[h.acao] || h.acao}${h.alvoNome ? ' ' + h.alvoNome : ''}`, sub: `${dataHora(h.ts)}${h.detalhe ? ' · ' + h.detalhe : ''}`
            })));
        }
        if (minha !== abaAdmin) return; // trocou de aba enquanto carregava
        if (['pessoas', 'servidores', 'historico'].includes(minha)) porBuscaAdmin(nova, minha);
        alvo.replaceChildren(...nova.childNodes);
    } catch (err) {
        if (minha === abaAdmin) { alvo.replaceChildren(vazioAdmin('Não consegui carregar: ' + err.message)); }
    }
}


// ============================================================
// Administração, parte 2: busca, liberar por ID, ficha da pessoa, advertência, aviso geral, chamadas ao vivo,
// gerenciar servidor por dentro, espaço, configurações ao vivo, interruptores e moderadores.
// ============================================================
const semAcento = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function botaoAdmin(texto, acao, perigo) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = texto;
    if (perigo) b.className = 'cfg-btn-perigo';
    b.addEventListener('click', acao);
    return b;
}
function subtituloAdmin(texto) { const d = document.createElement('div'); d.className = 'adm-subtitulo'; d.textContent = texto; return d; }
const tamanhoAdmin = (bytes) => (bytes >= 1073741824 ? (bytes / 1073741824).toFixed(2).replace('.', ',') + ' GB' : bytes >= 1048576 ? (bytes / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.round(bytes / 1024) + ' KB');
function duracaoAdmin(seg) { const h = Math.floor(seg / 3600), m = Math.floor((seg % 3600) / 60); return h ? `${h} h ${m} min` : `${m} min`; }

// Campo de busca no topo da lista: esconde as linhas que não têm o texto digitado.
function porBuscaAdmin(nova, aba) {
    const campo = document.createElement('input');
    campo.type = 'text'; campo.className = 'adm-busca'; campo.placeholder = '🔎 Buscar nesta lista...'; campo.maxLength = 60;
    campo.value = filtroAdmin[aba] || '';
    const aplicar = (raiz) => {
        const q = semAcento(campo.value.trim());
        raiz.querySelectorAll(':scope > .acesso-linha').forEach((l) => { l.style.display = !q || semAcento(l.textContent).includes(q) ? '' : 'none'; });
    };
    campo.addEventListener('input', () => { filtroAdmin[aba] = campo.value; aplicar(campo.parentElement); });
    nova.insertBefore(campo, nova.firstChild);
    aplicar(nova);
}

// Pedidos: liberar alguém direto pelo ID do Discord, sem a pessoa precisar pedir antes.
function formLiberarPorId() {
    const f = document.createElement('div'); f.className = 'adm-form';
    const id = document.createElement('input'); id.type = 'text'; id.placeholder = 'ID do Discord (só números)'; id.maxLength = 25; id.style.flex = '1 1 180px';
    const nome = document.createElement('input'); nome.type = 'text'; nome.placeholder = 'Nome (pra você reconhecer)'; nome.maxLength = 40; nome.style.flex = '1 1 160px';
    f.append(id, nome, botaoAdmin('Liberar pelo ID', async () => {
        const v = id.value.replace(/\D/g, '');
        if (v.length < 17 || v.length > 20) return mostrarNotificacao('O ID do Discord tem de 17 a 20 números. No Discord: clique com o botão direito na pessoa > "Copiar ID do usuário" (precisa do Modo desenvolvedor ligado).');
        await agirAdmin('POST', '/admin/acesso/autorizar', { usuario: v, nome: nome.value.trim() });
    }));
    return f;
}

async function advertirPessoa(p) {
    const m = await pedirTexto({ titulo: 'Advertir ' + (p.nome || 'esta pessoa'), dica: 'A pessoa vai ver este texto numa janela e precisa clicar em "Entendi". Fica registrado no histórico e na ficha dela.', max: 400, multilinha: true, rotuloOk: 'Enviar advertência' });
    if (!m || !m.texto.trim()) return;
    try { await api('POST', '/admin/advertir', { usuario: p.usuario, texto: m.texto }); mostrarNotificacao('Advertência enviada.', 'info'); }
    catch (err) { mostrarNotificacao('Não foi possível advertir: ' + err.message); }
}

// ---- Janela de detalhes (ficha da pessoa / servidor por dentro) ----
let detalheAdminAtual = 0;
function abrirDetalheAdmin(titulo) {
    detalheAdminAtual++;
    document.getElementById('adm-detalhe-titulo').textContent = titulo;
    const corpo = document.getElementById('adm-detalhe-corpo');
    corpo.replaceChildren(vazioAdmin('Carregando...'));
    document.getElementById('tela-adm-detalhe').style.display = 'flex';
    return { corpo, id: detalheAdminAtual };
}
function fecharDetalheAdmin() { detalheAdminAtual++; document.getElementById('tela-adm-detalhe').style.display = 'none'; }
document.getElementById('adm-detalhe-fechar').addEventListener('click', fecharDetalheAdmin);
function camposAdmin(pares) {
    const g = document.createElement('div'); g.className = 'adm-campos';
    pares.filter(Boolean).forEach(([rotulo, valor]) => { const c = document.createElement('div'); c.className = 'adm-campo'; const b = document.createElement('b'); b.textContent = rotulo; c.append(b, document.createTextNode(valor === null || valor === undefined || valor === '' ? '—' : String(valor))); g.appendChild(c); });
    return g;
}

async function abrirFichaAdmin(usuario) {
    const { corpo, id } = abrirDetalheAdmin('Ficha da pessoa');
    let d;
    try { d = await api('GET', `/admin/pessoas/${encodeURIComponent(usuario)}`); }
    catch (err) { if (id === detalheAdminAtual) corpo.replaceChildren(vazioAdmin('Não consegui carregar: ' + err.message)); return; }
    if (id !== detalheAdminAtual) return;
    const p = d.pessoa;
    document.getElementById('adm-detalhe-titulo').textContent = 'Ficha: ' + p.nome;
    const recarregar = () => abrirFichaAdmin(usuario);
    const partes = [];
    const estado = p.admin ? 'administrador' : p.moderador ? 'moderador' : p.estado === 'ok' ? 'com acesso' : p.estado === 'banido' ? 'banido' : p.estado === 'suspenso' ? 'suspenso até ' + dataHora(p.punicao && p.punicao.ate) : 'sem acesso';
    partes.push(camposAdmin([
        ['Situação', estado + (p.online ? ' · online agora' : '')],
        ['ID', String(p.usuario).replace('discord:', '')],
        ['Última vez', p.online ? 'agora' : dataHora(p.ultimaVez)],
        ['Liberado em', dataHora(p.liberadoEm) + (p.liberadoPor && p.liberadoPor !== 'migracao' ? ' por ' + p.liberadoPor : '')],
        ['Termos de uso', p.aceite ? `aceitou a versão ${p.aceite.versao} em ${dataHora(p.aceite.ts)}` : 'ainda não aceitou'],
        ['Versão do app', d.app.versao || 'desconhecida'],
        ['Aparelhos logados', d.sessoes.aparelhos],
        ['Dias de uso (últimos 31)', d.app.diasAtivos31],
        ['Tempo em chamada', duracaoAdmin(d.uso.vozSegundos)],
        ['Mensagens enviadas', d.uso.mensagens],
        ['Amigos', d.amigos],
        ['Qualidade de transmissão', d.qualidade.nome + (d.qualidade.ate ? ' até ' + dataHora(d.qualidade.ate) : '')],
        ['Denúncias contra', `${d.denuncias.contra} (${d.denuncias.contraAbertas} aberta(s))`],
        ['Denúncias que fez', d.denuncias.feitas],
        p.punicao ? ['Motivo da punição', p.punicao.motivo] : null,
    ]));
    // Ações
    const acoes = document.createElement('div'); acoes.className = 'adm-form';
    if (!p.admin && p.estado === 'ok' && (papelAdmin === 'admin' || !p.moderador)) acoes.appendChild(botaoAdmin('Advertir', async () => { await advertirPessoa(p); recarregar(); }));
    if (papelAdmin === 'admin') {
        acoes.appendChild(botaoAdmin('Encerrar sessões', async () => {
            const r = await pedirTexto({ titulo: 'Encerrar as sessões de ' + p.nome + '?', dica: 'A pessoa é desconectada de todos os aparelhos e precisa entrar de novo com o Discord. Útil se a conta ou o PC dela foi comprometido.', semCampo: true, rotuloOk: 'Encerrar' });
            if (!r) return;
            try { const x = await api('POST', '/admin/sessoes/encerrar', { usuario: p.usuario }); mostrarNotificacao(`Sessões encerradas (${x.aparelhos} aparelho(s)).`, 'info'); recarregar(); }
            catch (err) { mostrarNotificacao('Não foi possível: ' + err.message); }
        }, true));
        if (!p.admin && p.estado === 'ok' && /^discord:/.test(p.usuario)) {
            acoes.appendChild(botaoAdmin(p.moderador ? 'Tirar de moderador' : 'Tornar moderador', async () => {
                if (!p.moderador) {
                    const r = await pedirTexto({ titulo: 'Tornar ' + p.nome + ' moderador?', dica: 'Moderadores podem: liberar e negar pedidos de acesso, ver a lista de pessoas e as fichas, advertir, cuidar das denúncias (ignorar, remover a mensagem, suspender por até 7 dias) e ver o histórico. Não podem banir, mexer em servidores, chaves, avisos nem no sistema.', semCampo: true, rotuloOk: 'Tornar moderador' });
                    if (!r) return;
                }
                try { if (p.moderador) await api('DELETE', `/admin/moderadores/${encodeURIComponent(p.usuario)}`); else await api('POST', '/admin/moderadores', { usuario: p.usuario }); recarregar(); desenharAbaAdmin(); }
                catch (err) { mostrarNotificacao('Não foi possível: ' + err.message); }
            }));
        }
    }
    if (acoes.childNodes.length) partes.push(acoes);
    // Servidores
    partes.push(subtituloAdmin(`Servidores (${d.servidores.length})`));
    if (!d.servidores.length) partes.push(vazioAdmin('Não está em nenhum servidor.'));
    d.servidores.forEach((s) => partes.push(linhaAdmin({ titulo: s.nome, sub: `${s.papel}${s.apelido && s.apelido !== p.nome ? ' · apelido: ' + s.apelido : ''}`, botoes: papelAdmin === 'admin' ? [{ texto: 'Gerenciar', acao: () => abrirServidorAdmin(s.id) }] : [] })));
    // Notas internas
    partes.push(subtituloAdmin('Notas internas (só a administração vê)'));
    const fNota = document.createElement('div'); fNota.className = 'adm-form';
    const campoNota = document.createElement('input'); campoNota.type = 'text'; campoNota.maxLength = 300; campoNota.placeholder = 'Escreva uma nota sobre esta pessoa...'; campoNota.style.flex = '1 1 240px';
    fNota.append(campoNota, botaoAdmin('Anotar', async () => {
        if (!campoNota.value.trim()) return;
        try { await api('POST', `/admin/pessoas/${encodeURIComponent(usuario)}/notas`, { texto: campoNota.value }); recarregar(); }
        catch (err) { mostrarNotificacao('Não consegui anotar: ' + err.message); }
    }));
    partes.push(fNota);
    d.notas.forEach((n) => partes.push(linhaAdmin({ titulo: n.texto, sub: `${n.porNome || 'administração'} · ${dataHora(n.ts)}`, botoes: papelAdmin === 'admin' ? [{ texto: 'Apagar', perigo: true, acao: async () => {
        try { await api('DELETE', `/admin/pessoas/${encodeURIComponent(usuario)}/notas/${encodeURIComponent(n.id)}`); recarregar(); } catch (err) { mostrarNotificacao('Não consegui apagar: ' + err.message); }
    } }] : [] })));
    // Advertências e histórico
    partes.push(subtituloAdmin(`Advertências (${d.advertencias.length})`));
    if (!d.advertencias.length) partes.push(vazioAdmin('Nenhuma advertência.'));
    d.advertencias.forEach((a) => partes.push(linhaAdmin({ titulo: a.texto, selos: [a.lidaEm ? { texto: 'lida em ' + dataHora(a.lidaEm), tom: 'bom' } : { texto: 'ainda não leu', tom: 'ruim' }], sub: `${a.porNome || 'administração'} · ${dataHora(a.ts)}` })));
    partes.push(subtituloAdmin('Histórico de moderação desta pessoa'));
    if (!d.historico.length) partes.push(vazioAdmin('Nada registrado.'));
    d.historico.forEach((h) => partes.push(linhaAdmin({ titulo: `${h.porNome || h.por} ${ROTULOS_ACAO[h.acao] || h.acao}`, sub: `${dataHora(h.ts)}${h.detalhe ? ' · ' + h.detalhe : ''}` })));
    corpo.replaceChildren(...partes);
}

async function abrirServidorAdmin(servidorId) {
    const { corpo, id } = abrirDetalheAdmin('Servidor');
    let d;
    try { d = await api('GET', `/admin/servidores/${encodeURIComponent(servidorId)}`); }
    catch (err) { if (id === detalheAdminAtual) corpo.replaceChildren(vazioAdmin('Não consegui carregar: ' + err.message)); return; }
    if (id !== detalheAdminAtual) return;
    const s = d.servidor;
    document.getElementById('adm-detalhe-titulo').textContent = 'Servidor: ' + s.nome;
    const recarregar = () => { abrirServidorAdmin(servidorId); desenharAbaAdmin(); };
    const fazer = async (metodo, caminho, corpoPedido) => { try { await api(metodo, caminho, corpoPedido); recarregar(); } catch (err) { mostrarNotificacao('Não foi possível: ' + err.message); } };
    const partes = [camposAdmin([['Criado em', dataHora(s.criadoEm)], ['Membros', s.membros.length], ['Canais', s.canais.length], ['Convites ativos', s.convitesAtivos]])];
    partes.push(subtituloAdmin(`Membros (${s.membros.length})`));
    s.membros.forEach((m) => {
        const botoes = [{ texto: 'Ficha', acao: () => abrirFichaAdmin(m.usuario) }];
        if (!m.dono) {
            botoes.push({ texto: 'Tornar dono', acao: async () => {
                const r = await pedirTexto({ titulo: `Passar "${s.nome}" para ${m.conta || m.apelido}?`, dica: 'O dono atual vira membro comum. Só funciona se essa pessoa ainda não for dona de outro servidor.', semCampo: true, rotuloOk: 'Trocar o dono' });
                if (r) fazer('POST', `/admin/servidores/${encodeURIComponent(s.id)}/transferir`, { novoDono: m.usuario });
            } });
            botoes.push({ texto: 'Expulsar', perigo: true, acao: async () => {
                const r = await pedirTexto({ titulo: `Expulsar ${m.conta || m.apelido} de "${s.nome}"?`, dica: 'A pessoa sai do servidor e não volta com convite até alguém liberar.', semCampo: true, rotuloOk: 'Expulsar' });
                if (r) fazer('POST', `/admin/servidores/${encodeURIComponent(s.id)}/expulsar`, { alvo: m.usuario });
            } });
        }
        partes.push(linhaAdmin({ titulo: m.conta || m.apelido, selos: [m.dono ? { texto: '👑 dono', tom: 'bom' } : null, m.online ? { texto: 'online', tom: 'bom' } : null].filter(Boolean), sub: `${m.apelido && m.apelido !== m.conta ? 'apelido: ' + m.apelido + ' · ' : ''}entrou em ${dataHora(m.entrouEm)}`, botoes }));
    });
    partes.push(subtituloAdmin(`Canais (${s.canais.length})`));
    s.canais.forEach((c) => partes.push(linhaAdmin({ titulo: (c.tipo === 'voz' ? '🔊 ' : '# ') + c.nome, sub: c.tipo === 'voz' ? (c.aprovacao ? 'voz · entrada com aprovação' : 'voz') : `texto · ${c.mensagens || 0} mensagem(ns) já enviadas` })));
    if (s.banidos.length) {
        partes.push(subtituloAdmin(`Expulsos que não podem voltar (${s.banidos.length})`));
        s.banidos.forEach((b) => partes.push(linhaAdmin({ titulo: b.nome || b.usuario, sub: 'expulso em ' + dataHora(b.ts), botoes: [{ texto: 'Deixar voltar', acao: () => fazer('DELETE', `/admin/servidores/${encodeURIComponent(s.id)}/banidos/${encodeURIComponent(b.usuario)}`) }] })));
    }
    partes.push(subtituloAdmin('Apagar'));
    partes.push(linhaAdmin({ titulo: 'Apagar este servidor', sub: 'Some para todos os membros, com canais e conversas. Não tem volta.', botoes: [{ texto: 'Apagar servidor', perigo: true, acao: async () => { if (await apagarServidorAdmin(s)) document.getElementById('tela-adm-detalhe').style.display = 'none'; } }] }));
    corpo.replaceChildren(...partes);
}

// ---- Aba "Resumo" ----
async function desenharAbaResumo(nova, dadosAcesso) {
    const { plural, funcionamento } = window.Administracao;
    let d;
    try { d = await api('GET', '/admin/resumo'); }
    catch (err) { if (err.status !== 404) throw err; d = { ...(dadosAcesso || await api('GET', '/admin/acesso')), antigo: true }; } // servidor ainda não atualizado
    const cartao = (...itens) => { const c = elemento('div', 'adm-cartao'); c.append(...itens); return c; };
    const pedidos = Array.isArray(d.pedidos) ? d.pedidos : []; const denuncias = Number(d.denunciasAbertas) || 0;
    // Precisa de você
    nova.appendChild(subtituloAdmin('Precisa de você'));
    const itens = pedidos.slice(0, 5).map((p) => linhaAdmin({ usuario: p.usuario, avatar: p.avatar, titulo: `${p.nome || p.usuario} pediu acesso`, sub: dataHora(p.ts), botoes: [
        { texto: 'Liberar', classe: 'bom', acao: () => agirAdmin('POST', '/admin/acesso/autorizar', { usuario: p.usuario }) }, { texto: 'Negar', acao: () => agirAdmin('POST', '/admin/acesso/negar', { usuario: p.usuario }) }] }));
    if (pedidos.length > 5) itens.push(linhaAdmin({ titulo: `Mais ${plural(pedidos.length - 5, 'pedido', 'pedidos')}`, botoes: [{ texto: 'Ver todos', acao: () => irParaAbaAdmin('pedidos') }] }));
    if (denuncias) itens.push(linhaAdmin({ titulo: plural(denuncias, 'denúncia aberta', 'denúncias abertas'), botoes: [{ texto: 'Ver', acao: () => irParaAbaAdmin('denuncias') }] }));
    nova.appendChild(cartao(...(itens.length ? itens : [linhaAdmin({ titulo: 'Nada pendente', sub: 'Pedidos de acesso e denúncias aparecem aqui.' })])));
    if (d.antigo) { nova.appendChild(vazioAdmin('Atualize o servidor do notebook para ver quem está usando e se está tudo funcionando.')); return; }
    // Agora
    const numero = (n, texto, aba) => { const e = elemento(aba ? 'button' : 'div'); if (aba) { e.type = 'button'; e.addEventListener('click', () => irParaAbaAdmin(aba)); } e.append(elemento('b', '', String(n)), elemento('span', '', texto)); return e; };
    const a = d.agora || {}; const v = d.versoes; const adm = papelAdmin === 'admin';
    nova.appendChild(subtituloAdmin('Agora'));
    const nums = elemento('div', 'adm-cartao adm-numeros');
    nums.append(numero(a.online || 0, a.online === 1 ? 'pessoa online' : 'pessoas online', 'pessoas'), numero(a.emChamada || 0, a.chamadas ? `em ${plural(a.chamadas, 'chamada', 'chamadas')}` : 'em chamada', adm ? 'aovivo' : ''), numero(a.transmitindo || 0, 'transmitindo a tela'));
    if (v && v.nova) nums.append(numero(`${v.total - v.atrasados.length} de ${v.total}`, 'na versão ' + v.nova));
    nova.appendChild(nums);
    // Funcionamento
    const f = funcionamento(d.funcionamento, Date.now());
    if (f.length) {
        nova.appendChild(subtituloAdmin('Funcionamento'));
        nova.appendChild(cartao(...f.map((x) => { const l = linhaAdmin({ titulo: x.nome, sub: x.texto }); const p = elemento('span', 'adm-ponto ' + x.tom); p.setAttribute('role', 'img'); p.setAttribute('aria-label', { bom: 'Tudo certo', atencao: 'Atenção', ruim: 'Problema' }[x.tom]); l.prepend(p); return l; })));
    }
    if (v && v.atrasados.length) {
        nova.appendChild(subtituloAdmin('Ainda não atualizaram'));
        nova.appendChild(cartao(...v.atrasados.slice(0, 10).map((p) => linhaAdmin({ usuario: p.usuario, titulo: p.nome, sub: 'está na ' + p.versao, botoes: [{ texto: 'Ficha', acao: () => abrirFichaAdmin(p.usuario) }] }))));
        if (v.atrasados.length > 10) nova.appendChild(vazioAdmin(`E mais ${plural(v.atrasados.length - 10, 'pessoa', 'pessoas')}.`));
    }
    if (adm) {
        nova.appendChild(subtituloAdmin('Atalhos'));
        const t = elemento('div', 'adm-atalhos'); [['Mandar aviso geral', 'avisos'], ['Modo manutenção', 'sistema'], ['Liberar pelo ID', 'pedidos']].forEach(([nome, aba]) => t.appendChild(botaoAdmin(nome, () => irParaAbaAdmin(aba)))); nova.appendChild(t);
    }
}

// ---- Aba "Ao vivo" ----
async function desenharAbaAoVivo(nova) {
    const d = await api('GET', '/admin/chamadas');
    const topo = document.createElement('div'); topo.className = 'adm-form';
    const total = d.chamadas.reduce((n, c) => n + c.pessoas.length, 0);
    const txt = document.createElement('span'); txt.textContent = `${window.Administracao.plural(d.chamadas.length, 'chamada', 'chamadas')} · ${window.Administracao.plural(total, 'pessoa', 'pessoas')}`; txt.style.flex = '1';
    topo.append(txt, botaoAdmin('🔄 Atualizar', () => desenharAbaAdmin()));
    nova.appendChild(topo);
    if (!d.chamadas.length) nova.appendChild(vazioAdmin('Ninguém em chamada agora.'));
    d.chamadas.forEach((c) => {
        nova.appendChild(subtituloAdmin(`${c.servidor} › 🔊 ${c.canal} (${c.pessoas.length})`));
        c.pessoas.forEach((p) => nova.appendChild(linhaAdmin({
            usuario: p.usuario, titulo: p.conta && p.conta !== p.usuario ? p.conta : p.nome,
            selos: [p.transmitindo ? { texto: 'transmitindo a tela', tom: 'bom' } : null, { texto: p.microfone ? 'microfone ligado' : 'microfone mudo' }].filter(Boolean),
            sub: p.nome && p.nome !== p.conta ? 'apelido: ' + p.nome : '',
            botoes: [{ texto: 'Ficha', acao: () => abrirFichaAdmin(p.usuario) }, { texto: 'Tirar da chamada', perigo: true, acao: async () => {
                const r = await pedirTexto({ titulo: `Tirar ${p.conta || p.nome} da chamada?`, dica: 'Só desconecta agora. Para impedir a volta, suspenda ou expulse do servidor.', semCampo: true, rotuloOk: 'Tirar' });
                if (r) agirAdmin('POST', '/admin/chamadas/remover', { sala: c.sala, usuario: p.usuario });
            } }]
        })));
    });
}

// ---- Aba "Aviso geral" ----
async function desenharAbaAvisos(nova) {
    const d = await api('GET', '/admin/aviso');
    if (d.aviso) {
        nova.appendChild(subtituloAdmin('Aviso no ar'));
        nova.appendChild(linhaAdmin({ titulo: d.aviso.texto, sub: `publicado em ${dataHora(d.aviso.ts)} · some sozinho em ${dataHora(d.aviso.ate)}`, botoes: [{ texto: 'Tirar do ar', perigo: true, acao: () => agirAdmin('DELETE', '/admin/aviso') }] }));
    } else nova.appendChild(vazioAdmin('Nenhum aviso no ar.'));
    nova.appendChild(subtituloAdmin(d.aviso ? 'Trocar por outro' : 'Publicar um aviso'));
    const f = document.createElement('div'); f.className = 'adm-form';
    const texto = document.createElement('textarea'); texto.maxLength = 300; texto.placeholder = 'Ex.: Hoje às 22h o Estrivisor fica fora do ar por uns 10 minutos para atualização.';
    const dur = document.createElement('select');
    [['1', '1 hora'], ['6', '6 horas'], ['24', '1 dia'], ['72', '3 dias'], ['168', '7 dias']].forEach(([v, r]) => { const o = document.createElement('option'); o.value = v; o.textContent = 'Fica ' + r; dur.appendChild(o); });
    dur.value = '24';
    f.append(texto, dur, botaoAdmin('Publicar para todos', async () => {
        if (!texto.value.trim()) return mostrarNotificacao('Escreva o aviso.');
        await agirAdmin('POST', '/admin/aviso', { texto: texto.value, horas: Number(dur.value) });
    }));
    nova.appendChild(f);
}

// ---- Aba "Espaço" ----
async function desenharAbaEspaco(nova) {
    const d = await api('GET', '/admin/espaco');
    const pct = d.total.teto ? Math.min(100, Math.round(d.total.bytes / d.total.teto * 1000) / 10) : 0;
    const topo = document.createElement('div'); topo.className = 'adm-form'; topo.style.flexDirection = 'column'; topo.style.alignItems = 'stretch';
    const t = document.createElement('div'); t.textContent = `Imagens do chat: ${tamanhoAdmin(d.total.bytes)} de ${d.tetoGB} GB (${String(pct).replace('.', ',')}%) · ${d.total.originais} original(is), ${d.total.compactadas} compactada(s) · conversas privadas e canais apagados: ${tamanhoAdmin(d.conversasPrivadas.bytes)}`;
    const barra = document.createElement('div'); barra.className = 'adm-barra'; const dentro = document.createElement('div'); dentro.style.width = pct + '%'; barra.appendChild(dentro);
    topo.append(t, barra);
    nova.appendChild(topo);
    if (!d.servidores.length) nova.appendChild(vazioAdmin('Nenhum servidor.'));
    d.servidores.forEach((s) => nova.appendChild(linhaAdmin({
        titulo: s.nome,
        sub: `imagens: ${tamanhoAdmin(s.imagens.bytes)} (${s.imagens.originais} original(is), ${s.imagens.compactadas} compactada(s)) · sons: ${s.sons.quantidade} (${tamanhoAdmin(s.sons.bytes)}) · ${s.mensagens} mensagem(ns) guardada(s)`,
        botoes: s.imagens.originais ? [{ texto: 'Compactar imagens', acao: async () => {
            const r = await pedirTexto({ titulo: `Compactar as imagens de "${s.nome}"?`, dica: 'As imagens originais deste servidor que têm versão reduzida passam a existir só nela. Continuam abrindo, com menos qualidade (GIF vira imagem parada). Não dá para desfazer.', semCampo: true, rotuloOk: 'Compactar' });
            if (!r) return;
            try { const x = await api('POST', '/admin/espaco/compactar', { servidorId: s.id }); mostrarNotificacao(`${x.feitas} imagem(ns) compactada(s), ${tamanhoAdmin(x.liberado)} liberados.`, 'info'); desenharAbaAdmin(); }
            catch (err) { mostrarNotificacao('Não foi possível: ' + err.message); }
        } }] : []
    })));
}

// ---- Aba "Sistema" ----
async function desenharAbaSistema(nova) {
    const d = await api('GET', '/admin/sistema');
    const salvar = async (corpo) => { try { await api('POST', '/admin/sistema/config', corpo); mostrarNotificacao('Salvo. Já está valendo.', 'info'); desenharAbaAdmin(); } catch (err) { mostrarNotificacao('Não foi possível salvar: ' + err.message); } };
    // Manutenção
    nova.appendChild(subtituloAdmin('Modo manutenção'));
    const fm = document.createElement('div'); fm.className = 'adm-form';
    const textoM = document.createElement('input'); textoM.type = 'text'; textoM.maxLength = 200; textoM.placeholder = 'Recado (ex.: Volto às 23h)'; textoM.value = d.config.manutencaoTexto || ''; textoM.style.flex = '1 1 240px';
    const estadoM = document.createElement('span'); estadoM.textContent = d.config.manutencao ? '🔴 Ligado: só você consegue usar o app.' : 'Desligado.'; estadoM.style.flex = '1 1 100%';
    fm.append(estadoM, textoM, botaoAdmin(d.config.manutencao ? 'Desligar manutenção' : 'Ligar manutenção', async () => {
        if (!d.config.manutencao) {
            const r = await pedirTexto({ titulo: 'Ligar o modo manutenção?', dica: 'Todo mundo, menos os administradores, deixa de conseguir usar o app (chat, servidores, entrar em chamada) e vê o seu recado. Quem já está numa chamada continua nela.', semCampo: true, rotuloOk: 'Ligar' });
            if (!r) return;
        }
        salvar({ manutencao: !d.config.manutencao, manutencaoTexto: textoM.value });
    }, !d.config.manutencao));
    nova.appendChild(fm);
    // Limites
    nova.appendChild(subtituloAdmin('Limites'));
    const fl = document.createElement('div'); fl.className = 'adm-form';
    const vmin = document.createElement('input'); vmin.type = 'text'; vmin.maxLength = 14; vmin.placeholder = d.doArquivo.versaoMinima ? `padrão: ${d.doArquivo.versaoMinima}` : 'ex.: 3.15.0 (em branco = qualquer)'; vmin.value = d.config.versaoMinima || '';
    const lv = document.createElement('label'); lv.append('Versão mínima do app', vmin);
    const maxs = document.createElement('input'); maxs.type = 'text'; maxs.maxLength = 3; maxs.placeholder = `padrão: ${d.doArquivo.maxPorSala}`; maxs.value = d.config.maxPorSala === null || d.config.maxPorSala === undefined ? '' : String(d.config.maxPorSala); maxs.style.width = '90px';
    const lm = document.createElement('label'); lm.append('Máximo por chamada (0 = sem limite)', maxs);
    fl.append(lv, lm, botaoAdmin('Salvar limites', () => salvar({ versaoMinima: vmin.value.trim(), maxPorSala: maxs.value.trim() === '' ? null : Number(maxs.value) })));
    const valendo = document.createElement('div'); valendo.className = 'cfg-dica'; valendo.style.flex = '1 1 100%';
    valendo.textContent = `Valendo agora: versão mínima ${d.valendo.versaoMinima || 'nenhuma'} · máximo por chamada ${d.valendo.maxPorSala || 'sem limite'}. Cuidado com a versão mínima: quem estiver numa versão mais antiga é barrado até atualizar.`;
    fl.appendChild(valendo);
    nova.appendChild(fl);
    // Interruptores
    nova.appendChild(subtituloAdmin('Recursos (desligue se algo estiver dando problema)'));
    const fr = document.createElement('div'); fr.className = 'adm-form';
    [['imagens', 'Envio de imagens e GIFs no chat'], ['previas', 'Prévia de links'], ['sons', 'Envio de sons do servidor (soundboard)']].forEach(([nome, rotulo]) => {
        const l = document.createElement('label'); l.style.flex = '1 1 100%';
        const c = document.createElement('input'); c.type = 'checkbox'; c.checked = d.recursos[nome] !== false;
        c.addEventListener('change', async () => {
            try { await api('POST', '/admin/sistema/recurso', { nome, ligado: c.checked }); mostrarNotificacao(`${rotulo}: ${c.checked ? 'ligado' : 'desligado'}.`, 'info'); }
            catch (err) { c.checked = !c.checked; mostrarNotificacao('Não foi possível: ' + err.message); }
        });
        l.append(c, rotulo);
        fr.appendChild(l);
    });
    nova.appendChild(fr);
    // Moderadores
    nova.appendChild(subtituloAdmin(`Moderadores (${d.moderadores.length})`));
    if (!d.moderadores.length) nova.appendChild(vazioAdmin('Nenhum moderador. Para nomear: Pessoas > Ficha > "Tornar moderador".'));
    d.moderadores.forEach((m) => nova.appendChild(linhaAdmin({ usuario: m.usuario, titulo: m.nome, sub: 'moderador desde ' + dataHora(m.desde), botoes: [{ texto: 'Ficha', acao: () => abrirFichaAdmin(m.usuario) }, { texto: 'Tirar', perigo: true, acao: () => agirAdmin('DELETE', '/admin/moderadores/' + encodeURIComponent(m.usuario)) }] })));
}

// ============================================================
// O que a administração manda pra você: aviso geral (faixa no topo), modo manutenção e advertências.
// ============================================================
const CHAVE_AVISO_VISTO = 'estrivisor_aviso_visto';
let temporizadorAvisos = null;
let advertenciaNaTela = false;
function faixaDeAvisos() {
    let f = document.getElementById('faixa-aviso');
    if (!f) { f = document.createElement('div'); f.id = 'faixa-aviso'; f.className = 'faixa-aviso'; document.body.appendChild(f); }
    return f;
}
function desenharFaixaDeAvisos(d) {
    const f = faixaDeAvisos();
    f.replaceChildren();
    if (d && typeof d.manutencao === 'string' && d.manutencao) {
        const m = document.createElement('div'); m.className = 'manutencao'; m.textContent = '🛠️ ' + d.manutencao.slice(0, 200);
        f.appendChild(m);
    }
    const a = d && d.aviso;
    let visto = '';
    try { visto = localStorage.getItem(CHAVE_AVISO_VISTO) || ''; } catch (e) { /* sem armazenamento */ }
    if (a && typeof a.texto === 'string' && typeof a.id === 'string' && a.id !== visto) {
        const caixa = document.createElement('div');
        const t = document.createElement('span'); t.style.flex = '1'; t.textContent = '📢 ' + a.texto.slice(0, 300);
        const x = document.createElement('button'); x.type = 'button'; x.textContent = '✖'; x.title = 'Fechar este aviso';
        x.addEventListener('click', () => { try { localStorage.setItem(CHAVE_AVISO_VISTO, a.id); } catch (e) { /* ok */ } caixa.remove(); });
        caixa.append(t, x);
        f.appendChild(caixa);
    }
}
// O cargo mudou (virou moderador, deixou de ser...): mostra ou esconde "Administração" na hora, sem reiniciar.
function aplicarPapelDaConta(papel) {
    if (papel === 'admin' || papel === 'moderador') {
        if (!acessoAdmin || papelAdmin !== papel) iniciarAcesso(); // descobre o resto (pedidos, contadores) e liga a checagem
        return;
    }
    if (papel === null && acessoAdmin) {
        acessoAdmin = false;
        pararAcesso();
        if (configAberta() && document.getElementById('cfg-painel-acesso').classList.contains('ativo')) irParaSecaoConfig('conta');
    }
}
const TEXTO_CARGO = {
    entrou: {
        titulo: '🛡️ Você se tornou moderador do Estrivisor',
        dica: 'O administrador te deu o cargo de moderador. Agora você pode:\n• liberar ou negar os pedidos de acesso;\n• ver a lista de pessoas e a ficha de cada uma;\n• advertir e escrever notas internas;\n• cuidar das denúncias: ignorar, remover a mensagem ou suspender por até 7 dias.\n\nTudo fica em Configurações > Administração, e cada ação sua aparece no histórico. Use com cuidado.',
    },
    saiu: {
        titulo: 'Você não é mais moderador do Estrivisor',
        dica: 'O administrador tirou o seu cargo de moderador. A opção "Administração" saiu das suas Configurações. O resto do app continua igual pra você.',
    },
};
let cargoNaTela = false;
async function mostrarAvisoDeCargo(c) {
    if (!c || cargoNaTela || !TEXTO_CARGO[c.tipo] || typeof c.id !== 'string') return;
    cargoNaTela = true;
    try {
        const t = TEXTO_CARGO[c.tipo];
        const r = await pedirTexto({ titulo: t.titulo, dica: t.dica + '\n\n' + dataHora(c.ts) + '.', semCampo: true, rotuloOk: 'Entendi' });
        if (r) { try { await api('POST', `/conta/cargo/${encodeURIComponent(c.id)}/visto`); } catch (e) { /* aparece de novo depois */ } }
        if (r && c.tipo === 'entrou') { await carregarAcesso(false); if (acessoAdmin) { abrirConfig('conta'); irParaSecaoConfig('acesso'); } }
    } finally { cargoNaTela = false; }
}

async function carregarAvisosDaConta() {
    let d;
    try { d = await api('GET', '/conta/avisos'); } catch (e) { return; } // servidor antigo ou fora do ar: nada a mostrar
    desenharFaixaDeAvisos(d);
    if (d && Object.prototype.hasOwnProperty.call(d, 'papel')) aplicarPapelDaConta(d.papel);
    // Se a pessoa está digitando numa janela (motivo de uma suspensão, por exemplo), o aviso espera o próximo ciclo.
    if (resolverModalTexto) return;
    if (d && d.cargo && !advertenciaNaTela) await mostrarAvisoDeCargo(d.cargo);
    const pendentes = Array.isArray(d.advertencias) ? d.advertencias : [];
    if (pendentes.length && !advertenciaNaTela) {
        advertenciaNaTela = true;
        try {
            for (const a of pendentes.slice(0, 5)) {
                const r = await pedirTexto({ titulo: '⚠️ Advertência da administração do Estrivisor', dica: String(a.texto || '').slice(0, 400) + '\n\nRecebida em ' + dataHora(a.ts) + '.', semCampo: true, rotuloOk: 'Entendi' });
                if (!r) break; // fechou sem confirmar: aparece de novo depois
                try { await api('POST', `/conta/advertencias/${encodeURIComponent(a.id)}/lida`); } catch (e) { break; }
            }
        } finally { advertenciaNaTela = false; }
    }
}
function iniciarAvisosDaConta() {
    pararAvisosDaConta();
    carregarAvisosDaConta();
    temporizadorAvisos = setInterval(carregarAvisosDaConta, 60000);
}
function pararAvisosDaConta() {
    if (temporizadorAvisos) { clearInterval(temporizadorAvisos); temporizadorAvisos = null; }
    const f = document.getElementById('faixa-aviso'); if (f) f.replaceChildren();
}

// ---- Aba "Chaves" (gerar, listar e revogar chaves de qualidade) ----
let chavesForm = { nivel: 'hd30', validade: '', qtd: '1', nota: '' };
let chavesRecemGeradas = []; // [{ chave, nivel, ... }] só ficam na tela até a pessoa fechar o aviso
const NOME_VALIDADE = (dias) => (dias ? `${dias} dia(s) após ativar` : 'permanente');

function desenharAbaChaves(nova, d) {
    const nomeNivel = (id) => (d.niveis.find((n) => n.id === id) || {}).nome || id;
    // Formulário
    const form = document.createElement('div');
    form.className = 'chaves-form';
    const selNivel = document.createElement('select');
    ['hd30', 'hd60', 'max'].forEach((id) => { const o = document.createElement('option'); o.value = id; o.textContent = nomeNivel(id); selNivel.appendChild(o); });
    selNivel.value = chavesForm.nivel;
    const selVal = document.createElement('select');
    [['', 'Permanente'], ['7', '7 dias'], ['30', '30 dias'], ['90', '90 dias']].forEach(([v, r]) => { const o = document.createElement('option'); o.value = v; o.textContent = r; selVal.appendChild(o); });
    selVal.value = chavesForm.validade;
    const selQtd = document.createElement('select');
    ['1', '2', '5', '10'].forEach((v) => { const o = document.createElement('option'); o.value = v; o.textContent = v === '1' ? '1 chave' : v + ' chaves'; selQtd.appendChild(o); });
    selQtd.value = chavesForm.qtd;
    const nota = document.createElement('input');
    nota.type = 'text'; nota.maxLength = 60; nota.placeholder = 'Para quem é? (opcional)'; nota.value = chavesForm.nota;
    const gerar = document.createElement('button');
    gerar.textContent = 'Gerar';
    selNivel.onchange = () => { chavesForm.nivel = selNivel.value; };
    selVal.onchange = () => { chavesForm.validade = selVal.value; };
    selQtd.onchange = () => { chavesForm.qtd = selQtd.value; };
    nota.oninput = () => { chavesForm.nota = nota.value; };
    gerar.onclick = async () => {
        gerar.disabled = true;
        try {
            const r = await api('POST', '/admin/chaves', {
                nivel: chavesForm.nivel, validadeDias: chavesForm.validade ? Number(chavesForm.validade) : null,
                quantidade: Number(chavesForm.qtd), nota: chavesForm.nota
            });
            chavesRecemGeradas = r.chaves;
            chavesForm.nota = '';
            desenharAbaAdmin();
        } catch (err) { mostrarNotificacao('Não consegui gerar: ' + err.message); }
        gerar.disabled = false;
    };
    form.append(selNivel, selVal, selQtd, nota, gerar);
    nova.appendChild(form);

    // Chaves recém-geradas (única vez em que o texto aparece)
    if (chavesRecemGeradas.length) {
        const box = document.createElement('div');
        box.className = 'chaves-novas';
        const titulo = document.createElement('div');
        titulo.className = 'cfg-dica';
        titulo.textContent = 'Copie agora: depois de fechar este aviso as chaves não aparecem mais.';
        box.appendChild(titulo);
        const copiar = async (texto) => {
            try { await navigator.clipboard.writeText(texto); mostrarNotificacao('Copiado.', 'info'); }
            catch (e) { mostrarNotificacao('Não consegui copiar sozinho. Selecione o texto e use Ctrl+C.'); }
        };
        chavesRecemGeradas.forEach((c) => {
            const l = document.createElement('div');
            l.className = 'linha-chave';
            const cod = document.createElement('span');
            cod.className = 'chave-codigo';
            cod.textContent = c.chave;
            const info = document.createElement('span');
            info.className = 'cfg-dica';
            info.textContent = `${nomeNivel(c.nivel)} · ${NOME_VALIDADE(c.validadeDias)}${c.nota ? ' · ' + c.nota : ''}`;
            const b = document.createElement('button');
            b.textContent = 'Copiar';
            b.onclick = () => copiar(c.chave);
            l.append(cod, info, b);
            box.appendChild(l);
        });
        const linhaBt = document.createElement('div');
        linhaBt.className = 'acesso-botoes';
        if (chavesRecemGeradas.length > 1) {
            const todas = document.createElement('button');
            todas.textContent = 'Copiar todas';
            todas.onclick = () => copiar(chavesRecemGeradas.map((c) => c.chave).join('\n'));
            linhaBt.appendChild(todas);
        }
        const fechar = document.createElement('button');
        fechar.textContent = 'Já copiei';
        fechar.onclick = () => { chavesRecemGeradas = []; desenharAbaAdmin(); };
        linhaBt.appendChild(fechar);
        box.appendChild(linhaBt);
        nova.appendChild(box);
    }

    // Quem tem qualidade liberada
    const ativos = d.concedidos.filter((c) => !c.vencido);
    const tit1 = document.createElement('div');
    tit1.className = 'titulo-config';
    tit1.textContent = 'Pessoas com qualidade liberada';
    nova.appendChild(tit1);
    if (!ativos.length) nova.appendChild(vazioAdmin('Ninguém ativou uma chave ainda.'));
    ativos.forEach((c) => nova.appendChild(linhaAdmin({
        usuario: c.usuario, titulo: c.nome || c.usuario, selos: [{ texto: nomeNivel(c.nivel), tom: 'bom' }],
        sub: `ativou em ${dataHora(c.desde)} · ${c.ate ? 'vale até ' + dataHora(c.ate) : 'permanente'}`,
        botoes: [{ texto: 'Revogar', perigo: true, acao: () => revogarQualidade(c) }]
    })));

    // Todas as chaves
    const tit2 = document.createElement('div');
    tit2.className = 'titulo-config';
    tit2.textContent = 'Chaves geradas';
    nova.appendChild(tit2);
    if (!d.chaves.length) nova.appendChild(vazioAdmin('Nenhuma chave gerada.'));
    d.chaves.forEach((c) => {
        const usada = Boolean(c.usadaPor);
        const selos = [usada ? (c.revogadaEm ? { texto: 'revogada', tom: 'ruim' } : { texto: 'usada' }) : { texto: 'disponível', tom: 'bom' }];
        nova.appendChild(linhaAdmin({
            titulo: `${nomeNivel(c.nivel)} · ${NOME_VALIDADE(c.validadeDias)}`, selos,
            sub: `${c.nota ? c.nota + ' · ' : ''}criada em ${dataHora(c.criadaEm)}${usada ? ` · usada por ${c.usadaPorNome || c.usadaPor} em ${dataHora(c.usadaEm)}` : ''}`,
            botoes: usada ? [] : [{ texto: 'Apagar', perigo: true, acao: () => agirAdmin('DELETE', '/admin/chaves/' + encodeURIComponent(c.id)) }]
        }));
    });
}

async function revogarQualidade(c) {
    const ok = await pedirTexto({ titulo: `Revogar a qualidade de ${c.nome || 'esta pessoa'}?`, dica: 'Ela volta para 720p30. A chave que ela usou não pode ser usada de novo.', semCampo: true, rotuloOk: 'Revogar' });
    if (!ok) return;
    await agirAdmin('DELETE', '/admin/qualidade/' + encodeURIComponent(c.usuario));
}

function cartaoDenuncia(x) {
    const card = document.createElement('div');
    card.className = 'denuncia-card' + (x.estado === 'aberta' ? '' : ' resolvida');
    const onde = x.origem
        ? (x.origem.tipo === 'dm' ? `mensagem direta com ${x.origem.outroNome || ''}` : `canal #${x.origem.canalNome} em "${x.origem.servidorNome}"`)
        : 'denúncia da pessoa';
    const cab = document.createElement('div');
    cab.className = 'acesso-info';
    cab.innerHTML = `<b>${textoSeguro(MOTIVOS_DENUNCIA[x.motivo] || x.motivo)}<span class="selo ${x.estado === 'aberta' ? 'ruim' : ''}">${x.estado}</span></b>
        <span>${textoSeguro(x.deNome)} denunciou <strong>${textoSeguro(x.alvoNome)}</strong> · ${textoSeguro(onde)} · ${dataHora(x.ts)}</span>`;
    card.appendChild(cab);
    if (x.detalhe) { const d = document.createElement('div'); d.className = 'cfg-dica'; d.textContent = 'Relato: ' + x.detalhe; card.appendChild(d); }
    if (x.contexto && x.contexto.length) {
        const ctx = document.createElement('div');
        ctx.className = 'denuncia-ctx';
        x.contexto.forEach((m) => {
            const l = document.createElement('div');
            if (x.origem && m.seq === x.origem.seq) l.className = 'alvo';
            l.innerHTML = `<b>${textoSeguro(m.nome)}</b> <span class="cfg-dica">${dataHora(m.ts)}</span>: ${textoSeguro(m.texto)}`;
            ctx.appendChild(l);
        });
        card.appendChild(ctx);
    }
    if (x.estado === 'aberta') {
        const bt = document.createElement('div');
        bt.className = 'acesso-botoes';
        const add = (texto, perigo, acao) => { const b = document.createElement('button'); b.textContent = texto; if (perigo) b.className = 'cfg-btn-perigo'; b.onclick = acao; bt.appendChild(b); };
        add('Ignorar', false, () => agirAdmin('POST', `/admin/denuncias/${x.id}/resolver`, { acao: 'ignorar' }));
        if (x.origem) add('Remover mensagem', true, () => agirAdmin('POST', `/admin/denuncias/${x.id}/resolver`, { acao: 'remover-mensagem' }));
        add('Suspender', true, () => punirPessoa({ usuario: x.alvo, nome: x.alvoNome }, 'suspensao', x.id));
        if (papelAdmin === 'admin') add('Banir', true, () => punirPessoa({ usuario: x.alvo, nome: x.alvoNome }, 'ban', x.id));
        card.appendChild(bt);
    } else if (x.resolucao) {
        const r = document.createElement('div');
        r.className = 'cfg-dica';
        r.textContent = `Resolvida (${x.resolucao.acao}${x.resolucao.nota ? ': ' + x.resolucao.nota : ''}) em ${dataHora(x.resolucao.ts)}`;
        card.appendChild(r);
    }
    return card;
}

async function agirAdmin(metodo, caminho, corpo) {
    try { await api(metodo, caminho, corpo); } catch (err) { mostrarNotificacao('Não foi possível concluir: ' + err.message); return false; }
    await carregarAcesso(false); desenharAbaAdmin();
    return true;
}

async function punirPessoa(p, tipo, denunciaId) {
    let dias;
    if (tipo === 'suspensao') {
        const maxDias = papelAdmin === 'admin' ? 365 : 7; // moderador suspende por até 7 dias
        const d = await pedirTexto({ titulo: `Suspender ${p.nome || 'esta pessoa'}`, dica: `Por quantos dias? (1 a ${maxDias})`, valor: String(Math.min(7, maxDias)), max: 3 });
        if (!d) return;
        dias = Number(d.texto);
        if (!Number.isInteger(dias) || dias < 1 || dias > maxDias) return mostrarNotificacao(`Digite um número de dias entre 1 e ${maxDias}.`);
    }
    const m = await pedirTexto({
        titulo: (tipo === 'ban' ? 'Banir ' : 'Suspender ') + (p.nome || 'esta pessoa'),
        dica: 'Escreva o motivo. A pessoa vai ler esta mensagem e ele fica no histórico.', max: 200, rotuloOk: tipo === 'ban' ? 'Banir' : 'Suspender'
    });
    if (!m) return;
    if (denunciaId) await agirAdmin('POST', `/admin/denuncias/${denunciaId}/resolver`, { acao: tipo === 'ban' ? 'banir' : 'suspender', dias, motivo: m.texto });
    else await agirAdmin('POST', '/admin/punir', { usuario: p.usuario, tipo, dias, motivo: m.texto });
}

async function removerAcesso(p) {
    const c = await pedirTexto({ titulo: `Remover ${p.nome || 'esta pessoa'}?`, dica: 'A pessoa perde o acesso ao Estrivisor na hora e pode pedir de novo.', semCampo: true, rotuloOk: 'Remover' });
    if (!c) return;
    await agirAdmin('DELETE', '/admin/acesso/' + encodeURIComponent(p.usuario));
}

async function apagarServidorAdmin(s) {
    const c = await pedirTexto({ titulo: `Apagar o servidor "${s.nome}"?`, dica: 'Remove canais, membros e todas as conversas dele. Não tem volta.\n\nPara confirmar, digite o nome do servidor.', max: 60, rotuloOk: 'Apagar para sempre' });
    if (!c) return false;
    if (semAcento(c.texto.trim()) !== semAcento(s.nome.trim())) { mostrarNotificacao('O nome não confere. Nada foi apagado.'); return false; }
    return agirAdmin('DELETE', '/admin/servidores/' + encodeURIComponent(s.id)); // com erro, a janela continua aberta
}

function iniciarAcesso() {
    pararAcesso();
    carregarAcesso(false);
    temporizadorAcesso = setInterval(() => { if (acessoAdmin) carregarAcesso(true); }, 30000);
}
function pararAcesso() {
    if (temporizadorAcesso) { clearInterval(temporizadorAcesso); temporizadorAcesso = null; }
    if (!acessoAdmin) { const i = document.getElementById('cfg-item-acesso'); if (i) i.style.display = 'none'; }
    acessoPedidosVistos = null;
}

const chatDm = criarChat({
    container: document.getElementById('amigos-mensagens'),
    input: document.getElementById('amigos-input-mensagem'),
    aoSemAcesso: () => { dmAtual = null; mostrarDmVazio(); carregarAmigos(); }
});

function mostrarDmVazio() {
    { const b = document.getElementById('btn-ligar-dm'); if (b) b.style.display = 'none'; }
    chatDm.fechar();
    document.getElementById('amigos-vazio').style.display = 'flex';
    document.getElementById('amigos-chat').style.display = 'none';
    document.getElementById('amigos-cab-titulo').textContent = 'Mensagens diretas';
}

function abrirDm(amigo) {
    dmAtual = amigo;
    document.getElementById('amigos-vazio').style.display = 'none';
    document.getElementById('amigos-chat').style.display = 'flex';
    document.getElementById('amigos-cab-titulo').textContent = '@ ' + amigo.nome;
    document.getElementById('btn-ligar-dm').style.display = '';
    document.getElementById('btn-ligar-dm').title = `Ligar para ${amigo.nome}`;
    document.getElementById('amigos-input-mensagem').placeholder = `Enviar mensagem para ${amigo.nome}`;
    chatDm.abrir({
        caminho: `/dm/${encodeURIComponent(amigo.usuario)}/mensagens`,
        chaveLida: chaveDmLocal(amigo.usuario),
        podeModerar: () => false
    });
    renderizarAmigos();
    document.getElementById('amigos-input-mensagem').focus();
}

function subtituloAmigo(a) {
    if (!a.online) return 'Offline';
    return a.emVoz ? '🔊 Em chamada' : 'Online';
}

function linhaPessoa(p, { status, sub, acoes, acoesSempre, aoClicar, ativo, nl }) {
    const linha = document.createElement('div');
    linha.className = 'amigo-linha' + (ativo ? ' ativo' : '');
    linha.innerHTML = `
        <span class="avatar-wrap"><span class="avatar-participante"></span>${status !== undefined ? '<span class="ponto-status"></span>' : ''}</span>
        <span class="amigo-info"><span class="amigo-nome"></span><span class="amigo-sub"></span></span>`;
    aplicarAvatar(linha.querySelector('.avatar-participante'), p.usuario, p.nome, urlAvatarSegura(p.avatar));
    linha.querySelector('.amigo-nome').textContent = p.nome;
    linha.querySelector('.amigo-sub').textContent = (status && status.texto) || sub || '';
    if (status !== undefined) linha.querySelector('.ponto-status').className = 'ponto-status' + (status.classe ? ' ' + status.classe : '');
    if (nl) { const b = document.createElement('span'); b.className = 'badge-nl'; b.textContent = nl > 99 ? '99+' : String(nl); linha.appendChild(b); }
    if (acoes && acoes.length) {
        const div = document.createElement('span');
        div.className = 'amigo-acoes' + (acoesSempre ? ' sempre' : '');
        acoes.forEach(([rotulo, titulo, fn]) => {
            const b = document.createElement('button');
            b.textContent = rotulo; b.title = titulo;
            b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
            div.appendChild(b);
        });
        linha.appendChild(div);
    }
    if (aoClicar) linha.addEventListener('click', aoClicar);
    // Botão direito: o mesmo menu da pessoa (perfil, 📞 Ligar, amizade...).
    if (p.usuario) linha.addEventListener('contextmenu', (e) => { e.preventDefault(); abrirMenuPessoa(e.clientX, e.clientY, String(p.usuario), p.nome); });
    return linha;
}

async function acaoAmizade(metodo, caminho, corpo, erroTexto) {
    try { await api(metodo, caminho, corpo); } catch (err) { mostrarNotificacao(erroTexto + ' ' + err.message); }
    await carregarAmigos();
}

function renderizarAmigos() {
    const lista = document.getElementById('amigos-lista');
    lista.innerHTML = '';
    document.getElementById('amigos-codigo').textContent = amigosEstado.codigo || '—';
    const pt = document.getElementById('amigos-pt');
    pt.style.display = amigosEstado.recebidos.length ? '' : 'none';
    pt.textContent = String(amigosEstado.recebidos.length);
    document.querySelectorAll('#amigos-abas button').forEach((b) => b.classList.toggle('ativo', b.dataset.aba === abaAmigos));
    document.getElementById('amigos-adicionar').style.display = abaAmigos === 'adicionar' ? 'flex' : 'none';

    const vazio = (texto) => { const d = document.createElement('div'); d.className = 'amigos-vazio'; d.textContent = texto; lista.appendChild(d); };

    if (abaAmigos === 'amigos') {
        if (!amigosEstado.amigos.length) return vazio('Você ainda não tem amigos adicionados. Use a aba Adicionar com o código de um amigo, ou clique numa pessoa da lista de online de um servidor.');
        const ordenados = [...amigosEstado.amigos].sort((a, b) => (b.online - a.online) || a.nome.localeCompare(b.nome, 'pt-BR'));
        ordenados.forEach((a) => {
            lista.appendChild(linhaPessoa(a, {
                status: { texto: subtituloAmigo(a), classe: a.online ? (a.emVoz ? 'voz' : 'on') : '' },
                ativo: dmAtual && dmAtual.usuario === a.usuario,
                nl: dmAtual && dmAtual.usuario === a.usuario && chatDm.ativo() ? 0 : naoLidas(chaveDmLocal(a.usuario)),
                aoClicar: () => abrirDm(a),
                acoes: [['📞', `Ligar para ${a.nome}`, () => ligarPara(a)], ['✕', 'Remover amigo', async () => {
                    const r = await pedirTexto({ titulo: `Remover ${a.nome}?`, dica: 'Vocês deixam de ser amigos. O histórico da conversa volta se adicionarem de novo.', semCampo: true, rotuloOk: 'Remover' });
                    if (!r) return;
                    if (dmAtual && dmAtual.usuario === a.usuario) { dmAtual = null; mostrarDmVazio(); }
                    acaoAmizade('DELETE', `/amigos/${encodeURIComponent(a.usuario)}`, undefined, 'Não consegui remover:');
                }]]
            }));
        });
    } else if (abaAmigos === 'pendentes') {
        if (!amigosEstado.recebidos.length && !amigosEstado.enviados.length) return vazio('Nenhum pedido pendente.');
        amigosEstado.recebidos.forEach((p) => lista.appendChild(linhaPessoa(p, {
            sub: 'Quer ser seu amigo', acoesSempre: true,
            acoes: [
                ['✔', 'Aceitar', () => acaoAmizade('POST', '/amigos/aceitar', { usuario: p.usuario }, 'Não consegui aceitar:')],
                ['✕', 'Recusar', () => acaoAmizade('POST', '/amigos/recusar', { usuario: p.usuario }, 'Não consegui recusar:')]
            ]
        })));
        amigosEstado.enviados.forEach((p) => lista.appendChild(linhaPessoa(p, {
            sub: 'Pedido enviado', acoesSempre: true,
            acoes: [['Cancelar', 'Cancelar pedido', () => acaoAmizade('POST', '/amigos/recusar', { usuario: p.usuario }, 'Não consegui cancelar:')]]
        })));
    }
}

async function enviarPedidoAmizade() {
    const campo = document.getElementById('amigos-input-codigo');
    const res = document.getElementById('amigos-resultado');
    const codigo = campo.value.trim();
    if (!codigo) return;
    res.className = 'resultado'; res.textContent = 'Enviando...';
    try {
        const r = await api('POST', '/amigos/pedir', { codigo });
        res.className = 'resultado ok';
        res.textContent = r.resultado === 'amigos' ? `Pronto! Você e ${r.pessoa.nome} agora são amigos.` : `Pedido enviado para ${r.pessoa.nome}. Falta ela aceitar.`;
        campo.value = '';
        carregarAmigos();
    } catch (err) {
        res.className = 'resultado erro';
        res.textContent = err.message;
    }
}
document.getElementById('amigos-enviar-pedido').addEventListener('click', enviarPedidoAmizade);
document.getElementById('amigos-input-codigo').addEventListener('keydown', (e) => { if (e.key === 'Enter') enviarPedidoAmizade(); });
document.querySelectorAll('#amigos-abas button').forEach((b) => b.addEventListener('click', () => {
    abaAmigos = b.dataset.aba;
    document.getElementById('amigos-resultado').textContent = '';
    renderizarAmigos();
}));

function copiarTexto(texto, aviso) {
    const ok = () => mostrarNotificacao(aviso || 'Copiado!', 'info');
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(texto).then(ok).catch(() => copiarReserva(texto, ok));
    } else copiarReserva(texto, ok);
}
function copiarReserva(texto, ok) {
    const t = document.createElement('textarea');
    t.value = texto; t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.appendChild(t); t.select();
    try { document.execCommand('copy'); ok(); } catch (e) { mostrarNotificacao('Não consegui copiar. Selecione e copie à mão: ' + texto); }
    t.remove();
}
document.getElementById('amigos-copiar').addEventListener('click', () => { if (amigosEstado.codigo) copiarTexto(amigosEstado.codigo, 'Código copiado!'); });
document.getElementById('cfg-copiar-codigo').addEventListener('click', () => { if (amigosEstado.codigo) copiarTexto(amigosEstado.codigo, 'Código copiado!'); });
document.getElementById('cfg-trocar-codigo').addEventListener('click', async () => {
    const ok = await pedirTexto({
        titulo: 'Trocar o código de amigo?',
        dica: 'O código atual deixa de funcionar. Quem já é seu amigo continua sendo; só quem ainda não te adicionou vai precisar do código novo.',
        semCampo: true, rotuloOk: 'Trocar',
    });
    if (!ok) return;
    try {
        const d = await api('POST', '/amigos/codigo/trocar', {});
        amigosEstado.codigo = String(d.codigo || '');
        document.getElementById('cfg-codigo-amigo').textContent = amigosEstado.codigo || '—';
        document.getElementById('amigos-codigo').textContent = amigosEstado.codigo || '—';
        mostrarNotificacao('Código trocado!');
    } catch (err) { mostrarNotificacao(err.message || 'Não consegui trocar o código.'); }
});

function abrirAmigos(aba, usuarioParaAbrir) {
    if (!obterIdentidadeUsuario()) return mostrarNotificacao('Entre com a sua conta pra usar a lista de amigos.');
    if (configAberta()) fecharConfig();
    if (aba) abaAmigos = aba;
    document.getElementById('tela-amigos').style.display = 'flex';
    renderizarAmigos();
    renderizarBarraServidores();
    carregarAmigos().then(() => {
        const a = usuarioParaAbrir && amigosEstado.amigos.find((x) => x.usuario === usuarioParaAbrir);
        if (a) abrirDm(a);
    });
}
function fecharAmigos() {
    const tela = document.getElementById('tela-amigos');
    if (tela.style.display !== 'flex') return;
    tela.style.display = 'none';
    mostrarDmVazio();
    dmAtual = null;
    renderizarBarraServidores();
}
document.getElementById('amigos-fechar').addEventListener('click', fecharAmigos);
document.getElementById('btn-ligar-dm').addEventListener('click', () => { if (dmAtual) ligarPara(dmAtual); });

// ---------- Mensagem de susto ----------
// A equipe (administradores e moderadores) manda uma imagem, com som se quiser, que aparece em tela cheia
// por alguns segundos pra pessoa. No PC aparece por cima de tudo; no celular, por cima do app.
// Cada pessoa pode desligar em Configurações > Privacidade.
var ultimoSustoPego = null;
const SUSTO_IMAGEM = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const SUSTO_SOM = /^data:audio\/(mpeg|ogg|wav);base64,[A-Za-z0-9+/]+={0,2}$/;

async function receberSusto(id) {
    let d;
    try { d = await api('GET', `/sustos/${encodeURIComponent(id)}`); }
    catch (e) { if (e.status !== 404 && ultimoSustoPego === id) ultimoSustoPego = null; return; } // falhou a internet: tenta na próxima consulta
    if (!d || typeof d.imagem !== 'string' || !SUSTO_IMAGEM.test(d.imagem)) return;
    mostrarSusto({ imagem: d.imagem, som: typeof d.som === 'string' && SUSTO_SOM.test(d.som) ? d.som : null });
}
function mostrarSusto({ imagem, som }) {
    if (window.electronAPI && window.electronAPI.mostrarSusto) {
        window.electronAPI.mostrarSusto({ imagem, som, mudo: surdoAtivo }).catch(() => mostrarSustoNoApp({ imagem, som }));
    } else mostrarSustoNoApp({ imagem, som });
}
// Sem a janela por cima de tudo (celular): ocupa a tela do próprio app.
function mostrarSustoNoApp({ imagem, som }) {
    document.querySelectorAll('.susto-no-app').forEach((x) => x.remove());
    const caixa = document.createElement('div');
    caixa.className = 'susto-no-app';
    const img = document.createElement('img');
    img.alt = '';
    img.src = imagem;
    caixa.appendChild(img);
    let audio = null, timer = null;
    const fechar = () => { clearTimeout(timer); if (audio) audio.pause(); caixa.remove(); document.removeEventListener('keydown', tecla, true); };
    const tecla = (e) => { if (e.key === 'Escape') { e.stopPropagation(); fechar(); } };
    caixa.addEventListener('click', fechar);
    document.addEventListener('keydown', tecla, true);
    document.body.appendChild(caixa);
    timer = setTimeout(fechar, 4000);
    if (som && !surdoAtivo) {
        audio = new Audio(som);
        audio.volume = 0.85;
        audio.addEventListener('loadedmetadata', () => {
            const ms = Number.isFinite(audio.duration) ? audio.duration * 1000 + 300 : 4000;
            clearTimeout(timer); timer = setTimeout(fechar, Math.min(8000, Math.max(3000, ms)));
        });
        audio.play().catch(() => {});
    }
}

function lerArquivoBase64(arquivo) {
    return new Promise((ok, erro) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result));
        r.onerror = () => erro(new Error('Não consegui ler o arquivo.'));
        r.readAsDataURL(arquivo);
    });
}
// Confere pelo conteúdo e devolve "data:tipo;base64,..." com o tipo certo (ou null).
async function arquivoDeSusto(arquivo, tipo) {
    const max = 10 * 1024 * 1024; // imagem (GIF) e som: até 10 MB cada
    if (arquivo.size > max) throw new Error(tipo === 'imagem' ? 'A imagem pode ter até 10 MB.' : 'O som pode ter até 10 MB.');
    const url = await lerArquivoBase64(arquivo);
    const base64 = url.slice(url.indexOf(',') + 1);
    const b = atob(base64.slice(0, 24));
    const c = (i) => b.charCodeAt(i);
    let mime = null;
    if (tipo === 'imagem') {
        if (c(0) === 0x89 && b.slice(1, 4) === 'PNG') mime = 'image/png';
        else if (c(0) === 0xff && c(1) === 0xd8 && c(2) === 0xff) mime = 'image/jpeg';
        else if (b.startsWith('GIF87a') || b.startsWith('GIF89a')) mime = 'image/gif';
        else if (b.startsWith('RIFF') && b.slice(8, 12) === 'WEBP') mime = 'image/webp';
        if (!mime) throw new Error('A imagem precisa ser PNG, JPG, GIF ou WebP.');
    } else {
        if (b.startsWith('ID3') || (c(0) === 0xff && (c(1) & 0xe0) === 0xe0)) mime = 'audio/mpeg';
        else if (b.startsWith('OggS')) mime = 'audio/ogg';
        else if (b.startsWith('RIFF') && b.slice(8, 12) === 'WAVE') mime = 'audio/wav';
        if (!mime) throw new Error('O som precisa ser MP3, OGG ou WAV.');
    }
    return { dataUrl: `data:${mime};base64,${base64}`, base64 };
}

// ---------- Presets de susto ----------
// Sustos prontos (imagem + som) guardados NESTE computador, pra mandar de novo com um clique.
// Ficam no banco local do app (IndexedDB): cada um pode ter até 5 MB, grande demais pro localStorage.
const LIMITE_PRESETS_SUSTO = 30;
const BancoSustos = (() => {
    let banco = null;
    const abrir = () => banco ? Promise.resolve(banco) : new Promise((ok, falhou) => {
        const r = indexedDB.open('estrivisor-sustos', 1);
        r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('presets')) r.result.createObjectStore('presets', { keyPath: 'id' }); };
        r.onsuccess = () => { banco = r.result; ok(banco); };
        r.onerror = () => falhou(r.error || new Error('Não consegui abrir os presets.'));
    });
    const fazer = async (modo, acao) => {
        const b = await abrir();
        return new Promise((ok, falhou) => {
            const t = b.transaction('presets', modo);
            const pedido = acao(t.objectStore('presets'));
            t.oncomplete = () => ok(pedido ? pedido.result : undefined);
            t.onerror = () => falhou(t.error || new Error('Não consegui salvar o preset.'));
            t.onabort = () => falhou(t.error || new Error('Sem espaço pra salvar o preset.'));
        });
    };
    // Só volta o que é válido (imagem/som no formato certo, nome curto): nada estranho entra no susto.
    const valido = (p) => p && typeof p.id === 'string' && typeof p.nome === 'string' && typeof p.imagem === 'string' && SUSTO_IMAGEM.test(p.imagem)
        && (p.som === null || (typeof p.som === 'string' && SUSTO_SOM.test(p.som)));
    return {
        listar: async () => ((await fazer('readonly', (st) => st.getAll())) || []).filter(valido).sort((a, b) => (a.criadoEm || 0) - (b.criadoEm || 0)),
        salvar: (p) => fazer('readwrite', (st) => st.put(p)),
        apagar: (id) => fazer('readwrite', (st) => st.delete(id)),
    };
})();
const base64DoDataUrl = (url) => url.slice(url.indexOf(',') + 1);

function abrirEnviarSusto(pessoa) {
    document.querySelectorAll('#janela-susto').forEach((x) => x.remove());
    const fundo = document.createElement('div');
    fundo.id = 'janela-susto';
    fundo.className = 'janela-ligacao';
    fundo.setAttribute('role', 'dialog');
    fundo.setAttribute('aria-modal', 'true');
    fundo.style.display = 'flex';
    fundo.innerHTML = `
        <div class="cartao-ligacao cartao-susto">
            <div class="ligacao-nome">😱 Susto para <span class="susto-alvo"></span></div>
            <div class="ligacao-sub">A imagem aparece em tela cheia, por cima de tudo, por alguns segundos (ou pelo tempo do som, até 8 s). A pessoa pode desligar os sustos nas configurações dela.</div>
            <div class="susto-presets-titulo">⭐ Meus sustos salvos <span class="susto-presets-dica">(clique pra usar)</span></div>
            <div class="susto-presets" role="list"></div>
            <label class="susto-campo">🖼️ Imagem (PNG, JPG, GIF ou WebP, até 10 MB)<input type="file" accept="image/png,image/jpeg,image/gif,image/webp" class="susto-imagem"></label>
            <label class="susto-campo">🔊 Som (opcional: MP3, OGG ou WAV, até 10 MB)<input type="file" accept="audio/mpeg,audio/ogg,audio/wav,.mp3,.ogg,.wav" class="susto-som"></label>
            <img class="susto-previa" alt="Prévia da imagem" hidden>
            <div class="susto-salvar" hidden>
                <input type="text" class="susto-nome-preset" maxlength="30" placeholder="Nome do preset (ex.: grito do Chucky)">
                <button type="button" class="susto-salvar-btn">💾 Salvar</button>
            </div>
            <div class="susto-erro" role="alert"></div>
            <div class="ligacao-botoes">
                <button type="button" class="btn-ligacao susto-testar">👀 Testar em mim</button>
                <button type="button" class="btn-ligacao recusar susto-mandar">😱 Mandar</button>
            </div>
            <button type="button" class="susto-cancelar">Cancelar</button>
        </div>`;
    fundo.querySelector('.susto-alvo').textContent = pessoa.nome;
    document.body.appendChild(fundo);
    let imagem = null, som = null, presetEscolhido = null;
    const erro = fundo.querySelector('.susto-erro');
    const previa = fundo.querySelector('.susto-previa');
    const gradePresets = fundo.querySelector('.susto-presets');
    const caixaSalvar = fundo.querySelector('.susto-salvar');
    const nomePreset = fundo.querySelector('.susto-nome-preset');
    const campoImagem = fundo.querySelector('.susto-imagem');
    const campoSom = fundo.querySelector('.susto-som');
    // "Salvar como preset" só aparece com uma imagem escolhida que ainda não é um preset.
    const atualizarSalvar = () => { caixaSalvar.hidden = !imagem || Boolean(presetEscolhido); };
    async function desenharPresets() {
        let lista = [];
        try { lista = await BancoSustos.listar(); } catch (e) { /* sem banco: só o envio normal */ }
        gradePresets.replaceChildren();
        fundo.querySelector('.susto-presets-titulo').hidden = !lista.length;
        gradePresets.hidden = !lista.length;
        lista.forEach((p) => {
            const item = document.createElement('div');
            item.className = 'susto-preset' + (presetEscolhido === p.id ? ' escolhido' : '');
            item.setAttribute('role', 'listitem');
            item.tabIndex = 0;
            item.title = p.nome + (p.som ? ' (com som)' : '');
            const img = document.createElement('img'); img.alt = ''; img.src = p.imagem;
            const nome = document.createElement('span'); nome.className = 'susto-preset-nome'; nome.textContent = (p.som ? '🔊 ' : '') + p.nome;
            const apagar = document.createElement('button');
            apagar.type = 'button'; apagar.className = 'susto-preset-apagar'; apagar.textContent = '✕'; apagar.title = 'Apagar este preset';
            apagar.addEventListener('click', async (e) => {
                e.stopPropagation();
                if (apagar.dataset.confirmar !== '1') { apagar.dataset.confirmar = '1'; apagar.textContent = 'Apagar?'; apagar.classList.add('confirmar'); setTimeout(() => { if (apagar.isConnected) { apagar.dataset.confirmar = ''; apagar.textContent = '✕'; apagar.classList.remove('confirmar'); } }, 3000); return; }
                try { await BancoSustos.apagar(p.id); if (presetEscolhido === p.id) presetEscolhido = null; atualizarSalvar(); desenharPresets(); }
                catch (err) { erro.textContent = err.message; }
            });
            const usar = () => {
                erro.textContent = '';
                imagem = { dataUrl: p.imagem, base64: base64DoDataUrl(p.imagem) };
                som = p.som ? { dataUrl: p.som, base64: base64DoDataUrl(p.som) } : null;
                presetEscolhido = p.id;
                campoImagem.value = ''; campoSom.value = '';
                previa.src = p.imagem; previa.hidden = false;
                atualizarSalvar();
                gradePresets.querySelectorAll('.susto-preset').forEach((x) => x.classList.toggle('escolhido', x === item));
            };
            item.addEventListener('click', usar);
            item.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); usar(); } });
            item.append(img, nome, apagar);
            gradePresets.appendChild(item);
        });
    }
    desenharPresets();
    fundo.querySelector('.susto-salvar-btn').addEventListener('click', async () => {
        if (!imagem) return;
        const nome = nomePreset.value.replace(/\s+/g, ' ').trim().slice(0, 30);
        if (!nome) { erro.textContent = 'Dê um nome pro preset.'; nomePreset.focus(); return; }
        try {
            const atuais = await BancoSustos.listar();
            if (atuais.length >= LIMITE_PRESETS_SUSTO) { erro.textContent = `Você já tem ${LIMITE_PRESETS_SUSTO} presets. Apague algum pra salvar outro.`; return; }
            const id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
            await BancoSustos.salvar({ id, nome, imagem: imagem.dataUrl, som: som ? som.dataUrl : null, criadoEm: Date.now() });
            presetEscolhido = id; nomePreset.value = ''; erro.textContent = '';
            atualizarSalvar(); desenharPresets();
            mostrarNotificacao(`Preset "${nome}" salvo neste computador.`, 'info');
        } catch (err) { erro.textContent = err.message; }
    });
    nomePreset.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); fundo.querySelector('.susto-salvar-btn').click(); } });
    const fechar = () => { fundo.remove(); document.removeEventListener('keydown', tecla, true); };
    const tecla = (e) => { if (e.key === 'Escape') { e.stopPropagation(); fechar(); } };
    document.addEventListener('keydown', tecla, true);
    fundo.querySelector('.susto-cancelar').addEventListener('click', fechar);
    fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(); });
    fundo.querySelector('.susto-imagem').addEventListener('change', async (e) => {
        erro.textContent = ''; imagem = null; previa.hidden = true;
        presetEscolhido = null; gradePresets.querySelectorAll('.escolhido').forEach((x) => x.classList.remove('escolhido'));
        const f = e.target.files && e.target.files[0];
        if (!f) { atualizarSalvar(); return; }
        try { imagem = await arquivoDeSusto(f, 'imagem'); previa.src = imagem.dataUrl; previa.hidden = false; }
        catch (err) { erro.textContent = err.message; e.target.value = ''; }
        atualizarSalvar();
    });
    fundo.querySelector('.susto-som').addEventListener('change', async (e) => {
        erro.textContent = ''; som = null;
        if (presetEscolhido) { presetEscolhido = null; gradePresets.querySelectorAll('.escolhido').forEach((x) => x.classList.remove('escolhido')); } // virou um susto novo (pode salvar)
        const f = e.target.files && e.target.files[0];
        if (!f) { atualizarSalvar(); return; }
        try { som = await arquivoDeSusto(f, 'som'); }
        catch (err) { erro.textContent = err.message; e.target.value = ''; }
        atualizarSalvar();
    });
    fundo.querySelector('.susto-testar').addEventListener('click', () => {
        if (!imagem) { erro.textContent = 'Escolha uma imagem primeiro.'; return; }
        mostrarSusto({ imagem: imagem.dataUrl, som: som ? som.dataUrl : null });
    });
    const mandar = fundo.querySelector('.susto-mandar');
    mandar.addEventListener('click', async () => {
        if (!imagem) { erro.textContent = 'Escolha uma imagem primeiro.'; return; }
        mandar.disabled = true; mandar.textContent = 'Mandando…';
        try {
            const r = await api('POST', '/admin/sustos', { para: pessoa.usuario, imagem: imagem.base64, som: som ? som.base64 : null });
            fechar();
            mostrarNotificacao(r && r.online === false ? `Susto guardado: aparece se ${pessoa.nome} abrir o app no próximo minuto.` : `Susto mandado para ${pessoa.nome}! 😱`, 'info');
        } catch (err) {
            erro.textContent = err.message;
            mandar.disabled = false; mandar.textContent = '😱 Mandar';
        }
    });
}

// Configurações > Privacidade: receber ou não os sustos (fica guardado no servidor, vale em todos os aparelhos).
async function carregarOpcaoSustos() {
    const c = document.getElementById('check-receber-sustos');
    if (!c || !obterIdentidadeUsuario()) return;
    const dica = document.getElementById('dica-sustos');
    if (!dica.dataset.texto) dica.dataset.texto = dica.textContent;
    try { const d = await api('GET', '/conta/sustos'); c.checked = d.receber !== false; c.disabled = false; dica.textContent = dica.dataset.texto; }
    catch (e) { c.disabled = true; dica.textContent = e.status === 404 ? 'O servidor ainda não tem essa opção.' : 'Não consegui carregar essa opção agora. Abra de novo daqui a pouco.'; }
}
document.getElementById('check-receber-sustos').addEventListener('change', async (e) => {
    const receber = e.target.checked;
    try { await api('POST', '/conta/sustos', { receber }); mostrarNotificacao(receber ? 'Você volta a receber mensagens de susto.' : 'Você não recebe mais mensagens de susto.', 'info'); }
    catch (err) { e.target.checked = !receber; mostrarNotificacao('Não consegui mudar: ' + err.message); }
});

// ---------- Iniciar com o Windows (Configurações > Geral) ----------
async function mostrarInicioWindows() {
    const api = window.electronAPI;
    const grupo = document.getElementById('grupo-inicio-windows');
    if (!api || !api.inicioWindows) { grupo.style.display = 'none'; return; } // celular
    let e;
    try { e = await api.inicioWindows(); } catch (err) { e = null; }
    if (!e || typeof e !== 'object') { grupo.style.display = 'none'; return; }
    const ligado = document.getElementById('check-iniciar-windows');
    const escondido = document.getElementById('check-iniciar-escondido');
    ligado.checked = Boolean(e.ligado);
    escondido.checked = e.escondido !== false;
    ligado.disabled = escondido.disabled = !e.suportado;
    escondido.closest('label').style.opacity = e.ligado ? '' : '0.55';
    if (!e.suportado) document.getElementById('dica-inicio-windows').textContent = 'Funciona só no app instalado no Windows.';
}
async function salvarInicioWindows() {
    const ligado = document.getElementById('check-iniciar-windows').checked;
    const escondido = document.getElementById('check-iniciar-escondido').checked;
    try { await window.electronAPI.definirInicioWindows({ ligado, escondido }); }
    catch (err) { mostrarNotificacao('Não consegui mudar: ' + err.message); }
    mostrarInicioWindows();
}
document.getElementById('check-iniciar-windows').addEventListener('change', salvarInicioWindows);
document.getElementById('check-iniciar-escondido').addEventListener('change', salvarInicioWindows);
if (window.electronAPI && window.electronAPI.aoMudarInicioWindows) window.electronAPI.aoMudarInicioWindows(mostrarInicioWindows);
mostrarInicioWindows();

// ---------- Ligações entre amigos ("📞 Ligar") ----------
// Quem liga vê "Chamando…"; do outro lado aparece a janela com Atender/Recusar e um toque. Atendeu: as
// duas pessoas entram numa sala de voz só delas (dá pra falar, transmitir a tela, usar câmera etc.).
// O app pergunta ao servidor a cada 2,5 s se tem alguém ligando (é uma consulta bem pequena).
var ligacaoAtiva = null; // { id, amigo, nome, avatar, papel: 'liga' | 'recebe', estado: 'tocando' | 'conectando' | 'conectada' }
const ligacoesIgnoradas = new Set();
let servidorSemLigacoesAte = 0;
let checandoLigacoes = false;

// Toque feito na hora (sem arquivo de som): "trim-trim" pra quem recebe, "tuuu" pra quem liga.
const toqueLigacao = (() => {
    let ctx = null, timer = null;
    function bip(freqs, inicio, dur, volume) {
        if (!ctx) return;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, ctx.currentTime + inicio);
        g.gain.linearRampToValueAtTime(volume, ctx.currentTime + inicio + 0.02);
        g.gain.setValueAtTime(volume, ctx.currentTime + inicio + dur - 0.03);
        g.gain.linearRampToValueAtTime(0, ctx.currentTime + inicio + dur);
        g.connect(ctx.destination);
        freqs.forEach((f) => { const o = ctx.createOscillator(); o.frequency.value = f; o.connect(g); o.start(ctx.currentTime + inicio); o.stop(ctx.currentTime + inicio + dur + 0.05); });
    }
    function parar() {
        if (timer) { clearInterval(timer); timer = null; }
        if (ctx) { ctx.close().catch(() => {}); ctx = null; }
    }
    function tocar(tipo) {
        parar();
        try { ctx = new AudioContext(); } catch (e) { return; }
        if (prefsAudio.saidaId && ctx.setSinkId) ctx.setSinkId(prefsAudio.saidaId).catch(() => {});
        const ciclo = tipo === 'recebendo'
            ? () => { bip([523, 659], 0, 0.35, 0.12); bip([523, 659], 0.5, 0.35, 0.12); }
            : () => { bip([425], 0, 1.0, 0.06); };
        ciclo();
        timer = setInterval(ciclo, tipo === 'recebendo' ? 2500 : 4000);
    }
    return { tocar, parar };
})();

function janelaLigacaoEl() {
    let j = document.getElementById('janela-ligacao');
    if (j) return j;
    j = document.createElement('div');
    j.id = 'janela-ligacao';
    j.className = 'janela-ligacao';
    j.setAttribute('role', 'dialog');
    j.setAttribute('aria-modal', 'true');
    j.setAttribute('aria-labelledby', 'ligacao-nome');
    j.innerHTML = '<div class="cartao-ligacao"><span class="avatar-participante avatar-ligacao"></span><div class="ligacao-nome" id="ligacao-nome"></div><div class="ligacao-sub"></div><div class="ligacao-botoes"></div></div>';
    document.body.appendChild(j);
    return j;
}
function mostrarJanelaLigacao(sub, botoes) {
    const j = janelaLigacaoEl();
    const l = ligacaoAtiva;
    aplicarAvatar(j.querySelector('.avatar-ligacao'), l.amigo, l.nome, urlAvatarSegura(l.avatar));
    j.querySelector('.ligacao-nome').textContent = l.nome;
    j.querySelector('.ligacao-sub').textContent = sub;
    const caixa = j.querySelector('.ligacao-botoes');
    caixa.innerHTML = '';
    botoes.forEach(([texto, classe, acao]) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'btn-ligacao ' + classe; b.textContent = texto;
        b.addEventListener('click', acao);
        caixa.appendChild(b);
    });
    j.classList.toggle('tocando', l.papel === 'recebe');
    j.style.display = 'flex';
    const primeiro = caixa.querySelector('button');
    if (primeiro) primeiro.focus();
}
function fecharJanelaLigacao() {
    const j = document.getElementById('janela-ligacao');
    if (j) j.style.display = 'none';
    toqueLigacao.parar();
    if (window.electronAPI && window.electronAPI.ligacaoParou) window.electronAPI.ligacaoParou().catch(() => {});
}

async function ligarPara(amigo) {
    if (!amigo || !amigo.usuario) return;
    if (ligacaoAtiva) return mostrarNotificacao('Você já está numa ligação. Desligue antes de ligar pra outra pessoa.', 'info');
    try {
        const d = await api('POST', '/chamadas', { amigo: amigo.usuario });
        if (!d || !d.chamada || typeof d.chamada.id !== 'string') throw new Error('Resposta inválida do servidor.');
        ligacaoAtiva = { id: d.chamada.id, amigo: amigo.usuario, nome: amigo.nome || 'Amigo', avatar: amigo.avatar, papel: 'liga', estado: 'tocando' };
        mostrarJanelaLigacao('Chamando…', [['📵 Cancelar', 'recusar', desligarLigacao]]);
        toqueLigacao.tocar('chamando');
        setTimeout(checarLigacoes, 1200);
    } catch (err) {
        mostrarNotificacao(err.status === 404 ? 'O servidor ainda não tem ligações (precisa ser atualizado).' : 'Não consegui ligar: ' + err.message);
    }
}

async function atenderLigacao() {
    const l = ligacaoAtiva;
    if (!l || l.papel !== 'recebe' || l.estado !== 'tocando') return;
    l.estado = 'conectando';
    fecharJanelaLigacao();
    try {
        const d = await api('POST', `/chamadas/${encodeURIComponent(l.id)}/aceitar`, {});
        entrarNaLigacao({ token: d.token, url: d.url });
    } catch (err) {
        ligacaoAtiva = null;
        mostrarNotificacao('Não consegui atender: ' + err.message);
    }
}
async function recusarLigacao() {
    const l = ligacaoAtiva;
    if (!l) return;
    ligacoesIgnoradas.add(l.id);
    ligacaoAtiva = null;
    fecharJanelaLigacao();
    api('POST', `/chamadas/${encodeURIComponent(l.id)}/recusar`, {}).catch(() => {});
}
// Desligar antes de conectar (quem liga desistiu). Depois de conectar, quem desliga é o 📞 da chamada.
async function desligarLigacao() {
    const l = ligacaoAtiva;
    if (!l) return;
    ligacaoAtiva = null;
    fecharJanelaLigacao();
    api('POST', `/chamadas/${encodeURIComponent(l.id)}/encerrar`, {}).catch(() => {});
}

function entrarNaLigacao(tokenPronto) {
    const l = ligacaoAtiva;
    if (!l) return;
    l.estado = 'conectada';
    if (amigosAbertos()) fecharAmigos();
    if (configAberta()) fecharConfig();
    entrarCanalVoz({ id: 'chamada:' + l.id, nome: '📞 ' + l.nome, tipo: 'voz', chamada: { id: l.id, nome: l.nome, amigo: l.amigo, tokenPronto: tokenPronto || null } });
}

function idLigacaoValido(id) { return typeof id === 'string' && /^[0-9a-f]{24}$/.test(id); }

async function checarLigacoes() {
    if (checandoLigacoes || !contaAtual || !obterIdentidadeUsuario() || Date.now() < servidorSemLigacoesAte) return;
    checandoLigacoes = true;
    let d;
    try { d = await api('GET', '/chamadas'); }
    catch (err) { if (err.status === 404) servidorSemLigacoesAte = Date.now() + 5 * 60 * 1000; return; }
    finally { checandoLigacoes = false; }
    if (d && idLigacaoValido(d.susto) && d.susto !== ultimoSustoPego) { ultimoSustoPego = d.susto; receberSusto(d.susto); }
    if (d && d.mover && typeof d.mover === 'object') serMovido(d.mover);
    const recebendo = (d && Array.isArray(d.recebendo) ? d.recebendo : []).filter((c) => c && idLigacaoValido(c.id) && !ligacoesIgnoradas.has(c.id));
    const minhas = d && Array.isArray(d.minhas) ? d.minhas : [];
    const l = ligacaoAtiva;

    // Estou ligando: a outra pessoa atendeu, recusou ou não atendeu?
    if (l && l.papel === 'liga' && l.estado === 'tocando') {
        const m = minhas.find((c) => c && c.id === l.id);
        if (m && m.estado === 'aceita') { l.estado = 'conectando'; fecharJanelaLigacao(); entrarNaLigacao(null); }
        else if (m && m.estado !== 'tocando') {
            ligacaoAtiva = null;
            fecharJanelaLigacao();
            mostrarNotificacao(m.estado === 'recusada' ? `${l.nome} recusou a ligação.` : m.estado === 'perdida' ? `${l.nome} não atendeu.` : 'A ligação acabou.', 'info');
        }
        return;
    }
    // Em ligação: a outra pessoa saiu (ou não conseguiu entrar) e o servidor já encerrou. Sai também.
    if (l && l.estado === 'conectada' && canalVozAtual && canalVozAtual.chamada && canalVozAtual.chamada.id === l.id) {
        const m = minhas.find((c) => c && c.id === l.id);
        if (m && m.estado !== 'aceita' && m.estado !== 'tocando') {
            mostrarNotificacao(`A ligação com ${l.nome} acabou.`, 'info');
            const olhando = document.getElementById('area-voz').style.display === 'flex';
            sairCanalVoz().then(() => { if (olhando) mostrarAreaVazia(); });
        }
        return;
    }
    // Estava tocando aqui e parou (a pessoa desistiu ou passou o tempo).
    if (l && l.papel === 'recebe' && l.estado === 'tocando' && !recebendo.some((c) => c.id === l.id)) {
        ligacaoAtiva = null;
        fecharJanelaLigacao();
        mostrarNotificacao(`📞 Chamada perdida de ${l.nome}.`, 'info');
        return;
    }
    // Alguém ligando pra mim.
    if (!ligacaoAtiva && recebendo.length) {
        const c = recebendo[0];
        const nome = String(c.deNome || 'Alguém').slice(0, 40);
        ligacaoAtiva = { id: c.id, amigo: String(c.de || ''), nome, avatar: c.deAvatar, papel: 'recebe', estado: 'tocando' };
        const sub = vozConectada() ? 'está te ligando (atender sai da chamada atual)' : 'está te ligando…';
        mostrarJanelaLigacao(sub, [['📞 Atender', 'atender', atenderLigacao], ['📵 Recusar', 'recusar', recusarLigacao]]);
        if (!surdoAtivo) toqueLigacao.tocar('recebendo');
        if (window.electronAPI && window.electronAPI.ligacaoChegando) window.electronAPI.ligacaoChegando({ nome }).catch(() => {});
    }
}
setInterval(checarLigacoes, 2500);
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !amigosAbertos() || configAberta()) return;
    if (document.getElementById('modal-texto').style.display === 'flex' || menuContextoAberto) return;
    fecharAmigos();
});
window.addEventListener('focus', () => { chatCanal.marcarVisto(); chatDm.marcarVisto(); });

// ---------- Adicionar amigo / mandar mensagem a partir de uma pessoa ----------
async function pedirAmizadePorUsuario(usuario) {
    try {
        const r = await api('POST', '/amigos/pedir', { usuario });
        mostrarNotificacao(r.resultado === 'amigos' ? `Você e ${r.pessoa.nome} agora são amigos!` : `Pedido enviado para ${r.pessoa.nome}.`, 'info');
        carregarAmigos();
    } catch (err) { mostrarNotificacao(err.message); }
}
// "📞 Ligar" no menu de uma pessoa (só entre amigos). Com essa pessoa na linha, vira "Desligar".
function itemLigacao(usuario, nome) {
    const l = ligacaoAtiva;
    if (l && l.amigo === usuario) {
        if (l.papel === 'recebe' && l.estado === 'tocando') return { id: 'atender', rotulo: '📞 Atender a ligação', acao: () => atenderLigacao() };
        return { id: 'desligar', rotulo: '📵 Desligar a ligação', perigo: true, acao: () => (canalVozAtual && canalVozAtual.chamada ? document.getElementById('btn-sair-voz').click() : desligarLigacao()) };
    }
    const amigo = amigosEstado.amigos.find((a) => a.usuario === usuario);
    if (!amigo) return { id: 'ligar', rotulo: '📞 Ligar (só entre amigos)', desabilitado: true, acao: () => {} };
    return { id: 'ligar', rotulo: '📞 Ligar', acao: () => ligarPara({ ...amigo, nome: amigo.nome || nome }) };
}
function itemAmizade(usuario) {
    if (usuario === obterIdentidadeUsuario()) return { id: 'eu', rotulo: 'Você', desabilitado: true, acao: () => {} };
    if (amigosEstado.amigos.some((a) => a.usuario === usuario)) return { id: 'dm', rotulo: '💬 Enviar mensagem', acao: () => abrirAmigos('amigos', usuario) };
    if (amigosEstado.enviados.some((p) => p.usuario === usuario)) return { id: 'pend', rotulo: '⏳ Pedido de amizade enviado', desabilitado: true, acao: () => {} };
    if (amigosEstado.recebidos.some((p) => p.usuario === usuario)) return { id: 'aceitar', rotulo: '✔ Aceitar pedido de amizade', acao: () => acaoAmizade('POST', '/amigos/aceitar', { usuario }, 'Não consegui aceitar:') };
    return { id: 'add', rotulo: '➕ Adicionar amigo', acao: () => pedirAmizadePorUsuario(usuario) };
}
// Menu de uma pessoa (clique ou botão direito no nome, online ou offline). As opções mudam conforme quem você é:
// todo mundo vê perfil, amizade, chamada, copiar e denunciar; o dono do servidor vê "dar o servidor" e "expulsar";
// a administração vê ficha e advertir; o Fundador vê também tornar/tirar moderador.
function abrirMenuPessoa(x, y, usuario, nome) {
    abrirMenu(x, y, () => ({ cabecalho: nome, itens: itensDePessoa(String(usuario), nome) }));
}

// ---------- Transmissão no perfil ----------
// Na mesma chamada: a transmissão AO VIVO (o vídeo de verdade). Fora dela: uma prévia que se atualiza sozinha.
let previaPerfil = null; // { usuario, timer, trilha, video }
function pararPreviaNoPerfil() {
    if (!previaPerfil) return;
    clearInterval(previaPerfil.timer);
    if (previaPerfil.trilha && previaPerfil.video) { try { previaPerfil.trilha.detach(previaPerfil.video); } catch (e) { /* já saiu */ } }
    previaPerfil = null;
    const caixa = document.getElementById('perfil-previa');
    caixa.replaceChildren(); caixa.style.display = 'none';
    caixa.parentElement.classList.remove('com-previa');
}
// Passar o mouse num "AO VIVO" (lista da direita ou embaixo do canal de voz): a prévia aparece flutuando ao lado.
let previaFlutuante = null; // { el, alvo, timer, atualizar, trilha, video }
function esconderPreviaFlutuante() {
    const p = previaFlutuante;
    if (!p) return;
    previaFlutuante = null;
    clearTimeout(p.timer); clearInterval(p.atualizar); clearInterval(p.vigia);
    if (p.trilha && p.video) { try { p.trilha.detach(p.video); } catch (e) { /* já saiu */ } }
    if (p.el) p.el.remove();
}
function posicionarPreviaFlutuante(el, alvo) {
    const r = alvo.getBoundingClientRect();
    const larg = el.offsetWidth || 400, alt = el.offsetHeight || 225;
    const W = window.innerWidth, H = window.innerHeight;
    // Lista da direita: abre à esquerda do selo. Lateral esquerda: abre à direita.
    let left = r.left > W / 2 ? r.left - larg - 12 : r.right + 12;
    left = Math.max(8, Math.min(left, W - larg - 8));
    const top = Math.max(8, Math.min(r.top + r.height / 2 - alt / 2, H - alt - 8));
    el.style.left = left + 'px'; el.style.top = top + 'px';
}
function mostrarPreviaFlutuante(alvo, usuario) {
    esconderPreviaFlutuante();
    const estado = { el: null, alvo, timer: null, atualizar: null, trilha: null, video: null };
    previaFlutuante = estado;
    estado.timer = setTimeout(async () => { // um instante de espera: passar o mouse de raspão não abre nada
        if (previaFlutuante !== estado || !alvo.isConnected) return esconderPreviaFlutuante();
        const el = document.createElement('div');
        el.className = 'previa-flutuante';
        estado.el = el;
        const selo = () => { const s = document.createElement('span'); s.className = 'selo-ao-vivo'; s.textContent = 'Ao vivo'; return s; };
        const legenda = (t) => { const l = document.createElement('div'); l.className = 'previa-legenda'; l.textContent = t; return l; };
        const nome = (presencaParticipantes.get(usuario) || {}).nome || '';
        const trilha = trilhaDeTelaDe(usuario);
        if (trilha) {
            const video = trilha.attach(); video.muted = true; video.playsInline = true;
            estado.trilha = trilha; estado.video = video;
            el.replaceChildren(video, selo(), legenda(nome ? `${nome} · ao vivo` : 'Ao vivo'));
        } else {
            el.replaceChildren(selo(), Object.assign(document.createElement('div'), { className: 'previa-aviso', textContent: 'Carregando a prévia…' }));
            const buscar = async () => {
                try {
                    const d = await api('GET', `/servidores/${servidorAtual.id}/previa-tela/${encodeURIComponent(usuario)}`);
                    if (previaFlutuante !== estado) return;
                    if (!d || typeof d.imagem !== 'string' || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(d.imagem)) throw new Error('sem prévia');
                    const img = document.createElement('img'); img.alt = ''; img.src = d.imagem;
                    el.replaceChildren(img, selo(), legenda((nome ? nome + ' · ' : '') + 'prévia da transmissão'));
                } catch (e) {
                    if (previaFlutuante !== estado) return;
                    if (e.status === 403) { clearInterval(estado.atualizar); el.replaceChildren(selo(), Object.assign(document.createElement('div'), { className: 'previa-aviso', textContent: 'Canal com aprovação: a prévia é só pra quem está nele.' })); return; }
                    if (!el.querySelector('img')) el.replaceChildren(selo(), Object.assign(document.createElement('div'), { className: 'previa-aviso', textContent: 'A prévia aparece em alguns segundos (quem transmite precisa estar com o Estrivisor atualizado).' }));
                }
            };
            if (servidorAtual.id) { buscar(); estado.atualizar = setInterval(buscar, 8000); }
        }
        document.body.appendChild(el);
        posicionarPreviaFlutuante(el, alvo);
        // As listas se redesenham a cada poucos segundos: segue o "AO VIVO" novo enquanto o mouse estiver em cima.
        estado.vigia = setInterval(() => {
            if (previaFlutuante !== estado) return;
            if (estado.alvo.isConnected && estado.alvo.matches(':hover')) return;
            const novo = [...document.querySelectorAll('[data-previa-de]')].find((x) => x.dataset.previaDe === usuario && x.matches(':hover'));
            if (novo) { estado.alvo = novo; posicionarPreviaFlutuante(el, novo); } else esconderPreviaFlutuante();
        }, 400);
    }, 220);
}
document.addEventListener('mouseover', (e) => {
    const alvo = e.target && e.target.closest ? e.target.closest('[data-previa-de]') : null;
    if (!alvo) return;
    if (previaFlutuante && previaFlutuante.alvo === alvo) return;
    mostrarPreviaFlutuante(alvo, alvo.dataset.previaDe);
});
document.addEventListener('mouseout', (e) => {
    if (!previaFlutuante) return;
    const saiu = e.target && e.target.closest ? e.target.closest('[data-previa-de]') : null;
    if (saiu && saiu === previaFlutuante.alvo && !(e.relatedTarget && saiu.contains(e.relatedTarget))) esconderPreviaFlutuante();
});
window.addEventListener('blur', esconderPreviaFlutuante);

function trilhaDeTelaDe(usuario) {
    if (!vozConectada()) return null;
    const p = usuario === obterIdentidadeUsuario() ? roomVoz.localParticipant : roomVoz.remoteParticipants.get(usuario);
    const pub = p && p.getTrackPublication(LivekitClient.Track.Source.ScreenShare);
    return pub && pub.videoTrack ? pub.videoTrack : null;
}
function mostrarPreviaNoPerfil(usuario) {
    pararPreviaNoPerfil();
    const caixa = document.getElementById('perfil-previa');
    const info = presencaParticipantes.get(usuario);
    const eu = usuario === obterIdentidadeUsuario();
    const trilha = trilhaDeTelaDe(usuario);
    if (!trilha && !(info && info.transmitindo) && !(eu && transmitindoAgora)) return;
    const selo = () => { const s = document.createElement('span'); s.className = 'selo-ao-vivo'; s.textContent = 'Ao vivo'; return s; };
    const legenda = (t) => { const l = document.createElement('div'); l.className = 'previa-legenda'; l.textContent = t; return l; };
    caixa.style.display = 'flex';
    caixa.parentElement.classList.add('com-previa');
    previaPerfil = { usuario, timer: null, trilha: null, video: null };
    if (trilha) {
        const video = trilha.attach();
        video.muted = true; video.playsInline = true;
        previaPerfil.trilha = trilha; previaPerfil.video = video;
        caixa.replaceChildren(video, selo(), legenda('Transmissão ao vivo'));
        return;
    }
    const estado = previaPerfil;
    caixa.replaceChildren(selo(), Object.assign(document.createElement('div'), { className: 'previa-aviso', textContent: 'Carregando a prévia da transmissão…' }));
    const buscar = async () => {
        if (previaPerfil !== estado || document.getElementById('tela-perfil').style.display === 'none') return pararPreviaNoPerfil();
        try {
            const d = await api('GET', `/servidores/${servidorAtual.id}/previa-tela/${encodeURIComponent(usuario)}`);
            if (previaPerfil !== estado) return;
            if (!d || typeof d.imagem !== 'string' || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(d.imagem)) throw new Error('sem prévia');
            const img = document.createElement('img'); img.alt = 'Prévia da transmissão'; img.src = d.imagem;
            const seg = Math.max(0, Math.round((Date.now() - (Number(d.ts) || Date.now())) / 1000));
            caixa.replaceChildren(img, selo(), legenda(`Prévia da transmissão · atualizada ${seg < 5 ? 'agora' : `há ${seg} s`} (entre na chamada pra assistir)`));
        } catch (e) {
            if (previaPerfil !== estado) return;
            if (e.status === 403) { // canal com aprovação: a prévia é só de quem está nele
                clearInterval(estado.timer);
                caixa.replaceChildren(selo(), Object.assign(document.createElement('div'), { className: 'previa-aviso', textContent: e.message || 'A prévia dessa transmissão é só pra quem está no canal.' }));
                return;
            }
            if (e.status === 404 && !caixa.querySelector('img')) caixa.replaceChildren(selo(), Object.assign(document.createElement('div'), { className: 'previa-aviso', textContent: 'Transmitindo a tela. A prévia aparece em alguns segundos (quem transmite precisa estar com o Estrivisor atualizado).' }));
        }
    };
    if (servidorAtual.id) { buscar(); estado.timer = setInterval(buscar, 8000); }
}
// Mover alguém para outro canal de voz (dono do servidor, administradores e moderadores).
function itemMoverPessoa(usuario, nome) {
    const info = presencaParticipantes.get(usuario);
    if (!info || !info.canalVoz || !(servidorAtual.souDono || acessoAdmin)) return null;
    const outros = (servidorAtual.canais || []).filter((c) => c.tipo === 'voz' && c.id !== info.canalVoz);
    if (!outros.length) return null;
    return {
        id: 'mover', rotulo: '🔀 Mover para outro canal de voz',
        submenu: () => [{ titulo: 'Mover ' + String(nome || '').slice(0, 24) + ' para:' }, ...outros.map((c) => ({
            rotulo: '🔊 ' + c.nome,
            acao: async () => {
                try {
                    await api('POST', `/servidores/${servidorAtual.id}/mover`, { usuario, canal: c.id });
                    mostrarNotificacao(`${nome} vai pro canal "${c.nome}" em alguns segundos.`, 'info');
                } catch (err) { mostrarNotificacao('Não consegui mover: ' + err.message); }
            }
        }))]
    };
}
// As opções sobre uma pessoa (usadas no menu da lista de membros e no menu de quem está na chamada).
// naChamada = o menu veio da lista da chamada (não mostra "entrar na chamada").
function itensDePessoa(usuario, nome, { naChamada = false } = {}) {
    const eu = obterIdentidadeUsuario();
    const ehEu = usuario === eu;
    const idDiscord = /^discord:(\d+)$/.exec(usuario);
    {
        const itens = [{ id: 'perfil', rotulo: ehEu ? '👤 Ver o meu perfil' : '👤 Ver perfil', acao: () => abrirPerfil(usuario) }];
        { const info = presencaParticipantes.get(usuario); if (info && info.transmitindo) itens.unshift({ id: 'ver-tela', rotulo: '🔴 Ver a transmissão (prévia)', acao: () => abrirPerfil(usuario) }); }
        if (ehEu) {
            itens.push({ id: 'status', rotulo: '💬 Mudar o meu status', acao: () => editarStatusPersonalizado() });
        } else {
            itens.push(itemAmizade(usuario));
            itens.push(itemLigacao(usuario, nome));
            // Está numa chamada deste servidor? Dá pra entrar direto na mesma.
            const info = presencaParticipantes.get(usuario);
            const canal = !naChamada && info && info.canalVoz ? (servidorAtual.canais || []).find((c) => c.id === info.canalVoz && c.tipo === 'voz') : null;
            if (canal && !(vozConectada() && canalVozAtual && canalVozAtual.id === canal.id)) {
                itens.push({ id: 'chamada', rotulo: `🔊 Entrar na chamada (${String(canal.nome).slice(0, 24)})`, acao: () => entrarCanalVoz(canal) });
            }
        }
        itens.push({ separador: true });
        itens.push({ id: 'copiar-nome', rotulo: '📋 Copiar o nome', acao: () => copiarTexto(String(nome || ''), 'Nome copiado!') });
        if (idDiscord) itens.push({ id: 'copiar-id', rotulo: '🆔 Copiar o ID do Discord', acao: () => copiarTexto(idDiscord[1], 'ID copiado!') });
        const membro = (servidorAtual.membros || []).find((m) => String(m.usuario) === usuario);
        { const mover = !ehEu && itemMoverPessoa(usuario, nome); if (mover) { itens.push({ separador: true }); itens.push(mover); } }
        // Dono do servidor: gerenciar o membro.
        if (!ehEu && servidorAtual.souDono && membro && !membro.dono) {
            itens.push({ separador: true });
            itens.push({ id: 'dar-servidor', rotulo: '👑 Dar o servidor pra esta pessoa', acao: () => transferirServidor(membro) });
            itens.push({ id: 'expulsar', rotulo: '🚪 Expulsar do servidor', perigo: true, acao: () => expulsarMembro(membro) });
        }
        // Administração do Estrivisor.
        if (!ehEu && acessoAdmin) {
            const cargos = cargosDe(usuario);
            const ehFundador = cargos.includes('fundador');
            const ehMod = cargos.includes('moderador');
            itens.push({ separador: true });
            itens.push({ id: 'ficha', rotulo: '🗂️ Ficha (administração)', acao: () => abrirFichaAdmin(usuario) });
            itens.push({ id: 'susto', rotulo: '😱 Mandar susto', acao: () => abrirEnviarSusto({ usuario, nome }) });
            if (!ehFundador && (papelAdmin === 'admin' || !ehMod)) itens.push({ id: 'advertir', rotulo: '⚠️ Advertir', acao: () => advertirPessoa({ usuario, nome }) });
            if (papelAdmin === 'admin' && !ehFundador && idDiscord) {
                itens.push({ id: 'moderador', rotulo: ehMod ? '🛡️ Tirar de moderador' : '🛡️ Tornar moderador', acao: () => alternarModeradorPeloMenu(usuario, nome, ehMod) });
            }
        }
        if (!ehEu) { itens.push({ separador: true }); itens.push(itemDenunciar(usuario, nome)); }
        return itens;
    }
}
async function alternarModeradorPeloMenu(usuario, nome, ehMod) {
    const r = await pedirTexto({
        titulo: ehMod ? `Tirar ${nome} de moderador?` : `Tornar ${nome} moderador?`,
        dica: ehMod ? 'A pessoa perde os poderes na hora e recebe um aviso.' : 'Moderadores liberam pedidos de acesso, advertem, escrevem notas e cuidam das denúncias (suspensão de até 7 dias). Não podem banir. A pessoa recebe um aviso.',
        semCampo: true, rotuloOk: ehMod ? 'Tirar' : 'Tornar moderador',
    });
    if (!r) return;
    try {
        if (ehMod) await api('DELETE', `/admin/moderadores/${encodeURIComponent(usuario)}`);
        else await api('POST', '/admin/moderadores', { usuario });
        mostrarNotificacao(ehMod ? `${nome} não é mais moderador.` : `${nome} agora é moderador.`, 'info');
        carregarConquistasMembros();
    } catch (err) { mostrarNotificacao('Não foi possível: ' + err.message); }
}

// ============================================================
// Inicialização
// ============================================================
carregarPreferenciasAudio();
carregarFundo();
carregarPreferenciasVideo();
atualizarBotaoMicrofone();
renderizarListaCanais();
aplicarNomeServidor();
iniciarPerfil();
