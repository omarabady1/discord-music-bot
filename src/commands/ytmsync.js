import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { getLatestPlayed } from '../music/youtubeMusic.js';
import { truncate } from '../utils/time.js';
import {
  ensureController,
  getPlayer,
  requireBotVoicePermissions,
  requireTextPermissions,
  requireVoiceChannel,
} from './shared.js';

export const data = new SlashCommandBuilder()
  .setName('ytmsync')
  .setDescription("Follow the bot owner's YouTube Music playback live")
  .addSubcommand((sub) =>
    sub
      .setName('on')
      .setDescription(
        'Play what is playing on YouTube Music and switch when it changes',
      ),
  )
  .addSubcommand((sub) =>
    sub.setName('off').setDescription('Stop following YouTube Music'),
  );

async function turnOn(interaction, players) {
  const voiceChannel = requireVoiceChannel(interaction);
  requireBotVoicePermissions(interaction, voiceChannel);
  requireTextPermissions(interaction);

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const latest = await getLatestPlayed();
  const player = await players.getOrCreate(interaction, voiceChannel);
  player.followYouTubeMusic(latest, { requestedBy: interaction.user });

  await interaction.editReply({
    content:
      `🔗 Following YouTube Music, starting with **${truncate(latest.title, 80)}**. ` +
      'Song changes there show up here within about 10 seconds. ' +
      'Stop with `/ytmsync off`.',
  });
}

async function turnOff(interaction, players) {
  const player = getPlayer(interaction, players);
  ensureController(interaction, player);

  const stopped = player.stopFollowing();
  await interaction.reply({
    content: stopped
      ? '⏹️ Stopped following YouTube Music. The current song keeps playing.'
      : "I'm not following YouTube Music right now.",
    flags: MessageFlags.Ephemeral,
  });
}

export async function execute(interaction, { players }) {
  if (interaction.options.getSubcommand() === 'on') {
    await turnOn(interaction, players);
  } else {
    await turnOff(interaction, players);
  }
}
