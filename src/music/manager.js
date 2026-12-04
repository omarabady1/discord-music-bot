import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { UserFacingError } from '../errors.js';
import { GuildPlayer } from './player.js';

export class PlayerManager {
  #players = new Map();
  #listeners = new Set();

  constructor(client) {
    this.client = client;
  }

  subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #notify(event) {
    for (const listener of this.#listeners) {
      try {
        listener(event);
      } catch {
        // Ignore subscriber errors.
      }
    }
  }

  notifyGuildsChanged() {
    this.#notify({ type: 'guilds', guilds: this.listGuilds() });
  }

  get(guildId) {
    return this.#players.get(guildId) ?? null;
  }

  #createPlayer(guild) {
    const guildId = guild.id;
    const player = new GuildPlayer({
      guildId,
      adapterCreator: guild.voiceAdapterCreator,
      client: this.client,
      onDestroy: () => {
        this.#players.delete(guildId);
        this.#notify({ type: 'player', guildId, player: null });
        this.notifyGuildsChanged();
      },
      onStateChange: (id, snapshot) => {
        this.#notify({ type: 'player', guildId: id, player: snapshot });
      },
    });
    this.#players.set(guildId, player);
    return player;
  }

  async getOrCreate(interaction, voiceChannel) {
    const guildId = interaction.guildId;
    let player = this.#players.get(guildId);

    if (!player) {
      player = this.#createPlayer(interaction.guild);
    }

    await player.connect(voiceChannel, interaction.channel);
    this.notifyGuildsChanged();
    return player;
  }

  async getOrCreateForVoiceChannel(guildId, voiceChannelId, textChannelId = null) {
    const guild = this.client.guilds.cache.get(guildId);
    if (!guild) {
      throw new UserFacingError('Discord server not found.');
    }

    const voiceChannel = guild.channels.cache.get(voiceChannelId);
    if (
      !voiceChannel ||
      (voiceChannel.type !== ChannelType.GuildVoice &&
        voiceChannel.type !== ChannelType.GuildStageVoice)
    ) {
      throw new UserFacingError('Voice channel not found.');
    }

    const me = guild.members.me;
    const perms = me ? voiceChannel.permissionsFor(me) : null;
    if (
      perms &&
      (!perms.has(PermissionFlagsBits.Connect) ||
        !perms.has(PermissionFlagsBits.Speak))
    ) {
      throw new UserFacingError(
        `I need Connect and Speak permissions in #${voiceChannel.name}.`,
      );
    }

    let textChannel = textChannelId
      ? guild.channels.cache.get(textChannelId)
      : null;

    if (!textChannel?.isTextBased() && !this.#players.get(guildId)?.textChannel) {
      textChannel =
        guild.channels.cache.find(
          (ch) =>
            ch.type === ChannelType.GuildText &&
            me &&
            ch.permissionsFor(me)?.has(PermissionFlagsBits.SendMessages),
        ) ?? null;
    }

    let player = this.#players.get(guildId);
    if (!player) {
      player = this.#createPlayer(guild);
    }

    await player.connect(voiceChannel, textChannel);
    this.notifyGuildsChanged();
    return player;
  }

  listGuilds() {
    const guilds = [];

    for (const guild of this.client.guilds.cache.values()) {
      const me = guild.members.me;
      const voiceChannels = [];

      for (const channel of guild.channels.cache.values()) {
        if (
          channel.type !== ChannelType.GuildVoice &&
          channel.type !== ChannelType.GuildStageVoice
        ) {
          continue;
        }

        const perms = me ? channel.permissionsFor(me) : null;
        if (
          perms &&
          (!perms.has(PermissionFlagsBits.ViewChannel) ||
            !perms.has(PermissionFlagsBits.Connect))
        ) {
          continue;
        }

        const members = [...channel.members.values()]
          .filter((member) => !member.user.bot)
          .map((member) => ({
            id: member.id,
            name: member.displayName,
          }));

        voiceChannels.push({
          id: channel.id,
          name: channel.name,
          position: channel.rawPosition ?? 0,
          members,
        });
      }

      voiceChannels.sort((a, b) => a.position - b.position);

      const player = this.#players.get(guild.id);
      guilds.push({
        id: guild.id,
        name: guild.name,
        icon: guild.iconURL({ size: 64 }),
        voiceChannels,
        connectedChannelId: player?.voiceChannelId ?? null,
        player: player ? player.getSnapshot() : null,
      });
    }

    return guilds;
  }

  destroyAll() {
    for (const player of this.#players.values()) {
      void player.destroy('Bot shutting down.');
    }
    this.#players.clear();
  }
}
