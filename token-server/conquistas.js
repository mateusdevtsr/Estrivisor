'use strict';
// ============================================================
// Medalhas do Estrivisor: a lista, os níveis (bronze, prata, ouro), as secretas e os prêmios.
// Só regras e textos (sem guardar nada). As contagens ficam em medalhas.js e estatisticas.js.
// Os prêmios são só visuais: nenhuma medalha libera função ou qualidade.
// ============================================================
const H = 3600;
const NIVEIS = ['', 'bronze', 'prata', 'ouro'];
// metas = [bronze, prata, ouro]; com um valor só, a medalha tem nível único.
const LISTA = [
  { id: 'novato', icone: '🐣', titulo: 'Casca quebrada', grupo: 'voz', metas: [60], unidade: 'tempo', desc: () => 'Fez a primeira chamada.', valor: (r) => r.voz },
  { id: 'radialista', icone: '🎙️', titulo: 'Radialista', grupo: 'voz', metas: [50 * H, 200 * H, 500 * H], unidade: 'tempo', desc: (m) => `${m / H} horas em chamada com alguém.`, valor: (r) => r.m.voz },
  { id: 'maratonista', icone: '🏃', titulo: 'Maratonista', grupo: 'voz', metas: [4 * H, 6 * H, 8 * H], unidade: 'tempo', desc: (m) => `${m / H} horas seguidas em chamada.`, valor: (r) => r.m.maiorSessao },
  { id: 'coruja', icone: '🦉', titulo: 'Coruja de plantão', grupo: 'voz', metas: [5 * H, 15 * H, 30 * H], unidade: 'tempo', desc: (m) => `${m / H} horas em chamada entre meia-noite e 6h.`, valor: (r) => r.m.noite },
  { id: 'amanhecer', icone: '🌅', titulo: 'Virou a noite', grupo: 'voz', metas: [1], unidade: 'n', desc: () => 'Entrou antes da meia-noite e viu o sol nascer na chamada.', valor: (r) => r.m.amanhecer },
  { id: 'pipoca', icone: '📺', titulo: 'Sessão pipoca', grupo: 'tela', metas: [10 * H, 25 * H, 50 * H], unidade: 'tempo', desc: (m) => `${m / H} horas transmitindo a tela.`, valor: (r) => r.tela },
  { id: 'vicio', icone: '🎮', titulo: 'Vício declarado', grupo: 'tela', metas: [20 * H, 60 * H, 150 * H], unidade: 'tempo', desc: (m) => `${m / H} horas transmitindo o mesmo jogo.`, valor: (r) => (r.topJogos[0] ? r.topJogos[0].s : 0) },
  { id: 'cinefilo', icone: '🎬', titulo: 'Cinéfilo', grupo: 'tela', metas: [5, 10, 30], unidade: 'n', desc: (m) => `${m} sessões de cinema com alguém (20 minutos ou mais).`, valor: (r) => r.m.cinema },
  { id: 'tagarela', icone: '🗣️', titulo: 'Língua solta', grupo: 'chat', metas: [300, 1500, 5000], unidade: 'n', desc: (m) => `${m.toLocaleString('pt-BR')} mensagens enviadas.`, valor: (r) => r.m.msgs },
  { id: 'reator', icone: '😂', titulo: 'Rei da reação', grupo: 'chat', metas: [100, 500, 1500], unidade: 'n', desc: (m) => `Reagiu a ${m.toLocaleString('pt-BR')} mensagens.`, valor: (r) => r.m.reacoes },
  { id: 'dj', icone: '📯', titulo: 'DJ da call', grupo: 'chat', metas: [100, 400, 1000], unidade: 'n', desc: (m) => `Tocou ${m.toLocaleString('pt-BR')} sons na chamada.`, valor: (r) => r.m.sons },
  { id: 'inseparaveis', icone: '🤝', titulo: 'Inseparáveis', grupo: 'turma', metas: [20 * H, 100 * H, 300 * H], unidade: 'tempo', desc: (m) => `${m / H} horas em chamada com a mesma pessoa.`, valor: (r) => (r.topParceiros[0] ? r.topParceiros[0].s : 0) },
  { id: 'alma', icone: '🌍', titulo: 'Alma social', grupo: 'turma', metas: [3, 6, 10], unidade: 'n', desc: (m) => `10 minutos ou mais em chamada com ${m} pessoas diferentes.`, valor: (r) => r.parceirosFortes },
  { id: 'casacheia', icone: '🏠', titulo: 'Casa cheia', grupo: 'turma', metas: [1, 10, 30], unidade: 'dias', desc: (m) => (m === 1 ? 'Todo mundo do servidor na mesma chamada.' : `${m} dias com todo mundo na mesma chamada.`), valor: (r) => r.m.casaCheia },
  { id: 'fogo', icone: '🔥', titulo: 'Fogo constante', grupo: 'turma', metas: [7, 30, 100], unidade: 'dias', desc: (m) => `${m} dias seguidos usando o app.`, valor: (r) => r.maiorSequencia },
  { id: 'vip', icone: '📅', titulo: 'Presença VIP', grupo: 'turma', metas: [30, 100, 300], unidade: 'dias', desc: (m) => `Usou o app em ${m} dias diferentes.`, valor: (r) => r.diasAtivos },
  { id: 'veterano', icone: '🎂', titulo: 'Veterano', grupo: 'turma', metas: [182, 365, 730], unidade: 'dias', desc: (m) => ({ 182: '6 meses', 365: '1 ano', 730: '2 anos' }[m] + ' de Estrivisor.'), valor: (r) => r.diasDeCasa },
];

// Secretas: a descrição só vai para quem já ganhou.
const SECRETAS = [
  { id: 's_anonovo', titulo: 'Feliz ano novo', desc: 'Estava em chamada na virada do ano.' },
  { id: 's_primeirao', titulo: 'Primeirão', desc: 'Mandou a primeira mensagem do ano no servidor.' },
  { id: 's_sexta13', titulo: 'Sexta-feira 13', desc: 'Estava em chamada às 13h13 de uma sexta-feira 13.' },
  { id: 's_parabens', titulo: 'Parabéns pra você', desc: 'Entrou em chamada no dia do seu aniversário de Estrivisor.' },
  { id: 's_sozinho', titulo: 'Forever alone', desc: 'Ficou 1 hora sozinho numa sala, esperando alguém.' },
  { id: 's_javolto', titulo: 'Já volto', desc: 'Entrou na mesma sala 5 vezes em 10 minutos.' },
  { id: 's_mudo', titulo: 'Entrou mudo, saiu calado', desc: 'Passou 2 horas em chamada sem ligar o microfone.' },
  { id: 's_eco', titulo: 'Falando sozinho', desc: 'Mandou 10 mensagens seguidas sem ninguém responder.' },
  { id: 's_vacuo', titulo: 'Vácuo quebrado', desc: 'Escreveu num canal parado há mais de 7 dias.' },
  { id: 's_central', titulo: 'Central de controle', desc: 'Transmitiu junto com mais duas pessoas ao mesmo tempo.' },
  { id: 's_chuva', titulo: 'Chuva de reação', desc: 'Todo mundo (ou 5 pessoas) reagiu à sua mensagem.' },
  { id: 's_telepatia', titulo: 'Telepatia', desc: 'Entrou na sala junto com outra pessoa, em menos de 3 segundos.' },
  { id: 's_fuga', titulo: 'Foi sem querer', desc: 'Todo mundo saiu da chamada no mesmo minuto.' },
  { id: 's_cacador', titulo: 'Caçador de segredos', desc: 'Descobriu 5 medalhas secretas.' },
  { id: 's_colecao', titulo: 'Colecionador', desc: 'Tem todas as medalhas normais.' },
  { id: 's_chefe', titulo: 'Encontro com o chefe', desc: 'Passou 1 hora em chamada só com o Fundador.' },
];
// De temporada: só na época certa, em chamada com alguém. Guarda o ano (ou o mês, na meta do grupo).
const TEMPORADA = [
  { id: 't_natal', titulo: 'Natal na call', desc: 'Passou em chamada no Natal (24 ou 25 de dezembro).', quando: 'De 24 a 25 de dezembro', dias: ['12-24', '12-25'] },
  { id: 't_junina', titulo: 'Arraiá na call', desc: 'Passou em chamada no São João (23 ou 24 de junho).', quando: 'De 23 a 24 de junho', dias: ['06-23', '06-24'] },
  { id: 't_bruxas', titulo: 'Noite das bruxas', desc: 'Passou em chamada no Halloween (31 de outubro).', quando: 'Em 31 de outubro', dias: ['10-31'] },
  { id: 't_meta', titulo: 'Meta do grupo', desc: 'Ajudou o servidor a bater a meta do mês.', quando: 'Todo mês', dias: [] },
];
// Meta do mês: 50 horas por pessoa do servidor, somando todo mundo. Só ganha quem ajudou com pelo menos 1 hora.
const metaDoMes = (membros) => Math.max(100, Math.min(1000, membros * 50)) * H;
const META_MINIMO_S = H;
// Cor do nome: "fundador" e "cristal" (Lendária) e "champanhe" (qualquer medalha de ouro).
const CORES_NOME = [
  { id: 'fundador', titulo: 'Dourado do Fundador', como: 'Só quem criou o Estrivisor.', pode: (x) => x.fundador },
  { id: 'cristal', titulo: 'Cristal', como: '5 medalhas de ouro.', pode: (x) => x.ouros >= 5 },
  { id: 'champanhe', titulo: 'Champanhe', como: '1 medalha de ouro.', pode: (x) => x.ouros >= 1 },
];
const PIONEIRO_ATE = Date.parse('2027-01-01T03:00:00Z'); // quem entrou até 31/12/2026 (horário de Brasília)

// Molduras da foto. "pode" recebe { niveis: {id: 0..3}, ouros, pioneiro, fundador }.
const MOLDURAS = [
  { id: 'fundador', titulo: 'Fundador', como: 'Só quem criou o Estrivisor.', pode: (x) => x.fundador },
  { id: 'lendaria', titulo: 'Lendária', como: '5 medalhas de ouro.', pode: (x) => x.ouros >= 5 },
  { id: 'dupla', titulo: 'Dupla', como: 'Inseparáveis de ouro.', pode: (x) => x.niveis.inseparaveis >= 3 },
  { id: 'noar', titulo: 'No ar', como: 'Radialista de ouro.', pode: (x) => x.niveis.radialista >= 3 },
  { id: 'pioneiro', titulo: 'Pioneiro', como: 'Está aqui desde os primórdios.', pode: (x) => x.pioneiro > 0 },
  { id: 'brasa', titulo: 'Brasa', como: 'Fogo constante de prata.', pode: (x) => x.niveis.fogo >= 2 },
  { id: 'madrugada', titulo: 'Madrugada', como: 'Coruja de prata.', pode: (x) => x.niveis.coruja >= 2 },
  { id: 'cinema', titulo: 'Cinema', como: 'Cinéfilo de prata.', pode: (x) => x.niveis.cinefilo >= 2 },
];
// Emotes: bronze libera como reação; prata deixa animado (o app cuida); ouro manda grande no chat.
const EMOTES = [
  { id: 'fogo', titulo: 'Tô on fire', de: 'fogo' }, { id: 'pipoca', titulo: 'Só assistindo', de: 'pipoca' },
  { id: 'perdi', titulo: 'Perdi', de: 'vicio' }, { id: 'fala', titulo: 'FALA!', de: 'radialista' },
  { id: 'zzz', titulo: 'Zzz', de: 'coruja' }, { id: 'eita', titulo: 'Eita', de: 'novato' },
  { id: 'tmj', titulo: 'Tamo junto', de: 'inseparaveis' }, { id: 'sumi', titulo: 'Sumi', de: 'secreta' },
  { id: 'chefe', titulo: 'O chefe', de: 'fundador' },
];
const codigoEmote = (id) => `:est-${id}:`;
const RE_EMOTE = /^:est-([a-z]{1,12}):$/;
const emoteDoCodigo = (texto) => { const m = RE_EMOTE.exec(String(texto || '').trim()); return m && EMOTES.find((e) => e.id === m[1]) ? m[1] : null; };

// Situação de cada medalha normal. Mantém os campos antigos (meta, valor, ganha, icone) para apps desatualizados.
// "minimos" = níveis que a pessoa já alcançou um dia: medalha ganha não se perde.
function avaliar(resumo, minimos = {}) {
  const r = { ...resumo, m: resumo.m || { voz: resumo.voz, noite: resumo.noite, maiorSessao: resumo.maiorSessao, msgs: resumo.msgs, reacoes: resumo.reacoes } };
  return LISTA.map((c) => {
    const valor = Math.max(0, Math.round(Number(c.valor(r)) || 0));
    let nivel = c.metas.filter((m) => valor >= m).length;
    nivel = Math.min(c.metas.length, Math.max(nivel, Number(minimos[c.id]) || 0));
    const meta = c.metas[Math.min(nivel, c.metas.length - 1)]; // a próxima (ou a última, se já tem tudo)
    return {
      id: c.id, icone: c.icone, titulo: c.titulo, grupo: c.grupo, unidade: c.unidade, desc: c.desc(nivel ? c.metas[nivel - 1] : c.metas[0]),
      nivel, niveis: c.metas.length, meta, valor: Math.min(valor, meta), ganha: nivel > 0,
      proxima: nivel < c.metas.length ? c.desc(meta) : '',
    };
  });
}

module.exports = { LISTA, SECRETAS, TEMPORADA, CORES_NOME, metaDoMes, META_MINIMO_S, NIVEIS, MOLDURAS, EMOTES, PIONEIRO_ATE, avaliar, codigoEmote, emoteDoCodigo };
