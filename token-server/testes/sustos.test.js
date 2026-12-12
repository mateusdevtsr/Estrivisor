'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarSustos, tipoDaImagem, tipoDoSom } = require('../sustos');

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]).toString('base64');
const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(40)]).toString('base64');
const A = 'discord:1', B = 'discord:2';

test('susto: tipos conferidos pelo conteúdo', () => {
  assert.strictEqual(tipoDaImagem(Buffer.from(PNG, 'base64')), 'image/png');
  assert.strictEqual(tipoDaImagem(Buffer.from('<svg onload=alert(1)>')), null);
  assert.strictEqual(tipoDoSom(Buffer.from(MP3, 'base64')), 'audio/mpeg');
  assert.strictEqual(tipoDoSom(Buffer.from('MZ\x90\x00programa')), null);
});

test('susto: chega uma vez só, pra pessoa certa, e some depois de 1 minuto', () => {
  let t = 0;
  const s = criarSustos({ agora: () => t });
  const { id } = s.enviar(A, B, { imagem: PNG, som: MP3, deNome: 'Ana' });
  assert.strictEqual(s.pendenteDe(A), null);
  assert.strictEqual(s.pendenteDe(B), id);
  assert.throws(() => s.pegar(id, A), /não encontrado/);
  const d = s.pegar(id, B);
  assert.match(d.imagem, /^data:image\/png;base64,/);
  assert.match(d.som, /^data:audio\/mpeg;base64,/);
  assert.throws(() => s.pegar(id, B), /não encontrado/, 'não repete');
  s.enviar(A, B, { imagem: PNG });
  t += 61000;
  assert.strictEqual(s.pendenteDe(B), null);
});

test('susto: recusa arquivo que não é imagem/som, grande demais, e pra si mesmo', () => {
  const s = criarSustos();
  assert.throws(() => s.enviar(A, B, { imagem: Buffer.from('<svg/>').toString('base64') }), /PNG, JPG/);
  assert.throws(() => s.enviar(A, B, { imagem: 'data:image/png;base64,' + PNG }), /inválida/);
  assert.throws(() => s.enviar(A, B, { imagem: PNG, som: PNG }), /MP3, OGG ou WAV/);
  assert.throws(() => s.enviar(A, B, { imagem: Buffer.alloc(10 * 1024 * 1024 + 10, 1).toString('base64') }), /grande demais/);
  assert.throws(() => s.enviar(A, A, { imagem: PNG }), /Testar em mim/);
  assert.throws(() => s.enviar(A, '__proto__', { imagem: PNG }), /Pessoa inválida/);
});

test('susto: quem desligou não recebe (e a escolha fica gravada)', () => {
  const arquivo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sustos-')), 'sustos.json');
  const s = criarSustos({ arquivo });
  s.enviar(A, B, { imagem: PNG });
  s.definirReceber(B, false);
  assert.strictEqual(s.pendenteDe(B), null, 'o que estava esperando é jogado fora');
  assert.throws(() => s.enviar(A, B, { imagem: PNG }), /desligou/);
  const s2 = criarSustos({ arquivo });
  assert.strictEqual(s2.recebe(B), false);
  s2.definirReceber(B, true);
  assert.strictEqual(criarSustos({ arquivo }).recebe(B), true);
});

test('susto: conta apagada some da lista de quem desligou e perde o susto esperando', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'sustos-'));
  const arquivo = path.join(pasta, 'sustos.json');
  const s = criarSustos({ arquivo });
  s.definirReceber(B, false);
  s.apagarDe(B);
  assert.strictEqual(s.recebe(B), true);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(arquivo, 'utf8')).desligados, []);
  s.enviar(A, B, { imagem: PNG });
  s.apagarDe(B);
  assert.strictEqual(s.pendenteDe(B), null);
});

test('susto: aceita imagem e som de até 10 MB, e segura a memória com muitos esperando', () => {
  const s = criarSustos();
  const png10 = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]), Buffer.alloc(10 * 1024 * 1024 - 20, 1)]).toString('base64');
  const mp310 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(10 * 1024 * 1024 - 10, 1)]).toString('base64');
  assert.ok(s.enviar(A, B, { imagem: png10, som: mp310 }).id); // 20 MB: passa
  // 200 MB no total esperando: o próximo grande é recusado (memória do servidor)
  let recusou = false;
  for (let i = 0; i < 12 && !recusou; i++) {
    try { s.enviar(A, 'discord:9' + String(i).padStart(4, '0'), { imagem: png10, som: mp310 }); }
    catch (e) { recusou = /demais esperando/.test(e.message); }
  }
  assert.ok(recusou);
});
