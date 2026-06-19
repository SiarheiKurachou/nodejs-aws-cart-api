import { INestApplication } from '@nestjs/common';

import helmet from 'helmet';

export function configureApplication(app: INestApplication): void {
  app.enableCors({
    origin: (req, callback) => callback(null, true),
  });

  app.use(helmet());
}
