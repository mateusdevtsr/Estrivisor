'use strict';
// Microfone caindo e voltando: o filtro nunca pode ficar com duas cadeias rodando, e o app tem uma recuperação só.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const raiz = path.join(__dirname, '..');
const ler = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');

// Carrega o ruido.js num "navegador de mentira": AudioContext e AudioWorklet falsos, com demoras
// diferentes (como no PC de verdade, onde montar o filtro leva um tempinho).
function carregarRuidoFalso() {
  const contextos = [];
  class MediaStream { constructor(t) { this.t = t || []; } getAudioTracks() { return this.t; } getTracks() { return this.t; } }
  class AudioContext {
    constructor() { this.state = 'running'; this.fechado = false; contextos.push(this);
      this.audioWorklet = { addModule: () => new Promise((ok) => setTimeout(ok, 5 + Math.random() * 25)) }; }
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    createMediaStreamDestination() { const trilha = { stop() {} }; return { stream: new MediaStream([trilha]) }; }
    resume() { return Promise.resolve(); }
    close() { this.fechado = true; this.state = 'closed'; return Promise.resolve(); }
  }
  class AudioWorkletNode {
    constructor() { this.port = { onmessage: null, postMessage: () => setTimeout(() => this.port.onmessage && this.port.onmessage({ data: { pronto: true } }), 1) }; }
    connect() {} disconnect() {}
  }
  const janela = { AudioContext, AudioWorkletNode, MediaStream, Blob: class {}, URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} }, RuidoFonteWorklet: '//', setTimeout, Promise, Math, Object, Number, String, Array, RegExp, Error, JSON, Boolean };
  janela.window = janela;
  vm.createContext(janela);
  vm.runInContext(ler('app/tela/modulos/ruido.js'), janela);
  return { Ruido: janela.Ruido, contextos, MediaStream };
}

test('filtro: vários "religa" ao mesmo tempo terminam com UMA cadeia só (nenhuma sobrando)', async () => {
  const { Ruido, contextos, MediaStream } = carregarRuidoFalso();
  const proc = Ruido.criarProcessadorLiveKit(() => ({ rnnoise: true }), () => {});
  const trilha = () => ({ id: Math.random() });
  // init da chamada + restart do LiveKit + restart de troca de aparelho, tudo junto
  await Promise.all([proc.init({ track: trilha() }), proc.restart({ track: trilha() }), proc.restart({ track: trilha() }), proc.init({ track: new MediaStream([trilha()]) })]);
  assert.strictEqual(Ruido.cadeiasRodando(), 1);
  assert.strictEqual(contextos.filter((c) => !c.fechado).length, 1);
  assert.ok(proc.processedTrack);
  await proc.destroy();
  assert.strictEqual(Ruido.cadeiasRodando(), 0);
  assert.strictEqual(contextos.filter((c) => !c.fechado).length, 0);
});

test('filtro: desligar enquanto ainda está montando não deixa cadeia solta', async () => {
  const { Ruido, contextos } = carregarRuidoFalso();
  const proc = Ruido.criarProcessadorLiveKit(() => ({}), () => {});
  const montando = proc.init({ track: {} });
  const desligando = proc.destroy();
  await Promise.all([montando, desligando]);
  assert.strictEqual(Ruido.cadeiasRodando(), 0);
  assert.strictEqual(contextos.filter((c) => !c.fechado).length, 0);
});

test('app: uma recuperação só, espera o aparelho voltar e nunca dois microfones na chamada', () => {
  const app = ler('app/tela/estrivisor-app.js');
  // fila única pra ligar/desligar/remontar
  assert.match(app, /function naFilaDoMicrofone\(tarefa\)/);
  assert.match(app, /function montarMicrofoneDeNovo\(\) \{\s*return naFilaDoMicrofone\(/);
  assert.match(app, /await naFilaDoMicrofone\(async \(\) => \{\s*if \(!vozConectada\(\)\) return;/); // botão do microfone
  // tira TODOS os microfones antes de publicar um novo e confere depois
  assert.match(app, /for \(const pub of publicacoesDoMicrofone\(\)\)/);
  assert.match(app, /await garantirUmMicrofone\(\);/);
  // espera o LiveKit, aceita se já voltou, e fica esperando o aparelho
  assert.match(app, /await esperar\(1200\)/);
  assert.match(app, /if \(microfoneFuncionando\(\) && await noMicrofoneEscolhido\(\)\)/);
  assert.match(app, /micEsperandoAparelho = true;/);
  assert.match(app, /refazerMicrofoneSozinho\(micEsperandoAparelho \? 'o microfone voltou' : 'troca de aparelho'\)/);
  // escolhido desconectado: usa o padrão em vez de falhar
  assert.match(app, /delete opcoes\.deviceId; \/\/ o escolhido não está conectado/);
  // diagnóstico mostra microfones publicados e filtros rodando
  assert.match(app, /microfones publicados: \$\{publicacoesDoMicrofone\(\)\.length\}/);
  // saiu da chamada: desliga o filtro
  assert.match(app, /if \(processadorRuido\) \{ try \{ processadorRuido\.destroy\(\);/);
});

test('app: desmutar só desmuta (não remonta); remonta só com o aparelho encerrado ou microfone a mais', () => {
  const app = ler('app/tela/estrivisor-app.js');
  const pegar = (nome) => /function NOME\(\) \{([\s\S]*?)\n\}/.source.replace('NOME', nome);
  const corpoPub = new RegExp(pegar('publicacoesDoMicrofone')).exec(app)[1];
  const corpoMorto = new RegExp(pegar('microfoneMorto')).exec(app)[1];
  const montar = (pubs) => {
    const roomVoz = { localParticipant: { audioTrackPublications: new Map(pubs.map((p, i) => [String(i), p])) } };
    const LivekitClient = { Track: { Source: { Microphone: 'microphone' } } };
    const publicacoesDoMicrofone = new Function('roomVoz', 'LivekitClient', corpoPub).bind(null, roomVoz, LivekitClient);
    return new Function('publicacoesDoMicrofone', corpoMorto).bind(null, publicacoesDoMicrofone);
  };
  const mic = (estado, mudo) => ({ source: 'microphone', isMuted: mudo, track: { mediaStreamTrack: { readyState: estado, muted: false } } });
  assert.strictEqual(montar([mic('live', true)])(), false);   // mudo por você/dono: só desmuta
  assert.strictEqual(montar([mic('live', false)])(), false);
  assert.strictEqual(montar([mic('ended', true)])(), true);   // aparelho caiu
  assert.strictEqual(montar([mic('live', false), mic('live', false)])(), true); // dois microfones
  assert.strictEqual(montar([])(), false);
  assert.match(app, /if \(microfoneAtivo && microfoneMorto\(\)\) \{/);
});
