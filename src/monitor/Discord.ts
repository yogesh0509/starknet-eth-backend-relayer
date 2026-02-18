require('dotenv').config({ path: `.env.${process.env.NETWORK}.${process.env.NODE_ENV}` });

import { TextChannel, Client, GatewayIntentBits, Message } from 'discord.js';

// Custom error interface to ensure consistent error structure
interface ErrorWithContext {
  name: string;
  message: string;
  stack?: string;
  context?: Record<string, unknown>;
}

export default class Discord {
  readonly client: Client = new Client({
    intents: [GatewayIntentBits.Guilds],
    rest: {
      timeout: 60000,
    },
  });
  readonly tagRole: string = 'backend-team';
  roleId: string = '';
  discordChannelId: string = '';
  isReady: boolean = false;

  msgTimeoutMap: { [msg: string]: Date } = {};

  async init() {
    this.client.login(process.env.DISCORD_BOT_TOKEN);
    this.client.on('ready', async () => {
      try {
        this.roleId = await this.getRoleIdFromRoleName(this.tagRole);

        this.isReady = true;
      } catch (err) {
        console.log('>>>> Discord bot error 💀', err);
      }
    });

    this.discordChannelId = await this.getDiscordChannelIdFromChannelName(process.env.DISCORD_CHANNEL_NAME!);
  }

  waitTillInitiated() {
    return new Promise<void>((resolve, reject) => {
      const interval = setInterval(() => {
        if (this.isReady) {
          console.log('>>>> [DiscordService] : Discord bot init 🟢');
          clearInterval(interval);
          resolve();
        }
      }, 2000);
    });
  }

  // get role id from role name
  protected async getRoleIdFromRoleName(roleName: string) {
    const role = this.client.guilds.cache.first()?.roles.cache.find(role => role.name === roleName);
    if (role) return role.id;
    throw new Error(`Role ${roleName} not found`);
  }

  // send message to a discord channel using discord.js library without WebHook
  protected async sendMessage(message: string, channelId: string, tagTeam = false): Promise<string> {
    if (!this.isReady) return '';

    const channel = this.client.channels.cache.get(channelId);
    if (!(channel instanceof TextChannel)) {
      throw new Error(`Channel ID ${channelId} not found or is not a text channel`);
    }

    if (tagTeam) {
      message += `\n<@&${this.roleId}>`;
    }

    // Discord message length limit handling
    const MAX_MSG_LENGTH = 1990;
    const messages: string[] = [];

    // Split message into chunks that respect code block formatting
    let remainingMessage = message;
    while (remainingMessage.length > 0) {
      let chunk = remainingMessage.substring(0, MAX_MSG_LENGTH);

      // Ensure we don't break inside a code block
      const lastCodeBlock = chunk.lastIndexOf('```');
      if (lastCodeBlock !== -1 && chunk.split('```').length % 2 === 0) {
        chunk = chunk.substring(0, lastCodeBlock);
        chunk += '```';
      }

      messages.push(chunk);
      remainingMessage = remainingMessage.substring(chunk.length);

      // If we broke a code block, start the next chunk with a code block
      if (lastCodeBlock !== -1 && chunk.split('```').length % 2 === 0) {
        remainingMessage = '```' + remainingMessage;
      }
    }

    // Add message counter if multiple chunks
    const showCounter = messages.length > 1;
    const promises: Promise<Message>[] = messages.map((msg, index) => {
      const finalMsg = showCounter ? `[${index + 1}/${messages.length}]\n${msg}` : msg;

      // Rate limiting protection
      if (!this.msgTimeoutMap[finalMsg] || new Date().getTime() - this.msgTimeoutMap[finalMsg].getTime() > 30000) {
        this.msgTimeoutMap[finalMsg] = new Date();
        return channel.send(finalMsg);
      }
      return Promise.resolve(null as any as Message);
    });

    const results = await Promise.all(promises);
    const validResults = results.filter(result => result !== null);
    return validResults.length ? validResults[0].id : '';
  }

  // get discord channel id from channel name
  async getDiscordChannelIdFromChannelName(channelName: string) {
    await this.waitTillInitiated();
    const channels = this.client.channels.cache;

    for (const key of channels.keys()) {
      const channel = channels.get(key);
      if (channel instanceof TextChannel) {
        if (channel.name == channelName) {
          console.log(`>>>> Discord channel: ${channelName}`);
          return channel.id;
        }
      }
    }
    throw new Error(`Channel ${channelName} not found`);
  }

  private normalizeError(error: unknown): ErrorWithContext {
    if (error instanceof Error) {
      return {
        name: error.name,
        message: error.message,
        stack: error.stack,
        context: {},
      };
    }

    if (typeof error === 'string') {
      return {
        name: 'StringError',
        message: error,
        context: {},
      };
    }

    if (typeof error === 'object' && error !== null) {
      return {
        name: 'UnknownError',
        message: JSON.stringify(error),
        context: error as Record<string, unknown>,
      };
    }

    return {
      name: 'UnknownError',
      message: 'An unknown error occurred',
      context: { originalError: error },
    };
  }

  // Format error message for Discord with proper markdown
  private formatErrorMessage(tag: string, error: ErrorWithContext, type: 'fatal' | 'warning', data?: Record<string, unknown>): string {
    const emoji = type === 'fatal' ? '💀' : '⚠️';
    const severity = type === 'fatal' ? 'Fatal error' : 'Warning';

    let message = `${emoji} **${severity}:** ${tag}\n`;
    message += `\`\`\`\n${error.name}: ${error.message}\n`;

    if (data) {
      message += `\nContext Data:\n${JSON.stringify(data, null, 2)}\n`;
    }

    if (error.context && Object.keys(error.context).length > 0) {
      message += `\nError Context:\n${JSON.stringify(error.context, null, 2)}\n`;
    }

    if (error.stack) {
      message += `\nStack Trace:\n${error.stack}\n`;
    }

    message += '```';
    return message;
  }

  async fatalError(tag: string, error: unknown = new Error('Unknown fatal error')) {
    const normalizedError = this.normalizeError(error);
    const message = this.formatErrorMessage(tag, normalizedError, 'fatal');
    return this.sendMessage(message, this.discordChannelId, true);
  }

  async warning(tag: string, data: Record<string, unknown> = {}, error: unknown = new Error('Warning')) {
    const normalizedError = this.normalizeError(error);
    const message = this.formatErrorMessage(tag, normalizedError, 'warning', data);
    return this.sendMessage(message, this.discordChannelId, true);
  }
}

if (require.main === module) {
  async function run() {
    const discord = new Discord();
    await discord.init();
    await discord.waitTillInitiated();
    const channelId = await discord.getDiscordChannelIdFromChannelName(process.env.DISCORD_CHANNEL_NAME ? process.env.DISCORD_CHANNEL_NAME : '');

    if (channelId) {
    } else {
      throw new Error('Channel not found');
    }
  }
  run();
}
