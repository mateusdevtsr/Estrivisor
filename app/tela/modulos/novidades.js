'use strict';
// ============================================================
// "O que há de novo": a lista de novidades de cada versão e a regra de quando mostrar.
// A janela aparece uma vez depois de cada atualização (e fica em Configurações > Sobre).
// Aqui ficam só os dados e as regras, sem tocar na tela, para dar para testar com "node --test".
// A CADA VERSÃO NOVA: acrescente um bloco no TOPO da lista NOVIDADES (a versão do package.json tem que bater).
// ============================================================
(function (raiz) {
  // i = ícone, t = título curto, d = o que é, c = como usar / onde fica (só quando ajuda; pode faltar)
  // Escrito para quem USA o app: curto, no tom de conversa, com detalhe técnico só quando ajuda a usar
  // (formato, limite, atalho, onde fica). Nada sobre servidor, código ou como foi feito por dentro.
  // semDiscord: true = aparece no app, mas o lançamento não é anunciado no Discord.
  const NOVIDADES = [
    {
      versao: '3.18.0', titulo: 'Jogando agora',
      itens: [
        { i: '🎮', t: 'O jogo aparece atrás do nome', d: 'Abriu um jogo no PC, a arte dele vira o fundo da sua linha na lista de membros. No seu perfil também, com o nome e há quanto tempo você está jogando.' },
        { i: '✅', t: 'Só se você quiser', d: 'O app pergunta uma vez. Se ligar, quem vê são os seus amigos e quem está nos mesmos servidores que você.', c: 'Configurações > Privacidade > Jogando agora' },
        { i: '➕', t: 'Seu jogo não apareceu?', d: 'Jogos da Steam, da Epic e os mais famosos o app já conhece. Faltou algum? Deixe ele aberto e adicione na mão.', c: 'Configurações > Privacidade > Adicionar jogo' },
        { i: '🖼️', t: 'Cara nova no Discord', d: 'Quem abrir seu perfil no Discord vê a arte do Estrivisor, a call em que você está com quantas pessoas, e um botão pra conhecer o app.', c: 'Pra não aparecer: Configurações > Geral > Discord' },
        { i: '✖️', t: 'X em todo painel', d: 'Perfil, emojis, sons e outras janelas agora têm um X no canto pra fechar. Clicar fora continua funcionando onde já funcionava.' },
      ]
    },
    {
      versao: '3.17.2', titulo: 'Correções no chat e no volume', semDiscord: true,
      itens: [
        { i: '💬', t: 'Mensagem no lugar certo', d: 'Se você trocava de canal enquanto a mensagem ainda ia, ela aparecia no canal errado e apagava o que você estava escrevendo. Corrigido.' },
        { i: '🔔', t: 'Avisos de volta', d: 'Alguns canais paravam de mostrar mensagem não lida. Quem ficou assim volta ao normal em menos de um minuto.' },
        { i: '🔊', t: 'O volume de cada um fica', d: 'Mexer no volume de uma pessoa apagava o que você já tinha ajustado pras outras. Agora fica tudo guardado.' },
        { i: '⚡', t: 'Mensagem na hora', d: 'Quando alguém escrevia logo antes de você, a mensagem demorava uns segundos pra aparecer e vinha sem som.' },
      ]
    },
    {
      versao: '3.17.1', titulo: 'Entrada nova e correções',
      itens: [
        { i: '🖥️', t: 'Tela de entrada nova', d: 'Quem está chegando agora entra por um setup de PC no escuro, que responde enquanto a pessoa digita. Dá pra apagar a luz do gabinete.' },
        { i: '🔒', t: 'O que o login do Discord pega', d: 'Agora a tela explica: a gente recebe seu nome, sua foto e o número da sua conta. Senha, e-mail e mensagens ficam no Discord.' },
        { i: '🎟️', t: 'Convite primeiro', d: 'O botão + já abre no campo do código, porque quase todo mundo chega chamado por um amigo.' },
        { i: '📺', t: 'Tela cheia consertada', d: 'O botão em cima da transmissão abria e fechava na mesma hora, e no celular nem abria. Agora funciona, e com o mouse parado fica só a imagem.' },
        { i: '📡', t: 'Transmitir ficou mais limpo', d: 'Os controles agora cabem em uma linha. E ao transmitir a tela inteira, a sua prévia começa escondida, sem aquele espelho sem fim.' },
        { i: '😀', t: 'Emojis no chat', d: 'Agora tem um botão de emojis do lado do campo de mensagem, com busca. Se mandar só o emoji, ele aparece grande.' },
        { i: '👆', t: 'Quem reagiu', d: 'Passe o mouse na reação pra ver os nomes. No celular, segure o dedo nela.' },
        { i: '🔍', t: 'Zoom nas imagens', d: 'Abra a imagem do chat e use a roda do mouse, ou clique nela. Dá pra arrastar, e no celular é só fazer a pinça.' },
        { i: '🔗', t: 'Prévia de links', d: 'Link do YouTube, TikTok e Spotify mostra o título, e a prévia não empurra mais a conversa.' },
        { i: '👥', t: 'Lista de membros arrumada', d: 'Nome em cima, medalhas embaixo, tudo em uma fila. Passe o mouse numa medalha pra ver como ela é ganha.' },
        { i: '🌐', t: 'Sem internet, sem susto', d: 'Se abrir o app sem conexão, ele avisa e fica tentando, em vez de mostrar tudo vazio.' },
        { i: '🪟', t: 'A janela fica onde você deixou', d: 'O tamanho e o lugar são os mesmos quando você abre de novo, até no segundo monitor.' },
        { i: '🔄', t: 'Atualização não interrompe a call', d: 'O pedido pra reiniciar espera você sair da chamada. E quem nunca fecha o app também recebe versão nova.' },
        { i: '🩹', t: 'Travou? Ele volta', d: 'Se a tela do app travar, ela recarrega em vez de ficar parada.' },
        { i: '⏱️', t: 'Horas contadas direito', d: 'Quem está em dois servidores ganhava hora em dobro e aparecia em call onde não estava. E usar o PC na call com o app aberto no celular não contava nada. Corrigido.' },
        { i: '🖼️', t: 'Molduras e cores no chat', d: 'Às vezes sumiam ao trocar de servidor e voltar. Corrigido.' },
      ]
    },
    {
      versao: '3.17.0', titulo: 'Medalhas novas',
      itens: [
        { i: '🏅', t: 'Medalhas com desenho e nível', d: 'Cada medalha ganhou um desenho só dela, e a maioria tem bronze, prata e ouro. O que você já tinha conquistado continua valendo.', c: 'Clique no seu nome > Ver o meu perfil' },
        { i: '👻', t: 'Medalhas secretas', d: 'São 16. Ninguém vai contar como ganha.' },
        { i: '🖼️', t: 'Molduras na foto', d: 'Algumas medalhas liberam uma moldura, que aparece pra todo mundo na lista de membros.', c: 'Seu perfil > Ver todas as medalhas > Molduras' },
        { i: '😎', t: 'Emotes do Estrivisor', d: 'Medalha de bronze ou prata libera o emote pra reagir. Com ouro dá pra mandar ele grande no chat.' },
        { i: '👤', t: 'Perfil de cara nova', d: 'Escolha 5 medalhas pra deixar na vitrine e veja quais estão quase saindo.' },
        { i: '🏛️', t: 'Pioneiros', d: 'Quem está aqui desde o começo ganha uma medalha com número. Essa não volta mais.' },
        { i: '🏆', t: 'Destaques da semana', d: 'Quem mais falou, transmitiu e reagiu, começando do zero toda segunda. Tem também a meta de horas da turma no mês.', c: 'Troféu em cima da lista de membros' },
        { i: '🎄', t: 'Medalha de Natal', d: 'Entre em call com alguém no dia 24 ou 25 e ela é sua. Depois disso, só ano que vem.' },
        { i: '🌈', t: 'Seu nome do seu jeito', d: 'Escolha uma medalha pra ficar do lado do nome. Quem tem ouro também ganha cor.', c: 'Seu perfil > Ver todas as medalhas > Nome' },
        { i: '🔧', t: 'Contagem mais justa', d: 'Ficar sozinho na sala não conta mais pras medalhas de chamada, e quem está em dois servidores não perde mais a sequência da Maratonista.' },
      ]
    },
    {
      versao: '3.16.8', titulo: 'Tela principal e configurações',
      itens: [
        { i: '💬', t: 'O app já abre no chat', d: 'Acabou aquela tela vazia pedindo pra escolher um canal. Agora, no PC, ele abre no último chat que você usou.' },
        { i: '⚙️', t: 'Configurações arrumadas', d: 'Estava tudo meio espalhado, então separamos em Conta, Chamada e Aplicativo. O que você já tinha configurado continua igual.', c: 'Clique na ⚙️ ou aperte Ctrl + ,' },
        { i: '🖥️', t: 'Qualidade da tela em um clique', d: 'Escolha 480p, 720p ou 1080p direto nos botões. Quem gosta de mexer em FPS e bitrate clica em "Outra".', c: 'Configurações > Transmissão' },
        { i: '🎛️', t: 'Efeitos de voz têm aba própria', d: 'Os prontos e os que você criou ficam juntos, e dá pra se ouvir antes de usar na call.', c: 'Configurações > Efeitos de voz' },
        { i: '👥', t: 'Lista de membros mais limpa', d: 'Tiramos o excesso de medalhas (todas continuam no perfil) e quem está transmitindo aparece com AO VIVO do lado do nome.' },
        { i: '↩️', t: 'Sair da call não some mais com o chat', d: 'Você volta pro chat que estava aberto, com a mensagem que estava escrevendo.' },
        { i: '🔔', t: 'Aviso de mensagem durante a call', d: 'Se chegava mensagem no chat que você tinha deixado aberto, o app não avisava. Corrigido.' },
        { i: '🎨', t: 'Cores do tema', d: 'O canal aberto agora segue a cor que você escolheu, e os botões não ficam mais com texto apagado em cor escura.' },
      ]
    },
    {
      versao: '3.16.6', titulo: 'Arrumação da casa',
      itens: [
        { i: '🧹', t: 'App organizado por dentro', d: 'Demos uma arrumada geral no Estrivisor pra facilitar as próximas novidades, e o instalador ficou um pouco menor. No uso não muda nada: suas configurações, temas e sons continuam como estavam.' },
      ]
    },
    {
      versao: '3.16.5', titulo: 'Voz e tela atualizadas',
      itens: [
        { i: '🔧', t: 'Base da voz e da tela atualizada', d: 'A parte do app que cuida da voz e das transmissões de tela foi atualizada pra versão mais nova, com várias correções de estabilidade. As atualizações automáticas do app também ficaram mais seguras.' },
      ]
    },
    {
      versao: '3.16.4', titulo: 'Arrastar canais e mais',
      itens: [
        { i: '↕️', t: 'Mude a ordem dos canais arrastando', d: 'O dono do servidor agora pode mudar a ordem dos canais de texto e de voz: é só clicar, segurar e arrastar o canal pra cima ou pra baixo. Uma linha mostra onde ele vai ficar. A nova ordem aparece pra todo mundo do servidor.', c: 'Clique e segure num canal na lista da esquerda e arraste. Esc cancela.' },
        { i: '➕', t: 'Barra da chamada mais limpa', d: 'Soundboard, sala de cinema e enviar arquivo agora ficam juntos no botão ➕ da barra da chamada. Na barra ficam só os que se usa toda hora: câmera, tela, som e membros.', c: 'Clique no ➕ na barra da chamada.' },
        { i: '👥', t: 'Lista de membros que se ajusta à janela', d: 'Novo botão 👥 no canto de cima pra mostrar ou esconder a lista de membros, a qualquer hora (não só na chamada), e a escolha fica salva. Com a janela estreita, a lista se esconde sozinha pra sobrar espaço pro chat e pras transmissões.', c: 'Clique no 👥 no canto de cima, à direita.' },
        { i: '🖥️', t: 'Transmissões sem congelar ao trocar de monitor', d: 'Ao arrastar o Estrivisor pra outro monitor assistindo transmissões, a imagem às vezes começava a travar ou ficava congelada. Agora elas continuam rodando, e se uma travar, o app destrava sozinho em poucos segundos.' },
        { i: '🖼️', t: 'Foto no perfil das outras pessoas', d: 'Ao abrir o perfil de alguém, a foto não aparecia (só a inicial do nome). Agora aparece a foto da pessoa.' },
      ]
    },
    {
      versao: '3.16.3', titulo: 'Som duplicado corrigido',
      itens: [
        { i: '🔊', t: 'Voz de alguém tocando duas vezes', d: 'Às vezes a voz de alguém na chamada passava a tocar duplicada, com som de robô, e só voltava ao normal saindo e entrando no canal. Acontecia principalmente com o volume da pessoa acima de 100%. Não acontece mais.' },
      ]
    },
    {
      versao: '3.16.2', titulo: 'Microfone mais firme',
      itens: [
        { i: '🎙️', t: 'Microfone que desconecta e volta', d: 'Se o microfone desconectar sem querer (esbarrou no cabo, o USB piscou, o fone Bluetooth desligou), o Estrivisor espera ele voltar e religa sozinho, sem você precisar sair da chamada.', c: 'Enquanto ele está desconectado, aparece um aviso.' },
        { i: '🤖', t: 'Voz duplicada ou "de robô" corrigida', d: 'Depois que o microfone voltava, às vezes a voz chegava duplicada ou com som de robô pra quem estava ouvindo. Não acontece mais.' },
        { i: '🔗', t: 'Arrastar link não envia mais arquivo', d: 'Arrastar um link pra janela do Estrivisor não oferece mais um "arquivo" pra quem está na chamada. Solto em cima do chat, o link vai pro campo de mensagem. Arquivos de verdade só são enviados depois que você confirma, e o aviso "Solte o arquivo" não fica mais preso na tela.', c: 'Arraste o arquivo e clique em Enviar no cartão que aparece.' },
      ]
    },
    {
      versao: '3.16.1', titulo: 'Transmitir som',
      itens: [
        { i: '🎵', t: 'Transmitir o som de um programa', d: 'Na chamada, clique no 🎵 e escolha um programa aberto (o navegador com o YouTube, o Spotify, um player...). Só o som dele vai pra chamada, em estéreo e com qualidade de música, e todo mundo ouve junto, sincronizado. Você continua falando normalmente por cima. Tem volume próprio e um volume automático que iguala músicas altas e baixas.', c: 'Na chamada: botão 🎵 embaixo, ao lado do 🖥️.' },
        { i: '📢', t: 'Volume das pessoas até 200%', d: 'Alguém fala muito baixo? Agora dá pra aumentar a voz de cada pessoa até 200% (o dobro do original), não só até 100%. Vale também pro som da transmissão e pra música. Um limitador segura os picos pra não estourar o som. Só muda pra você: os outros continuam ouvindo normal.', c: 'Clique no nome da pessoa embaixo do canal de voz e arraste o volume. Clique duplo volta pra 100%.' },
        { i: '🎚️', t: 'Volume da música de cada pessoa', d: 'Quem está ouvindo pode aumentar, diminuir ou deixar de ouvir a música de alguém, sem mexer na voz da pessoa. Quem está transmitindo som aparece com um 🎵 ao lado do nome.', c: 'Clique no nome da pessoa embaixo do canal de voz.' },
        { i: '🔊', t: 'Som da transmissão de tela sem eco', d: 'Ao transmitir a tela, escolha "Som só do programa da janela" pra mandar só o som do jogo ou do vídeo, sem notificações nem o resto do PC. Ou "Som do PC (sem o Estrivisor)": tudo, menos as vozes da chamada, que antes podiam voltar como eco.', c: 'Barra de transmissão, ao lado de "Iniciar transmissão".' },
        { i: '🔒', t: 'Prévia de canal fechado só pra quem está nele', d: 'Se alguém transmite num canal de voz que precisa de aprovação pra entrar, a prévia da transmissão (no perfil e no AO VIVO) só aparece pra quem está nesse canal e pro dono do servidor. Antes, qualquer pessoa do servidor via.' },
        { i: '📱', t: 'Tela cheia no celular', d: 'No app do celular, a tela cheia de uma transmissão não funcionava. Agora ela ocupa a tela toda, deita o celular sozinha, esconde as barras do Android e não deixa a tela apagar. Os botões da transmissão ficam sempre visíveis (no celular não dá pra "passar o mouse").', c: 'Toque no ⛶ no canto da transmissão. Pra sair: botão Voltar ou ⛶ de novo.' },
      ]
    },
    {
      versao: '3.15.9', titulo: 'Avisos de mensagem, prévia das transmissões e mover pessoas',
      itens: [
        { i: '🔴', t: '"Ao vivo" e prévia das transmissões', d: 'Quem está transmitindo a tela ganha o selo AO VIVO embaixo do canal de voz (na esquerda) e na lista de membros. Abra o perfil de quem está transmitindo (ou clique no nome e escolha "🔴 Ver a transmissão") e a transmissão aparece grande, logo embaixo do nome: ao vivo se você está na mesma chamada, ou uma prévia que se atualiza sozinha se não está.', c: 'Passe o mouse no AO VIVO pra uma prévia rápida, ou clique no nome > 🔴 Ver a transmissão.' },
        { i: '🔀', t: 'Mover pessoas entre canais de voz', d: 'O dono do servidor, os administradores e os moderadores podem mandar alguém pra outro canal de voz: clique no nome da pessoa e escolha "Mover para outro canal de voz". Ela troca de canal sozinha em poucos segundos (mesmo que o canal peça aprovação).', c: 'Clique no nome da pessoa > 🔀 Mover para outro canal de voz.' },
        { i: '🔢', t: 'Contador de mensagens não lidas corrigido', d: 'O número de não lidas, como (1) ou (4), às vezes não sumia mesmo depois de abrir o canal (acontecia quando a última mensagem tinha sido apagada). Agora zera ao abrir.' },
        { i: '🧹', t: 'Lista da direita mais limpa', d: 'A lista "EM <canal>" que aparecia embaixo dos membros offline saiu: quem está na chamada já aparece embaixo do canal de voz, na esquerda. Lá, clique no nome pra ajustar o volume da pessoa (botão direito: mais opções), e um 🔇 mostra quem está com o microfone desligado.', c: 'Esquerda, embaixo do canal de voz.' },
        { i: '💬', t: 'Aviso de mensagem direta', d: 'Quando um amigo te manda mensagem, aparece um aviso no canto da tela com a foto, o nome e o começo da mensagem. Com o Estrivisor minimizado, na bandeja ou atrás de um jogo, o aviso aparece no canto do Windows. Clique no aviso pra abrir a conversa.', c: 'Pra desligar ou esconder o texto: Configurações > Avisos e sons.' },
        { i: '🎙️', t: 'Microfone volta sozinho', d: 'Se o microfone parar no meio da chamada (fone desconectou, o Windows trocou o aparelho ou o filtro de ruído travou), o app percebe e liga ele de novo sozinho, com um aviso. Antes você continuava "ligado" mas ninguém te ouvia até sair e entrar de novo.' },
        { i: '📋', t: 'Diagnóstico do microfone', d: 'Se mesmo assim o microfone parar, logo depois clique em "Copiar diagnóstico do microfone" e mande o texto pra quem for te ajudar. Ele mostra o que aconteceu com o microfone (com horário) e as opções que você usa.', c: 'Configurações > Voz e áudio > "Microfone parou de funcionar?".' },
        { i: '🔇', t: 'Aviso certo quando o microfone é pausado', d: 'Quando o Windows pausava o microfone (outro programa pegou o microfone, por exemplo), o app dizia que o dono do servidor tinha te mutado. Agora esse aviso só aparece quando o dono muta mesmo.' },
      ]
    },
    {
      versao: '3.15.7', titulo: 'Entrar na voz mais rápido, tela de ligação e fotos de perfil',
      itens: [
        { i: '⚡', t: 'Entrar na sala de voz bem mais rápido', d: 'Ao clicar numa sala de voz, o app montava antes a lista de janelas que dá pra transmitir, tirando uma "foto" de cada janela aberta. Com jogos e muitas janelas abertas, isso segurava a entrada por até meio minuto. Agora você entra na hora, e a lista é montada em segundo plano, sem as fotos (que nem eram usadas).' },
        { i: '🖼️', t: 'Fotos de perfil atualizadas', d: 'Se você trocou sua foto depois de entrar no Estrivisor, a foto antiga parava de aparecer (ficava só um círculo colorido). Agora o Estrivisor pega a sua foto nova sozinho. Quem estiver offline na lista de membros também aparece com a foto, e uma foto que não abre mostra a inicial do nome.' },
        { i: '📞', t: 'Ligar pelo nome da pessoa', d: 'Clique com o botão direito no nome de um amigo (na lista de membros, na chamada ou nos amigos) e escolha "📞 Ligar". Se vocês já estiverem numa ligação, a mesma opção vira "📵 Desligar".', c: 'Só dá pra ligar pra quem é seu amigo no Estrivisor.' },
        { i: '🖼️', t: 'Ligação com tela própria', d: 'Durante a ligação aparece uma tela só dela: a foto de vocês dois (com a bolinha verde em quem está falando e o aviso de microfone desligado), o tempo de ligação e os botões de microfone, ouvir, câmera, transmitir a tela, abrir a conversa e desligar.', c: 'Se alguém transmitir a tela, ela aparece grande embaixo e as fotos ficam pequenas em cima.' },
      ]
    },
    {
      versao: '3.15.6', titulo: 'Ajustes nas ligações e nos sustos',
      itens: [
        { i: '📞', t: 'Ligação não fica "pendurada"', d: 'Se a outra pessoa atender mas não conseguir entrar (o app dela fechou ou a internet caiu), a ligação encerra sozinha depois de alguns segundos, em vez de você ficar esperando numa sala vazia. E se vocês deixarem de ser amigos, a ligação entre vocês acaba na hora.' },
        { i: '😱', t: 'Esc fecha o susto até no meio do jogo', d: 'A imagem do susto aparece sem tirar o jogo da frente. Agora o Esc fecha ela na hora mesmo assim (antes só o clique fechava). Se a internet falhar bem na hora de chegar, o app tenta de novo sozinho.', c: 'Clique, Esc ou espere alguns segundos.' },
        { i: '📺', t: 'Sair da chamada fecha a tela cheia', d: 'Se você estava assistindo as transmissões em tela cheia e saiu da chamada, a tela cheia fecha junto (antes ficava uma tela preta até apertar Esc).' },
      ]
    },
    {
      versao: '3.15.5', titulo: 'Ligações entre amigos',
      itens: [
        { i: '📞', t: 'Ligar para um amigo', d: 'Agora dá pra ligar direto para um amigo, sem precisar de um servidor. Do outro lado aparece uma janela tocando com "Atender" e "Recusar" (e, no celular, uma notificação). Atendeu, vocês ficam numa sala de voz só de vocês dois: dá pra falar, transmitir a tela e usar a câmera, igual num canal de voz.', c: 'Amigos > abra a conversa > "📞 Ligar" (ou o 📞 ao lado do nome na lista de amigos). Pra desligar, use o 📞 vermelho da chamada.' },
        { i: '🪟', t: 'Iniciar com o Windows', d: 'O Estrivisor pode abrir sozinho quando você liga o computador. Por padrão ele abre escondido, só no ícone perto do relógio: você já fica online e recebe ligações e mensagens sem precisar abrir o app.', c: 'Configurações > Sobre > "Ao ligar o computador". Também dá pelo botão direito no ícone perto do relógio.' },
        { i: '😱', t: 'Mensagens de susto', d: 'A equipe do Estrivisor pode mandar uma imagem (às vezes com som) que aparece em tela cheia por alguns segundos, só de brincadeira. Some sozinha, ou na hora com um clique ou Esc. Se não quiser receber, é só desligar.', c: 'Pra desligar: Configurações > Privacidade > "Receber mensagens de susto".' },
        { i: '📵', t: 'Chamada perdida', d: 'Se a pessoa não atender em 40 segundos, ou se você desistir antes, fica "📞 Chamada perdida" na conversa de vocês. Se ela já estiver em outra ligação, o app avisa que está ocupada.', c: 'Com o app minimizado, o Windows mostra um aviso e o ícone pisca na barra de tarefas.' }
      ]
    },
    {
      versao: '3.15.4', titulo: 'Transmissões maiores, escolher telas e mais segurança',
      itens: [
        { i: '⛶', t: 'Tela cheia com todas as transmissões', d: 'O botão "Tela cheia" na barra das transmissões leva todas as telas que você está vendo pro monitor inteiro, lado a lado, sem as colunas e sem bordas. A barra de cima some sozinha e volta quando você mexe o mouse.', c: 'Na chamada: "⛶ Tela cheia". Esc volta.' },
        { i: '🔍', t: 'Lupa nas transmissões', d: 'Gire a rodinha do mouse em cima de uma transmissão pra aproximar onde o mouse está (até 5x). Com ela aproximada, arraste pra andar pela imagem. Ótimo pra ler texto pequeno na tela de alguém.', c: 'Pra voltar: clique no "🔍 ✕" no canto da tela ou dê dois cliques nela.' },
        { i: '👁', t: 'Escolher quais transmissões ver', d: 'Com várias pessoas transmitindo, o botão "Escolher telas" mostra todas, cada uma com uma chavinha. Deixe ligadas só as que você quer assistir. A tela que você esconde para de ser baixada (economiza internet) e o som dela fica mudo.', c: 'Na chamada, em cima das transmissões: "👁 Escolher telas". "Ver todas" mostra tudo de novo.' },
        { i: '🙈', t: 'Não ver a minha própria tela', d: 'Quando você está transmitindo, dá pra esconder a sua transmissão da sua tela e ficar só com as dos outros. Quem está na chamada continua vendo você normalmente.', c: 'Botão "🙈 Não ver a minha tela". O app lembra da sua escolha.' },
        { i: '🛡️', t: 'Arquivos recebidos pela chamada', d: 'Arquivos que alguém te manda pela chamada agora são salvos como "baixados da internet". Se for um programa, o Windows avisa antes de abrir.', c: 'Só aceite programas de quem você confia.' },
        { i: '🔒', t: 'Chamada mais resistente', d: 'O app ignora mensagens grandes demais vindas da chamada, então ninguém consegue travar o seu Estrivisor mandando lixo pela sala.' },
        { i: '📱', t: 'Notificações e login no celular', d: 'Se você sair da conta, for desconectado pela administração ou perder o acesso, o celular para de mostrar as mensagens na hora. O login do celular também não vai mais para o backup do Google: ao trocar de aparelho, é só entrar de novo com o Discord.', c: 'Depois desta atualização, abra o app do celular uma vez pra continuar recebendo notificações.' }
      ]
    },
    {
      versao: '3.15.3', titulo: 'Duas transmissões juntas e áudio mais estável',
      itens: [
        { i: '📺', t: 'Assistir duas telas ao mesmo tempo', d: 'Quando mais de uma pessoa transmite, todas aparecem lado a lado. Clique numa tela pra escolher e use "Maior" e "Menor", ou arraste a divisória do meio. A tela que fica maior recebe mais resolução sozinha, então aumentar não deixa a imagem borrada.', c: 'Na chamada, em cima das transmissões: "Lado a lado" ou "Uma por vez". Dois cliques numa tela aumenta; "Mesmo tamanho" iguala.' },
        { i: '🎙️', t: 'Sua voz no mesmo volume depois de mexer no áudio', d: 'Trocar o microfone, o eco, o filtro de ruído ou o volume automático no meio da chamada às vezes fazia os outros te ouvirem mais baixo até você sair e entrar. Agora o microfone é refeito do zero na hora, do mesmo jeito que quando você entra.', c: 'Sua voz some por menos de 1 segundo enquanto troca.' },
        { i: '🔄', t: 'Som de alguém estranho?', d: 'Se uma pessoa ficar baixa, alta demais ou cortando, dá pra recarregar só o som dela, sem ninguém sair da chamada.', c: 'Botão direito no nome da pessoa na chamada > "Som dessa pessoa estranho? Refazer".' },
        { i: '🙂', t: 'Status mais fácil de mudar', d: 'Clique na sua foto ou no seu nome, embaixo à esquerda, e escolha "Definir um status", "Mudar o status" ou "Tirar o status". Ali também tem "Ver o meu perfil". No seu perfil tem o botão "Mudar meu status".', c: 'Rodapé, à esquerda: clique em você.' },
        { i: '🎛️', t: 'Rodapé e menu do microfone organizados', d: 'Embaixo, à esquerda, ficou seu nome numa linha e os botões de Mic e Saída na outra. A setinha do Mic abre um menu com o microfone escolhido marcado, chavinhas de liga/desliga para eco, ruído e volume automático, o efeito de voz e o teste do microfone.', c: 'Rodapé, à esquerda: "Mic ▾" e "Saída ▾".' }
      ]
    },
    {
      versao: '3.15.2', titulo: 'Ajustes e o app do celular no site',
      itens: [
        { i: '📱', t: 'Android direto no site', d: 'Agora dá pra baixar o Estrivisor para Android no site, do lado do botão do Windows. É só mandar o link pros amigos.', c: 'estrivisor.com.br > "Baixar para Android".' },
        { i: '📰', t: 'Novidades mais fáceis de ler', d: 'Esta tela ficou mais curta e direta. E as próximas novidades também vão aparecer no canal de atualizações do Discord.', c: 'Configurações > Sobre > O que há de novo.' }
      ]
    },
    {
      versao: '3.15.1', titulo: 'Estrivisor no celular',
      itens: [
        { i: '📱', t: 'Agora tem app para Android', d: 'Entre com o mesmo Discord e está tudo lá: servidores, canais, mensagens, amigos e chamadas de voz com quem está no PC. Dá pra usar os efeitos de voz também. A chamada continua mesmo com a tela apagada.', c: 'Baixe em estrivisor.com.br, no botão "Baixar para Android", e instale no celular.' },
        { i: '🔔', t: 'Avisos no celular', d: 'Com o app fechado, o celular avisa quando chega mensagem direta ou quando alguém te marca com @ (ex.: "@Mateus bora?"). Se quiser, dá pra receber tudo dos canais também. Tocar no aviso abre a conversa.', c: 'No app do celular: Configurações > Sons do app > Notificações no celular.' }
      ]
    },
    {
      versao: '3.15.0', titulo: 'Imagens no chat, pedaleira de efeitos e configurações novas',
      itens: [
        { i: '🖼️', t: 'Imagens, GIFs e prints no chat', d: 'Mande foto, print ou GIF nos canais e nas mensagens diretas, com legenda se quiser. Quem entrar depois também vê. Aceita PNG, JPG, GIF e WEBP de até 6 MB, e prints grandes ficam menores sozinhos.', c: 'Botão 🖼️ ao lado da caixa de texto, Ctrl+V com um print copiado (Win+Shift+S) ou arraste a imagem pro chat.' },
        { i: '🔍', t: 'Ver a imagem grande', d: 'Clique numa imagem pra ampliar. Lá dá pra copiar ou salvar no computador.', c: 'Clique na imagem da mensagem.' },
        { i: '🎛️', t: 'Crie o seu efeito de voz', d: 'Uma pedaleira com tom, graves e agudos, robô, distorção, vibrato, eco, ambiente e mais. Gire os botões e ouça na hora. Dá pra começar de um modelo pronto e segurar "sem efeito" pra comparar com a sua voz.', c: 'Configurações > Voz e áudio > Efeito de voz > "Criar efeito".' },
        { i: '🎭', t: 'Efeitos de voz novos', d: 'Rádio antigo, Megafone, Caverna, Alienígena, Demônio, Debaixo d\'água e Bêbado. E dá pra trocar o efeito direto na chamada: botão direito no seu nome.', c: 'Botão direito no seu nome na chamada > Efeito de voz.' },
        { i: '⚙️', t: 'Configurações mais fáceis de achar', d: 'As opções estão mais organizadas e tem uma busca: digite "ruído", por exemplo, e vá direto na opção. Os filtros de áudio mais técnicos ficaram em "Avançado".', c: 'Configurações (Ctrl + ,) > "Procurar configuração", no topo.' },
        { i: '🎙️', t: 'Entra na chamada já falando', d: 'O microfone liga sozinho quando você entra numa chamada. Prefere entrar mudo? É só desligar.', c: 'Configurações > Voz e áudio > Ao entrar numa chamada.' },
        { i: '🎧', t: 'Mexer no áudio sem cair', d: 'Trocar o microfone ou os filtros no meio da chamada não te deixa mais mudo. E se você parar de ouvir alguém, dá pra consertar sem sair da sala.', c: 'Setinha ao lado do fone, no rodapé > "Não ouço alguém: refazer o áudio".' },
        { i: '🖱️', t: 'Menu no nome das pessoas', d: 'Clique no nome de alguém (online ou não) pra ver o perfil, mandar mensagem, adicionar amigo, entrar na mesma chamada ou denunciar. Na chamada, o botão direito no nome ajusta o volume daquela pessoa e da transmissão dela.', c: 'Lista de membros, à direita, ou a lista da chamada.' },
        { i: '🔱', t: 'Cargos à vista', d: 'Embaixo do nome aparecem os cargos: 🔱 Fundador, 🛡️ Moderador e 👑 Dono do servidor.', c: 'Lista de membros, à direita.' },
        { i: '🛡️', t: 'Mais segurança', d: 'Quem foi expulso de um servidor não volta com convite. E se o apelido de alguém for diferente do nome da conta, o nome da conta aparece entre parênteses, pra ninguém se passar por outra pessoa.', c: 'Ajustes do servidor > Membros.' },
        { i: '📋', t: 'Copiar e colar', d: 'O botão direito agora tem Copiar e Colar nos textos e nos links, e cada mensagem tem um botão pra copiar o texto inteiro.', c: 'Botão direito no texto, ou o 📋 que aparece ao passar o mouse na mensagem.' }
      ]
    },
    {
      versao: '3.14.0', titulo: 'Soundboard e sala de cinema',
      itens: [
        { i: '🔊', t: 'Soundboard do servidor', d: 'Cada servidor tem os seus sons pra tocar na chamada, e qualquer um pode mandar um novo (até 6 segundos, em mp3, ogg, webm ou m4a).', c: 'Na chamada, botão 🔈 na barra de baixo.' },
        { i: '🏅', t: 'Medalhas na lista', d: 'As conquistas de cada pessoa aparecem embaixo do nome. Passe o mouse pra ver qual é qual.', c: 'Lista de membros, à direita.' },
        { i: '🎬', t: 'Sala de cinema', d: 'Assistam o mesmo vídeo juntos e no mesmo ponto. Cada um abre o mesmo arquivo no próprio PC, e quem começou controla o play e a pausa. Funciona melhor com mp4 ou webm.', c: 'Na chamada, botão 🎬 na barra de baixo.' }
      ]
    },
    {
      versao: '3.13.0', titulo: 'Perfil, conquistas e resumo',
      itens: [
        { i: '👤', t: 'Perfil', d: 'Veja quanto tempo alguém passou em chamada, quantas mensagens mandou, com quem mais fala e os jogos que mais transmite.', c: 'Clique na pessoa na lista e escolha "Ver perfil". O seu fica na sua foto, no canto de baixo.' },
        { i: '🏆', t: 'Conquistas', d: 'Medalhas engraçadas, tipo "Coruja de plantão" (chamada de madrugada) e "Inseparáveis" (horas com a mesma pessoa). As que faltam mostram quanto falta.', c: 'No perfil.' },
        { i: '📊', t: 'Meu resumo', d: 'O seu mês ou o seu ano em números, estilo "Wrapped": horas em chamada, dia mais falante, jogo mais transmitido e mais.', c: 'No seu perfil > "Meu resumo".' },
        { i: '🔒', t: 'Você escolhe o que mostra', d: 'Dá pra deixar o perfil privado. Registrar o jogo que você transmite é opcional e vem desligado.', c: 'Configurações > Privacidade.' },
        { i: '🔗', t: 'Prévia de links consertada', d: 'O cartão com título e descrição do link voltou a aparecer.', c: 'Aparece sozinho quando alguém manda um link.' }
      ]
    },
    {
      versao: '3.12.0', titulo: 'Reações, status e prévia de links',
      itens: [
        { i: '😀', t: 'Reações', d: 'Reaja a qualquer mensagem com um emoji. Clique numa reação que já está lá pra reagir também.', c: 'Passe o mouse na mensagem e clique no 😀.' },
        { i: '💬', t: 'Status', d: 'Uma frase curta embaixo do seu nome, tipo "🎮 jogando Wardogs". Todo mundo do servidor vê.', c: 'Clique no seu nome, no canto de baixo à esquerda.' },
        { i: '🔗', t: 'Prévia de links', d: 'Link no chat vira um cartão com título e descrição da página. O site não fica sabendo do seu IP.', c: 'Pra desligar: Configurações > Privacidade > Mensagens.' }
      ]
    },
    {
      versao: '3.11.0', titulo: 'Temas, efeitos de voz e desenho na tela',
      itens: [
        { i: '🎨', t: 'Temas prontos', d: 'Troque o visual com um clique: Oceano, Neon, Vampiro, Rosa, Café e Alto contraste.', c: 'Configurações > Aparência.' },
        { i: '🤖', t: 'Efeitos de voz', d: 'Fale como robô, com voz grossa ou voz fina. Todo mundo na chamada ouve.', c: 'Configurações > Voz e áudio > Efeito de voz.' },
        { i: '👀', t: 'Quem está vendo sua tela', d: 'Quando você transmite, aparece no canto quem está assistindo.', c: 'Etiqueta 👀 no canto da sua transmissão.' },
        { i: '✏️', t: 'Desenhar na tela de alguém', d: 'Aponte, circule ou desenhe na transmissão. Todo mundo vê, e o desenho some sozinho em alguns segundos.', c: 'Abra a transmissão em tela grande e clique no ✏️.' }
      ]
    },
    {
      versao: '3.10.1', titulo: 'Voz mais limpa e arquivos na chamada',
      itens: [
        { i: '🎙️', t: 'Adeus barulho de teclado', d: 'Um filtro novo tira teclado, mouse, ventilador e conversa de fundo do seu microfone. Já vem ligado.', c: 'Configurações > Voz e áudio. Use "Testar microfone" (com fone) pra ouvir a diferença.' },
        { i: '🚪', t: 'Porta de ruído', d: 'Corta o microfone quando você não está falando.', c: 'Configurações > Voz e áudio > Avançado > Porta de ruído.' },
        { i: '📎', t: 'Mandar arquivos na chamada', d: 'Foto, vídeo ou qualquer arquivo de até 100 MB pra quem está na chamada. Cada um escolhe se aceita.', c: 'Na chamada, botão 📎 na barra de baixo, ou arraste o arquivo pra janela.' },
        { i: '👥', t: 'Quem está offline', d: 'A lista da direita também mostra quem não está online, mais apagado.', c: 'Lista de membros, seção "OFFLINE".' }
      ]
    },
    {
      versao: '3.10.0', titulo: 'Janela flutuante e personalização',
      itens: [
        { i: '🪟', t: 'Janela flutuante', d: 'Uma janelinha por cima do jogo mostra quem está falando, sem precisar sair do jogo.', c: 'Configurações > Janela flutuante. Ctrl+Shift+F mostra e esconde de qualquer programa.' },
        { i: '🎨', t: 'Cores e imagens', d: 'Mude as cores do app e coloque imagens ou animações em cada parte da tela.', c: 'Configurações > Aparência.' },
        { i: '🔊', t: 'Seus sons', d: 'Troque o som de cada aviso do app ou desligue os que não quiser.', c: 'Configurações > Sons do app.' }
      ]
    }
  ];

  function partesDaVersao(v) {
    return String(v == null ? '' : v).replace(/^v/i, '').split('.').map((x) => parseInt(x, 10)).map((n) => (Number.isFinite(n) ? n : 0));
  }
  // Compara "3.10.1" com "3.9.0" número por número (devolve >0 se a > b).
  function compararVersoes(a, b) {
    const x = partesDaVersao(a), y = partesDaVersao(b);
    for (let i = 0; i < Math.max(x.length, y.length, 3); i++) {
      const d = (x[i] || 0) - (y[i] || 0);
      if (d) return d;
    }
    return 0;
  }

  // Quais novidades mostrar: as versões depois da última que a pessoa viu, até a versão atual.
  // Sem registro de "última vista" (primeira vez com este recurso) mostra só a mais recente. No máximo 3.
  function novidadesParaMostrar(ultimaVista, versaoAtual, lista = NOVIDADES) {
    const ate = lista.filter((n) => compararVersoes(n.versao, versaoAtual) <= 0);
    if (!ate.length) return [];
    if (!ultimaVista) return ate.slice(0, 1);
    return ate.filter((n) => compararVersoes(n.versao, ultimaVista) > 0).slice(0, 3);
  }

  const Novidades = { NOVIDADES, compararVersoes, novidadesParaMostrar };
  if (typeof module !== 'undefined' && module.exports) module.exports = Novidades;
  else raiz.Novidades = Novidades;
})(typeof window !== 'undefined' ? window : globalThis);
