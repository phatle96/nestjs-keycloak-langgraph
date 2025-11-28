import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  UseGuards,
  Res,
} from '@nestjs/common';
import { Response } from 'express';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiParam,
} from '@nestjs/swagger';
import { ConversationsService } from './conversations.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { BearerToken } from '../auth/decorators/bearer-token.decorator';
import { JwtUser } from '../auth/strategies/jwt.strategy';
import {
  CreateConversationDto,
  UpdateConversationDto,
  SendMessageDto,
  MessageFeedbackDto,
} from './dto/conversation.dto';

@ApiTags('conversations')
@ApiBearerAuth('keycloak')
@Controller('conversations')
@UseGuards(JwtAuthGuard)
export class ConversationsController {
  constructor(private readonly conversationsService: ConversationsService) {}

  /**
   * Create a new conversation
   */
  @Post()
  @ApiOperation({ summary: 'Create a new conversation' })
  @ApiResponse({ status: 201, description: 'Conversation created successfully' })
  async create(
    @CurrentUser() user: JwtUser,
    @Body() dto: CreateConversationDto,
    @BearerToken() token: string,
  ) {
    return this.conversationsService.create(user, dto, token);
  }

  /**
   * List all conversations for the current user
   */
  @Get()
  @ApiOperation({ summary: 'List all conversations for the current user' })
  @ApiResponse({ status: 200, description: 'List of conversations' })
  async findAll(@CurrentUser() user: JwtUser) {
    return this.conversationsService.findAllByUser(user.id);
  }

  /**
   * Get a specific conversation with messages
   */
  @Get(':id')
  @ApiOperation({ summary: 'Get a specific conversation with messages' })
  @ApiParam({ name: 'id', description: 'Conversation ID' })
  @ApiResponse({ status: 200, description: 'Conversation details with messages' })
  async findOne(@Param('id') id: string, @CurrentUser() user: JwtUser) {
    return this.conversationsService.findOne(id, user.id);
  }

  /**
   * Update a conversation
   */
  @Patch(':id')
  @ApiOperation({ summary: 'Update a conversation' })
  @ApiParam({ name: 'id', description: 'Conversation ID' })
  @ApiResponse({ status: 200, description: 'Conversation updated successfully' })
  async update(
    @Param('id') id: string,
    @CurrentUser() user: JwtUser,
    @Body() dto: UpdateConversationDto,
  ) {
    return this.conversationsService.update(id, user.id, dto);
  }

  /**
   * Delete a conversation
   */
  @Delete(':id')
  @ApiOperation({ summary: 'Delete a conversation' })
  @ApiParam({ name: 'id', description: 'Conversation ID' })
  @ApiResponse({ status: 200, description: 'Conversation deleted successfully' })
  async remove(
    @Param('id') id: string,
    @CurrentUser() user: JwtUser,
    @BearerToken() token: string,
  ) {
    await this.conversationsService.remove(id, user.id, token);
    return { success: true };
  }

  /**
   * Send a message and get AI response
   */
  @Post(':id/chat')
  @ApiOperation({ summary: 'Send a message and get AI response' })
  @ApiParam({ name: 'id', description: 'Conversation ID' })
  @ApiResponse({ status: 201, description: 'Message sent and AI response received' })
  async sendMessage(
    @Param('id') id: string,
    @CurrentUser() user: JwtUser,
    @Body() dto: SendMessageDto,
    @BearerToken() token: string,
  ) {
    return this.conversationsService.sendMessage(id, user.id, dto, token);
  }

  /**
   * Stream a message response (Server-Sent Events)
   */
  @Post(':id/chat/stream')
  @ApiOperation({ summary: 'Stream AI response (Server-Sent Events)' })
  @ApiParam({ name: 'id', description: 'Conversation ID' })
  @ApiResponse({ status: 200, description: 'SSE stream of AI response' })
  async streamMessage(
    @Param('id') id: string,
    @CurrentUser() user: JwtUser,
    @Body() dto: SendMessageDto,
    @BearerToken() token: string,
    @Res() res: Response,
  ) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    try {
      for await (const event of this.conversationsService.streamMessage(
        id,
        user.id,
        dto,
        token,
      )) {
        res.write(`event: ${event.event}\n`);
        res.write(`data: ${JSON.stringify(event.data)}\n\n`);
      }
    } catch (error) {
      res.write(`event: error\n`);
      res.write(`data: ${JSON.stringify({ error: String(error) })}\n\n`);
    }

    res.end();
  }

  /**
   * Add feedback to a message
   */
  @Post(':id/messages/:messageId/feedback')
  @ApiOperation({ summary: 'Add feedback to a message' })
  @ApiParam({ name: 'id', description: 'Conversation ID' })
  @ApiParam({ name: 'messageId', description: 'Message ID' })
  @ApiResponse({ status: 201, description: 'Feedback added successfully' })
  async addFeedback(
    @Param('id') conversationId: string,
    @Param('messageId') messageId: string,
    @CurrentUser() user: JwtUser,
    @Body() dto: MessageFeedbackDto,
  ) {
    return this.conversationsService.addFeedback(
      conversationId,
      messageId,
      user.id,
      dto.feedback,
    );
  }

  /**
   * Get LangGraph thread state (for debugging)
   */
  @Get(':id/langgraph/state')
  @ApiOperation({ summary: 'Get LangGraph thread state (debug)' })
  @ApiParam({ name: 'id', description: 'Conversation ID' })
  @ApiResponse({ status: 200, description: 'Thread state from LangGraph' })
  async getLanggraphState(
    @Param('id') id: string,
    @CurrentUser() user: JwtUser,
    @BearerToken() token: string,
  ) {
    return this.conversationsService.getLanggraphState(id, user.id, token);
  }

  /**
   * Get LangGraph thread history (for debugging)
   */
  @Get(':id/langgraph/history')
  @ApiOperation({ summary: 'Get LangGraph thread history (debug)' })
  @ApiParam({ name: 'id', description: 'Conversation ID' })
  @ApiResponse({ status: 200, description: 'Thread history from LangGraph' })
  async getLanggraphHistory(
    @Param('id') id: string,
    @CurrentUser() user: JwtUser,
    @BearerToken() token: string,
  ) {
    return this.conversationsService.getLanggraphHistory(id, user.id, token);
  }
}
