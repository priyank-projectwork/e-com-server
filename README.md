# E-Commerce Products REST API Server

A Node.js and Express server connected to MongoDB serving a Flipkart fashion products dataset with 30,000 items.

## Features

- **Redis Cache-Aside Layer**: In-memory caching for product lists and item detail lookups with `X-Cache` hit/miss headers, fast circuit-breaker timeouts, and fail-open resilience.
- **Selective Gzip Compression**: Transparent HTTP response compression strictly applied when requested via `Accept-Encoding: gzip` (saving 75%-85% network bandwidth) and bypassed when identity/uncompressed is chosen.
- **MongoDB Seeding Script**: Efficiently streams and inserts 30,000 items in batches, creates indexes, and verifies integrity.
- **Cursor-Paginated Products API**: `GET /api/products` with configurable `limit` and `cursor`, filtering by brand, category, subcategory, and full-text search.
- **Single Product API**: `GET /api/products/:id` supporting lookup by both UUID `_id` and Flipkart `pid`.
- **Pre-configured Postman Collection**: `postman_collection.json` ready for instant import and testing.
- **Automated Test Suite**: `npm test` runs comprehensive integration tests against a live server instance.

---

## Prerequisites

1. **Node.js**: v18+ (tested on Node v24)
2. **MongoDB**: Running at `mongodb://localhost:27017`
3. **Redis**: Running at `redis://localhost:6379` (e.g. `ecommerce-cache-redis` container)

---

## Quick Start

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
A `.env` file is already created:
```env
PORT=4000
MONGODB_URI=mongodb://localhost:27017/ecommerce
REDIS_URL=redis://localhost:6379
NODE_ENV=development
```

### 3. Seed MongoDB
Run the database seed script to import all 30,000 products from `flipkart_fashion_products_dataset.json`:
```bash
npm run seed
```

### 4. Start the Server
- Development mode (with auto-reload):
  ```bash
  npm run dev
  ```
- Single process production mode:
  ```bash
  npm start
  ```
- Production Cluster Mode with PM2 (4 Worker Instances):
  ```bash
  npm run pm2:start     # Launch 4-instance cluster
  npm run pm2:status    # Check cluster health
  npm run pm2:logs      # View merged log output
  npm run pm2:reload    # Zero-downtime rolling restart
  npm run pm2:stop      # Stop cluster
  npm run pm2:delete    # Delete cluster instances from PM2 registry
  ```

### 5. Run Verification Tests
```bash
npm test
```

---

## API Documentation

### 1. Get Products (Cursor-Based Pagination & Full-Text Search)
- **URL**: `GET /api/products`
- **Query Parameters**:
  - `limit` *(optional, integer, default: 10, max: 100)*: Number of items per page.
  - `cursor` *(optional, string)*: `_id` of the last seen product for O(1) index-seek pagination.
  - `search` *(optional, string)*: Full-text search using MongoDB Text Index (`title`, `brand`, `description`), sorted by textScore relevance.
  - `brand` *(optional, string)*: Filter by brand name (e.g., `York`).
  - `category` *(optional, string)*: Filter by category (e.g., `Clothing and Accessories`).
  - `sub_category` *(optional, string)*: Filter by sub-category (e.g., `Bottomwear`).
  - `out_of_stock` *(optional, boolean)*: `true` or `false`.
  - `page` *(optional, legacy)*: Safely ignored for backward compatibility.

**Sample Request (Initial Page)**:
```bash
curl -X GET "http://localhost:4000/api/products?limit=2"
```

**Sample Response**:
```json
{
  "success": true,
  "pagination": {
    "limit": 2,
    "hasNextPage": true,
    "nextCursor": "fa8e22d6-c0b6-5229-bb9e-ad52eda39a0b",
    "total": 30000
  },
  "data": [
    {
      "_id": "fa8e22d6-c0b6-5229-bb9e-ad52eda39a0a",
      "actual_price": "2,999",
      "average_rating": "3.9",
      "brand": "York",
      "category": "Clothing and Accessories",
      "crawled_at": "02/10/2021, 20:11:51",
      "description": "Yorker trackpants made from 100% rich combed cotton...",
      "discount": "69% off",
      "images": [
        "https://rukminim1.flixcart.com/image/128/128/jr3t5e80/track-pant/z/y/n/m-1005combo2-yorker-original-imafczg3xfh5qqd4.jpeg?q=70"
      ],
      "out_of_stock": false,
      "pid": "TKPFCZ9EA7H5FYZH",
      "product_details": [
        { "Style Code": "1005COMBO2" },
        { "Closure": "Elastic" }
      ],
      "seller": "Shyam Enterprises",
      "selling_price": "921",
      "sub_category": "Bottomwear",
      "title": "Solid Men Multicolor Track Pants",
      "url": "https://www.flipkart.com/..."
    }
  ]
}
```

**Sample Request (Next Page via Cursor)**:
```bash
curl -X GET "http://localhost:4000/api/products?cursor=fa8e22d6-c0b6-5229-bb9e-ad52eda39a0b&limit=2"
```

**Sample Request (Text Search)**:
```bash
curl -X GET "http://localhost:4000/api/products?search=shirt&limit=5"
```

---

### 2. Get Single Product
- **URL**: `GET /api/products/:id`
- **Path Variable**:
  - `id`: Unique identifier (accepts UUID `_id` or product `pid`).

**Sample Request**:
```bash
curl -X GET "http://localhost:4000/api/products/fa8e22d6-c0b6-5229-bb9e-ad52eda39a0a"
```
Or by PID:
```bash
curl -X GET "http://localhost:4000/api/products/TKPFCZ9EA7H5FYZH"
```

**Sample Success Response (200 OK)**:
```json
{
  "success": true,
  "data": {
    "_id": "fa8e22d6-c0b6-5229-bb9e-ad52eda39a0a",
    "title": "Solid Men Multicolor Track Pants",
    "brand": "York",
    "selling_price": "921",
    "actual_price": "2,999",
    "pid": "TKPFCZ9EA7H5FYZH"
  }
}
```

**Sample Not Found Response (404 Not Found)**:
```json
{
  "success": false,
  "message": "Product with ID 'invalid-id' was not found"
}
```

---

### 3. Health Check
- **URL**: `GET /health` or `GET /api/health`

**Sample Response**:
```json
{
  "status": "ok",
  "uptime": 12.34
}
```


---

## Load Testing with Grafana k6

### 1. Interactive Benchmark Suite (`bench/`) *(Matching System Design Journey)*

A standardized, interactive benchmark harness built with `@clack/prompts` and graduated k6 test stages (matching `system-design-journey`):

```bash
# Launch interactive terminal UI:
npm run bench

# Or directly run a specific test scenario:
npm run bench -- -t 01          # 0-100 Users for 2 Min (Baseline)
npm run bench -- -t 02          # 0-600 Users for 3 Min (Stress)
npm run bench -- -t 03          # 0-1,000 Users for 1 Min (Breakpoint)
npm run bench -- -t 03 -p       # Stream metrics to Prometheus Remote Write
```

Available graduated scenarios in `bench/scenarios/`:
- **`01-normal-load-100-users-2min.js`**: Baseline & warm-up profile (0 to 100 users).
- **`02-stress-600-users-3min.js`**: Stress load scaling from 100 to 600 concurrent users.
- **`03-breakpoint-1000-users-1min.js`**: High-concurrency breakpoint test (up to 1,000 users).
- **`04-breakpoint-3000-users-2min.js`**: Extreme saturation test (up to 3,000 users).
- **`05-breakpoint-5000-users-1min.js`**: Server limit breakpoint test (up to 5,000 users).

---

### 2. Standalone k6 Scripts (`k6/`)
- **`k6/production-load-test.js`** *(Recommended for Max Concurrency)*: Production-grade capacity & breakpoint test with **ZERO SLEEP**. Uses dynamic `setup()` to pre-fetch real IDs and continuously benchmarks throughput up to 1,000 concurrent users to determine maximum server capacity.
- **`k6/load-test.js`**: Multi-stage simulation with realistic user think times (0.5s - 1.5s).
- **`k6/smoke-test.js`**: Quick sanity check (2 VUs for 10s).
- **`k6/stress-test.js`**: Stress test ramping up to 180 concurrent users.

### 1. Run Tests with Custom Users and Duration (CLI)

Use the built-in CLI runner to specify any number of users and time limits on the fly:

```bash
# Run 25 users for 45 seconds:
npm run load-test -- -u 25 -d 45s

# Run 50 users for 2 minutes:
npm run load-test -- -u 50 -d 2m

# Run 100 users for 5 minutes with a 30-second ramp-up:
npm run load-test -- -u 100 -d 5m -r 30s

# Run 50 users and stream metrics directly to Prometheus:
npm run load-test -- -u 50 -d 1m -p

# Interactive mode (prompts you for users & duration):
npm run load-test
```

#### CLI Options:
| Option | Shortcut | Default | Description |
| :--- | :--- | :--- | :--- |
| `--users` | `-u` | `10` | Number of concurrent virtual users (VUs) |
| `--duration` | `-d` | `30s` | Test duration (e.g. `15s`, `30s`, `1m`, `5m`, `10m`) |
| `--ramp` | `-r` | *none* | Optional ramp-up duration |
| `--script` | `-s` | `load` | Scenario: `load`, `smoke`, or `stress` |
| `--url` | | `http://localhost` | Target API base URL |
| `--prometheus` | `-p` | `false` | Stream test execution metrics to Prometheus Remote Write |
| `--interactive`| `-i` | | Wizard mode prompting for options |
| `--help` | `-h` | | Display help menu |

---

### 2. Pre-configured Test Presets

### 2. Stream k6 Metrics to Prometheus & Grafana

k6 includes native Prometheus Remote Write output (`experimental-prometheus-rw`). To send test execution metrics directly into Prometheus:

```bash
K6_PROMETHEUS_REMOTE_WRITE_URL=http://localhost:9090/api/v1/write \
k6 run -o experimental-prometheus-rw k6/load-test.js
```

> **Note**: Ensure Prometheus is started with `--web.enable-remote-write-receiver`.

### 3. Server-Side Prometheus Monitoring

The server exposes Prometheus metrics at `http://localhost:4000/metrics` using `prom-client`:
- `http_request_duration_seconds`: Histogram of endpoint response times partitioned by route, method, and HTTP status code.
- `http_requests_total`: Total request counter.
- Node.js runtime metrics: Event loop lag, memory RSS/heap, CPU usage, GC durations.

**Prometheus Scrape Configuration (`prometheus.yml`)**:
```yaml
scrape_configs:
  - job_name: 'ecom-server'
    scrape_interval: 5s
    static_configs:
      - targets: ['localhost:4000']
```

### 4. Recommended Grafana Dashboards
- **k6 Load Testing Dashboard**: Import Dashboard ID **`18030`** or **`19665`** in Grafana.
- **Node.js Application Dashboard**: Import Dashboard ID **`11159`** for live server CPU, memory, and HTTP metrics.
