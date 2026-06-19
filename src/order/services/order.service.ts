import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Order } from '../models';
import { CreateOrderPayload, OrderStatus } from '../type';
import { DatabaseService } from '../../database';

@Injectable()
export class OrderService {
  constructor(private readonly databaseService: DatabaseService) {}

  async getAll(): Promise<Order[]> {
    const rows = await this.databaseService.db('orders')
      .select(
        'id',
        'user_id',
        'items',
        'cart_id',
        'address',
        'status_history',
        'total',
      )
      .orderBy('created_at', 'desc');

    return rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      items: row.items,
      cartId: row.cart_id,
      address: row.address,
      statusHistory: row.status_history,
      total: Number(row.total),
    }));
  }

  async findById(orderId: string): Promise<Order | undefined> {
    const row = await this.databaseService.db('orders')
      .select(
        'id',
        'user_id',
        'items',
        'cart_id',
        'address',
        'status_history',
        'total',
      )
      .where({ id: orderId })
      .first();

    if (!row) {
      return undefined;
    }

    return {
      id: row.id,
      userId: row.user_id,
      items: row.items,
      cartId: row.cart_id,
      address: row.address,
      statusHistory: row.status_history,
      total: Number(row.total),
    };
  }

  async create(data: CreateOrderPayload): Promise<Order> {
    const id = randomUUID() as string;
    const order: Order = {
      id,
      ...data,
      statusHistory: [
        {
          comment: '',
          status: OrderStatus.Open,
          timestamp: Date.now(),
        },
      ],
    };

    await this.databaseService.db('orders').insert({
      id,
      user_id: order.userId,
      items: order.items,
      cart_id: order.cartId,
      address: order.address,
      status_history: order.statusHistory,
      total: order.total,
      created_at: Date.now(),
    });

    return order;
  }

  // TODO add  type
  async update(orderId: string, data: Order): Promise<void> {
    const order = await this.findById(orderId);

    if (!order) {
      throw new Error('Order does not exist.');
    }

    await this.databaseService.db('orders').where({ id: orderId }).update({
      user_id: data.userId,
      items: data.items,
      cart_id: data.cartId,
      address: data.address,
      status_history: data.statusHistory,
      total: data.total,
    });
  }
}
