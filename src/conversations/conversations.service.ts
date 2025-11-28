import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Conversation } from './entities/conversation.entity';
import { Message, MessageRole, MessageFeedback } from './entities/message.entity';
import { LanggraphService } from '../langgraph/langgraph.service';
import { UsersService } from '../users/users.service';
import { JwtUser } from '../auth/strategies/jwt.strategy';
import {
  CreateConversationDto,
  UpdateConversationDto,
  SendMessageDto,
} from './dto/conversation.dto';

@Injectable()
export class ConversationsService {
  constructor(
    @InjectRepository(Conversation)
    private conversationsRepository: Repository<Conversation>,
    @InjectRepository(Message)
    private messagesRepository: Repository<Message>,
    private langgraphService: LanggraphService,
    private usersService: UsersService,
  ) {}

  /**
   * Create a new conversation with a LangGraph thread
   */
  async create(
    jwtUser: JwtUser,
    dto: CreateConversationDto,
    token?: string,
  ): Promise<Conversation> {
    // Ensure user exists in local DB
    await this.usersService.findOrCreate(jwtUser);

    // Create LangGraph thread
    const thread = await this.langgraphService.createThread(
      {
        userId: jwtUser.id,
        userEmail: jwtUser.email,
      },
      token,
    );

    // Create conversation
    const conversation = this.conversationsRepository.create({
      userId: jwtUser.id,
      threadId: thread.thread_id,
      assistantId: dto.assistantId,
      title: dto.title || 'New Conversation',
    });

    return this.conversationsRepository.save(conversation);
  }

  /**
   * List all conversations for a user
   */
  async findAllByUser(userId: string): Promise<Conversation[]> {
    return this.conversationsRepository.find({
      where: { userId },
      order: { updatedAt: 'DESC' },
    });
  }

  /**
   * Get a conversation by ID with messages
   */
  async findOne(id: string, userId: string): Promise<Conversation> {
    const conversation = await this.conversationsRepository.findOne({
      where: { id },
      relations: ['messages'],
    });

    if (!conversation) {
      throw new NotFoundException('Conversation not found');
    }

    if (conversation.userId !== userId) {
      throw new ForbiddenException('Access denied');
    }

    // Sort messages by creation date
    if (conversation.messages) {
      conversation.messages.sort(
        (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
      );
    }

    return conversation;
  }

  /**
   * Update a conversation
   */
  async update(
    id: string,
    userId: string,
    dto: UpdateConversationDto,
  ): Promise<Conversation> {
    const conversation = await this.findOne(id, userId);

    if (dto.title !== undefined) {
      conversation.title = dto.title;
    }

    return this.conversationsRepository.save(conversation);
  }

  /**
   * Delete a conversation
   */
  async remove(id: string, userId: string, token?: string): Promise<void> {
    const conversation = await this.findOne(id, userId);

    // Delete LangGraph thread
    try {
      await this.langgraphService.deleteThread(conversation.threadId, token);
    } catch (error) {
      console.warn('Failed to delete LangGraph thread:', error);
    }

    await this.conversationsRepository.remove(conversation);
  }

  /**
   * Send a message and get AI response
   */
  async sendMessage(
    conversationId: string,
    userId: string,
    dto: SendMessageDto,
    token?: string,
  ): Promise<{ userMessage: Message; assistantMessage: Message }> {
    const conversation = await this.findOne(conversationId, userId);
    const convId = conversation.id;
    const threadId = conversation.threadId;
    const convAssistantId = conversation.assistantId;
    const convTitle = conversation.title;
    const startTime = Date.now();

    // Save user message
    const userMessage = this.messagesRepository.create({
      conversationId: convId,
      role: MessageRole.USER,
      content: dto.content,
    });
    await this.messagesRepository.save(userMessage);

    // Determine assistant ID
    const assistantId = dto.assistantId || convAssistantId || 'agent';

    // Invoke LangGraph
    const result = await this.langgraphService.waitForRun(
      threadId,
      assistantId,
      {
        messages: [{ role: 'user', content: dto.content }],
      },
      token,
    );

    const latencyMs = Date.now() - startTime;

    // Extract assistant response and token usage from result
    const assistantContent = this.extractAssistantResponse(result);
    const tokenUsage = this.extractTokenUsage(result);

    // Save assistant message with token usage
    const assistantMessage = this.messagesRepository.create({
      conversationId: convId,
      role: MessageRole.ASSISTANT,
      content: assistantContent,
      latencyMs,
      promptTokens: tokenUsage.promptTokens,
      completionTokens: tokenUsage.completionTokens,
      totalTokens: tokenUsage.totalTokens,
      model: tokenUsage.model,
      metadata: JSON.stringify({ result }),
    });
    await this.messagesRepository.save(assistantMessage);

    // Compute new title if needed
    const newTitle = convTitle === 'New Conversation' 
      ? this.generateTitle(dto.content) 
      : undefined;

    // Update token totals using raw SQL increment
    await this.conversationsRepository
      .createQueryBuilder()
      .update(Conversation)
      .set({
        ...(newTitle && { title: newTitle }),
        updatedAt: new Date(),
        totalPromptTokens: () => `totalPromptTokens + ${tokenUsage.promptTokens || 0}`,
        totalCompletionTokens: () => `totalCompletionTokens + ${tokenUsage.completionTokens || 0}`,
        totalTokens: () => `totalTokens + ${tokenUsage.totalTokens || 0}`,
        messageCount: () => 'messageCount + 2',
      })
      .where('id = :id', { id: convId })
      .execute();

    return { userMessage, assistantMessage };
  }

  /**
   * Stream a message response
   */
  async *streamMessage(
    conversationId: string,
    userId: string,
    dto: SendMessageDto,
    token?: string,
  ): AsyncGenerator<{ event: string; data: unknown }> {
    const conversation = await this.findOne(conversationId, userId);
    const convId = conversation.id; // Store ID to avoid issues with relations
    const threadId = conversation.threadId;
    const convAssistantId = conversation.assistantId;
    const convTitle = conversation.title;
    const startTime = Date.now();

    // Save user message
    const userMessage = this.messagesRepository.create({
      conversationId: convId,
      role: MessageRole.USER,
      content: dto.content,
    });
    await this.messagesRepository.save(userMessage);

    yield { event: 'user_message', data: userMessage };

    // Determine assistant ID
    const assistantId = dto.assistantId || convAssistantId || 'agent';

    // Stream from LangGraph
    let fullContent = '';
    let hasError = false;
    // Accumulate tokens across ALL AI messages (tool calls + final response)
    let accumulatedTokens = {
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      model: null as string | null,
    };
    let hasAnyTokenUsage = false;

    try {
      for await (const event of this.langgraphService.streamRun(
        threadId,
        assistantId,
        {
          messages: [{ role: 'user', content: dto.content }],
        },
        undefined,
        token,
      )) {
        yield { event: 'stream', data: event };

        // Accumulate content and token usage from stream events
        const extracted = this.extractContentAndUsageFromStreamEvent(event);
        if (extracted.content) {
          fullContent = extracted.content; // For 'messages/partial', use the latest full content
        }
        // Accumulate token usage from each AI message completion
        if (extracted.tokenUsage && extracted.tokenUsage.totalTokens !== null) {
          hasAnyTokenUsage = true;
          accumulatedTokens.promptTokens += extracted.tokenUsage.promptTokens || 0;
          accumulatedTokens.completionTokens += extracted.tokenUsage.completionTokens || 0;
          accumulatedTokens.totalTokens += extracted.tokenUsage.totalTokens || 0;
          if (extracted.tokenUsage.model) {
            accumulatedTokens.model = extracted.tokenUsage.model;
          }
        }
      }
    } catch (error) {
      hasError = true;
      yield { event: 'error', data: { error: String(error) } };
      return; // Stop the generator on error
    }

    const latencyMs = Date.now() - startTime;

    // Prepare final token usage
    const tokenUsage = hasAnyTokenUsage ? accumulatedTokens : {
      promptTokens: null as number | null,
      completionTokens: null as number | null,
      totalTokens: null as number | null,
      model: null as string | null,
    };

    // Only save assistant message if no error occurred
    if (!hasError) {
      try {
        const assistantMessage = this.messagesRepository.create({
          conversationId: convId,
          role: MessageRole.ASSISTANT,
          content: fullContent || 'No response generated',
          latencyMs,
          promptTokens: tokenUsage.promptTokens,
          completionTokens: tokenUsage.completionTokens,
          totalTokens: tokenUsage.totalTokens,
          model: tokenUsage.model,
          metadata: JSON.stringify({}),
        });
        await this.messagesRepository.save(assistantMessage);

        yield { event: 'assistant_message', data: assistantMessage };

        // Compute new title if needed
        const newTitle = convTitle === 'New Conversation' 
          ? this.generateTitle(dto.content) 
          : undefined;

        // Update token totals using raw SQL increment
        await this.conversationsRepository
          .createQueryBuilder()
          .update(Conversation)
          .set({
            ...(newTitle && { title: newTitle }),
            updatedAt: new Date(),
            totalPromptTokens: () => `totalPromptTokens + ${tokenUsage.promptTokens || 0}`,
            totalCompletionTokens: () => `totalCompletionTokens + ${tokenUsage.completionTokens || 0}`,
            totalTokens: () => `totalTokens + ${tokenUsage.totalTokens || 0}`,
            messageCount: () => 'messageCount + 2',
          })
          .where('id = :id', { id: convId })
          .execute();

        yield { event: 'done', data: { conversationId: convId } };
      } catch (saveError) {
        yield { event: 'error', data: { error: `Failed to save message: ${String(saveError)}` } };
      }
    }
  }

  /**
   * Add feedback to a message
   */
  async addFeedback(
    conversationId: string,
    messageId: string,
    userId: string,
    feedback: 'positive' | 'negative',
  ): Promise<Message> {
    // Verify user owns the conversation
    await this.findOne(conversationId, userId);

    const message = await this.messagesRepository.findOne({
      where: { id: messageId, conversationId },
    });

    if (!message) {
      throw new NotFoundException('Message not found');
    }

    message.feedback =
      feedback === 'positive' ? MessageFeedback.POSITIVE : MessageFeedback.NEGATIVE;
    return this.messagesRepository.save(message);
  }

  /**
   * Get conversation history from LangGraph (for sync/debug)
   */
  async getLanggraphHistory(conversationId: string, userId: string, token?: string) {
    const conversation = await this.findOne(conversationId, userId);
    return this.langgraphService.getThreadHistory(conversation.threadId, token);
  }

  /**
   * Get conversation state from LangGraph
   */
  async getLanggraphState(conversationId: string, userId: string, token?: string) {
    const conversation = await this.findOne(conversationId, userId);
    return this.langgraphService.getThreadState(conversation.threadId, token);
  }

  // Helper methods

  private extractAssistantResponse(result: unknown): string {
    // Handle different response formats from LangGraph
    if (!result) return 'No response';

    const r = result as Record<string, unknown>;

    // Check for messages array in response
    if (r.messages && Array.isArray(r.messages)) {
      const lastMessage = r.messages[r.messages.length - 1];
      if (lastMessage && typeof lastMessage === 'object') {
        const msg = lastMessage as Record<string, unknown>;
        if (typeof msg.content === 'string') {
          return msg.content;
        }
      }
    }

    // Check for direct content
    if (typeof r.content === 'string') {
      return r.content;
    }

    // Check for output
    if (typeof r.output === 'string') {
      return r.output;
    }

    return JSON.stringify(result);
  }

  private extractContentFromStreamEvent(event: unknown): string | null {
    if (!event || typeof event !== 'object') return null;

    const e = event as Record<string, unknown>;
    
    // Handle 'messages/partial' and 'messages/complete' events
    // Format: { event: 'messages/partial', data: [{ content: '...', type: 'ai', ... }] }
    if (e.event === 'messages/partial' || e.event === 'messages/complete') {
      const data = e.data;
      if (Array.isArray(data) && data.length > 0) {
        const lastMessage = data[data.length - 1] as Record<string, unknown>;
        if (lastMessage && typeof lastMessage.content === 'string') {
          return lastMessage.content;
        }
      }
    }

    // Handle direct data object
    const data = e.data as Record<string, unknown>;
    if (!data) return null;

    // Handle message content chunks
    if (typeof data.content === 'string') {
      return data.content;
    }

    if (data.chunk && typeof data.chunk === 'object') {
      const chunk = data.chunk as Record<string, unknown>;
      if (typeof chunk.content === 'string') {
        return chunk.content;
      }
    }

    return null;
  }

  /**
   * Extract token usage from LangGraph response (non-streaming)
   * Only counts AI messages that appear AFTER the last human message (current turn)
   */
  private extractTokenUsage(result: unknown): {
    promptTokens: number | null;
    completionTokens: number | null;
    totalTokens: number | null;
    model: string | null;
  } {
    const defaultUsage = {
      promptTokens: null,
      completionTokens: null,
      totalTokens: null,
      model: null,
    };

    if (!result || typeof result !== 'object') return defaultUsage;

    const r = result as Record<string, unknown>;

    if (r.messages && Array.isArray(r.messages)) {
      // Find the index of the LAST human message (the one we just sent)
      let lastHumanIndex = -1;
      for (let i = r.messages.length - 1; i >= 0; i--) {
        const msg = r.messages[i] as Record<string, unknown>;
        if (msg && msg.type === 'human') {
          lastHumanIndex = i;
          break;
        }
      }

      // Only count AI messages AFTER the last human message (current turn only)
      let totalPrompt = 0;
      let totalCompletion = 0;
      let totalTokensSum = 0;
      let lastModel: string | null = null;
      let hasAnyUsage = false;

      for (let i = lastHumanIndex + 1; i < r.messages.length; i++) {
        const msg = r.messages[i] as Record<string, unknown>;
        if (msg && msg.type === 'ai') {
          const usage = this.extractUsageFromMessage(msg);
          if (usage.promptTokens !== null || usage.completionTokens !== null) {
            hasAnyUsage = true;
            totalPrompt += usage.promptTokens || 0;
            totalCompletion += usage.completionTokens || 0;
            totalTokensSum += usage.totalTokens || (usage.promptTokens || 0) + (usage.completionTokens || 0);
          }
          if (usage.model) {
            lastModel = usage.model;
          }
        }
      }

      if (hasAnyUsage) {
        return {
          promptTokens: totalPrompt,
          completionTokens: totalCompletion,
          totalTokens: totalTokensSum,
          model: lastModel,
        };
      }
    }

    // Check for usage at top level
    if (r.usage_metadata || r.usage) {
      const usage = (r.usage_metadata || r.usage) as Record<string, unknown>;
      return {
        promptTokens: typeof usage.input_tokens === 'number' ? usage.input_tokens : 
                      typeof usage.prompt_tokens === 'number' ? usage.prompt_tokens : null,
        completionTokens: typeof usage.output_tokens === 'number' ? usage.output_tokens :
                          typeof usage.completion_tokens === 'number' ? usage.completion_tokens : null,
        totalTokens: typeof usage.total_tokens === 'number' ? usage.total_tokens : null,
        model: typeof r.model === 'string' ? r.model : null,
      };
    }

    return defaultUsage;
  }

  /**
   * Extract usage from a single message object
   */
  private extractUsageFromMessage(msg: Record<string, unknown>): {
    promptTokens: number | null;
    completionTokens: number | null;
    totalTokens: number | null;
    model: string | null;
  } {
    let model: string | null = null;
    let promptTokens: number | null = null;
    let completionTokens: number | null = null;
    let totalTokens: number | null = null;

    // Extract model from response_metadata
    if (msg.response_metadata && typeof msg.response_metadata === 'object') {
      const respMeta = msg.response_metadata as Record<string, unknown>;
      if (typeof respMeta.model_name === 'string') {
        model = respMeta.model_name;
      } else if (typeof respMeta.model === 'string') {
        model = respMeta.model;
      }
    }

    // Extract usage from usage_metadata
    if (msg.usage_metadata && typeof msg.usage_metadata === 'object') {
      const usage = msg.usage_metadata as Record<string, unknown>;
      promptTokens = typeof usage.input_tokens === 'number' ? usage.input_tokens :
                     typeof usage.prompt_tokens === 'number' ? usage.prompt_tokens : null;
      completionTokens = typeof usage.output_tokens === 'number' ? usage.output_tokens :
                         typeof usage.completion_tokens === 'number' ? usage.completion_tokens : null;
      totalTokens = typeof usage.total_tokens === 'number' ? usage.total_tokens : null;
    }

    return { promptTokens, completionTokens, totalTokens, model };
  }

  /**
   * Extract content AND token usage from stream event (for streaming)
   */
  private extractContentAndUsageFromStreamEvent(event: unknown): {
    content: string | null;
    tokenUsage: {
      promptTokens: number | null;
      completionTokens: number | null;
      totalTokens: number | null;
      model: string | null;
    } | null;
  } {
    if (!event || typeof event !== 'object') {
      return { content: null, tokenUsage: null };
    }

    const e = event as Record<string, unknown>;
    let content: string | null = null;
    let tokenUsage: {
      promptTokens: number | null;
      completionTokens: number | null;
      totalTokens: number | null;
      model: string | null;
    } | null = null;

    // Handle 'messages/partial' and 'messages/complete' events
    if (e.event === 'messages/partial' || e.event === 'messages/complete') {
      const data = e.data;
      if (Array.isArray(data) && data.length > 0) {
        const lastMessage = data[data.length - 1] as Record<string, unknown>;
        if (lastMessage) {
          // Extract content
          if (typeof lastMessage.content === 'string') {
            content = lastMessage.content;
          }

          // Extract token usage (usually available when finish_reason is set)
          const respMeta = lastMessage.response_metadata as Record<string, unknown>;
          if (respMeta && respMeta.finish_reason) {
            // This is the final message, extract usage
            tokenUsage = this.extractUsageFromMessage(lastMessage);
          }
        }
      }
    }

    // Handle 'values' event which contains final state with ALL messages
    // Only count AI messages AFTER the last human message (current turn only)
    if (e.event === 'values' && e.data) {
      const data = e.data as Record<string, unknown>;
      if (data.messages && Array.isArray(data.messages)) {
        // Find the index of the LAST human message
        let lastHumanIndex = -1;
        for (let i = data.messages.length - 1; i >= 0; i--) {
          const msg = data.messages[i] as Record<string, unknown>;
          if (msg && msg.type === 'human') {
            lastHumanIndex = i;
            break;
          }
        }

        // Only count AI messages AFTER the last human message (current turn)
        let totalPrompt = 0;
        let totalCompletion = 0;
        let totalTokensSum = 0;
        let lastModel: string | null = null;
        let hasAnyUsage = false;
        let lastContent: string | null = null;

        for (let i = lastHumanIndex + 1; i < data.messages.length; i++) {
          const msg = data.messages[i] as Record<string, unknown>;
          if (msg && msg.type === 'ai') {
            const extracted = this.extractUsageFromMessage(msg);
            if (extracted.promptTokens !== null || extracted.completionTokens !== null) {
              hasAnyUsage = true;
              totalPrompt += extracted.promptTokens || 0;
              totalCompletion += extracted.completionTokens || 0;
              totalTokensSum += extracted.totalTokens || (extracted.promptTokens || 0) + (extracted.completionTokens || 0);
            }
            if (extracted.model) {
              lastModel = extracted.model;
            }
            // Keep the last AI message content
            if (typeof msg.content === 'string' && msg.content) {
              lastContent = msg.content;
            }
          }
        }

        if (hasAnyUsage) {
          tokenUsage = {
            promptTokens: totalPrompt,
            completionTokens: totalCompletion,
            totalTokens: totalTokensSum,
            model: lastModel,
          };
        }
        if (lastContent) {
          content = lastContent;
        }
      }
    }

    return { content, tokenUsage };
  }

  private generateTitle(firstMessage: string): string {
    // Generate a short title from the first message
    const maxLength = 50;
    const cleaned = firstMessage.trim().replace(/\s+/g, ' ');

    if (cleaned.length <= maxLength) {
      return cleaned;
    }

    return cleaned.substring(0, maxLength - 3) + '...';
  }
}
