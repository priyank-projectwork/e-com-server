#!/usr/bin/env node

/**
 * Interactive & Parameterized CLI Runner for Grafana k6 Load Testing
 * 
 * Usage Examples:
 *   node scripts/run-load-test.js -u 20 -d 1m
 *   node scripts/run-load-test.js --users 50 --duration 2m --ramp 30s
 *   node scripts/run-load-test.js -u 10 -d 30s --prometheus
 *   node scripts/run-load-test.js (interactive mode)
 */

const { spawn } = require('child_process');
const { parseArgs } = require('util');
const path = require('path');
const http = require('http');
const readline = require('readline');

// CLI options schema
const optionsConfig = {
  users: { type: 'string', short: 'u' },
  duration: { type: 'string', short: 'd' },
  ramp: { type: 'string', short: 'r' },
  script: { type: 'string', short: 's', default: 'production' },
  url: { type: 'string', default: 'http://localhost' },
  prometheus: { type: 'boolean', short: 'p', default: false },
  'prometheus-url': { type: 'string', default: 'http://localhost:9090/api/v1/write' },
  interactive: { type: 'boolean', short: 'i', default: false },
  help: { type: 'boolean', short: 'h', default: false },
};

function printHelp() {
  console.log(`
\x1b[1m\x1b[36m============================================================
              K6 LOAD TESTING CLI RUNNER
============================================================\x1b[0m

Run load tests with custom numbers of users and durations against your E-Commerce API.

\x1b[1mOPTIONS:\x1b[0m
  \x1b[33m-u, --users <num>\x1b[0m            Number of concurrent virtual users (VUs) (e.g. 10, 50, 100)
  \x1b[33m-d, --duration <time>\x1b[0m        Duration of the test (e.g. 30s, 1m, 5m, 10m)
  \x1b[33m-r, --ramp <time>\x1b[0m            Optional ramp-up duration before sustained load (e.g. 15s)
  \x1b[33m-s, --script <name>\x1b[0m          Test scenario script (production | load | smoke | stress) [default: production]
  \x1b[33m--url <url>\x1b[0m                  Target API base URL [default: http://localhost]
  \x1b[33m-p, --prometheus\x1b[0m             Stream metrics to Prometheus Remote Write
  \x1b[33m--prometheus-url <url>\x1b[0m       Prometheus remote-write endpoint [default: http://localhost:9090/api/v1/write]
  \x1b[33m-i, --interactive\x1b[0m            Prompt interactively for users and duration
  \x1b[33m-h, --help\x1b[0m                   Show this help message

\x1b[1mEXAMPLES:\x1b[0m
  \x1b[32m# Run 25 users for 45 seconds:\x1b[0m
  npm run load-test -- -u 25 -d 45s

  \x1b[32m# Run 100 users for 2 minutes with a 30s ramp-up:\x1b[0m
  npm run load-test -- -u 100 -d 2m -r 30s

  \x1b[32m# Run 50 users and stream metrics to Prometheus:\x1b[0m
  npm run load-test -- -u 50 -d 1m -p

  \x1b[32m# Interactive wizard:\x1b[0m
  npm run load-test
`);
}

// Ask user question via readline
function ask(rl, question, defaultValue) {
  return new Promise((resolve) => {
    rl.question(`\x1b[36m? \x1b[1m${question}\x1b[0m [${defaultValue}]: `, (answer) => {
      resolve(answer.trim() || defaultValue);
    });
  });
}

// Check if target server is running
function checkServerHealth(targetUrl) {
  return new Promise((resolve) => {
    try {
      const url = new URL('/health', targetUrl);
      const req = http.get(url.toString(), { timeout: 1500 }, (res) => {
        resolve(res.statusCode === 200);
      });
      req.on('error', () => resolve(false));
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
    } catch {
      resolve(false);
    }
  });
}

async function main() {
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

  let users = values.users;
  let duration = values.duration;
  let ramp = values.ramp || '';
  let script = values.script || 'load';
  let targetUrl = values.url || 'http://localhost:4000';
  let usePrometheus = values.prometheus || false;
  let prometheusUrl = values['prometheus-url'] || 'http://localhost:9090/api/v1/write';

  // If no users or duration specified and not non-interactive, prompt interactively
  const isInteractive = values.interactive || (!values.users && !values.duration);

  if (isInteractive) {
    console.log(`\n\x1b[1m\x1b[35m=== K6 Load Test Configuration Wizard ===\x1b[0m\n`);
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    try {
      users = await ask(rl, 'Number of concurrent virtual users (VUs)', users || '10');
      duration = await ask(rl, 'Duration (e.g. 15s, 30s, 1m, 2m, 5m)', duration || '30s');
      ramp = await ask(rl, 'Ramp-up time (optional, e.g. 10s or press Enter to skip)', ramp || '');
      targetUrl = await ask(rl, 'Target API base URL', targetUrl);
      const promAnswer = await ask(rl, 'Stream metrics to Prometheus? (y/N)', usePrometheus ? 'y' : 'N');
      usePrometheus = promAnswer.toLowerCase().startsWith('y');
    } finally {
      rl.close();
    }
  } else {
    users = users || '10';
    duration = duration || '30s';
  }

  // Validate users
  const parsedUsers = parseInt(users, 10);
  if (isNaN(parsedUsers) || parsedUsers <= 0) {
    console.error(`\x1b[31m[Error] Invalid users value: '${users}'. Must be a positive integer.\x1b[0m`);
    process.exit(1);
  }

  // Determine script path
  let scriptFile;
  if (script === 'smoke') {
    scriptFile = path.resolve(__dirname, '../k6/smoke-test.js');
  } else if (script === 'stress') {
    scriptFile = path.resolve(__dirname, '../k6/stress-test.js');
  } else if (script === 'load') {
    scriptFile = path.resolve(__dirname, '../k6/load-test.js');
  } else {
    // Default to production high-performance capacity script
    scriptFile = path.resolve(__dirname, '../k6/production-load-test.js');
  }

  // Check server health
  console.log(`\n\x1b[90mChecking server status at ${targetUrl}...\x1b[0m`);
  const isHealthy = await checkServerHealth(targetUrl);
  if (!isHealthy) {
    console.warn(`\x1b[33m⚠️  Warning: Target server at ${targetUrl} does not appear to be running or responding.`);
    console.warn(`   Make sure you started your API server in another terminal (e.g. 'npm start')!\x1b[0m\n`);
  } else {
    console.log(`\x1b[32m✓ Server is healthy and reachable.\x1b[0m\n`);
  }

  // Display test run summary
  console.log(`\x1b[1m\x1b[36m============================================================`);
  console.log(`                 K6 LOAD TEST SUMMARY                       `);
  console.log(`============================================================\x1b[0m`);
  console.log(`  \x1b[1mConcurrent Users (VUs):\x1b[0m   \x1b[33m${parsedUsers}\x1b[0m`);
  console.log(`  \x1b[1mTest Duration:\x1b[0m            \x1b[33m${duration}\x1b[0m`);
  if (ramp) {
    console.log(`  \x1b[1mRamp-Up Duration:\x1b[0m         \x1b[33m${ramp}\x1b[0m`);
  }
  console.log(`  \x1b[1mTarget Base URL:\x1b[0m          \x1b[32m${targetUrl}\x1b[0m`);
  console.log(`  \x1b[1mScript:\x1b[0m                   \x1b[90m${path.basename(scriptFile)}\x1b[0m`);
  console.log(`  \x1b[1mPrometheus Export:\x1b[0m        \x1b[${usePrometheus ? '32mEnabled' : '90mDisabled'}\x1b[0m`);
  if (usePrometheus) {
    console.log(`  \x1b[1mPrometheus URL:\x1b[0m           \x1b[32m${prometheusUrl}\x1b[0m`);
  }
  console.log(`\x1b[1m\x1b[36m============================================================\x1b[0m\n`);

  // Build k6 arguments
  const k6Args = ['run'];

  if (usePrometheus) {
    k6Args.push('-o', 'experimental-prometheus-rw');
  }

  // Pass environment variables to k6
  k6Args.push('-e', `VUS=${parsedUsers}`);
  k6Args.push('-e', `DURATION=${duration}`);
  if (ramp) {
    k6Args.push('-e', `RAMP=${ramp}`);
  }
  k6Args.push('-e', `BASE_URL=${targetUrl}`);

  k6Args.push(scriptFile);

  const env = {
    ...process.env,
    ...(usePrometheus ? { K6_PROMETHEUS_REMOTE_WRITE_URL: prometheusUrl } : {}),
  };

  console.log(`\x1b[90mExecuting: k6 ${k6Args.join(' ')}\x1b[0m\n`);

  // Spawn k6 process with inherited stdio
  const k6Process = spawn('k6', k6Args, {
    stdio: 'inherit',
    env,
  });

  k6Process.on('error', (err) => {
    if (err.code === 'ENOENT') {
      console.error(`\x1b[31m[Error] 'k6' command not found. Please ensure k6 is installed on your PATH.\x1b[0m`);
    } else {
      console.error(`\x1b[31m[Error] Failed to start k6: ${err.message}\x1b[0m`);
    }
    process.exit(1);
  });

  k6Process.on('close', (code) => {
    if (code === 0) {
      console.log(`\n\x1b[32m✓ Load test completed successfully!\x1b[0m`);
    } else {
      console.log(`\n\x1b[31m✗ Load test ended with exit code ${code}.\x1b[0m`);
    }
    process.exit(code || 0);
  });
}

main();
