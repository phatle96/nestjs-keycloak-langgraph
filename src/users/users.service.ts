import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { JwtUser } from '../auth/strategies/jwt.strategy';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private usersRepository: Repository<User>,
  ) {}

  /**
   * Find or create a user based on Keycloak JWT payload
   * This ensures user exists in local DB when they make requests
   */
  async findOrCreate(jwtUser: JwtUser): Promise<User> {
    let user = await this.usersRepository.findOne({
      where: { id: jwtUser.id },
    });

    if (!user) {
      user = this.usersRepository.create({
        id: jwtUser.id,
        email: jwtUser.email,
        name: jwtUser.name,
        username: jwtUser.username,
      });
      await this.usersRepository.save(user);
    } else {
      // Update user info if changed in Keycloak
      let updated = false;
      if (jwtUser.email && user.email !== jwtUser.email) {
        user.email = jwtUser.email;
        updated = true;
      }
      if (jwtUser.name && user.name !== jwtUser.name) {
        user.name = jwtUser.name;
        updated = true;
      }
      if (jwtUser.username && user.username !== jwtUser.username) {
        user.username = jwtUser.username;
        updated = true;
      }
      if (updated) {
        await this.usersRepository.save(user);
      }
    }

    return user;
  }

  async findById(id: string): Promise<User | null> {
    return this.usersRepository.findOne({ where: { id } });
  }

  async findAll(): Promise<User[]> {
    return this.usersRepository.find();
  }
}
