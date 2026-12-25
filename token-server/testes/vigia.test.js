'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { avaliar, situacaoGeral } = require('../vigia');

const MIN = 60000; const DIA = 24 * 60 * MIN; const T0 = Date.UTC(2026, 11, 25, 15);
const maquina = (extra = {}) => ({ instalado: true, velho: false, em: T0, disco: { livreGB: 50, pct: 50 }, containers: [{ nome: 'estrivisor-tunel', estado: 'running', detalhe: '' }], atualizacoes: { total: 3, seguranca: 0 }, reinicioPendente: false, bateria: null, vigia: null, ...extra });
const tudoBem = (extra = {}) => ({
  agora: T0, callsFora: null, semInternet: null, estragados: [], backup: { configurado: true, ts: T0 - 2 * DIA, local: 'ok', vps: 'ok', imagens: 'ok' }, disco: { totalGB: 200, livreGB: 100 }, temperaturaC: 60,
  maquinas: { notebook: maquina(), vps: maquina({ vigia: T0 - MIN, trafego: { pct: 20, totalGB: 800, limiteGB: 4000 } }) }, medias: { notebook: { cpu: 10, mem: 40 }, vps: { cpu: 10, mem: 40 } },
  certificado: { dias: 60 }, erros10min: 0, pedidos: 0, denuncias: 0, nova: '3.17.2', atrasados: 0, avisosLigados: true, ...extra,
});
const ids = (extra) => avaliar(tudoBem(extra)).map((p) => `${p.id}:${p.nivel}`);

test('tudo bem: nenhum problema', () => { assert.deepEqual(ids(), []); assert.deepEqual(situacaoGeral([]), { nivel: 'bom', titulo: 'Tudo funcionando', mais: 0 }); });

test('cada problema aparece com o nível certo', () => {
  const nb = (x) => ({ maquinas: { ...tudoBem().maquinas, notebook: maquina(x) } }); const vps = (x) => ({ maquinas: { ...tudoBem().maquinas, vps: maquina({ vigia: T0, ...x }) } }); const bk = (x) => ({ backup: { ...tudoBem().backup, ...x } });
  for (const [estado, esperado] of [
    [{ callsFora: T0 - MIN }, 'calls:critico'], [{ semInternet: T0 - MIN }, 'internet:critico'], [nb({ containers: [{ nome: 'estrivisor-tunel', estado: 'exited' }] }), 'tunel:critico'], [{ estragados: [{ arquivo: 'amigos.json' }] }, 'dados:critico'],
    [{ backup: { configurado: false } }, 'backup:atencao'], [{ backup: { configurado: true, ts: null } }, 'backup:critico'], [bk({ vps: 'erro' }), 'backup:atencao'], [bk({ ts: T0 - 9 * DIA }), 'backup:atencao'],
    [{ disco: { totalGB: 100, livreGB: 10 } }, 'disco-notebook:atencao'], [{ disco: { totalGB: 100, livreGB: 4 } }, 'disco-notebook:critico'], [vps({ disco: { livreGB: 1, pct: 98 } }), 'disco-vps:critico'],
    [{ medias: { notebook: { cpu: 10, mem: 40 }, vps: { cpu: 97, mem: 40 } } }, 'cpu-vps:atencao'], [{ medias: { notebook: { cpu: 10, mem: 95 }, vps: { cpu: null, mem: null } } }, 'memoria-notebook:atencao'], [{ temperaturaC: 91 }, 'temperatura:atencao'],
    [nb({ bateria: { pct: 80, naTomada: false } }), 'bateria:atencao'], [nb({ bateria: { pct: 20, naTomada: false } }), 'bateria:critico'], [vps({ trafego: { pct: 85, totalGB: 3400, limiteGB: 4000 } }), 'trafego:atencao'], [vps({ trafego: { pct: 97, totalGB: 3880, limiteGB: 4000 } }), 'trafego:critico'],
    [{ certificado: { dias: 7 } }, 'certificado:atencao'], [{ certificado: { dias: -1 } }, 'certificado:critico'], [{ erros10min: 25 }, 'erros:atencao'], [nb({ velho: true }), 'monitor:atencao'], [vps({ velho: true }), 'vps-muda:atencao'], [vps({ vigia: T0 - 20 * MIN }), 'vigia:atencao'],
    [{ pedidos: 2 }, 'pedidos:info'], [{ denuncias: 1 }, 'denuncias:info'], [{ atrasados: 3 }, 'atrasados:info'], [vps({ atualizacoes: { total: 9, seguranca: 4 } }), 'atualizar-vps:info'], [nb({ reinicioPendente: true }), 'reiniciar-notebook:info'], [{ avisosLigados: false }, 'sem-avisos:info'],
  ]) assert.deepEqual(ids(estado), [esperado], esperado);
});

test('sem o monitor instalado: uma tarefa só, sem inventar problema', () => {
  const nada = { instalado: false }; assert.deepEqual(ids({ maquinas: { notebook: nada, vps: nada }, medias: { notebook: { cpu: null, mem: null }, vps: { cpu: null, mem: null } }, temperaturaC: null, disco: null, certificado: null }), ['sem-monitor:info']);
});

test('medição velha não gera problema em cima de número antigo', () => {
  const velha = maquina({ velho: true, em: T0 - 30 * MIN, bateria: { pct: 10, naTomada: false }, containers: [{ nome: 'estrivisor-tunel', estado: 'exited' }], reinicioPendente: true }); assert.deepEqual(ids({ maquinas: { notebook: velha, vps: maquina({ vigia: T0 }) }, medias: { notebook: { cpu: 99, mem: 99 }, vps: { cpu: 5, mem: 5 } } }), ['monitor:atencao']);
});

test('o mais grave vem primeiro e vira o título; tarefa sua não muda a situação', () => {
  const l = avaliar(tudoBem({ pedidos: 2, temperaturaC: 95, callsFora: T0 - 5 * MIN })); assert.deepEqual(l.map((p) => p.nivel), ['critico', 'atencao', 'info']); assert.deepEqual(situacaoGeral(l), { nivel: 'critico', titulo: 'As calls estão fora do ar', mais: 1 });
  assert.equal(situacaoGeral(avaliar(tudoBem({ pedidos: 2 }))).nivel, 'bom'); for (const p of l) assert.ok(['maquinas', 'quedas', 'moderacao', 'versoes'].includes(p.pagina)); assert.ok(l.filter((p) => p.nivel === 'info').every((p) => !p.avisar));
});
