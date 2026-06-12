import { Test, TestingModule } from '@nestjs/testing';
import { CartController } from './cart.controller';
import { CartService } from './services';
import { OrderService } from '../order';

describe('CartController', () => {
  let controller: CartController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [CartController],
      providers: [
        {
          provide: CartService,
          useValue: {
            findOrCreateByUserId: jest.fn(),
            updateByUserId: jest.fn(),
            removeByUserId: jest.fn(),
            findByUserId: jest.fn(),
          },
        },
        {
          provide: OrderService,
          useValue: {
            create: jest.fn(),
            getAll: jest.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get<CartController>(CartController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
