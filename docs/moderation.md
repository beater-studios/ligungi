# Moderation

How ligungi is moderated: who moderates, what each action does and where it shows. The terms of use describe it to players (Terms > Conduct).

## Moderators

There is no way to become a moderator from the site. The role is set on the server, with the command that runs next to the app on the same database:

```sh
npm run cli -w @ligungi/server -- moderator add <username>
npm run cli -w @ligungi/server -- moderator remove <username>
npm run cli -w @ligungi/server -- moderator list
```

Set `DATABASE_PATH` as for the server. In the Docker image the command is `node apps/server/src/cli.ts moderator add <username>` inside the app container. Granting and removing the role go to the moderation log as actions by `server`.

Moderators get a Moderation link in the account menu (the `/mod` page), a moderation card on other players' profiles, a button to void games and a moderation box on other players' studies. Moderators cannot act on other moderators, themselves included: only the server command changes them.

## Reports

Any signed-in player can report another from their profile or from a game against them, with a reason (cheating, offensive name or profile, behavior, other) and up to 500 characters. A study is reported from its page, for offensive content or another reason; the report names its author and links the study at the chapter and move the reporter was on, since each drawing belongs to a move. One open report per reporter and player at a time (a report about a study counts apart), and at most 10 reports per hour. Open reports are listed on `/mod`; a moderator closes one with a note on how it was resolved. When `DISCORD_REPORTS_CHANNEL_ID` is set, the bot also posts each new report in that Discord channel, with its links, so the moderators hear of it at once; the player's text is shown as typed, without formatting, mentions or link previews.

When one player of a game reports the other from it, the report brings the chat of that game, up to the moment of the report. It is the only way a moderator reads a chat: a report by a spectator brings none, the Discord message only says there is one, and once the report is closed the chat is gone from it. An open report also keeps the messages past their 30 days, so close it once it is resolved.

### Signs of a crime against a child

A chat that shows signs of abuse, exploitation, grooming or kidnapping of a child is set apart before anything else, the suspension included, by whoever runs the server:

```sh
npm run --silent cli -w @ligungi/server -- chat hold <game> [days]
npm run --silent cli -w @ligungi/server -- chat show|redact|release <game>
npm run --silent cli -w @ligungi/server -- chat list
```

`hold` copies the messages, the two accounts (with their sessions and Discord link) and the reports about the game into a record of its own, kept for 184 days unless told otherwise, and takes the messages out of the game: the players see a closed chat and the report shows none. Deleting an account or the sweep of old messages does not touch the record. It prints the record, which is sensitive, so send the output straight to a program that encrypts it, and never paste it anywhere. `show` prints it again, `redact` removes what the players wrote and keeps the rest, for when the authorities have the report, and `release` deletes it. Nothing on the site says that a chat is held, and the moderation log does not either, since it goes into the player's data download. A page already open keeps showing the messages until it is reloaded.

Moderators: do not close the report, do not copy the chat anywhere, Discord included, and tell the maintainer at once in private. If you suspend the account, give a neutral reason, since the player reads it.

### Fair play signals

Cheating is judged by people, from the game and the report. For a report about a rated game, the report also shows how often the reported player and their opponent left the page (another tab or window) during their own turn in it, as lichess's "blurs". It is a hint, never proof: a second screen, a call or a notification also take the focus away, and an engine on another device leaves no trace. Players never see these counts.

For one person with several accounts, a player's profile shows the moderators the other accounts seen on the same network in the last 30 days, with how many networks they share and when. The server compares a keyed fingerprint of the address, never the address, and the moderators never see either (see [Accounts on the same network](architecture.md#accounts-on-the-same-network)). It is one signal among others: a school, a family, a café or a mobile carrier puts many people on one network, so it only says where to look (the games between those accounts, who they play, when).

Three checks on the site make the easy ways harder, without proving anything either: Komugi's evaluation on the analysis board and the computer from a set-up position (`/computer?fen=`) are off while the player has a game with a clock against another person, rated or casual, and at or near the position of their correspondence games and games without a clock; both rest for everyone during the Arena; and the board ignores presses made by a script on the page rather than by the player (`trustedInput`), such as a browser extension clicking it. Typed moves and the screen reader mode do not use the board, and assistive technology makes trusted presses, so neither is affected.

## Actions

Every action asks for a reason and goes to the moderation log with the moderator, the date and the details.

- **Suspend**, for 1, 3, 7 or 30 days or for good. The account's sessions end and its sockets close, its seeks and open challenges are canceled, and its games in progress are lost by abandonment (or aborted before both players have moved). Signing in is refused with the end of the suspension and the reason. A temporary suspension ends by itself; a permanent one (a ban) also leaves the player out of the leaderboards until a moderator lifts it.
- **Lift a suspension**, at any time.
- **Turn off a player's chat**, for the same lengths, when the problem is only what they write. They keep playing and reading the chat of their games, where they see until when and why, and the bell tells them. It ends by itself, or a moderator turns the chat back on. Like a suspension, it can be contested through the contact page, and the terms promise an answer within 15 days.
- **Rename** an offensive username. The new name replaces the old one everywhere it is stored, game histories included, so the old name does not stay visible.
- **Clear a profile**: deletes the bio and the linked profiles that offend or point to inappropriate content. The country stays. Links can only name a player on a fixed list of sites, so a profile never points to an arbitrary address, but the page there can still be inappropriate.
- **Hide a study** that offends: it leaves the list and opens only for its author, who sees that the moderation hid it, and for the moderators. It can be shown again.
- **Clear the drawings of a chapter**, when the problem is only what was drawn: its arrows and painted squares go, the moves and comments stay, and the author is told.
- **Delete a study**, with all its chapters.
- **Void a game** won by cheating (finished and rated only). Each player's rating change from that game is undone on their current rating: the loser gets the points back and the winner loses those gained. The game stays in the history, marked as voided, and leaves the win, draw and loss counts.

### Holidays

The "Holidays" tab turns the Christmas and New Year look of the site off and on for everyone at once, for a problem found after it starts. Players go on earning their gifts while it is off. It needs no reason and goes to the log. The same tab has the first mate of the year, to look at and confirm.

## Privacy

Reports are deleted together with either account. The moderation log keeps its entries after an account is deleted, as the record of the decisions taken. A player's data download includes the reports they made and the actions taken on their account, without naming the moderator, their own page leave counts in rated games (`pageLeaves`) and the fingerprints of the networks the account was used from in the last 30 days (`networks`). Both go with the account: deleting it removes its fingerprints and the player's counts, and keeps the opponent's. The privacy policy says all this to the players.
