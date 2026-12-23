function parseCoordinateText(input, system) {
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

  const number = "[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)";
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
    .replaceAll(/\b(?:LONGITUDE|LONG|LON|LNG)\s*[:=]?/g, "LON ");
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
