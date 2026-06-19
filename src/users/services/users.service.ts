import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { User } from '../models';
import { DatabaseService } from '../../database';

@Injectable()
export class UsersService {
  constructor(private readonly databaseService: DatabaseService) {}

  async findOne(name: string): Promise<User | undefined> {
    const row = await this.databaseService.db('users')
      .select('id', 'name', 'password')
      .where({ name })
      .first();

    if (!row) {
      return undefined;
    }

    return {
      id: row.id,
      name: row.name,
      password: row.password,
    };
  }

  async createOne({ name, password }: User): Promise<User> {
    const id = randomUUID();
    const newUser = { id, name, password };

    await this.databaseService.db('users').insert(newUser);

    return newUser;
  }
}
