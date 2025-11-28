import { Controller, Get, Post, Body, Param, Query, UseGuards, Res } from '@nestjs/common';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiBody,
  ApiQuery,
} from '@nestjs/swagger';
import { Response } from 'express';
import { CompletionsService } from './completions.service';
import { LanggraphService } from '../langgraph/langgraph.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { BearerToken } from '../auth/decorators/bearer-token.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtUser } from '../auth/strategies/jwt.strategy';
import { CreateCompletionDto } from './dto/create-completion.dto';

@ApiTags('completions')
@ApiBearerAuth('keycloak')
@Controller('completions')
@UseGuards(JwtAuthGuard)
export class CompletionsController {
  constructor(
    private readonly completionsService: CompletionsService,
    private readonly langgraphService: LanggraphService,
  ) {}

  /**
   * Create a completion (stateless run)
   */
  @Post()
  @ApiOperation({
    summary: 'Create a completion (stateless)',
    description:
      'Runs the LangGraph assistant without creating or using a thread. ' +
      'Useful for one-off queries that do not need conversation history. ' +
      'Completion data is persisted for analytics.',
  })
  @ApiBody({ type: CreateCompletionDto })
  @ApiResponse({ status: 200, description: 'Completion result' })
  async createCompletion(
    @Body() dto: CreateCompletionDto,
    @CurrentUser() user: JwtUser,
    @BearerToken() token: string,
  ) {
    const assistantId = dto.assistantId || 'agent';
    const input = {
      messages: [{ role: 'user', content: dto.content }],
    };
    const startTime = Date.now();

    // Create completion record
    const completion = await this.completionsService.create({
      userId: user.id,
      assistantId,
      input: dto.content,
      isStreaming: false,
      config: dto.config,
    });

    try {
      const result = await this.langgraphService.statelessRun(
        assistantId,
        input,
        dto.config,
        token,
      );

      const latencyMs = Date.now() - startTime;

      // Extract the assistant's response
      const response = this.extractAssistantResponse(result);

      // Update completion record with result
      await this.completionsService.complete(completion.id, {
        output: response.content,
        model: response.model,
        promptTokens: response.tokenUsage.promptTokens,
        completionTokens: response.tokenUsage.completionTokens,
        totalTokens: response.tokenUsage.totalTokens,
        latencyMs,
      });

      return {
        id: completion.id,
        content: response.content,
        model: response.model,
        tokenUsage: response.tokenUsage,
        latencyMs,
        raw: result,
      };
    } catch (error) {
      const latencyMs = Date.now() - startTime;
      await this.completionsService.fail(completion.id, String(error), latencyMs);
      throw error;
    }
  }

  /**
   * Create a streaming completion
   */
  @Post('stream')
  @ApiOperation({
    summary: 'Create a streaming completion (stateless)',
    description:
      'Streams results from the LangGraph assistant without creating or using a thread. ' +
      'Returns Server-Sent Events (SSE). Completion data is persisted for analytics.',
  })
  @ApiBody({ type: CreateCompletionDto })
  @ApiResponse({ status: 200, description: 'SSE stream of completion events' })
  async createStreamingCompletion(
    @Body() dto: CreateCompletionDto,
    @CurrentUser() user: JwtUser,
    @BearerToken() token: string,
    @Res() res: Response,
  ) {
    const assistantId = dto.assistantId || 'agent';
    const input = {
      messages: [{ role: 'user', content: dto.content }],
    };
    const startTime = Date.now();

    // Create completion record
    const completion = await this.completionsService.create({
      userId: user.id,
      assistantId,
      input: dto.content,
      isStreaming: true,
      config: dto.config,
    });

    // Set SSE headers
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');

    // Send completion ID immediately
    res.write(`data: ${JSON.stringify({ event: 'started', id: completion.id })}\n\n`);

    let fullContent = '';
    let lastModel: string | null = null;
    let totalTokens: number | null = null;
    let promptTokens: number | null = null;
    let completionTokensCount: number | null = null;

    try {
      for await (const event of this.langgraphService.statelessStreamRun(
        assistantId,
        input,
        dto.config,
        token,
      )) {
        res.write(`data: ${JSON.stringify(event)}\n\n`);

        // Extract content and usage from stream events
        const extracted = this.extractFromStreamEvent(event);
        if (extracted.content) {
          fullContent = extracted.content;
        }
        if (extracted.model) {
          lastModel = extracted.model;
        }
        if (extracted.tokenUsage) {
          promptTokens = extracted.tokenUsage.promptTokens;
          completionTokensCount = extracted.tokenUsage.completionTokens;
          totalTokens = extracted.tokenUsage.totalTokens;
        }
      }

      const latencyMs = Date.now() - startTime;

      // Update completion record with result
      await this.completionsService.complete(completion.id, {
        output: fullContent || 'No response',
        model: lastModel,
        promptTokens,
        completionTokens: completionTokensCount,
        totalTokens,
        latencyMs,
      });

      res.write(`data: ${JSON.stringify({ event: 'done', id: completion.id, latencyMs })}\n\n`);
    } catch (error) {
      const latencyMs = Date.now() - startTime;
      await this.completionsService.fail(completion.id, String(error), latencyMs);
      res.write(`data: ${JSON.stringify({ event: 'error', error: String(error) })}\n\n`);
    } finally {
      res.end();
    }
  }

  /**
   * List completions for the current user
   */
  @Get()
  @ApiOperation({ summary: 'List completions for the current user' })
  @ApiQuery({ name: 'limit', required: false, type: Number, description: 'Max results (default: 20)' })
  @ApiQuery({ name: 'offset', required: false, type: Number, description: 'Offset for pagination' })
  @ApiQuery({ name: 'status', required: false, enum: ['pending', 'completed', 'error'] })
  @ApiResponse({ status: 200, description: 'List of completions' })
  async listCompletions(
    @CurrentUser() user: JwtUser,
    @Query('limit') limit?: number,
    @Query('offset') offset?: number,
    @Query('status') status?: 'pending' | 'completed' | 'error',
  ) {
    return this.completionsService.findByUser(user.id, {
      limit: limit ? Number(limit) : 20,
      offset: offset ? Number(offset) : 0,
      status,
    });
  }

  /**
   * Get completion stats for the current user
   */
  @Get('stats')
  @ApiOperation({ summary: 'Get aggregated completion statistics' })
  @ApiResponse({ status: 200, description: 'Aggregated completion statistics' })
  async getCompletionStats(@CurrentUser() user: JwtUser) {
    return this.completionsService.getUserStats(user.id);
  }

  /**
   * Get a specific completion by ID
   */
  @Get(':id')
  @ApiOperation({ summary: 'Get a specific completion by ID' })
  @ApiParam({ name: 'id', description: 'Completion ID' })
  @ApiResponse({ status: 200, description: 'Completion details' })
  async getCompletion(@Param('id') id: string) {
    return this.completionsService.findOne(id);
  }

  /**
   * Extract assistant response from LangGraph result
   */
  private extractAssistantResponse(result: unknown): {
    content: string;
    model: string | null;
    tokenUsage: {
      promptTokens: number | null;
      completionTokens: number | null;
      totalTokens: number | null;
    };
  } {
    const defaultTokenUsage: {
      promptTokens: number | null;
      completionTokens: number | null;
      totalTokens: number | null;
    } = {
      promptTokens: null,
      completionTokens: null,
      totalTokens: null,
    };

    const defaultResponse = {
      content: 'No response',
      model: null as string | null,
      tokenUsage: defaultTokenUsage,
    };

    if (!result || typeof result !== 'object') return defaultResponse;

    const r = result as Record<string, unknown>;

    if (r.messages && Array.isArray(r.messages)) {
      // Find the last AI message
      for (let i = r.messages.length - 1; i >= 0; i--) {
        const msg = r.messages[i] as Record<string, unknown>;
        if (msg && msg.type === 'ai' && typeof msg.content === 'string') {
          let model: string | null = null;
          let tokenUsage: {
            promptTokens: number | null;
            completionTokens: number | null;
            totalTokens: number | null;
          } = { ...defaultTokenUsage };

          // Extract model and usage
          if (msg.response_metadata && typeof msg.response_metadata === 'object') {
            const meta = msg.response_metadata as Record<string, unknown>;
            model = (meta.model_name as string) || (meta.model as string) || null;
          }

          if (msg.usage_metadata && typeof msg.usage_metadata === 'object') {
            const usage = msg.usage_metadata as Record<string, unknown>;
            tokenUsage = {
              promptTokens: typeof usage.input_tokens === 'number' ? usage.input_tokens : 
                           typeof usage.prompt_tokens === 'number' ? usage.prompt_tokens : null,
              completionTokens: typeof usage.output_tokens === 'number' ? usage.output_tokens : 
                               typeof usage.completion_tokens === 'number' ? usage.completion_tokens : null,
              totalTokens: typeof usage.total_tokens === 'number' ? usage.total_tokens : null,
            };
          }

          return {
            content: msg.content,
            model,
            tokenUsage,
          };
        }
      }
    }

    return defaultResponse;
  }

  /**
   * Extract content and usage from stream event
   */
  private extractFromStreamEvent(event: unknown): {
    content: string | null;
    model: string | null;
    tokenUsage: {
      promptTokens: number | null;
      completionTokens: number | null;
      totalTokens: number | null;
    } | null;
  } {
    if (!event || typeof event !== 'object') {
      return { content: null, model: null, tokenUsage: null };
    }

    const e = event as Record<string, unknown>;
    let content: string | null = null;
    let model: string | null = null;
    let tokenUsage: {
      promptTokens: number | null;
      completionTokens: number | null;
      totalTokens: number | null;
    } | null = null;

    // Handle 'messages/partial' and 'messages/complete' events
    if (e.event === 'messages/partial' || e.event === 'messages/complete') {
      const data = e.data;
      if (Array.isArray(data) && data.length > 0) {
        const lastMessage = data[data.length - 1] as Record<string, unknown>;
        if (lastMessage) {
          if (typeof lastMessage.content === 'string') {
            content = lastMessage.content;
          }

          const respMeta = lastMessage.response_metadata as Record<string, unknown>;
          if (respMeta) {
            if (respMeta.finish_reason) {
              model = (respMeta.model_name as string) || (respMeta.model as string) || null;
            }
          }

          if (lastMessage.usage_metadata && typeof lastMessage.usage_metadata === 'object') {
            const usage = lastMessage.usage_metadata as Record<string, unknown>;
            tokenUsage = {
              promptTokens: typeof usage.input_tokens === 'number' ? usage.input_tokens : null,
              completionTokens: typeof usage.output_tokens === 'number' ? usage.output_tokens : null,
              totalTokens: typeof usage.total_tokens === 'number' ? usage.total_tokens : null,
            };
          }
        }
      }
    }

    return { content, model, tokenUsage };
  }
}
