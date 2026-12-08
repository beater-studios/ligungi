ligungi quiere que todo el mundo pueda jugar Gungi, también quien no ve el tablero, quien juega solo con el teclado y quien necesita más tiempo para pensar. Esta declaración dice hasta dónde llega el sitio en eso, cómo se comprueba y qué falta todavía.

## Estado de conformidad

La meta son las [Pautas de Accesibilidad para el Contenido Web](wcag) (WCAG) 2.2, nivel AA. ligungi es **totalmente conforme**: todas las páginas del sitio cumplen todos los criterios de conformidad de los niveles A y AA. La evaluación es nuestra, hecha el 7 de diciembre de 2026 siguiendo el método de evaluación del W3C, y está descrita en un [informe de conformidad](conformance); el sitio no ha pasado por una auditoría de una organización externa.

## Qué ayuda

- **Modo para lectores de pantalla**, en [Configuración](/settings) o arriba en la página de iniciar sesión: cada jugada se anuncia con palabras, un campo acepta jugadas escritas y preguntas sobre la posición, las manos, una casilla o los relojes, y el tablero se puede recorrer con las flechas. Funciona en las partidas, en la TV, en el análisis, en los estudios, en el editor, en las lecciones, en los puzzles (también en Puzzle Racer), en la práctica y en el entrenamiento de coordenadas.
- **Escribir jugadas**: un campo debajo del tablero acepta jugadas escritas como texto, también fuera del modo para lectores de pantalla.
- **Jugadas habladas**: la voz del navegador puede leer cada jugada, en tus partidas, contra la computadora, mirando o entrenando.
- **El teclado**: cada control es un botón, enlace o campo de formulario de verdad, con nombre; las flechas recorren las jugadas de una partida.
- **La apariencia**: temas claro y oscuro, colores propios para el tablero y las piezas, con un aviso cuando cuesta distinguirlos, coordenadas activadas o desactivadas, piezas en kanji, letras o dibujos, e indicadores de movimiento alrededor de cada pieza.
- **Menos movimiento**: la animación de las piezas se puede desactivar en Configuración, y algunos efectos en movimiento se detienen cuando tu dispositivo pide menos movimiento. La partida en vivo de la página de inicio se puede pausar, y el modo zen (Z) deja solo el tablero y los relojes.
- **Tiempo**: se puede jugar sin reloj o por correspondencia, con días para cada jugada, y los puzzles y las lecciones no tienen límite de tiempo.
- **Idiomas**: el sitio está en inglés, portugués y español, y cada página indica su idioma, con los kanji de las piezas marcados como japonés, para que los lectores de pantalla los pronuncien bien.

## Cómo se comprueba

- Una comprobación automática ([axe](axe)) se ejecuta en todas las pantallas en las pruebas del sitio, con el modo para lectores de pantalla activado y desactivado, y cada cambio tiene que pasarla antes de entrar. También comprueba que cada pantalla tenga un título principal.
- Cada pantalla con tablero se probó en un navegador con el teclado y el modo para lectores de pantalla: el foco, el tablero oculto para los lectores de pantalla, los anuncios, las jugadas y los comandos escritos.
- Todas las páginas también se revisaron en un navegador de verdad, con y sin cuenta, en los dos temas, en tamaño de computadora y en el ancho de un teléfono pequeño: axe con el contraste de los colores y el tamaño de los objetivos, después el foco del teclado por toda la página, un espaciado de texto mayor, los bordes de los campos de formulario y ningún desplazamiento hacia los lados.

## Limitaciones conocidas

- El modo para lectores de pantalla todavía no lo ha probado un jugador que use un lector de pantalla a diario (VoiceOver o NVDA). Hasta entonces, puede haber problemas que no hemos notado.
- En las partidas en vivo, en Puzzle Storm y en Puzzle Racer el reloj es parte del juego, así que su tiempo no se puede ampliar. Las partidas sin reloj, las partidas por correspondencia, los puzzles y las lecciones no tienen límite de tiempo.
- El tablero en sí es un dibujo: los lectores de pantalla lo saltan y leen la versión en texto que está al lado.
- Algunas partes son de otros servicios y siguen su propia accesibilidad: la Activity de ligungi dentro de Discord y las páginas a las que enlazamos, como GitHub y Ko-fi.

## Compatibilidad

ligungi funciona en las versiones actuales de los principales navegadores, en computadoras y teléfonos, y necesita JavaScript. Está hecho con HTML, WAI-ARIA, CSS y JavaScript. El modo para lectores de pantalla está pensado para VoiceOver (macOS e iOS) y NVDA (Windows).

## Contacto

Si algo en ligungi te lo pone difícil, cuéntanos, con la página y lo que pasó: escribe a {email}, habla con nosotros en [Discord](discord) o abre un [issue en GitHub](issues). Leemos cada aviso, y las barreras que impiden jugar a alguien van primero.
