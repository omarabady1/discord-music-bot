import { SlashCommandBuilder } from 'discord.js';
import { resolveMix } from '../music/youtube.js';
import { getLatestPlayed } from '../music/youtubeMusic.js';
import { queueResolved } from './shared.js';

export const data = new SlashCommandBuilder()
  .setName('fromytm')
  .setDescription(
    "Queue the song playing on the bot owner's YouTube Music, plus its radio mix",
  );

export async function execute(interaction, { players }) {
  await queueResolved(interaction, {
    players,
    resolve: async () => resolveMix((await getLatestPlayed()).videoId),
  });
}
