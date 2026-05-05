# arcgis-tilejson-rewriter

A Cloudflare Worker that proxies and rewrites ArcGIS Vector Tile style JSON and
TileJSON responses so that they work with MapLibre GL JS and other
Mapbox-compatible mapping libraries.

## Features

- **`?style=<url>`** – Fetches a MapLibre/Mapbox style JSON and rewrites every
  source `url` to be proxied through this worker using the `?tilejson=`
  endpoint.
- **`?tilejson=<url>`** – Fetches an ArcGIS TileJSON and converts all relative
  URLs (`tiles`, `grids`, `data`, `defaultStyles`) to absolute URLs.
- Results are **cached** in the Cloudflare edge cache for one hour.
- CORS headers (`Access-Control-Allow-Origin: *`) are added to all responses.

## Usage

### Rewrite a style

```
https://<your-worker>/?style=https://vector.services.geodataonline.no/arcgis/rest/services/GeocacheVector/GeocacheNordenGraatone_WM/VectorTileServer/resources/styles/root.json
```

The worker fetches the style JSON and rewrites every source's `url` property
so tile requests pass through the worker. For example a source like:

```json
"esri": {
  "type": "vector",
  "url": "https://vector.services.geodataonline.no/arcgis/rest/services/GeocacheVector/GeocacheGraatone_WM/VectorTileServer/"
}
```

becomes:

```json
"esri": {
  "type": "vector",
  "url": "https://<your-worker>/?tilejson=https%3A%2F%2Fvector.services.geodataonline.no%2Farcgis%2Frest%2Fservices%2FGeocacheVector%2FGeocacheGraatone_WM%2FVectorTileServer%2F"
}
```

### Rewrite a TileJSON

```
https://<your-worker>/?tilejson=https://vector.services.geodataonline.no/arcgis/rest/services/GeocacheVector/GeocacheGraatone_WM/VectorTileServer/
```

The worker fetches the TileJSON and converts all relative URLs to absolute
URLs. For example:

```json
{
  "defaultStyles": "/resources/styles",
  "tiles": ["/tile/{z}/{y}/{x}.pbf"]
}
```

becomes:

```json
{
  "defaultStyles": "https://vector.services.geodataonline.no/arcgis/rest/services/GeocacheVector/GeocacheGraatone_WM/VectorTileServer/resources/styles",
  "tiles": ["https://vector.services.geodataonline.no/arcgis/rest/services/GeocacheVector/GeocacheGraatone_WM/VectorTileServer/tile/{z}/{y}/{x}.pbf"]
}
```

## Development

### Prerequisites

- [Node.js](https://nodejs.org/) (v18 or later)
- A [Cloudflare account](https://dash.cloudflare.com/sign-up) (free tier works)

### Install dependencies

```bash
npm install
```

### Run locally

```bash
npm run dev
```

This starts the worker on `http://localhost:8787` using [Wrangler](https://developers.cloudflare.com/workers/wrangler/).

### Run tests

```bash
npm test
```

## Deployment

### 1. Authenticate with Cloudflare

```bash
npx wrangler login
```

This opens a browser window to authenticate your Cloudflare account.

### 2. (Optional) Configure the worker name

Open `wrangler.toml` and change the `name` field to whatever you'd like:

```toml
name = "arcgis-tilejson-rewriter"
```

### 3. Deploy

```bash
npm run deploy
```

Wrangler will bundle the TypeScript source, upload it to Cloudflare, and print
the URL of your deployed worker, e.g.:

```
https://arcgis-tilejson-rewriter.<your-subdomain>.workers.dev
```

### 4. (Optional) Add a custom domain

In the [Cloudflare dashboard](https://dash.cloudflare.com/), navigate to
**Workers & Pages → your worker → Settings → Triggers** and add a custom
domain or route.

### Re-deploying

Every subsequent deployment is the same single command:

```bash
npm run deploy
```