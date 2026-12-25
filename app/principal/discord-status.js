'use strict';
// Monta o cartão do Estrivisor que aparece no perfil do Discord: a arte, duas linhas de texto e o botão do site.
// A arte é a imagem de nome "estrivisor" em Rich Presence > Art Assets, no portal de desenvolvedor do Discord.
const ARTE = 'estrivisor';
const BOTAO = { label: 'Conhecer o Estrivisor', url: 'https://estrivisor.com.br' };

// O Discord recusa o cartão inteiro se uma linha tiver menos de 2 letras: nesse caso ela fica de fora.
const linha = (texto) => { const t = String(texto || '').trim().slice(0, 120); return t.length >= 2 ? t : undefined; };

function montarCartao(atividade) {
  return {
    details: linha(atividade.details),
    state: linha(atividade.state),
    startTimestamp: new Date(atividade.inicio),
    largeImageKey: ARTE,
    largeImageText: 'Estrivisor',
    buttons: [BOTAO],
    instance: false
  };
}
module.exports = { montarCartao, ARTE, BOTAO };
