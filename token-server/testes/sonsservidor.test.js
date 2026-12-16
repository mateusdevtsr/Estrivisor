'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarSons, tipoDoArquivo, MAX_SONS, MAX_BYTES } = require('../sonsservidor');

const SID = 's0123456789';
const pasta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sons-'));
const nova = (p = pasta()) => criarSons({ pasta: p, log: { error() {} } });
const mp3 = (n = 2000) => Buffer.concat([Buffer.from('ID3\x03\x00\x00\x00\x00\x00\x00', 'latin1'), Buffer.alloc(n, 1)]);
const b64 = (b) => b.toString('base64');
const enviar = (s, extra = {}) => s.adicionar(SID, { usuario: 'a', usuarioNome: 'Ana', nome: 'buzina', dados: b64(mp3()), segundos: 2, ...extra });

test('reconhece formato pelo conteúdo, não pelo nome', () => {
  assert.strictEqual(tipoDoArquivo(mp3()), 'audio/mpeg');
  assert.strictEqual(tipoDoArquivo(Buffer.concat([Buffer.from('OggS'), Buffer.alloc(20)])), 'audio/ogg');
  assert.strictEqual(tipoDoArquivo(Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVE'), Buffer.alloc(20)])), 'audio/wav');
  assert.strictEqual(tipoDoArquivo(Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(20)])), 'audio/webm');
  assert.strictEqual(tipoDoArquivo(Buffer.concat([Buffer.from('\0\0\0\x20ftypM4A '), Buffer.alloc(20)])), 'audio/mp4');
  assert.strictEqual(tipoDoArquivo(Buffer.from('MZ\x90\x00 programa exe qualquer coisa aqui')), null);
  assert.strictEqual(tipoDoArquivo(Buffer.from('<script>alert(1)</script>')), null);
});

test('envia, lista e baixa de volta o mesmo arquivo', () => {
  const s = nova();
  const som = enviar(s, { nome: '  Que  buzina‮ ' });
  assert.strictEqual(som.nome, 'Que buzina');
  assert.strictEqual(s.listar(SID).length, 1);
  const r = s.obter(SID, som.id);
  assert.strictEqual(r.dados, b64(mp3()));
  assert.strictEqual(r.som.tipo, 'audio/mpeg');
  assert.strictEqual(s.listar('s9999999999').length, 0);
});

test('recusa nome vazio, duração demais, base64 ruim, arquivo grande e formato errado', () => {
  const s = nova();
  assert.throws(() => enviar(s, { nome: '  ' }), /nome/);
  assert.throws(() => enviar(s, { segundos: 30 }), /segundos/);
  assert.throws(() => enviar(s, { segundos: 'x' }), /segundos/);
  assert.throws(() => enviar(s, { dados: 'não é base64!' }), /inválido/);
  assert.throws(() => enviar(s, { dados: b64(mp3(MAX_BYTES + 10)) }), /140 KB/);
  assert.throws(() => enviar(s, { dados: b64(Buffer.from('MZ este nao e um audio de verdade, e um programa')) }), /Formato/);
  assert.throws(() => s.adicionar('../../etc', { usuario: 'a', nome: 'x', dados: b64(mp3()), segundos: 1 }), /inválido/);
  assert.strictEqual(s.listar(SID).length, 0);
});

test('limite de sons por servidor', () => {
  const s = nova();
  for (let i = 0; i < MAX_SONS; i++) enviar(s, { nome: 'som' + i });
  assert.throws(() => enviar(s), /Apague/);
});

test('só quem enviou (ou o dono) apaga; o arquivo some do disco', () => {
  const p = pasta(); const s = nova(p);
  const som = enviar(s);
  assert.throws(() => s.apagar(SID, som.id, 'b'), /Só quem enviou/);
  assert.ok(fs.existsSync(path.join(p, SID, som.id + '.bin')));
  s.apagar(SID, som.id, 'b', true);
  assert.ok(!fs.existsSync(path.join(p, SID, som.id + '.bin')));
  assert.throws(() => s.obter(SID, som.id), /não encontrado/);
  assert.throws(() => s.apagar(SID, '../../x', 'a'), /não encontrado/);
});

test('guarda no disco e relê (e volta pela cópia se o índice estragar)', () => {
  const p = pasta(); const a = nova(p);
  const som = enviar(a); enviar(a, { nome: 'outro' });
  const b = nova(p);
  assert.strictEqual(b.listar(SID).length, 2);
  assert.strictEqual(b.obter(SID, som.id).dados, b64(mp3()));
  fs.writeFileSync(path.join(p, 'indice.json'), '{lixo');
  assert.strictEqual(nova(p).listar(SID).length, 1, 'cópia .bak tem o estado anterior');
});

test('apagar servidor e apagar conta limpam tudo', () => {
  const p = pasta(); const s = nova(p);
  enviar(s); enviar(s, { usuario: 'b', nome: 'do b' });
  s.adicionar('s1111111111', { usuario: 'a', usuarioNome: 'Ana', nome: 'x', dados: b64(mp3()), segundos: 1 });
  assert.strictEqual(s.exportarDe('a').length, 2);
  assert.strictEqual(s.apagarDe('a'), 2);
  assert.deepStrictEqual(s.listar(SID).map((x) => x.nome), ['do b']);
  s.apagarServidor(SID);
  assert.strictEqual(s.listar(SID).length, 0);
  assert.ok(!fs.existsSync(path.join(p, SID)));
});
