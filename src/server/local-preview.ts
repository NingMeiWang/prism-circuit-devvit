import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.PRISM_LOCAL_PREVIEW = '1';

const { createPrismApp } = await import('./index.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.resolve(__dirname, '../../dist/client');
const port = Number(process.env.PORT || 3381);

const app = createPrismApp();
app.use(express.static(clientDist));
app.get('*', (_req, res) => {
  res.sendFile(path.join(clientDist, 'index.html'));
});

app.listen(port, () => {
  console.log(`PRISM CIRCUIT local preview running at http://localhost:${port}`);
});
