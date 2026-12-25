'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { criarEstatisticas } = require('../estatisticas');
const { criarMedalhas, TITULOS } = require('../medalhas');
const C = require('../conquistas');
const { criarSessoes } = require('../sessoes');

const H = 3600;
function nova({ inicio = '2026-11-10T18:00:00Z', dados = null, fundador = 'chefe', desde = 0 } = {}) {
  let t = Date.parse(inicio);
  let arquivo = null;
  if (dados) { arquivo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'med-')), 'e.json'); fs.writeFileSync(arquivo, JSON.stringify({ versao: 1, pessoas: dados })); }
  const e = criarEstatisticas({ arquivo, agora: () => t, gravarApos: 1e6 });
  const ganhas = [];
  const m = criarMedalhas({ estatisticas: e, agora: () => t, ehFundador: (u) => u === fundador, inicioDe: () => desde, aoGanhar: (u, a) => ganhas.push(u + ':' + a.id + ':' + a.nivel) });
  // Todos na mesma sala avisando a cada 10 s durante "s" segundos.
  function ficar(gente, s, extra = {}, canal = 'v1') {
    for (let i = 0; i <= s; i += 10) {
      gente.forEach((u) => {
        const parceiros = gente.filter((x) => x !== u);
        m.presenca(u, 's1', { canal, parceiros, membros: ['a', 'b', 'c', 'd', 'e'], ...extra });
        e.aviso(u, 's1', { voz: true, parceiros });
      });
      if (i < s) t += 10000;
    }
  }
  function sair(u, sobraram = 0) { e.aviso(u, 's1', { voz: false }); m.presenca(u, 's1', { canal: null, sobraram }); }
  return { e, m, ganhas, ficar, sair, passa: (s) => { t += s * 1000; }, hora: (iso) => { t = Date.parse(iso); }, nivel: (u, id) => m.situacao(u).find((c) => c.id === id).nivel, secretas: (u) => Object.keys((e.lerPessoa(u) || {}).secretas || {}) };
}
const pessoa = (x = {}) => ({ desde: 1, privado: false, voz: 0, tela: 0, noite: 0, msgs: 0, reacoes: 0, maiorSessao: 0, jogos: {}, parceiros: {}, dias: {}, ...x });

test('regras: níveis crescentes, ids únicos e todo prêmio aponta para uma medalha que existe', () => {
  const ids = [...C.LISTA, ...C.SECRETAS].map((c) => c.id);
  assert.strictEqual(new Set(ids).size, ids.length);
  assert.strictEqual(C.LISTA.length, 17); assert.strictEqual(C.SECRETAS.length, 16);
  for (const c of C.LISTA) {
    assert.ok(c.metas.length === 1 || c.metas.length === 3, c.id);
    assert.deepStrictEqual([...c.metas].sort((a, b) => a - b), c.metas);
    for (const m of c.metas) assert.ok(c.desc(m) && !/undefined|NaN/.test(c.desc(m)), c.id);
  }
  for (const e of C.EMOTES) assert.ok(ids.includes(e.de) || ['secreta', 'fundador'].includes(e.de), e.id);
  assert.strictEqual(C.emoteDoCodigo(' :est-fogo: '), 'fogo');
  for (const x of [':est-nada:', 'oi :est-fogo:', '🔥', null]) assert.strictEqual(C.emoteDoCodigo(x), null);
});

test('quem já tinha horas e medalhas continua com elas, sem chuva de avisos na primeira vez', () => {
  const { m, e, ficar, ganhas, nivel } = nova({ dados: { a: pessoa({ voz: 210 * H, maiorSessao: 5 * H, msgs: 400, reacoes: 120, noite: 6 * H }) } });
  assert.strictEqual(nivel('a', 'radialista'), 2);
  ficar(['a', 'b'], 60);
  assert.deepStrictEqual(ganhas.filter((x) => x.startsWith('a:') && !x.includes(':s_')), []);
  for (const [id, n] of [['radialista', 2], ['maratonista', 1], ['tagarela', 1], ['reator', 1], ['coruja', 1], ['novato', 1]]) assert.strictEqual(nivel('a', id), n, id);
  e.lerPessoa('a').m.voz = 0; // mesmo que uma regra mude, o nível alcançado fica
  assert.strictEqual(nivel('a', 'radialista'), 2);
});

test('tempo sozinho não conta para o Radialista, mas aparece no perfil', () => {
  const { e, m, ficar } = nova();
  ficar(['a'], 600);
  assert.strictEqual(e.resumoCompleto('a').voz, 600);
  assert.strictEqual(m.resumo('a').m.voz, 0);
  ficar(['a', 'b'], 600);
  assert.ok(Math.abs(m.resumo('a').m.voz - 600) <= 10);
});

test('Maratonista: queda curta não zera, longa zera; e avisar outro servidor não atrapalha', () => {
  const { m, e, ficar, passa } = nova();
  ficar(['a', 'b'], 600);
  e.aviso('a', 's2', { voz: false }); m.presenca('a', 's2', { canal: null });
  passa(200); ficar(['a', 'b'], 600);
  assert.ok(m.resumo('a').m.maiorSessao >= 1190, String(m.resumo('a').m.maiorSessao));
  passa(400); ficar(['a', 'b'], 300);
  assert.ok(m.resumo('a').m.maiorSessao < 1300);
  const k = nova(); // sequência das estatísticas com 2 servidores
  for (let i = 0; i < 10; i++) { k.e.aviso('a', 's1', { voz: true }); k.e.aviso('a', 's2', { voz: false }); k.passa(10); }
  assert.strictEqual(k.e.resumoCompleto('a').maiorSessao, 90);
});

test('subir de nível avisa uma vez; os avisos saem da fila quando o app confirma', () => {
  const { m, e, ficar, ganhas } = nova();
  ficar(['a', 'b'], 40);
  e.lerPessoa('a').m.voz = 50 * H - 5;
  ficar(['a', 'b'], 90);
  assert.strictEqual(ganhas.filter((x) => x === 'a:radialista:1').length, 1);
  assert.ok(m.pendentes('a').some((x) => x.id === 'radialista' && x.nivel === 1));
  m.avisosVistos('a', m.pendentes('a').length);
  assert.deepStrictEqual(m.pendentes('a'), []);
});

test('limites por dia e reação repetida na mesma mensagem', () => {
  const { m, passa } = nova();
  for (let i = 0; i < 200; i++) m.reacao('a', 'c#1');
  assert.strictEqual(m.resumo('a').m.reacoes, 1);
  for (let i = 0; i < 200; i++) { m.reacao('a', 'c#' + i); m.mensagem('a'); m.som('a'); }
  assert.strictEqual(m.resumo('a').m.reacoes, 30); assert.strictEqual(m.resumo('a').m.msgs, 100); assert.strictEqual(m.resumo('a').m.sons, 30);
  passa(86400); m.som('a');
  assert.strictEqual(m.resumo('a').m.sons, 31);
});

test('cinema, casa cheia e virar a noite', () => {
  const a = nova();
  a.ficar(['a', 'b'], 19 * 60, { cinemaCom: 1 }); assert.strictEqual(a.m.resumo('a').m.cinema, 0);
  a.ficar(['a', 'b'], 40 * 60, { cinemaCom: 1 }); assert.strictEqual(a.m.resumo('a').m.cinema, 1); // sessão comprida conta uma
  a.passa(600); a.ficar(['a', 'b'], 21 * 60, { cinemaCom: 1 }); assert.strictEqual(a.m.resumo('a').m.cinema, 2);
  assert.strictEqual(a.m.resumo('a').m.casaCheia, 0);
  a.ficar(['a', 'b', 'c'], 30, { membros: ['a', 'b', 'c'] }); a.ficar(['a', 'b', 'c'], 30, { membros: ['a', 'b', 'c'] });
  assert.strictEqual(a.m.resumo('a').m.casaCheia, 1);
  const n = nova({ inicio: '2026-11-11T02:50:00Z' }); // 23h50
  n.ficar(['a', 'b'], 6 * H + 15 * 60); // até 6h05
  assert.strictEqual(n.nivel('a', 'amanhecer'), 1);
  const tarde = nova({ inicio: '2026-11-11T03:10:00Z' }); // entrou 0h10
  tarde.ficar(['a', 'b'], 6 * H);
  assert.strictEqual(tarde.nivel('a', 'amanhecer'), 0);
});

test('secretas de chamada', () => {
  let x = nova(); x.ficar(['a'], H + 20); assert.ok(x.secretas('a').includes('s_sozinho'));
  x = nova(); x.ficar(['a', 'b'], 2 * H + 20, { mudo: true }); assert.ok(x.secretas('a').includes('s_mudo'));
  x = nova(); for (let i = 0; i < 5; i++) { x.m.presenca('a', 's1', { canal: 'v1', parceiros: [] }); x.passa(5); x.sair('a'); x.passa(5); } assert.ok(x.secretas('a').includes('s_javolto'));
  x = nova(); x.ficar(['a', 'b', 'c'], 20, { transmito: true, transmitindo: 3 }); assert.ok(x.secretas('b').includes('s_central'));
  x = nova(); x.m.presenca('a', 's1', { canal: 'v1' }); x.passa(2); x.m.presenca('b', 's1', { canal: 'v1' }); assert.deepStrictEqual([x.secretas('a'), x.secretas('b')], [['s_telepatia'], ['s_telepatia']]);
  x = nova(); x.m.presenca('a', 's1', { canal: 'v1' }); x.passa(5); x.m.presenca('b', 's1', { canal: 'v1' }); assert.deepStrictEqual(x.secretas('a'), []);
  x = nova(); x.ficar(['a', 'b', 'c'], 20); x.sair('a', 2); x.passa(20); x.sair('b', 1); x.passa(20); x.sair('c', 0); for (const u of ['a', 'b', 'c']) assert.ok(x.secretas(u).includes('s_fuga'), u);
  x = nova(); x.ficar(['a', 'b', 'c'], 20); x.sair('a', 2); x.passa(120); x.sair('b', 1); x.sair('c', 0); assert.ok(!x.secretas('c').includes('s_fuga'));
  x = nova(); x.ficar(['a', 'chefe'], H + 20); assert.ok(x.secretas('a').includes('s_chefe')); assert.ok(!x.secretas('chefe').includes('s_chefe'));
  x = nova({ inicio: '2026-11-13T16:12:40Z' }); x.ficar(['a', 'b'], 60); assert.ok(x.secretas('a').includes('s_sexta13')); // sexta 13, 13h12
  x = nova({ inicio: '2026-11-14T16:12:40Z' }); x.ficar(['a', 'b'], 60); assert.deepStrictEqual(x.secretas('a').filter((s) => s === 's_sexta13'), []);
  x = nova({ inicio: '2027-01-01T02:59:40Z' }); x.ficar(['a', 'b'], 60); assert.ok(x.secretas('a').includes('s_anonovo'));
  x = nova({ inicio: '2027-10-09T18:00:00Z', desde: Date.parse('2026-10-09T18:00:00Z') }); x.ficar(['a', 'b'], 10); assert.ok(x.secretas('a').includes('s_parabens'));
  x = nova({ inicio: '2026-10-09T18:00:00Z', desde: Date.parse('2026-10-09T10:00:00Z') }); x.ficar(['a', 'b'], 10); assert.ok(!x.secretas('a').includes('s_parabens'));
});

test('caçador de segredos e prêmios: só usa e escolhe o que tem', () => {
  const { m, e } = nova({ dados: { a: pessoa({ voz: 90 }), chefe: pessoa() } });
  assert.deepStrictEqual(m.visual('a'), { moldura: '', destaque: '', cor: '', vitrine: [] });
  assert.strictEqual(m.escolher('a', { moldura: 'fundador' }), null);
  assert.strictEqual(m.escolher('a', { vitrine: ['radialista'] }), null);
  assert.deepStrictEqual(m.escolher('a', { vitrine: ['novato'] }).vitrine, ['novato']);
  for (const v of [['novato', 'novato'], 'novato', ['a', 'b', 'c', 'd', 'e', 'f'], ['__proto__']]) assert.strictEqual(m.escolher('a', { vitrine: v }), null);
  assert.strictEqual(m.visual('chefe').moldura, 'fundador');
  assert.strictEqual(m.escolher('chefe', { moldura: 'nenhuma' }).moldura, '');
  assert.deepStrictEqual(m.emotesDe(m.direitos('a')), [{ id: 'eita', nivel: 1 }]);
  for (const s of ['s_eco', 's_vacuo', 's_chuva', 's_mudo', 's_fuga']) { assert.ok(m.secreta('a', s)); assert.ok(!m.secreta('a', s)); }
  m.conferir('a'); assert.ok(m.direitos('a').secretas.includes('s_cacador'));
  e.lerPessoa('a').niveis = { radialista: 3, maratonista: 3, coruja: 3, fogo: 3, vip: 3 };
  assert.ok(m.moldurasDe(m.direitos('a')).includes('lendaria'));
  m.definirPioneiros(['chefe', 'a']); assert.deepStrictEqual(m.pioneiros().map((x) => x.numero), [1, 2]); assert.strictEqual(m.direitos('a').pioneiro, 2);
  m.definirPioneiros(['chefe']); assert.strictEqual(m.direitos('a').pioneiro, 0);
});

test('temporada: Natal vale uma vez por ano, só em chamada com alguém', () => {
  const x = nova({ inicio: '2026-12-24T23:00:00Z' });
  x.ficar(['a'], 60); assert.deepStrictEqual(x.m.direitos('a').temporada, {});
  x.ficar(['a', 'b'], 60); x.passa(86400); x.ficar(['a', 'b'], 60);
  assert.deepStrictEqual(x.m.direitos('a').temporada, { t_natal: ['2026'] });
  assert.strictEqual(x.m.pendentes('a').filter((k) => k.id === 't_natal').length, 1);
  x.hora('2027-12-25T12:00:00Z'); x.ficar(['a', 'b'], 60);
  assert.deepStrictEqual(x.m.direitos('a').temporada.t_natal, ['2026', '2027']);
  const antes = nova({ inicio: '2026-12-24T02:00:00Z' }); antes.ficar(['a', 'b'], 60); // 23h do dia 23 em Brasília
  assert.deepStrictEqual(antes.m.direitos('a').temporada, {});
});

test('semana de segunda a domingo e meta do mês; perfil privado fica fora dos destaques', () => {
  const d = (voz, tela = 0, reacoes = 0) => ({ voz, tela, msgs: 0, reacoes, j: {} });
  const dados = { a: pessoa({ dias: { '2026-12-13': d(99 * H), '2026-12-14': d(10 * H, 0, 5), '2026-12-20': d(80 * H), '2026-12-21': d(H) } }), b: pessoa({ dias: { '2026-12-15': d(3 * H, 9 * H, 60), '2026-11-30': d(500 * H) } }), c: pessoa({ privado: true, dias: { '2026-12-16': d(200 * H) } }), e: pessoa({ dias: { '2026-12-16': d(600) } }) };
  const { m } = nova({ inicio: '2026-12-22T21:00:00Z', dados });
  const s = m.semana(['a', 'b', 'c'], 1);
  assert.deepStrictEqual([s.de, s.ate], ['2026-12-14', '2026-12-20']);
  assert.deepStrictEqual(s.destaques.map((k) => [k.tipo, k.usuario, k.valor]), [['voz', 'a', 90 * H], ['tela', 'b', 9 * H], ['reacoes', 'b', 60]]);
  assert.strictEqual(m.semana(['a'], 0).de, '2026-12-21');
  const r = m.meta(['a', 'b', 'e']); assert.strictEqual(r.alvo, 150 * H); assert.ok(r.feito >= r.alvo);
  assert.deepStrictEqual(m.direitos('a').temporada.t_meta, ['2026-12']); assert.strictEqual(m.direitos('e').temporada.t_meta, undefined); // ajudou menos de 1 h
  m.meta(['a', 'b', 'e']); assert.strictEqual(m.pendentes('a').length, 1);
});

test('servidor recém-ligado: quem já estava em chamada não ganha Telepatia', () => {
  let t = 1e12; const e = criarEstatisticas({ agora: () => t }); const m = criarMedalhas({ estatisticas: e, agora: () => t, aquecimentoMs: 90000 });
  m.presenca('a', 's', { canal: 'v' }); m.presenca('b', 's', { canal: 'v' }); assert.deepStrictEqual(m.direitos('a').secretas, []);
  t += 100000; m.presenca('c', 's', { canal: 'x' }); m.presenca('d', 's', { canal: 'x' }); assert.deepStrictEqual(m.direitos('d').secretas, ['s_telepatia']);
});

test('tempo sozinho não entra na meta nem nos destaques', () => {
  const x = nova(); x.ficar(['a'], 3600); assert.deepStrictEqual(x.m.semana(['a']).destaques, []);
  x.ficar(['a', 'b'], 600); assert.ok(x.m.semana(['a']).destaques[0].valor <= 620);
});

test('medalha e cor do nome: só o que a pessoa tem', () => {
  const { m, e } = nova({ dados: { a: pessoa({ voz: 90 }), chefe: pessoa() } });
  assert.strictEqual(m.escolher('a', { destaque: 'radialista' }), null); assert.strictEqual(m.escolher('a', { cor: 'cristal' }), null);
  assert.strictEqual(m.escolher('a', { destaque: 'novato' }).destaque, 'novato'); assert.strictEqual(m.escolher('a', { destaque: '' }).destaque, '');
  e.lerPessoa('a').niveis = { fogo: 3 }; assert.strictEqual(m.visual('a').cor, 'champanhe'); assert.strictEqual(m.escolher('a', { cor: 'nenhuma' }).cor, '');
  assert.strictEqual(m.visual('chefe').cor, 'fundador');
});

// Servidor de verdade, com pessoas de mentira: confere as rotas de ponta a ponta.
test('servidor: presença, medalhas, emotes, avisos no chat e pioneiros', { timeout: 90000 }, async (t) => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'srv-'));
  const porta = 20000 + Math.floor(Math.random() * 20000);
  const ids = { chefe: 'discord:1', ana: 'discord:2', bia: 'discord:3', caio: 'discord:4' };
  const s = criarSessoes({ arquivo: path.join(pasta, 'sessoes.json') });
  const chave = {};
  for (const [n, id] of Object.entries(ids)) chave[n] = s.criar({ usuario: id, tipo: 'discord', perfil: { nome: n, avatar: null } }).chave;
  fs.writeFileSync(path.join(pasta, 'estatisticas.json'), JSON.stringify({ versao: 1, pessoas: { [ids.ana]: pessoa({ desde: Date.parse('2026-10-05'), voz: 600 * H, reacoes: 3 }), [ids.bia]: pessoa({ desde: Date.parse('2026-10-06'), voz: 60 * H }) } }));
  const proc = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, PORT: String(porta), LIVEKIT_API_KEY: 'k', LIVEKIT_API_SECRET: 's'.repeat(32), INVITE_KEY: 'convite-de-teste', LIVEKIT_URL: 'ws://127.0.0.1:9', DATA_FILE: path.join(pasta, 'servidores.json'), ACESSO_RESTRITO: '0', MEDALHAS_AQUECIMENTO_MS: '0', ADMIN_DISCORD_IDS: '1' } });
  let saida = ''; proc.stdout.on('data', (d) => { saida += d; }); proc.stderr.on('data', (d) => { saida += d; });
  t.after(() => { proc.kill(); });
  const api = async (quem, metodo, rota, corpo) => {
    const r = await fetch(`http://127.0.0.1:${porta}${rota}`, { method: metodo, headers: { 'content-type': 'application/json', 'x-invite-key': 'convite-de-teste', authorization: 'Bearer ' + chave[quem] }, body: corpo ? JSON.stringify(corpo) : undefined });
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
  };
  for (let i = 0; i < 400; i++) { try { if ((await fetch(`http://127.0.0.1:${porta}/saude`)).ok) break; } catch (e) { await new Promise((r) => setTimeout(r, 100)); } } // até 40 s: num PC frio o servidor demora a abrir
  const criado = await api('chefe', 'POST', '/servidores', { nome: 'Turma' });
  assert.strictEqual(criado.status < 300, true, JSON.stringify(criado) + saida);
  const sid = criado.servidor.id;
  const texto = criado.servidor.canais.find((c) => c.tipo === 'texto').id; const voz = criado.servidor.canais.find((c) => c.tipo === 'voz').id;
  for (const q of ['ana', 'bia', 'caio']) {
    const conv = (await api('chefe', 'POST', `/servidores/${sid}/convites`)).convite.codigo;
    const r = await api(q, 'POST', '/convites/usar', { codigo: conv }); assert.ok(r.status < 300, JSON.stringify(r));
  }
  const canal = `/servidores/${sid}/canais/${texto}/mensagens`;
  for (const q of ['ana', 'bia']) assert.strictEqual((await api(q, 'POST', `/servidores/${sid}/presenca`, { nome: q, canalVoz: voz })).status, 200); // juntas: Telepatia
  const p = await api('ana', 'POST', `/servidores/${sid}/presenca`, { nome: 'ana', canalVoz: voz });
  // (em datas como o Natal vem também a medalha do dia: o teste não pode depender de quando roda)
  assert.deepStrictEqual(p.medalhasNovas.filter((m) => !m.temporada).map((m) => [m.id, m.titulo, Boolean(m.desc)]), [['s_telepatia', 'Telepatia', true]]);
  await api('ana', 'POST', '/conta/medalhas/vistas', { quantas: p.medalhasNovas.length });
  assert.strictEqual((await api('ana', 'POST', `/servidores/${sid}/presenca`, { nome: 'ana', canalVoz: voz })).medalhasNovas, undefined);
  const msgs = (await api('caio', 'GET', canal)).mensagens;
  assert.ok(msgs.some((m) => m.usuario === 'estrivisor' && m.medalha.id === 's_telepatia' && !/segundos/.test(m.texto)), JSON.stringify(msgs));

  const lista = await api('caio', 'GET', `/servidores/${sid}/conquistas`);
  assert.deepStrictEqual(lista.pessoas[ids.ana].filter((m) => !m.temporada).slice(0, 2).map((m) => [m.id, m.nivel]), [['radialista', 3], ['s_telepatia', 0]]);
  assert.ok(lista.pessoas[ids.ana].every((m) => m.icone && m.titulo)); // o app antigo só usa esses dois
  assert.strictEqual(lista.quantos.radialista, 2);
  assert.deepStrictEqual(lista.cargos[ids.chefe], ['fundador']);
  assert.strictEqual(lista.visuais[ids.chefe].moldura, 'fundador'); assert.strictEqual(lista.visuais[ids.ana].moldura, 'noar');

  const perfil = await api('caio', 'GET', `/perfil/${ids.ana}`);
  assert.strictEqual(perfil.conquistas.find((m) => m.id === 'radialista').nivel, 3);
  assert.deepStrictEqual(perfil.secretas, [{ id: 's_telepatia', titulo: 'Telepatia', desc: '' }]); // como ganhou, só ela vê
  assert.ok((await api('ana', 'GET', `/perfil/${ids.ana}`)).secretas[0].desc);

  // Emotes: ouro manda grande, bronze só reage, sem medalha não usa.
  assert.strictEqual((await api('ana', 'POST', canal, { texto: ':est-fala:' })).status, 201);
  assert.strictEqual((await api('bia', 'POST', canal, { texto: ':est-fala:' })).status, 403);
  assert.strictEqual((await api('caio', 'POST', canal, { texto: ':est-chefe:' })).status, 403);
  const m1 = (await api('caio', 'POST', canal, { texto: 'oi' })).mensagem;
  assert.strictEqual((await api('caio', 'PATCH', `${canal}/${m1.seq}`, { texto: ':est-fala:' })).status, 403);
  const reagir = (q, emoji) => api(q, 'POST', `${canal}/${m1.seq}/reacao`, { emoji });
  assert.strictEqual((await reagir('bia', ':est-fala:')).status, 200);
  assert.strictEqual((await reagir('caio', ':est-fala:')).status, 403);
  assert.strictEqual((await reagir('bia', ':est-inventado:')).status, 400);
  assert.strictEqual((await reagir('bia', ':est-fala:')).status, 200); // tirou
  for (const q of ['bia', 'ana', 'chefe']) await reagir(q, '🔥'); // os outros 3 do servidor reagiram
  assert.ok((await api('caio', 'GET', `/perfil/${ids.caio}`)).secretas.some((x) => x.id === 's_chuva'));

  const meus = await api('caio', 'GET', '/conta/medalhas');
  assert.ok(!meus.molduras.some((x) => x.id === 'fundador') && !meus.emotes.some((x) => x.id === 'chefe'));
  assert.strictEqual((await api('caio', 'POST', '/conta/medalhas', { moldura: 'noar' })).status, 400);
  assert.deepStrictEqual((await api('ana', 'POST', '/conta/medalhas', { vitrine: ['s_telepatia'], moldura: 'nenhuma' })).vitrine, ['s_telepatia']);
  assert.strictEqual((await api('bia', 'GET', `/servidores/${sid}/conquistas`)).pessoas[ids.ana][0].id, 's_telepatia');

  assert.strictEqual((await api('ana', 'GET', '/admin/pioneiros')).status, 403);
  assert.strictEqual((await api('ana', 'POST', '/admin/pioneiros', { usuarios: [ids.ana] })).status, 403);
  const sug = await api('chefe', 'GET', '/admin/pioneiros');
  assert.deepStrictEqual(sug.sugestao.map((x) => x.usuario).slice(0, 3), [ids.chefe, ids.ana, ids.bia]);
  assert.strictEqual((await api('chefe', 'POST', '/admin/pioneiros', { usuarios: [ids.chefe, ids.ana] })).status, 200);
  assert.strictEqual((await api('caio', 'GET', `/perfil/${ids.ana}`)).pioneiro, 2);
  // perfil privado some da lista e dos avisos, mas o Fundador continua com a moldura
  await api('ana', 'POST', `/servidores/${sid}/presenca`, { nome: 'ana', perfilPrivado: true });
  const l2 = await api('chefe', 'POST', '/conta/medalhas', { vitrine: [] }) && await api('bia', 'GET', `/servidores/${sid}/conquistas`);
  assert.strictEqual(l2.pessoas[ids.ana], undefined); assert.strictEqual(l2.visuais[ids.ana], undefined);
  const sem = await api('bia', 'GET', `/servidores/${sid}/semana`);
  assert.strictEqual(sem.status, 200); assert.strictEqual(sem.meta.alvo, 200 * H); assert.ok(Array.isArray(sem.passada.destaques));
  assert.strictEqual((await api('ana', 'GET', `/perfil/${ids.ana}`)).temporada.length, 4);
  assert.ok(!/Erro interno|TypeError|ReferenceError/.test(saida), saida);
  assert.ok(TITULOS.s_telepatia);
});

test('salas com o mesmo id em servidores diferentes não se misturam', () => {
  const { m, secretas } = nova();
  m.presenca('a', 's1', { canal: 'geral-voz', parceiros: [] }); m.presenca('b', 's2', { canal: 'geral-voz', parceiros: [] });
  assert.deepStrictEqual([secretas('a'), secretas('b')], [[], []]);
  m.presenca('c', 's2', { canal: 'geral-voz', parceiros: ['b'] });
  assert.deepStrictEqual([secretas('b'), secretas('c')], [['s_telepatia'], ['s_telepatia']]);
});

test('servidor: chamada conta só no servidor certo, e o celular aberto não tira o PC da sala', { timeout: 90000 }, async (t) => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'srv-')); const porta = 20000 + Math.floor(Math.random() * 20000);
  const s = criarSessoes({ arquivo: path.join(pasta, 'sessoes.json') }); const chave = {};
  for (const [n, id] of [['ana', 'discord:2'], ['celular', 'discord:2'], ['bia', 'discord:3']]) chave[n] = s.criar({ usuario: id, tipo: 'discord', perfil: { nome: n, avatar: null } }).chave;
  const proc = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), stdio: 'ignore', env: { PATH: process.env.PATH, PORT: String(porta), LIVEKIT_API_KEY: 'k', LIVEKIT_API_SECRET: 's'.repeat(32), INVITE_KEY: 'convite-de-teste', LIVEKIT_URL: 'ws://127.0.0.1:9', DATA_FILE: path.join(pasta, 'servidores.json'), ACESSO_RESTRITO: '0', MEDALHAS_AQUECIMENTO_MS: '0' } });
  t.after(() => { proc.kill(); });
  const api = async (quem, metodo, rota, corpo) => { const r = await fetch(`http://127.0.0.1:${porta}${rota}`, { method: metodo, headers: { 'content-type': 'application/json', 'x-invite-key': 'convite-de-teste', authorization: 'Bearer ' + chave[quem] }, body: corpo ? JSON.stringify(corpo) : undefined }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
  for (let i = 0; i < 400; i++) { try { if ((await fetch(`http://127.0.0.1:${porta}/saude`)).ok) break; } catch (e) { await new Promise((r) => setTimeout(r, 100)); } } // até 40 s: num PC frio o servidor demora a abrir
  const a = (await api('ana', 'POST', '/servidores', { nome: 'A' })).servidor; const b = (await api('bia', 'POST', '/servidores', { nome: 'B' })).servidor;
  const conv = (await api('bia', 'POST', `/servidores/${b.id}/convites`)).convite.codigo; await api('ana', 'POST', '/convites/usar', { codigo: conv });
  const pres = (q, sid, canalVoz) => api(q, 'POST', `/servidores/${sid}/presenca`, { nome: q, canalVoz });
  const emVoz = (r) => r.online.filter((x) => x.canalVoz).length;
  assert.strictEqual((await api('ana', 'POST', '/token', { sala: a.id + '__geral-voz', nome: 'ana' })).status, 200);
  assert.strictEqual(emVoz(await pres('ana', a.id, 'geral-voz')), 1);
  assert.strictEqual(emVoz(await pres('ana', b.id, 'geral-voz')), 0); // app antigo avisa os dois
  assert.strictEqual(emVoz(await pres('celular', a.id, null)), 1);    // outro aparelho, fora da chamada
  await api('celular', 'POST', `/servidores/${a.id}/presenca/sair`); assert.strictEqual(emVoz(await pres('celular', a.id, null)), 1);
  assert.strictEqual(emVoz(await pres('ana', a.id, null)), 0);        // quem estava saiu de verdade
  const canal = `/servidores/${b.id}/canais/geral-texto`;
  assert.strictEqual((await api('ana', 'POST', canal + '/mensagens', { texto: '\u200b:est-fogo:' })).status, 403);
  assert.strictEqual((await api('ana', 'POST', canal + '/imagens', { texto: ':est-fogo:', dados: 'x' })).status, 403);
});
