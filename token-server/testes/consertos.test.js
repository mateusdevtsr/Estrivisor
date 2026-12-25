'use strict';
// Falhas achadas na revisão da 3.17.1: cada uma tem um teste que falhava antes do conserto.
const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const os = require('os'); const path = require('path');
const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'cons-'));
Object.assign(process.env, { LIVEKIT_API_KEY: 'k', LIVEKIT_API_SECRET: 's'.repeat(32), INVITE_KEY: 'convite-de-teste', LIVEKIT_URL: 'ws://127.0.0.1:9', DATA_FILE: path.join(pasta, 'servidores.json'), ACESSO_RESTRITO: '0', ADMIN_DISCORD_IDS: '10000000000000001', IMAGENS_DIA_MB: '1', PRAZO_LIVEKIT_MS: '300' });
const srv = require('../server'); const { extrairMeta } = require('../previa'); const { criarConversas } = require('../conversas');
const ID = { chefe: 'discord:10000000000000001', ana: 'discord:10000000000000002', bia: 'discord:10000000000000003' };
const chave = {}; for (const [n, u] of Object.entries(ID)) chave[n] = srv.sessoes.criar({ usuario: u, tipo: 'discord', perfil: { nome: n, avatar: null } }).chave;
chave.anaCelular = srv.sessoes.criar({ usuario: ID.ana, tipo: 'discord', perfil: { nome: 'ana', avatar: null } }).chave;
let base; let http;
const api = async (q, metodo, rota, corpo) => { const r = await fetch(base + rota, { method: metodo, headers: { 'content-type': 'application/json', 'x-invite-key': 'convite-de-teste', authorization: 'Bearer ' + chave[q] }, body: corpo ? JSON.stringify(corpo) : undefined }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
let sid; const voz = 'geral-voz'; const sala = () => `${sid}__${voz}`;
test.before(async () => {
  await new Promise((ok) => { http = srv.app.listen(0, '127.0.0.1', ok); }); base = `http://127.0.0.1:${http.address().port}`;
  sid = (await api('bia', 'POST', '/servidores', { nome: 'B' })).servidor.id;
  const c = (await api('bia', 'POST', `/servidores/${sid}/convites`)).convite.codigo;
  assert.strictEqual((await api('ana', 'POST', '/convites/usar', { codigo: c })).status, 200);
});
test.after(() => { http.close(); setTimeout(() => process.exit(), 300).unref(); });

test('prévia: página feita para travar é lida depressa, e as normais continuam certas', () => {
  for (const p of ['<meta ', '<title>', '<title ', '<meta a', '<meta' + ' '.repeat(50), ' ', '<meta charset=', '<']) {
    const t = Date.now(); extrairMeta('<meta ' + p.repeat(Math.ceil(300000 / p.length))); assert.ok(Date.now() - t < 500, JSON.stringify(p.slice(0, 12)) + ' ' + (Date.now() - t) + 'ms');
  }
  assert.deepStrictEqual(extrairMeta('<head><title data-x="1">Oi &amp; tchau</title><meta name="description" content="uma\n descrição"/><meta property=\'og:site_name\' content=\'Site\'>'), { titulo: 'Oi & tchau', descricao: 'uma descrição', site: 'Site' });
  assert.strictEqual(extrairMeta('<meta\n property="og:title"\n content="Quebrado em linhas" />').titulo, 'Quebrado em linhas');
});
test('apagar a conta de quem só reagiu: some do disco', () => {
  const f = path.join(pasta, 'c.json'); let c = criarConversas({ arquivo: f }); c.enviar('c:a:b', { usuario: 'discord:1', nome: 'A', texto: 'oi' }); c.reagir('c:a:b', 1, 'discord:2', '👍'); c.gravarAgora();
  assert.strictEqual(c.apagarDe('discord:2'), 0); c.gravarAgora(); c = criarConversas({ arquivo: f }); assert.strictEqual(c.mensagem('c:a:b', 1).reacoes, undefined);
});
test('imagens: limite por dia por pessoa', async () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), Buffer.alloc(400000, 1)]).toString('base64'); const r = [];
  for (let i = 0; i < 3; i++) r.push((await api('ana', 'POST', `/servidores/${sid}/canais/geral-texto/imagens`, { dados: png, texto: '' })).status);
  assert.deepStrictEqual(r, [201, 201, 429]);
  assert.strictEqual((await api('bia', 'POST', `/servidores/${sid}/canais/geral-texto/imagens`, { dados: png, texto: '' })).status, 201); // só vale para quem passou
});
test('mover: só o aparelho que está na chamada recebe o aviso', async () => {
  const outro = (await api('bia', 'POST', `/servidores/${sid}/canais`, { tipo: 'voz', nome: 'Outra' })).canal.id;
  await api('ana', 'POST', `/servidores/${sid}/presenca`, { nome: 'ana', canalVoz: voz });
  assert.strictEqual((await api('bia', 'POST', `/servidores/${sid}/mover`, { usuario: ID.ana, canal: outro })).status, 200);
  assert.strictEqual((await api('anaCelular', 'GET', '/chamadas')).mover, null);
  assert.strictEqual((await api('ana', 'GET', '/chamadas')).mover.canalId, outro);
  assert.strictEqual((await api('ana', 'GET', '/chamadas')).mover, null);
});
test('qualidade: acima do limite é anotado uma vez, dentro do limite não', async () => {
  const tela = (u, w, h) => ({ identity: u, tracks: [{ sid: 'T', source: 3, muted: false, width: w, height: h }] });
  srv._trocarRoomService({ listRooms: async () => [{ name: sala(), numParticipants: 3 }], listParticipants: async () => [tela(ID.ana, 1920, 1080), tela(ID.bia, 1280, 720), tela(ID.chefe, 3840, 2160)], mutePublishedTrack: async () => { throw new Error('não era para parar'); } });
  for (let i = 0; i < 4; i++) await srv._fotografar();
  const h = (await api('chefe', 'GET', '/admin/historico')).historico.filter((x) => x.acao === 'qualidade-acima');
  assert.deepStrictEqual(h.map((x) => x.alvo), [ID.ana]); assert.match(h[0].detalhe, /1920×1080.*1280×720/);
});
test('expulso que volta com a entrada antiga é tirado de novo; quem pode ficar, fica', async () => {
  const tirados = []; let dentro = [{ identity: ID.ana, tracks: [] }, { identity: ID.bia, tracks: [] }];
  srv._trocarRoomService({ removeParticipant: async (s, u) => { tirados.push([s, u]); dentro = dentro.filter((p) => p.identity !== u); }, listRooms: async (n) => (n || []).filter((x) => x === sala()).map((name) => ({ name })), listParticipants: async () => dentro });
  assert.strictEqual((await api('bia', 'POST', `/servidores/${sid}/expulsar`, { alvo: ID.ana })).status, 200);
  tirados.length = 0; await srv._conferirSaidas(); assert.deepStrictEqual(tirados, []);
  dentro.push({ identity: ID.ana, tracks: [] }); await srv._conferirSaidas(); assert.deepStrictEqual(tirados, [[sala(), ID.ana]]);
  // desfeita a expulsão e com convite novo, não é mais tirada
  await api('bia', 'DELETE', `/servidores/${sid}/banidos/${ID.ana}`); const c = (await api('bia', 'POST', `/servidores/${sid}/convites`)).convite.codigo; assert.strictEqual((await api('ana', 'POST', '/convites/usar', { codigo: c })).status, 200);
  dentro.push({ identity: ID.ana, tracks: [] }); tirados.length = 0; await srv._conferirSaidas(); assert.deepStrictEqual(tirados, []);
});
test('LiveKit travado não segura o pedido de quem expulsa', async () => {
  srv._trocarRoomService({ removeParticipant: () => new Promise(() => {}), listRooms: () => new Promise(() => {}), listParticipants: () => new Promise(() => {}) });
  const t = Date.now(); assert.strictEqual((await api('bia', 'POST', `/servidores/${sid}/expulsar`, { alvo: ID.ana })).status, 200); assert.ok(Date.now() - t < 1500);
});

// ---------- 3.17.2, segunda parte ----------
const perfilDe = (q, alvo) => api(q, 'GET', '/perfil/' + encodeURIComponent(ID[alvo]));
const pingar = (q, corpo = {}) => api(q, 'POST', `/servidores/${sid}/presenca`, { nome: q, ...corpo });
async function trazerAna() { // um teste acima expulsou a ana
  await api('bia', 'DELETE', `/servidores/${sid}/banidos/${ID.ana}`);
  const c = (await api('bia', 'POST', `/servidores/${sid}/convites`)).convite.codigo;
  await api('ana', 'POST', '/convites/usar', { codigo: c, nomeUsuario: 'ana' });
}
test('perfil privado, apps antigos: um aparelho não desfaz a marcação do outro', async () => {
  await trazerAna();
  assert.strictEqual((await perfilDe('bia', 'ana')).status, 200);
  await pingar('ana', { perfilPrivado: true }); assert.strictEqual((await perfilDe('bia', 'ana')).status, 403);
  await pingar('anaCelular', { perfilPrivado: false }); assert.strictEqual((await perfilDe('bia', 'ana')).status, 403); // antes: 200
  assert.strictEqual((await perfilDe('ana', 'ana')).status, 200); // a própria pessoa sempre vê
  await pingar('ana', { perfilPrivado: false }); assert.strictEqual((await perfilDe('bia', 'ana')).status, 200); // desmarcou onde tinha marcado
  await pingar('ana', { perfilPrivado: true }); await pingar('anaCelular', { perfilPrivado: true });
  await pingar('ana', { perfilPrivado: false }); assert.strictEqual((await perfilDe('bia', 'ana')).status, 403); // o celular ainda está marcado
});
test('perfil privado na conta: vale para todos os aparelhos e o aviso de app antigo não muda', async () => {
  assert.deepStrictEqual(await api('ana', 'GET', '/conta/privacidade'), { status: 200, perfilPrivado: true, naConta: false }); // veio do app antigo
  assert.deepStrictEqual(await api('ana', 'POST', '/conta/privacidade', { perfilPrivado: true }), { status: 200, perfilPrivado: true, naConta: true });
  for (const q of ['ana', 'anaCelular']) { await pingar(q, { perfilPrivado: false }); assert.strictEqual((await perfilDe('bia', 'ana')).status, 403); }
  assert.strictEqual((await api('anaCelular', 'GET', '/conta/privacidade')).perfilPrivado, true);
  await api('anaCelular', 'POST', '/conta/privacidade', { perfilPrivado: false }); await pingar('ana', { perfilPrivado: true });
  assert.strictEqual((await perfilDe('bia', 'ana')).status, 200);
  assert.strictEqual((await api('ana', 'POST', '/conta/privacidade', { perfilPrivado: 'sim' })).status, 400);
  assert.deepStrictEqual(await api('bia', 'GET', '/conta/privacidade'), { status: 200, perfilPrivado: false, naConta: false }); // só a dela
});
test('perfil dos outros não mostra quem é privado nem desconhecidos; exportar não leva o ID de ninguém', async () => {
  const E = require('../estatisticas'); const f = path.join(pasta, 'est2.json'); let t = 1e12;
  const e = E.criarEstatisticas({ arquivo: f, agora: () => t }); // as mesmas contas do servidor, por um arquivo à parte
  for (let i = 0; i < 3; i++) { e.aviso(ID.bia, 's', { voz: true, parceiros: [ID.ana, ID.chefe] }); t += 10000; }
  assert.strictEqual(e.resumoCompleto(ID.bia).topParceiros.length, 2);
  // No servidor de verdade: bia fica em chamada com a ana. O chefe não está em nenhum servidor com ninguém.
  const real = srv._estatisticas; const p = real.pessoaDe(ID.bia); p.parceiros = { [ID.ana]: 900, [ID.chefe]: 700 };
  await api('ana', 'POST', '/conta/privacidade', { perfilPrivado: false });
  const caio = 'discord:10000000000000009'; chave.caio = srv.sessoes.criar({ usuario: caio, tipo: 'discord', perfil: { nome: 'caio', avatar: null } }).chave;
  await api('caio', 'POST', '/convites/usar', { codigo: (await api('bia', 'POST', `/servidores/${sid}/convites`)).convite.codigo });
  const nomes = async (q) => (await perfilDe(q, 'bia')).topParceiros.map((x) => x.nome);
  assert.deepStrictEqual(await nomes('caio'), ['ana']); // o chefe é desconhecido para o caio
  await api('ana', 'POST', '/conta/privacidade', { perfilPrivado: true });
  assert.deepStrictEqual(await nomes('caio'), []); assert.deepStrictEqual(await nomes('ana'), ['ana']); // ela mesma se vê
  assert.strictEqual((await nomes('bia')).length, 2); // no seu próprio perfil aparece todo mundo
  const dados = await api('bia', 'GET', '/conta/dados'); const texto = JSON.stringify(dados);
  assert.deepStrictEqual([...new Set(texto.match(/discord:\d+/g))], [ID.bia]);
  assert.deepStrictEqual(dados.estatisticasDoPerfil.tempoEmChamadaCom.map((x) => x.segundos), [900, 700]); assert.strictEqual(dados.estatisticasDoPerfil.tempoEmChamadaCom[0].nome, 'ana');
});
test('painel: "nova" é a versão lançada, e a mínima não pode ser uma que ainda não saiu', async () => {
  const com = async (q, v, metodo, rota, corpo) => { const r = await fetch(base + rota, { method: metodo, headers: { 'content-type': 'application/json', 'x-invite-key': 'convite-de-teste', 'x-app-versao': v, authorization: 'Bearer ' + chave[q] }, body: corpo ? JSON.stringify(corpo) : undefined }); return { status: r.status, ...(await r.json()) }; };
  const { obter, atualizar } = srv.downloads; let lancadas = ['3.17.1', '3.17.0']; let noAr = true; let consultas = 0;
  const estado = () => ({ ok: noAr, versoes: lancadas.map((versao) => ({ versao, preRelease: false })) });
  srv.downloads.obter = estado; srv.downloads.atualizar = async () => { consultas++; return estado(); };
  try {
    await com('bia', '3.17.1', 'GET', '/servidores'); await com('ana', '3.17.0', 'GET', '/servidores');
    let v = (await com('chefe', '3.18.0', 'GET', '/admin/resumo')).versoes; // o chefe testando uma versão que não saiu
    assert.strictEqual(v.nova, '3.17.1'); assert.deepStrictEqual(v.atrasados.map((x) => x.usuario), [ID.ana]);
    const minima = (x) => com('chefe', '3.18.0', 'POST', '/admin/sistema/config', { versaoMinima: x });
    const r = await minima('3.18.0'); assert.strictEqual(r.status, 400); assert.match(r.erro, /ainda não foi lançada.*3\.17\.1/); assert.strictEqual(consultas, 1);
    assert.strictEqual((await com('bia', '3.17.1', 'GET', '/servidores')).status, 200);
    assert.strictEqual((await minima('3.17.1')).status, 200); assert.strictEqual((await com('ana', '3.17.0', 'GET', '/servidores')).status, 426); // lançada: pode
    srv.downloads.atualizar = async () => { lancadas = ['3.18.0', ...lancadas]; return estado(); }; // acabou de lançar: a consulta nova encontra
    assert.strictEqual((await minima('3.18.0')).status, 200); assert.strictEqual((await minima('')).status, 200);
    noAr = false; lancadas = []; v = (await com('chefe', '3.18.0', 'GET', '/admin/resumo')).versoes; assert.strictEqual(v.nova, '3.18.0'); // sem GitHub: como era antes
  } finally { Object.assign(srv.downloads, { obter, atualizar }); await com('chefe', '9.9.9', 'POST', '/admin/sistema/config', { versaoMinima: '' }); }
});
const DADOS = { // módulo -> [função que cria, dados bons, como ler de volta]
  servidores: ['criarRepositorio', { versao: 1, servidores: [{ id: 's1', nome: 'A', dono: 'x', membros: [], canais: [] }] }, (m) => m.listarTodos().length], conversas: ['criarConversas', { versao: 1, conversas: { 'c:a:b': { seq: 1, msgs: [{ seq: 1, usuario: 'x', texto: 'oi', ts: 1 }] } } }, (m) => m.ultimaSeq('c:a:b')],
  amigos: ['criarAmigos', { versao: 1, usuarios: { x: { nome: 'X', codigo: 'ABCDEFGH', codigoSorteado: true } }, amizades: [], pedidos: [] }, (m) => m.todos().length], acesso: ['criarAcesso', { versao: 1, autorizados: { x: { nome: 'X', desde: 1 } }, pedidos: {} }, (m) => m.listar().autorizados.length],
  chaves: ['criarChaves', { versao: 1, chaves: {}, concedidos: { x: { nivel: 'max', desde: 1 } } }, (m) => m.nivelDe('x').rank / 3], estatisticas: ['criarEstatisticas', { versao: 1, pessoas: { x: { msgs: 1, dias: {}, jogos: {}, parceiros: {} } } }, (m) => m.todas().length],
  adminextra: ['criarAdminExtra', { versao: 1, moderadores: { x: { desde: 1 } } }, (m) => m.listarModeradores().length], sessoes: ['criarSessoes', { versao: 1, sessoes: [{ hash: 'h', usuario: 'x', perfil: { nome: 'X' }, criadaEm: Date.now(), ultimoUso: Date.now() }] }, (m) => m.todos().length],
  metricas: ['criarMetricas', { versao: 1, inicio: 1, dias: {}, conhecidos: { 'discord:1': '2026-12-01' } }, (m) => m.resumo().conhecidos],
};
test('arquivo de dados estragado: volta pela cópia; com os dois ruins começa vazio, mas o original fica guardado e o painel avisa', () => {
  const { listarEstragados } = require('../lerdados'); const quieto = { error() {}, warn() {}, info() {} };
  for (const [nome, [cria, bom, ler]] of Object.entries(DADOS)) {
    const dir = fs.mkdtempSync(path.join(pasta, nome + '-')); const f = path.join(dir, nome + '.json'); const abrir = () => require('../' + nome)[cria]({ arquivo: f, log: quieto });
    const guardados = () => fs.readdirSync(dir).filter((x) => x.includes('.corrompido-')).sort();
    fs.writeFileSync(f, JSON.stringify(bom)); assert.strictEqual(ler(abrir()), 1, nome + ' bom'); assert.deepStrictEqual(guardados(), []);
    fs.writeFileSync(f, '{"meta'); fs.writeFileSync(f + '.bak', JSON.stringify(bom));
    assert.strictEqual(ler(abrir()), 1, nome + ' pela cópia'); assert.strictEqual(ler(abrir()), 1, nome + ' de novo'); assert.doesNotThrow(() => JSON.parse(fs.readFileSync(f, 'utf8')));
    assert.strictEqual(guardados().length, 1); assert.strictEqual(fs.readFileSync(path.join(dir, guardados()[0]), 'utf8'), '{"meta');
    assert.deepStrictEqual(listarEstragados([dir]).map((x) => [x.arquivo, x.vazio]), [[nome + '.json', false]]);
    fs.writeFileSync(f, 'ruim-1'); fs.writeFileSync(f + '.bak', 'ruim-2'); fs.utimesSync(f, 1e9, 1e9); fs.utimesSync(f + '.bak', 1e9, 1e9);
    assert.strictEqual(ler(abrir()), 0, nome + ' vazio'); assert.strictEqual(ler(abrir()), 0);
    const g = guardados().map((x) => fs.readFileSync(path.join(dir, x), 'utf8')); assert.ok(g.includes('ruim-1') && g.includes('ruim-2'), nome + ' guardou os dois'); assert.strictEqual(g.length, 3, nome + ' sem repetir');
    assert.ok(listarEstragados([dir]).some((x) => x.vazio)); assert.deepStrictEqual(listarEstragados([dir], Date.now() + 31 * 864e5), []); // o aviso some em 30 dias
  }
  for (const [nome, cria, arq, corpo] of [['moderacao', 'criarModeracao', 'arquivoDenuncias', { itens: [] }], ['notificacoes', 'criarNotificacoes', 'arquivo', { aparelhos: {} }], ['sustos', 'criarSustos', 'arquivo', { desligados: [] }]]) {
    const dir = fs.mkdtempSync(path.join(pasta, nome + '-')); const f = path.join(dir, nome + '.json'); fs.writeFileSync(f, '{"meta'); require('../' + nome)[cria]({ [arq]: f, log: quieto });
    assert.strictEqual(fs.readdirSync(dir).filter((x) => /\.corrompido-\d+-vazio$/.test(x)).length, 1, nome); fs.writeFileSync(f, JSON.stringify(corpo));
  }
  assert.deepStrictEqual(listarEstragados(['/nao/existe']), []);
});
test('disco cheio: a gravação que falhou é tentada de novo sem precisar de outra mudança', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] }); const erros = []; const log = { error: (...a) => erros.push(a.join(' ')) };
  const f = path.join(pasta, 'cheio.json'); const c = criarConversas({ arquivo: f, log, gravarApos: 1000 }); const real = fs.writeFileSync;
  try { fs.writeFileSync = () => { throw new Error('ENOSPC: no space left on device'); }; c.enviar('c:a:b', { usuario: 'discord:1', nome: 'A', texto: 'oi' }); t.mock.timers.tick(1000); } finally { fs.writeFileSync = real; }
  assert.strictEqual(erros.length, 1); assert.ok(!fs.existsSync(f)); t.mock.timers.tick(30000); assert.match(fs.readFileSync(f, 'utf8'), /"oi"/);
});
test('qualidade: parar e voltar a transmitir no mesmo dia não anota outra vez', async () => {
  const caio = 'discord:10000000000000009'; let w = 1920; let h = 1080;
  srv._trocarRoomService({ listRooms: async () => [{ name: sala(), numParticipants: 1 }], listParticipants: async () => [{ identity: caio, tracks: [{ sid: 'T', source: 3, muted: false, width: w, height: h }] }], mutePublishedTrack: async () => {} });
  const quantas = async () => (await api('chefe', 'GET', '/admin/historico')).historico.filter((x) => x.acao === 'qualidade-acima' && x.alvo === caio).length;
  await srv._fotografar(); await srv._fotografar(); assert.strictEqual(await quantas(), 1);
  w = 1280; h = 720; await srv._fotografar(); w = 1920; h = 1080; for (let i = 0; i < 3; i++) await srv._fotografar(); assert.strictEqual(await quantas(), 1);
});
test('prévia: "<" e ">" dentro das aspas não cortam o título, e nome de atributo gigante não trava', () => {
  assert.strictEqual(extrairMeta('<meta property="og:title" content="Eu <3 isso > tudo">').titulo, 'Eu <3 isso > tudo');
  assert.deepStrictEqual(extrairMeta('<meta property="og:title" content="quebrada <meta property="og:site_name" content="Site"><title>T</title>'), { titulo: 'T', descricao: '', site: 'Site' });
  const t = Date.now(); extrairMeta(('<meta ' + 'a'.repeat(3980) + '>').repeat(75)); assert.ok(Date.now() - t < 500, (Date.now() - t) + 'ms');
});
test('perfil privado, app antigo que entrou de novo na conta: ainda dá para voltar a ser público', () => {
  let t = 1e12; const e = require('../estatisticas').criarEstatisticas({ agora: () => t }); const avisa = (aparelho, privado) => e.aviso('x', 's', { privado, aparelho });
  avisa('login-1', true); t += 5000; avisa('login-2', true); avisa('login-2', false); assert.strictEqual(e.ehPrivado('x'), true); // o outro pode ser o celular, aberto agora
  avisa('login-2', true); t += 11 * 60000; avisa('login-2', true); avisa('login-2', false); assert.strictEqual(e.ehPrivado('x'), false); // o primeiro não aparece há 11 minutos
  avisa('login-3', false); assert.strictEqual(e.ehPrivado('x'), false); e.definirPrivado('x', true); avisa('login-3', false); assert.deepStrictEqual(e.privacidade('x'), { perfilPrivado: true, naConta: true });
});
test('arquivo estragado sem espaço para copiar (ou sem permissão de leitura): troca o nome e não perde', () => {
  const dir = fs.mkdtempSync(path.join(pasta, 'semespaco-')); const f = path.join(dir, 'conversas.json'); fs.writeFileSync(f, '{"meta'); const real = fs.copyFileSync;
  try { fs.copyFileSync = () => { throw new Error('ENOSPC'); }; criarConversas({ arquivo: f, log: { error() {} } }); } finally { fs.copyFileSync = real; }
  const g = fs.readdirSync(dir); assert.strictEqual(g.length, 1); assert.match(g[0], /^conversas\.json\.corrompido-\d+-vazio$/); assert.strictEqual(fs.readFileSync(path.join(dir, g[0]), 'utf8'), '{"meta');
});
