## Is Gungi a real game?

Yes. Gungi began as a fictional game in the HUNTER×HUNTER manga, and in 2022 Universal Music released it as a real board game, with an official rulebook. On ligungi you can play it online for free with those official rules: [play now](/) or [learn how to play](/learn).

## What is Gungi?

A two-player strategy game. It resembles shogi, but pieces can be stacked into towers of up to three, and the height of the tower extends the reach of the piece on top. See [how to play](/learn), where the common questions also compare it with chess, shogi and Go.

## Are these really the official rules?

Yes. We follow the 2022 rulebook and the official Universal Music FAQ. The sources are on the [About](/about) page, and every ambiguous point, with the interpretation we chose, is in the [rules specification](spec). If you learned the game somewhere else, the [common questions](/learn) on the rules page cover the points where sources most often differ.

## Is it free? Do I need an account?

It is free, with no ads. You can play without an account; with one you play rated games, join the leaderboard, follow friends and keep your history on your profile.

## Is there an app?

ligungi works in the browser on any device, and the browser can also install it as an app: on a phone, use Add to Home Screen (or Install app); on a computer, the install icon in the address bar. On Windows it is also in the [Microsoft Store](microsoftStore). The app opens the same site, with your account, settings and games.

## Can I play without internet?

Against the computer, yes. Open [Play against the computer](/computer), the [lessons](/lessons), the [analysis board](/analysis) or the [rules](/learn) once with a connection, or install the site as an app, and your browser keeps all four for when you have none. Komugi plays offline too if you already played against it on that device. Games against other people need a connection.

## Can I play with a screen reader?

Yes. Turn on screen reader mode in Settings or at the top of the sign in page. In games, every move is announced in words, and a field takes typed moves (for example, 6-6 samurai) and questions about the position, the hands, a square or the clocks, and there is a board you can move through with the arrow keys. It works on every screen with a board: games, TV, the analysis board, studies, the editor, lessons, puzzles, practice and the coordinate trainer. The board stays on screen for anyone helping. The [accessibility statement](/accessibility) says what else helps and what is still missing.

## How does the rating work?

We use Glicko-2, with a separate rating for each mode. While a rating is still uncertain it shows a "?" and the player is not on the leaderboard. Casual games do not change ratings.

## What do "3k" and "1d" next to names mean?

They are kyu and dan ranks, as in Go and shogi: one for each 100 points of rating in the mode. Kyu are the student ranks and count down as you improve: everyone starts at 1500, which is 3 kyu (3k), and 1 kyu (1k) is 1700 to 1799. From 1800 come the dan ranks, which count up: 1 dan (1d) is 1800 to 1899, up to 7 dan at 2400 and above. The lowest is 15 kyu, below 400. A provisional rating (with a "?") shows no rank yet. Games and profiles show the full name (3 kyu, 1 dan); lists show the short one, with the full name in its tooltip. On our [Discord server](discord), the rank roles group these ranks, for example "Major General (1-3 kyu)".

## Are there tournaments?

Yes, two every weekend, both in the Advanced mode and rated, with the clocks taking turns: when the Saturday Arena is 10+5 the Sunday Swiss is 15+10, and the next weekend the other way round. The [Weekly Arena](/arena), every Saturday at 18:00 UTC, lasts 3 hours. Join anytime and play as many games as you can: when a game ends, you are paired again with someone near you in the standings. A win is worth 2 points (4 after two wins in a row) and a draw 1, and going berserk before your first move (half your clock) gives one more point for a win. Trophies go on your profile, and each season's champion takes the season trophy. The [Swiss tournament](/swiss), every Sunday at 18:00 UTC, has 4 rounds: join before the start, and every round pairs everyone still in by score, never against the same opponent twice. Reminders and results of both are posted on our [Discord server](discord).

## Can I show my games on a stream?

Yes. In OBS or other streaming software, add a browser source with the address ligungi.org/@/your-name/overlay, with your username. It shows only the board, the hands, the players and the clocks of the game you are playing, over a transparent background, and moves on to each new game by itself. Make the source wide (16:9) to have the players beside the board, or narrow to have them above and below it, and add ?coords=0 to the address to hide the coordinates. It shows what spectators see, never your draft plan.

## Can I stream the weekly Arena?

Yes, anyone may. Add a browser source of 1280 by 720 (or any 16:9 size) with the address ligungi.org/arena/overlay?lang=en. It shows the countdown, the game of the moment with a second one beside it, the standings between games and the podium, each coming by itself. Click the small game (Interact, in OBS) to bring it to the big board, or add &game= and the game's code to the address to keep one on screen. If you comment on the games, set a delay of about 5 minutes in your streaming software, so nobody playing gets help from you.

## Why can I not make a move that puts my Marshal in danger?

By the rulebook, whoever lets their Marshal be captured loses. Instead of allowing the move and waiting for the capture, the site simply does not offer it. If you have no move that keeps your Marshal safe, the game ends in mate, even if it is not under attack at that moment.

## What are the draft and "済み"?

In the Intermediate and Advanced modes, each player builds their own army by placing pieces in their territory, one at a time, starting with the Marshal. "済み" means "done": a player who declares it places no more pieces. By the rulebook, when the second player declares done the draft ends for both. Casual games offer a "free draft" option where each player finishes their own.

## What is FEN?

A line of text that describes a whole position: the towers on the board, the pieces in hand, whose turn it is, the mode and the phase. On the analysis board you can copy and paste positions with it.

## Is ligungi connected to HUNTER×HUNTER or Universal Music?

No. It is a fan project, not officially affiliated.

## Where can I talk with other players?

With your opponent, in the chat of a game between two accounts, for players 18 or older (an account less than 7 days old uses ready-made phrases, and you can turn the chat off on the [Account](/account/privacy) page). With everyone, on our [Discord server](discord), also at discord.ligungi.org: find opponents, share games, talk strategy and ask about the rules. It has channels in English, Portuguese and Spanish.

## I found a bug. How do I report it?

Post it in #feedback on our [Discord server](discord), open an [issue on GitHub](issues) or write to {email}. For security issues, use the [private report](security), never a public issue.

## Can I help?

Yes. The code is open and welcomes contributions: rule corrections backed by a source, translations, code and bug reports. Start at the [repository](repo), or say hello in #development or #translations on our [Discord server](discord).
