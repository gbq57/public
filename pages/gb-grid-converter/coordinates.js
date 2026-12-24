const coordinateNumber = "[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)";
const mapPair = new RegExp(`^\\s*(${coordinateNumber})\\s*,\\s*(${coordinateNumber})\\s*$`);

function readMapUrl(input) {
  const link = input.match(/(?:https?:\/\/|(?:www\.|maps\.)?[\w.-]+\/)(?:[^\s<>"]+)/i);
  if (!link) return null;
  const address = link[0].replace(/[),.;]+$/, "");
  const url = new URL(/^https?:\/\//i.test(address) ? address : "https://" + address);
  const host = url.hostname.replace(/^www\./, "");
  const query = url.searchParams;
  const path = decodeURIComponent(url.pathname);
  let provider, pin, centre;
  if (/^(?:maps\.)?google\.(?:com|[a-z]{2}|(?:co|com)\.[a-z]{2})$/.test(host)) {
    provider = "Google Maps";
    const embedded = [...path.matchAll(new RegExp(`!3d(${coordinateNumber})!4d(${coordinateNumber})`, "g"))];
    const coordinates = new Set(embedded.map(match => match.slice(1, 3).join(",")));
    pin = ["query", "q"].map(key => query.get(key)?.match(mapPair)).find(Boolean)
      || path.match(/\/(?:place|search)\/([^/]+)/)?.[1].replaceAll("+", " ").match(mapPair);
    if (!pin && coordinates.size === 1) pin = [...coordinates][0].match(mapPair);
    if (!pin && coordinates.size > 1) throw new Error("This link contains several positions. Copy the coordinates of the pin you want.");
    centre = path.match(new RegExp(`/@(${coordinateNumber}),(${coordinateNumber})(?:,|/|$)`))
      || query.get("ll")?.match(mapPair);
  } else if (host === "maps.apple.com") {
    provider = "Apple Maps";
    pin = ["coordinate", "sll", "q"].map(key => query.get(key)?.match(mapPair)).find(Boolean);
    const legacy = query.get("ll")?.match(mapPair);
    if (!pin && legacy && query.has("q")) pin = legacy;
    centre = query.get("center")?.match(mapPair) || legacy;
  } else if (host === "openstreetmap.org" || host === "osm.org") {
    provider = "OpenStreetMap";
    if (query.has("mlat") && query.has("mlon")) {
      pin = `${query.get("mlat")},${query.get("mlon")}`.match(mapPair);
    }
    centre = url.hash.match(new RegExp(`^#map=[\\d.]+/(${coordinateNumber})/(${coordinateNumber})(?:&|$)`));
  }

  if (!pin && !centre) {
    throw new Error("This link does not expose a coordinate pair. Open it and copy the pin’s latitude and longitude or the full map URL.");
  }
  const [first, second] = (pin || centre).slice(1, 3).map(Number);
  if (!Number.isFinite(first) || !Number.isFinite(second) || Math.abs(first) > 90 || Math.abs(second) > 180) {
    throw new Error("The map link contains an invalid latitude or longitude.");
  }
  return { system: "wgs", first, second, note: `${provider} ${pin ? "pin or search coordinates" : "map centre"} · WGS 84 (G2296) assumed.` };
}

function readCoordinateReport(text) {
  const headings = [...text.matchAll(/^(OSGB36 British National Grid|ETRS89 \((?:OS Net v2009|European plate)\)|WGS 84 \((?:G2296|GPS)\))(?: · (\d{4}-\d{2}-\d{2}))?( · input)?$/gm)];
  if (!headings.length) return null;
  const selected = headings.find(heading => heading[3]) ?? headings[0];
  const next = headings[headings.indexOf(selected) + 1];
  const lines = text.slice(selected.index + selected[0].length, next?.index).trim().split("\n");
  const height = lines.slice(1).find(line => /^(?:Ellipsoidal height|Ordnance Datum Newlyn) /i.test(line));
  return {
    text: height ? lines[0] + "\n" + height : lines[0],
    system: selected[1].startsWith("OSGB36") ? "grid" : selected[1].startsWith("ETRS89") ? "etrs" : "wgs",
    date: headings.find(heading => heading[2])?.[2],
  };
}

function parseCoordinateText(input, system) {
  const normalized = input.trim().replaceAll("−", "-").replaceAll(/\r\n?/g, "\n");
  const report = readCoordinateReport(normalized);
  const text = (report?.text ?? normalized)
    .replace(/^(?:Decimal degrees|With hemisphere|Decimal minutes|Degrees, minutes and seconds):\s*/i, "")
    .replace(/ \(\d+ m grid square\)(?=$|[\n,;])/g, "");
  const labelledHeight = new RegExp(
    `^(.*?)(?:[,;\\s]+)(ellipsoidal height|orthometric height|Ordnance Datum Newlyn|height|altitude|h|z)\\s*[:=]?\\s*(${coordinateNumber})(?:\\s*m\\b)?(?:\\s*(AOD|ODN|ellipsoidal))?$`, "is",
  );
  const taggedHeight = new RegExp(
    `^(.*?)[,;\\s]+(${coordinateNumber})(?:\\s*m\\b)?\\s*(AOD|ODN|ellipsoidal)$`, "is",
  );
  const numericTriple = new RegExp(
    `^(${coordinateNumber}\\s*[,;]\\s*${coordinateNumber})\\s*[,;]\\s*(${coordinateNumber})$`,
  );
  const labelled = text.match(labelledHeight);
  const height = labelled
    ? [labelled[0], labelled[1], labelled[3], labelled[4]
      || { "ellipsoidal height": "ellipsoidal", "orthometric height": "AOD",
        "ordnance datum newlyn": "AOD" }[labelled[2].toLowerCase()]]
    : text.match(taggedHeight) || text.match(numericTriple);
  const point = parseHorizontalCoordinates(height ? height[1] : text, report?.system ?? system);
  if (report?.date) point.date = report.date;
  if (height) {
    const datum = height[3]?.toLowerCase();
    if (datum && (datum === "ellipsoidal") === (point.system === "grid")) {
      throw new Error(point.system === "grid"
        ? "Use a height above Ordnance Datum with National Grid coordinates."
        : "Use an ellipsoidal height with latitude and longitude.");
    }
    point.height = Number(height[2]);
    if (!Number.isFinite(point.height)) throw new Error("Enter a finite height.");
  }
  return point;
}

function parseHorizontalCoordinates(input, system) {
  const lines = input.trim().split(/\r?\n/).map(line => line.trim());
  const copiedPairs = lines.filter(line => mapPair.test(line));
  if (lines.length > 1 && copiedPairs.length === 1) {
    const [first, second] = copiedPairs[0].match(mapPair).slice(1).map(Number);
    if (Math.abs(first) <= 90 && Math.abs(second) <= 180) {
      return { system, first, second, swappable: true };
    }
  }
  const mapPoint = readMapUrl(input);
  if (mapPoint) return mapPoint;
  const value = input.trim().toUpperCase().replaceAll("−", "-")
    .replace(/[′’]/g, "'").replace(/[″”]/g, '"');
  const reference = value.match(/^([A-HJ-Z]{2})\s*(\d{2,10}|\d{1,5}[\s,]+\d{1,5})$/);
  if (reference) {
    const alphabet = "ABCDEFGHJKLMNOPQRSTUVWXYZ";
    const [a, b] = [...reference[1]].map(letter => alphabet.indexOf(letter));
    const east = ((a - 2) % 5 + 5) % 5 * 5 + b % 5;
    const north = 19 - Math.floor(a / 5) * 5 - Math.floor(b / 5);
    const digits = reference[2].replaceAll(/[^\d]/g, "");
    const split = reference[2].split(/[\s,]+/);
    if (east > 6 || north < 0 || north > 12 || digits.length % 2
        || (split.length === 2 && split[0].length !== split[1].length)) {
      throw new Error("Enter a valid National Grid reference with equal easting and northing digits.");
    }
    const width = digits.length / 2;
    const size = 10 ** (5 - width);
    return { system: "grid", first: east * 100000 + Number(digits.slice(0, width)) * size,
      second: north * 100000 + Number(digits.slice(width)) * size,
      note: `Southwest corner of the ${size} m grid square.` };
  }

  const number = coordinateNumber;
  const gridLabels = new RegExp(`(EASTING|NORTHING|[EN])\\s*[:=]?\\s*(${number})(?:\\s*M\\b)?`, "g");
  const labelledGrid = [...value.matchAll(gridLabels)];
  if (labelledGrid.length === 2 && !value.replace(gridLabels, "").replace(/[\s,;]+/g, "")
      && labelledGrid[0][1][0] !== labelledGrid[1][1][0]
      && (system === "grid" || labelledGrid.some(([, label, digits]) => label.length > 1 || Number(digits) > 180))) {
    const pair = Object.fromEntries(labelledGrid.map(([, axis, digits]) => [axis[0], Number(digits)]));
    return { system: "grid", first: pair.E, second: pair.N };
  }

  const trailingGrid = value.match(new RegExp(
    `^(${number})\\s*(?:M\\s*)?([EN])[,;\\s]+(${number})\\s*(?:M\\s*)?([EN])$`,
  ));
  if (trailingGrid && trailingGrid[2] !== trailingGrid[4]
      && (system === "grid" || Number(trailingGrid[1]) > 180 || Number(trailingGrid[3]) > 180)) {
    const [, first, axis, second] = trailingGrid;
    return { system: "grid", first: Number(axis === "E" ? first : second),
      second: Number(axis === "N" ? first : second) };
  }

  const decimalPair = value.match(new RegExp(`^(${number})(?:\\s*M\\b)?(?:\\s*[,;]\\s*|\\s+)(${number})(?:\\s*M)?$`));
  if (decimalPair) {
    const [first, second] = decimalPair.slice(1).map(Number);
    const inferredGrid = first >= 0 && second >= 0 && (first > 180 || second > 180);
    return { system: inferredGrid ? "grid" : system, first, second, swappable: true };
  }

  // Accept hemisphere letters on either side or Lat/Lon labels.
  const labelled = value.replaceAll(/\bLAT(?:ITUDE)?\s*[:=]?/g, "LAT ")
    .replaceAll(/\b(?:LONGITUDE|LONG|LON|LNG)\s*[:=]?/g, "LON ")
    .replaceAll(/([+-]?\d+)\s+(\d+(?:\.\d+)?)(?:\s+(\d+(?:\.\d+)?))?(?=\s*[NSEW]\b)/g,
      (_, d, m, s) => `${d}°${m}'${s === undefined ? "" : s + '"'}`);
  const angle = `${number}(?:\\s*°(?:\\s*${number}\\s*'(?:\\s*${number}\\s*")?)?)?`;
  const prefixPair = labelled.match(new RegExp(
    `^(LAT|LON|[NSEW])\\s*(${angle})[,;\\s]+(LAT|LON|[NSEW])\\s*(${angle})$`,
  ));
  const parts = prefixPair
    ? [prefixPair[0], prefixPair[1], prefixPair[2], "", prefixPair[3], prefixPair[4], ""]
    : labelled.match(new RegExp(
    `^\\s*(LAT|LON|[NSEW])?\\s*(${angle})\\s*([NSEW])?[,;\\s]+(LAT|LON|[NSEW])?\\s*(${angle})\\s*([NSEW])?\\s*$`,
  ));
  if (!parts || (system === "grid" && !/[°'"]|LAT|LON|[SW]/.test(labelled))) {
    throw new Error("Enter two coordinates or a lettered National Grid reference.");
  }

  function readAngle(prefix, digits, suffix) {
    const direction = suffix || prefix;
    const axis = /^(?:LAT|[NS])$/.test(direction) ? "lat"
      : /^(?:LON|[EW])$/.test(direction) ? "lon" : null;
    const [degrees, minutes = 0, seconds = 0] = digits.match(new RegExp(number, "g")).map(Number);
    if ((prefix && suffix && prefix !== suffix)
        || minutes < 0 || minutes >= 60 || seconds < 0 || seconds >= 60
        || (minutes || seconds) && !Number.isInteger(degrees)
        || digits.startsWith("-") && /^(?:N|E)$/.test(direction)
        || digits.startsWith("+") && /^(?:S|W)$/.test(direction)) {
      throw new Error("Check the hemisphere signs and keep minutes and seconds below 60.");
    }
    const negative = digits.startsWith("-") || /^(?:S|W)$/.test(direction);
    return { axis, value: (negative ? -1 : 1) * (Math.abs(degrees) + minutes / 60 + seconds / 3600) };
  }

  let first = readAngle(...parts.slice(1, 4));
  let second = readAngle(...parts.slice(4, 7));
  if (first.axis && first.axis === second.axis) throw new Error("Enter one latitude and one longitude.");
  if (first.axis === "lon" || second.axis === "lat") [first, second] = [second, first];
  return { system: system === "grid" ? "wgs" : system, first: first.value, second: second.value,
    swappable: !first.axis && !second.axis };
}

function formatGridReferences(east, north) {
  const e = Math.floor(east / 100000);
  const n = Math.floor(north / 100000);
  if (e < 0 || e > 6 || n < 0 || n > 12) return null;
  const alphabet = "ABCDEFGHJKLMNOPQRSTUVWXYZ";
  const letters = alphabet[(19 - n) - (19 - n) % 5 + Math.floor((e + 10) / 5)]
    + alphabet[(19 - n) * 5 % 25 + e % 5];
  return [2, 3, 4, 5].map(width => {
    const local = value => String(Math.floor(value % 100000 / 10 ** (5 - width))).padStart(width, "0");
    return `${letters} ${local(east)} ${local(north)}`;
  });
}

function formatAngle(value, axis, seconds) {
  const direction = value < 0 ? axis === "lat" ? "S" : "W" : axis === "lat" ? "N" : "E";
  const scale = seconds ? 3600 : 60;
  // Round before splitting the angle so 60 seconds/minutes carries correctly.
  const units = Math.round(Math.abs(value) * scale * 10000);
  const degrees = Math.floor(units / (scale * 10000));
  const remainder = units % (scale * 10000);
  if (!seconds) return `${degrees}° ${(remainder / 10000).toFixed(4)}′ ${direction}`;
  return `${degrees}° ${Math.floor(remainder / 600000)}′ ${((remainder % 600000) / 10000).toFixed(4)}″ ${direction}`;
}

function formatCompactGrid([east, north, height], forCad) {
  const values = [east.toFixed(3), north.toFixed(3)];
  if (height !== null) values.push(height.toFixed(3) + (forCad ? "" : " AOD"));
  return values.join(forCad ? "," : ", ");
}

function formatCoordinateResult(system, [first, second, height]) {
  if (system === "grid") {
    const references = formatGridReferences(first, second);
    return [
      `E ${first.toFixed(3)} m, N ${second.toFixed(3)} m`,
      ...(references ? references.map((ref, i) => `${ref} (${10 ** (3 - i)} m grid square)`) : []),
      ...(height === null ? [] : [`Ordnance Datum Newlyn ${height.toFixed(3)} m AOD`]),
    ];
  }
  return [
    `Decimal degrees: ${first.toFixed(9)}, ${second.toFixed(9)}`,
    `With hemisphere: ${Math.abs(first).toFixed(9)}° ${first < 0 ? "S" : "N"}, ${Math.abs(second).toFixed(9)}° ${second < 0 ? "W" : "E"}`,
    `Decimal minutes: ${formatAngle(first, "lat", false)}, ${formatAngle(second, "lon", false)}`,
    `Degrees, minutes and seconds: ${formatAngle(first, "lat", true)}, ${formatAngle(second, "lon", true)}`,
    ...(height === null ? [] : [`Ellipsoidal height ${height.toFixed(3)} m`]),
  ];
}
