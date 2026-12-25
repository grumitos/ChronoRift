import { afterEach, describe, expect, test } from "bun:test";
import {
  cachedAssetPath,
  cachedAssetUrl,
  communityDragonAssetUrl,
  loadCommunityDragonAssets,
  loadDataDragonAssets,
  localeCandidates,
  patchImages,
  type CommunityDragonAssets,
  type DataDragonAssets,
} from "../src/game-assets";

const DD = "https://ddragon.leagueoflegends.com";
const CD_ORIGIN = "https://raw.communitydragon.org";
const CD = `${CD_ORIGIN}/16.18/plugins/rcp-be-lol-game-data/global`;
const CACHE = "http://lolasset.localhost";
const realFetch = globalThis.fetch;
const realWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
const realNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");

afterEach(() => {
  globalThis.fetch = realFetch;
  restoreGlobal("window", realWindow);
  restoreGlobal("navigator", realNavigator);
});

function restoreGlobal(name: "window" | "navigator", descriptor: PropertyDescriptor | undefined) {
  if (descriptor) Object.defineProperty(globalThis, name, descriptor);
  else delete (globalThis as { window?: unknown; navigator?: unknown })[name];
}

function setWindow(value: unknown, userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)") {
  Object.defineProperty(globalThis, "window", { value, configurable: true, writable: true });
  Object.defineProperty(globalThis, "navigator", { value: { userAgent }, configurable: true, writable: true });
}

// Sirve JSON fijo por URL y registra cada petición; lo demás responde 404 como el CDN.
function serveStaticData(routes: Record<string, unknown>) {
  const requested: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input);
    requested.push(url);
    return url in routes
      ? new Response(JSON.stringify(routes[url]), { status: 200 })
      : new Response("not found", { status: 404 });
  }) as typeof fetch;
  return requested;
}

describe("patch-scoped match assets", () => {
  test("DataDragon resolves the newest build of the replay patch and falls back to en_US per file", async () => {
    const requested = serveStaticData({
      [`${DD}/api/versions.json`]: ["16.19.1", "16.18.2", "16.18.1", "16.17.1"],
      [`${DD}/cdn/16.18.2/data/en_US/champion.json`]: {
        data: { MonkeyKing: { id: "MonkeyKing", name: "Wukong", image: { full: "MonkeyKing.png" } } },
      },
      [`${DD}/cdn/16.18.2/data/es_MX/item.json`]: {
        data: { "3508": { name: "Filo de la tormenta", image: { full: "3508.png" } } },
      },
    });

    const assets = await loadDataDragonAssets("16.18.1", "es_MX");

    expect(assets.version).toBe("16.18.2");
    // Las repeticiones usan el id interno (MonkeyKing); la UI también busca por nombre visible.
    expect(assets.champions.get("monkeyking")?.iconUrl).toBe(
      `${DD}/cdn/16.18.2/img/champion/MonkeyKing.png`,
    );
    expect(assets.champions.get("wukong")?.name).toBe("Wukong");
    expect(assets.items.get("3508")?.name).toBe("Filo de la tormenta");
    expect(requested).toContain(`${DD}/cdn/16.18.2/data/es_MX/champion.json`);
    expect(requested).toContain(`${DD}/cdn/16.18.2/data/en_US/champion.json`);
  });

  test("cachedAssetUrl routes CDN origins through the disk cache only inside Tauri", () => {
    const dd = `${DD}/cdn/16.18.1/img/champion/Aatrox.png`;
    const cd = `${CD_ORIGIN}/16.18/plugins/rcp-be-lol-game-data/global/default/data/spells/icons2d/summoner_flash.png`;

    setWindow(undefined);
    expect(cachedAssetUrl(dd)).toBe(dd);
    setWindow({});
    expect(cachedAssetUrl(dd)).toBe(dd);

    setWindow({ __TAURI_INTERNALS__: {} });
    expect(cachedAssetUrl(dd)).toBe(`${CACHE}/ddragon/cdn/16.18.1/img/champion/Aatrox.png`);
    expect(cachedAssetUrl(cd)).toBe(
      `${CACHE}/cdragon/16.18/plugins/rcp-be-lol-game-data/global/default/data/spells/icons2d/summoner_flash.png`,
    );
    expect(cachedAssetUrl("https://example.com/icon.png")).toBe("https://example.com/icon.png");

    setWindow({ __TAURI_INTERNALS__: {} }, "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)");
    expect(cachedAssetUrl(dd)).toBe("lolasset://localhost/ddragon/cdn/16.18.1/img/champion/Aatrox.png");
  });

  test("cachedAssetPath keeps cache paths and encoded characters, and rejects other origins", () => {
    expect(cachedAssetPath(`${DD}/cdn/16.18.1/img/champion/Aatrox.png`)).toBe(
      "/ddragon/cdn/16.18.1/img/champion/Aatrox.png",
    );
    expect(cachedAssetPath(`${CD_ORIGIN}/16.18/data/spells/Summoner%20Flash.png`)).toBe(
      "/cdragon/16.18/data/spells/Summoner%20Flash.png",
    );
    expect(cachedAssetPath("https://example.com/icon.png")).toBeNull();
  });

  test("localeCandidates normalizes valid locales and falls back to default", () => {
    expect(localeCandidates("es_MX")).toEqual(["es_mx", "default"]);
    expect(localeCandidates(" EN_us ")).toEqual(["en_us", "default"]);
    expect(localeCandidates("default")).toEqual(["default"]);
    expect(localeCandidates("es")).toEqual(["default"]);
    expect(localeCandidates("en-US")).toEqual(["default"]);
  });

  test("patchImages collects every category once, keeping the first kind per URL", () => {
    const championUrl = `${DD}/cdn/16.18.1/img/champion/Urgot.png`;
    const sharedUrl = "https://cdn.example/shared.png";
    const perkUrl = `${CD}/default/v1/perk-images/PressTheAttack.png`;
    const styleUrl = `${CD}/default/v1/perk-images/Resolve.png`;
    const data: DataDragonAssets = {
      version: "16.18.1",
      champions: new Map([
        ["urgot", { id: "Urgot", name: "Urgot", iconUrl: championUrl }],
        ["urgot-name", { id: "Urgot", name: "Urgot", iconUrl: championUrl }],
      ]),
      items: new Map([
        ["3508", { id: "3508", name: "Stormsurge", iconUrl: sharedUrl }],
        ["3509", { id: "3509", name: "Other", iconUrl: sharedUrl }],
      ]),
    };
    const community: CommunityDragonAssets = {
      spells: new Map([
        ["4", { id: "4", name: "Flash", description: "", iconUrl: sharedUrl }],
        ["14", { id: "14", name: "Ignite", description: "", iconUrl: null }],
      ]),
      perks: new Map([
        ["8005", { id: "8005", name: "Press the Attack", description: "", iconUrl: perkUrl }],
        ["8006", { id: "8006", name: "Press the Attack", description: "", iconUrl: perkUrl }],
      ]),
      styles: new Map([
        ["8400", { id: "8400", name: "Resolve", description: "", iconUrl: styleUrl }],
      ]),
    };

    expect(patchImages(data, community)).toEqual([
      { url: championUrl, kind: "champion" },
      { url: sharedUrl, kind: "item" },
      { url: perkUrl, kind: "perk" },
      { url: styleUrl, kind: "style" },
    ]);
    expect(patchImages(null, null)).toEqual([]);
  });

  test("CommunityDragon falls back to the neutral locale and maps client paths to lowercase URLs", async () => {
    const requested = serveStaticData({
      [`${CD}/default/v1/summoner-spells.json`]: [
        {
          id: 4,
          name: "Flash",
          description: "Teleport a short distance.",
          iconPath: "/lol-game-data/assets/DATA/Spells/Icons2D/Summoner_Flash.png",
        },
      ],
      [`${CD}/es_mx/v1/perks.json`]: [
        {
          id: 8005,
          name: "Ataque intensificado",
          shortDesc: "Tres ataques seguidos.",
          iconPath: "/lol-game-data/assets/v1/perk-images/Styles/Precision/PressTheAttack/PressTheAttack.png",
        },
      ],
    });

    const assets = await loadCommunityDragonAssets("16.18", "es_MX");

    expect(assets.spells.get("4")).toEqual({
      id: "4",
      name: "Flash",
      description: "Teleport a short distance.",
      iconUrl: `${CD}/default/data/spells/icons2d/summoner_flash.png`,
    });
    expect(assets.perks.get("8005")?.iconUrl).toBe(
      `${CD}/default/v1/perk-images/styles/precision/presstheattack/presstheattack.png`,
    );
    expect(requested).toContain(`${CD}/es_mx/v1/summoner-spells.json`);
    expect(communityDragonAssetUrl("16.18", "https://example.com/icon.png")).toBeNull();

    // Sin datos para el parche, el error nombra cada intento en lugar de fallar en silencio.
    serveStaticData({});
    await expect(loadCommunityDragonAssets("16.18", "es_MX")).rejects.toThrow(
      "es_mx: HTTP 404, default: HTTP 404",
    );
    await expect(loadCommunityDragonAssets("latest", "es_MX")).rejects.toThrow("Invalid");
  });
});
