# WCAG 2.2 AA conformance report

An evaluation of ligungi.org against the Web Content Accessibility Guidelines (WCAG) 2.2, level AA, following the W3C's [WCAG-EM](https://www.w3.org/TR/WCAG-EM/) methodology. It backs the accessibility statement at `/accessibility` (`apps/web/src/i18n/content/<lang>/accessibility.md`); the screen map and the checklist for new screens are in [accessibility.md](accessibility.md).

- **Date:** 2026-12-07
- **Version evaluated:** the `main` branch after 0.15.4, with the fixes listed under [Changes made during the evaluation](#changes-made-during-the-evaluation)
- **Evaluated by:** the project, not an outside organization

## Scope

- **Website:** every page of ligungi.org served by this repository, signed out and signed in, in English. The Portuguese and Spanish pages share the same markup and styles.
- **Conformance target:** WCAG 2.2, levels A and AA.
- **Accessibility support baseline:** current Chromium (desktop and phone emulation), with the screen reader mode designed for VoiceOver (macOS and iOS) and NVDA (Windows).
- **Out of scope:** third-party content: the ligungi Activity inside Discord, and the sites the pages link to (GitHub, Ko-fi, Discord, Twitch).

## Sample

The routes of `apps/web/src/routes.tsx`, each in the dark and the light theme, at 1280 by 800 CSS pixels and at 320 CSS pixels wide:

- **Public:** `/`, `/learn`, `/lessons`, a lesson exercise, `/practice`, `/computer`, `/analysis`, `/editor`, `/coordinates`, `/puzzles`, `/puzzles/daily`, `/streak`, `/storm`, `/racer`, `/explorer`, `/games`, `/study` and a study, `/tv` and a channel, `/players`, `/ranking` and a mode's leaderboard, `/problems`, `/settings`, `/login`, `/signup`, the information pages (`/about`, `/faq`, `/contact`, `/sites`, `/terms`, `/privacy`, `/accessibility`), `/arena`, an Arena, `/arena/season` and a season, a finished game, a player's profile, and a page that does not exist.
- **Signed in:** the home page, `/settings`, `/account` and its privacy, security and data pages, `/friends`, `/puzzles/dashboard`, the player's profile and insights, a game in progress, a challenge.
- **Processes:** creating an account, signing in, seeking and joining a game, creating a challenge.

## Method

1. **Automated, in a real browser:** axe-core 4.14 with the WCAG 2.0, 2.1 and 2.2 A and AA rules, color contrast and target size included, run in headless Chromium through the DevTools protocol on every page of the sample, in both themes and both widths (208 combinations).
2. **Scripted checks** for what axe does not cover, on every page in both themes (and for dialogs, the create game dialog opened from the keyboard):
   - **Reflow (1.4.10):** no horizontal scrolling at 320 CSS pixels.
   - **Focus visible (2.4.7) and not obscured (2.4.11):** the page is walked with Tab; each stop must change its look when focused and stay visible under the sticky header.
   - **Text spacing (1.4.12):** the WCAG spacing (line height 1.5, paragraph spacing 2em, letter spacing 0.12em, word spacing 0.16em) must not cut off text that was whole before.
   - **Non-text contrast (1.4.11):** the boundary of each text field and select, and the track of each switch, against the box behind it.
   - **Input purpose (1.3.5):** `autocomplete` on the personal fields.
3. **Code review** of the criteria that need judgement: keyboard shortcuts, content on hover, page titles, timing, errors, authentication.
4. **The automated check in the tests** (`apps/web/test/a11y.test.tsx`, axe in jsdom) on every screen with the screen reader mode on and off, which every change must pass.

## Results

| Criterion | Level | Result | Notes |
|---|---|---|---|
| 1.1.1 Non-text Content | A | Supports | The board is a drawing hidden from screen readers, with a text version beside it in the screen reader mode; mini boards are decoration next to text that says the same. |
| 1.2.1 to 1.2.5 Time-based media | A, AA | Not applicable | No audio or video content; sounds are short effects. |
| 1.3.1 Info and Relationships | A | Supports | Landmarks, one `h1` per screen, tables with captions, form labels; checked by axe in the tests and in the browser. |
| 1.3.2 Meaningful Sequence | A | Supports | |
| 1.3.3 Sensory Characteristics | A | Supports | |
| 1.3.4 Orientation | AA | Supports | The manifest sets `"orientation": "any"`. |
| 1.3.5 Identify Input Purpose | AA | Supports | `username`, `current-password`, `new-password`, `bday`. |
| 1.4.1 Use of Color | A | Supports | Links inside sentences are underlined; results carry words and signs, not only colors. |
| 1.4.2 Audio Control | A | Supports | No sound plays on its own for more than 3 seconds; sounds can be turned off in Settings. |
| 1.4.3 Contrast (Minimum) | AA | Supports | Fixed during the evaluation, see below. |
| 1.4.4 Resize Text | AA | Supports | Page zoom to 200% and beyond keeps everything usable (covered by the 320 pixel check). |
| 1.4.5 Images of Text | AA | Supports | Pieces are drawn as text glyphs or pictures chosen in Settings; the logo is exempt. |
| 1.4.10 Reflow | AA | Supports | No page scrolls sideways at 320 pixels; the board scales to the width. |
| 1.4.11 Non-text Contrast | AA | Supports | Fixed during the evaluation, see below. |
| 1.4.12 Text Spacing | AA | Supports | Fixed during the evaluation, see below. |
| 1.4.13 Content on Hover or Focus | AA | Supports | The header menus close with Escape (fixed during the evaluation); tooltips are the browser's own `title`. |
| 2.1.1 Keyboard | A | Supports | Every control is a real button, link or field; moves can be typed; the header menus' pages are also reachable from each menu's main link and the footer. |
| 2.1.2 No Keyboard Trap | A | Supports | Dialogs close with Escape and their close button, and give the focus back to what opened them. |
| 2.1.4 Character Key Shortcuts | A | Supports | Z (zen mode) can be turned off in Settings (added during the evaluation); typing anywhere goes to the move field only when Type moves is on; other one-key commands work only inside the screen reader mode's field. |
| 2.2.1 Timing Adjustable | A | Supports | Game clocks, Puzzle Storm and Puzzle Racer are real-time events (exception); every mode can be played without a clock or by correspondence. |
| 2.2.2 Pause, Stop, Hide | A | Supports | The live game on the home page can be paused. Lists that change as the server reports it (open games, standings, the bell) update only on events, and their up-to-date state is essential to joining a game or following a tournament. |
| 2.3.1 Three Flashes or Below Threshold | A | Supports | No flashing content. |
| 2.4.1 Bypass Blocks | A | Supports | `header`, `nav` and `main` landmarks and headings (ARIA11, H69). |
| 2.4.2 Page Titled | A | Supports | Every route has a title that says what it is (pages kept out of search results got their own during the evaluation). |
| 2.4.3 Focus Order | A | Supports | A dialog takes the focus when it opens and keeps Tab inside it while it is open (fixed during the evaluation). |
| 2.4.4 Link Purpose (In Context) | A | Supports | |
| 2.4.5 Multiple Ways | AA | Supports | Header menus, footer, player search, game search. |
| 2.4.6 Headings and Labels | AA | Supports | |
| 2.4.7 Focus Visible | AA | Supports | Every Tab stop in the sample changes its look when focused. |
| 2.4.11 Focus Not Obscured (Minimum) | AA | Supports | No Tab stop in the sample ends up hidden under the sticky header. |
| 2.5.1 Pointer Gestures | A | Supports | No multipoint or path gestures. |
| 2.5.2 Pointer Cancellation | A | Supports | Moves complete on release; a dragged piece dropped outside the board goes back. |
| 2.5.3 Label in Name | A | Supports | Fixed during the evaluation (the daily puzzle board on the home page). |
| 2.5.4 Motion Actuation | A | Not applicable | |
| 2.5.7 Dragging Movements | AA | Supports | Every move can be made by clicking the piece and then the square. |
| 2.5.8 Target Size (Minimum) | AA | Supports | Fixed during the evaluation, see below. |
| 3.1.1 Language of Page | A | Supports | |
| 3.1.2 Language of Parts | AA | Supports | Kanji are marked `lang="ja"`. |
| 3.2.1 On Focus | A | Supports | |
| 3.2.2 On Input | A | Supports | Settings apply as they are changed, without moving the focus or opening another page. |
| 3.2.3 Consistent Navigation | AA | Supports | |
| 3.2.4 Consistent Identification | AA | Supports | |
| 3.2.6 Consistent Help | A | Supports | Contact and Discord links in the same place of the footer on every page. |
| 3.3.1 Error Identification | A | Supports | Errors are stable codes shown as text next to the form. |
| 3.3.2 Labels or Instructions | A | Supports | |
| 3.3.3 Error Suggestion | AA | Supports | |
| 3.3.4 Error Prevention (Legal, Financial, Data) | AA | Supports | Deleting the account asks for the password; resigning and offering a draw ask for confirmation. |
| 3.3.7 Redundant Entry | A | Supports | |
| 3.3.8 Accessible Authentication (Minimum) | AA | Supports | Password managers and pasting work; the two-factor code can be pasted. |
| 4.1.2 Name, Role, Value | A | Supports | |
| 4.1.3 Status Messages | AA | Supports | Moves, results, connection state and form outcomes are announced through live regions. |

## Changes made during the evaluation

- **Contrast (1.4.3, 1.4.11):** lila's theme colors fell short in places: dim text on the zebra backgrounds, blue, green and red text on dark boxes, white text on the blue and green buttons. Our own styles (`styles/ligungi/base/_contrast.scss`) make the text colors lighter in the dark theme and darker in the light one, and give what shows white text on a color a darker shade of its own. Smaller fixes: the result badges of a profile's games, the founders' badge of the seasons, the legend of the rules page.
- **Use of color (1.4.1):** links inside sentences are underlined.
- **Non-text contrast (1.4.11):** text fields and selects have a boundary at 3:1, as does an unchecked switch; the selected option of a segmented control is marked by a bar in the primary color, not by its background alone.
- **Target size (2.5.8):** the footer links, the puzzle links, the recent players and the checkboxes one under another are at least 24 pixels apart.
- **Text spacing (1.4.12):** player names in a game and piece names on the rules page wrap instead of being cut.
- **Content on hover (1.4.13):** Escape closes the header menus.
- **Dialogs (2.4.3, 2.4.11):** a dialog takes the focus when it opens, keeps Tab inside it, and gives the focus back when it closes; before, Tab went on through the page hidden behind it.
- **Character key shortcuts (2.1.4):** a setting turns off the Z key for the zen mode.
- **Page titles (2.4.2):** settings, account, sign in, sign up, friends, profiles, insights, games, challenges, studies, Arenas, seasons, moderation and the not found page have their own titles.
- **Label in name (2.5.3):** the daily puzzle board on the home page is named by text in the link.

## Open items

- A test with a player who uses a screen reader every day (VoiceOver or NVDA), then the fixes it brings (see the roadmap). Not a WCAG criterion by itself, but the screen reader mode cannot be called proven without it.
- Running axe in a real browser in CI, so the browser checks above repeat on every change. It needs a new development dependency (Playwright or similar), to be agreed first.
