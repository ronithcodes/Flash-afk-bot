# Minecraft 24/7 AFK Bot (v3.3, Railway edition)

Auto-reconnect, anti-AFK, circle walk, look around, jumping, combat, auto-eat and a web dashboard,
with no promotion text, owner commands, optional AI control and better reliability.

## Setup on Railway (step by step)
1. **GitHub:** create a new repository and upload everything from this folder (not `node_modules`).
2. **Railway:** railway.com -> New Project -> Deploy from GitHub repo -> pick the repository.
3. **Variables:** open the service -> Variables -> add:
   - `SERVER_IP` = your Aternos address, e.g. `myserver.aternos.me`
   - `SERVER_PORT` = `25565` (use the port Aternos shows if it is different)
   - `BOT_USERNAME` = a bot name (default `AFK_Bot`), e.g. `Raj_AFK`
   - `OWNERS` = your own Minecraft name (lets you use commands in game)
   - `DASHBOARD_PASSWORD` = a strong password (locks the dashboard)
   - Optional: `AUTH_PASSWORD`, `DISCORD_WEBHOOK`, `ANTHROPIC_API_KEY`
4. **Domain (optional):** Settings -> Networking -> Generate Domain, to open the dashboard in a browser.
5. **Deploy:** Railway builds and starts it by itself (`npm start`). Open Deployments -> View Logs and look for
   `Successfully spawned on server!`.
6. **Aternos:** start your server. If it has a whitelist, run `/whitelist add Raj_AFK` (your bot name).
7. **Old copies:** stop every other copy of the bot (old Railway service, your laptop), or the server kicks them in a loop.

Updating later: change a file on GitHub and commit; Railway redeploys. Changing a variable also redeploys.

## Owner commands
Only names in `OWNERS` (several: `Name1,Name2`) can use them. You can also whisper them: `/msg BotName !follow`.

| Command | What it does |
|---|---|
| `!follow [player]` | follows you (or the named player) |
| `!guard [player]` | same as follow; the combat module attacks mobs near the bot |
| `!come` | walks to you once |
| `!goto x y z` | walks to coordinates (`!goto x z` also works) |
| `!mine <block> [count]` | mines blocks, e.g. `!mine log 10`, `!mine diamond 3` |
| `!inv` / `!pos` | shows inventory / coordinates |
| `!stop` / `!afk` | stops the task and returns to AFK mode |

AFK movement pauses while a command runs and resumes afterwards. `!mine` skips blocks next to lava.
`follow` and `come` need the player to be near enough for the bot to see them.
The dashboard console accepts the same commands (`!mine log 10`) and needs no owner.

## AI control (optional)
Add `ANTHROPIC_API_KEY` in Railway Variables. Then an owner can talk in plain words, starting the message
with the bot name or `bot`:
- `Raj_AFK follow me`
- `bot, get me 10 logs`
- or whisper: `/msg Raj_AFK go to 100 64 200`

The AI can only choose one command from the list above; everything else is ignored. Its chat replies never
start with `/`, so it cannot run server commands. It runs only for owners, at most once every 4 seconds,
and costs a small amount per message. `AI_MODEL` changes the model (default `claude-haiku-5-5`).
Without the key, nothing is sent anywhere.

## Minecraft version (important for 26.2 / 26.3 servers)
The bot libraries (mineflayer, minecraft-protocol) support up to **Minecraft 26.1**. No release supports
26.2 or 26.3 yet. The bot connects as **26.1**, the closest version, and the server's ViaVersion
translates it. If the server still kicks the bot (for example `invalid_player_movement`) or the bot cannot join,
it automatically tries the next version in `settings.json` -> `server` -> `version-fallback`
(`1.21.11`, `1.21.8`, `1.21.4`, `1.20.6`, `1.20.1`). When it stays connected for 60 seconds the log says
`[Version] Stable for 60s on Minecraft X`; set `MC_VERSION=X` in Railway Variables to skip the search next time.
`AUTO_VERSION=false` turns the search off.
Also built in: a movement guard (never sends NaN or absurd coordinates, repairs a broken position),
and slower reconnects after repeated kicks right after joining (no more rejoin every 5 seconds).
`/events` shows the last movement packets the bot sent before a kick, which helps to diagnose problems.
The server needs ViaVersion (or an equal version) so a 26.1 client can join a 26.3 server.

## What's new
- v3.3: Minecraft 26.1 by default with automatic version fallback, movement guard, slower reconnects after quick
  kicks, neutral default bot name (`AFK_Bot`) and password, latest mineflayer.
- v3.2: clean shutdown on redeploy (the old copy leaves the server before the new one joins), AI control.
- v3.1: owner commands, Aternos status check before joining, kick hints and longer waits for
  duplicate-login / whitelist / ban kicks, Discord offline alert, `/events` page.
- v3.0: no promo, shuffled chat texts, Railway Variables, dashboard password, watchdog, `/stop` fix,
  greeting-spam fix, `!tp` limited to `tp-owners`.

## Railway Variables
| Variable | Example | What it does |
|---|---|---|
| `SERVER_IP` / `SERVER_PORT` | `myserver.aternos.me` / `25565` | server address |
| `MC_VERSION` | `26.1` | first Minecraft version to try |
| `AUTO_VERSION` | `false` | turn off the automatic version fallback |
| `BOT_USERNAME` | `Raj_AFK` | bot name (3-16 letters, numbers, `_`) |
| `AUTH_PASSWORD` | `MyPass123` | password for `/register` and `/login` |
| `OWNERS` | `YourName` | who may use commands |
| `CHAT_MESSAGES` | `Hi|Nice day|Building` | chat texts separated by `|` |
| `DASHBOARD_PASSWORD` | `something-strong` | locks dashboard, `/start`, `/stop`, `/command`, `/events` |
| `DISCORD_WEBHOOK` | webhook URL | connect / disconnect / offline alerts |
| `STATUS_CHECK` | `true` / `false` | server status check (default: on for aternos.me addresses) |
| `ANTHROPIC_API_KEY` | `sk-ant-...` | turns on AI control |

## If the bot goes offline
1. Open `/events` (or Railway -> View Logs) and read the last `kick` / `disconnect` reason.
2. Same name running somewhere else? Stop it or change `BOT_USERNAME`.
3. Whitelist on? `/whitelist add <bot name>`.
4. Aternos server stopped? The bot waits and joins when it is online; it cannot start the server.
5. A Railway healthcheck path, if set, must be `/ping` (not `/`) when `DASHBOARD_PASSWORD` is set.

## Local run
```
npm install
npm start
```
