import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Client } from '@langchain/langgraph-sdk';

@Injectable()
export class LanggraphService {
  private apiUrl: string;

  constructor(private configService: ConfigService) {
    this.apiUrl = this.configService.get<string>('LANGGRAPH_API_URL') || '';
  }

  /**
   * Create a LangGraph client with the user's token
   */
  private createClient(token?: string): Client {
    const headers: Record<string, string> = {};
    
    if (token) {
      headers['freshalert-token'] = `Bearer ${token}`;
    }

    return new Client({
      apiUrl: this.apiUrl,
      defaultHeaders: headers,
    });
  }

  /**
   * List all available assistants
   */
  async listAssistants(token?: string) {
    return this.createClient(token).assistants.search();
  }

  /**
   * Get assistant by ID
   */
  async getAssistant(assistantId: string, token?: string) {
    return this.createClient(token).assistants.get(assistantId);
  }

  /**
   * Create a new thread
   */
  async createThread(metadata?: Record<string, unknown>, token?: string) {
    return this.createClient(token).threads.create({ metadata });
  }

  /**
   * Get thread by ID
   */
  async getThread(threadId: string, token?: string) {
    return this.createClient(token).threads.get(threadId);
  }

  /**
   * Delete a thread
   */
  async deleteThread(threadId: string, token?: string) {
    return this.createClient(token).threads.delete(threadId);
  }

  /**
   * Get thread state (includes messages)
   */
  async getThreadState(threadId: string, token?: string) {
    return this.createClient(token).threads.getState(threadId);
  }

  /**
   * Get thread history
   */
  async getThreadHistory(threadId: string, token?: string) {
    return this.createClient(token).threads.getHistory(threadId);
  }

  /**
   * Update thread state
   */
  async updateThreadState(
    threadId: string,
    values: Record<string, unknown>,
    asNode?: string,
    token?: string,
  ) {
    return this.createClient(token).threads.updateState(threadId, { values, asNode });
  }

  /**
   * Create a run (invoke the graph)
   */
  async createRun(
    threadId: string,
    assistantId: string,
    input: Record<string, unknown>,
    config?: Record<string, unknown>,
    token?: string,
  ) {
    return this.createClient(token).runs.create(threadId, assistantId, {
      input,
      config,
    });
  }

  /**
   * Wait for a run to complete and return the result
   */
  async waitForRun(
    threadId: string,
    assistantId: string,
    input: Record<string, unknown>,
    token?: string,
  ) {
    return this.createClient(token).runs.wait(threadId, assistantId, {
      input,
    });
  }

  /**
   * Stream a run
   */
  async *streamRun(
    threadId: string,
    assistantId: string,
    input: Record<string, unknown>,
    config?: Record<string, unknown>,
    token?: string,
  ) {
    const stream = this.createClient(token).runs.stream(threadId, assistantId, {
      input,
      config,
      streamMode: 'messages',
    });

    for await (const event of stream) {
      yield event;
    }
  }

  /**
   * Get run by ID
   */
  async getRun(threadId: string, runId: string, token?: string) {
    return this.createClient(token).runs.get(threadId, runId);
  }

  /**
   * List runs for a thread
   */
  async listRuns(threadId: string, token?: string) {
    return this.createClient(token).runs.list(threadId);
  }

  /**
   * Cancel a run
   */
  async cancelRun(threadId: string, runId: string, token?: string) {
    return this.createClient(token).runs.cancel(threadId, runId);
  }

  /**
   * Stateless run - wait for completion (no thread persistence)
   */
  async statelessRun(
    assistantId: string,
    input: Record<string, unknown>,
    config?: Record<string, unknown>,
    token?: string,
  ) {
    // Pass null as thread_id for stateless runs
    return this.createClient(token).runs.wait(null, assistantId, {
      input,
      config,
    });
  }

  /**
   * Stateless run - streaming (no thread persistence)
   */
  async *statelessStreamRun(
    assistantId: string,
    input: Record<string, unknown>,
    config?: Record<string, unknown>,
    token?: string,
  ) {
    // Pass null as thread_id for stateless runs
    const stream = this.createClient(token).runs.stream(null, assistantId, {
      input,
      config,
      streamMode: 'messages',
    });

    for await (const event of stream) {
      yield event;
    }
  }
}
