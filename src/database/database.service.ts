import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import knex, { Knex } from 'knex';
import {
  GetSecretValueCommand,
  SecretsManagerClient,
} from '@aws-sdk/client-secrets-manager';

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private knexClient: Knex | undefined;

  constructor(private readonly configService: ConfigService) {}

  get db(): Knex {
    if (!this.knexClient) {
      throw new Error('Database client has not been initialized');
    }

    return this.knexClient;
  }

  async onModuleInit(): Promise<void> {
    const connectionConfig = await this.resolveConnectionConfig();

    this.knexClient = knex({
      client: 'pg',
      connection: connectionConfig,
      pool: {
        min: 0,
        max: 10,
      },
    });

    await this.knexClient.raw('select 1');
    await this.ensureSchema();
    this.logger.log('PostgreSQL connection initialized');
  }

  async onModuleDestroy(): Promise<void> {
    if (this.knexClient) {
      await this.knexClient.destroy();
    }
  }

  private async resolveConnectionConfig(): Promise<Record<string, unknown>> {
    const secretValues = await this.loadSecretValues();
    const host =
      this.configService.get<string>('DB_HOST') ?? secretValues.host ?? '127.0.0.1';
    const portRaw =
      this.configService.get<string>('DB_PORT') ?? secretValues.port ?? '5432';
    const user =
      this.configService.get<string>('DB_USER') ??
      secretValues.username ??
      'postgres';
    const password =
      this.configService.get<string>('DB_PASSWORD') ??
      secretValues.password ??
      'postgres';
    const database =
      this.configService.get<string>('DB_NAME') ??
      secretValues.dbname ??
      'cartapi';

    return {
      host,
      port: Number(portRaw),
      user,
      password,
      database,
      ssl:
        this.configService.get<string>('DB_SSL', 'false') === 'true'
          ? { rejectUnauthorized: false }
          : false,
    };
  }

  private async loadSecretValues(): Promise<Record<string, string>> {
    const secretArn = this.configService.get<string>('DB_SECRET_ARN');

    if (!secretArn) {
      return {};
    }

    const region =
      this.configService.get<string>('AWS_REGION') ??
      this.configService.get<string>('CDK_DEFAULT_REGION') ??
      'us-east-1';

    const client = new SecretsManagerClient({ region });
    const secret = await client.send(
      new GetSecretValueCommand({ SecretId: secretArn }),
    );

    const secretString = secret.SecretString;

    if (!secretString) {
      return {};
    }

    try {
      return JSON.parse(secretString) as Record<string, string>;
    } catch {
      this.logger.warn('Failed to parse DB secret JSON, falling back to env vars');
      return {};
    }
  }

  private async ensureSchema(): Promise<void> {
    const hasUsers = await this.knexClient.schema.hasTable('users');

    if (!hasUsers) {
      await this.knexClient.schema.createTable('users', (table) => {
        table.uuid('id').primary();
        table.string('name').notNullable().unique();
        table.string('password').notNullable();
      });
    }

    const hasCarts = await this.knexClient.schema.hasTable('carts');

    if (!hasCarts) {
      await this.knexClient.schema.createTable('carts', (table) => {
        table.uuid('id').primary();
        table.uuid('user_id').notNullable().unique();
        table.bigint('created_at').notNullable();
        table.bigint('updated_at').notNullable();
        table.string('status').notNullable();
      });
    }

    const hasCartItems = await this.knexClient.schema.hasTable('cart_items');

    if (!hasCartItems) {
      await this.knexClient.schema.createTable('cart_items', (table) => {
        table.increments('id').primary();
        table.uuid('cart_id').notNullable();
        table.string('product_id').notNullable();
        table.string('product_title').notNullable();
        table.text('product_description').notNullable();
        table.integer('product_price').notNullable();
        table.integer('count').notNullable();

        table.unique(['cart_id', 'product_id']);
      });
    }

    const hasOrders = await this.knexClient.schema.hasTable('orders');

    if (!hasOrders) {
      await this.knexClient.schema.createTable('orders', (table) => {
        table.uuid('id').primary();
        table.uuid('user_id').notNullable();
        table.uuid('cart_id').notNullable();
        table.integer('total').notNullable();
        table.jsonb('items').notNullable();
        table.jsonb('address').notNullable();
        table.jsonb('status_history').notNullable();
        table.bigint('created_at').notNullable();
      });
    }
  }
}
