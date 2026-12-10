#!/usr/bin/env node

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import * as p from '@clack/prompts';
import { isLive } from './probe.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const scenariosDir = path.resolve(__dirname, 'scenarios');

const TEST_LABELS = {
  '01-normal-load-100-users-2min.js': '0-100 Users for 2 Min (Baseline & Warmup)',
  '02-stress-600-users-3min.js': '0-600 Users for 3 Min (Stress Test)',
  '03-breakpoint-1000-users-1min.js': '0-1,000 Users for 1 Min (Breakpoint Capacity)',
  '04-breakpoint-3000-users-2min.js': '0-3,000 Users for 2 Min (High Saturation)',
  '05-breakpoint-5000-users-1min.js': '0-5,000 Users for 1 Min (Extreme Limit)',
  '06-breakpoint-8000-users-1min.js': '0-8,000 Users for 1 Min (Super Extreme)',
  '07-breakpoint-10000-users-1min.js': '0-10,000 Users for 1 Min (Breakpoint)',
};

const stopIfCancel = (value) => {
  if (p.isCancel(value)) {
    p.cancel('Benchmark cancelled.');
    process.exit(0);
  }
  return value;
};

const printHelp = () => {
  console.log(`
\x1b[1m\x1b[36m============================================================
              E-COMMERCE K6 BENCHMARK RUNNER
============================================================\x1b[0m

Run standardized load tests against your E-Commerce API.

\x1b[1mUSAGE:\x1b[0m
  npm run bench                  # Interactive terminal picker (Clack UI)
  npm run bench -- -t 01         # Run scenario 01 directly
  npm run bench -- -t 03 -p      # Run scenario 03 and stream to Prometheus

\x1b[1mOPTIONS:\x1b[0m
  -t, --test <name/prefix>       Test scenario (e.g. 01, 02, 03, 04, 05)
  -u, --url <url>                Target server URL (default: http://localhost)
  -e, --encoding <enc>           Accept-Encoding header (identity | gzip | br | none)
  -p, --prometheus               Stream metrics to Prometheus Remote Write
  --prometheus-url <url>         Remote write URL (default: http://localhost:9090/api/v1/write)
  -h, --help                     Show this help message
`);
};

async function main() {
  const optionsConfig = {
    test: { type: 'string', short: 't' },
    url: { type: 'string', short: 'u', default: 'http://localhost' },
    encoding: { type: 'string', short: 'e', default: 'identity' },
    prometheus: { type: 'boolean', short: 'p', default: false },
    'prometheus-url': { type: 'string', default: 'http://localhost:9090/api/v1/write' },
    help: { type: 'boolean', short: 'h', default: false },
  };

  let values;
  try {
    const parsed = parseArgs({ options: optionsConfig, allowPositionals: true });
    values = parsed.values;
  } catch (err) {
    console.error(`\x1b[31mError: ${err.message}\x1b[0m\n`);
    printHelp();
    process.exit(1);
  }

  if (values.help) {
    printHelp();
    process.exit(0);
  }

  let selectedTest = values.test;
  let targetUrl = values.url;
  let encoding = values.encoding;
  if (encoding === 'brotli') {
    encoding = 'br';
  } else if (encoding === 'none') {
    encoding = 'identity';
  }
  let usePrometheus = values.prometheus;
  let prometheusUrl = values['prometheus-url'];

  const isInteractive = !selectedTest;

  if (isInteractive) {
    p.intro('⚡ E-Commerce K6 Benchmark Runner');

    selectedTest = stopIfCancel(
      await p.select({
        message: 'Which load test scenario do you want to run?',
        options: Object.entries(TEST_LABELS).map(([file, label]) => ({
          value: file,
          label,
        })),
      })
    );

    const s = p.spinner();
    s.start(`Probing target server at ${targetUrl}...`);
    const live = await isLive(targetUrl);
    if (live) {
      s.stop(`Target server at ${targetUrl} is live and reachable!`);
    } else {
      s.stop(`⚠️  Target server at ${targetUrl} is not responding.`);
      const proceed = stopIfCancel(
        await p.confirm({
          message: 'Server appears offline. Do you still want to continue with the test?',
          initialValue: false,
        })
      );
      if (!proceed) {
        p.outro('Start your API server with "npm start" and run "npm run bench" again.');
        process.exit(0);
      }
    }

    encoding = stopIfCancel(
      await p.select({
        message: 'HTTP Accept-Encoding (Compression):',
        options: [
          { value: 'identity', label: 'None (No compression)' },
          { value: 'gzip', label: 'Gzip' },
          { value: 'br', label: 'Brotli' },
        ],
      })
    );

    const isBreakpoint =
      selectedTest.includes('breakpoint') ||
      selectedTest.includes('03') ||
      (TEST_LABELS[selectedTest] && TEST_LABELS[selectedTest].includes('Breakpoint'));

    if (isBreakpoint) {
      p.note(
        'For breakpoint tests, keep Prometheus OFF to avoid monitoring overhead. Use it only for 100-user baseline tests.'
      );
    }

    usePrometheus = stopIfCancel(
      await p.confirm({
        message: 'Stream live test metrics to Prometheus Remote Write?',
        initialValue: false,
      })
    );
  } else {
    // Resolve shorthand test names like "01", "02", "03"
    const match = Object.keys(TEST_LABELS).find(
      (k) => k === selectedTest || k.startsWith(selectedTest)
    );
    if (match) {
      selectedTest = match;
    } else {
      console.error(`\x1b[31m[Error] Unknown test scenario: '${selectedTest}'\x1b[0m`);
      console.error(`Available options: ${Object.keys(TEST_LABELS).join(', ')}`);
      process.exit(1);
    }
  }

  const scriptPath = path.join(scenariosDir, selectedTest);

  if (!isInteractive && (selectedTest.includes('breakpoint') || selectedTest.includes('03')) && usePrometheus) {
    p.note(
      'For breakpoint tests, keep Prometheus OFF to avoid monitoring overhead. Use it only for 100-user baseline tests.'
    );
  }

  p.note(
    `Scenario:    ${TEST_LABELS[selectedTest] || selectedTest}
Target:      ${targetUrl}
Compression: ${encoding}
Prometheus:  ${usePrometheus ? `Enabled (${prometheusUrl})` : 'Disabled'}`,
    'Executing Benchmark'
  );

  const k6Args = ['run'];

  if (usePrometheus) {
    k6Args.push('-o', 'experimental-prometheus-rw');
  }

  k6Args.push('-e', `BASE_URL=${targetUrl}`);
  k6Args.push('-e', `URL=${targetUrl}`);
  k6Args.push('-e', `ENCODING=${encoding}`);
  k6Args.push(scriptPath);

  const env = {
    ...process.env,
    ...(usePrometheus ? { K6_PROMETHEUS_REMOTE_WRITE_URL: prometheusUrl } : {}),
  };

  const child = spawn('k6', k6Args, {
    stdio: 'inherit',
    env,
  });

  child.on('error', (err) => {
    if (err.code === 'ENOENT') {
      p.cancel("Error: 'k6' binary not found. Install k6 via 'brew install k6'.");
    } else {
      p.cancel(`Execution failed: ${err.message}`);
    }
    process.exit(1);
  });

  child.on('exit', (code) => {
    if (code === 0) {
      p.outro('✓ Benchmark completed successfully!');
    } else {
      p.cancel(`Benchmark ended with exit code ${code}`);
    }
    process.exit(code ?? 0);
  });
}

main();
