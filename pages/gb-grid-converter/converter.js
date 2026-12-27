// SPDX-License-Identifier: CC0-1.0
const radians = Math.PI / 180;
const semiMajor = 6378137;
const grs80 = 298.257222101;
const wgs84 = 298.257223563;

// EPSG:11066 uses inverse 9995 followed by 7939 and the zero shift 11010.
// EPSG:10608 is also a zero shift between G2296 and ITRF2020.
// Parameters are metres, arcseconds and ppm, with rates in those units per year.
const itrf97To2020 = [
  2015, [-0.0065, 0.0039, 0.0779, 0, 0, -0.00036, -0.00398],
  [-0.0001, 0.0006, 0.0031, 0, 0, -0.00002, -0.00012],
];
const itrf97ToEtrf97 = [
  1989, [0.041, 0.041, -0.049, 0, 0, 0, 0],
  [0, 0, 0, 0.0002, 0.0005, -0.00065, 0],
];

function eccentricitySquared(inverseFlattening) {
  const flattening = 1 / inverseFlattening;
  return flattening * (2 - flattening);
}

function cartesian([lon, lat, height], ellipsoid) {
  const sinLat = Math.sin(lat * radians);
  const cosLat = Math.cos(lat * radians);
  const e2 = eccentricitySquared(ellipsoid);
  const radius = semiMajor / Math.sqrt(1 - e2 * sinLat ** 2);
  return [
    (radius + height) * cosLat * Math.cos(lon * radians),
    (radius + height) * cosLat * Math.sin(lon * radians),
    (radius * (1 - e2) + height) * sinLat,
  ];
}

function geographic([x, y, z], ellipsoid) {
  const e2 = eccentricitySquared(ellipsoid);
  const p = Math.hypot(x, y);
  let latitude = Math.atan2(z, p * (1 - e2));
  for (let iteration = 0; iteration < 8; iteration++) {
    const sinLat = Math.sin(latitude);
    const radius = semiMajor / Math.sqrt(1 - e2 * sinLat ** 2);
    latitude = Math.atan2(z + e2 * radius * sinLat, p);
  }
  // Height measured along the ellipsoid normal, including at the poles.
  const sinLat = Math.sin(latitude);
  const height = p * Math.cos(latitude) + z * sinLat
    - semiMajor * Math.sqrt(1 - e2 * sinLat ** 2);
  return [Math.atan2(y, x) / radians, latitude / radians, height];
}

function helmert(point, [referenceEpoch, values, rates], epoch, inverse) {
  const [tx, ty, tz, rx, ry, rz, ppm] = values.map(
    (value, index) => value + rates[index] * (epoch - referenceEpoch),
  );
  const [a, b, c] = [rx, ry, rz].map(rotation => rotation * radians / 3600);
  const scale = 1 + ppm * 1e-6;
  let [x, y, z] = point;
  if (inverse) {
    x = (x - tx) / scale;
    y = (y - ty) / scale;
    z = (z - tz) / scale;
    const dot = a * x + b * y + c * z;
    const divisor = 1 + a * a + b * b + c * c;
    return [
      (x + c * y - b * z + a * dot) / divisor,
      (y - c * x + a * z + b * dot) / divisor,
      (z + b * x - a * y + c * dot) / divisor,
    ];
  }
  return [
    tx + scale * (x - c * y + b * z),
    ty + scale * (y + c * x - a * z),
    tz + scale * (z - b * x + a * y),
  ];
}

function changeFrame(point, epoch, toEtrs) {
  const xyz = cartesian(point, toEtrs ? wgs84 : grs80);
  const itrf97 = helmert(xyz, toEtrs ? itrf97To2020 : itrf97ToEtrf97, epoch, true);
  const target = helmert(itrf97, toEtrs ? itrf97ToEtrf97 : itrf97To2020, epoch, false);
  return geographic(target, toEtrs ? grs80 : wgs84);
}

function decimalYear(day) {
  const date = new Date(day + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(+date)
      || date.toISOString().slice(0, 10) !== day) {
    throw new Error("Enter a valid WGS 84 coordinate date.");
  }
  const year = date.getUTCFullYear();
  const start = new Date(date);
  start.setUTCMonth(0, 1);
  const end = new Date(start);
  end.setUTCFullYear(year + 1);
  return year + (date - start) / (end - start);
}

// Ordnance Survey, A Guide to Coordinate Systems in Great Britain, Annex C.1.
// OSTN15 uses the National Grid projection parameters with the GRS80 ellipsoid.
function project(lon, lat) {
  const a = semiMajor;
  const b = a * (1 - 1 / grs80);
  const scale = 0.9996012717;
  const phi = lat * radians;
  const delta = (lon + 2) * radians;
  const phi0 = 49 * radians;
  const n = (a - b) / (a + b);
  const e2 = eccentricitySquared(grs80);
  const sin = Math.sin(phi);
  const cos = Math.cos(phi);
  const tan2 = Math.tan(phi) ** 2;
  const w = 1 - e2 * sin ** 2;
  const nu = a * scale / Math.sqrt(w);
  const rho = a * scale * (1 - e2) / w ** 1.5;
  const eta2 = nu / rho - 1;
  const m = b * scale * (
    (1 + n + 1.25 * n ** 2 + 1.25 * n ** 3) * (phi - phi0)
    - (3 * n + 3 * n ** 2 + 21 / 8 * n ** 3) * Math.sin(phi - phi0) * Math.cos(phi + phi0)
    + (15 / 8 * n ** 2 + 15 / 8 * n ** 3) * Math.sin(2 * (phi - phi0)) * Math.cos(2 * (phi + phi0))
    - 35 / 24 * n ** 3 * Math.sin(3 * (phi - phi0)) * Math.cos(3 * (phi + phi0))
  );
  const north = -100000 + m
    + nu / 2 * sin * cos * delta ** 2
    + nu / 24 * sin * cos ** 3 * (5 - tan2 + 9 * eta2) * delta ** 4
    + nu / 720 * sin * cos ** 5 * (61 - 58 * tan2 + tan2 ** 2) * delta ** 6;
  const east = 400000 + nu * cos * delta
    + nu / 6 * cos ** 3 * (nu / rho - tan2) * delta ** 3
    + nu / 120 * cos ** 5 * (5 - 18 * tan2 + tan2 ** 2 + 14 * eta2 - 58 * tan2 * eta2) * delta ** 5;
  return [east, north];
}

function unproject(east, north) {
  // Invert the same forward series by solving for longitude and latitude.
  let lat = 49 + (north + 100000) / 111000;
  let lon = -2 + (east - 400000) / (111000 * Math.cos(lat * radians));
  const step = 1e-5;
  for (let iteration = 0; iteration < 8; iteration++) {
    const [e, n] = project(lon, lat);
    const de = east - e;
    const dn = north - n;
    if (Math.hypot(de, dn) < 1e-7) return [lon, lat];
    const [eLon, nLon] = project(lon + step, lat);
    const [eLat, nLat] = project(lon, lat + step);
    const a = eLon - e;
    const b = eLat - e;
    const c = nLon - n;
    const d = nLat - n;
    const determinant = a * d - b * c;
    lon += step * (d * de - b * dn) / determinant;
    lat += step * (a * dn - c * de) / determinant;
  }
  throw new Error("Could not invert the National Grid projection at this point.");
}

function inNationalGridRegion(lat, lon) {
  return lat >= 48 && lat <= 62 && lon >= -11 && lon <= 6;
}

function corrections(data, east, north, search = false) {
  const x = east / gridSpacing;
  const y = north / gridSpacing;
  if (!search && !(x >= 0 && x <= gridColumns - 1 && y >= 0 && y <= gridRows - 1)) {
    throw new Error("This point is outside the OSTN15 grid.");
  }
  // The initial inverse estimate may be one datum shift beyond a grid edge.
  const gx = Math.max(0, Math.min(gridColumns - 1, x));
  const gy = Math.max(0, Math.min(gridRows - 1, y));
  const col = Math.min(Math.floor(gx), gridColumns - 2);
  const row = Math.min(Math.floor(gy), gridRows - 2);
  const u = gx - col;
  const v = gy - row;
  const index = row * gridColumns + col;
  const indices = [index, index + 1, index + gridColumns, index + gridColumns + 1];
  const weights = [(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v];
  const totals = [0, 0, 0];
  let mainland = true;
  for (let i = 0; i < 4; i++) {
    if (!weights[i]) continue;
    const byte = indices[i] * nodeBytes;
    const flag = data.getUint8(byte + 6);
    if (!search && flag === outsideCoverage) throw new Error("This point is outside the OSTN15 transformation area.");
    mainland &&= flag === mainlandDatum;
    for (let band = 0; band < totals.length; band++) {
      totals[band] += weights[i] * (data.getInt16(byte + 2 * band, true) + shiftOrigins[band]);
    }
  }
  return [totals[0] / 1000, totals[1] / 1000, mainland ? totals[2] / 1000 : null];
}

function makeConverter(data) {
  return function convert(system, first, second, height, day) {
    if (![first, second, height ?? 0].every(Number.isFinite)) {
      throw new Error("Enter finite coordinates and height.");
    }
    if (system !== "grid" && (Math.abs(first) > 90 || Math.abs(second) > 180)) {
      throw new Error("Latitude must be within ±90° and longitude within ±180°.");
    }
    const epoch = decimalYear(day);
    let etrs, national, wgs;
    let note = "";
    if (system === "grid") {
      const [east, north] = [first, second];
      let [e, n] = [east, north];
      for (let iteration = 0; iteration < 8; iteration++) {
        const [de, dn] = corrections(data, e, n, true);
        e = east - de;
        n = north - dn;
      }
      const [, , undulation] = corrections(data, e, n);
      if (height !== null && undulation === null) {
        throw new Error("OSGM15 Newlyn height is unavailable here. Clear the input height to convert the horizontal position.");
      }
      national = [east, north, height];
      etrs = [...unproject(e, n), height === null ? null : height + undulation];
    } else {
      // Limit the forward series to the region containing the full OSTN15 grid.
      if (!inNationalGridRegion(first, second)) {
        throw new Error("This point is outside the OSTN15 grid.");
      }
      wgs = system === "wgs" ? [second, first, height] : null;
      etrs = wgs ? changeFrame([second, first, height ?? 0], epoch, true) : [second, first, height];
      const [e, n] = project(etrs[0], etrs[1]);
      const [de, dn, undulation] = corrections(data, e, n);
      if (height !== null && undulation === null) note = "OSGM15 Newlyn height is unavailable at this location.";
      national = [e + de, n + dn, height === null || undulation === null ? null : etrs[2] - undulation];
    }
    wgs ??= changeFrame([etrs[0], etrs[1], etrs[2] ?? 0], epoch, false);
    if (height === null) etrs[2] = wgs[2] = null;
    return { points: { grid: national, etrs: [etrs[1], etrs[0], etrs[2]],
      wgs: [wgs[1], wgs[0], wgs[2]] }, note };
  };
}
