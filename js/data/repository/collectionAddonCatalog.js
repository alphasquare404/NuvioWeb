import { addonRepository } from "./addonRepository.js";

export function findAddonForSource(source = {}, addons = []) {
  const url =
    source.addonBaseUrl || (/^https?:\/\//i.test(source.addonId || "") ? source.addonId : "");
  return (
    (url &&
      addons.find(
        (entry) =>
          entry?.baseUrl &&
          addonRepository.canonicalizeUrl(entry.baseUrl) === addonRepository.canonicalizeUrl(url)
      )) ||
    (source.addonId &&
      addons.find((entry) => String(entry?.id || "") === String(source.addonId))) ||
    null
  );
}

export function findCatalogForSource(source, addon) {
  return (
    addon?.catalogs?.find(
      (entry) =>
        String(entry?.id || "") === String(source.catalogId || "") &&
        String(entry?.apiType || "") === String(source.type || "")
    ) || null
  );
}

export function getCatalogGenreExtra(catalog) {
  return catalog?.extra?.find((entry) => entry?.name === "genre") || null;
}

export function getCollectionGenreArgs(source, catalog) {
  const genre = String(source.genre || "").trim();
  return genre && genre.toLowerCase() !== "none" && getCatalogGenreExtra(catalog) ? { genre } : {};
}
