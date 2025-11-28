# NestJS LangGraph API

A NestJS API server that integrates with LangGraph for AI-powered conversations, featuring Keycloak authentication and SQLite persistence for analytics.

## Features

- 🔐 **Keycloak Authentication** - JWT token validation via JWKS (RS256)
- 🤖 **LangGraph Integration** - Full integration with LangGraph SDK
- 💾 **SQLite Persistence** - Store conversations, messages, and completions for analytics
- 📊 **Token Usage Tracking** - Track prompt/completion tokens per message and conversation
- 🌊 **Streaming Support** - Server-Sent Events for real-time responses
- 🔑 **Token Forwarding** - Forward user tokens to LangGraph via `freshalert-token` header
- ⚡ **Stateless Completions** - OpenAI-style `/api/completions` endpoint for one-off requests

## Prerequisites

- Node.js 18+
- A LangGraph instance running at `https://vps-8130.phatle.dev`
- Keycloak instance at `https://kc.ilwith.io`

## Installation

```bash
npm install
```

## Configuration

Copy `.env.example` to `.env` and configure:

```env
# Keycloak Configuration
KEYCLOAK_URL=https://kc.ilwith.io
KEYCLOAK_REALM=identity
KEYCLOAK_CLIENT_ID=frontend

# LangGraph Configuration
LANGGRAPH_API_URL=https://vps-8130.phatle.dev

# Database Configuration
DATABASE_PATH=./data/chat.db

# Server Configuration
PORT=3000
```

## Running the Application

```bash
# Development
npm run start:dev

# Production
npm run build
npm run start:prod
```

## API Documentation

Swagger UI available at `http://localhost:3000/docs`

## API Endpoints

All endpoints require a valid Keycloak JWT token in the `Authorization: Bearer <token>` header.

### Completions (Stateless)

One-off AI requests without conversation history. Ideal for simple queries.

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/completions` | Create completion (wait for result) |
| POST | `/api/completions/stream` | Create streaming completion (SSE) |
| GET | `/api/completions` | List user's completions |
| GET | `/api/completions/stats` | Get aggregated usage stats |
| GET | `/api/completions/:id` | Get specific completion |

### Conversations (Stateful)

Multi-turn conversations with persistent history.

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/conversations` | Create a new conversation |
| GET | `/api/conversations` | List all user conversations |
| GET | `/api/conversations/:id` | Get conversation with messages |
| PATCH | `/api/conversations/:id` | Update conversation (title) |
| DELETE | `/api/conversations/:id` | Delete conversation |

### Chat

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/conversations/:id/chat` | Send message & get AI response |
| POST | `/api/conversations/:id/chat/stream` | Stream AI response (SSE) |

### Feedback

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/conversations/:id/messages/:messageId/feedback` | Add feedback to message |

### LangGraph (Debug)

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/langgraph/assistants` | List all assistants |
| GET | `/api/langgraph/assistants/:id` | Get assistant by ID |
| GET | `/api/langgraph/threads/:threadId/state` | Get thread state |
| GET | `/api/langgraph/threads/:threadId/history` | Get thread history |
| GET | `/api/conversations/:id/langgraph/state` | Get conversation's thread state |
| GET | `/api/conversations/:id/langgraph/history` | Get conversation's thread history |

## Request/Response Examples

### Create Completion (Stateless)

```bash
curl -X POST http://localhost:3000/api/completions \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"content": "What is the capital of France?"}'
```

### Stream Completion (Stateless)

```bash
curl -X POST http://localhost:3000/api/completions/stream \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"content": "Tell me a short story"}' \
  --no-buffer
```

### Get Completion Stats

```bash
curl http://localhost:3000/api/completions/stats \
  -H "Authorization: Bearer <token>"
```

Response:
```json
{
  "totalCompletions": 42,
  "totalPromptTokens": 12500,
  "totalCompletionTokens": 45000,
  "totalTokens": 57500,
  "avgLatencyMs": 1234.56
}
```

### Create Conversation

```bash
curl -X POST http://localhost:3000/api/conversations \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"title": "My Chat", "assistantId": "agent"}'
```

### Send Message

```bash
curl -X POST http://localhost:3000/api/conversations/{id}/chat \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"content": "Hello, how are you?"}'
```

### Stream Message

```bash
curl -X POST http://localhost:3000/api/conversations/{id}/chat/stream \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"content": "Tell me a story"}' \
  --no-buffer
```

### Add Feedback

```bash
curl -X POST http://localhost:3000/api/conversations/{id}/messages/{messageId}/feedback \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"feedback": "positive"}'
```

## Database Schema

### Users Table
- `id` - Keycloak user ID (sub)
- `email` - User email
- `name` - User display name
- `username` - Keycloak username
- `createdAt`, `updatedAt`

### Conversations Table
- `id` - UUID
- `userId` - Foreign key to Users
- `threadId` - LangGraph thread ID
- `assistantId` - LangGraph assistant ID
- `title` - Conversation title
- `createdAt`, `updatedAt`

### Messages Table
- `id` - UUID
- `conversationId` - Foreign key to Conversations
- `role` - user/assistant/system/tool
- `content` - Message content
- `tokensUsed` - Token count (for cost tracking)
- `latencyMs` - Response time in milliseconds
- `feedback` - positive/negative (user feedback)
- `metadata` - JSON string for additional data
- `runId` - LangGraph run ID
- `createdAt`

### Completions Table
- `id` - UUID
- `userId` - Keycloak user ID
- `assistantId` - LangGraph assistant ID
- `input` - User input content
- `output` - AI response content
- `model` - Model name used
- `promptTokens` - Input token count
- `completionTokens` - Output token count
- `totalTokens` - Total token count
- `latencyMs` - Response time in milliseconds
- `status` - pending/completed/failed
- `error` - Error message if failed
- `isStreaming` - Whether streaming was used
- `metadata` - JSON string for additional data
- `createdAt`

## Architecture

```
src/
├── auth/                   # Keycloak JWT authentication
│   ├── auth.module.ts
│   ├── jwt.strategy.ts     # JWKS validation
│   ├── jwt-auth.guard.ts
│   └── decorators/
│       ├── current-user.decorator.ts
│       └── bearer-token.decorator.ts
├── users/                  # User management
│   ├── users.module.ts
│   ├── users.service.ts
│   └── entities/
│       └── user.entity.ts
├── conversations/          # Stateful conversations
│   ├── conversations.module.ts
│   ├── conversations.controller.ts
│   ├── conversations.service.ts
│   ├── dto/
│   │   ├── create-conversation.dto.ts
│   │   ├── update-conversation.dto.ts
│   │   ├── chat-message.dto.ts
│   │   └── message-feedback.dto.ts
│   └── entities/
│       ├── conversation.entity.ts
│       └── message.entity.ts
├── completions/            # Stateless completions
│   ├── completions.module.ts
│   ├── completions.controller.ts
│   ├── completions.service.ts
│   ├── dto/
│   │   └── create-completion.dto.ts
│   └── entities/
│       └── completion.entity.ts
├── langgraph/              # LangGraph SDK wrapper
│   ├── langgraph.module.ts
│   ├── langgraph.controller.ts
│   └── langgraph.service.ts
└── app.module.ts
```

## Token Forwarding

The API forwards user JWT tokens to the LangGraph instance via the `freshalert-token` header. This allows the LangGraph backend to access user context for personalized responses.

```typescript
// Token is automatically extracted and forwarded
headers: {
  'freshalert-token': `Bearer ${userToken}`
}
```

## Analytics Queries

Example queries you can run on the SQLite database:

```sql
-- Average response latency for conversations
SELECT AVG(latencyMs) as avg_latency FROM messages WHERE role = 'assistant';

-- Average response latency for completions
SELECT AVG(latencyMs) as avg_latency FROM completions WHERE status = 'completed';

-- Total tokens used per user (conversations)
SELECT u.email, SUM(m.tokensUsed) as total_tokens
FROM users u 
JOIN conversations c ON c.userId = u.id 
JOIN messages m ON m.conversationId = c.id 
WHERE m.role = 'assistant'
GROUP BY u.id;

-- Total tokens used per user (completions)
SELECT userId, SUM(totalTokens) as total_tokens
FROM completions 
WHERE status = 'completed'
GROUP BY userId;

-- Messages per user
SELECT u.email, COUNT(m.id) as message_count 
FROM users u 
JOIN conversations c ON c.userId = u.id 
JOIN messages m ON m.conversationId = c.id 
GROUP BY u.id;

-- Feedback summary
SELECT feedback, COUNT(*) as count 
FROM messages 
WHERE feedback IS NOT NULL 
GROUP BY feedback;

-- Most active conversations
SELECT c.title, COUNT(m.id) as message_count 
FROM conversations c 
JOIN messages m ON m.conversationId = c.id 
GROUP BY c.id 
ORDER BY message_count DESC 
LIMIT 10;

-- Completion success rate
SELECT 
  status,
  COUNT(*) as count,
  ROUND(COUNT(*) * 100.0 / (SELECT COUNT(*) FROM completions), 2) as percentage
FROM completions 
GROUP BY status;

-- Daily token usage (completions)
SELECT 
  DATE(createdAt) as date,
  SUM(promptTokens) as prompt_tokens,
  SUM(completionTokens) as completion_tokens,
  SUM(totalTokens) as total_tokens
FROM completions
WHERE status = 'completed'
GROUP BY DATE(createdAt)
ORDER BY date DESC;
```

## License

ISC
