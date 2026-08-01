#!/usr/bin/env node

import { LogLevel } from '@jd/iram-dom-pointer-shared/logger';
import start from './start';
import logger from './logger';
import parsePort from './utils/port';
import { config } from './config';

function parseArgv(argv: string[]): { port: number } {
  let { port } = config.websocket;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--port' || arg === '-p') {
      port = parsePort(argv[i + 1]);
      i += 1;
    } else if (arg === '--silent' || arg === '-s') {
      logger.setEnabled(false);
    } else if (arg === '--log-level' || arg === '-l') {
      const level = (argv[i + 1] || '').toLowerCase();
      const map: Record<string, LogLevel> = {
        debug: LogLevel.DEBUG,
        info: LogLevel.INFO,
        warn: LogLevel.WARN,
        error: LogLevel.ERROR,
      };
      if (map[level] !== undefined) logger.setLevel(map[level]);
      i += 1;
    }
  }
  return { port };
}

start(parseArgv(process.argv.slice(2)));
