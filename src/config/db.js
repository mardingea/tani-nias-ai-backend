const mysql = require('mysql2/promise');
require('dotenv').config();

const dbPort = Number(process.env.DB_PORT) || 3306;
const useSsl = process.env.DB_SSL === 'true' || dbPort === 4000;

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: dbPort,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'db_tani_nias_ai',
  charset: 'utf8mb4',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  ...(useSsl ? { ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true } } : {}),
});

module.exports = pool;