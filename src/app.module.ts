import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { ConversationsModule } from './conversations/conversations.module';
import { LanggraphModule } from './langgraph/langgraph.module';
import { CompletionsModule } from './completions/completions.module';
import { User } from './users/entities/user.entity';
import { Conversation } from './conversations/entities/conversation.entity';
import { Message } from './conversations/entities/message.entity';
import { Completion } from './completions/entities/completion.entity';

@Module({
  imports: [
    // Configuration
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),

    // Database
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        type: 'better-sqlite3',
        database: configService.get<string>('DATABASE_PATH', './data/chat.db'),
        entities: [User, Conversation, Message, Completion],
        synchronize: true, // Set to false in production
        logging: false,
      }),
    }),

    // Feature modules
    AuthModule,
    UsersModule,
    ConversationsModule,
    LanggraphModule,
    CompletionsModule,
  ],
})
export class AppModule {}
