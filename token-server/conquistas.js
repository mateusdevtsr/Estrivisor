'use strict';
// ============================================================
// Conquistas (divertidas, só pra zoar os amigos). Cada uma olha os números do perfil e diz o quanto falta.
// Quando o servidor devolve o perfil, já manda a lista pronta: o app só desenha.
// ============================================================
const H = 3600;
const LISTA = [
  { id: 'novato', icone: '🐣', titulo: 'Casca quebrada', desc: 'Fez a primeira chamada.', meta: 60, unidade: 'tempo', valor: (r) => r.voz },
  { id: 'radialista', icone: '🎙️', titulo: 'Radialista', desc: '50 horas de papo em chamadas.', meta: 50 * H, unidade: 'tempo', valor: (r) => r.voz },
  { id: 'tagarela', icone: '🗣️', titulo: 'Língua solta', desc: '300 mensagens enviadas.', meta: 300, unidade: 'n', valor: (r) => r.msgs },
  { id: 'coruja', icone: '🦉', titulo: 'Coruja de plantão', desc: '5 horas em chamada entre meia-noite e 6h.', meta: 5 * H, unidade: 'tempo', valor: (r) => r.noite },
  { id: 'maratonista', icone: '🏃', titulo: 'Maratonista', desc: '4 horas seguidas na mesma chamada.', meta: 4 * H, unidade: 'tempo', valor: (r) => r.maiorSessao },
  { id: 'pipoca', icone: '📺', titulo: 'Sessão pipoca', desc: '10 horas transmitindo a tela.', meta: 10 * H, unidade: 'tempo', valor: (r) => r.tela },
  { id: 'fogo', icone: '🔥', titulo: 'Fogo constante', desc: '7 dias seguidos usando o app.', meta: 7, unidade: 'dias', valor: (r) => r.maiorSequencia },
  { id: 'reator', icone: '😂', titulo: 'Rei da reação', desc: '100 reações dadas nas mensagens.', meta: 100, unidade: 'n', valor: (r) => r.reacoes },
  { id: 'inseparaveis', icone: '🤝', titulo: 'Inseparáveis', desc: '20 horas na mesma chamada com a mesma pessoa.', meta: 20 * H, unidade: 'tempo', valor: (r) => (r.topParceiros[0] ? r.topParceiros[0].s : 0) },
  { id: 'alma', icone: '🌍', titulo: 'Alma social', desc: 'Passou pelo menos 10 minutos em chamada com 5 pessoas diferentes.', meta: 5, unidade: 'n', valor: (r) => r.parceirosFortes },
  { id: 'vicio', icone: '🎮', titulo: 'Vício declarado', desc: '20 horas transmitindo o mesmo jogo.', meta: 20 * H, unidade: 'tempo', valor: (r) => (r.topJogos[0] ? r.topJogos[0].s : 0) },
];

function avaliar(resumo) {
  return LISTA.map((c) => {
    const valor = Math.max(0, Math.round(Number(c.valor(resumo)) || 0));
    return { id: c.id, icone: c.icone, titulo: c.titulo, desc: c.desc, unidade: c.unidade, meta: c.meta, valor: Math.min(valor, c.meta), ganha: valor >= c.meta };
  });
}

module.exports = { LISTA, avaliar };
