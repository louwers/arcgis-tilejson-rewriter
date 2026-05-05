import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { makeAbsolute, rewriteTileJsonUrls, rewriteStyleSources } from "../src/index";
import workerExports from "../src/index";

// ---------------------------------------------------------------------------
// Unit tests for helper functions
// ---------------------------------------------------------------------------

describe("makeAbsolute", () => {
  const BASE = "https://example.com/arcgis/rest/services/Map/VectorTileServer/";

  it("returns already-absolute https URLs unchanged", () => {
    expect(makeAbsolute("https://other.com/tile", BASE)).toBe("https://other.com/tile");
  });

  it("returns already-absolute http URLs unchanged", () => {
    expect(makeAbsolute("http://other.com/tile", BASE)).toBe("http://other.com/tile");
  });

  it("resolves slash-prefixed paths relative to the base URL (not the domain root)", () => {
    expect(makeAbsolute("/tile/{z}/{y}/{x}.pbf", BASE)).toBe(
      "https://example.com/arcgis/rest/services/Map/VectorTileServer/tile/{z}/{y}/{x}.pbf"
    );
  });

  it("resolves path-relative URLs against the base", () => {
    expect(makeAbsolute("resources/styles", BASE)).toBe(
      "https://example.com/arcgis/rest/services/Map/VectorTileServer/resources/styles"
    );
  });

  it("returns empty string unchanged", () => {
    expect(makeAbsolute("", BASE)).toBe("");
  });
});

// ---------------------------------------------------------------------------

describe("rewriteTileJsonUrls", () => {
  const BASE = "https://example.com/arcgis/rest/services/Map/VectorTileServer/";

  it("rewrites slash-prefixed tile URLs to absolute (relative to base, not domain root)", () => {
    const input = { tiles: ["/tile/{z}/{y}/{x}.pbf"] };
    const result = rewriteTileJsonUrls(input, BASE);
    expect(result.tiles).toEqual([
      "https://example.com/arcgis/rest/services/Map/VectorTileServer/tile/{z}/{y}/{x}.pbf",
    ]);
  });

  it("rewrites slash-prefixed defaultStyles to absolute (relative to base)", () => {
    const input = { defaultStyles: "/resources/styles" };
    const result = rewriteTileJsonUrls(input, BASE);
    expect(result.defaultStyles).toBe(
      "https://example.com/arcgis/rest/services/Map/VectorTileServer/resources/styles"
    );
  });

  it("rewrites grids URLs", () => {
    const input = { grids: ["/utfgrid/{z}/{y}/{x}.json"] };
    const result = rewriteTileJsonUrls(input, BASE);
    expect(result.grids).toEqual([
      "https://example.com/arcgis/rest/services/Map/VectorTileServer/utfgrid/{z}/{y}/{x}.json",
    ]);
  });

  it("rewrites data URLs", () => {
    const input = { data: ["/data/layer.geojson"] };
    const result = rewriteTileJsonUrls(input, BASE);
    expect(result.data).toEqual([
      "https://example.com/arcgis/rest/services/Map/VectorTileServer/data/layer.geojson",
    ]);
  });

  it("leaves already-absolute tile URLs unchanged", () => {
    const input = { tiles: ["https://cdn.example.com/tile/{z}/{y}/{x}.pbf"] };
    const result = rewriteTileJsonUrls(input, BASE);
    expect(result.tiles).toEqual(["https://cdn.example.com/tile/{z}/{y}/{x}.pbf"]);
  });

  it("preserves other TileJSON fields", () => {
    const input = { name: "My Layer", minzoom: 0, maxzoom: 14 };
    const result = rewriteTileJsonUrls(input, BASE);
    expect(result.name).toBe("My Layer");
    expect(result.minzoom).toBe(0);
    expect(result.maxzoom).toBe(14);
  });

  it("handles missing optional fields gracefully", () => {
    const input = {};
    const result = rewriteTileJsonUrls(input, BASE);
    expect(result).toEqual({});
  });

  it("rewrites a realistic ArcGIS TileJSON response", () => {
    const input = {
      tilejson: "2.2.0",
      name: "GeocacheGraatone",
      tiles: ["/tile/{z}/{y}/{x}.pbf"],
      defaultStyles: "/resources/styles",
      minzoom: 0,
      maxzoom: 15,
    };
    const result = rewriteTileJsonUrls(input, BASE);
    expect(result.tiles).toEqual([
      "https://example.com/arcgis/rest/services/Map/VectorTileServer/tile/{z}/{y}/{x}.pbf",
    ]);
    expect(result.defaultStyles).toBe(
      "https://example.com/arcgis/rest/services/Map/VectorTileServer/resources/styles"
    );
  });
});

// ---------------------------------------------------------------------------

describe("rewriteStyleSources", () => {
  const WORKER = "https://worker.example.com/";

  it("rewrites source url through the worker with ?tilejson=", () => {
    const input = {
      sources: {
        esri: {
          type: "vector",
          url: "https://vector.services.geodataonline.no/arcgis/rest/services/Map/VectorTileServer/",
        },
      },
    };
    const result = rewriteStyleSources(input, WORKER);
    expect(result.sources!["esri"].url).toBe(
      "https://worker.example.com/?tilejson=https%3A%2F%2Fvector.services.geodataonline.no%2Farcgis%2Frest%2Fservices%2FMap%2FVectorTileServer%2F"
    );
  });

  it("rewrites multiple sources independently", () => {
    const input = {
      sources: {
        esri: {
          type: "vector",
          url: "https://example.com/esri/VectorTileServer/",
        },
        polar: {
          type: "vector",
          url: "https://example.com/polar/VectorTileServer/",
        },
      },
    };
    const result = rewriteStyleSources(input, WORKER);
    expect(result.sources!["esri"].url).toContain("?tilejson=https%3A%2F%2Fexample.com%2Fesri%2F");
    expect(result.sources!["polar"].url).toContain("?tilejson=https%3A%2F%2Fexample.com%2Fpolar%2F");
  });

  it("preserves sources without a url field", () => {
    const input = {
      sources: {
        raster: { type: "raster", tiles: ["https://tile.example.com/{z}/{x}/{y}.png"] },
      },
    };
    const result = rewriteStyleSources(input, WORKER);
    expect(result.sources!["raster"].url).toBeUndefined();
    expect(result.sources!["raster"].tiles).toEqual(["https://tile.example.com/{z}/{x}/{y}.png"]);
  });

  it("returns style unchanged when there are no sources", () => {
    const input = { version: 8, name: "Empty" };
    const result = rewriteStyleSources(input, WORKER);
    expect(result).toEqual(input);
  });

  it("preserves other top-level style fields", () => {
    const input = {
      version: 8,
      name: "My Style",
      sources: { esri: { type: "vector", url: "https://example.com/tiles/" } },
      layers: [{ id: "background" }],
    };
    const result = rewriteStyleSources(input, WORKER);
    expect(result.version).toBe(8);
    expect(result.name).toBe("My Style");
    expect(result.layers).toEqual([{ id: "background" }]);
  });
});

// ---------------------------------------------------------------------------
// Integration-style tests for the fetch handler
// ---------------------------------------------------------------------------

describe("worker fetch handler", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
    vi.stubGlobal("caches", {
      default: {
        match: vi.fn().mockResolvedValue(undefined),
        put: vi.fn().mockResolvedValue(undefined),
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns 400 when no query parameters are provided", async () => {
    const request = new Request("https://worker.example.com/");
    const ctx = { waitUntil: vi.fn() } as unknown as ExecutionContext;
    const response = await workerExports.fetch(request, {}, ctx);
    expect(response.status).toBe(400);
  });

  it("fetches and rewrites a style JSON for ?style=", async () => {
    const styleUrl = "https://upstream.example.com/style.json";
    const upstreamStyle = {
      version: 8,
      sources: {
        esri: {
          type: "vector",
          url: "https://upstream.example.com/tiles/VectorTileServer/",
        },
      },
      layers: [],
    };

    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify(upstreamStyle), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    const request = new Request(
      `https://worker.example.com/?style=${encodeURIComponent(styleUrl)}`
    );
    const ctx = { waitUntil: vi.fn() } as unknown as ExecutionContext;
    const response = await workerExports.fetch(request, {}, ctx);

    expect(response.status).toBe(200);
    const body = await response.json<typeof upstreamStyle>();
    expect(body.sources["esri"].url).toBe(
      "https://worker.example.com/?tilejson=https%3A%2F%2Fupstream.example.com%2Ftiles%2FVectorTileServer%2F"
    );
  });

  it("fetches and rewrites TileJSON for ?tilejson=", async () => {
    const tilejsonUrl =
      "https://upstream.example.com/arcgis/rest/services/Map/VectorTileServer/";
    const upstreamTileJson = {
      tilejson: "2.2.0",
      tiles: ["/tile/{z}/{y}/{x}.pbf"],
      defaultStyles: "/resources/styles",
    };

    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify(upstreamTileJson), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    const request = new Request(
      `https://worker.example.com/?tilejson=${encodeURIComponent(tilejsonUrl)}`
    );
    const ctx = { waitUntil: vi.fn() } as unknown as ExecutionContext;
    const response = await workerExports.fetch(request, {}, ctx);

    expect(response.status).toBe(200);
    const body = await response.json<typeof upstreamTileJson>();
    expect(body.tiles[0]).toBe(
      "https://upstream.example.com/arcgis/rest/services/Map/VectorTileServer/tile/{z}/{y}/{x}.pbf"
    );
    expect(body.defaultStyles).toBe(
      "https://upstream.example.com/arcgis/rest/services/Map/VectorTileServer/resources/styles"
    );
  });

  it("returns 502 when upstream style fetch fails", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response("Not Found", { status: 404 })
    );

    const request = new Request(
      "https://worker.example.com/?style=https%3A%2F%2Fupstream.example.com%2Fstyle.json"
    );
    const ctx = { waitUntil: vi.fn() } as unknown as ExecutionContext;
    const response = await workerExports.fetch(request, {}, ctx);
    expect(response.status).toBe(502);
  });

  it("returns 502 when upstream tilejson fetch fails", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response("Not Found", { status: 404 })
    );

    const request = new Request(
      "https://worker.example.com/?tilejson=https%3A%2F%2Fupstream.example.com%2Ftilejson.json"
    );
    const ctx = { waitUntil: vi.fn() } as unknown as ExecutionContext;
    const response = await workerExports.fetch(request, {}, ctx);
    expect(response.status).toBe(502);
  });

  it("returns cached response when available", async () => {
    const cachedBody = JSON.stringify({ cached: true });
    const cachedResponse = new Response(cachedBody, {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });

    vi.mocked(caches.default.match).mockResolvedValueOnce(cachedResponse);

    const request = new Request(
      "https://worker.example.com/?tilejson=https%3A%2F%2Fupstream.example.com%2Ftilejson.json"
    );
    const ctx = { waitUntil: vi.fn() } as unknown as ExecutionContext;
    const response = await workerExports.fetch(request, {}, ctx);

    expect(response.status).toBe(200);
    const body = await response.json<{ cached: boolean }>();
    expect(body.cached).toBe(true);
    // fetch should NOT have been called since we got a cached response.
    expect(fetch).not.toHaveBeenCalled();
  });
});
