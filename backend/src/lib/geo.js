// Geo helpers for telematics: distance + geofence arrival detection.

const EARTH_RADIUS_KM = 6371;
const toRad = (d) => (d * Math.PI) / 180;

/** Great-circle distance in km (haversine). */
function haversineKm(lat1, lon1, lat2, lon2) {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a));
}

function withinGeofence(lat, lon, centerLat, centerLon, radiusKm) {
  if ([lat, lon, centerLat, centerLon].some((v) => v == null || Number.isNaN(Number(v)))) return false;
  return haversineKm(lat, lon, centerLat, centerLon) <= radiusKm;
}

module.exports = { haversineKm, withinGeofence };
