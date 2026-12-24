// Distance helpers for "show products from nearby stores first"

// valid {lat, lng} or null
const toPoint = (lat, lng) => {
  if (typeof lat !== "string" && typeof lat !== "number") return null;
  if (typeof lng !== "string" && typeof lng !== "number") return null;
  if (String(lat).trim() === "" || String(lng).trim() === "") return null;
  const a = Number(lat);
  const b = Number(lng);
  return Math.abs(a) <= 90 && Math.abs(b) <= 180 ? { lat: a, lng: b } : null;
};

// straight-line (haversine) distance in km
const distanceKm = (from, to) => {
  const rad = (d) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(to.lat - from.lat) / 2) ** 2 +
    Math.cos(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.sin(rad(to.lng - from.lng) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
};

// "HA GEL 30g" and "Ha-Gel 30 g" are treated as the same product
const sameKey = (p) => [p.name, p.brand].map((v) => String(v || "").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "")).join("|");

module.exports = { toPoint, distanceKm, sameKey };
