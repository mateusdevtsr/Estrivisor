'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarNotificacoes, criarEnviadorFcm, mencionou } = require('../notificacoes');

const T = (n) => 'tok_' + String(n).padEnd(30, 'x');

test('menção: @nome com ou sem acento e maiúscula, sem pegar pedaço de outro nome', () => {
  assert.ok(mencionou('oi @Mateus tudo bem', 'mateus'));
  assert.ok(mencionou('@joão vem', 'Joao'));
  assert.ok(mencionou('fala @Ana!', 'Ana'));
  assert.ok(!mencionou('fala @Anabel', 'Ana'));
  assert.ok(!mencionou('mateus sem arroba', 'Mateus'));
  assert.ok(mencionou('@Andy Silva olha', 'Andy Silva'));
  assert.ok(!mencionou('', 'x'));
});

test('quem recebe: DM, menção e "tudo dos canais"; nunca o autor', () => {
  const n = criarNotificacoes();
  n.registrar('discord:1', { token: T(1) });                         // padrão: dm + menções
  n.registrar('discord:2', { token: T(2), mencoes: false, canais: true });
  n.registrar('discord:3', { token: T(3), dm: false, mencoes: false });
  const membros = [{ usuario: 'discord:1', nome: 'Mateus' }, { usuario: 'discord:2', nome: 'Andy' }, { usuario: 'discord:3', nome: 'Bia' }];
  const base = { tipo: 'canal', servidorId: 's1', servidorNome: 'ADM', canalId: 'geral-texto', canalNome: 'geral', membros };
  let p = n.planejar({ ...base, autor: 'discord:3', autorNome: 'Bia', texto: 'bora jogar' });
  assert.deepStrictEqual(p.map((e) => e.usuario), ['discord:2'], 'sem menção: só quem quer tudo dos canais');
  p = n.planejar({ ...base, autor: 'discord:2', autorNome: 'Andy', texto: '@Mateus e @Bia bora' });
  assert.deepStrictEqual(p.map((e) => e.usuario), ['discord:1'], 'menção avisa quem quer menções; Bia desligou');
  assert.ok(p[0].titulo.startsWith('@ Andy em #geral'));
  assert.deepStrictEqual(p[0].dados, { tipo: 'canal', servidor: 's1', canal: 'geral-texto', servidorNome: 'ADM' });
  p = n.planejar({ ...base, autor: 'discord:1', autorNome: 'Mateus', texto: '@Mateus eu mesmo' });
  assert.ok(!p.some((e) => e.usuario === 'discord:1'), 'o autor nunca recebe');
  p = n.planejar({ tipo: 'dm', para: 'discord:1', autor: 'discord:2', autorNome: 'Andy', texto: 'oi', temImagem: false });
  assert.strictEqual(p.length, 1); assert.deepStrictEqual(p[0].dados, { tipo: 'dm', amigo: 'discord:2' });
  assert.strictEqual(n.planejar({ tipo: 'dm', para: 'discord:3', autor: 'discord:1', autorNome: 'M', texto: 'oi' }).length, 0, 'Bia desligou DMs');
  p = n.planejar({ tipo: 'dm', para: 'discord:1', autor: 'discord:2', autorNome: 'Andy', texto: '', temImagem: true });
  assert.strictEqual(p[0].corpo, '📷 Imagem');
  p = n.planejar({ tipo: 'dm', para: 'discord:1', autor: 'discord:2', autorNome: 'Andy', texto: 'a'.repeat(500) });
  assert.ok(p[0].corpo.length <= 120);
});

test('aparelhos: token inválido recusado, troca de conta no mesmo celular, limite e gravação', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'notif-'));
  const arquivo = path.join(pasta, 'aparelhos.json');
  const n = criarNotificacoes({ arquivo });
  assert.strictEqual(n.registrar('discord:1', { token: 'curto' }), false);
  assert.strictEqual(n.registrar('discord:1', { token: '<script>'.repeat(5) }), false);
  assert.ok(n.registrar('discord:1', { token: T(9) }));
  assert.ok(n.registrar('discord:2', { token: T(9) }));
  assert.strictEqual(n.aparelhosDe('discord:1').length, 0, 'o celular passou para a outra conta');
  for (let i = 0; i < 8; i++) n.registrar('discord:2', { token: T('n' + i) });
  assert.strictEqual(n.aparelhosDe('discord:2').length, 5);
  const de_novo = criarNotificacoes({ arquivo });
  assert.strictEqual(de_novo.aparelhosDe('discord:2').length, 5, 'sobrevive a reiniciar');
  de_novo.apagarDe('discord:2');
  assert.strictEqual(de_novo.aparelhosDe('discord:2').length, 0);
});

test('envio: sem Firebase não manda; com Firebase manda, segura repetição e tira token morto', async () => {
  const n0 = criarNotificacoes();
  n0.registrar('discord:1', { token: T(1) });
  assert.deepStrictEqual(await n0.avisar({ tipo: 'dm', para: 'discord:1', autor: 'discord:2', autorNome: 'A', texto: 'oi' }), { enviados: 0 });
  let t = 1000;
  const enviados = [];
  const enviador = { enviar: async (token, m) => { enviados.push([token, m]); return token === T('morto') ? 'invalido' : 'ok'; } };
  const n = criarNotificacoes({ agora: () => t, enviador: () => enviador });
  n.registrar('discord:1', { token: T(1) });
  n.registrar('discord:1', { token: T('morto') });
  const ev = { tipo: 'dm', para: 'discord:1', autor: 'discord:2', autorNome: 'Andy', texto: 'oi' };
  assert.deepStrictEqual(await n.avisar(ev), { enviados: 1 });
  assert.strictEqual(n.aparelhosDe('discord:1').length, 1, 'token morto saiu');
  assert.deepStrictEqual(await n.avisar(ev), { enviados: 0 }, 'mesma conversa logo em seguida: segura');
  t += 5000;
  assert.deepStrictEqual(await n.avisar(ev), { enviados: 1 });
  assert.strictEqual(enviados[0][1].tag, 'dm:discord:2');
});

test('Google: assina a chave certa, pede acesso uma vez e monta a mensagem do Android', async () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const credenciais = { project_id: 'estrivisor-teste', client_email: 'bot@estrivisor-teste.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
  const pedidos = [];
  const buscar = async (url, op) => {
    pedidos.push({ url, op });
    if (url.includes('oauth2')) {
      const jwt = new URLSearchParams(op.body).get('assertion').split('.');
      const ok = crypto.createVerify('RSA-SHA256').update(jwt[0] + '.' + jwt[1]).verify(publicKey, Buffer.from(jwt[2], 'base64url'));
      const claims = JSON.parse(Buffer.from(jwt[1], 'base64url').toString());
      assert.ok(ok, 'assinatura confere'); assert.strictEqual(claims.iss, credenciais.client_email);
      assert.strictEqual(claims.scope, 'https://www.googleapis.com/auth/firebase.messaging');
      return { ok: true, status: 200, json: async () => ({ access_token: 'acesso123', expires_in: 3600 }) };
    }
    if (JSON.parse(op.body).message.token === T('morto')) return { ok: false, status: 404, json: async () => ({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }) };
    return { ok: true, status: 200, json: async () => ({ name: 'x' }) };
  };
  const f = criarEnviadorFcm({ credenciais, buscar, log: { error() {} } });
  assert.strictEqual(await f.enviar(T(1), { titulo: 'Andy', corpo: 'oi', dados: { tipo: 'dm', amigo: 'discord:2' }, tag: 'dm:discord:2' }), 'ok');
  assert.strictEqual(await f.enviar(T(2), { titulo: 'Andy', corpo: 'oi de novo', dados: {}, tag: 't' }), 'ok');
  assert.strictEqual(await f.enviar(T('morto'), { titulo: 'x', corpo: 'y', dados: {}, tag: 't' }), 'invalido');
  assert.strictEqual(pedidos.filter((p) => p.url.includes('oauth2')).length, 1, 'acesso guardado por 1 hora');
  const envio = pedidos.find((p) => p.url.includes('fcm.googleapis.com'));
  assert.strictEqual(envio.url, 'https://fcm.googleapis.com/v1/projects/estrivisor-teste/messages:send');
  assert.strictEqual(envio.op.headers.Authorization, 'Bearer acesso123');
  const m = JSON.parse(envio.op.body).message;
  assert.deepStrictEqual(m.notification, { title: 'Andy', body: 'oi' });
  assert.deepStrictEqual(m.data, { tipo: 'dm', amigo: 'discord:2' });
  assert.strictEqual(m.android.notification.channel_id, 'mensagens');
  assert.throws(() => criarEnviadorFcm({ credenciais: { project_id: 'x' } }));
});

test('quem perdeu o acesso ou o login do celular não recebe mais o texto das mensagens', async () => {
  const S = (n) => String(n).repeat(64).slice(0, 64); // resumo de sessão (64 letras hexa)
  const sessoesValidas = new Set([S('a')]);
  const banidos = new Set();
  const enviados = [];
  const n = criarNotificacoes({
    enviador: { enviar: async (token) => { enviados.push(token); return 'ok'; } },
    podeReceber: (u, a) => !banidos.has(u) && sessoesValidas.has(a.sessao),
  });
  n.registrar('discord:1', { token: T(1), sessao: S('a') });
  n.registrar('discord:2', { token: T(2), sessao: S('b') }); // login desse celular já não existe
  n.registrar('discord:3', { token: T(3) });                  // aparelho antigo, sem login ligado
  n.registrar('discord:4', { token: T(4), sessao: 'nao-e-hexa' });
  const evento = (para) => ({ tipo: 'dm', para, autor: 'discord:9', autorNome: 'X', texto: 'segredo' });
  for (const u of ['discord:1', 'discord:2', 'discord:3', 'discord:4']) await n.avisar(evento(u));
  assert.deepStrictEqual(enviados, [T(1)], 'só o celular com login válido recebe');
  assert.deepStrictEqual(n.planejar({ tipo: 'canal', autor: 'discord:9', autorNome: 'X', texto: 'oi', servidorId: 's', canalId: 'c', canalNome: 'geral', membros: [{ usuario: 'discord:2', nome: 'B' }] }), []);
  banidos.add('discord:1');
  assert.strictEqual(n.planejar(evento('discord:1')).length, 0, 'banido para de receber na hora');
  // Entrou de novo no celular: o aparelho é registrado com o login novo e volta a receber.
  sessoesValidas.add(S('c'));
  n.registrar('discord:2', { token: T(2), sessao: S('c') });
  assert.strictEqual(n.planejar(evento('discord:2')).length, 1);
});

test('ligação: avisa o celular de quem recebe (mesmo com mensagens diretas desligado)', () => {
  const n = criarNotificacoes({});
  n.registrar('discord:2', { token: T(2), dm: false, mencoes: false, canais: false });
  const envios = n.planejar({ tipo: 'chamada', para: 'discord:2', autor: 'discord:1', autorNome: 'Ana' });
  assert.strictEqual(envios.length, 1);
  assert.strictEqual(envios[0].titulo, '📞 Ana');
  assert.match(envios[0].corpo, /ligando/);
  assert.deepStrictEqual(envios[0].dados, { tipo: 'dm', amigo: 'discord:1' });
});
