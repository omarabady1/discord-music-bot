# Discord Music Bot

A Discord bot that plays YouTube and YouTube Music songs and playlists in your
voice channel. It has pause/resume, seek, volume, next, previous, queue, and
now-playing controls, both as slash commands and as buttons on the player
message.

The media pipeline uses `yt-dlp` for YouTube extraction and `ffmpeg` for
decoding. Both binaries are downloaded automatically during setup, so you do
not need to install them manually.

## Features

- **Web Remote (`http://127.0.0.1:3000`):** Control the bot from your browser
  with your YouTube Music Home recommendations, Library, Liked Songs, History,
  search, live Up Next drag-and-drop queue, and full infinite Autoplay Radio
  (with YouTube Music's mood/vibe tuner chips).
- `/play` accepts a YouTube song URL, YouTube Music URL, playlist URL, or search
  terms.
- `/search` searches YouTube Music and shows matching songs while you type;
  pick one from the list to play it.
- `/fromytm` picks up the song playing on your YouTube Music account and
  queues it with its radio mix.
- `/playnext` adds a song or playlist to the front of the queue, so it plays
  after the current track instead of at the end.
- `/queue` pages through the upcoming queue, 10 songs at a time.
- `/remove` removes an upcoming song by its queue position.
- Playlists are queued in order (up to 100 tracks per playlist link).
- Buttons: Previous, Pause/Resume, Next, -10s, +10s, Stop, Vol -10%, Vol +10%.
- Slash commands work alongside the buttons.
- Playback starts at 15% volume. Volume can be changed from 0% to 100% with
  `/volume` or the volume buttons.
- Previous restarts the current song when it has been playing for more than 3
  seconds; otherwise it goes back to the previous song.
- Seeking restarts the audio stream at the requested position, so it works for
  songs of any length.
- The bot leaves the voice channel after 5 minutes of inactivity (configurable).
- Commands are registered automatically in every server the bot joins.

## Requirements

- Node.js 20 or newer.
- A Discord bot application (free).
- Internet access.

Windows, macOS, and Linux are supported.

## 1. Install the project

Open a terminal in this folder and run:

```bash
npm install
npm run setup
```

`npm run setup` downloads `yt-dlp` if needed and installs the bundled `ffmpeg`
build. It is safe to run more than once.

Optionally verify that extraction and decoding work end to end:

```bash
npm run check
```

## 2. Create the Discord bot

1. Open <https://discord.com/developers/applications> and click **New
   Application**. Give it any name.
2. Open the **Bot** tab and click **Reset Token**, then **Copy**. This token is
   the password for your bot. Do not share it or commit it.
3. You do not need to enable any privileged intents.
4. Open **OAuth2 > URL Generator** and select:
   - Scopes: `bot` and `applications.commands`
   - Bot permissions: **View Channels**, **Send Messages**, **Embed Links**,
     **Connect**, **Speak**
5. Open the generated URL, choose your server, and authorize the bot.

You can also use this URL after replacing `YOUR_CLIENT_ID` with the Application
ID from the **General Information** tab:

```text
https://discord.com/oauth2/authorize?client_id=YOUR_CLIENT_ID&permissions=3165184&scope=bot%20applications.commands
```

## 3. Configure the token

Copy the example environment file:

```powershell
# Windows PowerShell
Copy-Item .env.example .env
```

```bash
# macOS / Linux
cp .env.example .env
```

Open `.env` and paste the token:

```env
DISCORD_TOKEN=your-bot-token-here
```

Settings:

| Variable | Purpose |
| --- | --- |
| `YOUTUBE_MUSIC_API_KEY` | Public API key used by the YouTube Music web player. Required for `/search` suggestions. |
| `YTDLP_COOKIES_FILE` | Path to a cookies file for age-restricted or bot-checked videos. |
| `YTMUSIC_COOKIES_FILE` | Path to a cookies file from your YouTube Music account (defaults to `./cookies.txt` if present). Powers personalized Home, Library, Radio, Like, and `/fromytm`. |
| `WEB_PORT` | Port for the built-in Web Remote. Default `3000`; `0` disables it. |
| `WEB_HOST` | Bind address for the Web Remote. Default `127.0.0.1`; set `0.0.0.0` for LAN/remote access. |
| `WEB_PASSWORD` | Optional password to protect the Web Remote (recommended when binding to `0.0.0.0`). |
| `IDLE_DISCONNECT_MINUTES` | Minutes before leaving an idle voice channel. Default `5`; `0` disables. |
| `YTDLP_PATH` | Override the `yt-dlp` binary path. |
| `FFMPEG_PATH` | Override the `ffmpeg` binary path. |

## 4. Start the bot

```bash
npm start
```

Keep this terminal open while you use the bot. Slash commands appear
immediately in every server the bot is in. The console prints an invite link if
the bot has not joined a server yet.

### Windows desktop shortcuts

On Windows you can run the bot in the background without a terminal window. Run
this once from the project folder:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\create-shortcuts.ps1
```

It adds two shortcuts to your Desktop:

- **Discord Music Bot** starts the bot in the background and opens the web remote in your browser (or opens the web remote directly if the bot is already running).
- **Stop Discord Music Bot** stops it again.

The start shortcut writes the console output to `logs\bot.log` and errors to
`logs\bot.err.log`. Check those files if the bot does not come online. Run the
command again if you move the project folder.

## Usage

Join a voice channel, then run:

| Command | What it does |
| --- | --- |
| `/play query:<song, URL, or playlist>` | Joins your voice channel and starts playing. |
| `/search query:<song or artist>` | Searches YouTube Music with live suggestions; the selected song plays like `/play`. |
| `/fromytm` | Queues the song you are playing on YouTube Music, followed by its radio mix (the "up next" YouTube generates for it). |
| `/playnext query:<song, URL, or playlist>` | Adds it to the front of the queue, after the current song. |
| `/pause` / `/resume` | Pauses or resumes the current song. |
| `/next` | Skips to the next song. |
| `/previous` | Restarts the current song or plays the previous one. |
| `/seek time:<90, 1:30, or 1:02:03>` | Jumps to a position in the current song. |
| `/volume level:<0-100>` | Sets the volume. Omit `level` to see the current volume. |
| `/queue page:<number>` | Shows the queue, 10 upcoming songs per page. |
| `/remove position:<number>` | Removes an upcoming song by its queue number. Requires you to be in the bot's voice channel. |
| `/nowplaying` | Shows details about the current song. |
| `/stop` | Stops playback, clears the queue, and leaves the voice channel. |

The player message that appears in the text channel also has buttons for all
playback controls and volume. You must be in the same voice channel as the bot
to use them. The volume is shown in the player message footer.

Search examples:

```text
/play query:daft punk instant crush
/search query:daft punk instant crush
/playnext query:daft punk instant crush
/play query:https://www.youtube.com/watch?v=5NV6Rdv1a3I
/play query:https://music.youtube.com/watch?v=5NV6Rdv1a3I
/play query:https://www.youtube.com/playlist?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI
```

## Age-restricted or blocked videos

YouTube sometimes requires a signed-in session. If you see **"YouTube wants a
signed-in session"** or **"Sign in to confirm you're not a bot"**, add cookies:

1. Log into YouTube in your browser.
2. Install a cookies export extension such as **Get cookies.txt LOCALLY**.
3. Export cookies for `youtube.com` and save the file as `cookies.txt` in a
   private location. Do not commit it to Git.
4. Add the absolute path to `.env`:

   ```env
   YTDLP_COOKIES_FILE=C:\path\to\cookies.txt
   ```

5. Restart the bot.

The cookies give the bot access to your YouTube account. Use a throwaway
account if you are not comfortable with that.

### YouTube Music Web Remote & `/fromytm`

When the bot starts, the Web Remote opens at `http://127.0.0.1:3000` (configurable via `WEB_PORT` and `WEB_HOST`). Connect your YouTube Music account by exporting `cookies.txt` while signed in at `music.youtube.com` and placing it in the project root (or setting `YTMUSIC_COOKIES_FILE` in `.env`):

- Browse your personalized **Home** shelves, **Library** playlists, **Liked songs**, **History**, and **Search**.
- Clicking any song plays it in Discord immediately and loads your account's personalized YouTube Music **Autoplay radio** queue—with infinite continuation refills and live tuner chips (*All*, *Familiar*, *Discover*, *Deep cuts*, etc.).
- The next queued track's audio stream is pre-fetched in the background while the current track plays for near-instant transitions.
- `/fromytm` also uses the same cookies to read the most recent song in your YouTube Music history and queue its radio mix.

## Troubleshooting

**Slash commands do not appear**

- Make sure the bot was invited with the `applications.commands` scope. Re-invite
  it with the URL in step 2 if needed.
- Restart the bot and the Discord client. Guild commands are normally instant.

**The bot joins but there is no audio**

- Check that the bot has **Connect** and **Speak** in that voice channel.
- Check the terminal for `ffmpeg` or `yt-dlp` errors.

**YouTube stops working after a while**

YouTube changes its internals regularly. Update the bundled downloader:

```bash
npm run update-binaries
```

Then restart the bot.

**"Live streams are not supported"**

Live streams cannot be seeked, so they are rejected. Use normal songs or
premieres.

**"Could not join the voice channel"**

The channel may be full, or the bot may lack **Connect**/**Speak** permissions.

**A playlist is only partially added**

Playlist imports are capped at the first 100 playable tracks per link. Paste
the playlist again or play another playlist to add more.

## Running it 24/7 on a free server

The bot must stay running to play music. It only makes outbound connections, so
you do not need to open any ports or firewall rules. Any Debian/Ubuntu machine
works: an Azure for Students VM, an Oracle Cloud "Always Free" VM, a Raspberry
Pi, or an old PC.

### 1. Create the server

Pick one option. The rest of this guide uses `USER` for the server's login name
(`azureuser` on Azure, `ubuntu` on Oracle) and `YOUR_PUBLIC_IP` for its address.

#### Option A: Azure for Students (no card required)

1. Sign up at <https://azure.microsoft.com/free/students/> with your university
   email. You get free credit for 12 months; when it runs out, resources are
   switched off instead of charged. If your email is not accepted, verify
   through the [GitHub Student Developer Pack](https://education.github.com/pack).
2. Go to **Virtual machines > Create > Azure virtual machine**.
3. Image: **Ubuntu Server 24.04 LTS**. Size: **B1s** (1 vCPU, 1 GiB), which is
   covered by the free monthly allowance. Pick any region your subscription
   allows.
4. Authentication type: **SSH public key**. Username: `azureuser`. Download the
   generated private key when prompted.
5. Inbound ports: allow **SSH (22)** only.
6. Create the VM and copy its **Public IP address** from the overview page.

The disk and public IP may not be fully covered by the free allowance; the
student credit easily covers them. Check **Cost Management** after the first
week to confirm.

#### Option B: Oracle Cloud Always Free (card required)

1. Sign up at <https://www.oracle.com/cloud/free/>. A card is required for
   verification; Always Free resources are not charged. Your home region cannot
   be changed later, and free resources only run there.
2. Go to **Compute > Instances > Create instance**.
3. Image: **Ubuntu 24.04**. Shape: **VM.Standard.A1.Flex** (Ampere ARM), 1 OCPU
   and 6 GB memory is plenty. If A1 capacity is unavailable in your region, use
   **VM.Standard.E2.1.Micro** instead.
4. Under **Add SSH keys**, download the generated private key (or paste your own
   public key).
5. Create the instance and copy its **Public IP address**.

#### Connect

From a terminal on your PC:

```bash
ssh -i path/to/private.key USER@YOUR_PUBLIC_IP
```

### 2. Install the bot

On the server:

```bash
sudo apt-get update && sudo apt-get install -y git
git clone https://github.com/omarabady1/discord-music-bot.git
cd discord-music-bot
bash scripts/install-linux.sh
```

If the repository is private, GitHub asks for a username and a
[personal access token](https://github.com/settings/tokens) (with read access to
the repo) instead of your password.

The script installs Node.js 22 if needed, downloads `yt-dlp` and `ffmpeg` for
the server's CPU, and registers a `discord-music-bot` systemd service that
starts on boot, restarts after crashes, and updates `yt-dlp` on every start.

Add your settings, then start it:

```bash
nano .env
sudo systemctl start discord-music-bot
```

Stop the bot on your PC first: two copies with the same token fight over the
same voice connections.

### 3. YouTube bot checks on cloud servers

YouTube often blocks cloud provider IP addresses with **"Sign in to confirm
you're not a bot"**. Test it on the server:

```bash
npm run check
```

If it fails, follow [Age-restricted or blocked videos](#age-restricted-or-blocked-videos)
to export `cookies.txt` (preferably from a throwaway YouTube account), copy it
to the server from your PC, and point `.env` at it:

```bash
scp -i path/to/private.key cookies.txt USER@YOUR_PUBLIC_IP:~/discord-music-bot/
```

```env
YTDLP_COOKIES_FILE=/home/USER/discord-music-bot/cookies.txt
```

Then `sudo systemctl restart discord-music-bot`. Cookies expire eventually;
re-export them if the error comes back.

### Managing the bot

| Task | Command |
| --- | --- |
| Status | `sudo systemctl status discord-music-bot` |
| Live logs | `journalctl -u discord-music-bot -f` |
| Restart (also updates `yt-dlp`) | `sudo systemctl restart discord-music-bot` |
| Stop | `sudo systemctl stop discord-music-bot` |
| Deploy new code | `git pull && bash scripts/install-linux.sh` |

## Project structure

```text
src/
  index.js            Discord client, command registration, interaction routing
  commands/           One file per slash command
  music/
    player.js         Per-guild queue, playback state, controls, messages
    manager.js        Guild player registry
    youtube.js        yt-dlp extraction, search, playlists
    audio.js          ffmpeg PCM stream
  ui/                 Player embeds, buttons, queue view
scripts/
  setup.js            Downloads/verifies yt-dlp and ffmpeg
  check.js            End-to-end extraction and decoding test
  install-linux.sh    Installs the bot as a systemd service on Linux
  create-shortcuts.ps1 Creates the Windows desktop shortcuts
  start-bot.ps1       Starts the bot in the background
  stop-bot.ps1        Stops the background bot
```
