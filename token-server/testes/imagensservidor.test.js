'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { criarImagens, tipoDaImagem, MAX_BYTES } = require('../imagensservidor');
const { criarConversas, MAX_IMAGENS_CONVERSA } = require('../conversas');

const pasta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'img-'));
const png = (n = 500) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(n, 7)]);
const b64 = (b) => b.toString('base64');
const mudo = { error() {} };

test('reconhece PNG, JPEG, GIF e WEBP pelo conteúdo; recusa SVG e o resto', () => {
  assert.strictEqual(tipoDaImagem(png()), 'image/png');
  assert.strictEqual(tipoDaImagem(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(30)])), 'image/jpeg');
  assert.strictEqual(tipoDaImagem(Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(30)])), 'image/gif');
  assert.strictEqual(tipoDaImagem(Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBPVP8 '), Buffer.alloc(30)])), 'image/webp');
  assert.strictEqual(tipoDaImagem(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>')), null);
  assert.strictEqual(tipoDaImagem(Buffer.from('MZ programa qualquer coisa aqui')), null);
});

test('guarda, devolve igual e remove (e a pasta some junto)', () => {
  const p = pasta();
  const im = criarImagens({ pasta: p, log: mudo });
  const img = im.guardar('c:s1:geral', b64(png()));
  assert.strictEqual(img.tipo, 'image/png');
  const lido = im.obter('c:s1:geral', img);
  assert.strictEqual(lido.dados, b64(png()));
  assert.throws(() => im.obter('c:s1:outro', img), /não encontrada/); // outra conversa não enxerga
  im.remover('c:s1:geral', img);
  assert.throws(() => im.obter('c:s1:geral', img), /não encontrada/);
  assert.deepStrictEqual(fs.readdirSync(p), []);
});

test('recusa base64 ruim, formato errado e tamanho acima do limite', () => {
  const im = criarImagens({ pasta: pasta(), log: mudo });
  assert.throws(() => im.guardar('k', 'não é base64!'), /inválida/);
  assert.throws(() => im.guardar('k', b64(Buffer.from('texto simples sem imagem nenhuma'))), /Formato/);
  assert.throws(() => im.guardar('k', b64(png(MAX_BYTES + 10))), /inválida|máximo/);
  assert.throws(() => im.guardar('k', ''), /inválida/);
});

test('conversas: mensagem só com imagem vale; apagar/limpar tira o arquivo', () => {
  const im = criarImagens({ pasta: pasta(), log: mudo });
  const c = criarConversas({ log: mudo, aoRemoverImagem: (k, i) => im.remover(k, i) });
  const K = 'c:s1:geral';
  const a = c.enviar(K, { usuario: 'u1', nome: 'A', texto: '', imagem: im.guardar(K, b64(png())) });
  assert.ok(a.imagem && a.texto === '');
  assert.throws(() => c.enviar(K, { usuario: 'u1', nome: 'A', texto: '  ' }), /Escreva/);
  assert.ok(im.obter(K, c.mensagem(K, a.seq).imagem));
  const ref = c.mensagem(K, a.seq).imagem;
  c.apagar(K, a.seq, 'u1');
  assert.throws(() => im.obter(K, ref), /não encontrada/);
  // apagarDe e apagarConversa
  const b = c.enviar(K, { usuario: 'u2', nome: 'B', texto: 'oi', imagem: im.guardar(K, b64(png())) });
  const refB = c.mensagem(K, b.seq).imagem;
  c.apagarDe('u2');
  assert.throws(() => im.obter(K, refB), /não encontrada/);
  const d = c.enviar(K, { usuario: 'u3', nome: 'C', texto: '', imagem: im.guardar(K, b64(png())) });
  const refD = c.mensagem(K, d.seq).imagem;
  c.apagarPrefixo('c:s1:');
  assert.throws(() => im.obter(K, refD), /não encontrada/);
});

test('passou de 100 imagens na conversa: a mais antiga fica só na versão compacta (nada é apagado)', () => {
  const im = criarImagens({ pasta: pasta(), log: mudo });
  const c = criarConversas({ log: mudo, aoRemoverImagem: (k, i) => im.remover(k, i), aoCompactarImagem: (k, i) => im.compactar(k, i) });
  const K = 'd:discord:1|discord:2';
  const primeira = c.enviar(K, { usuario: 'u1', nome: 'A', texto: 'primeira', imagem: im.guardar(K, b64(png(5000)), b64(png(200))) });
  const ref = c.mensagem(K, primeira.seq).imagem;
  assert.ok(!im.obter(K, ref).compactada);
  for (let i = 0; i < MAX_IMAGENS_CONVERSA; i++) c.enviar(K, { usuario: 'u1', nome: 'A', texto: '', imagem: im.guardar(K, b64(png(100 + i))) });
  const velha = c.mensagem(K, primeira.seq);
  assert.ok(velha.imagem && velha.imagem.compacta === true && !velha.imagemRemovida);
  const lida = im.obter(K, velha.imagem);
  assert.ok(lida.compactada === true && lida.dados === b64(png(200)) && lida.tipo === 'image/png');
});

test('teto de espaço: compacta as mais antigas, nunca apaga, e só recusa quando não há mais o que compactar', () => {
  const p = pasta();
  let t = 1000;
  const im = criarImagens({ pasta: p, log: mudo, teto: 30000, agora: () => t++ });
  const K = 'c:s1:geral';
  const a = im.guardar(K, b64(png(9000)), b64(png(300)));
  const b = im.guardar(K, b64(png(9000)), b64(png(300)));
  const c = im.guardar(K, b64(png(9000)), b64(png(300)));
  assert.ok(im.situacao().bytes <= 30000 && im.situacao().originais === 3);
  const d = im.guardar(K, b64(png(9000)), b64(png(300)));           // passa do teto: as mais antigas viram compactas
  const s = im.situacao();
  assert.ok(s.bytes <= 30000, 'uso ' + s.bytes);
  assert.ok(s.compactadas >= 1 && s.originais + s.compactadas === 4);
  assert.strictEqual(im.obter(K, a).compactada, true);               // a mais antiga foi a primeira a ser compactada
  assert.ok(!im.obter(K, d).compactada);                             // a nova continua original
  for (const x of [a, b, c, d]) assert.ok(im.obter(K, x).dados.length > 0); // todas continuam abrindo
  // sem versão compacta não há o que liberar: recusa a nova, mas não apaga nada
  const im2 = criarImagens({ pasta: pasta(), log: mudo, teto: 20000 });
  const x1 = im2.guardar(K, b64(png(9000)));
  const x2 = im2.guardar(K, b64(png(9000)));
  assert.throws(() => im2.guardar(K, b64(png(9000))), /sem espaço/);
  assert.ok(im2.obter(K, x1).dados && im2.obter(K, x2).dados);
});

test('o uso é reconstruído do disco ao reiniciar, e remover desconta', () => {
  const p = pasta();
  const im = criarImagens({ pasta: p, log: mudo });
  const K = 'c:s1:geral';
  const a = im.guardar(K, b64(png(4000)), b64(png(200)));
  im.guardar(K, b64(png(1000)));
  const antes = im.situacao();
  const de_novo = criarImagens({ pasta: p, log: mudo });
  assert.deepStrictEqual(de_novo.situacao(), antes);
  de_novo.remover(K, a);
  assert.strictEqual(de_novo.situacao().bytes, antes.bytes - (4008 + 208));
  assert.throws(() => de_novo.obter(K, a), /não encontrada/);
});

test('versão compacta ruim ou maior que a original é ignorada (o envio não falha)', () => {
  const im = criarImagens({ pasta: pasta(), log: mudo });
  const K = 'k';
  const a = im.guardar(K, b64(png(500)), 'lixo!!');
  const b = im.guardar(K, b64(png(500)), b64(png(9000)));
  const c = im.guardar(K, b64(png(500)), b64(Buffer.from('texto simples sem imagem nenhuma aqui')));
  assert.strictEqual(im.situacao().compactadas, 0);
  for (const x of [a, b, c]) assert.strictEqual(im.compactar(K, x), false);
});
