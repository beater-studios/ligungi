O ligungi quer que todo mundo possa jogar Gungi, inclusive quem não enxerga o tabuleiro, quem joga só pelo teclado e quem precisa de mais tempo para pensar. Esta declaração diz até onde o site chega nisso, como isso é verificado e o que ainda falta.

## Situação de conformidade

A meta são as [Diretrizes de Acessibilidade para Conteúdo Web](wcag) (WCAG) 2.2, nível AA. O ligungi está **totalmente conforme**: todas as páginas do site atendem a todos os critérios de sucesso dos níveis A e AA. A avaliação é nossa, feita em 7 de dezembro de 2026 seguindo o método de avaliação do W3C, e está descrita num [relatório de conformidade](conformance); o site não passou por auditoria de uma organização externa.

## O que ajuda

- **Modo para leitores de tela**, em [Configurações](/settings) ou no topo da página de entrar: cada lance é anunciado em palavras, um campo aceita lances digitados e perguntas sobre a posição, as mãos, uma casa ou os relógios, e o tabuleiro pode ser percorrido pelas setas. Funciona nas partidas, na TV, na análise, nos estudos, no editor, nas lições, nos puzzles (inclusive no Puzzle Racer), na prática e no treino de coordenadas.
- **Digitar lances**: um campo embaixo do tabuleiro aceita lances escritos como texto, também fora do modo para leitores de tela.
- **Lances falados**: a voz do navegador pode ler cada lance, nas suas partidas, contra o computador, assistindo ou treinando.
- **O teclado**: todo controle é um botão, link ou campo de formulário de verdade, com nome; as setas passam pelos lances de uma partida.
- **A aparência**: temas claro e escuro, cores próprias para o tabuleiro e as peças, com um aviso quando ficam difíceis de distinguir, coordenadas ligadas ou desligadas, peças em kanji, letras ou desenhos, e indicadores de movimento em volta de cada peça.
- **Menos movimento**: a animação das peças pode ser desligada em Configurações, e alguns efeitos em movimento param quando o seu aparelho pede menos movimento. A partida ao vivo da página inicial pode ser pausada, e o modo zen (Z) deixa só o tabuleiro e os relógios.
- **Tempo**: dá para jogar sem relógio ou por correspondência, com dias para cada lance, e os puzzles e as lições não têm limite de tempo.
- **Idiomas**: o site está em inglês, português e espanhol, e cada página informa o seu idioma, com os kanji das peças marcados como japonês, para que os leitores de tela pronunciem certo.

## Como é verificado

- Uma verificação automática ([axe](axe)) roda em todas as telas nos testes do site, com o modo para leitores de tela ligado e desligado, e toda mudança precisa passar nela antes de entrar. Ela também confere que cada tela tem um título principal.
- Cada tela com tabuleiro foi testada num navegador com o teclado e o modo para leitores de tela: o foco, o tabuleiro escondido dos leitores de tela, os anúncios, os lances e comandos digitados.
- Todas as páginas também foram conferidas num navegador de verdade, com e sem conta, nos dois temas, em tamanho de computador e na largura de um celular pequeno: o axe com contraste das cores e tamanho dos alvos, depois o foco do teclado pela página inteira, espaçamento de texto maior, as bordas dos campos de formulário e nenhuma rolagem para os lados.

## Limitações conhecidas

- O modo para leitores de tela ainda não foi testado por um jogador que usa leitor de tela no dia a dia (VoiceOver ou NVDA). Até lá, pode haver problemas que não percebemos.
- Nas partidas ao vivo, no Puzzle Storm e no Puzzle Racer o relógio faz parte do jogo, então o tempo não pode ser estendido. Partidas sem relógio, partidas por correspondência, puzzles e lições não têm limite de tempo.
- O tabuleiro em si é um desenho: os leitores de tela pulam ele e leem a versão em texto ao lado.
- Algumas partes são de outros serviços e seguem a acessibilidade deles: a Activity do ligungi dentro do Discord e as páginas para as quais apontamos, como o GitHub e o Ko-fi.

## Compatibilidade

O ligungi funciona nas versões atuais dos principais navegadores, em computadores e celulares, e precisa de JavaScript. Ele é feito com HTML, WAI-ARIA, CSS e JavaScript. O modo para leitores de tela foi pensado para o VoiceOver (macOS e iOS) e o NVDA (Windows).

## Contato

Se algo no ligungi atrapalhar você, conte para nós, dizendo a página e o que aconteceu: escreva para {email}, fale com a gente no [Discord](discord) ou abra uma [issue no GitHub](issues). Lemos cada relato, e as barreiras que impedem alguém de jogar vêm primeiro.
