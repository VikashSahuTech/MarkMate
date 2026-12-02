import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { config } from './config.js';

export { createApp };

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  const app = createApp();
  app.listen(config.port, () => {
    process.stdout.write(`MarkMate running at http://localhost:${config.port}\n`);
  });
}
