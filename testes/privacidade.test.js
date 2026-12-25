'use strict';
// Perfil privado: a escolha fica na conta (3.17.2). Servidor antigo continua como era, com a marcação indo em cada aviso.
const test = require('node:test'); const assert = require('node:assert'); const { ler } = require('./apoio');
const app = ler('app/tela/estrivisor-app.js');
const trecho = app.slice(app.indexOf('let privacidadeNaConta = false;'), app.indexOf('// O que o app conta', app.indexOf('let privacidadeNaConta = false;')) > 0 ? app.indexOf('// O que o app conta', app.indexOf('let privacidadeNaConta = false;')) : app.indexOf('function elemento(tag, classe, conteudo)'));

// servidor: null = antigo (404); senão { perfilPrivado, naConta }
function montar({ marcadoAqui, servidor, logado = true }) {
  const t = { pedidos: [], avisos: [], pings: 0, servidor, falhar: null, guardado: null, segurar: null };
  let mudou = null;
  const caixa = { checked: null, addEventListener: (_, f) => { mudou = f; } }; const outra = { addEventListener() {}, checked: false };
  const api = async (metodo, rota, corpo) => {
    t.pedidos.push(metodo + (corpo ? ' ' + corpo.perfilPrivado : ''));
    if (t.falhar) throw t.falhar;
    if (!t.servidor) throw Object.assign(new Error('não existe'), { status: 404 });
    if (corpo) t.servidor = { perfilPrivado: corpo.perfilPrivado, naConta: true };
    const r = { ...t.servidor }; if (t.segurar && metodo === 'GET') await t.segurar; return r;
  };
  const f = new Function('perfilPrivado', 'registrarJogos', 'document', 'api', 'contaAtual', 'gravarFlag', 'CHAVE_PERFIL_PRIVADO', 'CHAVE_REGISTRAR_JOGOS', 'fazerPing', 'mostrarNotificacao', 'carregarConquistasMembros', 'transmitindoAgora', 'vozConectada', 'fonteTransmitida', 'limparTituloJanela', 'microfoneAtivo', 'cinema',
    trecho + '; return { carregarPrivacidade, noAviso: () => dadosDePerfilParaPing().perfilPrivado };');
  const m = f(marcadoAqui, false, { getElementById: (id) => (id === 'check-perfil-privado' ? caixa : outra) }, api, logado ? { usuario: 'x' } : null, (_, v) => { t.guardado = v; }, 'k', 'j', () => { t.pings++; }, (x) => t.avisos.push(x), () => {}, false, () => false, null, (x) => x, false, null);
  return Object.assign(t, { caixa, carregar: m.carregarPrivacidade, noAviso: m.noAviso, clicar: async (sim) => { caixa.checked = sim; await mudou({ target: caixa }); } });
}
test('primeira vez: a marcação deste aparelho vai para a conta, e o outro aparelho recebe', async () => {
  const pc = montar({ marcadoAqui: true, servidor: { perfilPrivado: false, naConta: false } }); assert.strictEqual(pc.caixa.checked, true);
  assert.strictEqual(pc.noAviso(), true); await pc.carregar(); assert.deepStrictEqual(pc.pedidos, ['GET', 'POST true']); assert.strictEqual(pc.noAviso(), undefined); // agora quem manda é a conta
  const cel = montar({ marcadoAqui: false, servidor: pc.servidor }); await cel.carregar();
  assert.deepStrictEqual(cel.pedidos, ['GET']); assert.strictEqual(cel.caixa.checked, true); assert.strictEqual(cel.guardado, true); // não desfez a do PC
});
test('marcação velha do aparelho não passa por cima do que a conta já escolheu', async () => {
  const pc = montar({ marcadoAqui: true, servidor: { perfilPrivado: false, naConta: true } }); await pc.carregar();
  assert.deepStrictEqual(pc.pedidos, ['GET']); assert.strictEqual(pc.caixa.checked, false);
});
test('servidor antigo: continua indo no aviso de presença', async () => {
  const pc = montar({ marcadoAqui: false, servidor: null }); await pc.carregar(); await pc.clicar(true);
  assert.strictEqual(pc.noAviso(), true); assert.strictEqual(pc.pings, 1); assert.deepStrictEqual(pc.avisos, []); assert.strictEqual(pc.caixa.checked, true);
});
test('sem internet: desfaz a caixa e avisa; e um clique durante a consulta vale mais que a resposta', async () => {
  const pc = montar({ marcadoAqui: false, servidor: { perfilPrivado: false, naConta: true } }); await pc.carregar();
  pc.falhar = Object.assign(new Error('Sem conexão'), { status: 0 }); await pc.clicar(true); assert.strictEqual(pc.caixa.checked, false); assert.strictEqual(pc.guardado, false); assert.match(pc.avisos[0], /Sem conexão/);
  pc.falhar = null; let soltar; pc.segurar = new Promise((r) => { soltar = r; }); const consulta = pc.carregar(); await pc.clicar(true); soltar(); await consulta;
  assert.strictEqual(pc.caixa.checked, true); assert.deepStrictEqual(pc.servidor, { perfilPrivado: true, naConta: true });
});
test('sair da conta limpa a marcação (a próxima pessoa neste aparelho não herda)', () => {
  assert.match(app, /if \(privacidadeNaConta\) \{ privacidadeNaConta = false; mostrarPerfilPrivado\(false\); \}/);
  assert.match(ler('app/tela/index.html'), /id="dica-perfil-privado"/); assert.match(ler('app/tela/estrivisor-app.js'), /dica-perfil-privado'\)\.textContent = '[^']*Vale para todos os seus aparelhos\.'/);
});
