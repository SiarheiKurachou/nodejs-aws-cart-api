import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Cart, CartStatuses } from '../models';
import { PutCartPayload } from 'src/order/type';
import { DatabaseService } from '../../database';

@Injectable()
export class CartService {
  constructor(private readonly databaseService: DatabaseService) {}

  async findByUserId(userId: string): Promise<Cart | undefined> {
    const cartRow = await this.databaseService.db('carts')
      .select('id', 'user_id', 'created_at', 'updated_at', 'status')
      .where({ user_id: userId })
      .first();

    if (!cartRow) {
      return undefined;
    }

    const itemRows = await this.databaseService.db('cart_items')
      .select(
        'product_id',
        'product_title',
        'product_description',
        'product_price',
        'count',
      )
      .where({ cart_id: cartRow.id });

    return {
      id: cartRow.id,
      user_id: cartRow.user_id,
      created_at: Number(cartRow.created_at),
      updated_at: Number(cartRow.updated_at),
      status: cartRow.status,
      items: itemRows.map((item) => ({
        product: {
          id: item.product_id,
          title: item.product_title,
          description: item.product_description,
          price: Number(item.product_price),
        },
        count: Number(item.count),
      })),
    };
  }

  async createByUserId(user_id: string): Promise<Cart> {
    const timestamp = Date.now();

    const userCart = {
      id: randomUUID(),
      user_id,
      created_at: timestamp,
      updated_at: timestamp,
      status: CartStatuses.OPEN,
      items: [],
    };

    await this.databaseService.db('carts').insert({
      id: userCart.id,
      user_id: userCart.user_id,
      created_at: userCart.created_at,
      updated_at: userCart.updated_at,
      status: userCart.status,
    });

    return userCart;
  }

  async findOrCreateByUserId(userId: string): Promise<Cart> {
    const userCart = await this.findByUserId(userId);

    if (userCart) {
      return userCart;
    }

    return this.createByUserId(userId);
  }

  async updateByUserId(userId: string, payload: PutCartPayload): Promise<Cart> {
    const userCart = await this.findOrCreateByUserId(userId);

    if (payload.count === 0) {
      await this.databaseService.db('cart_items')
        .where({ cart_id: userCart.id, product_id: payload.product.id })
        .delete();
    } else {
      await this.databaseService
        .db('cart_items')
        .insert({
          cart_id: userCart.id,
          product_id: payload.product.id,
          product_title: payload.product.title,
          product_description: payload.product.description,
          product_price: payload.product.price,
          count: payload.count,
        })
        .onConflict(['cart_id', 'product_id'])
        .merge({
          product_title: payload.product.title,
          product_description: payload.product.description,
          product_price: payload.product.price,
          count: payload.count,
        });
    }

    await this.databaseService.db('carts').where({ id: userCart.id }).update({
      updated_at: Date.now(),
    });

    return this.findOrCreateByUserId(userId);
  }

  async removeByUserId(userId: string): Promise<void> {
    const userCart = await this.findByUserId(userId);

    if (!userCart) {
      return;
    }

    await this.databaseService.db('cart_items').where({ cart_id: userCart.id }).delete();
    await this.databaseService.db('carts').where({ id: userCart.id }).update({
      updated_at: Date.now(),
    });
  }
}
