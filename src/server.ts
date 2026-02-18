require('dotenv').config({ path: `.env.${process.env.NETWORK}.${process.env.NODE_ENV}` });

import express, { Request, json, Response } from 'express';
import cors from 'cors';
import { ActivityController } from './controllers/activityController';

const app = express();

app.use(json());
app.use(cors());
app.get('/', (req: Request, res: Response) => {
  return res.status(200).send('Server is running!');
});

// ? ==============================================================
// ? API ROUTES
// ? ==============================================================

app.get('/api/strategy-vault-apy/:address', async (req: Request, res: Response) => ActivityController.getAPYByStrategy(req, res));

app.get('/api/user/activity/:address', async (req: Request, res: Response) => ActivityController.getUserActivityByAddress(req, res));

app.get('/api/user/positions/:address', async (req: Request, res: Response) => ActivityController.getUserPositions(req, res));

app.get('/api/strategy/all', async (req: Request, res: Response) => ActivityController.getAllStrategyDetails(req, res));
// ==============================================================

const PORT = process.env.PORT as string;
app.listen(PORT, async () => {
  console.log(`>>>> Server is running on http://localhost:${PORT} 🟢`);
  await ActivityController.init();
  console.log('Initiated metrices!! 🚀');
});
