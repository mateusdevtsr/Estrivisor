'use strict';
// Configurações: abas, controles que não podem sumir e botões que espelham os seletores.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ler } = require('./apoio');
const E = require('../app/tela/modulos/estilo');

const html = ler('app/tela/index.html');
const app = ler('app/tela/estrivisor-app.js');
const modal = html.slice(html.indexOf('id="modal-config"'), html.indexOf('id="tela-novidades"'));

test('configurações: toda aba do menu tem painel, nome na busca e nenhuma sobra', () => {
  const menu = [...modal.matchAll(/data-cfg="([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(menu, ['conta', 'privacidade', 'voz', 'efeitos', 'video', 'flutuante', 'aparencia', 'som', 'geral', 'acesso', 'sobre']);
  const nomes = app.slice(app.indexOf('const NOMES_SECAO_CONFIG = {'), app.indexOf('};', app.indexOf('const NOMES_SECAO_CONFIG = {')));
  for (const aba of menu) {
    assert.ok(modal.includes(`id="cfg-painel-${aba}"`), aba);
    if (aba !== 'acesso') assert.match(nomes, new RegExp(`\\b${aba}: '`), aba);
  }
  assert.match(app, /SECAO_ANTIGA = \{ discord: 'geral' \}/); // quem tinha a aba Discord aberta cai na Geral
  assert.doesNotMatch(app, /abrirConfig\('discord'\)/);
});

test('configurações: nenhum controle sumiu nem se repetiu', () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'id repetido');
  const precisa = ['cfg-select-entrada', 'cfg-select-saida', 'cfg-testar-mic', 'cfg-copiar-diag-mic', 'cfg-mic-ao-entrar', 'cfg-efeito-voz', 'cfg-criar-voz',
    'cfg-eco', 'cfg-ruido-avancado', 'cfg-ruido', 'cfg-porta', 'cfg-limiar-porta', 'cfg-ganho', 'cfg-qualidade-voz', 'cfg-dtx', 'cfg-red', 'select-qualidade',
    'btn-ativar-chave', 'custom-simulcast', 'custom-largura', 'custom-altura', 'custom-preset', 'custom-fps', 'custom-bitrate', 'select-codec', 'seg-tamanho',
    'slider-tamanho-video', 'check-presenca-discord', 'check-mostrar-janela', 'check-previa-links', 'check-perfil-privado', 'check-registrar-jogos',
    'check-receber-sustos', 'cfg-exportar-dados', 'cfg-apagar-conta', 'lista-layouts', 'lista-temas', 'cor-sinal', 'cor-bg', 'cor-painel', 'cor-texto', 'select-fonte',
    'slider-zoom', 'slider-raio', 'select-avatar', 'btn-restaurar-estilo', 'lista-areas-imagem', 'btn-escolher-fundo', 'btn-remover-fundo', 'slider-fundo-escuro',
    'slider-fundo-desfoque', 'check-sons-ativo', 'slider-sons', 'lista-sons', 'cfg-aviso-dm', 'cfg-aviso-dm-texto', 'check-janela-flutuante', 'check-flutuante-atalho',
    'check-flutuante-chat', 'check-flutuante-avisos', 'check-flutuante-clique', 'slider-flutuante-opacidade', 'check-iniciar-windows', 'check-iniciar-escondido',
    'cfg-ver-novidades', 'cfg-sair-conta', 'cfg-trocar-codigo'];
  for (const id of precisa) assert.ok(modal.includes(`id="${id}"`), id);
});

test('configurações: os botões de qualidade cobrem todas as opções do seletor', () => {
  const sel = modal.slice(modal.indexOf('id="select-qualidade"'), modal.indexOf('</select>', modal.indexOf('id="select-qualidade"')));
  const opcoes = [...sel.matchAll(/value="([a-z]+)"/g)].map((m) => m[1]).sort();
  const bloco = app.slice(app.indexOf('const BOTOES_QUALIDADE = ['), app.indexOf('];', app.indexOf('const BOTOES_QUALIDADE = [')));
  const botoes = [...bloco.matchAll(/\['([a-z]+)',/g)].map((m) => m[1]).sort();
  assert.deepEqual(botoes, opcoes);
});

test('tema: texto em cima da cor de destaque sempre dá pra ler', () => {
  for (const cor of ['#b01212', '#000000', '#ffffff', '#ff4d4d', '#808080', '#0000ff', ...Object.values(E.TEMAS).map((t) => t.cores.sinal)]) {
    assert.ok(E.contraste(cor, E.textoSobre(cor)) >= 4.5, cor + ' ' + E.contraste(cor, E.textoSobre(cor)));
  }
});
