import { Callback, Context } from 'aws-lambda';
import serverlessExpress from '@codegenie/serverless-express';
import express from 'express';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter } from '@nestjs/platform-express';

import { AppModule } from './app.module';
import { configureApplication } from './app.factory';

type LambdaProxyHandler = (
  event: unknown,
  context: Context,
  callback: Callback,
) => unknown;

let cachedServer: LambdaProxyHandler | undefined;

async function bootstrapServer(): Promise<LambdaProxyHandler> {
  if (cachedServer) {
    return cachedServer;
  }

  const expressApp = express();
  const nestApp = await NestFactory.create(
    AppModule,
    new ExpressAdapter(expressApp),
  );

  configureApplication(nestApp);

  await nestApp.init();

  cachedServer = serverlessExpress({ app: expressApp }) as LambdaProxyHandler;

  return cachedServer;
}

export const handler = async (
  event: unknown,
  context: Context,
  callback: Callback,
) => {
  const server = await bootstrapServer();

  return server(event, context, callback);
};
