#!/usr/bin/env node
import 'source-map-support/register';

import * as cdk from 'aws-cdk-lib';

import { CartApiLambdaStack } from '../lib/cart-api-lambda-stack';

const app = new cdk.App();

new CartApiLambdaStack(app, 'epam-shop-cart-api-stack', {
  stackName: process.env.CART_API_STACK_NAME ?? 'epam-shop-cart-api-stack',
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION,
  },
});
