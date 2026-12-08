ligungi wants everyone to be able to play Gungi, including people who cannot see the board, who play with the keyboard only or who need more time to think. This statement says how far the site gets there, how that is checked, and what is still missing.

## Conformance status

The target is the [Web Content Accessibility Guidelines](wcag) (WCAG) 2.2, level AA. ligungi is **fully conformant**: every page of the site meets every level A and AA success criterion. This is our own assessment, made on December 7, 2026 following the W3C's evaluation method, and written up in a [conformance report](conformance); the site has not been audited by an outside organization.

## What helps

- **Screen reader mode**, in [Settings](/settings) or at the top of the sign in page: every move is announced in words, a field takes typed moves and questions about the position, the hands, a square or the clocks, and the board can be moved through with the arrow keys. It works in games, on TV, on the analysis board, in studies, in the editor, in lessons, puzzles (Puzzle Racer included), practice and the coordinate trainer.
- **Typed moves**: a field under the board takes moves written as text, outside the screen reader mode too.
- **Spoken moves**: the browser's voice can read each move, in your games, against the computer, when watching or in training.
- **The keyboard**: every control is a real button, link or form field with a name; the arrow keys step through the moves of a game.
- **How it looks**: light and dark themes, board and piece colors of your own with a warning when they are hard to tell apart, coordinates on or off, pieces as kanji, letters or drawings, and movement indicators around each piece.
- **Less movement**: piece animation can be turned off in Settings, and some moving effects stop when your device asks for reduced motion. The live game on the home page can be paused, and the zen mode (Z) leaves only the board and the clocks.
- **Time**: games can be played without a clock or by correspondence, with days for each move, and the puzzles and lessons have no time limit.
- **Languages**: the site is in English, Portuguese and Spanish, and each page says which language it is in, with the kanji of the pieces marked as Japanese, so screen readers pronounce them right.

## How it is checked

- An automated check ([axe](axe)) runs on every screen in the site's tests, with the screen reader mode on and off, and every change must pass it before it goes in. It also checks that each screen has a main heading.
- Every screen with a board was tried in a browser with the keyboard and the screen reader mode: the focus, the board hidden from screen readers, the announcements, typed moves and commands.
- Every page was also checked in a real browser, signed in and out, in both themes, at desktop size and at the width of a small phone: axe with color contrast and target size, then the keyboard focus through the whole page, wider text spacing, the boundaries of form fields and no sideways scrolling.

## Known limitations

- The screen reader mode has not yet been tried by a player who uses a screen reader every day (VoiceOver or NVDA). Until then, there may be problems we have not noticed.
- In live games, Puzzle Storm and Puzzle Racer the clock is part of the game, so its time cannot be extended. Games without a clock, correspondence games, puzzles and lessons have no time limit.
- The board itself is a drawing: screen readers skip it and read the text version beside it instead.
- Some parts belong to other services and follow their own accessibility: the ligungi Activity inside Discord, and the pages we link to, such as GitHub and Ko-fi.

## Compatibility

ligungi works in the current versions of the main browsers, on computers and phones, and needs JavaScript. It is built with HTML, WAI-ARIA, CSS and JavaScript. The screen reader mode is designed for VoiceOver (macOS and iOS) and NVDA (Windows).

## Feedback

If something on ligungi gets in your way, please tell us, with the page and what happened: write to {email}, talk to us on [Discord](discord), or open a [GitHub issue](issues). We read every report, and barriers that keep someone from playing come first.
