#!/usr/bin/env node
'use strict';

require('dotenv').config();
const { Command } = require('commander');

const program = new Command();
program
  .name('ibe-task')
  .version('1.0.0')
  .description('IBE operational task runner — self-service CLI for hotel DB operations');

require('./tasks/chain-migrate').register(program);
require('./tasks/update-hotel-name').register(program);
require('./tasks/update-site-url').register(program);
require('./tasks/feature-toggle').register(program);

program.parseAsync(process.argv);
