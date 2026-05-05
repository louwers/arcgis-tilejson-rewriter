export interface Env {}

type Source = {
  type: string;
  url?: string;
  tiles?: string[];
  [key: string]: unknown;
};

type StyleJson = {
  sources?: Record<string, Source>;
  [key: string]: unknown;
};

type TileJson = {
  tiles?: string[];
  grids?: string[];
  data?: string[];
  defaultStyles?: string;
  [key: string]: unknown;
};

/**
 * Convert a (potentially relative) URL to an absolute URL using the given base URL.
 * If the URL is already absolute, it is returned unchanged.
 *
 * ArcGIS TileJSON responses use slash-prefixed paths (e.g. `/tile/{z}/{y}/{x}.pbf`)
 * that are meant to be resolved relative to the service base URL, not the domain
 * root. For example, with base `https://host/arcgis/VectorTileServer/`, the path
 * `/tile/{z}/{y}/{x}.pbf` should become
 * `https://host/arcgis/VectorTileServer/tile/{z}/{y}/{x}.pbf`.
 */
export function makeAbsolute(url: string, base: string): string {
  if (!url) return url;
  if (/^https?:\/\//i.test(url)) return url;
  // Ensure the base always ends with a slash so relative resolution is correct.
  const baseWithSlash = base.endsWith("/") ? base : `${base}/`;
  if (url.startsWith("/")) {
    // Treat leading-slash paths as relative to the service base URL (not the
    // domain root), which is the convention used by ArcGIS TileJSON responses.
    return baseWithSlash + url.slice(1);
  }
  // Bare relative path: resolve against the base URL.
  return new URL(url, baseWithSlash).toString();
}

/**
 * Rewrite relative URLs in a TileJSON object to absolute URLs using the given
 * base URL (i.e. the URL from which the TileJSON was fetched).
 */
export function rewriteTileJsonUrls(tileJson: TileJson, baseUrl: string): TileJson {
  const result: TileJson = { ...tileJson };

  if (Array.isArray(result.tiles)) {
    result.tiles = result.tiles.map((tile) => makeAbsolute(tile, baseUrl));
  }

  if (Array.isArray(result.grids)) {
    result.grids = result.grids.map((grid) => makeAbsolute(grid, baseUrl));
  }

  if (Array.isArray(result.data)) {
    result.data = result.data.map((item) => makeAbsolute(item, baseUrl));
  }

  if (typeof result.defaultStyles === "string") {
    result.defaultStyles = makeAbsolute(result.defaultStyles, baseUrl);
  }

  return result;
}

/**
 * Rewrite the `url` field of every source in a Mapbox/MapLibre style JSON so
 * that each source URL is proxied through this worker using the `?tilejson=`
 * query parameter.
 */
export function rewriteStyleSources(style: StyleJson, workerBaseUrl: string): StyleJson {
  const result: StyleJson = { ...style };

  if (result.sources && typeof result.sources === "object") {
    result.sources = Object.fromEntries(
      Object.entries(result.sources).map(([key, source]) => {
        const rewrittenSource: Source = { ...source };
        if (typeof rewrittenSource.url === "string") {
          rewrittenSource.url = `${workerBaseUrl}?tilejson=${encodeURIComponent(rewrittenSource.url)}`;
        }
        return [key, rewrittenSource];
      })
    );
  }

  return result;
}

const CACHE_CONTROL = "public, max-age=3600, s-maxage=3600";

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": CACHE_CONTROL,
      "Access-Control-Allow-Origin": "*",
    },
  });
}

function errorResponse(message: string, status: number): Response {
  return new Response(message, {
    status,
    headers: {
      "Content-Type": "text/plain",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

export default {
  async fetch(request: Request, _env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // Build the base URL of this worker (scheme + host + path, no query string).
    const workerBaseUrl = `${url.protocol}//${url.host}${url.pathname}`;

    const cache = caches.default;

    const styleParam = url.searchParams.get("style");
    const tilejsonParam = url.searchParams.get("tilejson");

    if (styleParam) {
      // --- Handle ?style=<url> ---
      const cacheKey = new Request(request.url);
      const cached = await cache.match(cacheKey);
      if (cached) return cached;

      let styleResponse: Response;
      try {
        styleResponse = await fetch(styleParam);
      } catch {
        return errorResponse(`Failed to fetch style from: ${styleParam}`, 502);
      }

      if (!styleResponse.ok) {
        return errorResponse(
          `Upstream returned ${styleResponse.status} for style URL: ${styleParam}`,
          502
        );
      }

      let style: StyleJson;
      try {
        style = await styleResponse.json();
      } catch {
        return errorResponse("Failed to parse style JSON from upstream", 502);
      }

      const rewritten = rewriteStyleSources(style, workerBaseUrl);
      const response = jsonResponse(rewritten);
      ctx.waitUntil(cache.put(cacheKey, response.clone()));
      return response;
    } else if (tilejsonParam) {
      // --- Handle ?tilejson=<url> ---
      const cacheKey = new Request(request.url);
      const cached = await cache.match(cacheKey);
      if (cached) return cached;

      let tileJsonResponse: Response;
      try {
        tileJsonResponse = await fetch(tilejsonParam);
      } catch {
        return errorResponse(`Failed to fetch TileJSON from: ${tilejsonParam}`, 502);
      }

      if (!tileJsonResponse.ok) {
        return errorResponse(
          `Upstream returned ${tileJsonResponse.status} for TileJSON URL: ${tilejsonParam}`,
          502
        );
      }

      let tileJson: TileJson;
      try {
        tileJson = await tileJsonResponse.json();
      } catch {
        return errorResponse("Failed to parse TileJSON from upstream", 502);
      }

      const rewritten = rewriteTileJsonUrls(tileJson, tilejsonParam);
      const response = jsonResponse(rewritten);
      ctx.waitUntil(cache.put(cacheKey, response.clone()));
      return response;
    } else {
      return errorResponse(
        "Please provide either a ?style=<url> or ?tilejson=<url> query parameter.",
        400
      );
    }
  },
};
