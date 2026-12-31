# Faith & Credit

A single-player town-building strategy game about municipal bonds. Run a town on borrowed money, build what people ask for, pay the bondholders every six months, and stay above 50% approval for as many elections as you can.

**Play it in your browser: https://cupojoseph.github.io/faith-and-credit/**

## How to run it

The game is plain HTML, CSS and JavaScript. It has no build step, no dependencies and no server.

**Quickest:** download or clone this repository and open `index.html` in any modern browser.

```bash
git clone https://github.com/cupOJoseph/faith-and-credit.git
cd faith-and-credit
open index.html        # macOS; on Windows or Linux, double-click the file
```

**With a local server** (optional, if you prefer a `localhost` address):

```bash
python3 -m http.server 8000
```

Then visit http://localhost:8000.

Your run, best scores and sound setting are saved in the browser's local storage, so you can close the tab and pick up where you left off.

## How to play

1. **Pick a place.** Anytown gives you a fresh made-up map every run. You can also play rough sketches of Falls Church, Hoboken, Evanston, San Francisco and New York City, each with its own quirk.
2. **Pick a difficulty.**
   - **Easy:** calm dice and steady rates. The state covers one missed payment.
   - **Medium:** swinging rates, a recession, and forecasts that flatter.
   - **Hard:** wild dice, impatient voters, and one missed payment ends the run.
3. **Build one project a round, or none.** Choose from the project cards on offer (schools, parks, stadiums, a giant ball of twine) and place it on the map.
4. **Pay cash or issue bonds.** Debt casts a striped shadow from the building: one stripe for each year left on the bond, five years to a tile.
5. **End the season.** Taxes and income dice come in; services and bond payments go out. The map flips between a summer day and a snowy winter night.
6. **Face the voters.** Every fourth round is an election, and voters expect more each term. Win and the town annexes more land.

Homes arrive on their own when the town is run well. A home with neighbours on five or more of the eight tiles around it can grow upward into apartments, one floor at a time; every floor is another household that pays tax and needs services. Each floor is harder to get than the last and needs more neighbours that are nearly as tall, so a town grows up from the middle. A transit stop nearby helps a little.

New to the game? The main menu offers a tutorial: a guided first term that walks through the screen, building, bonds and your first election.

A run has no final round. It ends when the town defaults or you are voted out, and your score is how long you lasted.

## Controls

| Action | Mouse or touch | Keyboard |
| --- | --- | --- |
| Pick a project card | Click the card | `1` `2` `3` |
| Confirm the main action | Click the button | `Enter` |
| Back out of financing or placing | | `Esc` |
| Turn a building before placing it | | `R` |
| Turn the map | `Q` and `E` buttons | `Q` `E` |
| Zoom | Mouse wheel or pinch | `+` `-` |
| Move the map | Drag | |

Hover almost anything in the game for an explanation of what it means.

## Project layout

| File | What it holds |
| --- | --- |
| `index.html` | The page shell |
| `data.js` | Game data: buildings, cities, difficulties, events |
| `engine.js` | The rules engine. No DOM; state is plain JSON |
| `render.js` | The isometric pixel-art map renderer |
| `ui.js` | The interface: HUD, bond rail, project tray, input, saving |
| `style.css` | Styles |
| `fonts.css` | Fonts, inlined so the game works offline |

## License

The game's code is released under the [MIT License](LICENSE).

The fonts inlined in `fonts.css` are licensed separately under the [SIL Open Font License 1.1](https://openfontlicense.org):

- [Jersey 15](https://fonts.google.com/specimen/Jersey+15), Copyright 2023 The Soft Type Project Authors
- [Figtree](https://fonts.google.com/specimen/Figtree), Copyright 2022 The Figtree Project Authors
