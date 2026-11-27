import type { Database } from '../database/connection.js';

export type DbExecutor = Pick<Database, 'select' | 'insert' | 'update' | 'delete'>;