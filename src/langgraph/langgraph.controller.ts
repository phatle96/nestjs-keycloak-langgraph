import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiParam,
} from '@nestjs/swagger';
import { LanggraphService } from './langgraph.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { BearerToken } from '../auth/decorators/bearer-token.decorator';

@ApiTags('langgraph')
@ApiBearerAuth('keycloak')
@Controller('langgraph')
@UseGuards(JwtAuthGuard)
export class LanggraphController {
  constructor(private readonly langgraphService: LanggraphService) {}

  /**
   * List all available assistants
   */
  @Get('assistants')
  @ApiOperation({ summary: 'List all available LangGraph assistants' })
  @ApiResponse({ status: 200, description: 'List of assistants' })
  async listAssistants(@BearerToken() token: string) {
    return this.langgraphService.listAssistants(token);
  }

  /**
   * Get assistant by ID
   */
  @Get('assistants/:id')
  @ApiOperation({ summary: 'Get a specific assistant by ID' })
  @ApiParam({ name: 'id', description: 'Assistant ID' })
  @ApiResponse({ status: 200, description: 'Assistant details' })
  async getAssistant(@Param('id') id: string, @BearerToken() token: string) {
    return this.langgraphService.getAssistant(id, token);
  }

  /**
   * Get thread state (for debugging)
   */
  @Get('threads/:threadId/state')
  @ApiOperation({ summary: 'Get thread state directly from LangGraph' })
  @ApiParam({ name: 'threadId', description: 'LangGraph Thread ID' })
  @ApiResponse({ status: 200, description: 'Thread state' })
  async getThreadState(@Param('threadId') threadId: string, @BearerToken() token: string) {
    return this.langgraphService.getThreadState(threadId, token);
  }

  /**
   * Get thread history (for debugging)
   */
  @Get('threads/:threadId/history')
  @ApiOperation({ summary: 'Get thread history directly from LangGraph' })
  @ApiParam({ name: 'threadId', description: 'LangGraph Thread ID' })
  @ApiResponse({ status: 200, description: 'Thread history' })
  async getThreadHistory(@Param('threadId') threadId: string, @BearerToken() token: string) {
    return this.langgraphService.getThreadHistory(threadId, token);
  }
}
