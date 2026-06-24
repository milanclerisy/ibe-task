'use strict';

const { Sequelize } = require('sequelize');

function createPostgresDb() {
  return new Sequelize(
    process.env.DB_NAME,
    process.env.DB_USER,
    process.env.DB_PASSWORD,
    {
      host: process.env.DB_HOST,
      port: process.env.DB_PORT,
      dialect: 'postgres',
      logging: false,
    },
  );
}

function createMysqlDb() {
  return new Sequelize(
    process.env.MYSQL_DB_NAME,
    process.env.MYSQL_DB_USER,
    process.env.MYSQL_DB_PASSWORD,
    {
      host: process.env.MYSQL_DB_HOST,
      port: process.env.MYSQL_DB_PORT,
      dialect: 'mysql',
      logging: false,
    },
  );
}

module.exports = { createPostgresDb, createMysqlDb };
